/* "Share report" on the Rank Tracker: build the competitor report for an app,
 * copy its private link, or switch the link off. */
(function () {
  'use strict';
  var veil = null;

  function close() { if (veil) veil.remove(); veil = null; }
  function el(tag, text, cls) {
    var n = document.createElement(tag);
    if (text) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function call(method, key) {
    var url = '/api/report' + (method === 'GET' ? '?key=' + encodeURIComponent(key) : '');
    return fetch(url, method === 'GET' ? {} : { method: method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: key }) })
      .then(function (res) { return res.json().then(function (d) { if (!res.ok) throw new Error(d.error || 'Request failed.'); return d; }); });
  }

  function open(key) {
    close();
    veil = el('div', '', 'ar-rep-veil no-print');
    var box = el('div', '', 'ar-rep');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Share competitor report');
    box.appendChild(el('h2', 'Competitor report'));
    box.appendChild(el('p', 'You against the competitors added for this app. Anyone with the link can read the report, but cannot see your dashboard.'));
    var body = el('div');
    box.appendChild(body);
    var x = el('button', 'Close', 'ar-rep-plain');
    x.type = 'button';
    x.onclick = close;
    box.appendChild(x);
    veil.appendChild(box);
    veil.onclick = function (e) { if (e.target === veil) close(); };
    document.body.appendChild(veil);

    function button(label, cls, fn) {
      var b = el('button', label, cls);
      b.type = 'button';
      b.onclick = fn;
      return b;
    }
    function run(method, waiting) {
      body.replaceChildren(el('p', waiting));
      call(method, key).then(show).catch(function (e) { show({ link: null, note: e.message }); });
    }
    function show(data) {
      body.replaceChildren();
      if (data.note) body.appendChild(el('p', data.note, 'ar-rep-note'));
      if (!data.link) {
        body.appendChild(button('Create report', 'ar-rep-main', function () { run('POST', 'Building your report. This can take a minute…'); }));
        return;
      }
      var link = location.origin + data.link.path;
      var input = el('input');
      input.readOnly = true;
      input.value = link;
      input.setAttribute('aria-label', 'Private report link');
      input.onfocus = function () { input.select(); };
      body.appendChild(input);
      body.appendChild(el('p', 'Last updated ' + new Date(data.link.createdAt).toLocaleString()));
      var copy = button('Copy link', 'ar-rep-main', function () {
        navigator.clipboard.writeText(link).then(function () { copy.textContent = 'Copied'; }, function () { input.focus(); });
      });
      body.appendChild(copy);
      var view = el('a', 'Open report', 'ar-rep-second');
      view.href = link;
      view.target = '_blank';
      view.rel = 'noopener';
      body.appendChild(view);
      body.appendChild(button('Update report', 'ar-rep-second', function () { run('POST', 'Updating. This can take a minute…'); }));
      body.appendChild(button('Turn link off', 'ar-rep-plain', function () {
        if (window.confirm('Turn this link off? People who have it will no longer see the report.')) run('DELETE', 'Turning it off…');
      }));
    }
    run('GET', 'Loading…');
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-act="share-report"]');
    if (b) open(b.getAttribute('data-report-key'));
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });

  var style = el('style', '.ar-rep-veil{position:fixed;inset:0;background:rgba(10,14,28,.55);z-index:2147482500;display:flex;align-items:center;justify-content:center;padding:16px}'
    + '.ar-rep{background:#fff;color:#171717;border-radius:16px;max-width:430px;width:100%;max-height:90vh;overflow:auto;padding:20px;font:500 13.5px/1.55 Geist,system-ui,sans-serif}'
    + '.ar-rep h2{margin:0 0 6px;font-size:18px}.ar-rep p{margin:0 0 10px;color:#5f6368}.ar-rep .ar-rep-note{color:#b42318}'
    + '.ar-rep input{width:100%;box-sizing:border-box;border:1px solid #ddd;border-radius:8px;padding:9px;font:inherit;margin:0 0 8px}'
    + '.ar-rep-main,.ar-rep-second{display:inline-block;border:1px solid #16181d;border-radius:8px;padding:8px 13px;margin:0 8px 8px 0;font:700 13px Geist,system-ui,sans-serif;cursor:pointer;text-decoration:none}'
    + '.ar-rep-main{background:#16181d;color:#fff}.ar-rep-second{background:#fff;color:#16181d}'
    + '.ar-rep-plain{background:none;border:0;padding:4px 0;margin-right:14px;color:#737373;text-decoration:underline;cursor:pointer;font:inherit}');
  document.head.appendChild(style);
})();
