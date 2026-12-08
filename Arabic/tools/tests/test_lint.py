from pathlib import Path

import pytest

from conftest import SITE

import arabic_lint as lint
import content
import schema

MD = Path("sample.md")
YAML = Path("sample.yaml")


def codes(problems):
    return [(p.code, p.level) for p in problems]


# --------------------------------------------------------------------------- #
# raw text rules
# --------------------------------------------------------------------------- #


def test_bom_crlf_zero_width_nfc_persian_are_errors():
    text = "\ufeff---\r\nid: x\r\n---\r\n## Notes\r\nكتا\u200bب ا\u0654حمد کتاب یوم\r\n"
    found = codes(lint.lint_text(text, MD))
    for code in ("text.bom", "text.crlf", "text.zero_width", "text.nfc", "text.persian"):
        assert (code, "error") in found


def test_sukun_on_long_vowel_warns_but_diphthongs_pass():
    assert codes(lint.lint_text("مَجْرُوْرٌ مَكْتُوْبٌ فِيْ", MD)) == [("ar.sukun_long", "warning")]
    assert lint.lint_text("يَوْمٌ وَبَيْتٌ وَأَوْ", MD) == []


def test_sukun_is_left_alone_in_quran_and_poetry_bullets():
    quran = "## Examples\n- قَالُوْا — they said {q=2:11}\n- قَالُوْا — they said {p=x|1}\n- قَالُوْا — they said {c}\n"
    problems = lint.lint_text(quran, MD)
    assert [p.line for p in problems if p.code == "ar.sukun_long"] == [4]


def test_sukun_and_quran_glyphs_are_left_alone_in_front_matter_quotations():
    fm = (
        "---\nid: x\nmeanings:\n  - examples:\n"
        '      - {ar: "قَالُوْا", en: "They said", ref: "q=2:11"}\n'
        '      - {ar: "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ", en: "In the name of God", ref: "q=1:1"}\n'
        "      - ar: قَالُوْا\n        en: They said\n        ref: p=x|1\n"
        '      - {ar: "قَالُوْا", en: "They said", ref: "c"}\n'
        '      - {ar: "ٱلرَّحْمَٰنِ", en: "The Merciful", ref: "p=x|1"}\n'
        "---\n## Examples\n- قَالُوْا — they said {c}\n"
    )
    problems = lint.lint_text(fm, MD)
    assert [p.line for p in problems if p.code == "ar.sukun_long"] == [10, 14]
    assert [p.line for p in problems if p.code == "ar.quran_glyph"] == [11]
    fixed, applied = lint.fix_text(fm, MD)
    assert applied == ["sukun_long"]
    assert fixed.count("قَالُوْا") == 2 and fixed.count("قَالُوا") == 2
    assert "ٱلرَّحْمَٰنِ" in fixed


def test_front_matter_quotation_exemption_survives_bad_yaml():
    bad = "---\nmeanings: [\n---\nمَجْرُوْر\n"
    assert [p.code for p in lint.lint_text(bad, MD) if p.code == "ar.sukun_long"] == ["ar.sukun_long"]


def test_yaml_data_file_quotations_are_exempt_too():
    text = 'rows:\n  - {ar: "قَالُوْا", en: x, ref: "q=2:11"}\n  - {ar: "قَالُوْا", en: x, ref: c}\n'
    assert [p.line for p in lint.lint_text(text, YAML) if p.code == "ar.sukun_long"] == [3]


def test_latin_punctuation_in_arabic_run():
    assert codes(lint.lint_text("الفَتَى, العَصَا", MD)) == [("ar.punct", "warning")]
    assert codes(lint.lint_text("مَا هَذَا?", MD)) == [("ar.punct", "warning")]
    assert lint.lint_text("الفَتَى, and the rest", MD) == []
    assert lint.lint_text("ضَمَّة for رَفْع, فَتْحَة for نَصْب", MD) == []
    assert lint.lint_text("What is مَصْدَر?", MD) == []
    assert codes(lint.lint_text("term_ar: الفَتَى, العَصَا", Path("x.yaml"))) == [("ar.punct", "warning")]
    assert codes(lint.lint_text("---\nterm_ar: الفَتَى, العَصَا\n---\n", MD)) == [("ar.punct", "warning")]
    assert codes(lint.lint_text("  - sentence: مَا هَذَا?", Path("x.yaml"))) == [("ar.punct", "warning")]
    assert lint.lint_text("1. اِسْم", MD) == []


def test_punctuation_checks_only_the_arabic_side_of_an_example():
    problems = lint.lint_text("## Examples\n- قَالَ, وَقَالَ — he said, and said {c}\n- قَالَ وَقَالَ — he said, and said? {c}\n", MD)
    assert [p.line for p in problems] == [2]


def test_yaml_flow_commas_are_syntax_not_punctuation():
    text = "---\nconditions: [شَرْطٌ أَوَّل, شَرْطٌ ثَانٍ]\nnote: الفَتَى, العَصَا\n---\n"
    problems = lint.lint_text(text, MD)
    assert [p.line for p in problems] == [3]


