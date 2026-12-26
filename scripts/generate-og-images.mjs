// Generates one social/hero image per blog post into public/blog/og/.
//
//   node scripts/generate-og-images.mjs          # all posts
//   node scripts/generate-og-images.mjs <slug>…  # just these
//
// Each card carries a small diagram of the idea the post actually argues,
// plus a one-line TAKEAWAY. The takeaway is deliberately not the title: the
// title is already the <h1> directly under the image, so repeating it wastes
// the only space that could add anything. A reader scrolling a feed should
// get a second fact from the picture, not the same one twice.
//
// Everything is inline SVG rendered by headless Chromium, so the output is a
// real raster image (Discover/WhatsApp won't render an SVG) that stays sharp
// at 2400x1350 — 16:9, comfortably over Google Discover's 1200px-wide and
// 300k-pixel minimums.
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import matter from 'gray-matter';
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BLOG_DIR = join(ROOT, 'src/content/blog');
const OUT_DIR = join(ROOT, 'public/blog/og');

const THEMES = {
  'Fundamentals': { accent: '#4338ca', bg: '#eef0fc' },
  'Keywords': { accent: '#0f766e', bg: '#e9f5f3' },
  'Google Play': { accent: '#15803d', bg: '#eaf5ec' },
  'App Store': { accent: '#1d4ed8', bg: '#eaf0fd' },
  'App Quality & Vitals': { accent: '#b45309', bg: '#faf1e6' },
  'Reviews & Ratings': { accent: '#be123c', bg: '#fbebee' },
  'Store Listing Experiments': { accent: '#7c3aed', bg: '#f2ecfc' },
  'Conversion & Growth': { accent: '#0369a1', bg: '#e9f3fa' },
};

