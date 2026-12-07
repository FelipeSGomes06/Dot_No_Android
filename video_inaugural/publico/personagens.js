// Personagens do vídeo. Cada um tem a mesma hierarquia, para o roteiro animar todos do mesmo jeito:
// grupo (posição no chão, giro) > pivo (inclinação e estica-encolhe a partir da base) > corpo (centro, gira a cabeça).
import * as T from './vendor/three.module.js';

const v = new T.Vector3();
const PI = Math.PI;

export function textura(w, h, desenhar) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  desenhar(c.getContext('2d'), c);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function esqueleto(nome, alturaCentro) {
  const grupo = new T.Group(); grupo.name = nome;
  const pivo = new T.Group(); grupo.add(pivo);
  const corpo = new T.Group(); corpo.position.y = alturaCentro; pivo.add(corpo);
  return { grupo, pivo, corpo, alturaCentro };
}

const plastico = (cor, r = 0.5, m = 0) => new T.MeshStandardMaterial({ color: cor, roughness: r, metalness: m });
// acabamento de pelúcia/veludo dos Dots: sheen claro nas bordas
const veludo = cor => new T.MeshPhysicalMaterial({
  color: cor, roughness: 0.82, sheen: 1, sheenRoughness: 0.45,
  sheenColor: new T.Color(cor).lerp(new T.Color(0xffffff), 0.55),
});
const preto = plastico(0x0e0e10, 0.4);

// ---------- Red: o modelo de arte/red3d, portado para three r180 ----------
export function criarRed() {
  const r = esqueleto('Red', 1);
  const { corpo } = r;
  const g = new T.SphereGeometry(1, 64, 40); const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + 0.05 * Math.sin(3.1 * v.x + 0.5) * Math.cos(2.3 * v.y) + 0.04 * Math.sin(2.7 * v.z + 1.3 * v.y) + 0.03 * Math.sin(4 * v.y + v.x);
    v.multiplyScalar(k); p.setXYZ(i, v.x, v.y * 1.03, v.z * 0.86);
  }
  g.computeVertexNormals();
  r.cabeca = new T.Mesh(g, plastico(0xdb532f, 0.62)); corpo.add(r.cabeca);

  const oculos = new T.Group(); corpo.add(oculos); r.oculos = oculos;
  const lente = plastico(0x141414, 0.15, 0.4), aro = plastico(0x0b0b0b, 0.4); r.brilhos = [];
  r.lentes = [];
  for (const s of [-1, 1]) {
    const lg = new T.Group();
    const l = new T.Mesh(new T.CylinderGeometry(0.29, 0.29, 0.06, 40), lente); l.rotation.x = PI / 2; lg.add(l);
    lg.add(new T.Mesh(new T.TorusGeometry(0.29, 0.028, 10, 40), aro));
    const br = new T.Mesh(new T.CircleGeometry(0.055, 20), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
    br.scale.set(1.4, 0.6, 1); br.position.set(-0.12, 0.13, 0.035); lg.add(br); r.brilhos.push(br);
    lg.position.set(s * 0.37, 0.08, 0.95); lg.rotation.y = s * 0.28; oculos.add(lg); r.lentes.push(lg);
  }
  const ponte = new T.Mesh(new T.TorusGeometry(0.09, 0.022, 8, 20, PI), aro); ponte.position.set(0, 0.12, 0.99); oculos.add(ponte);

  const fones = new T.Group(); corpo.add(fones); r.fones = fones; const cinza = plastico(0x2c2c2c, 0.45);
  const arco = new T.Mesh(new T.TorusGeometry(1.2, 0.075, 16, 64, PI), cinza); arco.position.y = 0.05; fones.add(arco); r.arco = arco;
  for (const s of [-1, 1]) {
    const c = new T.Mesh(new T.CylinderGeometry(0.3, 0.3, 0.24, 32), cinza); c.rotation.z = PI / 2; c.position.set(s * 1.16, 0.02, 0); fones.add(c);
    const pad = new T.Mesh(new T.TorusGeometry(0.22, 0.07, 12, 32), plastico(0x1a1a1a, 0.85)); pad.rotation.y = PI / 2; pad.position.set(s * 1.03, 0.02, 0); fones.add(pad);
  }

  // bochechas para o "bonitinho"
  r.bochechas = [];
  for (const s of [-1, 1]) {
    const b = new T.Mesh(new T.CircleGeometry(0.17, 24), new T.MeshBasicMaterial({ color: 0xff8f86, transparent: true, opacity: 0, depthWrite: false }));
    b.scale.set(1.3, 0.75, 1); b.position.set(s * 0.52, -0.32, 0.8); b.rotation.y = s * 0.55; corpo.add(b); r.bochechas.push(b);
  }
  // capacete de obra para "projeto em andamento"
  const capacete = new T.Group(); r.capacete = capacete; corpo.add(capacete);
  const amarelo = plastico(0xf6c21c, 0.35);
  const cupula = new T.Mesh(new T.SphereGeometry(0.86, 40, 20, 0, 2 * PI, 0, PI / 2), amarelo); capacete.add(cupula);
  const abaC = new T.Mesh(new T.CylinderGeometry(1.08, 1.08, 0.06, 40), amarelo); abaC.scale.z = 0.85; abaC.position.set(0, 0.02, 0.1); capacete.add(abaC);
  const crista = new T.Mesh(new T.TorusGeometry(0.86, 0.07, 10, 40, PI), amarelo); crista.rotation.y = PI / 2; crista.scale.set(1, 1, 1.6); capacete.add(crista);
  capacete.position.y = 0.72; capacete.visible = false;
  return r;
}

