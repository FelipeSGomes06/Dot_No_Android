# Exportação, parte 1: serve a prévia (como servidor.py) e recebe da página o áudio mixado e os quadros PNG,
# gravados em trabalho/quadros/. A página roda publico/exportar.js, com o mesmo render(t) e a mesma lista de sons.
# Parte 2: scripts/codificar.py junta quadros + áudio no MP4.
#   python scripts/exportar.py 8771   →  abrir http://localhost:8771 e rodar no console:
#   (await import('./exportar.js')).exportar()        (retoma sozinho dos quadros que já existem)
import functools, http.server, json, sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PUBLICO, TRABALHO = RAIZ / 'publico', RAIZ / 'trabalho'
QUADROS = TRABALHO / 'quadros'
PNG = b'\x89PNG\r\n\x1a\n'


class Exportador(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store'); super().end_headers()

    def responder(self, codigo, texto):
        b = texto.encode(); self.send_response(codigo); self.send_header('Content-Type', 'text/plain; charset=utf-8')
        self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)

    def do_GET(self):
        if self.path.startswith('/exportar/feitos'):  # quadros já gravados, para retomar
            QUADROS.mkdir(parents=True, exist_ok=True)
            return self.responder(200, json.dumps(sorted(int(p.stem) for p in QUADROS.glob('*.png'))))
        return super().do_GET()

    def do_POST(self):
        corpo = self.rfile.read(int(self.headers.get('Content-Length', 0)))
        caminho, _, q = self.path.partition('?')
        args = dict(p.split('=') for p in q.split('&') if '=' in p)
        try:
            if caminho == '/exportar/audio':
                TRABALHO.mkdir(exist_ok=True); (TRABALHO / 'mix_final.wav').write_bytes(corpo)
                return self.responder(200, f'audio {len(corpo)} bytes')
            if caminho == '/exportar/quadro':
                i = int(args['i']); assert 0 <= i < 100000 and corpo[:8] == PNG, 'quadro inválido'
                QUADROS.mkdir(parents=True, exist_ok=True)
                tmp = QUADROS / f'{i:05d}.tmp'; tmp.write_bytes(corpo); tmp.replace(QUADROS / f'{i:05d}.png')  # nunca deixa PNG pela metade
                return self.responder(200, str(i))
            return self.responder(404, 'rota desconhecida')
        except Exception as e:  # o erro volta para a página em vez de derrubar o servidor
            return self.responder(500, f'{type(e).__name__}: {e}')

    def log_message(self, *a):  # silencioso: são milhares de POSTs
        pass


if __name__ == '__main__':
    porta = int(sys.argv[1]) if len(sys.argv) > 1 else 8771
    http.server.ThreadingHTTPServer(('127.0.0.1', porta), functools.partial(Exportador, directory=str(PUBLICO))).serve_forever()
