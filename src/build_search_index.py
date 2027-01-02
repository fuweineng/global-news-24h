#!/usr/bin/env python3
"""构建站内统一搜索索引 docs/data/search_index.json
覆盖：国际新闻 news + 湾区 GBA + 政务 gov + 话题 topics。
每条只保留检索与展示所需的最小字段（标题、摘要片段、来源、日期、链接、地区/分类）。
"""
import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "data" / "search_index.json"


def load(rel, default=None):
    p = ROOT / rel
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return default


def clip(s, n=90):
    s = " ".join(str(s or "").split())
    return s[:n]


def main():
    items = []

    news = load("data/news.json", {}) or {}
    for a in news.get("articles", []):
        items.append({
            "id": str(a.get("id", "")),
            "k": "news",
            "t": a.get("zh_title") or a.get("title") or "",
            "ty": a.get("yue_title") or "",
            "te": a.get("title") or "",
            "s": a.get("source") or "",
            "d": str(a.get("published") or a.get("time") or "")[:10],
            "u": a.get("link") or "",
            "c": a.get("category") or "",
            "x": clip(a.get("zh_summary") or a.get("summary"), 80),
        })

    gba = load("data/gba_news.json", {}) or {}
    for a in gba.get("articles", []):
        items.append({
            "id": str(a.get("id", "")),
            "k": "gba",
            "t": a.get("zh_title") or a.get("title") or "",
            "ty": a.get("yue_title") or "",
            "to": a.get("title") or "",
            "s": a.get("source") or "",
            "d": str(a.get("published") or a.get("published_at") or "")[:10],
            "u": a.get("url") or "",
            "c": a.get("city") or "",
            "x": clip(a.get("summary"), 80),
        })

    gov = load("data/gov.json", {}) or {}
    for a in gov.get("articles", []):
        items.append({
            "id": str(a.get("id", "")),
            "k": "gov",
            "t": a.get("title") or "",
            "s": a.get("source") or "",
            "d": str(a.get("published") or "")[:10],
            "u": a.get("link") or "",
            "c": a.get("region_name") or "",
            "g": " ".join(a.get("tags") or []),
            "x": clip(a.get("summary"), 80),
            "dl": a.get("deadline") or "",
            "dn": a.get("doc_no") or "",
        })

    topics = load("data/topics.json", {}) or {}
    for tp in topics.get("topics", []):
        items.append({
            "id": str(tp.get("id", "")),
            "k": "topic",
            "t": tp.get("zh_title") or tp.get("title") or "",
            "ty": tp.get("yue_title") or "",
            "te": tp.get("title") or "",
            "s": f"{tp.get('source_count', 0)} 源 / {tp.get('article_count', 0)} 篇",
            "d": str(tp.get("last_seen") or "")[:10],
            "u": f"/topic/{tp.get('id', '')}",
            "c": tp.get("category") or "",
            "x": clip(tp.get("summary"), 80),
        })

    items.sort(key=lambda x: x.get("d") or "", reverse=True)
    data = {
        "schema_version": "1.0",
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "count": len(items),
        "by_kind": {k: sum(1 for i in items if i["k"] == k) for k in ("news", "gba", "gov", "topic")},
        "items": items,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"search_index: {data['count']} items {data['by_kind']} -> {OUT} ({OUT.stat().st_size//1024} KB)")


if __name__ == "__main__":
    main()
