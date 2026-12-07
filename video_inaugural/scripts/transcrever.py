# Transcreve as tomadas com tempos por palavra -> trabalho/transcricao.json
import json, sys, glob, os
from faster_whisper import WhisperModel
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly
def carregar(f):  # av da versão instalada não aceita o decode do faster-whisper; passa o array direto
    sr, x = wavfile.read(f); return resample_poly(x.astype(np.float32)/32768, 1, sr//16000)
try:
    m = WhisperModel("large-v3", device="cuda", compute_type="float16")
    m.transcribe(carregar("trabalho/bruto/8.wav"), language="pt")  # força carregar libs CUDA
    list(m.transcribe(carregar("trabalho/bruto/8.wav"), language="pt")[0])
except Exception as e:
    print("cuda falhou:", e, file=sys.stderr)
    m = WhisperModel("large-v3", device="cpu", compute_type="int8")
out = {}
for f in sorted(glob.glob("trabalho/bruto/*.wav")):
    segs, _ = m.transcribe(carregar(f), language="pt", word_timestamps=True, vad_filter=False, beam_size=5)
    k = os.path.basename(f)[:-4]
    out[k] = [{"t0": round(s.start,2), "t1": round(s.end,2), "texto": s.text.strip(),
               "palavras": [[w.word.strip(), round(w.start,2), round(w.end,2)] for w in s.words]} for s in segs]
    print(k, " | ".join(f"[{s['t0']}-{s['t1']}] {s['texto']}" for s in out[k]), flush=True)
json.dump(out, open("trabalho/transcricao.json","w",encoding="utf-8"), ensure_ascii=False, indent=1)
