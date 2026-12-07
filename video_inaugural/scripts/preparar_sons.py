# Prepara os efeitos gravados (cópias; os originais em audios/ ficam intocados) para o vídeo:
# corta o trecho útil, passa para 48 kHz mono, aplica fades curtos e iguala o pico em -3 dBFS.
# Saída: publico/sons/*.wav, tocados por audio.js a partir da mesma lista de eventos da prévia e da exportação.
import subprocess, sys
from pathlib import Path
import numpy as np
import imageio_ffmpeg

FF = imageio_ffmpeg.get_ffmpeg_exe()
RAIZ = Path(__file__).resolve().parent.parent
SAIDA = RAIZ / 'publico' / 'sons'
SR = 48000

# nome: (arquivo original, início s, fim s, fade de entrada s, fade de saída s)
SONS = {
    'apito_queda': ('mixkit-cartoon-toy-whistle-616.wav', 0.08, 1.19, 0.005, 0.08),   # sobe e desce: o Red caindo no começo
    'whoosh':      ('mixkit-arrow-whoosh-1491.wav',       0.10, 0.50, 0.005, 0.06),   # pico em 0,15 s do recorte
    'teclado':     ('mixkit-typing-on-a-laptop-keyboard-2531.wav', 2.0, 8.4, 0.12, 0.25),  # digitação real, 6,4 s
}


def ler(f, a, b):
    cmd = [FF, '-v', 'error', '-i', str(f), '-map', '0:a', '-ss', str(a), '-to', str(b), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-']
    return np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, np.float32).copy()


def main():
    SAIDA.mkdir(exist_ok=True)
    for nome, (arq, a, b, fi, fo) in SONS.items():
        x = ler(RAIZ / 'audios' / arq, a, b)
        assert len(x) > SR * 0.2, (nome, len(x))
        x -= x.mean()
        ni, no = int(fi * SR), int(fo * SR)
        x[:ni] *= np.linspace(0, 1, ni); x[len(x) - no:] *= np.linspace(1, 0, no)
        x *= 10 ** (-3 / 20) / np.abs(x).max()
        pcm = (np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()
        subprocess.run([FF, '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-', str(SAIDA / f'{nome}.wav')], input=pcm, check=True)
        print(f'{nome}: {len(x) / SR:.2f} s')


if __name__ == '__main__':
    sys.exit(main())
