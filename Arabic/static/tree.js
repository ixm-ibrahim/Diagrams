/* Outline enhancement and the header toggles; everything degrades without it. */
(function () {
  'use strict';
  var doc = document, root = doc.documentElement;
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  };

  /* ---- theme and language-order toggles ------------------------------------ */
  var THEMES = ['auto', 'light', 'dark'], LANGS = ['bi', 'ar', 'en'];
  var LANG_LABEL = { bi: 'bilingual', ar: 'Arabic first', en: 'English first' };
  function theme() { return root.getAttribute('data-theme') || 'auto'; }
  function lang() { return LANGS.filter(function (l) { return root.classList.contains('lang-' + l); })[0] || 'bi'; }
  function label() {
    doc.querySelectorAll('[data-toggle="theme"]').forEach(function (b) { b.setAttribute('aria-label', 'Theme: ' + theme() + '. Click to change'); });
    doc.querySelectorAll('[data-toggle="lang"]').forEach(function (b) { b.setAttribute('aria-label', 'Language order: ' + LANG_LABEL[lang()] + '. Click to change'); });
  }
  doc.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-toggle]');
    if (!b) return;
    if (b.dataset.toggle === 'theme') {
      var t = THEMES[(THEMES.indexOf(theme()) + 1) % 3];
      if (t === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', t);
      store.set('am.theme', t);
    } else {
      var l = LANGS[(LANGS.indexOf(lang()) + 1) % 3];
      LANGS.forEach(function (x) { root.classList.remove('lang-' + x); });
      root.classList.add('lang-' + l);
      store.set('am.lang', l);
    }
    label();
  });
  label();

  /* ---- outline trees -------------------------------------------------------- */
  var KEY = 'am.outline.open';
  var opened = {};
  try { (store.get(KEY) || '').split(' ').forEach(function (id) { if (id) opened[id] = 1; }); } catch (e) { opened = {}; }
  function remember() {
    var ids = Object.keys(opened).sort();
    if (ids.length > 200) ids = ids.slice(-200);
    store.set(KEY, ids.join(' '));
  }
  function openAncestors(el, within) {
    /* `within` keeps the sidebar drawer itself closed on phones. */
    for (var d = el && el.closest('details'); d && (!within || within.contains(d)); d = d.parentElement && d.parentElement.closest('details')) d.open = true;
  }
  function detailsFor(tree, id) { return tree.querySelector('details[data-id="' + CSS.escape(id) + '"]'); }
  function linkFor(tree, id) { return tree.querySelector('a[href$="/n/' + CSS.escape(id) + '/"], a[href^="n/' + CSS.escape(id) + '/"]'); }

  function fill(details, graph, rel) {
    /* Lazy sidebar branch: children come from graph.json. */
    var list = details.querySelector('ul.tree');
    var me = graph[details.dataset.lazy];
    if (!list || !me) return;
    list.textContent = '';
    me.children.forEach(function (cid) {
      var k = graph[cid];
      if (!k || k.parents[0] !== me.id) return;
      var li = doc.createElement('li');
      var a = doc.createElement('a');
      a.href = rel + 'n/' + cid + '/';
      a.innerHTML = '<span lang="ar" dir="rtl"></span> <span class="en"></span>';
      a.firstChild.textContent = k.ar;
      a.lastChild.textContent = k.en;
      if (k.children.length) {
        var d = doc.createElement('details'), s = doc.createElement('summary');
        d.dataset.id = cid; d.dataset.lazy = cid;
        s.appendChild(a); d.appendChild(s);
        var ul = doc.createElement('ul'); ul.className = 'tree'; ul.setAttribute('role', 'list');
        d.appendChild(ul); li.appendChild(d);
      } else { a.className = 'leaf'; li.appendChild(a); }
      list.appendChild(li);
    });
    delete details.dataset.lazy;
  }

  var graphPromise = null;
  function loadGraph(src) {
    if (!graphPromise) graphPromise = fetch(src).then(function (r) { return r.json(); }).then(function (rows) {
      var g = {}; rows.forEach(function (r) { g[r.id] = r; }); return g;
    }).catch(function () { return {}; });
    return graphPromise;
  }

  function enhance(tree) {
    var src = tree.dataset.src || (tree.closest('[data-src]') || {}).dataset && tree.closest('[data-src]').dataset.src;
    var rel = tree.dataset.rel || ((tree.closest('[data-rel]') || {}).dataset || {}).rel || '';
    Object.keys(opened).forEach(function (id) { var d = detailsFor(tree, id); if (d) d.open = true; });
    tree.addEventListener('toggle', function (ev) {
      var d = ev.target;
      if (!(d instanceof HTMLDetailsElement) || !d.dataset.id) return;
      if (d.open) opened[d.dataset.id] = 1; else delete opened[d.dataset.id];
      remember();
      if (d.open && d.dataset.lazy && src) loadGraph(src).then(function (g) { fill(d, g, rel); });
    }, true);
    var current = root.dataset.concept;
    var params = new URLSearchParams(location.search);
    [current, params.get('expand')].forEach(function (id) {
      if (!id) return;
      var d = detailsFor(tree, id) || linkFor(tree, id);
      if (d) { openAncestors(d, tree); if (d.tagName === 'DETAILS') d.open = true; }
    });
    if (params.get('expand')) {
      var target = detailsFor(tree, params.get('expand')) || linkFor(tree, params.get('expand'));
      if (target) setTimeout(function () { target.scrollIntoView({ block: 'center' }); }, 0);
    }
    /* Tree-view arrow keys. */
    tree.addEventListener('keydown', function (ev) {
      var el = doc.activeElement;
      if (!el || !tree.contains(el)) return;
      var items = Array.prototype.filter.call(tree.querySelectorAll('summary, a.leaf'), function (x) { return x.offsetParent !== null; });
      var i = items.indexOf(el.tagName === 'A' && el.parentElement.tagName === 'SUMMARY' ? el.parentElement : el);
      var d = el.closest('details');
      if (ev.key === 'ArrowDown' && i < items.length - 1) { items[i + 1].focus(); ev.preventDefault(); }
      else if (ev.key === 'ArrowUp' && i > 0) { items[i - 1].focus(); ev.preventDefault(); }
      else if (ev.key === 'ArrowRight' && d && el.tagName === 'SUMMARY') { if (!d.open) d.open = true; else if (items[i + 1]) items[i + 1].focus(); ev.preventDefault(); }
      else if (ev.key === 'ArrowLeft') {
        if (d && d.open && el.tagName === 'SUMMARY') d.open = false;
        else { var p = d && d.parentElement.closest('details'); if (p) p.querySelector('summary').focus(); }
        ev.preventDefault();
      } else if (ev.key === 'Home' && items.length) { items[0].focus(); ev.preventDefault(); }
      else if (ev.key === 'End' && items.length) { items[items.length - 1].focus(); ev.preventDefault(); }
    });
  }
  doc.querySelectorAll('.tree').forEach(function (t) { if (!t.parentElement.closest('.tree')) enhance(t); });

  /* Drawer closed on phones, open as a column on wide screens. */
  var drawer = doc.getElementById('outline');
  if (drawer && window.matchMedia) {
    var mq = window.matchMedia('(min-width: 1024px)');
    var sync = function () { if (mq.matches) drawer.open = true; };
    sync();
    if (mq.addEventListener) mq.addEventListener('change', sync);
  }

  /* A hash target inside a closed <details> must be revealed. */
  function revealHash() {
    if (!location.hash) return;
    var el; try { el = doc.getElementById(decodeURIComponent(location.hash.slice(1))); } catch (e) { return; }
    if (el) { openAncestors(el); el.scrollIntoView(); }
  }
  window.addEventListener('hashchange', revealHash);
  revealHash();

  /* [ and ] follow prev/next; / lives in search.js. */
  doc.addEventListener('keydown', function (ev) {
    if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    var tag = (ev.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || ev.target.isContentEditable) return;
    var link = ev.key === '[' ? doc.querySelector('a[rel="prev"]') : ev.key === ']' ? doc.querySelector('a[rel="next"]') : null;
    if (link) { location.href = link.href; ev.preventDefault(); }
  });
})();
