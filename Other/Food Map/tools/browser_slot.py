"""One headless browser at a time on this machine, first come first served.

    from browser_slot import browser_slot
    with browser_slot("e2e"):
        ...start the browser, wait for it, close it...

    python -X utf8 tools/browser_slot.py -- <command that starts a browser> [its arguments]

A headless browser that draws the 3D scene in software is the heaviest thing
the test tools start. Several at once, from several terminals or from several
copies of the project, can starve the whole machine, so every tool that starts
one takes a slot first and waits its turn while the slots are taken.

    FOODMAP_BROWSER_SLOTS       how many may run at once (default 1; 0 = no limit)
    FOODMAP_BROWSER_SLOT_WAIT   longest wait for a slot in seconds (default 7200)

The slots are lock files in the system temp folder, so every copy of the
project shares them. The operating system frees a lock when the process that
holds it ends, however it ends: a killed run cannot leave a slot taken.

Waiting runs are served in the order they arrived. Each one keeps a ticket, a
locked file whose name is its arrival time, in a queue folder beside the lock
files, and takes a free slot only when no run with an older ticket is still
waiting. A ticket whose owner has died is no longer locked, and the next run
that looks at it clears it away.
"""

from __future__ import annotations

import contextlib
import os
import subprocess
import sys
import tempfile
import time

# Set in the environment of a command started through this file's command
# line, so that a tool inside it which asks for a slot of its own does not
# wait for the one its parent is holding.
HELD_ENV = "FOODMAP_BROWSER_SLOT_HELD"

DEFAULT_SLOTS = 1
DEFAULT_WAIT = 7200
POLL_SECONDS = 1.0
REPORT_EVERY = 60
TICKET_SUFFIX = ".ticket"


class SlotTimeout(RuntimeError):
    """No slot came free within the allowed wait."""


def slot_count() -> int:
    try:
        return max(0, int(os.environ.get("FOODMAP_BROWSER_SLOTS", DEFAULT_SLOTS)))
    except ValueError:
        return DEFAULT_SLOTS


def max_wait() -> float:
    try:
        return max(0.0, float(os.environ.get("FOODMAP_BROWSER_SLOT_WAIT", DEFAULT_WAIT)))
    except ValueError:
        return float(DEFAULT_WAIT)


def slot_dir() -> str:
    return os.environ.get("FOODMAP_BROWSER_SLOT_DIR") or os.path.join(tempfile.gettempdir(), "foodmap-browser-slots")


def queue_dir() -> str:
    return os.path.join(slot_dir(), "queue")


def _try_lock(handle) -> bool:
    try:
        if os.name == "nt":
            import msvcrt
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        return True
    except OSError:
        return False


def _unlock(handle) -> None:
    try:
        if os.name == "nt":
            import msvcrt
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
    except OSError:
        pass


def _try_take(count: int):
    """Lock the first free slot file and return its open handle, or None."""
    folder = slot_dir()
    os.makedirs(folder, exist_ok=True)
    for index in range(count):
        path = os.path.join(folder, f"slot-{index}.lock")
        try:
            # "a+" creates the file without emptying one that another process
            # has locked; the lock covers its first byte, which need not exist.
            handle = open(path, "a+b")
        except OSError:
            continue
        if _try_lock(handle):
            return handle
        handle.close()
    return None


class _Ticket:
    """A place in the queue: a locked file whose name sorts by arrival time."""

    def __init__(self):
        folder = queue_dir()
        os.makedirs(folder, exist_ok=True)
        self.name = f"{time.time_ns():020d}-{os.getpid()}{TICKET_SUFFIX}"
        self.path = os.path.join(folder, self.name)
        self.handle = open(self.path, "a+b")
        # Nobody else has this name, so the lock cannot be refused; if the
        # file system will not lock at all, the ticket simply looks abandoned
        # to the others and this run loses its place, nothing worse.
        _try_lock(self.handle)

    def ahead(self) -> int:
        """How many runs that arrived earlier are still waiting.

        Clears away the tickets of runs that are gone on the way.
        """
        waiting = 0
        try:
            names = sorted(os.listdir(queue_dir()))
        except OSError:
            return 0
        for name in names:
            if not name.endswith(TICKET_SUFFIX) or name >= self.name:
                continue
            path = os.path.join(queue_dir(), name)
            try:
                other = open(path, "a+b")
            except OSError:
                continue  # removed between the listing and now
            if _try_lock(other):
                # Not locked: its owner is gone, or has just taken a slot.
                _unlock(other)
                other.close()
                with contextlib.suppress(OSError):
                    os.remove(path)
            else:
                other.close()
                waiting += 1
        return waiting

    def close(self) -> None:
        _unlock(self.handle)
        self.handle.close()
        with contextlib.suppress(OSError):
            os.remove(self.path)


@contextlib.contextmanager
def browser_slot(who: str = "browser", announce=None):
    """Hold a slot for the length of the block; wait in line for one if none is free.

    `announce` receives the progress lines (default: print). Raises
    SlotTimeout when the wait runs out.
    """
    count = slot_count()
    if count == 0 or os.environ.get(HELD_ENV):
        yield
        return
    say = announce or (lambda line: print(line, flush=True))
    started = time.monotonic()
    reported = None
    limit = max_wait()
    ticket = _Ticket()
    try:
        while True:
            ahead = ticket.ahead()
            handle = _try_take(count) if ahead == 0 else None
            if handle is not None:
                break
            waited = time.monotonic() - started
            if waited >= limit:
                raise SlotTimeout(f"no free browser slot after {int(waited)} s "
                                  f"(other test runs are using the browser; FOODMAP_BROWSER_SLOTS={count})")
            if reported is None or waited - reported >= REPORT_EVERY:
                queue = f"{ahead} waiting ahead of this run" if ahead else "next in line"
                say(f"[{who}] waiting for a free browser slot ({int(waited)} s so far; {queue}; "
                    f"another test run is using the browser)")
                reported = waited
            time.sleep(POLL_SECONDS)
    finally:
        ticket.close()
    if reported is not None:
        say(f"[{who}] got a browser slot after {int(time.monotonic() - started)} s")
    try:
        yield
    finally:
        _unlock(handle)
        handle.close()


def main(argv: list[str]) -> int:
    if "--" not in argv or argv.index("--") == len(argv) - 1:
        print(__doc__)
        return 2
    command = argv[argv.index("--") + 1:]
    try:
        with browser_slot("browser"):
            env = dict(os.environ)
            env[HELD_ENV] = "1"
            return subprocess.run(command, env=env, check=False).returncode
    except SlotTimeout as exc:
        print(f"[browser] {exc}")
        return 3
    except FileNotFoundError:
        print(f"[browser] command not found: {command[0]}")
        return 127


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
