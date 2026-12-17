// Rank Tracker — pure ranking/trend engine. No network, no filesystem:
// everything here takes data in and returns data out, so it is unit-testable
// (see scripts/validate-rank.ts) and independent of which store the data
// came from.
import type { AppRankResult, KeywordRank, KeywordTrend, ListingChange, ListingVersion, QualityMetricPoint, RankSnapshot, RatingHistoryPoint, TrackedApp } from './types';
import type { SearchHit } from './fetch';

/** 1-based position of `appId` in an ordered result list; null = not present. */
export function findPosition(appId: string, results: { appId: string }[]): number | null {
  const idx = results.findIndex((r) => r.appId === appId);
  return idx === -1 ? null : idx + 1;
}

export function keywordRank(appId: string, keyword: string, results: SearchHit[], depth: number): KeywordRank {
  const position = findPosition(appId, results);
  return {
    keyword,
    position,
    depth,
    top: results.slice(0, 3).map((r) => ({ appId: r.appId, title: r.title })),
    // The exact title the store served for THIS app's own hit — see
    // TrackedApp.cslTitles for why this can be a Custom Store Listing's
    // title rather than the main listing's.
    matchedTitle: position != null ? results[position - 1].title : null,
  };
}

export const todayKey = (d = new Date()) => d.toISOString().slice(0, 10);

/** IST is UTC+5:30 and has no DST, so a fixed offset is exact here. */
const IST_OFFSET_MS = 5.5 * 3600 * 1000;
export const istParts = (now: Date) => {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return { hour: ist.getUTCHours(), day: ist.getUTCDay() }; // day: 0=Sun, 6=Sat
};

/**
 * Is this app allowed to be checked right now?
 *
 * Apps are staggered into separate IST hour windows (see TrackedApp.checkWindow)
 * so a portfolio doesn't fire every keyword search at the store simultaneously
 * — concurrent bursts are what trigger the rate-limiting that surfaces the next
 * morning as "most keyword rankings not checked or failed".
 *
 * Two deliberate escape hatches:
 *  - No window set → always allowed (unchanged behaviour for existing apps).
 *  - Weekends → all windows ignored, so a list too big to finish inside a
 *    4-hour weekday slot can use the whole day to catch up.
 *
 * A window may wrap past midnight (e.g. 22→2), handled below.
 */
export function isWithinCheckWindow(app: TrackedApp, now = new Date()): boolean {
  const w = app.checkWindow;
  if (!w) return true;
  const { hour, day } = istParts(now);
  if (day === 0 || day === 6) return true; // weekend: no staggering needed
  if (w.startHour === w.endHour) return true; // degenerate/full-day window
  return w.startHour < w.endHour
    ? hour >= w.startHour && hour < w.endHour
    : hour >= w.startHour || hour < w.endHour; // wraps past midnight
}

/**
 * Trend rows for one app: latest snapshot vs the previous one, with best-ever
 * position and a compact oldest→newest history for sparklines.
 * `snapshots` must be sorted oldest→newest. `keywordList` defaults to the
 * app's plan-limited tracked keywords, but the coverage view passes the full
 * keyword universe (against coverage snapshots) to build the same kind of
 * rows for every keyword the owner cares about, not just the daily-tracked
 * subset.
 */
export function keywordTrends(app: TrackedApp, snapshots: RankSnapshot[], historyDays = 30, keywordList: string[] = app.keywords): KeywordTrend[] {
  const perSnap = snapshots.map((s) => s.apps.find((a) => a.key === app.key) || null);
  // Paired 1:1 with `history` below (both sliced from the same `snapshots`
  // array with the same `-historyDays`) — callers must zip history[i] with
  // THIS array, not with overviewSeries' `days` (which drops any day the
  // app wasn't checked at all). Using overviewSeries' days instead silently
  // shifts every point after the first gap onto the wrong date, which is
  // exactly what made the keyword history chart look like it was lagging.
  const histDateKeys = snapshots.slice(-historyDays).map((s) => s.dateKey);
  // "Latest" means the newest day THIS APP was actually checked — not simply
  // the newest snapshot file. Apps run in staggered windows, so a snapshot
  // written at 06:00 for the app whose window just closed holds no row for an
  // app whose window opens at 07:00. Taking the last file therefore reported
  // that app as having no data at all, while overviewSeries (which skips days
  // an app has no row) still showed its real numbers — two different days on
  // one card, the empty half looking like a total ranking collapse.
  const checkedDays = perSnap.filter((r): r is AppRankResult => r !== null);
  const latest = checkedDays.length ? checkedDays[checkedDays.length - 1] : null;
  const prev = checkedDays.length > 1 ? checkedDays[checkedDays.length - 2] : null;

  return keywordList.map((kw) => {
    const find = (r: AppRankResult | null) => r?.keywords.find((k) => k.keyword === kw) || null;
    const cur = find(latest);
    const before = find(prev);
    const history = perSnap.slice(-historyDays).map((r) => find(r)?.position ?? null);
    const ranked = history.filter((p): p is number => p !== null);
    return {
      keyword: kw,
      position: cur?.position ?? null,
      prevPosition: before?.position ?? null,
      // Unranked→ranked and ranked→unranked transitions have no numeric delta;
      // the UI renders those as "new" / "out".
      delta: cur?.position != null && before?.position != null ? before.position - cur.position : null,
      best: ranked.length ? Math.min(...ranked) : null,
      history,
      dateKeys: histDateKeys,
      top: cur?.top ?? [],
      matchedTitle: cur?.matchedTitle ?? null,
      // cur is null both when the keyword was searched and ranked beyond
      // depth, AND when it was never included in the latest check at all
      // (just added, or a coverage list too large for the on-demand button,
      // still waiting on the nightly cron) — this tells those two apart.
      checked: cur !== null,
      error: cur?.error,
    };
  });
}

