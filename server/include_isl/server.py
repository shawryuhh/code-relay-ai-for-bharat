"""Run the hardened local-only INCLUDE isolated sign recognizer with Python 3.12."""
import json
import os
import socket
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from model import load_weights
from recognize import (
    LABELS,
    MAX_PIXELS,
    MAX_SECONDS,
    ValidationError,
    get_config,
    recognize,
)

MAX_BYTES = 20 * 1024 * 1024
FORMATS = {
    "video/webm": ".webm",
    "video/mp4": ".mp4",
    "video/quicktime": ".mov",
}


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)))
    except ValueError:
        return default


def _env_float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, str(default)))
    except ValueError:
        return default


HOST = os.getenv("INCLUDE_HOST", "127.0.0.1")
PORT = _env_int("INCLUDE_PORT", 8791)
MAX_CONCURRENT = max(1, _env_int("INCLUDE_MAX_CONCURRENT", 1))
MAX_QUEUE = max(0, _env_int("INCLUDE_MAX_QUEUE", 2))
SOCKET_TIMEOUT_SECONDS = max(5.0, _env_float("INCLUDE_SOCKET_TIMEOUT", 30.0))


class IncludeServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, server_address, handler_class, weights):
        super().__init__(server_address, handler_class)
        self.weights = weights
        self.inference_semaphore = threading.BoundedSemaphore(MAX_CONCURRENT)
        self.state_lock = threading.Lock()
        self.active_inferences = 0
        self.queued_inferences = 0


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.request.settimeout(SOCKET_TIMEOUT_SECONDS)

    def reply(self, code, data):
        body = json.dumps(data).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
        self.wfile.flush()

    def _drain_body(self, size: int) -> None:
        """Discard a bounded request body so early error responses do not reset the socket on Windows."""
        remaining = min(max(0, size), MAX_BYTES)
        try:
            while remaining > 0:
                chunk = self.rfile.read(min(remaining, 64 * 1024))
                if not chunk:
                    break
                remaining -= len(chunk)
        except OSError:
            pass

    def _read_exact_body(self, size: int) -> bytes:
        chunks = []
        remaining = size
        while remaining > 0:
            chunk = self.rfile.read(min(remaining, 64 * 1024))
            if not chunk:
                raise ValidationError("incomplete_upload", "Incomplete clip upload.")
            chunks.append(chunk)
            remaining -= len(chunk)
        return b"".join(chunks)

    def do_GET(self):
        if self.path != "/include-local/health":
            return self.reply(404, {"error": "Unknown route.", "code": "unknown_route"})
        with self.server.state_lock:
            active = self.server.active_inferences
            queued = self.server.queued_inferences
        return self.reply(
            200,
            {
                "ok": True,
                "ready": bool(self.server.weights),
                "model": "include-transformer-large",
                "vocabularySize": len(LABELS),
                "port": self.server.server_port,
                "busy": active >= MAX_CONCURRENT,
                "activeInferences": active,
                "queuedInferences": queued,
                "maxConcurrent": MAX_CONCURRENT,
                "maxQueue": MAX_QUEUE,
                "limits": {
                    "maxBytes": MAX_BYTES,
                    "maxSeconds": round(MAX_SECONDS, 2),
                    "maxPixels": MAX_PIXELS,
                },
                "config": get_config(),
            },
        )

    def do_POST(self):
        if self.path != "/include-local/recognize":
            return self.reply(404, {"error": "Unknown route.", "code": "unknown_route"})

        content_type = self.headers.get_content_type()
        suffix = FORMATS.get(content_type)
        if not suffix:
            return self.reply(
                415,
                {
                    "error": "Expected a WebM, MP4, or MOV video.",
                    "code": "unsupported_format",
                },
            )

        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            size = 0
        if size <= 0:
            return self.reply(
                413,
                {
                    "error": "Clip must be between 1 byte and 20 MiB.",
                    "code": "empty_payload",
                },
            )
        if size > MAX_BYTES:
            return self.reply(
                413,
                {
                    "error": "Clip must be between 1 byte and 20 MiB.",
                    "code": "payload_too_large",
                },
            )

        # Bound queued requests before storing payloads or blocking workers
        with self.server.state_lock:
            if self.server.active_inferences + self.server.queued_inferences >= MAX_CONCURRENT + MAX_QUEUE:
                busy = True
            else:
                busy = False
                self.server.queued_inferences += 1
        if busy:
            self._drain_body(size)
            return self.reply(
                503,
                {
                    "error": "Recognition service is busy. Please wait a moment and try again.",
                    "code": "service_busy",
                },
            )

        acquired = False
        try:
            try:
                body = self._read_exact_body(size)
            except (TimeoutError, socket.timeout):
                return self.reply(
                    408,
                    {
                        "error": "Timed out while receiving the video clip.",
                        "code": "request_timeout",
                    },
                )

            self.server.inference_semaphore.acquire()
            acquired = True
            with self.server.state_lock:
                self.server.queued_inferences -= 1
                self.server.active_inferences += 1

            with tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / ("clip" + suffix)
                path.write_bytes(body)
                result = recognize(path, self.server.weights)
        except ValidationError as error:
            return self.reply(422, {"error": str(error), "code": error.code})
        except ValueError as error:
            return self.reply(422, {"error": str(error), "code": "invalid_video"})
        except Exception:
            return self.reply(500, {"error": "Local recognition failed.", "code": "internal_error"})
        finally:
            with self.server.state_lock:
                if acquired:
                    self.server.active_inferences = max(0, self.server.active_inferences - 1)
                else:
                    self.server.queued_inferences = max(0, self.server.queued_inferences - 1)
            if acquired:
                self.server.inference_semaphore.release()

        return self.reply(200, result)


if __name__ == "__main__":
    weights = load_weights()
    with IncludeServer((HOST, PORT), Handler, weights) as service:
        print(f"INCLUDE listening on http://{HOST}:{PORT}", flush=True)
        service.serve_forever()
