"""Managed, versioned search database: text, book metadata, headings, and vocabulary."""
import hashlib,json,sqlite3
from pathlib import Path
from contextlib import closing
from .archive import read_json,atomic_json,digest,clean,now
from .arabic import plain,folded,key,query_plan,quoted

SCHEMA='2.1.0'
INDEX_RULES='2.1.1'

def read_db(path):
    if not path.is_file():raise ValueError(f'Missing database: {path}')
    return sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True,timeout=30)

def db_path(root):return root/'indexes/search.sqlite'

def snapshot(root):
    cp=(root/read_json(root/'catalog.json')['path']).resolve()
    with closing(read_db(cp)) as db:
        books={b['id']:b for (raw,) in db.execute('SELECT json FROM books') for b in [json.loads(raw)]}
        authors={a['id']:a.get('name','') for (raw,) in db.execute('SELECT json FROM authors') for a in [json.loads(raw)]}
    with closing(read_db(root/'manifest.sqlite')) as db:
        assets={}
        for bid,kind,path,sha,status in db.execute("SELECT book_id,kind,path,sha256,status FROM assets WHERE kind IN ('text','metadata') AND book_id>0"):
            assets[(bid,kind)]=(path,sha,status)
    return books,authors,assets

def fingerprint(books,authors,assets):
    payload=[books,authors,sorted((bid,kind,*v) for (bid,kind),v in assets.items())]
    return hashlib.sha256(json.dumps(payload,sort_keys=True,ensure_ascii=False).encode()).hexdigest()

def schema(db):
    db.execute('CREATE TABLE IF NOT EXISTS info (key TEXT PRIMARY KEY,value TEXT)')
    version=db.execute("SELECT value FROM info WHERE key='schema'").fetchone()
    if version and version[0]!=SCHEMA:raise ValueError('Index schema changed. Run index --rebuild.')
    db.executescript('''
    CREATE TABLE IF NOT EXISTS books (id INTEGER PRIMARY KEY,title TEXT,author TEXT,category INTEGER,metadata TEXT,signature TEXT,text_sha TEXT,metadata_sha TEXT);
    CREATE TABLE IF NOT EXISTS passages (id INTEGER PRIMARY KEY,book_id INTEGER,record INTEGER,volume TEXT,printed_page TEXT,section TEXT,original TEXT,text TEXT,heading TEXT,raw TEXT,UNIQUE(book_id,record));
    CREATE VIRTUAL TABLE IF NOT EXISTS pages USING fts5(text,heading,content='passages',content_rowid='id');
    CREATE TRIGGER IF NOT EXISTS passage_insert AFTER INSERT ON passages BEGIN
      INSERT INTO pages(rowid,text,heading) VALUES(new.id,new.text,new.heading); END;
    CREATE TRIGGER IF NOT EXISTS passage_delete AFTER DELETE ON passages BEGIN
      INSERT INTO pages(pages,rowid,text,heading) VALUES('delete',old.id,old.text,old.heading); END;
    CREATE TABLE IF NOT EXISTS words (term TEXT PRIMARY KEY,normal TEXT,prefix TEXT,broad TEXT);
    CREATE INDEX IF NOT EXISTS words_prefix ON words(prefix);
    CREATE INDEX IF NOT EXISTS words_broad ON words(broad);
    CREATE INDEX IF NOT EXISTS passages_book ON passages(book_id,record);
    CREATE INDEX IF NOT EXISTS books_category ON books(category);
    ''')
    db.execute("INSERT OR REPLACE INTO info VALUES ('schema',?)",(SCHEMA,));db.commit()

def heading_paths(metadata,count):
    raw=metadata.get('indexes',{}).get('headings',[]) or []
    events={}
    for h in raw:
        try:r=int(h['page']);level=max(1,int(h.get('level',1)))
        except (KeyError,TypeError,ValueError):continue
        if 1<=r<=count:events.setdefault(r,[]).append((level,clean(str(h.get('title','')))))
    stack=[];result=[]
    for r in range(1,count+1):
        for level,title in events.get(r,[]):
            while stack and stack[-1][0]>=level:stack.pop()
            stack.append((level,title))
        result.append(' > '.join(t for _,t in stack if t))
    return result

