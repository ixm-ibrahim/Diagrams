import pytest

from conftest import SITE, SITE_BROKEN

import content
import schema


# --------------------------------------------------------------------------- #
# parse_front_matter
# --------------------------------------------------------------------------- #


def test_parse_front_matter_splits_yaml_and_body():
    fm, body = content.parse_front_matter("---\nid: x\nterm_en: X\n---\n## Definition\nbody\n")
    assert fm == {"id": "x", "term_en": "X"}
    assert body == "## Definition\nbody\n"


def test_parse_front_matter_tolerates_bom_and_empty_block():
    fm, body = content.parse_front_matter("\ufeff---\n---\nrest")
    assert fm == {} and body == "rest"


@pytest.mark.parametrize("text", ["no front matter", "---\nid: x\n", "---\n- a\n- b\n---\n", "---\nkey: [unclosed\n---\n"])
def test_parse_front_matter_rejects_bad_input(text):
    with pytest.raises(content.ContentError):
        content.parse_front_matter(text)


def test_front_matter_fence_must_start_at_column_zero():
    fm, body = content.parse_front_matter("---\ntodo:\n  - |\n    ---\n    x\n---\n## Notes\nn\n")
    assert fm == {"todo": ["---\nx"]} and body == "## Notes\nn\n"


# --------------------------------------------------------------------------- #
# parse_sections
# --------------------------------------------------------------------------- #


def test_sections_canonicalise_aliases_and_keep_order():
    body = "## Definition\nد\nd\n\n## I'rab\nx\n\n## khilaf\ny\n\n## see also\nz\n"
    sections, problems = content.parse_sections(body)
    assert problems == []
    assert list(sections) == ["Definition", "Iʿrāb", "Khilāf", "See also"]
    assert sections["Iʿrāb"] == "x"


def test_sections_flag_unknown_duplicate_and_out_of_order():
    body = "## Examples\n- a — b {c}\n## Definition\nd\n## Weird\nw\n## Definition\nagain\n# Title\n"
    _, problems = content.parse_sections(body)
    messages = [p.message for p in problems]
    assert any("out of order" in m for m in messages)
    assert any("unknown heading '## Weird'" in m for m in messages)
    assert any("duplicate heading" in m for m in messages)
    assert any("H1" in m for m in messages)
    assert all(p.code == "body.heading" for p in problems)


def test_sections_ignore_headings_inside_code_fences():
    body = "## Notes\n```\n## not a heading\n```\n"
    sections, problems = content.parse_sections(body)
    assert problems == [] and list(sections) == ["Notes"]


def test_sections_warn_on_preamble():
    _, problems = content.parse_sections("stray text\n## Notes\nn\n")
    assert [p.code for p in problems] == ["body.text"] and problems[0].level == "warning"


# --------------------------------------------------------------------------- #
# parse_examples
# --------------------------------------------------------------------------- #


def test_examples_parse_refs_and_notes():
    md = "- كِتَابٌ — a book {c}\n- جَاءَ زَيْدٌ — Zayd came\n  - note on the second\n- قُلْ هُوَ اللَّهُ أَحَدٌ — Say: He is God, One {q=112:1}\n"
    examples, problems = content.parse_examples(md)
    assert problems == []
    assert [e.ref for e in examples] == ["c", None, "q=112:1"]
    assert examples[1].note == "note on the second"
    assert examples[0].ar == "كِتَابٌ" and examples[0].en == "a book"


def test_examples_hyphen_fallback_warns_and_missing_separator_errors():
    examples, problems = content.parse_examples("- كِتَابٌ - a book {c}\n- كِتَابٌ a book\n")
    assert len(examples) == 1
    assert [(p.level, p.code) for p in problems] == [("warning", "body.examples"), ("error", "body.examples")]
    assert problems[1].line == 2


