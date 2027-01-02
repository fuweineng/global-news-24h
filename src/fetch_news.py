#!/usr/bin/env python3
"""全球新闻抓取 - MyMemory 翻译 + 中文化改写 + 中性表达 + 智能去重"""

import feedparser
import json
import os
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
import hashlib
import html
import time
import urllib.request
import urllib.parse
import urllib.error
import re
from concurrent.futures import ThreadPoolExecutor, wait

MYMEMORY_API = "https://api.mymemory.translated.net/get"
CACHE_FILE = Path('data/news_cache.json')
NEWS_FILE = Path('data/news.json')
# 注意：data/fetch_failures.json 已被 fetch_nanhai.py 用作 dict 形态的失败缓存，
# 为避免互相覆盖，国际新闻源的失败记录单独写 data/news_fetch_failures.json。
FAILURES_FILE = Path('data/news_fetch_failures.json')

# ── 抓取规模控制 ─────────────────────────────────────
MAX_PER_SOURCE = 6   # 每源最多取几条（源多了以后优先保证来源多样性）
MAX_TOTAL = 300      # 全库总量上限，防止仓库无限膨胀（回退：保证 news.json < 300KB，先恢复可用）

# ── 翻译规模控制 ─────────────────────────────────────
RETRANSLATE_LIMIT = int(os.environ.get('RETRANSLATE_LIMIT', '120'))  # 每轮最多补译多少条历史文章（额度有限，分轮自愈）
TRANSLATE_MAX_CHARS = 150000 # 单轮送进翻译 API 的字符上限，防止额度被瞬间打穿
COVERAGE_TARGET = 0.90       # 中文标题覆盖率告警阈值
TRANSLATE_RETRY_DELAYS = (0.5, 1.5, 4.0)  # 失败重试的指数退避
MYMEMORY_QUOTA_MARK = 'MYMEMORY WARNING'
RSS_TIMEOUT = int(os.environ.get('RSS_TIMEOUT', '8'))  # 单个 RSS 源的抓取超时（秒），可用环境变量覆盖
FETCH_WORKERS = max(1, int(os.environ.get('FETCH_WORKERS', '12')))  # 并发抓取线程数
FETCH_BUDGET = float(os.environ.get('FETCH_BUDGET', '300'))  # 整轮抓取总预算（秒），超时不再等剩余源

# 本轮运行态：额度/预算耗尽后不再发起请求，避免 CI 被重试拖死
TRANSLATE_STATE = {
    'quota_exhausted': False,
    'budget_exhausted': False,
    'chars': 0,
    'translated': 0,
    'failed': 0,
}

