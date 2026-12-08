"""Assemble a Turath-shaped book folder (text.json, metadata.json, catalog-record.json) from the
page transcriptions txt/pNNN.json. Usage: python -I -X utf8 build_book.py TXT_DIR OUT_DIR [--pages N]"""
import json, re, sys, time
from pathlib import Path

TXT = Path(sys.argv[1])
OUT = Path(sys.argv[2])
NPAGES = int(sys.argv[sys.argv.index("--pages") + 1]) if "--pages" in sys.argv else 600
BOOK_ID, AUTHOR_ID = 900001, 900001
NAME, AUTHOR = "النحو التطبيقي", "خالد عبد العزيز"
INFO = ("الكتاب: النحو التطبيقي\nالمؤلف: خالد عبد العزيز\nالناشر: دار اللؤلؤة للنشر والتوزيع، المنصورة - مصر\n"
        "الطبعة: الثالثة ١٤٤٠هـ - ٢٠١٩م\nعدد الصفحات: ٦٠٠\n[ترقيم الكتاب موافق للمطبوع]\n"
        "[نص مستخرج من المصورة بالقراءة الآلية صفحةً صفحة، وروجع على نسخة منسوخة من قارئ آخر؛ أُضيف محليًا وليس من موقع تراث]")
AR_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")

pages = {}
missing = []
for i in range(1, NPAGES + 1):
    f = TXT / f"p{i:03d}.json"
    if not f.exists():
        missing.append(i)
        continue
    try:
        d = json.loads(f.read_text(encoding="utf-8-sig"))
    except Exception as e:
        missing.append(i)
        print("bad json", f.name, e)
        continue
    pages[i] = d

# printed-page offset: the most common (pdf page - printed page)
from collections import Counter
offs = Counter()
for i, d in pages.items():
    pp = d.get("printed_page")
    if isinstance(pp, int) and pp > 0:
        offs[i - pp] += 1
offset = offs.most_common(1)[0][0] if offs else 1
print("pdf-minus-printed offset:", offset, "| votes:", offs.most_common(3), "| missing pages:", len(missing), missing[:20])

def level_of(title):
    t = title.strip()
    if re.match(r"^(الباب|القسم)\b", t):
        return 1
    if re.match(r"^(الفصل|الملاحق|ملحق|المقدمة|مقدمة|الفهرس|فهرس|المحتويات|الخاتمة|تمهيد)\b", t):
        return 2
    return 3

records, headings, page_map, print_to_rec, page_headings = [], [], [], {}, {}
first_printed, last_printed = None, None
for i in range(1, NPAGES + 1):
    printed = i - offset
    if printed < 1:
        continue                      # cover and anything before the first printed page
    d = pages.get(i)
    rec = len(records) + 1
    lines_out = []
    if d:
        body = (d.get("body") or "").replace("\r", "")
        for line in body.split("\n"):
            m = re.match(r"^\s*#+\s*(.+?)\s*$", line)
            if m:
                title = m.group(1).strip(" :：")
                if title:
                    headings.append({"title": title, "level": level_of(title), "page": rec})
                    page_headings.setdefault(str(rec), []).append(len(headings))
                    lines_out.append(f'<span data-type="title" id=toc-{len(headings)}>{title}</span>')
                    continue
            lines_out.append(line)
        fn = (d.get("footnotes") or "").strip()
        if fn:
            lines_out.append("")
            lines_out.extend(fn.split("\n"))
    text = "\n".join(l.rstrip() for l in lines_out).strip("\n")
    records.append({"text": text, "vol": "1", "page": printed})
    key = f"1,{printed}"
    page_map.append(key)
    print_to_rec[key] = rec
    first_printed = first_printed if first_printed is not None else printed
    last_printed = printed

meta = {"id": BOOK_ID, "name": NAME, "type": 1, "printed": 1,
        "pdf_links": {"root": "النحو والصرف/النحو التطبيقي - خالد عبد العزيز - دار اللؤلؤة", "files": ["001.pdf"]},
        "info": INFO, "info_long": "", "version": "1.0", "author_id": AUTHOR_ID, "cat_id": 31,
        "date_built": int(time.time()), "author_page_start": 1}
indexes = {"volumes": ["1"], "headings": headings, "print_pg_to_pg": print_to_rec,
           "volume_bounds": {"1": [first_printed, last_printed]}, "page_map": page_map,
           "page_headings": page_headings, "non_author": []}
OUT.mkdir(parents=True, exist_ok=True)
(OUT / "metadata.json").write_text(json.dumps({"meta": meta, "indexes": indexes}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
# text.json mirrors the Turath file: the same obfuscated keys, then the pages
obf_meta = dict(zip("ٌٍَُِّْٕٖٓٔٗ", [meta[k] for k in ("id", "name", "type", "printed", "pdf_links", "info", "info_long", "version", "author_id", "cat_id", "date_built", "author_page_start")]))
obf_idx = dict(zip("ٜٟٙٚٛٝٞ", [indexes[k] for k in ("volumes", "headings", "print_pg_to_pg", "volume_bounds", "page_map", "page_headings", "non_author")]))
text_json = {"ً": obf_meta, "٘": obf_idx, "pages": records}
tj = json.dumps(text_json, ensure_ascii=False, separators=(",", ":"))
(OUT / "text.json").write_text(tj, encoding="utf-8")
(OUT / "catalog-record.json").write_text(json.dumps({"id": BOOK_ID, "name": NAME, "author_id": AUTHOR_ID, "cat_id": 31, "has_pdf": True,
                                                     "size": len(tj.encode("utf-8")), "page_count": len(records)}, ensure_ascii=False, indent=2), encoding="utf-8")
print(f"records {len(records)} (printed {first_printed}..{last_printed}); headings {len(headings)}; "
      f"levels {Counter(h['level'] for h in headings)}; empty records {sum(1 for r in records if not r['text'])}")
for h in headings[:60]:
    print("  ", "  " * (h["level"] - 1) + h["title"], "@", h["page"])
