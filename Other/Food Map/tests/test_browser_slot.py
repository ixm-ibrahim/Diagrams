"""tools/browser_slot.py: one headless browser at a time on the machine.

    python -X utf8 tools/run_tests.py data --filter browser_slot
    python -X utf8 -m pytest -q -rs tests/test_browser_slot.py

Every test uses a throwaway slot folder, so a test run that is itself holding
the real slot is not disturbed and does not disturb these.
"""

from __future__ import annotations

import os
import subprocess
import sys
import time

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOOLS = os.path.join(ROOT, "tools")
sys.path.insert(0, TOOLS)

import browser_slot as slots  # noqa: E402

HOLDER = (
    "import sys; sys.path.insert(0, sys.argv[1]); "
    "from browser_slot import browser_slot\n"
    "with browser_slot('holder'):\n"
    "    print('held', flush=True)\n"
    "    sys.stdin.read()\n"
)


@pytest.fixture
def slot_env(tmp_path, monkeypatch):
    monkeypatch.setenv("FOODMAP_BROWSER_SLOT_DIR", str(tmp_path))
    monkeypatch.setenv("FOODMAP_BROWSER_SLOTS", "1")
    monkeypatch.setenv("FOODMAP_BROWSER_SLOT_WAIT", "0")
    monkeypatch.delenv(slots.HELD_ENV, raising=False)
    return tmp_path


