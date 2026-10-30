# External gap candidates: unchanged limited scope

Stage 2 is separate from Turath downloads and indexing. It checks recorded gaps for
direct PDF/EPUB links on candidate Shamela pages and downloads candidates separately.
It is NOT a comprehensive Shamela database comparison, text mirror, edition matcher,
or exhaustive scan finder. “No direct links” is not proof that no scan exists.

Run AFTER the original Turath scrape, verification, and Turath retries:

```powershell
py -3 turath.py stage2 discover
py -3 turath.py stage2 fetch
```

For a small discovery sample: `stage2 discover --limit 10`.

Reports under C:\TurathLibrary\stage2:

- gap-checks.csv — checked books, errors, or no direct links.
- discovered-candidates.csv — discovered direct file URLs.
- books\ID\shamela-page.html / discovery.json — cached evidence when available.
- manifest.sqlite / download-report.json — candidate download statuses and sources.

Discovery considers recorded not_listed/unavailable/failed/corrupt/blocked assets,
not books never attempted. Numeric Shamela IDs are only candidate hints; IDs >=
2000000 are reported unmapped. Matching IDs do not prove edition equivalence.
Only literal HTTPS .pdf/.epub links in HTML href/src are recognized. JavaScript,
intermediate pages, packaged databases, title matching and query-only download URLs
are not handled. The tested live page for book 4 had no direct links.

Cached pages are reused. To refresh one, remove only its cached shamela-page.html.
Discovery reports merge results by book/candidate key. Limited or interrupted runs
retain previous discoveries; candidate URLs are cumulative, including older links.
Keep custom URLs in a separate CSV; edit out historical candidates you no longer want.
Discovery waits two seconds between uncached requests and stops on 403/429/503;
rerun later. It does not bypass restrictions or wait indefinitely during discovery.

## Custom candidate CSV

UTF-8 headers:

```csv
book_id,kind,url,source_page,edition_status,reason
```

Use book IDs present in this archive catalog, kind pdf/epub, and direct public HTTPS
file URLs. The whole CSV is checked before any downloads begin. Source page
and reason should describe why the file might match. All candidates remain labeled
unverified regardless of CSV claims.

```powershell
py -3 turath.py stage2 fetch --csv C:\TurathKit\my-candidates.csv
```

Files go to stage2\books\ID\candidates\URLHASH.pdf/.epub with provenance sidecars.
Stage 1 originals and statuses are unchanged. Downloads reuse hash-verified successes
and use the existing four-attempt retries, Retry-After handling, and persisted cooldown
for repeated 403/429/503 responses. Interrupted files restart; no byte-range resume.
The JSON report is refreshed on normal exit, exceptions and Ctrl+C. A forced process
kill or power loss can still prevent that refresh; SQLite remains authoritative.

Retry only failed/corrupt/blocked/pending rows from the SAME input CSV:

```powershell
py -3 turath.py stage2 fetch --failed-only
py -3 turath.py stage2 fetch --csv C:\TurathKit\my-candidates.csv --failed-only
```

Use the command corresponding to your input. Failed-only skips never-attempted and
unavailable (404/410) rows. Ordinary fetch attempts those as well. An empty CSV does
nothing. Fetch validates PDF signature/EOF or EPUB ZIP structure, not every page,
editorial accuracy, or edition equivalence. Review title, author, editor, publisher,
edition, volume, and page alignment before treating a candidate as corresponding.
No automatic promotion, OCR, scan/text alignment or semantic indexing is included.
