"""Gera os quadros de um personagem: serve a pasta dele e grava em WebP os PNGs que a página envia.

Gerar:     python arte/gerar_quadros.py red3d   (ou dot3d) e abra http://localhost:8765, botão "Gerar quadros".
Conferir:  python arte/gerar_quadros.py red3d --verificar

Os arquivos saem como <nome>_<estado>_NN.webp, com <nome> = pasta sem o "3d" (red, dot).
"""

import io
import json
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from PIL import Image

ARTE = Path(__file__).resolve().parent
PERSONAGENS = sorted(p.name for p in ARTE.glob("*3d") if (p / "quadros.json").exists())
PORTA = 8765


class Personagem:
    def __init__(self, pasta):
        self.pasta = ARTE / pasta
        self.nome = pasta.removesuffix("3d")
        self.spec = json.loads((self.pasta / "quadros.json").read_text(encoding="utf-8"))
        self.saida = self.pasta / "quadros"

    def total(self, estado):
        return round(self.spec["estados"][estado] * self.spec["fps"])


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, personagem, **kwargs):
        self.personagem = personagem
        super().__init__(*args, directory=str(personagem.pasta), **kwargs)

    def do_POST(self):
        p = self.personagem
        url = urlparse(self.path)
        q = parse_qs(url.query)
        estado = q.get("estado", [""])[0]
        try:
            n = int(q.get("n", [""])[0])
        except ValueError:
            n = -1
        if url.path != "/quadro" or estado not in p.spec["estados"] or not 0 <= n < p.total(estado):
            self.send_error(400, "estado ou n invalido")
            return
        tam = int(self.headers.get("Content-Length", 0))
        if not 0 < tam <= 8_000_000:
            self.send_error(413)
            return
        img = Image.open(io.BytesIO(self.rfile.read(tam)))
        if img.size != (p.spec["tamanho"],) * 2 or img.mode != "RGBA":
            self.send_error(400, "imagem fora do padrao")
            return
        pasta = p.saida / estado
        pasta.mkdir(parents=True, exist_ok=True)
        if n == 0:  # loop novo: some com quadros velhos, caso a contagem tenha mudado
            for velho in pasta.glob("*.webp"):
                velho.unlink()
        img.save(pasta / f"{p.nome}_{estado}_{n:02d}.webp", "WEBP", quality=90, alpha_quality=100, method=6)
        self.send_response(204)
        self.end_headers()


def verificar(p):
    lado = p.spec["tamanho"]
    for estado in p.spec["estados"]:
        arquivos = sorted((p.saida / estado).glob(f"{p.nome}_{estado}_*.webp"))
        assert len(arquivos) == p.total(estado), f"{estado}: {len(arquivos)} quadros, esperado {p.total(estado)}"
        for a in arquivos:
            with Image.open(a) as img:
                assert img.size == (lado, lado) and img.mode == "RGBA", f"{a.name}: {img.size} {img.mode}"
                assert all(img.getpixel(c)[3] == 0 for c in [(0, 0), (lado - 1, 0), (0, lado - 1), (lado - 1, lado - 1)]), f"{a.name}: fundo nao e transparente"
                assert img.getchannel("A").getextrema()[1] == 255, f"{a.name}: personagem nao aparece"
        kb = sum(a.stat().st_size for a in arquivos) / 1024
        print(f"{p.nome} {estado}: {len(arquivos)} quadros, {kb:.0f} KB")
    print("ok")


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 1 or args[0] not in PERSONAGENS:
        sys.exit(f"Use: python arte/gerar_quadros.py {{{'|'.join(PERSONAGENS)}}} [--verificar]")
    personagem = Personagem(args[0])
    if "--verificar" in sys.argv:
        verificar(personagem)
    else:
        print(f"Abra http://localhost:{PORTA} e clique em Gerar quadros", flush=True)
        ThreadingHTTPServer(("127.0.0.1", PORTA), partial(Handler, personagem=personagem)).serve_forever()
