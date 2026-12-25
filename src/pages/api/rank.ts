// Rank Tracker API.
//   GET  /api/rank                 → config + trend rows built from saved snapshots
//   POST /api/rank {action: ...}   → add-app | remove-app | set-keywords |
//                                    add-keywords | discover | check
// Internal mode: behind the SITE_PASSWORD gate, single shared workspace.
// Product mode (AppRankr): middleware guarantees a logged-in user with a live
// trial/subscription; all data is scoped to that user and plan limits apply.
import type { APIRoute } from 'astro';
import { parseAppInput, fetchAppMeta, backfillDeveloperId, backfillGenreId, refreshListingMeta } from '../../lib/rank/fetch';
import { keywordTrends, chartTrend, overviewSeries, countsFromBuckets, RANK_BUCKETS, annotationImpact, keywordAnnotationImpact, todayKey, universeSizeSeries, keywordDifficulties, mergeSnapshotSets, curateTopKeywords, parseQualityMetricsInput, snapshotsInRange, listingChanges, positionShiftAround, cslKeywordList } from '../../lib/rank/track';
import { fetchTrendsSeries, summarizeTrend } from '../../lib/rank/trends';
import { loadConfig, saveConfig, loadSnapshots, loadSnapshot, loadCoverageSnapshots, loadCoverageSnapshot, loadAsoCache, loadRatingHistory, loadWeeklyReviewScans, loadReviewThemes, loadQualityMetrics, loadListingHistory, loadTrendsCache, saveTrendsCache, mergeQualityMetrics, listConfigBackups, restoreConfigBackup, ConfigReadError } from '../../lib/rank/store';
import { analyzeReviewThemes } from '../../lib/rank/themes';
import { runCheck, checkOne, checkCoverageBatch, checkRating } from '../../lib/rank/check';
import { withTenantLock } from '../../lib/rank/lock';
import { discoverKeywords } from '../../lib/rank/discover';
import { fetchTrendsScores } from '../../lib/rank/trends';
import type { Annotation, TrackedApp, TrackerConfig, RankSnapshot } from '../../lib/rank/types';
import { parseKeywordsWithVolumes, parseKeywordsWithThreeValues } from '../../lib/rank/keywords';
import { buildInsights } from '../../lib/rank/insights';
import { parseReportEmails } from '../../lib/rank/email';
import { randomUUID } from 'node:crypto';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

import { planOf, isAdminEmail } from '../../lib/saas/plans';
import { resolveWorkspace, visibleApps } from '../../lib/saas/grants';
import { deleteGrantsForApp } from '../../lib/saas/db';
import type { APIContext } from 'astro';

// Internal (single-tenant) limits; product mode limits come from the user's plan.
const INTERNAL_LIMITS = { maxApps: 15, maxCompetitorsPerApp: 5, maxKeywordsPerApp: 60 };
// Coverage list is a flat cap independent of plan. At this size it's checked
// by the daily cron (scripts/rank-check.ts), not the on-demand button — a
// synchronous HTTP request has no realistic chance of finishing 2000 keyword
// searches before the connection times out.
const MAX_COVERAGE_KEYWORDS = 2000;

/**
 * Who is asking, and what are they allowed? In product mode this also
 * resolves read-only guests (see lib/saas/grants.ts) onto the OWNER's data
 * directory with an app filter — `userId` is therefore "whose data", not
 * "who is logged in", and must never be used to decide write permission.
 * `readOnly` is the only thing that decides that.
 */
export function tenant(locals: APIContext['locals']) {
  if (locals.productMode && locals.user) {
    const plan = planOf(locals.user.plan);
    const ws = resolveWorkspace(locals.user, locals.wsMode);
    // Admin-only app-slot bonus: +10 beyond the plan limit, and only on the
    // admin's own workspace (never on a shared workspace they're viewing as
    // a guest — that limit belongs to the workspace's actual owner/plan).
    const maxApps = ws.mode === 'own' && isAdminEmail(locals.user.email) ? plan.maxApps + 10 : plan.maxApps;
    return {
      userId: ws.ownerId, appKeys: ws.appKeys, readOnly: ws.readOnly, sharedByEmail: ws.sharedByEmail,
      canSwitch: ws.canSwitch, mode: ws.mode, granteeEmail: ws.granteeEmail,
      maxApps, maxCompetitors: plan.maxCompetitorsPerApp, maxKeywords: plan.maxKeywordsPerApp,
    };
  }
  return {
    userId: undefined as string | undefined, appKeys: null as string[] | null, readOnly: false, sharedByEmail: null,
    canSwitch: false, mode: 'own' as const, granteeEmail: null as string | null,
    maxApps: INTERNAL_LIMITS.maxApps, maxCompetitors: INTERNAL_LIMITS.maxCompetitorsPerApp, maxKeywords: INTERNAL_LIMITS.maxKeywordsPerApp,
  };
}

/**
 * Re-check an app right after its keywords change so new keywords show real
 * ranks immediately instead of sitting blank until the next scheduled check.
 * Best-effort: a store hiccup never blocks saving the keywords themselves.
 */
async function checkAfterEdit(app: TrackedApp, userId?: string): Promise<string | undefined> {
  if (!app.keywords.length) return undefined;
  try {
    await withTenantLock(userId || '__internal__', () => checkOne(app, userId));
    // Best-effort, same as the nightly cron's own rating point — otherwise
    // the Trends tab's rating chart stays empty until the NEXT nightly run
    // even though the app was just checked, which reads as broken.
    try { await checkRating(app, userId); } catch { /* best-effort */ }
    return undefined;
  } catch (e) { return `Keywords saved, but the rank check failed: ${e instanceof Error ? e.message : String(e)}`; }
}

/**
 * Fired-and-forgotten right after a competitor app is added (see 'add-app'
 * with likeApp): finds this rival's own keyword universe — seeded partly by
 * the primary app's listing, since terms it targets are relevant competitive
 * ground — and folds anything new straight into the coverage list. This is
 * what makes adding a competitor a one-step action instead of "add it, then
 * separately click Discover, then separately click track selected": too slow
 * (a full scan is 30-60s of store searches) to do inline on the add request,
 * so it runs after the response has already gone back to the browser.
 * Capped smaller than the manual Discover button's default to keep the
 * background cost/time modest — this is happening on every competitor add,
 * not on a single deliberate click.
 */
function queueCompetitorDiscovery(app: TrackedApp, userId: string | undefined, likeApp: TrackedApp): void {
  withTenantLock(userId || '__internal__', async () => {
    let result;
    try { result = await discoverKeywords(app, 50, [likeApp]); }
    catch { return; }
    if (!result.discovered.length) return;
    const cfg = loadConfig(userId);
    const a = cfg.apps.find((x) => x.key === app.key);
    if (!a) return; // removed before discovery finished
    const existing = new Set([...a.keywords, ...(a.coverageKeywords || [])].map((k) => k.toLowerCase()));
    const fresh = result.discovered.map((d) => d.keyword).filter((k) => !existing.has(k));
    if (!fresh.length) return;
    a.coverageKeywords = [...new Set([...(a.coverageKeywords || []), ...fresh])].slice(0, MAX_COVERAGE_KEYWORDS);
    saveConfig(cfg, userId);
  }).catch(() => {});
}

/**
 * Once-a-day guard for the MANUAL "Check now" / "Check coverage now"
 * buttons — repeated clicks must never re-hit the live stores more than
 * once per calendar day for the same app; that's controlled here, server
 * side, not by however many times someone happens to click. Returns the
 * existing checkedAt ISO string if this app was already checked today
 * (by the cron, an edit, or an earlier manual click), else null meaning
 * it's safe to actually run the check. Keyword edits still bypass this
 * (see checkAfterEdit) — that's a genuinely new thing to check, not a
 * repeat of today's check.
 */
