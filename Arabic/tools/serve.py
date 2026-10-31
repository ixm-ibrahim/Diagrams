"""No-cache dev server with rebuild on change, reachable from a phone over LAN.

    python -I -X utf8 Arabic/tools/serve.py                  # http://localhost:8000/Arabic/map/
    python -I -X utf8 Arabic/tools/serve.py --host 0.0.0.0   # LAN (allow it once in the Windows Firewall prompt)
    python -I -X utf8 Arabic/tools/serve.py --port 8080 --no-browser

The web root is ``docs/`` so the URL path matches GitHub Pages
(``/Diagrams/Arabic/map/`` there, ``/Arabic/map/`` here). A poll thread checks
the mtimes under ``content/``, ``data/``, ``templates/`` and ``static/`` once a
second and rebuilds in process; a content error is printed and the last good
output keeps being served.
"""

from __future__ import annotations

import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import argparse
import socket
import threading
import time
import traceback
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import build

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
DOCS = ROOT.parent / "docs"
WATCH = ("content", "data", "templates", "static")
POLL_SECONDS = 1.0


class NoCacheHandler(SimpleHTTPRequestHandler):
    """Static files with caching disabled, so an edit shows on a plain reload."""

    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".json": "application/json", ".woff2": "font/woff2"}

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def log_message(self, format: str, *args) -> None:  # noqa: A002 - signature fixed by the base class
        sys.stderr.write(f"  {self.address_string()}  {format % args}\n")


def snapshot(root: Path) -> dict[str, float]:
    state: dict[str, float] = {}
    for folder in WATCH:
        base = root / folder
        if not base.is_dir():
            continue
        for p in base.rglob("*"):
            if p.is_file() and "__pycache__" not in p.parts:
                try:
                    state[p.as_posix()] = p.stat().st_mtime
                except OSError:
                    pass
    return state


def rebuild(out: Path, root: Path) -> bool:
    started = time.perf_counter()
    try:
        build.build(out, root=root, strict=True, quiet=True)
    except build.BuildError as exc:
        print(f"build failed: {exc}; serving the last good output")
        return False
    except Exception:  # noqa: BLE001 - a template bug must not kill the server
        print("build crashed; serving the last good output")
        traceback.print_exc()
        return False
    print(f"rebuilt in {time.perf_counter() - started:.2f} s")
    return True


def watch(out: Path, root: Path, stop: threading.Event) -> None:
    last = snapshot(root)
    while not stop.wait(POLL_SECONDS):
        now = snapshot(root)
        if now != last:
            changed = sorted(set(now) ^ set(last)) + sorted(k for k in now if k in last and now[k] != last[k])
            print(f"change: {Path(changed[0]).name}" + (f" (+{len(changed) - 1})" if len(changed) > 1 else ""))
            last = now
            rebuild(out, root)


def lan_ip() -> str | None:
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except OSError:
        return None
    finally:
        s.close()


def main() -> int:
    ap = argparse.ArgumentParser(description="Arabic Map dev server")
    ap.add_argument("--host", default="127.0.0.1", help="bind host (default 127.0.0.1; 0.0.0.0 for LAN)")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--open", default="Arabic/map/", help="path under docs/ to open (default Arabic/map/)")
    ap.add_argument("--no-build", action="store_true", help="serve without an initial build")
    args = ap.parse_args()

    out = build.DEFAULT_OUT
    if not args.no_build:
        rebuild(out, ROOT)
    DOCS.mkdir(parents=True, exist_ok=True)

    try:
        httpd = ThreadingHTTPServer((args.host, args.port), partial(NoCacheHandler, directory=str(DOCS)))
    except OSError as exc:
        print(f"could not bind {args.host}:{args.port}: {exc}", file=sys.stderr)
        return 1

    local = f"http://localhost:{args.port}/{args.open.lstrip('/')}"
    print("Arabic Map dev server")
    print(f"  serving:  {DOCS}")
    print(f"  local:    {local}")
    if args.host == "0.0.0.0":
        ip = lan_ip()
        if ip:
            print(f"  LAN:      http://{ip}:{args.port}/{args.open.lstrip('/')}   (phone on the same Wi-Fi)")
    print(f"  watching: {', '.join(WATCH)} under {ROOT}")
    print("  Ctrl+C to stop\n")

    stop = threading.Event()
    threading.Thread(target=watch, args=(out, ROOT, stop), daemon=True).start()
    if not args.no_browser:
        threading.Timer(0.4, lambda: webbrowser.open_new_tab(local)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nstopped")
    finally:
        stop.set()
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    raise SystemExit(main())
