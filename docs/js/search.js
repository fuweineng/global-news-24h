// 全球24h — 全站搜索（跨 news / gba / gov / topics）
(function () {
  'use strict';
  const I18N = window.GN_I18N;
  const INDEX_FILE = '/data/search_index.json';
  const PAGE = 50;

  const $input = document.getElementById('search-input');
  const $filters = document.getElementById('search-filters');
  const $meta = document.getElementById('search-meta');
  const $list = document.getElementById('search-list');
  const $more = document.getElementById('search-more');
  const $moreBtn = document.getElementById('search-more-btn');
  const $status = document.getElementById('status');
  const $langSwitch = document.getElementById('lang-switch');

  let items = null;       // null = loading
  let loadError = false;
  let q = '';
  let kind = 'all';
  let limit = PAGE;
  let timer = null;

  function t(key, vars) { return I18N ? I18N.t(key, vars) : key; }
  function lang() { return I18N ? I18N.currentLang() : 'zh'; }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function hasText(s) { return typeof s === 'string' && s.trim() !== ''; }

  function applyStaticTexts() {
    document.querySelectorAll('[data-i18n]').forEach(el => {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
      el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
    });
    document.title = t('search.title') + ' — ' + t('site.name');
  }

  function updateLangButtons() {
    if (!$langSwitch) return;
    $langSwitch.querySelectorAll('.lang-btn').forEach(btn => {
      const active = btn.dataset.lang === lang();
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function titleOf(it) {
    const l = lang();
    if (l === 'yue') return it.ty || it.t || it.te || it.to || '';
    if (l === 'en') return it.te || it.to || it.t || '';
    return it.t || it.te || '';
  }

  function tokens() {
    return q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  }

  function search() {
    const ts = tokens();
    if (!ts.length) return { total: 0, rows: [], empty: false };
    const rows = [];
    for (const it of items || []) {
      if (kind !== 'all' && it.k !== kind) continue;
      const titleText = [it.t, it.ty, it.te, it.to].filter(Boolean).join(' ').toLowerCase();
      const hay = (titleText + ' ' + [it.s, it.c, it.g, it.x, it.d, it.dl, it.dn].filter(Boolean).join(' ')).toLowerCase();
      let ok = true, score = 0;
      for (const tok of ts) {
        if (!hay.includes(tok)) { ok = false; break; }
        if (titleText.includes(tok)) score += 5;
        else if ((it.s || '').toLowerCase().includes(tok) || (it.g || '').toLowerCase().includes(tok)) score += 2;
        else score += 1;
      }
      if (!ok) continue;
      rows.push({ it: it, score: score });
    }
    rows.sort((a, b) => (b.score - a.score) || String(b.it.d || '').localeCompare(String(a.it.d || '')));
    return { total: rows.length, rows: rows };
  }

  function kindClass(k) {
    if (k === 'gov') return 'kind-gov';
    if (k === 'gba') return 'kind-gba';
    if (k === 'news') return 'kind-news';
    return 'kind-default';
  }

  function render() {
    applyStaticTexts();
    updateLangButtons();
    if (!$list) return;
    if (loadError) { $status.style.display = 'block'; $status.textContent = t('search.error'); $list.innerHTML = ''; if ($meta) $meta.textContent = ''; $more.style.display = 'none'; return; }
    if (items === null) { $status.style.display = 'block'; $status.textContent = t('search.loading'); $list.innerHTML = ''; return; }
    $status.style.display = 'none';
    if (!tokens().length) {
      $meta.textContent = '';
      $more.style.display = 'none';
      $list.innerHTML = '<div class="empty">' + esc(t('search.hint')) + '</div>';
      return;
    }
    const res = search();
    $meta.textContent = t('search.count', { n: res.total });
    if (!res.total) {
      $more.style.display = 'none';
      $list.innerHTML = '<div class="empty">' + esc(t('search.empty')) + '</div>';
      return;
    }
    const shown = res.rows.slice(0, limit);
    $list.innerHTML = shown.map(r => {
      const it = r.it;
      const isInternal = it.k === 'topic';
      const href = it.u || '#';
      const attrs = isInternal ? 'href="' + esc(href) + '"' : 'href="' + esc(href) + '" target="_blank" rel="noopener"';
      const kLabel = t('search.kind.' + it.k);
      const region = (it.k === 'gov' && it.c) ? '<span class="news-source">' + esc(it.c) + '</span>' : '';
      const dl = it.dl ? '<span class="search-chip">' + esc(t('search.deadline', { d: it.dl })) + '</span>' : '';
      const dn = it.dn ? '<span class="search-chip">' + esc(t('search.doc_no', { v: it.dn })) + '</span>' : '';
      const cat = (it.k === 'news' && it.c) ? '<span class="search-chip">' + esc(it.c) + '</span>' : '';
      const summary = it.x ? '<div class="news-summary">' + esc(it.x) + '</div>' : '';
      return '<a class="news-item" ' + attrs + '>'
        + '<div class="news-meta"><span class="news-tag ' + kindClass(it.k) + '">' + esc(kLabel) + '</span>'
        + '<span class="news-source">' + esc(it.s || '') + '</span>' + region + cat + dl + dn
        + '<span class="news-time">' + esc(it.d || '') + '</span></div>'
        + '<div class="news-title">' + esc(titleOf(it) || '--') + '</div>' + summary + '</a>';
    }).join('');
    $more.style.display = res.total > limit ? 'block' : 'none';
  }

  function syncUrl() {
    if (!window.history || !window.history.replaceState) return;
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (kind && kind !== 'all') params.set('kind', kind);
    const qs = params.toString();
    const url = window.location.pathname + (qs ? '?' + qs : '');
    try { window.history.replaceState(null, '', url); } catch (e) { /* ignore */ }
  }

  function setKind(k) {
    kind = k || 'all';
    limit = PAGE;
    if ($filters) {
      $filters.querySelectorAll('[data-kind]').forEach(b => {
        b.classList.toggle('active', b.dataset.kind === kind);
      });
    }
    syncUrl();
    render();
  }

  function init() {
    const params = new URLSearchParams(window.location.search);
    q = params.get('q') || '';
    kind = params.get('kind') || 'all';
    if ($input) $input.value = q;
    setKind(kind);
    if ($input) {
      $input.addEventListener('input', () => {
        q = $input.value || '';
        limit = PAGE;
        syncUrl();
        clearTimeout(timer);
        timer = setTimeout(render, 120);
      });
    }
    if ($filters) {
      $filters.querySelectorAll('[data-kind]').forEach(b => {
        b.addEventListener('click', () => setKind(b.dataset.kind));
      });
    }
    if ($moreBtn) {
      $moreBtn.addEventListener('click', () => { limit += PAGE; render(); });
    }
    if ($langSwitch && I18N) {
      $langSwitch.querySelectorAll('.lang-btn').forEach(btn => {
        btn.addEventListener('click', () => I18N.setLang(btn.dataset.lang));
      });
    }
    window.addEventListener('gn-lang-change', () => render());
    render();
    fetch(INDEX_FILE, { cache: 'no-cache' })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(d => { items = Array.isArray(d.items) ? d.items : []; render(); })
      .catch(e => { console.error('search index:', e); loadError = true; render(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
