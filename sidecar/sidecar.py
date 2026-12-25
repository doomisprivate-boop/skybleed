"""Loopback HTTP sidecar serving LiquidAI/d1-2B with the Liquid System One wire schema.

POST /decisions/v1/systemone   {model, state, images: [data URL], questions: {name: question}}
GET  /health                   {status, model, revision, dtype, vram...}

Prompting, coordinate decoding and calibration are the checkpoint's own `model.system_one`: nothing is re-implemented.
"""

import argparse
import base64
import io
import json
import signal
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import torch
from PIL import Image
from transformers import AutoModel

REPO = "LiquidAI/d1-2B"
REVISION = "8d1a2371d74692795ed438fef5c425f2978c80f0"
MODEL_NAME = "d1-2B"
MAX_BODY = 64 * 1024 * 1024
# The fields skybleed's WireAnswer declares; the model's extras (boxes.presence, text.span) are dropped.
FIELDS = {
    "noul": ("type", "noul"),
    "choice": ("type", "choice", "choices", "confidence", "probabilities"),
    "box": ("type", "box", "found", "confidence"),
    "boxes": ("type", "boxes", "count", "at_least"),
    "text": ("type", "text", "found"),
}


class BadRequest(Exception):
    def __init__(self, status, detail):
        super().__init__(detail)
        self.status = status


def decode_image(url):
    head, sep, data = url.partition(";base64,") if isinstance(url, str) else ("", "", "")
    if not sep or not head.startswith("data:image/"):
        raise BadRequest(422, "each image is a data:image/...;base64, URL")
    try:
        return Image.open(io.BytesIO(base64.b64decode(data, validate=True))).convert("RGB")
    except (ValueError, OSError) as e:
        raise BadRequest(422, f"bad image: {e}") from None


def wire_answer(answer):
    keep = FIELDS.get(answer["type"])
    return {k: answer[k] for k in keep if k in answer} if keep else answer


class Engine:
    def __init__(self, compiled):
        self.model = AutoModel.from_pretrained(REPO, revision=REVISION, trust_remote_code=True,
                                               dtype=torch.bfloat16).to("cuda:0")
        self.compiled = compiled
        if compiled:
            self.model.compile()
        self.lock = threading.Lock()

    def decide(self, body):
        if not isinstance(body, dict) or not isinstance(body.get("questions"), dict) or not body["questions"]:
            raise BadRequest(422, "questions is a non-empty object")
        images = [decode_image(u) for u in body.get("images") or []]
        try:
            with self.lock:
                out = self.model.system_one(body.get("state"), body["questions"], media=images)
        except ValueError as e:  # the model's own request checks, such as a box question over two pictures
            raise BadRequest(422, str(e)) from None
        return {
            "model": MODEL_NAME,
            "answers": {name: wire_answer(a) for name, a in out["answers"].items()},
            "usage": {"input_tokens": out["usage"]["input_tokens"], "cost": 0.0},
        }

    def health(self):
        mib = 1024 * 1024
        return {
            "status": "ok", "model": MODEL_NAME, "revision": REVISION, "compiled": self.compiled,
            "dtype": str(next(self.model.parameters()).dtype), "device": torch.cuda.get_device_name(0),
            "vram_allocated_mib": round(torch.cuda.memory_allocated() / mib, 1),
            "vram_max_allocated_mib": round(torch.cuda.max_memory_allocated() / mib, 1),
            "vram_max_reserved_mib": round(torch.cuda.max_memory_reserved() / mib, 1),
        }


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True
    wbufsize = -1  # headers and body leave in one write
    engine = None

    def reply(self, status, obj, ms=None):
        data = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        if ms is not None:
            self.send_header("Server-Timing", f"decide;dur={ms:.2f}")
        self.end_headers()
        self.wfile.write(data)
        self.wfile.flush()

    def do_GET(self):
        if self.path == "/health":
            self.reply(200, self.engine.health())
        else:
            self.reply(404, {"detail": "not found"})

    def do_POST(self):
        size = int(self.headers.get("Content-Length") or 0)
        if size > MAX_BODY:
            self.close_connection = True
            return self.reply(413, {"detail": "body too large"})
        raw = self.rfile.read(size)
        if self.path != "/decisions/v1/systemone":
            return self.reply(404, {"detail": "not found"})
        t0 = time.perf_counter()
        try:
            out = self.engine.decide(json.loads(raw))
        except json.JSONDecodeError as e:
            return self.reply(400, {"detail": f"bad JSON: {e}"})
        except BadRequest as e:
            return self.reply(e.status, {"detail": str(e)})
        except Exception as e:
            self.log_error("decide failed: %r", e)
            return self.reply(500, {"detail": f"{type(e).__name__}: {e}"})
        self.reply(200, out, (time.perf_counter() - t0) * 1000)

    def log_request(self, *args):
        pass


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--port", type=int, default=8712)
    p.add_argument("--compile", action="store_true", help="torch.compile: slow first calls, faster warm ones")
    args = p.parse_args()
    Handler.engine = Engine(args.compile)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    server.daemon_threads = True
    signal.signal(signal.SIGTERM, lambda *_: threading.Thread(target=server.shutdown).start())
    print(f"ready http://127.0.0.1:{server.server_port} compile={args.compile}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    server.server_close()


if __name__ == "__main__":
    main()
