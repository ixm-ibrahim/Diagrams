# Replaces earlier kits

Install this as a CLEAN C:\TurathKit folder. Keep your old folder as a temporary
backup, not merged into this one. Your C:\TurathLibrary archive stays where it is.
No archive schema migration or re-download is required. Do not run commands from
both the old and new kit against the same archive.

| Previous command/script | New command (from C:\TurathKit) |
|---|---|
| turath.py ... verify | py -3 turath.py verify (now shows progress) |
| turath.py ... retry-failed | py -3 turath.py retry-failed |
| turath.py ... index + arabic_search.py ... prepare | py -3 turath.py index |
| turath.py ... search QUERY | py -3 turath.py search QUERY (exact forms by default) |
| arabic_search.py ... search QUERY | py -3 turath.py search QUERY --mode prefix |
| category_copy.py ... list | py -3 turath.py categories |
| category_copy.py ... copy ... | py -3 turath.py copy ... (auto-indexes the copy) |
| category_size.py ... | py -3 turath.py size --category 5 35 31 |
| stage2.py ... discover | py -3 turath.py stage2 discover |
| stage2.py ... fetch --csv PATH | py -3 turath.py stage2 fetch --csv PATH |
| stage2.py ... fetch --csv PATH --failed-only | py -3 turath.py stage2 fetch --csv PATH --failed-only |

All defaults use C:\TurathLibrary. `--root OTHER_PATH` remains available BEFORE the
subcommand, e.g. `py -3 turath.py --root C:\TurathCollections\Tajweed index`.

The older Arabic add-on defaulted to prefix expansion; this kit defaults to precise
word forms. Choose --mode prefix explicitly when desired. --phrase is now supported.
The default related file is config\related_terms.json; --related enables it.
Use --related-file PATH to select another file (that option also enables it).

The new index is indexes\search-v2.sqlite. Old search.sqlite and
arabic-vocabulary.sqlite, if present, are ignored and not removed. This is deliberate:
no data is discarded during the transition. You have not indexed yet, so build the
new one once with `index`. Old custom collections remain usable: point --root at them
and run index, or recreate/update them using the new copy command.

The one-command lock coordinates NEW kit processes only. Close older processes and
database editors first. If a lock error persists with no active kit process, investigate
other programs; do not delete manifests, SQLite journals, or lock files as a workaround.

Version 2.1 adds managed search and structured retrieval. It does not turn the limited
Stage 2 downloader into an exhaustive Shamela comparison, and it does not install a
UI, semantic model, or AI agent. Those limitations are explicit in the relevant docs.
