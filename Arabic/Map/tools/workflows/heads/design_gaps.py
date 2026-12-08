"""2026-11-03: the classifications the link-row review found missing (its 'keep' decisions), added to the spines by hand.
Where the same classification already exists in another outline, its texts are mirrored and the kinds stand for the
same concepts in both outlines."""
import json
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
S = {}
RAW = {}


def walk(node, out, parent=None):
    out[node["id"]] = (node, parent)
    for c in node.get("children") or []:
        walk(c, out, node)


for k in ["irab", "nahw", "sarf"]:
    raw = open(MAP / "design" / f"spine-{k}.json", encoding="utf-8", newline="").read()
    RAW[k] = (json.loads(raw), "\r\n" in raw)
    S[k] = {}
    walk(RAW[k][0]["root"], S[k])
NEXT = {k: max(int(i.split(":")[1]) for i in S[k]) + 1 for k in S}


def nid(k):
    i = f"{k}:{NEXT[k]}"
    NEXT[k] += 1
    return i


def node(k, i):
    return S[k][i][0]


def axis_holding(k, cid):
    """The axis under which the kind standing for cid sits, in outline k."""
    for i, (n, p) in S[k].items():
        if cid in (n.get("ids") or []) and p and p.get("type") == "axis":
            return p, n
    return None, None


def mk_axis(k, ar, en, qar, qen, car, cen, books, inferred=False):
    return {"id": nid(k), "ar": ar, "en": en, "type": "axis", "question_ar": qar, "question_en": qen,
            "criterion_ar": car, "criterion_en": cen, "inferred": inferred, "ids": [], "books": books, "children": []}


def mk_kind(k, ar, en, ids, books, page):
    return {"id": nid(k), "ar": ar, "en": en, "type": "kind", "page": page, "ids": ids, "books": books, "children": []}


def copy_axis(k, src):
    return mk_axis(k, src["ar"], src["en"], src.get("question_ar") or "", src.get("question_en") or "",
                   src.get("criterion_ar") or "", src.get("criterion_en") or "", list(src.get("books") or []), bool(src.get("inferred")))


def copy_kind(k, src, ids):
    return mk_kind(k, src["ar"], src["en"], ids, list(src.get("books") or []), src.get("page") or "")


added = []

# A. the absolute object by versatility (3284, 9904, 10018): in syntax (nahw:302) and in inflection (irab:146)
for k, owner in [("nahw", "nahw:302"), ("irab", "irab:146")]:
    ax = mk_axis(k, "المصدر المتصرف وغير المتصرف", "Absolute object versatility",
                 "المفعول المطلق باعتبار تصرفه", "Absolute objects by versatility: whether the verbal noun can leave the accusative",
                 "ما يتصرف فيخرج عن النصب على المصدرية إلى غيره من مواقع الإعراب (فاعلًا ومبتدأً وغيرهما)، وما يلازم النصب على المصدرية (سبحان، معاذ، لبيك)",
                 "whether the verbal noun may leave the accusative for another position (doer, subject and the rest) or always stays accusative (سبحان، معاذ، لبيك)",
                 [3284, 9904, 10018])
    ax["children"] = [
        mk_kind(k, "المصدر المتصرف", "Versatile verbal noun", ["مصدر-متصرف"], [3284, 9904],
                "A verbal noun that leaves the accusative of the absolute object for other positions (ضربٌ as doer, subject, object)."),
        mk_kind(k, "المصدر غير المتصرف", "Non-versatile verbal noun", ["مصدر-غير-متصرف"], [3284, 9904, 10018],
                "A verbal noun that never leaves the accusative of the absolute object: سبحانَ، معاذَ، لبيكَ، سعديكَ، حنانيكَ."),
    ]
    node(k, owner).setdefault("children", []).append(ax)
    added.append((k, owner, ax["id"], ax["en"]))
# the inflection node had absorbed the non-versatile verbal noun as if it were the absolute object itself
ids146 = node("irab", "irab:146").get("ids") or []
if "مصدر-غير-متصرف" in ids146:
    ids146.remove("مصدر-غير-متصرف")
    added.append(("irab", "irab:146", "ids", "non-versatile verbal noun no longer stands for the node"))

