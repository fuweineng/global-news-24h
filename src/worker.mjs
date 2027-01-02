// news.unknow.one Worker —— 静态站点 + 只读 MCP 端点（/mcp）
// MCP 层：Streamable HTTP（JSON-RPC 2.0，无状态，零依赖）。
// 人类界面：docs/ 下的静态页面；AI agent：POST https://news.unknow.one/mcp
// 数据全部来自静态资产 /data/*.json，只读、无鉴权、不含倾向或建议。

const SERVER_INFO = { name: 'news-unknow-one', version: '1.0.0' };
// 2026-07-28：无状态协议（无 initialize 握手，每请求 _meta 带协议版本，server/discover）。
const MODERN_PROTOCOL = '2026-07-28';
// 旧版握手（initialize）客户端仍兼容。
const LEGACY_PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const SUPPORTED_PROTOCOLS = [MODERN_PROTOCOL, ...LEGACY_PROTOCOLS];
const LATEST_PROTOCOL = LEGACY_PROTOCOLS[1]; // 旧版握手默认回显 2025-06-18

const DISCOVER_TTL_MS = 60 * 60 * 1000;
const LIST_TTL_MS = 5 * 60 * 1000;

const TOOL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, GET, OPTIONS',
  'access-control-allow-headers': 'Content-Type, Accept, Authorization, MCP-Protocol-Version, Mcp-Session-Id',
  'access-control-expose-headers': 'MCP-Protocol-Version, Mcp-Session-Id',
  'access-control-max-age': '86400',
};

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', ...CORS_HEADERS };

// ── 数据读取（带 30s 进程内缓存）────────────────────────
const dataCache = new Map();
const DATA_TTL_MS = 30 * 1000;

async function loadJson(env, origin, path) {
  const hit = dataCache.get(path);
  if (hit && Date.now() - hit.at < DATA_TTL_MS) return hit.value;

  const target = new URL(path, origin).toString();
  const res = await env.ASSETS.fetch(new Request(target, { headers: { accept: 'application/json' } }));
  if (!res.ok) throw new Error(`数据读取失败 ${path}: HTTP ${res.status}`);
  const value = await res.json();
  dataCache.set(path, { at: Date.now(), value });
  return value;
}

// ── 工具函数 ─────────────────────────────────────────────
const str = (v) => (v == null ? '' : String(v).trim());
const lower = (v) => str(v).toLowerCase();
const intIn = (v, def, min, max) => {
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
};

function dateInRange(value, since, until) {
  const day = str(value).slice(0, 10);
  if (since && (!day || day < str(since).slice(0, 10))) return false;
  if (until && (!day || day > str(until).slice(0, 10))) return false;
  return true;
}

function regionMatches(article, region) {
  const r = lower(region);
  if (!r) return true;
  const fields = [article.region_id, article.region_name, article.region_short, article.region];
  return fields.some((f) => {
    const v = lower(f);
    if (!v) return false;
    return v === r || v.includes(r) || r.includes(v);
  });
}

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

function compactGov(a) {
  const out = pick(a, [
    'id', 'title', 'link', 'published', 'region_id', 'region_name', 'category', 'section',
    'source', 'genre', 'genre_hits', 'tags', 'is_rent', 'summary', 'attachments',
    'doc_no', 'deadline', 'effective_date',
  ]);
  if (out.link) { out.url = out.link; delete out.link; }
  if (!out.genre_hits || !out.genre_hits.length) delete out.genre_hits;
  if (!out.attachments || !out.attachments.length) delete out.attachments;
  return out;
}

function compactNews(a) {
  return pick(a, [
    'id', 'title', 'zh_title', 'yue_title', 'summary', 'zh_summary', 'yue_summary', 'one_line', 'link', 'source',
    'published', 'time', 'category', 'original_lang',
  ]);
}

function compactSignalItem(item, section) {
  const out = pick(item, [
    'id', 'category', 'kind', 'title', 'summary', 'url', 'source_name', 'source_id',
    'published_at', 'cvss', 'in_the_wild', 'region', 'tags', 'sources', 'source_count', 'discussion',
  ]);
  if (section && !out.section) out.section = section;
  return out;
}

// ── 工具实现 ─────────────────────────────────────────────
async function toolSearchGov(args, env, origin) {
  const data = await loadJson(env, origin, '/data/gov.json');
  let items = Array.isArray(data.articles) ? data.articles : [];
  const q = lower(args.query);
  const tag = str(args.tag);
  const genre = str(args.genre);
  const category = str(args.category);

  if (args.region) items = items.filter((a) => regionMatches(a, args.region));
  if (genre) items = items.filter((a) => a.genre === genre);
  if (category) items = items.filter((a) => a.category === category);
  if (tag) items = items.filter((a) => (a.tags || []).includes(tag));
  if (q) {
    items = items.filter((a) => [
      a.title, a.summary, (a.tags || []).join(' '), a.genre, a.category, a.region_name,
      a.source, (a.sources || []).join(' '),
    ].join(' ').toLowerCase().includes(q));
  }
  items = items.filter((a) => dateInRange(a.published, args.since, args.until));

  const limit = intIn(args.limit, 20, 1, 100);
  const offset = intIn(args.offset, 0, 0, 1000000);
  const page = items.slice(offset, offset + limit);
  return {
    dataset: 'gov',
    updated: data.updated,
    total: items.length,
    offset,
    limit,
    returned: page.length,
    items: page.map(compactGov),
  };
}

async function toolGetGovArticle(args, env, origin) {
  const data = await loadJson(env, origin, '/data/gov.json');
  const items = Array.isArray(data.articles) ? data.articles : [];
  const id = str(args.id);
  const url = str(args.url);
  if (!id && !url) throw new Error('需要提供 id 或 url');
  const found = items.find((a) => (id && a.id === id) || (url && a.link === url));
  if (!found) throw new Error('未找到该条目');
  return compactGov(found);
}

async function toolListGovFilters(_args, env, origin) {
  const data = await loadJson(env, origin, '/data/gov.json');
  const items = Array.isArray(data.articles) ? data.articles : [];
  const count = (getter) => {
    const m = {};
    for (const a of items) {
      const k = getter(a);
      if (k) m[k] = (m[k] || 0) + 1;
    }
    return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ value, count }));
  };
  return {
    dataset: 'gov',
    updated: data.updated,
    total: items.length,
    regions: (data.regions || []).map((r) => ({
      id: r.id, name: r.name, short_name: r.short_name,
      count: items.filter((a) => a.region_id === r.id).length,
    })),
    genres: count((a) => a.genre),
    categories: count((a) => a.category),
    tag_counts: (() => {
      const m = {};
      for (const a of items) for (const t of a.tags || []) m[t] = (m[t] || 0) + 1;
      return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ value, count }));
    })(),
  };
}

async function toolSearchNews(args, env, origin) {
  const data = await loadJson(env, origin, '/data/news.json');
  let items = Array.isArray(data.articles) ? data.articles : [];
  const q = lower(args.query);
  const source = lower(args.source);
  if (source) items = items.filter((a) => lower(a.source).includes(source));
  if (args.category) items = items.filter((a) => lower(a.category) === lower(args.category));
  if (args.lang) items = items.filter((a) => lower(a.original_lang) === lower(args.lang));
  if (q) {
    items = items.filter((a) => [
      a.title, a.zh_title, a.summary, a.zh_summary, a.one_line, a.source, a.category,
    ].join(' ').toLowerCase().includes(q));
  }
  items = items.filter((a) => dateInRange(a.published || a.time, args.since, args.until));
  const limit = intIn(args.limit, 20, 1, 100);
  const offset = intIn(args.offset, 0, 0, 1000000);
  const page = items.slice(offset, offset + limit);
  return {
    dataset: 'news',
    updated: data.updated,
    total: items.length,
    offset,
    limit,
    returned: page.length,
    items: page.map(compactNews),
  };
}

