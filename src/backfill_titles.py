#!/usr/bin/env python3
"""手动回填中文标题：用 LLM 批量补 data/news.json 里缺失的 zh_title，不抓 RSS。

用法（需要 AI_API_KEY；本机可先 source /root/nanhai/.ai.env）：
    python3 src/backfill_titles.py [limit]

它只改 data/news.json 和 docs/data/news.json 的 zh_title / one_line / zh_coverage，
不新增文章、不改抓取逻辑。
"""
import importlib.util
import json
import sys
from pathlib import Path


def load_fetch_news():
    path = Path(__file__).with_name('fetch_news.py')
    spec = importlib.util.spec_from_file_location('fetch_news', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main():
    limit = int(sys.argv[1]) if len(sys.argv) > 1 else None
    fn = load_fetch_news()
    if not fn.AI_API_KEY:
        print('未设置 DASHSCOPE_API_KEY / AI_API_KEY，无法回填')
        return 1

    path = Path('data/news.json')
    data = json.load(open(path, encoding='utf-8'))
    articles = data.get('articles', [])
    pending = [a for a in articles if not fn.is_chinese(a.get('zh_title'))]
    pending.sort(key=lambda a: a.get('published') or '', reverse=True)
    if limit:
        pending = pending[:limit]

    print(f'待补译 {len(pending)}/{len(articles)} 篇（模型 {fn.AI_MODEL}）')
    done = fn.llm_translate_titles(pending)
    done += fn.mymemory_translate_titles(pending)

    zh = sum(1 for a in articles if fn.is_chinese(a.get('zh_title')))
    data['zh_coverage'] = round(zh / len(articles), 4) if articles else 0.0
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=2, ensure_ascii=False)

    out = Path('docs/data/news.json')
    out.parent.mkdir(parents=True, exist_ok=True)
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=2, ensure_ascii=False)

    print(f'本次补译 {done} 篇；覆盖率 {zh}/{len(articles)} = {data["zh_coverage"]:.1%}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
