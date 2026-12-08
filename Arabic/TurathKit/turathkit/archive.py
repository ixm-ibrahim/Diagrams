#!/usr/bin/env python3
"""Turath-only archival downloader. Python 3.11+, standard library only."""
from email.utils import parsedate_to_datetime
from contextlib import closing
import argparse, csv, hashlib, html, json, os, re, shutil, sqlite3, sys, time, zipfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from urllib.parse import quote

FILES = 'https://files.turath.io'
API = 'https://api.turath.io'

def now(): return datetime.now(timezone.utc).isoformat()
def digest(p):
    h=hashlib.sha256()
    with p.open('rb') as f:
        for b in iter(lambda:f.read(1024*1024),b''): h.update(b)
    return h.hexdigest()
def atomic_json(p,d):
    p.parent.mkdir(parents=True,exist_ok=True)
    t=p.with_suffix(p.suffix+'.tmp'); t.write_text(json.dumps(d,ensure_ascii=False,indent=2),encoding='utf-8'); t.replace(p)
def read_json(p): return json.loads(p.read_text(encoding='utf-8'))
def clean(s): return html.unescape(re.sub('<[^>]*>',' ',s))
def normalize(s): return re.sub('[\u064b-\u065f\u0670\u0640]','',s)

def validate(p,kind):
    if kind in ('text','metadata'):
        d=read_json(p)
        if kind=='text':
            if not isinstance(d,dict) or not isinstance(d.get('pages'),list) or not d['pages']: raise ValueError('No page records')
            if any(not isinstance(x,dict) or not isinstance(x.get('text'),str) for x in d['pages']): raise ValueError('Invalid page record')
            return {'page_records':len(d['pages'])}
        if not isinstance(d.get('meta'),dict) or not isinstance(d.get('indexes'),dict): raise ValueError('Metadata/indexes missing')
    elif kind=='catalog':
        with closing(sqlite3.connect(p)) as db, db:
            if db.execute('PRAGMA quick_check').fetchone()[0]!='ok': raise ValueError('Invalid catalog database')
            for table in ['books','authors','cats','book_meta','author_bios']: db.execute('SELECT * FROM '+table+' LIMIT 1')
    elif kind=='pdf':
        with p.open('rb') as f:
            if b'%PDF-' not in f.read(1024): raise ValueError('Not a PDF')
            f.seek(max(0,p.stat().st_size-65536))
            if b'%%EOF' not in f.read(): raise ValueError('PDF EOF marker missing')
    elif kind=='epub':
        with zipfile.ZipFile(p) as z:
            if z.read('mimetype').strip()!=b'application/epub+zip' or z.testzip(): raise ValueError('Invalid EPUB')
    return {}

def retry_seconds(value):
    if not value: return 0
    try: return max(0,float(value))
    except ValueError:
        try:
            dt=parsedate_to_datetime(value)
            if dt.tzinfo is None: dt=dt.replace(tzinfo=timezone.utc)
            return max(0,dt.timestamp()-time.time())
        except (ValueError,TypeError,OverflowError): return 0

