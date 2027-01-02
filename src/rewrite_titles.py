#!/usr/bin/env python3
"""把疑问式/悬念式标题改写为「直接给出答案/结论」的陈述式标题（2027-01 用户要求）。

示例：
  旧手机卖出后数据能不能真的清除？强制性新国标明确了
  → 旧手机数据清除新国标实施：回收商须清除并验证，未清除禁止再销售

处理对象：
  - data/news.json       : 改写 zh_title（原文保留在 title，改写前的中文标题存 zh_title_orig）
  - data/gba_news.json   : 抓取原文页面正文，改写 zh_title（title 保留源标题）

用法：
  python3 src/rewrite_titles.py --source all
  python3 src/rewrite_titles.py --source news --limit 20
  python3 src/rewrite_titles.py --source gba --dry-run

环境变量（同 translate_yue.py）：AI_BASE_URL / AI_MODEL / AI_API_KEY / AI_TIMEOUT
"""
import argparse
import datetime as dt
import hashlib
import html
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NEWS_FILE = ROOT / 'data' / 'news.json'
GBA_FILE = ROOT / 'data' / 'gba_news.json'
CACHE_FILE = ROOT / 'data' / 'title_rewrite_cache.json'

AI_API_KEY = (os.environ.get('AI_API_KEY') or os.environ.get('DASHSCOPE_API_KEY') or '').strip()
AI_BASE_URL = os.environ.get('AI_BASE_URL') or 'http://127.0.0.1:3425/v1/chat/completions'
AI_MODEL = os.environ.get('AI_MODEL') or 'group/orchestra'
AI_TIMEOUT = int(os.environ.get('AI_TIMEOUT') or '120')

# 疑问/悬念式信号（保守：命中任一即认为需要改写）
SUSPENSE_PAT = re.compile(
    r'[?？]|为什么|为何|如何|怎样|怎么|是否|能否|能不能|有没有|是什么|是多少|哪些|哪里|谁会|谁能|'
    r'揭秘|真相|竟然|究竟是什么|什么样的|吗\s*$|呢\s*$'
)

FETCH_TIMEOUT = 12


def is_chinese(s):
    s = s or ''
    return sum(1 for c in s if '\u4e00' <= c <= '\u9fff') >= 2


def is_suspense(title):
    return bool(title) and bool(SUSPENSE_PAT.search(title))


def clean_title(s):
    s = (s or '').strip().strip('"“”「」\'')
    s = re.sub(r'^(标题|改写后标题|新标题)\s*[:：]\s*', '', s)
    s = s.replace('\n', ' ').strip()
    # 标题不需要句号；去掉尾部句号（保留问号？不，问号不应出现）
    s = s.rstrip('。')
    return s


def cache_key(kind, ident, src_title, context):
    raw = f"{kind}|{ident}|{src_title}|{context[:120]}"
    return hashlib.sha1(raw.encode('utf-8')).hexdigest()


def load_json(path, default):
    try:
        return json.loads(Path(path).read_text('utf-8'))
    except Exception:
        return default


def load_cache(path):
    d = load_json(path, {})
    return d if isinstance(d, dict) else {}


def save_cache(path, cache):
    try:
        Path(path).write_text(json.dumps(cache, ensure_ascii=False, indent=1), 'utf-8')
    except Exception as e:
        print(f'⚠️ 缓存保存失败：{e}')


SYSTEM_PROMPT = (
    '你是中文新闻编辑。用户会给一条「疑问式 / 悬念式」新闻标题（可能附带摘要或正文）。\n'
    '请你把它改写为**直接给出答案/结论**的陈述式标题，让读者不看正文就知道事实核心；\n'
    '- 严格依据所给摘要/正文，不要编造；摘要里没有的答案就不要硬编，改成陈述已知事实；\n'
    '- 「如何/怎样/怎么」类实用稿：把摘要里的具体原因、做法、要点写进标题；'
    '「为什么/为何」类解释稿：把原因写进标题；\n'
    '- 不要写空话套话（如「可提前为成功做好准备」「带来诸多好处」），必须落到可核实的事实；\n'
    '- 不夸张、不标题党、不评价；**标题里绝对不能出现问号或感叹号**；\n'
    '- 长度 ≤ 32 个汉字；简体中文（粤语版会另做翻译）；\n'
    '- 专有名词保留原文拉丁拼写（如 Trump、Apple、Nvidia，不写 特朗普/苹果/英伟达）；\n'
    '- 只输出 JSON：{"title": "改写后的标题"}，不要解释。'
)


