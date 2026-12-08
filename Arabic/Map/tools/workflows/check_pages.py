"""Score every transcribed page (txt/pNNN.json) against two independent readings of the same scan:
the user's copied text (a reading by another engine, no page breaks) and the Windows OCR words.
Prints the outliers: pages whose transcription shares too few words with both references, or that
are missing. Usage: python -I -X utf8 check_pages.py TXT_DIR OCR_JSONL COPY_TXT [--pages N] [--list]"""
import json, re, sys
from pathlib import Path

TXT, OCR, COPY = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
N = int(sys.argv[sys.argv.index("--pages") + 1]) if "--pages" in sys.argv else 600
dia = re.compile(r"[ً-ْٰـ]")


def words(s):
    return [dia.sub("", w) for w in re.findall(r"[ء-ي]+", s or "") if len(dia.sub("", w)) > 1]


copy = words(COPY.read_text(encoding="utf-8", errors="replace"))
copy_pos = {}
for i, w in enumerate(copy):
    copy_pos.setdefault(w, []).append(i)
ocr = {}
for line in OCR.read_text(encoding="utf-8").splitlines():
    o = json.loads(line)
    ws = []
    for l in o["lines"]:
        ws += [w["t"] for w in l["words"]]
    ocr[o["page"]] = set(words(" ".join(ws)))

rows, missing = [], []
for i in range(1, N + 1):
    f = TXT / f"p{i:03d}.json"
    if not f.exists():
        missing.append(i)
        continue
    try:
        d = json.loads(f.read_text(encoding="utf-8-sig"))
    except Exception:
        missing.append(i)
        continue
    tw = words((d.get("body") or "") + " " + (d.get("footnotes") or ""))
    tws = set(tw)
    # copy: locate the densest window of the copied text for this page's words
    hits = sorted(p for w in tws for p in copy_pos.get(w, [])[:50])
    best = 0
    if hits and tw:
        span = max(len(tw) * 2, 60)
        j = 0
        for k in range(len(hits)):
            while hits[k] - hits[j] > span:
                j += 1
            best = max(best, k - j + 1)
        # distinct words inside the best window
        best = min(best, len(tws))
    r_copy = best / len(tws) if tws else 0.0
    r_ocr = len(tws & ocr.get(i, set())) / len(tws) if tws else 0.0
    rows.append((i, d.get("kind"), d.get("printed_page"), len(tw), round(r_copy, 2), round(r_ocr, 2)))

import statistics
texty = [r for r in rows if r[1] == "text" and r[3] > 40]
mc = statistics.median(r[4] for r in texty) if texty else 0
mo = statistics.median(r[5] for r in texty) if texty else 0
print(f"pages scored {len(rows)}; missing {len(missing)} {missing[:30]}")
print(f"text pages {len(texty)}: median agreement with the copy {mc:.2f}, with Windows OCR {mo:.2f}")
out = [r for r in texty if r[4] < 0.6 and r[5] < 0.35]
print(f"outliers (copy < 0.60 and ocr < 0.35): {len(out)}")
for r in out:
    print("   page", r[0], "printed", r[2], "words", r[3], "copy", r[4], "ocr", r[5])
odd = [r for r in rows if r[1] != "text"]
print("non-text pages:", [(r[0], r[1]) for r in odd])
pp = [r for r in rows if isinstance(r[2], int)]
bad_pp = [r[0] for r in pp if r[0] - r[2] != 1]
print("printed-page offset not 1 on pages:", bad_pp[:40])
if "--list" in sys.argv:
    for r in rows:
        print(r)