// ---------- Dots: formas guiadas pelas referências ----------
// Desloca uma esfera pelo contorno de frente (ângulo no plano xy) e achata a profundidade.
function esferaContorno(raio, prof, contorno, segs = 96) {
  const g = new T.SphereGeometry(1, segs, Math.round(segs * 0.66)); const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.atan2(v.y, v.x), k = contorno(a, v);
    const lado = Math.sqrt(1 - v.z * v.z); // na frente/trás o contorno some aos poucos, como uma almofada
    const kk = 1 + (k - 1) * (0.35 + 0.65 * lado);
    p.setXYZ(i, v.x * kk * raio, v.y * kk * raio, v.z * prof * raio * (0.9 + 0.1 * kk));
  }
  g.computeVertexNormals(); return g;
}

function olhoPonto(pai, x, y, z, rx = 0.07, ry = 0.11) {
  const o = new T.Mesh(new T.SphereGeometry(1, 20, 14), plastico(0x101012, 0.25));
  o.scale.set(rx, ry, 0.04); o.position.set(x, y, z); pai.add(o);
  const b = new T.Mesh(new T.SphereGeometry(1, 10, 8), new T.MeshBasicMaterial({ color: 0xffffff }));
  b.scale.set(rx * 0.3, ry * 0.25, 0.01); b.position.set(x - rx * 0.3, y + ry * 0.4, z + 0.035); pai.add(b);
  return o;
}
function olhoFechado(pai, x, y, z, r = 0.1, rotY = 0) {
  const o = new T.Mesh(new T.TorusGeometry(r, 0.022, 8, 20, PI), preto);
  o.rotation.z = PI; o.rotation.y = rotY; o.position.set(x, y, z); pai.add(o); return o;
}
function oculosRedondos(pai, y, z, r, aberto = true, escuro = false) {
  const g = new T.Group(); pai.add(g); g.position.set(0, y, z);
  for (const s of [-1, 1]) {
    const aro = new T.Mesh(new T.TorusGeometry(r, 0.03, 10, 36), preto); aro.position.x = s * (r + 0.04); g.add(aro);
    if (escuro) { const l = new T.Mesh(new T.CircleGeometry(r, 30), plastico(0x070708, 0.12, 0.3)); l.position.set(s * (r + 0.04), 0, -0.005); g.add(l); }
    if (aberto === 'fechado') olhoFechado(g, s * (r + 0.04), -0.02, -0.01, r * 0.42);
  }
  const ponte = new T.Mesh(new T.TorusGeometry(0.05, 0.022, 8, 14, PI), preto); ponte.position.y = 0.01; g.add(ponte);
  return g;
}
function gravata(pai, y, z, s = 1) {
  const g = new T.Group(); pai.add(g); g.position.set(0, y, z); g.scale.setScalar(s);
  for (const k of [-1, 1]) {
    const c = new T.Mesh(new T.ConeGeometry(0.13, 0.26, 4), preto); c.rotation.z = k * PI / 2; c.position.x = k * 0.13; c.scale.z = 0.4; g.add(c);
  }
  const n = new T.Mesh(new T.SphereGeometry(0.055, 12, 10), preto); g.add(n);
  return g;
}