def test_examples_validate_ref_and_scripts():
    _, problems = content.parse_examples("- كِتَابٌ — a book {q=2}\n- kitab — a book {c}\n- كِتَابٌ — كتاب {c}\n")
    assert len(problems) == 3 and all(p.level == "error" for p in problems)
    assert "q=" in problems[0].message
    assert "Arabic" in problems[1].message
    assert "Arabic" in problems[2].message


def test_example_splits_at_the_script_boundary_not_the_first_dash():
    examples, problems = content.parse_examples("- قَالَ — ثُمَّ ذَهَبَ — he said, then he went {c}\n- كِتَابٌ — a book — really {c}\n")
    assert problems == []
    assert examples[0].ar == "قَالَ — ثُمَّ ذَهَبَ" and examples[0].en == "he said, then he went"
    assert examples[1].ar == "كِتَابٌ" and examples[1].en == "a book — really"


def test_ref_token_before_trailing_text_is_moved_out_with_a_warning():
    examples, problems = content.parse_examples("- كِتَابٌ — a book {c} trailing\n")
    assert examples[0].ref == "c" and examples[0].en == "a book trailing"
    assert [(p.level, p.code, p.line) for p in problems] == [("warning", "body.examples", 1)]


def test_example_problem_lines_survive_blank_lines_after_the_heading(tmp_path):
    path = tmp_path / "content" / "nahw" / "x.md"
    path.parent.mkdir(parents=True)
    text = "---\nid: x\nterm_ar: سِين\nterm_en: X\nkind: concept\nparents: [k]\nstatus: draft\n---\n## Examples\n\n\n- كِتَابٌ a book\n"
    path.write_text(text, encoding="utf-8", newline="\n")
    _, problems = content.load_concept(path, tmp_path)
    bad = next(p for p in problems if p.code == "body.examples" and p.level == "error")
    assert bad.line == text.split("\n").index("- كِتَابٌ a book") + 1


# --------------------------------------------------------------------------- #
# load_site on the valid fixture
# --------------------------------------------------------------------------- #


@pytest.fixture(scope="module")
def site() -> content.Site:
    return content.load_site(SITE)


def test_valid_site_has_no_problems(site):
    assert site.errors() == []
    assert site.warnings() == []


def test_valid_site_contents(site):
    assert site.domains == ["nahw"]
    assert sorted(site.concepts) == ["ism", "kalima", "nahw"]
    assert list(site.tables) == ["signs"] and list(site.lists) == ["particles"] and list(site.paths) == ["start"]
    assert "test-matn" in site.sources.sources
    assert site.children == {"nahw": ["kalima"], "kalima": ["ism"], "ism": []}


def test_quarantine_folder_is_ignored(site):
    assert all("_quarantine" not in str(d.path) for d in site.concepts.values())


def test_concept_doc_fields(site):
    ism = site.concepts["ism"]
    assert ism.domain == "nahw"
    assert list(ism.sections) == ["Definition", "Rules", "Examples", "Notes", "See also"]
    assert ism.definition_ar.startswith("الاِسْمُ")
    assert ism.definition_en.startswith("A noun is a word")
    assert [e.ref for e in ism.examples] == ["c", "c", "q=2:31"]
    assert ism.translit == "al-ism"
    assert ism.model.irab[0].word == "زَيْدٌ"
    assert ism.front_matter["status"] == "reviewed"
    assert ism.section_lines["Examples"] > ism.body_line


def test_graph_queries(site):
    assert site.spine("ism") == ["nahw", "kalima", "ism"]
    assert site.domain_of("ism") == "nahw"
    assert site.chapter_of("ism") == "kalima"
    assert site.chapter_of("nahw") is None
    assert site.depth("nahw") == 0 and site.depth("ism") == 2
    assert site.siblings("ism") == []
    assert site.neighbourhood("kalima") == {"parents": ["nahw"], "children": ["ism"], "siblings": [], "related": []}


