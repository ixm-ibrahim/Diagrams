"""Run the Food Map test suites.

    python -X utf8 tools/run_tests.py unit            # pure-logic tests (tests/unit/*.test.js)
    python -X utf8 tools/run_tests.py e2e             # whole-app tests   (tests/e2e/*.test.js)
    python -X utf8 tools/run_tests.py data            # data checks       (tests/test_*.py via pytest)
    python -X utf8 tools/run_tests.py all
    python -X utf8 tools/run_tests.py unit --filter keto   # only test files whose name contains "keto"

There is no Node.js on this machine, so the JavaScript suites run in a real
browser: this script serves the project on a free local port, opens a headless
Edge (or Chrome) on tests/unit.html or tests/e2e.html, and waits for the page
to POST its results back. Nothing is installed and nothing leaves the machine.
If the browser exits before that, the run ends at once and lists the tests the
page had reported as finished.

A run that runs no test is not a pass: a filter that selects no test file fails
the suite. With `all --filter`, a suite the filter selects nothing from is
passed over, and the run fails only if no suite had anything to run.

Runs started at the same time take turns: only one headless browser runs at
once on the machine (tools/browser_slot.py), because several together can
starve it. A run that has to wait says so. Each run has its own port and its
own throwaway browser profile.

The browser draws the 3D scene on the processor, so it is kept to a quarter
of the cores, at normal priority: what it may take from the machine's other
work is limited by the number of cores, not by making it wait. Where the
processor has two kinds of core, it gets the frugal kind and the fast ones
stay free for whatever else the machine is doing. On Windows the run lives in
a job that the browser cannot leave: the job holds the priority, a watcher
keeps every process of the run on those cores, and the job ends with the run,
so a run that is cut off leaves no browser behind. On a machine with nothing
else to do, FOODMAP_BROWSER_CORES=0 lifts the limit on cores and the suites
run faster.
"""

from __future__ import annotations

import argparse
import contextlib
import functools
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from browser_slot import SlotTimeout, browser_slot  # noqa: E402

BROWSER_CANDIDATES = [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    "/usr/bin/microsoft-edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
]

# The whole e2e suite opens the app about 170 times: ten to twenty minutes on a
# quiet machine, far longer on a busy one.
DEFAULT_TIMEOUT = {"unit": 300, "e2e": 3600}

# A headless browser has no graphics card to draw with, so it draws the 3D
# scene on the processor, on every core it can get, for as long as the app is
# open, and its drawing process asks for raised priority as it starts.
#
# It is held at normal priority, no higher and no lower. Higher, it would go
# before the machine's other work. Lower, it gets nothing at all on cores that
# another program keeps busy: beside a render that filled the browser's four
# cores, a program start took 0.6 s at normal priority and 29 s below it, and
# test runs sat for most of an hour. A run that is starved also holds the one
# browser slot, so every run behind it waits too. At equal priority the
# system shares those cores and moves the other program's threads to idle
# ones. What the browser may take is capped by its cores (browser_core_mask).
BROWSER_PRIORITY = getattr(subprocess, "NORMAL_PRIORITY_CLASS", 0)


def _affinity_calls():
    """kernel32 with the affinity calls declared, and this process's handle."""
    import ctypes
    from ctypes import wintypes
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.GetCurrentProcess.restype = wintypes.HANDLE
    kernel32.GetProcessAffinityMask.argtypes = [wintypes.HANDLE, ctypes.POINTER(ctypes.c_size_t),
                                                ctypes.POINTER(ctypes.c_size_t)]
    kernel32.SetProcessAffinityMask.argtypes = [wintypes.HANDLE, ctypes.c_size_t]
    return kernel32, kernel32.GetCurrentProcess()


def usable_cores() -> list[int]:
    """The logical processors this process may run on, lowest first.

    Fewer than the machine has when whatever started this run was itself
    confined; the browser's cores are then chosen among those.
    """
    total = os.cpu_count() or 1
    if os.name == "nt":
        import ctypes
        try:
            kernel32, handle = _affinity_calls()
            mine, allowed = ctypes.c_size_t(), ctypes.c_size_t()
            if kernel32.GetProcessAffinityMask(handle, ctypes.byref(mine), ctypes.byref(allowed)) and mine.value:
                return [core for core in range(mine.value.bit_length()) if mine.value >> core & 1]
        except OSError:
            pass
    return list(range(total))