def _llm_once(user_msg, extra=''):
    payload = {
        'model': AI_MODEL,
        'messages': [
            {'role': 'system', 'content': SYSTEM_PROMPT + (extra or '')},
            {'role': 'user', 'content': user_msg},
        ],
        'temperature': 0.2,
        'max_tokens': 400,
    }
    req = urllib.request.Request(
        AI_BASE_URL,
        data=json.dumps(payload).encode('utf-8'),
        headers={'Authorization': f'Bearer {AI_API_KEY}', 'Content-Type': 'application/json'},
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=AI_TIMEOUT) as r:
        body = json.loads(r.read().decode('utf-8', 'ignore'))
    return body['choices'][0]['message'].get('content') or ''


def _parse_title(content):
    content = (content or '').strip()
    content = re.sub(r'^```(?:json)?\s*|\s*```$', '', content)
    out = None
    try:
        obj = json.loads(content)
        if isinstance(obj, dict):
            out = obj.get('title')
        elif isinstance(obj, list) and obj and isinstance(obj[0], str):
            out = obj[0]
    except Exception:
        m = re.search(r'\{.*"title"\s*:\s*"(.*?)"\s*\}', content, re.S)
        if m:
            out = m.group(1)
    if not out:
        line = content.split('\n')[0].strip()
        if line and len(line) <= 80:
            out = line
    return clean_title(out)


def llm_rewrite(title, context):
    """返回改写后的标题字符串；失败返回 None。"""
    if not AI_API_KEY:
        return None
    user_msg = json.dumps({'title': title, 'context': context[:4000]}, ensure_ascii=False)
    for attempt in range(2):
        extra = '' if attempt == 0 else '\n注意：上一次输出不合格。这次必须是陈述句，不能有问号，且必须含摘要中的具体事实。'
        try:
            content = _llm_once(user_msg, extra)
        except Exception as e:
            print(f'  ⚠️ LLM 失败：{str(e)[:120]}')
            continue
        out = _parse_title(content)
        if out and not _too_suspense(out):
            return out
    return None


def _too_suspense(t):
    """改写结果仍带疑问腔（问号、如何为何怎么）则拒收。"""
    return bool(re.search(r'[?？]|如何|怎样|怎么|为什么|为何', t or ''))


def _fetch_html(url):
    """抓取页面 HTML 文本；失败返回 None。"""
    try:
        req = urllib.request.Request(url, headers={
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/125 Safari/537.36',
            'Accept-Language': 'zh-CN,zh;q=0.9',
        })
        with urllib.request.urlopen(req, timeout=FETCH_TIMEOUT) as r:
            raw = r.read(600000)
        for enc in ('utf-8', 'gb18030', 'gbk'):
            try:
                text = raw.decode(enc)
                if text.count('\ufffd') < 5:
                    return text
            except Exception:
                continue
        return raw.decode('utf-8', 'ignore')
    except Exception as e:
        print(f'  ⚠️ 抓原文失败 {url}: {str(e)[:100]}')
        return None


def fetch_article_text(url):
    """抓原文页面，粗略提取可读正文。失败返回空串。"""
    if not url:
        return ''
    if url.startswith('https:/') and not url.startswith('https://'):
        url = 'https://' + url[len('https:/'):]
    elif url.startswith('http:/') and not url.startswith('http://'):
        url = 'http://' + url[len('http:/'):]
    page = _fetch_html(url)
    if page is None:
        return ''
    # 部分站点（如中山网）页面只是 JS 跳转壳：document.location.href="..."
    m = re.search(r'''document\.location\.href\s*=\s*["']([^"']+)["']''', page)
    if m and len(re.sub(r'\s+', '', re.sub(r'(?s)<[^>]+>', '', page))) < 400:
        target = m.group(1)
        if target.startswith('/'):
            target = url.split('/', 3)[0] + '//' + url.split('/', 3)[2] + target
        page2 = _fetch_html(target)
        if page2:
            page = page2
    text = re.sub(r'(?is)<(script|style|noscript)[^>]*>.*?</\1>', ' ', page)
    text = re.sub(r'(?is)<br\s*/?>|</p>|</div>|</li>|</h\d>', '\n', text)
    text = re.sub(r'(?s)<[^>]+>', ' ', text)
    text = html.unescape(text)
    lines = [re.sub(r'\s+', ' ', l).strip() for l in text.split('\n')]
    lines = [l for l in lines if len(l) >= 12 and not re.match(r'^(var |function |window\.|document\.|//|/\*)', l)]
    # 去重连续重复行（标题/导航重复）
    out, seen = [], set()
    for l in lines:
        if l in seen:
            continue
        seen.add(l)
        out.append(l)
    return '\n'.join(out)[:6000]


