# Final 2.1.1 audit validation

42 tests passed after the audit fixes. An additional run retained all 411 SQLite
connections until suite completion and found zero open connections. See AUDIT.md
for confirmed regressions, changes and remaining limits. Earlier test counts below
are historical checkpoints, not the final audit total.

---

# Patch 2.1.1 validation

The user's Windows output showed 16 search-test cleanup errors: WinError 32 deleting
temporary catalog.sqlite files. The test fixture used a SQLite transaction context
without explicitly closing its connection. This patch closes it explicitly while
retaining transaction commit behavior. Production indexing code and schema are unchanged.

- Reproduced the leak on Linux by retaining every created connection: one fixture
  catalog connection remained open before the fix.
- After the fix: all 33 tests passed, including a new regression that retains the
  fixture connection and verifies it is closed (cannot be hidden by garbage collection).
- An additional full-suite audit retained every SQLite connection until after all
  tests, then checked that all were explicitly closed. No connections remained open.
- Patch execution was on Linux; Windows confirmation is obtained by rerunning `test`
  on the user's machine. No tests or cleanup errors were suppressed.

The 503/cooldown text printed during the retry test is simulated within a temporary
fixture. It does not contact Turath or create an archive-wide cooldown for the user.

---

# Validation — TurathKit 2.1

Executed on Linux, Python 3.12.14, SQLite 3.53.1.

32 offline automated tests passed. Coverage includes:

- Existing archive format compatibility, PDF URL construction, rejection of invalid
  files, hash-verified reuse without network, retry selection, cooldown persistence,
  Retry-After, and closing catalog SQLite handles before renaming.
- Filtered category catalogs, repeat-copy behavior, original preservation, refusal
  of nested destinations, corrupt-source exclusion, and filtered candidate manifests.
- Stage 2 cached-link discovery, failed-only selection, and local-URL rejection.
- C-drive default path and cross-process command lock exclusion/release (Linux branch).
- Exact/prefix/broad matching, opt-in related terms, category filtering, phrase order,
  heading context, record/printed references, incremental updates without duplicates,
  stale inventory detection, removing corrupt/no-longer-eligible books, metadata updates,
  interruption recovery, and preserving the active index after a failed rebuild.
- Source file bytes unchanged by index/search; result pagination; clean JSON stdout;
  versioned source-hash citations; hierarchical TOC and section pagination; book listing.

Real downloaded sample:

- Book 4, from the actual Turath test archive, indexed with 16 text records and source
  headings. Managed vocabulary: 536 terms (including headings). Index: 159,744 bytes
  before the subsequent schema extension; that size is NOT a full-library estimate.
- Exact/prefix search, original-vocalized passage reading, TOC/section JSON and book
  listing exercised against actual downloaded data.
- A category-29 collection was copied, automatically indexed and searched successfully
  through the new launcher. It retained 79 catalog entries but only one downloaded
  book, making the partial-download distinction visible.
- Verification printed per-file progress for actual EPUB/metadata/text files.
- Stage 2 fetch ran with an empty candidate CSV; it performed no downloads.

Limits of these checks:

- Windows execution, msvcrt locking, full 8,609-book performance, storage estimates,
  PDF/text alignment and expert Arabic retrieval relevance were not verified here.
- Rule-based language expansion has known ambiguity; exact search remains the default.
- Existing source downloads were reused. No archive re-download, broad Shamela scrape,
  remote AI call, UI deployment, or semantic embedding build was performed.

Run the same offline tests locally: `py -3 turath.py test`.
