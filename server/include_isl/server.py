"""Run the local-only isolated sign recognizer with Python 3.12."""
import json
import tempfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

from model import load_weights
from recognize import recognize

MAX_BYTES = 20 * 1024 * 1024
FORMATS = {"video/webm": ".webm", "video/mp4": ".mp4", "video/quicktime": ".mov"}


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, data):
        body = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path != "/include-local/recognize":
            return self.reply(404, {"error": "Unknown route"})
        suffix = FORMATS.get(self.headers.get_content_type())
        if not suffix:
            return self.reply(415, {"error": "Expected a WebM, MP4 or MOV video"})
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            size = 0
        if not 0 < size <= MAX_BYTES:
            return self.reply(413, {"error": "Clip must be between 1 byte and 20 MiB"})
        try:
            with tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / ("clip" + suffix)
                body = self.rfile.read(size)
                if len(body) != size:
                    raise ValueError("Incomplete clip upload")
                path.write_bytes(body)
                result = recognize(path, self.server.weights)
        except ValueError as error:
            return self.reply(422, {"error": str(error)})
        except Exception:
            return self.reply(500, {"error": "Local recognition failed"})
        self.reply(200, result)


if __name__ == "__main__":
    with HTTPServer(("127.0.0.1", 8791), Handler) as service:
        service.weights = load_weights()
        print("INCLUDE listening on http://127.0.0.1:8791", flush=True)
        service.serve_forever()
