// Efeitos sonoros sintetizados (sem arquivos), tocados pela mesma lista de eventos na prévia e na exportação.
// Ruído com semente fixa: a mixagem sai igual toda vez.

function ruido(ctx, dur, seed = 1) {
  const n = Math.max(1, Math.round(dur * ctx.sampleRate));
  const b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  let s = seed * 9301 + 49297;
  for (let i = 0; i < n; i++) { s = (s * 16807) % 2147483647; d[i] = (s / 2147483647) * 2 - 1; }
  return b;
}

function env(ctx, g, t, a, hold, rel, pico) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(pico, t + a);
  g.gain.setValueAtTime(pico, t + a + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
}

function osc(ctx, out, t, tipo, f0, f1, dur, vol, a = 0.005) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = tipo; o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(ctx, g, t, a, 0, dur, vol); o.connect(g).connect(out); o.start(t); o.stop(t + a + dur + 0.05);
}

function chiado(ctx, out, t, dur, vol, filtro, f0, f1, q = 1, seed = 1, a = 0.01) {
  const s = ctx.createBufferSource(); s.buffer = ruido(ctx, dur + a + 0.05, seed);
  const f = ctx.createBiquadFilter(); f.type = filtro; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain(); env(ctx, g, t, a, 0, dur, vol);
  s.connect(f).connect(g).connect(out); s.start(t); s.stop(t + a + dur + 0.05);
}

// Efeitos gravados (cópias tratadas por scripts/preparar_sons.py a partir de arquivos da Mixkit em audios/).
// Eles não vão para o Git (a licença da Mixkit não permite redistribuir os arquivos); sem eles, cada um cai
// numa versão sintetizada. AudioBuffer serve a qualquer contexto, então a exportação reaproveita os mesmos.
const sons = {};
export async function carregarSons(ctx) {
  await Promise.all(['apito_queda', 'whoosh', 'teclado'].map(async n => {
    try {
      const r = await fetch(`sons/${n}.wav`); if (!r.ok) throw new Error(r.status);
      sons[n] = await ctx.decodeAudioData(await r.arrayBuffer());
    } catch { delete sons[n]; }
  }));
}
function amostra(ctx, out, nome, t, vol, taxa = 1, dur = null) {
  const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = sons[nome]; s.playbackRate.value = taxa; g.gain.value = vol;
  s.connect(g).connect(out); s.start(Math.max(t, 0), 0);
  if (dur) { g.gain.setValueAtTime(vol, t + dur - 0.2); g.gain.linearRampToValueAtTime(0, t + dur); s.stop(t + dur); }
}

// Volume geral dos efeitos sob a narração (prévia e exportação usam o mesmo): 0,35 ≈ −4 dB em relação ao 0,55 anterior.
export const VOLUME_SFX = 0.35;

