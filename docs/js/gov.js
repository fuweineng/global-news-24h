// 政务公开 — 佛山五区 + 广州，中性便签式列表（体裁标签可筛选，无倾向/建议）
(function () {
  'use strict';

  var DATA_FILE = '/data/gov.json';
  var PAGE_SIZE = 30;
  var PROMO_GENRES = ['会议活动', '调研检查', '表彰荣誉'];
  var GENRE_ORDER = ['政策文件', '通知公告', '表彰荣誉', '会议活动', '调研检查', '业务动态'];
  var GENRE_KEYS = {
    '政策文件': 'policy',
    '通知公告': 'notice',
    '表彰荣誉': 'honor',
    '会议活动': 'meeting',
    '调研检查': 'inspection',
    '业务动态': 'business'
  };
  var STORAGE_KEY = 'gov-hide-promo';
  var I18N = window.GN_I18N;
  var lang = I18N ? I18N.currentLang() : 'zh';

  var state = {
    all: [],
    total: null,
    updated: null,
    region: null,
    genre: null,
    category: null,
    tag: null,
    hidePromo: false,
    query: '',
    visible: PAGE_SIZE,
    loading: false,
    error: false
  };

  var $newsList = document.getElementById('news-list');
  var $loading = document.getElementById('loading');
  var $empty = document.getElementById('empty');
  var $loadMore = document.getElementById('load-more');
  var $main = document.getElementById('main-feed');
  var $fab = document.getElementById('fab');
  var $updateTime = document.getElementById('last-updated');
  var $regionBar = document.getElementById('region-bar');
  var $genreBar = document.getElementById('genre-bar');
  var $catBar = document.getElementById('category-bar');
  var $tagBar = document.getElementById('tag-bar');
  var $hidePromo = document.getElementById('hide-promo');
  var $query = document.getElementById('nh-query');
  var $langSwitch = document.getElementById('lang-switch');

  function t(key, vars) {
    return I18N ? I18N.t(key, vars) : key;
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function genreLabel(genre) {
    var k = GENRE_KEYS[genre];
    return k ? t('gov.genre.' + k) : genre;
  }

  function shortDate(published) {
    if (!published) return t('gov.date_unknown');
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(published);
    if (!m) return published;
    var now = new Date();
    var sameYear = String(now.getFullYear()) === m[1];
    if (lang === 'en') {
      var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      if (!isNaN(d.getTime())) {
        try {
          return d.toLocaleDateString('en-US', sameYear
            ? { month: 'short', day: 'numeric' }
            : { year: 'numeric', month: 'short', day: 'numeric' });
        } catch (e) { /* fallthrough */ }
      }
    }
    return sameYear ? Number(m[2]) + '月' + Number(m[3]) + '日' : m[1] + '-' + m[2] + '-' + m[3];
  }

  function catClass(category) {
    if (category === '政策公告') return 'tag-policy';
    return 'tag-gov';
  }

  var GENRE_CLASS = {
    '政策文件': 'tag-policy',
    '通知公告': 'tag-gov',
    '会议活动': 'tag-meeting',
    '调研检查': 'tag-inspect',
    '表彰荣誉': 'tag-honor',
    '业务动态': 'tag-default'
  };

  function shortRegion(name) {
    return String(name || '').replace(/^佛山市/, '');
  }

  function matches(article) {
    if (state.region && article.region_name !== state.region) return false;
    if (state.genre && article.genre !== state.genre) return false;
    if (state.hidePromo && PROMO_GENRES.includes(article.genre)) return false;
    if (state.category && article.category !== state.category) return false;
    if (state.tag && !(article.tags || []).includes(state.tag)) return false;
    if (state.query) {
      var haystack = [
        article.title, article.summary, (article.tags || []).join(' '),
        article.deadline || '', article.doc_no || '', article.effective_date || '',
        article.category, article.genre || '', article.region_name || '',
        (article.sources || [article.source]).join(' ')
      ].join(' ').toLowerCase();
      if (!haystack.includes(state.query)) return false;
    }
    return true;
  }

  function filtered() {
    return state.all.filter(matches);
  }

  // ── Static texts ──────────────────────────────
  function applyStaticTexts() {
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(function (el) {
      el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
    });
    document.querySelectorAll('[data-i18n-title]').forEach(function (el) {
      el.setAttribute('title', t(el.getAttribute('data-i18n-title')));
    });
    if (document.title !== undefined) {
      document.title = t('gov.title') + ' — ' + t('gov.subtitle') + ' | ' + t('site.name');
    }
  }

  function updateLangButtons() {
    if (!$langSwitch) return;
    $langSwitch.querySelectorAll('.lang-btn').forEach(function (btn) {
      var active = btn.dataset.lang === lang;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function updateUpdated() {
    if (!$updateTime) return;
    if (!state.updated) {
      $updateTime.textContent = '--:--';
      return;
    }
    $updateTime.textContent = I18N ? I18N.formatUpdated(state.updated) : state.updated;
  }

  function renderFeed() {
    if (state.error) return;
    var list = filtered();
    var visible = list.slice(0, state.visible);

    if (!visible.length) {
      $newsList.innerHTML = '';
      $empty.style.display = 'block';
      $empty.textContent = state.all.length ? t('gov.no_match') : t('gov.empty');
      $loadMore.style.display = 'none';
      return;
    }
    $empty.style.display = 'none';

    $newsList.innerHTML = visible.map(function (a) {
      var tags = (a.tags || []).slice(0, 6)
        .map(function (tg) { return '<span class="news-tag tag-default">' + esc(tg) + '</span>'; }).join('');
      var extras = [];
      if (a.deadline) extras.push(t('search.deadline', { d: a.deadline }));
      if (a.effective_date) extras.push(t('gov.effective', { d: a.effective_date }));
      if (a.doc_no) extras.push(t('search.doc_no', { v: a.doc_no }));
      var extraBox = extras.length ? '<div class="gov-extra">' + extras.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') + '</div>' : '';
      var summary = a.summary ? '<div class="nh-summary">' + esc(a.summary) + '</div>' : '';
      var genre = a.genre ? '<span class="news-tag ' + (GENRE_CLASS[a.genre] || 'tag-default') + '" title="' + esc((a.genre_hits || []).join('、')) + '">' + esc(genreLabel(a.genre)) + '</span>' : '';
      var region = a.region_name ? '<span class="news-tag tag-region">' + esc(shortRegion(a.region_name)) + '</span>' : '';
      var atts = (a.attachments || []);
      var attBox = atts.length ? (
        '<div class="nh-atts">' +
          '<span class="nh-atts-label">📎 ' + esc(t('gov.attachments')) + '</span>' +
          atts.map(function (f) { return '<a href="' + esc(f.url) + '" target="_blank" rel="noopener">' + esc(f.name) + '</a>'; }).join('') +
        '</div>') : '';
      return (
        '<div class="news-item">' +
          '<div class="news-meta">' +
            region +
            '<span class="news-tag ' + catClass(a.category) + '">' + esc(a.category) + '</span>' +
            genre +
            tags +
            '<span class="news-time">' + esc(shortDate(a.published)) + '</span>' +
          '</div>' +
          '<a class="news-title" href="' + esc(a.link) + '" target="_blank" rel="noopener">' + esc(a.title) + '</a>' +
          summary +
          extraBox +
          attBox +
        '</div>');
    }).join('');

    $loadMore.style.display = state.visible < list.length ? 'block' : 'none';
  }

  window.loadMore = function () {
    state.visible += PAGE_SIZE;
    renderFeed();
  };

  function chip(label, active, onClick) {
    var btn = document.createElement('button');
    btn.className = 'cat-chip' + (active ? ' active' : '');
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  }

  function buildChips(keepVisible) {
    $regionBar.innerHTML = '';
    $genreBar.innerHTML = '';
    $catBar.innerHTML = '';
    $tagBar.innerHTML = '';
    if (!keepVisible) state.visible = PAGE_SIZE;

    var regions = {};
    state.all.forEach(function (a) {
      var r = a.region_name || t('gov.region_other');
      regions[r] = (regions[r] || 0) + 1;
    });

    $regionBar.appendChild(chip(t('gov.all_regions'), state.region === null, function () {
      state.region = null; buildChips(); renderFeed();
    }));
    Object.entries(regions).sort(function (a, b) { return b[1] - a[1]; }).forEach(function (entry) {
      var region = entry[0], count = entry[1];
      $regionBar.appendChild(chip(shortRegion(region) + '(' + count + ')', state.region === region, function () {
        state.region = region; buildChips(); renderFeed();
      }));
    });

    var genres = {};
    state.all.forEach(function (a) {
      if (a.genre) genres[a.genre] = (genres[a.genre] || 0) + 1;
    });

    $genreBar.appendChild(chip(t('gov.all_genres'), state.genre === null, function () {
      state.genre = null; buildChips(); renderFeed();
    }));
    var genreNames = Object.keys(genres).sort(function (a, b) {
      var ia = GENRE_ORDER.indexOf(a), ib = GENRE_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
    genreNames.forEach(function (genre) {
      $genreBar.appendChild(chip(genreLabel(genre) + '(' + genres[genre] + ')', state.genre === genre, function () {
        state.genre = genre; buildChips(); renderFeed();
      }));
    });

    var categories = {};
    state.all.forEach(function (a) {
      categories[a.category] = (categories[a.category] || 0) + 1;
    });

    $catBar.appendChild(chip(t('gov.all_categories'), state.category === null, function () {
      state.category = null; buildChips(); renderFeed();
    }));
    Object.entries(categories).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 12).forEach(function (entry) {
      var cat = entry[0], count = entry[1];
      $catBar.appendChild(chip(cat + '(' + count + ')', state.category === cat, function () {
        state.category = cat; buildChips(); renderFeed();
      }));
    });

    var tags = {};
    state.all.forEach(function (a) {
      (a.tags || []).forEach(function (tg) {
        tags[tg] = (tags[tg] || 0) + 1;
      });
    });

    $tagBar.appendChild(chip(t('gov.all_tags'), state.tag === null, function () {
      state.tag = null; buildChips(); renderFeed();
    }));
    Object.entries(tags).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 12).forEach(function (entry) {
      var tg = entry[0], count = entry[1];
      $tagBar.appendChild(chip(tg + '(' + count + ')', state.tag === tg, function () {
        state.tag = tg; buildChips(); renderFeed();
      }));
    });
  }

  function renderStats() {
    document.getElementById('stat-total').textContent =
      state.total != null ? state.total : state.all.length;
    var latest = state.all[0];
    document.getElementById('stat-latest').textContent = latest ? shortDate(latest.published) : '--';
  }

  async function loadNews() {
    if (state.loading) return;
    state.loading = true;
    state.error = false;
    $loading.style.display = 'block';
    $loading.textContent = t('ui.loading');
    try {
      var resp = await fetch(DATA_FILE, { cache: 'no-cache' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      var data = await resp.json();
      state.all = data.articles || [];
      state.total = data.total;
      state.updated = data.updated;

      updateUpdated();
      renderStats();
      buildChips(true);
      renderFeed();
    } catch (e) {
      console.error('load nanhai:', e);
      state.error = true;
      $newsList.innerHTML = '<div class="empty">' + esc(t('ui.load_failed')) + '</div>';
    } finally {
      state.loading = false;
      $loading.style.display = 'none';
    }
  }

  function rerenderAll() {
    applyStaticTexts();
    updateLangButtons();
    updateUpdated();
    if (state.error) {
      $newsList.innerHTML = '<div class="empty">' + esc(t('ui.load_failed')) + '</div>';
      return;
    }
    if (state.all.length) {
      renderStats();
      buildChips(true);
      renderFeed();
    } else {
      $empty.textContent = t('gov.empty');
    }
  }

  function updateLangButtonsInit() {
    updateLangButtons();
  }

  if ($langSwitch) {
    $langSwitch.querySelectorAll('.lang-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!I18N) return;
        lang = I18N.setLang(btn.dataset.lang);
      });
    });
  }

  window.addEventListener('gn-lang-change', function (e) {
    lang = (e && e.detail) || (I18N ? I18N.currentLang() : 'zh');
    rerenderAll();
  });

  try {
    state.hidePromo = localStorage.getItem(STORAGE_KEY) === '1';
  } catch (e) { /* 隐私模式下忽略 */ }
  if ($hidePromo) {
    $hidePromo.checked = state.hidePromo;
    $hidePromo.addEventListener('change', function () {
      state.hidePromo = $hidePromo.checked;
      state.visible = PAGE_SIZE;
      try { localStorage.setItem(STORAGE_KEY, state.hidePromo ? '1' : '0'); } catch (e) {}
      renderFeed();
    });
  }

  var queryTimer = null;
  $query.addEventListener('input', function () {
    clearTimeout(queryTimer);
    queryTimer = setTimeout(function () {
      state.query = $query.value.trim().toLowerCase();
      state.visible = PAGE_SIZE;
      renderFeed();
    }, 150);
  });

  $main.addEventListener('scroll', function () {
    $fab.classList.toggle('show', $main.scrollTop > 200);
    if ($main.scrollTop + $main.clientHeight >= $main.scrollHeight - 150) {
      var list = filtered();
      if (state.visible < list.length) {
        state.visible += PAGE_SIZE;
        renderFeed();
      }
    }
  }, { passive: true });

  window.scrollToTop = function () {
    $main.scrollTo({ top: 0, behavior: 'smooth' });
  };

  setInterval(loadNews, 600000);

  lang = I18N ? I18N.currentLang() : 'zh';
  applyStaticTexts();
  updateLangButtonsInit();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', loadNews);
  } else {
    loadNews();
  }
})();