/**
 * Follows competitorOf links up to the top-level app they ultimately point
 * at, so a saved link always targets a primary — never another competitor.
 * Chains (A→B→C) and loops (A→B→A) were both creatable through the API and
 * both made apps silently vanish from the sidebar, which renders exactly
 * one level of nesting. The visited-set makes a loop terminate at the last
 * app before it repeats.
 */
function resolvePrimary(cfg: TrackerConfig, startKey: string): TrackedApp | null {
  let cur = cfg.apps.find((a) => a.key === startKey) || null;
  const seen = new Set<string>();
  while (cur && cur.competitorOf && !seen.has(cur.key)) {
    seen.add(cur.key);
    const next = cfg.apps.find((a) => a.key === cur!.competitorOf);
    if (!next) break;
    cur = next;
  }
  return cur;
}

/**
 * Does this app consume one of the plan's app slots?
 *
 * Only YOUR OWN apps do. A competitor is excluded because it's the feature
 * that makes the tool worth having, and because it's nearly free to check:
 * it inherits its primary's keywords, and runCheck shares a single search
 * cache keyed by (store, country, lang, keyword) rather than by app, so its
 * positions come out of the SAME store search the primary already paid for.
 *
 * A competitorOf pointing at an app that no longer exists does NOT exempt it
 * — otherwise removing a primary would silently make its orphaned rivals free
 * forever, and the plan limit could be walked past by adding then deleting.
 * Same rule as isPrimaryLike in rank.astro, so the UI and the API agree on
 * what counts.
 */
function countsAgainstPlan(app: TrackedApp, apps: TrackedApp[]): boolean {
  return !app.competitorOf || !apps.some((x) => x.key === app.competitorOf);
}

function alreadyCheckedToday(appKey: string, userId?: string): string | null {
  const snap = loadSnapshot(todayKey(), userId);
  const row = snap?.apps.find((a) => a.key === appKey);
  // A row whose chart fetch errored (AppRankResult.error — see checkApp)
  // must NOT count as "done for today": that's exactly the case someone
  // clicks "Check now" to retry, and until this returned null the guard
  // silently swallowed that click and re-served the same stale error, with
  // no real retry happening until tomorrow — same "errored rows don't
  // count as done" rule checkCoverageBatch already applies per-keyword.
  if (!row || row.error) return null;
  return snap!.checkedAt;
}
/**
 * Only true once EVERY coverage keyword has a result for today — a partial
 * result (one batch in, more still to go — see checkCoverageBatch) must
 * never look like "done for today", or a big list could never finish
 * across repeated "Check coverage now" clicks in the same day.
 */
function coverageAlreadyCheckedToday(app: TrackedApp, userId?: string): string | null {
  const snap = loadCoverageSnapshot(todayKey(), userId);
  const row = snap?.apps.find((a) => a.key === app.key);
  if (!row) return null;
  const done = new Set(row.keywords.map((k) => k.keyword));
  const allDone = (app.coverageKeywords || []).every((kw) => done.has(kw));
  return allDone ? snap!.checkedAt : null;
}

/**
 * Everything the UI needs in one payload. `ws` scopes it for a read-only
 * guest: the app list is filtered to what they were granted, so an app they
 * don't have access to never reaches the browser at all — the dashboard's
 * read-only mode is a UI convenience, not the security boundary.
 *
 * `range` is the dashboard's custom timeframe picker (YYYY-MM-DD, either end
 * optional) — it narrows the CHART windows (overview/coverage/universe
 * series) so a client can look at a specific stretch of history instead of
 * the fixed trailing 60/90 days. It never narrows `widerOverview`, the ±14
 * day window annotation/spike detection reads from, since a client picking
 * a 7-day window shouldn't make Insights blind to a spike that started
 * just outside it. Same code path for owner and guest, so a granted client
 * email gets the identical picker — there's no separate "client view".
 */
/** Same bound-filter as snapshotsInRange, generalized to any dated row
 * (rating history, quality metrics) that isn't a RankSnapshot. */
function dateFiltered<T extends { dateKey: string }>(rows: T[], from?: string | null, to?: string | null): T[] {
  if (!from && !to) return rows;
  return rows.filter((r) => (!from || r.dateKey >= from) && (!to || r.dateKey <= to));
}