def test_glossary_lookup_ignores_diacritics_and_article(site):
    assert site.glossary_for("اسم").en == "noun"
    assert site.glossary_for("الاِسْم").en == "noun"
    assert site.glossary_for("الاسم المقصور").en == "shortened noun"
    assert site.glossary_for("لا شيء") is None
    assert [e.en for e in site.glossary_entries_for(site.concepts["ism"])] == ["noun"]


def test_strict_mode_passes_on_valid_site():
    content.load_site(SITE, strict=True)


def test_siblings_follow_the_spine_only(site_copy):
    # An "also under" child appears in the parent's children list but has its spine elsewhere.
    (site_copy / "content" / "nahw" / "kalima" / "also.md").write_text(
        "---\nid: also\nterm_ar: أَيْضًا\nterm_en: Also\nkind: concept\nparents: [nahw, kalima]\nstatus: stub\n---\n## Definition\n",
        encoding="utf-8", newline="\n",
    )
    s = content.load_site(site_copy)
    assert s.children["kalima"] == ["ism", "also"] and s.children["nahw"] == ["kalima", "also"]
    assert s.siblings("ism") == [] and s.siblings("also") == ["kalima"]
    assert s.neighbourhood("ism")["siblings"] == []


def test_definition_english_line_is_captured_even_when_it_embeds_arabic():
    ar, en = content._parse_definition("الاِسْمُ كَلِمَةٌ.\nA noun, such as كِتَاب, names a thing.\nMore prose.")
    assert ar == "الاِسْمُ كَلِمَةٌ."
    assert en == "A noun, such as كِتَاب, names a thing."
    assert content._parse_definition("Only English here.") == (None, "Only English here.")
    assert content._parse_definition("") == (None, None)


# --------------------------------------------------------------------------- #
# load_site on the broken fixture
# --------------------------------------------------------------------------- #


@pytest.fixture(scope="module")
def broken() -> content.Site:
    return content.load_site(SITE_BROKEN)


def test_broken_site_reports_each_structural_defect(broken):
    codes = {(p.code, p.level) for p in broken.problems}
    assert ("schema", "error") in codes
    assert ("graph.cycle", "error") in codes
    assert ("graph.parent", "error") in codes
    assert ("graph.children_order", "error") in codes
    assert ("graph.children_order", "warning") in codes
    assert ("body.heading", "error") in codes
    assert ("body.examples", "error") in codes
    assert ("data.path", "error") in codes
    assert ("graph.alias", "error") in codes
    assert "bad-schema" not in broken.concepts


def test_alias_clashes_are_reported_once_each(broken):
    messages = [p.message for p in broken.problems if p.code == "graph.alias"]
    assert len(messages) == 2
    assert any("'ism' is also a live concept id" in m for m in messages)
    assert any("'old-loop' is already claimed by 'loop-a'" in m for m in messages)


def test_broken_site_messages_are_one_line_and_located(broken):
    for p in broken.problems:
        assert "\n" not in p.message
    cycle = next(p for p in broken.problems if p.code == "graph.cycle")
    assert "loop-a → loop-b → loop-a" in cycle.message
    schema_error = next(p for p in broken.problems if p.code == "schema")
    assert "foo" in schema_error.message and schema_error.path.name == "bad-schema.md"
    heading = next(p for p in broken.problems if p.code == "body.heading" and "out of order" in p.message)
    assert heading.path.name == "kalima.md" and heading.line == 20


def test_children_order_falls_back_to_term_order(broken):
    assert broken.children["nahw"] == ["kalima"]
    assert broken.children["kalima"] == ["loop-a", "ism"]


def test_strict_mode_raises_on_errors():
    with pytest.raises(content.ContentError) as info:
        content.load_site(SITE_BROKEN, strict=True)
    assert info.value.problems and all(p.level == "error" for p in info.value.problems)


def test_schema_vocabularies_are_the_ones_the_loader_uses():
    assert content.canonical_heading("I'rab") == "Iʿrāb"
    assert content.canonical_heading("SEE ALSO") == "See also"
    assert content.canonical_heading("Bogus") is None
    assert schema.BODY_SECTIONS[0] == "Definition"
