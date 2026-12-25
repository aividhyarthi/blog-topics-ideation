// Rank Tracker — shared types.
//
// The tracker follows the App Radar model: you register apps (Google Play
// and/or Apple App Store), attach keywords per app, and every "check" records
// where each app ranks in store search for each keyword (plus its top-charts
// position). Snapshots are stored per day so ranks can be trended over time.

export type Store = 'play' | 'ios';

/** A dated marker the owner logs against an app — an ASO experiment or a paid
 * marketing push — so the rank/visibility trend can be read against it. */
export interface Annotation {
  id: string;
  date: string; // YYYY-MM-DD
  type: 'experiment' | 'paid';
  label: string;
  /** Specific keywords this change targeted (e.g. added to the title, or
   * promoted into the daily-tracked list). When set, ranking impact is shown
   * per keyword (position before vs after) alongside the app-wide average
   * visibility delta — a handful of keyword edits rarely moves the whole-app
   * average enough to read, so the targeted keywords need their own before/
   * after. Optional: broad changes (a redesign, a paid push) have nothing
   * specific to list here. */
  keywords?: string[];
  /** Email of whoever logged this (the owner, or a guest with write access
   * to this app). Absent for annotations logged before this field existed,
   * and in internal mode where there's no per-user login at all. */
  addedBy?: string;
}

