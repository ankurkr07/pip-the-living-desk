"""Local dev server for PIP with caching disabled, so code edits always load.
Usage:  python serve.py   (then open http://localhost:8000)
"""
import http.server
import socketserver

PORT = 8000


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript'}

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        super().end_headers()


with socketserver.TCPServer(('', PORT), NoCacheHandler) as httpd:
    print(f'PIP running at http://localhost:{PORT}')
    httpd.serve_forever()
