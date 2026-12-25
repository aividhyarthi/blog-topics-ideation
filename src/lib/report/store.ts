// Saved competitor reports, one JSON file per private link:
// RANK_DATA_DIR/reports/<token>.json. The token is the only thing that grants
// access, so it is long and random; deleting the file switches the link off.
import { mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { CompetitorReport } from './build';

export interface SavedReport { ownerId: string; appKey: string; report: CompetitorReport }

function dir(): string {
  const d = join(process.env.RANK_DATA_DIR || join(process.cwd(), '.rank-data'), 'reports');
  if (!existsSync(d)) mkdirSync(d, { recursive: true });
  return d;
}
const valid = (token: string) => /^[A-Za-z0-9_-]{32}$/.test(token);

export function readReport(token: string): SavedReport | null {
  if (!valid(token)) return null;
  try { return JSON.parse(readFileSync(join(dir(), `${token}.json`), 'utf8')) as SavedReport; } catch { return null; }
}

export function findReport(ownerId: string, appKey: string): { token: string; saved: SavedReport } | null {
  for (const file of readdirSync(dir())) {
    const token = file.replace(/\.json$/, '');
    const saved = readReport(token);
    if (saved && saved.ownerId === ownerId && saved.appKey === appKey) return { token, saved };
  }
  return null;
}

/** Updating a report keeps its link, so one link can be shared and re-opened. */
export function writeReport(token: string | null, saved: SavedReport): string {
  const t = token && valid(token) ? token : randomBytes(24).toString('base64url');
  writeFileSync(join(dir(), `${t}.json`), JSON.stringify(saved));
  return t;
}

export function deleteReport(token: string): void {
  if (valid(token)) rmSync(join(dir(), `${token}.json`), { force: true });
}