def asset_file(root,row):
    rel,sha,status=row
    if status!='ok':raise ValueError(f'{rel}: status {status}')
    p=(root/rel).resolve()
    if root.resolve() not in p.parents:raise ValueError('Unsafe manifest path')
    if not p.is_file() or digest(p)!=sha:raise ValueError(f'{rel}: missing or checksum mismatch; run verify')
    return p

def remove_book(db,bid):
    db.execute('DELETE FROM passages WHERE book_id=?',(bid,));db.execute('DELETE FROM books WHERE id=?',(bid,))

def build(root,rebuild=False):
    books,authors,assets=snapshot(root);source_fingerprint=fingerprint(books,authors,assets)
    target=db_path(root);target.parent.mkdir(parents=True,exist_ok=True)
    work=target.with_name('search.building.sqlite') if rebuild else target
    warnings=[];changed=skipped=0
    eligible={bid for (bid,kind),v in assets.items() if kind=='text' and v[2]=='ok' and bid in books}
    with closing(sqlite3.connect(work,timeout=30)) as db:
        schema(db)
        with db:db.execute("INSERT OR REPLACE INTO info VALUES ('ready','no')")
        present={r[0] for r in db.execute('SELECT id FROM books')}
        with db:
            for bid in present-eligible:remove_book(db,bid)
        for n,bid in enumerate(sorted(eligible),1):
            print(f'Index [{n}/{len(eligible)}] {bid} {books[bid]["name"]}',flush=True)
            try:
                p=asset_file(root,assets[(bid,'text')]);meta={};meta_sha=''
                mr=assets.get((bid,'metadata'))
                if mr and mr[2]=='ok':
                    try:mp=asset_file(root,mr);meta=read_json(mp);meta_sha=mr[1]
                    except (OSError,ValueError) as e:warnings.append({'book_id':bid,'issue':str(e),'effect':'Text indexed without headings/edition metadata'})
                b=books[bid];author=authors.get(b.get('author_id'),'')
                sig=hashlib.sha256(json.dumps([assets[(bid,'text')][1],meta_sha,b,author,SCHEMA,INDEX_RULES],ensure_ascii=False,sort_keys=True).encode()).hexdigest()
                if db.execute('SELECT signature FROM books WHERE id=?',(bid,)).fetchone()==(sig,):skipped+=1;continue
                data=read_json(p);records=data.get('pages')
                if not isinstance(records,list) or not records:raise ValueError('No text page records')
                paths=heading_paths(meta,len(records));rows=[];introduced={}
                for h in meta.get('indexes',{}).get('headings',[]) or []:
                    try:r=int(h['page'])
                    except (KeyError,TypeError,ValueError):continue
                    if 1<=r<=len(records):introduced.setdefault(r,[]).append(clean(str(h.get('title',''))))
                for i,x in enumerate(records,1):
                    if not isinstance(x.get('text'),str):raise ValueError('Invalid page text')
                    original=clean(x['text']);heading=paths[i-1]
                    rows.append((bid,i,str(x.get('vol','')),str(x.get('page','')),heading,original,plain(original),plain(' | '.join(dict.fromkeys([heading]+introduced.get(i,[])))),x['text']))
                with db:
                    remove_book(db,bid)
                    db.execute('INSERT INTO books VALUES (?,?,?,?,?,?,?,?)',(bid,b['name'],author,b['cat_id'],json.dumps(meta,ensure_ascii=False),sig,assets[(bid,'text')][1],meta_sha))
                    db.executemany('INSERT INTO passages(book_id,record,volume,printed_page,section,original,text,heading,raw) VALUES (?,?,?,?,?,?,?,?,?)',rows)
                changed+=1
            except (OSError,ValueError,KeyError,TypeError) as e:
                with db:remove_book(db,bid)
                warnings.append({'book_id':bid,'issue':str(e),'effect':'Book excluded from index'})
                print(f'  EXCLUDED {bid}: {e}',flush=True)
        print('Updating Arabic vocabulary...',flush=True)
        db.execute('CREATE VIRTUAL TABLE temp.vocab USING fts5vocab(main,pages,row)')
        with db:
            db.execute('DELETE FROM words');batch=[];count=0
            for (term,) in db.execute('SELECT term FROM temp.vocab'):
                batch.append((term,folded(term),key(term),key(term,True)));count+=1
                if len(batch)==10000:
                    db.executemany('INSERT INTO words VALUES (?,?,?,?)',batch);batch=[]
                    print(f'  {count:,} unique words',flush=True)
            db.executemany('INSERT INTO words VALUES (?,?,?,?)',batch)
        print('Checking index consistency...',flush=True)
        db.execute("INSERT INTO pages(pages,rank) VALUES('integrity-check',1)");db.commit()
        current=snapshot(root)
        if fingerprint(*current)!=source_fingerprint:raise ValueError('Archive metadata changed during indexing. Stop other commands and run index again.')
        summary={'schema':SCHEMA,'built':now(),'catalog_books':len(books),'indexed_books':db.execute('SELECT count(*) FROM books').fetchone()[0],'page_records':db.execute('SELECT count(*) FROM passages').fetchone()[0],'unique_words':count,'changed_books':changed,'unchanged_books':skipped,'warnings':warnings}
        with db:
            db.executemany('INSERT OR REPLACE INTO info VALUES (?,?)',[('rules',INDEX_RULES),('fingerprint',source_fingerprint),('summary',json.dumps(summary,ensure_ascii=False)),('ready','yes')])
    if rebuild:work.replace(target)
    summary['index_bytes']=target.stat().st_size
    atomic_json(root/'reports/index-summary.json',summary)
    print(json.dumps(summary,ensure_ascii=False,indent=2),flush=True)
    print('Ready:',target,flush=True)
    return summary

