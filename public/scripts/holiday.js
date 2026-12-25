/* Holiday theme: snow and stars, a Santa hat on the logo, and Santa's briefing
 * on the Rank Tracker. Switches itself off outside 1 Dec - 6 Jan (visitor's
 * clock), and every visitor can turn it off. To remove it for good, delete this
 * file and the <script> tags that load it.
 *
 * The briefing is worked out in the browser from the rankings already on the
 * page. It makes no AI call and no extra request, so it costs nothing to show.
 */
(function () {
  'use strict';
  if (window.__holiday) return;
  window.__holiday = true;

  var now = new Date();
  var month = now.getMonth(), day = now.getDate();
  if (!(month === 11 || (month === 0 && day <= 6))) return;

  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function write(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }

  var off = read('holidayOff') === '1';
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var HAT = '<svg viewBox="0 0 32 26" aria-hidden="true"><path d="M5 20C7 9 14 2 22 4c5 1.3 7 5 7.5 9l-4-1.5c-.5 3-.3 6 .5 8.5z" fill="#d42a2a"/><path d="M14 8c3-3 7-3.6 10-2" stroke="#fff" stroke-opacity=".35" stroke-width="1.6" fill="none" stroke-linecap="round"/><rect x="2.5" y="18" width="26" height="6.5" rx="3.2" fill="#fff" stroke="#d9dee7" stroke-width=".6"/><circle cx="28" cy="13.5" r="3.6" fill="#fff" stroke="#d9dee7" stroke-width=".6"/></svg>';

  // Santa sitting on a gift box.
  var SANTA = '<svg viewBox="0 0 120 140" role="img" aria-label="Santa sitting on a present">'
    + '<rect x="22" y="100" width="76" height="34" rx="4" fill="#1f7a4d"/><rect x="18" y="96" width="84" height="10" rx="3" fill="#26925c"/><rect x="55" y="96" width="10" height="38" fill="#f4c542"/>'
    + '<path d="M36 66q24-12 48 0l5 34H31z" fill="#d42a2a"/>'
    + '<rect x="33" y="91" width="54" height="8" fill="#23262d"/><rect x="54" y="90" width="12" height="10" rx="2" fill="none" stroke="#f4c542" stroke-width="2.5"/>'
    + '<path d="M38 70Q22 80 24 93" stroke="#d42a2a" stroke-width="11" fill="none" stroke-linecap="round"/><circle cx="24" cy="95" r="6" fill="#23262d"/>'
    + '<g class="hx-wave"><path d="M82 70Q100 68 103 52" stroke="#d42a2a" stroke-width="11" fill="none" stroke-linecap="round"/><circle cx="103" cy="49" r="6.5" fill="#23262d"/></g>'
    + '<path d="M44 99q-8 6-10 18" stroke="#b81f1f" stroke-width="12" fill="none" stroke-linecap="round"/><path d="M76 99q8 6 10 18" stroke="#b81f1f" stroke-width="12" fill="none" stroke-linecap="round"/>'
    + '<ellipse cx="32" cy="122" rx="11" ry="7" fill="#23262d"/><ellipse cx="88" cy="122" rx="11" ry="7" fill="#23262d"/>'
    + '<circle cx="60" cy="47" r="19" fill="#f6c7a8"/>'
    + '<path d="M40 50q0 26 20 30 20-4 20-30-6 9-12 6-4-3-8 1-4-4-8-1-6 3-12-6z" fill="#fff" stroke="#e3e7ee" stroke-width=".8"/>'
    + '<path d="M50 57q5-5 10-1 5-4 10 1-5 5-10 2-5 3-10-2z" fill="#fff" stroke="#e3e7ee" stroke-width=".8"/>'
    + '<circle cx="60" cy="52" r="4" fill="#ee9a86"/><circle cx="52" cy="45" r="2.2" fill="#23262d"/><circle cx="68" cy="45" r="2.2" fill="#23262d"/>'
    + '<path d="M40 36C42 18 56 8 72 12c10 3 15 11 16 22l-9-4q-1 4 1 8z" fill="#d42a2a"/><rect x="38" y="32" width="44" height="9" rx="4.5" fill="#fff" stroke="#e3e7ee" stroke-width=".8"/><circle cx="89" cy="36" r="6" fill="#fff" stroke="#e3e7ee" stroke-width=".8"/>'
    + '</svg>';

  var CSS = ''
    + '.hx-snow{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2147483000}'
    + '.hx-hatted{position:relative;overflow:visible!important}'
    + '.hx-hat{position:absolute;width:24px;height:20px;top:-12px;left:-6px;transform:rotate(-14deg);pointer-events:none}'
    + '.hx-hat svg{width:100%;height:100%;display:block}'
    + '.hx-tree{font-size:14px;margin-left:4px;display:inline-block;animation:hx-twinkle 1.8s ease-in-out infinite}'
    + '.hx-lights{position:fixed;top:0;left:0;right:0;height:4px;z-index:2147483001;pointer-events:none;background:repeating-linear-gradient(90deg,#d42a2a 0 22px,#f4c542 22px 44px,#1f7a4d 44px 66px,#3b82f6 66px 88px)}'
    + '.hx-fab{position:fixed;right:14px;bottom:14px;z-index:2147483002;width:62px;height:62px;border-radius:50%;border:2px solid #d42a2a;background:#fff;cursor:pointer;padding:3px;box-shadow:0 8px 24px -8px rgba(0,0,0,.4)}'
    + '.hx-fab svg{width:100%;height:100%}'
    + '.hx-veil{position:fixed;inset:0;background:rgba(10,14,28,.55);z-index:2147483003;display:flex;align-items:center;justify-content:center;padding:16px}'
    + '.hx-pop{background:#fff;color:#171717;border-radius:18px;border-top:6px solid #d42a2a;max-width:440px;width:100%;max-height:92vh;overflow:auto;padding:20px;text-align:center;font:500 14px/1.5 Geist,system-ui,sans-serif;box-shadow:0 30px 70px -20px rgba(0,0,0,.5)}'
    + '.hx-pop>svg{width:140px;height:163px}'
    + '.hx-pop h2{margin:4px 0 8px;font-size:20px;line-height:1.25;color:#b81f1f}'
    + '.hx-card{display:flex;gap:14px;align-items:flex-end;margin:0 0 16px;font:500 13.5px/1.5 Geist,system-ui,sans-serif;color:#171717}'
    + '.hx-card>svg{width:108px;height:126px;flex:none}'
    + '.hx-bubble{position:relative;flex:1;min-width:0;background:#fffaf5;border:1.5px solid #f1c9c0;border-radius:14px;padding:14px 16px;overflow-wrap:anywhere}'
    + '.hx-bubble:before{content:"";position:absolute;left:-8px;bottom:26px;width:13px;height:13px;background:#fffaf5;border-left:1.5px solid #f1c9c0;border-bottom:1.5px solid #f1c9c0;transform:rotate(45deg)}'
    + '.hx-bubble h3{margin:0 0 6px;font-size:14.5px;color:#b81f1f}'
    + '.hx-list{list-style:none;margin:0;padding:0;text-align:left}'
    + '.hx-list li{padding:5px 0;border-top:1px dashed #eed8d0}'
    + '.hx-list li:first-child{border-top:0}'
    + '.hx-btn{font:700 13.5px Geist,system-ui,sans-serif;border:0;border-radius:9px;padding:10px 18px;cursor:pointer;background:#1f7a4d;color:#fff;margin-top:14px}'
    + '.hx-link{font:500 12px Geist,system-ui,sans-serif;background:none;border:0;color:#737373;text-decoration:underline;cursor:pointer;margin:10px 6px 0;padding:0}'
    + '.hx-wave{transform-origin:82px 70px;animation:hx-wave 1.6s ease-in-out infinite}'
    + '@keyframes hx-wave{0%,100%{transform:rotate(0)}50%{transform:rotate(-14deg)}}'
    + '@keyframes hx-twinkle{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.65;transform:scale(1.15)}}'
    + '@media (max-width:600px){.hx-card{flex-direction:column;align-items:center;gap:8px}.hx-card>svg{width:86px;height:100px}.hx-bubble{flex:none;width:100%;box-sizing:border-box}.hx-bubble:before{display:none}}'
    + '@media (prefers-reduced-motion:reduce){.hx-wave,.hx-tree{animation:none}}'
    + '@media print{.hx-snow,.hx-lights,.hx-fab,.hx-veil,.hx-card,.hx-hat,.hx-tree{display:none!important}}';

  var data = window.__dashboard || null; // latest dashboard data, when on the Rank Tracker

  // ---------- Santa's analysis of the selected app ----------
  function analyse(app, all) {
    var byKw = {};
    (app.coverageTrends || []).concat(app.trends || []).forEach(function (t) { byKw[t.keyword] = t; });
    var list = Object.keys(byKw).map(function (k) { return byKw[k]; })
      .filter(function (t) { return !t.error && t.checked !== false; });
    var ranked = list.filter(function (t) { return t.position != null; });
    var top3 = ranked.filter(function (t) { return t.position <= 3; }).length;
    var top10 = ranked.filter(function (t) { return t.position <= 10; }).length;
    var up = list.filter(function (t) { return t.delta > 0; }).sort(function (a, b) { return b.delta - a.delta; });
    var down = list.filter(function (t) { return t.delta < 0 || (t.position == null && t.prevPosition != null); })
      .sort(function (a, b) { return (a.position == null ? -999 : a.delta) - (b.position == null ? -999 : b.delta); });
    var near = ranked.filter(function (t) { return t.position >= 4 && t.position <= 10; }).sort(function (a, b) { return a.position - b.position; });
    var page2 = ranked.filter(function (t) { return t.position >= 11 && t.position <= 20; }).sort(function (a, b) { return a.position - b.position; });

    if (!list.length) return { lines: ['I have no checked keywords for this app yet. Add some and check rankings, and I will read them for you.'] };

    var q = function (t) { return '<b>' + esc(t.keyword) + '</b>'; };
    var lines = [];
    lines.push('🎄 You rank for <b>' + ranked.length + '</b> of ' + list.length + ' checked keywords: <b>' + top3 + '</b> in the top 3 and <b>' + top10 + '</b> in the top 10.');
    if (up.length) lines.push('🎁 Best gift: ' + q(up[0]) + ' climbed from #' + up[0].prevPosition + ' to #' + up[0].position + (up.length > 1 ? ', and ' + (up.length - 1) + ' more moved up.' : '.'));
    if (down.length) lines.push('🧊 Watch out: ' + q(down[0]) + ' fell from #' + down[0].prevPosition + ' to ' + (down[0].position == null ? 'outside the results' : '#' + down[0].position) + (down.length > 1 ? ' (' + down.length + ' keywords slipped).' : '.'));
    if (!up.length && !down.length) lines.push('🕯️ A silent night: nothing moved since the last check.');
    if (near.length) lines.push('⭐ Do this next: ' + near.slice(0, 3).map(function (t) { return q(t) + ' (#' + t.position + ')'; }).join(', ') + (near.length === 1 ? ' is' : ' are') + ' close to the top 3. Use the wording in your title or short description.');
    else if (page2.length) lines.push('⭐ Do this next: ' + page2.slice(0, 3).map(function (t) { return q(t) + ' (#' + t.position + ')'; }).join(', ') + (page2.length === 1 ? ' is' : ' are') + ' just outside the top 10. Mention it more clearly in your description.');

    var rivals = (all || []).filter(function (a) { return a.competitorOf === app.key; });
    var worst = null;
    rivals.forEach(function (c) {
      var ahead = (c.coverageTrends || []).concat(c.trends || []).reduce(function (seen, t) {
        var mine = byKw[t.keyword];
        if (mine && !mine.error && mine.checked !== false && t.position != null && (mine.position == null || t.position < mine.position)) seen[t.keyword] = 1;
        return seen;
      }, {});
      var n = Object.keys(ahead).length;
      if (n && (!worst || n > worst.n)) worst = { n: n, name: c.title || c.id || 'a competitor' };
    });
    if (worst) lines.push('🦌 Rival sleigh: <b>' + esc(worst.name) + '</b> is ahead of you on ' + worst.n + ' keyword' + (worst.n === 1 ? '' : 's') + '.');
    return { lines: lines };
  }

  function currentApp() {
    if (!data || !data.apps || !data.apps.length) return null;
    return data.apps.filter(function (a) { return a.key === data.selected; })[0] || data.apps[0];
  }
  function briefing() {
    var app = currentApp();
    if (!app) return null;
    var r = analyse(app, data.apps);
    return { name: app.title || app.id || 'your app', html: '<ul class="hx-list"><li>' + r.lines.join('</li><li>') + '</li></ul>' };
  }

  // ---------- page pieces ----------
  function addHats() {
    var marks = document.querySelectorAll('.sh-mark, header.top .logo .mark, .appnav .brandbar .logo, .card .logo .mark');
    Array.prototype.forEach.call(marks, function (m) {
      if (m.querySelector('.hx-hat')) return;
      m.classList.add('hx-hatted');
      m.appendChild(el('span', 'hx-hat', HAT));
      var name = m.parentNode;
      if (name && !name.querySelector('.hx-tree')) {
        var tree = el('span', 'hx-tree', '🎄');
        tree.title = 'Happy holidays!';
        var word = name.querySelector('.wordmark');
        (word || name).appendChild(tree);
      }
    });
  }

  function renderCard() {
    var apps = document.getElementById('apps');
    if (!apps) return;
    var old = document.getElementById('hx-card');
    if (old) old.remove();
    var b = briefing();
    if (off || !b) return;
    var card = el('section', 'hx-card', SANTA + '<div class="hx-bubble"><h3>Santa’s briefing for ' + esc(b.name) + '</h3>' + b.html + '</div>');
    card.id = 'hx-card';
    apps.parentNode.insertBefore(card, apps);
  }

  function popup() {
    var old = document.getElementById('hx-veil');
    if (old) old.remove();
    var b = briefing();
    var veil = el('div', 'hx-veil');
    veil.id = 'hx-veil';
    var box = el('div', 'hx-pop', SANTA
      + '<h2>Ho ho ho! Happy holidays 🎄</h2>'
      + (b ? '<p>I checked my list twice. Here is how <b>' + esc(b.name) + '</b> is doing:</p>' + b.html
           : '<p>Wishing your apps a climb to the top of the charts this season. Open your Rank Tracker and I will read your rankings for you.</p>')
      + '<div><button type="button" class="hx-btn">' + (b ? 'Thanks, Santa!' : 'Merry Christmas!') + '</button></div>'
      + '<button type="button" class="hx-link">Turn off holiday theme</button>');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Holiday greeting');
    veil.appendChild(box);
    function close() { veil.remove(); document.removeEventListener('keydown', onKey); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    veil.addEventListener('click', function (e) { if (e.target === veil) close(); });
    box.querySelector('.hx-btn').addEventListener('click', close);
    box.querySelector('.hx-link').addEventListener('click', function () { write('holidayOff', '1'); location.reload(); });
    document.body.appendChild(veil);
    box.querySelector('.hx-btn').focus();
  }

  function popupOncePerDay() {
    var today = new Date().toDateString();
    if (read('holidayGreeted') === today) return;
    write('holidayGreeted', today);
    popup();
  }

  function snow() {
    var c = el('canvas', 'hx-snow');
    c.setAttribute('aria-hidden', 'true');
    document.body.appendChild(c);
    var x = c.getContext('2d');
    if (!x) return;
    var w, h, flakes = [];
    function size() {
      var r = window.devicePixelRatio || 1;
      w = window.innerWidth; h = window.innerHeight;
      c.width = w * r; c.height = h * r;
      x.setTransform(r, 0, 0, r, 0, 0);
    }
    function make(anyY) {
      var star = Math.random() < 0.18;
      return {
        x: Math.random() * w, y: anyY ? Math.random() * h : -10,
        r: star ? 3 + Math.random() * 3 : 1.4 + Math.random() * 2.4,
        v: 0.35 + Math.random() * 0.8, p: Math.random() * 6.28, star: star,
      };
    }
    function drawStar(f) {
      x.beginPath();
      for (var i = 0; i < 10; i++) {
        var a = Math.PI / 5 * i + f.p * 0.3, d = i % 2 ? f.r * 0.45 : f.r;
        x[i ? 'lineTo' : 'moveTo'](f.x + Math.sin(a) * d, f.y - Math.cos(a) * d);
      }
      x.closePath();
      x.fill();
    }
    size();
    window.addEventListener('resize', size);
    var count = Math.min(90, Math.round(window.innerWidth / 16));
    for (var i = 0; i < count; i++) flakes.push(make(true));
    var last = 0;
    function tick(t) {
      var step = Math.min(3, (t - last) / 16.7 || 1);
      last = t;
      x.clearRect(0, 0, w, h);
      flakes.forEach(function (f, i) {
        f.y += f.v * step; f.p += 0.015 * step; f.x += Math.sin(f.p) * 0.4 * step;
        if (f.y > h + 10) flakes[i] = make(false);
        // Blue-grey snow and gold stars, so both show on the white pages.
        x.fillStyle = f.star ? 'rgba(240,180,40,.8)' : 'rgba(130,170,220,.6)';
        if (f.star) drawStar(f);
        else { x.beginPath(); x.arc(f.x, f.y, f.r, 0, 6.29); x.fill(); }
      });
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  // The Rank Tracker announces its data each time it redraws.
  window.addEventListener('apprankr:dashboard', function (e) {
    data = e.detail;
    if (off) return;
    addHats();
    renderCard();
    if (currentApp()) popupOncePerDay();
  });

  function start() {
    document.head.appendChild(el('style', '', CSS));
    if (off) {
      var on = el('button', 'hx-link', '🎄 Turn holiday theme on');
      on.type = 'button';
      on.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:50';
      on.addEventListener('click', function () { write('holidayOff', '0'); location.reload(); });
      document.body.appendChild(on);
      return;
    }
    addHats();
    document.body.appendChild(el('div', 'hx-lights'));
    if (!calm) snow();
    var fab = el('button', 'hx-fab', SANTA);
    fab.type = 'button';
    fab.title = 'Ask Santa';
    fab.setAttribute('aria-label', 'Ask Santa');
    fab.addEventListener('click', popup);
    document.body.appendChild(fab);
    // On the dashboard the greeting waits for the rankings to arrive.
    if (data) { renderCard(); if (currentApp()) popupOncePerDay(); }
    else if (!document.getElementById('apps')) popupOncePerDay();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
