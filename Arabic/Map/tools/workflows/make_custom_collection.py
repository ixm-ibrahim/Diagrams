"""Move a locally added book out of the NahwSarf collection into its own custom collection
(TurathCollections\\Custom\\Nahw), built in the same shape the Turath kit expects (books/, catalogs/subset.sqlite,
catalog.json, manifest.sqlite, collection.json), then update both collections' search indexes with the kit.

Usage: python -I -X utf8 make_custom_collection.py BOOK_ID
"""
import datetime, hashlib, json, shutil, sqlite3, subprocess, sys
from pathlib import Path

BID = int(sys.argv[1])
COLL = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\TurathCollections")
SRC = COLL / "31 - NahwSarf"
DST = COLL / "Custom" / "Nahw"
KIT = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\TurathKit\turath.py")


def digest(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


src_book = SRC / "books" / str(BID)
dst_book = DST / "books" / str(BID)
assert src_book.exists() or dst_book.exists(), "the book is in neither collection"
(DST / "books").mkdir(parents=True, exist_ok=True)
(DST / "catalogs").mkdir(exist_ok=True)
if src_book.exists():
    if dst_book.exists():
        shutil.rmtree(dst_book)
    shutil.move(str(src_book), str(dst_book))
    print("moved", src_book, "->", dst_book)

# ---- catalogue (pinned subset), same schema as the source collection's
s = sqlite3.connect(SRC / "catalogs" / "subset.sqlite")
book_row = s.execute("SELECT id, json FROM books WHERE id=?", (BID,)).fetchone()
meta_row = s.execute("SELECT book_id, json FROM book_meta WHERE book_id=?", (BID,)).fetchone()
aid = json.loads(book_row[1])["author_id"] if book_row else None
author_row = s.execute("SELECT id, json FROM authors WHERE id=?", (aid,)).fetchone() if aid else None
bio_row = s.execute("SELECT author_id, json FROM author_bios WHERE author_id=?", (aid,)).fetchone() if aid else None
cat_rows = s.execute("SELECT id, json FROM cats").fetchall()
snap = s.execute("SELECT data_version, metadata_version FROM snapshot_meta").fetchone()
schema = [r[0] for r in s.execute("SELECT sql FROM sqlite_master WHERE type='table'")]
s.close()
cat_db = DST / "catalogs" / "subset.sqlite"
d = sqlite3.connect(cat_db)
for sql in schema:
    d.execute(sql.replace("CREATE TABLE", "CREATE TABLE IF NOT EXISTS"))
if book_row:
    d.execute("INSERT OR REPLACE INTO books VALUES (?,?)", book_row)
    d.execute("INSERT OR REPLACE INTO book_meta VALUES (?,?)", meta_row)
    if author_row:
        d.execute("INSERT OR REPLACE INTO authors VALUES (?,?)", author_row)
    if bio_row:
        d.execute("INSERT OR REPLACE INTO author_bios VALUES (?,?)", bio_row)
for r in cat_rows:
    d.execute("INSERT OR REPLACE INTO cats VALUES (?,?)", r)
if snap and not d.execute("SELECT 1 FROM snapshot_meta").fetchone():
    d.execute("INSERT INTO snapshot_meta VALUES (?,?)", snap)
d.commit()
d.close()
(DST / "catalog.json").write_text(json.dumps({"path": "catalogs/subset.sqlite", "source": "local custom collection: books added by hand from scans, not from turath.io",
                                              "retrieved": datetime.datetime.now(datetime.timezone.utc).isoformat(), "sha256": digest(cat_db)}, ensure_ascii=False, indent=2), encoding="utf-8")

# ---- manifest
m = sqlite3.connect(SRC / "manifest.sqlite")
assets = m.execute("SELECT * FROM assets WHERE book_id=?", (BID,)).fetchall()
m.close()
md = sqlite3.connect(DST / "manifest.sqlite")
md.execute("CREATE TABLE IF NOT EXISTS assets (path TEXT PRIMARY KEY, book_id INTEGER, kind TEXT, url TEXT, status TEXT, bytes INTEGER, sha256 TEXT, checked TEXT, detail TEXT)")
for r in assets:
    md.execute("INSERT OR REPLACE INTO assets VALUES (?,?,?,?,?,?,?,?,?)", r)
md.commit()
print("custom manifest rows:", md.execute("SELECT path, kind FROM assets").fetchall())
md.close()
(DST / "collection.json").write_text(json.dumps({"source": "local", "category_ids": [31], "selected_books": 1, "local_additions": [BID],
                                                 "note": "Custom Nahw collection: books not on turath.io, added from scans by page transcription."}, ensure_ascii=False, indent=2), encoding="utf-8")

# ---- take the book out of the NahwSarf collection
m = sqlite3.connect(SRC / "manifest.sqlite")
m.execute("DELETE FROM assets WHERE book_id=?", (BID,))
m.commit(); m.close()
s = sqlite3.connect(SRC / "catalogs" / "subset.sqlite")
s.execute("DELETE FROM books WHERE id=?", (BID,))
s.execute("DELETE FROM book_meta WHERE book_id=?", (BID,))
if aid and aid >= 900000:
    s.execute("DELETE FROM authors WHERE id=?", (aid,))
    s.execute("DELETE FROM author_bios WHERE author_id=?", (aid,))
s.commit(); s.close()
cj = SRC / "collection.json"
c = json.loads(cj.read_text(encoding="utf-8"))
c["selected_books"] = 213
c.pop("local_additions", None)
cj.write_text(json.dumps(c, ensure_ascii=False, indent=2), encoding="utf-8")
print("removed from the NahwSarf catalogue and manifest")

# ---- indexes
for root in (DST, SRC):
    r = subprocess.run([sys.executable, "-X", "utf8", str(KIT), "--root", str(root), "index"], capture_output=True, text=True, encoding="utf-8")
    tail = "\n".join((r.stdout or r.stderr).strip().splitlines()[-6:])
    print(f"index {root.name}:\n{tail}")
r = subprocess.run([sys.executable, "-X", "utf8", str(KIT), "--root", str(DST), "toc", "--book", str(BID), "--json"], capture_output=True, text=True, encoding="utf-8")
print("custom toc headings:", len(json.loads(r.stdout).get("headings", [])) if r.stdout.strip().startswith("{") else r.stderr[:300])