# ── LLM 批量翻译（优先百炼/DashScope，失败再回退 MyMemory）────────────
# 优先用 DASHSCOPE_API_KEY / AI_API_KEY 走 LLM 批量翻译；没有 key 时用 MyMemory 批量
# （多标题用换行拼成一次请求，把免费额度从「一条一请求」压到「8~10 条一请求」）。
AI_API_KEY = (os.environ.get('DASHSCOPE_API_KEY') or os.environ.get('AI_API_KEY') or '').strip()
AI_ENDPOINT = (os.environ.get('AI_BASE_URL')
               or 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions')
AI_MODEL = os.environ.get('AI_MODEL') or 'qwen-turbo'
AI_BATCH = int(os.environ.get('AI_BATCH', '10'))
AI_TIMEOUT = int(os.environ.get('AI_TIMEOUT', '90'))
AI_MAX_CHARS = int(os.environ.get('AI_MAX_CHARS', '400000'))

# ── 标感词/头缀 过滤 ─────────────────────────────────
SENSATIONAL_PREFIXES = [
    r'^BREAKING\s*:?\s*', r'^BREAKING NEWS\s*:?\s*',
    r'^EXCLUSIVE\s*:?\s*', r'^URGENT\s*:?\s*',
    r'^JUST IN\s*:?\s*', r'^UPDATE\s*:?\s*',
    r'^FLASH\s*:?\s*', r'^DEVELOPING\s*:?\s*',
    r'^WATCH\s*:?\s*', r'^LIVE\s*:?\s*',
    r'^VIDEO\s*:?\s*',
]
SENSATIONAL_PATTERN = re.compile('|'.join(SENSATIONAL_PREFIXES), re.IGNORECASE)

# 语气原则：做“中文新闻标题”，不是逐词翻译，也不做营销标题。
# 目标：事实优先、表达克制、避免标题党/导购腔/直译腔。
EN_TITLE_REWRITES = [
    # The Verge / Tech 媒体常见标题口语化表达
    (re.compile(r'^(?P<topic>.+?)\s+just got extremely real$', re.I),
     r'Effects of \g<topic> are becoming more visible'),
    (re.compile(r'^(?P<company>.+?)\s+wants to monopolize your attention$', re.I),
     r'\g<company> adds features aimed at increasing viewing time'),
    (re.compile(r'^score a discounted\s+(?P<item>.+?)\s+before the prices jump$', re.I),
     r'Discounted \g<item> available before planned price increases'),
    (re.compile(r'^the\s+\d+\s+best\s+(?P<item>.+?)\s+deals available during\s+(?P<event>.+)$', re.I),
     r'\g<item> discounts available during \g<event>'),
    (re.compile(r'^(?P<org>.+?)\s+has good news and bad news$', re.I),
     r'\g<org> shares mixed updates'),
]

EN_PHRASE_REWRITES = [
    (re.compile(r'\bRAMag?eddon\b', re.I), 'memory price pressure'),
    (re.compile(r'\bbest deals?\b', re.I), 'discounts'),
    (re.compile(r'\bprice(?:s)? jump\b', re.I), 'planned price increases'),
    (re.compile(r'\bwreak havoc\b', re.I), 'affect'),
    (re.compile(r'\bsticker shock\b', re.I), 'price pressure'),
    (re.compile(r'\bbig-ticket model\b', re.I), 'major model'),
]

ZH_REPLACEMENTS = [
    # 常见机翻/标题党残留
    ('RAMageddon', '内存价格压力'),
    ('RAMaggeddon', '内存价格压力'),
    ('刚刚变得非常真实', '影响进一步显现'),
    ('变得非常真实', '影响进一步显现'),
    ('垄断你的注意力', '提升用户停留时间'),
    ('想垄断你的注意力', '希望提升用户停留时间'),
    ('不干胶冲击', '价格冲击'),
    ('迪斯科舞厅', '折扣'),
    ('造成严重破坏', '带来影响'),
    ('造成严重破坏。', '带来影响。'),
    ('最好的交易', '促销信息'),
    ('最佳交易', '促销信息'),
    ('最佳优惠', '促销信息'),
    ('优惠可用', '有促销'),
    ('可用的', '的'),
    ('大票模型', '重要模型'),
    ('大型机型', '大型模型'),
    ('转轴', 'Reels'),
    ('框架', 'Framework'),
    ('首席执行官', 'CEO'),
    ('共享混合更新', '发布多项更新'),
    ('分享混合更新', '发布多项更新'),
    ('旨在增加观看时间', '用于提升观看时长'),
    ('在计划价格上涨之前提供折扣的', '计划涨价前仍有折扣的'),
    ('提供机器人吸尘器折扣', '有机器人吸尘器促销'),
    ('内存价格压力压力', '内存价格压力'),
]

TITLE_STYLE_REPLACEMENTS = [
    ('最佳', ''),
    ('重磅', ''),
    ('震撼', ''),
    ('炸裂', ''),
    ('史诗级', ''),
    ('疯狂', ''),
]

PROPER_NOUN_FIXES = [
    ('Openai', 'OpenAI'),
    ('Gpt', 'GPT'),
    ('Tiktok', 'TikTok'),
    ('Youtube', 'YouTube'),
    ('Instagram', 'Instagram'),
    ('Xbox', 'Xbox'),
    ('Prime day', 'Prime Day'),
    ('Framework', 'Framework'),
]

def clean_text(text):
    """清理 RSS 里的 HTML、实体和多余空白。"""
    if not text:
        return ''
    text = html.unescape(str(text))
    text = re.sub(r'<[^>]+>', ' ', text)
    text = re.sub(r'\s+', ' ', text)
    return text.strip()

def clip_to_sentence(text, max_chars=360):
    """尽量按句子截断，避免把半句话送去翻译造成怪句。"""
    text = clean_text(text)
    if len(text) <= max_chars:
        return text
    clipped = text[:max_chars]
    # 找最后一个英文/中文句号；找不到再按词截断。
    m = max(clipped.rfind('. '), clipped.rfind('! '), clipped.rfind('? '),
            clipped.rfind('。'), clipped.rfind('！'), clipped.rfind('？'))
    if m > 80:
        return clipped[:m + 1].strip()
    return clipped.rsplit(' ', 1)[0].strip()

def rewrite_english_for_neutrality(text, is_title=False):
    """先把英文标题/摘要改得更中性，再交给机器翻译。"""
    text = clean_text(text)
    if not text:
        return ''

    if is_title:
        for pattern, repl in EN_TITLE_REWRITES:
            new_text = pattern.sub(repl, text)
            if new_text != text:
                text = new_text
                break

    for pattern, repl in EN_PHRASE_REWRITES:
        text = pattern.sub(repl, text)

    # 去掉标题里的口语感/催促感标点。
    text = re.sub(r'!+$', '', text).strip()
    return text

def polish_chinese(text, is_title=False):
    """修正常见机翻问题，让输出更像自然中文新闻。"""
    text = clean_text(text)
    if not text:
        return ''

    for old, new in ZH_REPLACEMENTS:
        text = text.replace(old, new)

    if is_title:
        for old, new in TITLE_STYLE_REPLACEMENTS:
            text = text.replace(old, new)
        # 标题不需要句号，也尽量不使用感叹号。
        text = text.strip('。.!！ ')

    # 新闻语体里尽量避免“您”。
    text = text.replace('您', '用户')
    text = text.replace('你的', '用户的')

    # 品牌/产品名大小写修复。
    for old, new in PROPER_NOUN_FIXES:
        text = re.sub(old, new, text, flags=re.I)

    # 中英文之间补空格，提升可读性。
    text = re.sub(r'([\u4e00-\u9fff])([A-Za-z0-9][A-Za-z0-9.+-]*)', r'\1 \2', text)
    text = re.sub(r'([A-Za-z0-9][A-Za-z0-9.+-]*)([\u4e00-\u9fff])', r'\1 \2', text)
    text = re.sub(r'\s+', ' ', text).strip()

    # 处理清理后留下的多余连接词/标点。
    text = re.sub(r'，\s*，+', '，', text)
    text = re.sub(r'\s+([，。；：、])', r'\1', text)
    text = re.sub(r'([（《])\s+', r'\1', text)
    text = re.sub(r'\s+([）》])', r'\1', text)
    return text

def is_chinese(text):
    """检测字符串是否以中文为主"""
    if not text:
        return False
    cjk = sum(1 for c in text if '\u4e00' <= c <= '\u9fff')
    return cjk > len(text) * 0.3

def to_iso8601(raw):
    """把 RSS 的各种时间写法统一成 RFC3339；解析不了返回 None。"""
    raw = clean_text(raw)
    if not raw:
        return None
    dt = None
    try:
        dt = datetime.fromisoformat(raw.replace('Z', '+00:00'))
    except ValueError:
        try:
            dt = parsedate_to_datetime(raw)
        except (TypeError, ValueError):
            return None
    if dt is None:
        return None
    if dt.tzinfo is None:
        # 无时区信息的一律按 UTC 处理，并显式补上时区，避免前端按本地时区瞎猜
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.isoformat()

def parse_published(entry):
    """返回 (ISO8601 或 None, 原始字符串)。

    解析失败时 published 置 None 并保留 published_raw，不用 datetime.now() 冒充发布时间。
    """
    raw = clean_text(entry.get('published') or entry.get('updated') or '')
    for key in ('published_parsed', 'updated_parsed'):
        struct_time = entry.get(key)
        if struct_time:
            try:
                return datetime(*struct_time[:6], tzinfo=timezone.utc).isoformat(), raw
            except (TypeError, ValueError):
                pass
    return to_iso8601(raw), raw

def normalize_published(article):
    """把历史条目里混存的 'Fri, 23 Oct 2026 ...' / ISO 统一成 RFC3339。"""
    published = article.get('published')
    iso = to_iso8601(published) if published else None
    if iso:
        article['published'] = iso
    else:
        raw = article.get('published_raw') or published or ''
        article['published'] = None
        if raw:
            article['published_raw'] = raw
    return article

def normalize_title(title):
    """标准化标题用于去重比较"""
    title = title.lower()
    title = re.sub(r'[^a-z0-9\u4e00-\u9fff\s]', '', title)
    title = ' '.join(title.split())
    return title

def neutralize_title(title):
    """移除标感词/头缀，返回中立标题"""
    title = clean_text(title)
    title = SENSATIONAL_PATTERN.sub('', title).strip()
    # 清理多余标点
    title = re.sub(r'\s{2,}', ' ', title)
    title = title.strip(' :;,!?-')
    return title

def translate_text(text, src_lang='en'):
    """调用 MyMemory 翻译单段文字。

    返回 (translated, ok)。失败时 translated 为 None —— 绝不拿英文原文冒充译文，
    否则缓存里会留下"看起来已翻译"的英文，下一轮判据永远认为它已完成。
    """
    text = clean_text(text)
    if not text or len(text.strip()) < 3:
        return text, True

    # 中文源短路：原文已是中文就不再调 API（按内容判断，不按源名硬编码）
    if src_lang == 'zh' or is_chinese(text):
        return text, True

    if TRANSLATE_STATE['quota_exhausted'] or TRANSLATE_STATE['budget_exhausted']:
        return None, False

    if TRANSLATE_STATE['chars'] + len(text) > TRANSLATE_MAX_CHARS:
        TRANSLATE_STATE['budget_exhausted'] = True
        print(f"⚠️ 本轮翻译字符预算 {TRANSLATE_MAX_CHARS} 已用尽，剩余条目留待下一轮")
        return None, False

    last_error = ''
    for attempt, delay in enumerate((0.0,) + TRANSLATE_RETRY_DELAYS):
        if delay:
            time.sleep(delay)
        try:
            url = f"{MYMEMORY_API}?q={urllib.parse.quote(text[:500])}&langpair={src_lang}|zh"
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(req, timeout=30) as resp:
                result = json.loads(resp.read().decode())

            translated = clean_text(result.get('responseData', {}).get('translatedText', ''))
            status = result.get('responseStatus')

            # 免费额度耗尽：重试没有意义，直接熔断本轮（否则每条都要空转 3 次退避）
            if status in (403, 429) or MYMEMORY_QUOTA_MARK in translated.upper():
                TRANSLATE_STATE['quota_exhausted'] = True
                print(f"⚠️ 翻译额度耗尽，本轮停止翻译：{text[:40]}")
                return None, False

            if status not in (200, '200') or not translated:
                last_error = f"status={status} {str(result.get('responseDetails', ''))[:80]}"
                continue

            TRANSLATE_STATE['chars'] += len(text)
            TRANSLATE_STATE['translated'] += 1
            return translated, True
        except urllib.error.HTTPError as e:
            # 关键：urlopen 在 4xx/5xx 时抛 HTTPError，永远不会返回 response，
            # 所以上面基于 responseStatus 的熔断对 HTTP 429/403 从未生效过。
            # 额度耗尽必须在这里识别并立即熔断，否则每条都要空转 3 次退避 + 超时。
            body = ''
            try:
                body = e.read().decode('utf-8', 'replace')
            except Exception:
                pass
            if e.code in (403, 429) or MYMEMORY_QUOTA_MARK in body.upper():
                TRANSLATE_STATE['quota_exhausted'] = True
                print(f"⚠️ 翻译额度耗尽（HTTP {e.code}），本轮停止翻译：{text[:40]}")
                return None, False
            last_error = f"HTTPError {e.code}: {(body or str(e.reason))[:120]}"
        except Exception as e:
            last_error = f"{type(e).__name__}: {e}"

    TRANSLATE_STATE['failed'] += 1
    print(f"⚠️ 翻译失败（已重试 {len(TRANSLATE_RETRY_DELAYS)} 次）：{text[:40]} —— {last_error[:120]}")
    return None, False

def _llm_translate_batch(texts):
    """LLM 批量翻译标题；返回与 texts 等长的中文列表，失败返回 None。"""
    if not AI_API_KEY or not texts:
        return None
    payload = {
        'model': AI_MODEL,
        'messages': [
            {'role': 'system',
             'content': ('你是中文新闻编辑。把用户给出的英文新闻标题逐条翻译成简洁、中立、'
                         '不夸张的中文标题。不要用疑问式或悬念式标题（不要以「？」结尾，'
                         '不要写「答案意外」「真相是」之类）；原标题是疑问式时，尽量改写为直接陈述事实的句子。'
                         '专有名词保留原文拉丁拼写（如 Trump、Apple、Nvidia，不写 特朗普/苹果/英伟达）。'
                         '必须只输出 JSON 对象 {"translations": ["...", ...]}，'
                         '数组长度与输入完全一致，不要解释。')},
            {'role': 'user', 'content': json.dumps({'titles': texts}, ensure_ascii=False)},
        ],
        'temperature': 0.2,
        'max_tokens': 4000,
    }
    req = urllib.request.Request(
        AI_ENDPOINT,
        data=json.dumps(payload).encode('utf-8'),
        headers={'Authorization': f'Bearer {AI_API_KEY}',
                 'Content-Type': 'application/json'},
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=AI_TIMEOUT) as resp:
            body = json.loads(resp.read().decode('utf-8'))
        content = body['choices'][0]['message']['content']
        content = re.sub(r'^```(?:json)?\s*|\s*```$', '', content.strip())
        data = json.loads(content)
        out = data.get('translations') if isinstance(data, dict) else data
        if isinstance(out, list) and len(out) == len(texts):
            return [clean_text(str(x)) for x in out]
        raise ValueError(f'返回条数不符：{len(out) if isinstance(out, list) else type(out).__name__}')
    except (json.JSONDecodeError, ValueError, KeyError, IndexError) as e:
        # 模型偶尔会截断/吐出不完整 JSON：把这一批拆成两半再试，保证其余条目还能补上
        if len(texts) > 1:
            mid = len(texts) // 2
            left = _llm_translate_batch(texts[:mid])
            right = _llm_translate_batch(texts[mid:])
            if left is not None and right is not None:
                return left + right
        print(f"⚠️ LLM 批量翻译失败：{type(e).__name__}: {e}")
    except Exception as e:
        print(f"⚠️ LLM 批量翻译失败：{type(e).__name__}: {e}")
    return None


def llm_translate_titles(articles):
    """用 LLM 批量补 zh_title；返回成功条数。无 key 或失败时返回 0。"""
    if not AI_API_KEY:
        return 0
    todo = []
    for a in articles:
        if is_chinese(a.get('zh_title')):
            continue
        title = clean_text(a.get('title', ''))
        if not title:
            continue
        if a.get('original_lang') == 'zh':
            a['zh_title'] = title
            a['one_line'] = title
            continue
        neutral = rewrite_english_for_neutrality(neutralize_title(title), is_title=True)
        todo.append((a, neutral))
    if not todo:
        return 0
    done = 0
    for start in range(0, len(todo), AI_BATCH):
        batch = todo[start:start + AI_BATCH]
        if TRANSLATE_STATE['chars'] + sum(len(t) for _, t in batch) > AI_MAX_CHARS:
            print('⚠️ LLM 翻译字符预算已用尽，其余回退 MyMemory')
            break
        out = _llm_translate_batch([t for _, t in batch])
        if out is None:
            break
        for (article, _), zh in zip(batch, out):
            if zh and is_chinese(zh):
                article['zh_title'] = polish_chinese(zh, is_title=True)
                article['one_line'] = article['zh_title']
                TRANSLATE_STATE['chars'] += len(zh)
                TRANSLATE_STATE['translated'] += 1
                done += 1
        print(f"  🤖 LLM 标题 {min(start + AI_BATCH, len(todo))}/{len(todo)}（成功 {done}）")
    print(f"✅ LLM 批量翻译：{done}/{len(todo)}")
    return done

def _mymemory_batch(texts):
    """MyMemory 批量翻译：换行拼接，一次最多 ~450 字符。返回等长列表或 None。"""
    if not texts:
        return None
    q = '\n'.join(texts)
    if len(q) > 480:
        return None
    url = f"{MYMEMORY_API}?q={urllib.parse.quote(q)}&langpair=en|zh-CN"
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=30) as resp:
            result = json.loads(resp.read().decode())
        status = result.get('responseStatus')
        translated = result.get('responseData', {}).get('translatedText', '')
        if status in (403, 429) or MYMEMORY_QUOTA_MARK in str(translated).upper():
            TRANSLATE_STATE['quota_exhausted'] = True
            return None
        if status not in (200, '200') or not translated:
            return None
        parts = [p.strip() for p in translated.split('\n')]
        if len(parts) != len(texts):
            return None
        return parts
    except urllib.error.HTTPError as e:
        # 403/429 多半是每分钟限流，不是当日额度；不在这里判死刑，交给调用方退避重试
        try:
            body = e.read().decode('utf-8', 'replace')
        except Exception:
            body = ''
        if MYMEMORY_QUOTA_MARK in body.upper():
            TRANSLATE_STATE['quota_exhausted'] = True
        return None
    except Exception:
        return None


