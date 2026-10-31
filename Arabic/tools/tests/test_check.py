import json
import subprocess
import sys
from pathlib import Path

from conftest import SITE, SITE_BROKEN, TOOLS

CHECK = TOOLS / "check.py"


def run_check(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, "-I", "-X", "utf8", str(CHECK), *args],
        capture_output=True, text=True, encoding="utf-8", check=False,
    )


def test_valid_site_passes():
    proc = run_check("--root", str(SITE), "--all")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert proc.stdout.strip().splitlines()[-1].startswith("0 error(s), 0 warning(s) in 9 file(s)")


def test_broken_site_fails_with_grouped_one_line_problems():
    proc = run_check("--root", str(SITE_BROKEN), "--all")
    assert proc.returncode == 1
    lines = proc.stdout.strip().splitlines()
    body, summary = lines[:-1], lines[-1]
    assert summary.startswith("14 error(s)")
    for ln in body:
        level, code, where, *_ = ln.split(" ", 3)
        assert level in ("ERROR", "WARNING") and code == code.lower() and where
    assert any("graph.cycle" in ln and "loop-a.md:1" in ln for ln in body)
    assert any("schema" in ln and "bad-schema.md:1" in ln for ln in body)
    paths = [ln.split(" ")[2] for ln in body]
    assert paths == sorted(paths)


def test_json_output():
    proc = run_check("--root", str(SITE_BROKEN), "--all", "--json")
    payload = json.loads(proc.stdout)
    assert payload["errors"] == 14 and payload["files"] == 11
    codes = {p["code"] for p in payload["problems"]}
    assert {"graph.cycle", "graph.parent", "graph.alias", "schema", "data.path", "text.persian", "gloss.term"} <= codes
    assert all(set(p) == {"level", "code", "path", "line", "message"} for p in payload["problems"])


def test_file_mode_filters_to_the_named_files():
    target = SITE_BROKEN / "content" / "nahw" / "kalima" / "loop-a.md"
    proc = run_check("--root", str(SITE_BROKEN), "--file", str(target))
    assert proc.returncode == 1
    assert "graph.cycle" in proc.stdout
    assert "bad-schema" not in proc.stdout
    assert "in 1 file(s)" in proc.stdout


def test_file_mode_reports_a_missing_path():
    proc = run_check("--root", str(SITE), "--file", str(SITE / "content" / "nahw" / "nope.md"))
    assert proc.returncode == 1
    assert "file.missing" in proc.stdout and "nope.md" in proc.stdout


def test_fix_rewrites_only_what_it_must(site_copy: Path):
    dirty = site_copy / "content" / "nahw" / "kalima" / "dirty.md"
    dirty.write_bytes(
        "\ufeff---\r\nid: dirty\r\nterm_ar: کَلِمَة\r\nterm_en: Word\r\nkind: concept\r\nparents: [kalima]\r\ntranslit: ḵalima\r\n---\r\n"
        "## Notes\r\nمَجْرُوْر, مَرْفُوْع\r\n".encode("utf-8")
    )
    before = run_check("--root", str(site_copy), "--file", str(dirty))
    assert before.returncode == 1 and "text.persian" in before.stdout
    proc = run_check("--root", str(site_copy), "--fix", "--file", str(dirty))
    assert "fixed" in proc.stdout.splitlines()[0]
    raw = dirty.read_bytes()
    assert not raw.startswith(b"\xef\xbb\xbf") and b"\r" not in raw
    text = raw.decode("utf-8")
    assert "كَلِمَة" in text and "khalima" in text and "مَجْرُور، مَرْفُوع" in text
    after = run_check("--root", str(site_copy), "--file", str(dirty))
    assert after.returncode == 0, after.stdout
    untouched = site_copy / "content" / "nahw" / "kalima" / "ism.md"
    assert untouched.read_bytes() == (SITE / "content" / "nahw" / "kalima" / "ism.md").read_bytes()


def test_built_mode_checks_internal_links(site_copy: Path):
    build = site_copy.parent / "docs" / "Arabic" / "map"
    (build / "n" / "ism").mkdir(parents=True)
    (build / "index.html").write_text('<a href="n/ism/">ok</a> <a href="missing.html">bad</a> <a href="/abs/">abs</a> <a href="https://x.y/">ext</a> <a href="#top">frag</a>', encoding="utf-8")
    (build / "n" / "ism" / "index.html").write_text('<link href="../../app.css"> <a href="../../index.html#x">home</a>', encoding="utf-8")
    proc = run_check("--root", str(site_copy), "--all", "--built", "--build-dir", str(build))
    assert proc.returncode == 1
    assert proc.stdout.count("built.link") == 2
    assert "built.absolute" in proc.stdout
    assert "n/ism/" not in [ln for ln in proc.stdout.splitlines() if "built." in ln]


def test_unknown_root_does_not_crash(tmp_path: Path):
    proc = run_check("--root", str(tmp_path), "--all")
    assert proc.returncode == 1
    assert "graph.domains" in proc.stdout and "Traceback" not in proc.stderr