async function toolSearchSignalFeed(args, env, origin) {
  const data = await loadJson(env, origin, '/data/signal.json');
  const sections = Array.isArray(data.sections) ? data.sections : [];
  const wantedCat = lower(args.category);
  const source = lower(args.source);
  const q = lower(args.query);
  let items = [];
  for (const section of sections) {
    if (wantedCat && lower(section.key) !== wantedCat && lower(section.name) !== wantedCat) continue;
    for (const item of section.items || []) items.push({ ...item, section: section.key });
  }
  if (source) items = items.filter((a) => lower(a.source_name).includes(source) || lower(a.source_id).includes(source));
  if (q) {
    items = items.filter((a) => [
      a.title, a.summary, (a.tags || []).join(' '), a.source_name, (a.sources || []).join(' '),
    ].join(' ').toLowerCase().includes(q));
  }
  items = items.filter((a) => dateInRange(a.published_at, args.since, args.until));
  items.sort((a, b) => str(b.published_at).localeCompare(str(a.published_at)));
  const limit = intIn(args.limit, 20, 1, 100);
  const offset = intIn(args.offset, 0, 0, 1000000);
  const page = items.slice(offset, offset + limit);
  return {
    dataset: 'signal',
    generated_at: data.generated_at,
    total: items.length,
    offset,
    limit,
    returned: page.length,
    items: page.map((a) => compactSignalItem(a, a.section)),
  };
}

async function toolListSignals(_args, env, origin) {
  const data = await loadJson(env, origin, '/data/signals.json');
  return pick(data, ['schema_version', 'generated_at', 'as_of', 'count', 'warnings', 'signals']);
}

async function toolGetBrief(_args, env, origin) {
  const data = await loadJson(env, origin, '/data/brief.json');
  return pick(data, ['schema_version', 'generated_at', 'as_of', 'window_h', 'count', 'warnings', 'items']);
}

async function toolGetFeed(args, env, origin) {
  const data = await loadJson(env, origin, '/data/feed.json');
  const weather = data.weather || {};
  let cities = Array.isArray(weather.cities) ? weather.cities : [];
  if (args.city) {
    const c = lower(args.city);
    cities = cities.filter((x) => lower(x.key) === c || lower(x.name).includes(c));
  }
  return {
    schema_version: data.schema_version,
    generated_at: data.generated_at,
    weather: { as_of: weather.as_of, source: weather.source, cities },
    news: data.news,
    health: data.health,
  };
}

async function toolListDatasets(_args, env, origin) {
  const [gov, news, signals, signal, brief, feed, topics, rank, daily, gz, gba, sources, mapData, searchIndex] = await Promise.all([
    loadJson(env, origin, '/data/gov.json'),
    loadJson(env, origin, '/data/news.json'),
    loadJson(env, origin, '/data/signals.json'),
    loadJson(env, origin, '/data/signal.json'),
    loadJson(env, origin, '/data/brief.json'),
    loadJson(env, origin, '/data/feed.json'),
    loadJson(env, origin, '/data/topics.json'),
    loadJson(env, origin, '/data/rank.json'),
    loadJson(env, origin, '/data/daily/index.json'),
    loadJson(env, origin, '/data/gz.json'),
    loadJson(env, origin, '/data/gba_news.json'),
    loadJson(env, origin, '/data/sources.json'),
    loadJson(env, origin, '/data/map.json'),
    loadJson(env, origin, '/data/search_index.json'),
  ]);
  return {
    site: 'https://news.unknow.one',
    disclaimer: '只读的事实类数据；不含建议、分级或行动指引；消费方自行筛选判断。',
    datasets: [
      { name: 'gov', path: '/data/gov.json', tool: 'search_gov', count: gov.total, updated: gov.updated, description: '政务公开（佛山五区 + 广州）' },
      { name: 'news', path: '/data/news.json', tool: 'search_news', count: news.total, updated: news.updated, description: '国际新闻' },
      { name: 'signals', path: '/data/signals.json', tool: 'list_signals', count: signals.count, updated: signals.generated_at, description: '规则 signals 层（中性 schema 2.0.0）' },
      { name: 'signal', path: '/data/signal.json', tool: 'search_signal_feed', count: signal.count, updated: signal.generated_at, description: '情报条目（宏观/加密/漏洞/天气/健康/科技）' },
      { name: 'brief', path: '/data/brief.json', tool: 'get_brief', count: brief.count, updated: brief.generated_at, description: '最新简报' },
      { name: 'feed', path: '/data/feed.json', tool: 'get_feed', count: (feed.news || {}).count || 0, updated: feed.generated_at, description: '天气 + 新闻' },
      { name: 'gba', path: '/data/gba_news.json', tool: 'search_all', count: gba.total || (gba.articles || []).length, updated: gba.updated, description: '粤港澳大湾区新闻（湾区发布）' },
      { name: 'topics', path: '/data/topics.json', tool: 'list_topics', count: topics.count || (topics.topics || []).length, updated: topics.generated_at, description: '多源事件话题聚合' },
      { name: 'rank', path: '/data/rank.json', tool: 'search_all', count: (rank.items || []).length, updated: rank.generated_at, description: '多源热度排行（报道源数 + 时间，无编辑评分）' },
      { name: 'daily', path: '/data/daily/index.json', tool: 'get_daily', count: (daily.dates || []).length, updated: daily.updated, description: '每日早报归档（按日期）' },
      { name: 'gz', path: '/data/gz.json', tool: 'get_gz', count: gz.count || (gz.items || []).length, updated: gz.generated_at, description: '广州24h：政务 + 湾区 + 国际 + 10 城天气' },
      { name: 'map', path: '/data/map.json', tool: 'get_map', count: (mapData.places || []).length, updated: mapData.generated_at, description: '资讯地图：按地点聚合的 news/gba/gov/topics 与经纬度' },
      { name: 'search_index', path: '/data/search_index.json', tool: 'search_all', count: searchIndex.count || 0, updated: searchIndex.generated_at, description: '站内统一搜索索引（news+gba+gov+topics）' },
      { name: 'sources', path: '/data/sources.json', tool: 'list_datasets', count: sources.total || 0, updated: sources.generated_at, description: 'RSS 来源与最近抓取状态（成功/失败原因）' },
    ],
  };
}


function compactGba(a) {
  const out = pick(a, [
    'id', 'title', 'zh_title', 'yue_title', 'summary', 'zh_summary', 'yue_summary',
    'url', 'source', 'published', 'category', 'city', 'region',
  ]);
  if (!out.url && a.link) out.url = a.link;
  return out;
}

function compactTopicSummary(t) {
  return pick(t, [
    'id', 'title', 'zh_title', 'yue_title', 'category', 'first_seen', 'last_seen',
    'article_count', 'source_count', 'sources',
  ]);
}

