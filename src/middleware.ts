// Two deployment modes, one repo:
//
// INTERNAL MODE (default, PRODUCT_MODE unset) — unchanged behavior: the whole
// site (Nykaa reporting tools + the single-tenant rank tracker) sits behind
// HTTP Basic Auth when SITE_PASSWORD is set.
//
// PRODUCT MODE (PRODUCT_MODE=1) — the deployment serves AppRankr, the paid
// app-store toolkit (Rank Tracker + ASO Inspector):
//   - public: landing page (/), /login, /signup, auth APIs
//   - everything else needs a session cookie; the two paid tools (/rank,
//     /aso and their APIs) additionally need an active subscription or a
//     live trial
//   - the internal Nykaa tools (Blog Topic Engine, AEO Auditor, WBR Builder,
//     Snapshot, Live AEO) are not part of the product and 404
import { defineMiddleware } from 'astro:middleware';
import { userFromSessionToken, readCookie, SESSION_COOKIE } from './lib/saas/auth';
import { checkAccess, isAdminEmail } from './lib/saas/plans';
import { billingUserFor } from './lib/saas/grants';
import { checkDataPersistence } from './lib/rank/persistence-check';
import { startNightlyScheduler } from './lib/rank/scheduler';

// Runs once at server boot (module load, not per-request) — loud and early so
// it's impossible to miss in Railway's Deploy Logs. A missing/unmounted
// Volume is the #1 cause of tracked-app data vanishing on every redeploy.
if (process.env.PRODUCT_MODE) {
  const warning = checkDataPersistence();
  if (warning) console.warn(`\n⚠️⚠️⚠️  DATA PERSISTENCE WARNING  ⚠️⚠️⚠️\n${warning}\n`);
}

// /api/cron/* is reachable in both modes without a login/session or the
// Basic Auth password — it's gated entirely on its own CRON_SECRET (checked
// inside the route itself), so a free external URL-ping scheduler can hit it
// directly. See src/pages/api/cron/rank-check.ts.
// /blog is public content marketing — must be reachable (and crawlable by
// search engines) without a login, same as /about.
// /api/mcp authenticates itself via a personal API key (Bearer token), not
// the session cookie — see api/mcp.ts — so it's public here the same way
// /api/cron/ is: open at the middleware layer, gated inside the route.
const PUBLIC_PREFIXES = ['/login', '/signup', '/about', '/blog', '/api/auth/', '/api/cron/', '/api/mcp', '/_astro/', '/favicon', '/robots', '/sitemap', '/llms', '/ads', '/r/'];
// Product routes; anything NOT in this list is an internal tool and 404s in product mode.
const PRODUCT_PREFIXES = ['/', '/landing', '/login', '/signup', '/about', '/blog', '/account', '/rank', '/aso', '/welcome', '/admin', '/api/admin', '/api/auth/', '/api/account', '/api/rank', '/api/aso', '/api/aso-variants', '/api/shares', '/api/mcp', '/api/cron/', '/_astro/', '/favicon', '/robots', '/sitemap', '/llms', '/ads', '/r/', '/api/report'];
// The two paid tools — gated on a live trial/subscription (checked below).
// /welcome reads the same tracked-app data as /rank, so it needs the same
// gate — no point showing a "quick snapshot" of data that's behind the
// paywall to a trial-expired visitor.
const PAID_TOOL_PREFIXES = ['/rank', '/api/rank', '/aso', '/api/aso', '/api/aso-variants', '/api/report', '/welcome'];

const isJsonRoute = (path: string) => path.startsWith('/api/');
const json = (data: unknown, status: number) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