/**
 * Which keywords belong to a given Custom Store Listing (CSL), for the CSL
 * visibility report — the union of two sources: OBSERVED (the store search
 * actually matched this app under that title for the keyword at some point
 * in the window, see KeywordRank.matchedTitle) and DECLARED (manually
 * tagged via TrackedApp.cslKeywordTags, for a keyword that hasn't surfaced
 * a match yet, or never will but is still targeted at that listing).
 * Scans the app's full keyword universe (daily + coverage) against every
 * recent snapshot, not just the latest, since a keyword can rank under a
 * CSL one day and the main listing another.
 */
export function cslKeywordList(app: TrackedApp, snapshots: RankSnapshot[], cslTitle: string, historyDays = 30): string[] {
  const norm = (s: string) => (s || '').trim().toLowerCase();
  const target = norm(cslTitle);
  const universe = Array.from(new Set([...(app.keywords || []), ...(app.coverageKeywords || [])]));
  const tagged = new Set(
    Object.entries(app.cslKeywordTags || {})
      .filter(([, v]) => norm(v) === target)
      .map(([k]) => norm(k)),
  );
  const observed = new Set<string>();
  for (const snap of snapshots.slice(-historyDays)) {
    const row = snap.apps.find((a) => a.key === app.key);
    if (!row) continue;
    for (const k of row.keywords) {
      if (k.matchedTitle && norm(k.matchedTitle) === target) observed.add(norm(k.keyword));
    }
  }
  return universe.filter((kw) => tagged.has(norm(kw)) || observed.has(norm(kw)));
}

/** Chart position trend (same shape logic as keywords, for the top-chart row). */
export function chartTrend(app: TrackedApp, snapshots: RankSnapshot[], historyDays = 30): {
  chart: string | null; position: number | null; delta: number | null; history: (number | null)[]; dateKeys: string[]; error?: string; depth: number | null;
} {
  const perSnap = snapshots.map((s) => s.apps.find((a) => a.key === app.key) || null);
  // "Latest" means the newest day THIS APP was actually checked — not simply
  // the newest snapshot file. Apps run in staggered windows, so a snapshot
  // written at 06:00 for the app whose window just closed holds no row for an
  // app whose window opens at 07:00. Taking the last file therefore reported
  // that app as having no data at all, while overviewSeries (which skips days
  // an app has no row) still showed its real numbers — two different days on
  // one card, the empty half looking like a total ranking collapse.
  const checkedDays = perSnap.filter((r): r is AppRankResult => r !== null);
  const latest = checkedDays.length ? checkedDays[checkedDays.length - 1] : null;
  const prev = checkedDays.length > 1 ? checkedDays[checkedDays.length - 2] : null;
  const cur = latest?.topChart?.position ?? null;
  const before = prev?.topChart?.position ?? null;
  return {
    chart: latest?.topChart?.chart ?? null,
    // How many chart entries were ACTUALLY compared against. The store's
    // chart endpoint routinely returns far fewer rows than requested, so
    // "not in the chart" can really mean "not in the top 50" while the UI
    // implies the full 200 was checked — a materially different claim, and
    // the difference between "we're not ranking" and "we didn't look far
    // enough". Surfaced so the UI can state the real number it verified.
    depth: latest?.topChart?.depth ?? null,
    position: cur,
    delta: cur != null && before != null ? before - cur : null,
    history: perSnap.slice(-historyDays).map((r) => r?.topChart?.position ?? null),
    dateKeys: snapshots.slice(-historyDays).map((s) => s.dateKey),
    // checkApp records a failed top-chart fetch as AppRankResult.error rather
    // than throwing (a chart hiccup must never block keyword checks) — but
    // that left the failure completely silent here: `topChart: null` reads
    // identically to "checked, confirmed not in the chart", so a PERSISTENT
    // fetch failure (bad category id, rate limit) looked exactly like a real
    // "not ranked" result forever. Surface it so the UI can tell the two
    // apart instead of reporting a confident false negative.
    error: latest?.error,
  };
}

/* ------------------------- overview (App Radar view) ------------------------- */