// slug -> { art, takeaway, ...art-specific fields }
const SPEC = {
  'custom-store-listings-vs-store-listing-experiments':
    { art: 'chips', takeaway: 'One targets who sees it, the other tests what wins',
      chips: ['up to 50 custom listings', 'up to 3 test variants', '7-14 days to significance'] },
  'does-app-size-affect-conversion-rate':
    { art: 'diverge', takeaway: 'A real Google number from 2017, and nothing equivalent from Apple', a: 'app size', b: 'install conversion' },
  'does-deep-linking-affect-app-store-ranking':
    { art: 'chips', takeaway: 'On-device search rank and App Store search rank are not the same thing',
      chips: ['Spotlight/Siri rank', 'App Store search rank', 'not the same system'] },
  'does-what-new-release-notes-affect-aso':
    { art: 'bars', takeaway: 'A real 8x length gap between platforms',
      bars: [["iOS: 4,000 chars", 100], ["Android: 500 chars", 13]] },
  'should-you-use-apple-search-ads-for-organic-growth':
    { art: 'diverge', takeaway: 'The lift fades fast once the paid campaign stops', a: 'paid installs', b: 'organic rank' },
  'why-you-should-automate-your-aso-tracking':
    { art: 'wave', takeaway: 'A regression can come and go before a weekly check ever sees it' },
  'does-your-screenshot-pass-the-3-second-test':
    { art: 'chips', takeaway: "Apple's own guidance names exactly which images carry the weight",
      chips: ['first 1-3 shown in search', 'up to 10 total', 'no ranking claims on-image'] },
  'how-to-structure-an-app-preview-video':
    { art: 'chips', takeaway: 'Two platforms, two very different technical rules',
      chips: ['15-30 sec (Apple)', 'autoplay muted', 'YouTube-hosted (Play)', '80% real footage (Play)'] },
  'finding-less-competitive-international-aso-markets':
    { art: 'growth', takeaway: 'Most competitors never bother to localize past English', label: 'rank in a new market' },
  'why-aso-tools-show-different-keyword-data':
    { art: 'chips', takeaway: 'Every tool estimates volume from a different proxy signal',
      chips: ['AppTweak', 'Sensor Tower', 'Appfigures', 'AppFollow'] },
  'impressions-up-downloads-flat-conversion-mystery':
    { art: 'funnel', takeaway: 'The drop-off tells you exactly where the listing is failing', steps: ['impressions', 'page views', 'installs'] },
  'why-didnt-my-new-app-get-the-launch-boost':
    { art: 'bars', takeaway: 'A documented ranking factor is not the same as a confirmed boost',
      bars: [['documented factors', 85], ['observed volatility', 55], ['confirmed new-app boost', 5]] },
  'what-app-reviews-tell-you-that-ratings-cant':
    { art: 'bars', takeaway: 'A star average hides which theme is actually driving complaints',
      bars: [['crashes/bugs', 35], ['pricing', 25], ['missing feature', 15], ['confusing UI', 10]] },
  'how-to-get-your-app-discovered-by-ai-assistants':
    { art: 'qa', takeaway: 'AI assistants answer from the open web, not your store listing' },
  'do-backlinks-affect-app-store-ranking':
    { art: 'diverge', takeaway: 'App store ranking runs on a different signal set than web SEO', a: 'in-store signals', b: 'backlinks' },
  'competitor-review-bombing-what-to-do':
    { art: 'stars', takeaway: 'A clustered burst of 1★s is a pattern, not a coincidence' },
  'ranking-doesnt-recover-after-app-reinstated':
    { art: 'drop', takeaway: 'Zero signal during a suspension explains the slow climb back', mark: 'reinstated' },
  'competitor-using-your-app-name-in-their-keywords':
    { art: 'diverge', takeaway: 'Both platforms ban stuffing a rival’s name into your keywords', a: 'competitor', b: 'you' },
  'why-did-my-app-ranking-drop':
    { art: 'drop', takeaway: 'Rule out the confirmed causes before the speculative ones', mark: 'drop starts' },
  'app-ranking-dropped-after-update':
    { art: 'drop', takeaway: 'Most dips right after a release are indexing lag, not a penalty', mark: 'release' },
  'crash-rate-and-google-play-ranking':
    { art: 'threshold', takeaway: 'Crossing Play’s bad-behaviour threshold cuts your visibility', band: 'bad behaviour threshold' },
  'anr-rate-and-google-play-ranking':
    { art: 'threshold', takeaway: 'ANR rate is judged against a fixed bar, not against your past self', band: 'bad behaviour threshold' },
  'keyword-rank-fell-downloads-unchanged':
    { art: 'diverge', takeaway: 'Rank usually leads installs by days — it is not a contradiction', a: 'rank', b: 'installs' },
  'how-to-read-google-play-experiment-results':
    { art: 'diverge', takeaway: 'Read the confidence interval, not the winner badge', a: 'variant', b: 'control' },
  '1-2-star-reviews-hurting-search-rank':
    { art: 'stars', takeaway: 'A rising 1-2★ share bites long before your average moves' },
  'what-is-a-visibility-score-in-aso':
    { art: 'gauge', takeaway: 'One number that weights #3 far above #30', value: 70 },
  'measuring-conversion-rate-by-acquisition-channel':
    { art: 'funnel', takeaway: 'A blended conversion rate hides your worst channel', steps: ['impressions', 'page views', 'installs'] },
  'questions-people-ask-chatgpt-about-app-rankings':
    { art: 'qa', takeaway: 'The general answer rarely fits your specific app' },
  'keyword-research-volume-vs-difficulty':
    { art: 'quadrant', takeaway: 'A niche you can win beats a head term you cannot', x: 'difficulty', y: 'volume' },
  'localize-app-store-listing-for-india':
    { art: 'chips', takeaway: 'Hinglish is a third keyword set, not a translation of the first two',
      chips: ['mutual fund app', 'म्यूचुअल फंड', 'paise kaise kamaye', 'sip calculator', 'நிதி செயலி'] },
  'aso-for-fintech-apps-trust-signals':
    { art: 'chips', takeaway: 'In finance, trust signals outweigh another screenshot refresh',
      chips: ['RBI regulated', '4.5★ · 120k ratings', 'SEBI registered', 'data encrypted', 'since 2016'] },
  'seasonal-keywords-for-apps':
    { art: 'wave', takeaway: 'Demand moved, not your ranking — check the term before the listing' },
  'is-your-keyword-universe-growing':
    { art: 'growth', takeaway: 'Universe size shows reach; a single rank never does', label: 'keywords ranked' },
  'retention-rate-and-app-store-ranking':
    { art: 'growth', takeaway: 'Retention feeds the quality signals the stores actually read', label: 'day-30 retention' },
  'how-often-to-check-app-store-rankings':
    { art: 'growth', takeaway: 'Daily history is what turns day-to-day noise into a trend', label: 'daily checks' },
  'aso-101-what-actually-moves-your-rank':
    { art: 'bars', takeaway: 'A short list of signals does most of the work',
      bars: [['keywords', 90], ['ratings', 72], ['vitals', 64], ['installs', 48], ['updates', 30]] },
  'google-play-ranking-algorithm-what-we-know':
    { art: 'bars', takeaway: 'Separate what Google states from what the field infers',
      bars: [['confirmed', 88], ['strongly linked', 62], ['correlated', 40], ['folklore', 16]] },
  'update-frequency-as-a-ranking-signal':
    { art: 'bars', takeaway: 'Cadence signals an app that is maintained, not one that is new',
      bars: [['Jan', 40], ['Feb', 52], ['Mar', 48], ['Apr', 70], ['May', 84]] },
  'vanity-metrics-vs-ranking-metrics':
    { art: 'split', takeaway: 'Downloads flatter you; rank and vitals decide for you',
      left: ['total downloads', 'star average', 'social shares'], right: ['keyword rank', 'crash / ANR rate', 'conversion rate'],
      leftLabel: 'flatters', rightLabel: 'decides' },
  'category-rank-vs-keyword-rank':
    { art: 'split', takeaway: 'Two different charts, driven by two different mechanics',
      left: ['search intent', 'per keyword', 'listing text'], right: ['install velocity', 'per category', 'whole app'],
      leftLabel: 'keyword rank', rightLabel: 'category rank' },
  'ios-vs-android-aso-where-rules-diverge':
    { art: 'split', takeaway: 'A keyword field on one store, indexed prose on the other',
      left: ['100-char keyword field', 'subtitle indexed', 'no description index'], right: ['description indexed', 'no keyword field', 'repetition counts'],
      leftLabel: 'App Store', rightLabel: 'Google Play' },
  'title-subtitle-description-what-gets-indexed':
    { art: 'split', takeaway: 'Not every field you can type into carries the same weight',
      left: ['title', 'subtitle / short desc'], right: ['long description', 'developer name'],
      leftLabel: 'heaviest', rightLabel: 'lighter' },
  'tracking-competitor-apps-the-right-way':
    { art: 'split', takeaway: 'Track the rivals you actually share keywords with',
      left: ['same keywords', 'same country', 'same intent'], right: ['same category only', 'bigger brand', 'gut feel'],
      leftLabel: 'a real rival', rightLabel: 'noise' },
  'how-to-run-store-listing-experiments':
    { art: 'split', takeaway: 'One variable per test, or the result explains nothing',
      left: ['one element', 'fixed window', 'pre-set metric'], right: ['icon + text at once', 'stopped early', 'metric chosen after'],
      leftLabel: 'readable', rightLabel: 'wasted' },
  'apple-product-page-optimization':
    { art: 'split', takeaway: 'Up to three treatments, measured against one control',
      left: ['control'], right: ['treatment 1', 'treatment 2', 'treatment 3'],
      leftLabel: 'baseline', rightLabel: 'variants' },
  'what-is-a-custom-store-listing':
    { art: 'split', takeaway: 'Niche and regional terms belong off your default listing',
      left: ['head terms', 'core audience'], right: ['regional language', 'campaign traffic', 'seasonal terms'],
      leftLabel: 'main listing', rightLabel: 'custom listing' },
  'tracking-app-rankings-across-countries':
    { art: 'split', takeaway: 'A #4 in one country can be invisible in the next',
      left: ['one rank number', 'one keyword list', 'one rival set'], right: ['a rank per market', 'demand shifts locally', 'rivals differ locally'],
      leftLabel: 'one country', rightLabel: 'every market' },
  'setting-up-rank-drop-alerts':
    { art: 'drop', takeaway: 'Know the moment it happens, not the week after', mark: 'alert fires' },
  'aso-for-subscription-apps-trial-to-paid':
    { art: 'funnel', takeaway: 'The algorithm sees retention, not your billing dashboard', steps: ['trial start', 'day-7 retained', 'converts to paid'] },
  'most-relevant-review-shows-a-1-star':
    { art: 'diverge', takeaway: 'Relevant means useful to a shopper, not representative of your average', a: 'your rating', b: 'what shows first' },
  'why-more-ratings-doesnt-move-your-average':
    { art: 'bars', takeaway: 'The same 100 new ratings move a small pool and barely touch a huge one',
      bars: [['500', 90], ['5,000', 40], ['50,000', 6]] },
  'app-rating-shows-different-numbers-same-day':
    { art: 'chips', takeaway: 'Four surfaces, four caches, four snapshots in time',
      chips: ['4.5 search card', '3.8 listing page', '4.0 Play Console', '4.2 Search snippet'] },
  'keyword-stuffing-where-the-line-is':
    { art: 'threshold', takeaway: 'Repetition helps until a reader notices it, then it costs conversion', band: 'reads unnatural' },
  'app-icon-ab-testing':
    { art: 'split', takeaway: 'One structural change per test, or the win has no cause',
      left: ['contrast', 'one variable', 'fixed window'], right: ['color + shape + badge', 'three at once', 'stopped at day 3'],
      leftLabel: 'readable', rightLabel: 'wasted' },
  'new-app-launch-first-two-weeks-ranking':
    { art: 'growth', takeaway: 'Volatility settles as real signal accumulates, not as time passes', label: 'first 14 days' },
  'uninstall-rate-and-google-play-ranking':
    { art: 'diverge', takeaway: 'Uninstalls move with the confirmed factors, not as one of their own', a: 'installs', b: 'uninstalls' },
  'in-app-events-app-store-discovery':
    { art: 'chips', takeaway: 'Extra visibility surface, not a confirmed ranking lever',
      chips: ['product page card', 'search result card', 'Today tab', 'Events browse'] },
  'do-search-ads-affect-organic-ranking':
    { art: 'split', takeaway: 'Spend buys the paid slot; installs and retention feed the organic one',
      left: ['bid + budget', 'immediate', 'stops with spend'], right: ['installs + retention', 'builds over weeks', 'persists after spend stops'],
      leftLabel: 'paid', rightLabel: 'organic' },
  'why-does-google-play-remove-my-app-ratings':
    { art: 'diverge', takeaway: 'Count can drop while your average holds steady or improves', a: 'average', b: 'count' },
  'app-disappeared-from-search-delisted-or-not-ranking':
    { art: 'split', takeaway: 'One direct URL check tells you which problem you actually have',
      left: ['listing loads', 'search-visibility issue', 'ASO checklist applies'], right: ['not found / policy notice', 'real takedown', 'needs a policy appeal'],
      leftLabel: 'still live', rightLabel: 'removed' },
  'sudden-drop-in-play-store-visitors':
    { art: 'diverge', takeaway: 'Visitors can fall while your actual rank hasn’t moved at all', a: 'rank', b: 'visitors' },
  'how-to-get-listed-in-chatgpt-app-directory':
    { art: 'qa', takeaway: 'No published ranking system exists here yet, unlike App Store search' },
  'does-privacy-nutrition-label-affect-conversion-rate':
    { art: 'diverge', takeaway: 'Research checked label accuracy, not a conversion lift', a: 'privacy label', b: 'install conversion' },
  'does-responding-to-app-store-reviews-improve-rating':
    { art: 'stars', takeaway: "One of the few review claims Apple has actually confirmed itself" },
  'does-eu-alternative-distribution-affect-app-store-ranking':
    { art: 'chips', takeaway: 'New EU terms, and a separate question from App Store search rank',
      chips: ['alternative marketplaces', 'web distribution', 'Oct 1, 2026 terms'] },
  'does-changing-app-category-reset-rankings':
    { art: 'drop', takeaway: 'Developers report starting over from zero in the new category', mark: 'category switch' },
  'does-age-rating-affect-search-visibility':
    { art: 'threshold', takeaway: 'Apple ties your rating tier directly to who can even see your app', band: 'visibility by age tier' },
  'do-apple-offer-codes-affect-app-store-ranking':
    { art: 'diverge', takeaway: 'Apple documents the revenue effect and stays silent on rank', a: 'redemptions', b: 'rank' },
  'does-apple-featuring-move-long-term-ranking':
    { art: 'diverge', takeaway: 'A huge reported spike, and a separate question of what sticks', a: 'feature-week spike', b: 'lasting rank' },
  'does-memory-usage-affect-google-play-ranking':
    { art: 'threshold', takeaway: "Google's new memory metric carries a real February 2027 deadline", band: 'bad behaviour threshold' },
  'custom-product-pages-now-rank-in-search':
    { art: 'chips', takeaway: 'Apple confirms custom pages can now win organic search too',
      chips: ['up to 70 custom pages', 'keyword-to-page match', 'organic, not just ads'] },
  'apple-search-ads-new-placements-organic-impact':
    { art: 'bars', takeaway: 'A second ad slot means less of the page is organic at all',
      bars: [['1 ad slot (before)', 100], ['2 ad slots (after)', 200]] },
  'does-app-content-show-up-in-google-ai-overviews':
    { art: 'qa', takeaway: 'Third-party lists win 63% of AI Overview citations, not brand pages' },
  'google-play-guided-search-broad-keywords':
    { art: 'chips', takeaway: 'Broad searches now get routed into AI-picked subcategories first',
      chips: ['broad term', 'AI subcategories', 'narrower phrases'] },
  'ask-play-gemini-chatbot-store-listing':
    { art: 'qa', takeaway: "Google's new chatbot reads your listing, not just its keywords" },
  'app-intents-siri-discovery':
    { art: 'diverge', takeaway: 'Siri discovery and App Store rank are two separate paths now', a: 'Siri discovery', b: 'App Store rank' },
  'apple-ai-generated-app-store-tags':
    { art: 'chips', takeaway: "AI-generated, human-reviewed, and still beta-only as of Sept 2026",
      chips: ['LLM-generated', 'human-reviewed', 'beta only'] },
  'google-play-trusted-contributor-badge':
    { art: 'stars', takeaway: "Invite-only, and not a documented rating or ranking change" },
  'google-play-third-party-app-stores-us':
    { art: 'diverge', takeaway: 'Your listing now reaches rival stores by default, not just Google Play', a: 'Google Play', b: 'rival US app stores' },
  'apple-social-media-capability-disclosure':
    { art: 'threshold', takeaway: 'One "yes" on a new form pushes your minimum age rating to 13+', band: 'minimum age rating: 13+' },
  'apple-app-store-creative-assets':
    { art: 'chips', takeaway: 'Rich images and video now reach the header and search results too',
      chips: ['product page header', 'search results', 'In-App Events'] },
  'android-developer-verification-deadline':
    { art: 'drop', takeaway: 'Unverified apps stop installing normally in 4 countries on this date', mark: 'Sept 30, 2026' },
  'apple-low-value-apps-rejection-risk':
    { art: 'chips', takeaway: "Apple's own guidelines name these categories directly",
      chips: ['dating', 'flashlight', 'wallpaper', 'simple timers'] },
  'google-play-alternative-billing-fee-deadline':
    { art: 'drop', takeaway: 'Reporting and fee duties start for enrolled US developers', mark: 'Oct 1, 2026' },
  'google-play-july-2026-policy-update':
    { art: 'chips', takeaway: 'Three separate changes, one policy update, one deadline',
      chips: ['chat app rules', 'call log permission', 'third-party AI data'] },
  'google-play-gemini-localization-tool':
    { art: 'growth', takeaway: 'One uploaded file, listings pre-populated for review', label: 'markets covered' },
  'google-play-shorts-video-discovery':
    { art: 'funnel', takeaway: 'A user can install straight from the scrolling feed', steps: ['scroll', 'watch', 'install'] },
  'app-store-connect-analytics-peer-benchmarks':
    { art: 'bars', takeaway: 'A steady climb can still sit below the real peer benchmark',
      bars: [['your rate', 45], ['peer benchmark', 68]] },
  'iphone-duo-screenshot-specifications':
    { art: 'chips', takeaway: 'Two displays, four confirmed sizes, no upload slot yet',
      chips: ['1398x2034 outer', '2007x2853 inner'] },
  'google-play-similar-apps-description-line':
    { art: 'diverge', takeaway: 'A rating moves slowly; a line of copy you can test today', a: 'icon & rating', b: 'feature description' },
  'apple-search-ads-attribution-change-september-2026':
    { art: 'diverge', takeaway: 'Fewer attributed installs is not the same as fewer real ones', a: 'real installs', b: 'attributed installs' },
  'apple-brazil-app-distribution-changes':
    { art: 'bars', takeaway: 'Four paths, four very different fee rates',
      bars: [['alt marketplace', 5], ['AS: own payment', 5], ['AS: out-of-app', 15], ['AS: alt in-app', 21]] },
  'apple-live-activities-spam-guideline':
    { art: 'threshold', takeaway: 'A real live update is fine; a marketing nudge disguised as one crosses the line', band: 'spam & phishing threshold' },
  'google-play-subscription-recovery-period-60-days':
    { art: 'growth', takeaway: 'The default window doubled, but your own settings decide the real gain', label: 'recovery window (days)' },
  'apple-app-store-personalized-collections':
    { art: 'diverge', takeaway: 'This surface runs on usage and downloads, not on anything you can type', a: 'search terms', b: 'usage & downloads' },
  'google-play-contacts-permission-declaration':
    { art: 'threshold', takeaway: 'Broad contacts access now needs a written reason to clear review', band: 'declaration required' },
  'apple-subscription-12-month-commitment':
    { art: 'growth', takeaway: 'A cancel tap does not erase the payments still owed', label: 'completed payments (of 12)' },
  'app-title-change-after-acquisition-ranking':
    { art: 'diverge', takeaway: 'The same lever that can tank installs can also lift them fast', a: 'old title', b: 'new title' },
  'google-play-games-level-up-program':
    { art: 'chips', takeaway: 'Three real rule groups sit behind the rate-card reward',
      chips: ['consistent experience', 'cross-screen reach', 'stable gameplay'] },
  'localized-screenshots-conversion-lift':
    { art: 'bars', takeaway: 'Captions alone capture most of a full localization’s lift',
      bars: [['description only', 30], ['+ localized captions', 78], ['full localization', 100]] },
  'google-play-feature-graphic-video-requirement':
    { art: 'diverge', takeaway: 'The feature graphic is required either way; the video is the one that depends on it', a: 'feature graphic', b: 'promo video' },
  'google-play-app-transfer-ranking-impact':
    { art: 'chips', takeaway: 'These move with the app; only your reports stay behind',
      chips: ['ratings & reviews', 'download stats', 'store listing'] },
  'app-icon-change-ctr-drop-brand-name':
    { art: 'drop', takeaway: 'Lost recognition, not a weaker design, is what dents the click-through', mark: 'icon changed' },
  'apple-multiseat-subscription-purchases-default':
    { art: 'funnel', takeaway: 'Now the default, not something you opt into', steps: ['1 subscriber', 'buys seats', 'invites the team'] },
  'eu-app-tracking-transparency-alternative-prompt':
    { art: 'growth', takeaway: 'A real second ask, one year after the first, not a permanent no', label: 'months since the last ask' },
  'google-play-contribution-hub-reviews':
    { art: 'stars', takeaway: 'A more visible prompt to review, reported not confirmed' },
  'app-store-missing-from-search-index-forum-reports':
    { art: 'drop', takeaway: 'Live and installable, but gone from search, sometimes for weeks', mark: 'search visibility gone' },
  'nps-prescreen-in-app-review-prompt':
    { art: 'funnel', takeaway: 'Only likely 5-star raters ever reach the official prompt', steps: ['good moment', 'pre-screen', 'review prompt'] },
  'apple-app-store-search-relevance-research-paper':
    { art: 'chips', takeaway: 'A real Apple paper names the actual ranking signals',
      chips: ['behavioral relevance', 'textual relevance', '+0.24% conversion'] },
  'google-play-promotional-content-animated-multi-country':
    { art: 'chips', takeaway: 'LiveOps events get an animated asset and per-country timing',
      chips: ['animated asset', 'multi-country scheduling', 'same quarter only'] },
  'google-play-experiment-how-long-to-run':
    { art: 'threshold', takeaway: 'A week-one lead is the least reliable moment to trust it', band: 'statistical significance' },
  'google-ads-app-not-showing-play-store-search':
    { art: 'chips', takeaway: 'Check these before assuming the campaign is broken',
      chips: ['app status', 'ad review', 'budget vs. bid'] },
  'google-play-sponsored-ads-bidding-guide':
    { art: 'chips', takeaway: 'Same App campaign, same tCPI bid, every placement',
      chips: ['Play Store search', 'suggested-for-you', 'tCPI bidding'] },
  'category-ranking-installs-vs-competitors':
    { art: 'diverge', takeaway: 'Pace against your category beats a bigger lifetime total', a: 'install velocity', b: 'total installs' },
  'paid-ads-ranking-drop-after-stopping':
    { art: 'drop', takeaway: 'Rank climbs while ads run, then slides back once they stop', mark: 'campaign ends' },
  'apple-search-ads-negative-keywords':
    { art: 'chips', takeaway: 'Block the searches that were never going to convert',
      chips: ['Search Match', 'wasted spend', 'negative keywords'] },
  'google-play-new-developer-review-time':
    { art: 'bars', takeaway: 'A new account waits days longer than an established one',
      bars: [['new account', 90], ['established', 20]] },
  'google-play-youtube-channel-playlist-showcase':
    { art: 'threshold', band: 'Games tab eligibility window', takeaway: 'A channel gone quiet for 3 weeks loses its placement' },
  'google-play-pre-registration-count-change':
    { art: 'drop', takeaway: 'Same real interest, a smaller and more honest number', mark: 'counting method changes' },
  'apple-eu-core-technology-fee-ends':
    { art: 'diverge', takeaway: 'Tied to sales now, not to how many times you get installed', a: 'per-install fee (old)', b: '5% of sales (new)' },
  'apple-search-ads-discovery-campaigns':
    { art: 'funnel', takeaway: 'New keywords flow into your best-performing exact match campaign', steps: ['Broad + Search Match', 'real conversions found', 'to Exact Match'] },
  'google-play-in-app-review-api-quota':
    { art: 'threshold', band: 'quota kicks in, silently', takeaway: 'The second call in a short window often shows nothing' },
  'apple-app-store-review-prompt-three-times-year':
    { art: 'chips', takeaway: 'Three chances a year, no guarantee any of them show',
      chips: ['3 per year', 'rolling 365 days', 'no confirmation'] },
  'google-play-technical-quality-thresholds-2027':
    { art: 'threshold', band: '1.09% crash / 0.47% ANR limit', takeaway: 'Real numbers now, not just "keep it low"' },
  'google-play-developer-verification-global-removal':
    { art: 'chips', takeaway: 'Most apps are covered, sideloaded ones are the real risk',
      chips: ['99% auto-registered', 'sideloaded apps at risk', 'check Play Console today'] },
  'apple-creative-assets-4-plus-rating-requirement':
    { art: 'diverge', takeaway: "Your app's own age rating doesn't carry over to its assets", a: 'app rating', b: 'asset rating: always 4+' },
  'google-play-contacts-location-pre-review-checks':
    { art: 'threshold', band: 'full enforcement: Jan 27, 2027', takeaway: 'Warnings start Oct 27, three months of runway first' },
  'apple-app-store-rejection-reasons-survey-2026':
    { art: 'bars', takeaway: 'Two guidelines cover more than half of reported rejections',
      bars: [['Guideline 2.1', 34], ['Guideline 5.1.1', 21], ['everything else', 45]] },
  'google-play-games-pc-section-badge':
    { art: 'chips', takeaway: 'A real discovery channel for cross-platform titles',
      chips: ['PC section', 'PC badge', 'buy once, play anywhere'] },
  'apple-korea-age-rating-12-plus-change':
    { art: 'threshold', band: '12+ threshold', takeaway: 'Infrequent profanity or mature themes now crosses the line' },
  'google-play-for-you-default-tab-redesign':
    { art: 'diverge', takeaway: 'The default screen shifted from a chart to a personal feed', a: 'For You (default)', b: 'Top charts (a tap away)' },
  'google-play-pre-registration-auto-install-unified':
    { art: 'chips', takeaway: 'One action now, where it used to take two separate steps',
      chips: ['one combined step', 'fewer taps', 'higher Day 1 conversion'] },
  'apple-app-store-connect-combined-submission':
    { art: 'chips', takeaway: 'One package, one status, instead of juggling several',
      chips: ['In-App Purchases', 'Events + product pages', 'one combined status'] },
  'google-play-muse-install-velocity-case-study':
    { art: 'growth', takeaway: 'Real, reported install velocity moving a rank in one day', label: '#338 to #1 overnight' },
  'iphone-duo-screenshots-required-april-2027':
    { art: 'diverge', takeaway: 'Optional today, required for every submission by April 2027', a: 'optional (now)', b: 'required (April 2027)' },
  'google-play-buyer-state-targeting':
    { art: 'chips', takeaway: 'Four real segments to target, straight from Google’s own docs',
      chips: ['non-buyer', 'one-time buyer', 'repeat buyer', 'lapsed (180d+)'] },
  'apple-creative-assets-asset-library-live':
    { art: 'chips', takeaway: '"Coming this fall" is now actually live, per Apple’s own notes',
      chips: ['Creative Assets', 'Asset Library', 'real-time preview'] },
  'google-play-memory-zero-tap-signin-requirements':
    { art: 'bars', takeaway: 'Two new bars, two different deadlines',
      bars: [['memory checks: Feb 2027', 100], ['zero-tap sign-in: Apr 2027', 75]] },
  'google-play-target-api-level-deadline-extension':
    { art: 'threshold', band: 'extension closes Nov 1', takeaway: 'Aug 31 passed — the real deadline now is November 1' },
  'apple-guideline-4-3b-inactive-app-removal':
    { art: 'chips', takeaway: 'Six named categories, not every app on the Store',
      chips: ['dating', 'flashlight', 'wallpaper', 'fortune telling'] },
  'android-appfunctions-gemini-call-your-app':
    { art: 'diverge', takeaway: 'A second path into your app, straight past the UI',
      a: 'tap through your screens', b: 'Gemini calls the function' },
  'google-play-billing-library-deadline-confusion':
    { art: 'diverge', takeaway: 'Google’s own page gives two different answers',
      a: 'banner says: version 8', b: 'table says: version 7' },
  'apple-bundles-suites-subscriptions':
    { art: 'chips', takeaway: 'Up to 5 developers, one combined subscription',
      chips: ['single-developer Bundle', 'multi-developer Bundle (5 max)', 'Suite (15 apps)'] },
  'google-play-protected-with-play-app-integrity-moved':
    { art: 'diverge', takeaway: 'The old page is gone, not the settings',
      a: 'App integrity (old page)', b: 'Protected with Play (now)' },
  'play-console-ai-tools-grow-overview-changes':
    { art: 'chips', takeaway: 'Real changes, confirmed by Google’s own I/O 2026 post',
      chips: ['Grow page: 1-click listing', 'CSV listing upload', 'agentic catalog tools'] },
  'apple-win-back-offers-setup-guide':
    { art: 'bars', takeaway: 'The real limits, straight from Apple’s own page',
      bars: [['350 offers / subscription', 100], ['5 active / storefront', 20]] },
  'apple-app-replacement-entitlement':
    { art: 'diverge', takeaway: 'What it covers, and what Apple never mentions',
      a: 'covers: data + settings', b: 'silent on: ratings, reviews, rank' },
  'ask-play-app-comparisons-search-results':
    { art: 'chips', takeaway: 'Built from your listing and reviews, shown next to a rival’s',
      chips: ['store listing text', 'user reviews', 'side-by-side in search'] },
  'app-preview-videos-missing-iphone-october-2026':
    { art: 'drop', takeaway: 'Apple confirmed it, and the fix is still only partial', mark: 'Oct 5, 2026' },
  'google-play-apps-experience-lower-fees':
    { art: 'bars', takeaway: 'Qualified rates, straight from Google’s own program page',
      bars: [['standard: 25% existing installs', 100], ['qualified: 20% existing installs', 80]] },
  'apple-hidden-features-creative-assets-guidelines':
    { art: 'chips', takeaway: 'Two new rules, straight from Apple’s own guidelines page',
      chips: ['2.5.19: no hidden features', '2.3.14: creative asset limits'] },
  'google-play-usage-based-billing-ai-apps':
    { art: 'threshold', band: 'balance tops up here', takeaway: 'Built for apps whose real cost per user actually swings' },
  'google-play-mixed-carts-subscriptions-one-time':
    { art: 'funnel', takeaway: 'One API call, one checkout sheet, straight from Google’s own post',
      steps: ['subscription', '+ one-time items', 'one checkout'] },
  'grab-r8-baseline-profiles-anr-case-study':
    { art: 'bars', takeaway: 'R8 Full Mode and Baseline Profiles, per Google’s own case study',
      bars: [['ANRs before', 100], ['ANRs after R8 + profiles', 68]] },
  'apple-homeview-widgets-carplay-developer-agreement':
    { art: 'diverge', takeaway: 'Your widget is in by default, straight from Apple’s own agreement',
      a: 'on by default', b: 'off: only if you flag it' },
  'google-play-manage-contacts-permission-declaration':
    { art: 'chips', takeaway: 'Most apps land on “probably not,” per Google’s own examples',
      chips: ['save a contact: no permission', 'pick a contact: no permission', 'dialer replacement: needs it'] },
  'apple-accessibility-declarations-api':
    { art: 'diverge', takeaway: 'Accessibility labels, now scriptable per device family',
      a: 'before: typed by hand', b: 'now: one API call' },
  'google-play-ai-studio-personal-apps-no-developer-account':
    { art: 'diverge', takeaway: 'A personal install, not a public listing',
      a: 'internal testing: needs dev account', b: 'personal install: just a Google account' },
  'app-review-reply-rate-benchmarks-2026':
    { art: 'bars', takeaway: 'Market-wide, per AppFollow’s own 92.9M-review report',
      bars: [['Finance: 51%', 100], ['market average: 24.2%', 48], ['Social: 9%', 18]] },
  'app-store-connect-webhooks-launch-day-automation':
    { art: 'diverge', takeaway: 'Straight from Apple’s own Help page',
      a: 'before: refresh and check', b: 'now: App Store Connect notifies you' },
  'google-play-engage-sdk-nine-categories':
    { art: 'chips', takeaway: 'Two sources, two different counts',
      chips: ['Oct 13 post: 9 categories', 'eligibility page: 12 categories', 'confirmed: Education + Health & Fitness'] },
  'apple-customer-review-summarizations-api':
    { art: 'diverge', takeaway: 'Straight from Apple’s own API docs',
      a: 'before: check the listing by hand', b: 'now: one API call per territory' },
  'apple-ai-content-apps-removal-risk-guideline-1-2':
    { art: 'chips', takeaway: 'Named by name, straight from Apple’s own guideline',
      chips: ['social apps', 'UGC platforms', 'AI content creation apps'] },
  'google-play-instant-apps-retired':
    { art: 'threshold', band: 'retired Dec 2025', takeaway: 'Straight from Google’s own developer docs' },
  'apple-featuring-nomination-holiday-lead-time':
    { art: 'diverge', takeaway: 'Straight from Apple’s own App Store Connect page',
      a: 'vendor guides say: 8-12 weeks', b: 'Apple’s own page says: 3 weeks minimum' },
  'google-play-monetize-insights-orders-api':
    { art: 'chips', takeaway: 'Straight from Google’s own developer blog',
      chips: ['Sales Channel data', 'cart conversion + ARPPU', 'Orders API'] },
  'llm-app-recommendations-research-study':
    { art: 'bars', takeaway: 'Per the study’s own count of real ranking criteria',
      bars: [['criteria outside ASO', 100], ['criteria matching ASO', 38]] },
  'ask-play-video-citations-timestamps':
    { art: 'diverge', takeaway: 'Straight from Google’s own October 2026 release notes',
      a: 'before: a text citation', b: 'now: a video, timestamped' },
  'apple-subscription-price-increase-thresholds-by-country':
    { art: 'bars', takeaway: 'Straight from Apple’s own per-country reference table',
      bars: [['US: $5 / $50', 60], ['India: 500 / 5,000 INR', 45], ['Germany: consent required', 100]] },
  'app-store-connect-sales-trends-removal-timeline':
    { art: 'threshold', band: 'removal begins mid-2026', takeaway: 'Straight from Apple’s own forum post' },
  'unitq-broken-basics-vs-feature-requests-report':
    { art: 'bars', takeaway: 'Per unitQ’s own 67.7M-review report',
      bars: [['broken basics complaints', 100], ['feature requests', 17]] },
  'play-policy-insights-android-studio':
    { art: 'diverge', takeaway: 'Straight from Google’s own Android Studio docs',
      a: 'before: find out at review', b: 'now: flagged in the IDE' },
  'apple-app-review-2025-transparency-report-stats':
    { art: 'bars', takeaway: 'Straight from Apple’s own 2025 Transparency Report',
      bars: [['submissions reviewed', 100], ['submissions rejected: 23%', 23]] },
  'does-apple-ocr-index-screenshot-text':
    { art: 'diverge', takeaway: 'One real test found no strong evidence',
      a: 'claim: screenshots are indexed', b: 'test: no strong evidence found' },
  'google-play-2025-safety-report-review-bombing':
    { art: 'bars', takeaway: 'Straight from Google’s own 2025 safety report',
      bars: [['apps blocked: 1.75M', 100], ['spam reviews blocked: 160M', 91]] },
  'choosing-app-store-category-what-changes':
    { art: 'diverge', takeaway: 'Straight from Apple’s own category page',
      a: 'primary: tab + search filter', b: 'secondary: Time Allowance, Kids' },
  'soft-launch-strategy-before-global-release':
    { art: 'funnel', takeaway: 'Real users, real data, before the global push',
      steps: ['soft launch market', 'real retention + conversion data', 'global release'] },
  'apple-iap-price-points-territories':
    { art: 'chips', takeaway: 'One base price, straight from Apple’s own guidance',
      chips: ['1 base country', '174 other storefronts', '43 currencies'] },
  'google-play-pre-launch-report-explained':
    { art: 'chips', takeaway: 'Free, automatic, and easy to skip',
      chips: ['crashes', 'accessibility gaps', 'basic security issues'] },
  'keyword-cannibalization-across-your-own-apps':
    { art: 'diverge', takeaway: 'Your own apps, competing for the same search',
      a: 'two apps, same keyword', b: 'two apps, two clear lanes' },
  'does-reinstalling-count-as-new-install':
    { art: 'diverge', takeaway: 'Neither store confirms the equivalence',
      a: 'feels like: a new install', b: 'confirmed: not the same signal' },
  'google-play-testing-tracks-open-closed-internal':
    { art: 'chips', takeaway: 'Three tracks, three different jobs',
      chips: ['internal: your team', 'closed: invited', 'open: anyone opts in'] },
  'does-phased-release-affect-your-ranking':
    { art: 'qa', takeaway: "Apple's own page never ties this to ranking" },
  'star-rating-decimal-rounding-myth':
    { art: 'threshold', takeaway: 'One review barely moves a rounded average', band: 'same whole-star range' },
  'installs-vs-active-installs-which-to-watch':
    { art: 'diverge', takeaway: 'One number only climbs, the other tells the truth',
      a: 'installs: ever climbs', b: 'active installs: can fall' },
  'promotional-text-app-store-ranking':
    { art: 'qa', takeaway: 'Editable anytime, but never part of search' },
  'minimum-os-version-conversion-tradeoff':
    { art: 'funnel', takeaway: 'The hit lands on reach, not on your conversion rate',
      steps: ['target market', 'eligible on your min OS', 'can even see Install'] },
  'rating-vs-review-two-different-signals':
    { art: 'diverge', takeaway: 'One tap vs one paragraph, two very different pools',
      a: 'rating: a star tap', b: 'review: written text, optional' },
  'branded-vs-non-branded-keyword-traffic':
    { art: 'diverge', takeaway: 'Only one half is actually new discovery',
      a: 'branded: already knew you', b: 'non-branded: found you fresh' },
  'unpublish-republish-play-store-ranking':
    { art: 'qa', takeaway: 'Your history rides along the whole time, hidden or not' },
  'testflight-external-testing-app-store-ranking':
    { art: 'chips', takeaway: "Apple's own page never ties this to ranking",
      chips: ['100 internal testers', '10,000 external testers', 'zero ranking credit'] },
  'policy-warning-vs-takedown-what-each-means':
    { art: 'diverge', takeaway: 'One is a chance to fix it, the other already happened',
      a: 'warning: usually still live', b: 'takedown: already down' },
  'switching-primary-language-keyword-rankings':
    { art: 'qa', takeaway: 'Only the markets with no listing of their own change' },
  'does-keyword-order-matter-ios-keyword-field':
    { art: 'chips', takeaway: 'The real waste is repetition, not word order',
      chips: ['100 characters total', 'a flat list, not a ranking', 'repeats waste real space'] },
  'featured-vs-sponsored-whats-the-difference':
    { art: 'diverge', takeaway: 'One you earn, the other you buy',
      a: 'featured: editorial pick', b: 'sponsored: budget and bid' },
  'restricting-countries-ranking-impact':
    { art: 'qa', takeaway: 'Each country runs on its own local signals' },
  'app-clips-discovery-vs-trial':
    { art: 'diverge', takeaway: 'One removes friction, the other drives discovery',
      a: 'App Clip: a specific trigger', b: 'App Store: search and browse' },
  'does-keyword-capitalization-matter':
    { art: 'qa', takeaway: 'App, app, and APP match the same either way' },
  'targeting-competitor-brand-name-as-keyword':
    { art: 'diverge', takeaway: "A brand's own name usually wins its own search",
      a: 'their brand name', b: 'your real keyword slot' },
  'package-name-change-play-store-history':
    { art: 'qa', takeaway: 'One ID is the anchor, nothing else is' },
  'when-to-ask-for-a-review-matters-more-than-often':
    { art: 'diverge', takeaway: 'The moment matters more than the count',
      a: 'right after a real win', b: 'mid-task, loading, an error' },
  'number-of-iaps-listed-conversion':
    { art: 'threshold', takeaway: 'Past a point, more choices means more stalling',
      band: 'too many to compare quickly' },
  'does-description-length-matter-or-first-lines':
    { art: 'qa', takeaway: "What's past the fold might as well not exist" },
  'does-99-cent-pricing-change-conversion':
    { art: 'qa', takeaway: 'A grocery-aisle trick, untested inside your own app' },
  'does-editing-a-review-later-change-anything':
    { art: 'diverge', takeaway: 'Same review, quietly updated in place',
      a: 'what you replied to', b: 'what it says now' },
  'internal-app-sharing-vs-testing-tracks':
    { art: 'diverge', takeaway: 'A quick link vs a real testing process',
      a: 'app sharing: one fast link', b: 'testing tracks: real history' },
  'ask-to-buy-pending-purchases-conversion-funnel':
    { art: 'qa', takeaway: 'Pending is not the same as abandoned' },
  'showing-price-range-iap-conversion':
    { art: 'qa', takeaway: 'One rare purchase can set the whole ceiling' },
  'supported-languages-count-trust-signal':
    { art: 'diverge', takeaway: 'The count impresses, the gap breaks it',
      a: 'claimed on the listing', b: 'what a real user finds' },
  'dedicated-support-email-trust-signal':
    { art: 'qa', takeaway: "The setup behind it matters, not the address itself" },
  'app-preview-video-autoplay-conversion':
    { art: 'funnel', takeaway: 'Most of your audience never gets past second one',
      steps: ['video exists', 'autoplay or a tap', 'actually watched'] },
  'managed-publishing-control-release-timing':
    { art: 'diverge', takeaway: 'Approval and release become two separate moments',
      a: 'review clears', b: 'you choose the moment' },
  'year-version-number-in-title-keyword-matching':
    { art: 'qa', takeaway: "Only a real match if your category searches that way" },
  'removing-dead-keywords-frees-up-space':
    { art: 'threshold', takeaway: 'A dead slot is still a slot something else could use',
      band: 'producing nothing, taking up space' },
  'secondary-category-reset-primary-ranking':
    { art: 'diverge', takeaway: 'Extra reach, not a swap for what you already built',
      a: 'primary: untouched', b: 'secondary: added on top' },
  'literal-translation-vs-cultural-adaptation-keywords':
    { art: 'diverge', takeaway: 'Correct in the dictionary is not the same as searched',
      a: 'translated correctly', b: 'what locals actually type' },
  'unreleased-status-carry-forward-after-launch':
    { art: 'funnel', takeaway: 'The real ranking clock starts at the public launch',
      steps: ['unreleased, link only', 'feedback and fixes', 'public, signal begins'] },
  'verified-purchase-review-weight':
    { art: 'qa', takeaway: 'Same math, more convincing to a human reader' },
  'checking-your-own-listing-on-one-device-bias':
    { art: 'qa', takeaway: 'Fine on your phone is not the same as fine everywhere' },
  'showing-install-count-publicly-conversion':
    { art: 'diverge', takeaway: 'A big number next to a weak score reads as a warning',
      a: 'install count: popularity', b: 'rating: quality' },
  'refund-request-prevent-or-delay-bad-review':
    { art: 'qa', takeaway: 'The money gets fixed, the frustration does not' },
  'contains-ads-label-conversion':
    { art: 'qa', takeaway: 'What it depends on: your category, not the label itself' },
  'permission-prompts-first-launch-retention':
    { art: 'funnel', takeaway: 'A wall upfront loses users before they see anything',
      steps: ['app opens', 'permission wall', 'the actual product'] },
  'repeating-keyword-title-and-keyword-field':
    { art: 'qa', takeaway: 'Already checked, not a dial you can turn up again' },
  'deleting-a-review-does-anything-still-count':
    { art: 'diverge', takeaway: 'One leaves the pool, the other just changes value',
      a: 'deleted: gone from the average', b: 'lowered: still counted' },
  'similar-apps-carousel-organic-or-different':
    { art: 'diverge', takeaway: 'Two different paths, the same install screen',
      a: 'keyword: a typed search', b: "carousel: the store's own call" },
  'supporting-both-orientations-tablet-conversion':
    { art: 'qa', takeaway: 'A locked screen feels different on a tablet than a phone' },
  'screenshots-per-device-size-or-one-set':
    { art: 'threshold', takeaway: 'One set rarely carries over to a different shape',
      band: 'built for a different device size' },
  'last-updated-date-visible-trust-signal':
    { art: 'diverge', takeaway: 'A human reads this date, an algorithm reads something else',
      a: 'visible date: human judgment', b: 'ranking signal: the store’s own math' },
  'review-length-affect-weight':
    { art: 'qa', takeaway: 'Same stars, same weight, no matter the word count' },
  'plural-vs-singular-keyword':
    { art: 'qa', takeaway: 'One form can get credit the other form misses' },
  'external-award-badge-conversion':
    { art: 'diverge', takeaway: 'The same badge means nothing without recognition',
      a: 'source they know', b: 'source they don’t' },
  'in-app-update-api-flexible-vs-immediate':
    { art: 'diverge', takeaway: 'Two modes, built for opposite kinds of urgency',
      a: 'flexible: background, no block', b: 'immediate: full block, restart' },
  'forced-account-creation-before-first-use':
    { art: 'funnel', takeaway: 'A wall before any value loses people who would have stayed',
      steps: ['app opens', 'sign-up wall', 'the actual product'] },
  'screenshot-order-or-just-the-first-one':
    { art: 'qa', takeaway: 'The first one is seen by everyone. The rest, only by the curious.' },
  'supported-device-list-affects-what-you-rank-for':
    { art: 'funnel', takeaway: 'Not a lower rank. Not a candidate at all.',
      steps: ['user searches', 'device check', 'your app, if eligible'] },
  'free-and-paid-version-split-keyword-rankings':
    { art: 'diverge', takeaway: 'One product, two listings, one shared pool of searches',
      a: 'free listing: its own signal', b: 'paid listing: its own signal' },
  'do-reviews-from-an-old-version-still-count':
    { art: 'qa', takeaway: 'Fixed the bug. The review it caused is still full weight.' },
  'mentioning-competitor-name-in-description-risk':
    { art: 'diverge', takeaway: 'Same name, two very different kinds of risk',
      a: 'as a keyword: mostly ineffective', b: 'in your copy: a policy risk' },
  'number-of-screenshots-affect-conversion':
    { art: 'qa', takeaway: 'Four strong screenshots beat eight weak ones' },
  'broken-privacy-policy-link-hurt-ranking':
    { art: 'funnel', takeaway: 'Not a rank penalty. A listing pulled from search entirely.',
      steps: ['link breaks quietly', 'compliance flag', 'listing out of search'] },
  'app-store-connect-retention-messages-subscriptions':
    { art: 'funnel', takeaway: 'A new moment to make your case, right before they leave',
      steps: ['subscriber starts cancel', 'retention message', 'win-back offer, if they still leave'] },
  'age-rating-content-descriptors-shared-location-dating':
    { art: 'threshold', takeaway: 'A real deadline, not a soft suggestion',
      band: 'must be declared by Jan 12, 2027' },
  'editors-choice-badge-ranking-weight-or-visibility':
    { art: 'diverge', takeaway: 'Two different channels, not one ranking signal',
      a: 'keyword rank: matching and signals', b: 'curation: a human choice' },
  'emoji-in-title-keyword-matching':
    { art: 'diverge', takeaway: 'No searchable text, no effect on matching either way',
      a: 'visual: catches the eye', b: 'matching: carries no text' },
  'order-of-iap-list-affect-conversion':
    { art: 'funnel', takeaway: 'Attention drops off fast after the first item',
      steps: ['item 1: seen by everyone', 'item 2-3: seen by most', 'item 5+: seen by few'] },
  'target-audience-age-group-setting-visibility':
    { art: 'diverge', takeaway: 'Two separate declarations, easy to let drift apart',
      a: 'content rating: what’s inside', b: 'target audience: who it’s for' },
  'google-play-four-pillars-of-app-quality':
    { art: 'chips', takeaway: 'Four named pillars, each with a Good and a Great bar',
      chips: ['core value', 'user experience', 'technical quality', 'privacy and security'] },
  'flagging-a-fake-review-removed-or-just-reviewed':
    { art: 'funnel', takeaway: 'Still live, still counted, while the flag sits in review',
      steps: ['review flagged', 'store reviews it', 'removed, only if it violates policy'] },
  'day-of-week-submission-affect-review-speed':
    { art: 'qa', takeaway: 'No store has ever put a number behind this one' },
  'changing-subtitle-often-same-risk-as-title':
    { art: 'threshold', takeaway: 'Real keyword weight, just below the title',
      band: 'real weight, below the title' },
  'numerals-vs-spelled-out-numbers-keyword-matching':
    { art: 'diverge', takeaway: 'Looks the same to a person, not always to search',
      a: '"5": a numeral', b: '"five": spelled out' },
  'replying-to-reviews-in-users-own-language':
    { art: 'diverge', takeaway: 'Same words, read very differently depending on the language',
      a: 'their language: real attention', b: 'a different one: a template' },
  'limited-time-badge-conversion':
    { art: 'threshold', takeaway: 'Real urgency works. A badge that never expires stops working.',
      band: 'never actually expires' },
  'developer-website-link-trust-ranking':
    { art: 'diverge', takeaway: 'The link existing and the link actually working are two different things',
      a: 'the checkbox: a link is set', b: 'the real effect: what it opens to' },
  'multiple-unrelated-apps-one-developer-trust':
    { art: 'diverge', takeaway: 'One page, read very differently depending on what else is on it',
      a: 'focused: apps back each other up', b: 'scattered: less confidence in any one' },
  'does-category-name-count-as-free-keyword':
    { art: 'diverge', takeaway: 'Two separate systems, easy to mix up',
      a: 'keyword field: feeds search', b: 'category: feeds browse and charts' },
  'requires-internet-connection-affect-conversion':
    { art: 'funnel', takeaway: 'A silent drop, before anyone leaves a complaint',
      steps: ['weak signal on install', 'silent failure', 'closes app, never reviews'] },
  'icon-similar-to-competitor-recognition':
    { art: 'diverge', takeaway: 'Borrowed familiarity can help, or backfire entirely',
      a: 'works: a brief familiar ride', b: 'backfires: mistaken identity' },
  'google-play-auto-translates-listing-languages':
    { art: 'qa', takeaway: 'Shown in their language either way, machine-made or not' },
  'replying-reset-review-position-top':
    { art: 'diverge', takeaway: 'Two different dates, and only one sets the sort order',
      a: 'review date: sets the position', b: 'reply date: attached, not counted' },
  'age-rating-questionnaire-reviewed-every-update':
    { art: 'threshold', takeaway: 'Stays accurate only if you update it yourself',
      band: 'content changed, rating didn’t' },
  'keyword-stuffing-app-name-suspension-risk':
    { art: 'threshold', takeaway: 'Google’s own word for this isn’t "ineffective." It’s "suspension."',
      band: 'repetitive or irrelevant keywords' },
  'submitting-new-build-while-in-review-slow-down':
    { art: 'diverge', takeaway: 'The fix that feels fast often costs more than waiting',
      a: 'wait: ships on time', b: 'resubmit: review starts over' },
  'reply-address-every-point-or-short-thanks':
    { art: 'diverge', takeaway: 'The same short line, read two very different ways',
      a: 'a compliment: short fits fine', b: 'a real problem: reads as dismissive' },
  'claiming-number-one-app-description-policy':
    { art: 'threshold', takeaway: 'Not about whether it’s true. About the kind of claim itself.',
      band: 'ranking or performance claim' },
  'lifetime-purchase-vs-subscription-conversion':
    { art: 'diverge', takeaway: 'Two different questions, not one price point',
      a: 'subscription: worth it, ongoing', b: 'lifetime: worth it, once, for certainty' },
  'long-keyword-phrase-vs-short-keywords-indexing':
    { art: 'diverge', takeaway: 'Not guaranteed to match the same searches',
      a: 'one phrase: an exact combination', b: 'separate words: a wider, looser net' },
  'zero-reviews-worse-than-few-negative':
    { art: 'diverge', takeaway: 'Some real proof beats a blank page',
      a: 'a few mixed reviews: real evidence', b: 'zero reviews: nothing to go on' },
  'minimum-storage-requirement-affect-conversion':
    { art: 'diverge', takeaway: 'Two different numbers, only one shown clearly',
      a: 'download size: what you see', b: 'real footprint: what it settles into' },
  'family-sharing-affect-install-count-conversion':
    { art: 'diverge', takeaway: 'One purchase, counted as several installs',
      a: 'raw installs: every device', b: 'real decisions: often just one' },
  'google-play-points-affect-conversion-or-loyalty':
    { art: 'diverge', takeaway: 'Nothing to reward yet, versus real repeat activity',
      a: 'new install: nothing to reward', b: 'existing user: real activity to reward' },
  'developer-name-indexed-as-keyword':
    { art: 'diverge', takeaway: 'Two different things, easy to treat as one',
      a: 'title, keyword field: feeds search', b: 'developer name: no confirmed role' },
  'long-splash-screen-day-one-retention':
    { art: 'threshold', takeaway: 'The same delay, costing far more at the very start',
      band: 'before any trust exists yet' },
  'pre-orders-affect-ranking-before-launch':
    { art: 'funnel', takeaway: 'All at once, right at launch, not gradually before it',
      steps: ['pre-order: a promise', 'launch day', 'automatic install, for everyone'] },
  'user-review-mentioning-competitor-flagged':
    { art: 'diverge', takeaway: 'Your copy and a user’s own review face different rules',
      a: 'your description: real limits', b: 'their review: usually just fine' },
  'duplicate-apps-different-bundle-ids-content':
    { art: 'threshold', takeaway: 'A new ID changes nothing about the real comparison',
      band: 'near-identical, nothing else different' },
  'internal-test-locks-out-open-closed-testing':
    { art: 'threshold', takeaway: 'A real, stated rule, not a vague guideline',
      band: 'locked out until you opt out' },
  'free-trial-no-credit-card-convert-better':
    { art: 'diverge', takeaway: 'More signups, or more pre-qualified ones. Not both at once.',
      a: 'no card: more signups', b: 'card upfront: fewer, more committed' },
  'punctuation-in-title-keyword-matching':
    { art: 'diverge', takeaway: 'Reads the same to a person, not confirmed the same to search',
      a: 'a hyphen or ampersand: a style choice', b: 'matching: not guaranteed identical' },
  'account-deletion-in-app-or-support-link':
    { art: 'diverge', takeaway: 'Same end result, a different path to get there',
      a: 'in-app flow: meets the bar', b: 'support email: a different path' },
  'total-rating-count-trust-signal':
    { art: 'diverge', takeaway: 'Same score, read very differently depending on the count',
      a: 'few ratings: thin proof', b: 'many ratings: real consensus' },
  'icon-transparent-vs-solid-background':
    { art: 'diverge', takeaway: 'What a design file shows and what a real screen shows can differ',
      a: 'design preview: clean, as planned', b: 'real screen: depends what’s behind it' },
  'new-developer-testing-requirement-blocks-pre-registration':
    { art: 'threshold', takeaway: 'One requirement, gating more than just your launch',
      band: 'locked out of pre-registration and open testing too' },
  'in-app-prompt-rating-vs-direct-store-rating':
    { art: 'diverge', takeaway: 'Same rating system, a very different mix of who shows up',
      a: 'store page: strong opinions seek it out', b: 'in-app prompt: reaches the quiet majority' },
  'dark-mode-support-affect-conversion':
    { art: 'diverge', takeaway: 'A screenshot and a feature solve two different problems',
      a: 'dark screenshot: affects the install tap', b: 'real support: affects what happens after' },
  'install-to-open-rate-ranking-signal':
    { art: 'qa', takeaway: 'Not confirmed as a ranking factor, still worth fixing either way' },
  'merging-two-apps-into-one-ratings-history':
    { art: 'diverge', takeaway: 'An ownership transfer carries history. A merge does not.',
      a: 'transfer: same listing, history stays', b: 'merge: two histories, neither blends' },
  'showing-price-in-screenshots-conversion':
    { art: 'diverge', takeaway: 'The same honest number helps one model and hurts another',
      a: 'premium: price pre-qualifies', b: 'freemium: price adds friction early' },
  'app-store-listing-age-as-trust-signal':
    { art: 'growth', takeaway: 'Age itself is not the signal. What it builds up over time is.', label: 'reviews and history' },
  'review-mentioning-competitor-name-search-surfacing':
    { art: 'qa', takeaway: 'Review text is not a documented input to search matching' },
  'keyword-repetition-count-long-description':
    { art: 'threshold', takeaway: 'One natural mention covers it. More repeats just risk stuffing.',
      band: 'past this point, it reads as keyword stuffing' },
  'seasonal-icon-swap-reset-ranking-signals':
    { art: 'qa', takeaway: 'A temporary icon is a recognition risk, not a ranking reset' },
  'subscription-group-default-offer-ranking':
    { art: 'qa', takeaway: 'Not a direct ranking input, only an indirect one through retention' },
  'app-store-ownership-transfer-history-carryover':
    { art: 'diverge', takeaway: 'Same goal as Google Play transfer, gated by eligibility rules',
      a: 'qualifying transfer: history stays', b: 'new submission: starts from zero' },
  'structuring-app-content-for-llm-citation':
    { art: 'diverge', takeaway: 'An LLM extracts facts. It does not read a pitch the way a person does.',
      a: 'plain fact: easy to extract', b: 'persuasive copy: fact buried in framing' },
  'closed-testing-to-production-reviews-carryover':
    { art: 'qa', takeaway: 'Testing and production are the same listing. Reviews carry straight through.' },
  'can-developer-pin-review-top-listing':
    { art: 'qa', takeaway: 'No pin button exists. Only indirect levers shape what surfaces.' },
  'text-captions-screenshots-conversion':
    { art: 'diverge', takeaway: 'A caption earns its space only by adding what the image cannot',
      a: 'adds a real benefit: helps', b: 'restates the image: clutter' },
  'large-screen-quality-tier-phone-ranking':
    { art: 'qa', takeaway: 'A large screen grade and phone ranking measure different things' },
  'apple-app-replacement-feature-explained':
    { art: 'qa', takeaway: 'Icon and data move over. Whether ratings do is not documented yet.' },
  'preorder-price-change-affects-existing-preorders':
    { art: 'threshold', takeaway: "Apple charges the lower of two prices. Pre-orderers can't lose.",
      band: 'protected: always charged the lower price' },
  'developer-reply-character-limit-reviews':
    { art: 'threshold', takeaway: 'Both consoles cap reply length. Check the field, not an old number.',
      band: 'over the limit: submission blocked' },
  'subscription-price-increase-notice-requirements':
    { art: 'qa', takeaway: "Google states a day count. Apple's own page does not." },
  'video-poster-frame-acts-like-screenshot':
    { art: 'qa', takeaway: '100% of visitors see the poster frame. Not all watch the video.' },
  'staggered-rollout-percentage-visibility-ranking':
    { art: 'qa', takeaway: 'A rollout percentage controls updates, not store visibility' },
  'google-play-in-app-review-cooldown-undocumented':
    { art: 'diverge', takeaway: 'One platform publishes the number. The other describes a quota.',
      a: 'Apple: 3 times per year, stated', b: 'Google: internal quota, not published' },
  'apostrophe-in-keyword-matching':
    { art: 'diverge', takeaway: 'Reads the same to a person, not confirmed the same to search',
      a: "women's shoes: with apostrophe", b: 'womens shoes: matching not guaranteed' },
  'imessage-sticker-extension-own-search-ranking':
    { art: 'qa', takeaway: 'A bundled extension inherits its listing. It does not rank on its own.' },
  'renaming-developer-account-affect-ranking':
    { art: 'qa', takeaway: "Google's ranking docs name title and ratings. Not the developer name." },
  'session-length-google-play-ranking-signal':
    { art: 'threshold', takeaway: 'Session length is not a named pillar. It still warns you early.',
      band: 'documented pillars: value, experience, quality, privacy' },
  'support-marketing-url-affect-ranking':
    { art: 'qa', takeaway: "A Support URL is a review rule. It isn't a listed ranking input." },
  'android-app-shortcuts-play-store-discovery':
    { art: 'qa', takeaway: 'Shortcuts help an installed user. They do not help search find you.' },
  'universal-app-iphone-ipad-rank-differ':
    { art: 'diverge', takeaway: 'Same listing, same keywords. A device gap usually traces elsewhere',
      a: 'one shared record: title, keywords, category', b: 'device gap: usually account, location, or timing' },
  'teacher-approved-badge-ranking-or-curation':
    { art: 'qa', takeaway: "Teacher Approved is a rating program. It isn't a listed ranking input." },
  'game-center-app-store-search-ranking':
    { art: 'diverge', takeaway: 'Two discovery systems, never cross-referenced by Apple',
      a: 'Game Center: Games app, widgets, Friends Are Playing', b: 'search rank: title, subtitle, keywords, category' },
  'more-screenshots-rank-or-just-convert':
    { art: 'qa', takeaway: 'Screenshots are not a named ranking input on either platform.' },
  'accessibility-nutrition-labels-search-relevance':
    { art: 'threshold', takeaway: "A confirmed search input, not just a product page detail",
      band: 'confirmed: can make a search query more relevant' },
  'ai-generated-content-policy-ranking':
    { art: 'qa', takeaway: 'A content-safety rule, not a listed ranking input.' },
  'backend-downtime-android-vitals-ranking':
    { art: 'diverge', takeaway: 'The outage is not tracked. A bad crash path from it is',
      a: 'server outage: not a vitals metric', b: 'unhandled exception from it: counts as a crash' },
  'android-app-bundle-affect-play-ranking':
    { art: 'qa', takeaway: 'Required for packaging. Not named as a ranking input.' },
  'does-google-play-auto-translate-reviews':
    { art: 'qa', takeaway: 'Confirmed for Google Play. Not confirmed for Apple.' },
  'minimum-os-version-search-eligibility':
    { art: 'qa', takeaway: 'A confirmed install gate. An unconfirmed search question.' },
  'excessive-wake-locks-play-visibility':
    { art: 'threshold', takeaway: 'A third core vital, with its own 5% published threshold',
      band: 'bad behavior threshold: 5% overall, no per-device number' },
  'in-app-purchase-own-app-store-search-result':
    { art: 'qa', takeaway: 'A documented search lane. Not a boost to your app rank.' },
  'asking-all-users-review-at-once-manipulation':
    { art: 'qa', takeaway: 'The policy line is method, not volume or timing.' },
  'data-safety-section-affect-ranking':
    { art: 'qa', takeaway: 'The cost is removal or blocked updates, not a rank hit.' },
  'inaccurate-privacy-label-removal-risk':
    { art: 'qa', takeaway: 'Grouped with metadata rules. The cost is removal.' },
  'core-vitals-vs-other-vitals-visibility':
    { art: 'diverge', takeaway: 'Six vitals get the visibility claim. The rest stay silent',
      a: 'core vitals: crash, ANR, wake locks, memory', b: 'other vitals: no visibility claim either way' },
  'core-spotlight-app-store-search-ranking':
    { art: 'qa', takeaway: 'A private, on-device index. Not an App Store ranking input.' },
  'android-app-links-play-store-search-ranking':
    { art: 'qa', takeaway: 'App Links route a tap. They do not feed Play search.' },
  'developer-card-app-store-search-ranking':
    { art: 'qa', takeaway: 'A named search result type. Not a listed rank factor.' },
  'top-grossing-vs-top-free-chart-calculation':
    { art: 'qa', takeaway: 'Neither chart has a published calculation anywhere.' },
};

