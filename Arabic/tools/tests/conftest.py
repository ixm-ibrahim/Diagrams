import pathlib
import shutil
import sys

import pytest

TESTS = pathlib.Path(__file__).resolve().parent
TOOLS = TESTS.parent
FIXTURES = TESTS / "fixtures"
SITE = FIXTURES / "site"
SITE_BROKEN = FIXTURES / "site_broken"

if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))


@pytest.fixture
def site_copy(tmp_path: pathlib.Path) -> pathlib.Path:
    """A writable copy of the valid fixture site."""
    dest = tmp_path / "site"
    shutil.copytree(SITE, dest)
    return dest


@pytest.fixture
def broken_copy(tmp_path: pathlib.Path) -> pathlib.Path:
    dest = tmp_path / "site_broken"
    shutil.copytree(SITE_BROKEN, dest)
    return dest