export function criarDot(tipo) {
  const R = 0.8;
  const d = esqueleto(tipo, R); const { corpo } = d; d.raio = R; d.tipo = tipo;
  let corpoMesh, frente = R * 0.8;
  if (tipo === 'nuvem') {
    corpoMesh = new T.Mesh(esferaContorno(R, 0.78, a => 1 + 0.11 * Math.pow(0.5 + 0.5 * Math.cos(7 * a + 0.4), 1.6) - 0.03), veludo(0xf2f3f7));
    frente = R * 0.8;
    d.olhos = [olhoPonto(corpo, -0.17, 0.08, frente), olhoPonto(corpo, 0.17, 0.08, frente)];
  } else if (tipo === 'rosa') {
    corpoMesh = new T.Mesh(esferaContorno(R, 0.85, () => 1), veludo(0xea3f8e));
    frente = R * 0.84;
    olhoFechado(corpo, -0.22, 0.02, frente, 0.1, -0.25); olhoFechado(corpo, 0.22, 0.02, frente, 0.1, 0.25);
    const laco = new T.Group(); corpo.add(laco); laco.position.set(0, R * 0.98, 0.1);
    const rosaClaro = veludo(0xff5aa5);
    for (const s of [-1, 1]) { const l = new T.Mesh(new T.SphereGeometry(0.17, 20, 14), rosaClaro); l.scale.set(1.1, 0.75, 0.6); l.position.set(s * 0.16, 0.04, 0); l.rotation.z = s * -0.4; laco.add(l); }
    laco.add(new T.Mesh(new T.SphereGeometry(0.08, 14, 10), rosaClaro));
    const fones = new T.Group(); corpo.add(fones); d.fones = fones;
    const arc = new T.Mesh(new T.TorusGeometry(R * 1.03, 0.035, 10, 48, PI), preto); fones.add(arc);
    for (const s of [-1, 1]) { const c = new T.Mesh(new T.CylinderGeometry(0.2, 0.2, 0.14, 24), preto); c.rotation.z = PI / 2; c.position.x = s * R * 1.0; fones.add(c); }
  } else if (tipo === 'amarelo') {
    // triângulo de cantos bem arredondados, ponta para cima
    corpoMesh = new T.Mesh(esferaContorno(R, 0.78, a => {
      const b = ((a - PI / 2) % (2 * PI / 3) + 2 * PI / 3) % (2 * PI / 3) - PI / 3;
      const tri = Math.cos(PI / 3) / Math.cos(b);
      return 0.55 * tri * 1.55 + 0.45;
    }), veludo(0xf6b91d));
    corpoMesh.position.y = -0.08;
    frente = R * 0.8;
    oculosRedondos(corpo, -0.02, frente + 0.02, 0.15, 'fechado');
    gravata(corpo, -0.5, frente - 0.12, 0.9);
  } else if (tipo === 'laranja') {
    corpoMesh = new T.Mesh(esferaContorno(R, 0.8, a => 1 + 0.05 * Math.cos(10 * a)), veludo(0xf2552c));
    frente = R * 0.82;
    olhoFechado(corpo, -0.2, 0.04, frente, 0.09, -0.2);
    olhoPonto(corpo, 0.2, 0.04, frente, 0.05, 0.07);
    const mono = new T.Group(); corpo.add(mono); d.monoculo = mono;
    mono.add(new T.Mesh(new T.TorusGeometry(0.15, 0.025, 10, 32), preto));
    const corr = new T.Mesh(new T.TorusGeometry(0.22, 0.01, 6, 24, PI * 0.7), preto); corr.position.set(0.12, -0.2, 0); corr.rotation.z = -PI * 0.9; mono.add(corr);
    mono.position.set(0.2, 0.04, frente + 0.04);
  } else if (tipo === 'sapo') {
    corpoMesh = new T.Mesh(esferaContorno(R, 0.85, () => 1), veludo(0x9ed634));
    corpoMesh.scale.set(1.18, 0.84, 1);
    corpoMesh.position.y = -0.1;
    frente = R * 0.8;
    d.olhos = [];
    for (const s of [-1, 1]) {
      const bolsa = new T.Mesh(new T.SphereGeometry(0.3, 24, 18), veludo(0x9ed634)); bolsa.position.set(s * 0.4, 0.42, 0.18); corpo.add(bolsa);
      const branco = new T.Mesh(new T.SphereGeometry(0.22, 24, 18), plastico(0xffffff, 0.2)); branco.position.set(s * 0.4, 0.45, 0.36); corpo.add(branco);
      const pupila = new T.Mesh(new T.SphereGeometry(0.12, 18, 12), plastico(0x0c0c0c, 0.15)); pupila.position.set(s * 0.38, 0.45, 0.53); pupila.scale.z = 0.6; corpo.add(pupila);
      d.olhos.push(pupila);
    }
    gravata(corpo, -0.62, frente - 0.18, 0.95);
  } else if (tipo === 'coracao') {
    const s = new T.Shape();
    s.moveTo(0, -0.62); s.bezierCurveTo(-0.15, -0.45, -0.78, -0.1, -0.74, 0.25);
    s.bezierCurveTo(-0.7, 0.62, -0.2, 0.7, 0, 0.36); s.bezierCurveTo(0.2, 0.7, 0.7, 0.62, 0.74, 0.25);
    s.bezierCurveTo(0.78, -0.1, 0.15, -0.45, 0, -0.62);
    const g = new T.ExtrudeGeometry(s, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.32, bevelSize: 0.18, bevelSegments: 10, curveSegments: 32 });
    g.translate(0, 0, -0.1); g.computeVertexNormals();
    corpoMesh = new T.Mesh(g, veludo(0xd93ad0)); corpoMesh.scale.setScalar(1.05);
    frente = 0.48;
    oculosRedondos(corpo, 0.12, frente, 0.14, false, true);
  } else if (tipo === 'azul') {
    corpoMesh = new T.Mesh(esferaContorno(R, 0.8, a => 1 + 0.08 * Math.cos(5 * a + 0.9) + 0.04 * Math.cos(9 * a)), veludo(0x3b8ff2));
    frente = R * 0.82;
    d.olhos = [olhoPonto(corpo, -0.15, 0.0, frente, 0.05, 0.08), olhoPonto(corpo, 0.15, 0.0, frente, 0.05, 0.08)];
    const boina = new T.Group(); corpo.add(boina); boina.position.set(-0.05, R * 0.82, 0.02); boina.rotation.z = 0.25;
    const disco = new T.Mesh(new T.SphereGeometry(0.62, 32, 16), veludo(0x1c1c20)); disco.scale.set(1, 0.32, 0.9); boina.add(disco);
    const cabo = new T.Mesh(new T.CylinderGeometry(0.03, 0.05, 0.12, 10), veludo(0x1c1c20)); cabo.position.y = 0.22; boina.add(cabo);
  }
  corpo.add(corpoMesh); d.mesh = corpoMesh; d.frente = frente;
  return d;
}