/* ------------------------------- art pieces ------------------------------- */
// Every piece draws into the same 1000x300 viewBox so the card layout below
// never has to care which one it got.
const VB = { w: 1000, h: 300 };
const path = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ');
const series = (vals) => vals.map((v, i) => [40 + (i * (VB.w - 80)) / (vals.length - 1), VB.h - 30 - (v / 100) * (VB.h - 70)]);

const ART = {
  drop: (a, s) => {
    const vals = [62, 66, 61, 68, 64, 70, 24, 20, 27, 22];
    const pts = series(vals);
    const mx = pts[6][0];
    return `
      <path d="${path(pts)}" fill="none" stroke="${a}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>
      ${pts.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i === 6 ? 11 : 6}" fill="${i === 6 ? '#be123c' : a}"/>`).join('')}
      <line x1="${mx}" y1="10" x2="${mx}" y2="${VB.h - 20}" stroke="#be123c" stroke-width="3" stroke-dasharray="9 8" opacity="0.75"/>
      <text x="${mx + 16}" y="34" font-size="26" font-weight="700" fill="#be123c">${s.mark}</text>`;
  },
  threshold: (a, s) => {
    const pts = series([30, 34, 40, 46, 58, 72, 80]);
    return `
      <rect x="0" y="0" width="${VB.w}" height="${VB.h * 0.42}" fill="#be123c" opacity="0.09"/>
      <line x1="0" y1="${VB.h * 0.42}" x2="${VB.w}" y2="${VB.h * 0.42}" stroke="#be123c" stroke-width="4" stroke-dasharray="10 8"/>
      <text x="14" y="${VB.h * 0.42 - 16}" font-size="25" font-weight="700" fill="#be123c">${s.band}</text>
      <path d="${path(pts)}" fill="none" stroke="${a}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
      ${pts.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i === pts.length - 1 ? 12 : 6}" fill="${i === pts.length - 1 ? '#be123c' : a}"/>`).join('')}`;
  },
  diverge: (a, s) => {
    const A = series([40, 46, 52, 58, 66, 74, 82]);
    const B = series([44, 45, 44, 46, 45, 44, 46]);
    return `
      <path d="${path(A)}" fill="none" stroke="${a}" stroke-width="7" stroke-linecap="round"/>
      <path d="${path(B)}" fill="none" stroke="#98a0b0" stroke-width="7" stroke-linecap="round" stroke-dasharray="12 10"/>
      <text x="${A[6][0] - 10}" y="${A[6][1] - 22}" font-size="26" font-weight="700" fill="${a}" text-anchor="end">${s.a}</text>
      <text x="${B[6][0] - 10}" y="${B[6][1] + 44}" font-size="26" font-weight="700" fill="#7b8496" text-anchor="end">${s.b}</text>`;
  },
  growth: (a, s) => {
    const pts = series([26, 34, 40, 49, 55, 66, 74, 84]);
    return `
      <path d="${path(pts)} L${pts[pts.length - 1][0]},${VB.h - 20} L${pts[0][0]},${VB.h - 20} Z" fill="${a}" opacity="0.12"/>
      <path d="${path(pts)}" fill="none" stroke="${a}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
      ${pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="6" fill="${a}"/>`).join('')}
      <text x="40" y="34" font-size="26" font-weight="700" fill="${a}">${s.label}</text>`;
  },
  wave: (a) => {
    const pts = series([30, 48, 72, 86, 70, 44, 28, 40, 66, 84]);
    return `
      <path d="${path(pts)}" fill="none" stroke="${a}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
      ${[3, 9].map((i) => `<circle cx="${pts[i][0]}" cy="${pts[i][1]}" r="12" fill="${a}"/>`).join('')}
      <text x="${pts[3][0]}" y="${pts[3][1] - 24}" font-size="25" font-weight="700" fill="${a}" text-anchor="middle">peak</text>
      <text x="${pts[6][0]}" y="${pts[6][1] + 44}" font-size="25" font-weight="700" fill="#7b8496" text-anchor="middle">off-season</text>`;
  },
  bars: (a, s) => {
    const n = s.bars.length, gap = 26, w = (VB.w - gap * (n - 1)) / n;
    return s.bars.map(([label, v], i) => {
      const h = (v / 100) * (VB.h - 78), x = i * (w + gap), y = VB.h - 44 - h;
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9" fill="${a}" opacity="${i === 0 ? 1 : 0.28}"/>
        <text x="${x + w / 2}" y="${VB.h - 12}" font-size="24" font-weight="700" fill="#5b6273" text-anchor="middle">${label}</text>`;
    }).join('');
  },
  stars: (a) => {
    const rows = [['5★', 54], ['4★', 18], ['3★', 8], ['2★', 7], ['1★', 13]];
    return rows.map(([label, v], i) => {
      const y = i * 58, bad = i >= 3;
      return `<text x="0" y="${y + 34}" font-size="26" font-weight="700" fill="#5b6273">${label}</text>
        <rect x="70" y="${y + 12}" width="${(VB.w - 150) * (v / 60)}" height="30" rx="8" fill="${bad ? '#be123c' : a}" opacity="${bad ? 1 : 0.3}"/>
        <text x="${86 + (VB.w - 150) * (v / 60)}" y="${y + 35}" font-size="24" font-weight="700" fill="${bad ? '#be123c' : '#8a91a1'}">${v}%</text>`;
    }).join('');
  },
  gauge: (a, s) => {
    const cx = VB.w / 2, cy = VB.h - 24, r = 190;
    const ang = Math.PI * (1 - s.value / 100);
    const arc = (frac, col, wdt, op = 1) => {
      const e = Math.PI * (1 - frac);
      return `<path d="M${cx - r},${cy} A${r},${r} 0 0 1 ${cx + r * Math.cos(e) * -1 * -1},${cy - r * Math.sin(e)}"
        fill="none" stroke="${col}" stroke-width="${wdt}" stroke-linecap="round" opacity="${op}"/>`;
    };
    // No needle: the filled arc already carries the value, and a needle drawn
    // across the dial's centre collides with the number sitting there.
    return `${arc(1, a, 30, 0.16)}${arc(s.value / 100, a, 30)}
      <text x="${cx}" y="${cy - 34}" font-size="96" font-weight="800" fill="#16181d" text-anchor="middle">${s.value}</text>
      <text x="${cx}" y="${cy + 4}" font-size="24" font-weight="700" fill="#8a91a1" text-anchor="middle" letter-spacing="1">VISIBILITY</text>
      <text x="${cx - r}" y="${cy + 32}" font-size="24" font-weight="700" fill="#8a91a1">0</text>
      <text x="${cx + r}" y="${cy + 32}" font-size="24" font-weight="700" fill="#8a91a1" text-anchor="end">100</text>`;
  },
  funnel: (a, s) => {
    const widths = [1, 0.62, 0.3];
    return s.steps.map((label, i) => {
      const w = VB.w * widths[i], x = (VB.w - w) / 2, y = i * 96;
      return `<rect x="${x}" y="${y}" width="${w}" height="72" rx="12" fill="${a}" opacity="${1 - i * 0.28}"/>
        <text x="${VB.w / 2}" y="${y + 47}" font-size="30" font-weight="700" fill="#fff" text-anchor="middle">${label}</text>`;
    }).join('');
  },
  qa: (a) => {
    const qs = ['how often does the algorithm update?', 'can I buy my way to a higher rank?', 'how long until a new app ranks?'];
    return qs.map((q, i) => {
      const y = i * 100;
      return `<circle cx="30" cy="${y + 40}" r="26" fill="${a}" opacity="0.16"/>
        <text x="30" y="${y + 50}" font-size="28" font-weight="800" fill="${a}" text-anchor="middle">?</text>
        <text x="76" y="${y + 50}" font-size="30" font-weight="600" fill="#3b414f">${q}</text>`;
    }).join('');
  },
  quadrant: (a, s) => {
    const m = 46, w = VB.w - m * 2, h = VB.h - m;
    const dots = [[0.18, 0.24], [0.3, 0.42], [0.24, 0.66], [0.62, 0.3], [0.76, 0.5], [0.85, 0.75], [0.5, 0.55]];
    return `<rect x="${m}" y="0" width="${w / 2}" height="${h / 2}" fill="${a}" opacity="0.12"/>
      <line x1="${m}" y1="${h / 2}" x2="${m + w}" y2="${h / 2}" stroke="#d3d8e2" stroke-width="3"/>
      <line x1="${m + w / 2}" y1="0" x2="${m + w / 2}" y2="${h}" stroke="#d3d8e2" stroke-width="3"/>
      ${dots.map(([dx, dy], i) => `<circle cx="${m + dx * w}" cy="${dy * h}" r="${i < 3 ? 15 : 11}" fill="${i < 3 ? a : '#aab2c0'}"/>`).join('')}
      <text x="${m + 12}" y="30" font-size="25" font-weight="800" fill="${a}">winnable</text>
      <text x="${m + w}" y="${h + 34}" font-size="24" font-weight="700" fill="#8a91a1" text-anchor="end">${s.x} →</text>
      <text x="${m - 14}" y="26" font-size="24" font-weight="700" fill="#8a91a1" text-anchor="end" transform="rotate(-90 ${m - 14} 26)">← ${s.y}</text>`;
  },
  chips: (a, s) => {
    // Lay out first to learn the real height, then centre the block in the
    // viewBox — a one- or two-row set otherwise hugs the top and leaves an
    // obvious dead band above the takeaway.
    const rows = [[]];
    let x = 0;
    for (const c of s.chips) {
      const w = 30 + c.length * 17.5;
      if (x + w > VB.w && rows[rows.length - 1].length) { rows.push([]); x = 0; }
      rows[rows.length - 1].push({ c, w, x });
      x += w + 18;
    }
    const body = rows.map((row, r) => row.map(({ c, w, x: cx }) =>
      `<rect x="${cx}" y="${r * 84}" width="${w}" height="64" rx="18" fill="${a}" opacity="0.13"/>
       <text x="${cx + w / 2}" y="${r * 84 + 42}" font-size="29" font-weight="700" fill="${a}" text-anchor="middle">${c}</text>`).join('')).join('');
    return centred(body, rows.length * 84 - 20);
  },
  split: (a, s) => {
    const col = (items, label, cx, colour, op) => `
      <text x="${cx}" y="26" font-size="25" font-weight="800" fill="${colour}" text-anchor="middle" letter-spacing="1">${label.toUpperCase()}</text>
      ${items.map((t, i) => `<rect x="${cx - 210}" y="${50 + i * 74}" width="420" height="58" rx="13" fill="${colour}" opacity="${op}"/>
        <text x="${cx}" y="${88 + i * 74}" font-size="28" font-weight="600" fill="#2b3040" text-anchor="middle">${t}</text>`).join('')}`;
    const rowsTall = Math.max(s.left.length, s.right.length);
    const h = 50 + rowsTall * 74 - 16;
    return centred(`${col(s.left, s.leftLabel, 240, a, 0.15)}
      <line x1="${VB.w / 2}" y1="0" x2="${VB.w / 2}" y2="${h}" stroke="#dfe3ea" stroke-width="3"/>
      ${col(s.right, s.rightLabel, VB.w - 240, '#8a91a1', 0.13)}`, h);
  },
};

