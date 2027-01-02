#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成每日早报 daily、广州24h gz.json 与 RSS 订阅源 docs/rss.xml。

输入：data/brief.json、data/news.json、data/gov.json、data/gba_news.json、data/weather.json
输出：
  - docs/data/daily/<YYYY-MM-DD>.json + docs/data/daily/index.json（保留旧日期，不覆盖历史）
  - data/gz.json + docs/data/gz.json
  - docs/rss.xml

纯标准库；幂等；每次打印统计。
"""
from __future__ import annotations

import datetime as dt
import email.utils
import json
import re
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
DOCS_DATA = ROOT / "docs" / "data"
DAILY_DIR = DOCS_DATA / "daily"
SCHEMA_VERSION = "1.0.0"
CST = dt.timezone(dt.timedelta(hours=8))

GZ_KEYWORDS = ("广州", "佛山", "广东", "大湾区", "深圳", "珠海", "香港", "澳门")
GZ_WINDOW_H = 48
GZ_LIMIT = 150
RSS_LIMIT = 30


# ── 工具函数 ───────────────────────────────────────────────────────────────
def read_json(path: Path, default=None):
    try:
        return json.loads(path.read_text("utf-8"))
    except Exception as e:
        print(f"!! 读取 {path.name} 失败：{str(e)[:80]}")
        return default if default is not None else {}


def parse_dt(value):
    """解析 ISO 时间或 YYYY-MM-DD；日期型按 UTC+8 当日结束（23:59:59）宽容处理。"""
    s = str(value or "").strip()
    if not s:
        return None
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
            d = dt.date.fromisoformat(s)
            return dt.datetime(d.year, d.month, d.day, 23, 59, 59, tzinfo=CST).astimezone(dt.timezone.utc)
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        d = dt.datetime.fromisoformat(s)
        if d.tzinfo is None:
            d = d.replace(tzinfo=dt.timezone.utc)
        return d.astimezone(dt.timezone.utc)
    except Exception:
        return None


def iso_now() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def is_chinese(text: str) -> bool:
    t = (text or "").strip()
    if not t:
        return False
    cjk = len(re.findall(r"[\u4e00-\u9fff]", t))
    visible = len(re.sub(r"\s", "", t))
    return cjk >= 2 and visible > 0 and cjk / visible >= 0.25


def cst_date(d: dt.datetime) -> str:
    return d.astimezone(CST).strftime("%Y-%m-%d")


# ── daily ──────────────────────────────────────────────────────────────────
def build_daily(brief: dict, news_articles: list[dict]) -> list[dict]:
    by_url: dict[str, dict] = {}
    by_title: dict[str, dict] = {}
    for a in news_articles:
        for u in (a.get("link"), a.get("url")):
            if u:
                by_url[str(u)] = a
        for t in (a.get("title"), a.get("zh_title")):
            if t:
                by_title[str(t).strip()] = a

    groups: dict[str, list[dict]] = {}
    dates: list[str] = []
    for b in brief.get("items") or []:
        pub = parse_dt(b.get("published"))
        if pub is None:
            continue
        date = cst_date(pub)
        if date not in groups:
            groups[date] = []
            dates.append(date)
        m = by_url.get(str(b.get("url") or "")) or by_title.get(str(b.get("title") or "").strip()) or {}
        title = (m.get("title") or b.get("title") or "").strip()
        zh_title = (b.get("zh_title") or m.get("zh_title") or
                    (b.get("title") if is_chinese(b.get("title") or "") else "") or "").strip()
        item = {
            "id": str(b.get("id") or m.get("id") or ""),
            "title": title,
            "zh_title": zh_title,
            "yue_title": str(b.get("yue_title") or m.get("yue_title") or "").strip(),
            "summary": str(m.get("summary") or "").strip(),
            "zh_summary": str(b.get("zh_summary") or m.get("zh_summary") or "").strip(),
            "yue_summary": str(b.get("yue_summary") or m.get("yue_summary") or "").strip(),
            "source": str(b.get("source") or m.get("source") or ""),
            "published": str(b.get("published") or m.get("published") or ""),
            "time": str(b.get("time") or ""),
            "url": str(b.get("url") or m.get("link") or m.get("url") or ""),
            "category": str(b.get("category") or m.get("category") or "general"),
        }
        groups[date].append(item)

    if not dates:
        print("[daily] brief 没有可用的 items")
        return []

    # 以最新 published 的 UTC+8 日期为“今天”
    today = max(dates)
    DAILY_DIR.mkdir(parents=True, exist_ok=True)
    now_iso = iso_now()
    written, skipped = [], []
    for date in sorted(dates):
        path = DAILY_DIR / f"{date}.json"
        if date != today and path.exists():
            skipped.append(date)
            continue
        payload = {
            "date": date,
            "generated_at": now_iso,
            "items": groups[date],
        }
        path.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
        written.append(date)

    # 扫描已有日期，生成 index
    all_dates = []
    for p in DAILY_DIR.iterdir():
        if p.is_file() and re.fullmatch(r"\d{4}-\d{2}-\d{2}\.json", p.name):
            all_dates.append(p.name[:-5])
    all_dates.sort(reverse=True)
    index = {
        "schema_version": SCHEMA_VERSION,
        "updated": now_iso,
        "dates": all_dates,
    }
    (DAILY_DIR / "index.json").write_text(
        json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[daily] 写入 {written or '无'}；跳过旧日期 {skipped or '无'}；index 日期 {len(all_dates)} 个")
    return all_dates


# ── gz.json ────────────────────────────────────────────────────────────────
def build_gz(news_articles, gov_articles, gba_articles, weather):
    now = dt.datetime.now(dt.timezone.utc)
    cutoff = now - dt.timedelta(hours=GZ_WINDOW_H)
    items: list[dict] = []

    def fresh(d: dt.datetime | None) -> bool:
        if d is None:
            return False
        # 允许少量未来时间偏差（源站时区/时钟误差）
        return d >= cutoff and d <= now + dt.timedelta(hours=24)

    # gov：广州 + 佛山各区全部（region_name / region_id）
    for a in gov_articles:
        pub = parse_dt(a.get("published"))
        if not fresh(pub):
            continue
        title = str(a.get("title") or "").strip()
        items.append({
            "id": str(a.get("id") or a.get("link") or title),
            "kind": "gov",
            "title": title,
            "zh_title": title,
            "yue_title": "",
            "summary": str(a.get("summary") or "").strip(),
            "zh_summary": "",
            "yue_summary": "",
            "source": str(a.get("source") or ""),
            "published": str(a.get("published") or ""),
            "url": str(a.get("link") or a.get("url") or ""),
            "category": str(a.get("category") or "gov"),
            "region": str(a.get("region_name") or a.get("region_id") or ""),
            "_ts": pub,
        })

    # gba_news：大湾区新闻
    for a in gba_articles:
        pub = parse_dt(a.get("published") or a.get("published_at"))
        if not fresh(pub):
            continue
        title = str(a.get("title") or "").strip()
        items.append({
            "id": str(a.get("id") or a.get("url") or title),
            "kind": "gba",
            "title": title,
            "zh_title": str(a.get("zh_title") or title).strip(),
            "yue_title": str(a.get("yue_title") or "").strip(),
            "summary": str(a.get("summary") or "").strip(),
            "zh_summary": str(a.get("zh_summary") or "").strip(),
            "yue_summary": str(a.get("yue_summary") or "").strip(),
            "source": str(a.get("source") or ""),
            "published": str(a.get("published") or a.get("published_at") or ""),
            "url": str(a.get("url") or a.get("link") or ""),
            "category": str(a.get("category") or "gba"),
            "region": str(a.get("region") or a.get("city") or "gba"),
            "_ts": pub,
        })

    # news：标题/译文含关键词，或 category=china/asia
    for a in news_articles:
        pub = parse_dt(a.get("published") or a.get("published_at"))
        if not fresh(pub):
            continue
        title = str(a.get("title") or "").strip()
        zh_title = str(a.get("zh_title") or "").strip()
        hay = f"{title} {zh_title}"
        matched = next((k for k in GZ_KEYWORDS if k in hay), "")
        cat = str(a.get("category") or "")
        if not matched and cat not in ("china", "asia"):
            continue
        items.append({
            "id": str(a.get("id") or a.get("link") or title),
            "kind": "news",
            "title": title,
            "zh_title": zh_title,
            "yue_title": str(a.get("yue_title") or "").strip(),
            "summary": str(a.get("summary") or "").strip(),
            "zh_summary": str(a.get("zh_summary") or "").strip(),
            "yue_summary": str(a.get("yue_summary") or "").strip(),
            "source": str(a.get("source") or ""),
            "published": str(a.get("published") or a.get("published_at") or ""),
            "url": str(a.get("link") or a.get("url") or ""),
            "category": cat or "general",
            "region": matched or "gba",
            "_ts": pub,
        })

    items.sort(key=lambda x: x["_ts"], reverse=True)
    items = items[:GZ_LIMIT]
    for it in items:
        it.pop("_ts", None)

    weather_out = []
    for c in (weather or {}).get("cities") or []:
        weather_out.append({
            "key": c.get("key", ""),
            "name": c.get("name", ""),
            "text": c.get("text", ""),
            "t_min": c.get("t_min"),
            "t_max": c.get("t_max"),
            "current_temp": c.get("current_temp"),
        })

    payload = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": iso_now(),
        "window_h": GZ_WINDOW_H,
        "count": len(items),
        "weather": weather_out,
        "items": items,
    }
    body = json.dumps(payload, ensure_ascii=False, indent=1)
    for p in (DATA / "gz.json", DOCS_DATA / "gz.json"):
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(body, encoding="utf-8")
    by_kind: dict[str, int] = {}
    for it in items:
        by_kind[it["kind"]] = by_kind.get(it["kind"], 0) + 1
    print(f"[gz] count={len(items)} kinds={by_kind} weather={len(weather_out)}")
    return payload


# ── rss.xml ────────────────────────────────────────────────────────────────
_ILLEGAL_XML = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffe\uffff]")


def xml_text(value) -> str:
    s = str(value or "")
    s = _ILLEGAL_XML.sub("", s)
    return escape(s)


def build_rss(news_articles: list[dict]):
    rows = []
    for a in news_articles:
        pub = parse_dt(a.get("published") or a.get("published_at"))
        if pub is None:
            continue
        rows.append((pub, a))
    rows.sort(key=lambda x: x[0], reverse=True)
    rows = rows[:RSS_LIMIT]

    now_iso = iso_now()
    last_build = email.utils.format_datetime(
        dt.datetime.fromisoformat(now_iso).astimezone(dt.timezone.utc))
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0">',
        '  <channel>',
        f'    <title>{xml_text("全球24h — news.unknow.one")}</title>',
        '    <link>https://news.unknow.one/</link>',
        f'    <description>{xml_text("全球24小时国际新闻聚合，三语标题摘要，中立报道。")}</description>',
        '    <language>zh-CN</language>',
        f'    <lastBuildDate>{xml_text(last_build)}</lastBuildDate>',
    ]
    for pub, a in rows:
        title = a.get("zh_title") or a.get("title") or ""
        link = a.get("link") or a.get("url") or ""
        desc = a.get("zh_summary") or a.get("summary") or ""
        desc = str(desc).strip()
        if len(desc) > 200:
            desc = desc[:200]
        pub_rfc = email.utils.format_datetime(pub.astimezone(dt.timezone.utc))
        cat = a.get("category") or ""
        lines.append("    <item>")
        lines.append(f"      <title>{xml_text(title)}</title>")
        lines.append(f"      <link>{xml_text(link)}</link>")
        lines.append(f'      <guid isPermaLink="true">{xml_text(link)}</guid>')
        lines.append(f"      <pubDate>{xml_text(pub_rfc)}</pubDate>")
        lines.append(f"      <description>{xml_text(desc)}</description>")
        if cat:
            lines.append(f"      <category>{xml_text(cat)}</category>")
        lines.append("    </item>")
    lines += ["  </channel>", "</rss>", ""]
    out = ROOT / "docs" / "rss.xml"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(lines), encoding="utf-8")
    print(f"[rss] 写入 {out.relative_to(ROOT)}，items={len(rows)}")


def main() -> int:
    brief = read_json(DATA / "brief.json", {})
    news = read_json(DATA / "news.json", {})
    gov = read_json(DATA / "gov.json", {})
    gba = read_json(DATA / "gba_news.json", {})
    weather = read_json(DATA / "weather.json", {})

    news_articles = news.get("articles") or []
    gov_articles = gov.get("articles") or []
    gba_articles = gba.get("articles") or []

    print(f"[build_daily] 输入 news={len(news_articles)} gov={len(gov_articles)} "
          f"gba={len(gba_articles)} brief={len(brief.get('items') or [])}")

    build_daily(brief, news_articles)
    build_gz(news_articles, gov_articles, gba_articles, weather)
    build_rss(news_articles)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
