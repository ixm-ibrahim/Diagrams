# Collections and size reports

You can filter the whole-library search with `--category 5 35 31`. A physical copy is
only needed for portability, backup, moving selected files, or an independent subset.

## Combined or separate copies

```powershell
py -3 turath.py copy --category 5 35 31 --dest C:\TurathCollections\TajweedBalaghahNahwSarf
```

OR:

```powershell
py -3 turath.py copy --category 5 --dest C:\TurathCollections\Tajweed
py -3 turath.py copy --category 35 --dest C:\TurathCollections\Balaghah
py -3 turath.py copy --category 31 --dest C:\TurathCollections\NahwSarf
```

Each copy automatically builds/updates its own managed index, unless --no-index is
specified. A copied collection is not a link back to the original index. Originals
stay intact. Allow disk space for the copied files AND its index. Destination must
be outside the source archive and empty or an existing matching collection.

Stage 1 text, metadata, PDFs and EPUBs marked OK in the manifest are hash-checked
before/after copying. Invalid originals are not copied as successful assets. A
filtered catalog, author records and status manifest are included. Selected catalog
entries can exist even when their books were never downloaded: inspect
reports\copy-report.csv. Untracked files from the main book folders are not copied.

Optional per-book Stage 2 evidence/candidates are copied under stage2, excluding
partial/temp files. If a candidate manifest exists, a filtered copy is retained and
successful candidate copies are hash-checked. They stay unverified editions and are
not added to text search. The main report's “No external gap filling” statement
applies to the Turath inventory, not to the separate candidate folder.

Rerun the same command to add new downloads. Unchanged files are reused. The copy
command removes stale manifest entries but keeps physical destination files; for a
changed catalog/selection, use a fresh destination. Keep a copied collection as an
export: update it by recopying from the main archive rather than independently
changing its manifest with download commands.

## Sizes

```powershell
py -3 turath.py size --category 5 35 31
```

This is a read-only measurement of existing per-book files, not a forecast of missing
downloads or Windows allocated disk space. Decimal GB and combined binary GiB are
reported; partial files are counted separately. Stage 2 sizes are separate. Shared
catalogs, manifests, reports and indexes are excluded. Untracked complete-name files
are included in size totals, so a copied collection may be smaller than that total.
Matching the catalog text count does not establish PDF/EPUB completeness.