class Archive:
    def __init__(self,root,delay=1):
        self.root=Path(root).resolve(); self.root.mkdir(parents=True,exist_ok=True); self.delay=delay
        self.rejections=0
        self.cooldown=self.root/'cooldown.json'
        self.retry_mode=False
        self.db=sqlite3.connect(self.root/'manifest.sqlite',timeout=30)
        self.db.execute('CREATE TABLE IF NOT EXISTS assets (path TEXT PRIMARY KEY, book_id INTEGER, kind TEXT, url TEXT, status TEXT, bytes INTEGER, sha256 TEXT, checked TEXT, detail TEXT)'); self.db.commit()
    def record(self,rel,bid,kind,url,status,size=0,sha='',detail=''):
        self.db.execute('INSERT OR REPLACE INTO assets VALUES (?,?,?,?,?,?,?,?,?)',(str(rel),bid,kind,url,status,size,sha,now(),detail));self.db.commit()
    def wait_ready(self):
        if not self.cooldown.exists(): return
        until=read_json(self.cooldown).get('until',0)
        remaining=until-time.time()
        if remaining>0: print(f'Global cooldown: {remaining/60:.1f} minutes remaining. Ctrl+C is safe.',flush=True)
        while time.time()<until: time.sleep(min(30,until-time.time()))
    def reject(self,code,header):
        self.rejections+=1
        # After three consecutive throttle/access/service rejections, pause the whole job.
        delay=max(retry_seconds(header),1800 if self.rejections>=3 else 60 if code in (429,503) else 0)
        if delay:
            prior=read_json(self.cooldown).get('until',0) if self.cooldown.exists() else 0
            atomic_json(self.cooldown,{'until':max(prior,time.time()+delay),'reason':f'HTTP {code}'})
            print(f'HTTP {code}: scheduling global cooldown of at least {delay/60:.1f} minutes.',flush=True)
    def fetch(self,url,rel,kind,bid=0):
        p=self.root/rel; p.parent.mkdir(parents=True,exist_ok=True)
        old=self.db.execute('SELECT status,sha256,url FROM assets WHERE path=?',(str(rel),)).fetchone()
        if self.retry_mode and old and old[0]=='unavailable': return None
        if old and old[0]=='ok' and old[2]==url and p.exists():
            if digest(p)==old[1]: return p
        tmp=p.with_suffix(p.suffix+'.part')
        detail=''
        self.record(rel,bid,kind,url,'pending',detail='Download started; safe to retry after interruption')
        for attempt in range(4):
            if shutil.disk_usage(self.root).free<2*1024**3: raise RuntimeError('Less than 2 GiB free. Move the archive to a larger drive and resume.')
            try:
                self.wait_ready()
                time.sleep(self.delay)
                req=Request(quote(url,safe=':/?=&%|+'),headers={'User-Agent':'Mozilla/5.0 (TurathLocalArchive/1.0)','Accept-Encoding':'identity'})
                with urlopen(req,timeout=90) as r, tmp.open('wb') as out:
                    expected=int(r.headers.get('Content-Length') or 0); total=0
                    while True:
                        b=r.read(1024*1024)
                        if not b: break
                        out.write(b); total+=len(b)
                        if total%(32*1024*1024)==0:
                            print(f'  {kind}: {total//1048576} MiB',flush=True)
                            if shutil.disk_usage(self.root).free<2*1024**3: raise RuntimeError('Less than 2 GiB free')
                    if expected and total!=expected: raise ValueError('Incomplete response')
                extra=validate(tmp,kind); sha=digest(tmp); tmp.replace(p)
                self.rejections=0
                self.record(rel,bid,kind,url,'ok',p.stat().st_size,sha,json.dumps(extra)); return p
            except HTTPError as e:
                detail=f'HTTP {e.code}'
                if e.code not in (403,429,503): self.rejections=0
                if e.code in (404,410):
                    self.record(rel,bid,kind,url,'unavailable',detail=detail);tmp.unlink(missing_ok=True);return None
                if e.code in (403,429,503): self.reject(e.code,e.headers.get('Retry-After'))
            except (OSError,ValueError,zipfile.BadZipFile,KeyError) as e: detail=str(e)
            if attempt<3: time.sleep(min(30,2**(attempt+1)))
        self.record(rel,bid,kind,url,'failed',detail=detail);print(f'  FAILED {url}: {detail}',flush=True);return None
    def retry_failed(self):
        # Snapshot only failed/corrupt/interrupted assets, never ordinary 404s or old catalogs.
        rows=list(self.db.execute("SELECT path,book_id,kind,url FROM assets WHERE book_id>0 AND status IN ('failed','corrupt','pending') AND url<>'' ORDER BY book_id,path"))
        self.retry_mode=True
        try:
            for i,(rel,bid,kind,url) in enumerate(rows,1):
                print(f'Retry [{i}/{len(rows)}] {bid} {kind}',flush=True)
                self.fetch(url,rel,kind,bid)
            blocked=[r[0] for r in self.db.execute("SELECT DISTINCT book_id FROM assets WHERE status='blocked' AND kind='pdf'")]
            if blocked:
                print('Resolving PDF inventories previously blocked by missing metadata.',flush=True)
                self.download(blocked,'attachments')
            else:self.report()
        finally:self.retry_mode=False
    def catalog(self):
        active=self.root/'catalog.json'
        if active.exists(): return self.root/read_json(active)['path']
        stamp=datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
        rel=f'catalogs/{stamp}.sqlite'; p=self.fetch(FILES+'/data-v4.sqlite',rel,'catalog')
        if not p: raise RuntimeError('Catalog could not be downloaded. Run again later.')
        atomic_json(active,{'path':rel,'retrieved':now(),'sha256':digest(p),'url':FILES+'/data-v4.sqlite'})
        return p
    def books(self):
        with closing(sqlite3.connect(self.catalog())) as db, db:
            return [json.loads(r[0]) for r in db.execute('SELECT json FROM books ORDER BY id')]
    def download(self,ids,phase):
        books=self.books()
        if ids:
            wanted=set(ids);books=[b for b in books if b['id'] in wanted]
            missing=wanted-{b['id'] for b in books}
            if missing: raise ValueError('IDs missing from pinned catalog: '+str(missing))
        for n,b in enumerate(books,1):
            bid=b['id'];base=f'books/{bid}';print(f'[{n}/{len(books)}] {bid} {b["name"]}',flush=True)
            atomic_json(self.root/base/'catalog-record.json',b)
            m=self.fetch(f'{API}/book?id={bid}&include=indexes&ver=3',base+'/metadata.json','metadata',bid)
            if phase in ('text','all'):self.fetch(f'{FILES}/books-v3/{bid}.json',base+'/text.json','text',bid)
            if phase in ('attachments','all'):
                if m:
                    self.db.execute('DELETE FROM assets WHERE path=?',(base+'/pdf',));self.db.commit()
                    links=read_json(m)['meta'].get('pdf_links') or {}
                    entries=links.get('files') or []
                    if not entries:self.record(base+'/pdf',bid,'pdf','', 'not_listed',detail='No PDF links supplied by metadata API')
                    for k,entry in enumerate(entries,1):
                        try:
                            url=pdf_url(links.get('root',''),entry)
                            self.fetch(url,base+f'/pdf/{k:03d}.pdf','pdf',bid)
                        except (TypeError,ValueError) as e:self.record(base+f'/pdf/{k:03d}.pdf',bid,'pdf','', 'failed',detail=str(e))
                else:self.record(base+'/pdf',bid,'pdf','', 'blocked',detail='Metadata missing; PDF inventory unknown')
                self.fetch(f'{FILES}/epub/{bid}.epub',base+'/book.epub','epub',bid)
        self.report()
    def report(self):
        books=self.books(); rows=[]
        for b in books:
            assets=self.db.execute('SELECT kind,status FROM assets WHERE book_id=?',(b['id'],)).fetchall()
            raw=self.db.execute("SELECT detail FROM assets WHERE book_id=? AND kind='text' AND status='ok'",(b['id'],)).fetchone()
            actual=json.loads(raw[0]).get('page_records') if raw else None
            counts={}
            for kind,status in assets:counts[f'{kind}:{status}']=counts.get(f'{kind}:{status}',0)+1
            rows.append({'book_id':b['id'],'title':b['name'],'catalog_page_records':b.get('page_count'),'downloaded_page_records':actual,'page_count_check':('not_checked' if actual is None else 'match' if actual==b.get('page_count') else 'mismatch_review'),'scan_alignment':'not_verified','text':next((s for k,s in assets if k=='text'),'not_attempted'),'metadata':next((s for k,s in assets if k=='metadata'),'not_attempted'),'pdf_ok':counts.get('pdf:ok',0),'pdf_missing_or_failed':sum(counts.get('pdf:'+s,0) for s in ['unavailable','failed','blocked']),'pdf_status':'; '.join(f'{k}={v}' for k,v in counts.items() if k.startswith('pdf:')) or 'not_attempted','epub':next((s for k,s in assets if k=='epub'),'not_attempted')})
        out=self.root/'reports';out.mkdir(exist_ok=True)
        with (out/'inventory.csv').open('w',encoding='utf-8-sig',newline='') as f:
            w=csv.DictWriter(f,fieldnames=list(rows[0]) if rows else ['book_id','title']);w.writeheader();w.writerows(rows)
        assets=[dict(zip(['path','book_id','kind','url','status','bytes','sha256','checked','detail'],r)) for r in self.db.execute('SELECT * FROM assets ORDER BY book_id,path')]
        atomic_json(out/'assets.json',assets)
        summary={'generated':now(),'catalog_books':len(books),'assets_by_status':dict(self.db.execute('SELECT status,count(*) FROM assets GROUP BY status')),'verified_download_bytes':sum(a['bytes'] for a in assets if a['status']=='ok'),'limitations':['PDF validation checks signature and EOF, not every page/rendering or edition equivalence.','Missing EPUB means HTTP 404/410 on Turath endpoint, not worldwide absence.','No external gap filling. No scans/text alignment certification.']}
        atomic_json(out/'summary.json',summary);print(json.dumps(summary,ensure_ascii=False,indent=2))
    def verify(self):
        rows=list(self.db.execute("SELECT * FROM assets WHERE status='ok' ORDER BY book_id,path"))
        total=sum(r[5] or 0 for r in rows);done=0
        for n,(rel,bid,kind,url,status,size,sha,_,detail) in enumerate(rows,1):
            print(f'Verify [{n}/{len(rows)}] {rel} | {done/2**30:.2f}/{total/2**30:.2f} GiB checked',flush=True)
            p=self.root/rel
            try:
                if not p.exists() or p.stat().st_size!=size or digest(p)!=sha:raise ValueError('File missing, size changed or checksum mismatch')
                validate(p,kind)
            except Exception as e:self.record(rel,bid,kind,url,'corrupt',detail=str(e));print('CORRUPT',rel,str(e))
            done+=size or 0
        self.report()

def pdf_url(root,entry):
    if not isinstance(entry,str) or not isinstance(root,str):raise ValueError('Unknown PDF link schema')
    part=entry.split('|',1)[0]
    if root:part=root.rstrip('/')+'/'+part
    if 'archive.org' in part:part='archive/'+part.replace('https://archive.org/download/','').replace('/','_=_',1)
    if '..' in part.split('/') or ('://' in part):raise ValueError('Unrecognized PDF location; retained in metadata for review')
    return FILES+'/pdf/'+part