function searchAllMatches(item, q) {
  if (!q) return true;
  return [
    item.title, item.zh_title, item.yue_title, item.summary, item.zh_summary, item.yue_summary,
    item.source, item.category, item.region, item.city, (item.tags || []).join(' '),
    item.doc_no, item.deadline, item.effective_date,
  ].join(' ').toLowerCase().includes(q);
}

async function toolSearchAll(args, env, origin) {
  const kind = lower(args.kind) || 'all';
  const q = lower(args.query);
  const since = args.since;
  const until = args.until;
  const limit = intIn(args.limit, 20, 1, 100);
  const offset = intIn(args.offset, 0, 0, 1000000);
  const out = [];

  if (kind === 'all' || kind === 'news') {
    const d = await loadJson(env, origin, '/data/news.json');
    for (const a of d.articles || []) {
      out.push({ kind: 'news', ...compactNews(a) });
    }
  }
  if (kind === 'all' || kind === 'gba') {
    const d = await loadJson(env, origin, '/data/gba_news.json');
    for (const a of d.articles || []) out.push({ kind: 'gba', ...compactGba(a) });
  }
  if (kind === 'all' || kind === 'gov') {
    const d = await loadJson(env, origin, '/data/gov.json');
    for (const a of d.articles || []) out.push({ kind: 'gov', ...compactGov(a) });
  }
  if (kind === 'all' || kind === 'topic') {
    const d = await loadJson(env, origin, '/data/topics.json');
    for (const t of d.topics || []) {
      out.push({
        kind: 'topic', id: t.id, title: t.title, zh_title: t.zh_title, yue_title: t.yue_title,
        summary: t.summary || '', source: `${t.source_count || 0} sources`, url: `https://news.unknow.one/topic/${t.id}`,
        published: t.last_seen, category: t.category,
      });
    }
  }

  let items = out.filter((a) => dateInRange(a.published || a.time, since, until));
  if (q) items = items.filter((a) => searchAllMatches(a, q));
  items.sort((a, b) => str(b.published || b.time).localeCompare(str(a.published || a.time)));
  const page = items.slice(offset, offset + limit);
  return {
    dataset: 'all',
    kind,
    query: str(args.query),
    total: items.length,
    offset,
    limit,
    returned: page.length,
    items: page,
  };
}

async function toolGetDaily(args, env, origin) {
  const index = await loadJson(env, origin, '/data/daily/index.json');
  const dates = Array.isArray(index.dates) ? index.dates : [];
  let date = str(args.date);
  if (!date) date = dates[0] || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { error: 'date must be YYYY-MM-DD', available_dates: dates };
  }
  try {
    const day = await loadJson(env, origin, `/data/daily/${date}.json`);
    return { available_dates: dates, ...day };
  } catch (e) {
    return { error: `no daily brief for ${date}`, available_dates: dates };
  }
}

async function toolListTopics(args, env, origin) {
  const data = await loadJson(env, origin, '/data/topics.json');
  let topics = (Array.isArray(data.topics) ? data.topics : []).map(compactTopicSummary);
  const q = lower(args.query);
  if (q) {
    topics = topics.filter((t) => [t.title, t.zh_title, t.yue_title, t.category].join(' ').toLowerCase().includes(q));
  }
  const limit = intIn(args.limit, 30, 1, 100);
  const offset = intIn(args.offset, 0, 0, 1000000);
  const page = topics.slice(offset, offset + limit);
  return { dataset: 'topics', generated_at: data.generated_at, total: topics.length, offset, limit, items: page };
}

async function toolGetTopic(args, env, origin) {
  const id = str(args.id);
  if (!id) return { error: 'id is required' };
  const data = await loadJson(env, origin, '/data/topics.json');
  const t = (data.topics || []).find((x) => str(x.id) === id);
  if (!t) return { error: `topic not found: ${id}` };
  return {
    ...compactTopicSummary(t),
    summary: t.summary || '',
    url: `https://news.unknow.one/topic/${t.id}`,
    articles: (t.articles || []).map(compactNews),
  };
}

async function toolGetGz(args, env, origin) {
  const data = await loadJson(env, origin, '/data/gz.json');
  const kind = lower(args.kind);
  let items = Array.isArray(data.items) ? data.items : [];
  if (kind) items = items.filter((x) => lower(x.kind) === kind);
  items.sort((a, b) => str(b.published).localeCompare(str(a.published)));
  const limit = intIn(args.limit, 30, 1, 150);
  const offset = intIn(args.offset, 0, 0, 1000000);
  const page = items.slice(offset, offset + limit).map((a) => {
    const base = a.kind === 'gba' ? compactGba(a) : (a.kind === 'gov' ? compactGov(a) : compactNews(a));
    return { kind: a.kind, ...base };
  });
  return {
    dataset: 'gz',
    generated_at: data.generated_at,
    window_h: data.window_h,
    total: items.length,
    offset,
    limit,
    returned: page.length,
    weather: args.weather === false ? undefined : data.weather,
    items: page,
  };
}

async function toolGetMap(args, env, origin) {
  const data = await loadJson(env, origin, '/data/map.json');
  const kind = lower(args.kind);
  const place = lower(args.place);
  let places = Array.isArray(data.places) ? data.places : [];
  if (place) {
    places = places.filter((p) => lower(p.id).includes(place) || lower(p.name).includes(place));
  }
  places = places.map((p) => {
    const items = kind ? (p.items || []).filter((it) => lower(it.k) === kind) : (p.items || []);
    return { ...p, items, count: items.length };
  }).filter((p) => p.count > 0);
  const limit = intIn(args.limit, 10, 1, 50);
  const offset = intIn(args.offset, 0, 0, 1000000);
  const page = places.slice(offset, offset + limit).map((p) => ({ ...p, items: p.items.slice(0, 20) }));
  return {
    dataset: 'map',
    generated_at: data.generated_at,
    total_items: data.total_items,
    located_items: data.located_items,
    unlocated_items: data.unlocated_items,
    note: data.note,
    total_places: places.length,
    offset,
    limit,
    returned: page.length,
    places: page,
  };
}

// ── 人类一手信息源：局域网传感器分享（D1）───────────────
// 隐私设计：
//  - 坐标只存网格中心（grid_deg 下限 0.01° ≈ 1.1 km），原始坐标不落库；
//  - 站点 id / token 随机生成，与设备 MAC、主机名、IP 无关联；
//  - 时间戳按 5 分钟取整；
//  - 只存白名单数值字段，不存原始载荷、不记录 IP；
//  - 站点 owner 可用 token 随时删除自己的站点和全部观测。
const STATION_GRID_MIN = 0.01;
const STATION_GRID_DEFAULT = 0.01;
const STATION_GRID_MAX = 1.0;
const STATION_SENSORS = ['temperature', 'humidity', 'pressure', 'wind', 'wind_direction', 'rain', 'pm25', 'co2'];
const OBS_RANGES = {
  temp_c: [-60, 70],
  humidity_pct: [0, 100],
  pressure_hpa: [500, 1100],
  wind_ms: [0, 120],
  wind_dir_deg: [0, 360],
  rain_mm: [0, 2000],
  pm25: [0, 2000],
  co2: [0, 10000],
};
const TS_STEP_MS = 5 * 60 * 1000;
const OBS_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const STATION_ONLINE_MS = 45 * 60 * 1000;

