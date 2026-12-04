"""Gera os quadros do Red: serve esta pasta e grava em WebP os PNGs que a página envia.

Gerar:     python arte/red3d/gerar_quadros.py   e abra http://localhost:8765, botão "Gerar quadros".
Conferir:  python arte/red3d/gerar_quadros.py --verificar
"""

import io
import json
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from PIL import Image

PASTA = Path(__file__).resolve().parent
SPEC = json.loads((PASTA / "quadros.json").read_text(encoding="utf-8"))
SAIDA = PASTA / "quadros"
PORTA = 8765


def total(estado):
    return round(SPEC["estados"][estado] * SPEC["fps"])


class Handler(SimpleHTTPRequestHandler):
    def do_POST(self):
        url = urlparse(self.path)
        q = parse_qs(url.query)
        estado = q.get("estado", [""])[0]
        try:
            n = int(q.get("n", [""])[0])
        except ValueError:
            n = -1
        if url.path != "/quadro" or estado not in SPEC["estados"] or not 0 <= n < total(estado):
            self.send_error(400, "estado ou n invalido")
            return
        tam = int(self.headers.get("Content-Length", 0))
        if not 0 < tam <= 8_000_000:
            self.send_error(413)
            return
        img = Image.open(io.BytesIO(self.rfile.read(tam)))
        if img.size != (SPEC["tamanho"],) * 2 or img.mode != "RGBA":
            self.send_error(400, "imagem fora do padrao")
            return
        pasta = SAIDA / estado
        pasta.mkdir(parents=True, exist_ok=True)
        if n == 0:  # loop novo: some com quadros velhos, caso a contagem tenha mudado
            for velho in pasta.glob("*.webp"):
                velho.unlink()
        img.save(pasta / f"red_{estado}_{n:02d}.webp", "WEBP", quality=90, alpha_quality=100, method=6)
        self.send_response(204)
        self.end_headers()


def verificar():
    lado = SPEC["tamanho"]
    for estado in SPEC["estados"]:
        arquivos = sorted((SAIDA / estado).glob("*.webp"))
        assert len(arquivos) == total(estado), f"{estado}: {len(arquivos)} quadros, esperado {total(estado)}"
        for a in arquivos:
            with Image.open(a) as img:
                assert img.size == (lado, lado) and img.mode == "RGBA", f"{a.name}: {img.size} {img.mode}"
                assert all(img.getpixel(c)[3] == 0 for c in [(0, 0), (lado - 1, 0), (0, lado - 1), (lado - 1, lado - 1)]), f"{a.name}: fundo nao e transparente"
                assert img.getchannel("A").getextrema()[1] == 255, f"{a.name}: Red nao aparece"
        kb = sum(a.stat().st_size for a in arquivos) / 1024
        print(f"{estado}: {len(arquivos)} quadros, {kb:.0f} KB")
    print("ok")


if __name__ == "__main__":
    if "--verificar" in sys.argv:
        verificar()
    else:
        print(f"Abra http://localhost:{PORTA} e clique em Gerar quadros", flush=True)
        ThreadingHTTPServer(("127.0.0.1", PORTA), partial(Handler, directory=str(PASTA))).serve_forever()
