"""Read-only size report for downloaded Turath category folders; no network."""
import argparse,json,sqlite3,sys
from pathlib import Path
from contextlib import closing

def size(folder):
    total=partial=0
    if folder.is_dir():
        for p in folder.rglob('*'):
            if p.is_symlink():continue
            if p.is_file():
                n=p.stat().st_size
                if p.suffix in ('.part','.tmp','.copying'):partial+=n
                else:total+=n
    return total,partial

def report(root,categories):
    root=Path(root).resolve()
    pointer=json.loads((root/'catalog.json').read_text(encoding='utf-8'))
    catalog=(root/pointer['path']).resolve()
    with closing(sqlite3.connect(catalog.as_uri()+'?mode=ro',uri=True)) as db:
        books=[json.loads(r[0]) for r in db.execute('SELECT json FROM books')]
        cats={c['id']:c['name'] for (raw,) in db.execute('SELECT json FROM cats') for c in [json.loads(raw)]}
    with closing(sqlite3.connect((root/'manifest.sqlite').as_uri()+'?mode=ro',uri=True)) as db:
        texts={r[0]:r[1] for r in db.execute("SELECT book_id,path FROM assets WHERE kind='text' AND status='ok'")}
    totals=[0]*5
    print('ID | Category | Catalog books | Text files present (marked OK) | Turath GB | Stage2 GB | Partial GB')
    for cat in dict.fromkeys(categories):
        if cat not in cats:raise ValueError(f'Unknown category {cat}')
        selected=[b for b in books if b['cat_id']==cat];values=[len(selected),0,0,0,0]
        for b in selected:
            bid=b['id'];values[1]+=int(bid in texts and (root/texts[bid]).is_file())
            n,p=size(root/f'books/{bid}');values[2]+=n;values[4]+=p
            n,p=size(root/f'stage2/books/{bid}');values[3]+=n;values[4]+=p
        totals=[a+b for a,b in zip(totals,values)]
        print(f'{cat} | {cats[cat]} | {values[0]} | {values[1]} | {values[2]/1e9:.6f} | {values[3]/1e9:.6f} | {values[4]/1e9:.6f}')
    print(f'TOTAL: {totals[0]} catalog books; {totals[1]} text files present and marked OK')
    print(f'Existing complete-name files: {(totals[2]+totals[3])/1e9:.6f} GB ({(totals[2]+totals[3])/2**30:.6f} GiB)')
    print(f'Partial files excluded: {totals[4]/1e9:.6f} GB')
    print('Actual file sizes, not allocated disk space or a forecast. No new checksum verification.')
    print('Includes all non-temporary files in selected book folders, including untracked files.')
    print('Excludes shared catalogs/manifests/reports/search indexes. Stage2 candidates are separate and unverified.')
    print('Missing downloads are not included; matching text counts does not establish attachment completeness.')
    return totals
