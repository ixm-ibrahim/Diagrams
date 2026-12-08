"""After the term review: the word forms the propagation pass did not reach (elided, geminated, a
bare 'augment' in page prose, weak-final, verb-noun) and the few names two families both touched,
where the later one overwrote the earlier. Deterministic, case-preserving; prints every edit."""
import json, re
from pathlib import Path

MAP = Path(__file__).resolve().parents[3]
counts = {}

RULES = [  # (pattern, replacement), applied to every English text; case handled per match
    (r"\belisions?\b", "deletion"), (r"\belided\b", "deleted"), (r"\beliding\b", "deleting"),
    (r"\bten augment letters\b", "ten letters of augmentation"),
    (r"\baugment (wāw|yāʾ|mīm|alif|hamza|tāʾ|nūn|lām|hāʾ|sīn)\b", r"additional \1"),
    (r"\b(an|the|one|no|single|its) augment\b", r"\1 additional letter"),
    (r"\baugments\b", "additional letters"),
    (r"radical/augment", "radical/additional"), (r"radical vs augment", "radical or additional"),
    (r"\(augment\)", "(additional letter)"), (r"\bby augment or doubling\b", "by an additional letter or doubling"),
    (r"\bAugmentative with\b", "An additional letter with"),
    (r"\bgeminated\b", "doubled"), (r"\bgeminates\b", "doubled verbs"), (r"\bquadriliteral geminate\b", "doubled quadriliteral"),
    (r"\bthe geminate verb\b", "the doubled verb"), (r"\bthe geminate\b", "the doubled verb"), (r"\bis geminate\b", "is doubled"),
    (r"\bin a geminate\b", "in a doubled letter"),
    (r"\bweak-final\b", "weak-ending"),
    (r"\bverb-nouns\b", "verbal interjections"), (r"\bverb-noun\b", "verbal interjection"),
    (r"\bquasi-redundant one\b", "one resembling the redundant"), (r"original, redundant, or quasi-redundant use", "original, redundant, or resembling-the-redundant use"),
    (r"\bthe fused proper noun\b", "the mixed-compound proper noun"),
    (r"light \(quiescent\)", "light (vowelless)"),
    (r"\bits ending is apocopated\b", "its ending is truncated"),
    (r"\(intact and hamzated,", "(fully sound and hamzated,"),
    (r"\bthe verb's agent\b", "the verb's doer"),
]
EXACT = {  # whole-text replacements
    "Verbal sentence whose conjugating perfect is introduced by qad": "Verbal sentence whose conjugable perfect is introduced by qad",
    "Conjugating perfect verb introduced by qad": "Conjugable perfect verb introduced by qad",
    "Relative noun whose predicate is introduced by fāʾ": "Relative pronoun whose predicate is introduced by fāʾ",
    "Apodosis introduced by fāʾ": "Answer introduced by fāʾ",
    "Jussive-condition apodosis introduced by fāʾ or idhā of surprise": "Sentence as answer to a jussive condition introduced by fāʾ or idhā of surprise",
    "As apodosis of a jussive condition introduced by fāʾ or idhā of surprise": "As answer to a jussive condition introduced by fāʾ or idhā of surprise",
    "Apodosis of a non-jussive condition, or of a jussive one when not introduced by fāʾ or idhā of surprise": "Answer to a non-jussive condition, or to a jussive one when not introduced by fāʾ or idhā of surprise",
    "like a governing particle (verb-nouns) or like an idle particle (sound-nouns)": "like a governing particle (verbal interjections) or like an idle particle (nouns of sound)",
    "Dependence-resemblance by what the noun needs": "Resemblance in needing a complement, by what is needed",
    "Conjugability of verbs of approach, hope and beginning": "Conjugability of verbs of proximity, hope and beginning",
    "the verb-nouns": "the verbal interjections",
}


def recase(src: str, new: str) -> str:
    if src[:1].isupper():
        return new[:1].upper() + new[1:]
    return new


def fix(text: str, where: str) -> str:
    if not text:
        return text
    if text in EXACT:
        counts[where] = counts.get(where, 0) + 1
        return EXACT[text]
    out = text
    for pat, rep in RULES:
        def sub(m):
            r = m.expand(rep) if "\\" in rep else rep
            return recase(m.group(0), r)
        out, n = re.subn(pat, sub, out, flags=re.I)
        if n:
            counts[where] = counts.get(where, 0) + n
    return out


ep = MAP / "data" / "english.json"
e = json.loads(ep.read_text(encoding="utf-8"))
for k in e:
    e[k] = fix(e[k], "english.json")
ep.write_text(json.dumps(e, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

gp = MAP / "design" / "glossary.json"
g = json.loads(gp.read_text(encoding="utf-8"))
for t in g["terms"]:
    t["en"] = fix(t["en"], "glossary")
gp.write_text(json.dumps(g, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

for k in ("irab", "nahw", "sarf"):
    sp = MAP / "design" / f"spine-{k}.json"
    s = json.loads(sp.read_text(encoding="utf-8"))

    def walk(n):
        for f in ("en", "question_en", "criterion_en", "page", "purpose_en"):
            if n.get(f):
                n[f] = fix(n[f], f"spine-{k} {f}")
        for m in n.get("members") or []:
            if isinstance(m, dict) and m.get("en"):
                m["en"] = fix(m["en"], f"spine-{k} member")
        for c in n.get("children") or []:
            walk(c)

    walk(s["root"])
    sp.write_text(json.dumps(s, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

vp = MAP / "data" / "views.json"
v = json.loads(vp.read_text(encoding="utf-8"))
for key in v:
    v[key]["intro"] = fix(v[key]["intro"], "views")
vp.write_text(json.dumps(v, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
for w, n in sorted(counts.items()):
    print(f"{w}: {n}")
print("total", sum(counts.values()))
