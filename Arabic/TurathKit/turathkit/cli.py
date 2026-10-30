"""Single entry point for archive, search, category collections and external candidates."""
import argparse,json,sqlite3,sys,unittest
from pathlib import Path
from contextlib import closing
from . import __version__
from .archive import Archive
from .locking import archive_lock
from . import search,collections,sizes,stage2

KIT=Path(__file__).resolve().parent.parent

def parser():
    p=argparse.ArgumentParser(description='TurathKit '+__version__+' — local archive and managed search')
    p.add_argument('--root',default=r'C:\TurathLibrary',help='Archive path (default C:\\TurathLibrary); place before command')
    p.add_argument('--delay',type=float,default=1)
    p.add_argument('--version',action='version',version=__version__)
    sp=p.add_subparsers(dest='cmd',required=True)
    for name in ('catalog','report','verify','retry-failed','categories','doctor','test'):sp.add_parser(name)
    d=sp.add_parser('download');d.add_argument('--ids',nargs='+',type=int);d.add_argument('--phase',choices=['all','text','attachments'],default='all')
    i=sp.add_parser('index');i.add_argument('--rebuild',action='store_true',help='Build alongside the active index, then replace it after validation')
    s=sp.add_parser('search');s.add_argument('query');s.add_argument('--mode',choices=['exact','prefix','broad'],default='exact');s.add_argument('--related',action='store_true');s.add_argument('--related-file',type=Path);s.add_argument('--category',nargs='+',type=int);s.add_argument('--limit',type=int,default=20);s.add_argument('--offset',type=int,default=0);s.add_argument('--phrase',action='store_true');s.add_argument('--json',action='store_true')
    r=sp.add_parser('read');r.add_argument('--book',type=int,required=True);r.add_argument('--record',type=int,required=True);r.add_argument('--context',type=int,default=1);r.add_argument('--json',action='store_true')
    for name in ('book','toc','section'):
        b=sp.add_parser(name);b.add_argument('--book',type=int,required=True);b.add_argument('--json',action='store_true')
        if name=='section':
            b.add_argument('--heading',type=int,required=True);b.add_argument('--offset',type=int,default=0);b.add_argument('--limit',type=int,default=20)
    b=sp.add_parser('books');b.add_argument('--category',nargs='+',type=int);b.add_argument('--query');b.add_argument('--offset',type=int,default=0);b.add_argument('--limit',type=int,default=50);b.add_argument('--json',action='store_true')
    z=sp.add_parser('size');z.add_argument('--category',nargs='+',type=int,default=[5,35,31])
    c=sp.add_parser('copy');c.add_argument('--category',nargs='+',type=int,required=True);c.add_argument('--dest',type=Path,required=True);c.add_argument('--no-index',action='store_true',help='Copy files only; otherwise create/update the collection index too')
    e=sp.add_parser('stage2');esp=e.add_subparsers(dest='stagecmd',required=True)
    ed=esp.add_parser('discover');ed.add_argument('--limit',type=int,default=0)
    ef=esp.add_parser('fetch');ef.add_argument('--csv',type=Path);ef.add_argument('--failed-only',action='store_true')
    return p

def doctor(root):
    print('TurathKit',__version__,'| Python',sys.version.split()[0],'| SQLite',sqlite3.sqlite_version)
    with closing(sqlite3.connect(':memory:')) as db:db.execute('CREATE VIRTUAL TABLE t USING fts5(text)')
    print('FTS5: available\nArchive:',root)
    for name in ('catalog.json','manifest.sqlite','indexes/search-v2.sqlite'):print(name,':','present' if (root/name).exists() else 'not present')
    if (root/'catalog.json').exists() and (root/'manifest.sqlite').exists():
        books,authors,assets=search.snapshot(root)
        print('Catalog books:',len(books),'| Text assets marked OK:',sum(k[1]=='text' and v[2]=='ok' for k,v in assets.items()))
    if search.db_path(root).exists():
        try:
            with closing(search.checked(root)) as db:print('Managed index: ready; indexed books:',db.execute('SELECT count(*) FROM books').fetchone()[0])
        except (ValueError,sqlite3.Error) as e:print('Managed index:',e)

def main(argv=None):
    a=parser().parse_args(argv)
    if a.cmd=='test':
        suite=unittest.defaultTestLoader.discover(str(KIT/'tests'))
        return 0 if unittest.TextTestRunner(verbosity=2,buffer=True).run(suite).wasSuccessful() else 1
    root=Path(a.root).resolve()
    if a.cmd=='doctor':doctor(root);return 0
    if a.cmd!='catalog' and (not (root/'catalog.json').is_file() or not (root/'manifest.sqlite').is_file()):raise ValueError(f'Existing archive not found at {root}. Check --root. This command will not download a catalog automatically.')
    with archive_lock(root):
        if a.cmd in ('catalog','report','verify','retry-failed','download'):
            ar=Archive(root,max(.2,a.delay))
            try:
                if a.cmd=='download':ar.download(a.ids,a.phase)
                elif a.cmd=='catalog':ar.report()
                elif a.cmd=='retry-failed':ar.retry_failed()
                else:getattr(ar,a.cmd)()
            finally:ar.db.close()
        elif a.cmd=='index':search.build(root,a.rebuild)
        elif a.cmd=='search':
            if not 1<=a.limit<=1000 or a.offset<0:raise ValueError('limit must be 1..1000; offset must be nonnegative')
            related=a.related_file or (KIT/'config/related_terms.json' if a.related else None)
            search.search(root,a.query,a.mode,related,a.category,a.limit,a.offset,a.phrase,a.json)
        elif a.cmd=='read':
            if a.record<1 or not 0<=a.context<=20:raise ValueError('record must be positive; context must be 0..20')
            search.read(root,a.book,a.record,a.context,a.json)
        elif a.cmd in ('book','toc','section'):
            if a.cmd=='section' and (a.offset<0 or not 1<=a.limit<=100):raise ValueError('offset must be nonnegative; section limit must be 1..100')
            search.describe(root,a.book,a.cmd,a.json,getattr(a,'heading',None),getattr(a,'offset',0),getattr(a,'limit',20))
        elif a.cmd=='books':
            if a.offset<0 or not 1<=a.limit<=1000:raise ValueError('offset must be nonnegative; limit must be 1..1000')
            search.list_books(root,a.category,a.query,a.offset,a.limit,a.json)
        elif a.cmd=='categories':collections.run(root,None)
        elif a.cmd=='size':sizes.report(root,a.category)
        elif a.cmd=='copy':
            dest=a.dest.resolve()
            if dest==root or root in dest.parents or dest in root.parents:raise ValueError('Collection destination must be separate from archive.')
            with archive_lock(dest):
                collections.run(root,a.category,dest)
                if not a.no_index:search.build(dest)
        elif a.cmd=='stage2':
            if a.stagecmd=='discover':
                if a.limit<0:raise ValueError('limit must be nonnegative')
                stage2.discover(root,a.limit)
            else:stage2.fetch(root,a.csv or root/'stage2/discovered-candidates.csv',a.failed_only)
    return 0

def entry():
    if hasattr(sys.stdout,'reconfigure'):sys.stdout.reconfigure(encoding='utf-8',errors='replace')
    try:return main()
    except KeyboardInterrupt:print('\nStopped. Run the same command to resume.');return 130
    except sqlite3.OperationalError as e:
        print('ERROR:',e,file=sys.stderr)
        if 'locked' in str(e):print('Close any old kit process or database editor using this archive, then retry. Do not delete databases.',file=sys.stderr)
        return 1
    except Exception as e:print('ERROR:',e,file=sys.stderr);return 1
