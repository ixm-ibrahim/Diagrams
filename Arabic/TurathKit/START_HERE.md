# TurathKit 2.1.1 — one organized kit

This folder replaces ALL earlier Turath kits. Your archive stays at
**C:\TurathLibrary**. Nothing needs to be downloaded again. Python 3.11+ is the only
runtime dependency; no pip packages, account, paid API, or model installation is needed.
Python downloads, if needed: https://www.python.org/downloads/windows/

## Updating from 2.1.0

Extract the new ZIP into C:\ and replace matching files in C:\TurathKit. Stop any
running kit command first. This audited patch fixes Windows test cleanup, Stage 2 report preservation,
candidate CSV validation, stale collection bookkeeping and same-record heading search.
It does not change the archive or database schema. No re-download is required. Run
`test`, then `index`. If you already indexed with 2.1.0, a normal `index` updates the
heading rules; you do not need --rebuild. See docs\AUDIT.md for evidence and limits.

## Install cleanly on C:

1. Finish/stop old Turath commands in every terminal. Old scripts cannot participate
   in the new kit's command lock. Close any database editor using the archive.
2. Rename the existing **C:\TurathKit** folder to a backup name, such as
   **C:\TurathKit-backup-2026-10-29**. Keep it until the new kit works. If that name
   already exists, use a different backup name. Do NOT rename C:\TurathLibrary.
3. Extract this ZIP into **C:\**. It contains a top-level **TurathKit** folder, so
   the launcher must end up at **C:\TurathKit\turath.py**, not a nested TurathKit folder.
4. If you customized related-term groups or wrote your own candidate CSV, preserve
   those from the backup. Merge terms into config\related_terms.json, or point to
   your own file with --related-file. Candidate CSVs can live anywhere you specify.
5. Open PowerShell and run:

```powershell
cd C:\TurathKit
py -3 turath.py doctor
py -3 turath.py test
```

All normal commands default to **C:\TurathLibrary**. For another archive/collection,
put `--root PATH` BEFORE the command. Do not merge all old kits into this folder;
that would bring the duplicates back. After validation, the old toolkit backup is
optional. The new kit never deletes it or any old index automatically.

## Your next step (you have not indexed yet)

If verification/retries still need doing, run them one at a time:

```powershell
py -3 turath.py verify
py -3 turath.py retry-failed
```

Then build the managed index:

```powershell
py -3 turath.py index
```

This performs NO network requests. It reads your downloaded text/metadata, checks
those source hashes, preserves heading structure where supplied, and builds exact
text search plus the Arabic vocabulary in **one managed database**:

**C:\TurathLibrary\indexes\search-v2.sqlite**

There is no separate `prepare` step. It reports each book, vocabulary progress, and
an end summary at **C:\TurathLibrary\reports\index-summary.json**. Review its
`indexed_books` and `warnings`: unavailable/unattempted books are not magically
included. PDFs and EPUBs remain archived; their contents are not OCR'd or indexed
separately. The build needs extra disk space; it prints final index size. No GB
estimate is asserted from your archive's total size.

## Search and read

Precise word forms are the DEFAULT (ignoring vowel marks/tatweel):

```powershell
py -3 turath.py search "الإدغام"
```

Expand Arabic spelling/article prefixes, and restrict to your three categories:

```powershell
py -3 turath.py search "إدغام" --mode prefix --category 5 35 31
```

Exact phrase; larger result limit and pagination:

```powershell
py -3 turath.py search "تفخيم الراء" --phrase --limit 50
py -3 turath.py search "الإدغام" --limit 50 --offset 50
```

Find books and inspect their structure (replace example IDs with your result IDs):

```powershell
py -3 turath.py books --category 5 35 31
py -3 turath.py book --book 4
py -3 turath.py toc --book 4
py -3 turath.py read --book 4 --record 3 --context 1
py -3 turath.py section --book 4 --heading 4 --limit 20
```

Book 4 is an example only and must be downloaded/indexed. `books` lists INDEXED books.
`read` uses a text record number, not a PDF page. `toc` shows source heading IDs.

Add `--json` to search, books, book, toc, read, or section for structured AI/app output.
See **ai\TOOLS.md** and **docs\DATA_CONTRACT.md**. The CLI returns JSON on stdout and
errors on stderr with nonzero exit status. No AI connection or reading UI is installed.

## Category copies and sizes

```powershell
py -3 turath.py categories
py -3 turath.py size --category 5 35 31
py -3 turath.py copy --category 5 35 31 --dest C:\TurathCollections\TajweedBalaghahNahwSarf
```

5 = Tajweed/qira'at (152 catalog books), 35 = Balaghah (44), 31 = Nahw/sarf (213):
409 total in the checked catalog snapshot. Actual downloaded counts may be lower.

Copy creates/updates the collection AND builds its managed index by default.
Use `--no-index` if you only want the file copy. To search that collection:

```powershell
py -3 turath.py --root C:\TurathCollections\TajweedBalaghahNahwSarf search "إدغام" --mode prefix
```

You do NOT need copies just to filter search: use --category on the main library.
See **docs\COLLECTIONS.md** for separate category copies and size interpretation.

## Stage 2 (external candidates)

After Turath retries finish:

```powershell
py -3 turath.py stage2 discover
py -3 turath.py stage2 fetch
```

Later retry only failed candidate downloads:

```powershell
py -3 turath.py stage2 fetch --failed-only
```

The default CSV is C:\TurathLibrary\stage2\discovered-candidates.csv. This is the
same LIMITED Shamela direct-PDF/EPUB-link discovery, not a complete Shamela mirror
or comparison. Candidates stay separate and editions remain unverified. Read
**docs\STAGE2.md** before treating any candidate as a matching source.

## Subsequent updates

After downloading/retrying more books, run **index** again. It updates changed books,
removes entries no longer eligible in the manifest/catalog, and refreshes the vocabulary
automatically. It rechecks eligible text/metadata hashes; PDFs are not reread by indexing.
Search refuses a known stale or incomplete inventory. Changed book files outside the
kit are only detected by verify/index, not rehashed on every search.

Downloads/retries do not automatically launch a large index build. This keeps network
recovery separate; ONE `index` command updates every search component when ready.
For an intentional full replacement build, use `index --rebuild`; it builds beside
the current index and only replaces it after consistency checks. This needs space
for both indexes. An interrupted normal build resumes on the next `index` command.

## Folder organization

| Location | Purpose |
|---|---|
| turath.py | The single command launcher |
| turathkit\ | Shared implementation; no duplicate downloader copies |
| config\related_terms.json | Small optional editable related-term groups |
| docs\ | Search, categories, Stage 2, migration, data contract, testing |
| ai\TOOLS.md | Instructions for connecting local AI/tools to JSON commands |
| tests\ | Offline regression tests using temporary archives |

Existing downloads, catalogs and manifests remain compatible. Existing old
search.sqlite / arabic-vocabulary.sqlite files, if any, are left untouched and ignored
by this version. You said you haven't indexed, so you should not have to manage them.