def process_news(args, cache, stats):
    data = load_json(args.news_file, None)
    if not isinstance(data, dict):
        print(f'⚠️ 无新闻文件：{args.news_file}')
        return
    articles = data.get('articles') or []
    pending = []
    for a in articles:
        zh = (a.get('zh_title') or '').strip()
        if is_chinese(zh) and is_suspense(zh):
            pending.append(a)
    pending.sort(key=lambda a: a.get('published') or '', reverse=True)
    if args.limit is not None:
        pending = pending[:args.limit]
    print(f'[news] 疑问/悬念式标题 {len(pending)} 条')
    changed = 0
    for a in pending:
        zh = a.get('zh_title') or ''
        context = '\n'.join(x for x in [
            f"原标题：{zh}",
            f"英文原标题：{a.get('title') or ''}",
            f"摘要：{a.get('zh_summary') or a.get('summary') or ''}",
        ] if x.strip())
        key = cache_key('news', str(a.get('id') or ''), zh, context)
        new = cache.get(key)
        if new and _too_suspense(new):
            new = None
        if not new:
            new = llm_rewrite(zh, context)
            if not new:
                stats['failed'] += 1
                continue
            cache[key] = new
            save_cache(args.cache, cache)
        if new and new != zh:
            stats['success'] += 1
            changed += 1
            print(f'  - {zh}')
            print(f'    → {new}')
            if not args.dry_run:
                if 'zh_title_orig' not in a:
                    a['zh_title_orig'] = zh
                a['zh_title'] = new
                # 粤语标题/摘要基于旧标题生成，清空待 translate_yue.py 重译
                a['yue_title'] = ''
                a['yue_summary'] = ''
        else:
            stats['skipped'] += 1
    if changed and not args.dry_run:
        for path in (Path(args.news_file), ROOT / 'docs' / 'data' / 'news.json'):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(data, ensure_ascii=False, indent=2), 'utf-8')
            print(f'已写回：{path}')


def process_gba(args, cache, stats):
    data = load_json(args.gba_file, None)
    if not isinstance(data, dict):
        print(f'⚠️ 无 gba 文件：{args.gba_file}')
        return
    articles = data.get('articles') or []
    pending = []
    for a in articles:
        title = (a.get('zh_title') or a.get('title') or '').strip()
        if is_chinese(title) and is_suspense(title):
            pending.append(a)
    pending.sort(key=lambda a: a.get('published') or '', reverse=True)
    if args.limit is not None:
        pending = pending[:args.limit]
    print(f'[gba] 疑问/悬念式标题 {len(pending)} 条')
    changed = 0
    for a in pending:
        orig = (a.get('title') or '').strip()
        zh_cur = (a.get('zh_title') or '').strip()
        title = zh_cur or orig
        # 已有改写结果（zh_title 已非疑问式）则跳过
        if zh_cur and not is_suspense(zh_cur):
            stats['skipped'] += 1
            continue
        ctx_key = cache_key('gba', str(a.get('id') or a.get('url') or ''), title, '')
        new = cache.get(ctx_key)
        if not new:
            body = fetch_article_text(a.get('url') or '')
            if len(body) < 80:
                print(f'  ⚠️ 正文太短，跳过：{title[:40]}')
                stats['failed'] += 1
                continue
            new = llm_rewrite(title, f'原标题：{title}\n正文：\n{body}')
            if not new:
                stats['failed'] += 1
                continue
            cache[ctx_key] = new
            save_cache(args.cache, cache)
        if new and new != title:
            stats['success'] += 1
            changed += 1
            print(f'  - {title}')
            print(f'    → {new}')
            if not args.dry_run:
                a['zh_title'] = new
        else:
            stats['skipped'] += 1
    if changed and not args.dry_run:
        for path in (Path(args.gba_file), ROOT / 'docs' / 'data' / 'gba_news.json'):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(data, ensure_ascii=False, indent=2), 'utf-8')
            print(f'已写回：{path}')


def main():
    ap = argparse.ArgumentParser(description='把疑问/悬念式标题改写为直接给结论的陈述句')
    ap.add_argument('--source', choices=['news', 'gba', 'all'], default='all')
    ap.add_argument('--limit', type=int, default=None)
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--news-file', default=str(NEWS_FILE))
    ap.add_argument('--gba-file', default=str(GBA_FILE))
    ap.add_argument('--cache', default=str(CACHE_FILE))
    args = ap.parse_args()

    cache = load_cache(args.cache)
    stats = {'success': 0, 'failed': 0, 'skipped': 0}
    try:
        if args.source in ('news', 'all'):
            process_news(args, cache, stats)
        if args.source in ('gba', 'all'):
            process_gba(args, cache, stats)
    finally:
        if not args.dry_run:
            save_cache(args.cache, cache)
    print(f"完成：改写 {stats['success']}，失败 {stats['failed']}，跳过 {stats['skipped']}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