function jsonResponse(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

function randomHex(bytes) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

function clampGrid(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return STATION_GRID_DEFAULT;
  return Math.min(STATION_GRID_MAX, Math.max(STATION_GRID_MIN, Math.round(n * 100) / 100));
}

function snapCoord(value, grid) {
  return Math.round(value / grid) * grid;
}

function sanitizeStationName(v) {
  return str(v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').slice(0, 40);
}

function normalizeSensors(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map((s) => lower(s)))].filter((s) => STATION_SENSORS.includes(s));
}

function roundTs(value, nowMs) {
  let ms = null;
  if (typeof value === 'number') {
    ms = value > 1e12 ? value : value * 1000;
  } else if (typeof value === 'string' && value.trim()) {
    const asNum = Number(value);
    ms = Number.isFinite(asNum) ? (asNum > 1e12 ? asNum : asNum * 1000) : Date.parse(value);
  }
  if (!Number.isFinite(ms)) return null;
  if (ms > nowMs + 10 * 60 * 1000) return null;
  if (ms < nowMs - OBS_RETENTION_MS) return null;
  return new Date(Math.floor(ms / TS_STEP_MS) * TS_STEP_MS).toISOString();
}

function sanitizeObservation(raw, nowMs) {
  if (!raw || typeof raw !== 'object') return { error: '条目不是对象' };
  const ts = roundTs(raw.ts !== undefined ? raw.ts : raw.time, nowMs);
  if (!ts) return { error: 'ts 无效、超出 7 天或超前 10 分钟' };
  const fields = {};
  let metricCount = 0;
  for (const [key, [lo, hi]] of Object.entries(OBS_RANGES)) {
    const v = raw[key];
    if (v === undefined || v === null || v === '') continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < lo || n > hi) continue;
    fields[key] = Math.round(n * 100) / 100;
    metricCount += 1;
  }
  if (!metricCount) return { error: '没有有效的数值字段' };
  return { ts, fields, payload: { ts, ...fields } };
}

async function stationFromRequest(request, env) {
  const auth = str(request.headers.get('authorization'));
  const m = auth.match(/^Bearer\s+([0-9a-f]{16,128})$/i);
  if (!m) return null;
  const hash = await sha256Hex(m[1].toLowerCase());
  const row = await env.DB.prepare(
    'SELECT id, name, lat_fuzzed, lon_fuzzed, cell_id, grid_deg, sensors, created_at, last_seen_at FROM stations WHERE token_hash = ?',
  ).bind(hash).first();
  return row || null;
}

async function handleStationRegister(request, env) {
  let body;
  try {
    body = await request.json();
  } catch (err) {
    return jsonResponse({ error: 'invalid json' }, 400);
  }
  const lat = Number(body.lat);
  const lon = Number(body.lon);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    return jsonResponse({ error: 'lat/lon 无效（需要 WGS84 十进制度）' }, 400);
  }
  const grid = clampGrid(body.grid_deg);
  const latFuzzed = snapCoord(lat, grid);
  const lonFuzzed = snapCoord(lon, grid);
  const cellId = `${latFuzzed.toFixed(4)},${lonFuzzed.toFixed(4)}`;
  const name = sanitizeStationName(body.name) || '未命名站点';
  const sensors = normalizeSensors(body.sensors);
  const id = randomHex(6);
  const token = randomHex(24);
  const tokenHash = await sha256Hex(token);
  const now = new Date().toISOString();

  await env.DB.prepare(
    'INSERT INTO stations (id, name, token_hash, lat_fuzzed, lon_fuzzed, cell_id, grid_deg, sensors, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(id, name, tokenHash, latFuzzed, lonFuzzed, cellId, grid, JSON.stringify(sensors), now).run();

  return jsonResponse({
    station_id: id,
    token,
    name,
    lat: latFuzzed,
    lon: lonFuzzed,
    cell_id: cellId,
    grid_deg: grid,
    sensors,
    created_at: now,
    note: '坐标已按网格取整并只保存网格中心；token 只返回这一次，请保存在本地；删除站点用 DELETE /api/stations/self 携带该 token。',
  }, 201);
}

async function handleObservationSubmit(request, env, station) {
  let body;
  try {
    body = await request.json();
  } catch (err) {
    return jsonResponse({ error: 'invalid json' }, 400);
  }
  const rawList = Array.isArray(body) ? body : Array.isArray(body && body.observations) ? body.observations : [body];
  if (!rawList.length) return jsonResponse({ error: '没有观测数据' }, 400);
  if (rawList.length > 200) return jsonResponse({ error: '单次最多 200 条观测' }, 413);

  const nowMs = Date.now();
  const stmts = [];
  const accepted = [];
  const rejected = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const got = sanitizeObservation(rawList[i], nowMs);
    if (got.error) {
      rejected.push({ index: i, reason: got.error });
      continue;
    }
    const f = got.fields;
    stmts.push(env.DB.prepare(
      'INSERT OR REPLACE INTO observations (station_id, ts, temp_c, humidity_pct, pressure_hpa, wind_ms, wind_dir_deg, rain_mm, pm25, co2, payload, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).bind(
      station.id, got.ts, f.temp_c ?? null, f.humidity_pct ?? null, f.pressure_hpa ?? null,
      f.wind_ms ?? null, f.wind_dir_deg ?? null, f.rain_mm ?? null, f.pm25 ?? null, f.co2 ?? null,
      JSON.stringify(got.payload), new Date(nowMs).toISOString(),
    ));
    accepted.push(got.ts);
  }

  if (stmts.length) {
    stmts.push(env.DB.prepare('UPDATE stations SET last_seen_at = ? WHERE id = ?').bind(new Date(nowMs).toISOString(), station.id));
    stmts.push(env.DB.prepare('DELETE FROM observations WHERE ts < ?').bind(new Date(nowMs - OBS_RETENTION_MS).toISOString()));
    await env.DB.batch(stmts);
  }

  return jsonResponse({
    station_id: station.id,
    accepted: accepted.length,
    rejected: rejected.length,
    rejected_items: rejected.slice(0, 20),
    note: '时间戳按 5 分钟取整；只保存白名单数值字段。',
  }, 200);
}

async function loadStationsWithLatest(env, { withLatest = true } = {}) {
  const result = await env.DB.prepare(
    'SELECT id, name, lat_fuzzed, lon_fuzzed, cell_id, grid_deg, sensors, created_at, last_seen_at FROM stations ORDER BY created_at DESC',
  ).all();
  const rows = (result && result.results) || [];
  let latestByStation = new Map();
  if (withLatest && rows.length) {
    const latest = await env.DB.prepare(
      'SELECT station_id, ts, payload FROM (SELECT station_id, ts, payload, ROW_NUMBER() OVER (PARTITION BY station_id ORDER BY ts DESC) AS rn FROM observations) WHERE rn = 1',
    ).all();
    for (const r of (latest && latest.results) || []) {
      let payload = {};
      try { payload = JSON.parse(r.payload); } catch (err) { payload = {}; }
      latestByStation.set(r.station_id, { ts: r.ts, payload });
    }
  }
  const nowMs = Date.now();
  return rows.map((r) => {
    let sensors = [];
    try { sensors = JSON.parse(r.sensors || '[]'); } catch (err) { sensors = []; }
    const lastSeen = r.last_seen_at ? Date.parse(r.last_seen_at) : null;
    const lat = r.lat_fuzzed;
    const lon = r.lon_fuzzed;
    const base = {
      id: r.id,
      name: r.name,
      lat,
      lon,
      cell_id: r.cell_id,
      grid_deg: r.grid_deg,
      sensors,
      created_at: r.created_at,
      last_seen_at: r.last_seen_at || null,
      online: lastSeen !== null && nowMs - lastSeen <= STATION_ONLINE_MS,
    };
    if (!withLatest) return base;
    const latest = latestByStation.get(r.id) || null;
    return {
      ...base,
      updated_at: latest ? latest.ts : null,
      observation: latest ? latest.payload : null,
    };
  });
}

