/* 情报 — 读 docs/data/signal.json，中性便签式渲染（无分级、无建议、无框架） */
(function () {
  'use strict';

  var DATA_URL = 'data/signal.json';
  var CAT_LABEL = {
    macro: '宏观与政策', crypto: '加密货币', security: '安全漏洞',
    weather: '天气与预警', health: '疫情与公共卫生', tech: '科技'
  };
  var I18N = window.GN_I18N;
  var lang = I18N ? I18N.currentLang() : 'zh';
  var state = { data: null, section: 'all' };

  function t(key, vars) {
    return I18N ? I18N.t(key, vars) : key;
  }

  function catLabel(cat) {
    if (!cat) return '';
    var key = 'signal.cat.' + cat;
    var v = t(key);
    return v === key ? (CAT_LABEL[cat] || cat) : v;
  }

  function sectionLabel(sec) {
    if (!sec) return '';
    if (sec.key) {
      var key = 'signal.cat.' + sec.key;
      var v = t(key);
      if (v !== key) return v;
    }
    return sec.name || catLabel(sec.key) || '';
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function fmtTime(iso) {
    if (!iso) return '--:--';
    return I18N ? I18N.formatTime(iso) : '--:--';
  }

  function hostOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
  }

  function card(item) {
    var a = el('a', 'sg-card');
    a.href = item.url || '#';
    a.target = '_blank';
    a.rel = 'noopener noreferrer';

    var top = el('div', 'sg-card-top');
    top.appendChild(el('span', 'sg-badge', catLabel(item.category)));
    if (item.cvss) top.appendChild(el('span', 'sg-badge', 'CVSS ' + item.cvss));
    if (item.in_the_wild) top.appendChild(el('span', 'sg-badge', t('signal.in_the_wild')));
    if (item.source_count > 1) top.appendChild(el('span', 'sg-badge', t('signal.source_count', { n: item.source_count })));
    if (item.published_at) top.appendChild(el('span', null, fmtTime(item.published_at)));
    a.appendChild(top);

    a.appendChild(el('div', 'sg-card-title', item.title || ''));
    if (item.summary && item.summary !== item.title) {
      a.appendChild(el('div', 'sg-why', item.summary));
    }

    var foot = el('div', 'sg-card-foot');
    foot.appendChild(el('span', null, item.source_name || ''));
    var h = hostOf(item.url);
    if (h) foot.appendChild(el('span', null, h));
    a.appendChild(foot);
    return a;
  }

  function sectionBox(title, total, items) {
    var box = el('section', 'sg-section');
    var head = el('div', 'sg-section-head');
    head.appendChild(el('span', 'sg-section-title', title));
    head.appendChild(el('span', 'sg-section-count', t('ui.count', { n: total })));
    box.appendChild(head);
    if (!items.length) {
      box.appendChild(el('div', 'sg-empty', t('signal.section_empty')));
    }
    items.forEach(function (i) { box.appendChild(card(i)); });
    return box;
  }

  function render() {
    var d = state.data;
    var main = document.getElementById('sg-main');
    main.innerHTML = '';
    if (!d) {
      main.appendChild(el('div', 'sg-empty', t('signal.no_data')));
      return;
    }
    var shown = 0;
    (d.sections || []).forEach(function (sec) {
      if (state.section !== 'all' && sec.key !== state.section) return;
      var items = sec.items || [];
      shown += items.length;
      main.appendChild(sectionBox(sectionLabel(sec), sec.total != null ? sec.total : items.length, items));
    });
    if (!shown) main.appendChild(el('div', 'sg-empty', t('signal.empty')));
  }

  function renderStats(d) {
    var box = document.getElementById('sg-stats');
    box.innerHTML = '';
    var total = 0;
    (d.sections || []).forEach(function (s) { total += (s.total || 0); });
    var b = el('div', 'sg-stat');
    b.appendChild(el('span', 'sg-stat-num', String(total)));
    b.appendChild(el('span', 'sg-stat-label', t('signal.items_label')));
    box.appendChild(b);
  }

  function renderFilter(d) {
    var box = document.getElementById('sg-filter');
    box.innerHTML = '';
    var make = function (key, label) {
      var btn = el('button', 'cat-chip' + (key === state.section ? ' active' : ''), label);
      btn.type = 'button';
      btn.setAttribute('data-section', key);
      box.appendChild(btn);
    };
    make('all', t('ui.all'));
    (d.sections || []).forEach(function (s) { make(s.key, sectionLabel(s)); });
  }

  function renderSources(d) {
    var box = document.getElementById('sg-sources');
    box.innerHTML = '';
    var grid = el('div', 'sg-src-grid');
    (d.sources || []).forEach(function (s) {
      var chip = el('span', 'sg-src' + (s.ok ? '' : ' bad'),
        (s.name || s.id) + ' ' + (s.ok ? s.items : t('signal.no_data_short')));
      if (!s.ok && s.error) chip.title = s.error;
      grid.appendChild(chip);
    });
    box.appendChild(grid);
    var dis = document.getElementById('sg-disclaimer');
    if (dis) dis.textContent = d.disclaimer || '';
  }

  function renderChrome(d) {
    var upd = document.getElementById('last-updated');
    if (upd) {
      upd.textContent = d && d.generated_at
        ? (I18N ? I18N.formatUpdated(d.generated_at) : d.generated_at)
        : '--:--';
    }
    var foot = document.getElementById('sg-footer');
    if (foot) {
      var st = (d && d.stats) || {};
      foot.textContent = t('signal.footer', {
        facts: st.facts_in || 0,
        clusters: st.clusters || 0,
        items: st.items || 0
      });
    }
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
    if (document.title !== undefined) {
      document.title = t('signal.title') + ' — ' + t('site.subtitle') + ' | ' + t('site.name');
    }
  }

  function updateLangButtons() {
    var sw = document.getElementById('lang-switch');
    if (!sw) return;
    sw.querySelectorAll('.lang-btn').forEach(function (btn) {
      var active = btn.dataset.lang === lang;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function renderAll() {
    var d = state.data;
    if (!d) {
      render();
      return;
    }
    renderStats(d);
    renderFilter(d);
    render();
    renderSources(d);
    renderChrome(d);
  }

  function load() {
    fetch(DATA_URL, { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) {
        state.data = d;
        var loading = document.getElementById('sg-loading');
        if (loading) loading.remove();
        renderAll();
      })
      .catch(function (e) {
        var main = document.getElementById('sg-main');
        main.innerHTML = '';
        main.appendChild(el('div', 'sg-empty', t('signal.load_failed', { msg: e.message })));
      });
  }

  var sw = document.getElementById('lang-switch');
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
    if (state.data) {
      renderAll();
    } else {
      var loading = document.getElementById('sg-loading');
      if (loading) loading.textContent = t('ui.loading');
    }
  });

  document.getElementById('sg-filter').addEventListener('click', function (ev) {
    var btn = ev.target.closest('.cat-chip');
    if (!btn) return;
    Array.prototype.forEach.call(this.querySelectorAll('.cat-chip'), function (b) {
      b.classList.toggle('active', b === btn);
    });
    state.section = btn.getAttribute('data-section') || 'all';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  lang = I18N ? I18N.currentLang() : 'zh';
  applyStaticTexts();
  updateLangButtons();
  load();
})();
