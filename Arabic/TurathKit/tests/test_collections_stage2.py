import contextlib,io,json,sqlite3,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from turathkit import collections as cc
from turathkit import stage2
from turathkit.archive import Archive,atomic_json,digest
class AddonTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)/'source';self.root.mkdir();self.dest=Path(self.tmp.name)/'collection'
        db=sqlite3.connect(self.root/'catalog.sqlite')
        for table,key in [('books','id'),('cats','id'),('authors','id'),('book_meta','book_id'),('author_bios','author_id')]:db.execute(f'CREATE TABLE {table} ({key} INTEGER,json TEXT)')
        for i,cat in [(1,31),(2,3)]:db.execute('INSERT INTO books VALUES (?,?)',(i,json.dumps(dict(id=i,name=f'Book {i}',cat_id=cat,author_id=i))))
        for i in [31,3]:db.execute('INSERT INTO cats VALUES (?,?)',(i,json.dumps(dict(id=i,name=str(i)))))
        db.commit();db.close();atomic_json(self.root/'catalog.json',{'path':'catalog.sqlite'})
        a=Archive(self.root);self.file=self.root/'books/1/text.json';atomic_json(self.file,{'pages':[]})
        a.db.execute('INSERT INTO assets VALUES (?,?,?,?,?,?,?,?,?)',('books/1/text.json',1,'text','https://example.org/1','ok',self.file.stat().st_size,digest(self.file),'now','{}'))
        a.db.execute('INSERT INTO assets VALUES (?,?,?,?,?,?,?,?,?)',('books/1/pdf/missing.pdf',1,'pdf','','not_listed',0,'','now',''))
        a.db.commit();a.db.close()
    def quiet_copy(self):
        with contextlib.redirect_stdout(io.StringIO()):cc.run(self.root,[31],self.dest)
    def test_subset_repeat_hash_and_original(self):
        before=digest(self.file);self.quiet_copy();self.quiet_copy()
        self.assertEqual(before,digest(self.file));self.assertEqual(before,digest(self.dest/'books/1/text.json'))
        with contextlib.closing(sqlite3.connect(self.dest/'catalogs/subset.sqlite')) as db:self.assertEqual(db.execute('SELECT id FROM books').fetchall(),[(1,)])
        self.assertFalse((self.dest/'books/2').exists())
    def test_corrupt_not_copied(self):
        self.file.write_text('changed');self.quiet_copy();self.assertFalse((self.dest/'books/1/text.json').exists())
    def test_refuse_nested(self):
        with self.assertRaises(ValueError):cc.run(self.root,[31],self.root/'bad')
    def test_discover_cached_candidates(self):
        page=self.root/'stage2/books/1/shamela-page.html';page.parent.mkdir(parents=True);page.write_text('<a href="https://example.org/scan.pdf">PDF</a>')
        with contextlib.redirect_stdout(io.StringIO()),patch('turathkit.stage2.urlopen',side_effect=AssertionError('Cache should avoid network')):stage2.discover(self.root,0)
        self.assertIn('https://example.org/scan.pdf',(self.root/'stage2/discovered-candidates.csv').read_text(encoding='utf-8-sig'))
    def test_failed_only_skips_unattempted(self):
        p=self.root/'candidates.csv';p.write_text('book_id,kind,url\n1,pdf,https://example.org/scan.pdf\n')
        with patch.object(Archive,'fetch',side_effect=AssertionError('Should skip')):stage2.fetch(self.root,p,True)
    def test_reject_local_url(self):
        for url in ['file:///etc/passwd','https://127.0.0.1/a.pdf','https://localhost/a.pdf']:
            with self.assertRaises(ValueError):stage2.public_url(url)
    def test_copied_candidate_inventory_is_filtered(self):
        ar=Archive(self.root/'stage2')
        for bid in (1,2):
            rel=f'books/{bid}/candidates/a.pdf';p=self.root/'stage2'/rel;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(b'%PDF-fixture %%EOF')
            ar.record(rel,bid,'pdf','https://example.org/a.pdf','ok',p.stat().st_size,digest(p),'{}')
        ar.db.close();self.quiet_copy()
        with contextlib.closing(sqlite3.connect(self.dest/'stage2/manifest.sqlite')) as db:self.assertEqual(db.execute('SELECT book_id FROM assets').fetchall(),[(1,)])
        self.assertTrue((self.dest/'stage2/books/1/candidates/a.pdf').is_file())
    def test_discovery_preserves_previous_candidates_outside_limit(self):
        out=self.root/'stage2';out.mkdir()
        stage2.write_csv(out/'discovered-candidates.csv',[dict(zip(stage2.FIELDS,[2,'pdf','https://example.org/previous.pdf','https://shamela.ws/book/2','unverified','previous run']))],stage2.FIELDS)
        page=out/'books/1/shamela-page.html';page.parent.mkdir(parents=True);page.write_text('<a href="https://example.org/new.pdf">PDF</a>')
        with contextlib.redirect_stdout(io.StringIO()):stage2.discover(self.root,1)
        self.assertIn('previous.pdf',(out/'discovered-candidates.csv').read_text())
    def test_candidate_report_written_after_interruption(self):
        p=self.root/'candidates.csv';p.write_text('book_id,kind,url\n1,pdf,https://example.org/scan.pdf\n')
        def interrupted(ar,url,rel,kind,bid):
            ar.record(rel,bid,kind,url,'pending');raise KeyboardInterrupt()
        with patch.object(Archive,'fetch',interrupted),contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaises(KeyboardInterrupt):stage2.fetch(self.root,p)
        report=json.loads((self.root/'stage2/download-report.json').read_text())
        self.assertEqual(report[0]['status'],'pending')
    def test_candidate_csv_validated_before_any_download(self):
        p=self.root/'candidates.csv';p.write_text('book_id,kind,url\n1,pdf,https://example.org/scan.pdf\n999999,pdf,https://example.org/wrong.pdf\n')
        with patch.object(Archive,'fetch') as fetch,contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaises(ValueError):stage2.fetch(self.root,p)
        fetch.assert_not_called()
    def test_removed_source_asset_not_advertised_in_collection(self):
        self.quiet_copy()
        with contextlib.closing(sqlite3.connect(self.root/'manifest.sqlite')) as db,db:db.execute("DELETE FROM assets WHERE kind='text'")
        self.quiet_copy()
        with contextlib.closing(sqlite3.connect(self.dest/'manifest.sqlite')) as db:self.assertEqual(db.execute("SELECT count(*) FROM assets WHERE kind='text'").fetchone()[0],0)
        self.assertTrue((self.dest/'books/1/text.json').exists())  # Preserve physical files, remove stale bookkeeping.
    def test_discovery_skips_unsupported_link_and_keeps_https(self):
        page=self.root/'stage2/books/1/shamela-page.html';page.parent.mkdir(parents=True)
        page.write_text('<a href="http://example.org/old.pdf">old</a><a href="https://example.org/new.pdf">new</a>')
        with contextlib.redirect_stdout(io.StringIO()):stage2.discover(self.root,0);stage2.discover(self.root,0)
        import csv
        with (self.root/'stage2/discovered-candidates.csv').open(encoding='utf-8-sig',newline='') as f:rows=list(csv.DictReader(f))
        self.assertEqual([r['url'] for r in rows],['https://example.org/new.pdf'])
    def test_discovery_interrupt_keeps_completed_book_results(self):
        ar=Archive(self.root);ar.record('books/2/pdf',2,'pdf','','not_listed');ar.db.close()
        page=self.root/'stage2/books/1/shamela-page.html';page.parent.mkdir(parents=True);page.write_text('<a href="https://example.org/new.pdf">new</a>')
        with patch('turathkit.stage2.time.sleep',side_effect=KeyboardInterrupt),contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaises(KeyboardInterrupt):stage2.discover(self.root,0)
        self.assertIn('new.pdf',(self.root/'stage2/discovered-candidates.csv').read_text())
    def test_csv_write_failure_does_not_truncate_old_report(self):
        p=self.root/'report.csv';p.write_text('existing report')
        with patch.object(Path,'replace',side_effect=OSError('simulated disk/rename failure')):
            with self.assertRaises(OSError):stage2.write_csv(p,[],['book_id'])
        self.assertEqual(p.read_text(),'existing report')
if __name__=='__main__':unittest.main()