async function loadWeatherMap(env, { onlineOnly = false } = {}) {
  const list = await loadStationsWithLatest(env, { withLatest: true });
  const stations = list.filter((s) => (onlineOnly ? s.online : true));
  return {
    generated_at: new Date().toISOString(),
    privacy: '坐标为网格中心（默认 0.01° ≈ 1.1 km，越粗略）；不保存原始坐标、IP 或设备标识。',
    count: stations.length,
    stations,
  };
}

const SENSOR_GUIDE = `# 接入 news.unknow.one 作为信息源（人类一手气象数据）

本站接受「人类一手信息源」：任何人在本地/局域网部署一个采集器，把温度、湿度、气压、风速、风向、降雨等观测分享出来，
位置在**上传前**和**服务端**各模糊一次（只保存网格中心），用于公开的气温/风速地图。

## 隐私保证

- 坐标只保存网格中心：grid_deg 默认 0.01°（约 1.1 km），下限也是 0.01°，可更粗（最多 1.0°）。
- 站点 id 与 token 随机生成，与 MAC、主机名、IP 无关；服务端不记录 IP。
- 时间戳按 5 分钟取整；只保存白名单数值字段，不保存原始载荷。
- 站点所有者可凭 token 随时删除自己的站点和全部观测（DELETE /api/stations/self）。
- 全部只读公开，无需账号。

## 1. 注册站点（返回 token 仅此一次）

POST https://news.unknow.one/api/stations/register
Content-Type: application/json

{"name":"我家阳台","lat":23.0215,"lon":113.1214,"grid_deg":0.01,"sensors":["temperature","humidity","wind"]}

响应：{"station_id":"a1b2c3d4e5f6","token":"<48位hex>","lat":23.02,"lon":113.12,"cell_id":"23.0200,113.1200","grid_deg":0.01,...}

## 2. 上传观测

POST https://news.unknow.one/api/stations/observations
Authorization: Bearer <token>
Content-Type: application/json

{"observations":[{"ts":"2026-12-25T11:30:00Z","temp_c":21.4,"humidity_pct":58,"pressure_hpa":1012.3,"wind_ms":2.1,"wind_dir_deg":135,"rain_mm":0}]}

允许字段与范围：temp_c [-60,70]、humidity_pct [0,100]、pressure_hpa [500,1100]、wind_ms [0,120]、
wind_dir_deg [0,360]、rain_mm [0,2000]、pm25 [0,2000]、co2 [0,10000]。单次最多 200 条，时间戳向前最多 10 分钟、保留 7 天。

## 3. 读取

- GET https://news.unknow.one/api/weather-map —— 所有站点最新观测 + 网格坐标
- GET https://news.unknow.one/api/stations —— 站点目录（不含观测）
- MCP 工具：list_weather_stations、get_weather_map（端点 https://news.unknow.one/mcp）

## 4. 删除自己的站点

DELETE https://news.unknow.one/api/stations/self  （Authorization: Bearer <token>）

## 5. 采集器

仓库 sensor/collector.py（Python 标准库，无第三方依赖）：
python3 sensor/collector.py --config sensor/collector.example.json --once
或查看 https://github.com/fuweineng/global-news-24h/tree/main/sensor 。
`;

async function handleStationApi(request, env, url) {
  const p = url.pathname;
  const method = request.method;
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });

  if (p === '/api/stations/register' && method === 'POST') {
    return handleStationRegister(request, env);
  }
  if (p === '/api/stations/observations' && method === 'POST') {
    const station = await stationFromRequest(request, env);
    if (!station) return jsonResponse({ error: '需要有效的 Bearer token' }, 401);
    return handleObservationSubmit(request, env, station);
  }
  if (p === '/api/stations/self' && method === 'DELETE') {
    const station = await stationFromRequest(request, env);
    if (!station) return jsonResponse({ error: '需要有效的 Bearer token' }, 401);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM observations WHERE station_id = ?').bind(station.id),
      env.DB.prepare('DELETE FROM stations WHERE id = ?').bind(station.id),
    ]);
    return jsonResponse({ deleted: station.id });
  }
  if (p === '/api/stations' && method === 'GET') {
    const stations = await loadStationsWithLatest(env, { withLatest: false });
    return jsonResponse({ generated_at: new Date().toISOString(), count: stations.length, stations }, 200, { 'cache-control': 'public, max-age=60' });
  }
  if (p === '/api/weather-map' && method === 'GET') {
    const onlineOnly = ['1', 'true', 'yes'].includes(lower(url.searchParams.get('online')));
    const data = await loadWeatherMap(env, { onlineOnly });
    return jsonResponse(data, 200, { 'cache-control': 'public, max-age=60' });
  }
  if (p === '/api/sensor-guide' && method === 'GET') {
    return new Response(SENSOR_GUIDE, {
      status: 200,
      headers: { 'content-type': 'text/markdown; charset=utf-8', ...CORS_HEADERS, 'cache-control': 'public, max-age=300' },
    });
  }
  return jsonResponse({ error: 'not found' }, 404);
}

async function toolListWeatherStations(_args, env) {
  const stations = await loadStationsWithLatest(env, { withLatest: false });
  return {
    generated_at: new Date().toISOString(),
    privacy: '坐标为网格中心（默认 0.01° ≈ 1.1 km），不含账号、IP 或设备标识。',
    count: stations.length,
    stations,
  };
}

async function toolGetWeatherMap(args, env) {
  return loadWeatherMap(env, { onlineOnly: Boolean(args && args.online_only) });
}

