// 全球24h — 来源与抓取状态
(function () {
  'use strict';
  const I18N = window.GN_I18N;
  const FILE = '/data/sources.json';
  const $list = document.getElementById('source-list');
  const $stats = document.getElementById('source-stats');
  const $meta = document.getElementById('source-meta');
  const $status = document.getElementById('status');
  const $query = document.getElementById('source-query');
  const $filters = document.getElementById('source-filters');
  const $langSwitch = document.getElementById('lang-switch');

  let data = null;
  let statusFilter = 'all';
  let langFilter = 'all';
  let q = '';

  function t(k, v) { return I18N ? I18N.t(k, v) : k; }
  function lang() { return I18N ? I18N.currentLang() : 'zh'; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function applyStaticTexts() {
    document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.getAttribute('data-i18n')); });
    document.title = t('sources.title') + ' — ' + t('site.name');
  }
  function updateLangButtons() {
    if (!$langSwitch) return;
    $langSwitch.querySelectorAll('.lang-btn').forEach(btn => {
      const active = btn.dataset.lang === lang();
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }
  function renderStats() {
    if (!$stats || !data) return;
    const cards = [
      [t('sources.total'), data.total],
      [t('sources.ok'), data.ok],
      [t('sources.failed'), data.failed],
      [t('sources.articles'), data.articles]
    ];
    $stats.innerHTML = cards.map(c =>
      '<div class="stat-card"><div class="stat-num">' + esc(c[1]) + '</div><div class="stat-label">' + esc(c[0]) + '</div></div>'
    ).join('');
  }
  function filtered() {
    const rows = (data && data.sources) || [];
    const needle = q.trim().toLowerCase();
    return rows.filter(s => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (langFilter === 'zh' && s.language !== 'zh') return false;
      if (langFilter === 'en' && s.language !== 'en') return false;
      if (needle) {
        const hay = [s.name, s.id, s.rss, (s.categories || []).join(' ')].join(' ').toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }
  function render() {
    applyStaticTexts();
    updateLangButtons();
    renderStats();
    if (!data) { $status.style.display = 'block'; $status.textContent = t('ui.loading'); return; }
    $status.style.display = 'none';
    const rows = filtered();
    if ($meta) $meta.textContent = t('search.count', { n: rows.length });
    if (!rows.length) { $list.innerHTML = '<div class="empty">' + esc(t('sources.empty')) + '</div>'; return; }
    $list.innerHTML = rows.map(s => {
      const ok = s.status === 'ok';
      const st = '<span class="news-tag ' + (ok ? 'kind-gba' : 'kind-gov') + '">' + esc(t(ok ? 'sources.status.ok' : 'sources.status.failed')) + '</span>';
      const cats = (s.categories || []).join(' / ');
      const err = (!ok && s.error) ? '<div class="news-summary source-error">' + esc(t('sources.error')) + ': ' + esc(s.error) + '</div>' : '';
      const latest = s.latest ? String(s.latest).replace('T', ' ').slice(0, 16) : '--';
      const rss = s.rss ? '<a class="source-rss" href="' + esc(s.rss) + '" target="_blank" rel="noopener">RSS</a>' : '';
      return '<div class="news-item source-item">'
        + '<div class="news-meta">' + st + '<span class="news-source">' + esc(s.name || s.id) + '</span>'
        + '<span class="news-time">' + esc(s.language || '') + '</span>'
        + '<span class="news-time">' + esc(latest) + '</span>' + rss + '</div>'
        + '<div class="news-title">' + esc(s.name || s.id) + ' <span class="source-count">×' + esc(s.article_count || 0) + '</span></div>'
        + '<div class="news-summary">' + esc(cats) + '</div>' + err + '</div>';
    }).join('');
  }
  function init() {
    if ($query) $query.addEventListener('input', () => { q = $query.value || ''; render(); });
    if ($filters) {
      $filters.querySelectorAll('[data-status]').forEach(b => b.addEventListener('click', () => {
        statusFilter = b.dataset.status;
        $filters.querySelectorAll('[data-status]').forEach(x => x.classList.toggle('active', x === b));
        render();
      }));
      $filters.querySelectorAll('[data-lang-filter]').forEach(b => b.addEventListener('click', () => {
        const v = b.dataset.langFilter;
        langFilter = (langFilter === v) ? 'all' : v;
        $filters.querySelectorAll('[data-lang-filter]').forEach(x => x.classList.toggle('active', x.dataset.langFilter === langFilter));
        render();
      }));
    }
    if ($langSwitch && I18N) {
      $langSwitch.querySelectorAll('.lang-btn').forEach(btn => btn.addEventListener('click', () => I18N.setLang(btn.dataset.lang)));
    }
    window.addEventListener('gn-lang-change', () => render());
    render();
    fetch(FILE, { cache: 'no-cache' })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(d => { data = d; render(); })
      .catch(e => { console.error('sources:', e); $status.style.display = 'block'; $status.textContent = t('search.error'); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
