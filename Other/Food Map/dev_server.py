"""Tiny static dev server for the Food Map project.

Serves this folder over HTTP with caching disabled, so file edits show up on a
normal reload without a hard refresh.

When the keto cookbook ("The Keto Bread & Pasta Book.html") sits next to this
folder, the app is served one level down, at /<this folder>/, with the
cookbook beside it at the top level. That is the layout of the published
site, so the app's link to the cookbook (../The Keto Bread & Pasta Book.html)
works locally too. Addresses written for the app at the top level
(/, /index.html, /src/main.js) are redirected to where they live now.

By default opens the app in your browser. Pass --no-browser to skip.

Usage:
    python dev_server.py                # http://localhost:8000, opens browser
    python dev_server.py --port 8080
    python dev_server.py --no-browser
    python dev_server.py --host 0.0.0.0 --port 8000   # LAN access from phone
    python dev_server.py --open index.html            # path inside this folder to open
"""

from __future__ import annotations

import argparse
import functools
import os
import posixpath
import socket
import sys
import threading
import webbrowser
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote, unquote, urlsplit

COOKBOOK = "The Keto Bread & Pasta Book.html"


class DevHandler(SimpleHTTPRequestHandler):
    """Static files with no-cache headers.

    Without the headers the browser will happily cache ES module files and
    you'll spend ten minutes wondering why your last edit "didn't apply."
    """

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    # Quieter logs: one line per request, without the timestamp.
    def log_message(self, format: str, *args) -> None:  # type: ignore[override]
        sys.stderr.write(f"  {self.address_string()}  {format % args}\n")

    def send_head(self):
        mount = self.server.mount
        if mount:
            url = urlsplit(self.path)
            path = posixpath.normpath("/" + unquote(url.path).lstrip("/"))
            app_prefix = "/" + mount
            in_app = path == app_prefix or path.startswith(app_prefix + "/")
            # The parent folder is the server root here, but only the app and
            # the cookbook are meant to be reachable; anything else that
            # lives next to them stays private, also with --host 0.0.0.0.
            if not in_app and path != "/" + COOKBOOK:
                location = self._moved_to(url, path)
                if location is None:
                    self.send_error(HTTPStatus.NOT_FOUND, "File not found")
                    return None
                self.send_response(HTTPStatus.FOUND)
                self.send_header("Location", location)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return None
        return super().send_head()

    def _moved_to(self, url, path: str) -> str | None:
        """Where an address written for the app at the top level lives now.

        None when it names nothing inside the app folder.
        """
        target = "/" + self.server.mount + ("/" if path == "/" else path)
        if url.path.endswith("/") and not target.endswith("/"):
            target += "/"
        if path != "/" and not os.path.exists(self.translate_path(quote(target))):
            return None
        return quote(target) + (("?" + url.query) if url.query else "")


class DevServer(ThreadingHTTPServer):
    """One thread per connection.

    A browser fetches the app's sixty-odd modules over several connections at
    once and may hold one open without sending anything. A server that
    handles a single connection at a time waits on that idle one, the other
    requests are refused or stall, and the page never gets past its spinner.
    """

    # On Windows SO_REUSEADDR lets a second server bind a port that is already
    # being listened on, so two dev servers would silently share it. Leaving
    # it off there makes the second one fail with a clear message; elsewhere
    # it is what allows a quick restart on the same port.
    allow_reuse_address = os.name != "nt"

    # Connections waiting to be accepted. The default of 5 is fewer than the
    # six a browser opens at once, and each request is its own connection, so
    # on a busy machine the overflow was refused and that file never loaded.
    request_queue_size = 128

    def __init__(self, address, app_dir: str, mount: str = ""):
        """`mount` is the folder name the app is served under, or "" to serve
        the app at the top level."""
        self.app_dir = app_dir
        self.mount = mount
        root = os.path.dirname(app_dir) if mount else app_dir
        super().__init__(address, functools.partial(DevHandler, directory=root))


def find_mount(app_dir: str) -> str:
    """The folder name to serve the app under when the cookbook is next to
    it, else ""."""
    name = os.path.basename(app_dir)
    if name and os.path.isfile(os.path.join(os.path.dirname(app_dir), COOKBOOK)):
        return name
    return ""


def _lan_ip() -> str | None:
    """Best-effort guess of this host's LAN IP (for phone testing)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except OSError:
        return None
    finally:
        s.close()


def _open_browser(url: str, delay: float = 0.4) -> None:
    """Open url in a new browser tab shortly after the server starts."""
    threading.Timer(delay, lambda: webbrowser.open_new_tab(url)).start()


def main() -> int:
    parser = argparse.ArgumentParser(description="Food Map dev server")
    parser.add_argument("--host", default="127.0.0.1", help="bind host (default 127.0.0.1; use 0.0.0.0 for LAN)")
    parser.add_argument("--port", type=int, default=8000, help="bind port (default 8000)")
    parser.add_argument("--no-browser", action="store_true", help="don't open a browser tab on start")
    parser.add_argument("--open", default="index.html", help="path inside this folder to open in the browser (default index.html)")
    args = parser.parse_args()

    here = os.path.dirname(os.path.abspath(__file__))
    mount = find_mount(here)

    try:
        httpd = DevServer((args.host, args.port), here, mount)
    except OSError as e:
        print(f"Could not bind {args.host}:{args.port}: {e}", file=sys.stderr)
        return 1

    port = httpd.server_address[1]
    base = f"/{quote(mount)}/" if mount else "/"
    # Quote what a URL cannot carry (spaces), keep what gives a URL its
    # meaning (query and fragment), so --open "index.html#x" still works.
    page = base + quote(args.open.lstrip("/"), safe="/?#=&%+,:;@~!$'()*")
    local_url = f"http://localhost:{port}{page}"

    print("Food Map dev server")
    print(f"  serving:  {here}")
    print(f"  local:    {local_url}")
    if mount:
        print(f"  cookbook: http://localhost:{port}/{quote(COOKBOOK)}")
    if args.host == "0.0.0.0":
        ip = _lan_ip()
        if ip:
            print(f"  LAN:      http://{ip}:{port}{page}")
    print("  Ctrl+C to stop\n")

    if not args.no_browser:
        _open_browser(local_url)

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