function statePayload(
  userId?: string,
  ws?: { appKeys: string[] | null; readOnly: boolean; sharedByEmail: string | null; canSwitch?: boolean; mode?: string; granteeEmail?: string | null },
  range?: { from?: string | null; to?: string | null },
) {
  const cfg = loadConfig(userId);
  if (ws?.appKeys) {
    cfg.apps = visibleApps(cfg.apps, {
      ownerId: userId || '', appKeys: ws.appKeys, readOnly: true,
      sharedByEmail: ws.sharedByEmail, mode: 'shared', canSwitch: Boolean(ws.canSwitch),
      granteeEmail: ws.granteeEmail ?? null,
    });
  }
  const snapshots = loadSnapshots(90, userId);
  const latest = snapshots.length ? snapshots[snapshots.length - 1] : null;
  const covSnapshots = loadCoverageSnapshots(60, userId);
  const covLatest = covSnapshots.length ? covSnapshots[covSnapshots.length - 1] : null;
  const asoCache = loadAsoCache(userId);
  const ratingHistory = loadRatingHistory(userId);
  const weeklyReviewScans = loadWeeklyReviewScans(userId);
  const qualityMetrics = loadQualityMetrics(userId);
  const listingHistory = loadListingHistory(userId);
  const reviewThemes = loadReviewThemes(userId);
  // Every keyword-scoped view reads from ONE merged series (see
  // mergeSnapshotSets) rather than only the daily or only the coverage
  // snapshots — a keyword in both lists otherwise showed a real rank in one
  // tab and "not checked" in the other purely depending on which check last
  // touched it. Always the default bounded window — widerOverview/trends/
  // chart/insights below read from THIS, unaffected by the picker, so this
  // stays exactly as cheap as it was before the timeframe picker existed.
  const merged = mergeSnapshotSets(covSnapshots, snapshots);
  // Ranged views for the chart-facing series only — see the doc comment
  // above. The common case (7/30/60/90-day pickers) is a pure in-memory
  // filter of what's already loaded, no extra disk reads. Only a "from"
  // that reaches further back than the default window loads MORE, and even
  // then only that smaller, already-filtered slice gets merged — not the
  // full wider window — so a client picking an old date doesn't multiply
  // the (per-app) merge cost by however far back they went. Capped at 2
  // years so a typo'd ancient date can't force reading the account's
  // entire history.
  const hasRange = Boolean(range?.from || range?.to);
  let rangedMerged: RankSnapshot[] | null = null;
  let rangedSnapshots: RankSnapshot[] | null = null;
  let rangedCov: RankSnapshot[] | null = null;
  if (hasRange) {
    const daysBack = range!.from ? Math.min(730, Math.max(0, Math.ceil((Date.now() - Date.parse(range!.from + 'T00:00:00Z')) / 86400000) + 1)) : 0;
    const baseSnapshots = daysBack > snapshots.length ? loadSnapshots(daysBack, userId) : snapshots;
    const baseCov = daysBack > covSnapshots.length ? loadCoverageSnapshots(daysBack, userId) : covSnapshots;
    rangedSnapshots = snapshotsInRange(baseSnapshots, range!.from, range!.to);
    rangedCov = snapshotsInRange(baseCov, range!.from, range!.to);
    rangedMerged = mergeSnapshotSets(rangedCov, rangedSnapshots);
  }
  return {
    apps: cfg.apps.map((app) => {
      // 60 days shown on the headline chart (was 30) — a client's rating/
      // vitals history commonly runs well past a month back, and a real
      // spike-then-drop pattern outside the visible window got detected and
      // written to Insights just fine (that already used the wider window
      // below) but never got its chart mark drawn, since the mark can only
      // land on a date the chart actually plots. A custom timeframe from
      // the picker overrides this trailing window entirely.
      const overview = rangedMerged ? overviewSeries(app, rangedMerged, rangedMerged.length) : overviewSeries(app, merged, 60);
      const today = overview.length ? overview[overview.length - 1] : null;
      const prev = overview.length > 1 ? overview[overview.length - 2] : null;
      // Wider still (unrendered) so a ±14-day before/after impact read is
      // possible even for an annotation or detected spike near the edge of
      // the 60-day chart. Always the full trailing window, never narrowed by
      // the picker — see the doc comment on statePayload.
      const widerOverview = overviewSeries(app, merged, 90);
      const covKeywords = app.coverageKeywords || [];
      const covOverview = covKeywords.length
        ? (rangedMerged ? overviewSeries(app, rangedMerged, rangedMerged.length, covKeywords) : overviewSeries(app, merged, 60, covKeywords))
        : [];
      const covToday = covOverview.length ? covOverview[covOverview.length - 1] : null;
      const covPrev = covOverview.length > 1 ? covOverview[covOverview.length - 2] : null;
      return {
        ...app,
        // Pasted-in Android vitals (see quality-metrics.json/store.ts) — sent
        // back so Settings can pre-fill the paste box with what's already
        // saved, letting a client append new rows instead of retyping
        // everything each time.
        qualityMetrics: qualityMetrics[app.key] || [],
        // Store rating count + star score recorded with every check (already saved in each
        // snapshot, just never sent to the page). Powers "ratings growing faster than yours".
        // Public store-listing history for this app (see check.ts recordListing): when the
        // title / short description / screenshots / icon changed, and how the app's average
        // rank on shared keywords moved in the week around each change. Empty until the
        // first check after listing tracking was added.
        listing: (() => {
          const vs = listingHistory[app.key] || [];
          const last = vs[vs.length - 1];
          const recent = listingChanges(vs)
            .filter((c) => (Date.now() - Date.parse(c.date + 'T00:00:00Z')) / 86400000 <= 60)
            .slice(-8)
            .map((c) => ({ ...c, shift: positionShiftAround(merged, app.key, c.date) }));
          return { since: vs[0]?.dateKey ?? null, versions: vs.length, version: last?.version ?? null, updated: last?.updated ?? null, changes: recent };
        })(),
        ratingsSeries: merged
          .map((snap) => { const r = snap.apps.find((a) => a.key === app.key); return r && r.ratings != null ? { d: snap.dateKey, ratings: r.ratings, score: r.score ?? null } : null; })
          .filter(Boolean)
          .slice(-45),
        annotations: (app.annotations || []).map((a) => ({
          ...a,
          impact: annotationImpact(widerOverview, a.date),
          // Only the keywords the annotation actually names get a targeted
          // before/after — everything else keeps the whole-app average above.
          ...(a.keywords && a.keywords.length
            ? { keywordImpact: keywordAnnotationImpact(merged, app.key, a.keywords, a.date) } : {}),
        })),
        // Ranged when a custom timeframe is picked, same as the overview
        // chart/tiles above — a client picking "7D" expects the keyword
        // table, category chart and rating trend to all describe that same
        // window, not some of them silently staying on the full history.
        trends: keywordTrends(app, rangedMerged || merged, rangedMerged ? rangedMerged.length : 30),
        chart: chartTrend(app, rangedSnapshots || snapshots, rangedSnapshots ? rangedSnapshots.length : 30),
        overview: {
          days: overview,
          counts: today ? countsFromBuckets(today.buckets) : null,
          prevCounts: prev ? countsFromBuckets(prev.buckets) : null,
          visibility: today?.visibility ?? null,
          prevVisibility: prev?.visibility ?? null,
        },
        coverageOverview: {
          total: covKeywords.length,
          days: covOverview,
          counts: covToday ? countsFromBuckets(covToday.buckets) : null,
          prevCounts: covPrev ? countsFromBuckets(covPrev.buckets) : null,
          lastCheckedAt: covLatest?.checkedAt || null,
          // Real historical list size per day (not today's list re-applied
          // backwards, unlike `days` above) — answers "is my keyword
          // universe actually growing over time".
          universeTrend: rangedCov ? universeSizeSeries(app, rangedCov, rangedCov.length) : universeSizeSeries(app, covSnapshots, 90),
        },
        dailyUniverseTrend: rangedSnapshots ? universeSizeSeries(app, rangedSnapshots, rangedSnapshots.length) : universeSizeSeries(app, snapshots, 90),
        // Difficulty from top-3 churn (see keywordDifficulties) — coverage
        // keywords scored from coverage snapshots, daily-tracked keywords
        // from daily snapshots (checked every day, so the fresher signal
        // wins for keywords in both lists).
        difficulty: {
          ...(covKeywords.length ? keywordDifficulties(app, merged, covKeywords) : {}),
          ...keywordDifficulties(app, merged, app.keywords),
        },
        // Per-keyword rows for the FULL coverage universe (not just the
        // plan-limited daily-tracked subset) — lets the owner see where every
        // keyword they care about ranks, sorted by volume, regardless of
        // whether it made the cut into the daily-tracked list.
        coverageTrends: covKeywords.length ? keywordTrends(app, rangedMerged || merged, rangedMerged ? rangedMerged.length : 60, covKeywords) : [],
        // Per-CSL visibility report: for each named Custom Store Listing,
        // its own keyword set (see cslKeywordList — observed matchedTitle
        // hits unioned with manual cslKeywordTags), that set's own trend
        // rows and visibility-score days (reusing keywordTrends/
        // overviewSeries exactly as the main Overview/Keywords tabs do,
        // just scoped to a smaller keyword list), plus the SAME keyword
        // set run against every linked competitor so a CSL's standing can
        // be read against competition, not just in isolation.
        cslReports: (app.cslTitles || []).map((title) => {
          const days = rangedMerged ? rangedMerged.length : 30;
          const kwList = cslKeywordList(app, rangedMerged || merged, title, days);
          if (!kwList.length) return { title, keywordCount: 0, trends: [], overview: null, competitors: [] };
          return {
            title,
            keywordCount: kwList.length,
            trends: keywordTrends(app, rangedMerged || merged, days, kwList),
            overview: { days: overviewSeries(app, rangedMerged || merged, days, kwList) },
            competitors: cfg.apps.filter((c) => c.competitorOf === app.key).map((c) => ({
              key: c.key,
              title: c.title,
              overview: { days: overviewSeries(c, rangedMerged || merged, days, kwList) },
            })),
          };
        }),
        // The "why" behind the numbers — see insights.ts. Computed here so
        // it's deterministic and testable rather than assembled in the page's
        // inline script.
        insights: (() => {
          const trends = keywordTrends(app, merged);
          const chart = chartTrend(app, snapshots);
          const rh = ratingHistory[app.key] || [];
          return buildInsights({
            app,
            trends,
            rating: rh.length ? rh[rh.length - 1] : null,
            ratingHistory: rh,
            visibilityHistory: widerOverview,
            qualityMetrics: qualityMetrics[app.key] || [],
            chart: { position: chart.position, chart: chart.chart, depth: chart.depth, error: chart.error },
            todayVisibility: today?.visibility ?? null,
            prevVisibility: prev?.visibility ?? null,
            annotations: (app.annotations || []).map((a) => ({ ...a, impact: annotationImpact(widerOverview, a.date) })),
            competitors: cfg.apps
              .filter((c) => c.competitorOf === app.key)
              .map((c) => {
                const crh = ratingHistory[c.key] || [];
                return { app: c, trends: keywordTrends(c, merged), rating: crh.length ? crh[crh.length - 1] : null };
              }),
          });
        })(),
        asoCache: asoCache[app.key] || null,
        reviewThemes: reviewThemes[app.key] || null,
        // Ranged like trends/chart above — the 1-2★ trend chart on Overview
        // otherwise looked frozen while every other chart responded to the
        // timeframe picker.
        ratingHistory: hasRange ? dateFiltered(ratingHistory[app.key] || [], range!.from, range!.to) : (ratingHistory[app.key] || []),
        // Weekly, not daily — see checkWeeklyReviewScan's own comment. Not
        // range-filtered like ratingHistory above: with only ~1 point a
        // week, a client narrowing to a short custom window would often be
        // left with zero points to show, which reads as broken rather than
        // "nothing landed in this window" — the client-side chart below
        // already only plots what it's given either way.
        weeklyReviewScans: weeklyReviewScans[app.key] || [],
        latestResult: latest?.apps.find((a) => a.key === app.key) || null,
      };
    }),
    buckets: RANK_BUCKETS.map((b) => b.label),
    lastCheckedAt: latest?.checkedAt || null,
    snapshotDays: snapshots.map((s) => s.dateKey),
    readOnly: Boolean(ws?.readOnly),
    sharedByEmail: ws?.sharedByEmail || null,
    canSwitch: Boolean(ws?.canSwitch),
    wsMode: ws?.mode || 'own',
  };
}

