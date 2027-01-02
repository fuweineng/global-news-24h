// 全球 24h 新闻 — 三语信息流（zh / yue / en）
(function() {
  'use strict';

  const CDN_BASE = '/data/';
  const NEWS_FILE = CDN_BASE + 'news.json';
  const TOPICS_FILE = CDN_BASE + 'topics.json';
  const GZ_FILE = CDN_BASE + 'gz.json';
  const PAGE_SIZE = 30;
  const I18N = window.GN_I18N;

  let allArticles = [];
  let topics = [];
  let localItems = [];
  let visibleCount = PAGE_SIZE;
  let activeCategory = null;
  let searchQuery = '';
  let loading = false;
  let lastUpdated = '';
  let lang = I18N ? I18N.currentLang() : 'zh';

  const $homeLocal = document.getElementById('home-local');
  const $homeLocalList = document.getElementById('home-local-list');
  const $newsList = document.getElementById('news-list');
  const $loading = document.getElementById('loading');
  const $empty = document.getElementById('empty');
  const $loadMore = document.getElementById('load-more');
  const $loadMoreBtn = document.getElementById('load-more-btn');
  const $main = document.getElementById('main-feed');
  const $fab = document.getElementById('fab');
  const $fabBtn = document.getElementById('fab-btn');
  const $updateTime = document.getElementById('last-updated');
  const $catBar = document.getElementById('category-bar');
  const $langSwitch = document.getElementById('lang-switch');
  const $footerSources = document.getElementById('footer-sources');
  const $searchInput = document.getElementById('search-input');
  const $topicsSection = document.getElementById('topics-section');
  const $topicsTitle = document.getElementById('topics-title');
  const $topicsList = document.getElementById('topics-list');

  // ── Helpers ────────────────────────────────────
  function t(key, vars) {
    return I18N ? I18N.t(key, vars) : key;
  }

  // 含 2 个以上汉字即视为已有中文标题
  function isChinese(s) {
    if (!s || typeof s !== 'string') return false;
    let cjk = 0;
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i);
      if (code >= 0x4e00 && code <= 0x9fff && ++cjk >= 2) return true;
    }
    return false;
  }

  function hasText(s) {
    return typeof s === 'string' && s.trim() !== '';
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
    const key = 'cat.' + cat;
    const label = t(key);
    return label === key ? (cat || '') : label;
  }

  function esc(s) {
    return String(s || '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function timeAgo(iso) {
    return I18N ? I18N.timeAgo(iso) : '--';
  }

  // ── Static texts ──────────────────────────────
  function applyStaticTexts() {
    document.querySelectorAll('[data-i18n]').forEach(el => {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
      el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
    });
    document.querySelectorAll('[data-i18n-title]').forEach(el => {
      el.setAttribute('title', t(el.getAttribute('data-i18n-title')));
    });
    if (document.title !== undefined) {
      document.title = t('site.name') + ' — ' + t('site.subtitle');
    }
  }

  // ── Search + filter ───────────────────────────
  function matchesQuery(art, q) {
    if (!q) return true;
    const needle = q.toLowerCase();
    const fields = [
      I18N ? I18N.pickTitle(art) : art.zh_title,
      art.title, art.zh_title, art.yue_title,
      art.summary, art.zh_summary, art.yue_summary,
      art.source
    ];
    for (let i = 0; i < fields.length; i++) {
      const f = fields[i];
      if (typeof f === 'string' && f.toLowerCase().indexOf(needle) !== -1) return true;
    }
    return false;
  }

  function getFiltered() {
    let list = [...allArticles];
    if (activeCategory) {
      list = list.filter(a => a.category === activeCategory);
    }
    if (searchQuery) {
      list = list.filter(a => matchesQuery(a, searchQuery));
    }
    return list.reverse(); // newest first
  }

  // ── Render feed ───────────────────────────────
  function renderFeed() {
    const sorted = getFiltered();
    const visible = sorted.slice(0, visibleCount);

    if (visible.length === 0) {
      $newsList.innerHTML = '';
      $empty.style.display = 'block';
      $empty.textContent = searchQuery ? t('ui.search_empty') : t('ui.empty');
      $loadMore.style.display = 'none';
      return;
    }
    $empty.style.display = 'none';

    $newsList.innerHTML = visible.map(art => {
      const origTitle = art.title || art.zh_title || '';
      let titleText = I18N ? I18N.pickTitle(art) : (art.zh_title || origTitle);
      let titleHtml;
      let summaryHtml = '';

      if (lang === 'en') {
        titleHtml = esc(titleText || '--');
      } else if (lang === 'yue') {
        if (hasText(art.yue_title)) {
          titleHtml = esc(titleText);
        } else {
          // 缺粤语译文：回退中文并标注 ·中
          titleHtml = esc(titleText || origTitle || '--') +
            `<span class="lang-fallback" title="${esc(t('ui.no_translation'))}">·中</span>`;
        }
      } else {
        // zh
        if (isChinese(art.zh_title)) {
          titleHtml = esc(titleText);
        } else {
          titleHtml = esc(origTitle || '--') +
            `<span class="lang-fallback" title="${esc(t('ui.no_translation'))}">·EN</span>`;
        }
      }

      let summary = '';
      if (lang === 'en') {
        summary = hasText(art.summary) ? art.summary : '';
      } else if (lang === 'yue') {
        summary = hasText(art.yue_summary) ? art.yue_summary : (hasText(art.zh_summary) ? art.zh_summary : '');
      } else {
        summary = hasText(art.zh_summary) ? art.zh_summary : '';
      }
      if (hasText(summary)) {
        summaryHtml = `<div class="news-summary">${esc(summary)}</div>`;
      }

      return `
        <a class="news-item" href="${esc(art.link)}" target="_blank" rel="noopener">
          <div class="news-meta">
            <span class="news-tag ${tagClass(art.category)}">${esc(tagLabel(art.category))}</span>
            <span class="news-source">${esc(art.source)}</span>
            <span class="news-time">${timeAgo(art.published)}</span>
          </div>
          <div class="news-title">${titleHtml}</div>
          ${summaryHtml}
        </a>
      `;
    }).join('');

    $loadMore.style.display = visibleCount < sorted.length ? 'block' : 'none';
  }

  // ── Topics ────────────────────────────────────
  function renderTopics() {
    if (!$topicsSection || !$topicsList) return;
    if (!topics || topics.length === 0) {
      $topicsSection.hidden = true;
      $topicsList.innerHTML = '';
      return;
    }
    $topicsSection.hidden = false;
    if ($topicsTitle) $topicsTitle.textContent = t('ui.topics');

    const shown = topics.slice(0, 5);
    $topicsList.innerHTML = shown.map(topic => {
      const title = I18N ? I18N.pickTitle(topic) : (topic.zh_title || topic.title || '');
      const nSources = typeof topic.source_count === 'number' ? topic.source_count : (Array.isArray(topic.sources) ? topic.sources.length : 0);
      const nArticles = typeof topic.article_count === 'number' ? topic.article_count : (Array.isArray(topic.articles) ? topic.articles.length : 0);
      const cat = topic.category ? `<span class="news-tag ${tagClass(topic.category)}">${esc(tagLabel(topic.category))}</span>` : '';
      return `
        <a class="topic-card" href="/topic/${esc(topic.id)}">
          <div class="topic-card-title">${esc(title)}</div>
          <div class="topic-meta">
            ${cat}
            <span>${esc(t('ui.sources_count', { n: nSources }))}</span>
            <span>${esc(t('ui.count', { n: nArticles }))}</span>
          </div>
        </a>
      `;
    }).join('');
  }

  async function loadTopics() {
    if (!$topicsSection) return;
    try {
      const resp = await fetch(TOPICS_FILE, { cache: 'no-cache' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      topics = Array.isArray(data.topics) ? data.topics : [];
      renderTopics();
    } catch (e) {
      // 404 或失败：静默隐藏
      topics = [];
      if ($topicsSection) $topicsSection.hidden = true;
    }
  }


  function localKindLabel(k) {
    if (k === 'gov') return t('search.kind.gov');
    if (k === 'gba') return t('search.kind.gba');
    if (k === 'news') return t('search.kind.news');
    return k || '';
  }

  function renderLocal() {
    if (!$homeLocal || !$homeLocalList) return;
    const list = (localItems || []).slice(0, 5);
    if (!list.length) { $homeLocal.hidden = true; $homeLocalList.innerHTML = ''; return; }
    $homeLocal.hidden = false;
    $homeLocalList.innerHTML = list.map(it => {
      const title = I18N ? I18N.pickTitle(it) : (it.zh_title || it.title || '');
      const url = it.url || it.link || '/gz';
      const date = String(it.published || '').slice(0, 10);
      const meta = [localKindLabel(it.kind), it.source || '', date].filter(Boolean).join(' · ');
      return `<a class="home-local-item" href="${esc(url)}" target="_blank" rel="noopener">`
        + `<div class="home-local-item-title">${esc(title)}</div>`
        + `<div class="home-local-meta">${esc(meta)}</div></a>`;
    }).join('');
  }

  async function loadLocal() {
    if (!$homeLocal) return;
    try {
      const resp = await fetch(GZ_FILE, { cache: 'no-cache' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      localItems = (Array.isArray(data.items) ? data.items : []).filter(it => it && (it.title || it.zh_title));
      localItems.sort((a, b) => String(b.published || '').localeCompare(String(a.published || '')));
      renderLocal();
    } catch (e) {
      localItems = [];
      if ($homeLocal) $homeLocal.hidden = true;
    }
  }

  // ── Language switch ──────────────────────────
  function updateLangButtons() {
    if (!$langSwitch) return;
    $langSwitch.querySelectorAll('.lang-btn').forEach(btn => {
      const active = btn.dataset.lang === lang;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function updateUpdateTime() {
    if (!$updateTime) return;
    if (!lastUpdated) {
      $updateTime.textContent = '--:--';
      return;
    }
    $updateTime.textContent = I18N ? I18N.formatUpdated(lastUpdated) : lastUpdated;
  }

  function rerenderAll() {
    applyStaticTexts();
    updateLangButtons();
    updateUpdateTime();
    initCategories();
    renderTopics();
    renderLocal();
    renderFeed();
    updateFooterSources();
  }

  function switchLang(value) {
    if (!I18N) return;
    lang = I18N.setLang(value);
  }

  function initLangSwitch() {
    if (!$langSwitch) return;
    $langSwitch.querySelectorAll('.lang-btn').forEach(btn => {
      btn.addEventListener('click', () => switchLang(btn.dataset.lang));
    });
    updateLangButtons();
  }

  window.addEventListener('gn-lang-change', e => {
    const detail = e && e.detail;
    if (detail) lang = detail;
    rerenderAll();
  });

  // ── Footer sources ───────────────────────────
  function updateFooterSources() {
    if (!$footerSources) return;
    const counts = {};
    allArticles.forEach(art => {
      const name = (art.source || '').trim();
      if (name) counts[name] = (counts[name] || 0) + 1;
    });
    const names = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
    if (!allArticles.length || names.length === 0) {
      $footerSources.textContent = t('ui.sources', { list: '--' });
      return;
    }
    const top = names.slice(0, 8).join(' · ');
    let list = top;
    if (names.length > 8) {
      list = top + ' ' + t('ui.sources_more', { n: names.length - 8 });
    }
    $footerSources.textContent = t('ui.sources', { list });
  }

  window.loadMore = function() {
    visibleCount += PAGE_SIZE;
    renderFeed();
  };

  if ($loadMoreBtn) {
    $loadMoreBtn.addEventListener('click', window.loadMore);
  }

  // ── Category filter ──────────────────────────
  function initCategories() {
    const cats = {};
    allArticles.forEach(a => {
      const c = a.category || 'world';
      cats[c] = (cats[c] || 0) + 1;
    });
    const entries = Object.entries(cats).sort((a, b) => b[1] - a[1]);

    $catBar.innerHTML = '';
    if (activeCategory && !cats[activeCategory]) activeCategory = null;

    const allChip = document.createElement('button');
    allChip.className = 'cat-chip' + (activeCategory ? '' : ' active');
    allChip.textContent = t('ui.all');
    allChip.dataset.cat = '';
    allChip.addEventListener('click', () => {
      $catBar.querySelectorAll('.cat-chip').forEach(el => el.classList.remove('active'));
      allChip.classList.add('active');
      activeCategory = null;
      visibleCount = PAGE_SIZE;
      renderFeed();
    });
    $catBar.appendChild(allChip);

    entries.forEach(([cat, count]) => {
      const chip = document.createElement('button');
      chip.className = 'cat-chip' + (activeCategory === cat ? ' active' : '');
      chip.textContent = `${tagLabel(cat)}(${count})`;
      chip.dataset.cat = cat;
      chip.addEventListener('click', () => {
        $catBar.querySelectorAll('.cat-chip').forEach(el => el.classList.remove('active'));
        chip.classList.add('active');
        activeCategory = cat;
        visibleCount = PAGE_SIZE;
        renderFeed();
      });
      $catBar.appendChild(chip);
    });
  }

  // ── Search ───────────────────────────────────
  if ($searchInput) {
    $searchInput.addEventListener('input', () => {
      searchQuery = $searchInput.value.trim();
      visibleCount = PAGE_SIZE;
      renderFeed();
    });
  }

  // ── Load ─────────────────────────────────────
  async function loadNews() {
    if (loading) return;
    loading = true;
    $loading.style.display = 'block';
    $loading.textContent = t('ui.loading');
    try {
      const resp = await fetch(NEWS_FILE, { cache: 'no-cache' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      allArticles = data.articles || [];
      visibleCount = PAGE_SIZE;

      if (data.updated) {
        lastUpdated = data.updated;
        updateUpdateTime();
      }

      initCategories();
      renderFeed();
      updateFooterSources();
    } catch (e) {
      console.error('loadNews:', e);
      $loading.style.display = 'none';
      $newsList.innerHTML = `<div class="empty">${esc(t('ui.load_failed'))}</div>`;
      $loadMore.style.display = 'none';
    } finally {
      loading = false;
      $loading.style.display = 'none';
    }
  }

  // ── Scroll → FAB + auto load more ──────────
  $main.addEventListener('scroll', () => {
    $fab.classList.toggle('show', $main.scrollTop > 200);

    if ($main.scrollTop + $main.clientHeight >= $main.scrollHeight - 150) {
      const sorted = getFiltered();
      if (visibleCount < sorted.length) {
        visibleCount += PAGE_SIZE;
        renderFeed();
      }
    }
  }, { passive: true });

  window.scrollToTop = function() {
    $main.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if ($fabBtn) {
    $fabBtn.addEventListener('click', window.scrollToTop);
  }

  // ── Auto refresh every 5 min ───────────────
  setInterval(() => { loadNews(); loadTopics(); loadLocal(); }, 300000);

  // ── Boot ───────────────────────────────────
  lang = I18N ? I18N.currentLang() : 'zh';
  applyStaticTexts();
  initLangSwitch();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { loadNews(); loadTopics(); loadLocal(); });
  } else {
    loadNews();
    loadTopics();
    loadLocal();
  }
})();