def mymemory_translate_titles(articles):
    """MyMemory 批量补 zh_title（无 LLM key 时的主力）。返回成功条数。"""
    todo = []
    for a in articles:
        if is_chinese(a.get('zh_title')):
            continue
        title = clean_text(a.get('title', ''))
        if not title:
            continue
        if a.get('original_lang') == 'zh':
            a['zh_title'] = title
            a['one_line'] = title
            continue
        neutral = rewrite_english_for_neutrality(neutralize_title(title), is_title=True)
        todo.append((a, neutral))
    if not todo or TRANSLATE_STATE['quota_exhausted']:
        return 0

    done = 0
    i = 0
    while i < len(todo):
        if TRANSLATE_STATE['quota_exhausted']:
            break
        chunk, size = [], 0
        while i < len(todo) and len(chunk) < 8:
            text = todo[i][1]
            if chunk and size + len(text) + 1 > 450:
                break
            chunk.append(todo[i])
            size += len(text) + 1
            i += 1
        out = _mymemory_batch([t for _, t in chunk])
        if out is None and not TRANSLATE_STATE['quota_exhausted']:
            time.sleep(4)  # 退避一次，避开每分钟限流
            out = _mymemory_batch([t for _, t in chunk])
        if out:
            for (article, _), zh in zip(chunk, out):
                if zh and is_chinese(zh):
                    article['zh_title'] = polish_chinese(zh, is_title=True)
                    article['one_line'] = article['zh_title']
                    TRANSLATE_STATE['chars'] += len(zh)
                    TRANSLATE_STATE['translated'] += 1
                    done += 1
        time.sleep(0.8)
    print(f"✅ MyMemory 批量翻译：{done}/{len(todo)}")
    return done

