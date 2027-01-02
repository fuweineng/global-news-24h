#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""为 data/news.json 生成繁體粵語標題/摘要（yue_title / yue_summary）。

用法（需要 AI_API_KEY，可先 source /root/global-news/.ai.env）：
    python3 src/translate_yue.py [--file PATH] [--limit N] [--dry-run]

说明：
- 只新增/更新每篇文章的 yue_title、yue_summary，其他字段原样保留。
- 读取 data/yue_cache.json 缓存（key = sha1(article_id + '|' + 源文本)），
  命中缓存直接写回；幂等。
- 写回 --file 指定的文件；当目标是 data/news.json 时同步 docs/data/news.json。
- 失败保留旧值，不写空字符串。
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
DEFAULT_CACHE = ROOT / 'data' / 'yue_cache.json'
GLOSSARY_PATH = SCRIPT_DIR / 'glossary_yue.json'

AI_API_KEY = os.environ.get('AI_API_KEY') or os.environ.get('DASHSCOPE_API_KEY') or ''
AI_BASE_URL = os.environ.get('AI_BASE_URL') or 'http://127.0.0.1:3425/v1/chat/completions'
AI_MODEL = os.environ.get('AI_MODEL') or 'group/orchestra'
AI_TIMEOUT = int(os.environ.get('AI_TIMEOUT') or '240')

TITLE_BATCH = 20
SUMMARY_BATCH = 10
SUMMARY_MAX_CHARS = 80


def is_chinese(text):
    """检测字符串是否以中文为主。"""
    if not text:
        return False
    cjk = sum(1 for c in text if '\u4e00' <= c <= '\u9fff')
    return cjk > len(text) * 0.3


def endpoint_url(url):
    url = url.strip()
    if url.endswith('/chat/completions'):
        return url
    return url.rstrip('/') + '/chat/completions'


def load_glossary():
    try:
        with open(GLOSSARY_PATH, encoding='utf-8') as f:
            return json.load(f)
    except Exception as exc:  # 词表缺失不致命，回退到内置核心规则
        print(f'[warn] 读取 glossary 失败：{exc}；使用内置规则')
        return {}


def build_system_prompt(glossary):
    terms = glossary.get('terms') or []
    patterns = glossary.get('patterns') or []
    original_names = glossary.get('original_names') or []

    term_pairs = []
    for t in terms:
        if isinstance(t, dict) and t.get('zh') and t.get('yue'):
            term_pairs.append(f"{t['zh']}→{t['yue']}")
    seen = set(term_pairs)
    for p in patterns:
        if isinstance(p, dict) and p.get('zh') and p.get('yue'):
            pair = f"{p['zh']}→{p['yue']}"
            if pair not in seen:
                seen.add(pair)
                term_pairs.append(pair)

    proper_pairs = []
    place_pairs = []
    for item in original_names:
        if not isinstance(item, dict):
            continue
        zh = item.get('zh')
        orig = item.get('original')
        if not zh or not orig:
            continue
        if item.get('category') == 'place':
            place_pairs.append(f'{zh}→{orig}')
        else:
            proper_pairs.append(f'{zh}→{orig}')

    keep_original = [x for x in (glossary.get('keep_original') or []) if isinstance(x, str)]

    lines = []
    lines.append(
        '你是香港新聞編輯，負責把全球新聞改寫成繁體粵語版本。\n'
        '\n'
        '【必須遵守的規則】\n'
        '1. 一律使用繁體字，港式書面粵語新聞語氣（例如：嘅、咗、係、唔、冇、喺、嚟、哋、佢、佢哋、我哋、'
        '點解、乜嘢、呢度、嗰度、而家、聽日、尋日）。保持新聞莊重，少用口語語氣詞。\n'
        '2. 中立、客觀、不誇張、不加評論、不推測、不給建議或行動指引；不增刪事實，不加入原文沒有的數字、'
        '引語或背景。\n'
        '3. 專有名詞保留原文拉丁拼寫：人名（Trump、Biden、Putin、Xi Jinping、Zelensky、Netanyahu）、'
        '公司（Apple、Nvidia、Microsoft、Tesla、Amazon、OpenAI）、機構（UN、NATO、EU、WTO、WHO、Fed）、'
        '科技產品（iPhone、ChatGPT、Windows）等，直接寫拉丁原文，不要寫成中文音譯（例如寫 Trump，'
        '不要寫特朗普）。\n'
        '4. 地名及已高度通行的品牌/宗教文化譯名，用粵語通行譯法保留中文（例如：紐約、倫敦、東京、巴黎、'
        '香港、北京、廣州、米芝蓮、凌志、平治、福士、石橋）。\n'
        '5. 中文與拉丁專名之間加半角空格（例：Trump 宣佈、Apple 推出）。\n'
        '6. 只輸出要求的 JSON，不要 markdown code fence，不要任何解釋或前言。\n'
    )
    lines.append('【風格示例】\n'
                 '- 標題：特朗普宣布对欧盟加征新关税 → Trump 宣佈對歐盟加徵新關稅\n'
                 '- 標題：米其林发布2027年香港餐厅指南 → 米芝蓮公佈2027年香港餐廳指南\n'
                 '- 標題：Nvidia unveils new AI chip for data centers → Nvidia 推出新一代數據中心 AI 晶片\n'
                 '- 摘要：特朗普周二表示，美国将对来自欧盟的进口商品加征新关税，措施将于下月生效。'
                 ' → Trump 週二表示，美國將對歐盟進口商品加徵新關稅，措施下月生效。\n')
    if term_pairs:
        lines.append('【粵語詞彙/虛詞對照（普通話→粵語，翻譯時優先採用）】\n' + '、'.join(term_pairs) + '\n')
    if proper_pairs:
        lines.append('【專有名詞→原文拉丁拼寫（必須使用右側原文）】\n' + '、'.join(proper_pairs) + '\n')
    if place_pairs:
        lines.append('【地名→粵語通行中文寫法】\n' + '、'.join(place_pairs) + '\n')
    if keep_original:
        lines.append('【保持原文的專名】\n' + ', '.join(keep_original) + '\n')
    return '\n'.join(lines)


