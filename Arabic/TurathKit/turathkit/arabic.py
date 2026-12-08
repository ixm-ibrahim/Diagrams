"""Arabic vocabulary expansion for the Turath kit. Python standard library only."""
import argparse,hashlib,json,re,sqlite3,sys,unicodedata
from pathlib import Path
from contextlib import closing

VERSION='1'
MARKS=re.compile('[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]')
WORDS=re.compile(r'[^\W_]+',re.UNICODE)
ARTICLES=('وبال','فبال','وكال','فكال','وال','فال','بال','كال','ولل','فلل','لل','ال')
SUFFIXES=('يات','ات','ون','ين','ان','ها','هم','هن','كم','كن','نا','ية','ة','ه','ي')

def plain(s):return MARKS.sub('',unicodedata.normalize('NFC',s)).lower()
def folded(s):return plain(s).translate(str.maketrans({'أ':'ا','إ':'ا','آ':'ا','ٱ':'ا','ى':'ي'}))
def key(s,broad=False):
    s=folded(s)
    if not re.fullmatch('[\u0621-\u063a\u0641-\u064a]+',s):return s
    for prefix in ARTICLES:
        if s.startswith(prefix) and len(s)-len(prefix)>=3:
            s=s[len(prefix):];break
    if broad:
        for suffix in SUFFIXES:
            if s.endswith(suffix) and len(s)-len(suffix)>=3:
                s=s[:-len(suffix)];break
    return s

def quoted(s):return '"'+s.replace('"','""')+'"'
def variants(word,mode,db,cap):
    if mode=='exact':return [plain(word)]
    col='prefix' if mode=='prefix' else 'broad'
    needle=key(word,mode=='broad')
    rows=[r[0] for r in db.execute(f'SELECT term FROM words WHERE {col}=? ORDER BY term LIMIT ?',(needle,cap+1))]
    if len(rows)>cap:raise ValueError(f'Too many variants for {word} (over {cap}). Use --mode exact, a different term, or increase --max-variants.')
    return rows or [plain(word)]

def query_plan(query,mode,db,cap,related=None):
    phrases=[query];notes=[]
    if related:
        config=json.loads(Path(related).read_text(encoding='utf-8-sig'))
        for group in config.get('groups',[]):
            terms=group['terms']
            if any(' '.join(WORDS.findall(folded(t)))==' '.join(WORDS.findall(folded(query))) for t in terms):
                phrases.extend(terms);notes.append(group.get('label','User related-term group'))
    expressions=[];explain=[]
    for phrase in dict.fromkeys(phrases):
        words=WORDS.findall(plain(phrase))
        if not words:continue
        if len(words)>12:raise ValueError('Use a query of at most 12 words.')
        groups=[]
        for word in words:
            vs=variants(word,mode,db,cap)
            groups.append('('+' OR '.join(quoted(x) for x in vs)+')')
            explain.append({'query_word':word,'searched_forms':vs})
        expressions.append('('+' AND '.join(groups)+')')
    if not expressions:raise ValueError('Enter at least one word.')
    return ' OR '.join(dict.fromkeys(expressions)),explain,notes
