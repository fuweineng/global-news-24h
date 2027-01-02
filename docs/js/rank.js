// 全球24h — 热门排行（zh / yue / en）
(function () {
  'use strict';

  const I18N = window.GN_I18N;
  const RANK_FILE = '/data/rank.json';

  const $list = document.getElementById('rank-list');
  const $status = document.getElementById('status');
  const $rule = document.getElementById('rank-rule');
  const $langSwitch = document.getElementById('lang-switch');
  const $updateTime = document.getElementById('last-updated');

  let items = [];
  let state = 'loading'; // loading | error | ready
  let updatedIso = '';

  function t(key, vars) {
    return I18N ? I18N.t(key, vars) : key;
  }

  function esc(s) {
    return String(s || '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function tagClass(cat) {
    const map = {
      world: 'tag-world', politics: 'tag-politics',
      business: 'tag-business', finance: 'tag-finance',
      technology: 'tag-technology', science: 'tag-science',
      health: 'tag-health', sports: 'tag-sports',
      entertainment: 'tag-entertainment', asia: 'tag-asia',
      china: 'tag-china', europe: 'tag-europe',
      startups: 'tag-startups', culture: 'tag-culture',
      society: 'tag-society', life: 'tag-life'
    };
    return map[cat] || 'tag-default';
  }

  function tagLabel(cat) {
    if (!cat) return '';
    const key = 'cat.' + cat;
    const label = t(key);
    return label === key ? cat : label;
  }

  function ruleText() {
    const lang = I18N ? I18N.currentLang() : 'zh';
    return lang === 'en' ? t('rank.rule_en') : t('rank.rule');
  }

  function applyStaticTexts() {
    document.querySelectorAll('[data-i18n]').forEach(el => {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    if ($rule) $rule.textContent = ruleText();
    document.title = t('rank.title') + ' — ' + t('site.name');
    if ($updateTime) {
      $updateTime.textContent = updatedIso
        ? (I18N ? I18N.formatUpdated(updatedIso) : updatedIso)
        : '--:--';
    }
  }

  function updateLangButtons() {
    if (!$langSwitch) return;
    const lang = I18N ? I18N.currentLang() : 'zh';
    $langSwitch.querySelectorAll('.lang-btn').forEach(btn => {
      const active = btn.dataset.lang === lang;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function renderList() {
    if (!$list) return;
    if (state === 'loading') {
      $list.innerHTML = '';
      if ($status) {
        $status.className = 'loading';
        $status.textContent = t('ui.loading');
        $status.style.display = 'block';
      }
      return;
    }
    if (state === 'error') {
      $list.innerHTML = '';
      if ($status) {
        $status.className = 'empty';
        $status.textContent = t('ui.load_failed');
        $status.style.display = 'block';
      }
      return;
    }
    if ($status) $status.style.display = 'none';

    if (!items.length) {
      $list.innerHTML = `<div class="empty">${esc(t('ui.empty'))}</div>`;
      return;
    }

    $list.innerHTML = items.map((item, idx) => {
      const rank = (typeof item.rank === 'number' || item.rank) ? item.rank : (idx + 1);
      const title = I18N ? I18N.pickTitle(item) : (item.zh_title || item.title || '');
      const nSources = typeof item.source_count === 'number'
        ? item.source_count
        : (Array.isArray(item.sources) ? item.sources.length : 0);
      const nArticles = typeof item.article_count === 'number'
        ? item.article_count
        : 0;
      const sources = Array.isArray(item.sources) ? item.sources : [];
      const score = (typeof item.score === 'number') ? item.score : '--';
      const cat = item.category
        ? `<span class="news-tag ${tagClass(item.category)}">${esc(tagLabel(item.category))}</span>`
        : '';
      const sourcesHtml = sources.length
        ? `<div class="rank-sources">${sources.map(s => `<span class="rank-source">${esc(s)}</span>`).join('')}</div>`
        : '';
      const inner = `
        <div class="rank-no">${esc(rank)}</div>
        <div class="rank-body">
          <div class="rank-title">${esc(title || '--')}</div>
          <div class="rank-meta">
            ${cat}
            <span>${esc(t('ui.sources_count', { n: nSources }))}</span>
            <span>${esc(t('ui.count', { n: nArticles }))}</span>
            <span class="rank-score">score ${esc(score)}</span>
          </div>
          ${sourcesHtml}
        </div>
      `;
      if (item.topic_id) {
        return `<a class="rank-item rank-item-link" href="/topic/${encodeURIComponent(item.topic_id)}">${inner}</a>`;
      }
      return `<div class="rank-item">${inner}</div>`;
    }).join('');
  }

  function renderAll() {
    applyStaticTexts();
    updateLangButtons();
    renderList();
  }

  async function loadRank() {
    state = 'loading';
    renderAll();
    try {
      const resp = await fetch(RANK_FILE, { cache: 'no-cache' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      updatedIso = data && data.generated_at ? data.generated_at : '';
      items = Array.isArray(data && data.items) ? data.items : [];
      state = 'ready';
    } catch (e) {
      console.error('rank load:', e);
      items = [];
      state = 'error';
    }
    renderAll();
  }

  function initLangSwitch() {
    if (!$langSwitch || !I18N) return;
    $langSwitch.querySelectorAll('.lang-btn').forEach(btn => {
      btn.addEventListener('click', () => I18N.setLang(btn.dataset.lang));
    });
    window.addEventListener('gn-lang-change', () => {
      renderAll();
    });
  }

  initLangSwitch();
  renderAll();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', loadRank);
  } else {
    loadRank();
  }
})();