def clean_model_output(text):
    if not text:
        return ''
    if not isinstance(text, str):
        text = str(text)
    text = re.sub(r'', '', text, flags=re.S | re.I)
    return text.strip()


def extract_json_candidates(text):
    """从模型输出中提取可能的 JSON 结构（容忍 markdown code fence）。"""
    raw = clean_model_output(text)
    candidates = []

    # 1) code fence 内的内容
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
        # 2) 截取最外层数组/对象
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


KEY_INDEX = ('index', 'i', 'id', 'idx')
KEY_TITLE = ('yue_title', 'title', 'text', 'value', 'result', 'translation', 'content')
KEY_SUMMARY = ('yue_summary', 'summary', 'text', 'value', 'result', 'translation', 'content')


def parse_batch_response(text, kind):
    """返回 {chunk_local_index: translated_text}；解析失败返回 {}。"""
    index_keys = KEY_INDEX
    value_keys = KEY_TITLE if kind == 'title' else KEY_SUMMARY
    result = {}
    for obj in extract_json_candidates(text):
        items = None
        if isinstance(obj, list):
            items = obj
        elif isinstance(obj, dict):
            for key in ('results', 'items', 'data', 'translations', 'output'):
                if isinstance(obj.get(key), list):
                    items = obj[key]
                    break
            if items is None:
                # 单个对象也可能是 {"index":0,"yue_title":"..."}
                items = [obj]
        if not isinstance(items, list) or not items:
            continue
        got_here = {}
        for pos, item in enumerate(items):
            if isinstance(item, str):
                val = item.strip()
                if val:
                    got_here[pos] = val
                continue
            if not isinstance(item, dict):
                continue
            idx = None
            for k in index_keys:
                if k in item:
                    try:
                        idx = int(item[k])
                        break
                    except (TypeError, ValueError):
                        pass
            if idx is None:
                idx = pos
            val = None
            for k in value_keys:
                if k in item and isinstance(item[k], str) and item[k].strip():
                    val = item[k].strip()
                    break
            if val:
                got_here[idx] = val
        if got_here:
            result.update(got_here)
            break
    return result


