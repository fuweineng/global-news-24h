// 众包气象 — 人类一手信息源地图（位置为网格中心，数据来自 /api/weather-map）
(function () {
  'use strict';

  var API = '/api/weather-map';
  var map = null;
  var markerLayer = null;
  var lastData = null;
  var onlineOnly = false;
  var loadingState = false;
  var errorMsg = null;
  var I18N = window.GN_I18N;
  var lang = I18N ? I18N.currentLang() : 'zh';

  function $(id) { return document.getElementById(id); }
  function t(key, vars) {
    return I18N ? I18N.t(key, vars) : key;
  }
  function num(v, unit) {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return null;
    return Number(v) + (unit || '');
  }

  function tempColor(t) {
    if (t === null || t === undefined) return '#9ca3af';
    if (t < 0) return '#2563eb';
    if (t < 10) return '#0891b2';
    if (t < 20) return '#16a34a';
    if (t < 30) return '#d97706';
    return '#dc2626';
  }

  function windDirName(deg) {
    if (deg === null || deg === undefined) return '';
    var idx = Math.round(((Number(deg) % 360) / 45)) % 8;
    if (idx < 0) idx += 8;
    var key = 'weather.dir.' + idx;
    var label = t(key);
    return label === key ? '' : label;
  }

  function timeAgo(iso) {
    if (!iso) return '—';
    return I18N ? I18N.timeAgo(iso) : String(iso);
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function metricsText(obs) {
    var parts = [];
    if (obs.humidity_pct !== null && obs.humidity_pct !== undefined) parts.push(t('weather.humidity') + ' ' + num(obs.humidity_pct, '%'));
    if (obs.pressure_hpa !== null && obs.pressure_hpa !== undefined) parts.push(t('weather.pressure') + ' ' + num(obs.pressure_hpa, ' hPa'));
    if (obs.wind_ms !== null && obs.wind_ms !== undefined) {
      var w = t('weather.wind_speed') + ' ' + num(obs.wind_ms, ' m/s');
      if (obs.wind_dir_deg !== null && obs.wind_dir_deg !== undefined) {
        var dir = windDirName(obs.wind_dir_deg);
        if (dir) w += ' ' + dir;
      }
      parts.push(w);
    }
    if (obs.rain_mm !== null && obs.rain_mm !== undefined) parts.push(t('weather.rain') + ' ' + num(obs.rain_mm, ' mm'));
    if (obs.pm25 !== null && obs.pm25 !== undefined) parts.push('PM2.5 ' + num(obs.pm25));
    if (obs.co2 !== null && obs.co2 !== undefined) parts.push('CO2 ' + num(obs.co2));
    return parts;
  }

  function applyStaticTexts() {
    document.querySelectorAll('[data-i18n]').forEach(function (node) {
      node.textContent = t(node.getAttribute('data-i18n'));
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(function (node) {
      node.setAttribute('placeholder', t(node.getAttribute('data-i18n-placeholder')));
    });
    document.querySelectorAll('[data-i18n-title]').forEach(function (node) {
      node.setAttribute('title', t(node.getAttribute('data-i18n-title')));
    });
    document.querySelectorAll('[data-i18n-aria-label]').forEach(function (node) {
      node.setAttribute('aria-label', t(node.getAttribute('data-i18n-aria-label')));
    });
    document.querySelectorAll('[data-i18n-html]').forEach(function (node) {
      node.innerHTML = t(node.getAttribute('data-i18n-html'));
    });
    if (document.title !== undefined) {
      document.title = t('weather.title') + ' — ' + t('weather.subtitle') + ' | ' + t('site.name');
    }
  }

  function updateLangButtons() {
    var sw = $('lang-switch');
    if (!sw) return;
    sw.querySelectorAll('.lang-btn').forEach(function (btn) {
      var active = btn.dataset.lang === lang;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function renderStats(data) {
    var online = data.stations.filter(function (s) { return s.online; }).length;
    $('wx-stats').textContent = t('weather.stats', {
      count: data.count,
      online: online,
      time: I18N ? I18N.formatTime(data.generated_at) : ''
    });
    var upd = $('last-updated');
    if (upd && data.generated_at) {
      upd.textContent = I18N ? I18N.formatUpdated(data.generated_at) : data.generated_at;
    }
    $('wx-footer').textContent = t('weather.footer', { privacy: data.privacy || '' });
  }

  function renderList(stations) {
    var list = $('wx-list');
    list.textContent = '';
    if (!stations.length) {
      list.appendChild(el('div', 'loading', t('weather.empty_stations')));
      return;
    }
    stations.forEach(function (s) {
      var card = el('div', 'wx-card');
      var head = el('div', 'wx-card-head');
      head.appendChild(el('span', 'wx-card-name', s.name || t('weather.unnamed_station')));
      head.appendChild(el('span', 'wx-badge' + (s.online ? ' is-online' : ''), s.online ? t('weather.online') : t('weather.offline')));
      card.appendChild(head);

      var obs = s.observation || {};
      var temp = obs.temp_c;
      var tempEl = el('div', 'wx-temp', temp !== undefined && temp !== null ? num(temp, '°C') : '—');
      tempEl.style.color = tempColor(temp);
      card.appendChild(tempEl);

      var m = el('div', 'wx-metrics');
      metricsText(obs).forEach(function (txt) { m.appendChild(el('span', null, txt)); });
      if (!m.childNodes.length) m.appendChild(el('span', null, t('weather.no_readings')));
      card.appendChild(m);

      card.appendChild(el('div', 'wx-meta', t('weather.grid_meta', {
        cell: s.cell_id,
        deg: s.grid_deg,
        time: timeAgo(s.updated_at)
      })));
      list.appendChild(card);
    });
  }

  function popupNode(s) {
    var obs = s.observation || {};
    var wrap = el('div', 'wx-popup');
    wrap.appendChild(el('b', null, s.name || t('weather.unnamed_station')));
    var lines = [];
    if (obs.temp_c !== undefined && obs.temp_c !== null) lines.push(t('weather.temp') + ' ' + num(obs.temp_c, '°C'));
    metricsText(obs).forEach(function (txt) { lines.push(txt); });
    lines.forEach(function (txt) { wrap.appendChild(el('div', null, txt)); });
    wrap.appendChild(el('div', null, t('weather.grid_meta_short', {
      cell: s.cell_id,
      time: timeAgo(s.updated_at)
    })));
    return wrap;
  }

  function initMap() {
    if (map || !window.L) return !!map;
    map = window.L.map('wx-map', { worldCopyJump: true }).setView([28, 112], 4);
    window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '© OpenStreetMap'
    }).addTo(map);
    markerLayer = window.L.layerGroup().addTo(map);
    return true;
  }

  function renderMap(stations) {
    if (!initMap()) {
      $('wx-map').style.display = 'none';
      $('wx-map-fallback').hidden = false;
      return;
    }
    markerLayer.clearLayers();
    var bounds = [];
    stations.forEach(function (s) {
      if (typeof s.lat !== 'number' || typeof s.lon !== 'number') return;
      var temp = s.observation ? s.observation.temp_c : null;
      var label = temp !== null && temp !== undefined ? Math.round(temp) + '°' : '·';
      var icon = window.L.divIcon({
        className: 'wx-marker',
        html: '<span class="wx-dot" style="background:' + tempColor(temp) + '">' + label + '</span>',
        iconSize: [34, 34],
        iconAnchor: [17, 17]
      });
      window.L.marker([s.lat, s.lon], { icon: icon, title: s.name || t('weather.unnamed_station') })
        .bindPopup(popupNode(s))
        .addTo(markerLayer);
      bounds.push([s.lat, s.lon]);
    });
    if (bounds.length) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 10 });
  }

  function render() {
    if (!lastData) return;
    var stations = onlineOnly ? lastData.stations.filter(function (s) { return s.online; }) : lastData.stations;
    renderStats({ generated_at: lastData.generated_at, count: stations.length, stations: stations, privacy: lastData.privacy });
    renderList(stations);
    renderMap(stations);
  }

  function load() {
    errorMsg = null;
    loadingState = true;
    $('wx-list').textContent = '';
    $('wx-list').appendChild(el('div', 'loading', t('ui.loading')));
    fetch(API, { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (data) {
        loadingState = false;
        lastData = data;
        render();
      })
      .catch(function (err) {
        loadingState = false;
        errorMsg = err && err.message ? err.message : String(err);
        $('wx-stats').textContent = t('weather.load_failed');
        var list = $('wx-list');
        list.textContent = '';
        list.appendChild(el('div', 'loading', t('weather.read_failed', { msg: errorMsg })));
      });
  }

  var sw = $('lang-switch');
  if (sw) {
    sw.querySelectorAll('.lang-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!I18N) return;
        lang = I18N.setLang(btn.dataset.lang);
      });
    });
  }

  window.addEventListener('gn-lang-change', function (e) {
    lang = (e && e.detail) || (I18N ? I18N.currentLang() : 'zh');
    applyStaticTexts();
    updateLangButtons();
    if (lastData) {
      render();
    } else if (errorMsg) {
      $('wx-stats').textContent = t('weather.load_failed');
      var list = $('wx-list');
      list.textContent = '';
      list.appendChild(el('div', 'loading', t('weather.read_failed', { msg: errorMsg })));
    } else if (loadingState) {
      $('wx-list').textContent = '';
      $('wx-list').appendChild(el('div', 'loading', t('ui.loading')));
    }
  });

  $('wx-online').addEventListener('change', function (e) {
    onlineOnly = !!e.target.checked;
    render();
  });
  $('wx-refresh').addEventListener('click', load);

  lang = I18N ? I18N.currentLang() : 'zh';
  applyStaticTexts();
  updateLangButtons();

  if (!window.L) {
    $('wx-map').style.display = 'none';
    $('wx-map-fallback').hidden = false;
  }
  load();
})();
