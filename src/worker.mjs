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
  ]);
  if (out.link) { out.url = out.link; delete out.link; }
  if (!out.genre_hits || !out.genre_hits.length) delete out.genre_hits;
  if (!out.attachments || !out.attachments.length) delete out.attachments;
  return out;
}

function compactNews(a) {
  return pick(a, [
    'id', 'title', 'zh_title', 'summary', 'zh_summary', 'one_line', 'link', 'source',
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
  const [gov, news, signals, signal, brief, feed] = await Promise.all([
    loadJson(env, origin, '/data/gov.json'),
    loadJson(env, origin, '/data/news.json'),
    loadJson(env, origin, '/data/signals.json'),
    loadJson(env, origin, '/data/signal.json'),
    loadJson(env, origin, '/data/brief.json'),
    loadJson(env, origin, '/data/feed.json'),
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
    ],
  };
}

// ── MCP 工具声明 ──────────────────────────────────────────
const TOOLS = [
  {
    name: 'list_datasets',
    description: '列出本站所有只读数据集（gov/news/signals/signal/brief/feed）、条数、更新时间与对应工具。',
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
      '只读的新闻与政务信息源（news.unknow.one）。数据按来源原文整理，不含建议、倾向、分级或行动指引；请自行筛选判断。用 list_datasets 查看数据集，用 search_* 工具检索；每条记录都附原文链接。',
    ttlMs: DISCOVER_TTL_MS,
    cacheScope: 'public',
  };
}

const SERVER_INSTRUCTIONS =
  '只读的新闻与政务信息源（news.unknow.one）。数据按来源原文整理，不含建议、倾向、分级或行动指引；请自行筛选判断。用 list_datasets 查看可用数据集，用 search_* 工具检索；每条记录都附原文链接。';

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
    datasets: [
      '/data/gov.json', '/data/news.json', '/data/signals.json', '/data/signal.json',
      '/data/brief.json', '/data/feed.json',
    ],
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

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
