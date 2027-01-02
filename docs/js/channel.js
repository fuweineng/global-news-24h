// 全球24h — 频道页（world / tech / business / finance / science / health / sports / entertainment）
(function () {
  'use strict';

  const I18N = window.GN_I18N;
  const NEWS_FILE = '/data/news.json';
  const PAGE_SIZE = 30;
  const CHANNEL_CAT = {
    world: 'world',
    tech: 'technology',
    business: 'business',
    finance: 'finance',
    science: 'science',
    health: 'health',
    sports: 'sports',
    entertainment: 'entertainment'
  };

  const channel = (document.body && document.body.dataset.channel) || 'world';
  const category = CHANNEL_CAT[channel] || channel;

  const $list = document.getElementById('channel-list');
  const $status = document.getElementById('status');
  const $loadMore = document.getElementById('load-more');
  const $loadMoreBtn = document.getElementById('load-more-btn');
  const $langSwitch = document.getElementById('lang-switch');
  const $updateTime = document.getElementById('last-updated');
  const $pageTitle = document.getElementById('page-title');
  const $pageSub = document.getElementById('page-sub');

  let allArticles = [];
  let filtered = [];
  let visibleCount = PAGE_SIZE;
  let state = 'loading'; // loading | error | ready
  let updatedIso = '';

  function t(key, vars) {
    return I18N ? I18N.t(key, vars) : key;
  }

  function hasText(s) {
    return typeof s === 'string' && s.trim() !== '';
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

  function pageTitleText() {
    const key = 'cat.' + category;
    const label = t(key);
    return label === key ? category : label;
  }

  function sortByPublished(list) {
    return list.slice().sort((a, b) => {
      const ta = Date.parse(a && a.published) || 0;
      const tb = Date.parse(b && b.published) || 0;
      return tb - ta;
    });
  }

  function applyStaticTexts() {
    document.querySelectorAll('[data-i18n]').forEach(el => {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    const title = pageTitleText();
    if ($pageTitle) $pageTitle.textContent = title;
    if ($pageSub) $pageSub.textContent = t('ui.count', { n: filtered.length });
    document.title = title + ' — ' + t('site.name');
    if ($updateTime) {
      $updateTime.textContent = updatedIso
        ? (I18N ? I18N.formatUpdated(updatedIso) : updatedIso)
        : '--:--';
    }
    if ($loadMoreBtn) $loadMoreBtn.textContent = t('ui.load_more');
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
      if ($loadMore) $loadMore.style.display = 'none';
      if ($status) {
        $status.className = 'loading';
        $status.textContent = t('ui.loading');
        $status.style.display = 'block';
      }
      return;
    }
    if (state === 'error') {
      $list.innerHTML = '';
      if ($loadMore) $loadMore.style.display = 'none';
      if ($status) {
        $status.className = 'empty';
        $status.textContent = t('ui.load_failed');
        $status.style.display = 'block';
      }
      return;
    }
    if ($status) $status.style.display = 'none';

    if (!filtered.length) {
      $list.innerHTML = `<div class="empty">${esc(t('ui.empty'))}</div>`;
      if ($loadMore) $loadMore.style.display = 'none';
      return;
    }

    const visible = filtered.slice(0, visibleCount);
    $list.innerHTML = visible.map(art => {
      const title = I18N ? I18N.pickTitle(art) : (art.zh_title || art.title || '');
      const summary = I18N ? I18N.pickSummary(art) : (art.zh_summary || art.summary || '');
      const time = (art.published && I18N) ? I18N.timeAgo(art.published) : '--';
      const cat = art.category || category;
      const summaryHtml = hasText(summary)
        ? `<div class="news-summary">${esc(summary)}</div>` : '';
      const url = art.link || art.url || '#';
      return `
        <a class="news-item" href="${esc(url)}" target="_blank" rel="noopener">
          <div class="news-meta">
            <span class="news-tag ${tagClass(cat)}">${esc(tagLabel(cat))}</span>
            <span class="news-source">${esc(art.source)}</span>
            <span class="news-time">${esc(time)}</span>
          </div>
          <div class="news-title">${esc(title || '--')}</div>
          ${summaryHtml}
        </a>
      `;
    }).join('');

    if ($loadMore) {
      $loadMore.style.display = visibleCount < filtered.length ? 'block' : 'none';
    }
  }

  function renderAll() {
    applyStaticTexts();
    updateLangButtons();
    renderList();
  }

  async function loadNews() {
    state = 'loading';
    renderAll();
    try {
      const resp = await fetch(NEWS_FILE, { cache: 'no-cache' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      updatedIso = data && data.updated ? data.updated : '';
      allArticles = Array.isArray(data && data.articles) ? data.articles : [];
      filtered = sortByPublished(allArticles.filter(a => a && a.category === category));
      visibleCount = PAGE_SIZE;
      state = 'ready';
    } catch (e) {
      console.error('channel load:', e);
      allArticles = [];
      filtered = [];
      state = 'error';
    }
    renderAll();
  }

  function loadMoreClick() {
    visibleCount += PAGE_SIZE;
    renderList();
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

  if ($loadMoreBtn) $loadMoreBtn.addEventListener('click', loadMoreClick);

  initLangSwitch();
  renderAll();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', loadNews);
  } else {
    loadNews();
  }
})();
