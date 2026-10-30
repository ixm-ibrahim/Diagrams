"""List Turath categories or copy a standalone category subset. Standard library only."""
import argparse,csv,json,shutil,sqlite3,sys
from pathlib import Path
from contextlib import closing
from .archive import atomic_json,read_json,digest,Archive

def catalog(root):
    return root/read_json(root/'catalog.json')['path']
def run(root,catids,dest=None):
    root=Path(root).resolve()
    with closing(sqlite3.connect(catalog(root))) as c:
        cats=[json.loads(r[0]) for r in c.execute('SELECT json FROM cats')]
        books=[json.loads(r[0]) for r in c.execute('SELECT json FROM books')]
    if not catids:
        for cat in cats:print(cat['id'],cat['name'],sum(b['cat_id']==cat['id'] for b in books),'books')
        return
    if set(catids)-{x['id'] for x in cats}:raise ValueError('Unknown category ID. Run list first.')
    dest=Path(dest).resolve()
    if dest==root or root in dest.parents or dest in root.parents:raise ValueError('Destination must be separate from source archive.')
    marker=dest/'collection.json'
    if dest.exists() and any(p.name!='.turathkit.lock' for p in dest.iterdir()):
        if not marker.exists() or set(read_json(marker)['category_ids'])!=set(catids) or read_json(marker)['source']!=str(root):raise ValueError('Destination is not this same collection. Choose a new empty folder.')
    dest.mkdir(parents=True,exist_ok=True)
    selected=[b for b in books if b['cat_id'] in catids];ids={b['id'] for b in selected};authors={b.get('author_id') for b in selected}
    atomic_json(marker,{'source':str(root),'category_ids':catids,'selected_books':len(selected)})
    # SQLite backup yields a coherent catalog snapshot; filter to selected sources.
    cp=dest/'catalogs/subset.sqlite';cp.parent.mkdir(exist_ok=True)
    with closing(sqlite3.connect(catalog(root))) as src, closing(sqlite3.connect(cp)) as db:
        src.backup(db)
        with db:
            for table,key,allowed in [('books','id',ids),('book_meta','book_id',ids),('authors','id',authors),('author_bios','author_id',authors),('cats','id',set(catids))]:
                for (v,) in list(db.execute(f'SELECT {key} FROM {table}')):
                    if v not in allowed:db.execute(f'DELETE FROM {table} WHERE {key}=?',(v,))
    atomic_json(dest/'catalog.json',{'path':'catalogs/subset.sqlite','source':str(catalog(root)),'sha256':digest(cp)})
    rows=[]
    with closing(sqlite3.connect(root/'manifest.sqlite')) as src:
        assets=list(src.execute('SELECT * FROM assets WHERE book_id>0'))
    ar=Archive(dest)
    try:
        live_paths={row[0] for row in assets if row[1] in ids}
        with ar.db:
            for (rel,) in list(ar.db.execute('SELECT path FROM assets WHERE book_id>0')):
                if rel not in live_paths:ar.db.execute('DELETE FROM assets WHERE path=?',(rel,))
        for b in selected:
            bid=b['id'];folder=dest/f'books/{bid}';folder.mkdir(parents=True,exist_ok=True)
            atomic_json(folder/'catalog-record.json',b)
            matched=[a for a in assets if a[1]==bid];copied=0;issues=[]
            for rel,_,kind,url,status,size,sha,checked,detail in matched:
                if status=='ok':
                    source=(root/rel).resolve();target=(dest/rel).resolve()
                    if root not in source.parents or dest not in target.parents:raise ValueError('Invalid manifest path')
                    if not source.exists() or digest(source)!=sha:
                        status='corrupt';issues.append(rel)
                    else:
                        target.parent.mkdir(parents=True,exist_ok=True)
                        if not target.exists() or digest(target)!=sha:
                            tmp=target.with_suffix(target.suffix+'.copying');shutil.copy2(source,tmp)
                            if digest(tmp)!=sha:raise ValueError('Copy verification failed: '+rel)
                            tmp.replace(target)
                        copied+=1
                ar.db.execute('INSERT OR REPLACE INTO assets VALUES (?,?,?,?,?,?,?,?,?)',(rel,bid,kind,url,status,size,sha,checked,detail));ar.db.commit()
            rows.append({'book_id':bid,'title':b['name'],'copied_assets':copied,'issues':';'.join(issues),'source_status':'attempted' if matched else 'not_downloaded'})
            print(bid,b['name'],copied,'verified assets',flush=True)
        ar.report()
    finally:ar.db.close()
    with (dest/'reports/copy-report.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=['book_id','title','copied_assets','issues','source_status']);w.writeheader();w.writerows(rows)
    # Preserve optional stage-2 candidate files under their existing provenance labels.
    for bid in ids:
        src=root/f'stage2/books/{bid}'
        if src.is_dir():shutil.copytree(src,dest/f'stage2/books/{bid}',dirs_exist_ok=True,ignore=shutil.ignore_patterns('*.part','*.tmp','*.copying'))
    # Preserve a filtered candidate manifest so readers can discover copied candidates.
    if (root/'stage2/manifest.sqlite').is_file():
        with closing(sqlite3.connect(root/'stage2/manifest.sqlite')) as db:
            candidate_rows=[r for r in db.execute('SELECT * FROM assets') if r[1] in ids]
        candidate_archive=Archive(dest/'stage2')
        try:
            live_candidates={row[0] for row in candidate_rows}
            with candidate_archive.db:
                for (rel,) in list(candidate_archive.db.execute('SELECT path FROM assets')):
                    if rel not in live_candidates:candidate_archive.db.execute('DELETE FROM assets WHERE path=?',(rel,))
            for row in candidate_rows:
                row=list(row)
                if row[4]=='ok':
                    file=(dest/'stage2'/row[0]).resolve()
                    if (dest/'stage2').resolve() not in file.parents or not file.is_file() or digest(file)!=row[6]:
                        row[4]='corrupt';row[8]='Candidate copy missing or checksum mismatch'
                candidate_archive.db.execute('INSERT OR REPLACE INTO assets VALUES (?,?,?,?,?,?,?,?,?)',row)
            candidate_archive.db.commit()
            atomic_json(dest/'stage2/download-report.json',[dict(zip(['path','book_id','kind','url','status','bytes','sha256','checked','detail'],r)) for r in candidate_archive.db.execute('SELECT * FROM assets')])
        finally:candidate_archive.db.close()
    print('Collection:',dest,'; originals unchanged. Source index not copied; the CLI builds this collection index next unless --no-index was used.')