def checked(root):
    db=read_db(db_path(root))
    try:
        info=dict(db.execute('SELECT key,value FROM info'))
        if info.get('schema')!=SCHEMA or info.get('rules')!=INDEX_RULES or info.get('ready')!='yes':raise ValueError('Index is incomplete or incompatible. Run index to finish/update it.')
        if info.get('fingerprint')!=fingerprint(*snapshot(root)):raise ValueError('Archive inventory changed. Run index to update search before continuing.')
        return db
    except BaseException:db.close();raise

def search(root,query,mode='exact',related=None,categories=None,limit=20,offset=0,phrase=False,as_json=False):
    with closing(checked(root)) as db:
        if phrase:
            if mode!='exact' or related:raise ValueError('--phrase requires --mode exact without --related')
            expression=quoted(plain(query));explain=[];notes=[]
        else:expression,explain,notes=query_plan(query,mode,db,80,related)
        if not as_json:
            for e in explain:print(e['query_word'],'=>',', '.join(e['searched_forms']))
            for note in notes:print('Related group:',note)
        where='';params=[expression]
        if categories:
            where=' AND b.category IN ('+','.join('?' for _ in categories)+')';params+=categories
        params += [limit+1,offset]
        rows=db.execute("SELECT b.id,b.title,b.author,b.category,p.record,p.volume,p.printed_page,p.section,snippet(pages,0,'[',']',' … ',45),snippet(pages,1,'[',']',' … ',25) FROM pages JOIN passages p ON p.id=pages.rowid JOIN books b ON b.id=p.book_id WHERE pages MATCH ?"+where+' ORDER BY bm25(pages,1.0,1.5),p.id LIMIT ? OFFSET ?',params).fetchall()
        more=len(rows)>limit;rows=rows[:limit]
        if as_json:
            hits=[]
            for bid,title,author,cat,record,vol,pg,section,text,heading in rows:
                sha=db.execute('SELECT text_sha FROM books WHERE id=?',(bid,)).fetchone()[0]
                hits.append({'book_id':bid,'title':title,'author':author,'category_id':cat,'record_id':record,'volume':vol,'printed_page':pg,'section_path':section,'text_snippet':text,'heading_snippet':heading,'citation':{'book_id':bid,'record_id':record,'text_sha256':sha},'pdf_page':None})
            result={'schema':'turathkit.search.v1','query':query,'mode':mode,'phrase':phrase,'expansions':explain,'related_groups':notes,'offset':offset,'limit':limit,'has_more':more,'results':hits}
            print(json.dumps(result,ensure_ascii=False,indent=2));return result
        for bid,title,author,cat,record,vol,pg,section,text,heading in rows:
            print(f'\nBook {bid}: {title}\nAuthor: {author} | category {cat} | record {record} | volume {vol} | printed page {pg}\nSection: {heading}\n{text}')
        print(f'\nShowing {len(rows)} results from offset {offset}; mode {mode}; '+('exact phrase' if phrase else 'all query words within the same page/heading record')+'.')
        return rows