def parse_single_response(text, kind):
    """单条兜底解析：优先 JSON 对象/数组，否则接受纯文本行。"""
    val_keys = KEY_TITLE if kind == 'title' else KEY_SUMMARY
    for obj in extract_json_candidates(text):
        if isinstance(obj, dict):
            for k in val_keys:
                if isinstance(obj.get(k), str) and obj[k].strip():
                    return obj[k].strip()
        elif isinstance(obj, list):
            for item in obj:
                if isinstance(item, str) and item.strip():
                    return item.strip()
                if isinstance(item, dict):
                    for k in val_keys:
                        if isinstance(item.get(k), str) and item[k].strip():
                            return item[k].strip()
    raw = clean_model_output(text)
    raw = re.sub(r'```[a-zA-Z]*', '', raw).replace('```', '').strip()
    raw = raw.strip().strip('"“”')
    if raw and not raw.startswith(('{', '[')):
        raw = raw.split('\n')[0].strip()
        # 去掉可能的“yue_title:”前缀
        raw = re.sub(r'^(yue_title|yue_summary|title|summary)\s*[:：]\s*', '', raw, flags=re.I)
        if raw and len(raw) > 1:
            return raw.strip('"“”')
    return ''


def llm_chat(system_prompt, user_prompt, retries=2):
    """调用 OpenAI 兼容 /v1/chat/completions，返回 assistant 文本；失败抛异常。"""
    payload = {
        'model': AI_MODEL,
        'messages': [
            {'role': 'system', 'content': system_prompt},
            {'role': 'user', 'content': user_prompt},
        ],
        'temperature': 0.2,
    }
    data = json.dumps(payload, ensure_ascii=False).encode('utf-8')
    url = endpoint_url(AI_BASE_URL)
    last_err = None
    for attempt in range(1, retries + 2):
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
            obj = json.loads(body)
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
        except urllib.error.HTTPError as exc:
            detail = ''
            try:
                detail = exc.read().decode('utf-8', errors='replace')[:300]
            except Exception:
                pass
            last_err = f'HTTP {exc.code}: {detail}'
        except Exception as exc:
            last_err = f'{type(exc).__name__}: {exc}'
        if attempt <= retries:
            print(f'  [retry {attempt}] LLM 调用失败（{last_err}），稍后重试')
            time.sleep(1.5 * attempt)
    raise RuntimeError(last_err or 'LLM 调用失败')


def make_title_user_prompt(chunk):
    inputs = [{'index': i, 'text': text} for i, (_, text) in enumerate(chunk)]
    return (
        '請把以下新聞標題改寫為繁體粵語標題（精簡、客觀、不誇張、不加句號；'
        '專有名詞保留原文拉丁拼寫；不增刪事實）。\n'
        '輸入：\n' + json.dumps(inputs, ensure_ascii=False, indent=2) + '\n\n'
        '只輸出 JSON 數組，每項格式：{"index": 原 index, "yue_title": "繁體粵語標題"}。'
    )


def make_summary_user_prompt(chunk):
    inputs = [{'index': i, 'text': text} for i, (_, text) in enumerate(chunk)]
    return (
        f'請把以下新聞摘要改寫為繁體粵語摘要（{SUMMARY_MAX_CHARS} 字以內，客觀撮要、不誇張、'
        '不增刪事實、不加評論；若原文是英文，直接寫成繁體粵語；專有名詞保留原文拉丁拼寫）。\n'
        '輸入：\n' + json.dumps(inputs, ensure_ascii=False, indent=2) + '\n\n'
        '只輸出 JSON 數組，每項格式：{"index": 原 index, "yue_summary": "繁體粵語摘要"}。'
    )


def make_single_user_prompt(text, kind):
    if kind == 'title':
        return (
            '請把以下新聞標題改寫為繁體粵語標題（精簡、客觀、不誇張、不加句號；'
            '專有名詞保留原文拉丁拼寫；不增刪事實）。\n'
            f'原文：{text}\n\n'
            '只輸出 JSON 對象，格式：{"yue_title": "繁體粵語標題"}。'
        )
    return (
        f'請把以下新聞摘要改寫為繁體粵語摘要（{SUMMARY_MAX_CHARS} 字以內，客觀撮要、不誇張、'
        '不增刪事實、不加評論；若原文是英文，直接寫成繁體粵語；專有名詞保留原文拉丁拼寫）。\n'
        f'原文：{text}\n\n'
        '只輸出 JSON 對象，格式：{"yue_summary": "繁體粵語摘要"}。'
    )


