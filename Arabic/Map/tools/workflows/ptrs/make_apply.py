"""Derive apply_ptrs.py from the flag pass's apply_flags.py: same decisions (keep / same / under / ruling / move / drop),
same writing into design/placements.json, reading ptrs/p-NNN.json units whose owners carry 'pointers' instead of 'flags'."""
from pathlib import Path

SRC = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map\tools\workflows\struct\apply_flags.py")
HERE = Path(__file__).resolve().parent
s = SRC.read_text(encoding="utf-8")
reps = [
    ('(HERE / "flags").glob("f-???.json")', '(HERE / "ptrs").glob("p-???.json")'),
    ('flagged = {f["id"] for f in u["flags"]}', 'flagged = {f["id"] for f in u["pointers"]}'),
    ('for kd in u["kinds"]:', 'for kd in u["owner"].get("bold_kinds_beneath", []) + u["owner"].get("designed_children", []):'),
    ('for f in u["flags"]:\n            if f["id"] not in decided:', 'for f in u["pointers"]:\n            if f["id"] not in decided:'),
    ('(HERE / "flags_problems.txt")', '(HERE / "ptrs_problems.txt")'),
    ('(HERE / "flags_refuted.txt")', '(HERE / "ptrs_refuted.txt")'),
]
for a, b in reps:
    assert a in s, a
    s = s.replace(a, b)
s = s.replace('"""Apply the kind-flags pass', '"""Apply the loose-pointer pass (derived from apply_flags.py)', 1)
(HERE / "apply_ptrs.py").write_text(s, encoding="utf-8")
print("apply_ptrs.py written")
