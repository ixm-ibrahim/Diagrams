"""dev_server.py: the two folder layouts, what stays private, and serving
several connections at once.

Each test starts the server on a free local port against a throwaway folder
and shuts it down again; nothing here touches the real project files except
the last test, which only reads them.
"""

from __future__ import annotations

import http.client
import importlib.util
import os
import socket
import sys
import threading
from urllib.parse import quote

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _load_dev_server():
    spec = importlib.util.spec_from_file_location("food_map_dev_server", os.path.join(ROOT, "dev_server.py"))
    module = importlib.util.module_from_spec(spec)
    # Importing it must not leave a __pycache__ folder in the project root.
    previous = sys.dont_write_bytecode
    sys.dont_write_bytecode = True
    try:
        spec.loader.exec_module(module)
    finally:
        sys.dont_write_bytecode = previous
    return module


dev_server = _load_dev_server()
COOKBOOK = dev_server.COOKBOOK


class Running:
    """The dev server on a free port, in a background thread."""

    def __init__(self, app_dir: str):
        self.mount = dev_server.find_mount(app_dir)
        self.httpd = dev_server.DevServer(("127.0.0.1", 0), app_dir, self.mount)
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def request(self, path: str, method: str = "GET"):
        """One request, redirects not followed: (status, headers, body)."""
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=15)
        try:
            conn.request(method, path)
            res = conn.getresponse()
            return res.status, {k.lower(): v for k, v in res.getheaders()}, res.read()
        finally:
            conn.close()

    def close(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join(timeout=10)


def _write(path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    # Bytes, so the content served is exactly this on every platform.
    path.write_bytes(text.encode("utf-8"))


@pytest.fixture
def project(tmp_path):
    """A stand-in project folder with a space in its name, like the real one."""
    app = tmp_path / "Other" / "My App"
    _write(app / "index.html", "<!doctype html><title>stand-in app</title>")
    _write(app / "src" / "main.js", "export const answer = 42;\n")
    _write(app.parent / "private.txt", "not for serving")
    _write(app.parent / "Neighbour" / "notes.txt", "not for serving either")
    return app


@pytest.fixture
def serve():
    started = []

    def start(app_dir) -> Running:
        running = Running(str(app_dir))
        started.append(running)
        return running

    yield start
    for running in started:
        running.close()


def test_the_app_is_at_the_top_level_when_there_is_no_cookbook(project, serve):
    assert dev_server.find_mount(str(project)) == ""
    server = serve(project)

    status, headers, body = server.request("/index.html")
    assert status == 200 and b"stand-in app" in body
    assert "no-store" in headers["cache-control"], "edits must show on a plain reload"
    assert server.request("/")[0] == 200
    assert server.request("/src/main.js")[2] == b"export const answer = 42;\n"
    assert server.request("/missing.js")[0] == 404
    # The folder above the app is out of reach.
    assert server.request("/../private.txt")[0] == 404
    assert server.request("/%2e%2e/private.txt")[0] == 404


def test_with_the_cookbook_next_door_the_app_is_one_level_down(project, serve):
    _write(project.parent / COOKBOOK, "<!doctype html><title>cookbook</title>")
    assert dev_server.find_mount(str(project)) == "My App"
    server = serve(project)
    app = "/" + quote("My App")

    status, headers, body = server.request(f"{app}/index.html")
    assert status == 200 and b"stand-in app" in body
    assert "no-store" in headers["cache-control"]
    assert server.request(f"{app}/src/main.js")[0] == 200
    assert server.request(f"{app}/index.html", method="HEAD")[0] == 200

    # The link the app uses (../<cookbook>) resolves to this address.
    status, _, body = server.request("/" + quote(COOKBOOK))
    assert status == 200 and b"cookbook" in body
    assert server.request(f"{app}/../" + quote(COOKBOOK))[0] == 200


def test_addresses_written_for_the_top_level_are_redirected(project, serve):
    _write(project.parent / COOKBOOK, "<!doctype html><title>cookbook</title>")
    server = serve(project)
    app = "/" + quote("My App")

    for old, new in [
        ("/", f"{app}/"),
        ("/index.html", f"{app}/index.html"),
        ("/src/main.js", f"{app}/src/main.js"),
        ("/src/", f"{app}/src/"),
        ("/index.html?probe=1", f"{app}/index.html?probe=1"),
    ]:
        status, headers, _ = server.request(old)
        assert status == 302, old
        assert headers["location"] == new, old
        assert server.request(new)[0] == 200, new

    assert server.request("/no-such-file.js")[0] == 404


def test_only_the_app_and_the_cookbook_are_reachable(project, serve):
    _write(project.parent / COOKBOOK, "<!doctype html><title>cookbook</title>")
    server = serve(project)
    app = "/" + quote("My App")

    for path in [
        "/private.txt",
        "/Neighbour/notes.txt",
        "/Neighbour/",
        f"{app}/../private.txt",
        f"{app}/../Neighbour/notes.txt",
        "/%2e%2e/private.txt",
    ]:
        status, _, body = server.request(path)
        assert status == 404, path
        assert b"not for serving" not in body, path

    # A backslash is not a path separator in a URL. The stock handler drops
    # such a component and answers for the app folder itself; what matters
    # is that the file above it is never what comes back.
    path = f"{app}/..%5Cprivate.txt"
    for _ in range(3):
        status, headers, body = server.request(path)
        assert b"not for serving" not in body, path
        if status not in (301, 302):
            break
        path = headers["location"]
    assert status in (200, 404), path


def test_an_idle_connection_does_not_hold_up_the_others(project, serve):
    server = serve(project)
    # A browser may open a connection and send nothing on it for a while.
    idle = socket.create_connection(("127.0.0.1", server.port), timeout=15)
    try:
        assert server.request("/index.html")[0] == 200
        assert server.request("/src/main.js")[0] == 200
    finally:
        idle.close()


def test_many_requests_at_once_all_succeed(project, serve):
    server = serve(project)
    results: list[int] = []
    errors: list[BaseException] = []

    def fetch() -> None:
        try:
            results.append(server.request("/src/main.js")[0])
        except BaseException as exc:  # noqa: BLE001 - reported below
            errors.append(exc)

    threads = [threading.Thread(target=fetch) for _ in range(60)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)
    assert not errors, errors[:3]
    assert results == [200] * 60


def test_connections_that_arrive_in_a_burst_wait_instead_of_being_refused(project):
    # Listening, but with nothing accepting: every connection made now has to
    # fit in the listen queue. With Python's default queue of 5 the sixth is
    # refused, which is how a page load on a busy machine used to lose files.
    assert dev_server.DevServer.request_queue_size >= 128
    httpd = dev_server.DevServer(("127.0.0.1", 0), str(project))
    waiting: list[socket.socket] = []
    try:
        for _ in range(100):
            waiting.append(socket.create_connection(("127.0.0.1", httpd.server_address[1]), timeout=10))
    finally:
        for conn in waiting:
            conn.close()
        # Not shutdown(): that waits for a serve_forever() that never ran.
        httpd.server_close()
    assert len(waiting) == 100


def test_the_real_project_serves_the_app_and_its_vendored_library():
    running = Running(ROOT)
    try:
        base = f"/{quote(running.mount)}" if running.mount else ""
        cookbook_next_door = os.path.isfile(os.path.join(os.path.dirname(ROOT), COOKBOOK))
        assert bool(running.mount) == cookbook_next_door
        status, _, body = running.request(f"{base}/index.html")
        assert status == 200 and b"<title>Food Map</title>" in body
        assert running.request(f"{base}/src/vendor/three.module.js", method="HEAD")[0] == 200
        if cookbook_next_door:
            assert running.request("/" + quote(COOKBOOK), method="HEAD")[0] == 200
            status, headers, _ = running.request("/")
            assert status == 302 and headers["location"] == f"{base}/"
    finally:
        running.close()
