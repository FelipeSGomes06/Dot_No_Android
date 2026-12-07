// Exportação quadro a quadro (servida por scripts/exportar.py). Usa o mesmo render(t), a mesma narração
// e a mesma lista de sons da prévia: o MP4 repete exatamente o que a prévia mostra.
import { agendar, carregarSons, VOLUME_SFX } from './audio.js';

function wavFloat(dados, sr) { // WAV IEEE float 32 bits, mono
  const b = new ArrayBuffer(44 + dados.length * 4), v = new DataView(b), txt = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  txt(0, 'RIFF'); v.setUint32(4, 36 + dados.length * 4, true); txt(8, 'WAVE'); txt(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 3, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 32, true); txt(36, 'data'); v.setUint32(40, dados.length * 4, true);
  new Float32Array(b, 44).set(dados); return b;
}

async function enviar(rota, corpo, tentativas = 4) { // tenta de novo se a conexão falhar
  for (let k = 1; ; k++) {
    try { const r = await fetch(rota, { method: 'POST', body: corpo }), t = await r.text(); if (!r.ok) throw new Error(`${rota}: ${t}`); return t; }
    catch (e) { if (k >= tentativas) throw e; await new Promise(ok => setTimeout(ok, 500 * k)); }
  }
}

export async function mixar(sr = 48000) {
  const v = window.video, off = new OfflineAudioContext(1, Math.ceil(sr * v.DURACAO), sr);
  await carregarSons(off);
  const narr = await fetch('narracao.wav').then(r => r.arrayBuffer()).then(b => off.decodeAudioData(b));
  const f = off.createBufferSource(); f.buffer = narr; f.connect(off.destination); f.start(v.N);
  const g = off.createGain(); g.gain.value = VOLUME_SFX; g.connect(off.destination); agendar(off, g, v.sfx, 0, 0);
  const d = (await off.startRendering()).getChannelData(0);
  let pico = 0; for (const x of d) pico = Math.max(pico, Math.abs(x));
  return { wav: wavFloat(d, sr), picoDb: 20 * Math.log10(pico) };
}

// Grava os quadros em trabalho/quadros/ (via scripts/exportar.py); pula os que já existem, então pode ser retomado.
// Depois: python scripts/codificar.py
export async function exportar({ fps = 30, largura = 1920, altura = 1080 } = {}) {
  const v = window.video, canvas = v.renderer.domElement, total = Math.round(v.DURACAO * fps);
  const prog = window.progressoExport = { quadro: 0, total, inicio: performance.now() };
  const { wav, picoDb } = await mixar(); prog.picoDb = picoDb;
  await enviar('/exportar/audio', wav);
  const feitos = new Set(await fetch('/exportar/feitos').then(r => r.json()));
  v.renderer.setPixelRatio(1); v.renderer.setSize(largura, altura, false); v.tamanho(largura, altura);
  try {
    for (let i = 0; i < total; i++) {
      if (!feitos.has(i)) {
        // a prévia redimensiona o canvas quando a janela muda: garante 1080p em todo quadro
        if (canvas.width !== largura || canvas.height !== altura) { v.renderer.setPixelRatio(1); v.renderer.setSize(largura, altura, false); v.tamanho(largura, altura); }
        v.render(i / fps); v.mostrar();
        if (canvas.width !== largura || canvas.height !== altura) throw new Error(`quadro ${i} saiu ${canvas.width}×${canvas.height}`);
        const png = await new Promise(ok => canvas.toBlob(ok, 'image/png'));
        await enviar(`/exportar/quadro?i=${i}`, png);
      }
      prog.quadro = i + 1;
    }
    prog.resultado = 'quadros prontos';
  } catch (e) { prog.erro = String(e); throw e; }
  finally { dispatchEvent(new Event('resize')); prog.segundos = (performance.now() - prog.inicio) / 1000; }
  return prog;
}