def translate_title(article):
    """只补 zh_title：非中文（或为空）才翻；中文源直接用原文。"""
    title = clean_text(article.get('title', ''))
    lang = article.get('original_lang', 'en')
    if is_chinese(article.get('zh_title')):
        return article

    if lang == 'zh':
        neutral_title = title
    else:
        neutral_title = rewrite_english_for_neutrality(neutralize_title(title), is_title=True)
    zh_title, ok = translate_text(neutral_title, lang)
    if ok and zh_title:
        article['zh_title'] = polish_chinese(zh_title, is_title=True)
    time.sleep(0.15)
    article['zh_title'] = article.get('zh_title') or ''
    article['one_line'] = article['zh_title'] or title  # 向后兼容
    return article

def translate_summary(article):
    """只补 zh_summary：同理，中文源不调翻译 API。"""
    summary = clean_text(article.get('summary', ''))
    lang = article.get('original_lang', 'en')
    if not summary or is_chinese(article.get('zh_summary')):
        article['zh_summary'] = article.get('zh_summary') or ''
        return article

    neutral_summary = clip_to_sentence(summary)
    if lang != 'zh':
        neutral_summary = rewrite_english_for_neutrality(neutral_summary, is_title=False)
    zh_summary, ok = translate_text(neutral_summary, lang)
    if ok and zh_summary:
        article['zh_summary'] = polish_chinese(zh_summary, is_title=False)
    time.sleep(0.15)
    article['zh_summary'] = article.get('zh_summary') or ''
    return article

