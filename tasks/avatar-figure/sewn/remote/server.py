# Runs on the rented machine: takes files and shell commands over HTTP
# from whoever holds POD_TOKEN.
import hmac, json, os, subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

TOKEN = os.environ['POD_TOKEN']

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def allowed(self):
        return hmac.compare_digest(self.headers.get('X-Token', ''), TOKEN)

    def send(self, code, body, kind='application/octet-stream'):
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        return self.rfile.read(int(self.headers.get('Content-Length', 0)))

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == '/ping':
            return self.send(200, b'ok', 'text/plain')
        if not self.allowed():
            return self.send(403, b'no')
        if url.path == '/file':
            path = parse_qs(url.query)['path'][0]
            if not os.path.isfile(path):
                return self.send(404, b'missing')
            with open(path, 'rb') as f:
                return self.send(200, f.read())
        self.send(404, b'?')

    def do_PUT(self):
        url = urlparse(self.path)
        if not self.allowed():
            return self.send(403, b'no')
        path = parse_qs(url.query)['path'][0]
        os.makedirs(os.path.dirname(path) or '.', exist_ok=True)
        data = self.body()
        with open(path, 'wb') as f:
            f.write(data)
        self.send(200, str(len(data)).encode(), 'text/plain')

    def do_POST(self):
        url = urlparse(self.path)
        if not self.allowed():
            return self.send(403, b'no')
        q = parse_qs(url.query)
        limit = float(q.get('timeout', ['80'])[0])
        try:
            run = subprocess.run(
                ['bash', '-lc', self.body().decode()], capture_output=True,
                timeout=limit)
            out = {'code': run.returncode,
                   'out': (run.stdout + run.stderr).decode(errors='replace')[-60000:]}
        except subprocess.TimeoutExpired as e:
            out = {'code': -1, 'out': 'timed out\n' + ((e.stdout or b'') + (e.stderr or b'')).decode(errors='replace')[-20000:]}
        self.send(200, json.dumps(out).encode(), 'application/json')

ThreadingHTTPServer(('0.0.0.0', 8000), Handler).serve_forever()
