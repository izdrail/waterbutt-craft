"""Loopback-only Water-butt dev server with a fixed same-origin vector relay."""
from __future__ import annotations

from argparse import ArgumentParser
from http.client import HTTPConnection, HTTPException
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ASSETS = Path(__file__).resolve().parents[1] / "assets" / "game"
ROUTE = "/api/v2/terrain/game/vectors/v1"
LIMIT = 3 * 1024 * 1024


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ASSETS), **kwargs)

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path in ("/v2", "/v2/"):
            # Local server mirrors the image using one document body and
            # path-specific rendering aliases, with no nested worker/scope.
            self.path = "/index.html"
            return super().do_GET()
        if url.path.startswith("/v2/"):
            name = url.path.removeprefix("/v2")
            if name in ("/sw.js", "/manifest.webmanifest"):
                return self.send_error(404)
            if name in ("/vendor/three.min.js", "/npc.js", "/npc-models.js", "/icon-192.png") or (
                    name.startswith("/digital-twin/") and name.count("/") == 2 and Path(name).suffix in (".js", ".css")):
                self.path = name
                return super().do_GET()
            return self.send_error(404)
        if url.path != ROUTE:
            return super().do_GET()
        try:
            query = parse_qs(url.query, strict_parsing=True, max_num_fields=5)
            if len(url.query) > 170 or any(k not in ("postcode", "size", "revision", "tx", "tz") or len(v) != 1 for k,v in query.items()):
                raise ValueError
        except ValueError:
            return self.send_error(400, "Bad local vector query")
        upstream = HTTPConnection("127.0.0.1", 8000, timeout=64)
        try:
            upstream.request("GET", ROUTE + "?" + url.query, headers={"Accept": "application/json"})
            response = upstream.getresponse()
            media = response.headers.get_content_type()
            data = response.read(LIMIT + 1)
            if len(data) > LIMIT or media != "application/json":
                return self.send_error(502, "Unexpected local provider response")
            self.send_response(response.status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (OSError, HTTPException):
            self.send_error(502, "Local vector provider unavailable")
        finally:
            upstream.close()


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=3000)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        print(f"Water-butt local vectors: http://127.0.0.1:{server.server_port}", flush=True)
        server.serve_forever()
