import contextlib,hashlib,io,json,sqlite3,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from turathkit import search
from turathkit.archive import Archive,atomic_json,digest

class SearchTests(unittest.TestCase):
 def setUp(self):
  self.t=tempfile.TemporaryDirectory();self.addCleanup(self.t.cleanup);self.root=Path(self.t.name)
  with contextlib.closing(sqlite3.connect(self.root/'catalog.sqlite')) as db, db:
   for table in ['books','authors','cats']:db.execute(f'CREATE TABLE {table} (id INTEGER PRIMARY KEY,json TEXT)')
   for bid,cat in [(1,5),(2,31)]:db.execute('INSERT INTO books VALUES (?,?)',(bid,json.dumps(dict(id=bid,name=f'Book {bid}',cat_id=cat,author_id=1))))
   db.execute('INSERT INTO authors VALUES (?,?)',(1,json.dumps(dict(id=1,name='Author'))))
  self.catalog_connection=db  # Retain it so GC cannot hide an unclosed handle.
  atomic_json(self.root/'catalog.json',{'path':'catalog.sqlite'})
  self.write_text(1,['إدغام','الإدغام','وبالإدغام','ادغام','يدغم','جملة مستقلة'])
  self.write_text(2,['المعلمون','معلم','الجر','الخفض','الراء تفخيم'])
  self.meta(1,{'meta':{'info':'Edition A'},'indexes':{'headings':[{'title':'باب التجويد','level':1,'page':1},{'title':'شرح الإدغام','level':2,'page':2}]}})
  self.build()
 def write_text(self,bid,texts):
  rel=f'books/{bid}/text.json';p=self.root/rel
  atomic_json(p,{'pages':[{'text':t,'vol':'1','page':i+10} for i,t in enumerate(texts)]})
  ar=Archive(self.root);ar.record(rel,bid,'text','https://example.test','ok',p.stat().st_size,digest(p),'{}');ar.db.close()
 def meta(self,bid,data):
  rel=f'books/{bid}/metadata.json';p=self.root/rel;atomic_json(p,data)
  ar=Archive(self.root);ar.record(rel,bid,'metadata','https://example.test','ok',p.stat().st_size,digest(p),'{}');ar.db.close()
 def build(self,**kw):
  with contextlib.redirect_stdout(io.StringIO()):return search.build(self.root,**kw)
 def query(self,q,**kw):
  with contextlib.redirect_stdout(io.StringIO()):return search.search(self.root,q,**kw)
 def test_fixture_catalog_connection_is_explicitly_closed(self):
  with self.assertRaises(sqlite3.ProgrammingError):self.catalog_connection.execute('SELECT 1')
 def test_default_exact_and_prefix(self):
  # Heading matches are intentionally also searchable.
  self.assertEqual({r[4] for r in self.query('إدغام')},{1})
  self.assertTrue({1,2,3,4}.issubset({r[4] for r in self.query('إِدْغَام',mode='prefix')}))
 def test_broad_and_category(self):
  self.assertEqual({r[4] for r in self.query('معلم',mode='broad')},{1,2})
  self.assertEqual(self.query('معلم',mode='broad',categories=[5]),[])
 def test_synonyms_opt_in(self):
  config=Path(__file__).resolve().parents[1]/'config/related_terms.json'
  self.assertEqual(len(self.query('الجر')),1)
  self.assertEqual(len(self.query('الجر',related=config)),2)
 def test_phrase_order(self):
  self.assertEqual(len(self.query('تفخيم الراء')),1)
  self.assertEqual(self.query('تفخيم الراء',phrase=True),[])
 def test_headings_and_context_preserve_reference(self):
  result=self.query('مستقلة')[0];self.assertEqual(result[7],'باب التجويد > شرح الإدغام')
  with contextlib.redirect_stdout(io.StringIO()):rows=search.read(self.root,1,2,1)
  self.assertEqual([r[0] for r in rows],[1,2,3]);self.assertEqual(rows[1][2],'11');self.assertEqual(rows[1][4],'الإدغام')
 def test_incremental_no_duplicates(self):
  report=self.build();self.assertEqual(report['changed_books'],0);self.assertEqual(report['page_records'],11)
  self.write_text(2,['جديد']);report=self.build();self.assertEqual(report['changed_books'],1);self.assertEqual(report['page_records'],7)
  self.assertEqual(self.query('معلم',mode='broad'),[])
 def test_manifest_change_requires_update_and_removes_invalid(self):
  ar=Archive(self.root);ar.record('books/2/text.json',2,'text','https://example.test','corrupt');ar.db.close()
  with self.assertRaisesRegex(ValueError,'inventory changed'):self.query('معلم')
  self.build();self.assertEqual(self.query('معلم',mode='broad'),[])
 def test_checksum_mismatch_excluded(self):
  (self.root/'books/2/text.json').write_text('broken');report=self.build()
  self.assertEqual(report['indexed_books'],1);self.assertTrue(report['warnings'])
 def test_metadata_change_updates_headings(self):
  self.meta(1,{'meta':{},'indexes':{'headings':[{'title':'بديل','page':1,'level':1}]}})
  self.build();self.assertEqual(len(self.query('بديل')),6)
 def test_interrupted_build_can_resume(self):
  with patch('turathkit.search.key',side_effect=RuntimeError('simulated interruption')):
   with self.assertRaises(RuntimeError):self.build()
  with self.assertRaisesRegex(ValueError,'incomplete'):self.query('إدغام')
  self.assertEqual(self.build()['page_records'],11)
 def test_failed_rebuild_preserves_active_index(self):
  p=search.db_path(self.root);before=digest(p)
  with patch('turathkit.search.key',side_effect=RuntimeError('simulated interruption')):
   with self.assertRaises(RuntimeError):self.build(rebuild=True)
  self.assertEqual(digest(p),before);self.assertTrue(self.query('إدغام'))
  self.build(rebuild=True);self.assertTrue(self.query('إدغام'))
 def test_sources_unchanged(self):
  paths=[self.root/'catalog.sqlite',self.root/'manifest.sqlite',self.root/'books/1/text.json']
  before=[digest(p) for p in paths];self.build();self.query('إدغام');self.assertEqual(before,[digest(p) for p in paths])
 def test_pagination(self):
  rows=self.query('الإدغام',limit=1);nextrows=self.query('الإدغام',limit=1,offset=1)
  self.assertNotEqual(rows[0][4],nextrows[0][4])
 def test_json_contract_and_citations(self):
  stream=io.StringIO()
  with contextlib.redirect_stdout(stream):result=search.search(self.root,'إدغام',as_json=True)
  parsed=json.loads(stream.getvalue());self.assertEqual(parsed,result)
  self.assertEqual(result['results'][0]['citation']['text_sha256'],digest(self.root/'books/1/text.json'))
  stream=io.StringIO()
  with contextlib.redirect_stdout(stream):result=search.read(self.root,1,1,0,True)
  self.assertEqual(json.loads(stream.getvalue())['passages'][0]['source_html'],'إدغام')
  self.assertIsNone(result['passages'][0]['pdf_page'])
 def test_toc_section_and_asset_inventory(self):
  with contextlib.redirect_stdout(io.StringIO()):
   toc=search.describe(self.root,1,'toc',True)
   section=search.describe(self.root,1,'section',True,1,0,2)
  self.assertEqual(toc['headings'][1]['parent_heading_id'],1)
  self.assertEqual(toc['headings'][0]['end_record'],6)
  self.assertTrue(section['has_more']);self.assertEqual(len(section['passages']),2)
  self.assertEqual(toc['book']['text_scan_alignment'],'not_verified')
  self.assertEqual(toc['book']['assets'][0]['status'],'ok')
 def test_books_filter_pagination(self):
  with contextlib.redirect_stdout(io.StringIO()):result=search.list_books(self.root,[5],None,0,1,True)
  self.assertEqual(result['total'],1);self.assertEqual(result['books'][0]['book_id'],1)
 def test_all_same_record_headings_are_searchable(self):
  self.meta(1,{'meta':{},'indexes':{'headings':[{'title':'عنوانأول','page':1,'level':1},{'title':'عنوانثان','page':1,'level':1}]}})
  self.build();self.assertTrue(self.query('عنوانأول'));self.assertTrue(self.query('عنوانثان'))
 def test_old_index_rules_require_normal_update(self):
  with contextlib.closing(sqlite3.connect(search.db_path(self.root))) as db,db:db.execute("UPDATE info SET value='old' WHERE key='rules'")
  with self.assertRaisesRegex(ValueError,'incompatible'):self.query('إدغام')
  self.build();self.assertTrue(self.query('إدغام'))
if __name__=='__main__':unittest.main()
