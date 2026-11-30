// Token Radar — board rendering. Data arrives as window.TOKEN_RADAR from
// the data.js file beside the dashboard; no network, no fetch.
(function () {
  'use strict';

  var DATA = window.TOKEN_RADAR || { rows: [], meta: {}, as_of: '' };
  var ROWS = DATA.rows || [];

  var els = {
    stats: document.getElementById('stats'),
    q: document.getElementById('q'),
    category: document.getElementById('category'),
    watchlistOnly: document.getElementById('watchlistOnly'),
    sort: document.getElementById('sort'),
    count: document.getElementById('count'),
    rows: document.getElementById('rows'),
    detail: document.getElementById('detail'),
    detailName: document.getElementById('detailName'),
    detailSub: document.getElementById('detailSub'),
    detailStats: document.getElementById('detailStats'),
    detailSteps: document.getElementById('detailSteps'),
    detailClose: document.getElementById('detailClose'),
  };

  function money(n) {
    if (n == null || isNaN(n)) return '—';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }

  function moneyFull(n) {
    if (n == null || isNaN(n)) return '—';
    return '$' + Math.round(n).toLocaleString('en-US');
  }

  function growthText(p) {
    if (p.change_7d_pct == null) return { text: 'n/a', cls: 'flat' };
    var v = p.change_7d_pct;
    var sign = v > 0 ? '+' : v < 0 ? '−' : '';
    return { text: sign + Math.abs(v).toFixed(1) + '%', cls: v > 0 ? 'up' : v < 0 ? 'down' : 'flat' };
  }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function stat(label, value) {
    return '<div class="stat"><b>' + esc(value) + '</b><span>' + esc(label) + '</span></div>';
  }

  function renderStats() {
    var implied = ROWS.map(function (r) { return r.implied_value_usd; }).sort(function (a, b) { return a - b; });
    var median = implied.length ? implied[Math.floor(implied.length / 2)] : 0;
    els.stats.innerHTML =
      stat('Protocols', String(ROWS.length)) +
      stat('Watchlist', String(ROWS.filter(function (r) { return r.watchlist; }).length)) +
      stat('Top implied', ROWS.length ? money(ROWS[0].implied_value_usd) : '—') +
      stat('Median implied', money(median)) +
      stat('Snapshot', DATA.as_of || '—');
  }

  function fillCategories() {
    var cats = [];
    ROWS.forEach(function (r) { if (cats.indexOf(r.category) === -1) cats.push(r.category); });
    cats.sort();
    cats.forEach(function (c) {
      var o = document.createElement('option');
      o.value = c;
      o.textContent = c;
      els.category.appendChild(o);
    });
  }

  function currentRows() {
    var q = els.q.value.trim().toLowerCase();
    var cat = els.category.value;
    var wl = els.watchlistOnly.checked;
    var out = ROWS.filter(function (r) {
      if (wl && !r.watchlist) return false;
      if (cat && r.category !== cat) return false;
      if (q && r.name.toLowerCase().indexOf(q) === -1 && r.slug.toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    var mode = els.sort.value;
    var by = {
      rank: function (a, b) { return a.rank - b.rank; },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      score: function (a, b) { return b.score - a.score; },
      growth: function (a, b) { return (b.change_7d_pct == null ? -Infinity : b.change_7d_pct) - (a.change_7d_pct == null ? -Infinity : a.change_7d_pct); },
      name: function (a, b) { return a.name.localeCompare(b.name); },
    };
    out.sort(by[mode] || by.rank);
    return out;
  }

  function renderTable() {
    var list = currentRows();
    els.count.textContent = list.length + ' of ' + ROWS.length + ' protocols shown';
    var html = '';
    list.forEach(function (r) {
      var g = growthText(r);
      html += '<tr data-slug="' + esc(r.slug) + '">' +
        '<td class="num rank">' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' +
        (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') +
        '<span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category) + '</td>' +
        '<td>' + esc(r.chains.slice(0, 2).join(', ')) + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num ' + g.cls + '">' + g.text + '</td>' +
        '<td class="num"><strong>' + money(r.implied_value_usd) + '</strong></td>' +
        '<td class="num">' + r.score.toFixed(1) + '</td>' +
        '</tr>';
    });
    els.rows.innerHTML = html || '<tr><td colspan="8">No protocols match this filter.</td></tr>';
  }

  function openDetail(slug) {
    var r = null;
    for (var i = 0; i < ROWS.length; i++) if (ROWS[i].slug === slug) { r = ROWS[i]; break; }
    if (!r) { els.detail.hidden = true; return; }
    els.detailName.textContent = r.name + '  ·  #' + r.rank;
    els.detailSub.textContent = r.slug + ' — ' + r.category + ' · ' + r.chains.join(', ') + (r.watchlist ? ' · on the watchlist' : '');
    var age = r.age_days == null ? 'not listed' : r.age_days + ' days listed';
    var g = growthText(r);
    els.detailStats.innerHTML =
      '<div><dt>Implied value</dt><dd>' + moneyFull(r.implied_value_usd) + '</dd></div>' +
      '<div><dt>TVL</dt><dd>' + moneyFull(r.tvl_usd) + '</dd></div>' +
      '<div><dt>7-day change</dt><dd class="' + g.cls + '">' + g.text + '</dd></div>' +
      '<div><dt>Launch score</dt><dd>' + r.score.toFixed(1) + ' / 100</dd></div>' +
      '<div><dt>Age without token</dt><dd>' + age + '</dd></div>' +
      '<div><dt>Category multiple</dt><dd>' + r.ratio.toFixed(3) + '× TVL</dd></div>';
    els.detailSteps.innerHTML = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    els.detail.hidden = false;
    var rows = els.rows.querySelectorAll('tr[data-slug]');
    rows.forEach(function (tr) { tr.classList.toggle('selected', tr.getAttribute('data-slug') === slug); });
    els.detail.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function closeDetail() {
    els.detail.hidden = true;
    els.rows.querySelectorAll('tr.selected').forEach(function (tr) { tr.classList.remove('selected'); });
    if (location.hash.indexOf('slug=') !== -1) history.replaceState(null, '', location.pathname + location.search);
  }

  function readHash() {
    var h = location.hash.replace(/^#/, '');
    var params = {};
    h.split('&').forEach(function (part) {
      var kv = part.split('=');
      if (kv[0]) params[kv[0]] = decodeURIComponent(kv[1] || '');
    });
    if (params.filter === 'watchlist') els.watchlistOnly.checked = true;
    if (params.q) els.q.value = params.q;
    return params;
  }

  function bind() {
    els.q.addEventListener('input', renderTable);
    els.category.addEventListener('change', renderTable);
    els.watchlistOnly.addEventListener('change', renderTable);
    els.sort.addEventListener('change', renderTable);
    els.rows.addEventListener('click', function (e) {
      var tr = e.target.closest('tr[data-slug]');
      if (tr) openDetail(tr.getAttribute('data-slug'));
    });
    els.detailClose.addEventListener('click', closeDetail);
    window.addEventListener('hashchange', function () {
      var p = readHash();
      renderTable();
      if (p.slug) openDetail(p.slug);
    });
  }

  renderStats();
  fillCategories();
  var params = readHash();
  bind();
  renderTable();
  if (params.slug) openDetail(params.slug);
})();
