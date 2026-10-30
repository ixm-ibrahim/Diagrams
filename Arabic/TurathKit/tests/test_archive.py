import unittest,tempfile,json,sqlite3
from pathlib import Path
from unittest.mock import patch
from turathkit.archive import Archive,pdf_url,validate,digest,atomic_json,retry_seconds
class Tests(unittest.TestCase):
 def test_retry_after(self):
  self.assertEqual(retry_seconds('120'),120)
  with patch('turathkit.archive.time.time',return_value=0):
   self.assertEqual(retry_seconds('Thu, 01 Jan 1970 00:02:00 GMT'),120)
  self.assertEqual(retry_seconds('bad'),0)
 def test_cooldown_is_global_and_persisted(self):
  with tempfile.TemporaryDirectory() as t:
   ar=Archive(t)
   with patch('turathkit.archive.time.time',return_value=100):
    ar.reject(403,None);ar.reject(403,None);ar.reject(503,None)
    self.assertEqual(json.loads(ar.cooldown.read_text())['until'],1900)
   ar.db.close()
   ar=Archive(t)
   self.assertEqual(json.loads(ar.cooldown.read_text())['until'],1900)
   ar.db.close()
 def test_failed_only_selection(self):
  with tempfile.TemporaryDirectory() as t:
   ar=Archive(t)
   for i,status in enumerate(['ok','unavailable','failed','corrupt','pending'],1):
    ar.record(str(i),i,'text','https://example.test/'+str(i),status)
   ar.record('oldcatalog',0,'catalog','https://example.test','failed')
   with patch.object(ar,'fetch') as fetch,patch.object(ar,'report'):
    ar.retry_failed()
    self.assertEqual([c.args[3] for c in fetch.call_args_list],[3,4,5])
   ar.db.close()

 def test_catalog_validation_closes_connection_before_rename(self):
  with tempfile.TemporaryDirectory() as t:
   p=Path(t)/'catalog.sqlite.part'
   conn=sqlite3.connect(p)
   for name in ['books','authors','cats','book_meta','author_bios']:
    conn.execute('CREATE TABLE '+name+' (id INTEGER)')
   conn.commit()
   # Keep a strong reference so garbage collection cannot hide an open handle.
   with patch('turathkit.archive.sqlite3.connect',return_value=conn):
    validate(p,'catalog')
   with self.assertRaises(sqlite3.ProgrammingError):conn.execute('SELECT 1')
   p.replace(Path(t)/'catalog.sqlite')

 def test_pdf_paths(self):
  self.assertEqual(pdf_url('shamela','1/41557.pdf'), 'https://files.turath.io/pdf/shamela/1/41557.pdf')
  self.assertEqual(pdf_url('/20240817_1250/','tqa1p.pdf|المقدمة'),'https://files.turath.io/pdf//20240817_1250/tqa1p.pdf')
  self.assertEqual(pdf_url('','https://archive.org/download/item/file.pdf'),'https://files.turath.io/pdf/archive/item_=_file.pdf')
  with self.assertRaises(ValueError):pdf_url('','https://example.com/a.pdf')
 def test_reuse_verified_file_without_network(self):
  with tempfile.TemporaryDirectory() as t:
   ar=Archive(t);p=Path(t)/'books/7/text.json'
   atomic_json(p,{'pages':[{'text':'test'}]})
   ar.record('books/7/text.json',7,'text','https://example.test','ok',p.stat().st_size,digest(p))
   with patch('turathkit.archive.urlopen',side_effect=AssertionError('Unexpected network request')):
    self.assertEqual(ar.fetch('https://example.test','books/7/text.json','text',7),p)
   ar.db.close()
 def test_reject_html_and_bad_text(self):
  with tempfile.TemporaryDirectory() as t:
   p=Path(t)/'a';p.write_text('<html>error</html>')
   with self.assertRaises(ValueError):validate(p,'pdf')
   p.write_text('{"pages":[{"text":null}]}')
   with self.assertRaises(ValueError):validate(p,'text')
if __name__=='__main__':unittest.main()
