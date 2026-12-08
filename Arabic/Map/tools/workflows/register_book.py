"""Register the assembled book in the NahwSarf collection the way the Turath kit expects:
copy the files under books/<id>/, add rows to catalogs/subset.sqlite and manifest.sqlite, bump collection.json.
Usage: python -I -X utf8 register_book.py BOOK_DIR PDF_PATH LIB_ROOT"""
import hashlib, json, shutil, sqlite3, sys, datetime
from pathlib import Path

SRC, PDF, LIB = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
rec = json.loads((SRC / "catalog-record.json").read_text(encoding="utf-8"))
bid, aid = rec["id"], rec["author_id"]
meta = json.loads((SRC / "metadata.json").read_text(encoding="utf-8"))["meta"]
dest = LIB / "books" / str(bid)
(dest / "pdf").mkdir(parents=True, exist_ok=True)
for name in ("text.json", "metadata.json", "catalog-record.json"):
    shutil.copyfile(SRC / name, dest / name)
shutil.copyfile(PDF, dest / "pdf" / "001.pdf")
print("copied to", dest)

def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

now = datetime.datetime.now(datetime.timezone.utc).isoformat()
SOURCE = "https://philadelphia.edu.jo/centers/LanguageCenter/pdf/applied-grammar.pdf"
c = sqlite3.connect(LIB / "manifest.sqlite")
rows = [
    (f"books/{bid}/metadata.json", bid, "metadata", f"local://transcribed/{bid}/metadata.json", "ok", (dest / "metadata.json").stat().st_size, sha(dest / "metadata.json"), now, json.dumps({"source": "built locally from a page-by-page transcription of the scan", "scan": SOURCE})),
    (f"books/{bid}/text.json", bid, "text", f"local://transcribed/{bid}/text.json", "ok", (dest / "text.json").stat().st_size, sha(dest / "text.json"), now, json.dumps({"page_records": rec["page_count"], "source": "built locally from a page-by-page transcription of the scan", "scan": SOURCE})),
    (f"books/{bid}/pdf/001.pdf", bid, "pdf", SOURCE, "ok", (dest / "pdf" / "001.pdf").stat().st_size, sha(dest / "pdf" / "001.pdf"), now, "{}"),
]
for r in rows:
    c.execute("INSERT OR REPLACE INTO assets (path, book_id, kind, url, status, bytes, sha256, checked, detail) VALUES (?,?,?,?,?,?,?,?,?)", r)
c.commit()
print("manifest rows:", c.execute("select path, kind, status from assets where book_id=?", (bid,)).fetchall())
c.close()

s = sqlite3.connect(LIB / "catalogs" / "subset.sqlite")
s.execute("INSERT OR REPLACE INTO books (id, json) VALUES (?, ?)", (bid, json.dumps({"id": bid, "name": rec["name"], "author_id": aid, "cat_id": 31, "has_pdf": True, "size": rec["size"], "page_count": rec["page_count"]}, ensure_ascii=False)))
s.execute("INSERT OR REPLACE INTO book_meta (book_id, json) VALUES (?, ?)", (bid, json.dumps({"book_id": bid, "info": meta["info"], "info_long": ""}, ensure_ascii=False)))
s.execute("INSERT OR REPLACE INTO authors (id, json) VALUES (?, ?)", (aid, json.dumps({"id": aid, "name": "خالد عبد العزيز", "death": None, "books": [bid]}, ensure_ascii=False)))
s.execute("INSERT OR REPLACE INTO author_bios (author_id, json) VALUES (?, ?)", (aid, json.dumps({"author_id": aid, "id": aid, "is_deleted": "0", "name": "خالد عبد العزيز", "biography": "مؤلف معاصر؛ كتابه النحو التطبيقي صدر عن دار اللؤلؤة بالمنصورة (الطبعة الثالثة ١٤٤٠هـ - ٢٠١٩م). أُضيف الكتاب محليًا من مصورته، وليس من فهرس تراث."}, ensure_ascii=False)))
s.commit()
print("catalogue rows: books", s.execute("select count(*) from books").fetchone(), "authors", s.execute("select count(*) from authors").fetchone())
s.close()
cj = LIB / "collection.json"
d = json.loads(cj.read_text(encoding="utf-8"))
d["selected_books"] = int(d.get("selected_books", 0)) + (0 if d.get("local_additions") and bid in d["local_additions"] else 1)
d.setdefault("local_additions", [])
if bid not in d["local_additions"]:
    d["local_additions"].append(bid)
cj.write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")
print("collection.json:", d)
