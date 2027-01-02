// 全球24h — 音乐：世界电台地图 + Apple 30 秒试听
(function () {
  'use strict';
  const I18N = window.GN_I18N;
  const RADIO_FILE = '/data/music.json';
  const PAGE = 40;
  const COLORS = { yue: '#d97706', zh: '#dc2626', other: '#2563eb' };

  const $ = id => document.getElementById(id);
  const $tabs = $('music-tabs');
  const $paneRadio = $('pane-radio');
  const $paneSong = $('pane-song');
  const $stationQuery = $('station-query');
  const $stationFilters = $('station-filters');
  const $stationCount = $('station-count');
  const $stationList = $('station-list');
  const $stationMore = $('station-more');
  const $stationMoreBtn = $('station-more-btn');
  const $stationStatus = $('station-status');
  const $randomBtn = $('random-btn');
  const $mapEl = $('music-map');
  const $mapFallback = $('music-map-fallback');
  const $songForm = $('song-form');
  const $songQuery = $('song-query');
  const $songCountry = $('song-country');
  const $songStatus = $('song-status');
  const $songList = $('song-list');
  const $player = $('music-player');
  const $audio = $('mp-audio');
  const $mpTitle = $('mp-title');
  const $mpSub = $('mp-sub');
  const $mpStatus = $('mp-status');
  const $mpToggle = $('mp-toggle');
  const $mpStop = $('mp-stop');
  const $updateTime = $('last-updated');
  const $langSwitch = $('lang-switch');

  let data = null;
  let stations = [];
  let filter = 'all';
  let query = '';
  let visible = PAGE;
  let loadError = false;
  let map = null, markerLayer = null, mapReady = false;
  let activeTab = 'radio';
  let current = null; // {type:'radio'|'song', ...}

  function t(k, v) { return I18N ? I18N.t(k, v) : k; }
  function lang() { return I18N ? I18N.currentLang() : 'zh'; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function hasText(s) { return typeof s === 'string' && s.trim() !== ''; }

  // 地区选项：用 i18n 名字
  const REGION_KEYS = { tw: 'music.region_tw', hk: 'music.region_hk', us: 'music.region_us', jp: 'music.region_jp', gb: 'music.region_gb', cn: 'music.region_cn' };
  const REGION_FALLBACK = { tw: '台湾', hk: '香港', us: '美国', jp: '日本', gb: '英国', cn: '中国' };

  function applyStaticTexts() {
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const k = el.getAttribute('data-i18n');
      el.textContent = t(k);
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
      el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
    });
    document.title = t('music.title') + ' — ' + t('site.name');
    if ($updateTime) $updateTime.textContent = (data && data.generated_at) ? (I18N ? I18N.formatUpdated(data.generated_at) : data.generated_at) : '--:--';
    if ($songCountry) {
      Array.from($songCountry.options).forEach(opt => {
        const v = opt.value;
        const key = REGION_KEYS[v];
        if (key) opt.textContent = t(key) === key ? (REGION_FALLBACK[v] || v) : t(key);
      });
    }
  }

  function updateLangButtons() {
    if (!$langSwitch) return;
    $langSwitch.querySelectorAll('.lang-btn').forEach(btn => {
      const active = btn.dataset.lang === lang();
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  // ── Radio ─────────────────────────────────────
  function matchStation(s) {
    if (filter === 'zh' && !s.zh) return false;
    if (filter === 'yue' && !s.yue) return false;
    if (!query) return true;
    const q = query.toLowerCase();
    const hay = [s.n, s.c, s.st, s.l, (s.tg || []).join(' ')].join(' ').toLowerCase();
    return hay.includes(q);
  }
  function filteredStations() { return stations.filter(matchStation); }

  function stationPlayBtn(s, cls) {
    return '<button type="button" class="play-btn ' + (cls || '') + '" data-play-radio="' + esc(s.id) + '" aria-label="' + esc(t('music.play')) + '">▶</button>';
  }

  function popupHtml(s) {
    const meta = [s.c, s.l].filter(Boolean).join(' · ');
    const tags = (s.tg || []).slice(0, 4).join(' / ');
    return '<div class="map-popup"><div class="map-popup-title">' + esc(s.n) + '</div>'
      + '<div class="map-popup-meta">' + esc(meta) + (tags ? ' · ' + esc(tags) : '') + '</div>'
      + '<div class="music-popup-actions">' + stationPlayBtn(s, 'mp-pop-play') + '</div></div>';
  }

  function initMap() {
    if (mapReady) return true;
    if (!window.L || !$mapEl) {
      if ($mapEl) $mapEl.style.display = 'none';
      if ($mapFallback) $mapFallback.hidden = false;
      return false;
    }
    try {
      map = window.L.map('music-map', { worldCopyJump: true }).setView([25, 30], 2);
      window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 12,
        attribution: '&copy; OpenStreetMap contributors'
      }).addTo(map);
      markerLayer = window.L.layerGroup().addTo(map);
      mapReady = true;
      return true;
    } catch (e) {
      console.error('music map:', e);
      if ($mapEl) $mapEl.style.display = 'none';
      if ($mapFallback) $mapFallback.hidden = false;
      return false;
    }
  }

  function renderMarkers() {
    if (!initMap() || !markerLayer) return;
    markerLayer.clearLayers();
    filteredStations().forEach(s => {
      if (s.lat == null || s.lon == null) return;
      const kind = s.yue ? 'yue' : (s.zh ? 'zh' : 'other');
      const m = window.L.circleMarker([s.lat, s.lon], {
        radius: 4.5, color: '#fff', weight: 1,
        fillColor: COLORS[kind], fillOpacity: 0.85
      });
      m.bindPopup(popupHtml(s), { maxWidth: 280 });
      m.bindTooltip(s.n, { direction: 'top', offset: [0, -3] });
      markerLayer.addLayer(m);
    });
  }

  function renderStations() {
    if (!$stationList) return;
    if (loadError) { $stationStatus.style.display = 'block'; $stationStatus.textContent = t('search.error'); $stationList.innerHTML = ''; return; }
    if (data === null) { $stationStatus.style.display = 'block'; $stationStatus.textContent = t('ui.loading'); $stationList.innerHTML = ''; return; }
    $stationStatus.style.display = 'none';
    const list = filteredStations();
    if ($stationCount) {
      const located = list.filter(s => s.lat != null).length;
      $stationCount.textContent = t('music.count', { n: list.length, m: located });
    }
    if (!list.length) { $stationList.innerHTML = '<div class="empty">' + esc(t('search.empty')) + '</div>'; $stationMore.style.display = 'none'; return; }
    const shown = list.slice(0, visible);
    $stationList.innerHTML = shown.map(s => {
      const meta = [s.c, s.st, (s.tg || []).slice(0, 3).join(' / '), s.bitrate ? s.bitrate + 'kbps' : '', s.cd].filter(Boolean).filter(x => x !== '0kbps').join(' · ');
      const badge = s.yue ? '粵' : (s.zh ? '中' : 'FM');
      const active = current && current.type === 'radio' && current.id === s.id;
      return '<div class="station-item' + (active ? ' playing' : '') + '" data-station-id="' + esc(s.id) + '">'
        + '<button type="button" class="play-btn" data-play-radio="' + esc(s.id) + '" aria-label="' + esc(t('music.play')) + '">' + (active && !$audio.paused ? '❚❚' : '▶') + '</button>'
        + '<div class="station-info"><div class="station-name"><span class="station-badge station-badge-' + (s.yue ? 'yue' : (s.zh ? 'zh' : 'other')) + '">' + badge + '</span>' + esc(s.n) + '</div>'
        + '<div class="station-meta">' + esc(meta) + '</div></div>'
        + (s.hp ? '<a class="station-home" href="' + esc(s.hp) + '" target="_blank" rel="noopener" aria-label="homepage">↗</a>' : '')
        + '</div>';
    }).join('');
    $stationMore.style.display = list.length > visible ? 'block' : 'none';
  }

  function updateStationPlaying() {
    if (!$stationList) return;
    $stationList.querySelectorAll('.station-item').forEach(el => {
      const id = el.getAttribute('data-station-id');
      const active = current && current.type === 'radio' && current.id === id;
      el.classList.toggle('playing', !!active);
      const btn = el.querySelector('.play-btn');
      if (btn) btn.textContent = (active && !$audio.paused) ? '❚❚' : '▶';
    });
  }

  // ── Player ────────────────────────────────────
  function setPlayerStatus(msg) { if ($mpStatus) $mpStatus.textContent = msg || ''; }

  function playRadio(s) {
    if (!s || !s.u) return;
    current = { type: 'radio', id: s.id, name: s.n, sub: [s.c, s.l].filter(Boolean).join(' · ') };
    $mpTitle.textContent = s.n;
    $mpSub.textContent = current.sub;
    $player.hidden = false;
    setPlayerStatus('');
    $audio.src = s.u;
    $audio.play().then(() => { $mpToggle.textContent = '❚❚'; updateStationPlaying(); }).catch(err => {
      console.warn('radio play:', err);
      setPlayerStatus(t('music.play_error'));
    });
    updateStationPlaying();
  }

  function playSong(r) {
    if (!r || !r.previewUrl) return;
    const name = r.trackName || '';
    const sub = [r.artistName, r.collectionName].filter(Boolean).join(' · ');
    current = { type: 'song', id: 'itunes-' + (r.trackId || ''), name: name, sub: sub };
    $mpTitle.textContent = name;
    $mpSub.textContent = sub;
    $player.hidden = false;
    setPlayerStatus('');
    $audio.src = r.previewUrl;
    $audio.play().then(() => { $mpToggle.textContent = '❚❚'; }).catch(err => {
      console.warn('song play:', err);
      setPlayerStatus(t('music.play_error'));
    });
    // reset radio list button states
    updateStationPlaying();
  }

  function initPlayer() {
    if (!$audio) return;
    $mpToggle.addEventListener('click', () => {
      if (!$audio.src) return;
      if ($audio.paused) {
        $audio.play().catch(() => setPlayerStatus(t('music.play_error')));
      } else {
        $audio.pause();
      }
    });
    $audio.addEventListener('play', () => { $mpToggle.textContent = '❚❚'; updateStationPlaying(); });
    $audio.addEventListener('pause', () => { $mpToggle.textContent = '▶'; updateStationPlaying(); });
    $audio.addEventListener('ended', () => { $mpToggle.textContent = '▶'; });
    $audio.addEventListener('error', () => {
      if (current) setPlayerStatus(t('music.play_error'));
      $mpToggle.textContent = '▶';
    });
    $mpStop.addEventListener('click', () => {
      $audio.pause();
      try { $audio.removeAttribute('src'); $audio.load(); } catch (e) { /* ignore */ }
      current = null;
      $player.hidden = true;
      $mpTitle.textContent = ''; $mpSub.textContent = ''; setPlayerStatus('');
      updateStationPlaying();
    });
    // volume default
    $audio.volume = 0.85;
  }

  // ── Song search ───────────────────────────────
  function songRow(r) {
    const cover = r.artworkUrl100 ? r.artworkUrl100.replace('100x100bb', '300x300bb') : '';
    const preview = r.previewUrl || '';
    const play = preview
      ? '<button type="button" class="play-btn song-play" data-play-song="' + esc(r.trackId || '') + '" aria-label="' + esc(t('music.preview')) + '">▶ ' + esc(t('music.preview')) + '</button>'
      : '<span class="song-nopreview">' + esc(t('music.no_preview')) + '</span>';
    const apple = r.trackViewUrl ? '<a class="song-apple" href="' + esc(r.trackViewUrl) + '" target="_blank" rel="noopener">' + esc(t('music.apple')) + ' ↗</a>' : '';
    return '<div class="song-item">'
      + '<div class="song-cover">' + (cover ? '<img loading="lazy" src="' + esc(cover) + '" alt="">' : '🎵') + '</div>'
      + '<div class="song-info"><div class="song-title">' + esc(r.trackName || '--') + '</div>'
      + '<div class="song-artist">' + esc(r.artistName || '') + (r.collectionName ? ' · ' + esc(r.collectionName) : '') + '</div>'
      + '<div class="song-actions">' + play + apple + '</div></div>'
      + '</div>';
  }

  let songResults = [];
  function renderSongs() {
    $songList.innerHTML = songResults.map(songRow).join('');
  }

  async function searchSongs(q) {
    const term = (q || '').trim();
    if (!term) {
      songResults = [];
      $songList.innerHTML = '';
      $songStatus.textContent = t('music.song_empty');
      return;
    }
    $songStatus.textContent = t('music.song_searching');
    $songList.innerHTML = '';
    const country = $songCountry ? $songCountry.value : 'tw';
    const url = 'https://itunes.apple.com/search?term=' + encodeURIComponent(term)
      + '&media=music&entity=song&limit=24&country=' + encodeURIComponent(country);
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const json = await resp.json();
      songResults = Array.isArray(json.results) ? json.results : [];
      if (!songResults.length) {
        $songStatus.textContent = t('music.song_none');
        renderSongs();
        return;
      }
      $songStatus.textContent = t('search.count', { n: songResults.length });
      renderSongs();
    } catch (e) {
      console.error('itunes:', e);
      $songStatus.textContent = t('music.song_error');
    }
  }

  // ── Tabs ──────────────────────────────────────
  function switchTab(tab) {
    activeTab = tab === 'song' ? 'song' : 'radio';
    if ($tabs) $tabs.querySelectorAll('.music-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === activeTab));
    $paneRadio.hidden = activeTab !== 'radio';
    $paneSong.hidden = activeTab !== 'song';
    if (activeTab === 'radio' && mapReady && map) setTimeout(() => map.invalidateSize(), 50);
  }

  function renderAll() {
    applyStaticTexts();
    updateLangButtons();
    renderStations();
    renderMarkers();
    updateStationPlaying();
    if (activeTab === 'song' && songResults.length) renderSongs();
    if ($songStatus && !$songStatus.textContent && activeTab === 'song' && !songResults.length) {
      $songStatus.textContent = t('music.song_empty');
    }
  }

  function init() {
    if ($tabs) $tabs.querySelectorAll('.music-tab').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));
    if ($stationQuery) $stationQuery.addEventListener('input', () => {
      query = $stationQuery.value || '';
      visible = PAGE;
      renderStations();
      renderMarkers();
    });
    if ($stationFilters) $stationFilters.querySelectorAll('[data-sfilter]').forEach(b => b.addEventListener('click', () => {
      filter = b.dataset.sfilter;
      visible = PAGE;
      $stationFilters.querySelectorAll('[data-sfilter]').forEach(x => x.classList.toggle('active', x === b));
      renderStations();
      renderMarkers();
    }));
    if ($stationMoreBtn) $stationMoreBtn.addEventListener('click', () => { visible += PAGE; renderStations(); });
    if ($randomBtn) $randomBtn.addEventListener('click', () => {
      const list = filteredStations().filter(s => s.u);
      if (!list.length) return;
      playRadio(list[Math.floor(Math.random() * list.length)]);
    });
    if ($songForm) $songForm.addEventListener('submit', e => {
      e.preventDefault();
      searchSongs($songQuery ? $songQuery.value : '');
    });
    if ($songQuery) {
      let timer = null;
      $songQuery.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => { if (($songQuery.value || '').trim().length >= 2) searchSongs($songQuery.value); }, 500);
      });
    }
    if ($songCountry) $songCountry.addEventListener('change', () => { if ($songQuery && $songQuery.value.trim()) searchSongs($songQuery.value); });
    // delegated play buttons
    document.addEventListener('click', e => {
      const el = e.target && e.target.closest ? e.target.closest('[data-play-radio],[data-play-song]') : null;
      if (!el) return;
      e.preventDefault();
      if (el.hasAttribute('data-play-radio')) {
        const s = stations.find(x => x.id === el.getAttribute('data-play-radio'));
        if (!s) return;
        if (current && current.type === 'radio' && current.id === s.id) {
          if ($audio.paused) $audio.play().catch(() => setPlayerStatus(t('music.play_error')));
          else $audio.pause();
        } else {
          playRadio(s);
        }
      } else if (el.hasAttribute('data-play-song')) {
        const id = el.getAttribute('data-play-song');
        const r = songResults.find(x => String(x.trackId) === String(id));
        if (r) {
          if (current && current.id === 'itunes-' + id) {
            if ($audio.paused) $audio.play().catch(() => setPlayerStatus(t('music.play_error')));
            else $audio.pause();
          } else playSong(r);
        }
      }
    });
    if ($langSwitch && I18N) {
      $langSwitch.querySelectorAll('.lang-btn').forEach(btn => btn.addEventListener('click', () => I18N.setLang(btn.dataset.lang)));
    }
    window.addEventListener('gn-lang-change', () => renderAll());
    initPlayer();
    renderAll();
    if ($songStatus) $songStatus.textContent = t('music.song_empty');
    fetch(RADIO_FILE, { cache: 'no-cache' })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(d => {
        data = d || {};
        stations = Array.isArray(data.stations) ? data.stations : [];
        // 按点击量排（中文/粤语优先？不，列表默认热度）
        renderAll();
      })
      .catch(e => { console.error('music data:', e); loadError = true; renderAll(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
