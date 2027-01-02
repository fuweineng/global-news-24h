#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""为 data/news.json 中缺少可用简体中文摘要的文章补齐 zh_summary。

用法（需要 AI_API_KEY，可先 source /root/global-news/.ai.env）：
    python3 src/backfill_summaries.py [--file PATH] [--limit N] [--dry-run] [--cache PATH]

说明：
- 只新增/更新每篇文章的 zh_summary，其他字段原样保留。
- 需要生成的条件：zh_summary 为空，或不是中文（少于 2 个汉字）。
- 源文本：优先 summary（英文/原文），没有则 zh_title / title。
- 缓存 data/zh_summary_cache.json：key = sha1(id + '|' + sha1(输入文本))，value = zh_summary；
  命中缓存直接写回、跳过 LLM；每批后写缓存，防中断丢失。
- 批量 10 条调用 OpenAI 兼容 /v1/chat/completions；失败重试一次，再失败跳过并保留原值。
- 写回目标文件；当目标是 data/news.json 时同步 docs/data/news.json。
- 幂等，可重复运行。
"""
import argparse
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT = SCRIPT_DIR.parent

DEFAULT_FILE = ROOT / 'data' / 'news.json'
DEFAULT_DOCS_FILE = ROOT / 'docs' / 'data' / 'news.json'
DEFAULT_CACHE = ROOT / 'data' / 'zh_summary_cache.json'

AI_API_KEY = os.environ.get('AI_API_KEY') or os.environ.get('DASHSCOPE_API_KEY') or ''
AI_BASE_URL = os.environ.get('AI_BASE_URL') or 'http://127.0.0.1:3425/v1/chat/completions'
AI_MODEL = os.environ.get('AI_MODEL') or 'group/orchestra'
AI_TIMEOUT = int(os.environ.get('AI_TIMEOUT') or '240')

BATCH_SIZE = 10
SUMMARY_MAX_CHARS = 80

SYSTEM_PROMPT = (
    '你是中文新闻编辑。\n'
    '请用简体中文为每条新闻写 1–2 句客观摘要，不超过 80 字。\n'
    '必须遵守：\n'
    '1. 只陈述原文事实，不加评论、推测或夸张，不增删原文没有的事实或数字。\n'
    '2. 专有名词用原文拉丁拼写（如 Trump、Apple、Nvidia），'
    '不要写成中文音译（如 特朗普、苹果、英伟达）。\n'
    '3. 中文与拉丁专名之间加半角空格（如 Trump 宣布、Apple 推出）。\n'
    '4. 不要输出「摘要：」或「摘要:」前缀。\n'
    '5. 只输出要求的 JSON，不要 markdown code fence，不要任何解释或前言。\n'
)


def is_chinese(text):
    """判断文本是否为可用中文：至少含 2 个汉字。"""
    if not text or not isinstance(text, str):
        return False
    return sum(1 for c in text if '\u4e00' <= c <= '\u9fff') >= 2


def endpoint_url(url):
    url = url.strip()
    if url.endswith('/chat/completions'):
        return url
    return url.rstrip('/') + '/chat/completions'


def has_usable_zh_summary(article):
    return is_chinese((article.get('zh_summary') or '').strip())


def source_text(article):
    """源文本：summary 优先；没有则 zh_title / title。"""
    summary = ' '.join(str(article.get('summary') or '').split())
    if summary:
        return summary
    zh_title = ' '.join(str(article.get('zh_title') or '').split())
    if zh_title:
        return zh_title
    title = ' '.join(str(article.get('title') or '').split())
    return title


def source_title(article):
    title = ' '.join(str(article.get('title') or '').split())
    if title:
        return title
    zh_title = ' '.join(str(article.get('zh_title') or '').split())
    return zh_title


def article_ident(article):
    return str(article.get('id') or article.get('link') or '')


def cache_key(article, text):
    text_sha1 = hashlib.sha1((text or '').encode('utf-8')).hexdigest()
    raw = article_ident(article) + '|' + text_sha1
    return hashlib.sha1(raw.encode('utf-8')).hexdigest()


def clean_model_output(text):
    if not text:
        return ''
    if not isinstance(text, str):
        text = str(text)
    text = re.sub(r'\ufeff', '', text, flags=re.S | re.I)
    return text.strip()


def strip_summary_prefix(text):
    text = clean_model_output(text)
    text = re.sub(r'^\s*(?:摘要|summary|zh_summary)\s*[:：]\s*', '', text, flags=re.I)
    return text.strip().strip('"“”').strip()


def normalize_summary(text):
    """清理标题/引号/前缀，并硬限制 ≤80 字。"""
    text = strip_summary_prefix(text)
    text = ' '.join(text.split())
    if len(text) > SUMMARY_MAX_CHARS:
        text = text[:SUMMARY_MAX_CHARS].rstrip()
    return text


def extract_json_candidates(text):
    """从模型输出中提取可能的 JSON 结构（容忍 markdown code fence、多余文字）。"""
    raw = clean_model_output(text)
    candidates = []
    for m in re.finditer(r'```(?:json|JSON)?\s*([\s\S]*?)```', raw):
        block = m.group(1).strip()
        if block:
            candidates.append(block)
    candidates.append(raw)

    out = []
    for c in candidates:
        c = c.strip()
        if not c:
            continue
        try:
            out.append(json.loads(c))
        except Exception:
            pass
        for open_ch, close_ch in (('[', ']'), ('{', '}')):
            start = c.find(open_ch)
            end = c.rfind(close_ch)
            if start != -1 and end > start:
                frag = c[start:end + 1]
                try:
                    out.append(json.loads(frag))
                except Exception:
                    pass
    return out


VALUE_KEYS = ('zh_summary', 'summary', 'text', 'value', 'result', 'content')


def parse_batch_response(text):
    """返回 {local_index: zh_summary}；解析失败返回 {}。"""
    result = {}
    for obj in extract_json_candidates(text):
        items = None
        if isinstance(obj, list):
            items = obj
        elif isinstance(obj, dict):
            for key in ('results', 'items', 'data', 'summaries', 'output'):
                if isinstance(obj.get(key), list):
                    items = obj[key]
                    break
            if items is None:
                items = [obj]
        if not isinstance(items, list) or not items:
            continue
        got_here = {}
        for pos, item in enumerate(items):
            if isinstance(item, str):
                val = normalize_summary(item)
                if val:
                    got_here[pos] = val
                continue
            if not isinstance(item, dict):
                continue
            idx = None
            for k in ('index', 'i', 'idx', 'id'):
                if k in item:
                    try:
                        idx = int(item[k])
                        break
                    except (TypeError, ValueError):
                        pass
            if idx is None:
                idx = pos
            val = None
            for k in VALUE_KEYS:
                if isinstance(item.get(k), str) and item[k].strip():
                    val = normalize_summary(item[k])
                    break
            if val:
                got_here[idx] = val
        if got_here:
            result.update(got_here)
            break
    return result


def parse_single_response(text):
    """单条兜底解析：优先 JSON 对象/数组，否则接受纯文本行。"""
    for obj in extract_json_candidates(text):
        if isinstance(obj, dict):
            for k in VALUE_KEYS:
                if isinstance(obj.get(k), str) and obj[k].strip():
                    return normalize_summary(obj[k])
        elif isinstance(obj, list):
            for item in obj:
                if isinstance(item, str) and item.strip():
                    return normalize_summary(item)
                if isinstance(item, dict):
                    for k in VALUE_KEYS:
                        if isinstance(item.get(k), str) and item[k].strip():
                            return normalize_summary(item[k])
    raw = clean_model_output(text)
    raw = re.sub(r'```[a-zA-Z]*', '', raw).replace('```', '').strip()
    raw = raw.strip().strip('"“”')
    if raw and not raw.startswith(('{', '[')):
        raw = raw.split('\n')[0].strip()
        val = normalize_summary(raw)
        if val and len(val) > 1:
            return val
    return ''


def llm_chat(user_prompt):
    """调用 OpenAI 兼容 /v1/chat/completions，返回 assistant 文本；失败抛异常。"""
    payload = {
        'model': AI_MODEL,
        'messages': [
            {'role': 'system', 'content': SYSTEM_PROMPT},
            {'role': 'user', 'content': user_prompt},
        ],
        'temperature': 0.2,
    }
    data = json.dumps(payload, ensure_ascii=False).encode('utf-8')
    url = endpoint_url(AI_BASE_URL)
    req = urllib.request.Request(
        url,
        data=data,
        headers={
            'Content-Type': 'application/json',
            'Authorization': f'Bearer {AI_API_KEY}',
        },
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=AI_TIMEOUT) as resp:
            body = resp.read().decode('utf-8', errors='replace')
    except urllib.error.HTTPError as exc:
        detail = ''
        try:
            detail = exc.read().decode('utf-8', errors='replace')[:300]
        except Exception:
            pass
        raise RuntimeError(f'HTTP {exc.code}: {detail}')
    try:
        obj = json.loads(body)
    except Exception as exc:
        raise RuntimeError(f'响应非 JSON: {body[:200]}') from exc
    choices = obj.get('choices') or []
    if not choices:
        raise ValueError(f'响应无 choices: {body[:200]}')
    msg = choices[0].get('message') or {}
    content = msg.get('content')
    if isinstance(content, list):
        content = ''.join(
            part.get('text', '') if isinstance(part, dict) else str(part)
            for part in content
        )
    if not content or not str(content).strip():
        raise ValueError('响应 content 为空')
    return str(content)


def make_batch_prompt(chunk):
    """chunk: [(pos, title, text)]"""
    inputs = [
        {'index': i, 'title': title, 'text': text}
        for i, (_, title, text) in enumerate(chunk)
    ]
    return (
        '请为以下新闻写简体中文摘要（每条 1–2 句，≤80 字，客观，只陈述原文事实；'
        '专有名词保留原文拉丁拼写；不要加「摘要：」前缀）。\n'
        '输入：\n' + json.dumps(inputs, ensure_ascii=False, indent=2) + '\n\n'
        '只输出 JSON 数组，每项格式：{"index": 原 index, "zh_summary": "简体中文摘要"}。'
    )


def make_single_prompt(title, text):
    return (
        '请为以下新闻写简体中文摘要（1–2 句，≤80 字，客观，只陈述原文事实；'
        '专有名词保留原文拉丁拼写；不要加「摘要：」前缀）。\n'
        f'标题：{title}\n正文：{text}\n\n'
        '只输出 JSON 对象，格式：{"zh_summary": "简体中文摘要"}。'
    )


def generate_batch(chunk, cache_path, cache, dry_run):
    """处理一批 [(pos, title, text)]，返回 {pos: zh_summary}。

    - 批量调用一次；失败或缺失项时整批/缺失项再试一次；
    - 仍失败则逐条各重试一次；
    - 每批后保存缓存。
    """
    if not chunk:
        return {}
    result = {}

    def merge_parsed(parsed):
        for local_idx, val in parsed.items():
            if 0 <= local_idx < len(chunk) and val:
                result[chunk[local_idx][0]] = val

    # 第一次批量
    try:
        content = llm_chat(make_batch_prompt(chunk))
        merge_parsed(parse_batch_response(content))
    except Exception as exc:
        print(f'  [batch] 首次失败：{exc}')

    # 缺失项：重试一次批量
    if len(result) < len(chunk):
        remaining = [c for c in chunk if c[0] not in result]
        if remaining:
            # 仅针对缺失项重发批量（小批）
            sub = [(i, c[1], c[2]) for i, c in enumerate(remaining)]
            try:
                content = llm_chat(make_batch_prompt(sub))
                parsed = parse_batch_response(content)
                for local_idx, val in parsed.items():
                    if 0 <= local_idx < len(sub) and val:
                        result[sub[local_idx][0]] = val
            except Exception as exc:
                print(f'  [batch-retry] 失败：{exc}')

    # 仍缺失：逐条各重试一次
    missing = [c for c in chunk if c[0] not in result]
    for pos, title, text in missing:
        try:
            content = llm_chat(make_single_prompt(title, text))
            val = parse_single_response(content)
            if val:
                result[pos] = val
            else:
                print(f'  [single] 解析失败 pos={pos}: {clean_model_output(content)[:120]!r}')
        except Exception as exc:
            print(f'  [single] 调用失败 pos={pos}: {exc}')

    # 每批后写缓存（缓存以 key 存储，调用方在保存时补充）
    if result and not dry_run:
        for pos, _, _ in chunk:
            val = result.get(pos)
            if val:
                key = chunk_key_map.get(pos)
                if key:
                    cache[key] = val
        save_cache(cache_path, cache)
    return result


# 批次内 pos -> cache key 的映射（由 main 填充使用）
chunk_key_map = {}


def load_cache(path):
    try:
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
        if isinstance(data, dict):
            return data
    except FileNotFoundError:
        pass
    except Exception as exc:
        print(f'[warn] 读取缓存失败（忽略旧缓存）：{exc}')
    return {}


def atomic_write_json(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + f'.tmp.{os.getpid()}')
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')
    os.replace(tmp, path)


def save_cache(path, cache):
    atomic_write_json(path, cache)


def main():
    parser = argparse.ArgumentParser(description='补齐简体中文摘要 zh_summary')
    parser.add_argument('--file', default=str(DEFAULT_FILE), help='要处理的数据 JSON 文件（默认 data/news.json）')
    parser.add_argument('--limit', type=int, default=None, help='限制本轮用 LLM 处理多少条缺失摘要的文章')
    parser.add_argument('--dry-run', action='store_true', help='不写回文件（也不保存缓存）')
    parser.add_argument('--cache', default=str(DEFAULT_CACHE), help='缓存文件路径（默认 data/zh_summary_cache.json）')
    args = parser.parse_args()

    if not AI_API_KEY:
        print('错误：未设置 AI_API_KEY（可 source /root/global-news/.ai.env）', file=sys.stderr)
        return 1

    target = Path(args.file)
    if not target.is_absolute():
        target = (Path.cwd() / target).resolve()
    if not target.exists():
        print(f'错误：文件不存在 {target}', file=sys.stderr)
        return 1

    cache_path = Path(args.cache)
    if not cache_path.is_absolute():
        cache_path = (Path.cwd() / cache_path).resolve()

    with open(target, encoding='utf-8') as f:
        data = json.load(f)
    if isinstance(data, dict) and isinstance(data.get('articles'), list):
        articles = data['articles']
    elif isinstance(data, list):
        articles = data
    else:
        print(f'错误：无法识别新闻 JSON 结构（需要含 articles 列表）：{target}', file=sys.stderr)
        return 1

    cache = load_cache(cache_path)
    counts = {'success': 0, 'cached': 0, 'skipped': 0, 'failed': 0, 'deferred': 0}
    pending = []  # dicts: pos, article, key, title, text

    for pos, article in enumerate(articles):
        if not isinstance(article, dict):
            continue
        if has_usable_zh_summary(article):
            counts['skipped'] += 1
            continue
        text = source_text(article)
        if not text:
            counts['failed'] += 1
            continue
        key = cache_key(article, text)
        cached = cache.get(key)
        if isinstance(cached, str) and is_chinese(cached.strip()):
            val = normalize_summary(cached)
            if val and is_chinese(val):
                if not args.dry_run:
                    article['zh_summary'] = val
                counts['success'] += 1
                counts['cached'] += 1
                continue
        pending.append({
            'pos': pos,
            'article': article,
            'key': key,
            'title': source_title(article),
            'text': text,
        })

    total = len(articles)
    if args.limit is not None and args.limit >= 0:
        limited = pending[:args.limit]
        counts['deferred'] = len(pending) - len(limited)
        pending = limited

    print(f'文件：{target}')
    print(f'文章总数：{total}，待补（需 LLM）：{len(pending)}，缓存命中：{counts["cached"]}，'
          f'已有中文摘要跳过：{counts["skipped"]}'
          + (f'，因 --limit 延后：{counts["deferred"]}' if counts['deferred'] else ''))
    print(f'模型：{AI_MODEL}，端点：{endpoint_url(AI_BASE_URL)}，预算超时：{AI_TIMEOUT}s')

    # 分组成批：每批最多 10 条
    global chunk_key_map
    chunk_key_map = {p['pos']: p['key'] for p in pending}
    chunks = [pending[i:i + BATCH_SIZE] for i in range(0, len(pending), BATCH_SIZE)]

    for bi, chunk in enumerate(chunks, 1):
        group = [(p['pos'], p['title'], p['text']) for p in chunk]
        got = generate_batch(group, cache_path, cache, args.dry_run)
        for p in chunk:
            val = got.get(p['pos'])
            if val and is_chinese(val):
                if not args.dry_run:
                    p['article']['zh_summary'] = val
                counts['success'] += 1
            else:
                counts['failed'] += 1
                print(f'  [失败] id={p["article"].get("id")} 未生成中文摘要，保留原值')
        print(f'[批次 {bi}/{len(chunks)}] {len(got)}/{len(chunk)} 成功')

    if args.dry_run:
        print('--dry-run：未写回文件、未保存缓存')
    else:
        if counts['success']:
            atomic_write_json(target, data)
            print(f'已写回：{target}')
            if target == DEFAULT_FILE.resolve():
                atomic_write_json(DEFAULT_DOCS_FILE, data)
                print(f'已同步：{DEFAULT_DOCS_FILE}')
        if pending:
            save_cache(cache_path, cache)
            print(f'缓存已保存：{cache_path}（{len(cache)} 条）')

    print(f'本轮统计：待补 {len(pending)}、成功 {counts["success"]}（缓存命中 {counts["cached"]}）、'
          f'失败 {counts["failed"]}、已有跳过 {counts["skipped"]}'
          + (f'、延后 {counts["deferred"]}' if counts['deferred'] else ''))
    return 0


if __name__ == '__main__':
    sys.exit(main())