// Sombra suave no chão (barata e estável, sem shadow map).
const texSombra = textura(128, 128, x => {
  const g = x.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(40,24,30,0.55)'); g.addColorStop(0.6, 'rgba(40,24,30,0.22)'); g.addColorStop(1, 'rgba(40,24,30,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
});
export function criarSombra(raio) {
  const m = new T.Mesh(new T.PlaneGeometry(raio * 2.6, raio * 2.6), new T.MeshBasicMaterial({ map: texSombra, transparent: true, depthWrite: false }));
  m.rotation.x = -PI / 2; m.renderOrder = -1; return m;
}

// Aplica uma pose. Valores ausentes voltam ao neutro, para cada quadro depender só do tempo.
export function posar(c, o) {
  c.grupo.position.set(o.x ?? 0, o.y ?? 0, o.z ?? 0);
  c.grupo.rotation.set(0, o.ry ?? 0, 0);
  const sq = o.sq ?? 1, q = 1 / Math.sqrt(sq);
  c.pivo.scale.set(q, sq, q);
  c.pivo.rotation.set(o.leanX ?? 0, 0, o.lean ?? 0);
  c.corpo.rotation.set(o.nod ?? 0, o.yaw ?? 0, o.tilt ?? 0);
  c.corpo.position.y = c.alturaCentro + (o.dy ?? 0);
  if (c.sombra) {
    const h = Math.max(0, o.y ?? 0);
    c.sombra.position.set(o.x ?? 0, (o.chao ?? 0) + 0.004, o.z ?? 0);
    const s = (o.escala ?? 1) * (1 / (1 + h * 0.6));
    c.sombra.scale.setScalar(s); c.sombra.material.opacity = (o.sombra ?? 1) / (1 + h * 1.5);
  }
}