def translate_articles(articles, what='both'):
    """翻译一批文章。

    先标题后摘要：标题是用户实际看到的正文，字符成本只有摘要的 1/5，
    额度有限时优先保证 zh_title 覆盖率，摘要用剩余预算补。
    """
    if not articles:
        return articles

    # 优先用 LLM 批量翻译标题（百炼 qwen-turbo）：一次 10 条，绕开 MyMemory 免费额度
    if AI_API_KEY and what in ('both', 'title'):
        print(f"🤖 LLM 批量翻译标题 {len(articles)} 篇...")
        llm_translate_titles(articles)

    # 没有可用 LLM key / LLM 失败时，用 MyMemory 批量（多标题一次请求）
    if what in ('both', 'title'):
        mymemory_translate_titles(articles)

    phases = [('标题', translate_title)]
    if what == 'both':
        phases.append(('摘要', translate_summary))

    for label, fn in phases:
        if TRANSLATE_STATE['quota_exhausted'] or TRANSLATE_STATE['budget_exhausted']:
            break
        print(f"🤖 翻译{label} {len(articles)} 篇...")
        for i, article in enumerate(articles):
            fn(article)
            if TRANSLATE_STATE['quota_exhausted'] or TRANSLATE_STATE['budget_exhausted']:
                print(f"  ⏹ {label}已处理 {i + 1}/{len(articles)}，本轮翻译提前结束（下一轮继续）")
                break
            if (i + 1) % 50 == 0:
                print(f"  {label}进度 {i+1}/{len(articles)}")

    print(f"✅ 翻译完成（成功 {TRANSLATE_STATE['translated']} 次，失败 {TRANSLATE_STATE['failed']} 次）")
    return articles

