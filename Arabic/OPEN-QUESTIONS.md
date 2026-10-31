# Open questions from the Phase 1 review

Decisions the Phase 1 authors and reviewers could not take alone. Each item names
a recommendation; answering one usually means a one-line change in `DECISIONS.md`
plus a small content edit. Resolved items move into `DECISIONS.md` and are deleted
here.

## Conventions to pin in DECISIONS.md

1. **Alfiyya bayt numbering.** All `alfiyya: [...]` fields and Notes follow Turath
   book 356 (al-Qāsim edition), which the citations hash against. It differs from
   the common Ibn ʿAqīl print by a few bayts (ḥurūf al-jarr is 364–365 here, 367
   there). Recommendation: adopt 356 as the project bayt map; add to §10.
2. **Vocalisation of the article and the waṣl alif.** Files write the article bare
   (no sukūn on the lām, no shadda on sun letters), the waṣl alif with its vowel in
   constructed text and labels (اِسْمٌ), bare inside Qurʾānic quotations and
   mid-sentence, and cited terms in pausal form (فَاعِل). The lint accepts all of
   this today. Recommendation: keep, and write it into §7.
3. **Iʿrāb of a noun after a redundant preposition** (كَفَى بِاللَّهِ, مَا جَاءَنِي
   مِنْ رَجُلٍ). The particle files use `sign_type: تَقْدِيرِيّ` with the formula
   "ḍamma implied, blocked by the kasra of the redundant preposition". The common
   teaching phrasing is `مَحَلِّيّ` (فَاعِلٌ مَرْفُوعٌ مَحَلًّا). Recommendation: مَحَلِّيّ
   corpus-wide; two entries to change.
4. **Verbs in `irab[]`.** Entries analyse the verb itself with role فِعْلٌ مُضَارِع
   and its mood in `case_or_mood`. Recommendation: allow it (the schema already
   models mood); say so in §4.
5. **Two Arabic labels, one English gloss.** السَّبَبِيَّة (for بِ) and التَّعْلِيل
   (for مِنْ) both gloss as "cause". Recommendation: keep both Arabic labels, since
   they are the terms the sources use, with the shared gloss.
6. **Anonymous shawāhid.** The Ḥamāsa line in harf-bi carries
   `p=anonymous Hamasa poet`. Pick a fixed string for unattributed verse.
7. **Pedagogical remarks in example glosses.** English glosses sometimes end with a
   short remark in parentheses. Either accept, or move remarks to an `Example.note`
   field and have the renderer show it muted.

## Content decisions

8. **darabana-darabna `term_en`** was fixed by the brief as "darabanā versus
   darabnā" (no ḍ). Recommendation: "ḍarabanā versus ḍarabnā" (ALA-LC); the id is
   unchanged.
9. **masdar.md** has three khilāf positions (Basrans, Kufans, Ibn Ṭalḥa) and an
   extra `related: ism-jamid` beyond the Phase 1 graph. Recommendation: keep both.
10. **Levels.** masdar sits at level 3 (khilāf-heavy) and mabniyyat at level 1
    despite eight rules including the four resemblances and Ḥijāzī حَذَامِ.
    Recommendation: leave until the chapter map exists, then revisit.
11. **Jazm signs.** The Ājurrūmiyya counts two (sukūn, deletion); modern teaching
    splits deletion into two, making three. alamat-al-irab states two and notes the
    split. Confirm.
12. **alamat-al-irab provenance line** (from the brief) differs from the generic
    wording in DECISIONS §10, which mentions learnarabiconline lessons 7–8. Align
    one to the other.
13. **Sources.** In the Ibn ʿAqīl edition, the تكملة and the footnotes belong to
    the editor (Muḥyī al-Dīn ʿAbd al-Ḥamīd) and are cited as paraphrase; add a
    `note_en` to the ibn-aqil entry. Shadhā al-ʿArf (11243) could move from
    paraphrase to `short` excerpts if the edition is confirmed public domain.
14. **Qurʾānic quotations** (about 100 references) were typed from memory in simple
    orthography and checked word by word by the reviewers, but Tanzil matching only
    lands in Phase 4. Re-read 2:19 and 2:69 first; 76:4 سَلَاسِلًا in
    mamnu-min-al-sarf Notes is a qirāʾa, deliberately kept out of Examples.

## Build and design

15. **Fonts.** Still awaiting the go-ahead to download Noto Naskh Arabic (and Amiri
    for āyāt) for subsetting; the site uses the system Naskh stack meanwhile.
16. **Byte budgets are tight.** harf-min renders at 40,376 of 40,960 B and the CSS
    at 15,169 of 15,360 B. Before Phase 3 decide: per-meaning sub-pages for
    particles, or raise the page budget in §12.
17. **Not implemented (known gaps, not bugs):** the "Beginner hides khilāf"
    preference; fuzzy matching for Latin search queries (prefix matching only);
    per-column minimum widths for data tables at phone width.