def translate_batch(system_prompt, chunk, kind):
    """翻译一批 [(article_pos, text)]，返回 {article_pos: translation}。"""
    if not chunk:
        return {}
    prompt_fn = make_title_user_prompt if kind == 'title' else make_summary_user_prompt
    result = {}
    try:
        content = llm_chat(system_prompt, prompt_fn(chunk))
        parsed = parse_batch_response(content, kind)
        for local_idx, val in parsed.items():
            if 0 <= local_idx < len(chunk) and val:
                result[chunk[local_idx][0]] = val
    except Exception as exc:
        print(f'  [{kind}] 批量调用失败：{exc}')

    # 缺失项逐条兜底
    missing = [(pos, text) for pos, text in chunk if pos not in result]
    for pos, text in missing:
        try:
            content = llm_chat(system_prompt, make_single_user_prompt(text, kind), retries=1)
            val = parse_single_response(content, kind)
            if val:
                result[pos] = val
            else:
                print(f'  [{kind}] 逐条解析失败 pos={pos}: {clean_model_output(content)[:120]!r}')
        except Exception as exc:
            print(f'  [{kind}] 逐条调用失败 pos={pos}: {exc}')
    return result


def source_texts(article):
    zh_title = article.get('zh_title') or ''
    title = article.get('title') or ''
    src_title = zh_title if is_chinese(zh_title) else title
    src_title = ' '.join(str(src_title).split())

    zh_summary = article.get('zh_summary') or ''
    summary = article.get('summary') or ''
    # 中英混排的中文摘要（如「Draper 伤后…缺席 Australian Open」）可能过不了 is_chinese 的占比阈值；
    # 只要含汉字就用它，避免 summary 为空时整条摘要被跳过。
    src_summary = zh_summary if (is_chinese(zh_summary) or any('\u4e00' <= c <= '\u9fff' for c in zh_summary)) else summary
    src_summary = ' '.join(str(src_summary).split())
    return src_title, src_summary


