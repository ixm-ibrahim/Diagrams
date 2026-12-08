import subprocess
import sys

import pytest

from conftest import TOOLS

import translit

EXPECTED = [
    ("الاِسْمُ المَقْصُور", "al-ismu al-maqṣūr"),
    ("بِ", "bi"),
    ("مِنْ", "min"),
    ("الكَلِمَة", "al-kalima"),
    ("الفِعْل", "al-fiʿl"),
    ("حُرُوفُ الجَرّ", "ḥurūfu al-jarr"),
    ("مَصْدَر", "maṣdar"),
    ("اِسْمُ الفَاعِل", "ismu al-fāʿil"),
    ("كِتَابٌ", "kitābun"),
    ("مُعَلِّم", "muʿallim"),
    ("صَحْرَاء", "ṣaḥrāʾ"),
    ("الفَتَى", "al-fatá"),
    ("مُسْلِمَةٌ", "muslimatun"),
    ("صَلَاة", "ṣalāh"),
    ("الشَّمْس", "al-shams"),
    ("الإِعْرَاب", "al-iʿrāb"),
    ("النَّحْو", "al-naḥw"),
    ("الكُوفِيُّون", "al-kūfiyyūn"),
    ("لَفْظِيّ", "lafẓī"),
    ("عَرَبِيَّة", "ʿarabiyya"),
    ("مُثَنًّى", "muthannan"),
    ("جَاءَ", "jāʾa"),
    ("سُؤَال", "suʾāl"),
    ("قَائِم", "qāʾim"),
    ("يَوْم", "yawm"),
    ("بَيْت", "bayt"),
    ("هُوَ", "huwa"),
    ("فِي", "fī"),
    ("كَتَبُوا", "katabū"),
    ("آمَنَ", "āmana"),
    ("قُرْآن", "qurʾān"),
    ("هَٰذَا", "hādhā"),
    ("بِالكِتَاب", "bi-al-kitāb"),
    ("وَالفِعْل", "wa-al-fiʿl"),
    ("لِلْكِتَاب", "lil-kitāb"),
    ("شَيْء", "shayʾ"),
    ("إِلَى", "ilá"),
    ("عَصًا", "ʿaṣan"),
    ("كِتَابًا", "kitāban"),
    ("كِتَاباً", "kitāban"),
    ("أَحْمَد", "aḥmad"),
    ("أَنَيْتُ", "anaytu"),
    ("مَجْرُوْر", "majrūr"),
    ("قُوَّة", "quwwa"),
    ("كَلِمَةُ", "kalimatu"),
    ("مُسْلِمَاتٌ", "muslimātun"),
    ("الصَّحِيحُ وَالمُعْتَلّ", "al-ṣaḥīḥu wa-al-muʿtall"),
    ("ضَرَبَنَا / ضَرَبْنَا", "ḍarabanā / ḍarabnā"),
    ("ثَلَاثَة", "thalātha"),
    ("مَدْرَسَة", "madrasa"),
]


@pytest.mark.parametrize("arabic,expected", EXPECTED, ids=[e for _, e in EXPECTED])
def test_transliterate(arabic, expected):
    assert translit.transliterate(arabic) == expected


def test_nothing_is_capitalised():
    assert translit.transliterate("أَحْمَدُ البَصْرِيّ") == "aḥmadu al-baṣrī"


def test_punctuation_and_slash_survive():
    assert translit.transliterate("كِتَابٌ، قَلَمٌ.") == "kitābun، qalamun."


def test_nfd_input_is_normalised():
    assert translit.transliterate("ا\u0654َحْمَد") == "aḥmad"


SLUGS = [
    ("الاِسْمُ المَقْصُور", "ism-maqsur"),
    ("عَلَامَاتُ الإِعْرَاب", "alamat-al-irab"),
    ("المَمْنُوعُ مِنَ الصَّرْف", "mamnu-min-al-sarf"),
    ("حُرُوفُ الجَرّ", "huruf-al-jarr"),
    ("الصَّحِيحُ وَالمُعْتَلّ", "sahih-wa-mutall"),
    ("الجُمُودُ وَالاِشْتِقَاق", "jumud-wa-ishtiqaq"),
    ("الإِعْرَابُ اللَّفْظِيّ", "irab-lafzi"),
    ("الإِعْرَابُ التَّقْدِيرِيّ", "irab-taqdiri"),
    ("تَكْوِينُ فِعْلِ الأَمْر", "takwin-fil-al-amr"),
    ("المُضَافُ إِلَى يَاءِ المُتَكَلِّم", "mudaf-ila-ya-al-mutakallim"),
    ("ضَرَبَنَا / ضَرَبْنَا", "darabana-darabna"),
    ("الكَلِمَة", "kalima"),
    ("الاِسْم", "ism"),
    ("الفِعْل", "fil"),
    ("الحَرْف", "harf"),
    ("النَّحْو", "nahw"),
    ("الإِعْرَاب", "irab"),
    ("الصَّرْف", "sarf"),
    ("المَبْنِيَّات", "mabniyyat"),
    ("الاِسْمُ المُشْتَقّ", "ism-mushtaqq"),
    ("الاِسْمُ المَنْقُوص", "ism-manqus"),
    ("الاِسْمُ المَمْدُود", "ism-mamdud"),
    ("الاِسْمُ الصَّحِيح", "ism-sahih"),
    ("الاِسْمُ الجَامِد", "ism-jamid"),
    ("المَصْدَر", "masdar"),
    ("بِ", "bi"),
    ("مِنْ", "min"),
]


@pytest.mark.parametrize("arabic,expected", SLUGS, ids=[e for _, e in SLUGS])
def test_slugify(arabic, expected):
    assert translit.slugify(arabic) == expected


def test_slugify_never_uses_the_english_gloss_and_is_ascii():
    slug = translit.slugify("الاِسْمُ المَقْصُور")
    assert slug.isascii() and slug == slug.lower()
    assert "-" not in (slug[0], slug[-1])


def test_cli(tmp_path):
    out = subprocess.run(
        [sys.executable, "-I", "-X", "utf8", str(TOOLS / "translit.py"), "الفِعْل"],
        capture_output=True, text=True, encoding="utf-8", check=False,
    )
    assert out.returncode == 0 and out.stdout.strip() == "al-fiʿl"
    out = subprocess.run(
        [sys.executable, "-I", "-X", "utf8", str(TOOLS / "translit.py"), "--slug", "حُرُوفُ الجَرّ"],
        capture_output=True, text=True, encoding="utf-8", check=False,
    )
    assert out.returncode == 0 and out.stdout.strip() == "huruf-al-jarr"
