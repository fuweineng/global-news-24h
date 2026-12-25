// 政务公开 — 佛山五区 + 广州，中性便签式列表（体裁标签可筛选，无倾向/建议）
(function () {
  'use strict';

  const DATA_FILE = '/data/gov.json';
  const PAGE_SIZE = 30;
  const PROMO_GENRES = ['会议活动', '调研检查', '表彰荣誉'];
  const GENRE_ORDER = ['政策文件', '通知公告', '表彰荣誉', '会议活动', '调研检查', '业务动态'];
  const STORAGE_KEY = 'gov-hide-promo';

  const state = {
    all: [],
    updated: null,
    region: null,
    genre: null,
    category: null,
    tag: null,
    hidePromo: false,
    query: '',
    visible: PAGE_SIZE,
    loading: false
  };

  const $newsList = document.getElementById('news-list');
  const $loading = document.getElementById('loading');
  const $empty = document.getElementById('empty');
  const $loadMore = document.getElementById('load-more');
  const $main = document.getElementById('main-feed');
  const $fab = document.getElementById('fab');
  const $updateTime = document.getElementById('last-updated');
  const $regionBar = document.getElementById('region-bar');
  const $genreBar = document.getElementById('genre-bar');
  const $catBar = document.getElementById('category-bar');
  const $tagBar = document.getElementById('tag-bar');
  const $hidePromo = document.getElementById('hide-promo');
  const $query = document.getElementById('nh-query');

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function shortDate(published) {
    if (!published) return '日期未知';
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(published);
    if (!m) return published;
    const now = new Date();
    const sameYear = String(now.getFullYear()) === m[1];
    return sameYear ? `${Number(m[2])}月${Number(m[3])}日` : `${m[1]}-${m[2]}-${m[3]}`;
  }

  function catClass(category) {
    if (category === '政策公告') return 'tag-policy';
    return 'tag-gov';
  }

  const GENRE_CLASS = {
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
      const haystack = [
        article.title, article.summary, (article.tags || []).join(' '),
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

  function renderFeed() {
    const list = filtered();
    const visible = list.slice(0, state.visible);

    if (!visible.length) {
      $newsList.innerHTML = '';
      $empty.style.display = 'block';
      $empty.textContent = state.all.length ? '没有符合条件的条目' : '暂无数据';
      $loadMore.style.display = 'none';
      return;
    }
    $empty.style.display = 'none';

    $newsList.innerHTML = visible.map(a => {
      const tags = (a.tags || []).slice(0, 6)
        .map(t => `<span class="news-tag tag-default">${esc(t)}</span>`).join('');
      const summary = a.summary ? `<div class="nh-summary">${esc(a.summary)}</div>` : '';
      const genre = a.genre ? `<span class="news-tag ${GENRE_CLASS[a.genre] || 'tag-default'}" title="${esc((a.genre_hits || []).join('、'))}">${esc(a.genre)}</span>` : '';
      const region = a.region_name ? `<span class="news-tag tag-region">${esc(shortRegion(a.region_name))}</span>` : '';
      const atts = (a.attachments || []);
      const attBox = atts.length ? `
        <div class="nh-atts">
          <span class="nh-atts-label">📎 附件</span>
          ${atts.map(f => `<a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.name)}</a>`).join('')}
        </div>` : '';
      return `
        <div class="news-item">
          <div class="news-meta">
            ${region}
            <span class="news-tag ${catClass(a.category)}">${esc(a.category)}</span>
            ${genre}
            ${tags}
            <span class="news-time">${esc(shortDate(a.published))}</span>
          </div>
          <a class="news-title" href="${esc(a.link)}" target="_blank" rel="noopener">${esc(a.title)}</a>
          ${summary}
          ${attBox}
        </div>`;
    }).join('');

    $loadMore.style.display = state.visible < list.length ? 'block' : 'none';
  }

  window.loadMore = function () {
    state.visible += PAGE_SIZE;
    renderFeed();
  };

  function chip(label, active, onClick) {
    const btn = document.createElement('button');
    btn.className = 'cat-chip' + (active ? ' active' : '');
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  }

  function buildChips() {
    $regionBar.innerHTML = '';
    $genreBar.innerHTML = '';
    $catBar.innerHTML = '';
    $tagBar.innerHTML = '';
    state.visible = PAGE_SIZE;

    const regions = {};
    state.all.forEach(a => {
      const r = a.region_name || '其他';
      regions[r] = (regions[r] || 0) + 1;
    });

    $regionBar.appendChild(chip('全部地区', state.region === null, () => {
      state.region = null; buildChips(); renderFeed();
    }));
    Object.entries(regions).sort((a, b) => b[1] - a[1]).forEach(([region, count]) => {
      $regionBar.appendChild(chip(`${shortRegion(region)}(${count})`, state.region === region, () => {
        state.region = region; buildChips(); renderFeed();
      }));
    });

    const genres = {};
    state.all.forEach(a => {
      if (a.genre) genres[a.genre] = (genres[a.genre] || 0) + 1;
    });

    $genreBar.appendChild(chip('全部体裁', state.genre === null, () => {
      state.genre = null; buildChips(); renderFeed();
    }));
    const genreNames = Object.keys(genres).sort((a, b) => {
      const ia = GENRE_ORDER.indexOf(a), ib = GENRE_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
    genreNames.forEach(genre => {
      $genreBar.appendChild(chip(`${genre}(${genres[genre]})`, state.genre === genre, () => {
        state.genre = genre; buildChips(); renderFeed();
      }));
    });

    const categories = {};
    state.all.forEach(a => {
      categories[a.category] = (categories[a.category] || 0) + 1;
    });

    $catBar.appendChild(chip('全部栏目', state.category === null, () => {
      state.category = null; buildChips(); renderFeed();
    }));
    Object.entries(categories).sort((a, b) => b[1] - a[1]).slice(0, 12).forEach(([cat, count]) => {
      $catBar.appendChild(chip(`${cat}(${count})`, state.category === cat, () => {
        state.category = cat; buildChips(); renderFeed();
      }));
    });

    const tags = {};
    state.all.forEach(a => (a.tags || []).forEach(t => {
      tags[t] = (tags[t] || 0) + 1;
    }));

    $tagBar.appendChild(chip('全部标签', state.tag === null, () => {
      state.tag = null; buildChips(); renderFeed();
    }));
    Object.entries(tags).sort((a, b) => b[1] - a[1]).slice(0, 12).forEach(([tag, count]) => {
      $tagBar.appendChild(chip(`${tag}(${count})`, state.tag === tag, () => {
        state.tag = tag; buildChips(); renderFeed();
      }));
    });
  }

  function renderStats(data) {
    document.getElementById('stat-total').textContent = data.total || state.all.length;
    const latest = state.all[0];
    document.getElementById('stat-latest').textContent = latest ? shortDate(latest.published) : '--';
  }

  async function loadNews() {
    if (state.loading) return;
    state.loading = true;
    $loading.style.display = 'block';
    try {
      const resp = await fetch(DATA_FILE, { cache: 'no-cache' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      state.all = data.articles || [];
      state.updated = data.updated;

      if (data.updated && $updateTime) {
        const dt = new Date(data.updated);
        $updateTime.textContent = dt.toLocaleString('zh-CN', {
          month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
        }) + ' 更新';
      }

      renderStats(data);
      buildChips();
      renderFeed();
    } catch (e) {
      console.error('load nanhai:', e);
      $newsList.innerHTML = '<div class="empty">加载失败，请刷新页面</div>';
    } finally {
      state.loading = false;
      $loading.style.display = 'none';
    }
  }

  try {
    state.hidePromo = localStorage.getItem(STORAGE_KEY) === '1';
  } catch (e) { /* 隐私模式下忽略 */ }
  if ($hidePromo) {
    $hidePromo.checked = state.hidePromo;
    $hidePromo.addEventListener('change', () => {
      state.hidePromo = $hidePromo.checked;
      state.visible = PAGE_SIZE;
      try { localStorage.setItem(STORAGE_KEY, state.hidePromo ? '1' : '0'); } catch (e) {}
      renderFeed();
    });
  }

  let queryTimer = null;
  $query.addEventListener('input', () => {
    clearTimeout(queryTimer);
    queryTimer = setTimeout(() => {
      state.query = $query.value.trim().toLowerCase();
      state.visible = PAGE_SIZE;
      renderFeed();
    }, 150);
  });

  $main.addEventListener('scroll', () => {
    $fab.classList.toggle('show', $main.scrollTop > 200);
    if ($main.scrollTop + $main.clientHeight >= $main.scrollHeight - 150) {
      const list = filtered();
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

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', loadNews);
  } else {
    loadNews();
  }
})();