// ── MCP 工具声明 ──────────────────────────────────────────
const TOOLS = [
  {
    name: 'list_datasets',
    description: '列出本站所有只读数据集（gov/news/gba/topics/rank/daily/gz/brief/feed/signals/signal/sources）、条数、更新时间与对应工具。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    handler: toolListDatasets,
  },
  {
    name: 'list_gov_filters',
    description: '返回政务公开数据可用的筛选项及计数：地区、体裁（政策文件/通知公告/表彰荣誉/会议活动/调研检查/业务动态）、栏目、标签。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    handler: toolListGovFilters,
  },
  {
    name: 'search_gov',
    description: '检索政务公开条目（佛山五区 + 广州）。可按地区、体裁、栏目、标签、关键词、日期范围筛选；返回标题、摘要、体裁、原文链接。默认按发布时间倒序。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '关键词，匹配标题/摘要/标签/来源' },
        region: { type: 'string', description: '地区：nanhai/shunde/chancheng/sanshui/gaoming/guangzhou 或 南海/顺德/禅城/三水/高明/广州' },
        genre: { type: 'string', description: '体裁：政策文件/通知公告/表彰荣誉/会议活动/调研检查/业务动态' },
        category: { type: 'string', description: '栏目名，如 通知公告、工作动态、广州要闻' },
        tag: { type: 'string', description: '标签，如 租金、公租房、教育、医疗' },
        since: { type: 'string', description: '起始日期 YYYY-MM-DD（含）' },
        until: { type: 'string', description: '结束日期 YYYY-MM-DD（含）' },
        limit: { type: 'integer', description: '返回条数，1-100，默认 20', minimum: 1, maximum: 100 },
        offset: { type: 'integer', description: '偏移量，默认 0', minimum: 0 },
      },
      additionalProperties: false,
    },
    handler: toolSearchGov,
  },
  {
    name: 'get_gov_article',
    description: '按 id 或原文 url 获取一条政务公开条目的完整记录（含摘要、标签、体裁命中词、附件）。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '条目 id' },
        url: { type: 'string', description: '原文链接（与 link 完全一致）' },
      },
      additionalProperties: false,
    },
    handler: toolGetGovArticle,
  },
  {
    name: 'search_news',
    description: '检索国际新闻条目（news.json）。可按关键词、来源、分类、原始语言、日期范围筛选。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '关键词（匹配英文/中文标题与摘要）' },
        source: { type: 'string', description: '来源名称，包含匹配' },
        category: { type: 'string', description: '分类' },
        lang: { type: 'string', description: '原始语言，如 en / zh' },
        since: { type: 'string', description: '起始日期 YYYY-MM-DD' },
        until: { type: 'string', description: '结束日期 YYYY-MM-DD' },
        limit: { type: 'integer', description: '返回条数，1-100，默认 20', minimum: 1, maximum: 100 },
        offset: { type: 'integer', description: '偏移量，默认 0', minimum: 0 },
      },
      additionalProperties: false,
    },
    handler: toolSearchNews,
  },
  {
    name: 'search_signal_feed',
    description: '检索情报条目（signal.json）：宏观/加密/漏洞/天气/健康/科技。可按分类、关键词、来源、日期筛选；返回原文链接。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '关键词，匹配标题/摘要/标签/来源' },
        category: { type: 'string', description: '分类 key 或名称：macro/crypto/security/weather/health/tech' },
        source: { type: 'string', description: '来源名或来源 id（包含匹配）' },
        since: { type: 'string', description: '起始日期 YYYY-MM-DD' },
        until: { type: 'string', description: '结束日期 YYYY-MM-DD' },
        limit: { type: 'integer', description: '返回条数，1-100，默认 20', minimum: 1, maximum: 100 },
        offset: { type: 'integer', description: '偏移量，默认 0', minimum: 0 },
      },
      additionalProperties: false,
    },
    handler: toolSearchSignalFeed,
  },
  {
    name: 'list_signals',
    description: '返回 signals 层全部信号（中性 schema 2.0.0，只含事实、证据、时间与范围）。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    handler: toolListSignals,
  },
  {
    name: 'get_brief',
    description: '返回最新简报条目（brief.json，按发布时间倒序去重，无编辑评分）。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    handler: toolGetBrief,
  },
  {
    name: 'get_feed',
    description: '返回天气与新闻 feed（feed.json）。可用 city 过滤城市（key 或中文名）。',
    inputSchema: {
      type: 'object',
      properties: { city: { type: 'string', description: '城市 key 或名称，如 gz / 广州' } },
      additionalProperties: false,
    },
    handler: toolGetFeed,
  },
  {
    name: 'search_all',
    description: '跨数据集统一搜索：国际新闻 news + 湾区 gba + 政务 gov + 话题 topics。可按 kind 限定，关键词匹配标题/摘要/来源/地区/标签/文号，返回统一字段（kind、title、zh_title、yue_title、source、url、published 等）。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '关键词（多语言，匹配标题/摘要/来源/地区/标签）' },
        kind: { type: 'string', description: 'all / news / gba / gov / topic，默认 all' },
        since: { type: 'string', description: '起始日期 YYYY-MM-DD（含）' },
        until: { type: 'string', description: '结束日期 YYYY-MM-DD（含）' },
        limit: { type: 'integer', description: '返回条数，1-100，默认 20', minimum: 1, maximum: 100 },
        offset: { type: 'integer', description: '偏移量，默认 0', minimum: 0 },
      },
      additionalProperties: false,
    },
    handler: toolSearchAll,
  },
  {
    name: 'get_daily',
    description: '返回某日早报（daily brief）。不传 date 返回最新一期；可用 available_dates 查看归档日期。',
    inputSchema: {
      type: 'object',
      properties: { date: { type: 'string', description: '日期 YYYY-MM-DD（可选）' } },
      additionalProperties: false,
    },
    handler: toolGetDaily,
  },
  {
    name: 'list_topics',
    description: '列出多源事件话题（topics.json）：标题、分类、来源数、文章数、首末时间。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '关键词（可选）' },
        limit: { type: 'integer', description: '返回条数，1-100，默认 30', minimum: 1, maximum: 100 },
        offset: { type: 'integer', description: '偏移量，默认 0', minimum: 0 },
      },
      additionalProperties: false,
    },
    handler: toolListTopics,
  },
  {
    name: 'get_topic',
    description: '按 id 获取一个话题的完整信息与相关文章时间线（含各语言标题、来源、链接）。',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: '话题 id，如 t-0c4aced4' } },
      required: ['id'],
      additionalProperties: false,
    },
    handler: toolGetTopic,
  },
  {
    name: 'get_gz',
    description: '返回「广州24h」本地时间线：政务 + 湾区 + 筛选后的国际新闻 + 10 城天气。可按 kind（gov/gba/news）筛选。',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', description: 'gov / gba / news（可选）' },
        limit: { type: 'integer', description: '返回条数，1-150，默认 30', minimum: 1, maximum: 150 },
        offset: { type: 'integer', description: '偏移量，默认 0', minimum: 0 },
        weather: { type: 'boolean', description: '是否包含 10 城天气，默认 true' },
      },
      additionalProperties: false,
    },
    handler: toolGetGz,
  },
  {
    name: 'get_map',
    description: '返回资讯地图数据：按地点聚合的新闻/湾区/政务/话题条目及经纬度（地点由规则匹配，可能不完整）。可按 kind 和 place 过滤。',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', description: 'news / gba / gov / topic（可选）' },
        place: { type: 'string', description: '地点 id 或中文名（包含匹配），如 nanhai / 南海' },
        limit: { type: 'integer', description: '返回地点数，1-50，默认 10', minimum: 1, maximum: 50 },
        offset: { type: 'integer', description: '偏移量，默认 0', minimum: 0 },
      },
      additionalProperties: false,
    },
    handler: toolGetMap,
  },
  {
    name: 'list_weather_stations',
    description: '列出已分享的众包气象站（人类一手信息源）：id、名称、已模糊的网格坐标（默认 0.01° ≈ 1.1 km）、传感器类型、在线状态、最近上报时间。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    handler: toolListWeatherStations,
  },
  {
    name: 'get_weather_map',
    description: '返回众包气温/风速地图数据：每个气象站的最新观测（temp_c、humidity_pct、pressure_hpa、wind_ms、wind_dir_deg、rain_mm、pm25、co2）与网格坐标。坐标为网格中心，不含原始位置。',
    inputSchema: {
      type: 'object',
      properties: {
        online_only: { type: 'boolean', description: '仅返回最近 45 分钟内有上报的站点，默认 false' },
      },
      additionalProperties: false,
    },
    handler: toolGetWeatherMap,
  },
];

