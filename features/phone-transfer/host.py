"""Optional LAN gateway for ToolCEO Phone Transfer.

The core backend remains bound to loopback. This small host exposes only the
Phone Transfer page and API on the LAN, then proxies those requests to the
desktop backend on 127.0.0.1.
"""

from __future__ import annotations

import argparse
import http.client
import re
import socket
import sys
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit


SESSION_ID = re.compile(r"^[A-Za-z0-9_-]{1,80}$")
HOP_BY_HOP_HEADERS = {
    "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
    "te", "trailers", "transfer-encoding", "upgrade", "host",
}


def _mobile_api_allowed(method: str, path: str) -> bool:
    parts = path.split("?")[0].strip("/").split("/")
    if len(parts) == 4 and parts[:2] == ["api", "mobile"] and parts[2] == "upload":
        return method == "POST" and bool(SESSION_ID.fullmatch(parts[3]))
    if len(parts) < 4 or parts[:3] != ["api", "mobile", "session"]:
        return False

    session_id = parts[3]
    if not SESSION_ID.fullmatch(session_id):
        return False

    action = parts[4:]
    if not action:
        return method == "DELETE"
    if len(action) == 1:
        return {
            ("GET", "status"),
            ("POST", "execute"),
            ("POST", "execute_ack"),
            ("POST", "clear"),
            ("POST", "clear_ack"),
            ("POST", "reorder"),
            ("POST", "reorder_ack"),
            ("POST", "remove"),
            ("POST", "remove_ack"),
            ("POST", "transfer-progress"),
            ("POST", "ping"),
            ("POST", "picking"),
            ("DELETE", ""),
            ("POST", "ack"),
            ("POST", "disconnect"),
            ("POST", "offline"),
            ("POST", "job_dismiss"),
            ("POST", "job_dismiss_ack"),
            ("POST", "desktop_clear"),
            ("POST", "desktop_remove"),
            ("POST", "desktop_remove_ack"),
        }.__contains__((method, action[0]))

    if len(action) == 2 and action[0] == "file":
        return method == "GET" and action[1].isdigit()
    return False


class PhoneTransferGateway(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False

    def __init__(self, address, handler, core_port: int):
        super().__init__(address, handler)
        self.core_port = core_port


class GatewayHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        print("[phone-transfer] " + (fmt % args), flush=True)

    def do_GET(self):
        self._proxy()

    def do_POST(self):
        self._proxy()

    def do_DELETE(self):
        self._proxy()

    def do_OPTIONS(self):
        self.send_error(405, "Method not allowed")

    def _is_public_asset(self, method: str, path: str) -> bool:
        # Allow GET requests to mobile-upload page (with query params)
        if method == "GET":
            # Check if path starts with /mobile-upload (might have query params)
            path_only = path.split('?')[0]
            return path_only == "/mobile-upload"
        return False

    def _feature_asset(self, path: str):
        if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
            root = Path(sys._MEIPASS)
        else:
            root = Path(__file__).resolve().parents[2]
        assets = {
            "/mobile/mobile_upload.css": (root / "frontend" / "mobile" / "mobile_upload.css", "text/css; charset=utf-8"),
            "/mobile/mobile_upload.js": (root / "frontend" / "mobile" / "mobile_upload.js", "text/javascript; charset=utf-8"),
            "/mobile-logo.png": (root / "assets" / "icon.png", "image/png"),
        }
        return assets.get(path)

    def _send_feature_asset(self, path: str) -> bool:
        asset = self._feature_asset(path)
        if self.command != "GET" or asset is None:
            return False
        file_path, content_type = asset
        try:
            payload = file_path.read_bytes()
        except OSError:
            self.send_error(404, "Feature asset not found")
            return True
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(payload)
        return True

    def _proxy(self):
        parsed = urlsplit(self.path)
        path = parsed.path
        if self._send_feature_asset(path):
            return
        if not (self._is_public_asset(self.command, path)
                or _mobile_api_allowed(self.command, self.path)):
            self.send_error(404, "Not found")
            return

        connection = http.client.HTTPConnection(
            "127.0.0.1", self.server.core_port, timeout=90
        )
        try:
            connection.putrequest(self.command, self.path, skip_host=True, skip_accept_encoding=True)
            for name, value in self.headers.items():
                if name.lower() not in HOP_BY_HOP_HEADERS and name.lower() != "content-length":
                    connection.putheader(name, value)
            length = int(self.headers.get("Content-Length", "0") or "0")
            if length:
                connection.putheader("Content-Length", str(length))
            connection.putheader("Host", f"127.0.0.1:{self.server.core_port}")
            connection.putheader("Connection", "close")
            connection.endheaders()

            remaining = length
            while remaining:
                chunk = self.rfile.read(min(1024 * 128, remaining))
                if not chunk:
                    raise ConnectionError("Client closed the request before upload completed")
                connection.send(chunk)
                remaining -= len(chunk)

            upstream = connection.getresponse()
            body_length = upstream.getheader("Content-Length")
            self.send_response(upstream.status, upstream.reason)
            for name, value in upstream.getheaders():
                if name.lower() not in HOP_BY_HOP_HEADERS and name.lower() != "content-length":
                    self.send_header(name, value)
            if body_length is not None:
                self.send_header("Content-Length", body_length)
            else:
                self.send_header("Connection", "close")
                self.close_connection = True
            self.end_headers()

            while True:
                chunk = upstream.read(1024 * 128)
                if not chunk:
                    break
                self.wfile.write(chunk)
            upstream.close()
        except (OSError, http.client.HTTPException, ConnectionError) as exc:
            try:
                self.send_error(502, f"ToolCEO backend unavailable: {exc}")
            except OSError:
                pass
        finally:
            connection.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8766)
    parser.add_argument("--core-port", type=int, default=8765)
    args = parser.parse_args()

    try:
        with socket.create_connection(("127.0.0.1", args.core_port), timeout=3):
            pass
    except OSError as exc:
        print(f"[phone-transfer] Core backend is not ready: {exc}", file=sys.stderr)
        return 2

    server = PhoneTransferGateway(("0.0.0.0", args.port), GatewayHandler, args.core_port)
    print(f"[phone-transfer] LAN gateway listening on TCP {args.port}", flush=True)
    try:
        server.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