export function tocar(ctx, out, ev, t) {
  const v = ev.vol ?? 1, k = ev.seed ?? 1;
  switch (ev.tipo) {
    case 'pop': osc(ctx, out, t, 'sine', 380 * (ev.tom ?? 1), 900 * (ev.tom ?? 1), 0.09, 0.32 * v); break;
    case 'plim': // notificação
      osc(ctx, out, t, 'sine', 1318, 1318, 0.5, 0.16 * v); osc(ctx, out, t + 0.09, 'sine', 1760, 1760, 0.7, 0.14 * v);
      osc(ctx, out, t, 'triangle', 2637, 2637, 0.25, 0.03 * v); break;
    case 'boing': {
      const o = ctx.createOscillator(), l = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(140 * (ev.tom ?? 1), t); o.frequency.exponentialRampToValueAtTime(320 * (ev.tom ?? 1), t + 0.35);
      l.frequency.value = 22; lg.gain.value = 35; l.connect(lg).connect(o.frequency);
      env(ctx, g, t, 0.005, 0.02, 0.4, 0.35 * v); o.connect(g).connect(out);
      o.start(t); l.start(t); o.stop(t + 0.5); l.stop(t + 0.5); break;
    }
    case 'baque': osc(ctx, out, t, 'sine', 120, 45, 0.22, 0.5 * v); chiado(ctx, out, t, 0.08, 0.12 * v, 'lowpass', 900, 200, 0.7, k); break;
    case 'derrapa': chiado(ctx, out, t, ev.dur ?? 0.6, 0.12 * v, 'bandpass', 2600, 1300, 6, k, 0.03);
      osc(ctx, out, t, 'triangle', 1500, 900, ev.dur ?? 0.6, 0.025 * v, 0.03); break;
    case 'tecla': chiado(ctx, out, t, 0.025, 0.1 * v, 'highpass', 3000, 2500, 0.8, k, 0.001); break;
    case 'whoosh': { // gravado; "dur" mais longo = mais lento e grave. Pico do recorte em 0,15 s, alinhado ao pico do antigo (t + 0,08)
      if (!sons.whoosh) { chiado(ctx, out, t, ev.dur ?? 0.35, 0.22 * v, 'bandpass', 500, 3500, 1.4, k, 0.08); break; }
      const taxa = Math.min(Math.max(0.35 / (ev.dur ?? 0.35), 0.55), 1.3);
      amostra(ctx, out, 'whoosh', t + 0.08 - 0.15 / taxa, 0.5 * v, taxa); break;
    }
    case 'apito': // sobe até 0,27 s e desce até ~1,07 s
      if (sons.apito_queda) { amostra(ctx, out, 'apito_queda', t, 0.42 * v); break; }
      osc(ctx, out, t, 'sine', 340, 2300, 0.27, 0.12 * v, 0.02); osc(ctx, out, t + 0.27, 'sine', 2300, 1160, 0.8, 0.12 * v, 0.01); break;
    case 'teclado':
      if (sons.teclado) { amostra(ctx, out, 'teclado', t, 1.0 * v, 1, ev.dur); break; }
      for (let i = 0, x = t, s = 7; x < t + (ev.dur ?? 6); i++) { s = (s * 16807) % 2147483647; x += 0.075 + (s / 2147483647) * 0.08; tocar(ctx, out, { tipo: 'tecla', seed: i + 1, vol: v * 0.8 }, x); }
      break;
    case 'clique': chiado(ctx, out, t, 0.03, 0.16 * v, 'bandpass', 1800, 1500, 2, k, 0.001); break;
    case 'desliga': // LED apagando
      osc(ctx, out, t, 'square', 660 * (ev.tom ?? 1), 300 * (ev.tom ?? 1), 0.07, 0.025 * v); break;
    case 'queda': // último LED: o servidor morre
      osc(ctx, out, t, 'sawtooth', 220, 38, 0.9, 0.09 * v, 0.01); osc(ctx, out, t, 'sine', 110, 30, 0.9, 0.25 * v); break;
    case 'alarme':
      for (let i = 0; i < (ev.n ?? 4); i++) {
        osc(ctx, out, t + i * 0.42, 'square', 880, 880, 0.18, 0.045 * v); osc(ctx, out, t + i * 0.42 + 0.21, 'square', 660, 660, 0.18, 0.045 * v);
      } break;
    case 'liga': // servidor voltando
      [523, 659, 784, 1047].forEach((f, i) => osc(ctx, out, t + i * 0.09, 'sine', f, f, 0.35, 0.09 * v)); break;
    case 'susto': osc(ctx, out, t, 'triangle', 500, 1400, 0.12, 0.16 * v); break;
    case 'abre': chiado(ctx, out, t, 0.25, 0.08 * v, 'bandpass', 900, 1600, 2, k, 0.05); osc(ctx, out, t + 0.22, 'sine', 900, 900, 0.06, 0.05 * v); break;
    case 'brilho': [1568, 2093, 2637].forEach((f, i) => osc(ctx, out, t + i * 0.06, 'sine', f, f, 0.3, 0.05 * v)); break;
    case 'toque': osc(ctx, out, t, 'sine', 1200, 1100, 0.05, 0.12 * v); break;
    case 'estrelas': [2093, 2349, 2637, 2349].forEach((f, i) => osc(ctx, out, t + i * 0.12, 'triangle', f, f, 0.12, 0.03 * v)); break;
    case 'risada': for (let i = 0; i < 5; i++) osc(ctx, out, t + i * 0.11, 'triangle', 700 - i * 30, 600 - i * 30, 0.07, 0.05 * v); break;
    case 'plop': osc(ctx, out, t, 'sine', 260, 120, 0.12, 0.35 * v); break;
    case 'tum': osc(ctx, out, t, 'sine', 70, 40, 0.4, 0.4 * v); break;
  }
}

// Agenda os eventos a partir de "desde" (s do vídeo); "inicio" é a hora do AudioContext em que o vídeo estaria em 0.
export function agendar(ctx, out, eventos, desde, inicio) {
  for (const ev of eventos) if (ev.t >= desde - 0.01) tocar(ctx, out, ev, inicio + ev.t);
}