export interface TrackedApp {
  /** Stable key used in snapshots: `${store}:${appId}` */
  key: string;
  store: Store;
  /** Play package id (com.whatsapp) or App Store numeric id (310633997). */
  appId: string;
  /** Country whose store front is searched (ISO-3166 alpha-2, lowercase). */
  country: string;
  /** Language for Play results (Play only; iOS uses the storefront default). */
  lang: string;
  /** Display metadata captured when the app was added (best-effort). */
  title: string;
  developer: string | null;
  /** Play's developerId / iOS's artistId, captured when the app was added.
   * Older tracked apps predate this field and have it as null/undefined —
   * treat that as "unknown", never as "definitely a different developer". */
  developerId?: string | null;
  icon: string | null;
  url: string | null;
  genreId: string | null; // Play category id (used for top-charts lookup)
  keywords: string[];
  addedAt: string;
  annotations?: Annotation[];
  /** The FULL keyword universe the owner cares about (up to 2000) — separate
   * from `keywords` (the plan-limited subset checked daily). Checked by the
   * nightly cron once the list is large; the on-demand button is only
   * practical for smaller lists. */
  coverageKeywords?: string[];
  /** User-supplied search volume per keyword (lowercased keyword -> volume),
   * pasted alongside the keyword itself (e.g. from a keyword-research
   * spreadsheet) — distinct from the automatic Google Trends proxy used in
   * keyword discovery. Keyed by keyword text so it survives independent of
   * which list (tracked vs coverage) that keyword happens to be in. */
  keywordVolumes?: Record<string, number>;
  /** Optional companion to keywordVolumes: raw WEB search volume (e.g. from
   * SEMrush/Ahrefs) for the same keyword, kept separate because it's on a
   * completely different scale (real monthly searches, often in the
   * thousands) from the 0-100 app-search popularity number above — shown
   * side by side, never merged into one number. Display-only: sorting,
   * curation and the volume estimator all still key off keywordVolumes. */
  keywordWebVolumes?: Record<string, number>;
  /** Optional cost-per-click per keyword (e.g. from SEMrush/Ahrefs paid-search
   * data) — a third number alongside the two volumes above, for teams that
   * track paid-search cost alongside organic app-search demand. Display-only,
   * same as keywordWebVolumes: never used in sorting, curation, or the
   * volume estimator. */
  keywordCpc?: Record<string, number>;
  /** Known Custom Store Listing titles for this app (Google Play's CSL
   * feature — and the iOS equivalent naming, if a developer ever uses one —
   * can serve a different title than the main listing for a search matched
   * by targeting rules such as country, so the title in a search hit for
   * THIS app's own appId isn't always its main listing title). User-supplied
   * because there's no store API that lists an app's own CSL titles — the
   * owner knows them because they created them. Used purely to label a
   * keyword's matched search result as "main listing" vs a named CSL vs an
   * unrecognized title (see KeywordRank.matchedTitle), never to affect
   * ranking itself. */
  cslTitles?: string[];
  /** Manual keyword → CSL title assignment, for the CSL visibility report
   * (see cslKeywordList in track.ts). A keyword only shows up under a CSL
   * once the store has actually matched a search to that title — this lets
   * an owner declare the intended target before that's happened, or for a
   * keyword that never surfaces in search but is still meant for that
   * listing. Keyed by lowercased keyword, value is the CSL title as it
   * appears in cslTitles. */
  cslKeywordTags?: Record<string, string>;
  /** Comma-separated email addresses for the daily rank report — sent by the
   * nightly scheduler after this app's check completes. Blank/unset means no
   * report is sent for this app. */
  reportEmails?: string;
  /** Set when this app was added via "this app is a competitor for <X>"
   * (see api/rank.ts's add-app likeApp handling) — the key of that primary
   * app. Purely a UI hint: groups this app under "Competitors" in the
   * sidebar and lets its own listing shortcut straight into that app's
   * Compare tab instead of its own Overview. Never affects checking —
   * a competitor app is still checked and stored exactly like any other
   * tracked app. Unset for apps added directly (your own apps). */
  competitorOf?: string;
  /** Rank-drop alert threshold: 10 / 30 / 100. When set, the nightly check
   * emails the reportEmails list whenever a daily-tracked keyword that was
   * inside the top N falls out of it (or out of the results entirely).
   * Unset = alerts off. Uses the same recipient list as the daily report
   * so there's exactly one place to manage who gets notified. */
  alertTopN?: number;
  /** dateKey (YYYY-MM-DD) of the last weekly digest email sent for this
   * app — guards against double-sending if the nightly check runs more
   * than once on a Monday (e.g. an admin "Run now" after the scheduled
   * run already fired). */
  lastWeeklyDigest?: string;
  /**
   * Local (IST) hour window this app is allowed to be checked in, e.g.
   * `{ startHour: 0, endHour: 4 }` for midnight–4am. Staggering apps across
   * separate windows is what keeps a big portfolio from hammering the store
   * endpoints all at once — the single biggest cause of the rate-limit
   * errors that show up as "keyword not checked / failed" the next morning.
   * Unset = checkable any time inside the nightly window (previous
   * behaviour). Ignored on weekends (see isWithinCheckWindow) when there's
   * no contention worth staggering around.
   */
  checkWindow?: { startHour: number; endHour: number };
  /**
   * Most REAL store searches this app may issue per scheduler tick. The
   * nightly scheduler ticks hourly, so this is effectively a per-hour rate
   * limit for this app — the knob for "be gentle with the store" without
   * giving up on checking everything, since whatever the cap leaves
   * un-searched is picked up by the next tick rather than lost.
   *
   * Cache hits don't count (they never reach the store), so a competitor
   * sharing its primary's keywords costs the primary's allowance once, not
   * once per app. Unset = no per-app cap (only the run's time budget).
   *
   * Sizing it: an app finishes its full list in
   * ceil(unique keywords / cap) hours, so the window it runs in needs at
   * least that many hours. 645 keywords at 100/hour needs 7 hours.
   */
  hourlyRequestCap?: number;
  /**
   * When true, the nightly coverage batch (the big All-Keywords list) only
   * runs on Saturday/Sunday IST for this app — Mon-Fri it's skipped
   * entirely, not just narrowed to checkWindow's hours. The daily-tracked
   * list (app.keywords) is never affected by this: it's checked every day
   * regardless, before coverage batching even starts (see nightly.ts).
   * For an app whose coverage list is too big to make daily progress worth
   * the store traffic anyway, this concentrates that traffic into the
   * weekend instead of a thin, easy-to-rate-limit slice every weekday.
   */
  coverageWeekendsOnly?: boolean;
}

export interface TrackerConfig {
  apps: TrackedApp[];
}

