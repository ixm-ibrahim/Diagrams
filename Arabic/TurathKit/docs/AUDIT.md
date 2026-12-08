# TurathKit 2.1.1 code audit

Scope: manual review of the shipped Python modules, resource ownership, archive and
index mutation paths, CLI boundaries, collection copying, Stage 2 discovery/fetch,
interruption recovery, and machine-readable retrieval. No sub-agents or remote model
calls were used. The user's Windows test log was the starting evidence.

## Confirmed issues and fixes

| Issue | Reproduction / regression | Fix |
|---|---|---|
| Test catalog handle remained open | User Windows log: 16 temporary-directory cleanup errors. Retaining connections reproduced one unclosed fixture handle on Linux. | Explicit closing plus transaction commit; regression retains the connection and asserts it is closed. |
| Same-record heading omitted from search | Two sibling headings start on record 1, neither title appears in body; first title returned no hits. | Index all titles introduced on a record, while preserving the source outline and existing active-path semantics. |
| Discovery overwrote prior candidate results | Existing book-2 candidate disappears after a limited book-1 run. | Merge/deduplicate by book/kind/URL; preserve discoveries outside the current run; atomic CSV replacement. |
| Interrupted fetch report stale/missing | Simulate Ctrl+C after recording a pending download; JSON report was absent. | Refresh report in finally; close the database even if report writing fails. Forced kills/power loss still require consulting SQLite. |
| Candidate batches not prevalidated | A valid first row was attempted before an invalid/unknown book row was rejected (unknown IDs were not rejected at all). | Validate required columns, catalog IDs, kinds, and basic URL format for the entire CSV before downloads. |
| Stale collection asset entries | Copy, remove an asset record from the source manifest, copy again; destination still advertised the old successful asset. | Synchronize tracked manifest paths for originals and candidates, preserving physical files as untracked rather than deleting them. |
| Unsupported link could abort page discovery | HTTP PDF link before a valid HTTPS link could prevent collecting the latter. | Skip unsupported links individually; keep processing supported HTTPS links. |

Additional checks now cover interrupted discovery saving previously completed work,
repeat-run candidate deduplication, preserving old CSV contents on replacement
failure, and requiring an ordinary index update when indexing rules change.

Test stdout is buffered on success so simulated server errors do not look like live
failures. This does not suppress test failures, tracebacks, or their captured output.

## Evidence

- Before the main audit fixes, new regressions produced four assertion failures and
  one missing-report error, confirming the heading, discovery preservation, interruption,
  CSV validation and collection-bookkeeping defects.
- After all fixes: 42 tests passed.
- Full suite run with all 411 SQLite connections retained: zero left open. This prevents
  garbage collection from concealing connection leaks on Linux.
- The managed index was updated and JSON search exercised again against the real
  downloaded book-4 sample after the heading fix.
- Existing tests cover original preservation, failed rebuild preserving the active
  index, normal-build interruption recovery, source checksum mismatch, stale inventory,
  phrase matching, optional expansions, category filters, source citations and JSON.

## Upgrade and boundaries

Extract the complete replacement kit into C:\ and replace matching C:\TurathKit files
with old commands stopped. Archive files are not included or modified by extraction.
Run `py -3 turath.py test`, then `py -3 turath.py index` when ready. There is no archive
re-download, manifest migration, or database-schema change. A normal index run updates
changed heading rules; --rebuild is not required. No replacement download was issued
between the initial cleanup fix and this complete audited patch.

This audit does not establish bug-free software. The final patch ran on Linux; the
user's Windows log established the original failure and several successful Windows
checks, but patched Windows execution still needs the local test run. Full-library
performance/disk requirements, all remote server behaviors, PDF edition/page alignment,
and expert Arabic relevance were not validated. Stage 2 remains a limited direct-link
checker. Arabic expansion remains heuristic, with exact search available. The toolkit
is intended for a trusted single-user local archive, not a hardened multi-user service
or an arbitrary-URL security sandbox.