/** Ordered rank buckets for the distribution chart. Anything deeper is "Unranked". */
export const RANK_BUCKETS = [
  { label: 'Top 1', min: 1, max: 1 },
  { label: 'Top 2–3', min: 2, max: 3 },
  { label: 'Top 4–10', min: 4, max: 10 },
  { label: 'Top 11–30', min: 11, max: 30 },
  { label: 'Top 31–100', min: 31, max: 100 },
  { label: 'Top 101–200', min: 101, max: 200 },
] as const;

/** Index into RANK_BUCKETS, or -1 for unranked/not found. */
export function bucketIndex(position: number | null): number {
  if (position == null) return -1;
  return RANK_BUCKETS.findIndex((b) => position >= b.min && position <= b.max);
}

export interface TopCounts { top1: number; top10: number; top30: number; top100: number; }

/** App Radar's headline tiles: how many keywords rank at #1 / top 10 / top 30 / top 100. */
export function topCounts(positions: (number | null)[]): TopCounts {
  const c: TopCounts = { top1: 0, top10: 0, top30: 0, top100: 0 };
  for (const p of positions) {
    if (p == null) continue;
    if (p <= 1) c.top1++;
    if (p <= 10) c.top10++;
    if (p <= 30) c.top30++;
    if (p <= 100) c.top100++;
  }
  return c;
}

/**
 * Search Visibility Score, 0–100: each keyword contributes on a log curve
 * (#1 = 100, #10 ≈ 57, #100 ≈ 13, unranked = 0), averaged over all tracked
 * keywords. Commercial tools additionally weight by keyword search volume —
 * that needs paid data, so here every keyword weighs the same.
 */
export function visibilityScore(positions: (number | null)[]): number {
  if (!positions.length) return 0;
  const pts = positions.map((p) => (p == null || p > 200 ? 0 : 100 * (1 - Math.log(p) / Math.log(201))));
  return Math.round((pts.reduce((a, b) => a + b, 0) / positions.length) * 10) / 10;
}

/**
 * Headline counts derived from a day's bucket array — the bucket edges
 * (1 / 3 / 10 / 30 / 100) line up with the tile thresholds by construction.
 */
export function countsFromBuckets(buckets: number[]): TopCounts {
  const sum = (n: number) => buckets.slice(0, n).reduce((a, b) => a + b, 0);
  return { top1: sum(1), top10: sum(3), top30: sum(4), top100: sum(5) };
}

export interface OverviewDay {
  dateKey: string;
  /** Keyword count per RANK_BUCKETS entry, then unranked as the last element. */
  buckets: number[];
  visibility: number;
  tracked: number;
  /** Keywords whose check FAILED that day (store error), and keywords that
   * weren't searched at all. Neither is counted in `buckets`/`visibility` —
   * see the note in the function body for why that matters. */
  failed: number;
  unchecked: number;
}

/**
 * Merges the daily-tracked and coverage snapshot series into one series per
 * day, so a keyword's result is visible no matter WHICH of the two checks
 * happened to produce it.
 *
 * The two lists overlap: a keyword can sit in both `keywords` (checked every
 * day) and `coverageKeywords` (checked in time-bounded batches that may not
 * reach it for days). Reading only the coverage snapshots — which is what
 * every coverage-scoped view used to do — therefore showed a keyword as
 * unranked/not-checked even when that same keyword had a real, fresh
 * position sitting in the same day's DAILY snapshot. That's the "same
 * keyword ranks in one tab and not the other" bug: not a checking failure,
 * a reading failure.
 *
 * Daily wins on conflict (it's re-checked every day, so it's the fresher
 * signal), matching the precedence already used for `difficulty`.
 */
export function mergeSnapshotSets(coverage: RankSnapshot[], daily: RankSnapshot[]): RankSnapshot[] {
  const byDate = new Map<string, RankSnapshot>();
  // Coverage first so daily overwrites it on conflict.
  for (const source of [coverage, daily]) {
    for (const snap of source) {
      const existing = byDate.get(snap.dateKey);
      if (!existing) {
        byDate.set(snap.dateKey, {
          dateKey: snap.dateKey,
          checkedAt: snap.checkedAt,
          apps: snap.apps.map((a) => ({ ...a, keywords: [...a.keywords] })),
        });
        continue;
      }
      if (snap.checkedAt > existing.checkedAt) existing.checkedAt = snap.checkedAt;
      for (const app of snap.apps) {
        const target = existing.apps.find((a) => a.key === app.key);
        if (!target) { existing.apps.push({ ...app, keywords: [...app.keywords] }); continue; }
        const merged = new Map(target.keywords.map((k) => [k.keyword, k]));
        for (const kw of app.keywords) {
          // Never let an errored row overwrite a good one from the other
          // series — a failed check is exactly the case the other series
          // might have a real answer for.
          const prev = merged.get(kw.keyword);
          if (prev && kw.error && !prev.error) continue;
          merged.set(kw.keyword, kw);
        }
        target.keywords = [...merged.values()];
        if (app.topChart) target.topChart = app.topChart;
        if (app.score != null) target.score = app.score;
        if (app.ratings != null) target.ratings = app.ratings;
      }
    }
  }
  return [...byDate.values()].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}