const TOOL_MAP = new Map(TOOLS.map((t) => [t.name, t]));
const TOOL_TITLES = {
  list_datasets: '数据集列表',
  list_gov_filters: '政务筛选项',
  search_gov: '搜索政务公开',
  get_gov_article: '政务条目详情',
  search_news: '搜索新闻',
  search_signal_feed: '搜索情报条目',
  list_signals: 'signals 层',
  get_brief: '最新简报',
  get_feed: '天气与新闻 feed',
  search_all: '跨数据集统一搜索',
  get_daily: '每日早报',
  list_topics: '话题列表',
  get_topic: '话题详情',
  get_gz: '广州24h时间线',
  get_map: '资讯地图',
  list_weather_stations: '众包气象站目录',
  get_weather_map: '众包气温风速地图',
};
// 全部工具只读、幂等、不访问外网。
const PUBLIC_TOOLS = TOOLS.map(({ name, description, inputSchema }) => ({
  name,
  title: TOOL_TITLES[name] || name,
  description,
  inputSchema,
  annotations: TOOL_ANNOTATIONS,
}));

// ── JSON-RPC / MCP 处理 ───────────────────────────────────
function rpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function rpcError(id, code, message, data) {
  const error = { code, message };
  if (data !== undefined) error.data = data;
  return { jsonrpc: '2.0', id: id === undefined ? null : id, error };
}

function negotiateProtocol(requested) {
  const v = str(requested);
  return LEGACY_PROTOCOLS.includes(v) ? v : LATEST_PROTOCOL;
}

// 2026-07-28：给结果加上 resultType 与 serverInfo。
function withServerMeta(result) {
  return {
    resultType: 'complete',
    ...result,
    _meta: { 'io.modelcontextprotocol/serverInfo': SERVER_INFO },
  };
}

function decodeHeaderValue(value) {
  const v = str(value);
  const m = /^=\?base64\?(.*)\?=$/.exec(v);
  if (!m) return v;
  try {
    const bin = atob(m[1]);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch (err) {
    return v;
  }
}

const isNotification = (msg) => msg.id === undefined || msg.id === null;

// 现代模式判定：server/discover、请求 _meta 带协议版本、或 MCP-Protocol-Version 头 >= 2026-07-28。
// 旧版 2025-06-18 客户端也会带 MCP-Protocol-Version 头，不能据此判定为现代模式。
function detectModern(msg, headers) {
  if (msg.method === 'server/discover') return true;
  const meta = msg.params && msg.params._meta;
  if (meta && str(meta['io.modelcontextprotocol/protocolVersion'])) return true;
  const headerVersion = str(headers.get('mcp-protocol-version'));
  if (headerVersion && headerVersion >= MODERN_PROTOCOL) return true;
  return false;
}

function discoverResult() {
  return {
    supportedVersions: SUPPORTED_PROTOCOLS,
    capabilities: { tools: {} },
    instructions:
      '只读的新闻、政务与人类一手气象站信息源（news.unknow.one）。数据按来源原文整理，不含建议、倾向、分级或行动指引；请自行筛选判断。用 list_datasets 查看数据集，用 search_* 工具检索；每条记录都附原文链接。用 get_weather_map / list_weather_stations 读取众包气象站；接入说明见 /api/sensor-guide。',
    ttlMs: DISCOVER_TTL_MS,
    cacheScope: 'public',
  };
}

const SERVER_INSTRUCTIONS =
  '只读的新闻、政务与人类一手气象站信息源（news.unknow.one）。数据按来源原文整理，不含建议、倾向、分级或行动指引；请自行筛选判断。用 list_datasets 查看可用数据集，用 search_* 工具检索；每条记录都附原文链接。用 get_weather_map / list_weather_stations 读取众包气象站；接入说明见 /api/sensor-guide。';

function validateModernHeaders(msg, headers) {
  const meta = (msg.params && msg.params._meta) || {};
  const bodyVersion = str(meta['io.modelcontextprotocol/protocolVersion']);
  const headerVersion = str(headers.get('mcp-protocol-version'));
  if (bodyVersion && headerVersion && bodyVersion !== headerVersion) {
    return {
      code: -32020,
      message: `Header mismatch: MCP-Protocol-Version header value '${headerVersion}' does not match body value '${bodyVersion}'`,
    };
  }
  const headerMethod = str(headers.get('mcp-method'));
  if (headerMethod && headerMethod !== msg.method) {
    return {
      code: -32020,
      message: `Header mismatch: Mcp-Method header value '${headerMethod}' does not match body value '${msg.method}'`,
    };
  }
  if (msg.method === 'tools/call') {
    const headerName = str(headers.get('mcp-name'));
    const bodyName = str(msg.params && msg.params.name);
    if (headerName && decodeHeaderValue(headerName) !== bodyName) {
      return {
        code: -32020,
        message: `Header mismatch: Mcp-Name header value '${headerName}' does not match body value '${bodyName}'`,
      };
    }
  }
  return null;
}

// 返回 { body, status }；通知返回 { body: null, status: 202 }。
async function handleRpc(msg, env, origin, headers) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return { body: rpcError(msg && msg.id, -32600, 'Invalid Request'), status: 200 };
  }
  const { id, method, params } = msg;
  const notification = isNotification(msg);

  if (method.startsWith('notifications/')) return { body: null, status: 202 };

  const modern = detectModern(msg, headers);
  if (!modern) return handleLegacyRpc(msg, env, origin, notification);

  // ── 2026-07-28 无状态路径 ──
  const meta = (params && params._meta) || {};
  const requested = str(meta['io.modelcontextprotocol/protocolVersion']) || str(headers.get('mcp-protocol-version')) || MODERN_PROTOCOL;
  if (!SUPPORTED_PROTOCOLS.includes(requested) || requested !== MODERN_PROTOCOL) {
    return {
      body: rpcError(id, -32022, `Unsupported protocol version: ${requested}`, {
        supported: SUPPORTED_PROTOCOLS,
        requested,
      }),
      status: 400,
    };
  }
  const headerProblem = validateModernHeaders(msg, headers);
  if (headerProblem) {
    return { body: rpcError(id, headerProblem.code, headerProblem.message), status: 400 };
  }

  if (method === 'server/discover') {
    if (notification) return { body: null, status: 202 };
    return { body: rpcResult(id, withServerMeta(discoverResult())), status: 200 };
  }

  if (method === 'tools/list') {
    if (notification) return { body: null, status: 202 };
    return {
      body: rpcResult(id, withServerMeta({ tools: PUBLIC_TOOLS, ttlMs: LIST_TTL_MS, cacheScope: 'public' })),
      status: 200,
    };
  }

  if (method === 'tools/call') {
    if (notification) return { body: null, status: 202 };
    const name = params && params.name;
    const args = (params && params.arguments) || {};
    const tool = TOOL_MAP.get(name);
    if (!tool) {
      return { body: rpcError(id, -32602, `Unknown tool: ${name}`), status: 200 };
    }
    try {
      const result = await tool.handler(args || {}, env, origin);
      return {
        body: rpcResult(id, withServerMeta({
          content: [{ type: 'text', text: JSON.stringify(result) }],
          structuredContent: result,
          isError: false,
        })),
        status: 200,
      };
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      return {
        body: rpcResult(id, withServerMeta({
          content: [{ type: 'text', text: `Error: ${message}` }],
          isError: true,
        })),
        status: 200,
      };
    }
  }

  if (method === 'ping') {
    if (notification) return { body: null, status: 202 };
    return { body: rpcResult(id, withServerMeta({})), status: 200 };
  }

  return { body: rpcError(id, -32601, `Method not found: ${method}`), status: 404 };
}

