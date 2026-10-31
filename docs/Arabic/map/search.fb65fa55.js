/* Search: the normaliser (a 1:1 port of tools/normalise.py, checked against
   tests/normalise_cases.json) and a linear scan over search.<hash>.json. */
(function (global) {
  'use strict';

  /* ---- normaliser ----------------------------------------------------------- */
  var MARKS_RE = /[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640\u200b-\u200f\ufeff]/g;
  var ARABIC_LETTER_RE = /[\u0621-\u064a\u0671-\u06d3]/;
  var COMBINING_RE = /[\u0300-\u036f]/g;
  var LATIN_DROP_RE = /[\u02bf\u02be\u02bc`'\u2019\u2018]/g;
  /* Python's \s for str: ASCII whitespace plus the Unicode space separators and line/paragraph separators. */
  var WS_RE = /[ \t\n\r\f\v\x1c-\x1f\x85\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/g;
  var FOLD = { '\u0623': '\u0627', '\u0625': '\u0627', '\u0622': '\u0627', '\u0671': '\u0627', '\u0649': '\u064a', '\u0629': '\u0647', '\u06cc': '\u064a', '\u06a9': '\u0643' };
  var FOLD_RE = /[\u0623\u0625\u0622\u0671\u0649\u0629\u06cc\u06a9]/g;
  var PREFIXES = ['\u0648\u0628\u0627\u0644', '\u0641\u0628\u0627\u0644', '\u0648\u0643\u0627\u0644', '\u0641\u0643\u0627\u0644',
    '\u0648\u0627\u0644', '\u0641\u0627\u0644', '\u0628\u0627\u0644', '\u0643\u0627\u0644', '\u0648\u0644\u0644', '\u0641\u0644\u0644',
    '\u0644\u0644', '\u0627\u0644'];
  var MIN_STEM = 3;
  var DIGRAPH = { '\u015f': 'sh', '\u1e21': 'gh', '\u1e35': 'kh', '\u1e6f': 'th', '\u1e0f': 'dh', '\u015e': 'sh', '\u1e20': 'gh', '\u1e34': 'kh', '\u1e6e': 'th', '\u1e0e': 'dh' };
  var DIGRAPH_RE = /[\u015f\u1e21\u1e35\u1e6f\u1e0f\u015e\u1e20\u1e34\u1e6e\u1e0e]/g;

  function plain(s) { return String(s).normalize('NFC').replace(MARKS_RE, '').toLowerCase(); }
  function folded(s) { return plain(s).replace(FOLD_RE, function (c) { return FOLD[c]; }); }
  function key(s) {
    var f = folded(s);
    for (var i = 0; i < PREFIXES.length; i++) {
      var p = PREFIXES[i];
      if (f.indexOf(p) === 0) {
        var rest = f.slice(p.length);
        return rest.length >= MIN_STEM ? rest : f;
      }
    }
    return f;
  }
  function latin(s) {
    var t = String(s).replace(DIGRAPH_RE, function (c) { return DIGRAPH[c]; });
    t = t.toLowerCase().normalize('NFD').replace(COMBINING_RE, '').replace(LATIN_DROP_RE, '');
    t = t.replace(/3/g, '').replace(/7/g, 'h');
    return t.replace(WS_RE, ' ').replace(/^ | $/g, '');
  }
  function hasArabic(s) { return ARABIC_LETTER_RE.test(s); }
  function searchKey(s) { return hasArabic(s) ? key(s) : latin(s); }

  if (typeof module !== 'undefined') { module.exports = { plain: plain, folded: folded, key: key, latin: latin, searchKey: searchKey }; return; }
  if (typeof document === 'undefined') return;

  /* ---- index ------------------------------------------------------------------ */
  var MAX = 30;
  var loads = {};
  function words(s) { return s ? s.split(' ').filter(Boolean) : []; }
  function prepare(rows) {
    return rows.map(function (r) {
      var arWords = words(r.ar_key).map(function (w) { return key(w); });
      var termWords = arWords.concat(words(latin(r.en)), words(r.translit_plain));
      (r.alt || []).forEach(function (a) { termWords = termWords.concat(words(a)); });
      return { r: r, ar: r.ar_key, en: latin(r.en), tr: r.translit_plain, term: termWords, sum: words(r.summary_key), sumKey: r.summary_key };
    });
  }
  function load(src) {
    if (!loads[src]) loads[src] = fetch(src).then(function (x) { return x.json(); }).then(prepare).catch(function () { return []; });
    return loads[src];
  }
  function tokens(q) {
    return words(q.replace(WS_RE, ' ')).map(function (t) { return searchKey(t); }).filter(Boolean);
  }
  function scoreToken(rec, t) {
    /* 4 exact term word, 3 term prefix, 2 whole-field prefix, 1 summary hit, 0 miss. */
    var best = 0, i;
    for (i = 0; i < rec.term.length; i++) {
      var w = rec.term[i];
      if (w === t) return 4;
      if (w.indexOf(t) === 0 && best < 3) best = 3;
    }
    if (best) return best;
    if (rec.ar.indexOf(t) === 0 || rec.en.indexOf(t) === 0 || rec.tr.indexOf(t) === 0) return 2;
    for (i = 0; i < rec.sum.length; i++) if (rec.sum[i].indexOf(t) === 0) return 1;
    return 0;
  }
  function search(index, q) {
    var ts = tokens(q);
    if (!ts.length) return [];
    var hits = [];
    for (var i = 0; i < index.length; i++) {
      var rec = index[i], total = 0, ok = true;
      for (var j = 0; j < ts.length; j++) {
        var s = scoreToken(rec, ts[j]);
        if (!s) { ok = false; break; }
        total += s;
      }
      if (ok) {
        /* A query that opens the Arabic term or the English gloss itself outranks a hit on an alternative word. */
        var t0 = ts[0];
        if (rec.ar.indexOf(t0) === 0 || rec.en.indexOf(t0) === 0) total += 1;
        hits.push({ rec: rec, score: total, len: rec.en.length });
      }
    }
    hits.sort(function (a, b) { return b.score - a.score || a.len - b.len || (a.rec.en < b.rec.en ? -1 : a.rec.en > b.rec.en ? 1 : 0); });
    return hits.slice(0, MAX).map(function (h) { return h.rec.r; });
  }

  /* ---- widget ------------------------------------------------------------------ */
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function widget(input) {
    var form = input.closest('form') || input.parentElement;
    var out = form.querySelector('.search-out'), list = form.querySelector('.results'), count = form.querySelector('.count');
    if (!out || !list) return;
    var rel = input.dataset.rel || '', src = input.dataset.src, index = null, active = -1, pending = '';
    list.id = list.id || input.id + '-results';
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', list.id);

    function render(rows, q) {
      list.textContent = '';
      active = -1;
      input.removeAttribute('aria-activedescendant');
      rows.forEach(function (r, i) {
        var li = el('li'); li.id = list.id + '-' + i; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', 'false');
        var a = el('a'); a.href = rel + r.url;
        var ar = el('span', null, r.ar); ar.lang = 'ar'; ar.dir = 'rtl';
        a.appendChild(ar); a.appendChild(el('span', 'en', r.en));
        if (r.path) a.appendChild(el('span', 'path', r.path));
        li.appendChild(a); list.appendChild(li);
      });
      if (count) count.textContent = q ? (rows.length ? rows.length + (rows.length === MAX ? '+' : '') + ' result' + (rows.length === 1 ? '' : 's') : 'No results') : '';
      out.hidden = !q;
      input.setAttribute('aria-expanded', q ? 'true' : 'false');
    }
    function run() {
      var q = input.value.trim();
      if (!index) { pending = q; return; }
      if (!q) { render([], ''); return; }
      render(search(index, q), q);
    }
    function ensure() {
      if (index || !src) return;
      load(src).then(function (ix) { index = ix; if (pending || input.value) run(); });
    }
    function move(delta) {
      var items = list.children; if (!items.length) return;
      if (active >= 0) items[active].classList.remove('active'), items[active].setAttribute('aria-selected', 'false');
      active = (active + delta + items.length) % items.length;
      items[active].classList.add('active'); items[active].setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', items[active].id);
      items[active].scrollIntoView({ block: 'nearest' });
    }
    input.addEventListener('focus', ensure, { once: true });
    input.addEventListener('input', function () { ensure(); run(); });
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowDown') { move(1); ev.preventDefault(); }
      else if (ev.key === 'ArrowUp') { move(-1); ev.preventDefault(); }
      else if (ev.key === 'Enter') {
        var pick = active >= 0 ? list.children[active] : list.firstElementChild;
        if (pick) { location.href = pick.querySelector('a').href; ev.preventDefault(); }
      } else if (ev.key === 'Escape') {
        if (input.value) { input.value = ''; run(); } else input.blur();
        ev.preventDefault();
      }
    });
    form.addEventListener('submit', function (ev) {
      if (index) { var pick = list.firstElementChild; if (pick) location.href = pick.querySelector('a').href; ev.preventDefault(); }
    });
    document.addEventListener('click', function (ev) { if (form.classList.contains('header-search') && !form.contains(ev.target)) out.hidden = true; });
    input.addEventListener('focus', function () { if (input.value && list.children.length) out.hidden = false; });
    var q0 = new URLSearchParams(location.search).get('q');
    if (q0 && (form.classList.contains('page-search'))) { input.value = q0; ensure(); run(); }
    return input;
  }

  var inputs = Array.prototype.map.call(document.querySelectorAll('input[type="search"][data-src]'), widget).filter(Boolean);
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    var tag = (ev.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || ev.target.isContentEditable) return;
    var box = inputs.filter(function (i) { return i.closest('.page-search'); })[0] || inputs[0];
    if (box) { box.focus(); box.select(); ev.preventDefault(); }
  });
  global.ArabicMapSearch = { plain: plain, folded: folded, key: key, latin: latin, searchKey: searchKey, search: search };
})(typeof window !== 'undefined' ? window : this);
