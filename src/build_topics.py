#!/usr/bin/env python3
"""Build data/topics.json + data/rank.json (and docs/data copies).

Pure standard library, deterministic rule-based clustering (no LLM, no network).
Usage: python3 src/build_topics.py
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

SCHEMA_VERSION = "1.0.0"

# Clustering parameters
JACCARD_THRESHOLD = 0.30
CLUSTER_WINDOW_HOURS = 48
PROPER_MIN_LEN_EN = 5
PROPER_MIN_OVERLAP = 2
MAX_TOPICS = 30

# Ranking parameters
RANK_WINDOW_HOURS = 72
MAX_RANK_ITEMS = 50

STOPWORDS_EN = set(
    """
    a an the and or but of to in for on with at from by its it is are was were be
    been being as after before over under new says said say will would can could
    should may might must has have had than that this these those into about up
    out more most less least very just also only not no yes he she they his her
    their them we our you your i me my who whom what when where why how which
    while amid against between during since until per via off down back still
    even ever never again already there here then once all each every any some
    such own same so too both few other another
    """.split()
)

# Capitalized title words that are generic editorial/title-case words, not
# proper-noun entity signals. Keeps the "shared proper tokens" rule from
# merging unrelated stories that merely share words like "Watch" or "Season".
NON_ENTITY_CAPITALIZED = set(
    """
    christmas holiday holidays eve season series premiere finale watch live
    stream streams streaming online free show shows movie film best top review
    exclusive report reports update updates breaking video videos photos first
    last inside look take takes make makes get gets could would should after
    before during with from this that these those more most new says said will
    are was were has have been not but for and the you your its all can may
    out off over into about against between under while amid hours days week
    weeks month months year years today tonight tomorrow people police killed
    dead death world news latest liveblog liveblogging guide deals deal
    """.split()
)

CJK_RE = re.compile(r"[\u4e00-\u9fff]+")
LATIN_WORD_RE = re.compile(r"[a-z0-9]+")
CAP_WORD_RE = re.compile(r"[A-Za-z][A-Za-z0-9'\-]+")


def parse_dt(value):
    """Parse ISO-8601 published timestamp; return aware UTC datetime or None."""
    if not value or not isinstance(value, str):
        return None
    s = value.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(s)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def normalize_tokens(text):
    """Lowercase, strip punctuation, English words len>=3 (no stopwords),
    CJK adjacent bigrams."""
    if not text:
        return set()
    out = set()
    lower = text.lower()
    for word in LATIN_WORD_RE.findall(lower):
        if len(word) >= 3 and not word.isdigit() and word not in STOPWORDS_EN:
            out.add(word)
    for run in CJK_RE.findall(lower):
        for i in range(len(run) - 1):
            out.add(run[i : i + 2])
    return out


def proper_tokens(title, original_lang):
    """Entity signal approximated by:
    - English capitalized words (len>=5), excluding common title-case words
    - For Chinese titles: CJK trigrams (approximates >=3-char Chinese words)
    """
    tokens = set()
    title = title or ""
    for m in CAP_WORD_RE.finditer(title):
        word = m.group(0)
        low = word.lower()
        if (
            word[0].isupper()
            and len(word) >= PROPER_MIN_LEN_EN
            and low not in STOPWORDS_EN
            and low not in NON_ENTITY_CAPITALIZED
        ):
            tokens.add(low)
    if original_lang == "zh" or (CJK_RE.search(title) and not tokens):
        for run in CJK_RE.findall(title):
            if len(run) >= 3:
                for i in range(len(run) - 2):
                    tokens.add(run[i : i + 3])
    return tokens


def has_cjk(text):
    return bool(CJK_RE.search(text or ""))


def article_tokens(article):
    title = article.get("title") or ""
    tokens = normalize_tokens(title)
    if not tokens:
        tokens = normalize_tokens(article.get("zh_title") or "")
    return tokens


def jaccard(a, b):
    if not a or not b:
        return 0.0
    inter = len(a & b)
    if not inter:
        return 0.0
    return inter / len(a | b)


def choose_representative(cluster):
    """Pick a representative article: must have zh_title if any does,
    prefer yue_title, then highest token centrality, then earlier, then id."""
    with_zh = [a for a in cluster if a.get("zh_title")]
    candidates = with_zh or list(cluster)
    with_yue = [a for a in candidates if a.get("yue_title")]
    if with_yue:
        candidates = with_yue

    def centrality(a):
        return sum(jaccard(a["_tokens"], b["_tokens"]) for b in cluster if b is not a)

    candidates.sort(
        key=lambda a: (
            -centrality(a),
            -len(a["_tokens"]),
            a["_dt"] or datetime.max.replace(tzinfo=timezone.utc),
            a.get("id") or "",
        )
    )
    return candidates[0]


def build_topics(articles):
    n = len(articles)
    parent = list(range(n))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def union(i, j):
        ri, rj = find(i), find(j)
        if ri != rj:
            parent[rj] = ri

    window = timedelta(hours=CLUSTER_WINDOW_HOURS)
    for i in range(n):
        ai = articles[i]
        for j in range(i + 1, n):
            aj = articles[j]
            if ai["_dt"] is not None and aj["_dt"] is not None:
                if abs(ai["_dt"] - aj["_dt"]) > window:
                    continue
            sim = jaccard(ai["_tokens"], aj["_tokens"])
            matched = sim >= JACCARD_THRESHOLD
            if not matched and ai.get("category") == aj.get("category"):
                if len(ai["_proper"] & aj["_proper"]) >= PROPER_MIN_OVERLAP:
                    matched = True
            if matched:
                union(i, j)

    groups = {}
    for i in range(n):
        groups.setdefault(find(i), []).append(articles[i])

    clusters = []
    for members in groups.values():
        sources = sorted({a.get("source") for a in members if a.get("source")})
        if len(members) >= 2 and len(sources) >= 2:
            clusters.append(members)

    def cluster_last_seen(members):
        dts = [a["_dt"] for a in members if a["_dt"] is not None]
        return max(dts) if dts else datetime.min.replace(tzinfo=timezone.utc)

    clusters.sort(
        key=lambda m: (
            -len({a.get("source") for a in m if a.get("source")}),
            -len(m),
            -cluster_last_seen(m).timestamp(),
            min(a.get("id") or "" for a in m),
        )
    )
    clusters = clusters[:MAX_TOPICS]

    topics = []
    for members in clusters:
        rep = choose_representative(members)
        src_counts = Counter(a.get("source") for a in members if a.get("source"))
        sources = [
            s for s, _ in sorted(src_counts.items(), key=lambda kv: (-kv[1], kv[0]))
        ]
        cat_counts = Counter((a.get("category") or "world") for a in members)
        category = sorted(cat_counts.items(), key=lambda kv: (-kv[1], kv[0]))[0][0]

        dated = [a for a in members if a["_dt"] is not None]
        if dated:
            first_art = min(dated, key=lambda a: (a["_dt"], a.get("id") or ""))
            last_art = max(dated, key=lambda a: (a["_dt"], a.get("id") or ""))
            first_seen = first_art.get("published") or ""
            last_seen = last_art.get("published") or ""
            last_ts = last_art["_dt"].timestamp()
        else:
            first_seen = ""
            last_seen = ""
            last_ts = 0.0

        min_id = min((a.get("id") or "") for a in members)
        digest = hashlib.sha1(f"{min_id}|{first_seen}".encode("utf-8")).hexdigest()[:8]

        sorted_members = sorted(
            members,
            key=lambda a: (
                -(a["_dt"].timestamp() if a["_dt"] else float("-inf")),
                a.get("id") or "",
            ),
        )
        article_entries = []
        for a in sorted_members:
            link = a.get("link") or ""
            article_entries.append(
                {
                    "id": a.get("id") or "",
                    "title": a.get("title") or "",
                    "zh_title": a.get("zh_title") or "",
                    "yue_title": a.get("yue_title") or "",
                    "source": a.get("source") or "",
                    "published": a.get("published") or "",
                    "url": link,
                    "link": link,
                    "category": a.get("category") or "",
                }
            )

        topics.append(
            {
                "id": "t-" + digest,
                "title": rep.get("zh_title") or rep.get("title") or "",
                "zh_title": rep.get("zh_title") or rep.get("title") or "",
                "yue_title": rep.get("yue_title") or "",
                "category": category,
                "first_seen": first_seen,
                "last_seen": last_seen,
                "article_count": len(members),
                "source_count": len(sources),
                "sources": sources,
                "articles": article_entries,
                "_last_ts": last_ts,
            }
        )

    # Final ordering: (source_count, article_count, last_seen) desc
    topics.sort(
        key=lambda t: (
            -t["source_count"],
            -t["article_count"],
            -t["_last_ts"],
            t["id"],
        )
    )
    for t in topics:
        t.pop("_last_ts", None)
    return topics


def build_rank(articles, topics, generated_at):
    dated = [a for a in articles if a["_dt"] is not None]
    if not dated:
        ref_dt = datetime.now(timezone.utc)
    else:
        ref_dt = max(a["_dt"] for a in dated)
    ref_iso = ref_dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
    window = timedelta(hours=RANK_WINDOW_HOURS)

    window_articles = []
    for a in articles:
        if a["_dt"] is None:
            continue
        if ref_dt - a["_dt"] <= window and a["_dt"] <= ref_dt:
            window_articles.append(a)

    topic_of = {}
    for t in topics:
        for entry in t["articles"]:
            topic_of[entry["id"]] = t["id"]

    topic_by_id = {t["id"]: t for t in topics}
    grouped = {}
    solos = []
    for a in window_articles:
        tid = topic_of.get(a.get("id") or "")
        if tid:
            grouped.setdefault(tid, []).append(a)
        else:
            solos.append(a)

    def make_score(source_count, article_count, hours_since):
        decay = max(0.0, 24.0 - hours_since) / 24.0
        return round(2.0 * source_count + article_count + decay, 2)

    def hours_since(dt):
        return max(0.0, (ref_dt - dt).total_seconds() / 3600.0)

    items = []

    for tid, members in grouped.items():
        topic = topic_by_id[tid]
        src_counts = Counter(a.get("source") for a in members if a.get("source"))
        sources = [
            s for s, _ in sorted(src_counts.items(), key=lambda kv: (-kv[1], kv[0]))
        ]
        last_art = max(members, key=lambda a: (a["_dt"], a.get("id") or ""))
        hours = hours_since(last_art["_dt"])
        source_count = len(sources)
        article_count = len(members)
        items.append(
            {
                "topic_id": tid,
                "title": topic["title"],
                "zh_title": topic["zh_title"],
                "yue_title": topic["yue_title"],
                "category": topic["category"],
                "article_count": article_count,
                "source_count": source_count,
                "sources": sources,
                "score": make_score(source_count, article_count, hours),
                "last_seen": last_art.get("published") or "",
                "_last_ts": last_art["_dt"].timestamp(),
            }
        )

    for a in solos:
        source = a.get("source") or ""
        sources = [source] if source else []
        source_count = len(set(sources))
        hours = hours_since(a["_dt"])
        items.append(
            {
                "topic_id": "",
                "title": a.get("zh_title") or a.get("title") or "",
                "zh_title": a.get("zh_title") or "",
                "yue_title": a.get("yue_title") or "",
                "category": a.get("category") or "",
                "article_count": 1,
                "source_count": source_count,
                "sources": sources,
                "score": make_score(source_count, 1, hours),
                "last_seen": a.get("published") or "",
                "_last_ts": a["_dt"].timestamp(),
            }
        )

    items.sort(
        key=lambda it: (
            -it["score"],
            -it["_last_ts"],
            it["topic_id"],
            it["title"],
        )
    )
    items = items[:MAX_RANK_ITEMS]
    for rank, it in enumerate(items, start=1):
        it["rank"] = rank
        it.pop("_last_ts", None)
    # Reorder keys with rank first for readable JSON
    ordered = []
    for it in items:
        ordered.append(
            {
                "rank": it["rank"],
                "topic_id": it["topic_id"],
                "title": it["title"],
                "zh_title": it["zh_title"],
                "yue_title": it["yue_title"],
                "category": it["category"],
                "article_count": it["article_count"],
                "source_count": it["source_count"],
                "sources": it["sources"],
                "score": it["score"],
                "last_seen": it["last_seen"],
            }
        )

    return {
        "schema_version": SCHEMA_VERSION,
        "generated_at": generated_at,
        "window_h": RANK_WINDOW_HOURS,
        "reference_time": ref_iso,
        "formula": "2*source_count + article_count + max(0, 24 - hours_since_last_seen)/24 (rounded to 2 decimals); hours_since_last_seen is measured from reference_time = max(published) of news.json",
        "items": ordered,
    }


def write_json_pair(rel_path, payload):
    root = Path(__file__).resolve().parent.parent
    text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    for base in ("data", "docs/data"):
        target = root / base / rel_path
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp = target.with_suffix(target.suffix + ".tmp")
        tmp.write_text(text, encoding="utf-8")
        os.replace(tmp, target)


def main():
    root = Path(__file__).resolve().parent.parent
    news_path = root / "data" / "news.json"
    try:
        data = json.loads(news_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"error: cannot read {news_path}: {exc}", file=sys.stderr)
        return 1

    articles = data.get("articles") if isinstance(data, dict) else data
    if not isinstance(articles, list):
        print("error: news.json has no articles list", file=sys.stderr)
        return 1

    for a in articles:
        a["_dt"] = parse_dt(a.get("published"))
        a["_tokens"] = article_tokens(a)
        a["_proper"] = proper_tokens(a.get("title") or "", a.get("original_lang"))

    generated_at = (
        datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    )

    topics = build_topics(articles)
    rank = build_rank(articles, topics, generated_at)

    topics_payload = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": generated_at,
        "count": len(topics),
        "topics": topics,
    }

    write_json_pair("topics.json", topics_payload)
    write_json_pair("rank.json", rank)

    dated = [a for a in articles if a["_dt"] is not None]
    ref_dt = max(a["_dt"] for a in dated) if dated else None
    window_articles = 0
    if ref_dt is not None:
        window_articles = sum(
            1
            for a in dated
            if ref_dt - a["_dt"] <= timedelta(hours=RANK_WINDOW_HOURS)
            and a["_dt"] <= ref_dt
        )
    solo_count = sum(1 for it in rank["items"] if not it["topic_id"])

    print(f"articles: {len(articles)}")
    print(f"clustering: threshold={JACCARD_THRESHOLD} window={CLUSTER_WINDOW_HOURS}h")
    print(f"topics: {len(topics)} (max {MAX_TOPICS})")
    print(
        f"rank: {len(rank['items'])} items from {window_articles} articles in "
        f"{RANK_WINDOW_HOURS}h window (topic items={len(rank['items']) - solo_count}, "
        f"solo={solo_count}, capped at {MAX_RANK_ITEMS})"
    )
    print(f"reference_time: {rank['reference_time']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
