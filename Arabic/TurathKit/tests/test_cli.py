import contextlib,io,os,subprocess,sys,tempfile,unittest
from pathlib import Path
from turathkit.cli import parser
from turathkit.locking import archive_lock
class CliTests(unittest.TestCase):
 def test_c_drive_default(self):self.assertEqual(parser().parse_args(['index']).root,r'C:\TurathLibrary')
 def test_single_writer_across_processes(self):
  with tempfile.TemporaryDirectory() as t:
   env=dict(os.environ);env['PYTHONPATH']=str(Path(__file__).resolve().parents[1])
   code='from turathkit.locking import archive_lock\nimport sys\nwith archive_lock(sys.argv[1]):print("acquired")'
   with archive_lock(t):
    result=subprocess.run([sys.executable,'-c',code,t],capture_output=True,text=True,env=env)
    self.assertNotEqual(result.returncode,0);self.assertIn('Another TurathKit command',result.stderr)
   result=subprocess.run([sys.executable,'-c',code,t],capture_output=True,text=True,env=env)
   self.assertEqual(result.returncode,0)
if __name__=='__main__':unittest.main()