def report_coverage(articles):
    """统计中文标题覆盖率；低于阈值只告警、不让 CI 失败（数据问题不该堵住发布）。"""
    total = len(articles)
    zh = sum(1 for a in articles if is_chinese(a.get('zh_title')))
    rate = (zh / total) if total else 0.0
    print(f"📊 中文标题覆盖率：{zh}/{total} = {rate:.1%}")
    if total and rate < COVERAGE_TARGET:
        print(f"⚠️ 中文覆盖率 {rate:.0%} 低于 {COVERAGE_TARGET:.0%}"
              f"（翻译额度/网络受限，下一轮继续自愈；前端已用 ·EN 标记降级）")
    return rate

def parse_feed(rss_url):
    """带超时抓取并解析 RSS。

    feedparser.parse(url) 内部用 urllib 但没有超时控制，挂起的源会把整个抓取阶段
    拖到 CI 超时；这里显式 urlopen(timeout=RSS_TIMEOUT) 取字节再交给 feedparser。
    超时/HTTP 错误直接抛出，由 fetch_news 的逐源 try/except 记为该源失败并继续。
    """
    req = urllib.request.Request(rss_url, headers={
        'User-Agent': 'Mozilla/5.0 (compatible; GlobalNewsBot/1.0)',
        'Accept': 'application/rss+xml, application/xml, text/xml, */*',
    })
    with urllib.request.urlopen(req, timeout=RSS_TIMEOUT) as resp:
        raw = resp.read()
    return feedparser.parse(raw)

