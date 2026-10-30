# Search behavior and scope

The managed database contains book metadata, source hash references, original
page text (both plain and source HTML), source heading paths, the full-text index,
and Arabic vocabulary mappings. One `turath.py index` command maintains all of it.
Original downloaded JSON/PDF/EPUB files remain the authoritative archive.

## Modes

- `search "الإدغام"`: exact token forms, ignoring diacritics/tatweel. This means
  token matching, not byte equality. Original diacritics remain available in `read`.
- `search "إدغام" --mode prefix`: additionally folds أ إ آ ٱ to ا and ى to ي,
  and groups selected article-bearing prefixes with the bare form. Examples include
  إدغام / الإدغام / وبالإدغام. At least three letters remain after stripping.
- `search "معلم" --mode broad`: also strips one selected suffix, e.g. المعلمون / معلم.
  This is intentionally optional because unrelated words can be conflated.
- `search "إدغام" --mode prefix --related`: adds configured related-term groups.
  The starter file has only idgham forms, i'rab forms, and الجر/الخفض grammar terms.
  These groups are NOT a complete synonym dictionary or statements that words are
  interchangeable in every context. --related-file PATH selects your own UTF-8 JSON.
- `search "تفخيم الراء" --phrase`: exact normalized phrase. Requires exact mode and
  no related-term expansion. Multiword searches without --phrase require co-occurrence
  anywhere within a single page record's text/heading fields, not adjacency.

The console prints searched variants and related-group labels. Brackets highlight
matches. Both page text and source heading paths are searched, so a result can match
its heading even if the word is absent from the page body. All pages under a supplied
heading can therefore match that heading. Section snippets show that explicitly. When several headings start on one record,
all their titles are indexed there; the displayed section path follows the last
active heading. Consult toc for the full overlapping structure.

Results use SQLite BM25 ranking with a modest heading weight (1.5 vs text 1.0).
This is a starting ranking configuration, not a corpus-wide validated relevance model.
Exact forms are not automatically boosted above expansions inside prefix/broad mode;
use exact mode first when precision matters. Default limit 20; --limit up to 1000,
--offset for pagination. Expanded queries stop with an explicit error above 80 variants
per word rather than silently dropping forms. Shorter/different/exact queries may help.

## Structure and references

Printed page numbers, volume labels, and text record numbers are DIFFERENT. A source
record may cover part of a printed page; not every book has trustworthy printed labels.
Heading page fields are interpreted as Turath record positions. Source hierarchy is
retained, not reconstructed by AI. Missing headings stay missing. `toc`/`section`
calculate ranges from subsequent headings at the same or higher structural level.
Boundaries are page-record-level, so two sections starting on one record can overlap.
Original metadata remains in books\ID\metadata.json for independent inspection.

`read` returns full pages plus neighboring records. `section` paginates a source
heading's record range. Read full context before quoting a search snippet. Citations
include a text SHA-256 as an edition/content-version reference; it does not certify
editorial accuracy or PDF/text alignment.

## Index lifecycle

Each changed book is updated transactionally; matching source signatures skip text
reinsertion. A failed/interrupted build is marked incomplete and cannot be searched
until resumed. Source hashes are checked when indexing. Invalid text is excluded,
invalid metadata is omitted, and warnings go into reports\index-summary.json.

The FTS table uses external content and database triggers for insert/delete consistency.
A full FTS integrity check runs before marking a build ready. Catalog + relevant manifest
state is fingerprinted, and a known inventory change requires a new index run. A rebuilt
replacement is validated before file replacement; the previous index stays available
if the rebuild fails. Normal updates are resumable but do not preserve a second active
copy. Index version changes require --rebuild.

All new-kit commands against one archive use an OS-managed exclusive lock. It releases
after exit or crash; the small lock file can remain on disk. Do not delete it to bypass
a running command. Legacy scripts/database viewers do not honor that lock, so close
them first. SQLite also waits up to 30 seconds for database locks. This is a single-user
CLI foundation, not a concurrently served multi-user database service.

## AI scope

These are transparent retrieval rules, not a full Arabic morphological analyzer,
root dictionary, semantic embedding model, or conversational AI. A local AI can call
JSON search/read/toc/section tools now. A future semantic index should reference the
same book/record IDs and source hashes, and should be evaluated against Arabic
research queries before being treated as an improvement. No current component sends
book text to a model or external service.

References: https://www.sqlite.org/fts5.html (FTS5, BM25, external-content consistency,
fts5vocab and integrity checking). Full-library speed/storage and scholarly retrieval
quality have not been benchmarked; see TEST_RESULTS.md for actual checks.
