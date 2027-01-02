#!/usr/bin/env python3
"""生成来源透明度数据 docs/data/sources.json
列出每个配置的 RSS 来源、最近一轮抓取成败、失败原因、当前收录条数与最新发布时间。
"""
import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load(rel, default=None):
    try:
        return json.loads((ROOT / rel).read_text(encoding="utf-8"))
    except Exception:
        return default


def main():
    sources = (load("src/sources.json", {}) or {}).get("sources", [])
    news = load("data/news.json", {}) or {}
    failures = load("data/news_fetch_failures.json", {}) or {}
    fail_list = failures.get("failures", []) if isinstance(failures, dict) else []

    by_rss = {f.get("rss"): f for f in fail_list if f.get("rss")}
    by_name = {}
    for f in fail_list:
        by_name.setdefault(f.get("name"), f)

    counts = {}
    latest = {}
    for a in news.get("articles", []):
        name = a.get("source") or ""
        counts[name] = counts.get(name, 0) + 1
        d = str(a.get("published") or a.get("time") or "")
        if d > latest.get(name, ""):
            latest[name] = d

    rows = []
    ok = 0
    for s in sources:
        f = by_rss.get(s.get("rss")) or by_name.get(s.get("name"))
        status = "failed" if f else "ok"
        if status == "ok":
            ok += 1
        rows.append({
            "id": s.get("id"), "name": s.get("name"), "country": s.get("country"),
            "language": s.get("language"), "rss": s.get("rss"),
            "categories": s.get("categories", []), "tier": s.get("tier"),
            "priority": s.get("priority"),
            "status": status,
            "error": (f or {}).get("error", ""),
            "article_count": counts.get(s.get("name"), 0),
            "latest": latest.get(s.get("name"), ""),
        })

    data = {
        "schema_version": "1.0",
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "news_updated": news.get("updated", ""),
        "total": len(rows),
        "ok": ok,
        "failed": len(rows) - ok,
        "articles": news.get("total", len(news.get("articles", []))),
        "sources": rows,
    }
    out = ROOT / "docs" / "data" / "sources.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"sources_status: total={len(rows)} ok={ok} failed={len(rows)-ok} articles={data['articles']}")


if __name__ == "__main__":
    main()
