# Monta a narração: limpa as tomadas, equilibra o volume entre elas e junta as falas
# com exatamente 0,5 s entre o fim audível de uma e o início audível da próxima.
# Saídas: publico/narracao.wav e publico/falas.json (tempos usados pela animação).
import json, subprocess, numpy as np, imageio_ffmpeg
from scipy.io import wavfile
from scipy.signal import lfilter

FF = imageio_ffmpeg.get_ffmpeg_exe()
SR = 48000
PAUSA = 0.5
LIMIAR = -50.0          # dBFS em janelas de 10 ms: acima disso a fala é audível (o piso das tomadas fica em -85)
INICIO = 0.40           # silêncio antes da primeira fala no arquivo
FIM = 0.60
ALVO_LUFS = -16.0

# Pontos de corte (s) entre falas do mesmo arquivo, no meio de cada silêncio medido.
CORTES = {"0": [1.95, 4.60], "1": [2.85, 6.90, 10.06], "2": [5.47], "3": [],
          "4": [3.78, 7.68, 10.27], "5": [3.46], "6": [7.02],
          "7": [3.22, 7.57, 10.18], "8": [1.48]}
ORDEM = ["0", "1", "2", "3", "4", "5", "6", "7", "8"]

def ff(*args):
    subprocess.run([FF, "-v", "error", "-y", *args], check=True)

def ler(p):
    sr, x = wavfile.read(p); assert sr == SR; return x.astype(np.float64) / 32768

def energia(x):
    h = SR // 100; n = len(x) // h
    return 10 * np.log10(np.mean(x[:n * h].reshape(n, h) ** 2, 1) + 1e-12)

def trecho_audivel(e, a, b):
    """Primeira e última janela audível em [a,b) s, exigindo 3 janelas seguidas (ignora estalos)."""
    ia, ib = int(a * 100), min(int(b * 100), len(e))
    ativo = e[ia:ib] > LIMIAR
    run = np.convolve(ativo, np.ones(3), "same") >= 3
    idx = np.flatnonzero(run)
    assert len(idx), (a, b)
    return (ia + idx[0] - 1) / 100, (ia + idx[-1] + 2) / 100

transc = json.load(open("trabalho/transcricao.json", encoding="utf-8"))
import os; os.makedirs("trabalho/limpo", exist_ok=True); os.makedirs("publico", exist_ok=True)

falas = []
for k in ORDEM:
    # passa-alta contra ronco/plosivas e redução de ruído leve (o piso já é baixo; preserva o timbre)
    ff("-i", f"trabalho/bruto/{k}.wav", "-af", "highpass=f=75,afftdn=nr=6:nf=-70", f"trabalho/limpo/{k}.wav")
    x = ler(f"trabalho/limpo/{k}.wav"); e = energia(x)
    ativo = e > -40
    ganho = -20.0 - 10 * np.log10(np.mean(10 ** (e[ativo] / 10)))   # equilibra a tomada inteira, não cada frase
    bordas = [0.0, *CORTES[k], len(x) / SR]
    palavras = [w for s in transc[k] for w in s["palavras"]]
    for a, b in zip(bordas, bordas[1:]):
        t0, t1 = trecho_audivel(e, a, b)
        ws = [w for w in palavras if a < w[2] <= b]  # pela hora em que a palavra termina
        falas.append(dict(arquivo=k, t0=t0, t1=t1, ganho_db=round(ganho, 2), x=x, ws=ws))

# Montagem: cada fala entra com 40 ms antes e 80 ms depois do trecho audível, com fade nessas margens.
PRE, POS = 0.04, 0.08
tempo = INICIO
for f in falas:
    f["saida0"] = tempo; f["saida1"] = tempo + (f["t1"] - f["t0"]); tempo = f["saida1"] + PAUSA
total = falas[-1]["saida1"] + FIM
out = np.zeros(int(total * SR) + SR)
for f in falas:
    a = int((f["t0"] - PRE) * SR); b = int((f["t1"] + POS) * SR)
    seg = f["x"][max(a, 0):b].copy() * 10 ** (f["ganho_db"] / 20)
    if a < 0: seg = np.concatenate([np.zeros(-a), seg])
    na, nb = int(PRE * SR), int(POS * SR)
    seg[:na] *= np.sin(np.linspace(0, np.pi / 2, na)) ** 2
    seg[-nb:] *= np.cos(np.linspace(0, np.pi / 2, nb)) ** 2
    p = int((f["saida0"] - PRE) * SR)
    out[p:p + len(seg)] += seg
out = out[:int(total * SR)]

# Som ambiente discreto e contínuo: ruído rosado abafado a ~-68 dBFS, cobre as pausas completadas.
rng = np.random.default_rng(7)
rosa = lfilter([0.049922035, -0.095993537, 0.050612699, -0.004408786], [1, -2.494956002, 2.017265875, -0.522189400], rng.standard_normal(len(out)))
rosa = lfilter([0.15], [1, -0.85], rosa)
rosa *= 10 ** (-68 / 20) / np.sqrt(np.mean(rosa ** 2))
out += rosa

wavfile.write("trabalho/montagem.wav", SR, (np.clip(out, -1, 1) * 32767).astype(np.int16))
r = subprocess.run([FF, "-hide_banner", "-i", "trabalho/montagem.wav", "-af", "ebur128", "-f", "null", "-"], capture_output=True, text=True).stderr
lufs = float(r.rsplit("I:", 1)[1].split("LUFS")[0])
ff("-i", "trabalho/montagem.wav", "-af", f"volume={ALVO_LUFS - lufs:.2f}dB,alimiter=limit=0.84:attack=2:release=60:level=disabled",
   "-ar", str(SR), "-c:a", "pcm_s16le", "publico/narracao.wav")

# Verificação: as pausas medidas no arquivo final têm 0,5 s (±20 ms, resolução da janela)
fin = energia(ler("publico/narracao.wav"))
for f, g in zip(falas, falas[1:]):
    _, fim = trecho_audivel(fin, f["saida0"] - 0.2, f["saida1"] + 0.25)
    ini, _ = trecho_audivel(fin, g["saida0"] - 0.25, g["saida1"] + 0.2)
    assert abs((ini - fim) - PAUSA) <= 0.03, (f["ws"][0][0], ini - fim)

json.dump(dict(duracao=round(total, 3), lufs_antes=lufs, falas=[dict(
    arquivo=f["arquivo"], inicio=round(f["saida0"], 3), fim=round(f["saida1"], 3), ganho_db=f["ganho_db"],
    texto=" ".join(w[0] for w in f["ws"]),
    palavras=[[w[0], round(w[1] - f["t0"] + f["saida0"], 2), round(w[2] - f["t0"] + f["saida0"], 2)] for w in f["ws"]])
    for f in falas]), open("publico/falas.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(f"{len(falas)} falas, {total:.2f} s, loudness original {lufs:.1f} LUFS -> {ALVO_LUFS}")
for f in falas: print(f"{f['saida0']:6.2f}-{f['saida1']:6.2f} [{f['arquivo']}] {' '.join(w[0] for w in f['ws'])}")
