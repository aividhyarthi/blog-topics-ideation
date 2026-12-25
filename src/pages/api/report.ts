// Competitor report links (product mode only, signed-in owner only).
//   GET    /api/report?key=<appKey>  → the existing link, if any
//   POST   /api/report {key}         → build or refresh the report
//   DELETE /api/report {key}         → switch the link off
import type { APIRoute, APIContext } from 'astro';
import { loadConfig } from '../../lib/rank/store';
import { isGuest, resolveWorkspace } from '../../lib/saas/grants';
import { buildReport } from '../../lib/report/build';
import { findReport, writeReport, deleteReport } from '../../lib/report/store';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

// Each refresh reads the Play Store and may make a paid AI call.
const MIN_GAP_MS = 10 * 60 * 1000;
const building = new Set<string>();

/** The owner's user id, or null for anyone who may not share this data. */
function owner(locals: APIContext['locals']): string | null {
  if (!locals.productMode || !locals.user || isGuest(locals.user, locals.wsMode)) return null;
  return resolveWorkspace(locals.user, locals.wsMode).ownerId;
}
const info = (token: string, createdAt: string) => ({ path: `/r/${token}`, createdAt });
const NOT_YOURS = { error: 'Only the account owner can share reports.' };

export const GET: APIRoute = ({ url, locals }) => {
  const id = owner(locals);
  if (!id) return json(NOT_YOURS, 403);
  const found = findReport(id, url.searchParams.get('key') || '');
  return json({ link: found ? info(found.token, found.saved.report.createdAt) : null });
};

export const POST: APIRoute = async ({ request, locals }) => {
  const id = owner(locals);
  if (!id) return json(NOT_YOURS, 403);
  let key = '';
  try { key = String((await request.json()).key || ''); } catch { return json({ error: 'Invalid request.' }, 400); }
  const cfg = loadConfig(id);
  const app = cfg.apps.find((a) => a.key === key);
  if (!app) return json({ error: 'That app was not found.' }, 404);
  const found = findReport(id, key);
  if (found && Date.now() - Date.parse(found.saved.report.createdAt) < MIN_GAP_MS) {
    return json({ link: info(found.token, found.saved.report.createdAt), note: 'This report was updated a few minutes ago. Try again in 10 minutes.' });
  }
  const lock = `${id}:${key}`;
  if (building.has(lock)) return json({ error: 'This report is already being built. Give it a minute.' }, 409);
  building.add(lock);
  try {
    const rivals = cfg.apps.filter((a) => a.competitorOf === key);
    const report = await buildReport(app, rivals, id, found?.saved.report ?? null);
    const token = writeReport(found?.token ?? null, { ownerId: id, appKey: key, report });
    return json({ link: info(token, report.createdAt) });
  } catch (e) {
    console.error('[report]', e);
    return json({ error: 'The report could not be built. Please try again.' }, 500);
  } finally {
    building.delete(lock);
  }
};

export const DELETE: APIRoute = async ({ request, locals }) => {
  const id = owner(locals);
  if (!id) return json(NOT_YOURS, 403);
  let key = '';
  try { key = String((await request.json()).key || ''); } catch { return json({ error: 'Invalid request.' }, 400); }
  const found = findReport(id, key);
  if (found) deleteReport(found.token);
  return json({ link: null });
};
