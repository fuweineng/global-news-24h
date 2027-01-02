// 全球24h — 每日早报（zh / yue / en）
(function () {
  'use strict';

  const I18N = window.GN_I18N;
  const INDEX_FILE = '/data/daily/index.json';
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  const $list = document.getElementById('daily-list');
  const $status = document.getElementById('status');
  const $dateBar = document.getElementById('date-bar');
  const $langSwitch = document.getElementById('lang-switch');
  const $updateTime = document.getElementById('last-updated');

  let dates = [];
  let currentDate = '';
  let dayData = null;
  let state = 'loading'; // loading | error | ready
  let updatedIso = '';
  let seq = 0;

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

  function todayUTC8() {
    const d = new Date(Date.now() + 8 * 3600 * 1000);
    return d.toISOString().slice(0, 10);
  }

  function applyStaticTexts() {
    document.querySelectorAll('[data-i18n]').forEach(el => {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    document.title = t('daily.title') + ' — ' + t('site.name');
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

  function renderDateBar() {
    if (!$dateBar) return;
    if (!dates.length) {
      $dateBar.innerHTML = '';
      $dateBar.hidden = true;
      return;
    }
    $dateBar.hidden = false;
    const today = todayUTC8();
    $dateBar.innerHTML = '';
    dates.forEach(d => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cat-chip date-chip' + (d === currentDate ? ' active' : '');
      btn.dataset.date = d;
      btn.textContent = d;
      if (d === today) {
        const badge = document.createElement('span');
        badge.className = 'date-chip-today';
        badge.textContent = t('daily.today');
        btn.appendChild(document.createTextNode(' '));
        btn.appendChild(badge);
      }
      btn.addEventListener('click', () => loadDay(d));
      $dateBar.appendChild(btn);
    });
  }

  function timeLabel(item) {
    if (item && item.published && I18N) {
      const ago = I18N.timeAgo(item.published);
      if (ago && ago !== '--') return ago;
    }
    return (item && item.time) || '--';
  }

  function renderItems() {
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

    const items = (dayData && Array.isArray(dayData.items)) ? dayData.items : [];
    if (!items.length) {
      $list.innerHTML = `<div class="empty">${esc(t('daily.empty'))}</div>`;
      return;
    }

    $list.innerHTML = items.map(item => {
      const title = I18N ? I18N.pickTitle(item) : (item.zh_title || item.title || '');
      const summary = I18N ? I18N.pickSummary(item) : (item.zh_summary || item.summary || '');
      const cat = item.category
        ? `<span class="news-tag ${tagClass(item.category)}">${esc(tagLabel(item.category))}</span>`
        : '';
      const summaryHtml = hasText(summary)
        ? `<div class="news-summary">${esc(summary)}</div>` : '';
      const url = item.url || item.link || '#';
      return `
        <a class="news-item" href="${esc(url)}" target="_blank" rel="noopener">
          <div class="news-meta">
            ${cat}
            <span class="news-source">${esc(item.source)}</span>
            <span class="news-time">${esc(timeLabel(item))}</span>
          </div>
          <div class="news-title">${esc(title || '--')}</div>
          ${summaryHtml}
        </a>
      `;
    }).join('');
  }

  function renderAll() {
    applyStaticTexts();
    updateLangButtons();
    renderDateBar();
    renderItems();
  }

  function syncUrl(date) {
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('date', date);
      window.history.replaceState(null, '', u.pathname + u.search + u.hash);
    } catch (e) { /* ignore */ }
  }

  async function loadDay(date, doSync) {
    if (!date) return;
    currentDate = date;
    if (doSync !== false) syncUrl(date);
    state = 'loading';
    dayData = null;
    renderAll();
    const mySeq = ++seq;
    try {
      const resp = await fetch('/data/daily/' + encodeURIComponent(date) + '.json', { cache: 'no-cache' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      if (mySeq !== seq) return;
      dayData = data || { items: [] };
      state = 'ready';
    } catch (e) {
      if (mySeq !== seq) return;
      console.error('daily loadDay:', e);
      dayData = null;
      state = 'error';
    }
    renderAll();
  }

  async function loadIndex() {
    state = 'loading';
    renderAll();
    try {
      const resp = await fetch(INDEX_FILE, { cache: 'no-cache' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      updatedIso = data && data.updated ? data.updated : '';
      dates = Array.isArray(data && data.dates) ? data.dates.slice() : [];
      dates = dates.filter(d => DATE_RE.test(d)).sort().reverse();
      const urlDate = new URLSearchParams(window.location.search).get('date');
      const pick = (urlDate && DATE_RE.test(urlDate)) ? urlDate : dates[0];
      if (!pick) {
        currentDate = '';
        dayData = { items: [] };
        state = 'ready';
        renderAll();
        return;
      }
      await loadDay(pick, false);
    } catch (e) {
      console.error('daily loadIndex:', e);
      state = 'error';
      dates = [];
      renderAll();
    }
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
    document.addEventListener('DOMContentLoaded', loadIndex);
  } else {
    loadIndex();
  }
})();