def test_glued_haraka_warns():
    assert codes(lint.lint_text("الفَتَى (\u0650the boy) وَفَي(", MD)) == [("ar.glued", "warning")]


def test_quran_glyphs_warn_outside_quran_examples():
    assert codes(lint.lint_text("ٱلرَّحْمَٰنِ", MD)) == [("ar.quran_glyph", "warning")]
    assert lint.lint_text("## Examples\n- بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ — In the name {q=1:1}\n", MD) == []


def test_hamza_on_wasl_words_warns():
    assert codes(lint.lint_text("إِسْمٌ وَإِبْنٌ وَالإِسْمُ", MD)) == [("ar.wasl", "warning")]
    assert lint.lint_text("اِسْمٌ وَابْنٌ وَإِعْرَابٌ وَأَحْمَدُ", MD) == []


def test_min_before_article_warns():
    assert codes(lint.lint_text("مِنْ الصَّرْفِ", MD)) == [("ar.min_al", "warning")]
    assert lint.lint_text("مِنَ الصَّرْفِ وَمِنْ كِتَابٍ", MD) == []


def test_ahk_digraphs_warn():
    assert codes(lint.lint_text("translit: al-ḵabar", MD)) == [("translit.digraph", "warning")]


def test_placeholders_are_errors_except_in_todo_and_notes():
    assert codes(lint.lint_text("## Notes\nTODO later ??? Text\n-\n", MD)) == [("text.placeholder", "error"), ("text.placeholder", "error")]
    assert lint.lint_text("---\ntodo: [TODO later]\nnote_en: has 35 TODO placeholders of its own\n---\n", MD) == []
    nested = "sources:\n  hidayat:\n    title_en: Outline\n    note_en: about 35 TODO placeholders of its own\n  other:\n    title_en: TODO fill in\n"
    assert [p.line for p in lint.lint_text(nested, Path("sources.yaml"))] == [6]


def test_draw_io_text_placeholder_only_when_it_is_the_whole_value():
    assert lint.lint_text("## Notes\nText of the Mughni says the ba has fourteen senses.\n", MD) == []
    assert codes(lint.lint_text("## Notes\nText\n", MD)) == [("text.placeholder", "error")]
    assert codes(lint.lint_text("## Rules\n- Text\n", MD)) == [("text.placeholder", "error")]
    assert codes(lint.lint_text('---\nsummary_en: "Text"\n---\n', MD)) == [("text.placeholder", "error")]


def test_raw_html_in_a_body_is_an_error():
    assert codes(lint.lint_text("## Notes\nsee <b>this</b> once\n", MD)) == [("body.html", "error")]
    assert lint.lint_text("## Notes\na < b and 3 <4\n", MD) == []
    assert lint.lint_text("---\nnote: <b>front matter is not a body</b>\n---\n", MD) == []


# --------------------------------------------------------------------------- #
# fixes
# --------------------------------------------------------------------------- #


def test_fix_text_applies_every_mechanical_fix():
    text = (
        "\ufeff---\r\nid: x\r\ntranslit: al-ḵabar wa-al-ṯā\r\nconditions: [شَرْطٌ أَوَّل, شَرْطٌ ثَانٍ]\r\n---\r\n"
        "## Notes\r\nمَجْرُوْر, کتاب یوم مَا هَذَا?\r\nglued (\u0650x) here\r\n- قَالُوْا — they said {q=2:11}"
    )
    fixed, applied = lint.fix_text(text, MD)
    assert set(applied) == {"bom", "crlf", "persian", "digraph", "sukun_long", "punct", "glued", "eol"}
    assert "\r" not in fixed and not fixed.startswith("\ufeff") and fixed.endswith("\n")
    assert "al-khabar wa-al-thā" in fixed
    assert "[شَرْطٌ أَوَّل, شَرْطٌ ثَانٍ]" in fixed
    assert "مَجْرُور، كتاب يوم مَا هَذَا؟" in fixed
    assert "glued (x) here" in fixed
    assert "قَالُوْا" in fixed
    assert lint.lint_text(fixed, MD) == []


def test_fix_text_is_idempotent_and_no_op_on_clean_text():
    clean = "---\nid: x\n---\n## Notes\nنَصٌّ سَلِيمٌ.\n"
    assert lint.fix_text(clean, MD) == (clean, [])


# --------------------------------------------------------------------------- #
# value-level rules
# --------------------------------------------------------------------------- #


@pytest.mark.parametrize(
    "text,low",
    [
        ("الاِسْمُ المَقْصُور", False),
        ("النَّحْو", False),
        ("بِ", False),
        ("مِنْ", False),
        ("حُرُوفُ الجَرّ", False),
        ("ضَرَبَنَا / ضَرَبْنَا", False),
        ("الاسم المقصور", True),
        ("الاسمُ المقصور", True),
        ("كتاب", True),
    ],
)
def test_vocalisation_density(text, low):
    density = lint.vocalisation_density(text)
    assert density is not None
    assert (density < lint.DENSITY_THRESHOLD) is low


def test_density_is_none_without_letters():
    assert lint.vocalisation_density("1 / 2") is None