def _save_fetch_failures(failures):
    """写本轮失败源清单（成功轮也写，failures 为空数组）。"""
    try:
        FAILURES_FILE.parent.mkdir(exist_ok=True)
        payload = {
            'updated': datetime.now(timezone.utc).isoformat(),
            'failures': failures,
        }
        with open(FAILURES_FILE, 'w', encoding='utf-8') as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)
    except Exception as e:
        print(f"⚠️ 写失败源清单失败：{type(e).__name__}: {e}")

def _build_articles_for_source(source, feed, cached_ids, seen_normalized, new_articles):
    """按原有顺序/字段逻辑，把单个源的 feed 条目转成文章（只在主线程调用）。"""
    if not feed.entries:
        print(f"⚠️ {source['name']} 无条目：{source['rss']}")
    for entry in feed.entries[:MAX_PER_SOURCE]:
        article_id = hashlib.md5(f"{source['id']}-{entry.title}".encode()).hexdigest()[:12]

        if article_id in cached_ids:
            continue

        raw_title = clean_text(entry.title)
        raw_summary = clean_text(entry.get('summary', ''))
        normalized = normalize_title(raw_title)
        if normalized in seen_normalized:
            print(f"  ⚠️ 跳过重复：{raw_title[:40]}...")
            continue
        seen_normalized.add(normalized)

        try:
            published_iso, published_raw = parse_published(entry)
            time_str = (datetime.fromisoformat(published_iso).strftime('%H:%M')
                        if published_iso else '--:--')
        except Exception:
            published_iso, published_raw = None, clean_text(entry.get('published', ''))
            time_str = '--:--'

        article = {
            'id': article_id,
            'title': raw_title,
            'link': entry.link,
            'published': published_iso,
            'time': time_str,
            'source': source['name'],
            'summary': clip_to_sentence(raw_summary),
            'category': source['categories'][0] if source.get('categories') else 'world',
            'original_lang': source.get('language', 'en'),
            'priority': source.get('priority', 2),
            'zh_title': '',
            'zh_summary': '',
            'one_line': ''
        }
        if published_iso is None and published_raw:
            article['published_raw'] = published_raw
        new_articles.append(article)