def efficiency_classes() -> dict[int, int]:
    """Which kind of core each logical processor is, as Windows reports it:
    0 for the most frugal kind, a higher number for a faster kind.

    Every core is 0 on a processor with one kind. Empty when the system does
    not say (not Windows, or the call failed); the cores then count as alike.
    """
    if os.name != "nt":
        return {}
    import ctypes
    import struct
    from ctypes import wintypes
    try:
        query = ctypes.WinDLL("kernel32", use_last_error=True).GetSystemCpuSetInformation
    except (OSError, AttributeError):
        return {}
    query.argtypes = [ctypes.c_void_p, wintypes.ULONG, ctypes.POINTER(wintypes.ULONG), wintypes.HANDLE,
                      wintypes.ULONG]
    query.restype = wintypes.BOOL
    needed = wintypes.ULONG(0)
    query(None, 0, ctypes.byref(needed), None, 0)
    if not needed.value:
        return {}
    buffer = ctypes.create_string_buffer(needed.value)
    if not query(buffer, needed.value, ctypes.byref(needed), None, 0):
        return {}
    raw = buffer.raw
    classes: dict[int, int] = {}
    offset = 0
    # One SYSTEM_CPU_SET_INFORMATION record per logical processor: its size and
    # type, then id, processor group, index in the group, core, cache, NUMA
    # node and efficiency class.
    while offset + 20 <= needed.value:
        size, kind, _id, group, index, _core, _cache, _numa, efficiency = struct.unpack_from(
            "<IIIHBBBBB", raw, offset)
        if size <= 0:
            break
        if kind == 0 and group == 0:
            classes[index] = efficiency
        offset += size
    return classes


