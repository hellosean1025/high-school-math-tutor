"""Serve the notebook UI and save edits on this computer."""
import argparse
import json
import mimetypes
import re
import secrets
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

import notebook as db

WEB = db.ROOT / "web"


class Handler(BaseHTTPRequestHandler):
    def send_data(self, status, content, kind, filename=None):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        if filename:
            self.send_header("Content-Disposition", "inline; filename*=UTF-8''" + quote(filename))
        self.end_headers()
        self.wfile.write(content)

    def reply(self, status, obj):
        self.send_data(status, json.dumps(obj, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def local_request(self):
        return self.headers.get("Host") == self.server.address

    def do_GET(self):
        if not self.local_request():
            return self.reply(403, {"error": "请从启动窗口提供的本机地址打开"})
        route = unquote(urlsplit(self.path).path)
        try:
            if route == "/api/questions":
                with db.locked():
                    data = {"questions": db.personal(), "examples": db.samples(), "token": self.server.token}
                return self.reply(200, data)
            if route.startswith("/attachments/"):
                name = route[len("/attachments/"):]
                if not re.fullmatch(r"[a-f0-9]{64}\.(png|jpg|jpeg|webp|gif|pdf|docx?)", name):
                    return self.reply(404, {"error": "附件不存在"})
                path = db.DATA / "attachments" / name
            else:
                path = (WEB / (route.lstrip("/") or "index.html")).resolve()
                if WEB not in path.parents:
                    return self.reply(404, {"error": "页面不存在"})
            if not path.is_file():
                return self.reply(404, {"error": "文件不存在"})
            self.send_data(200, path.read_bytes(), mimetypes.guess_type(str(path))[0] or "application/octet-stream")
        except (ValueError, OSError):
            self.reply(500, {"error": "读取失败，请检查数据文件后重试"})

    def do_POST(self):
        match = re.fullmatch(r"/api/questions/([a-f0-9]{64}|demo-[0-9]+)/((?:note|repeat))", self.path)
        if not self.local_request() or self.headers.get("X-Notebook-Token") != self.server.token:
            return self.reply(403, {"error": "请刷新页面后重试"})
        if not match:
            return self.reply(404, {"error": "记录不存在"})
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size <= 512000:
                raise ValueError("数据大小无效")
            body = json.loads(self.rfile.read(size))
            if not isinstance(body, dict):
                raise ValueError("数据格式错误")
            self.reply(200, db.update(*match.groups(), body))
        except db.Conflict as error:
            self.reply(409, {"error": str(error)})
        except ValueError as error:
            self.reply(400, {"error": str(error)})
        except KeyError:
            self.reply(404, {"error": "记录不存在"})
        except OSError:
            self.reply(500, {"error": "写入失败，请检查数据目录的权限和可用空间"})


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--open", action="store_true")
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.address = "127.0.0.1:" + str(server.server_port)
        server.token = secrets.token_urlsafe(24)
        url = "http://" + server.address + "/"
        print(f"错题本已启动 {url}\n使用期间请保留此窗口，按 Ctrl+C 退出。", flush=True)
        if args.open:
            threading.Timer(0.3, webbrowser.open, args=(url,)).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