/** Restricts a snapshot list to an inclusive dateKey range, for the
 * dashboard's custom timeframe picker — `from`/`to` are YYYY-MM-DD strings,
 * either end optional. Snapshots are already sorted oldest→newest (see
 * mergeSnapshotSets), so this is a plain filter, not a re-sort. Returns the
 * input unchanged when neither bound is set, so callers can pass this
 * through unconditionally without a branch at every call site. */
export function snapshotsInRange(snapshots: RankSnapshot[], from?: string | null, to?: string | null): RankSnapshot[] {
  if (!from && !to) return snapshots;
  return snapshots.filter((s) => (!from || s.dateKey >= from) && (!to || s.dateKey <= to));
}

/** Per-day distribution + visibility series for one app (snapshots oldest→newest).
 * `keywordList` defaults to the app's plan-limited tracked keywords, but the
 * coverage overview passes the full keyword universe instead. */
export function overviewSeries(app: TrackedApp, snapshots: RankSnapshot[], days = 30, keywordList: string[] = app.keywords): OverviewDay[] {
  return snapshots.slice(-days).map((s) => {
    const r = s.apps.find((a) => a.key === app.key) || null;
    // Only days on which this app was actually checked produce a bar.
    if (!r) return null;
    const rows = keywordList.map((kw) => r.keywords.find((k) => k.keyword === kw) || null);
    // A keyword whose check ERRORED (store rate-limit/block) has no position,
    // and a keyword that was never searched that day has no row at all —
    // counting either as "Unranked" states a confirmed negative the check
    // never actually established. It also silently drags the visibility
    // score down, so a day the store throttled us looks identical to a day
    // the app genuinely lost rankings. Both are excluded from the buckets
    // and the score, and reported separately so the UI can say so.
    const failed = rows.filter((k) => k && k.error).length;
    const unchecked = rows.filter((k) => !k).length;
    const positions = rows.filter((k) => k && !k.error).map((k) => k!.position ?? null);
    const buckets = new Array(RANK_BUCKETS.length + 1).fill(0);
    for (const p of positions) {
      const i = bucketIndex(p);
      buckets[i === -1 ? RANK_BUCKETS.length : i]++;
    }
    return {
      dateKey: s.dateKey, buckets, visibility: visibilityScore(positions),
      tracked: positions.length, failed, unchecked,
    };
  }).filter((d): d is OverviewDay => d !== null);
}

export interface UniverseSizePoint { dateKey: string; count: number }

/**
 * How many keywords were actually in this app's list on each day it was
 * checked — the REAL historical size, unlike overviewSeries' bucket/tracked
 * count (which applies TODAY's keyword list retroactively to every past
 * day, so it can never show growth). This is what answers "is my keyword
 * universe growing over time" — each snapshot's own keyword-row length,
 * not today's list length re-applied backwards.
 */
export function universeSizeSeries(app: TrackedApp, snapshots: RankSnapshot[], days = 60): UniverseSizePoint[] {
  return snapshots.slice(-days).map((s) => {
    const r = s.apps.find((a) => a.key === app.key) || null;
    if (!r) return null;
    // Prefer the recorded list size. Falling back to the row count keeps
    // history written before listSize existed readable, at the old meaning.
    return { dateKey: s.dateKey, count: r.listSize ?? r.keywords.length };
  }).filter((d): d is UniverseSizePoint => d !== null);
}

/**
 * Picks the `maxCount` keywords worth guaranteeing a daily check for, out of
 * a coverage list too big to fully check every day. Built for exactly this
 * situation: a big coverage list keeps missing a chunk of itself on any
 * given day (see the check-window/hourly-cap limits), so the report looks
 * like it's dropping when really it's just incomplete.
 *
 * Two tiers, in priority order:
 *  1. Every keyword that's ranked in the top 20 at any point in the lookback
 *     window, regardless of volume — these are proven wins; losing daily
 *     visibility on them is what actually hurts, and a keyword can be
 *     genuinely important with modest search volume.
 *  2. Whatever's left, filled in by search volume, highest first, until
 *     `maxCount` is reached.
 *
 * The result is meant to replace `app.keywords` (the small, plan-capped,
 * checked-every-day list) — `app.coverageKeywords` (the full universe) is
 * untouched, so nothing is stopped being tracked, only re-prioritized for
 * which subset gets a guaranteed-daily check.
 */
