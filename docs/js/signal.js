/* 情报 — 读 docs/data/signal.json，中性便签式渲染（无分级、无建议、无框架） */
(function () {
  'use strict';

  var DATA_URL = 'data/signal.json';
  var CAT_LABEL = {
    macro: '宏观与政策', crypto: '加密货币', security: '安全漏洞',
    weather: '天气与预警', health: '疫情与公共卫生', tech: '科技'
  };
  var state = { data: null, section: 'all' };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function fmtAge(h) {
    if (h == null) return '';
    if (h < 1) return Math.max(1, Math.round(h * 60)) + ' 分钟前';
    if (h < 24) return Math.round(h) + ' 小时前';
    return Math.round(h / 24) + ' 天前';
  }

  function fmtTime(iso) {
    if (!iso) return '--:--';
    var d = new Date(iso);
    if (isNaN(d)) return '--:--';
    var p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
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
    top.appendChild(el('span', 'sg-badge', CAT_LABEL[item.category] || item.category || ''));
    if (item.cvss) top.appendChild(el('span', 'sg-badge', 'CVSS ' + item.cvss));
    if (item.in_the_wild) top.appendChild(el('span', 'sg-badge', '在野利用'));
    if (item.source_count > 1) top.appendChild(el('span', 'sg-badge', item.source_count + ' 家来源'));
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
    head.appendChild(el('span', 'sg-section-count', total + ' 条'));
    box.appendChild(head);
    if (!items.length) {
      box.appendChild(el('div', 'sg-empty', '这一栏暂时没有条目'));
    }
    items.forEach(function (i) { box.appendChild(card(i)); });
    return box;
  }

  function render() {
    var d = state.data;
    var main = document.getElementById('sg-main');
    main.innerHTML = '';
    if (!d) {
      main.appendChild(el('div', 'sg-empty', '数据没加载到，稍后刷新一次'));
      return;
    }
    var shown = 0;
    (d.sections || []).forEach(function (sec) {
      if (state.section !== 'all' && sec.key !== state.section) return;
      var items = sec.items || [];
      shown += items.length;
      main.appendChild(sectionBox(sec.name, sec.total != null ? sec.total : items.length, items));
    });
    if (!shown) main.appendChild(el('div', 'sg-empty', '暂无条目'));
  }

  function renderStats(d) {
    var box = document.getElementById('sg-stats');
    box.innerHTML = '';
    var total = 0;
    (d.sections || []).forEach(function (s) { total += (s.total || 0); });
    var b = el('div', 'sg-stat');
    b.appendChild(el('span', 'sg-stat-num', String(total)));
    b.appendChild(el('span', 'sg-stat-label', '条目'));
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
    make('all', '全部');
    (d.sections || []).forEach(function (s) { make(s.key, s.name || CAT_LABEL[s.key] || s.key); });
  }

  function renderSources(d) {
    var box = document.getElementById('sg-sources');
    box.innerHTML = '';
    var grid = el('div', 'sg-src-grid');
    (d.sources || []).forEach(function (s) {
      var chip = el('span', 'sg-src' + (s.ok ? '' : ' bad'),
        (s.name || s.id) + ' ' + (s.ok ? s.items : '无数据'));
      if (!s.ok && s.error) chip.title = s.error;
      grid.appendChild(chip);
    });
    box.appendChild(grid);
    var dis = document.getElementById('sg-disclaimer');
    if (dis) dis.textContent = d.disclaimer || '';
  }

  function load() {
    fetch(DATA_URL, { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) {
        state.data = d;
        document.getElementById('sg-loading') && document.getElementById('sg-loading').remove();
        renderStats(d);
        renderFilter(d);
        render();
        renderSources(d);
        var upd = document.getElementById('last-updated');
        if (upd) upd.textContent = fmtTime(d.generated_at) + ' 更新';
        var foot = document.getElementById('sg-footer');
        if (foot) {
          var st = d.stats || {};
          foot.textContent = '原始事实 ' + (st.facts_in || 0) + ' 条 · 合并 ' +
            (st.clusters || 0) + ' 个事件 · 展示 ' + (st.items || 0) + ' 条';
        }
      })
      .catch(function (e) {
        var main = document.getElementById('sg-main');
        main.innerHTML = '';
        main.appendChild(el('div', 'sg-empty', '加载失败：' + e.message));
      });
  }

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

  load();
})();
