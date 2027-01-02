#!/usr/bin/env python3
"""构建在线电台数据 docs/data/music.json
数据源：Radio Browser 公共 API（https://api.radio-browser.info），无需 key。
只保留 HTTPS 直连流（MP3/AAC/OGG，排除 m3u8/HLS），避免 mixed content。
分类：世界热门（带经纬度，可上地图）+ 中文电台（含粤语）+ 少量其他。
失败时保留已有文件，不覆盖。
"""
import json
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "data" / "music.json"
HOSTS = ["de1.api.radio-browser.info", "de2.api.radio-browser.info", "at1.api.radio-browser.info", "nl1.api.radio-browser.info"]
UA = {"User-Agent": "news.unknow.one/1.0 (music radio directory)"}
OK_CODECS = {"MP3", "AAC", "AAC+", "OGG", "OPUS"}


def fetch(params):
    last = None
    for host in HOSTS:
        for _attempt in range(2):
            try:
                url = f"https://{host}/json/stations/search?" + urllib.parse.urlencode(params)
                req = urllib.request.Request(url, headers=UA)
                with urllib.request.urlopen(req, timeout=30) as r:
                    data = json.load(r)
                if isinstance(data, list):
                    return data
            except Exception as e:  # noqa: BLE001
                last = e
                time.sleep(1)
    raise RuntimeError(f"radio-browser fetch failed: {last}")


def usable(s):
    url = str(s.get("url_resolved") or "")
    if not url.startswith("https://"):
        return False
    low = url.lower()
    if ".m3u8" in low or low.endswith(".m3u"):
        return False
    codec = str(s.get("codec") or "").upper()
    if codec and codec not in OK_CODECS:
        return False
    return bool(s.get("stationuuid") and s.get("name"))


def compact(s, zh=False, yue=False):
    lang = str(s.get("language") or "")
    cc = str(s.get("countrycode") or "").upper()
    tags = [str(t).strip() for t in str(s.get("tags") or "").split(",") if str(t).strip()][:6]
    lat, lon = s.get("geo_lat"), s.get("geo_long")
    try:
        lat = round(float(lat), 4) if lat not in (None, "") else None
        lon = round(float(lon), 4) if lon not in (None, "") else None
    except (TypeError, ValueError):
        lat = lon = None
    return {
        "id": str(s.get("stationuuid")),
        "n": str(s.get("name") or "").strip()[:120],
        "u": str(s.get("url_resolved")),
        "hp": str(s.get("homepage") or "")[:200],
        "c": str(s.get("country") or "").strip(),
        "cc": cc,
        "st": str(s.get("state") or "").strip()[:60],
        "l": lang[:60],
        "tg": tags,
        "cd": str(s.get("codec") or "").upper(),
        "br": int(s.get("bitrate") or 0),
        "lat": lat,
        "lon": lon,
        "ck": int(s.get("clickcount") or 0),
        "zh": bool(zh),
        "yue": bool(yue),
    }


def main():
    try:
        top = fetch({"limit": 500, "hidebroken": "true", "order": "clickcount", "reverse": "true", "has_geo_info": "true"})
        zh_raw = fetch({"limit": 200, "hidebroken": "true", "language": "chinese", "order": "clickcount", "reverse": "true"})
        yue_raw = fetch({"limit": 50, "hidebroken": "true", "language": "cantonese", "order": "clickcount", "reverse": "true"})
    except Exception as e:  # noqa: BLE001
        print("music: fetch failed, keep existing file:", e, file=sys.stderr)
        sys.exit(0)

    seen = {}
    stations = []

    def add(rows, flag_zh=False, flag_yue=False, limit=None, extra_filter=None):
        n = 0
        for s in rows:
            if not usable(s):
                continue
            if extra_filter and not extra_filter(s):
                continue
            sid = str(s.get("stationuuid"))
            if sid in seen:
                if flag_yue:
                    seen[sid]["yue"] = True
                if flag_zh:
                    seen[sid]["zh"] = True
                continue
            item = compact(s, zh=flag_zh, yue=flag_yue)
            lang_low = item["l"].lower()
            if "chinese" in lang_low or "cantonese" in lang_low or "mandarin" in lang_low:
                item["zh"] = True
            if "cantonese" in lang_low:
                item["yue"] = True
            if item["cc"] in ("CN", "HK", "TW", "MO") or "china" in item["c"].lower() or "taiwan" in item["c"].lower():
                if not flag_zh and ("chinese" in lang_low or "cantonese" in lang_low):
                    item["zh"] = True
            seen[sid] = item
            stations.append(item)
            n += 1
            if limit and n >= limit:
                break

    # 世界热门：必须有坐标，且排除纯中文频道（下面单独加）
    add(top, flag_zh=False, limit=260, extra_filter=lambda s: bool(s.get("geo_lat") and s.get("geo_long")))
    # 中文电台：优先带坐标的，再补无坐标的
    zh_geo = [s for s in zh_raw if s.get("geo_lat") and s.get("geo_long")]
    zh_nogeo = [s for s in zh_raw if not (s.get("geo_lat") and s.get("geo_long"))]
    add(zh_geo, flag_zh=True, limit=80)
    add(zh_nogeo, flag_zh=True, limit=120)
    add(yue_raw, flag_zh=True, flag_yue=True, limit=20)

    # 去重名称
    name_seen = {}
    cleaned = []
    for it in stations:
        key = it["n"].lower()
        if not key or key in name_seen:
            continue
        name_seen[key] = True
        cleaned.append(it)

    located = sum(1 for s in cleaned if s["lat"] is not None and s["lon"] is not None)
    zh_count = sum(1 for s in cleaned if s["zh"])
    yue_count = sum(1 for s in cleaned if s["yue"])
    out = {
        "schema_version": "1.0",
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "Radio Browser (radio-browser.info) 公共目录",
        "note": "电台为公开网络广播流，版权归各电台所有；播放直接来自电台服务器。链接由 Radio Browser 目录提供，本站不存储音频。",
        "count": len(cleaned),
        "located": located,
        "zh_count": zh_count,
        "yue_count": yue_count,
        "stations": cleaned,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"music: stations={len(cleaned)} located={located} zh={zh_count} yue={yue_count} -> {OUT.stat().st_size//1024} KB")


if __name__ == "__main__":
    main()