def start_holder():
    proc = subprocess.Popen([sys.executable, "-X", "utf8", "-c", HOLDER, TOOLS],
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    assert proc.stdout.readline().strip() == "held"
    return proc


def free_within(seconds: float) -> bool:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        handle = slots._try_take(1)
        if handle is not None:
            slots._unlock(handle)
            handle.close()
            return True
        time.sleep(0.05)
    return False


def test_a_second_taker_waits_while_the_slot_is_held(slot_env):
    with slots.browser_slot("first"):
        with pytest.raises(slots.SlotTimeout):
            with slots.browser_slot("second"):
                pytest.fail("two holders at once")
    # Free again once the first holder has left.
    with slots.browser_slot("third"):
        pass


def test_another_process_holds_the_slot_and_frees_it_when_it_ends(slot_env):
    holder = start_holder()
    try:
        assert slots._try_take(1) is None
        with pytest.raises(slots.SlotTimeout):
            with slots.browser_slot("waiter"):
                pytest.fail("took a slot another process holds")
    finally:
        holder.stdin.close()
        holder.wait(timeout=20)
    assert free_within(10)


def test_a_killed_holder_does_not_leave_the_slot_taken(slot_env):
    holder = start_holder()
    assert slots._try_take(1) is None
    holder.kill()
    holder.wait(timeout=20)
    assert free_within(10)


def test_a_waiter_gets_the_slot_when_it_comes_free(slot_env, monkeypatch):
    monkeypatch.setenv("FOODMAP_BROWSER_SLOT_WAIT", "60")
    monkeypatch.setattr(slots, "POLL_SECONDS", 0.05)
    # This holder leaves by itself after a moment, while the waiter is waiting.
    timed = HOLDER.replace("sys.stdin.read()", "import time; time.sleep(1.5)")
    holder = subprocess.Popen([sys.executable, "-X", "utf8", "-c", timed, TOOLS],
                              stdout=subprocess.PIPE, text=True)
    assert holder.stdout.readline().strip() == "held"
    lines = []
    try:
        assert slots._try_take(1) is None
        with slots.browser_slot("waiter", announce=lines.append):
            got_it = True
    finally:
        holder.wait(timeout=30)
    assert got_it
    assert any("waiting for a free browser slot" in line for line in lines)
    assert any("got a browser slot" in line for line in lines)


def test_waiting_is_announced(slot_env, monkeypatch):
    monkeypatch.setenv("FOODMAP_BROWSER_SLOT_WAIT", "0.3")
    monkeypatch.setattr(slots, "POLL_SECONDS", 0.05)
    lines = []
    with slots.browser_slot("first"):
        with pytest.raises(slots.SlotTimeout) as caught:
            with slots.browser_slot("second", announce=lines.append):
                pytest.fail("two holders at once")
    assert any("waiting for a free browser slot" in line for line in lines)
    assert "no free browser slot" in str(caught.value)


# Waits for a slot under the name given, writes that name to a file once it
# holds the slot, and keeps the slot for a moment.
WAITER = (
    "import sys, time; sys.path.insert(0, sys.argv[1])\n"
    "import browser_slot as slots\n"
    "slots.POLL_SECONDS = 0.05\n"
    "with slots.browser_slot(sys.argv[2], announce=lambda line: None):\n"
    "    with open(sys.argv[3], 'a', encoding='utf-8') as log:\n"
    "        log.write(sys.argv[2] + '\\n')\n"
    "    time.sleep(0.2)\n"
)


def start_waiter(name: str, order_file) -> subprocess.Popen:
    return subprocess.Popen([sys.executable, "-X", "utf8", "-c", WAITER, TOOLS, name, str(order_file)])


def tickets() -> list[str]:
    folder = slots.queue_dir()
    return sorted(n for n in os.listdir(folder) if n.endswith(slots.TICKET_SUFFIX)) if os.path.isdir(folder) else []


def wait_for_tickets(count: int, seconds: float = 30) -> None:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if len(tickets()) == count:
            return
        time.sleep(0.05)
    pytest.fail(f"expected {count} waiting runs, found {len(tickets())}")


@pytest.mark.parametrize("first, second", [("early", "late"), ("late", "early")])
def test_waiting_runs_are_served_in_the_order_they_arrived(slot_env, monkeypatch, first, second):
    monkeypatch.setenv("FOODMAP_BROWSER_SLOT_WAIT", "90")
    order = slot_env / "order.txt"
    holder = start_holder()
    one = start_waiter(first, order)
    wait_for_tickets(1)
    two = start_waiter(second, order)
    wait_for_tickets(2)
    holder.stdin.close()
    holder.wait(timeout=30)
    assert one.wait(timeout=90) == 0
    assert two.wait(timeout=90) == 0
    assert order.read_text(encoding="utf-8").split() == [first, second]
    assert tickets() == []


def test_a_waiting_run_that_is_killed_gives_up_its_place(slot_env, monkeypatch):
    monkeypatch.setenv("FOODMAP_BROWSER_SLOT_WAIT", "90")
    order = slot_env / "order.txt"
    holder = start_holder()
    doomed = start_waiter("doomed", order)
    wait_for_tickets(1)
    patient = start_waiter("patient", order)
    wait_for_tickets(2)
    doomed.kill()
    doomed.wait(timeout=30)
    holder.stdin.close()
    holder.wait(timeout=30)
    assert patient.wait(timeout=90) == 0
    assert order.read_text(encoding="utf-8").split() == ["patient"]
    assert tickets() == []


def test_a_ticket_left_by_a_run_that_died_does_not_hold_the_queue_up(slot_env):
    os.makedirs(slots.queue_dir(), exist_ok=True)
    stale = os.path.join(slots.queue_dir(), "00000000000000000001-1" + slots.TICKET_SUFFIX)
    open(stale, "wb").close()
    with slots.browser_slot("live"):
        pass
    assert not os.path.exists(stale)
    assert tickets() == []


def test_a_run_that_gives_up_leaves_no_ticket_behind(slot_env):
    with slots.browser_slot("first"):
        with pytest.raises(slots.SlotTimeout):
            with slots.browser_slot("second"):
                pytest.fail("two holders at once")
    assert tickets() == []


def test_a_waiting_run_is_told_its_place_in_line(slot_env, monkeypatch):
    monkeypatch.setenv("FOODMAP_BROWSER_SLOT_WAIT", "90")
    order = slot_env / "order.txt"
    holder = start_holder()
    ahead = start_waiter("ahead", order)
    wait_for_tickets(1)
    monkeypatch.setenv("FOODMAP_BROWSER_SLOT_WAIT", "0.3")
    monkeypatch.setattr(slots, "POLL_SECONDS", 0.05)
    lines = []
    try:
        with pytest.raises(slots.SlotTimeout):
            with slots.browser_slot("behind", announce=lines.append):
                pytest.fail("went ahead of a run that was waiting first")
    finally:
        holder.stdin.close()
        holder.wait(timeout=30)
        ahead.wait(timeout=90)
    assert any("1 waiting ahead of this run" in line for line in lines)


def test_zero_slots_switches_the_limit_off(slot_env, monkeypatch):
    with slots.browser_slot("first"):
        monkeypatch.setenv("FOODMAP_BROWSER_SLOTS", "0")
        with slots.browser_slot("second"):
            pass


def test_two_slots_admit_two_and_refuse_a_third(slot_env, monkeypatch):
    monkeypatch.setenv("FOODMAP_BROWSER_SLOTS", "2")
    with slots.browser_slot("first"), slots.browser_slot("second"):
        with pytest.raises(slots.SlotTimeout):
            with slots.browser_slot("third"):
                pytest.fail("three holders with two slots")


def test_the_command_line_passes_the_exit_code_and_marks_its_child(slot_env):
    probe = ("import os, sys; "
             f"sys.exit(7 if os.environ.get({slots.HELD_ENV!r}) == '1' else 1)")
    done = subprocess.run([sys.executable, "-X", "utf8", os.path.join(TOOLS, "browser_slot.py"),
                           "--", sys.executable, "-c", probe], check=False)
    assert done.returncode == 7


def test_a_tool_started_through_the_command_line_does_not_wait_for_its_parent(slot_env):
    inner = ("import sys; sys.path.insert(0, sys.argv[1]); "
             "from browser_slot import browser_slot\n"
             "with browser_slot('inner'):\n"
             "    sys.exit(0)\n")
    done = subprocess.run([sys.executable, "-X", "utf8", os.path.join(TOOLS, "browser_slot.py"),
                           "--", sys.executable, "-X", "utf8", "-c", inner, TOOLS],
                          check=False, timeout=60)
    assert done.returncode == 0


def test_the_command_line_without_a_command_explains_itself(slot_env):
    done = subprocess.run([sys.executable, "-X", "utf8", os.path.join(TOOLS, "browser_slot.py")],
                          capture_output=True, text=True, check=False)
    assert done.returncode == 2
    assert "browser_slot.py --" in done.stdout


def load_runner():
    import importlib.util
    spec = importlib.util.spec_from_file_location("food_map_run_tests", os.path.join(TOOLS, "run_tests.py"))
    runner = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(runner)
    return runner


# Prints the affinity mask of the process that runs it.
OWN_MASK = (
    "import ctypes\n"
    "from ctypes import wintypes\n"
    "k = ctypes.WinDLL('kernel32')\n"
    "k.GetCurrentProcess.restype = wintypes.HANDLE\n"
    "k.GetProcessAffinityMask.argtypes = [wintypes.HANDLE, ctypes.POINTER(ctypes.c_size_t), ctypes.POINTER(ctypes.c_size_t)]\n"
    "mine, allowed = ctypes.c_size_t(), ctypes.c_size_t()\n"
    "k.GetProcessAffinityMask(k.GetCurrentProcess(), ctypes.byref(mine), ctypes.byref(allowed))\n"
    "print(mine.value)\n"
)


def mask_of_a_new_process(through_another: bool = False) -> int:
    command = [sys.executable, "-c", OWN_MASK]
    if through_another:
        relay = "import subprocess, sys; sys.exit(subprocess.run([sys.executable, '-c', sys.argv[1]]).returncode)"
        command = [sys.executable, "-c", relay, OWN_MASK]
    done = subprocess.run(command, capture_output=True, text=True, check=True, timeout=60)
    return int(done.stdout.strip())


@pytest.mark.skipif(os.name != "nt", reason="the core limit is set through the Windows affinity mask")
def test_what_starts_inside_the_block_is_confined_and_the_runner_is_free_again_after_it():
    runner = load_runner()
    before = mask_of_a_new_process()
    if bin(before).count("1") < 2:
        pytest.skip("this process may use one core only")
    one_core = before & -before
    with runner.narrowed_to(one_core):
        assert mask_of_a_new_process() == one_core
        # The browser's own child processes are what must be confined.
        assert mask_of_a_new_process(through_another=True) == one_core
    assert mask_of_a_new_process() == before


def test_a_mask_of_zero_changes_nothing():
    runner = load_runner()
    with runner.narrowed_to(0):
        pass
    if os.name == "nt":
        before = mask_of_a_new_process()
        with runner.narrowed_to(0):
            assert mask_of_a_new_process() == before


def a_machine(monkeypatch, runner, cores, kinds=None, usable=None):
    """Make the runner see a machine with `cores` logical processors of the given kinds."""
    monkeypatch.setattr(runner.os, "cpu_count", lambda: cores)
    monkeypatch.setattr(runner, "usable_cores", lambda: list(range(cores or 1)) if usable is None else list(usable))
    monkeypatch.setattr(runner, "efficiency_classes", lambda: dict(kinds or {}))


def mask_of(*cores):
    return sum(1 << core for core in cores)


def test_the_browser_gets_a_quarter_of_the_cores_unless_told_otherwise(monkeypatch):
    runner = load_runner()
    a_machine(monkeypatch, runner, 16)
    monkeypatch.delenv("FOODMAP_BROWSER_CORES", raising=False)
    assert runner.browser_core_mask() == 0b1111
    monkeypatch.setenv("FOODMAP_BROWSER_CORES", "6")
    assert runner.browser_core_mask() == 0b111111
    monkeypatch.setenv("FOODMAP_BROWSER_CORES", "0")
    assert runner.browser_core_mask() == 0
    monkeypatch.setenv("FOODMAP_BROWSER_CORES", "16")
    assert runner.browser_core_mask() == 0
    monkeypatch.setenv("FOODMAP_BROWSER_CORES", "many")
    assert runner.browser_core_mask() == 0b1111
    # A small machine keeps two cores for the browser, and one core is no limit at all.
    monkeypatch.delenv("FOODMAP_BROWSER_CORES", raising=False)
    a_machine(monkeypatch, runner, 4)
    assert runner.browser_core_mask() == 0b11
    a_machine(monkeypatch, runner, 2)
    assert runner.browser_core_mask() == 0
    a_machine(monkeypatch, runner, None)
    assert runner.browser_core_mask() == 0


# Six fast cores (kind 1) at 0, 1 and 10 to 13; ten frugal ones (kind 0) at 2 to 9, 14 and 15.
TWO_KINDS = {core: (1 if core in (0, 1, 10, 11, 12, 13) else 0) for core in range(16)}


def test_the_browser_gets_the_frugal_cores_and_leaves_the_fast_ones(monkeypatch):
    runner = load_runner()
    monkeypatch.delenv("FOODMAP_BROWSER_CORES", raising=False)
    a_machine(monkeypatch, runner, 16, TWO_KINDS)
    assert runner.browser_core_mask() == mask_of(2, 3, 4, 5)
    monkeypatch.setenv("FOODMAP_BROWSER_CORES", "10")
    assert runner.browser_core_mask() == mask_of(2, 3, 4, 5, 6, 7, 8, 9, 14, 15)
    # More than there are frugal cores: the fast ones only make up the number.
    monkeypatch.setenv("FOODMAP_BROWSER_CORES", "12")
    assert runner.browser_core_mask() == mask_of(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 14, 15)
    # The other usual layout: fast cores first, frugal ones after them.
    monkeypatch.delenv("FOODMAP_BROWSER_CORES", raising=False)
    a_machine(monkeypatch, runner, 16, {core: (1 if core < 8 else 0) for core in range(16)})
    assert runner.browser_core_mask() == mask_of(8, 9, 10, 11)
    # A system that names only some of its cores: the unnamed ones count as frugal.
    a_machine(monkeypatch, runner, 16, {0: 1, 1: 1})
    assert runner.browser_core_mask() == mask_of(2, 3, 4, 5)


def test_a_run_that_is_itself_confined_chooses_among_the_cores_it_has(monkeypatch):
    runner = load_runner()
    monkeypatch.delenv("FOODMAP_BROWSER_CORES", raising=False)
    a_machine(monkeypatch, runner, 16, TWO_KINDS, usable=range(6, 14))
    assert runner.browser_core_mask() == mask_of(6, 7, 8, 9)
    a_machine(monkeypatch, runner, 16, TWO_KINDS, usable=(0, 1, 10, 11, 12, 13))
    assert runner.browser_core_mask() == mask_of(0, 1, 10, 11)
    # With four cores or fewer to begin with there is nothing left to narrow.
    a_machine(monkeypatch, runner, 16, TWO_KINDS, usable=(2, 3, 4, 5))
    assert runner.browser_core_mask() == 0
    a_machine(monkeypatch, runner, 16, TWO_KINDS, usable=(7,))
    assert runner.browser_core_mask() == 0


def test_the_runner_reads_its_own_cores_and_their_kinds_from_the_system():
    runner = load_runner()
    cores = runner.usable_cores()
    assert cores and cores == sorted(set(cores))
    assert all(isinstance(core, int) and core >= 0 for core in cores)
    kinds = runner.efficiency_classes()
    assert all(isinstance(kind, int) and kind >= 0 for kind in kinds.values())
    if os.name == "nt":
        assert mask_of(*cores) == mask_of_a_new_process()
        # Windows names every processor or none; a partial answer would mean the record was misread.
        assert not kinds or set(cores) <= set(kinds)
        assert not kinds or min(kinds.values()) == 0
    else:
        assert kinds == {}
    mask = runner.browser_core_mask()
    assert mask == 0 or (mask & ~mask_of(*cores)) == 0


@pytest.mark.skipif(os.name != "nt", reason="the core limit is set through the Windows affinity mask")
def test_the_cores_chosen_for_the_browser_are_the_ones_its_processes_get(monkeypatch):
    runner = load_runner()
    cores = runner.usable_cores()
    if len(cores) < 2:
        pytest.skip("this process may use one core only")
    # Half of what this process has, so that the test also holds inside a run that is itself confined.
    monkeypatch.setenv("FOODMAP_BROWSER_CORES", str(len(cores) // 2))
    mask = runner.browser_core_mask()
    assert mask and bin(mask).count("1") == len(cores) // 2
    before = mask_of_a_new_process()
    with runner.narrowed_to(mask):
        assert mask_of_a_new_process(through_another=True) == mask
    assert mask_of_a_new_process() == before


# What a process says about itself: the priority it was born with, and the cores and the priority it
# has a moment after asking for every core and for another priority (raised, unless told which).
SELF_REPORT = (
    "import ctypes, json, sys, time\n"
    "from ctypes import wintypes\n"
    "k = ctypes.WinDLL('kernel32')\n"
    "k.GetCurrentProcess.restype = wintypes.HANDLE\n"
    "k.GetProcessAffinityMask.argtypes = [wintypes.HANDLE, ctypes.POINTER(ctypes.c_size_t), ctypes.POINTER(ctypes.c_size_t)]\n"
    "k.SetProcessAffinityMask.argtypes = [wintypes.HANDLE, ctypes.c_size_t]\n"
    "k.SetPriorityClass.argtypes = [wintypes.HANDLE, wintypes.DWORD]\n"
    "k.GetPriorityClass.argtypes = [wintypes.HANDLE]\n"
    "k.GetPriorityClass.restype = wintypes.DWORD\n"
    "h = k.GetCurrentProcess()\n"
    "def cores():\n"
    "    mine, allowed = ctypes.c_size_t(), ctypes.c_size_t()\n"
    "    k.GetProcessAffinityMask(h, ctypes.byref(mine), ctypes.byref(allowed))\n"
    "    return mine.value, allowed.value\n"
    "born, system = cores()\n"
    "born_priority = k.GetPriorityClass(h)\n"
    "k.SetProcessAffinityMask(h, system)\n"
    "k.SetPriorityClass(h, int(sys.argv[2]) if len(sys.argv) > 2 else 0x8000)\n"
    "wanted = int(sys.argv[1]) if len(sys.argv) > 1 else 0\n"
    "until = time.time() + 20\n"
    "while wanted and cores()[0] != wanted and time.time() < until:\n"
    "    time.sleep(0.05)\n"
    "print(json.dumps({'system': system, 'born_priority': born_priority, 'cores': cores()[0], 'priority': k.GetPriorityClass(h)}))\n"
)

LOAD_RUNNER = (
    "import importlib.util, json, subprocess, sys\n"
    "spec = importlib.util.spec_from_file_location('food_map_run_tests', sys.argv[1])\n"
    "runner = importlib.util.module_from_spec(spec)\n"
    "spec.loader.exec_module(runner)\n"
)

# Joins a job that is to stay on its lowest core, then says what its own children get: one started
# plainly, one started with a request for raised priority, one started with a request for lowered
# priority that asks for it again once it runs, and one started by a child. It also says at what
# priority it ran itself, before the job and in it.
IN_A_JOB = LOAD_RUNNER + (
    "import ctypes\n"
    "from ctypes import wintypes\n"
    "k = ctypes.WinDLL('kernel32')\n"
    "k.GetCurrentProcess.restype = wintypes.HANDLE\n"
    "k.GetPriorityClass.argtypes = [wintypes.HANDLE]\n"
    "k.GetPriorityClass.restype = wintypes.DWORD\n"
    "def own_priority():\n"
    "    return k.GetPriorityClass(k.GetCurrentProcess())\n"
    "started_at = own_priority()\n"
    "before = runner.usable_cores()\n"
    "mask = 1 << before[0]\n"
    "joined = runner.confine_this_run(mask)\n"
    "again = runner.confine_this_run(mask)\n"
    "def report(asks=0x8000, **how):\n"
    "    return json.loads(subprocess.run([sys.executable, '-c', sys.argv[2], str(mask), str(asks)], capture_output=True, text=True, **how).stdout)\n"
    "relay = 'import subprocess, sys; print(subprocess.run([sys.executable, \"-c\", sys.argv[1], sys.argv[2]], capture_output=True, text=True).stdout)'\n"
    "grandchild = json.loads(subprocess.run([sys.executable, '-c', relay, sys.argv[2], str(mask)], capture_output=True, text=True).stdout)\n"
    "print(json.dumps({'joined': joined, 'again': again, 'mask': mask, 'before': before, 'own': runner.usable_cores(),\n"
    "                  'started_at': started_at, 'held_at': own_priority(),\n"
    "                  'child': report(), 'raised': report(creationflags=0x8000),\n"
    "                  'lowered': report(asks=0x4000, creationflags=0x4000), 'grandchild': grandchild}))\n"
)

# Starts a process that outlives it, with or without a job, and prints that process's id.
LEAVES_A_PROCESS = LOAD_RUNNER + (
    "joined = sys.argv[2] == 'job' and runner.confine_this_run(0)\n"
    "left = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'], stdin=subprocess.DEVNULL,\n"
    "                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)\n"
    "print(int(bool(joined)), left.pid)\n"
)


def process_is_alive(pid: int) -> bool:
    import ctypes
    from ctypes import wintypes
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = kernel32.OpenProcess(0x1000, False, pid)  # may only ask whether it still runs
    if not handle:
        return False
    code = wintypes.DWORD()
    kernel32.GetExitCodeProcess(handle, ctypes.byref(code))
    kernel32.CloseHandle(handle)
    return code.value == 259


@pytest.mark.skipif(os.name != "nt", reason="the job that holds a run is a Windows object")
def test_a_run_in_a_job_keeps_its_cores_and_priority_whatever_its_processes_ask_for():
    import json
    done = subprocess.run([sys.executable, "-X", "utf8", "-c", IN_A_JOB, os.path.join(TOOLS, "run_tests.py"), SELF_REPORT],
                          capture_output=True, text=True, check=True, timeout=120)
    seen = json.loads(done.stdout)
    if not seen["joined"]:
        pytest.skip("this system refuses a job here")
    assert seen["again"] is True
    mask = seen["mask"]
    # The runner itself keeps its cores: only what it starts is narrowed.
    assert seen["own"] == seen["before"]
    normal = subprocess.NORMAL_PRIORITY_CLASS
    if seen["held_at"] != normal and seen["held_at"] == seen["started_at"]:
        pytest.skip("something outside this run holds its priority at another level")
    # The job puts the runner itself at normal priority too, wherever it was started from.
    assert seen["held_at"] == normal
    for who in ("child", "raised", "lowered", "grandchild"):
        got = seen[who]
        # Normal from birth, also when started with a request for more or for less ...
        assert got["born_priority"] == normal, who
        # ... and what the browser's drawing process does as it starts (every core, raised priority)
        # does not last: the priority never moves, up or down, and the cores are taken back within
        # moments. Down matters as much as up: below normal, a browser gets nothing on cores that
        # another program keeps busy, and the run holds the machine's one browser slot while it waits.
        assert got["priority"] == normal, who
        if bin(got["system"]).count("1") > 1:
            assert got["cores"] == mask, who


@pytest.mark.skipif(os.name != "nt", reason="the job that holds a run is a Windows object")
def test_what_a_run_started_ends_with_the_run():
    def leave_one(how):
        done = subprocess.run([sys.executable, "-X", "utf8", "-c", LEAVES_A_PROCESS, os.path.join(TOOLS, "run_tests.py"), how],
                              capture_output=True, text=True, check=True, timeout=120)
        joined, pid = done.stdout.split()
        return joined == "1", int(pid)

    # Without a job the process that was left behind lives on. That is what the job is there to stop.
    _, orphan = leave_one("plain")
    try:
        assert process_is_alive(orphan)
    finally:
        subprocess.run(["taskkill", "/PID", str(orphan), "/F"], capture_output=True, check=False)

    joined, left = leave_one("job")
    if not joined:
        subprocess.run(["taskkill", "/PID", str(left), "/F"], capture_output=True, check=False)
        pytest.skip("this system refuses a job here")
    deadline = time.time() + 15
    while process_is_alive(left) and time.time() < deadline:
        time.sleep(0.2)
    assert not process_is_alive(left)


def test_the_run_goes_into_its_job_before_a_browser_starts():
    source = open(os.path.join(TOOLS, "run_tests.py"), encoding="utf-8").read()
    body = source[source.index("def serve_and_run"):source.index("def run_data_suite")]
    assert body.index("confine_this_run(browser_core_mask())") < body.index("subprocess.Popen(")
    runner = load_runner()
    if os.name != "nt":
        assert runner.confine_this_run(0) is False


def test_the_test_runner_starts_its_browser_at_normal_priority():
    runner = load_runner()
    # Normal by name, not "whatever the parent has": above it the browser goes before the machine's
    # other work, and below it a run beside a busy program stalls and blocks every run behind it.
    wanted = getattr(subprocess, "NORMAL_PRIORITY_CLASS", 0)
    assert runner.BROWSER_PRIORITY == wanted
    if os.name == "nt":
        assert wanted == 0x20
    source = open(os.path.join(TOOLS, "run_tests.py"), encoding="utf-8").read()
    # The job holds the run at the same priority the browser is started with.
    assert "limits.Basic.PriorityClass = BROWSER_PRIORITY" in source
    start = source.index("subprocess.Popen(")
    assert "creationflags=BROWSER_PRIORITY" in source[start:start + 200]
    # ... and inside the block that confines it to a few cores.
    assert "with narrowed_to(browser_core_mask()):" in source[start - 120:start]


def test_the_test_runner_takes_a_slot_before_it_starts_a_browser():
    source = open(os.path.join(TOOLS, "run_tests.py"), encoding="utf-8").read()
    body = source[source.index("def run_browser_suite"):source.index("def serve_and_run")]
    assert "with browser_slot(suite):" in body
    assert "serve_and_run(" in body
    # Nothing starts a browser outside the function the slot wraps.
    assert source.count("subprocess.Popen(") == 1
    assert source.index("subprocess.Popen(") > source.index("def serve_and_run")


def test_a_filter_that_selects_no_test_file_is_no_pass(slot_env, monkeypatch):
    runner = load_runner()
    started = []
    monkeypatch.setattr(runner, "find_browser", lambda: "browser")
    monkeypatch.setattr(runner, "serve_and_run", lambda *args: started.append(args) or True)
    assert runner.main(["unit", "--filter", "no-such-test-file"]) == 1
    assert runner.main(["e2e", "--filter", "no-such-test-file"]) == 1
    assert not started, "a browser was started for a filter that selects no test file"


def test_all_with_a_filter_is_judged_by_the_suites_it_selects_from(slot_env, monkeypatch):
    runner = load_runner()
    verdicts = {"unit": True, "e2e": True}
    monkeypatch.setattr(runner, "find_browser", lambda: "browser")
    monkeypatch.setattr(runner, "serve_and_run", lambda browser, suite, *rest: verdicts[suite])
    pick = os.path.splitext(next(f for f in sorted(os.listdir(os.path.join(ROOT, "tests", "unit")))
                                 if f.endswith(".test.js")))[0]
    # The data suite selects nothing for the name of a JavaScript test file: that is not a failure of the run.
    assert runner.main(["all", "--filter", pick]) == 0
    verdicts["unit"] = False
    assert runner.main(["all", "--filter", pick]) == 1
    assert runner.main(["all", "--filter", "no-such-test-anywhere"]) == 1


# Stands in for a browser that opens the test page, reports one finished test and then dies.
DYING_BROWSER = (
    "import sys, urllib.request\n"
    "page = sys.argv[-1]\n"
    "try:\n"
    "    urllib.request.urlopen(page, timeout=60).read()\n"
    "except OSError:\n"
    "    pass  # what the page holds does not matter here, only that it was asked for\n"
    "base =page.rsplit('/tests/', 1)[0]\n"
    "line = 'FAIL stand-in.test.js \u203a the one that ran (1 ms)'.encode('utf-8')\n"
    "urllib.request.urlopen(urllib.request.Request(base + '/__log', data=line, method='POST'), timeout=60).read()\n"
)

SERVE_ONCE = LOAD_RUNNER + (
    "import time\n"
    "started = time.monotonic()\n"
    "ok = runner.serve_and_run(sys.argv[2], 'unit', '', int(sys.argv[3]), False)\n"
    "print('RETURNED', ok, round(time.monotonic() - started), flush=True)\n"
)


@pytest.mark.skipif(os.name != "nt", reason="the stand-in browser is a Windows batch file")
def test_a_run_whose_browser_dies_ends_at_once_and_says_how_far_it_got(tmp_path):
    script = tmp_path / "dying_browser.py"
    script.write_text(DYING_BROWSER, encoding="utf-8")
    browser = tmp_path / "dying_browser.bat"
    browser.write_text(f'@"{sys.executable}" -X utf8 "{script}" %*\r\n', encoding="utf-8")
    limit = 150
    done = subprocess.run([sys.executable, "-X", "utf8", "-c", SERVE_ONCE, os.path.join(TOOLS, "run_tests.py"),
                           str(browser), str(limit)], capture_output=True, text=True, encoding="utf-8",
                          timeout=limit + 120, check=False)
    returned = [line for line in done.stdout.splitlines() if line.startswith("RETURNED")]
    assert returned, done.stdout + done.stderr
    _, ok, seconds = returned[0].split()
    assert ok == "False"
    assert int(seconds) < limit / 2, f"the run waited {seconds} s for a browser that had gone:\n{done.stdout}"
    assert "the browser exited" in done.stdout
    assert "1 tests had finished" in done.stdout and "the one that ran" in done.stdout, done.stdout