export function curateTopKeywords(
  app: TrackedApp,
  coverageSnapshots: RankSnapshot[],
  maxCount: number,
  lookbackDays = 30,
): string[] {
  const recent = coverageSnapshots.slice(-lookbackDays);
  const universe = new Set([...(app.coverageKeywords || []), ...(app.keywords || [])]);
  const volumes = app.keywordVolumes || {};

  const bestPosition = (kw: string): number | null => {
    let best: number | null = null;
    for (const snap of recent) {
      const row = snap.apps.find((a) => a.key === app.key);
      const k = row?.keywords.find((x) => x.keyword === kw);
      if (k && !k.error && k.position != null && (best == null || k.position < best)) best = k.position;
    }
    return best;
  };

  const scored = [...universe].map((kw) => ({ kw, bestPos: bestPosition(kw), volume: volumes[kw] ?? null }));
  const topRanked = scored
    .filter((s) => s.bestPos != null && s.bestPos <= 20)
    .sort((a, b) => a.bestPos! - b.bestPos!);
  const byVolume = scored
    .filter((s) => !(s.bestPos != null && s.bestPos <= 20))
    .sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1));

  return [...topRanked, ...byVolume].map((s) => s.kw).slice(0, maxCount);
}

export interface KeywordDifficulty {
  /** 0–100; higher = harder to break into. */
  score: number;
  label: 'Easy' | 'Medium' | 'Hard';
  /** Days of top-3 observations the score is based on. */
  days: number;
}

/**
 * Keyword difficulty from top-3 churn — an honest score computed entirely
 * from data this tool already collects, not a black-box estimate. Every
 * daily check stores the top-3 apps for each keyword; over a window:
 *  - few distinct apps ever holding a top-3 spot  = entrenched incumbents
 *  - the same app holding #1 nearly every day     = a dominant leader
 * Both make a keyword hard to break into; lots of churn means the store is
 * still shuffling results and there's room to climb. The tracked app's own
 * appearances are excluded — holding a spot yourself doesn't make the
 * keyword harder FOR you. Needs `minDays` observed days, else null (a
 * 2-day-old keyword has no churn signal worth showing).
 */
export function keywordDifficulties(
  app: TrackedApp,
  snapshots: RankSnapshot[],
  keywordList: string[],
  windowDays = 30,
  minDays = 5,
): Record<string, KeywordDifficulty | null> {
  const perSnap = snapshots.slice(-windowDays).map((s) => s.apps.find((a) => a.key === app.key) || null);
  const out: Record<string, KeywordDifficulty | null> = {};
  for (const kw of keywordList) {
    const dailyTop: string[][] = [];
    for (const r of perSnap) {
      const k = r?.keywords.find((x) => x.keyword === kw);
      if (!k || k.error || !(k.top || []).length) continue;
      dailyTop.push(k.top.filter((t) => t.appId !== app.appId).map((t) => t.appId));
    }
    if (dailyTop.length < minDays) { out[kw] = null; continue; }
    const unique = new Set(dailyTop.flat());
    // Stability: 3 slots filled by only 3 distinct apps all window = 1.0.
    const slots = Math.max(3, Math.max(...dailyTop.map((d) => d.length)));
    const stability = Math.min(1, slots / Math.max(1, unique.size));
    // Dominance: how often the most frequent #1 actually holds #1.
    const firstCounts = new Map<string, number>();
    let firstDays = 0;
    for (const d of dailyTop) {
      if (!d.length) continue;
      firstDays++;
      firstCounts.set(d[0], (firstCounts.get(d[0]) || 0) + 1);
    }
    const dominance = firstDays ? Math.max(...firstCounts.values()) / firstDays : 0;
    const score = Math.round(100 * (0.6 * stability + 0.4 * dominance));
    out[kw] = { score, label: score >= 70 ? 'Hard' : score >= 40 ? 'Medium' : 'Easy', days: dailyTop.length };
  }
  return out;
}

export interface AnnotationImpact {
  before: { avgVisibility: number | null; days: number };
  after: { avgVisibility: number | null; days: number };
  delta: number | null; // after - before, null if either side has no data
}

export interface KeywordAnnotationImpact {
  keyword: string;
  before: { avgPosition: number | null; days: number };
  after: { avgPosition: number | null; days: number };
  delta: number | null; // before - after; positive = moved up (improved), null if either side has no data
}

/**
 * Per-keyword position impact of a dated annotation, for the specific
 * keywords the change actually targeted (see Annotation.keywords). A handful
 * of keyword edits or additions rarely moves the app-wide average visibility
 * score (annotationImpact) enough to read, since that average is diluted by
 * every other tracked keyword that didn't change — this answers the same
 * before/after question scoped to just the keywords the change touched.
 */