def read(root,bid,record,context=1,as_json=False):
    with closing(checked(root)) as db:
        book=db.execute('SELECT title,author,metadata FROM books WHERE id=?',(bid,)).fetchone()
        if not book:raise ValueError('Book is not indexed')
        if not db.execute('SELECT 1 FROM passages WHERE book_id=? AND record=?',(bid,record)).fetchone():raise ValueError('Page record does not exist')
        rows=db.execute('SELECT record,volume,printed_page,section,original FROM passages WHERE book_id=? AND record BETWEEN ? AND ? ORDER BY record',(bid,max(1,record-context),record+context)).fetchall()
        if as_json:
            result={'schema':'turathkit.read.v1','book':book_data(root,db,bid),'requested_record':record,'passages':passage_data(db,bid,max(1,record-context),record+context)}
            print(json.dumps(result,ensure_ascii=False,indent=2));return result
        print(book[0],'-',book[1]);print('Edition/source information:',json.loads(book[2]).get('meta',{}).get('info','Not supplied'))
        for r,vol,pg,section,text in rows:print(f'\nRecord {r} | volume {vol} | printed page {pg}\n{section}\n{text}')
        return rows


def outline(db,bid):
    row=db.execute('SELECT metadata FROM books WHERE id=?',(bid,)).fetchone()
    if not row:raise ValueError('Book is not indexed')
    count=db.execute('SELECT count(*) FROM passages WHERE book_id=?',(bid,)).fetchone()[0]
    raw=json.loads(row[0]).get('indexes',{}).get('headings',[]) or []
    entries=[]
    for number,h in enumerate(raw,1):
        try:start=int(h['page']);level=max(1,int(h.get('level',1)))
        except (KeyError,TypeError,ValueError):continue
        if 1<=start<=count:entries.append({'heading_id':number,'title':clean(str(h.get('title',''))),'level':level,'start_record':start})
    entries.sort(key=lambda h:(h['start_record'],h['heading_id']))
    stack=[]
    for i,h in enumerate(entries):
        while stack and stack[-1]['level']>=h['level']:stack.pop()
        h['parent_heading_id']=stack[-1]['heading_id'] if stack else None
        h['path']=[x['title'] for x in stack]+[h['title']]
        h['end_record']=next((n['start_record'] for n in entries[i+1:] if n['level']<=h['level']),count+1)-1
        # Headings on the same page cannot be split at character boundaries.
        h['end_record']=max(h['start_record'],h['end_record'])
        h['boundary_precision']='page_record; shared boundary pages may include other sections'
        stack.append(h)
    return entries

