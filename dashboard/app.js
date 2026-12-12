// Token Launch Radar — the page's working parts.
// Everything rendered here comes from window.TOKEN_RADAR, the data file the
// radar program writes beside this page from the sealed snapshot alone.
(function () {
  'use strict';
  var D = window.TOKEN_RADAR;
  var board = D.board, curve = D.curve;
  var LN10 = Math.LN10;

  // ---------- formatting ----------
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function mny(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) { var v = n / 1e6; return '$' + (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)) + 'M'; }
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function full(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function rate(n) {
    var s = n < 0 ? '-$' : '$';
    var a = Math.abs(n);
    return s + a.toLocaleString('en-US', { maximumFractionDigits: a < 10 ? 2 : a < 100 ? 1 : 0 });
  }
  function pct(x, d) { return (x * 100).toFixed(d === undefined ? 1 : d) + '%'; }
  function age(d) {
    if (d === null) return '—';
    return d >= 365 ? (d / 365).toFixed(1) + ' y' : d + ' d';
  }
  function chg(c) {
    if (c === null) return '<td class="n">—</td>';
    return '<td class="n ' + (c >= 0 ? 'up' : 'down') + '">' + (c >= 0 ? '+' : '') + c.toFixed(1) + '%</td>';
  }
  var VLABEL = { work: 'Work it', watch: 'Watch it', leave: 'Leave it' };
  function chip(v) { return '<span class="chip ' + v + '">' + VLABEL[v] + '</span>'; }

  // ---------- static fills: the method panel speaks in the fit's own numbers ----------
  var laneCount = {};
  D.lanes.forEach(function (l) { laneCount[l.lane] = l.count; });
  var total = D.lanes.reduce(function (s, l) { return s + l.count; }, 0);
  // The snapshot's provenance string names an address it was fetched from;
  // the page prints the provenance, not the address.
  var sourceName = D.source.split(' ').filter(function (w) { return w.indexOf('://') === -1; }).join(' ');
  var fills = {
    asof: D.as_of,
    source: esc(sourceName),
    fittedon: curve.fitted_on,
    intercept: curve.intercept.toFixed(4),
    slope: curve.slope.toFixed(4),
    weightcap: Math.round(curve.peer_weight_cap * 100) + '%',
    maeval: curve.loo_mae_ln.toFixed(2),
    medfactor: '×' + Math.exp(curve.loo_median_abs_ln).toFixed(1),
    within2: pct(curve.loo_within_2x, 0),
    within5: pct(curve.loo_within_5x, 0),
    within10: pct(curve.loo_within_10x, 0),
    bandlo: '×' + Math.exp(curve.band_lo_ln).toFixed(2),
    bandhi: '×' + Math.exp(curve.band_hi_ln).toFixed(2),
    tokshare: pct((laneCount.priced + laneCount['token-unpriced']) / total, 1),
    capture: '1/' + Math.round(1 / curve.capture_share).toLocaleString('en-US'),
    total: total,
    wl: D.watchlist_size
  };
  Array.prototype.forEach.call(document.querySelectorAll('[data-fill]'), function (el) {
    var k = el.getAttribute('data-fill');
    if (fills[k] !== undefined) el.innerHTML = fills[k];
  });

  // ---------- stat strip ----------
  document.getElementById('stats').innerHTML = [
    [total, 'protocols accounted for'],
    [board.length, 'ranked on the board'],
    [D.watchlist_size + ' of ' + D.watchlist_size, 'watchlist covered'],
    [curve.fitted_on, 'priced protocols of evidence'],
    ['×' + Math.exp(curve.loo_median_abs_ln).toFixed(1), 'median leave-one-out miss']
  ].map(function (s) { return '<div class="stat"><b>' + s[0] + '</b><span>' + s[1] + '</span></div>'; }).join('');

  // ---------- the shortlist: best pay for a farmer's hour, not biggest value ----------
  function chainsLabel(r, n) {
    if (!r.chains.length) return '—';
    return r.chains.slice(0, n).join(', ') + (r.chains.length > n ? ' +' + (r.chains.length - n) + ' more' : '');
  }
  var verdictCounts = { work: 0, watch: 0, leave: 0 };
  board.forEach(function (r) { verdictCounts[r.econ.verdict] += 1; });
  document.getElementById('shortlist-note').textContent =
    'Ranked by net dollars per farming hour at the conservative capture share — the board below ranks by value. ' +
    'Of ' + board.length + ' rows the verdicts fall ' + verdictCounts.work + ' Work it, ' +
    verdictCounts.watch + ' Watch it, ' + verdictCounts.leave + ' Leave it: most farms do not pay for their hours.';
  var shortlist = board.slice().sort(function (a, b) { return b.econ.net_per_hour - a.econ.net_per_hour; }).slice(0, 6);
  document.getElementById('shortlist').innerHTML = shortlist.map(function (r, i) {
    return '<button class="short" data-slug="' + r.slug + '"><span class="short-rank">' + (i + 1) + '</span>' +
      '<span class="short-main"><b>' + esc(r.name) + '</b>' + (r.on_watchlist ? '<span class="wl">WATCHLIST</span>' : '') +
      '<span class="psub">board #' + r.rank + ' · ' + esc(r.category || '—') + ' · ' + esc(chainsLabel(r, 2)) + '</span></span>' +
      '<span class="short-fig"><b>' + mny(r.implied_value_usd) + '</b><span>implied value</span></span>' +
      '<span class="short-fig"><b>' + rate(r.econ.net_per_hour) + '/hr</b><span>net of costs</span></span>' +
      chip(r.econ.verdict) + '</button>';
  }).join('');
  document.getElementById('shortlist').addEventListener('click', function (e) {
    var el = e.target.closest('[data-slug]');
    if (el) select(el.getAttribute('data-slug'), true);
  });

  // ---------- board: sort + filter state ----------
  var state = { sort: 'rank', dir: 1, verdict: 'all', category: 'all', chain: 'all', watch: false, query: '', sel: null };
  var hash = {};
  location.hash.replace(/[#&]+([^=&]+)=([^&]*)/g, function (m, k, v) { hash[k] = decodeURIComponent(v); });
  if (hash.v) state.verdict = hash.v;
  if (hash.c) state.category = hash.c;
  if (hash.ch) state.chain = hash.ch;
  if (hash.w) state.watch = true;
  if (hash.q) state.query = hash.q;

  var catSel = document.getElementById('f-category');
  var chainSel = document.getElementById('f-chain');
  function fillSelect(sel, values) {
    values.forEach(function (v) {
      var o = document.createElement('option');
      o.value = v; o.textContent = v;
      sel.appendChild(o);
    });
  }
  var cats = {}, chains = {};
  board.forEach(function (r) {
    if (r.category) cats[r.category] = 1;
    r.chains.forEach(function (c) { chains[c] = 1; });
  });
  fillSelect(catSel, Object.keys(cats).sort());
  fillSelect(chainSel, Object.keys(chains).sort());
  document.getElementById('f-verdict').value = state.verdict;
  catSel.value = state.category; chainSel.value = state.chain;
  document.getElementById('f-watch').checked = state.watch;
  document.getElementById('f-query').value = state.query;

  var VORD = { work: 0, watch: 1, leave: 2 };
  var COLS = [
    { k: 'rank', label: '#', sort: function (r) { return r.rank; } },
    { k: 'name', label: 'Protocol', sort: function (r) { return r.name.toLowerCase(); } },
    { k: 'category', label: 'Category', sort: function (r) { return (r.category || '').toLowerCase(); } },
    { k: 'tvl', label: 'TVL', cls: 'n', sort: function (r) { return r.tvl_usd; } },
    { k: 'chg', label: '7d', cls: 'n', sort: function (r) { return r.change_7d === null ? -Infinity : r.change_7d; } },
    { k: 'age', label: 'Age', cls: 'n', sort: function (r) { return r.age_days === null ? -1 : r.age_days; } },
    { k: 'value', label: 'Implied value', cls: 'n', sort: function (r) { return r.implied_value_usd; } },
    { k: 'band', label: 'Plausible range' },
    { k: 'odds', label: 'Odds', cls: 'n', sort: function (r) { return r.odds; } },
    { k: 'rate', label: 'Net $/hr', cls: 'n', sort: function (r) { return r.econ.net_per_hour; } },
    { k: 'verdict', label: 'Verdict', sort: function (r) { return VORD[r.econ.verdict]; } }
  ];
  var head = document.getElementById('board-head');
  function renderHead() {
    head.innerHTML = COLS.map(function (c) {
      var arrow = state.sort === c.k ? ' <span class="dir">' + (state.dir === 1 ? '▲' : '▼') + '</span>' : '';
      return '<th class="' + (c.cls || '') + '" data-k="' + c.k + '">' + c.label + arrow + '</th>';
    }).join('');
  }
  head.addEventListener('click', function (e) {
    var th = e.target.closest('th');
    if (!th) return;
    var col = COLS.filter(function (c) { return c.k === th.getAttribute('data-k'); })[0];
    if (!col || !col.sort) return;
    if (state.sort === col.k) state.dir = -state.dir;
    else { state.sort = col.k; state.dir = col.k === 'name' || col.k === 'category' ? 1 : -1; }
    renderBoard();
  });

  function visible() {
    var q = state.query.trim().toLowerCase();
    var rows = board.filter(function (r) {
      if (state.verdict !== 'all' && r.econ.verdict !== state.verdict) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) === -1) return false;
      if (state.watch && !r.on_watchlist) return false;
      if (q && r.name.toLowerCase().indexOf(q) === -1 && r.slug.indexOf(q) === -1) return false;
      return true;
    });
    var col = COLS.filter(function (c) { return c.k === state.sort; })[0];
    if (col && col.sort) {
      rows.sort(function (a, b) {
        var x = col.sort(a), y = col.sort(b);
        return (x < y ? -1 : x > y ? 1 : 0) * state.dir;
      });
    }
    return rows;
  }

  var body = document.getElementById('board-body');
  function renderBoard() {
    renderHead();
    var rows = visible();
    document.getElementById('shown-count').textContent =
      'Showing ' + rows.length + ' of ' + board.length + ' rows.';
    if (rows.length === 0) {
      body.innerHTML = '<tr class="empty-row"><td colspan="11">No protocol on the board matches those filters.</td></tr>';
      return;
    }
    var logLo = Math.log10(board[board.length - 1].implied_value_usd);
    var logHi = Math.log10(board[0].implied_value_usd);
    body.innerHTML = rows.map(function (r) {
      var barW = Math.max(3, Math.round(100 * (Math.log10(r.implied_value_usd) - logLo) / (logHi - logLo)));
      return '<tr data-slug="' + r.slug + '"' + (r.slug === state.sel ? ' class="sel"' : '') + '>' +
        '<td class="rank">' + r.rank + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span>' +
          (r.on_watchlist ? '<span class="wl">WATCHLIST</span>' : '') +
          '<span class="psub">' + esc(r.slug) + ' · ' + esc(chainsLabel(r, 3)) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td class="n">' + mny(r.tvl_usd) + '</td>' +
        chg(r.change_7d) +
        '<td class="n">' + age(r.age_days) + '</td>' +
        '<td class="n"><b>' + mny(r.implied_value_usd) + '</b><span class="vbar"><i style="width:' + barW + '%"></i></span></td>' +
        '<td class="band">' + mny(r.derivation.band_lo_usd) + ' – ' + mny(r.derivation.band_hi_usd) + '</td>' +
        '<td class="n">' + pct(r.odds) + '</td>' +
        '<td class="n">' + rate(r.econ.net_per_hour) + '</td>' +
        '<td>' + chip(r.econ.verdict) + '</td></tr>';
    }).join('');
  }
  body.addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (tr) select(tr.getAttribute('data-slug'), true);
  });
  function bindFilter(id, ev, fn) { document.getElementById(id).addEventListener(ev, fn); }
  bindFilter('f-verdict', 'change', function () { state.verdict = this.value; renderBoard(); });
  bindFilter('f-category', 'change', function () { state.category = this.value; renderBoard(); });
  bindFilter('f-chain', 'change', function () { state.chain = this.value; renderBoard(); });
  bindFilter('f-watch', 'change', function () { state.watch = this.checked; renderBoard(); });
  bindFilter('f-query', 'input', function () { state.query = this.value; renderBoard(); });

  // ---------- worksheet: one protocol taken apart ----------
  var pricedByNameCat = {}, pricedByName = {};
  D.priced.forEach(function (p) {
    pricedByNameCat[p.name + '|' + (p.category || '')] = p;
    if (!pricedByName[p.name]) pricedByName[p.name] = p;
  });
  var BAND_LABEL = { 'under-1y': 'under 1 year', '1-2y': '1–2 years', '2-3y': '2–3 years', '3y-plus': '3 years or more', 'unknown': 'unknown age' };

  function peerRows(r) {
    return r.derivation.peer_names.map(function (name) {
      return pricedByNameCat[name + '|' + (r.category || '')] || pricedByName[name] || null;
    }).filter(Boolean);
  }

  function select(slug, scroll) {
    var r = null;
    board.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) r = board[0];
    state.sel = r.slug;
    renderBoard();
    renderDetail(r);
    if (scroll) document.getElementById('detail-section').scrollIntoView({ block: 'start' });
  }

  function renderDetail(r) {
    var d = r.derivation;
    var logTvl = Math.log10(Math.max(1, r.tvl_usd));
    var peerValue = d.peer_median_ratio === null ? null : d.peer_median_ratio * r.tvl_usd;
    var peers = peerRows(r);
    var shown = peers.slice(0, 10);

    var deriveRows =
      '<div class="row"><span class="k">TVL, from the snapshot</span><span class="num">' + full(r.tvl_usd) + '</span></div>' +
      '<div class="row"><span class="k">Curve alone: 10^(' + curve.intercept.toFixed(4) + ' + ' + curve.slope.toFixed(4) + ' × log₁₀ TVL ' + logTvl.toFixed(2) + ')</span><span class="num">' + full(d.curve_value_usd) + '</span></div>';
    if (peerValue !== null) {
      deriveRows +=
        '<div class="row"><span class="k">Category peers: median cap/TVL ' + d.peer_median_ratio.toFixed(3) + ' × this TVL</span><span class="num">' + full(peerValue) + '</span></div>' +
        '<div class="row"><span class="k">Blend: ' + pct(d.peer_weight, 0) + ' of the way from the curve toward the peers</span><span class="num">' + full(r.implied_value_usd) + '</span></div>';
    }
    deriveRows +=
      '<div class="row total"><span>Implied launch value</span><span class="num">' + full(r.implied_value_usd) + '</span></div>' +
      '<div class="row"><span class="k">Plausible range (middle half of the model\'s own errors)</span><span class="num">' + full(d.band_lo_usd) + ' – ' + full(d.band_hi_usd) + '</span></div>';

    var peerBlock;
    if (peers.length === 0) {
      peerBlock = '<p>No protocol in ' + esc(r.category || 'this category') + ' has a priced token in the snapshot, so there is no peer evidence to nudge with — the curve stands alone for this row.</p>';
    } else {
      var byRatio = peers.slice().sort(function (a, b) { return a.ratio - b.ratio; });
      var midAt = (byRatio.length - 1) / 2;
      var q = function (f) { return byRatio[Math.min(byRatio.length - 1, Math.floor(f * byRatio.length))].ratio; };
      var winStart = Math.max(0, Math.min(Math.floor(midAt) - 4, byRatio.length - 10));
      peerBlock = '<table class="mini"><tr><th>Peer, by cap / TVL</th><th class="n">TVL</th><th class="n">Market cap</th><th class="n">Cap / TVL</th></tr>' +
        byRatio.slice(winStart, winStart + 10).map(function (p, j) {
          var isMid = Math.abs(winStart + j - midAt) < 1;
          return '<tr' + (isMid ? ' class="median-row"' : '') + '><td>' + esc(p.name) + (isMid ? ' <span class="med-tag">median</span>' : '') + '</td><td class="n">' + mny(p.tvl_usd) + '</td><td class="n">' + mny(p.mcap_usd) + '</td><td class="n">' + p.ratio.toFixed(2) + '</td></tr>';
        }).join('') + '</table>' +
        '<p>' + d.peer_count + ' priced peer' + (d.peer_count === 1 ? '' : 's') + ' in ' + esc(r.category || 'the category') +
        (byRatio.length > 10 ? ', 10 around the median shown' : '') +
        '; median cap/TVL ' + d.peer_median_ratio.toFixed(3) + ', middle half ' + q(0.25).toFixed(2) + '–' + q(0.75).toFixed(2) +
        '. The median is the nudge\'s whole evidence; the spread is why its weight is capped.</p>';
    }

    var cell = r.odds_cell;
    var oddsText = cell.total > 0
      ? 'Of the ' + cell.total + ' protocols in the snapshot that share this row\'s category (' + esc(r.category || 'none recorded') +
        ') and age band (' + BAND_LABEL[cell.band] + '), ' + cell.with_token + ' already hold a token. Shrunk toward the category and universe rates so the small cell cannot shout, the record gives this row <b>' + pct(r.odds) + '</b>.'
      : 'This row\'s listing date is not recorded, so no age cell can be counted for it; its odds fall back to its category\'s shrunk token share: <b>' + pct(r.odds) + '</b>.';

    var e = r.econ, plan = r.plan;
    var rateAt = function (share) {
      return (r.implied_value_usd * r.odds * share - plan.cash_cost_usd) / plan.total_hours;
    };
    var breakEven = (20 * plan.total_hours + plan.cash_cost_usd) / (r.implied_value_usd * r.odds);
    var verdictText =
      '<div class="derive">' +
      '<div class="row"><span class="k">Implied value × odds weight × capture share 1/100,000</span><span class="num">' + full(e.expected_capture_usd) + '</span></div>' +
      '<div class="row"><span class="k">Minus the plan\'s cash costs</span><span class="num">− ' + full(plan.cash_cost_usd) + '</span></div>' +
      '<div class="row"><span class="k">Net, over ' + plan.total_hours.toFixed(1) + ' hours of a farmer\'s time</span><span class="num">' + full(e.net_usd) + '</span></div>' +
      '<div class="row total"><span>Net per hour</span><span class="num">' + rate(e.net_per_hour) + '</span></div>' +
      '<div class="row sens"><span class="k">Same farm at capture 1/250,000 · 1/100,000 · 1/40,000</span><span class="num">' +
        rate(rateAt(0.000004)) + ' · ' + rate(e.net_per_hour) + ' · ' + rate(rateAt(0.000025)) + ' /hr</span></div>' +
      '<div class="row sens"><span class="k">Capture share a $20/hr farm would need here</span><span class="num">1 in ' +
        Math.round(1 / breakEven).toLocaleString('en-US') + '</span></div>' +
      '<div class="row sens"><span class="k">Working capital locked, not spent</span><span class="num">' +
        full(plan.capital_usd) + ' for ' + plan.weeks + ' weeks</span></div></div>' +
      '<div class="verdict-line">' + chip(e.verdict) + '<span class="per">' + rate(e.net_per_hour) + ' / hr</span></div>' +
      '<p>' + (e.verdict === 'work' ? 'At $20 an hour or better, even at the conservative share, the farm pays for the attention it takes.'
        : e.verdict === 'watch' ? 'Between $4 and $20 an hour at the conservative share: worth a cheap position and a calendar reminder, not a campaign.'
        : 'Under $4 an hour at the conservative share, the honest advice is to leave this one and spend the hours on the shortlist.') + '</p>';

    var moves = plan.moves.map(function (m, i) {
      return '<tr><td class="rank">' + (i + 1) + '</td><td class="mv">' + esc(m.move) + '</td>' +
        '<td class="n">' + (m.cost_usd > 0 ? full(m.cost_usd) : '—') + '</td>' +
        '<td class="n">' + (m.hours < 1 ? Math.round(m.hours * 60) + ' min' : m.hours.toFixed(1) + ' h') + '</td></tr>';
    }).join('');

    document.getElementById('detail').innerHTML =
      '<div class="d-head"><span class="rank">#' + r.rank + '</span><h3>' + esc(r.name) + '</h3>' +
      (r.on_watchlist ? '<span class="wl">WATCHLIST</span>' : '') + chip(r.econ.verdict) +
      '<span class="cat">' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.join(', ') || 'no chain recorded') + '</span>' +
      '<div class="big"><b>' + full(r.implied_value_usd) + '</b><span>implied launch value</span></div></div>' +
      '<div class="d-facts"><span>TVL <b>' + full(r.tvl_usd) + '</b></span>' +
      '<span>7-day TVL ' + (r.change_7d === null ? 'not recorded' : (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + '</span>' +
      '<span>Listed ' + (r.listed_at || 'date not recorded') + '</span>' +
      '<span>Tokenless for ' + age(r.age_days) + '</span>' +
      '<span>Launch odds <b>' + pct(r.odds) + '</b></span></div>' +
      '<div class="d-grid">' +
      '<div class="d-block"><h4>Where the value comes from</h4><div class="derive">' + deriveRows + '</div></div>' +
      '<div class="d-block"><h4>The peers behind the nudge</h4>' + peerBlock + '</div>' +
      '<div class="d-block"><h4>The launch record</h4><p>' + oddsText + '</p></div>' +
      '<div class="d-block"><h4>Is the farm worth it?</h4>' + verdictText + '</div>' +
      '</div>' +
      '<div class="d-block" style="margin-top:18px"><h4>The farm plan — ' + esc(plan.archetype) + ' archetype · ' + full(plan.capital_usd) + ' working capital · ' + plan.weeks + ' weeks</h4>' +
      '<table class="mini moves"><tr><th>#</th><th>Move</th><th class="n">Cash</th><th class="n">Time</th></tr>' + moves +
      '<tr><td></td><td><b>Whole plan</b></td><td class="n"><b>' + full(plan.cash_cost_usd) + '</b></td><td class="n"><b>' + plan.total_hours.toFixed(1) + ' h</b></td></tr></table></div>';
  }

  // ---------- the evidence scatter ----------
  (function scatter() {
    var W = 1240, H = 470, L = 82, R = 18, T = 14, B = 54;
    var xs = D.priced.map(function (p) { return Math.log10(p.tvl_usd); });
    var ys = D.priced.map(function (p) { return Math.log10(p.mcap_usd); });
    board.forEach(function (r) { xs.push(Math.log10(r.tvl_usd)); ys.push(Math.log10(r.implied_value_usd)); });
    var x0 = Math.floor(Math.min.apply(null, xs)), x1 = Math.ceil(Math.max.apply(null, xs));
    var y0 = Math.floor(Math.min.apply(null, ys)), y1 = Math.ceil(Math.max.apply(null, ys));
    function X(v) { return L + (v - x0) / (x1 - x0) * (W - L - R); }
    function Y(v) { return T + (y1 - v) / (y1 - y0) * (H - T - B); }
    function axisMoney(pow) {
      if (pow >= 9) return '$' + Math.pow(10, pow - 9) + 'B';
      if (pow >= 6) return '$' + Math.pow(10, pow - 6) + 'M';
      return '$' + Math.pow(10, pow - 3) + 'K';
    }
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Value against TVL scatter">';
    for (var gx = x0; gx <= x1; gx++) {
      s += '<line class="grid" x1="' + X(gx) + '" y1="' + T + '" x2="' + X(gx) + '" y2="' + (H - B) + '"/>' +
        '<text class="axislab" x="' + X(gx) + '" y="' + (H - B + 20) + '" text-anchor="middle">' + axisMoney(gx) + '</text>';
    }
    for (var gy = y0; gy <= y1; gy++) {
      s += '<line class="grid" x1="' + L + '" y1="' + Y(gy) + '" x2="' + (W - R) + '" y2="' + Y(gy) + '"/>' +
        '<text class="axislab" x="' + (L - 8) + '" y="' + (Y(gy) + 4) + '" text-anchor="end">' + axisMoney(gy) + '</text>';
    }
    function lineAt(shift) {
      var pts = [];
      for (var i = 0; i <= 24; i++) {
        var lx = x0 + (x1 - x0) * i / 24;
        pts.push(X(lx).toFixed(1) + ',' + Y(curve.intercept + curve.slope * lx + shift).toFixed(1));
      }
      return pts.join(' ');
    }
    s += '<polyline class="bandln" points="' + lineAt(curve.band_lo_ln / LN10) + '"/>' +
      '<polyline class="bandln" points="' + lineAt(curve.band_hi_ln / LN10) + '"/>' +
      '<polyline class="curve" points="' + lineAt(0) + '"/>';
    D.priced.forEach(function (p) {
      s += '<circle class="pt" cx="' + X(Math.log10(p.tvl_usd)).toFixed(1) + '" cy="' + Y(Math.log10(p.mcap_usd)).toFixed(1) + '" r="3.4"><title>' + esc(p.name) + '</title></circle>';
    });
    board.forEach(function (r) {
      s += '<circle class="brd" cx="' + X(Math.log10(r.tvl_usd)).toFixed(1) + '" cy="' + Y(Math.log10(r.implied_value_usd)).toFixed(1) + '" r="2.6"><title>' + esc(r.name) + '</title></circle>';
    });
    s += '<text class="axisname" x="' + (W / 2) + '" y="' + (H - 8) + '" text-anchor="middle">TVL (log scale)</text>' +
      '<text class="axisname" transform="translate(16 ' + (H / 2) + ') rotate(-90)" text-anchor="middle">Market cap / implied value (log scale)</text>' +
      '<circle class="pt" cx="' + (L + 12) + '" cy="' + (T + 12) + '" r="3.4"/><text class="legend" x="' + (L + 24) + '" y="' + (T + 16) + '">priced protocol (evidence)</text>' +
      '<circle class="brd" cx="' + (L + 212) + '" cy="' + (T + 12) + '" r="2.6"/><text class="legend" x="' + (L + 224) + '" y="' + (T + 16) + '">board row (implied)</text>' +
      '<line class="curve" x1="' + (L + 392) + '" y1="' + (T + 12) + '" x2="' + (L + 420) + '" y2="' + (T + 12) + '"/><text class="legend" x="' + (L + 428) + '" y="' + (T + 16) + '">fitted launch curve</text>' +
      '<line class="bandln" x1="' + (L + 566) + '" y1="' + (T + 12) + '" x2="' + (L + 594) + '" y2="' + (T + 12) + '"/><text class="legend" x="' + (L + 602) + '" y="' + (T + 16) + '">middle half of leave-one-out errors</text>' +
      '</svg>';
    document.getElementById('scatter').innerHTML = s;
  })();

  // ---------- coverage ledger ----------
  var LANE_META = [
    ['priced', 'Priced — the evidence', 'A token already trades with a market cap. These protocols are never ranked; they are what the launch curve is fitted on.'],
    ['token-unpriced', 'Token recorded, no cap', 'A token exists on record but no market cap is published. Counted in the launch record; neither ranked nor used as pricing evidence.'],
    ['ranked', 'Ranked — the board', 'No token, and a launch of its own is a coherent idea. Every row above.'],
    ['held-wrapper', 'Held — wrapper products', 'The product wraps, stakes or bridges another asset, or sits in a bridge / liquid-staking category: a claim on someone else\'s token, not a launch of its own.'],
    ['held-version', 'Held — versioned pools', 'The name ends in a release marker: a newer pool of another protocol, not a separate launch.'],
    ['held-exchange', 'Held — exchanges', 'An exchange itself, or a product carrying an exchange\'s name: its token story belongs to the exchange.']
  ];
  document.getElementById('ledger').innerHTML =
    '<table><tr><th>Lane</th><th class="n">Protocols</th><th>Why they are there</th></tr>' +
    LANE_META.map(function (m) {
      return '<tr><td class="lane-name">' + m[1] + '</td><td class="n">' + (laneCount[m[0]] || 0) + '</td><td>' + m[2] + '</td></tr>';
    }).join('') +
    '<tr class="total"><td>Whole snapshot</td><td class="n">' + total + '</td><td>Every protocol accounted for. The house watchlist — ' +
    D.watchlist_size + ' protocols at or above ' + mny(D.floor_usd) + ' TVL with no token — appears on the board in full: ' +
    board.filter(function (r) { return r.on_watchlist; }).length + ' of ' + D.watchlist_size + '.</td></tr></table>';

  // ---------- first paint ----------
  select(hash.p || board[0].slug, false);
  if (hash.s && document.getElementById(hash.s + '-section')) {
    document.getElementById(hash.s + '-section').scrollIntoView({ block: 'start' });
  } else if (hash.p) document.getElementById('detail-section').scrollIntoView({ block: 'start' });
  else if (hash.v || hash.c || hash.ch || hash.w) document.getElementById('board-section').scrollIntoView({ block: 'start' });
})();