def browser_core_mask() -> int:
    """The cores the browser may use, as an affinity mask; 0 means no limit.

    FOODMAP_BROWSER_CORES sets the number (0 = every core). The default is a
    quarter of the machine and at least two. Which ones: the most frugal kind
    of core first, so that the fast cores stay free for the machine's other
    work, and the lowest-numbered first within a kind.
    """
    total = os.cpu_count() or 1
    try:
        wanted = int(os.environ["FOODMAP_BROWSER_CORES"])
    except (KeyError, ValueError):
        wanted = max(2, total // 4)
    if wanted <= 0 or wanted >= total:
        return 0
    cores = usable_cores()
    if wanted >= len(cores):
        return 0
    kinds = efficiency_classes()
    chosen = sorted(cores, key=lambda core: (kinds.get(core, 0), core))[:wanted]
    return sum(1 << core for core in chosen)


@contextlib.contextmanager
def narrowed_to(mask: int):
    """Confine this process to the cores in `mask` for the length of the block.

    A process started inside the block inherits the limit, and so does most of
    what that process starts. Not all: a browser's drawing process comes up on
    every core, which is why a run goes into a job first (confine_this_run)
    and this is only what is left where a job cannot be had.
    Windows only; elsewhere, and when the limit cannot be set, nothing happens.
    """
    if not mask or os.name != "nt":
        yield
        return
    import ctypes
    kernel32, handle = _affinity_calls()
    before, allowed = ctypes.c_size_t(), ctypes.c_size_t()
    if not kernel32.GetProcessAffinityMask(handle, ctypes.byref(before), ctypes.byref(allowed)):
        yield
        return
    narrowed = mask & before.value
    if not narrowed or not kernel32.SetProcessAffinityMask(handle, narrowed):
        yield
        return
    try:
        yield
    finally:
        kernel32.SetProcessAffinityMask(handle, before.value)


# The Windows job this run lives in once a browser suite has started. It is
# never closed on purpose: closing it ends everything in it, this process
# included, and the system does that by itself when the process ends.
_RUN_JOB = None


def confine_this_run(mask: int) -> bool:
    """Put this process, and everything it starts from here on, into one Windows job.

    The job holds all of it at one priority (BROWSER_PRIORITY), whatever a
    process in it asks for: the browser's drawing process asks for raised
    priority as it starts, and what it inherits does not hold it back. The job
    also ends with this process, so a run that is cut off leaves no browser
    behind.

    The cores in `mask` (0 leaves the cores alone) are not a limit of the job,
    because a drawing process that is born onto fewer cores than the machine
    has stops drawing: it starts its threads on all of them and is refused.
    Narrowed just after it has started, it carries on. So a watcher puts each
    process of the job onto those cores as soon as it appears.

    Returns False where a job cannot be had (not Windows, or the system
    refuses); the browser then keeps only what it inherits.
    """
    global _RUN_JOB
    if _RUN_JOB is not None:
        return True
    if os.name != "nt":
        return False
    import ctypes
    from ctypes import wintypes

    class BasicLimits(ctypes.Structure):
        _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64),
                    ("LimitFlags", wintypes.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t),
                    ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", wintypes.DWORD),
                    ("Affinity", ctypes.c_size_t), ("PriorityClass", wintypes.DWORD),
                    ("SchedulingClass", wintypes.DWORD)]

    class IoCounters(ctypes.Structure):
        _fields_ = [(name, ctypes.c_uint64) for name in ("ReadOperations", "WriteOperations", "OtherOperations",
                                                         "ReadBytes", "WriteBytes", "OtherBytes")]

    class ExtendedLimits(ctypes.Structure):
        _fields_ = [("Basic", BasicLimits), ("Io", IoCounters), ("ProcessMemoryLimit", ctypes.c_size_t),
                    ("JobMemoryLimit", ctypes.c_size_t), ("PeakProcessMemoryUsed", ctypes.c_size_t),
                    ("PeakJobMemoryUsed", ctypes.c_size_t)]

    limit_priority, end_with_this_process, extended_limits = 0x20, 0x2000, 9
    try:
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.GetCurrentProcess.restype = wintypes.HANDLE
        kernel32.CreateJobObjectW.restype = wintypes.HANDLE
        kernel32.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
        kernel32.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
        kernel32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
        kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
        job = kernel32.CreateJobObjectW(None, None)
        if not job:
            return False
        limits = ExtendedLimits()
        limits.Basic.LimitFlags = limit_priority | end_with_this_process
        limits.Basic.PriorityClass = BROWSER_PRIORITY
        if not (kernel32.SetInformationJobObject(job, extended_limits, ctypes.byref(limits), ctypes.sizeof(limits))
                and kernel32.AssignProcessToJobObject(job, kernel32.GetCurrentProcess())):
            kernel32.CloseHandle(job)
            return False
    except (OSError, AttributeError):
        return False
    _RUN_JOB = job
    if mask:
        threading.Thread(target=_hold_to_cores, args=(job, mask), daemon=True).start()
    return True


def _hold_to_cores(job: int, mask: int) -> None:
    """For as long as this process lives: whatever in the job may use a core
    outside `mask` is put onto `mask`. This process itself is left alone."""
    import ctypes
    from ctypes import wintypes

    class ProcessIds(ctypes.Structure):
        _fields_ = [("Assigned", wintypes.DWORD), ("Listed", wintypes.DWORD), ("Ids", ctypes.c_size_t * 2048)]

    process_id_list, may_ask_and_set = 3, 0x1000 | 0x0200
    kernel32, _ = _affinity_calls()
    kernel32.QueryInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD,
                                                   ctypes.c_void_p]
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    own = os.getpid()
    while True:
        ids = ProcessIds()
        # A list that does not fit is still filled as far as it goes, so the answer is used either way.
        kernel32.QueryInformationJobObject(job, process_id_list, ctypes.byref(ids), ctypes.sizeof(ids), None)
        for pid in ids.Ids[:min(ids.Listed, len(ids.Ids))]:
            if pid == own:
                continue
            handle = kernel32.OpenProcess(may_ask_and_set, False, pid)
            if not handle:
                continue
            mine, allowed = ctypes.c_size_t(), ctypes.c_size_t()
            if kernel32.GetProcessAffinityMask(handle, ctypes.byref(mine), ctypes.byref(allowed)) and mine.value & ~mask:
                kernel32.SetProcessAffinityMask(handle, mask)
            kernel32.CloseHandle(handle)
        time.sleep(0.25)


