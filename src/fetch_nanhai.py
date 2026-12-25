#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""政务公开抓取 —— 佛山五区 + 广州市政府网站栏目 + 广东省政务搜索（房租 / 租金）

覆盖地区由 src/gov_sources.json 配置（南海区沿用 src/nanhai_sources.json）。
输出：
  data/nanhai.json  南海区子集（signals / analysis 等下游使用）
  data/gov.json     全部地区合并（docs/nanhai.html 政务公开页使用）
只依赖 Python 标准库（CI 无需额外安装依赖）。

用法:
    python src/fetch_nanhai.py                # 抓取栏目 + 搜索，并为新条目补详情
    python src/fetch_nanhai.py --no-detail    # 只抓列表页，速度快
    python src/fetch_nanhai.py --dry-run      # 不写文件，只打印统计
"""

import argparse
import copy
import hashlib
import html as html_mod
import http.cookiejar
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = ROOT / 'src'
DATA_DIR = ROOT / 'data'
CONFIG_FILE = SRC_DIR / 'nanhai_sources.json'
GOV_CONFIG_FILE = SRC_DIR / 'gov_sources.json'
OUT_FILE = DATA_DIR / 'nanhai.json'
GOV_OUT_FILE = DATA_DIR / 'gov.json'

TAG_RE = re.compile(r'<[^>]+>')
SCRIPT_RE = re.compile(r'<(script|style)\b.*?</\1>', re.I | re.S)
EM_RE = re.compile(r'</?em\b[^>]*>', re.I)
WS_RE = re.compile(r'[ \t\u00a0\u3000]+')
CJK_SPACE_RE = re.compile(r'(?<=[\u4e00-\u9fff])[ \t]+(?=[\u4e00-\u9fff])')
DATE_RE = re.compile(r'([0-9]{4}-[0-9]{2}-[0-9]{2})')

_last_request = 0.0


# ── 基础工具 ─────────────────────────────────────────
def load_config():
    with open(CONFIG_FILE, 'r', encoding='utf-8') as f:
        return json.load(f)


NANHAI_DETAIL = {'starts': ['id="zoomcon"'], 'end': '<div class="article-relTit"', 'max_len': 40000}


def load_sources():
    """加载多地区配置。nanhai 条目沿用 nanhai_sources.json，其余站点在 gov_sources.json 内联。"""
    base = load_config()
    if not GOV_CONFIG_FILE.exists():
        gov = {'sites': [{'id': 'nanhai', 'config_file': 'nanhai_sources.json'}]}
    else:
        with open(GOV_CONFIG_FILE, 'r', encoding='utf-8') as f:
            gov = json.load(f)

    sites = []
    for entry in gov.get('sites', []):
        if entry.get('config_file'):
            with open(SRC_DIR / entry['config_file'], 'r', encoding='utf-8') as f:
                cfg = json.load(f)
            cfg['id'] = entry.get('id', 'nanhai')
            cfg.setdefault('short_name', '南海区')
            cfg.setdefault('parser', 'nanhai')
            cfg.setdefault('detail', dict(NANHAI_DETAIL))
        else:
            cfg = copy.deepcopy(entry)
            cfg.setdefault('request', gov.get('request', base['request']))
            cfg.setdefault('tags', base.get('tags', {}))
            cfg.setdefault('rent_hint', base.get('rent_hint', ''))
            cfg.setdefault('max_articles', 300)
            cfg.setdefault('parser', 'generic')
            cfg.setdefault('detail', {})
            cfg.setdefault('search', {'enabled': False})
        cfg['region_id'] = cfg['id']
        cfg['region_name'] = cfg.get('region') or cfg['id']
        cfg['source_prefix'] = cfg.get('source_prefix') or ((cfg.get('short_name') or cfg.get('name', '')) + '人民政府')
        host = urllib.parse.urlparse(cfg['base_url']).hostname or ''
        cfg['detail_host'] = host[4:] if host.startswith('www.') else host
        sites.append(cfg)
    genres = gov.get('genres') or [{'id': 'news', 'label': '业务动态', 'keywords': [], 'default': True}]
    return sites, genres


def classify_genre(title, genres):
    """按标题关键词给文章打中性体裁标签，返回 (标签, 命中词)。规则透明、可解释。"""
    text = title or ''
    for genre in genres:
        hits = [kw for kw in genre.get('keywords', []) if kw in text]
        if hits:
            return genre['label'], hits
    default = next((g['label'] for g in genres if g.get('default')), genres[-1]['label'])
    return default, []


def strip_tags(text):
    """去掉 HTML 标签与实体，压缩空白。搜索结果里的 <em> 高亮标签直接剔除（不留下空格）。"""
    if not text:
        return ''
    text = SCRIPT_RE.sub(' ', str(text))
    text = EM_RE.sub('', text)
    text = TAG_RE.sub(' ', text)
    text = html_mod.unescape(text)
    text = text.replace('\u200b', '')
    text = WS_RE.sub(' ', text)
    text = re.sub(r'\s*\n\s*', '\n', text)
    text = CJK_SPACE_RE.sub('', text)
    return text.strip()


def clip(text, limit=180):
    text = (text or '').strip()
    if len(text) <= limit:
        return text
    return text[:limit].rstrip() + '…'


def polite(delay):
    """对政府站点保持低频率访问。"""
    global _last_request
    wait = delay - (time.time() - _last_request)
    if wait > 0:
        time.sleep(wait)
    _last_request = time.time()


def build_opener(user_agent):
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    opener.addheaders = [
        ('User-Agent', user_agent),
        ('Accept', 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'),
        ('Accept-Language', 'zh-CN,zh;q=0.9,en;q=0.8'),
        ('Connection', 'keep-alive'),
    ]
    return opener


LAST_HTTP_STATUS = None


def http_get(opener, url, timeout=20):
    global LAST_HTTP_STATUS
    LAST_HTTP_STATUS = None
    try:
        with opener.open(url, timeout=timeout) as resp:
            raw = resp.read()
        LAST_HTTP_STATUS = 200
        return raw.decode('utf-8', errors='ignore')
    except urllib.error.HTTPError as exc:
        LAST_HTTP_STATUS = exc.code
        print(f'  ⚠️ 请求失败 {url} — {exc}')
        return None
    except Exception as exc:
        print(f'  ⚠️ 请求失败 {url} — {exc}')
        return None


def http_post_json(opener, url, payload, timeout=20, headers=None):
    body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
    req = urllib.request.Request(url, data=body, method='POST')
    req.add_header('Content-Type', 'application/json')
    req.add_header('Accept', 'application/json, text/plain, */*')
    for key, value in (headers or {}).items():
        req.add_header(key, value)
    for attempt in range(1, 3):
        try:
            with opener.open(req, timeout=timeout) as resp:
                raw = resp.read()
            return json.loads(raw.decode('utf-8', errors='ignore'))
        except Exception as exc:
            print(f'  ⚠️ 搜索接口失败（第 {attempt} 次）— {exc}')
            if attempt < 2:
                time.sleep(2 * attempt)
    return None


# ── 列表页解析 ───────────────────────────────────────
def parse_section_list(html, section, base_url, list_url, source_prefix='南海区人民政府'):
    """解析栏目列表页：只取带日期(span.time)的 li 项。"""
    cut = html.find('id="pageDiv"')
    body = html[:cut] if cut > 0 else html

    items, seen = [], set()
    for block in re.findall(r'<li[^>]*>(.*?)</li>', body, re.S):
        anchor = re.search(r'<a\b([^>]*)>(.*?)</a>', block, re.S)
        if not anchor:
            continue
        attrs, inner = anchor.group(1), anchor.group(2)

        href_match = re.search(r'href="([^"]+)"', attrs)
        if not href_match:
            continue
        href = html_mod.unescape(href_match.group(1)).strip()
        if not href or href.startswith(('#', 'javascript:')):
            continue

        date_span = re.search(r'class="time"[^>]*>\s*([^<]*)', block)
        date_match = DATE_RE.search(date_span.group(1)) if date_span else None
        if not date_match:
            continue

        title = strip_tags(inner)
        if not title:
            title_match = re.search(r'title="([^"]*)"', attrs)
            title = html_mod.unescape(title_match.group(1)).strip() if title_match else ''
        if not title:
            continue

        if href.startswith('http'):
            link = href
        elif href.startswith('/'):
            link = base_url + href
        else:
            link = urllib.parse.urljoin(list_url, href)

        if link in seen:
            continue
        seen.add(link)

        items.append({
            'title': title,
            'link': link,
            'published': date_match.group(1),
            'source': source_prefix + ' · ' + section['name'],
            'category': section['category'],
            'section': section['id'],
            'priority': section.get('priority', 3),
        })
    return items


LIST_DATE_RE = re.compile(r'(20\d\d)[-/.年](\d{1,2})[-/.月](\d{1,2})')


def parse_generic_list(html, section, base_url, list_url, source_prefix=''):
    """通用列表页解析（佛山五区 / 广州等政务站通用）：li 块里同时带链接与日期。"""
    items, seen = [], set()
    for block in re.findall(r'<li\b[^>]*>(.*?)</li>', html, re.S):
        date_match = LIST_DATE_RE.search(strip_tags(block))
        if not date_match:
            continue
        anchor = re.search(r'<a\b([^>]*)>(.*?)</a>', block, re.S)
        if not anchor:
            continue
        attrs, inner = anchor.group(1), anchor.group(2)
        href_match = re.search(r'href=["\']([^"\']+)', attrs)
        if not href_match:
            continue
        href = html_mod.unescape(href_match.group(1)).strip()
        if not href or href.startswith(('#', 'javascript:')):
            continue

        title = strip_tags(inner)
        if not title:
            title_match = re.search(r'title=["\']([^"\']+)', attrs)
            title = html_mod.unescape(title_match.group(1)).strip() if title_match else ''
        if not title:
            continue

        if href.startswith('http'):
            link = href
        elif href.startswith('/'):
            link = base_url + href
        else:
            link = urllib.parse.urljoin(list_url, href)
        if link in seen:
            continue
        seen.add(link)

        published = '%s-%02d-%02d' % (
            date_match.group(1), int(date_match.group(2)), int(date_match.group(3)))
        items.append({
            'title': title,
            'link': link,
            'published': published,
            'source': source_prefix + ' · ' + section['name'],
            'category': section['category'],
            'section': section['id'],
            'priority': section.get('priority', 3),
        })
    return items


# ── 详情页解析 ───────────────────────────────────────
def parse_detail(html, base_link='', detail=None, base_url=''):
    """解析正文页，返回 (摘要, 关键词, 正文文本, 附件列表)。"""
    detail = detail or {}
    keywords = ''
    kw_match = re.search(r'<div class="article-keyword"[^>]*>(.*?)</div>', html, re.S)
    if kw_match:
        keywords = strip_tags(kw_match.group(1))
        keywords = re.sub(r'^关键词[：:]\s*', '', keywords)

    text = ''
    starts = detail.get('starts') or ['id="zoomcon"']
    max_len = int(detail.get('max_len', 40000))
    for marker in starts:
        idx = html.find(marker)
        if idx == -1:
            continue
        tag_end = html.find('>', idx)
        start = tag_end + 1 if tag_end != -1 else idx
        end_marker = detail.get('end')
        end = html.find(end_marker, start) if end_marker else -1
        if end == -1 or end > start + max_len:
            end = start + max_len
        text = strip_tags(html[start:end])
        break

    summary = clip(re.sub(r'\s+', ' ', text).strip(), 200)
    return summary, keywords, text, extract_attachments(html, base_link, base_url)


ATTACHMENT_RE = re.compile(
    r'<a\b[^>]*href="([^"]+\.(?:pdf|doc|docx|xls|xlsx|zip))"[^>]*>(.*?)</a>', re.I | re.S)


def extract_attachments(html, base_link, base_url='http://www.nanhai.gov.cn'):
    """提取正文页的附件（租金标准等政策数据通常是 PDF 表格）。"""
    attachments, seen = [], set()
    for raw, label in ATTACHMENT_RE.findall(html):
        url = html_mod.unescape(raw).strip()
        if url.startswith('/'):
            url = base_url + url
        elif not url.startswith('http') and base_link:
            url = urllib.parse.urljoin(base_link, url)
        if not url.startswith('http') or url in seen:
            continue
        seen.add(url)
        name = strip_tags(label) or urllib.parse.unquote(url.rsplit('/', 1)[-1])
        if not name.lower().endswith(('.pdf', '.doc', '.docx', '.xls', '.xlsx', '.zip')):
            name = f'{name}.pdf' if len(name) < 60 else name
        attachments.append({'name': clip(name, 80), 'url': url})
        if len(attachments) >= 8:
            break
    return attachments


RENT_SENTENCE_RE = re.compile(r'租金|房租|租赁|公租房|指导价|元\s*/\s*平方米|平方米\s*[·•]?\s*月|押金')


def extract_rent_snippets(text, limit=4, max_len=140):
    """从正文里摘出与租金相关的句子，方便 AI 直接读取价格信息。"""
    if not text:
        return []
    out = []
    for sentence in re.split(r'(?<=[。；！!?？])|\n', text):
        sentence = sentence.strip()
        if not 4 <= len(sentence) <= max_len:
            continue
        if RENT_SENTENCE_RE.search(sentence) and sentence not in out:
            out.append(sentence)
        if len(out) >= limit:
            break
    return out


# ── 标签 ────────────────────────────────────────────
def detect_tags(text, tag_rules):
    tags = []
    for tag, words in tag_rules.items():
        for word in words:
            if word in text:
                tags.append(tag)
                break
    return tags


def normalize_key(title):
    return re.sub(r'[^0-9a-z\u4e00-\u9fff]', '', (title or '').lower())


def make_id(title, region_id='nanhai'):
    key = normalize_key(title) if region_id == 'nanhai' else normalize_key(region_id + ' ' + title)
    return 'nh' + hashlib.md5(key.encode('utf-8')).hexdigest()[:10]


# ── 广东省政务搜索（房租 / 租金）──────────────────────
def search_csrf_token(opener, cfg, timeout):
    page = http_get(opener, cfg['page_url'], timeout)
    if not page:
        return ''
    match = re.search(r"_CSRF\s*=\s*'([^']+)'", page)
    return match.group(1) if match else ''


def fetch_search(opener, cfg, section_cfg, timeout):
    """调用 search.gd.gov.cn 的搜索接口，返回该站点范围内的房租/租金条目。"""
    search = cfg['search']
    token = search_csrf_token(opener, search, timeout)
    if not token:
        print('  ⚠️ 未取得搜索接口令牌，跳过后台搜索')

    items, seen = [], set()
    for keyword in search['keywords']:
        for page in range(1, int(search.get('pages', 1)) + 1):
            polite(cfg['request']['delay'])
            payload = {
                'keywords': keyword,
                'site_id': search['site_id'],
                'range': search.get('range', 'site'),
                'position': search.get('position', 'title'),
                'page': page,
                'pageSize': search.get('page_size', 20),
                'sort': search.get('sort', 'smart'),
            }
            data = http_post_json(
                opener, search['endpoint'], payload, timeout,
                {
                    'X-CSRF-TOKEN': token,
                    'X-Requested-With': 'XMLHttpRequest',
                    'Referer': search['referer'],
                    'Origin': 'https://search.gd.gov.cn',
                },
            )
            if not data or data.get('errcode') != 0:
                break

            result = (data.get('data') or {}).get('news') or {}
            for row in result.get('list') or []:
                title = strip_tags(row.get('title') or '')
                link = (row.get('url') or row.get('post_url') or row.get('full_url') or '').strip()
                if not title or not link:
                    continue
                if link in seen:
                    continue
                seen.add(link)

                published = (row.get('pub_time') or '')[:10]
                if not DATE_RE.match(published):
                    published = ''

                items.append({
                    'title': title,
                    'link': link,
                    'published': published,
                    'source': strip_tags(row.get('publisher') or row.get('source') or '') or section_cfg['name'],
                    'category': search.get('category', '政策公告'),
                    'section': 'search',
                    'priority': 1,
                    'summary': clip(strip_tags(row.get('content') or row.get('abstract') or ''), 180),
                    'query': keyword,
                    'region_id': cfg['region_id'],
                    'region_name': cfg['region_name'],
                })
            print(f'  · 搜索「{keyword}」第 {page} 页 → 累计 {len(items)} 条')

            if len(result.get('list') or []) < int(search.get('page_size', 20)):
                break
    return items


# ── 合并与输出 ───────────────────────────────────────
def merge_articles(existing, incoming, tag_rules, rent_hint, prefer_host='nanhai.gov.cn'):
    """按标题去重合并；字段互补，保留更完整的一条。"""
    merged = {}

    def absorb(article):
        key = normalize_key(article['title'])
        if not key:
            return
        article['summary'] = re.sub(r'^id="zoomcon"[^>]*>\s*', '', article.get('summary') or '').strip()
        tags = detect_tags(article['title'] + ' ' + (article.get('summary') or ''), tag_rules)
        article['tags'] = sorted(set(article.get('tags') or []) | set(tags),
                                key=lambda t: list(tag_rules).index(t) if t in tag_rules else 99)
        article['is_rent'] = '租金' in article['tags'] or bool(rent_hint.search(
            article['title'] + ' ' + (article.get('summary') or '')))
        if article['is_rent'] and '租金' not in article['tags']:
            article['tags'].insert(0, '租金')

        current = merged.get(key)
        if current is None:
            article['sources'] = [article['source']]
            article['id'] = make_id(article['title'], article.get('region_id', 'nanhai'))
            merged[key] = article
            return

        # 合并：来源、标签、摘要、租金片段
        if article['source'] not in current['sources']:
            current['sources'].append(article['source'])
        current['tags'] = [t for t in list(tag_rules) if t in set(current['tags']) | set(article['tags'])]
        current['is_rent'] = current['is_rent'] or article['is_rent']
        if len(article.get('summary') or '') > len(current.get('summary') or ''):
            current['summary'] = article['summary']
        for snippet in article.get('rent_snippets') or []:
            if snippet not in current.setdefault('rent_snippets', []):
                current['rent_snippets'].append(snippet)
        if len(current.get('rent_snippets') or []) > 6:
            current['rent_snippets'] = current['rent_snippets'][:6]
        if not current.get('published') and article.get('published'):
            current['published'] = article['published']
        elif article.get('published') and current.get('published') and article['published'] < current['published']:
            current['published'] = article['published']
        if article.get('attachments'):
            current['attachments'] = article['attachments']
        if article.get('keywords'):
            current['keywords'] = article['keywords']
        # 优先保留政府网站正式链接与更具体的栏目
        if prefer_host in (article.get('link') or '') and prefer_host not in current.get('link', ''):
            current['link'] = article['link']
        if current.get('category') == '政策公告' and article.get('category') != '政策公告':
            current['category'] = article['category']

    for article in existing:
        absorb(article)
    for article in incoming:
        absorb(article)

    ordered = list(merged.values())
    ordered.sort(key=lambda a: (a.get('published') or '', a.get('title') or ''), reverse=True)
    return ordered


def build_stats(articles, tag_rules):
    by_category, by_tag = {}, {}
    for article in articles:
        by_category[article['category']] = by_category.get(article['category'], 0) + 1
        for tag in article.get('tags') or []:
            by_tag[tag] = by_tag.get(tag, 0) + 1
    return {
        'by_category': dict(sorted(by_category.items(), key=lambda kv: -kv[1])),
        'by_tag': dict(sorted(by_tag.items(), key=lambda kv: -kv[1])),
        'rent': sum(1 for a in articles if a.get('is_rent')),
    }


def fetch_site_articles(site, existing, fail_cache, now_ts, args, opener, genres, detail_budget):
    """抓取单个地区：栏目 + 搜索 + 补详情 + 合并 + 体裁标签。"""
    cfg = site
    request = cfg['request']
    delay = float(request.get('delay', 1.0))
    timeout = float(request.get('timeout', 20))
    tag_rules = cfg['tags']
    rent_hint = re.compile(cfg['rent_hint'])
    source_prefix = cfg['source_prefix']
    detail_host = cfg['detail_host']

    for article in existing:
        article.setdefault('region_id', cfg['region_id'])
        article.setdefault('region_name', cfg['region_name'])
    snapshot = copy.deepcopy(existing)
    existing_keys = {normalize_key(a.get('title', '')) for a in existing}
    print(f"📚 [{cfg['short_name']}] 已有 {len(existing)} 条记录")

    # 1) 栏目列表
    incoming = []
    for section in cfg['sections']:
        list_url = cfg['base_url'] + section['url']
        print(f"📰 [{cfg['short_name']}] 抓取栏目: {section['name']}")
        page = http_get(opener, list_url, timeout)
        polite(delay)
        if not page:
            continue
        if cfg.get('parser') == 'nanhai':
            items = parse_section_list(page, section, cfg['base_url'], list_url, source_prefix)
        else:
            items = parse_generic_list(page, section, cfg['base_url'], list_url, source_prefix)
        for item in items:
            item['region_id'] = cfg['region_id']
            item['region_name'] = cfg['region_name']
        print(f"  → {len(items)} 条")
        incoming.extend(items)

    # 2) 搜索（房租 / 租金）
    if cfg.get('search', {}).get('enabled'):
        print(f"🔍 [{cfg['short_name']}] 搜索「房租 / 租金」相关条目")
        search_items = fetch_search(opener, cfg, {
            'name': cfg['name'], 'category': cfg['search'].get('category', '政策公告')
        }, timeout)
        for item in search_items:
            item.setdefault('region_id', cfg['region_id'])
            item.setdefault('region_name', cfg['region_name'])
        incoming.extend(search_items)

    # 3) 补正文：先抓新条目（优先租金相关、新发布的），再用剩余额度回填历史条目
    fresh_map = {}
    for item in incoming:
        key = normalize_key(item['title'])
        if not key or key in existing_keys or key in fresh_map:
            continue
        fresh_map[key] = item
    fresh = list(fresh_map.values())

    fetched_detail = 0
    if not args.no_detail and detail_budget > 0:
        ordered_fresh = sorted(fresh, key=lambda a: a.get('published') or '', reverse=True)
        ordered_fresh.sort(key=lambda a: 0 if rent_hint.search(a['title']) else 1)
        queue = ordered_fresh[:detail_budget]
        used_keys = {normalize_key(a['title']) for a in queue}
        candidates = []
        for item in existing:
            key = normalize_key(item.get('title', ''))
            if key in used_keys or item.get('detail_checked'):
                continue
            if item.get('link') in fail_cache:
                continue
            if detail_host not in (item.get('link') or ''):
                continue
            candidates.append(item)
        candidates.sort(key=lambda a: a.get('published') or '', reverse=True)
        candidates.sort(key=lambda a: 0 if a.get('is_rent') else 1)
        for item in candidates:
            if len(queue) >= detail_budget:
                break
            queue.append(item)
            used_keys.add(normalize_key(item.get('title', '')))

        for article in queue:
            attempts = int(article.get('detail_attempts', 0)) + 1
            article['detail_attempts'] = attempts
            if article.get('link') in fail_cache:
                continue
            if detail_host not in (article.get('link') or ''):
                continue
            print(f"  🔎 [{cfg['short_name']}] 详情: {article['title'][:28]}")
            page = http_get(opener, article['link'], timeout)
            polite(delay)
            if not page:
                if LAST_HTTP_STATUS == 404:
                    fail_cache[article['link']] = {'status': 404, 'until': now_ts + 7 * 86400}
                    article['detail_checked'] = True
                elif attempts >= 3:
                    article['detail_checked'] = True   # 连续失败 3 次后不再重试
                continue
            summary, keywords, text, attachments = parse_detail(
                page, article.get('link', ''), cfg.get('detail'), cfg['base_url'])
            if summary and not article.get('summary'):
                article['summary'] = summary
            if keywords:
                article['keywords'] = keywords
            article['rent_snippets'] = extract_rent_snippets(text)
            if attachments:
                article['attachments'] = attachments
            article['detail_checked'] = True
            fetched_detail += 1

    articles = merge_articles(existing, incoming, tag_rules, rent_hint, detail_host)
    for article in articles:
        article['genre'], article['genre_hits'] = classify_genre(article.get('title', ''), genres)
    articles = articles[: int(cfg['max_articles'])]
    stats = build_stats(articles, tag_rules)

    # 内容没变化时保留原更新时间，避免产生“只改时间戳”的无意义提交
    unchanged = bool(snapshot) and (
        json.dumps(articles, ensure_ascii=False, sort_keys=True)
        == json.dumps(snapshot, ensure_ascii=False, sort_keys=True)
    )
    return articles, stats, not unchanged, len(incoming), fetched_detail


def main():
    parser = argparse.ArgumentParser(description='政务公开抓取（佛山五区 + 广州）')
    parser.add_argument('--no-detail', action='store_true', help='不抓取正文详情')
    parser.add_argument('--detail-limit', type=int, default=None, help='本次最多抓取的详情页数量（各地区均分）')
    parser.add_argument('--dry-run', action='store_true', help='只打印统计，不写入文件')
    args = parser.parse_args()

    sites, genres = load_sources()
    if not sites:
        print('⚠️ 未配置任何来源')
        return

    fail_path = DATA_DIR / 'fetch_failures.json'
    try:
        fail_cache = json.loads(fail_path.read_text(encoding='utf-8')) if fail_path.exists() else {}
    except Exception:
        fail_cache = {}
    now_ts = time.time()
    fail_cache = {u: v for u, v in fail_cache.items()
                  if isinstance(v, dict) and float(v.get('until', 0)) > now_ts}

    nanhai_prev = {}
    if OUT_FILE.exists():
        try:
            nanhai_prev = json.loads(OUT_FILE.read_text(encoding='utf-8'))
        except Exception:
            nanhai_prev = {}
    gov_prev = {}
    if GOV_OUT_FILE.exists():
        try:
            gov_prev = json.loads(GOV_OUT_FILE.read_text(encoding='utf-8'))
        except Exception:
            gov_prev = {}

    nanhai_existing = nanhai_prev.get('articles', [])
    gov_existing = gov_prev.get('articles', [])

    total_detail = args.detail_limit if args.detail_limit is not None else int(sites[0]['request'].get('max_detail_per_run', 24))
    per_site_budget = max(3, total_detail // len(sites))

    all_articles = []
    any_changed = False
    nanhai_data = None
    for site in sites:
        opener = build_opener(site['request']['user_agent'])
        if site['id'] == 'nanhai':
            existing = nanhai_existing
        else:
            existing = [a for a in gov_existing if a.get('region_id') == site['id']]
        articles, stats, changed, incoming_count, fetched_detail = fetch_site_articles(
            site, existing, fail_cache, now_ts, args, opener, genres, per_site_budget)
        any_changed = any_changed or changed
        all_articles.extend(articles)
        print(f"✅ [{site['short_name']}] 抓取 {incoming_count} 条（新增详情 {fetched_detail} 页），合并后 {len(articles)} 条，其中租金相关 {stats['rent']} 条")
        if site['id'] == 'nanhai':
            nanhai_data = {
                'updated': nanhai_prev.get('updated') if (not changed and nanhai_prev.get('updated')) else datetime.now(timezone.utc).isoformat(),
                'region': site['region'],
                'source_name': site['name'],
                'total': len(articles),
                'rent_total': stats['rent'],
                'stats': stats,
                'articles': articles,
            }

    all_articles.sort(key=lambda a: (a.get('published') or '', a.get('title') or ''), reverse=True)
    by_region, by_genre, by_category, by_tag = {}, {}, {}, {}
    for article in all_articles:
        rk = article.get('region_name') or article.get('region_id') or '其他'
        by_region[rk] = by_region.get(rk, 0) + 1
        gk = article.get('genre') or '未分类'
        by_genre[gk] = by_genre.get(gk, 0) + 1
        ck = article.get('category') or '其他'
        by_category[ck] = by_category.get(ck, 0) + 1
        for tag in article.get('tags') or []:
            by_tag[tag] = by_tag.get(tag, 0) + 1

    gov_updated = datetime.now(timezone.utc).isoformat() if (any_changed or not gov_prev.get('updated')) else gov_prev.get('updated')
    gov_data = {
        'updated': gov_updated,
        'total': len(all_articles),
        'regions': [
            {'id': s['id'], 'name': s['region'], 'short_name': s['short_name'], 'source_name': s['name']}
            for s in sites
        ],
        'stats': {
            'by_region': dict(sorted(by_region.items(), key=lambda kv: -kv[1])),
            'by_genre': dict(sorted(by_genre.items(), key=lambda kv: -kv[1])),
            'by_category': dict(sorted(by_category.items(), key=lambda kv: -kv[1])),
            'by_tag': dict(sorted(by_tag.items(), key=lambda kv: -kv[1])),
            'rent': sum(1 for a in all_articles if a.get('is_rent')),
        },
        'articles': all_articles,
    }

    print(f"✅ 合计 {len(all_articles)} 条（{len(sites)} 个地区），租金相关 {gov_data['stats']['rent']} 条")
    if not any_changed:
        print('ℹ️ 数据无变化，保留原 updated 时间')

    if args.dry_run:
        print('ℹ️ dry-run：未写入文件')
        print(json.dumps(gov_data['stats']['by_region'], ensure_ascii=False))
        print(json.dumps(gov_data['stats']['by_genre'], ensure_ascii=False))
        return

    DATA_DIR.mkdir(exist_ok=True)
    try:
        fail_path.write_text(json.dumps(fail_cache, ensure_ascii=False, indent=1), encoding='utf-8')
    except Exception:
        pass
    if nanhai_data is not None:
        with open(OUT_FILE, 'w', encoding='utf-8') as f:
            json.dump(nanhai_data, f, indent=2, ensure_ascii=False)
        print(f'💾 已保存 {OUT_FILE.relative_to(ROOT)}')
    with open(GOV_OUT_FILE, 'w', encoding='utf-8') as f:
        json.dump(gov_data, f, indent=2, ensure_ascii=False)
    print(f'💾 已保存 {GOV_OUT_FILE.relative_to(ROOT)}')


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(130)