// 旧版握手路径（initialize / 2025-xx 客户端）。
async function handleLegacyRpc(msg, env, origin, notification) {
  const { id, method, params } = msg;

  if (method === 'initialize') {
    if (notification) return { body: null, status: 202 };
    const protocolVersion = negotiateProtocol(params && params.protocolVersion);
    return {
      body: rpcResult(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: SERVER_INSTRUCTIONS,
      }),
      status: 200,
    };
  }

  if (method === 'ping') {
    if (notification) return { body: null, status: 202 };
    return { body: rpcResult(id, {}), status: 200 };
  }

  if (method === 'tools/list') {
    if (notification) return { body: null, status: 202 };
    return { body: rpcResult(id, { tools: PUBLIC_TOOLS }), status: 200 };
  }

  if (method === 'resources/list') {
    if (notification) return { body: null, status: 202 };
    return { body: rpcResult(id, { resources: [] }), status: 200 };
  }

  if (method === 'tools/call') {
    if (notification) return { body: null, status: 202 };
    const name = params && params.name;
    const args = (params && params.arguments) || {};
    const tool = TOOL_MAP.get(name);
    if (!tool) return { body: rpcError(id, -32602, `Unknown tool: ${name}`), status: 200 };
    try {
      const result = await tool.handler(args || {}, env, origin);
      return {
        body: rpcResult(id, {
          content: [{ type: 'text', text: JSON.stringify(result) }],
          structuredContent: result,
          isError: false,
        }),
        status: 200,
      };
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      return {
        body: rpcResult(id, {
          content: [{ type: 'text', text: `Error: ${message}` }],
          isError: true,
        }),
        status: 200,
      };
    }
  }

  return { body: rpcError(id, -32601, `Method not found: ${method}`), status: 200 };
}

async function handleMcpPost(request, env, origin) {
  let body;
  try {
    body = await request.json();
  } catch (err) {
    return new Response(JSON.stringify(rpcError(null, -32700, 'Parse error')), { status: 400, headers: JSON_HEADERS });
  }

  const headers = request.headers;
  if (Array.isArray(body)) {
    const responses = [];
    let status = 200;
    let empty = true;
    for (const msg of body) {
      const got = await handleRpc(msg, env, origin, headers);
      if (got.status !== 202) empty = false;
      if (got.status >= 400) status = got.status;
      if (got.body !== null) responses.push(got.body);
    }
    if (empty) return new Response(null, { status: 202, headers: CORS_HEADERS });
    return new Response(JSON.stringify(responses), { status, headers: JSON_HEADERS });
  }

  const out = await handleRpc(body, env, origin, headers);
  if (out.body === null) return new Response(null, { status: 202, headers: CORS_HEADERS });
  return new Response(JSON.stringify(out.body), { status: out.status, headers: JSON_HEADERS });
}

function mcpInfo(origin) {
  return {
    name: 'news.unknow.one',
    description: '只读的新闻与政务信息源，供 AI agent 通过 MCP 调用。',
    mcp_endpoint: `${origin}/mcp`,
    transport: 'streamable-http (JSON-RPC 2.0, stateless)',
    protocol_versions: SUPPORTED_PROTOCOLS,
    latest_protocol: MODERN_PROTOCOL,
    legacy_handshake: LEGACY_PROTOCOLS,
    tools: PUBLIC_TOOLS.map((t) => ({ name: t.name, title: t.title, description: t.description })),
    server_card: `${origin}/.well-known/mcp/server-card.json`,
    sensor_guide: `${origin}/api/sensor-guide`,
    datasets: [
      '/data/gov.json', '/data/news.json', '/data/signals.json', '/data/signal.json',
      '/data/brief.json', '/data/feed.json',
    ],
    disclaimer: '数据按来源原文整理，不含建议、倾向、分级或行动指引。',
  };
}

function serverCard(origin) {
  return {
    schema_version: '1',
    name: 'news.unknow.one',
    description: '只读的新闻与政务信息源：政务公开（佛山五区 + 广州）、国际新闻、情报条目、天气与简报。不含建议或倾向。',
    version: SERVER_INFO.version,
    homepage: origin,
    endpoint: `${origin}/mcp`,
    transport: 'streamable-http',
    protocol_versions: SUPPORTED_PROTOCOLS,
    latest_protocol: MODERN_PROTOCOL,
    auth: { type: 'none' },
    tools: PUBLIC_TOOLS.map((t) => ({ name: t.name, title: t.title, description: t.description })),
    instructions: SERVER_INSTRUCTIONS,
    sensor_guide: `${origin}/api/sensor-guide`,
    datasets: [
      '/data/gov.json', '/data/news.json', '/data/signals.json', '/data/signal.json',
      '/data/brief.json', '/data/feed.json',
    ],
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleStationApi(request, env, url);
      } catch (err) {
        const message = err && err.message ? err.message : String(err);
        return jsonResponse({ error: message }, 500);
      }
    }

    if (url.pathname === '/.well-known/mcp/server-card.json' || url.pathname === '/.well-known/mcp.json') {
      return new Response(JSON.stringify(serverCard(url.origin), null, 2), {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=3600',
          ...CORS_HEADERS,
        },
      });
    }

    // 2027-01：静态站内的干净 URL 路由（页面本身是 docs/ 下的静态文件）
    //   /topic/<id>          → /topic.html?id=<id>
    //   /daily/YYYY-MM-DD    → /daily.html?date=YYYY-MM-DD
    const topicMatch = url.pathname.match(/^\/topic\/([^/]+)\/?$/);
    if (topicMatch && (request.method === 'GET' || request.method === 'HEAD')) {
      const target = new URL('/topic', url.origin);
      let id = topicMatch[1];
      try { id = decodeURIComponent(id); } catch { /* 保持原样 */ }
      target.search = `?id=${encodeURIComponent(id)}`;
      return env.ASSETS.fetch(new Request(target.toString(), request));
    }
    const dailyMatch = url.pathname.match(/^\/daily\/(\d{4}-\d{2}-\d{2})\/?$/);
    if (dailyMatch && (request.method === 'GET' || request.method === 'HEAD')) {
      const target = new URL('/daily', url.origin);
      target.search = `?date=${dailyMatch[1]}`;
      return env.ASSETS.fetch(new Request(target.toString(), request));
    }

    if (url.pathname === '/mcp' || url.pathname === '/mcp/') {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (request.method === 'POST') {
        return handleMcpPost(request, env, url.origin);
      }
      if (request.method === 'GET' || request.method === 'HEAD') {
        const accept = lower(request.headers.get('accept'));
        if (accept.includes('text/event-stream')) {
          return new Response(JSON.stringify(rpcError(null, -32600, 'SSE stream not supported; POST JSON-RPC to /mcp')), {
            status: 405,
            headers: { ...JSON_HEADERS, allow: 'POST, OPTIONS' },
          });
        }
        return new Response(JSON.stringify(mcpInfo(url.origin), null, 2), { status: 200, headers: JSON_HEADERS });
      }
      return new Response(JSON.stringify(rpcError(null, -32600, 'Method not allowed')), {
        status: 405,
        headers: { ...JSON_HEADERS, allow: 'POST, GET, OPTIONS' },
      });
    }

    return env.ASSETS.fetch(request);
  },
};