export function keywordAnnotationImpact(
  snapshots: RankSnapshot[], appKey: string, keywords: string[], annotationDate: string, windowDays = 14,
): KeywordAnnotationImpact[] {
  const at = Date.parse(annotationDate);
  const dayMs = 86400000;
  const perDay = snapshots.map((s) => ({
    t: Date.parse(s.dateKey),
    row: s.apps.find((a) => a.key === appKey) || null,
  }));
  const avg = (arr: number[]) => arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null;
  return keywords.map((kw) => {
    const lower = kw.toLowerCase();
    const posOn = (d: (typeof perDay)[number]) => {
      const k = d.row?.keywords.find((k) => k.keyword.toLowerCase() === lower);
      return k && !k.error ? k.position ?? null : null;
    };
    const before = perDay.filter((d) => d.t < at && d.t >= at - windowDays * dayMs).map(posOn).filter((p): p is number => p != null);
    const after = perDay.filter((d) => d.t >= at && d.t <= at + windowDays * dayMs).map(posOn).filter((p): p is number => p != null);
    const b = avg(before), a = avg(after);
    return {
      keyword: kw,
      before: { avgPosition: b, days: before.length },
      after: { avgPosition: a, days: after.length },
      delta: (b != null && a != null) ? b - a : null,
    };
  });
}

/**
 * Visibility-score impact of a dated annotation (ASO experiment or paid
 * marketing push): average visibility for the `windowDays` before the
 * annotation date vs the `windowDays` on/after it. A simple, honest
 * before/after read — not a causal claim, since other things can move in
 * the same window too.
 */
export function annotationImpact(days: OverviewDay[], annotationDate: string, windowDays = 14): AnnotationImpact {
  const at = Date.parse(annotationDate);
  const dayMs = 86400000;
  const before = days.filter((d) => { const t = Date.parse(d.dateKey); return t < at && t >= at - windowDays * dayMs; });
  const after = days.filter((d) => { const t = Date.parse(d.dateKey); return t >= at && t <= at + windowDays * dayMs; });
  const avg = (arr: OverviewDay[]) => arr.length ? Math.round((arr.reduce((s, d) => s + d.visibility, 0) / arr.length) * 10) / 10 : null;
  const b = avg(before), a = avg(after);
  return {
    before: { avgVisibility: b, days: before.length },
    after: { avgVisibility: a, days: after.length },
    delta: (b != null && a != null) ? Math.round((a - b) * 10) / 10 : null,
  };
}

export interface RatingSpikeDrop {
  dateKey: string;
  /** Start of the rise window — same as the day before `dateKey` for a
   * sharp single-day jump, but an earlier date for a gradual multi-day
   * climb. Lets the insight say "over N days" instead of implying an
   * overnight jump that may not have happened. */
  fromDateKey: string;
  fromShare: number;
  toShare: number;
  spikeDelta: number;
  visBefore: number | null;
  visAfter: number | null;
  visDelta: number;
}

export interface MetricSpikeDrop {
  dateKey: string;
  fromDateKey: string;
  fromValue: number;
  toValue: number;
  delta: number;
  visBefore: number | null;
  visAfter: number | null;
  visDelta: number;
}

/**
 * Finds a rise in a metric (1-2★ share, crash rate, ANR rate, ...) within
 * any `lookbackDays`-day window that's followed by a real visibility drop in
 * the ~14 days after — the exact pattern a client asks about ("did this
 * cause the drop?") but that nothing on the dashboard connected before: the
 * metric's own trend and the visibility trend were separate, and reading a
 * causal-looking pattern out of them meant eyeballing both and lining up the
 * dates by hand.
 *
 * A window, not just an adjacent-point delta: a real hit is often a gradual
 * creep (climbing over a week or two) rather than one sharp jump between
 * consecutive data points, and comparing only the previous point missed that
 * entirely — every single step stayed under the threshold even though the
 * cumulative rise was large and real. Comparing each point against its
 * lowest point in the trailing window catches both.
 *
 * Checks EVERY point's own best rise against ITS OWN subsequent drop, rather
 * than finding the single biggest rise anywhere in the series and only ever
 * checking that one. A real series often has more than one rise — a big one
 * unrelated to any drop, and a smaller one that actually lines up with a
 * real visibility fall — and only ever checking the biggest one used to
 * mean the real, smaller, correlating rise was never even considered once
 * the bigger, unrelated one failed its own drop check. Among every rise
 * that DOES clear both bars, the biggest rise wins.
 */
function findSpikeThenDrop(
  points: { dateKey: string; value: number }[],
  visibilityDays: OverviewDay[],
  minSpikePt: number,
  minDropPt: number,
  lookbackDays: number,
): MetricSpikeDrop | null {
  const dayMs = 86400000;
  let best: { i: number; j: number; delta: number; impact: AnnotationImpact } | null = null;
  for (let j = 1; j < points.length; j++) {
    const tj = Date.parse(points[j].dateKey);
    let localBest: { i: number; delta: number } | null = null;
    // Walk backwards by actual calendar time, not array position — these
    // series aren't guaranteed one entry per day (a failed nightly check, or
    // a manually-pasted metric, can skip days), so counting back
    // `lookbackDays` ARRAY entries could silently cover a much wider or
    // narrower span than the intended number of real days. Points are
    // chronological, so once one falls outside the window nothing earlier
    // can be inside it either.
    for (let i = j - 1; i >= 0; i--) {
      if (tj - Date.parse(points[i].dateKey) > lookbackDays * dayMs) break;
      const delta = points[j].value - points[i].value;
      if (delta >= minSpikePt && (!localBest || delta > localBest.delta)) localBest = { i, delta };
    }
    if (!localBest) continue;
    const impact = annotationImpact(visibilityDays, points[j].dateKey, 14);
    if (impact.delta == null || impact.delta > -minDropPt) continue; // this rise has no real drop after it
    if (!best || localBest.delta > best.delta) best = { i: localBest.i, j, delta: localBest.delta, impact };
  }
  if (!best) return null;
  const point = points[best.j];
  return {
    dateKey: point.dateKey,
    fromDateKey: points[best.i].dateKey,
    fromValue: points[best.i].value,
    toValue: point.value,
    delta: Math.round(best.delta * 100) / 100,
    visBefore: best.impact.before.avgVisibility,
    visAfter: best.impact.after.avgVisibility,
    visDelta: best.impact.delta,
  };
}