def find_browser() -> str | None:
    override = os.environ.get("FOODMAP_TEST_BROWSER")
    if override and os.path.isfile(override):
        return override
    for path in BROWSER_CANDIDATES:
        if os.path.isfile(path):
            return path
    return None


class TestServer(ThreadingHTTPServer):
    """Static server for the test pages.

    One app load opens 60 to 100 connections at once. With Python's default
    listen backlog of 5, Windows refuses some of them on a busy machine and a
    module, style sheet or data file goes missing at random: the app "could
    not load", or a unit test's fetch fails. A deep backlog removes that.
    """

    request_queue_size = 512
    daemon_threads = True

    def handle_error(self, request, client_address):
        # A page that is closed in mid-download aborts its connections. That is
        # expected (a test closing the app, the driver throwing a load away)
        # and not worth a traceback per request in the middle of the results.
        if isinstance(sys.exc_info()[1], ConnectionError):
            return
        super().handle_error(request, client_address)


def test_files(suite: str, name_filter: str) -> list[str]:
    """The test files of a browser suite that the filter selects, as the test page will be given them."""
    folder = os.path.join(ROOT, "tests", suite)
    files = []
    if suite in ("unit", "e2e") and os.path.isdir(folder):
        files = sorted(f for f in os.listdir(folder) if f.endswith(".test.js"))
    if name_filter:
        files = [f for f in files if name_filter.lower() in f.lower()]
    return files


class Collector:
    def __init__(self, name_filter: str, verbose: bool):
        self.filter = name_filter
        self.verbose = verbose
        self.results = None
        self.done = threading.Event()
        self.page_requested = threading.Event()
        # The page reports its results once, at the end. The line it sends after
        # each test is kept, so a run whose browser dies can still say how far it got.
        self.lines: list[str] = []
        self.last_request = time.monotonic()


def make_handler(collector: Collector):
    class Handler(SimpleHTTPRequestHandler):
        def log_message(self, *args):  # keep the console for test output
            pass

        def end_headers(self):
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
            super().end_headers()

        def _json(self, payload, status=200):
            body = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            collector.last_request = time.monotonic()
            url = urlparse(self.path)
            if url.path == "/__tests":
                suite = (parse_qs(url.query).get("dir") or ["unit"])[0]
                self._json(test_files(suite, collector.filter))
                return
            if url.path in ("/tests/unit.html", "/tests/e2e.html"):
                collector.page_requested.set()
            super().do_GET()

        def do_POST(self):
            collector.last_request = time.monotonic()
            length = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(length) if length else b""
            url = urlparse(self.path)
            if url.path == "/__log":
                line = raw.decode("utf-8", "replace")
                collector.lines.append(line)
                if collector.verbose:
                    print("   " + line, flush=True)
                self._json({"ok": True})
                return
            if url.path == "/__results":
                try:
                    collector.results = json.loads(raw.decode("utf-8"))
                except Exception as exc:  # noqa: BLE001
                    collector.results = {"results": [], "fatal": f"unreadable results: {exc}"}
                self._json({"ok": True})
                collector.done.set()
                return
            self._json({"error": "not found"}, 404)

    return functools.partial(Handler, directory=ROOT)


def kill_tree(proc: subprocess.Popen) -> None:
    if proc.poll() is not None:
        return
    if os.name == "nt":
        subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
    else:
        proc.terminate()
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()


def _processes_in_run_job() -> int | None:
    """How many processes the run's job holds, this one included; None without a job."""
    if _RUN_JOB is None or os.name != "nt":
        return None
    import ctypes
    from ctypes import wintypes

    class Accounting(ctypes.Structure):
        _fields_ = [("TotalUserTime", ctypes.c_int64), ("TotalKernelTime", ctypes.c_int64),
                    ("ThisPeriodTotalUserTime", ctypes.c_int64), ("ThisPeriodTotalKernelTime", ctypes.c_int64),
                    ("TotalPageFaultCount", wintypes.DWORD), ("TotalProcesses", wintypes.DWORD),
                    ("ActiveProcesses", wintypes.DWORD), ("TotalTerminatedProcesses", wintypes.DWORD)]

    try:
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.QueryInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p,
                                                       wintypes.DWORD, ctypes.c_void_p]
        info = Accounting()
        if not kernel32.QueryInformationJobObject(_RUN_JOB, 1, ctypes.byref(info), ctypes.sizeof(info), None):
            return None
    except (OSError, AttributeError):
        return None
    return info.ActiveProcesses