def fetch_news():
    sources_file = Path('src/sources.json')
    if not sources_file.exists():
        print("❌ sources.json not found")
        return [], []

    with open(sources_file, 'r') as f:
        sources = json.load(f)['sources']

    sources.sort(key=lambda s: s.get('priority', 99))

    cache = load_cache()
    cached_articles = cache.get('articles', [])
    cached_ids = {a['id'] for a in cached_articles}

    new_articles = []
    seen_normalized = set()
    failures = []
    started_at = time.monotonic()
    deadline = started_at + FETCH_BUDGET
    print(f"📰 抓取 {len(sources)} 个源（缓存已有 {len(cached_articles)} 篇，"
          f"并发 {FETCH_WORKERS}，单源超时 {RSS_TIMEOUT}s，总预算 {FETCH_BUDGET:g}s）...")

    executor = ThreadPoolExecutor(max_workers=FETCH_WORKERS, thread_name_prefix='rss')
    index_by_future = {}
    done = set()
    not_done = set()
    try:
        for idx, source in enumerate(sources):
            fut = executor.submit(parse_feed, source['rss'])
            index_by_future[fut] = idx
        remaining = max(0.0, deadline - time.monotonic())
        done, not_done = wait(set(index_by_future.keys()), timeout=remaining)
    finally:
        for fut in index_by_future:
            if fut not in done:
                fut.cancel()
        # 不等未完成的慢源；取消仍在排队的任务
        executor.shutdown(wait=False, cancel_futures=True)

    done_index = {index_by_future[f]: f for f in done}
    success_count = 0
    now_iso = datetime.now(timezone.utc).isoformat()
    for idx, source in enumerate(sources):
        fut = done_index.get(idx)
        if fut is None:
            err = f"fetch budget exceeded ({FETCH_BUDGET:g}s) or not completed"
            print(f"⚠️ {source['name']} 失败：{err}")
            failures.append({
                'name': source.get('name', ''),
                'rss': source.get('rss', ''),
                'error': err,
                'at': now_iso,
            })
            continue
        exc = fut.exception()
        if exc is not None:
            err = f"{type(exc).__name__}: {exc}"
            print(f"⚠️ {source['name']} 失败：{err}")
            failures.append({
                'name': source.get('name', ''),
                'rss': source.get('rss', ''),
                'error': err,
                'at': now_iso,
            })
            continue
        try:
            _build_articles_for_source(source, fut.result(), cached_ids,
                                       seen_normalized, new_articles)
            success_count += 1
        except Exception as e:
            err = f"{type(e).__name__}: {e}"
            print(f"⚠️ {source['name']} 失败：{err}")
            failures.append({
                'name': source.get('name', ''),
                'rss': source.get('rss', ''),
                'error': err,
                'at': now_iso,
            })

    _save_fetch_failures(failures)
    elapsed = time.monotonic() - started_at
    print(f"✅ 本轮抓取完成：成功 {success_count} 源 / 失败 {len(failures)} 源 / "
          f"耗时 {elapsed:.1f}s / 新文章 {len(new_articles)} 篇（缓存 {len(cached_articles)} 篇）")
    return new_articles, cached_articles

def load_cache():
    if CACHE_FILE.exists():
        with open(CACHE_FILE, 'r') as f:
            return json.load(f)
    # data/news_cache.json 不随仓库提交（CI 每次 checkout 都是空缓存），
    # 用已发布的 data/news.json 兜底；否则每轮都要从零重译 200+ 条，翻译额度必然被打穿。
    if NEWS_FILE.exists():
        with open(NEWS_FILE, 'r') as f:
            data = json.load(f)
        if isinstance(data.get('articles'), list):
            return {'articles': data['articles'], 'updated': data.get('updated')}
    return {'articles': [], 'updated': None}

def save_cache(data):
    CACHE_FILE.parent.mkdir(exist_ok=True)
    with open(CACHE_FILE, 'w') as f:
        json.dump(data, f, indent=2)

def main():
    new_articles, cached_articles = fetch_news()
    if not new_articles and not cached_articles:
        print("ℹ️ 无新新闻")
        return

    # 历史条目的 published 格式归一化（旧数据混有 RFC822 与 ISO）
    for article in cached_articles:
        normalize_published(article)

    # 1) 本轮新抓的文章：标题 + 摘要全量翻译
    translate_articles(new_articles)

    # 2) 历史文章补译：判据是「zh_title 不是中文」而不是「zh_title 为空」。
    #    旧逻辑失败时把英文原文写进 zh_title，非空 → 永远不再重译。
    pending = [a for a in cached_articles if not is_chinese(a.get('zh_title'))]
    if pending:
        pending.sort(key=lambda a: a.get('published') or '', reverse=True)
        batch = pending[:RETRANSLATE_LIMIT]
        print(f"🔁 历史文章待补译 {len(pending)} 篇，本轮处理 {len(batch)} 篇")
        translate_articles(batch)

    # 3) 合并：同 id 用本轮新抓的覆盖，历史文章保留
    merged = {a['id']: a for a in cached_articles}
    for a in new_articles:
        merged[a['id']] = a
    articles = list(merged.values())
    if len(articles) > MAX_TOTAL:
        # 超限时按发布时间保留最新的，再恢复输出顺序（priority, published）
        articles.sort(key=lambda a: a.get('published') or '', reverse=True)
        articles = articles[:MAX_TOTAL]
    articles.sort(key=lambda a: (a.get('priority', 2), a.get('published') or ''))

    updated_at = datetime.now(timezone.utc).isoformat()
    save_cache({'articles': articles, 'updated': updated_at})

    coverage = report_coverage(articles)

    data = {
        'updated': updated_at,
        'total': len(articles),
        'zh_coverage': round(coverage, 4),
        'articles': articles
    }

    data_dir = Path('data')
    data_dir.mkdir(exist_ok=True)
    with open(data_dir / 'news.json', 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    print(f"✅ 保存到 data/news.json ({len(articles)} 篇)")

if __name__ == '__main__':
    main()