# B. the active participle by the article: the inflection outline's classification mirrored in syntax (nahw:116)
src_ax, src_k = axis_holding("irab", "محلي-بالالف-لام")
assert src_ax, "no inflection axis holds the participle with the article"
ax = copy_axis("nahw", src_ax)
for cid in ["محلي-بالالف-لام", "غير-محلي"]:
    _, kn = axis_holding("irab", cid)
    ax.setdefault("children", []).append(copy_kind("nahw", kn, [cid]))
node("nahw", "nahw:116").setdefault("children", []).append(ax)
added.append(("nahw", "nahw:116", ax["id"], ax["en"]))

# C. the vowelless feminine ta among the particles specific to verbs (3284 h109, 122234): mirrored from morphology
_, src_k = axis_holding("sarf", "تاء-تانيث-ساكنه")
assert src_k
kn = copy_kind("nahw", src_k, ["تاء-تانيث-ساكنه"])
node("nahw", "nahw:214").setdefault("children", []).append(kn)
added.append(("nahw", "nahw:214", kn["id"], kn["en"]))

# D. the sentence by syntactic position: the inflection outline's classification (irab:330) mirrored in syntax (nahw:453)
src_ax = node("irab", "irab:330")
ax = copy_axis("nahw", src_ax)
ax["ids"] = []
ax["children"] = [copy_kind("nahw", node("irab", "irab:331"), ["جمل-تي-لها-محل-من-اعراب"]),
                  copy_kind("nahw", node("irab", "irab:340"), ["جمل-تي-لا-محل-لها-من-اعراب"])]
node("nahw", "nahw:453").setdefault("children", []).append(ax)
added.append(("nahw", "nahw:453", ax["id"], ax["en"]))

# E. the verb by transitivity in morphology (sarf:124): the two kinds the syntax design already has (nahw:561, nahw:562)
for cid in ["ما-لا-يوصف-بتعد-ولا-لزوم", "listed-ما-يتعدي-له-بنفسه-تاره-ولا-يتعدي-يه-اخري"]:
    _, kn = axis_holding("nahw", cid)
    assert kn, cid
    new = copy_kind("sarf", kn, [cid])
    node("sarf", "sarf:124").setdefault("children", []).append(new)
    added.append(("sarf", "sarf:124", new["id"], new["en"]))

# F. the abstract noun by meaning, positive or privative (3284): the syntax classification (nahw:106) mirrored in morphology (sarf:187)
ax = copy_axis("sarf", node("nahw", "nahw:106"))
ax["children"] = [copy_kind("sarf", node("nahw", "nahw:107"), ["وجودي"]), copy_kind("sarf", node("nahw", "nahw:108"), ["عدمي"])]
node("sarf", "sarf:187").setdefault("children", []).append(ax)
added.append(("sarf", "sarf:187", ax["id"], ax["en"]))

for k in S:
    sp, crlf = RAW[k]
    text = json.dumps(sp, ensure_ascii=False, indent=1)
    if crlf:
        text = text.replace("\n", "\r\n")
    open(MAP / "design" / f"spine-{k}.json", "w", encoding="utf-8", newline="").write(text + ("\r\n" if crlf else "\n"))
for a in added:
    print("added", a)

# G. the two refuted keeps: the conditional nouns من and أين under the jussive governors (irab:246) are the design's
# conditional nouns (irab:303); their row there is the one that stands
H = json.loads((MAP / "data" / "hung.json").read_text(encoding="utf-8"))["outlines"]["irab"]
PL = json.loads((MAP / "design" / "placements.json").read_text(encoding="utf-8"))
for cid in ["من", "اين"]:
    rows = [sid for sid, es in H["edges"].items() for e in es if e["id"] == cid and sid != "irab:246"]
    if rows:
        PL["irab"][cid] = {"how": "drop", "from": ["irab:246"], "why": f"Its row beside the jussive governors' classification repeats its place under the conditional nouns (rows under {', '.join(rows[:3])}); the skeptic of the link-row review (2026-11-03)."}
    else:
        PL["irab"][cid] = {"how": "under", "to": "irab:303", "why": "A conditional noun that makes two verbs jussive (3284: وهذه الأدوات كلها أسماء إلا إن وإذ ما), housed with the jussive conditional nouns; the skeptic of the link-row review (2026-11-03)."}
    print(cid, PL["irab"][cid]["how"], rows[:3])
(MAP / "design" / "placements.json").write_text(json.dumps(PL, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
