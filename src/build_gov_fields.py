#!/usr/bin/env python3
"""从政务条目正文摘要中提取结构化字段（规则、保守、可复核）：
- doc_no        政策文号，如 穗卫函〔2026〕114号
- deadline      办理/报名/公示/投标等截止日期 YYYY-MM-DD（多条取最晚，兼容更正公告）
- effective_date 施行/实施/生效日期 YYYY-MM-DD
只填充能够明确匹配的条目，未命中留空字符串；不修改原文 title/summary。
"""
import json
import re
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOV = ROOT / "data" / "gov.json"

DOC_NO_RE = re.compile(r'[\u4e00-\u9fff]{0,12}[〔\[【(（]\s*(?:19|20)\d{2}\s*[〕\]】)）]\s*\d+\s*号')
DATE = r'((?:20\d{2}年)?\d{1,2}月\d{1,2}日)'
DEADLINE_RES = [
    re.compile(r'(?:截止|报名|申报|申请|受理|报送|提交|反馈|征集|竞投|投标|获取采购文件)(?:时间|日期|期限)?(?:为|至|到|[:：])?\s*' + DATE),
    re.compile(r'(?:截止至|截止到)\s*' + DATE),
    re.compile(DATE + r'\s*(?:前|止|截止)'),
    re.compile(r'(?:即日起至|公示时间|公示期|报名时间|申报时间|受理时间|活动时间|竞投时间)[^0-9]{0,8}' + DATE),
]
EFFECTIVE_RE = re.compile(r'(?:自\s*' + DATE + r'\s*起|' + DATE + r'\s*起)\s*(?:施行|实施|执行|生效)')


def _to_iso(md: str, default_year: int):
    m = re.match(r'(?:(20\d{2})年)?(\d{1,2})月(\d{1,2})日', md)
    if not m:
        return None
    y = int(m.group(1)) if m.group(1) else default_year
    try:
        return datetime(y, int(m.group(2)), int(m.group(3))).date().isoformat()
    except ValueError:
        return None


def extract(article: dict):
    title = (article.get("title") or "").replace(" ", "")
    text = title + "。" + (article.get("summary") or "").replace(" ", "")
    pub = article.get("published") or ""
    try:
        year = int(pub[:4])
    except Exception:
        year = datetime.now(timezone.utc).year

    doc_no = ""
    m = DOC_NO_RE.search(title)
    if m:
        doc_no = m.group(0).strip("（()）")
        doc_no = doc_no.lstrip("：: ").strip()

    deadlines = []
    for rx in DEADLINE_RES:
        for dm in rx.finditer(text):
            iso = _to_iso(dm.group(1), year)
            if iso:
                deadlines.append(iso)
    pub_day = pub[:10]
    deadlines = [d for d in deadlines if not pub_day or d >= pub_day]
    deadline = max(deadlines) if deadlines else ""

    effective = ""
    em = EFFECTIVE_RE.search(text)
    if em:
        effective = _to_iso(em.group(1) or em.group(2), year) or ""
    if effective and pub[:10] and effective < pub[:10]:
        effective = ""

    return doc_no, deadline, effective


def main():
    data = json.loads(GOV.read_text(encoding="utf-8"))
    arts = data.get("articles", [])
    n_doc = n_dl = n_eff = 0
    for a in arts:
        doc_no, deadline, effective = extract(a)
        a["doc_no"] = doc_no
        a["deadline"] = deadline
        a["effective_date"] = effective
        n_doc += bool(doc_no)
        n_dl += bool(deadline)
        n_eff += bool(effective)
    data["fields_extracted"] = {
        "doc_no": n_doc, "deadline": n_dl, "effective_date": n_eff,
        "method": "regex_v1", "at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }
    out = json.dumps(data, ensure_ascii=False, indent=1)
    GOV.write_text(out, encoding="utf-8")
    dst = ROOT / "docs" / "data" / "gov.json"
    if dst.parent.exists():
        dst.write_text(out, encoding="utf-8")
    print(f"gov fields: total={len(arts)} doc_no={n_doc} deadline={n_dl} effective_date={n_eff}")


if __name__ == "__main__":
    main()