/** Vertically centres an art block of known height inside the viewBox. */
function centred(body, height) {
  return `<g transform="translate(0, ${Math.max(0, (VB.h - height) / 2)})">${body}</g>`;
}

/* --------------------------------- card ---------------------------------- */
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function card({ theme, accent, bg, takeaway, artSvg }) {
  return `<!doctype html><html><head><meta charset="utf-8"/><style>
    *{box-sizing:border-box;margin:0;padding:0}
    html,body{width:1200px;height:675px;overflow:hidden}
    body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:${bg}}
    .card{position:absolute;inset:45px 50px;background:#fff;border-radius:28px;overflow:hidden;
      box-shadow:0 30px 60px -20px rgba(20,20,30,.25);display:flex;flex-direction:column}
    .stripe{height:10px;background:${accent};flex-shrink:0}
    .inner{flex:1;display:flex;flex-direction:column;padding:34px 54px 30px;min-height:0}
    .head{display:flex;align-items:center;justify-content:space-between;flex-shrink:0}
    .brand{display:flex;align-items:center;gap:11px}
    .mark{width:38px;height:38px;border-radius:11px;background:${accent};color:#fff;display:grid;place-items:center;font-size:15px;font-weight:800;letter-spacing:-.03em}
    .wordmark{font-weight:800;font-size:22px;letter-spacing:-.02em;color:#16181d}
    .theme{font-size:14px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:${accent};background:${bg};padding:7px 14px;border-radius:999px}
    .art{flex:1;display:flex;align-items:center;justify-content:center;min-height:0;padding:16px 0 6px}
    .art svg{width:100%;height:100%}
    .foot{border-top:1px solid #eceef1;padding-top:18px;flex-shrink:0;display:flex;align-items:flex-end;justify-content:space-between;gap:24px}
    .takeaway{font-size:31px;font-weight:800;letter-spacing:-.02em;line-height:1.24;color:#14161c;max-width:880px}
    .url{font-size:15px;font-weight:700;color:#9aa0ae;white-space:nowrap;padding-bottom:3px}
  </style></head><body>
    <div class="card"><div class="stripe"></div><div class="inner">
      <div class="head">
        <div class="brand"><div class="mark">AR</div><div class="wordmark">AppRankr</div></div>
        <div class="theme">${esc(theme)}</div>
      </div>
      <div class="art"><svg viewBox="0 0 ${VB.w} ${VB.h}" xmlns="http://www.w3.org/2000/svg">${artSvg}</svg></div>
      <div class="foot"><div class="takeaway">${esc(takeaway)}</div><div class="url">www.apprankr.in/blog</div></div>
    </div></div>
  </body></html>`;
}