# A browser whose own process has exited may leave a helper behind for a while;
# with no request from the page for this long it is taken to be gone too.
QUIET_AFTER_EXIT = 30.0


def browser_gone(proc: subprocess.Popen, collector: Collector) -> bool:
    """The browser started for the page has ended: its process has exited, and nothing of it is left in the
    run's job (or, where there is no job, nothing has reached the test server for a while)."""
    if proc.poll() is None:
        return False
    if _processes_in_run_job() == 1:
        return True
    return time.monotonic() - collector.last_request > QUIET_AFTER_EXIT


def report_lines_so_far(suite: str, collector: Collector) -> None:
    """What the page said about each test before it stopped reporting."""
    lines = list(collector.lines)
    if not lines:
        print(f"[{suite}] no test had finished")
        return
    failed = [line for line in lines if line.startswith("FAIL")]
    print(f"[{suite}] {len(lines)} tests had finished before that, {len(failed)} of them failed:")
    for line in failed:
        print(f"         x {line[4:].strip()}")
    print(f"[{suite}] last one finished: {lines[-1]}")


def run_browser_suite(suite: str, name_filter: str, timeout: int, verbose: bool) -> bool | None:
    """True or False for a suite that ran; None when no test file is selected, so nothing was run."""
    if not test_files(suite, name_filter):
        print(f"[{suite}] no test file in tests/{suite}" + (f" matches '{name_filter}'" if name_filter else ""))
        return None
    browser = find_browser()
    if not browser:
        print(f"[{suite}] no Edge/Chrome found; set FOODMAP_TEST_BROWSER to a browser executable")
        return False
    # The wait for a slot is not part of the suite's own time limit.
    try:
        with browser_slot(suite):
            return serve_and_run(browser, suite, name_filter, timeout, verbose)
    except SlotTimeout as exc:
        print(f"[{suite}] {exc}")
        return False


def serve_and_run(browser: str, suite: str, name_filter: str, timeout: int, verbose: bool) -> bool:
    collector = Collector(name_filter, verbose)
    server = TestServer(("127.0.0.1", 0), make_handler(collector))
    port = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{port}/tests/{suite}.html"
    started = time.time()
    finished = False
    gone = False
    # From here on the run is in a job that the browser cannot leave. Where the
    # system refuses one, the two limits below are what is left: the browser is
    # started on few cores at normal priority, and its drawing process drops both.
    confine_this_run(browser_core_mask())
    try:
        # A freshly started headless browser occasionally never opens the page
        # (seen when one run starts right after another exits). Detect that
        # early and relaunch instead of waiting out the whole timeout.
        for attempt in range(1, 4):
            profile = tempfile.mkdtemp(prefix="foodmap-test-")
            cmd = [
                browser, "--headless=new", "--disable-gpu", "--enable-unsafe-swiftshader",
                "--no-first-run", "--no-default-browser-check", "--mute-audio",
                "--window-size=1400,900", f"--user-data-dir={profile}", url,
            ]
            with narrowed_to(browser_core_mask()):
                proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                        creationflags=BROWSER_PRIORITY)
            try:
                if collector.page_requested.wait(timeout=45):
                    # In short steps, so that a browser that dies frees the machine's
                    # only browser slot at once instead of at the end of the time limit.
                    deadline = time.monotonic() + timeout
                    while not collector.done.wait(timeout=0.5):
                        if time.monotonic() >= deadline:
                            break
                        if browser_gone(proc, collector):
                            gone = True
                            break
                    finished = collector.done.is_set()
                    break
                print(f"[{suite}] browser did not open the test page (attempt {attempt} of 3); relaunching")
            finally:
                kill_tree(proc)
                shutil.rmtree(profile, ignore_errors=True)
    finally:
        server.shutdown()
    elapsed = time.time() - started

    if not finished or collector.results is None:
        if gone:
            print(f"[{suite}] the browser exited after {elapsed:.0f}s, before the page reported its results")
        else:
            print(f"[{suite}] TIMEOUT after {timeout}s with no results "
                  f"(a test page that never finishes, or the browser failed to start)")
        report_lines_so_far(suite, collector)
        return False

    data = collector.results
    results = data.get("results", [])
    failed = [r for r in results if not r.get("ok")]
    by_file: dict[str, list] = {}
    for r in results:
        by_file.setdefault(r.get("file", "?"), []).append(r)
    for file, rows in by_file.items():
        bad = [r for r in rows if not r.get("ok")]
        mark = "FAIL" if bad else "ok  "
        print(f"[{suite}] {mark} {file}: {len(rows) - len(bad)}/{len(rows)}")
        for r in bad:
            print(f"         x {r.get('name')}")
            for line in str(r.get("error", "")).splitlines()[:12]:
                print(f"             {line}")
    if data.get("fatal"):
        print(f"[{suite}] FATAL: {data['fatal']}")
    if not results and not data.get("fatal"):
        # the files were there, so a page that ran nothing is broken, not finished
        print(f"[{suite}] the page ran no test" + (f" from the files matching '{name_filter}'" if name_filter else ""))
    print(f"[{suite}] {len(results) - len(failed)} passed, {len(failed)} failed, {elapsed:.1f}s")
    return bool(results) and not failed and not data.get("fatal")


