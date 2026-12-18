// Geometria das peças (estilo Staunton) gerada proceduralmente
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y) => new THREE.Vector2(x, y);
function arc(cx, cy, r, a0, a1, n = 10) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; pts.push(V(Math.max(0, cx + Math.cos(a) * r), cy + Math.sin(a) * r)); }
  return pts;
}
const deg = Math.PI / 180;

function base(r = 0.34) {
  return [
    V(0, 0), V(r, 0), V(r, 0.035), ...arc(r - 0.035, 0.05, 0.035, 0, 90 * deg, 5).slice(1),
    V(r - 0.05, 0.09), ...arc(r - 0.065, 0.115, 0.03, -60 * deg, 80 * deg, 6),
    V(r - 0.1, 0.15),
  ];
}
function lathe(points, seg = 48) {
  const g = new THREE.LatheGeometry(points, seg);
  return g.index ? g.toNonIndexed() : g;
}
function prep(g) { const n = g.index ? g.toNonIndexed() : g; return n; }

function pawn() {
  const p = [
    ...base(0.3),
    V(0.18, 0.17), V(0.14, 0.22), V(0.115, 0.3), V(0.1, 0.36),
    V(0.155, 0.37), V(0.16, 0.39), V(0.14, 0.405), V(0.1, 0.41),
    ...arc(0, 0.5, 0.115, -62 * deg, 90 * deg, 16),
  ];
  return lathe(p);
}

function rook() {
  const p = [
    ...base(0.33),
    V(0.22, 0.18), V(0.2, 0.25), V(0.185, 0.4), V(0.18, 0.5),
    V(0.2, 0.53), V(0.215, 0.56), V(0.235, 0.58), V(0.24, 0.6), V(0.235, 0.67),
    V(0.17, 0.67), V(0.17, 0.63), V(0, 0.63),
  ];
  const geos = [lathe(p)];
  const n = 6;
  for (let i = 0; i < n; i++) {
    const b = new THREE.BoxGeometry(0.085, 0.09, 0.075);
    const a = (i / n) * Math.PI * 2;
    b.translate(0, 0.71, 0.2);
    b.rotateY(a);
    geos.push(prep(b));
  }
  return mergeGeometries(geos);
}

function knight() {
  const basePts = [...base(0.33), V(0.2, 0.18), V(0.18, 0.2), V(0, 0.2)];
  const g1 = lathe(basePts);
  const s = new THREE.Shape();
  s.moveTo(0.2, 0.16);
  s.splineThru([
    V(0.23, 0.3), V(0.22, 0.45), V(0.17, 0.6), V(0.1, 0.72), V(0.06, 0.8), V(0.05, 0.88),
  ]);
  s.lineTo(0.01, 0.84);
  s.splineThru([V(-0.04, 0.86), V(-0.07, 0.8), V(-0.15, 0.74), V(-0.24, 0.64), V(-0.3, 0.55)]);
  s.splineThru([V(-0.315, 0.5), V(-0.29, 0.465), V(-0.24, 0.455)]);
  s.splineThru([V(-0.17, 0.48), V(-0.1, 0.5), V(-0.05, 0.47)]);
  s.splineThru([V(-0.08, 0.38), V(-0.13, 0.28), V(-0.17, 0.16)]);
  s.lineTo(0.2, 0.16);
  const g2 = new THREE.ExtrudeGeometry(s, { depth: 0.17, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.035, bevelSegments: 5, curveSegments: 24 });
  g2.translate(0, 0, -0.085);
  // olhos
  const eye1 = new THREE.SphereGeometry(0.024, 10, 8); eye1.translate(-0.12, 0.68, 0.14);
  const eye2 = new THREE.SphereGeometry(0.024, 10, 8); eye2.translate(-0.12, 0.68, -0.14);
  // crina
  const mane = [];
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const b = new THREE.BoxGeometry(0.05, 0.05, 0.12);
    b.rotateZ(0.6);
    b.translate(0.21 - t * 0.17 + 0.03, 0.3 + t * 0.5, 0);
    mane.push(prep(b));
  }
  const g = mergeGeometries([g1, prep(g2), prep(eye1), prep(eye2), ...mane]);
  g.rotateY(-0.35); // de perfil, levemente voltado para o adversário
  return g;
}

function bishop() {
  const p = [
    ...base(0.32),
    V(0.19, 0.17), V(0.15, 0.22), V(0.12, 0.3), V(0.1, 0.4), V(0.095, 0.46),
    V(0.17, 0.47), V(0.175, 0.49), V(0.15, 0.505), V(0.1, 0.51), V(0.13, 0.53),
    ...arc(0, 0.64, 0.14, -50 * deg, 0, 6).slice(1),
    V(0.13, 0.69), V(0.1, 0.75), V(0.06, 0.8), V(0.03, 0.82),
    ...arc(0, 0.86, 0.045, -45 * deg, 90 * deg, 8),
  ];
  return lathe(p);
}

function queen() {
  const p = [
    ...base(0.35),
    V(0.21, 0.18), V(0.17, 0.24), V(0.13, 0.36), V(0.11, 0.5), V(0.105, 0.56),
    V(0.19, 0.57), V(0.195, 0.6), V(0.16, 0.615), V(0.12, 0.63),
    V(0.15, 0.72), V(0.19, 0.8), V(0.205, 0.84), V(0.19, 0.85), V(0.12, 0.86),
    ...arc(0, 0.86, 0.12, 0, 60 * deg, 4).slice(1),
    V(0.03, 0.97),
    ...arc(0, 1.0, 0.045, -45 * deg, 90 * deg, 8),
  ];
  const geos = [lathe(p)];
  for (let i = 0; i < 9; i++) {
    const sp = new THREE.SphereGeometry(0.03, 10, 8);
    const a = i / 9 * Math.PI * 2;
    sp.translate(Math.cos(a) * 0.19, 0.86, Math.sin(a) * 0.19);
    geos.push(prep(sp));
  }
  return mergeGeometries(geos);
}

function king() {
  const p = [
    ...base(0.36),
    V(0.22, 0.18), V(0.18, 0.24), V(0.14, 0.36), V(0.12, 0.5), V(0.115, 0.6),
    V(0.2, 0.61), V(0.205, 0.64), V(0.17, 0.655), V(0.13, 0.67),
    V(0.16, 0.76), V(0.19, 0.85), V(0.18, 0.87), V(0.12, 0.88),
    V(0.1, 0.92), V(0.06, 0.94), V(0, 0.945),
  ];
  const geos = [lathe(p)];
  const v = new THREE.BoxGeometry(0.06, 0.2, 0.06); v.translate(0, 1.03, 0);
  const h = new THREE.BoxGeometry(0.16, 0.055, 0.06); h.translate(0, 1.06, 0);
  geos.push(prep(v), prep(h));
  return mergeGeometries(geos);
}

let cache = null;
export function pieceGeometries() {
  if (cache) return cache;
  cache = { 1: pawn(), 2: knight(), 3: bishop(), 4: rook(), 5: queen(), 6: king() };
  for (const k in cache) { cache[k].computeBoundingBox(); }
  return cache;
}

export function pieceMaterials() {
  const white = new THREE.MeshPhysicalMaterial({ color: 0xf2e8d5, roughness: 0.32, metalness: 0.0, clearcoat: 0.7, clearcoatRoughness: 0.18, sheen: 0.2 });
  const black = new THREE.MeshPhysicalMaterial({ color: 0x24201e, roughness: 0.28, metalness: 0.05, clearcoat: 0.9, clearcoatRoughness: 0.12 });
  return { white, black };
}
