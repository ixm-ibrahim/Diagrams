"""Runs the shared golden table against static/search.js when node is available."""

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from conftest import TESTS, TOOLS

SEARCH_JS = TOOLS.parent / "static" / "search.js"
VS_NODE = Path(r"C:\Program Files\Microsoft Visual Studio\2022\Professional\MSBuild\Microsoft\VisualStudio\NodeJs\node.exe")

RUNNER = r"""
const fs = require('fs');
const [searchPath, casesPath] = process.argv.slice(2);
let mod;
try { mod = require(searchPath); } catch (e) { console.log(JSON.stringify({load_error: String(e && e.stack || e)})); process.exit(2); }
const fns = {plain: mod.plain, folded: mod.folded, key: mod.key, latin: mod.latin, search_key: mod.searchKey};
const missing = Object.keys(fns).filter(k => typeof fns[k] !== 'function');
if (missing.length) { console.log(JSON.stringify({missing})); process.exit(2); }
const cases = JSON.parse(fs.readFileSync(casesPath, 'utf8'));
const failures = [];
for (const c of cases) for (const k of Object.keys(fns)) if (k in c) {
  const got = fns[k](c.input);
  if (got !== c[k]) failures.push({input: c.input, fn: k, got, expected: c[k]});
}
console.log(JSON.stringify({failures}));
process.exit(failures.length ? 1 : 0);
"""


def find_node() -> str | None:
    if VS_NODE.is_file():
        return str(VS_NODE)
    return shutil.which("node")


def test_search_js_matches_python_normaliser(tmp_path: Path):
    node = find_node()
    if not SEARCH_JS.is_file():
        pytest.skip(f"{SEARCH_JS} does not exist yet (written by the build agent)")
    if node is None:
        pytest.skip("node.exe not found at the Visual Studio path or on PATH")
    runner = tmp_path / "run_cases.js"
    runner.write_text(RUNNER, encoding="utf-8")
    proc = subprocess.run(
        [node, str(runner), str(SEARCH_JS), str(TESTS / "normalise_cases.json")],
        capture_output=True, text=True, encoding="utf-8", check=False, env={**os.environ, "NODE_NO_WARNINGS": "1"},
    )
    assert proc.stdout.strip(), proc.stderr
    result = json.loads(proc.stdout.strip().splitlines()[-1])
    assert "load_error" not in result, result.get("load_error")
    assert not result.get("missing"), f"search.js does not export {result.get('missing')}"
    assert result["failures"] == [], json.dumps(result["failures"], ensure_ascii=False, indent=2)
    assert proc.returncode == 0
