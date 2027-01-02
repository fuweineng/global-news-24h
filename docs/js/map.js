// 全球24h — 资讯地图（Leaflet + /data/map.json）
(function () {
  'use strict';
  const I18N = window.GN_I18N;
  const MAP_FILE = '/data/map.json';
  const PAGE = 40;
  const COLORS = { gov: '#2563eb', gba: '#0d9488', news: '#f59e0b', topic: '#7c3aed' };

  const $mapEl = document.getElementById('news-map');
  const $fallback = document.getElementById('map-fallback');
  const $filters = document.getElementById('map-filters');
  const $list = document.getElementById('map-list');
  const $more = document.getElementById('map-more');
  const $moreBtn = document.getElementById('map-more-btn');
  const $status = document.getElementById('status');
  const $coverage = document.getElementById('map-coverage');
  const $selected = document.getElementById('map-selected');
  const $selectedLabel = document.getElementById('map-selected-label');
  const $clearBtn = document.getElementById('map-clear');
  const $listCount = document.getElementById('map-list-count');
  const $updateTime = document.getElementById('last-updated');
  const $langSwitch = document.getElementById('lang-switch');

  let data = null;
  let places = [];
  let allItems = [];
  let map = null;
  let markerLayer = null;
  let mapReady = false;
  let kind = 'all';
  let placeFilter = null;
  let visible = PAGE;
  let loadError = false;

  function t(k, v) { return I18N ? I18N.t(k, v) : k; }
  function lang() { return I18N ? I18N.currentLang() : 'zh'; }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function applyStaticTexts() {
    document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.getAttribute('data-i18n')); });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => { el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder'))); });
    document.title = t('map.title') + ' — ' + t('site.name');
    if ($updateTime) $updateTime.textContent = (data && data.generated_at) ? (I18N ? I18N.formatUpdated(data.generated_at) : data.generated_at) : '--:--';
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
    if (l === 'yue') return it.ty || it.t || it.te || '';
    if (l === 'en') return it.te || it.t || '';
    return it.t || it.te || '';
  }

  function kindLabel(k) { return t('search.kind.' + k); }
  function kindClass(k) {
    if (k === 'gov') return 'kind-gov';
    if (k === 'gba') return 'kind-gba';
    if (k === 'news') return 'kind-news';
    return 'kind-default';
  }

  function placeCount(place) {
    if (kind === 'all') return place.items.length;
    return place.items.filter(it => it.k === kind).length;
  }

  function filteredPlaces() {
    return places.filter(p => placeCount(p) > 0);
  }

  function filteredItems() {
    let list = allItems;
    if (kind !== 'all') list = list.filter(it => it.k === kind);
    if (placeFilter) list = list.filter(it => it.placeId === placeFilter);
    return list.sort((a, b) => String(b.d || '').localeCompare(String(a.d || '')));
  }

  function itemLink(it, cls) {
    const isInternal = it.k === 'topic';
    const extra = isInternal ? '' : ' target="_blank" rel="noopener"';
    return '<a class="' + (cls || '') + '" href="' + esc(it.u || '#') + '"' + extra + '>' + esc(titleOf(it) || '--') + '</a>';
  }

  function popupHtml(p) {
    const items = p.items.filter(it => kind === 'all' || it.k === kind).slice(0, 5);
    const total = placeCount(p);
    const rows = items.map(it => {
      const isInternal = it.k === 'topic';
      const extra = isInternal ? '' : ' target="_blank" rel="noopener"';
      return '<a class="map-popup-item" href="' + esc(it.u || '#') + '"' + extra + '>'
        + esc(titleOf(it) || '--')
        + '<div class="map-popup-meta">' + esc([kindLabel(it.k), it.s, it.d].filter(Boolean).join(' · ')) + '</div></a>';
    }).join('');
    const more = '<a class="map-popup-more" href="#" data-place="' + esc(p.id) + '">' + esc(t('map.popup_more', { n: total })) + '</a>';
    return '<div class="map-popup"><div class="map-popup-title">' + esc(p.name) + ' · ' + esc(t('map.count', { n: total })) + '</div>' + rows + more + '</div>';
  }

  function dominantKind(p) {
    if (kind !== 'all') return kind;
    const k = p.kinds || {};
    let best = 'news', n = -1;
    Object.keys(k).forEach(key => { if (k[key] > n) { best = key; n = k[key]; } });
    return best;
  }

  function initMap() {
    if (mapReady) return true;
    if (!window.L || !$mapEl) {
      if ($mapEl) $mapEl.style.display = 'none';
      if ($fallback) $fallback.hidden = false;
      return false;
    }
    try {
      map = window.L.map('news-map', { worldCopyJump: true }).setView([22.9, 113.2], 8);
      window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 14,
        attribution: '&copy; OpenStreetMap contributors'
      }).addTo(map);
      markerLayer = window.L.layerGroup().addTo(map);
      mapReady = true;
      return true;
    } catch (e) {
      console.error('map init:', e);
      if ($mapEl) $mapEl.style.display = 'none';
      if ($fallback) $fallback.hidden = false;
      return false;
    }
  }

  function renderMarkers() {
    if (!initMap() || !markerLayer) return;
    markerLayer.clearLayers();
    filteredPlaces().forEach(p => {
      const count = placeCount(p);
      const dk = dominantKind(p);
      const radius = Math.min(22, 7 + Math.sqrt(count) * 2.2);
      const marker = window.L.circleMarker([p.lat, p.lon], {
        radius: radius,
        color: '#ffffff',
        weight: 1.5,
        fillColor: COLORS[dk] || '#6b7280',
        fillOpacity: 0.72
      });
      marker.bindPopup(popupHtml(p), { maxWidth: 320 });
      marker.on('click', () => {
        placeFilter = p.id;
        visible = PAGE;
        renderSelected();
        renderList();
      });
      marker.bindTooltip(p.name + ' · ' + t('map.count', { n: count }), { direction: 'top', offset: [0, -4] });
      markerLayer.addLayer(marker);
    });
  }

  function renderSelected() {
    if (!$selected) return;
    if (!placeFilter) { $selected.hidden = true; $selectedLabel.textContent = ''; return; }
    const p = places.find(x => x.id === placeFilter);
    if (!p) { placeFilter = null; $selected.hidden = true; return; }
    const n = filteredItems().length;
    $selected.hidden = false;
    $selectedLabel.textContent = t('map.selected', { name: p.name, n: n });
  }

  function renderList() {
    if (!$list) return;
    if (loadError) { $status.style.display = 'block'; $status.textContent = t('search.error'); $list.innerHTML = ''; return; }
    if (data === null) { $status.style.display = 'block'; $status.textContent = t('ui.loading'); $list.innerHTML = ''; return; }
    $status.style.display = 'none';
    const list = filteredItems();
    if ($listCount) $listCount.textContent = t('search.count', { n: list.length });
    if (!list.length) {
      $list.innerHTML = '<div class="empty">' + esc(t('map.no_items')) + '</div>';
      $more.style.display = 'none';
      return;
    }
    const shown = list.slice(0, visible);
    $list.innerHTML = shown.map(it => {
      const isInternal = it.k === 'topic';
      const extra = isInternal ? '' : ' target="_blank" rel="noopener"';
      return '<a class="news-item" href="' + esc(it.u || '#') + '"' + extra + '>'
        + '<div class="news-meta"><span class="news-tag ' + kindClass(it.k) + '">' + esc(kindLabel(it.k)) + '</span>'
        + '<span class="news-source">' + esc(it.s || '') + '</span>'
        + '<span class="news-source">📍 ' + esc(it.placeName || '') + '</span>'
        + '<span class="news-time">' + esc(it.d || '') + '</span></div>'
        + '<div class="news-title">' + esc(titleOf(it) || '--') + '</div></a>';
    }).join('');
    $more.style.display = list.length > visible ? 'block' : 'none';
  }

  function renderCoverage() {
    if (!$coverage || !data) return;
    $coverage.textContent = t('map.coverage', {
      located: data.located_items, total: data.total_items, places: places.length
    });
  }

  function renderAll() {
    applyStaticTexts();
    updateLangButtons();
    renderCoverage();
    renderSelected();
    renderMarkers();
    renderList();
  }

  function setKind(k) {
    kind = k || 'all';
    visible = PAGE;
    if (placeFilter) {
      const p = places.find(x => x.id === placeFilter);
      if (!p || placeCount(p) === 0) placeFilter = null;
    }
    if ($filters) {
      $filters.querySelectorAll('[data-kind]').forEach(b => b.classList.toggle('active', b.dataset.kind === kind));
    }
    renderAll();
  }

  function init() {
    loadError = false;
    if ($filters) {
      $filters.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', () => setKind(b.dataset.kind)));
    }
    document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => {
      if (!mapReady) return;
      const v = b.dataset.view;
      if (v === 'gz') map.setView([22.95, 113.15], 9);
      else if (v === 'gba') map.setView([22.55, 113.6], 8);
      else map.setView([25, 15], 2);
      if (placeFilter) { placeFilter = null; renderSelected(); renderList(); }
    }));
    if ($clearBtn) $clearBtn.addEventListener('click', () => {
      placeFilter = null; visible = PAGE; renderSelected(); renderList();
    });
    if ($moreBtn) $moreBtn.addEventListener('click', () => { visible += PAGE; renderList(); });
    if ($langSwitch && I18N) {
      $langSwitch.querySelectorAll('.lang-btn').forEach(btn => btn.addEventListener('click', () => I18N.setLang(btn.dataset.lang)));
    }
    window.addEventListener('gn-lang-change', () => renderAll());
    document.addEventListener('click', e => {
      const more = e.target && e.target.closest ? e.target.closest('.map-popup-more') : null;
      if (more) {
        e.preventDefault();
        const pid = more.getAttribute('data-place');
        if (pid) {
          placeFilter = pid; visible = PAGE;
          if (mapReady && map) map.closePopup();
          renderSelected(); renderList();
        }
      }
    });
    renderAll();
    fetch(MAP_FILE, { cache: 'no-cache' })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(d => {
        data = d || {};
        places = Array.isArray(data.places) ? data.places : [];
        allItems = [];
        places.forEach(p => {
          (p.items || []).forEach(it => {
            allItems.push(Object.assign({}, it, { placeId: p.id, placeName: p.name, lat: p.lat, lon: p.lon }));
          });
        });
        renderAll();
      })
      .catch(e => { console.error('map data:', e); loadError = true; renderAll(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
