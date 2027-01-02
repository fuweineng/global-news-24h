// 全球24h — 话题详情（zh / yue / en）
(function () {
  'use strict';

  const I18N = window.GN_I18N;
  const TOPICS_FILE = '/data/topics.json';

  const $content = document.getElementById('topic-content');
  const $status = document.getElementById('status');
  const $pageTitle = document.getElementById('page-title');
  const $pageSub = document.getElementById('page-sub');
  const $langSwitch = document.getElementById('lang-switch');
  const $updateTime = document.getElementById('last-updated');

  let topicsData = null; // 缓存已加载的 topics.json
  let topics = [];
  let topic = null;
  let state = 'loading'; // loading | error | ready
  let notFound = false;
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

  function getTopicId() {
    try {
      const params = new URLSearchParams(window.location.search);
      const q = params.get('id');
      if (q) return q;
    } catch (e) { /* ignore */ }
    const m = window.location.pathname.match(/\/topic\/([^/]+)\/?$/);
    if (m && m[1]) {
      try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
    }
    return '';
  }

  function sortedArticles(tp) {
    const list = Array.isArray(tp && tp.articles) ? tp.articles.slice() : [];
    list.sort((a, b) => {
      const ta = Date.parse(a && a.published) || 0;
      const tb = Date.parse(b && b.published) || 0;
      return tb - ta;
    });
    return list;
  }

  function applyStaticTexts() {
    document.querySelectorAll('[data-i18n]').forEach(el => {
      // 动态标题/副标题在 render 中单独赋值
      if (el.id === 'page-title' || el.id === 'page-sub') return;
      el.textContent = t(el.getAttribute('data-i18n'));
    });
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

  function renderTopic() {
    if (!$content) return;
    if (state === 'loading') {
      $content.innerHTML = '';
      if ($pageTitle) $pageTitle.textContent = t('topic.title');
      if ($pageSub) $pageSub.textContent = t('site.subtitle');
      document.title = t('topic.title') + ' — ' + t('site.name');
      if ($status) {
        $status.className = 'loading';
        $status.textContent = t('ui.loading');
        $status.style.display = 'block';
      }
      return;
    }
    if (state === 'error') {
      $content.innerHTML = '';
      if ($pageTitle) $pageTitle.textContent = t('topic.title');
      if ($pageSub) $pageSub.textContent = t('site.subtitle');
      document.title = t('topic.title') + ' — ' + t('site.name');
      if ($status) {
        $status.className = 'empty';
        $status.textContent = t('ui.load_failed');
        $status.style.display = 'block';
      }
      return;
    }

    if (!topic || notFound) {
      if ($pageTitle) $pageTitle.textContent = t('topic.title');
      if ($pageSub) $pageSub.textContent = t('site.subtitle');
      document.title = t('topic.title') + ' — ' + t('site.name');
      $content.innerHTML = `<div class="empty">${esc(t('ui.empty'))}</div>`;
      if ($status) $status.style.display = 'none';
      return;
    }

    if ($status) $status.style.display = 'none';
    const title = I18N ? I18N.pickTitle(topic) : (topic.zh_title || topic.title || '');
    if ($pageTitle) $pageTitle.textContent = title || t('topic.title');
    const nSources = typeof topic.source_count === 'number'
      ? topic.source_count
      : (Array.isArray(topic.sources) ? topic.sources.length : 0);
    const nArticles = typeof topic.article_count === 'number'
      ? topic.article_count
      : (Array.isArray(topic.articles) ? topic.articles.length : 0);
    if ($pageSub) {
      $pageSub.textContent = t('ui.sources_count', { n: nSources }) + ' · ' + t('ui.count', { n: nArticles });
    }
    document.title = (title || t('topic.title'));

    const cat = topic.category
      ? `<span class="news-tag ${tagClass(topic.category)}">${esc(tagLabel(topic.category))}</span>`
      : '';
    const sources = Array.isArray(topic.sources) ? topic.sources : [];
    const sourcesHtml = sources.length
      ? `<div class="topic-sources"><span class="topic-sources-label">${esc(t('topic.sources'))}</span>${sources.map(s => `<span class="topic-source">${esc(s)}</span>`).join('')}</div>`
      : '';

    const articles = sortedArticles(topic);
    let timelineHtml;
    if (!articles.length) {
      timelineHtml = `<div class="empty">${esc(t('topic.no_articles'))}</div>`;
    } else {
      timelineHtml = articles.map(art => {
        const aTitle = I18N ? I18N.pickTitle(art) : (art.zh_title || art.title || '');
        const url = art.url || art.link || '#';
        const time = (art.published && I18N) ? I18N.timeAgo(art.published) : '--';
        return `
          <a class="news-item timeline-item" href="${esc(url)}" target="_blank" rel="noopener">
            <div class="news-meta">
              <span class="news-source">${esc(art.source)}</span>
              <span class="news-time">${esc(time)}</span>
            </div>
            <div class="news-title">${esc(aTitle || '--')}</div>
          </a>
        `;
      }).join('');
    }

    $content.innerHTML = `
      <div class="topic-summary">
        ${cat}
        ${sourcesHtml}
      </div>
      <section class="page-section">
        <h2 class="page-section-title">${esc(t('topic.timeline'))}</h2>
        <div class="timeline">${timelineHtml}</div>
      </section>
    `;
  }

  function renderAll() {
    applyStaticTexts();
    updateLangButtons();
    renderTopic();
  }

  async function loadTopics() {
    state = 'loading';
    renderAll();
    try {
      const resp = await fetch(TOPICS_FILE, { cache: 'no-cache' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      topicsData = await resp.json();
      updatedIso = topicsData && topicsData.generated_at ? topicsData.generated_at : '';
      topics = Array.isArray(topicsData && topicsData.topics) ? topicsData.topics : [];
      const id = getTopicId();
      topic = id ? (topics.find(x => x && x.id === id) || null) : null;
      notFound = !topic;
      state = 'ready';
    } catch (e) {
      console.error('topic load:', e);
      topicsData = null;
      topics = [];
      topic = null;
      notFound = true;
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
    document.addEventListener('DOMContentLoaded', loadTopics);
  } else {
    loadTopics();
  }
})();