def cache_key(article, src_title, src_summary):
    ident = str(article.get('id') or article.get('link') or '')
    raw = ident + '|' + src_title + '\n' + src_summary
    return hashlib.sha1(raw.encode('utf-8')).hexdigest()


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
    parser = argparse.ArgumentParser(description='生成繁體粵語標題/摘要（yue_title / yue_summary）')
    parser.add_argument('--file', default=str(DEFAULT_FILE), help='要處理的新聞 JSON 文件（默認 data/news.json）')
    parser.add_argument('--limit', type=int, default=None, help='限制本輪用 LLM 處理的文章條數')
    parser.add_argument('--dry-run', action='store_true', help='不寫回文件（也不保存緩存）')
    parser.add_argument('--cache', default=str(DEFAULT_CACHE), help='緩存文件路徑（默認 data/yue_cache.json）')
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

    glossary = load_glossary()
    system_prompt = build_system_prompt(glossary)
    cache = load_cache(cache_path)

    counts = {'success': 0, 'cached': 0, 'skipped': 0, 'failed': 0, 'partial': 0}
    pending = []  # dicts: pos, article, key, src_title, src_summary

    for pos, article in enumerate(articles):
        if not isinstance(article, dict):
            continue
        src_title, src_summary = source_texts(article)
        key = cache_key(article, src_title, src_summary)
        if key in cache and isinstance(cache[key], dict):
            cached = cache[key]
            c_title = (cached.get('yue_title') or '').strip()
            c_summary = (cached.get('yue_summary') or '').strip()
            if c_title:
                same = (
                    (article.get('yue_title') or '') == c_title
                    and ((not c_summary) or (article.get('yue_summary') or '') == c_summary)
                )
                if same:
                    counts['skipped'] += 1
                else:
                    if not args.dry_run:
                        article['yue_title'] = c_title
                        if c_summary:
                            article['yue_summary'] = c_summary
                    counts['success'] += 1
                    counts['cached'] += 1
                continue
        pending.append({
            'pos': pos,
            'article': article,
            'key': key,
            'src_title': src_title,
            'src_summary': src_summary,
        })

    total_articles = len(articles)
    if args.limit is not None and args.limit >= 0:
        limited = pending[:args.limit]
        deferred = len(pending) - len(limited)
        pending = limited
    else:
        deferred = 0

    print(f'文件：{target}')
    print(f'文章总数：{total_articles}，本轮待翻译（LLM）：{len(pending)}，缓存命中已处理：{counts["cached"]}，'
          f'已是最新跳过：{counts["skipped"]}' + (f'，因 --limit 延后：{deferred}' if deferred else ''))
    print(f'模型：{AI_MODEL}，端点：{endpoint_url(AI_BASE_URL)}，预算超时：{AI_TIMEOUT}s')

    results = {}  # article pos -> {'yue_title':..., 'yue_summary':...}

    if pending:
        # 标题阶段：每批 20 条
        title_items = [(p['pos'], p['src_title']) for p in pending if p['src_title']]
        title_chunks = [title_items[i:i + TITLE_BATCH] for i in range(0, len(title_items), TITLE_BATCH)]
        for bi, chunk in enumerate(title_chunks, 1):
            got = translate_batch(system_prompt, chunk, 'title')
            for pos, val in got.items():
                results.setdefault(pos, {})['yue_title'] = val
            print(f'[标题] 批次 {bi}/{len(title_chunks)}：{len(got)}/{len(chunk)} 成功')

        # 摘要阶段：每批 10 条
        summary_items = [(p['pos'], p['src_summary']) for p in pending if p['src_summary']]
        summary_chunks = [summary_items[i:i + SUMMARY_BATCH] for i in range(0, len(summary_items), SUMMARY_BATCH)]
        for bi, chunk in enumerate(summary_chunks, 1):
            got = translate_batch(system_prompt, chunk, 'summary')
            for pos, val in got.items():
                # 摘要硬限制 ≤80 字（超长截断到 80 字以内，尽量在句读处）
                if len(val) > SUMMARY_MAX_CHARS:
                    cut = val[:SUMMARY_MAX_CHARS]
                    val = cut
                results.setdefault(pos, {})['yue_summary'] = val
            print(f'[摘要] 批次 {bi}/{len(summary_chunks)}：{len(got)}/{len(chunk)} 成功')

        # 写回 article 与缓存
        for p in pending:
            pos = p['pos']
            article = p['article']
            res = results.get(pos) or {}
            yue_title = (res.get('yue_title') or '').strip()
            yue_summary = (res.get('yue_summary') or '').strip()
            if yue_title and not args.dry_run:
                article['yue_title'] = yue_title
            if yue_summary and not args.dry_run:
                article['yue_summary'] = yue_summary

            title_ok = bool(yue_title)
            summary_ok = bool(yue_summary) or not p['src_summary']
            if title_ok and (yue_summary or not p['src_summary']):
                # 完整结果写缓存（即使 summary 源为空也缓存 title）
                cache[p['key']] = {'yue_title': yue_title, 'yue_summary': yue_summary}
                if title_ok and summary_ok:
                    counts['success'] += 1
                else:
                    counts['partial'] += 1
            elif title_ok and not summary_ok:
                # 标题成功、摘要失败：保留已有摘要，不写空值；不计缓存，下次可重试
                counts['partial'] += 1
                print(f'  [警告] id={article.get("id")} 摘要生成失败，保留旧值')
            else:
                counts['failed'] += 1
                print(f'  [失败] id={article.get("id")} 未生成粵語標題，保留旧值')

        if not args.dry_run:
            # 缓存文件在写回 news 之前保存
            save_cache(cache_path, cache)
            print(f'缓存已保存：{cache_path}（{len(cache)} 条）')

    if args.dry_run:
        print('--dry-run：未写回文件、未保存缓存')
    elif counts['success'] or counts['partial']:
        atomic_write_json(target, data)
        print(f'已写回：{target}')
        if target == DEFAULT_FILE.resolve():
            atomic_write_json(DEFAULT_DOCS_FILE, data)
            print(f'已同步：{DEFAULT_DOCS_FILE}')

    print(f'本轮统计：成功 {counts["success"]}（其中缓存命中 {counts["cached"]}）、'
          f'部分完成 {counts["partial"]}、失败 {counts["failed"]}、跳过 {counts["skipped"]}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