/**
 * Cached result of a full ASO Inspector audit for a tracked app — includes
 * the (paid, Anthropic-backed) AI verdict, so this is only ever regenerated
 * on a real trigger (app added, keywords changed, explicit re-check), never
 * just from loading/refreshing the page. Keyed by TrackedApp.key.
 */
export interface AsoCacheEntry {
  focusList: string[];
  data: unknown; // the full /api/aso response (report, ai, app, competitors, ...)
  checkedAt: string; // ISO timestamp
}
export type AsoCache = Record<string, AsoCacheEntry>;

/** One day's rating snapshot for an app — cheap (no AI, no Play reviews
 * pagination beyond what fetchRecentReviews already does), so this can run
 * in the nightly cron for every tracked app without touching the ASO
 * audit's paid AI budget. Powers the "1-2★ share over time" trend. */
export interface RatingHistoryPoint {
  dateKey: string; // YYYY-MM-DD
  total: number;
  negativeShare: number; // % that are 1-2★
  tone: 'good' | 'mid' | 'bad' | 'na';
  windowDays: number; // the actual adaptive window this point was computed over (see fetchRecentReviews)
  // Raw per-star counts (5★ down to 1★) for this same window — the % above
  // is derived from these, but a raw "12 of 340" reads very differently from
  // "12 of 34" at the same percentage, so both are kept rather than forcing
  // the dashboard to reconstruct counts from a rounded percentage.
  counts?: { star: 1 | 2 | 3 | 4 | 5; count: number; pct: number }[];
}
export type RatingHistory = Record<string, RatingHistoryPoint[]>; // keyed by TrackedApp.key

/** A much deeper rating read than RatingHistoryPoint above: up to 2000 of
 * an app's most recent reviews, scanned on a WEEKLY cadence rather than
 * nightly (see check.ts's checkWeeklyReviewScan / dueForWeeklyReviewScan)
 * — a scan this size means up to 40 store review-page requests in one run,
 * which the cheap daily point deliberately avoids. Gives a real average
 * star rating across a real sample, not just the 1-2★ share of whatever
 * handful of reviews the daily point's "stop once there's enough" fetch
 * happened to land on. */
export interface WeeklyReviewScanPoint {
  dateKey: string; // YYYY-MM-DD this scan ran
  reviewsScanned: number; // how many reviews were actually fetched (up to 2000)
  windowDays: number; // how far back the fetch had to reach to collect them
  avgRating: number | null; // mean score across every scanned review, null if none fetched
  negativeShare: number; // % that are 1-2★, same definition as RatingHistoryPoint
  positiveShare: number; // % that are 4-5★
  counts?: { star: 1 | 2 | 3 | 4 | 5; count: number; pct: number }[];
}
export type WeeklyReviewScans = Record<string, WeeklyReviewScanPoint[]>; // keyed by TrackedApp.key

/** One day's Android vitals for an app — Play Console has no public API for
 * these (crash rate / ANR rate / user loss rate), so they're pasted in
 * manually (see parseQualityMetricsInput) rather than fetched. All three are
 * percentages (e.g. 0.13 for 0.13%) and all optional — a client often pastes
 * the Stability section one day and the user-loss chart another day for the
 * same date, so a point can carry just one or two of the three fields. */
export interface QualityMetricPoint {
  dateKey: string; // YYYY-MM-DD
  crashRate?: number;
  anrRate?: number;
  userLossRate?: number;
}
export type QualityMetrics = Record<string, QualityMetricPoint[]>; // keyed by TrackedApp.key, chronological

/** One AI-extracted complaint theme from recent negative (1-3★) reviews. */
export interface ReviewTheme {
  theme: string;   // short label, e.g. "Login / OTP failures"
  count: number;   // how many of the analysed reviews mention it
  example: string; // one representative quote, verbatim (truncated)
}
/** Cached result of a review-theme analysis — refreshed only on an explicit
 * click (it costs an AI call), never automatically. Keyed by TrackedApp.key. */
export interface ReviewThemesEntry {
  checkedAt: string;      // ISO timestamp
  windowDays: number;     // actual span the analysed reviews cover
  totalReviews: number;   // reviews fetched in the window
  negativeAnalysed: number; // 1-3★ reviews with text that were sent for analysis
  themes: ReviewTheme[];
}
export type ReviewThemesCache = Record<string, ReviewThemesEntry>;

