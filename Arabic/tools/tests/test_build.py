"""Build the fixture site into a temp folder and check the generator's contracts."""

import json
import re
import subprocess
import sys
from pathlib import Path

import pytest

from conftest import SITE, TOOLS

import build

BUILD = TOOLS / "build.py"


def run_build(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, "-I", "-X", "utf8", str(BUILD), *args],
        capture_output=True, text=True, encoding="utf-8", check=False,
    )


# --------------------------------------------------------------------------- #
# wrap_arabic
# --------------------------------------------------------------------------- #


def test_wrap_arabic_wraps_maximal_runs_and_keeps_existing_spans():
    html = '<p>The word <b>كِتَابٌ، قَلَمٌ</b> and <span lang="ar" dir="rtl">قَلَم</span> here. «جَاءَ» ok</p>'
    out = build.wrap_arabic(html)
    assert out.count('<span lang="ar" dir="rtl">') == 3
    assert '<b><span lang="ar" dir="rtl">كِتَابٌ، قَلَمٌ</span></b>' in out
    assert '<span lang="ar" dir="rtl">«جَاءَ»</span> ok' in out
    assert build.wrap_arabic("plain english") == "plain english"
    assert build.wrap_arabic("") == ""


def test_wrap_arabic_rewrites_bare_concept_hrefs_only():
    html = '<a href="ism">x</a> <a href="https://corpus.quran.com/">y</a> <a href="../up/">z</a>'
    out = build.wrap_arabic(html, link=lambda cid: f"../../n/{cid}/" if cid == "ism" else None)
    assert 'href="../../n/ism/"' in out
    assert 'href="https://corpus.quran.com/"' in out and 'href="../up/"' in out


def test_md_sub_items_become_nested_lists():
    html = build.md_to_html("1. one\n   a. two\n   b. three\n2. four\n")
    assert html.count("<ul>") == 1 and html.count("<li>") == 4


def test_md_sub_items_skip_code_fences_and_abbreviations():
    html = build.md_to_html("```\n   a. keep\n```\n\n   i. e. this\n")
    assert "   a. keep" in html and "<ul>" not in html and "<p>i. e. this</p>" in html


def test_md_raw_html_is_escaped_not_passed_through():
    html = build.md_to_html('Hello <script>alert(1)</script> <b onclick="x()">b</b>\n\n<div onmouseover="y()">block</div>\n')
    assert "<script>" not in html and "<div" not in html and "onclick" in html
    assert "&lt;script&gt;" in html
    assert build.md_to_html("a < b & c\n") == "<p>a &lt; b &amp; c</p>\n"


def test_ref_info_and_minify():
    assert build.ref_info("q=2:255")["href"] == "https://corpus.quran.com/translation.jsp?chapter=2&verse=255"
    assert build.ref_info("c")["kind"] == "c"
    assert build.ref_info("p=poet|shahid 3")["label"] == "poet, shahid 3"
    assert build.minify_css("/* c */ a { color: red; }\n\nb > c { x: 1; y: 2 }") == "a{color:red}b>c{x:1;y:2}"
    assert build.minify_css('a::before { content: " > "; }\n@font-face { src: url("fonts/Noto Naskh.woff2"); }') == 'a::before{content:" > "}@font-face{src:url("fonts/Noto Naskh.woff2")}'


# --------------------------------------------------------------------------- #
# full build of the fixture site
# --------------------------------------------------------------------------- #


@pytest.fixture(scope="module")
def built(tmp_path_factory) -> Path:
    out = tmp_path_factory.mktemp("map")
    proc = run_build("--root", str(SITE), "--out", str(out), "--check")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    return out


