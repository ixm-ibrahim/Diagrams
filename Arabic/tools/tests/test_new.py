"""new.py scaffolds a concept file and edits only the parent's front matter."""

import subprocess
import sys
from pathlib import Path

from conftest import TOOLS

import content

NEW = TOOLS / "new.py"


def run_new(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, "-I", "-X", "utf8", str(NEW), *args],
        capture_output=True, text=True, encoding="utf-8", check=False,
    )


def test_children_order_is_inserted_into_the_front_matter_not_the_body(site_copy: Path):
    parent = site_copy / "content" / "nahw" / "kalima" / "ism.md"
    # The body mentions the key inside a code fence; only the front matter may change.
    text = parent.read_text(encoding="utf-8").replace("## Notes\n", "## Notes\n```\nchildren_order: [foo]\n```\n")
    parent.write_text(text, encoding="utf-8", newline="\n")
    proc = run_new("--root", str(site_copy), "--parent", "ism", "--ar", "الاِسْمُ المَقْصُور", "--en", "Shortened noun", "--kind", "concept")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert "added 'ism-maqsur' to children_order" in proc.stdout
    fm, body = content.parse_front_matter(parent.read_text(encoding="utf-8"))
    assert fm["children_order"] == ["ism-maqsur"] and fm["parents"] == ["kalima"]
    assert "children_order: [foo]" in body and "ism-maqsur" not in body
    assert (site_copy / "content" / "nahw" / "kalima" / "ism-maqsur.md").is_file()
    assert content.load_site(site_copy).errors() == []


def test_children_order_flow_list_is_extended_and_drafts_get_a_reminder(site_copy: Path):
    parent = site_copy / "content" / "nahw" / "kalima" / "kalima.md"
    proc = run_new("--root", str(site_copy), "--parent", "kalima", "--ar", "الفِعْل", "--en", "Verb", "--kind", "concept", "--status", "draft")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    fm, _ = content.parse_front_matter(parent.read_text(encoding="utf-8"))
    assert fm["children_order"] == ["ism", "fil"]
    assert "reminder: status draft" in proc.stdout