/** One keyword's result inside a snapshot. */
export interface KeywordRank {
  keyword: string;
  /** 1-based position in store search results; null = not in the top `depth`. */
  position: number | null;
  /** How many results were scanned (the tracking depth). */
  depth: number;
  /** Top 3 apps holding the keyword (who owns the term right now). */
  top: { appId: string; title: string }[];
  /** The title the store actually returned for THIS app's own matched hit —
   * null when not ranked (nothing to match), undefined on a snapshot saved
   * before this field existed. Distinct from `top[].title`, which is about
   * whichever apps hold the top 3 spots, not this app's own listing. See
   * TrackedApp.cslTitles for why this can differ from the app's main title:
   * a Custom Store Listing targeted at this search's country can be what the
   * store actually serves, not the main listing. */
  matchedTitle?: string | null;
  error?: string;
}

export interface AppRankResult {
  key: string;
  store: Store;
  appId: string;
  country: string;
  keywords: KeywordRank[];
  /** Position in the store's Top Free chart (Play: app's category; iOS: overall). null = outside. */
  topChart: { position: number | null; chart: string; depth: number } | null;
  /** Listing outcome metrics recorded alongside ranks (context, not part of rank). */
  score: number | null;
  ratings: number | null;
  error?: string;
  /** How many keywords the app's list held when this result was written.
   * Coverage checks save PARTIAL progress (see checkCoverageBatch), so
   * `keywords.length` is "how far the run got today", not the size of the
   * list. Without this the universe chart plotted run progress and showed a
   * finished day as a cliff back to full size the next morning. */
  listSize?: number;
}

/** One full check across all tracked apps — persisted per day. */
export interface RankSnapshot {
  dateKey: string; // YYYY-MM-DD
  checkedAt: string; // ISO timestamp of the (latest) check that day
  apps: AppRankResult[];
}

/** Trend row computed by diffing snapshots — what the UI renders. */
export interface KeywordTrend {
  keyword: string;
  position: number | null;
  /** prevPosition - position: positive = moved up, negative = dropped. */
  delta: number | null;
  prevPosition: number | null;
  best: number | null; // best (lowest) position ever recorded
  /** Oldest→newest positions for the sparkline (null = unranked that day). */
  history: (number | null)[];
  /** `history[i]`'s real calendar date — pair these by index, never
   * `overviewSeries`' `days` (which drops unchecked days and so can be a
   * different length from `history`). */
  dateKeys: string[];
  top: { appId: string; title: string }[];
  /** See KeywordRank.matchedTitle — carried through from the latest check. */
  matchedTitle?: string | null;
  error?: string;
  /** Whether the latest snapshot actually searched this keyword at all — a
   * keyword can be absent from every snapshot (just added, or the coverage
   * list is too large for the on-demand check and is waiting on the nightly
   * cron) and `position: null` looks identical to "searched, ranked beyond
   * depth" unless this is checked too. */
  checked: boolean;
}

/** One distinct version of an app's public store listing. A new entry is only
 * written when something visible changed, so this stays small; `dateKey` is
 * the first day we SAW that version (we can't know the true edit date). */
export interface ListingVersion {
  dateKey: string;
  title: string;
  summary: string;       // Play short description ('' on iOS, which has no equivalent in the public API)
  description: string;   // long description
  screenshots: number;
  icon: string | null;
  version: string | null;
  updated: string | null; // ISO — when the store says the app was last updated
}
export type ListingHistory = Record<string, ListingVersion[]>; // keyed by TrackedApp.key, oldest -> newest

/** A difference between two consecutive listing versions. */
export interface ListingChange {
  date: string; // first day the new version was seen
  field: 'title' | 'summary' | 'description' | 'screenshots' | 'icon';
  from: string;
  to: string;
  added?: string[];   // words that appeared (title / short description)
  removed?: string[]; // words that disappeared
  /** Average rank on shared keywords in the 7 days before vs after this date (null when not enough data). */
  shift?: { n: number; before: number; after: number } | null;
}
