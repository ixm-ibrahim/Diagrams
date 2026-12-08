"""Discover Shamela gap candidates; download separately without overwriting Turath."""
import argparse,csv,hashlib,json,re,sys,time,sqlite3
from pathlib import Path
from contextlib import closing
from html.parser import HTMLParser
from urllib.parse import urljoin,urlsplit,quote
from urllib.request import Request,urlopen
from urllib.error import HTTPError
from .archive import Archive,atomic_json,read_json,now
class Links(HTMLParser):
    def __init__(self):super().__init__();self.urls=[];self.text=[]
    def handle_starttag(self,tag,attrs):
        for k,v in attrs:
            if k in ('href','src') and v:self.urls.append(v)
    def handle_data(self,data):self.text.append(data)
def public_url(url):
    # Reject obvious local/private destinations in manually supplied candidates.
    import ipaddress
    p=urlsplit(url)
    if p.scheme!='https' or not p.hostname or p.username or p.password:raise ValueError('Use a public HTTPS URL')
    if p.hostname.lower()=='localhost' or '.' not in p.hostname:raise ValueError('Local URL not permitted')
    try:
        ip=ipaddress.ip_address(p.hostname)
        if not ip.is_global:raise ValueError('Private IP URL not permitted')
    except ValueError as e:
        if 'Private IP' in str(e):raise
    return url
FIELDS=['book_id','kind','url','source_page','edition_status','reason']
def write_csv(path,rows,fields):
    tmp=path.with_suffix(path.suffix+'.tmp')
    with tmp.open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=fields);w.writeheader();w.writerows(rows)
    tmp.replace(path)

def merge_csv(path,rows,fields,keys):
    existing=[]
    if path.is_file():
        with path.open(encoding='utf-8-sig',newline='') as f:existing=list(csv.DictReader(f))
    merged={tuple(str(row[k]) for k in keys):row for row in existing}
    for row in rows:merged[tuple(str(row[k]) for k in keys)]=row
    write_csv(path,list(merged.values()),fields)

def discover(root,limit):
    with closing(sqlite3.connect(root/'manifest.sqlite')) as db:
        gaps={r[0] for r in db.execute("SELECT DISTINCT book_id FROM assets WHERE book_id>0 AND status IN ('not_listed','unavailable','failed','corrupt','blocked')")}
    with closing(sqlite3.connect(root/read_json(root/'catalog.json')['path'])) as db:
        books={r[0]:json.loads(r[1]) for r in db.execute('SELECT id,json FROM books')}
    out=root/'stage2';out.mkdir(exist_ok=True);rows=[];candidates=[]
    try:
        for bid in sorted(gaps)[:limit if limit else None]:
            if bid not in books:continue
            b=books[bid];folder=out/f'books/{bid}';folder.mkdir(parents=True,exist_ok=True)
            page=f'https://shamela.ws/book/{bid}'
            status='';error='';urls=[]
            if bid>=2000000:
                status='turath_local_id_no_shamela_mapping'
            else:
                cached=folder/'shamela-page.html'
                try:
                    if not cached.exists():
                        time.sleep(2)
                        req=Request(page,headers={'User-Agent':'Mozilla/5.0 (TurathGapDiscovery/1.0)'})
                        with urlopen(req,timeout=60) as r:
                            data=r.read(8*1024*1024+1)
                            if len(data)>8*1024*1024:raise ValueError('Unexpectedly large page')
                        temp=cached.with_suffix('.html.tmp');temp.write_bytes(data);temp.replace(cached)
                    parser=Links();parser.feed(cached.read_text(encoding='utf-8',errors='replace'))
                    for link in parser.urls:
                        u=urljoin(page,link);suffix=urlsplit(u).path.lower()
                        if suffix.endswith(('.pdf','.epub')):
                            try:public_url(u)
                            except ValueError:continue
                            urls.append(u)
                    status='candidate_links_found' if urls else 'no_direct_pdf_epub_links'
                    atomic_json(folder/'discovery.json',{'book_id':bid,'turath_title':b['name'],'candidate_source_page':page,'checked':now(),'status':status,'edition_status':'unverified','note':'Matching numeric IDs are a discovery hint, not edition proof.','links':sorted(set(urls))})
                except HTTPError as e:
                    status='source_request_failed';error=f'HTTP {e.code}'
                    if e.code in (403,429,503):
                        print('Source rejects requests; stopping discovery to avoid repeated requests. Rerun later.',flush=True)
                        rows.append({'book_id':bid,'title':b['name'],'status':status,'source_page':page,'error':error});break
                except Exception as e:status='source_request_failed';error=str(e)
            for u in sorted(set(urls)):
                candidates.append(dict(zip(FIELDS,[bid,'pdf' if urlsplit(u).path.lower().endswith('.pdf') else 'epub',u,page,'unverified','Linked from candidate Shamela book page'])))
            rows.append({'book_id':bid,'title':b['name'],'status':status,'source_page':page if bid<2000000 else '', 'error':error})
            print(bid,status,flush=True)
    finally:
        merge_csv(out/'gap-checks.csv',rows,['book_id','title','status','source_page','error'],['book_id'])
        merge_csv(out/'discovered-candidates.csv',candidates,FIELDS,['book_id','kind','url'])
    print('Reports:',out,'; direct-link discovery is not exhaustive. Cached source pages are reused.')
def fetch(root,csvpath,failed_only=False):
    # Validate the entire batch before downloading or writing candidate provenance.
    with closing(sqlite3.connect(root/read_json(root/'catalog.json')['path'])) as db:
        known={r[0] for r in db.execute('SELECT id FROM books')}
    prepared=[]
    with Path(csvpath).open(encoding='utf-8-sig',newline='') as f:
        reader=csv.DictReader(f)
        if not {'book_id','kind','url'}.issubset(reader.fieldnames or []):raise ValueError('CSV requires book_id, kind, and url columns')
        for line,row in enumerate(reader,2):
            try:
                bid=int(row['book_id']);kind=row['kind'].strip().lower();url=public_url(row['url'].strip())
                if bid not in known:raise ValueError('book_id is not in this archive catalog')
                if kind not in ('pdf','epub'):raise ValueError('kind must be pdf or epub')
            except (ValueError,TypeError,AttributeError) as e:raise ValueError(f'Invalid candidate CSV row {line}: {e}') from e
            prepared.append((row,bid,kind,url))
    out=root/'stage2';out.mkdir(exist_ok=True);ar=Archive(out,delay=2)
    try:
        for row,bid,kind,url in prepared:
            key=hashlib.sha256(url.encode()).hexdigest()[:16]
            rel=f'books/{bid}/candidates/{key}.{kind}'
            previous=ar.db.execute('SELECT status FROM assets WHERE path=?',(rel,)).fetchone()
            if failed_only and (not previous or previous[0] not in ('failed','corrupt','blocked','pending')):continue
            atomic_json(out/f'books/{bid}/candidates/{key}.provenance.json',{'candidate':row,'edition_status':'unverified','retrieved_attempt':now(),'note':'Separate candidate; not a verified replacement or aligned scan.'})
            ar.fetch(url,rel,kind,bid)
    finally:
        try:
            assets=[dict(zip(['path','book_id','kind','url','status','bytes','sha256','checked','detail'],r)) for r in ar.db.execute('SELECT * FROM assets')]
            atomic_json(out/'download-report.json',assets)
            print('Candidate download report:',out/'download-report.json',flush=True)
        finally:ar.db.close()