export function detectRatingSpikeDrop(
  ratingHistory: RatingHistoryPoint[],
  visibilityDays: OverviewDay[],
  minSpikePt = 5,
  minDropPt = 2,
  lookbackDays = 14,
): RatingSpikeDrop | null {
  const points = ratingHistory.filter((p) => p.tone !== 'na').map((p) => ({ dateKey: p.dateKey, value: p.negativeShare }));
  const hit = findSpikeThenDrop(points, visibilityDays, minSpikePt, minDropPt, lookbackDays);
  if (!hit) return null;
  return {
    dateKey: hit.dateKey,
    fromDateKey: hit.fromDateKey,
    fromShare: hit.fromValue,
    toShare: hit.toValue,
    spikeDelta: Math.round(hit.delta * 10) / 10,
    visBefore: hit.visBefore,
    visAfter: hit.visAfter,
    visDelta: hit.visDelta,
  };
}

/**
 * Same pattern as detectRatingSpikeDrop, generalized to any manually-tracked
 * Android vitals metric (crash rate, ANR rate, user loss rate — Play Console
 * has no public API for these, so they're pasted in rather than fetched).
 * `points` should already be filtered to the one metric field being checked
 * and sorted chronologically; a day with no value for that field should be
 * omitted rather than passed as 0, since a manually-pasted series often has
 * gaps (crash+ANR pasted one day, user-loss-rate another).
 */
export function detectQualityMetricSpikeDrop(
  points: { dateKey: string; value: number }[],
  visibilityDays: OverviewDay[],
  minSpikePt: number,
  minDropPt = 2,
  lookbackDays = 14,
): MetricSpikeDrop | null {
  return findSpikeThenDrop(points, visibilityDays, minSpikePt, minDropPt, lookbackDays);
}

/**
 * Parses pasted Android vitals rows into QualityMetricPoints — one line per
 * date, columns in fixed order (date, crash rate, ANR rate, user loss rate),
 * comma OR tab separated so a straight copy-paste out of a spreadsheet works
 * without reformatting. Any of the three value columns may be blank (a
 * client often pastes crash+ANR from one Play Console screen and user loss
 * rate from another, for the same dates) — a blank field is omitted from
 * the point entirely rather than treated as a real 0. A trailing "%" on a
 * value (pasted straight from Play Console's own display) is stripped.
 * Malformed lines are reported back rather than silently dropped, so a typo
 * doesn't quietly lose a row of real data.
 */
export function parseQualityMetricsInput(text: string): { points: QualityMetricPoint[]; errors: string[] } {
  const points: QualityMetricPoint[] = [];
  const errors: string[] = [];
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l.length);
  for (const line of lines) {
    const cols = line.split(/\t|,/).map((c) => c.trim());
    const dateKey = cols[0];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || Number.isNaN(Date.parse(dateKey))) {
      errors.push(`"${line}" — first column isn't a YYYY-MM-DD date`);
      continue;
    }
    const num = (raw: string | undefined): number | undefined => {
      if (raw == null || raw.trim() === '') return undefined;
      const n = Number(raw.replace('%', '').trim());
      return Number.isFinite(n) ? n : undefined;
    };
    const crashRate = num(cols[1]);
    const anrRate = num(cols[2]);
    const userLossRate = num(cols[3]);
    if (cols[1]?.trim() && crashRate == null) errors.push(`"${line}" — crash rate column isn't a number`);
    if (cols[2]?.trim() && anrRate == null) errors.push(`"${line}" — ANR rate column isn't a number`);
    if (cols[3]?.trim() && userLossRate == null) errors.push(`"${line}" — user loss rate column isn't a number`);
    if (crashRate == null && anrRate == null && userLossRate == null) {
      errors.push(`"${line}" — no usable values after the date`);
      continue;
    }
    points.push({ dateKey, ...(crashRate != null && { crashRate }), ...(anrRate != null && { anrRate }), ...(userLossRate != null && { userLossRate }) });
  }
  return { points, errors };
}

