# Servidor local da prévia, sem cache (para cada recarga pegar o código novo).
import http.server, sys, functools
class SemCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store"); super().end_headers()
porta, pasta = int(sys.argv[1]), sys.argv[2]
http.server.ThreadingHTTPServer(("127.0.0.1", porta), functools.partial(SemCache, directory=pasta)).serve_forever()
