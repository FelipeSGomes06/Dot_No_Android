// O vídeo inteiro como função do tempo: render(t) põe cada objeto, câmera, tela e texto na posição do
// instante t, sem estado entre quadros. A prévia e a exportação chamam a mesma função, quadro a quadro.
import * as T from './vendor/three.module.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';
import { createPhone, atualizarLuz } from './celular.js';
import { EffectComposer } from './vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from './vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './vendor/jsm/postprocessing/OutputPass.js';
import { criarRed, criarDot, criarSombra, posar, textura } from './personagens.js';

export const N = 2.6;          // a narração começa aqui (s do vídeo): tempo para reconhecer o Red
export const DURACAO = 90;
const PI = Math.PI, TAU = 2 * PI;

// ---------- utilidades de tempo ----------
const cl = x => Math.min(1, Math.max(0, x));
const lerp = (a, b, k) => a + (b - a) * k;
const fase = (t, a, b) => cl((t - a) / (b - a));
const suave = k => k * k * (3 - 2 * k);
const sai = k => 1 - (1 - k) ** 3;
const entra = k => k * k * k;
const io = k => k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
const volta = k => { const c = 1.9; return 1 + (c + 1) * (k - 1) ** 3 + c * (k - 1) ** 2; }; // passa do ponto e volta
const mola = (tau, f = 2.2, amort = 5) => tau <= 0 ? 0 : 1 - Math.exp(-amort * tau) * Math.cos(TAU * f * tau);
const tremor = (tau, f, amort) => tau <= 0 ? 0 : Math.exp(-amort * tau) * Math.sin(TAU * f * tau);
const pulinho = (t, a, b, h) => (t < a || t > b) ? 0 : h * Math.sin(PI * (t - a) / (b - a));
// chaves [t, valor, curva?]: a curva vale para o trecho que termina naquela chave
function kf(t, chaves) {
  if (t <= chaves[0][0]) return chaves[0][1];
  for (let i = 1; i < chaves.length; i++) {
    const [t1, v1, curva = io] = chaves[i], [t0, v0] = chaves[i - 1];
    if (t <= t1) {
      const k = curva(fase(t, t0, t1));
      return Array.isArray(v0) ? v0.map((x, j) => lerp(x, v1[j], k)) : lerp(v0, v1, k);
    }
  }
  return chaves[chaves.length - 1][1];
}
function aleatorio(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let x = Math.imul(seed ^ seed >>> 15, 1 | seed); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; }; }

// ---------- falas: tempos medidos na narração tratada (publico/falas.json) + N ----------
const F = {
  oi: 3.0, felipe: 4.32, esseRed: 5.45, bonitinho: 6.98, meuDot: 8.28, liberou: 10.99, dots: 11.69,
  computador: 15.25, nuvem: 16.27, consegue: 17.24, ganhei: 22.51, pensei: 23.68,
  ideia: 26.87, noticias: 28.04, abrirChat: 30.64, pensei2: 36.16, pegarCelular: 40.22,
  escolhe: 44.74, ia: 46.07, hardware: 46.45, formula: 47.37, manchete: 48.57, tocar: 52.15,
  leque: 53.17, balao: 56.41, saiuDoAr: 58.69, ar: 59.17, gostei: 59.98, acompanhar: 62.98,
  desbloqueio: 66.26, projeto: 71.36, android: 73.98, hospedagem: 76.2, futuro: 77.39, maca: 80.53,
  eVoce: 81.81, colocaria: 82.95,
};

// Momentos de ação (s do vídeo), encaixados no ritmo das falas
const A = {
  queda: 0.47, aterrissa: 1.25, // Red cai do céu na descida do apito (apito em 0,2 s: sobe até 0,47, desce até ~1,27)
  fotoEntra: 4.3, fotoSai: 6.25, revela: 8.28,
  corridaIni: 17.6, freia: 18.4, bate: 19.0, nuvemAjuda: 19.45, tomba: 20.15, pilha: 20.65,
  noticia: 27.6, percebe: 28.2, notebook: 29.2, pousa: 30.0, abreTampa: 30.1, digita: 31.4, fimDigita: 37.5,
  insert: 37.8, frente: 39.0, envia: 39.38, corteCelular: 39.6, acende: 39.75,
  revelaRed: 52.9, pergunta: 53.6, ledsIni: 54.6, ultimoLed: 58.55, vira: 58.95, percebeQueda: 59.35, caiu: 59.4,
  servidorVolta: 61.9, combinado: 62.98, trava: 64.7, destrava: 66.2,
  capacete: 71.5, cabo: 75.4, celular2: 77.5, maca: 80.45, piscada: 80.95, celular2Sai: 82.1,
  turma: 83.0, titulo: 85.0, escurece: 89.0,
};

// ---------- efeitos sonoros (mesma lista na prévia e na exportação) ----------
function listaSfx() {
  const s = [];
  const add = (t, tipo, o = {}) => s.push({ t, tipo, ...o });
  add(0.2, 'apito'); add(A.aterrissa, 'baque', { vol: 0.9 }); add(A.aterrissa + 0.03, 'plop', { vol: 0.4 });
  add(F.oi + 0.02, 'pop', { tom: 1.2, vol: 0.6 });
  add(A.fotoEntra, 'whoosh', { vol: 0.6 }); add(A.fotoEntra + 0.35, 'clique', { vol: 0.8 });
  add(F.esseRed + 0.05, 'whoosh', { dur: 0.5, vol: 0.5 });
  add(A.fotoSai, 'whoosh', { vol: 0.4 });
  add(F.bonitinho + 0.1, 'brilho', { vol: 0.9 });
  add(A.revela, 'whoosh', { dur: 1.2, vol: 0.45 });
  add(F.liberou + 0.33, 'pop', { tom: 0.9 }); add(F.dots + 0.33, 'pop', { tom: 1.1 });
  [0, 1, 2, 3, 4, 5, 6, 7].forEach(i => add(15.1 + i * 0.07, 'pop', { tom: 1.4 + i * 0.05, vol: 0.35 }));
  add(A.corridaIni - 0.3, 'boing', { tom: 1.6, vol: 0.4 });
  for (let t = A.corridaIni; t < A.freia; t += 0.2) add(t, 'tum', { vol: 0.25 });
  add(A.freia, 'derrapa', { dur: 0.6, vol: 1 });
  add(A.bate, 'boing', { vol: 1 }); add(A.bate, 'baque', { vol: 0.5 });
  add(A.nuvemAjuda, 'whoosh', { vol: 0.4 });
  add(A.tomba - 0.05, 'baque', { vol: 0.5 }); add(A.tomba + 0.5, 'baque', { vol: 0.65 }); add(A.tomba + 0.5, 'plop', { vol: 0.5 }); add(A.tomba + 0.3, 'susto', { vol: 0.5 });
  add(A.bate + 0.6, 'estrelas', { vol: 1 });
  add(20.9, 'risada', { vol: 0.8 });
  add(23.0, 'boing', { tom: 1.3, vol: 0.9 }); add(23.75, 'baque', { vol: 0.5 });
  add(F.pensei + 0.4, 'pop', { tom: 0.8, vol: 0.5 });
  add(A.noticia, 'plim', { vol: 1 });
  add(A.percebe, 'susto', { vol: 0.7 });
  add(A.notebook, 'whoosh', { vol: 0.5 }); add(A.pousa, 'baque', { vol: 0.5 });
  add(A.abreTampa, 'abre', { vol: 1 });
  add(30.8, 'whoosh', { dur: 0.5, vol: 0.4 });
  add(A.digita, 'teclado', { dur: A.fimDigita - A.digita });
  add(A.envia, 'clique', { vol: 1.2 }); add(A.envia + 0.02, 'whoosh', { dur: 0.3, vol: 0.8 });
  add(A.acende + 0.25, 'plim', { vol: 1.1 });
  add(F.ia, 'pop', { tom: 1 }); add(F.hardware, 'pop', { tom: 1.15 }); add(F.formula, 'pop', { tom: 1.3 });
  add(F.tocar, 'toque', { vol: 1 });
  add(A.revelaRed + 0.1, 'whoosh', { dur: 0.8, vol: 0.35 }); add(A.revelaRed + 0.4, 'tum', { vol: 0.3 }); add(A.revelaRed + 0.7, 'tum', { vol: 0.3 });
  add(A.pergunta, 'pop', { tom: 1.1, vol: 0.6 });
  for (const l of ordemLeds) add(l.t, 'desliga', { tom: 0.8 + l.i * 0.01, vol: 0.9 });
  add(A.ultimoLed, 'queda', { vol: 1 });
  add(A.percebeQueda, 'susto', { vol: 1 });
  add(A.caiu + 0.05, 'alarme', { n: 5, vol: 1 });
  add(A.servidorVolta, 'liga', { vol: 1 });
  add(A.combinado, 'pop', { tom: 1.2, vol: 0.5 });
  add(A.trava, 'clique', { vol: 0.6 }); add(A.destrava, 'clique', { vol: 0.6 }); add(A.destrava + 0.3, 'plim', { vol: 0.6 });
  add(A.capacete + 0.28, 'plop', { vol: 1 }); add(A.capacete + 0.45, 'pop', { tom: 0.7, vol: 0.5 });
  for (let i = 0; i < 6; i++) add(A.cabo + 0.15 + i * 0.25, 'pop', { tom: 1.6 + i * 0.08, vol: 0.18 });
  add(F.hospedagem + 0.05, 'pop', { tom: 1.0, vol: 0.6 });
  add(A.celular2, 'whoosh', { dur: 0.6, vol: 0.5 });
  add(A.maca + 0.32, 'plop', { vol: 0.8 }); add(A.maca + 0.55, 'plop', { vol: 0.35 });
  add(A.piscada + 0.1, 'brilho', { vol: 0.8 });
  add(A.celular2Sai, 'whoosh', { vol: 0.4 });
  ['sapo', 'rosa', 'amarelo', 'nuvem', 'laranja', 'azul', 'coracao'].forEach((_, i) => add(A.turma + i * 0.18, 'pop', { tom: 0.9 + i * 0.07, vol: 0.5 }));
  add(A.titulo, 'brilho', { vol: 1 });
  return s.sort((a, b) => a.t - b.t);
}

// LEDs do servidor: apagam em ordem embaralhada, o LED de energia por último
const ordemLeds = (() => {
  const r = aleatorio(5), idx = [...Array(25).keys()];
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  // começa espaçado e acelera, para o público notar antes do Red
  return idx.map((i, n) => ({ i, t: A.ledsIni + 3.6 * Math.pow(n / 24, 0.8) }));
})();

