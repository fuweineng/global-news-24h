// 众包气象 — 人类一手信息源地图（位置为网格中心，数据来自 /api/weather-map）
(function () {
  'use strict';

  var API = '/api/weather-map';
  var map = null;
  var markerLayer = null;
  var lastData = null;
  var onlineOnly = false;

  function $(id) { return document.getElementById(id); }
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
    var names = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
    var idx = Math.round(((Number(deg) % 360) / 45)) % 8;
    return names[idx] + '风';
  }

  function timeAgo(iso) {
    if (!iso) return '—';
    var t = Date.parse(iso);
    if (!Number.isFinite(t)) return String(iso);
    var sec = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (sec < 60) return sec + ' 秒前';
    if (sec < 3600) return Math.round(sec / 60) + ' 分钟前';
    if (sec < 86400) return Math.round(sec / 3600) + ' 小时前';
    return Math.round(sec / 86400) + ' 天前';
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function metricsText(obs) {
    var parts = [];
    if (obs.humidity_pct !== null && obs.humidity_pct !== undefined) parts.push('湿度 ' + num(obs.humidity_pct, '%'));
    if (obs.pressure_hpa !== null && obs.pressure_hpa !== undefined) parts.push('气压 ' + num(obs.pressure_hpa, ' hPa'));
    if (obs.wind_ms !== null && obs.wind_ms !== undefined) {
      var w = '风速 ' + num(obs.wind_ms, ' m/s');
      if (obs.wind_dir_deg !== null && obs.wind_dir_deg !== undefined) w += ' ' + windDirName(obs.wind_dir_deg);
      parts.push(w);
    }
    if (obs.rain_mm !== null && obs.rain_mm !== undefined) parts.push('降雨 ' + num(obs.rain_mm, ' mm'));
    if (obs.pm25 !== null && obs.pm25 !== undefined) parts.push('PM2.5 ' + num(obs.pm25));
    if (obs.co2 !== null && obs.co2 !== undefined) parts.push('CO2 ' + num(obs.co2));
    return parts;
  }

  function renderStats(data) {
    var online = data.stations.filter(function (s) { return s.online; }).length;
    $('wx-stats').textContent =
      data.count + ' 个站点 · ' + online + ' 个在线 · 更新于 ' + new Date(data.generated_at).toLocaleTimeString();
    $('wx-footer').textContent = (data.privacy || '') + ' · 数据来自用户本地传感器，不含建议。';
  }

  function renderList(stations) {
    var list = $('wx-list');
    list.textContent = '';
    if (!stations.length) {
      list.appendChild(el('div', 'loading', '暂无站点数据。'));
      return;
    }
    stations.forEach(function (s) {
      var card = el('div', 'wx-card');
      var head = el('div', 'wx-card-head');
      head.appendChild(el('span', 'wx-card-name', s.name || '未命名站点'));
      head.appendChild(el('span', 'wx-badge' + (s.online ? ' is-online' : ''), s.online ? '在线' : '离线'));
      card.appendChild(head);

      var obs = s.observation || {};
      var temp = obs.temp_c;
      var tempEl = el('div', 'wx-temp', temp !== undefined && temp !== null ? num(temp, '°C') : '—');
      tempEl.style.color = tempColor(temp);
      card.appendChild(tempEl);

      var m = el('div', 'wx-metrics');
      metricsText(obs).forEach(function (t) { m.appendChild(el('span', null, t)); });
      if (!m.childNodes.length) m.appendChild(el('span', null, '暂无读数'));
      card.appendChild(m);

      card.appendChild(el('div', 'wx-meta',
        '网格 ' + s.cell_id + '（' + s.grid_deg + '°）· 更新 ' + timeAgo(s.updated_at)));
      list.appendChild(card);
    });
  }

  function popupNode(s) {
    var obs = s.observation || {};
    var wrap = el('div', 'wx-popup');
    wrap.appendChild(el('b', null, s.name || '未命名站点'));
    var lines = [];
    if (obs.temp_c !== undefined && obs.temp_c !== null) lines.push('气温 ' + num(obs.temp_c, '°C'));
    metricsText(obs).forEach(function (t) { lines.push(t); });
    lines.forEach(function (t) { wrap.appendChild(el('div', null, t)); });
    wrap.appendChild(el('div', null, '网格 ' + s.cell_id + ' · 更新 ' + timeAgo(s.updated_at)));
    return wrap;
  }

  function initMap() {
    if (map || !window.L) return !!map;
    map = window.L.map('wx-map', { worldCopyJump: true }).setView([28, 112], 4);
    window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '© OpenStreetMap',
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
        iconAnchor: [17, 17],
      });
      window.L.marker([s.lat, s.lon], { icon: icon, title: s.name || '' })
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
    $('wx-list').textContent = '';
    $('wx-list').appendChild(el('div', 'loading', '加载中…'));
    fetch(API, { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (data) {
        lastData = data;
        render();
      })
      .catch(function (err) {
        $('wx-stats').textContent = '加载失败';
        var list = $('wx-list');
        list.textContent = '';
        list.appendChild(el('div', 'loading', '读取失败：' + err.message));
      });
  }

  $('wx-online').addEventListener('change', function (e) {
    onlineOnly = !!e.target.checked;
    render();
  });
  $('wx-refresh').addEventListener('click', load);

  if (!window.L) {
    $('wx-map').style.display = 'none';
    $('wx-map-fallback').hidden = false;
  }
  load();
})();