/**
 * Merge a fresh check into the day's snapshot, PER KEYWORD.
 *
 * This used to replace the app's whole row, which was safe only while a
 * check was all-or-nothing. It no longer is: a run stops early when it hits
 * the app's hourly request cap, the time budget, or a store throttle, and
 * returns just the keywords it got to. Replacing the row with that fragment
 * destroyed everything an earlier run had already collected — a full morning
 * check would read as "not checked yet" a few hours later, and each
 * subsequent partial run overwrote the last.
 *
 * So: keep every keyword already recorded today, let a fresh result update
 * the ones it actually re-checked, and never let a missing or errored row
 * displace a good one. A partial run can then only ever ADD to the day.
 */
export function mergeIntoSnapshot(existing: RankSnapshot | null, dateKey: string, results: AppRankResult[]): RankSnapshot {
  const sameDay = existing?.dateKey === dateKey ? existing.apps : [];
  const untouched = sameDay.filter((a) => !results.some((r) => r.key === a.key));

  const merged = results.map((fresh) => {
    const prior = sameDay.find((a) => a.key === fresh.key);
    if (!prior) return fresh;

    const byKeyword = new Map<string, KeywordRank>();
    for (const k of prior.keywords) byKeyword.set(k.keyword, k);
    for (const k of fresh.keywords) {
      const old = byKeyword.get(k.keyword);
      // A failed re-check (rate limit, block) must not erase the position we
      // already have — it isn't evidence the app stopped ranking.
      if (k.error && old && !old.error) continue;
      byKeyword.set(k.keyword, k);
    }
    return {
      ...fresh,
      keywords: [...byKeyword.values()],
      // Chart/rating come from single calls that are skipped on follow-up
      // batches; fall back rather than blanking what we already had.
      topChart: fresh.topChart ?? prior.topChart ?? null,
      score: fresh.score ?? prior.score ?? null,
      ratings: fresh.ratings ?? prior.ratings ?? null,
      listSize: fresh.listSize ?? prior.listSize,
    };
  });

  return { dateKey, checkedAt: new Date().toISOString(), apps: [...untouched, ...merged] };
}


/* ------------------------------ listing changes ------------------------------ */

const wordsOf = (t: string) => (t.toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length > 2);

/** Differences between consecutive stored listing versions (oldest -> newest). Pure. */
export function listingChanges(versions: ListingVersion[]): ListingChange[] {
  const out: ListingChange[] = [];
  for (let i = 1; i < versions.length; i++) {
    const a = versions[i - 1], b = versions[i];
    const textDiff = (field: 'title' | 'summary') => {
      if (a[field] === b[field]) return;
      const wa = new Set(wordsOf(a[field])), wb = new Set(wordsOf(b[field]));
      out.push({
        date: b.dateKey, field, from: a[field], to: b[field],
        added: [...wb].filter((w) => !wa.has(w)), removed: [...wa].filter((w) => !wb.has(w)),
      });
    };
    textDiff('title');
    textDiff('summary');
    if (a.description !== b.description) out.push({ date: b.dateKey, field: 'description', from: `${a.description.length} characters`, to: `${b.description.length} characters` });
    if (a.screenshots !== b.screenshots) out.push({ date: b.dateKey, field: 'screenshots', from: String(a.screenshots), to: String(b.screenshots) });
    if (a.icon !== b.icon) out.push({ date: b.dateKey, field: 'icon', from: 'previous icon', to: 'new icon' });
  }
  return out;
}

/**
 * Average position of `appKey` on the keywords checked both in the `window`
 * days BEFORE `dateKey` and the `window` days from it on — the basis for
 * "their rank went #14 -> #8 after the change". Needs at least 3 keywords with
 * a rank in both windows, otherwise returns null (not enough to say anything).
 */
export function positionShiftAround(snaps: RankSnapshot[], appKey: string, dateKey: string, window = 7): { n: number; before: number; after: number } | null {
  const day = 86400000, t0 = Date.parse(dateKey + 'T00:00:00Z');
  const pick = (lo: number, hi: number) => {
    const m = new Map<string, number[]>();
    for (const s of snaps) {
      const t = Date.parse(s.dateKey + 'T00:00:00Z');
      if (t < lo || t >= hi) continue;
      const a = s.apps.find((x) => x.key === appKey);
      for (const k of a?.keywords || []) if (k.position != null && !k.error) (m.get(k.keyword) || m.set(k.keyword, []).get(k.keyword)!).push(k.position);
    }
    return m;
  };
  const before = pick(t0 - window * day, t0), after = pick(t0, t0 + (window + 1) * day);
  let n = 0, sb = 0, sa = 0;
  for (const [kw, pb] of before) {
    const pa = after.get(kw);
    if (!pa) continue;
    n++; sb += pb.reduce((x, y) => x + y, 0) / pb.length; sa += pa.reduce((x, y) => x + y, 0) / pa.length;
  }
  return n >= 3 ? { n, before: Math.round((sb / n) * 10) / 10, after: Math.round((sa / n) * 10) / 10 } : null;
}