# What pytest's exit status means when no test was selected.
PYTEST_NOTHING_SELECTED = 5


def run_data_suite(name_filter: str) -> bool | None:
    """True or False for tests that ran; None when the filter selects none, so nothing was run.

    The filter picks test files by name, as it does for the browser suites; when
    no file name contains it, it is handed to pytest as -k and picks tests by name.
    """
    tests_dir = os.path.join(ROOT, "tests")
    py_tests = sorted(f for f in os.listdir(tests_dir)) if os.path.isdir(tests_dir) else []
    py_tests = [f for f in py_tests if f.startswith("test_") and f.endswith(".py")]
    if not py_tests:
        print("[data] no tests/test_*.py files")
        return None
    # -rs: a data test that is waiting for a patch says so in its skip reason.
    cmd = [sys.executable, "-X", "utf8", "-m", "pytest", "-q", "-rs", "-p", "no:cacheprovider"]
    named = [f for f in py_tests if name_filter and name_filter.lower() in f.lower()]
    if named:
        cmd += [os.path.join("tests", f) for f in named]
    else:
        cmd += ["tests"] + (["-k", name_filter] if name_filter else [])
    print("[data] " + " ".join(cmd[1:]))
    code = subprocess.run(cmd, cwd=ROOT, check=False).returncode
    if code == PYTEST_NOTHING_SELECTED:
        print(f"[data] no data test matches '{name_filter}'" if name_filter else "[data] no data test was collected")
        return None
    return code == 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("suite", nargs="?", default="all", choices=["unit", "e2e", "data", "all"])
    parser.add_argument("--filter", default="",
                        help="only run test files whose name contains this text (for the data suite, when no file "
                             "name does, the tests whose name does)")
    parser.add_argument("--timeout", type=int, default=0, help="seconds to wait for a browser suite")
    parser.add_argument("--verbose", action="store_true", help="print progress lines sent by the test page")
    args = parser.parse_args(argv)

    suites = ["data", "unit", "e2e"] if args.suite == "all" else [args.suite]
    ok = True
    ran = 0
    for suite in suites:
        if suite == "data":
            outcome = run_data_suite(args.filter)
        else:
            outcome = run_browser_suite(suite, args.filter, args.timeout or DEFAULT_TIMEOUT[suite], args.verbose)
        if outcome is None:
            # "all --filter scoring" selects JS files only: a suite the filter selects
            # nothing from is no failure there, but a run that ran nothing is no pass.
            if not (args.suite == "all" and args.filter):
                ok = False
            continue
        ran += 1
        ok = outcome and ok
    if not ran:
        print("nothing was run" + (f": no test matches '{args.filter}'" if args.filter else ""))
        ok = False
    print("RESULT: " + ("PASS" if ok else "FAIL"))
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