// ---------- montagem da cena ----------
export async function criarVideo(renderer) {
  const cena = new T.Scene();
  const cam = new T.PerspectiveCamera(32, 16 / 9, 0.05, 200); cena.add(cam);
  const pm = new T.PMREMGenerator(renderer);
  cena.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  cena.environmentIntensity = 0.55;
  renderer.toneMapping = T.NeutralToneMapping; renderer.toneMappingExposure = 1.0;

  const hemi = new T.HemisphereLight(0xfff4e6, 0x6a5560, 0.85 * PI * 0.55); cena.add(hemi);
  const luz = new T.DirectionalLight(0xffffff, 1.0 * PI * 0.62); luz.position.set(-3, 5, 6); cena.add(luz);
  const contra = new T.DirectionalLight(0x9fb0ff, 0.6 * PI * 0.5); contra.position.set(4, 2.5, -5); cena.add(contra);
  const alarme = new T.PointLight(0xff2a1a, 0, 9, 1.5); cena.add(alarme);
  const telaLuz = new T.PointLight(0x9cc8ff, 0, 3, 2); cena.add(telaLuz);

  // fundos: um degradê fixo na tela para cada cenário, chão da mesma cor e neblina para sumir o horizonte
  const fundoA = textura(4, 256, x => { const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#e9e3f3'); g.addColorStop(0.62, '#f6ece6'); g.addColorStop(1, '#f3e6dc'); x.fillStyle = g; x.fillRect(0, 0, 4, 256); });
  const fundoB = textura(512, 288, x => { const g = x.createRadialGradient(256, 110, 10, 256, 140, 330); g.addColorStop(0, '#46535c'); g.addColorStop(0.72, '#1a2127'); g.addColorStop(1, '#12171c'); x.fillStyle = g; x.fillRect(0, 0, 512, 288); });
  const chaoA = new T.Mesh(new T.CircleGeometry(60, 64), new T.MeshStandardMaterial({ color: 0xf2e5db, roughness: 0.95 }));
  chaoA.rotation.x = -PI / 2; cena.add(chaoA);
  const chaoB = new T.Mesh(new T.CircleGeometry(40, 64), new T.MeshStandardMaterial({ color: 0x1b2228, roughness: 0.8, metalness: 0.1 }));
  chaoB.rotation.x = -PI / 2; chaoB.position.x = 100; cena.add(chaoB);
  const neblinaA = new T.Fog(0xf3e8e0, 18, 45), neblinaB = new T.Fog(0x161c21, 9, 26);

  // ---- personagens ----
  const red = criarRed(); red.grupo.scale.setScalar(0.85); cena.add(red.grupo);
  red.sombra = criarSombra(0.85); cena.add(red.sombra);
  const tipos = ['sapo', 'rosa', 'amarelo', 'nuvem', 'laranja', 'azul', 'coracao'];
  const D = {};
  for (const k of tipos) { D[k] = criarDot(k); cena.add(D[k].grupo); D[k].sombra = criarSombra(0.8); cena.add(D[k].sombra); }

  // ---- sprites (pontos de exclamação, estrelas, gotas...) ----
  const fonte = (peso, px) => `${peso} ${px}px "Baloo 2", system-ui, sans-serif`;
  const texDesenho = (txt, cor, px = 96, contorno = null) => textura(128, 128, x => {
    x.font = fonte(800, px); x.textAlign = 'center'; x.textBaseline = 'middle';
    if (contorno) { x.lineWidth = 10; x.strokeStyle = contorno; x.strokeText(txt, 64, 70); }
    x.fillStyle = cor; x.fillText(txt, 64, 70);
  });
  const texEstrela = textura(128, 128, x => {
    x.fillStyle = '#ffd23f'; x.strokeStyle = '#c98a00'; x.lineWidth = 5; x.beginPath();
    for (let i = 0; i < 10; i++) { const a = -PI / 2 + i * PI / 5, r = i % 2 ? 22 : 54; x.lineTo(64 + r * Math.cos(a), 64 + r * Math.sin(a)); }
    x.closePath(); x.fill(); x.stroke();
  });
  const texCoracao = textura(128, 128, x => {
    x.fillStyle = '#ff5f8f'; x.beginPath(); x.moveTo(64, 108);
    x.bezierCurveTo(10, 70, 14, 22, 44, 22); x.bezierCurveTo(56, 22, 62, 32, 64, 40);
    x.bezierCurveTo(66, 32, 72, 22, 84, 22); x.bezierCurveTo(114, 22, 118, 70, 64, 108); x.fill();
  });
  const texGota = textura(128, 128, x => {
    x.fillStyle = '#7fd0ff'; x.strokeStyle = '#2f8fd0'; x.lineWidth = 5; x.beginPath(); x.moveTo(64, 14);
    x.bezierCurveTo(70, 40, 100, 62, 100, 84); x.arc(64, 84, 36, 0, PI); x.bezierCurveTo(28, 62, 58, 40, 64, 14); x.fill(); x.stroke();
    x.fillStyle = 'rgba(255,255,255,.8)'; x.beginPath(); x.ellipse(52, 82, 8, 13, 0.4, 0, TAU); x.fill();
  });
  const texPoeira = textura(64, 64, x => { const g = x.createRadialGradient(32, 32, 2, 32, 32, 30); g.addColorStop(0, 'rgba(236,222,206,.95)'); g.addColorStop(1, 'rgba(236,222,206,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); });
  const texBrilho = textura(64, 64, x => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); });
  const texNota = texDesenho('♪', '#f2a98f', 92);
  const texExcl = texDesenho('!', '#ff4a24', 104, '#fff');
  const texPensa = textura(256, 256, x => {
    x.fillStyle = '#fffdf8'; x.strokeStyle = '#2b2622'; x.lineWidth = 7;
    const bola = (cx, cy, r) => { x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.fill(); x.stroke(); };
    bola(40, 222, 12); bola(70, 190, 19);
    x.beginPath(); x.ellipse(150, 105, 88, 76, 0, 0, TAU); x.fill(); x.stroke();
    x.font = fonte(800, 120); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#db532f'; x.fillText('?', 150, 115);
  });
  function sprite(tex, aditivo = false) {
    const s = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: aditivo ? T.AdditiveBlending : T.NormalBlending }));
    s.visible = false; cena.add(s); return s;
  }
  const pool = n => Array.from({ length: n }, () => null);
  const notas = pool(4).map(() => sprite(texNota));
  const coracoes = pool(3).map(() => sprite(texCoracao));
  const estrelas = pool(4).map(() => sprite(texEstrela));
  const gotas = pool(8).map(() => sprite(texGota));
  const poeira = pool(10).map(() => sprite(texPoeira));
  const excl = sprite(texExcl), pensa = sprite(texPensa);
  const brilhosLed = [];

  // ---- foto do Felipe (polaroide). Sem a foto no projeto, mostra um lugar marcado. ----
  const temFoto = await fetch('felipe.jpg', { method: 'HEAD' }).then(r => r.ok).catch(() => false);
  const imgFoto = temFoto ? await new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.src = 'felipe.jpg'; }) : null;
  const texFoto = textura(520, 620, x => {
    x.fillStyle = '#fbf8f2'; x.fillRect(0, 0, 520, 620);
    if (imgFoto) {
      const s = Math.max(460 / imgFoto.width, 460 / imgFoto.height), w = imgFoto.width * s, h = imgFoto.height * s;
      x.save(); x.beginPath(); x.rect(30, 30, 460, 460); x.clip(); x.drawImage(imgFoto, 30 + (460 - w) / 2, 30 + (460 - h) / 2, w, h); x.restore();
    } else {
      x.fillStyle = '#d9d2c8'; x.fillRect(30, 30, 460, 460);
      x.fillStyle = '#bdb3a6'; x.beginPath(); x.arc(260, 210, 88, 0, TAU); x.fill();
      x.beginPath(); x.ellipse(260, 470, 170, 150, 0, PI, TAU); x.fill();
      x.fillStyle = '#8a7f72'; x.font = fonte(600, 30); x.textAlign = 'center'; x.fillText('foto do Felipe aqui', 260, 66);
    }
    x.fillStyle = '#2b2622'; x.font = fonte(800, 64); x.textAlign = 'center'; x.fillText('Felipe', 260, 575);
  });
  const foto = new T.Mesh(new T.PlaneGeometry(1.3, 1.55), new T.MeshStandardMaterial({ map: texFoto, roughness: 0.7 }));
  cena.add(foto);

  // ---- nuvenzinhas com computador, uma por personagem ----
  const nuvens = [];
  const brancoNuvem = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  for (let i = 0; i < 8; i++) {
    const g = new T.Group();
    for (const [x, y, r] of [[-0.22, 0, 0.2], [0, 0.08, 0.26], [0.24, 0, 0.19], [0.05, -0.06, 0.2]]) { const b = new T.Mesh(new T.SphereGeometry(r, 18, 12), brancoNuvem); b.position.set(x, y, 0); b.scale.z = 0.7; g.add(b); }
    const mon = new T.Mesh(new T.BoxGeometry(0.3, 0.2, 0.03), new T.MeshStandardMaterial({ color: 0x2a2f36 })); mon.position.set(0, 0.06, 0.2); g.add(mon);
    const tel = new T.Mesh(new T.PlaneGeometry(0.25, 0.15), new T.MeshBasicMaterial({ color: 0x7fd4ff })); tel.position.set(0, 0.06, 0.216); g.add(tel);
    g.visible = false; cena.add(g); nuvens.push(g);
  }

  // ---- notícia flutuante ----
  const texCartao = textura(512, 360, x => {
    x.fillStyle = '#fefdf8'; x.strokeStyle = '#2b2622'; x.lineWidth = 8;
    x.beginPath(); x.roundRect(8, 8, 496, 344, 30); x.fill(); x.stroke();
    x.fillStyle = '#db532f'; x.beginPath(); x.roundRect(8, 8, 496, 74, [30, 30, 0, 0]); x.fill();
    x.fillStyle = '#fff'; x.font = fonte(800, 46); x.textBaseline = 'middle'; x.fillText('NOTÍCIA NOVA', 36, 48);
    x.fillStyle = '#2b2622'; x.font = fonte(800, 44); x.textBaseline = 'alphabetic';
    ['Muse, agente pessoal', 'da Meta, aparece na', 'App Store alemã'].forEach((l, i) => x.fillText(l, 36, 140 + i * 54));
    x.fillStyle = '#ffe2d6'; x.fillRect(408, 282, 68, 48); x.strokeStyle = '#2b2622'; x.lineWidth = 4; x.strokeRect(408, 282, 68, 48);
    x.fillStyle = '#2b2622'; x.font = fonte(800, 32); x.fillText('IA', 425, 318);
  });
  const cartao = new T.Mesh(new T.PlaneGeometry(1.4, 0.98), new T.MeshBasicMaterial({ map: texCartao, transparent: true, toneMapped: false }));
  cena.add(cartao);

  // ---- notebook do Red ----
  const note = new T.Group(); note.scale.setScalar(0.72); cena.add(note);
  const cinzaNote = new T.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.45, metalness: 0.5 });
  const base = new T.Mesh(new T.BoxGeometry(1.5, 0.07, 1.0), cinzaNote); base.position.y = 0.035; note.add(base);
  const teclado = new T.Mesh(new T.PlaneGeometry(1.3, 0.55), new T.MeshStandardMaterial({ color: 0x1d2025, roughness: 0.8 }));
  teclado.rotation.x = -PI / 2; teclado.position.set(0, 0.072, -0.05); note.add(teclado);
  const dobradica = new T.Group(); dobradica.position.set(0, 0.07, 0.5); note.add(dobradica);
  const tampa = new T.Mesh(new T.BoxGeometry(1.5, 1.0, 0.05), cinzaNote); tampa.position.set(0, 0.5, 0.025); dobradica.add(tampa);
  const adesivo = new T.Mesh(new T.CircleGeometry(0.16, 32), new T.MeshStandardMaterial({ color: 0xdb532f, roughness: 0.6 }));
  adesivo.position.set(0, 0.5, 0.052); dobradica.add(adesivo);
  const canvasNote = document.createElement('canvas'); canvasNote.width = 720; canvasNote.height = 460;
  const texNote = new T.CanvasTexture(canvasNote); texNote.colorSpace = T.SRGBColorSpace; texNote.anisotropy = 8;
  const telaNote = new T.Mesh(new T.PlaneGeometry(1.38, 0.88), new T.MeshBasicMaterial({ map: texNote, toneMapped: false }));
  telaNote.position.set(0, 0.5, -0.002); telaNote.rotation.y = PI; dobradica.add(telaNote);
  const msgNote = 'Felipe, saiu agora: Muse, agente pessoal da Meta, aparece na App Store alemã.';
  let chaveNote = '';
  function desenharNote(chars, cursorEnviar, enviado) {
    const k = `${chars}|${cursorEnviar}|${enviado}`; if (k === chaveNote) return; chaveNote = k;
    const x = canvasNote.getContext('2d');
    x.fillStyle = '#f4efe8'; x.fillRect(0, 0, 720, 460);
    x.fillStyle = '#2b2622'; x.fillRect(0, 0, 720, 70);
    x.fillStyle = '#db532f'; x.beginPath(); x.arc(44, 35, 22, 0, TAU); x.fill();
    x.fillStyle = '#fff'; x.font = fonte(800, 34); x.textBaseline = 'middle'; x.fillText('Para: Felipe', 82, 37);
    x.fillStyle = '#fff'; x.strokeStyle = '#2b2622'; x.lineWidth = 4;
    x.beginPath(); x.roundRect(30, 96, 660, 250, 22); x.fill(); x.stroke();
    x.fillStyle = '#2b2622'; x.font = fonte(700, 36); x.textBaseline = 'alphabetic';
    const txt = msgNote.slice(0, chars); let linha = '', y = 146;
    for (const p of txt.split(' ')) { const tl = linha ? linha + ' ' + p : p; if (x.measureText(tl).width > 610) { x.fillText(linha, 54, y); linha = p; y += 46; } else linha = tl; }
    x.fillText(linha + (chars < msgNote.length && Math.floor(chars / 3) % 2 === 0 ? '|' : ''), 54, y);
    x.fillStyle = enviado ? '#9a3a1c' : (cursorEnviar ? '#f06a3e' : '#db532f');
    x.beginPath(); x.roundRect(470, 370, 220, 66, 33); x.fill();
    x.fillStyle = '#fff'; x.font = fonte(800, 36); x.textBaseline = 'middle'; x.textAlign = 'center'; x.fillText(enviado ? 'Enviado ✓' : 'Enviar ➤', 580, 404); x.textAlign = 'left';
    texNote.needsUpdate = true;
  }
  const aviao = new T.Mesh(new T.ConeGeometry(0.08, 0.26, 3), new T.MeshBasicMaterial({ color: 0xffffff })); aviao.rotation.z = -PI / 2; cena.add(aviao);

  // ---- celular do Felipe ----
  const imgTela = await new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.src = 'tela.jpg'; });
  const canvasTela = document.createElement('canvas'); canvasTela.width = 702; canvasTela.height = 1600;
  const texTela = new T.CanvasTexture(canvasTela); texTela.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const celular = createPhone(texTela, 702 / 1600); celular.scale.setScalar(0.02); cena.add(celular);
  const brilhoTela = celular.getObjectByName('Tela').material.userData.screenPower;
  // sombra de contato: o celular fica em pé no chão do set B
  const sombraCel = criarSombra(0.8); sombraCel.position.set(100, 0.004, 0); sombraCel.scale.set(0.95, 0.32, 1); sombraCel.material.opacity = 0.85; cena.add(sombraCel);
  // balão do widget na imagem: interior creme de (110,570) a (659,787)
  const BAL = { x: 111, y: 571, w: 547, h: 215 };
  let chaveTela = '';
  function texto(x, txt, px, peso, cor, x0, y0, largura, entre) {
    x.font = fonte(peso, px); x.fillStyle = cor; let linha = '', y = y0;
    for (const p of txt.split(' ')) { const tl = linha ? linha + ' ' + p : p; if (x.measureText(tl).width > largura) { x.fillText(linha, x0, y); linha = p; y += entre; } else linha = tl; }
    x.fillText(linha, x0, y); return y;
  }
  function desenharTela(estado, extra = {}) {
    const k = JSON.stringify([estado, extra]); if (k === chaveTela) return; chaveTela = k;
    const x = canvasTela.getContext('2d');
    x.drawImage(imgTela, 0, 0);
    if (estado !== 'noticia') {
      x.fillStyle = '#fefdf8'; x.beginPath(); x.roundRect(BAL.x, BAL.y, BAL.w, BAL.h, 26); x.fill();
      x.textBaseline = 'alphabetic';
      const dx = extra.tremor ?? 0;
      if (estado === 'pergunta') {
        texto(x, 'O que você deseja saber?', 64, 800, '#2b2622', 140, 670, 470, 74);
      } else if (estado === 'caiu') {
        x.fillStyle = extra.pisca ? '#ffe9e4' : '#fefdf8'; x.beginPath(); x.roundRect(BAL.x, BAL.y, BAL.w, BAL.h, 26); x.fill();
        texto(x, 'O SEU SITE', 78, 800, '#d3261a', 140 + dx, 668, 520, 70);
        x.font = fonte(800, 84); x.fillStyle = '#d3261a'; x.fillText('CAIU!!!!', 140 - dx, 752);
      } else if (estado === 'combinado') {
        x.font = fonte(800, 34); x.fillStyle = '#b4401e'; x.fillText('Combinado!', 140, 628);
        texto(x, 'Vou acompanhar IA, hardware e Fórmula 1 pra você.', 34, 800, '#2b2622', 140, 670, 490, 40);
      } else if (estado === 'voce') {
        x.font = fonte(800, 34); x.fillStyle = '#b4401e'; x.fillText('E você?', 140, 628);
        texto(x, 'O que o seu Dot vai acompanhar?', 40, 800, '#2b2622', 140, 678, 490, 48);
      }
    }
    if (extra.destaque) { // "a manchete aparece aqui, do lado do relógio"
      x.save(); x.strokeStyle = `rgba(255,140,60,${extra.destaque})`; x.lineWidth = 10; x.shadowColor = '#ff8a3c'; x.shadowBlur = 24;
      x.beginPath(); x.roundRect(BAL.x - 14, BAL.y - 14, BAL.w + 28, BAL.h + 28, 36); x.stroke(); x.restore();
    }
    if (extra.toque) { // dedo tocando no balão
      const k2 = extra.toque; x.save();
      x.fillStyle = `rgba(40,30,25,${0.18 * (1 - k2)})`; x.beginPath(); x.roundRect(BAL.x, BAL.y, BAL.w, BAL.h, 26); x.fill();
      x.strokeStyle = `rgba(255,255,255,${1 - k2})`; x.lineWidth = 8; x.beginPath(); x.arc(420, 690, 20 + 110 * k2, 0, TAU); x.stroke();
      x.fillStyle = `rgba(255,255,255,${0.7 * (1 - k2)})`; x.beginPath(); x.arc(420, 690, 34, 0, TAU); x.fill(); x.restore();
    }
    texTela.needsUpdate = true;
  }

  // ---- segundo celular, "da maçã" ----
  const canvasT2 = document.createElement('canvas'); canvasT2.width = 702; canvasT2.height = 1600;
  const texT2 = new T.CanvasTexture(canvasT2);
  let chaveT2 = '';
  function desenharT2(bolha) {
    const k = String(bolha); if (k === chaveT2) return; chaveT2 = k;
    const x = canvasT2.getContext('2d');
    const g = x.createLinearGradient(0, 0, 702, 1600); g.addColorStop(0, '#f6d9e6'); g.addColorStop(0.5, '#cfd8f6'); g.addColorStop(1, '#a9c2ee');
    x.fillStyle = g; x.fillRect(0, 0, 702, 1600);
    x.fillStyle = 'rgba(255,255,255,.92)'; x.font = fonte(600, 210); x.textAlign = 'center'; x.fillText('10:47', 351, 420);
    x.font = fonte(600, 40); x.fillText('segunda-feira, 7 de dezembro', 351, 190);
    if (bolha > 0) {
      x.globalAlpha = bolha; x.fillStyle = '#fefdf8'; x.strokeStyle = '#2b2622'; x.lineWidth = 6;
      x.beginPath(); x.roundRect(110, 640, 482, 150, 26); x.fill(); x.stroke();
      x.fillStyle = '#2b2622'; x.font = fonte(800, 62); x.fillText('Quem sabe?', 351, 738);
      x.fillStyle = '#db532f'; x.beginPath(); x.arc(150, 600, 50, 0, TAU); x.fill();
      x.fillStyle = '#111'; x.beginPath(); x.arc(132, 596, 15, 0, TAU); x.arc(168, 596, 15, 0, TAU); x.fill();
      x.globalAlpha = 1;
    }
    x.textAlign = 'left'; texT2.needsUpdate = true;
  }
  desenharT2(0);
  const celular2 = createPhone(texT2, 702 / 1600); celular2.scale.setScalar(0.02); cena.add(celular2);
  celular2.traverse(o => {
    if (!o.isMesh || o.name === 'Tela') return;
    const nome = o.name;
    if (['Chassi', 'Aro polido', 'Volume', 'Liga-desliga', 'Aro da lente', 'USB-C aro', 'Ilha de câmeras'].includes(nome)) o.material = new T.MeshStandardMaterial({ color: 0xdcdfe3, metalness: 0.85, roughness: 0.22 });
    if (nome === 'Tampa acetinada') o.material = new T.MeshStandardMaterial({ color: 0xeef0f2, metalness: 0.3, roughness: 0.35 });
  });
  const brilhoT2 = celular2.getObjectByName('Tela').material.userData.screenPower;
  const maca = new T.Group(); cena.add(maca); const ESC_MACA = 1.3;
  const gMaca = new T.SphereGeometry(0.24, 64, 48), pm2 = gMaca.attributes.position, cores = [];
  const boca = new T.Vector3(0.27, 0.03, 0.1), rBoca = 0.13, pv = new T.Vector3(), casca = new T.Color(0xd8262b), polpa = new T.Color(0xf4e6bf);
  for (let i = 0; i < pm2.count; i++) {
    pv.fromBufferAttribute(pm2, i);
    pv.y *= 1 - 0.18 * Math.exp(-((pv.x * pv.x + pv.z * pv.z) / 0.004)) * Math.sign(pv.y); // covinhas em cima e embaixo
    const dv = pv.clone().sub(boca), ang = Math.atan2(dv.y, dv.z);
    const r = rBoca * (1 + 0.09 * Math.cos(5 * ang)); // marcas dos dentes na borda
    const dentro = dv.length() < r;
    if (dentro) pv.copy(boca).add(dv.setLength(r)); // empurra para a superfície da mordida (côncava)
    pm2.setXYZ(i, pv.x, pv.y, pv.z);
    const c = dentro ? polpa : casca; cores.push(c.r, c.g, c.b);
  }
  gMaca.setAttribute('color', new T.Float32BufferAttribute(cores, 3)); gMaca.computeVertexNormals();
  const macaCorpo = new T.Mesh(gMaca, new T.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.32, clearcoat: 0.5 }));
  macaCorpo.scale.set(1.05, 0.95, 1); maca.add(macaCorpo);
  const cabinho = new T.Mesh(new T.CylinderGeometry(0.014, 0.018, 0.12, 8), new T.MeshStandardMaterial({ color: 0x5a3a1e })); cabinho.position.y = 0.26; cabinho.rotation.z = 0.2; maca.add(cabinho);
  const folha = new T.Mesh(new T.SphereGeometry(0.07, 12, 8), new T.MeshStandardMaterial({ color: 0x4caf3c, roughness: 0.6 })); folha.scale.set(1.5, 0.3, 0.7); folha.position.set(0.08, 0.28, 0); folha.rotation.z = 0.5; maca.add(folha);

  // ---- servidor do site ----
  const servidor = new T.Group(); servidor.position.set(101.95, 0, -1.0); servidor.rotation.y = -0.35; cena.add(servidor);
  const metalEsc = new T.MeshStandardMaterial({ color: 0x2b323a, metalness: 0.6, roughness: 0.4 });
  const rack = new T.Mesh(new T.BoxGeometry(1.35, 2.5, 1.0), metalEsc); rack.position.y = 1.25; servidor.add(rack);
  const leds = [];
  for (let u = 0; u < 5; u++) {
    const gaveta = new T.Mesh(new T.BoxGeometry(1.18, 0.36, 0.04), new T.MeshStandardMaterial({ color: 0x3c4550, metalness: 0.5, roughness: 0.5 }));
    gaveta.position.set(0, 0.4 + u * 0.42, 0.51); servidor.add(gaveta);
    for (let i = 0; i < 5; i++) {
      const m = new T.Mesh(new T.BoxGeometry(0.07, 0.05, 0.02), new T.MeshBasicMaterial({ color: 0x35ff7a, toneMapped: false }));
      m.position.set(-0.42 + i * 0.12, 0.4 + u * 0.42, 0.535); servidor.add(m);
      const b = new T.Sprite(new T.SpriteMaterial({ map: texBrilho, color: 0x35ff7a, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
      b.scale.setScalar(0.14); b.position.copy(m.position).add(new T.Vector3(0, 0, 0.02)); servidor.add(b);
      leds.push({ m, b });
    }
  }
  const ledForca = new T.Mesh(new T.CircleGeometry(0.06, 24), new T.MeshBasicMaterial({ color: 0x35ff7a, toneMapped: false }));
  ledForca.position.set(0.45, 2.38, 0.505); servidor.add(ledForca);
  const brilhoForca = new T.Sprite(new T.SpriteMaterial({ map: texBrilho, color: 0x35ff7a, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
  brilhoForca.scale.setScalar(0.24); brilhoForca.position.set(0.45, 2.38, 0.525); servidor.add(brilhoForca);
  const texSite = textura(256, 64, x => { x.fillStyle = '#1c2228'; x.fillRect(0, 0, 256, 64); x.fillStyle = '#9fb2c4'; x.font = fonte(800, 40); x.textBaseline = 'middle'; x.fillText('SITE', 18, 36); x.fillRect(120, 30, 118, 4); });
  const placaSite = new T.Mesh(new T.PlaneGeometry(0.56, 0.14), new T.MeshBasicMaterial({ map: texSite }));
  placaSite.position.set(-0.22, 2.38, 0.505); servidor.add(placaSite);

  // cabo de dados do servidor ao celular (hospedagem)
  const curva = new T.QuadraticBezierCurve3(new T.Vector3(101.75, 2.5, -0.55), new T.Vector3(101.1, 3.5, 0.1), new T.Vector3(100.55, 2.4, 0.05));
  const cabo = new T.Mesh(new T.TubeGeometry(curva, 64, 0.018, 8), new T.MeshBasicMaterial({ color: 0x5fd0ff, transparent: true, opacity: 0, toneMapped: false })); cena.add(cabo);
  const pulsos = Array.from({ length: 6 }, () => { const s = sprite(texBrilho, true); s.material.color.set(0x8fe0ff); return s; });

  // ---- etiquetas de papel (categorias) e plaquinha "hospedagem" ----
  const etiqueta = (txt, cor, w = 360) => textura(w, 120, x => {
    x.fillStyle = 'rgba(0,0,0,.85)'; x.fillRect(14, 16, w - 22, 96);
    x.fillStyle = cor; x.fillRect(6, 6, w - 22, 96);
    x.strokeStyle = '#2b2622'; x.lineWidth = 5; x.strokeRect(6, 6, w - 22, 96);
    x.fillStyle = '#2b2622'; x.font = fonte(800, 56); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, (w - 16) / 2 + 3, 58);
  });
  const placa = (tex, w) => { const m = new T.Mesh(new T.PlaneGeometry(w, w / 3), new T.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false })); m.visible = false; cena.add(m); return m; };
  const tags = [placa(etiqueta('IA', '#ffe2d6', 220), 0.9), placa(etiqueta('Hardware', '#dff3e4', 400), 1.6), placa(etiqueta('Fórmula 1', '#fff1c7', 400), 1.6)];
  const placaHosp = placa(etiqueta('hospedagem', '#dcefff', 460), 1.35);

  // cone de obra
  const cone = new T.Group(); cena.add(cone);
  const laranjaCone = new T.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.5 });
  const corpoCone = new T.Mesh(new T.ConeGeometry(0.22, 0.6, 24), laranjaCone); corpoCone.position.y = 0.32; cone.add(corpoCone);
  const faixa = new T.Mesh(new T.CylinderGeometry(0.12, 0.155, 0.1, 24), new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 })); faixa.position.y = 0.33; cone.add(faixa);
  const pe = new T.Mesh(new T.BoxGeometry(0.5, 0.05, 0.5), laranjaCone); pe.position.y = 0.025; cone.add(pe);

  // ---- título ----
  const texTitulo = textura(1400, 300, x => {
    x.font = fonte(800, 190); x.textBaseline = 'middle'; x.textAlign = 'center';
    x.lineWidth = 26; x.strokeStyle = '#1b1613'; x.lineJoin = 'round';
    x.strokeText('Dot no android', 700, 160);
    const g = x.createLinearGradient(0, 60, 0, 250); g.addColorStop(0, '#fffaf0'); g.addColorStop(1, '#ffe2cc');
    x.fillStyle = g; x.fillText('Dot no android', 700, 160);
    x.fillStyle = '#7fd0ff'; x.fillText('Dot', 700 - x.measureText('Dot no android').width / 2 + x.measureText('Dot').width / 2, 160);
  });
  const titulo = new T.Mesh(new T.PlaneGeometry(4.2, 0.9), new T.MeshBasicMaterial({ map: texTitulo, transparent: true, toneMapped: false })); cena.add(titulo);

  // fade para preto preso à câmera
  const veu = new T.Mesh(new T.PlaneGeometry(4, 4), new T.MeshBasicMaterial({ color: 0x000000, transparent: true, depthTest: false, depthWrite: false }));
  veu.position.z = -0.2; veu.renderOrder = 999; cam.add(veu);

  // ---------- planos de câmera: [tempo, posição, alvo]; um plano novo é um corte seco ----------
  const R0 = [-5.0, 0, 1.5];
  const rel = (dx, dy, dz) => [R0[0] + dx, R0[1] + dy, R0[2] + dz];
  const PLANOS = [
    { ini: 0, chaves: [
      // de frente-direita, olhando para a esquerda: atrás do Red só o fundo vazio, a turma fica fora do quadro
      [0, rel(2.3, 1.05, 7.0), rel(-0.2, 0.9, 0)], [F.oi, rel(1.8, 0.98, 5.3), rel(-0.15, 0.88, 0)], [A.fotoEntra - 0.05, rel(1.75, 0.98, 5.1), rel(-0.15, 0.88, 0)],
      [A.fotoEntra + 0.6, rel(2.65, 1.0, 5.6), rel(0.75, 0.92, -0.3)], [A.fotoSai, rel(2.6, 1.0, 5.4), rel(0.75, 0.92, -0.3)],
      [F.bonitinho - 0.05, rel(1.45, 0.92, 4.1), rel(-0.1, 0.86, 0)], [A.revela, rel(1.4, 0.92, 3.9), rel(-0.1, 0.86, 0)],
      [10.4, [-0.5, 3.8, 11.2], [-0.4, 0.45, -1.0]], [A.corridaIni - 0.3, [-0.5, 3.5, 10.8], [-0.2, 0.5, -1.0]],
      [A.freia, [0.0, 2.0, 9.6], [0.2, 0.55, -0.6]], [A.bate, [0.4, 1.8, 8.8], [0.6, 0.55, -0.5]], [21.6, [0.6, 1.85, 9.0], [0.7, 0.55, -0.6]],
      [23.9, [0.4, 1.9, 9.4], [0.4, 0.55, -0.6]], [24.9, rel(1.4, 1.6, 5.2), rel(1.2, 1.0, -1.2)], [26.8, rel(1.2, 1.5, 4.6), rel(1.0, 1.0, -1.2)],
      [A.noticia + 0.2, rel(1.0, 1.55, 5.2), rel(0.85, 1.25, -0.3)], [A.notebook, rel(1.0, 1.55, 5.0), rel(0.85, 1.25, -0.3)],
      [A.pousa + 0.4, rel(0.4, 1.35, 4.4), rel(0.1, 0.8, 0.2)], [A.insert, rel(0.3, 1.3, 3.8), rel(0.05, 0.8, 0.2)],
    ] },
    { ini: A.insert, chaves: [[A.insert, rel(1.05, 2.15, -0.15), rel(0.0, 0.5, 1.75)], [A.frente, rel(0.85, 1.95, 0.25), rel(0.0, 0.5, 1.75)]] },
    { ini: A.frente, chaves: [[A.frente, rel(0.25, 1.15, 3.4), rel(0.0, 0.85, 0.1)], [A.corteCelular, rel(0.22, 1.12, 3.1), rel(0.0, 0.85, 0.1)]] },
    { ini: A.corteCelular, chaves: [
      [A.corteCelular, [100.0, 1.75, 3.9], [100, 1.75, 0]], [40.6, [100.0, 1.78, 3.7], [100, 1.78, 0]], [41.9, [100.02, 1.95, 2.05], [100, 1.95, 0]],
      [F.escolhe - 0.3, [100.0, 1.95, 2.0], [100, 1.95, 0]],
      [F.escolhe + 0.4, [100, 1.95, 5.0], [100, 1.85, 0]], [F.manchete, [100, 1.95, 5.0], [100, 1.85, 0]],
      [F.manchete + 0.7, [100.03, 2.22, 2.6], [100, 2.2, 0]], [A.revelaRed, [100.03, 2.22, 2.5], [100, 2.2, 0]],
      [A.revelaRed + 1.3, [100.0, 1.75, 6.3], [100.05, 1.45, -0.2]], [A.ultimoLed, [100.2, 1.75, 5.95], [100.2, 1.45, -0.2]],
      [A.percebeQueda, [100.18, 1.75, 5.9], [100.18, 1.45, -0.2]], [A.caiu + 0.35, [99.75, 1.7, 5.5], [99.65, 1.5, 0.3], sai],
      [A.servidorVolta, [99.8, 1.7, 5.45], [99.65, 1.5, 0.3]], [A.servidorVolta + 1.2, [100.2, 1.75, 6.0], [100.2, 1.45, -0.2]],
      [A.destrava - 0.3, [100.2, 1.75, 5.8], [100.2, 1.45, -0.2]], [A.destrava + 0.6, [100.3, 2.15, 3.6], [100.15, 2.05, 0]], [70.8, [100.3, 2.15, 3.4], [100.15, 2.05, 0]],
      [A.capacete - 0.1, [99.4, 1.6, 5.6], [99.4, 1.3, 0.1]], [F.android - 0.5, [99.4, 1.6, 5.4], [99.4, 1.3, 0.1]],
      [F.android + 1.0, [100.6, 2.0, 7.0], [100.7, 1.55, -0.4]], [F.futuro, [100.6, 2.0, 6.8], [100.7, 1.55, -0.4]],
      [F.futuro + 0.9, [100.4, 2.4, 8.3], [100.5, 2.05, 0]], [F.eVoce - 0.3, [100.4, 2.4, 8.1], [100.5, 2.05, 0]], // cabe a maçã no topo do aparelho
      [F.eVoce + 0.4, [99.6, 1.55, 5.0], [99.5, 1.3, 0.5]], [F.colocaria, [99.65, 1.55, 4.9], [99.5, 1.3, 0.5]],
      [A.titulo - 0.3, [99.7, 2.3, 9.6], [99.7, 1.75, 0]], [DURACAO, [99.7, 2.4, 9.1], [99.7, 1.8, 0]],
    ] },
  ];
  const _alvo = new T.Vector3();
  function camera(t) {
    let p = PLANOS[0]; for (const q of PLANOS) if (t >= q.ini) p = q;
    let pos = p.chaves[0][1], alvo = p.chaves[0][2];
    for (let i = 1; i < p.chaves.length; i++) {
      const [t1, p1, a1, curva = io] = p.chaves[i], [t0, p0, a0] = p.chaves[i - 1];
      if (t <= t1) { const k = curva(fase(t, t0, t1)); pos = p0.map((x, j) => lerp(x, p1[j], k)); alvo = a0.map((x, j) => lerp(x, a1[j], k)); break; }
      pos = p1; alvo = a1;
    }
    cam.position.set(...pos); cam.lookAt(_alvo.set(...alvo));
    return pos[0] > 50 ? 'B' : 'A';
  }

  // ---------- poses do Red ----------
  function balancoRed(t) { // o "normal" do arte/red3d: balança com a música
    const A2 = TAU * t / 2.5, w = Math.sin(2 * A2), b = Math.abs(w);
    return { dy: b * 0.09, tilt: w * 0.06, nod: (1 - b) * 0.06, sq: 1 + (b - 0.5) * 0.035, yaw: Math.sin(A2) * 0.1 };
  }
  function poseRed(t) {
    const o = { x: R0[0], z: R0[2], ...balancoRed(t), escala: 0.85, ry: 0.32 * (1 - io(fase(t, A.revela, A.revela + 1.6))) };
    let notas = 1, bochecha = 0, oculosY = 0, fonesZ = 0, fonesX = 0, capacete = null, piscada = 0, fonesTras = 0;
    if (t < 39.6) {
      // Oi: pulinho com a cabeça de lado
      o.y = pulinho(t, F.oi, F.oi + 0.5, 0.32); o.tilt += 0.22 * Math.sin(PI * fase(t, F.oi, F.oi + 0.9));
      // entrada: cai do céu acelerando, esticado, e amassa ao tocar o chão
      const kq = fase(t, A.queda, A.aterrissa);
      if (t < A.aterrissa) { o.y += 4.4 * (1 - kq * kq); o.sq *= 1 + 0.14 * kq; o.dy = 0; }
      o.sq *= 1 - 0.3 * tremor(t - A.aterrissa, 2.2, 5);
      o.sq *= 1 - 0.12 * tremor(t - F.oi - 0.5, 3, 6);
      // olha para a foto e depois gira, orgulhoso
      o.yaw += kf(t, [[A.fotoEntra + 0.1, 0], [A.fotoEntra + 0.5, 0.55], [F.esseRed - 0.1, 0.55], [F.esseRed + 0.15, 0]]);
      o.ry += TAU * io(fase(t, F.esseRed, F.esseRed + 0.75)); o.y += pulinho(t, F.esseRed, F.esseRed + 0.75, 0.25);
      // bonitinho
      const kb = t - F.bonitinho; bochecha = kb > 0 ? Math.min(1, kb * 4) * (1 - fase(t, 9.0, 10.0)) : 0;
      o.sq *= 1 - 0.13 * tremor(kb, 2.2, 3.5); o.tilt += 0.22 * Math.sin(PI * fase(t, F.bonitinho, F.bonitinho + 1.4));
      // os Dots chegam: olha
      o.yaw += 0.5 * Math.sin(PI * fase(t, F.liberou + 0.2, F.liberou + 1.3)) + 0.6 * Math.sin(PI * fase(t, F.dots + 0.2, F.dots + 1.3)) * -0.2;
      // gag: olha para a confusão, se encolhe no tombo, ri
      o.yaw += kf(t, [[A.bate - 0.1, 0], [A.bate + 0.2, 0.75], [21.4, 0.75], [22.2, 0]]);
      o.sq *= 1 - 0.1 * Math.sin(PI * fase(t, A.pilha, A.pilha + 0.5));
      o.dy += 0.03 * Math.sin(TAU * 7 * t) * Math.sin(PI * fase(t, 20.8, 21.8));
      // "o que eu vou pedir pra ele fazer?"
      o.tilt += 0.3 * kf(t, [[24.2, 0], [24.6, 1], [26.4, 1], [26.9, 0]]);
      // percebe a notícia: vira e olha para cima
      const kp = fase(t, A.percebe, A.percebe + 0.18);
      const olhaNoticia = kf(t, [[A.percebe, 0], [A.percebe + 0.18, 1, sai], [A.notebook, 1], [A.notebook + 0.3, 0]]);
      o.yaw += 0.75 * olhaNoticia; o.nod += -0.32 * olhaNoticia; o.y += pulinho(t, A.percebe, A.percebe + 0.35, 0.2) * (kp > 0 ? 1 : 0);
      notas = (t < A.percebe ? 1 : 0) * fase(t, A.aterrissa + 0.2, A.aterrissa + 0.8);
      // pega o notebook
      o.y += pulinho(t, A.notebook, A.notebook + 0.45, 0.42);
      o.sq *= 1 - 0.14 * tremor(t - A.pousa, 2.5, 5);
      // olha para a tela e digita
      const olhaTela = fase(t, A.abreTampa, A.abreTampa + 0.4);
      if (t > A.abreTampa) { o.yaw = o.yaw * (1 - olhaTela); o.nod = lerp(o.nod, 0.32, olhaTela); o.tilt *= 1 - olhaTela; o.dy *= 1 - olhaTela; }
      if (t > A.digita && t < A.fimDigita + 0.4) {
        const d = t - A.digita; o.nod += 0.07 * Math.abs(Math.sin(TAU * 3.3 * d)) + 0.02 * Math.sin(TAU * 1.1 * d); o.yaw += 0.1 * Math.sin(TAU * 0.35 * d); o.dy += 0.02 * Math.abs(Math.sin(TAU * 3.3 * d));
      }
      // o gesto de enviar: recua e "bate" na tecla
      const rec = kf(t, [[A.frente - 0.05, 0], [A.envia - 0.08, 1], [A.envia, -1.2, entra], [A.envia + 0.15, -1]]);
      o.nod += -0.28 * rec; o.dy += 0.1 * Math.max(0, rec); o.sq *= 1 + 0.08 * rec;
    } else {
      // cenário do celular
      o.x = RX; o.z = 0.6; o.ry = 0.3;
      o.x = lerp(96.5, RX, sai(fase(t, A.revelaRed, A.revelaRed + 0.75)));
      o.y = (t < A.revelaRed ? 50 : 0) + pulinho(t, A.revelaRed, A.revelaRed + 0.38, 0.45) + pulinho(t, A.revelaRed + 0.38, A.revelaRed + 0.75, 0.25);
      o.sq *= 1 - 0.12 * tremor(t - A.revelaRed - 0.75, 2.6, 5);
      o.y += pulinho(t, A.pergunta - 0.1, A.pergunta + 0.25, 0.15);
      // queda do servidor
      if (t > A.ultimoLed && t < A.servidorVolta + 2) {
        Object.assign(o, balancoRed(A.ultimoLed)); o.ry = 0.3; o.x = RX; o.z = 0.6; o.y = 0; // congela
        notas = 0;
        const vira = io(fase(t, A.vira, A.percebeQueda));
        o.yaw = lerp(o.yaw, 0.85, vira); o.nod = lerp(o.nod, -0.08, vira);
        fonesZ = 0.32 * vira; fonesX = -0.15 * vira;
        const susto = t - A.percebeQueda;
        if (susto > 0) {
          oculosY = 0.22 * mola(susto, 3.2, 4);
          o.dy += 0.16 * Math.sin(PI * fase(t, A.percebeQueda, A.percebeQueda + 0.2));
          o.sq *= 1 + 0.15 * Math.sin(PI * fase(t, A.percebeQueda, A.percebeQueda + 0.2));
          const lanca = sai(fase(t, A.caiu + 0.1, A.caiu + 0.5));
          o.z = lerp(0.6, 1.3, lanca); o.x = lerp(RX, RX - 0.2, lanca); o.ry = lerp(0.3, 0.1, lanca);
          o.yaw = lerp(o.yaw, 0, lanca); o.leanX = 0.38 * lanca * (1 - 0.3 * Math.sin(PI * fase(t, A.caiu + 0.1, A.caiu + 0.5)));
          o.nod = lerp(o.nod, -0.12, lanca);
          if (t > A.caiu + 0.4) { const d = t - A.caiu; o.x += 0.05 * Math.sin(TAU * 17 * d); o.tilt = 0.12 * Math.sin(TAU * 8 * d); o.dy += 0.04 * Math.abs(Math.sin(TAU * 6 * d)); }
        }
        // o servidor volta: alívio
        const alivio = io(fase(t, A.servidorVolta + 0.2, A.servidorVolta + 1.1));
        if (alivio > 0) {
          o.z = lerp(o.z, 0.6, alivio); o.x = lerp(o.x, RX, alivio); o.ry = lerp(o.ry, 0.3, alivio); o.leanX *= 1 - alivio;
          o.tilt *= 1 - alivio; o.yaw = lerp(o.yaw, 0.6, alivio * (1 - fase(t, A.servidorVolta + 1.3, A.servidorVolta + 1.9)));
          oculosY *= 1 - alivio; fonesZ *= 1 - alivio; fonesX *= 1 - alivio;
          o.sq *= 1 - 0.14 * Math.sin(PI * fase(t, A.servidorVolta + 0.6, A.servidorVolta + 1.7)); // suspiro
        }
        notas = alivio > 0.9 ? 1 : 0;
      }
      // olha o celular travar e destravar
      o.yaw += 0.55 * kf(t, [[A.trava - 0.3, 0], [A.trava, 1], [A.destrava + 0.8, 1], [A.destrava + 1.2, 0]]);
      o.y += pulinho(t, A.destrava + 0.3, A.destrava + 0.65, 0.22);
      // capacete de obra
      if (t > A.capacete && t < F.futuro + 0.4) {
        const kc = t - A.capacete;
        capacete = { y: kc < 0.3 ? lerp(2.6, 0.72, entra(kc / 0.3)) : 0.72 + 0.06 * tremor(kc - 0.3, 3, 6), sai: fase(t, F.futuro, F.futuro + 0.4) };
        o.sq *= 1 - 0.14 * tremor(kc - 0.28, 2.6, 5);
        // o capacete empurra o fone para trás da cabeça; ele volta quando o capacete sai
        fonesTras = sai(fase(kc, 0.1, 0.32)) * (1 - io(fase(t, F.futuro + 0.1, F.futuro + 0.6))) + 0.1 * tremor(kc - 0.32, 3, 6);
      }
      // olha o servidor (hospedagem) e o celular novo
      o.yaw += 0.75 * kf(t, [[F.android - 0.2, 0], [F.android + 0.4, 1], [F.futuro, 1], [F.futuro + 0.5, 0]]);
      o.yaw += 0.8 * kf(t, [[A.celular2 + 0.3, 0], [A.celular2 + 0.7, 1], [A.piscada, 1], [A.piscada + 0.3, 0]]);
      o.tilt += 0.25 * kf(t, [[A.celular2 + 0.5, 0], [A.celular2 + 0.9, 1], [A.maca, 1], [A.maca + 0.4, 0]]);
      o.sq *= 1 - 0.1 * Math.sin(PI * fase(t, A.maca + 0.3, A.maca + 0.6));
      piscada = Math.sin(PI * fase(t, A.piscada, A.piscada + 0.9));
      // "Mas e você?": encara a câmera e chega perto
      const chega = kf(t, [[F.eVoce - 0.1, 0], [F.eVoce + 0.35, 1, volta], [A.titulo - 0.4, 1], [A.titulo + 0.4, 0]]);
      o.z += 0.6 * chega; o.x -= 0.4 * chega; o.leanX = (o.leanX ?? 0) + 0.18 * chega; o.ry = lerp(o.ry, 0.12, chega);
    }
    return { o, notas, bochecha, oculosY, fonesZ, fonesX, capacete, piscada, fonesTras };
  }

  // ---------- Dots ----------
  const RX = 98.2; // Red no set do celular: longe o bastante para o fone direito não entrar no aparelho quando ele vira
  const BASE = { rosa: [-0.9, -2.6], amarelo: [1.0, -0.9], nuvem: [3.2, -1.6], laranja: [2.2, -3.3], azul: [0.0, -4.1], coracao: [5.0, -2.3] }; // coração fora da sombra da nuvem
  const CHEGA = { azul: F.liberou + 0.1, coracao: F.dots + 0.1 };
  const FIM_B = { sapo: [95.8, 2.05], rosa: [95.0, -0.4], azul: [99.0, -1.7], amarelo: [100.8, 0.95], nuvem: [102.6, 0.6], laranja: [104.1, -0.7], coracao: [96.8, -1.3] }; // fileira de trás nos vãos da da frente
  function brincando(k, t) { // jeito de cada um, com peso e ritmo próprios
    if (k === 'rosa') return { dy: 0.08 * Math.abs(Math.sin(TAU * 1.0 * t)), tilt: 0.18 * Math.sin(TAU * 1.0 * t), yaw: 0.2 * Math.sin(TAU * 0.5 * t) };
    if (k === 'amarelo') { const h = Math.abs(Math.sin(PI * t / 0.8)); return { y: 0.16 * h, sq: 1 + 0.08 * (h - 0.6) }; }
    if (k === 'nuvem') return { y: 0.14 + 0.09 * Math.sin(TAU * 0.5 * t), tilt: 0.1 * Math.sin(TAU * 0.33 * t) };
    if (k === 'laranja') return { lean: 0.13 * Math.sin(TAU * t / 2.2), dy: 0.02 * Math.sin(TAU * t / 1.1) };
    if (k === 'azul') { const h = Math.abs(Math.sin(PI * t / 0.45)); return { y: 0.12 * h, sq: 1 + 0.07 * (h - 0.6) }; }
    if (k === 'coracao') { const b = Math.exp(-(((t % 0.9) / 0.08) ** 2)) + 0.6 * Math.exp(-((((t % 0.9) - 0.22) / 0.07) ** 2)); return { sq: 1 + 0.07 * b, yaw: 0.15 * Math.sin(TAU * 0.4 * t) }; }
    return {};
  }
  function caminhoSapo(t) { // corre em volta da turma, pulando
    const a = TAU * (t + 2.1) / 5.2, x = 0.5 + 2.5 * Math.cos(a), z = 1.3 + 0.45 * Math.sin(a); // circuito na frente da turma, sem cruzar ninguém; em 8,3 s está na ponta direita
    const h = Math.abs(Math.sin(PI * t / 0.42));
    return { x, z, y: 0.3 * h, sq: 1 + 0.1 * (h - 0.5), ry: Math.atan2(-2.5 * Math.sin(a), 0.45 * Math.cos(a)) };
  }
  function poseSapo(t) {
    let o = caminhoSapo(t);
    if (t > 16.3 && t < 25.3) {
      // tomada de distância à esquerda
      const ida = io(fase(t, 16.3, 17.25));
      const loop = caminhoSapo(Math.min(t, 16.3));
      const h = Math.abs(Math.sin(PI * t / 0.3));
      o = { x: lerp(loop.x, -4.2, ida), z: lerp(loop.z, BASE.amarelo[1], ida), y: 0.22 * h * (1 - fase(t, 17.1, 17.25)), ry: lerp(loop.ry, PI / 2, ida) };
      if (t > 17.25) { o.ry = PI / 2; o.sq = 1 - 0.16 * Math.sin(PI * fase(t, 17.25, A.corridaIni)); o.y = 0; } // agacha
      if (t > A.corridaIni) { // dispara
        const k = fase(t, A.corridaIni, A.freia); const h2 = Math.abs(Math.sin(PI * (t - A.corridaIni) / 0.2));
        o.x = lerp(-4.2, -2.0, k * k * 0.4 + k * 0.6); o.y = 0.14 * h2; o.lean = -0.3; o.sq = 1 + 0.08 * (h2 - 0.5);
      }
      if (t > A.freia) { // tenta frear
        const k = fase(t, A.freia, A.bate); o.x = lerp(-2.0, -0.55, 1 - (1 - k) ** 2); o.y = 0; o.lean = lerp(-0.3, 0.5, sai(Math.min(1, k * 3))); o.sq = 0.92;
        o.dy = 0.02 * Math.sin(TAU * 18 * t);
      }
      if (t > A.bate) { // é rebatido: mortal para trás
        const k = fase(t, A.bate, A.bate + 0.55);
        o.x = lerp(-0.55, -1.9, sai(k)); o.y = 0.75 * Math.sin(PI * k) + 0.3 * k * (1 - k);
        o.lean = 0.5 * (1 - k); o.tilt = TAU * io(k); o.y += 0.25 * Math.sin(PI * k); o.ry = lerp(PI / 2, 0.2, io(k)); o.sq = 1;
        if (k >= 1) { // senta zonzo
          const d = t - A.bate - 0.55; o.y = 0; o.lean = 0.28 + 0.12 * Math.sin(TAU * 1.3 * d) - 0.25 * tremor(d, 2, 4);
          o.sq = 1 - 0.18 * tremor(d, 2.2, 4); o.tilt = 0.15 * Math.sin(TAU * 0.9 * d); o.ry = 0.2;
          if (t > 23.0) { const s = t - 23.0; o.yaw = 0.5 * tremor(s, 4, 3); o.lean = lerp(o.lean, 0, fase(t, 23.0, 23.5)); }
        }
      }
      if (t > 24.5) { // volta a correr em volta
        const b = io(fase(t, 24.5, 25.3)), alvo = caminhoSapo(t);
        for (const c of ['x', 'z', 'y', 'ry']) o[c] = lerp(o[c] ?? 0, alvo[c], b);
        o.lean = (o.lean ?? 0) * (1 - b); o.tilt = (o.tilt ?? 0) * (1 - b); o.yaw = (o.yaw ?? 0) * (1 - b);
      }
    }
    return o;
  }
  // Gag: o sapo bate no amarelo (pesado, balança devagar e tomba); a nuvem (leve) corre para segurar,
  // segura um instante, cede e vira panqueca embaixo dele; depois dá um pulo de mola e o arremessa.
  const SEGURA = A.tomba - 0.05, CEDE = A.tomba + 0.25, PANQUECA = A.tomba + 0.5, MOLA = 23.0;
  function poseAmarelo(t) {
    const [bx, bz] = BASE.amarelo; let o = { x: bx, z: bz, ...brincando('amarelo', t) };
    if (t > A.bate - 0.4 && t < 25.2) {
      o = { x: bx, z: bz, y: 0 };
      if (t < A.bate) o.yaw = -0.4 * fase(t, A.bate - 0.4, A.bate - 0.15); // vê o sapo vindo
      else {
        o.yaw = -0.4;
        o.lean = kf(t, [[A.bate, 0], [A.bate + 0.4, -0.55, sai], [A.nuvemAjuda + 0.4, 0.22], [SEGURA, -0.82, entra], [CEDE, -0.74], [PANQUECA, -1.45, entra]]);
        o.lean += 0.05 * Math.sin(TAU * 7 * t) * (t > SEGURA && t < CEDE ? 1 : 0);
        o.x = bx + kf(t, [[A.bate, 0], [A.bate + 0.45, 0.3, sai], [CEDE, 0.32], [PANQUECA, 0.7, entra]]);
        o.y = kf(t, [[CEDE, 0], [PANQUECA, 0.95, entra]]) + 0.04 * tremor(t - PANQUECA, 3, 4);
        o.sq = 1 - 0.1 * tremor(t - A.bate, 2.2, 4);
        if (t > MOLA) { // arremessado pela mola: gira no ar e cai em pé, balançando
          const k = fase(t, MOLA, MOLA + 0.75);
          o.lean = lerp(-1.45, 0, io(k)); o.tilt = -TAU * io(k);
          o.x = lerp(bx + 0.7, bx - 0.15, k); o.y = lerp(0.95, 0, k) + 1.3 * Math.sin(PI * k);
          if (k >= 1) { o.tilt = 0; o.lean = 0.22 * tremor(t - MOLA - 0.75, 1.1, 1.4); o.sq = 1 - 0.18 * tremor(t - MOLA - 0.75, 2, 4); o.yaw = lerp(-0.4, 0, fase(t, 24, 24.5)); }
        }
        if (t > 24.6) o.x = lerp(bx - 0.15, bx, io(fase(t, 24.6, 25.2)));
      }
    }
    return o;
  }
  function poseNuvem(t) {
    const [bx, bz] = BASE.nuvem; let o = { x: bx, z: bz, ...brincando('nuvem', t) };
    if (t > A.bate && t < 25.2) {
      const flut = brincando('nuvem', A.bate).y;
      o = { x: bx, z: bz, y: flut + pulinho(t, A.bate + 0.05, A.bate + 0.35, 0.18) }; // se assusta
      const vai = io(fase(t, A.nuvemAjuda, SEGURA)); // corre para ajudar, leve, flutuando
      o.x = lerp(bx, 2.62, vai); o.z = lerp(bz, BASE.amarelo[1], vai); o.lean = 0.3 * Math.sin(PI * vai); o.y = lerp(o.y, 0, vai);
      if (t > SEGURA) {
        o.lean = kf(t, [[SEGURA, 0], [SEGURA + 0.12, 0.16, sai], [CEDE, 0.12]]) + 0.04 * Math.sin(TAU * 9 * t) * (t < CEDE ? 1 : 0);
        o.sq = kf(t, [[SEGURA, 1], [SEGURA + 0.1, 0.84, sai], [CEDE, 0.8], [PANQUECA, 0.42, entra]]) + 0.06 * tremor(t - PANQUECA, 3, 5);
        o.x = lerp(2.62, 2.75, fase(t, CEDE, PANQUECA));
        if (t > PANQUECA && t < MOLA) o.sq += 0.015 * Math.sin(TAU * 2.5 * t); // treme embaixo do peso
        if (t > MOLA) { // mola!
          const d = t - MOLA;
          o.sq = 1 + (0.42 - 1) * Math.exp(-6 * d) * Math.cos(TAU * 2.4 * d) * (d < 0.05 ? 1 : 1) - 0.0;
          o.sq = d < 0.12 ? lerp(0.42, 1.35, sai(d / 0.12)) : 1 + 0.35 * Math.exp(-5 * (d - 0.12)) * Math.cos(TAU * 2.2 * (d - 0.12));
          o.y = pulinho(t, MOLA + 0.08, MOLA + 0.55, 0.45);
          const b = io(fase(t, 23.8, 25)); o.x = lerp(2.75, bx, b); o.z = lerp(BASE.amarelo[1], bz, b);
          o.y += lerp(0, brincando('nuvem', t).y, fase(t, 24.4, 25.2));
        }
      }
    }
    return o;
  }
  function poseDot(k, t) {
    if (k === 'sapo') return poseSapo(t);
    if (k === 'amarelo') return poseAmarelo(t);
    if (k === 'nuvem') return poseNuvem(t);
    const [bx, bz] = BASE[k];
    const o = { x: bx, z: bz, ...brincando(k, t) };
    if (CHEGA[k]) { // cai do alto e quica
      const c = CHEGA[k], kk = fase(t, c, c + 0.35);
      if (t < c) o.y = 50; else { o.y = (o.y ?? 0) + 4 * (1 - entra(kk)); o.sq = (o.sq ?? 1) * (1 - 0.25 * tremor(t - c - 0.35, 2.4, 5)); }
    }
    // reações à gag
    if (k === 'rosa') {
      const choque = kf(t, [[A.bate, 0], [A.bate + 0.15, 1, sai], [20.6, 1], [21.0, 0]]);
      o.leanX = 0.25 * choque; o.dy = (o.dy ?? 0) * (1 - choque); o.tilt = (o.tilt ?? 0) * (1 - choque);
      if (t > 20.6 && t < 22.0) { o.dy = 0.035 * Math.abs(Math.sin(TAU * 7 * t)); o.tilt = 0.1 * Math.sin(TAU * 3.5 * t); } // ri
    }
    if (k === 'azul') o.y = (o.y ?? 0) + pulinho(t, A.bate + 0.05, A.bate + 0.45, 0.35);
    if (k === 'coracao') { o.sq = (o.sq ?? 1) * (1 - 0.2 * Math.sin(PI * fase(t, A.pilha, A.pilha + 0.3))); o.y = (o.y ?? 0) + pulinho(t, A.pilha + 0.1, A.pilha + 0.5, 0.3); }
    if (k === 'laranja') o.leanX = 0.2 * Math.sin(PI * fase(t, A.pilha, A.pilha + 1.4));
    return o;
  }

  const lista = listaSfx();

  // pós: brilho (bloom) das partes mais claras, depois tone mapping e sRGB no OutputPass
  const composer = new EffectComposer(renderer);
  // os alvos do composer não herdam o antialias do canvas: MSAA neles
  composer.renderTarget1.samples = composer.renderTarget2.samples = Math.min(8, renderer.capabilities.maxSamples);
  composer.addPass(new RenderPass(cena, cam));
  const bloom = new UnrealBloomPass(new T.Vector2(256, 256), 0.3, 0.55, 1.02);
  composer.addPass(bloom); composer.addPass(new OutputPass());
  const mostrar = () => composer.render();
  const tamanho = (w, h) => composer.setSize(w, h);

  // ---------- render(t) ----------
  function render(t) {
    t = Math.min(Math.max(t, 0), DURACAO);
    const lado = camera(t);
    cena.background = lado === 'A' ? fundoA : fundoB;
    cena.fog = lado === 'A' ? neblinaA : neblinaB;
    hemi.intensity = (lado === 'A' ? 0.85 : 0.5) * PI * 0.55;
    bloom.enabled = lado === 'B'; // só o set escuro do celular tem tela acesa
    luz.intensity = (lado === 'A' ? 1.0 : 0.8) * PI * 0.62;

    // Red
    const pr = poseRed(t);
    posar(red, pr.o);
    red.grupo.visible = red.sombra.visible = (pr.o.y ?? 0) < 20;
    for (const b of red.bochechas) b.material.opacity = 0.85 * pr.bochecha;
    red.oculos.position.y = pr.oculosY; red.oculos.rotation.z = 0.12 * pr.piscada;
    red.lentes[1].position.y = 0.08 + 0.1 * pr.piscada;
    red.fones.rotation.set(pr.fonesX - 1.3 * pr.fonesTras, 0, pr.fonesZ);
    red.fones.position.set(0, -0.12 * pr.fonesTras, -0.38 * pr.fonesTras);
    red.fones.scale.set(1 - 0.12 * pr.fonesTras, 1, 1); red.arco.scale.y = 1 - 0.5 * pr.fonesTras; // a cabeça é achatada na profundidade: o arco abraça a nuca
    red.capacete.visible = !!pr.capacete;
    if (pr.capacete) { red.capacete.position.y = pr.capacete.y + 2 * pr.capacete.sai; red.capacete.rotation.z = 0.6 * pr.capacete.sai; red.capacete.scale.setScalar(1 - 0.9 * pr.capacete.sai); }
    // brilho que passa nos óculos
    const passa = fase(t, 1.5, 2.1) || 0;
    for (const br of red.brilhos) { br.position.x = passa > 0 && passa < 1 ? -0.2 + 0.4 * passa : -0.12; br.material.opacity = passa > 0 && passa < 1 ? 0.95 : 0.45; }
    if (t > A.percebe && t < A.percebe + 0.4) for (const br of red.brilhos) { const k = fase(t, A.percebe, A.percebe + 0.4); br.position.x = -0.2 + 0.4 * k; br.material.opacity = 0.95; }
    // notas musicais saindo dos fones
    const cabeca = red.grupo.position;
    notas.forEach((s, i) => {
      const f = ((t / 2.5) + i / 4) % 1, ladoN = t > 39.6 ? -1 : (i % 2 ? 1 : -1);
      s.visible = pr.notas > 0 && red.grupo.visible;
      s.position.set(cabeca.x + ladoN * (1.05 + 0.25 * f), 0.85 + 0.3 + 0.75 * f, cabeca.z + 0.1);
      const fotoNaTela = fase(t, A.fotoEntra - 0.4, A.fotoEntra) * (1 - fase(t, A.fotoSai + 0.2, A.fotoSai + 0.5)); // notas do lado da foto somem
      s.material.opacity = Math.sin(f * PI) * 0.9 * pr.notas * (ladoN > 0 ? 1 - fotoNaTela : 1); const e = 0.3 * (0.6 + 0.7 * f); s.scale.set(e, e, 1);
    });
    // corações do "bonitinho"
    coracoes.forEach((s, i) => {
      const f = fase(t, F.bonitinho + 0.1 + i * 0.18, F.bonitinho + 1.5 + i * 0.18);
      s.visible = f > 0 && f < 1;
      s.position.set(R0[0] + (i - 1) * 0.55, 1.55 + 0.7 * f, R0[2] + 0.2); const e = 0.32 * Math.min(1, f * 5); s.scale.set(e, e, 1); s.material.opacity = 1 - f;
    });

    // Dots
    for (const k of tipos) {
      const d = D[k]; let o = t < 39.6 ? poseDot(k, t) : { ...FIM_B_pose(k, t) };
      if (t < A.revela) o.y = 50; // abertura: o Red sozinho
      posar(d, o);
      d.grupo.visible = d.sombra.visible = (o.y ?? 0) < 20;
    }
    // monóculo salta no tombo
    const m = D.laranja.monoculo, km = t - A.pilha;
    if (km > 0 && km < 6) { m.position.set(0.2 + 0.15 * fase(km, 0, 0.5), 0.04 + kf(km, [[0, 0], [0.25, 0.35, sai], [0.6, -0.42, entra], [1.4, -0.4]]), D.laranja.frente + 0.08); m.rotation.z = 2.5 * fase(km, 0, 0.6); }
    else { m.position.set(0.2, 0.04, D.laranja.frente + 0.04); m.rotation.z = 0; }
    if (t > 23.5 && t < 39.6) { m.position.set(0.2, 0.04, D.laranja.frente + 0.04); m.rotation.z = 0; }
    // estrelas girando sobre o sapo
    const zonzo = t > A.bate + 0.5 && t < 23.2;
    estrelas.forEach((s, i) => {
      s.visible = zonzo; if (!zonzo) return;
      const a = TAU * (t * 0.9 + i / 4), p = D.sapo.grupo.position;
      s.position.set(p.x + 0.55 * Math.cos(a), 1.45 + 0.08 * Math.sin(2 * a), p.z + 0.35 * Math.sin(a)); s.scale.setScalar(0.24); s.material.opacity = 1;
    });
    // poeira da freada
    poeira.forEach((s, i) => {
      const t0 = A.freia + i * 0.06, f = fase(t, t0, t0 + 0.55);
      s.visible = f > 0 && f < 1; if (!s.visible) return;
      const xs = lerp(-2.0, -0.55, 1 - (1 - fase(t0, A.freia, A.bate)) ** 2) - 0.25;
      s.position.set(xs - 0.4 * f, 0.08 + 0.35 * f, BASE.amarelo[1] + (i % 3 - 1) * 0.15); const e = 0.25 + 0.55 * f; s.scale.set(e, e, 1); s.material.opacity = 0.85 * (1 - f);
    });

    // foto do Felipe
    const fEntra = fase(t, A.fotoEntra, A.fotoEntra + 0.55), fSai = fase(t, A.fotoSai, A.fotoSai + 0.5);
    foto.visible = fEntra > 0 && fSai < 1;
    const lf = lerp(4.6, 2.25, volta(fEntra)) + 4 * entra(fSai); // ao longo do eixo lateral da câmera
    foto.position.set(R0[0] + 0.94 * lf, 1.0 + 0.04 * Math.sin(t * 2), R0[2] + 0.2 - 0.34 * lf);
    foto.rotation.set(0, lerp(-0.4, 0.2, sai(fEntra)), lerp(-0.5, 0.06, volta(fEntra)) - 0.4 * fSai);

    // nuvenzinhas com computador
    const alvosNuvem = [red, ...tipos.map(k => D[k])];
    nuvens.forEach((g, i) => {
      const e = sai(fase(t, 15.1 + i * 0.07, 15.45 + i * 0.07)) * (1 - io(fase(t, 16.95, 17.3)));
      g.visible = e > 0.001; if (!g.visible) return;
      const p = alvosNuvem[i].grupo.position;
      g.position.set(p.x, (alvosNuvem[i] === red ? 2.1 : 1.95) + 0.35 * fase(t, F.nuvem, 17.3) + 0.04 * Math.sin(TAU * 0.8 * t + i), p.z);
      g.scale.setScalar(volta(Math.min(1, e)) * 1.0); g.children[5].material.color.setHSL(0.55, 0.9, 0.62 + 0.15 * Math.sin(t * 9 + i));
    });

    // "?" pensando
    const kq = fase(t, 24.4, 24.75) * (1 - fase(t, 26.3, 26.7));
    pensa.visible = kq > 0; pensa.position.set(R0[0] + 0.85, 2.2, R0[2]); pensa.scale.setScalar(0.95 * volta(Math.min(1, kq * 1.0)));
    // "!" ao perceber a notícia
    const ke = fase(t, A.percebe, A.percebe + 0.15) * (1 - fase(t, A.percebe + 0.9, A.percebe + 1.1));
    excl.visible = ke > 0; excl.position.set(R0[0] + 0.45, 2.15, R0[2]); excl.scale.setScalar(0.6 * volta(ke));

    // cartão da notícia
    const kn = fase(t, A.noticia, A.noticia + 0.4), kv = fase(t, 30.8, 31.4);
    cartao.visible = kn > 0 && kv < 1;
    const pc = [lerp(R0[0] + 1.75, R0[0] + 0.05, io(kv)), lerp(2.05, 0.55, io(kv)) + 0.06 * Math.sin(TAU * 0.6 * t) * (1 - kv), lerp(R0[2] - 0.4, R0[2] + 1.2, io(kv))];
    cartao.position.set(...pc); cartao.scale.setScalar(volta(kn) * (1 - 0.85 * kv)); cartao.rotation.set(0, -0.1 * (1 - kv), 0.04 * Math.sin(TAU * 0.4 * t));

    // notebook: voa de trás do Red, pousa, abre
    const kN = fase(t, A.notebook, A.pousa);
    note.visible = t > A.notebook && t < A.corteCelular;
    note.position.set(R0[0] + lerp(-0.4, 0, kN), 1.9 * Math.sin(PI * kN * 0.92) * (1 - kN) + 2.2 * (1 - sai(kN)) * (1 - kN), R0[2] + lerp(-0.8, 1.15, sai(kN)));
    note.rotation.set(0, lerp(-1.2, 0, sai(kN)), lerp(0.8, 0, sai(kN)));
    dobradica.rotation.x = lerp(-PI / 2 + 0.03, 0.22, volta(fase(t, A.abreTampa, A.abreTampa + 0.7)));
    // a tela do notebook acende e mostra a mensagem sendo digitada
    const nc = Math.round(msgNote.length * fase(t, A.digita, A.fimDigita));
    if (note.visible) desenharNote(nc, t > 38.4, t > A.envia);
    telaNote.material.color.setScalar(fase(t, A.abreTampa + 0.3, A.abreTampa + 0.8));
    telaLuz.intensity = t > A.abreTampa && t < A.corteCelular ? 1.6 * fase(t, A.abreTampa + 0.3, A.abreTampa + 0.8) : 0;
    telaLuz.position.set(R0[0], 0.9, R0[2] + 0.6);
    const ka = fase(t, A.envia, A.corteCelular);
    aviao.visible = ka > 0 && ka < 1;
    aviao.position.set(R0[0] + 1.6 * ka, 0.9 + 1.3 * ka, R0[2] + 1.0 + 0.8 * ka);

    // celular do Felipe
    const bob = Math.sin(TAU * 0.25 * t) * 0.02;
    celular.position.set(100, 1.6 + bob, 0);
    celular.rotation.set(0.02 * Math.sin(TAU * 0.13 * t), lerp(-0.22, 0.0, io(fase(t, A.corteCelular, A.corteCelular + 2.2))) + 0.04 * Math.sin(TAU * 0.09 * t), 0);
    brilhoTela.value = (suave(fase(t, A.acende, A.acende + 0.55)) * (1 - suave(fase(t, A.trava, A.trava + 0.35)) * (1 - suave(fase(t, A.destrava, A.destrava + 0.5))))) ** 2;
    atualizarLuz(celular); sombraCel.rotation.z = celular.rotation.y;
    let estado = 'noticia'; const extra = {};
    if (t > A.pergunta && t < A.caiu) estado = 'pergunta';
    if (t >= A.caiu && t < A.combinado) { estado = 'caiu'; extra.tremor = t < A.caiu + 0.6 ? Math.round(8 * Math.sin(t * 90)) : 0; extra.pisca = Math.floor((t - A.caiu) / 0.21) % 2 === 0 && t < A.servidorVolta; }
    if (t >= A.combinado && t < A.trava + 0.35) estado = 'combinado';
    if (t >= A.colocaria) estado = 'voce';
    const dest = Math.sin(PI * fase(t, F.manchete + 0.3, F.manchete + 2.1));
    if (dest > 0) extra.destaque = +(0.4 + 0.6 * Math.abs(Math.sin(TAU * 1.2 * (t - F.manchete)))).toFixed(2) * Math.min(1, dest * 3);
    const kt = fase(t, F.tocar, F.tocar + 0.55); if (kt > 0 && kt < 1) extra.toque = +kt.toFixed(3);
    desenharTela(estado, extra);

    // servidor: LEDs apagando, alarme, religando (só aparece quando o Red entra no cenário do celular)
    servidor.visible = t > A.revelaRed;
    leds.forEach((l, i) => {
      const off = ordemLeds.find(o => o.i === i).t;
      let on = 1;
      if (t > off - 0.25 && t < off) on = Math.sin(t * 80 + i) > 0 ? 1 : 0.3; // pisca antes de apagar
      if (t >= off) on = 0;
      const volta2 = A.servidorVolta + 0.15 + (24 - i) * 0.025; if (t > volta2) on = 1;
      l.m.material.color.set(on ? 0x35ff7a : 0x16261c); l.b.material.opacity = 0.6 * on;
    });
    const forca = t < A.ultimoLed || t > A.servidorVolta ? 1 : (t < A.ultimoLed + 0.15 ? (Math.sin(t * 120) > 0 ? 1 : 0) : 0);
    ledForca.material.color.set(forca ? 0x35ff7a : 0x1a2a20); brilhoForca.material.opacity = 0.8 * forca;
    const tocaAlarme = t > A.caiu && t < A.servidorVolta;
    alarme.intensity = tocaAlarme ? 16 * (0.5 + 0.5 * Math.sin(TAU * 2.4 * (t - A.caiu))) : 0;
    alarme.position.set(98.0, 2.4, 2.6);
    // gotas de suor
    gotas.forEach((s, i) => {
      const per = 0.5, t0 = A.caiu + 0.45 + i * 0.16, f = ((t - t0) % per) / per;
      s.visible = t > t0 && t < A.servidorVolta + 0.3;
      if (!s.visible) return;
      const p = red.grupo.position, ladoG = i % 2 ? 1 : -1;
      s.position.set(p.x + ladoG * (0.75 + 0.6 * f), 1.6 + 0.5 * Math.sin(PI * f) - 0.4 * f, p.z + 0.3);
      s.scale.setScalar(0.2); s.material.opacity = 1 - f; s.material.rotation = ladoG * (0.4 + f);
    });

    // cabo de dados (hospedagem)
    const kc = fase(t, A.cabo, A.cabo + 0.5) * (1 - fase(t, F.futuro + 0.3, F.futuro + 0.8));
    cabo.material.opacity = 0.55 * kc; cabo.visible = kc > 0;
    pulsos.forEach((s, i) => {
      s.visible = kc > 0; if (!kc) return;
      const f = ((t - A.cabo) * 0.7 + i / 6) % 1; s.position.copy(curva.getPoint(f)); s.scale.setScalar(0.28); s.material.opacity = kc * Math.sin(PI * f);
    });
    // etiquetas
    const etq = (m, t0, t1, pos, rot) => {
      const k = fase(t, t0, t0 + 0.35) * (1 - fase(t, t1, t1 + 0.3));
      m.visible = k > 0; if (!k) return;
      m.position.set(pos[0], pos[1] + 0.03 * Math.sin(TAU * 0.7 * t + pos[0]), pos[2]); m.scale.setScalar(volta(Math.min(1, k)) * (k < 1 && t > t1 ? k : 1)); m.rotation.set(0, 0, rot);
    };
    etq(tags[0], F.ia, F.manchete - 0.2, [98.45, 2.45, 0.5], 0.07);
    etq(tags[1], F.hardware, F.manchete - 0.2, [98.2, 1.55, 0.5], -0.05);
    etq(tags[2], F.formula, F.manchete - 0.2, [101.75, 2.05, 0.5], 0.06);
    etq(placaHosp, F.hospedagem, F.futuro + 0.3, [102.35, 2.95, -0.7], -0.04);

    // cone de obra
    const kco = fase(t, A.capacete + 0.42, A.capacete + 0.75) * (1 - fase(t, F.futuro, F.futuro + 0.3));
    cone.visible = kco > 0; cone.position.set(97.6, 0, 1.2); cone.scale.setScalar(volta(Math.min(1, kco)) * 0.9);

    // celular da maçã
    const k2 = sai(fase(t, A.celular2, A.celular2 + 0.8)), k2s = io(fase(t, A.celular2Sai, A.celular2Sai + 0.6));
    celular2.visible = k2 > 0 && k2s < 1;
    // apoiado no chão: o canto mais baixo do aparelho inclinado (meia-altura 1,61, meia-largura 0,73) fica logo acima do piso
    const rz2 = lerp(-0.3, 0.04, k2), apoio2 = 1.61 * Math.cos(rz2) + 0.73 * Math.abs(Math.sin(rz2)) + 0.01;
    celular2.position.set(lerp(105.5, 102.1, k2) + 4 * k2s, apoio2 + 0.015 * (1 + Math.sin(TAU * 0.3 * t)), 1.0);
    celular2.rotation.set(0, lerp(-0.9, -0.3, k2), rz2);
    brilhoT2.value = 0.72 * suave(fase(t, A.celular2 + 0.5, A.celular2 + 1.0)) ** 2; // fundo claro: menos potência para o relógio não estourar
    atualizarLuz(celular2);
    desenharT2(+fase(t, A.maca + 0.8, A.maca + 1.1).toFixed(2));
    const km2 = t - A.maca;
    maca.visible = celular2.visible && km2 > 0;
    const topo = celular2.position.y + 1.6 + 0.29; // maçã em escala 1,3, sentada no topo do aparelho
    maca.position.set(celular2.position.x + 0.05, km2 < 0.32 ? lerp(topo + 2.4, topo, entra(km2 / 0.32)) : topo + pulinho(km2, 0.32, 0.55, 0.18) + pulinho(km2, 0.55, 0.68, 0.05), 0.72);
    maca.rotation.set(0, -0.9, 0.15 * tremor(km2 - 0.32, 2.5, 4));
    const sqm = km2 > 0.3 ? 1 - 0.2 * tremor(km2 - 0.32, 3, 6) : 1; maca.scale.set(ESC_MACA / Math.sqrt(sqm), ESC_MACA * sqm, ESC_MACA / Math.sqrt(sqm));

    // título
    const kt2 = fase(t, A.titulo, A.titulo + 0.6);
    titulo.visible = kt2 > 0;
    titulo.position.set(100, 3.75 + 0.03 * Math.sin(TAU * 0.4 * t), 0.4); titulo.scale.setScalar(volta(kt2)); titulo.rotation.z = 0.03 * Math.sin(TAU * 0.3 * t);

    veu.material.opacity = 1 - fase(t, 0, 0.7) + fase(t, A.escurece, DURACAO);
    veu.visible = veu.material.opacity > 0.001;
  }

  function FIM_B_pose(k, t) { // turma aparece em volta do celular no final
    const [x, z] = FIM_B[k], i = tipos.indexOf(k), t0 = A.turma + i * 0.18;
    if (t < t0) return { x, z, y: 50 };
    const kk = fase(t, t0, t0 + 0.35);
    const b = brincando(k, t);
    return { x, z, ...b, y: (b.y ?? 0) + lerp(-1.8, 0, volta(kk)), ry: (100 - x) * 0.12, sq: (b.sq ?? 1) * (1 - 0.2 * tremor(t - t0 - 0.35, 2.4, 5)), chao: 0, sombra: kk };
  }

  return { render, mostrar, tamanho, cena, cam, sfx: lista, personagens: { red, ...D }, obstaculos: { celular, celular2, servidor } };
}