def test_output_tree(built: Path):
    for rel in ("index.html", "n/ism/index.html", "n/kalima/index.html", "d/nahw/index.html", "t/signs/index.html",
                "f/index.html", "p/start/index.html", "p/start/1/index.html", "search/index.html", "sources/index.html",
                "glossary/index.html", "outline.html", "_status.html", "review/nahw.html", "manifest.json"):
        assert (built / rel).is_file(), rel
    manifest = json.loads((built / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["files"] == sorted(manifest["files"])
    assert all((built / f).is_file() for f in manifest["files"])
    assert set(manifest["assets"]) == {"site.css", "tree.js", "search.js", "graph.json", "search.json"}
    assert re.fullmatch(r"site\.[0-9a-f]{8}\.css", manifest["assets"]["site.css"])
    # A renamed concept keeps its old URL as a meta-refresh redirect (DECISIONS §4).
    redirect = (built / "n" / "ism-old" / "index.html").read_text(encoding="utf-8")
    assert 'content="0; url=../../n/ism/"' in redirect
    assert not (built / "a").exists()


def test_titles_and_root_links(built: Path):
    assert "<title>Arabic Map</title>" in (built / "index.html").read_text(encoding="utf-8")
    assert ": table · Arabic Map</title>" in (built / "t" / "signs" / "index.html").read_text(encoding="utf-8")
    for rel in ("index.html", "outline.html", "_status.html"):
        page = (built / rel).read_text(encoding="utf-8")
        assert 'href=""' not in page, rel
        assert 'href="./"' in page, rel


def test_no_page_repeats_an_id(built: Path):
    id_re = re.compile(r'(?<![\w-])id="([^"]+)"')
    for html in sorted(built.rglob("*.html")):
        ids = id_re.findall(html.read_text(encoding="utf-8"))
        dupes = sorted({i for i in ids if ids.count(i) > 1})
        assert not dupes, f"{html.relative_to(built).as_posix()}: {dupes}"
    review = (built / "review" / "nahw.html").read_text(encoding="utf-8")
    assert 'id="ism-examples"' in review and 'id="ism-irab"' in review
    assert not re.search(r'(?<![\w-])id="examples"', review)


def test_built_links_resolve_under_check(built: Path):
    proc = subprocess.run(
        [sys.executable, "-I", "-X", "utf8", str(TOOLS / "check.py"), "--root", str(SITE), "--all", "--built", "--build-dir", str(built)],
        capture_output=True, text=True, encoding="utf-8", check=False,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert proc.stdout.strip().splitlines()[-1].startswith("0 error(s)")


# The glossary and sources pages carry Arabic inside English strings (forbidden
# variants, an Arabic URL path), which is where unwrapped runs have slipped through.
@pytest.mark.parametrize("rel", ["n/ism/index.html", "index.html", "glossary/index.html", "sources/index.html", "outline.html", "t/signs/index.html"])
def test_links_are_relative_and_arabic_is_wrapped(built: Path, rel: str):
    page = (built / rel).read_text(encoding="utf-8")
    for href in re.findall(r'(?:href|src)="([^"]+)"', page):
        assert not href.startswith("/"), href
        assert not href.startswith("http") or href.startswith("https://corpus.quran.com/"), href
    assert page.count("<h1") == 1
    assert '<html lang="en"' in page
    if rel == "n/ism/index.html":
        assert 'data-concept="ism"' in page
    import lxml.html
    root = lxml.html.fromstring(page)
    for el in root.iter():
        if not isinstance(el.tag, str) or el.tag == "title":
            continue
        for text, owner in ((el.text, el), (el.tail, el.getparent())):
            if text and re.search("[ء-ي]", text):
                chain = [owner] + list(owner.iterancestors())
                assert any((a.get("lang") or "") == "ar" for a in chain), f"{rel}: {text[:40]}"


def test_search_and_graph_records(built: Path):
    manifest = json.loads((built / "manifest.json").read_text(encoding="utf-8"))
    search = json.loads((built / manifest["assets"]["search.json"]).read_text(encoding="utf-8"))
    ism = next(r for r in search if r["id"] == "ism")
    assert set(ism) == {"id", "url", "chapter", "path", "ar", "ar_key", "en", "alt", "translit_plain", "summary_key"}
    assert ism["url"] == "n/ism/" and ism["ar_key"] == "اسم" and ism["path"] == "Syntax › Word"
    graph = json.loads((built / manifest["assets"]["graph.json"]).read_text(encoding="utf-8"))
    kalima = next(r for r in graph if r["id"] == "kalima")
    assert kalima["children"] == ["ism"] and kalima["parents"] == ["nahw"] and len(kalima["summary"]) <= 120
    assert all(r["id"] != "ism-old" for r in search) and all(r["id"] != "ism-old" for r in graph)


def test_build_is_deterministic_and_deletes_stale_files(built: Path):
    before = {p: p.read_bytes() for p in built.rglob("*") if p.is_file()}
    stale = built / "n" / "gone" / "index.html"
    stale.parent.mkdir(parents=True)
    stale.write_text("old", encoding="utf-8")
    manifest_path = built / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["files"].append("n/gone/index.html")
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
    proc = run_build("--root", str(SITE), "--out", str(built), "--quiet")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert not stale.exists() and not stale.parent.exists()
    after = {p: p.read_bytes() for p in built.rglob("*") if p.is_file()}
    assert after == before


def test_strict_refuses_broken_content(tmp_path: Path):
    from conftest import SITE_BROKEN
    out = tmp_path / "out"
    proc = run_build("--root", str(SITE_BROKEN), "--out", str(out))
    assert proc.returncode == 1 and "ERROR build" in proc.stdout
    assert "graph.alias" in proc.stdout
    assert not out.exists() or not any(out.iterdir())
    proc = run_build("--root", str(SITE_BROKEN), "--out", str(out), "--no-strict", "--quiet")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert (out / "_status.html").is_file()