export const onRequest = defineMiddleware(async (context, next) => {
  // Started on the first real incoming request, not at module load — see the
  // comment in scheduler.ts for why (a pending setTimeout at import time
  // would keep `astro build` alive until it fires). Safe to call on every
  // request: the module-level `started` flag makes every call after the
  // first a no-op.
  startNightlyScheduler();

  const path = context.url.pathname;

  /* ------------------------------ product mode ----------------------------- */
  if (process.env.PRODUCT_MODE) {
    const matches = (p: string) => (p === '/' ? path === '/' : path === p || path.startsWith(p));
    if (!PRODUCT_PREFIXES.some(matches)) {
      return new Response('Not found.', { status: 404 });
    }

    // Resolve the session for every request; pages read it from locals.
    const cookieHeader = context.request.headers.get('cookie');
    const user = userFromSessionToken(readCookie(cookieHeader, SESSION_COOKIE));
    context.locals.user = user;
    context.locals.productMode = true;
    // Which workspace an account with BOTH its own apps and shared ones is
    // viewing. Carried in a cookie so page loads and the dashboard's own
    // fetch()es agree without every call having to pass it explicitly.
    context.locals.wsMode = readCookie(cookieHeader, 'ws_mode') === 'shared' ? 'shared' : undefined;

    // Default landing spot: signed-in visitors always land on their home dashboard,
    // not the anonymous storefront pitch — everyone else sees the storefront.
    if (path === '/') return next(user ? '/welcome' : '/landing');
    if (PUBLIC_PREFIXES.some(matches)) return next();

    if (!user) {
      return isJsonRoute(path)
        ? json({ error: 'Not logged in.' }, 401)
        : context.redirect(`/login?next=${encodeURIComponent(path)}`);
    }

    // Both paid tools need a live trial or an active subscription. Admins
    // (the owner) are whitelisted unconditionally — their own account never
    // locks itself out over trial/plan status.
    if (PAID_TOOL_PREFIXES.some(matches) && !isAdminEmail(user.email)) {
      // For a read-only guest this resolves to the OWNER — they're riding on
      // the owner's subscription, not one of their own (see grants.ts).
      const billTo = billingUserFor(user, context.locals.wsMode);
      const access = checkAccess(billTo.status, billTo.trialEndsAt);
      context.locals.access = access;
      if (!access.allowed) {
        return isJsonRoute(path)
          ? json({ error: 'Your trial has ended — choose a plan on the Account page to continue.', code: 'payment_required' }, 402)
          : context.redirect('/account?expired=1');
      }
    }

    // First /rank visit of a fresh browser session gets the "Welcome"
    // snapshot first — /welcome sets a session cookie the moment it
    // actually renders (see welcome.astro), so this fires once per session
    // (new day, new device, browser reopened), not on every in-app nav
    // between /rank and /aso, and a direct reload of /welcome itself never
    // redirects back to itself.
    if (path === '/rank' && !isJsonRoute(path)) {
      if (!readCookie(cookieHeader, 'welcome_seen')) {
        return context.redirect('/welcome');
      }
    }
    return next();
  }

  /* ----------------------------- internal mode ----------------------------- */
  if (path.startsWith('/api/cron/')) return next(); // gated on CRON_SECRET inside the route itself
  const password = process.env.SITE_PASSWORD;
  if (!password) return next(); // no password configured => open (local dev)

  const expectedUser = process.env.SITE_USER || 'nykaa';
  const header = context.request.headers.get('authorization') || '';

  if (header.startsWith('Basic ')) {
    let decoded = '';
    try { decoded = atob(header.slice(6)); } catch { decoded = ''; }
    const sep = decoded.indexOf(':');
    const user = decoded.slice(0, sep);
    const pass = decoded.slice(sep + 1);
    if (user === expectedUser && pass === password) return next();
  }

  return new Response('Authentication required.', {
    status: 401,
    headers: {
      // NOTE: header values must be Latin-1 (ASCII-safe) — no em-dash / fancy
      // punctuation here, or Node throws a ByteString error (HTTP 500).
      'WWW-Authenticate': 'Basic realm="Nykaa WBR internal", charset="UTF-8"',
    },
  });
});
