#!/usr/bin/env python3
"""检查 src/sources.json（以及可选的 sources_candidates.json）里的 RSS 是否可用。

输出每个源抓到的条目数；不修改任何文件。CI 里用 feedcheck.yml 手动/每周跑。
"""
import concurrent.futures
import json
import sys
import urllib.request
from pathlib import Path

import feedparser


def check(source, timeout=20):
    url = source['rss']
    try:
        req = urllib.request.Request(url, headers={
            'User-Agent': 'Mozilla/5.0 (compatible; GlobalNewsBot/1.0)',
            'Accept': 'application/rss+xml, application/xml, text/xml, */*',
        })
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
        feed = feedparser.parse(raw)
        return source['id'], len(feed.entries), ''
    except Exception as exc:
        return source['id'], 0, f'{type(exc).__name__}: {str(exc)[:90]}'


def main():
    files = ['src/sources.json']
    if Path('src/sources_candidates.json').exists():
        files.append('src/sources_candidates.json')

    sources = []
    for path in files:
        data = json.load(open(path, encoding='utf-8'))
        sources.extend(data['sources'])

    results = []
    with concurrent.futures.ThreadPoolExecutor(16) as pool:
        futures = [pool.submit(check, s) for s in sources]
        for future in concurrent.futures.as_completed(futures):
            results.append(future.result())

    ok = [r for r in results if r[1] > 0]
    dead = [r for r in results if r[1] == 0]
    print(f'== {len(ok)} ok / {len(results)} checked ==')
    for sid, count, err in sorted(ok, key=lambda r: -r[1]):
        print(f'OK   {sid:26s} {count:4d}')
    print('== empty / failed ==')
    for sid, count, err in sorted(dead):
        print(f'BAD  {sid:26s} {count:4d} {err}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
