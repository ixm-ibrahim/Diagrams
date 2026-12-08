# Local library / future reader contract

## Authoritative archive (unchanged)

C:\TurathLibrary contains:

- catalog.json -> pinned catalog SQLite (books, authors, categories, source metadata).
- manifest.sqlite -> asset paths, book IDs, kinds, source URLs, status, byte counts,
  SHA-256, checked timestamps and details.
- books\ID\catalog-record.json, text.json, metadata.json, book.epub, pdf\NNN.pdf
  as downloaded/available. text.json contains source page records, often with HTML.
- stage2\ -> external candidates and provenance, kept distinct from originals.

This version creates indexes\search-v2.sqlite and reports\index-summary.json.
Indexes are derived/rebuildable. Do not edit the underlying index tables from a UI;
use the kit's index command. Do not infer completeness from folder existence.

## Machine-readable commands

All JSON results have a `schema` identifier. Errors go to stderr with nonzero exit.
Use the launcher via an argument array, never interpolate an AI query into shell code.
Read commands do not write the archive/index; the command coordination lock is the
only routine filesystem bookkeeping. `doctor` is a human-oriented diagnostic.

- `books --category 5 35 31 --offset 0 --limit 50 --json`
  Lists indexed books with IDs, titles, authors and category IDs; total/has_more.
  Optional --query filters title/author by normalized substring.
- `search "إدغام" --mode prefix --category 5 --offset 0 --limit 20 --json`
  Returns expansions, optional group labels, ranked snippets, section paths,
  volume/printed-page labels, record IDs, versioned citations, and has_more.
- `book --book ID --json`
  Returns source/edition metadata, text/metadata hashes, record count, and an asset
  inventory with source URLs, status and local/relative paths. External candidates
  are listed separately and remain unverified. Successful records can still have
  missing files; consult `exists` for originals and run verify for integrity.
- `toc --book ID --json`
  Returns source heading IDs, hierarchy levels, parent IDs, paths, and record ranges.
  Empty headings means source structure was not supplied/usable, not a guessed outline.
- `read --book ID --record N --context 1 --json`
  Returns full text records around N with original diacritics, source HTML, headings,
  printed references and citation objects. Context is limited to 0..20 records.
- `section --book ID --heading H --offset 0 --limit 20 --json`
  Reads a heading's record range with pagination. Limit 1..100. Heading H comes from
  toc, not a printed-page number. Structural ranges are page-record-level, can share
  boundary records, and must not be treated as precise character spans.

## Identity and citations

A record is identified by `(book_id, record_id, text_sha256)`. record_id is a 1-based
position in source text.json.pages. The hash distinguishes changes to the source text;
record offsets may change with a new version. Heading IDs are 1-based source heading
positions; pair them with metadata_sha256. Books of the same title can have different
IDs/editions. Preserve those distinctions. Original URLs and hashes are provenance,
not a certification of historical authenticity or correct attribution.

## PDF + text reader

The API output provides sufficient links for a future reader to open the text and
any available PDFs/EPUBs for a book. Metadata preserves source index/page maps in
books\ID\metadata.json. Printed text labels and a PDF file's physical page number
must NOT be assumed identical. `pdf_page` / `pdf_page_mapping` are explicitly null
and `text_scan_alignment` is not_verified until a separate alignment process validates
that relationship. Some books have no PDFs or multiple volume files. Keep external
candidates visibly distinct from original Turath attachments.

For a browser reader, serve files through a local backend that whitelists archive
paths and renders escaped text or sanitized source_html. Do not inject source_html
unfiltered. A plain file opened in a browser does not automatically gain access to
these CLI tools or all C-drive files. No web server/UI is included in this kit.

## AI integration / future semantic retrieval

The CLI offers retrieval and structure, not a running agent. A local AI tool adapter
can call these commands now; see ai\TOOLS.md. Any later embeddings should be keyed
by the same citation IDs/hashes, retain section paths and original excerpts, and
invalidate affected chunks when source versions change. Test exact-word retrieval,
expanded retrieval, and semantic retrieval against real questions separately.
Do not treat root similarity, a related-term group, or a nearest vector as evidence
that two passages mean the same thing.