/* --------------------------------- main ---------------------------------- */
const only = process.argv.slice(2);
const files = readdirSync(BLOG_DIR).filter((f) => f.endsWith('.md'))
  .filter((f) => !only.length || only.includes(f.replace(/\.md$/, '')));

mkdirSync(OUT_DIR, { recursive: true });
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const page = await browser.newPage({ viewport: { width: 1200, height: 675 }, deviceScaleFactor: 2 });

let made = 0;
for (const file of files) {
  const slug = file.replace(/\.md$/, '');
  const { data } = matter(readFileSync(join(BLOG_DIR, file), 'utf8'));
  const theme = THEMES[data.theme];
  const spec = SPEC[slug];
  if (!theme) throw new Error(`No colour mapping for theme "${data.theme}" (${slug})`);
  if (!spec) throw new Error(`No art spec for "${slug}" — add one to SPEC in this file.`);
  const draw = ART[spec.art];
  if (!draw) throw new Error(`Unknown art type "${spec.art}" (${slug})`);

  await page.setContent(card({
    theme: data.theme, accent: theme.accent, bg: theme.bg,
    takeaway: spec.takeaway, artSvg: draw(theme.accent, spec),
  }), { waitUntil: 'load' });
  await page.screenshot({ path: join(OUT_DIR, `${slug}.png`) });
  console.log(`  ${spec.art.padEnd(10)} ${slug}`);
  made++;
}

await browser.close();
console.log(`\n${made} image(s) written to public/blog/og/`);
