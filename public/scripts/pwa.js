/* "Install app": registers the service worker, shows a small banner on phones,
 * and un-hides any [data-install-app] button when installing is possible. */
(function () {
  'use strict';
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(function () {});

  var installed = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (installed) return;

  // iPhone/iPad have no install button; people add the site from the Share menu.
  var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var IOS_HELP = 'Tap the Share button, then “Add to Home Screen”.';
  var deferred = null, bar = null, ready = false;

  function closedRecently() {
    try { return Date.now() - Number(localStorage.getItem('installClosed') || 0) < 14 * 864e5; } catch (e) { return false; }
  }
  function remember() { try { localStorage.setItem('installClosed', String(Date.now())); } catch (e) { /* private mode */ } }

  function hideBar() {
    if (bar) bar.remove();
    bar = null;
    document.documentElement.classList.remove('ar-install-open');
  }
  function showBar() {
    if (bar) return;
    bar = document.createElement('div');
    bar.className = 'ar-install no-print';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Install AppRankr');
    bar.innerHTML = '<img src="/icon-192.png" alt="" width="40" height="40">'
      + '<span><b>AppRankr</b><small>' + (ios ? IOS_HELP : 'Install the app to check your ranks in one tap') + '</small></span>'
      + (ios ? '' : '<button type="button" class="ar-install-go" data-install-app>Install</button>')
      + '<button type="button" class="ar-install-x" aria-label="Close">×</button>';
    bar.querySelector('.ar-install-x').addEventListener('click', function () { remember(); hideBar(); });
    document.body.appendChild(bar);
    document.documentElement.classList.add('ar-install-open');
  }
  function refresh() {
    var can = Boolean(deferred || ios);
    Array.prototype.forEach.call(document.querySelectorAll('[data-install-app]'), function (b) { b.hidden = !can; });
    // The banner waits until the visitor has had a look around.
    if (can && ready && window.matchMedia('(max-width: 760px)').matches && !closedRecently()) showBar();
  }

  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; refresh(); });
  window.addEventListener('appinstalled', function () { deferred = null; remember(); hideBar(); refresh(); });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-install-app]');
    if (!b) return;
    if (deferred) {
      deferred.prompt();
      deferred.userChoice.catch(function () {}).then(function () { deferred = null; hideBar(); refresh(); });
    } else if (ios) showBar();
  });

  var style = document.createElement('style');
  style.textContent = '.ar-install{position:fixed;left:10px;right:10px;bottom:10px;z-index:2147482000;display:flex;align-items:center;gap:10px;background:#16181d;color:#fff;border-radius:14px;padding:10px 12px;font:500 13px/1.35 Geist,system-ui,sans-serif;box-shadow:0 14px 34px -10px rgba(0,0,0,.5)}'
    + '.ar-install img{border-radius:9px;border:1px solid #3a3d45}.ar-install span{flex:1;min-width:0;display:flex;flex-direction:column}.ar-install small{color:#b6bac4;font-size:12px}'
    + '.ar-install-go{background:#fff;color:#16181d;border:0;border-radius:8px;padding:8px 14px;font:700 13px Geist,system-ui,sans-serif;cursor:pointer}'
    + '.ar-install-x{background:none;border:0;color:#b6bac4;font-size:22px;line-height:1;cursor:pointer;padding:4px}'
    + '.ar-install-open .hx-fab{bottom:84px}.ar-install-open body{padding-bottom:80px}'
    + '@media print{.ar-install{display:none}}';
  document.head.appendChild(style);
  refresh();
  setTimeout(function () { ready = true; refresh(); }, 12000);
})();
