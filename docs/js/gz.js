// 全球24h — 广州24h（zh / yue / en）
(function () {
  'use strict';

  const I18N = window.GN_I18N;
  const GZ_FILE = '/data/gz.json';

  // i18n.js 暂无 kind 映射，本地做三语映射
  const KIND_LABELS = {
    zh: { gov: '政务', gba: '湾区', news: '国际' },
    yue: { gov: '政務', gba: '灣區', news: '國際' },
    en: { gov: 'Government', gba: 'GBA', news: 'World' }
  };

  const $list = document.getElementById('gz-list');
  const $status = document.getElementById('status');
  const $weather = document.getElementById('gz-weather');
  const $weatherScroll = document.getElementById('gz-weather-scroll');
  const $langSwitch = document.getElementById('lang-switch');
  const $updateTime = document.getElementById('last-updated');

  let weather = [];
  let items = [];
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

  function kindLabel(kind) {
    const lang = I18N ? I18N.currentLang() : 'zh';
    const map = KIND_LABELS[lang] || KIND_LABELS.zh;
    return map[kind] || kind || '';
  }

  function kindClass(kind) {
    if (kind === 'gov') return 'kind-gov';
    if (kind === 'gba') return 'kind-gba';
    if (kind === 'news') return 'kind-news';
    return 'kind-default';
  }

  function applyStaticTexts() {
    document.querySelectorAll('[data-i18n]').forEach(el => {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    document.title = t('gz.title') + ' — ' + t('site.name');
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

  function renderWeather() {
    if (!$weather || !$weatherScroll) return;
    if (!weather.length) {
      $weather.hidden = true;
      $weatherScroll.innerHTML = '';
      return;
    }
    $weather.hidden = false;
    $weatherScroll.innerHTML = weather.map(w => {
      const name = w.name || w.key || '';
      const text = w.text || '';
      const temp = (typeof w.current_temp === 'number' && !isNaN(w.current_temp))
        ? w.current_temp + '°C' : '';
      const range = (w.t_min !== undefined && w.t_max !== undefined && w.t_min !== null && w.t_max !== null)
        ? w.t_min + '~' + w.t_max + '°C' : '';
      return `
        <div class="gz-weather-card">
          <div class="gz-weather-name">${esc(name)}</div>
          <div class="gz-weather-temp">${esc(temp)}</div>
          <div class="gz-weather-text">${esc(text)}</div>
          <div class="gz-weather-range">${esc(range)}</div>
        </div>
      `;
    }).join('');
  }

  function sortedItems() {
    const list = items.slice();
    list.sort((a, b) => {
      const ta = Date.parse(a && a.published) || 0;
      const tb = Date.parse(b && b.published) || 0;
      return tb - ta;
    });
    return list;
  }

  function renderItems() {
    if (!$list) return;
    renderWeather();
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

    const list = sortedItems();
    if (!list.length) {
      $list.innerHTML = `<div class="empty">${esc(t('ui.empty'))}</div>`;
      return;
    }

    $list.innerHTML = list.map(item => {
      const title = I18N ? I18N.pickTitle(item) : (item.zh_title || item.title || '');
      const summary = I18N ? I18N.pickSummary(item) : (item.zh_summary || item.summary || '');
      const time = (item.published && I18N) ? I18N.timeAgo(item.published) : '--';
      const badge = `<span class="kind-badge ${kindClass(item.kind)}">${esc(kindLabel(item.kind))}</span>`;
      const region = item.region ? `<span class="gz-region">${esc(item.region)}</span>` : '';
      const summaryHtml = hasText(summary)
        ? `<div class="news-summary">${esc(summary)}</div>` : '';
      const url = item.url || item.link || '#';
      return `
        <a class="news-item gz-item" href="${esc(url)}" target="_blank" rel="noopener">
          <div class="news-meta">
            ${badge}
            <span class="news-source">${esc(item.source)}</span>
            ${region}
            <span class="news-time">${esc(time)}</span>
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
    renderItems();
  }

  async function loadGz() {
    state = 'loading';
    renderAll();
    try {
      const resp = await fetch(GZ_FILE, { cache: 'no-cache' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      updatedIso = data && data.generated_at ? data.generated_at : '';
      weather = Array.isArray(data && data.weather) ? data.weather : [];
      items = Array.isArray(data && data.items) ? data.items : [];
      state = 'ready';
    } catch (e) {
      console.error('gz load:', e);
      weather = [];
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
    document.addEventListener('DOMContentLoaded', loadGz);
  } else {
    loadGz();
  }
})();