def test_forbidden_patterns_skip_qualified_and_self_used_variants():
    glossary = schema.Glossary(
        terms=[
            schema.GlossaryEntry(ar="اِسْم", en="noun", forbidden_en=["nominal", "letter (when meaning the part of speech)"]),
            schema.GlossaryEntry(ar="لَفْظِيّ", en="explicit (sign)", forbidden_en=["verbal"]),
            schema.GlossaryEntry(ar="مَصْدَر", en="verbal noun"),
            schema.GlossaryEntry(ar="مَبْنِيّ", en="indeclinable", forbidden_en=["fixed"]),
            schema.GlossaryEntry(ar="المَقْصُور", en="shortened noun", note_en="ends in a fixed alif"),
        ]
    )
    hits = lint.forbidden_hits("A Nominal word, a verbal noun, a letter and a fixed alif", glossary)
    assert [(h[0].lower(), h[1]) for h in hits] == [("nominal", "noun")]
    assert lint.forbidden_hits("non-nominal", glossary) == []


@pytest.fixture(scope="module")
def site() -> content.Site:
    return content.load_site(SITE)


def test_valid_fixture_concepts_are_lint_clean(site):
    for doc in site.concepts.values():
        assert lint.lint_concept(doc, site) == [], doc.id
        assert lint.lint_text(doc.path.read_text(encoding="utf-8"), doc.path) == [], doc.id


def _doc(tmp_path: Path, site: content.Site, text: str) -> content.ConceptDoc:
    path = tmp_path / "content" / "nahw" / "x.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")
    doc, problems = content.load_concept(path, tmp_path)
    assert doc is not None, problems
    return doc


def test_concept_rules(tmp_path, site):
    text = (
        "---\nid: x\nterm_ar: الاسم\nterm_en: Nominal thing\nalt_en: [Name-word]\nkind: concept\nparents: [kalima]\nstatus: reviewed\n"
        "sources: [{ref: test-matn}]\nmnemonics: [{text_en: 'remember الاسم', explains: 'x'}]\nsummary_en: '-'\n---\n"
        "## Definition\nالاسم كلمة\nA noun that is fixed and nominal.\n\n## Examples\n- كِتَابٌ — a book\n"
    )
    problems = lint.lint_concept(_doc(tmp_path, site, text), site)
    found = codes(problems)
    assert found.count(("gloss.forbidden", "error")) == 3
    assert ("gloss.term", "error") in found
    assert ("ar.density", "warning") in found
    assert ("en.arabic", "error") in found
    assert ("text.placeholder", "error") in found
    assert ("example.ref", "error") in found
    assert ("status.examples", "warning") in found


def test_forbidden_variants_are_checked_in_structured_blocks_and_bodies(tmp_path, site):
    text = (
        "---\nid: x\nterm_ar: الاِسْم\nterm_en: Noun\nkind: particle\nparents: [kalima]\nstatus: stub\n"
        "meanings:\n  - {n: 1, label_ar: السَّبَب, label_en: The nominal sense, conditions: [a nominal ending]}\n"
        "irab:\n  - {sentence: جَاءَ زَيْدٌ, word: زَيْدٌ, role: فَاعِل, case_or_mood: رَفْع, sign: الضَّمَّة, sign_type: لَفْظِيّ, reason_en: A nominal word.}\n"
        "mnemonics: [{text_en: nominal, explains: x}]\n"
        "---\n## Rules\n1. A nominal ending.\n\n## Notes\nStill nominal.\n"
    )
    problems = [p for p in lint.lint_concept(_doc(tmp_path, site, text), site) if p.code == "gloss.forbidden"]
    errors = sorted(p.message.split(":")[0] for p in problems if p.level == "error")
    warns = [p.message.split(":")[0] for p in problems if p.level == "warning"]
    assert errors == ["conditions", "label_en", "reason_en", "text_en"]
    assert warns == ["body.Rules", "body.Notes"]


def test_glossary_term_check_uses_concept_link_and_allows_plural(tmp_path, site):
    text = "---\nid: ism\nterm_ar: الاِسْم\nterm_en: Nouns\nkind: concept\nparents: [kalima]\n---\n## Definition\n"
    assert ("gloss.term", "error") not in codes(lint.lint_concept(_doc(tmp_path, site, text), site))
    text = text.replace("term_en: Nouns", "term_en: Substantive")
    problems = [p for p in lint.lint_concept(_doc(tmp_path, site, text), site) if p.code == "gloss.term"]
    assert len(problems) == 1 and "'noun'" in problems[0].message and "'Substantive'" in problems[0].message


def test_data_file_lint_checks_scripts_and_rtl_cells():
    data = {
        "title_ar": "عنوان with latin",
        "title_en": "Title مع عربي",
        "note_en": "notes may hold عربي",
        "columns": [{"key": "a", "rtl": True}, {"key": "b", "rtl": False}],
        "rows": [{"a": "latin here", "b": "عربي"}, {"a": "-"}],
    }
    found = codes(lint.lint_data_file(YAML, data))
    assert found.count(("ar.latin", "error")) == 2
    assert found.count(("en.arabic", "error")) == 1
    assert ("data.rtl", "warning") in found
    assert ("text.placeholder", "error") in found