export const GET: APIRoute = async ({ locals, url }) => {
  try {
    const t = tenant(locals);
    // Optional custom timeframe from the dashboard's date-range picker —
    // ?from=YYYY-MM-DD&to=YYYY-MM-DD, either omittable. Read here (not
    // inside statePayload) so every other caller of statePayload keeps its
    // existing default-window behavior untouched. Anything that isn't a
    // real YYYY-MM-DD is dropped rather than passed through — it otherwise
    // becomes a NaN that trips up the "how far back do we need to read"
    // math in statePayload.
    const isDateKey = (s: string | null) => Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s));
    const fromRaw = url.searchParams.get('from');
    const toRaw = url.searchParams.get('to');
    const from = isDateKey(fromRaw) ? fromRaw : null;
    const to = isDateKey(toRaw) ? toRaw : null;
    return json(statePayload(t.userId, t, (from || to) ? { from, to } : undefined));
  } catch (e) {
    if (e instanceof ConfigReadError) return json({ error: e.message }, 500);
    throw e;
  }
};

export const POST: APIRoute = async ({ request, locals }) => {
  let body: Record<string, any>;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, 400); }
  const action = String(body.action || '');
  const t = tenant(locals);
  const { userId, maxApps, maxCompetitors, maxKeywords } = t;
  // The admin (owner) never has to wait for "tonight" — manual checks they
  // trigger run immediately regardless of what already ran today. Everyone
  // else keeps the once-a-day guard (see alreadyCheckedToday's own comment):
  // it exists to protect the live store-search budget from repeated clicks,
  // and the admin is the one person who can already run the nightly check
  // on demand from /admin, so this just gives them that same freedom here.
  const isAdmin = !locals.productMode || isAdminEmail(locals.user?.email);
  // Read-only guests get exactly one verb: GET, EXCEPT the specific actions
  // below — pure config edits (or a bounded, capped store fetch, for adding
  // a competitor) an owner explicitly asked to let their guests do. Every
  // one of these is additionally scoped to appAllowed() so a guest can only
  // touch the app(s) actually shared with them, never anything else in the
  // owner's account — that scoping never existed before since write access
  // used to be all-or-nothing.
  const GUEST_SAFE_ACTIONS = new Set([
    'add-keywords', 'set-keywords', 'set-coverage-keywords', 'add-coverage-keywords', 'set-web-volumes',
    'add-annotation', 'remove-annotation',
    'save-quality-metrics', 'set-report-emails', 'set-alert',
    'add-app', 'remove-app', 'set-csl-titles', 'set-csl-keyword-tags',
    'search-trends', // read-only lookup (writes only a shared cache file)
  ]);
  if (t.readOnly && !GUEST_SAFE_ACTIONS.has(action)) {
    return json({ error: 'This is a read-only shared view — ask the account owner to make changes.' }, 403);
  }
  const appAllowed = (key: string) => !t.appKeys || t.appKeys.includes(key);
  let cfg;
  try { cfg = loadConfig(userId); }
  catch (e) {
    // Never let a read failure fall through to a save — that's exactly how a
    // corrupt file turns into a permanently empty one. Surface it instead.
    if (e instanceof ConfigReadError) return json({ error: e.message }, 500);
    throw e;
  }

  // Account-wide safety net, not app-scoped — every save backs up the prior
  // config.json first (see saveConfig), but until now there was no way for
  // an owner to actually reach one of those backups after a mistake (e.g.
  // pasting a shorter keyword list into a "replace the whole list" box and
  // only noticing afterward that it dropped keywords that were already
  // there). Deliberately absent from GUEST_SAFE_ACTIONS — a guest is scoped
  // to specific apps, and a restore rewrites the owner's entire config.
  if (action === 'list-config-backups') {
    return json({ ok: true, backups: listConfigBackups(userId) });
  }
  if (action === 'restore-config-backup') {
    const filename = String(body.filename || '');
    try {
      const restored = restoreConfigBackup(filename, userId);
      return json({ ok: true, appCount: restored.apps.length, ...statePayload(userId) });
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  }

  if (action === 'add-app') {
    // A guest can only add a COMPETITOR for an app already shared with
    // them — never a brand-new standalone app (that would count against
    // the owner's own plan slots and has nothing to do with what was
    // shared).
    if (t.readOnly && !body.likeApp) {
      return json({ error: 'A shared view can only add a competitor for an app already shared with you.' }, 400);
    }
    const parsed = parseAppInput(String(body.app || ''));
    if (!parsed) {
      return json({ error: 'Paste a Google Play URL / package id (com.example.app) or an App Store URL / numeric id (id310633997).' }, 400);
    }
    // "Track this as a competitor of <app>" — instead of asking for a fresh
    // keyword paste, inherit that app's own keyword lists (both the daily
    // subset and the full coverage universe) so a competitor add is one step,
    // not "add the app, then re-type every keyword we already have".
    // Country/lang also default from the reference app so the pair lines up
    // for Compare (which requires matching store + country).
    // Resolved to the chain's top-level app — a new competitor must never
    // be linked to another competitor (see resolvePrimary).
    const likeApp = body.likeApp ? resolvePrimary(cfg, String(body.likeApp)) : null;
    if (t.readOnly && likeApp && !appAllowed(likeApp.key)) {
      return json({ error: 'That app is not shared with you.' }, 403);
    }
    const country = (String(body.country || parsed.country || likeApp?.country || 'us').trim() || 'us').toLowerCase();
    const lang = (String(body.lang || likeApp?.lang || 'en').trim() || 'en').toLowerCase();
    const key = `${parsed.store}:${parsed.appId}:${country}`;
    if (cfg.apps.some((a) => a.key === key)) return json({ error: 'That app + country is already tracked.' }, 400);
    if (likeApp) {
      const siblings = cfg.apps.filter((a) => a.competitorOf === likeApp.key).length;
      if (siblings >= maxCompetitors) {
        return json({ error: `You can track up to ${maxCompetitors} competitors per app. Remove one from "${likeApp.title}" first.` }, 400);
      }
    } else {
      const owned = cfg.apps.filter((a) => countsAgainstPlan(a, cfg.apps)).length;
      if (owned >= maxApps) {
        return json({ error: `Your plan tracks up to ${maxApps} of your own apps — remove one first or upgrade. Competitors don't count towards this.` }, 400);
      }
    }

    // Metadata fetch is best-effort: if the store is unreachable right now the
    // app is still added (title falls back to the id) and ranks come later.
    let meta = null;
    let metaError: string | undefined;
    try { meta = await fetchAppMeta(parsed.store, parsed.appId, country, lang); }
    catch (e) { metaError = e instanceof Error ? e.message : String(e); }

    // A pasted keyword list always wins; otherwise inherit from likeApp.
    const hasOwnKeywords = String(body.keywords || '').trim().length > 0;
    let keywords: string[]; let keywordVolumes: Record<string, number>; let keywordWebVolumes: Record<string, number>; let keywordCpc: Record<string, number>; let keywordsTruncated: { saved: number; total: number } | null;
    if (hasOwnKeywords) {
      // Parsed once uncapped just to detect + report truncation — this box is
      // the daily-tracked list (checked automatically, capped by plan); a
      // paste bigger than the cap silently lost everything past it before,
      // with no indication anything was dropped.
      const totalParsed = parseKeywordsWithThreeValues(body.keywords, Infinity).keywords.length;
      const parsedKw = parseKeywordsWithThreeValues(body.keywords, maxKeywords);
      keywords = parsedKw.keywords;
      keywordVolumes = parsedKw.volumes;
      keywordWebVolumes = parsedKw.webVolumes;
      keywordCpc = parsedKw.cpc;
      keywordsTruncated = totalParsed > parsedKw.keywords.length ? { saved: parsedKw.keywords.length, total: totalParsed } : null;
    } else if (likeApp) {
      keywords = likeApp.keywords.slice(0, maxKeywords);
      keywordVolumes = { ...(likeApp.keywordVolumes || {}) };
      keywordWebVolumes = { ...(likeApp.keywordWebVolumes || {}) };
      keywordCpc = { ...(likeApp.keywordCpc || {}) };
      keywordsTruncated = likeApp.keywords.length > keywords.length ? { saved: keywords.length, total: likeApp.keywords.length } : null;
    } else {
      keywords = []; keywordVolumes = {}; keywordWebVolumes = {}; keywordCpc = {}; keywordsTruncated = null;
    }
    const coverageKeywords = !hasOwnKeywords && likeApp
      ? [...new Set([...(likeApp.coverageKeywords || []), ...likeApp.keywords])].slice(0, MAX_COVERAGE_KEYWORDS)
      : undefined;

    const app: TrackedApp = {
      key, store: parsed.store, appId: meta?.appId || parsed.appId, country, lang,
      title: meta?.title || parsed.appId,
      developer: meta?.developer || null,
      developerId: meta?.developerId || null,
      icon: meta?.icon || null,
      url: meta?.url || null,
      genreId: meta?.genreId || null,
      keywords, keywordVolumes, keywordWebVolumes, keywordCpc,
      ...(coverageKeywords ? { coverageKeywords } : {}),
      ...(likeApp ? { competitorOf: likeApp.key } : {}),
      addedAt: new Date().toISOString(),
    };
    cfg.apps.push(app);
    saveConfig(cfg, userId);
    // A metadata-fetch failure (title/icon/developer — a transient store
    // hiccup) does NOT mean the app can't be searched for; store.appId,
    // country and lang all came from the parsed input, independent of
    // meta. Skipping the check here too used to leave a newly-added app
    // silently stuck at "not checked yet" until the next nightly cron (up
    // to 24h later) — with no error visible beyond a one-time toast about
    // the listing, which said nothing about ranks never having run.
    const checkError = await checkAfterEdit(app, userId);
    // Competitor add with no manual keyword paste: go find this rival's own
    // keyword universe in the background too, so nothing further needs
    // clicking — see queueCompetitorDiscovery's own comment.
    let discoveryQueued = false;
    if (likeApp && !hasOwnKeywords) { queueCompetitorDiscovery(app, userId, likeApp); discoveryQueued = true; }
    return json({ ok: true, metaError, checkError, keywordsTruncated, discoveryQueued, ...statePayload(userId) });
  }

  if (action === 'remove-app') {
    const key = String(body.key || '');
    // A guest can only remove a COMPETITOR of an app shared with them —
    // never the primary app itself (that's the owner's own tracked app,
    // not something a share grants control over).
    if (t.readOnly) {
      const target = cfg.apps.find((a) => a.key === key);
      if (!target) return json({ error: 'App not found.' }, 404);
      if (!target.competitorOf || !appAllowed(target.competitorOf)) {
        return json({ error: 'A shared view can only remove a competitor from an app shared with you.' }, 403);
      }
    }
    const before = cfg.apps.length;
    cfg.apps = cfg.apps.filter((a) => a.key !== key);
    if (cfg.apps.length === before) return json({ error: 'App not found.' }, 404);
    saveConfig(cfg, userId);
    // Drop any read-only shares of this app too — otherwise re-adding the
    // same app later would silently restore a guest's access to it.
    if (userId) { try { deleteGrantsForApp(userId, key); } catch { /* grants are best-effort */ } }
    return json({ ok: true, ...statePayload(userId) });
  }

  // Sets/clears which app THIS app is a competitor for, after the fact —
  // covers apps added before the "this is a competitor for X" picker
  // existed, and lets a wrongly-linked (or unlinked) app be fixed without
  // deleting and re-adding it. This link is what scopes an app into a
  // single primary app's Compare tab instead of showing up for every app
  // in the account (see comparableApps on the client).
  if (action === 'set-check-window') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app) return json({ error: 'App not found.' }, 404);
    const raw = String(body.window || '').trim();
    if (!raw) {
      delete app.checkWindow;
    } else {
      const m = /^(\d{1,2})-(\d{1,2})$/.exec(raw);
      if (!m) return json({ error: 'Invalid window — expected "startHour-endHour", e.g. "0-4".' }, 400);
      const startHour = Number(m[1]), endHour = Number(m[2]);
      if (startHour > 23 || endHour > 24) return json({ error: 'Hours must be 0-23 (end may be 24).' }, 400);
      app.checkWindow = { startHour, endHour };
    }
    // Optional second half of the same form: the per-tick (= per-hour) store
    // request cap. Sent together so one Save applies the whole schedule.
    if (body.hourlyCap !== undefined) {
      const raw = String(body.hourlyCap).trim();
      if (!raw) {
        delete app.hourlyRequestCap;
      } else {
        const cap = Number(raw);
        if (!Number.isFinite(cap) || cap < 10 || cap > 2000) {
          return json({ error: 'Searches per hour must be between 10 and 2000 (or blank for no cap).' }, 400);
        }
        app.hourlyRequestCap = Math.floor(cap);
      }
    }
    // Third, optional part of the same form: confine the big All Keywords
    // batch to weekends only for this app. Never touches the daily-tracked
    // list, which is checked every day regardless — see coverageWeekendsOnly
    // in types.ts.
    if (body.coverageWeekendsOnly !== undefined) {
      if (body.coverageWeekendsOnly) app.coverageWeekendsOnly = true;
      else delete app.coverageWeekendsOnly;
    }
    saveConfig(cfg, userId);
    return json({ ok: true, ...statePayload(userId) });
  }

  if (action === 'save-quality-metrics') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app) return json({ error: 'App not found.' }, 404);
    if (t.readOnly && !appAllowed(app.key)) return json({ error: 'That app is not shared with you.' }, 403);
    const { points, errors } = parseQualityMetricsInput(String(body.text || ''));
    if (points.length) mergeQualityMetrics(app.key, points, userId);
    return json({ ok: true, saved: points.length, errors, ...statePayload(userId) });
  }

  if (action === 'set-competitor-of') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app) return json({ error: 'App not found.' }, 404);
    const target = String(body.competitorOf || '');
    if (!target) {
      // Unlinking PROMOTES this app to one of your own, so it starts
      // consuming a plan slot. Without this check the limit could be walked
      // straight past: add rivals freely, then unlink them one by one.
      if (!countsAgainstPlan(app, cfg.apps)) {
        const owned = cfg.apps.filter((a) => countsAgainstPlan(a, cfg.apps)).length;
        if (owned >= maxApps) {
          return json({ error: `Your plan tracks up to ${maxApps} of your own apps, and you're at the limit. Remove one before converting this competitor into your own app.` }, 400);
        }
      }
      delete app.competitorOf;
    } else {
      if (target === app.key) return json({ error: 'An app cannot be a competitor for itself.' }, 400);
      if (!cfg.apps.some((a) => a.key === target)) return json({ error: 'Target app not found.' }, 404);
      if (app.competitorOf !== target) {
        const siblings = cfg.apps.filter((a) => a.key !== app.key && a.competitorOf === target).length;
        if (siblings >= maxCompetitors) {
          return json({ error: `That app already has ${maxCompetitors} competitors. Remove one from it first.` }, 400);
        }
      }
      // Always link to the chain's top-level app. The UI only offers
      // top-level targets, but the API must hold the same invariant —
      // links that formed chains (A→B→C) or loops (A→B→A) are what made
      // apps disappear from the sidebar. The app's own current link is
      // cleared BEFORE resolving so the walk reflects the state the new
      // link would create — with an already-saved loop in the data, a walk
      // through the old link circles back to the target and the loop
      // check never fires (restored on rejection; overwritten on success).
      const oldLink = app.competitorOf;
      delete app.competitorOf;
      const primary = resolvePrimary(cfg, target);
      if (!primary || primary.key === app.key) {
        if (oldLink !== undefined) app.competitorOf = oldLink;
        return json({ error: `That app is already a competitor of this one — a competitor link can't go both ways. Unlink it first if you meant it the other way round.` }, 400);
      }
      app.competitorOf = primary.key;
    }
    saveConfig(cfg, userId);
    return json({ ok: true, ...statePayload(userId) });
  }

  if (action === 'set-keywords' || action === 'add-keywords') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app) return json({ error: 'App not found.' }, 404);
    if (t.readOnly && !appAllowed(app.key)) return json({ error: 'That app is not shared with you.' }, 403);
    // Only meaningful for a full replace — 'add-keywords' (the Discovery
    // "track selected" flow) already reports its own more precise
    // before/after count client-side, which correctly excludes keywords
    // skipped for already being tracked (not truncated by the cap).
    const totalParsed = action === 'set-keywords' ? parseKeywordsWithThreeValues(body.keywords, Infinity).keywords.length : 0;
    const incoming = parseKeywordsWithThreeValues(body.keywords, maxKeywords);
    app.keywords = action === 'add-keywords'
      ? [...app.keywords, ...incoming.keywords.filter((k) => !app.keywords.includes(k))].slice(0, maxKeywords)
      : incoming.keywords;
    app.keywordVolumes = { ...(app.keywordVolumes || {}), ...incoming.volumes };
    app.keywordWebVolumes = { ...(app.keywordWebVolumes || {}), ...incoming.webVolumes };
    app.keywordCpc = { ...(app.keywordCpc || {}), ...incoming.cpc };
    saveConfig(cfg, userId);
    // 'skipCheck' is the "Save only" button — a plain list edit (adding or
    // removing a keyword) shouldn't force a full live re-check of every
    // other keyword in the list just to persist the edit. The nightly cron
    // (or an explicit "Save & check ranks" / "Check all keyword rankings"
    // click) still covers getting fresh ranks.
    const checkError = body.skipCheck ? undefined : await checkAfterEdit(app, userId);
    const keywordsTruncated = action === 'set-keywords' && totalParsed > app.keywords.length
      ? { saved: app.keywords.length, total: totalParsed } : null;
    return json({ ok: true, checkError, keywordsTruncated, ...statePayload(userId) });
  }

  if (action === 'curate-daily-keywords') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app) return json({ error: 'App not found.' }, 404);
    if (!(app.coverageKeywords || []).length) return json({ error: 'No coverage list to curate from — add one under Settings first.' }, 400);
    const coverageSnaps = loadCoverageSnapshots(30, userId);
    const curated = curateTopKeywords(app, coverageSnaps, maxKeywords, 30);
    if (!curated.length) return json({ error: 'No check history yet for this coverage list — run "Check all keyword rankings" at least once first, then try again.' }, 400);
    // Preview-only: hand back the list for review, touch nothing. The
    // client fills the (still-editable) daily-keywords textarea with it —
    // saving it for real is still the same explicit "Save keywords & check
    // ranks" click as any other edit to that box, not a second silent write.
    if (body.preview) return json({ ok: true, curated: { before: app.keywords.length, list: curated } });
    const before = app.keywords.length;
    app.keywords = curated;
    saveConfig(cfg, userId);
    const checkError = await checkAfterEdit(app, userId);
    return json({ ok: true, checkError, curated: { before, after: curated.length }, ...statePayload(userId) });
  }

  if (action === 'discover') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app) return json({ error: 'App not found.' }, 404);
    // Only apps EXPLICITLY linked to this one via competitorOf are mined —
    // matching on store+country alone pulled in every other app in the
    // whole account (every client's own apps, every client's competitors),
    // which is wrong once an account manages more than one client's apps.
    const siblings = cfg.apps.filter((a) => a.key !== app.key && (a.competitorOf === app.key || app.competitorOf === a.key));
    try {
      const result = await discoverKeywords(app, 120, siblings);
      return json({ ok: true, discovery: result });
    } catch (e) {
      return json({ error: `Discovery failed: ${e instanceof Error ? e.message : String(e)}` }, 502);
    }
  }

  if (action === 'estimate-volumes') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app) return json({ error: 'App not found.' }, 404);
    const volumes = app.keywordVolumes || {};
    const all = [...new Set([...app.keywords, ...(app.coverageKeywords || [])].map((k) => k.toLowerCase()))];
    const missing = all.filter((k) => volumes[k] == null);
    if (!missing.length) return json({ ok: true, note: 'Every keyword already has a volume.', ...statePayload(userId) });
    // ~3 requests + politeness delay per keyword against an unofficial
    // endpoint — cap per call so the HTTP request finishes well inside any
    // proxy timeout; the button just gets clicked again for the rest.
    const batch = missing.slice(0, 25);
    const scores = await fetchTrendsScores(batch, app.country.toUpperCase());
    let filled = 0;
    for (const [kw, s] of scores) if (s != null) { volumes[kw] = s; filled++; }
    app.keywordVolumes = volumes;
    saveConfig(cfg, userId);
    const left = missing.length - batch.length;
    const note = filled === 0
      ? 'No estimates came back this run — try again in a few minutes.'
      : `Estimated ${filled} of ${batch.length} keywords.${left > 0 ? ` ${left} keywords still missing — click again to continue.` : ''}`;
    return json({ ok: true, note, ...statePayload(userId) });
  }

  if (action === 'set-coverage-keywords' || action === 'add-coverage-keywords') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app) return json({ error: 'App not found.' }, 404);
    if (t.readOnly && !appAllowed(app.key)) return json({ error: 'That app is not shared with you.' }, 403);
    // Captured before any mutation below, so it's easy to tell afterward
    // which keywords in the saved list are actually new. Unlike the daily
    // list (set-keywords/add-keywords), this handler used to never check
    // anything itself: a freshly pasted
    // keyword sat with a saved volume but no rank, no row in the All
    // Keywords table, and no slot in any group tab, until the nightly cron
    // or a manual "Check all keyword rankings" click reached it — which
    // read as "my paste didn't do anything" even though it had saved fine.
    const previousKeywords = new Set(app.coverageKeywords || []);
    // Parsed once uncapped just to detect + report truncation — hitting the
    // 2000 hard cap used to silently drop whatever didn't fit, with nothing
    // telling the owner which keywords from their paste never made it in.
    const totalParsed = parseKeywordsWithThreeValues(body.keywords, Infinity).keywords;
    const parsedCov = parseKeywordsWithThreeValues(body.keywords, MAX_COVERAGE_KEYWORDS);
    let coverageTruncated: { pasted: number; added: number; dropped: string[] } | null = null;
    // 'set' replaces the whole list (the Settings "edit the full list" box);
    // 'add' merges in — pasting a fresh batch of keyword research shouldn't
    // require re-pasting every keyword already tracked just to avoid
    // dropping them, which is exactly the shape of mistake a full replace
    // silently invites.
    if (action === 'add-coverage-keywords') {
      const existing = app.coverageKeywords || [];
      // Existing keywords are listed first into the Set, so only newly
      // pasted ones can ever fall past the cap — an already-tracked keyword
      // never gets silently bumped off by a fresh paste.
      const merged = [...new Set([...existing, ...parsedCov.keywords])];
      app.coverageKeywords = merged.slice(0, MAX_COVERAGE_KEYWORDS);
      const kept = new Set(app.coverageKeywords);
      const dropped = totalParsed.filter((k) => !kept.has(k));
      if (dropped.length) coverageTruncated = { pasted: totalParsed.length, added: totalParsed.length - dropped.length, dropped };
    } else {
      app.coverageKeywords = parsedCov.keywords;
      if (totalParsed.length > parsedCov.keywords.length) {
        coverageTruncated = { pasted: totalParsed.length, added: parsedCov.keywords.length, dropped: totalParsed.slice(MAX_COVERAGE_KEYWORDS) };
      }
    }
    app.keywordVolumes = { ...(app.keywordVolumes || {}), ...parsedCov.volumes };
    app.keywordWebVolumes = { ...(app.keywordWebVolumes || {}), ...parsedCov.webVolumes };
    app.keywordCpc = { ...(app.keywordCpc || {}), ...parsedCov.cpc };
    saveConfig(cfg, userId);
    // Best-effort immediate check of just the newly added keywords, time-
    // boxed so this save never hangs waiting on a huge list — mirrors
    // checkAfterEdit's "show real ranks right away" behavior for the daily
    // list. Prioritizing the fresh keywords means even a big existing
    // coverage list doesn't crowd out the ones the owner is actually
    // waiting to see; whatever doesn't fit in the time budget still shows
    // up the same way it always did, via the nightly check or a manual
    // "Check all keyword rankings" click.
    const freshlyAdded = app.coverageKeywords.filter((kw) => !previousKeywords.has(kw));
    // newCount rides along separately from checkedNow: the batch is
    // prioritized to check these new keywords FIRST, but if the time budget
    // has room left over it keeps going into the rest of today's backlog —
    // checkedNow can legitimately be larger than freshlyAdded.length, and
    // reporting that raw number back to the owner as "N new keywords
    // checked" would overstate it on an account with older unchecked
    // keywords sitting in the same list.
    let coverageCheckProgress: (Awaited<ReturnType<typeof checkCoverageBatch>> & { newCount: number }) | null = null;
    if (freshlyAdded.length) {
      try {
        const progress = await withTenantLock(userId || '__internal__', () =>
          checkCoverageBatch(app, userId, 20000, undefined, undefined, freshlyAdded));
        coverageCheckProgress = { ...progress, newCount: freshlyAdded.length };
      } catch { /* best-effort — the save itself already succeeded */ }
    }
    return json({ ok: true, coverageTruncated, coverageCheckProgress, ...statePayload(userId) });
  }

  if (action === 'set-web-volumes') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app) return json({ error: 'App not found.' }, 404);
    if (t.readOnly && !appAllowed(app.key)) return json({ error: 'That app is not shared with you.' }, 403);
    // Reuses the same "keyword, volume" paste parser as the other keyword
    // boxes, but only the volumes are kept — this is a companion number
    // for keywords already tracked elsewhere, not a third place new
    // keywords can be added from, so always merges and never touches
    // `keywords`/`coverageKeywords`.
    const parsedWeb = parseKeywordsWithVolumes(body.keywords, MAX_COVERAGE_KEYWORDS);
    app.keywordWebVolumes = { ...(app.keywordWebVolumes || {}), ...parsedWeb.volumes };
    saveConfig(cfg, userId);
    return json({ ok: true, ...statePayload(userId) });
  }

  if (action === 'set-csl-titles') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app) return json({ error: 'App not found.' }, 404);
    if (t.readOnly && !appAllowed(app.key)) return json({ error: 'That app is not shared with you.' }, 403);
    // One title per line. A handful of named listing variants, not a
    // keyword list — capped far lower than MAX_COVERAGE_KEYWORDS since a
    // real CSL count in the dozens, not thousands, and a huge paste here is
    // almost certainly the wrong box.
    const MAX_CSL_TITLES = 50;
    const seen = new Set<string>();
    const titles: string[] = [];
    for (const raw of String(body.titles || '').split(/\r?\n/)) {
      const title = raw.trim();
      if (!title || titles.length >= MAX_CSL_TITLES) continue;
      const key = title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      titles.push(title);
    }
    app.cslTitles = titles;
    saveConfig(cfg, userId);
    return json({ ok: true, ...statePayload(userId) });
  }

  if (action === 'set-csl-keyword-tags') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app) return json({ error: 'App not found.' }, 404);
    if (t.readOnly && !appAllowed(app.key)) return json({ error: 'That app is not shared with you.' }, 403);
    // Manually declares which CSL a keyword targets, for the CSL visibility
    // report (see cslKeywordList) — covers a keyword that hasn't surfaced a
    // matchedTitle hit yet, or never will. One "keyword | CSL title" pair
    // per line, same pipe-separated shape as nothing else on this page, so
    // it's deliberate: a plain comma/newline keyword box would have no way
    // to carry the second field.
    const MAX_TAGS = 500;
    const tags: Record<string, string> = {};
    for (const raw of String(body.tags || '').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || Object.keys(tags).length >= MAX_TAGS) continue;
      const idx = line.indexOf('|');
      if (idx === -1) continue;
      const kw = line.slice(0, idx).trim().toLowerCase();
      const csl = line.slice(idx + 1).trim();
      if (!kw || !csl) continue;
      tags[kw] = csl;
    }
    app.cslKeywordTags = tags;
    saveConfig(cfg, userId);
    return json({ ok: true, ...statePayload(userId) });
  }

  if (action === 'set-report-emails') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app) return json({ error: 'App not found.' }, 404);
    if (t.readOnly && !appAllowed(app.key)) return json({ error: 'That app is not shared with you.' }, 403);
    const raw = String(body.reportEmails || '').trim();
    const valid = parseReportEmails(raw);
    if (raw && !valid.length) return json({ error: 'That doesn\'t look like a valid email address.' }, 400);
    app.reportEmails = valid.join(', ');
    saveConfig(cfg, userId);
    return json({ ok: true, ...statePayload(userId) });
  }

  // Search-interest context for the Overview's "Why is X ahead of you?" card: the app's
  // top-volume keywords with their 4-week change and seasonal position. Unofficial Google
  // Trends under the hood (see trends.ts), so every failure degrades to a per-keyword
  // error; results are cached for 3 days so opening the Overview never hammers it.
  if (action === 'search-trends') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app || !appAllowed(app.key)) return json({ error: 'App not found.' }, 404);
    const vols = app.keywordVolumes || {};
    const pool = [...new Set([...(app.keywords || []), ...(app.coverageKeywords || [])])];
    const picks = pool.sort((a, b) => (vols[b.toLowerCase()] ?? 0) - (vols[a.toLowerCase()] ?? 0)).slice(0, 3);
    const geo = (app.country || 'us').toUpperCase();
    const cache = loadTrendsCache(userId);
    const TTL = 3 * 86400000;
    let dirty = false;
    const keywords: Record<string, unknown>[] = [];
    for (const kw of picks) {
      const ck = `${geo}|${kw.toLowerCase()}`;
      let entry = cache[ck];
      if (!entry || Date.now() - Date.parse(entry.fetchedAt) > TTL) {
        try {
          const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timed out')), 12000));
          const points = await Promise.race([fetchTrendsSeries(kw, geo), timeout]);
          if (points.length) { entry = { fetchedAt: new Date().toISOString(), points }; cache[ck] = entry; dirty = true; }
          await new Promise((r) => setTimeout(r, 600)); // politeness delay — unofficial endpoint
        } catch (e) {
          if (!entry) { keywords.push({ keyword: kw, error: e instanceof Error ? e.message : String(e) }); continue; }
          // an older cached series beats no answer
        }
      }
      const sum = entry ? summarizeTrend(entry.points) : null;
      keywords.push(sum ? { keyword: kw, ...sum } : { keyword: kw, error: 'Not enough search data for this keyword.' });
    }
    if (dirty) { try { saveTrendsCache(cache, userId); } catch { /* cache is optional */ } }
    return json({ ok: true, keywords, checkedAt: new Date().toISOString() });
  }

  if (action === 'review-themes') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app) return json({ error: 'App not found.' }, 404);
    try {
      await analyzeReviewThemes(app, userId);
      return json({ ok: true, ...statePayload(userId) });
    } catch (e) {
      const raw = e instanceof Error ? e.message : String(e);
      // A missing ANTHROPIC_API_KEY is a deployment-config problem, not
      // anything a client user did or can fix — showing them the raw
      // "missing API key" message leaks an internal detail they have no use
      // for. Only the admin (who can actually go fix it) sees the real
      // error; everyone else gets a plain, client-safe message.
      const isConfigError = raw.includes('not configured on this deployment');
      const message = isConfigError && !isAdminEmail(locals.user?.email)
        ? 'Review analysis isn’t available right now — please try again later.'
        : raw;
      return json({ error: message }, 502);
    }
  }

  if (action === 'set-alert') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app) return json({ error: 'App not found.' }, 404);
    if (t.readOnly && !appAllowed(app.key)) return json({ error: 'That app is not shared with you.' }, 403);
    const n = Number(body.alertTopN);
    // Only the thresholds the UI offers — a free-form number here would just
    // be one more thing to explain in the email.
    if ([10, 30, 100].includes(n)) app.alertTopN = n;
    else delete app.alertTopN;
    saveConfig(cfg, userId);
    return json({ ok: true, ...statePayload(userId) });
  }

  if (action === 'check-coverage') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app) return json({ error: 'App not found.' }, 404);
    if (!(app.coverageKeywords || []).length) return json({ error: 'Save a coverage keyword list first.' }, 400);
    const already = isAdmin ? null : coverageAlreadyCheckedToday(app, userId);
    if (already) {
      return json({ ok: true, note: `Coverage was already checked today (${new Date(already).toLocaleString()}) — the next automatic check runs tonight.`, ...statePayload(userId) });
    }
    // One time-bounded batch per call (well under any browser/proxy
    // timeout) — the client calls this repeatedly, showing progress, until
    // `coverageProgress.done` comes back true. This is what makes a
    // hundreds-strong coverage list actually finish instead of the whole
    // request timing out silently.
    // Serialized per tenant (see lock.ts): this app's coverage snapshot file
    // is SHARED across every app the tenant tracks, so this must never run
    // concurrently with the nightly/admin check or another manual click —
    // whichever saved last would silently erase the other's results.
    let progress;
    try { progress = await withTenantLock(userId || '__internal__', () => checkCoverageBatch(app, userId, 20000)); }
    catch (e) { return json({ error: `Coverage check failed: ${e instanceof Error ? e.message : String(e)}` }, 502); }
    return json({ ok: true, coverageProgress: progress, ...statePayload(userId) });
  }

  if (action === 'add-annotation') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app) return json({ error: 'App not found.' }, 404);
    if (t.readOnly && !appAllowed(app.key)) return json({ error: 'That app is not shared with you.' }, 403);
    const date = String(body.date || '').trim();
    if (Number.isNaN(Date.parse(date))) return json({ error: 'Enter a valid date.' }, 400);
    const type = body.type === 'paid' ? 'paid' : 'experiment';
    const label = String(body.label || '').trim().slice(0, 200);
    if (!label) return json({ error: 'Describe what you changed (or the paid push you ran).' }, 400);
    // Optional: the specific keywords this change targeted, so the impact
    // read can be scoped to them (see keywordAnnotationImpact) instead of
    // only the whole-app average, which a handful of keyword edits barely
    // moves. Reuses the same parser as the keyword-list boxes elsewhere —
    // comma/newline separated, lowercased, deduped.
    const keywords = parseKeywordsWithVolumes(body.keywords, 40).keywords;
    const addedBy = locals.user?.email ? locals.user.email.toLowerCase() : undefined;
    const annotation: Annotation = { id: randomUUID(), date, type, label, ...(keywords.length ? { keywords } : {}), ...(addedBy ? { addedBy } : {}) };
    app.annotations = [...(app.annotations || []), annotation];
    saveConfig(cfg, userId);
    return json({ ok: true, ...statePayload(userId) });
  }

  if (action === 'remove-annotation') {
    const app = cfg.apps.find((a) => a.key === String(body.key || ''));
    if (!app) return json({ error: 'App not found.' }, 404);
    if (t.readOnly && !appAllowed(app.key)) return json({ error: 'That app is not shared with you.' }, 403);
    app.annotations = (app.annotations || []).filter((a) => a.id !== String(body.id || ''));
    saveConfig(cfg, userId);
    return json({ ok: true, ...statePayload(userId) });
  }

  if (action === 'check') {
    const key = body.key ? String(body.key) : null;
    const targets = key ? cfg.apps.filter((a) => a.key === key) : cfg.apps;
    if (!targets.length) return json({ error: key ? 'App not found.' : 'No apps tracked yet — add one first.' }, 400);

    // Best-effort backfill for apps tracked before developerId existed, or
    // missing genreId (see backfillGenreId's own comment — without it, the
    // category chart silently compares against the store's overall chart
    // instead of this app's own category). Never blocks the check itself
    // on failure, and runs here too so a manual "Check now" self-heals
    // immediately instead of only on the next scheduled nightly run.
    let backfilled = false;
    for (const a of targets) {
      try { if (await backfillDeveloperId(a)) backfilled = true; } catch { /* best-effort */ }
      try { if (await backfillGenreId(a)) backfilled = true; } catch { /* best-effort */ }
      try { if (await refreshListingMeta(a)) backfilled = true; } catch { /* best-effort */ }
    }
    if (backfilled) saveConfig(cfg, userId);

    if (key) {
      const already = isAdmin ? null : alreadyCheckedToday(targets[0].key, userId);
      if (already) {
        return json({ ok: true, note: `Already checked today (${new Date(already).toLocaleString()}) — the next automatic check runs tonight.`, ...statePayload(userId) });
      }
      // Serialized per tenant (see lock.ts) — this app's daily snapshot file
      // is SHARED across every app the tenant tracks, so this must never
      // race the nightly/admin check or another manual click for the same
      // account, or whichever save lands last silently erases the other's
      // freshly-checked keywords.
      try { await withTenantLock(userId || '__internal__', () => checkOne(targets[0], userId)); }
      catch (e) { return json({ error: `Check failed: ${e instanceof Error ? e.message : String(e)}` }, 502); }
      // Best-effort — same reasoning as checkAfterEdit: without this, the
      // Trends tab's rating chart only gets a fresh point once a day from
      // the nightly cron, even right after a manual check.
      try { await checkRating(targets[0], userId); } catch { /* best-effort */ }
      return json({ ok: true, ...statePayload(userId) });
    }

    // "Check all" only re-checks apps NOT already checked today; already-done
    // ones are silently skipped (not an error) so this button is always safe
    // to click without doubling up on live store hits for the whole day.
    const due = isAdmin ? targets : targets.filter((a) => !alreadyCheckedToday(a.key, userId));
    if (!due.length) {
      return json({ ok: true, note: 'Every app was already checked today — the next automatic check runs tonight.', ...statePayload(userId) });
    }
    try { await withTenantLock(userId || '__internal__', () => runCheck(due, userId)); }
    catch (e) { return json({ error: `Check failed: ${e instanceof Error ? e.message : String(e)}` }, 502); }
    for (const a of due) { try { await checkRating(a, userId); } catch { /* best-effort */ } }
    const skipped = targets.length - due.length;
    return json({ ok: true, note: skipped ? `Checked ${due.length} app(s) — ${skipped} already checked today were skipped.` : undefined, ...statePayload(userId) });
  }

  return json({ error: `Unknown action "${action}".` }, 400);
};
