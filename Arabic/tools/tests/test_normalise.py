import json
import subprocess
import sys

import pytest

from conftest import TESTS, TOOLS

import normalise

CASES = json.loads((TESTS / "normalise_cases.json").read_text(encoding="utf-8"))
FUNCS = {
    "plain": normalise.plain,
    "folded": normalise.folded,
    "key": normalise.key,
    "latin": normalise.latin,
    "search_key": normalise.search_key,
}


@pytest.mark.parametrize("case", CASES, ids=[f"case{i:02d}" for i in range(len(CASES))])
def test_golden_table(case):
    for name, fn in FUNCS.items():
        if name in case:
            assert fn(case["input"]) == case[name], f"{name}({case['input']!r})"


def test_golden_table_is_large_enough():
    assert len(CASES) >= 40
    for name in FUNCS:
        assert sum(1 for c in CASES if name in c) >= 5, name


def test_article_prefixes_longest_first():
    lengths = [len(p) for p in normalise.ARTICLE_PREFIXES]
    assert lengths == sorted(lengths, reverse=True)
    assert set(normalise.ARTICLE_PREFIXES) == {"وبال", "فبال", "وكال", "فكال", "وال", "فال", "بال", "كال", "ولل", "فلل", "لل", "ال"}


def test_key_three_letter_guard():
    assert normalise.key("الله") == "الله"
    assert normalise.key("الكتب") == "كتب"
    assert normalise.key("الكت") == "الكت"


def test_plain_strips_every_mark_class():
    text = "\u0610\u061a\u064b\u065f\u0670\u06d6\u06ed\u0640\u200b\u200f\ufeffك"
    assert normalise.plain(text) == "ك"


def test_latin_drops_hamza_ayn_and_quotes():
    assert normalise.latin("ʿAlī ʾIbn ʼAbī 'Umar ’a ‘b `c") == "ali ibn abi umar a b c"


def test_search_key_routes_by_script():
    assert normalise.search_key("الكتاب") == normalise.key("الكتاب")
    assert normalise.search_key("kitāb") == normalise.latin("kitāb")


def test_key_and_folded_are_idempotent():
    for case in CASES:
        value = case["input"]
        assert normalise.folded(normalise.folded(value)) == normalise.folded(value)
        assert normalise.latin(normalise.latin(value)) == normalise.latin(value)


def test_cli_prints_all_forms():
    proc = subprocess.run(
        [sys.executable, "-I", "-X", "utf8", str(TOOLS / "normalise.py"), "الكِتَاب"],
        capture_output=True, text=True, encoding="utf-8", check=False,
    )
    assert proc.returncode == 0
    lines = proc.stdout.strip().splitlines()
    assert [ln.split()[0] for ln in lines] == ["plain", "folded", "key", "latin", "search_key"]
    assert lines[2].endswith("كتاب")
