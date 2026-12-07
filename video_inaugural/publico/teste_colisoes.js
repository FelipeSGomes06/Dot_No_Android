// Autoteste: percorre o vídeo e acusa personagens se atravessando ou atravessando o celular/servidor.
// Rode no console da prévia: (await import('./teste_colisoes.js')).verificar(video)
// Cada personagem é um elipsoide com a meia-medida real do corpo (medida uma vez, no espaço do próprio corpo),
// então um Dot largo e raso como o coração não passa despercebido de lado.
import * as T from './vendor/three.module.js';

const PERMITIDO = [                              // contatos que são a própria gag
  ['sapo', 'amarelo', 18.9, 19.25],
  ['nuvem', 'amarelo', 19.75, 24.0],  // segura, vira panqueca e arremessa
];
const FOLGA = 0.97;                              // encostar (acessórios, pelúcia) tudo bem; entrar não
const CAIXAS = { celular: [0.72, 1.6, 0.12], celular2: [0.72, 1.6, 0.12], servidor: [0.7, 1.25, 0.52] };
const CENTRO = { celular: [0, 0, 0], celular2: [0, 0, 0], servidor: [0, 1.25, 0] };

// pontos da superfície de cada personagem (fones, óculos e acessórios inclusos), para o teste contra celular/servidor
function pontos(corpo) {
  const ms = []; corpo.traverse(o => { if (o.isMesh) ms.push(o); });
  const total = ms.reduce((n, m) => n + m.geometry.attributes.position.count, 0), passo = Math.max(1, Math.floor(total / 1500));
  return ms.flatMap(m => { const p = m.geometry.attributes.position, r = []; for (let i = 0; i < p.count; i += passo) r.push([m, new T.Vector3().fromBufferAttribute(p, i)]); return r; });
}

const visivel = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; };

function medida(corpo) {
  corpo.updateWorldMatrix(true, true);
  const inv = corpo.matrixWorld.clone().invert(), caixa = new T.Box3(), b = new T.Box3();
  corpo.traverse(o => { if (o.isMesh && o.visible) { o.geometry.computeBoundingBox(); caixa.union(b.copy(o.geometry.boundingBox).applyMatrix4(new T.Matrix4().multiplyMatrices(inv, o.matrixWorld))); } });
  const meia = caixa.getSize(new T.Vector3()).multiplyScalar(0.5), centro = caixa.getCenter(new T.Vector3());
  return { meia, centro };
}

// raio do elipsoide na direção (mundo) dir
function raio(c, dir) {
  const q = c.corpo.getWorldQuaternion(new T.Quaternion()).invert(), s = c.corpo.getWorldScale(new T.Vector3());
  const l = dir.clone().applyQuaternion(q), m = c.medida.meia;
  return 1 / Math.hypot(l.x / (m.x * s.x), l.y / (m.y * s.y), l.z / (m.z * s.z));
}

export function verificar(video, passo = 0.04) {
  const local = new T.Vector3(), achados = {};
  const nomes = Object.keys(video.personagens);
  video.render(0);
  for (const n of nomes) { const c = video.personagens[n]; const vis = c.capacete?.visible; if (c.capacete) c.capacete.visible = false; c.medida ??= medida(c.corpo); c.pontos ??= pontos(c.corpo); if (c.capacete) c.capacete.visible = vis; }
  for (let t = 0; t <= video.DURACAO; t += passo) {
    video.render(t);
    const vivos = nomes.map(n => {
      const c = video.personagens[n]; if (!c.grupo.visible) return null;
      c.corpo.updateWorldMatrix(true, false);
      return { n: c.grupo.name, c, p: c.medida.centro.clone().applyMatrix4(c.corpo.matrixWorld) };
    }).filter(Boolean);
    const marca = (par, d) => { // um trecho por intervalo contínuo
      let a = achados[par + '#' + (achados[par] ?? 0)];
      if (!a || t - a.ate > 2.5 * passo) { achados[par] = (achados[par] ?? -1) + 1; a = achados[par + '#' + achados[par]] = { par, de: t, ate: t, pior: d }; }
      a.ate = t; a.pior = Math.min(a.pior, d);
    };
    for (let i = 0; i < vivos.length; i++) {
      for (let j = i + 1; j < vivos.length; j++) {
        const A = vivos[i], B = vivos[j], ab = B.p.clone().sub(A.p), dist = ab.length(); if (dist < 1e-6) continue;
        const dir = ab.divideScalar(dist), d = dist / (raio(A.c, dir) + raio(B.c, dir));
        const ok = PERMITIDO.some(([x, y, t0, t1]) => ((x === A.n && y === B.n) || (x === B.n && y === A.n)) && t >= t0 && t <= t1);
        if (d < FOLGA && !ok) marca(`${A.n} × ${B.n}`, d);
      }
      // qualquer ponto da superfície (fone incluso) dentro da caixa do objeto conta; "pior" = quanto entrou, em unidades da cena
      vivos[i].c.corpo.updateWorldMatrix(true, true);
      for (const [o, h] of Object.entries(CAIXAS)) {
        const obj = video.obstaculos[o]; if (!obj.visible) continue;
        obj.updateWorldMatrix(true, false);
        const inv = obj.matrixWorld.clone().invert(), s = obj.scale.x, c0 = new T.Vector3(...CENTRO[o]); let entra = 0;
        for (const [m, p] of vivos[i].c.pontos) {
          if (!visivel(m)) continue;
          local.copy(p).applyMatrix4(m.matrixWorld).applyMatrix4(inv).multiplyScalar(s).sub(c0); // unidades da cena
          const e = Math.min(h[0] - Math.abs(local.x), h[1] - Math.abs(local.y), h[2] - Math.abs(local.z));
          if (e > entra) entra = e;
        }
        if (entra > 0.005) marca(`${vivos[i].n} × ${o}`, -entra);
      }
    }
  }
  return Object.values(achados).filter(a => typeof a === 'object').map(a => `${a.par}: ${a.de.toFixed(2)}–${a.ate.toFixed(2)} s (${a.pior < 0 ? `entra ${(-a.pior).toFixed(3)}` : `pior ${a.pior.toFixed(2)}`})`);
}