def book_data(root,db,bid):
    row=db.execute('SELECT title,author,category,metadata,text_sha,metadata_sha FROM books WHERE id=?',(bid,)).fetchone()
    if not row:raise ValueError('Book is not indexed')
    title,author,cat,metadata,text_sha,meta_sha=row
    with closing(read_db(root/'manifest.sqlite')) as manifest:
        assets=[dict(zip(['relative_path','kind','url','status','bytes','sha256'],r)) for r in manifest.execute('SELECT path,kind,url,status,bytes,sha256 FROM assets WHERE book_id=? ORDER BY path',(bid,))]
    for a in assets:
        p=(root/a['relative_path']).resolve()
        a['local_path']=str(p) if root.resolve() in p.parents else None
        a['exists']=bool(a['local_path'] and p.is_file())
    external=[]
    candidate_db=root/'stage2/manifest.sqlite'
    if candidate_db.is_file():
        with closing(read_db(candidate_db)) as m:
            for rel,kind,url,status,n,sha in m.execute('SELECT path,kind,url,status,bytes,sha256 FROM assets WHERE book_id=? ORDER BY path',(bid,)):
                path=(root/'stage2'/rel).resolve()
                external.append({'relative_path':'stage2/'+rel,'local_path':str(path) if (root/'stage2').resolve() in path.parents else None,'kind':kind,'url':url,'status':status,'bytes':n,'sha256':sha,'edition_status':'unverified'})
    meta=json.loads(metadata)
    return {'external_candidates':external,'book_id':bid,'title':title,'author':author,'category_id':cat,'edition_and_source':meta.get('meta',{}),'text_sha256':text_sha,'metadata_sha256':meta_sha,'record_count':db.execute('SELECT count(*) FROM passages WHERE book_id=?',(bid,)).fetchone()[0],'assets':assets,'text_scan_alignment':'not_verified','pdf_page_mapping':None,'source_metadata_path':str(root/f'books/{bid}/metadata.json'),'has_headings':bool(meta.get('indexes',{}).get('headings'))}

def passage_data(db,bid,start,end):
    sha=db.execute('SELECT text_sha FROM books WHERE id=?',(bid,)).fetchone()[0]
    return [dict(book_id=bid,record_id=r,volume=v,printed_page=p,section_path=h,text=t,source_html=raw,citation={'book_id':bid,'record_id':r,'text_sha256':sha},pdf_page=None) for r,v,p,h,t,raw in db.execute('SELECT record,volume,printed_page,section,original,raw FROM passages WHERE book_id=? AND record BETWEEN ? AND ? ORDER BY record',(bid,start,end))]

def describe(root,bid,command,as_json=False,heading=None,offset=0,limit=20):
    with closing(checked(root)) as db:
        book=book_data(root,db,bid)
        result={'schema':'turathkit.'+command+'.v1','book':book}
        if command in ('toc','section'):
            headings=outline(db,bid)
            if command=='toc':result['headings']=headings
            else:
                chosen=next((h for h in headings if h['heading_id']==heading),None)
                if not chosen:raise ValueError('Heading ID not found. Use toc for available IDs.')
                start=chosen['start_record']+offset;end=min(chosen['end_record'],start+limit-1)
                result.update(heading=chosen,offset=offset,limit=limit,has_more=end<chosen['end_record'],passages=passage_data(db,bid,start,end))
        if as_json:print(json.dumps(result,ensure_ascii=False,indent=2))
        else:
            print(book['title'],'—',book['author'])
            if command=='book':print(json.dumps(book,ensure_ascii=False,indent=2))
            elif command=='toc':
                for h in result['headings']:print('  '*(min(h['level'],10)-1)+f"{h['heading_id']}: {h['title']} [records {h['start_record']}–{h['end_record']}]")
                if not result['headings']:print('No usable source headings supplied.')
            else:
                for p in result['passages']:print(f"\nRecord {p['record_id']} | volume {p['volume']} | printed page {p['printed_page']}\n{p['text']}")
        return result


def list_books(root,categories=None,query=None,offset=0,limit=50,as_json=False):
    with closing(checked(root)) as db:
        rows=[dict(book_id=i,title=t,author=a,category_id=c) for i,t,a,c in db.execute('SELECT id,title,author,category FROM books ORDER BY id') if (not categories or c in categories) and (not query or folded(query) in folded(t+' '+a))]
    result={'schema':'turathkit.books.v1','indexed_only':True,'total':len(rows),'offset':offset,'limit':limit,'has_more':offset+limit<len(rows),'books':rows[offset:offset+limit]}
    if as_json:print(json.dumps(result,ensure_ascii=False,indent=2))
    else:
        for b in result['books']:print(b['book_id'],'|',b['title'],'|',b['author'],'| category',b['category_id'])
        print('Total matching indexed books:',len(rows))
    return result
