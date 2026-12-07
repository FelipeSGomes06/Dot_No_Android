# Exportação, parte 2: junta trabalho/quadros/*.png (30 fps) e trabalho/mix_final.wav em saida/video_inaugural.mp4.
#   python scripts/codificar.py [total_de_quadros=2700]
import subprocess, sys
from pathlib import Path
import imageio_ffmpeg

RAIZ = Path(__file__).resolve().parent.parent
QUADROS, AUDIO, SAIDA = RAIZ / 'trabalho' / 'quadros', RAIZ / 'trabalho' / 'mix_final.wav', RAIZ / 'saida'
FPS = 30


def main():
    total = int(sys.argv[1]) if len(sys.argv) > 1 else 2700
    faltam = [i for i in range(total) if not (QUADROS / f'{i:05d}.png').exists()]
    assert not faltam, f'faltam {len(faltam)} quadros, o primeiro é {faltam[0]}'
    assert AUDIO.exists(), 'falta trabalho/mix_final.wav'
    from PIL import Image  # um quadro de outro tamanho estragaria o vídeo
    tortos = [i for i in range(total) if Image.open(QUADROS / f'{i:05d}.png').size != (1920, 1080)]
    assert not tortos, f'{len(tortos)} quadros fora de 1920×1080, o primeiro é {tortos[0]}'
    SAIDA.mkdir(exist_ok=True)
    destino = SAIDA / 'video_inaugural.mp4'
    cmd = [imageio_ffmpeg.get_ffmpeg_exe(), '-v', 'error', '-stats', '-y',
           '-framerate', str(FPS), '-i', str(QUADROS / '%05d.png'), '-i', str(AUDIO),
           '-map', '0:v', '-map', '1:a', '-frames:v', str(total),
           '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
           '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-profile:v', 'high',
           '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
           '-c:a', 'aac', '-b:a', '256k', '-ac', '2', '-ar', '48000',
           '-movflags', '+faststart', str(destino)]
    subprocess.run(cmd, check=True)
    print('ok', destino)


if __name__ == '__main__':
    main()
