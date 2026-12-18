import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Position, START_FEN, WHITE, BLACK, PAWN, KNIGHT, BISHOP, ROOK, QUEEN,
  F_CAPTURE, F_EP, F_CASTLE_K, F_CASTLE_Q, F_PROMO, moveToUci, PIECE_VALUE,
} from './engine.js';
import { pieceGeometries, pieceMaterials } from './pieces.js';
import { play, setSoundEnabled } from './sound.js';

const $ = (id) => document.getElementById(id);
function h(tag, cls, text, attrs) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  if (attrs) for (const k in attrs) n.setAttribute(k, attrs[k]);
  return n;
}
const LEVEL_NAMES = ['', 'Iniciante (~400)', 'Novato (~600)', 'Aprendiz (~800)', 'Casual (~1000)', 'Intermediário (~1200)',
  'Clube (~1400)', 'Avançado (~1600)', 'Expert (~1800)', 'Candidato a Mestre (~2000)', 'Mestre (~2200)'];
const GLYPH = { w: ['', '♙', '♘', '♗', '♖', '♕', '♔'], b: ['', '♟', '♞', '♝', '♜', '♛', '♚'] };
const REASONS = {
  checkmate: 'por xeque-mate', stalemate: 'por afogamento', insufficient: 'por material insuficiente',
  fifty: 'pela regra dos 50 lances', repetition: 'por repetição tripla', resign: 'por desistência',
  timeout: 'por tempo', 'timeout-draw': 'tempo esgotado com material insuficiente', agreement: 'por acordo mútuo',
};

// =====================================================================
// Cena 3D
// =====================================================================
const viewEl = $('view');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
} catch (e) {
  const l = $('loader'); l.replaceChildren(h('p', null, 'Seu navegador não suporta WebGL, necessário para o tabuleiro 3D. Ative a aceleração por hardware ou use outro navegador.'));
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
viewEl.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

scene.add(new THREE.HemisphereLight(0xfff4e6, 0x3a3029, 0.55));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.2);
sun.position.set(-4, 13, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 30 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.radius = 4;
scene.add(sun);
const fill = new THREE.DirectionalLight(0xcfe0ff, 0.5); fill.position.set(6, 6, -6); scene.add(fill);

// ---- Tabuleiro ----
const SQ_LIGHT = new THREE.Color(0xebecd0), SQ_DARK = new THREE.Color(0x739552);
const sqX = (s) => (s & 7) - 3.5, sqZ = (s) => 3.5 - (s >> 3);

function woodTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 512, 0); grd.addColorStop(0, '#5b3a22'); grd.addColorStop(.5, '#6e4729'); grd.addColorStop(1, '#583820');
  g.fillStyle = grd; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 140; i++) {
    const y = Math.random() * 512, a = Math.random() * 0.12, w = 0.5 + Math.random() * 2.2;
    g.strokeStyle = Math.random() < 0.5 ? `rgba(30,15,5,${a})` : `rgba(160,110,60,${a * 0.7})`;
    g.lineWidth = w; g.beginPath();
    for (let x = 0; x <= 512; x += 16) g.lineTo(x, y + Math.sin(x / 60 + i) * 4 + Math.sin(x / 13 + i * 3) * 1.2);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
const boardGroup = new THREE.Group(); scene.add(boardGroup);
const woodMat = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.45, metalness: 0.0 });
const frame = new THREE.Mesh(new THREE.BoxGeometry(9.1, 0.42, 9.1), woodMat);
frame.position.y = -0.23; frame.castShadow = true; frame.receiveShadow = true; boardGroup.add(frame);
const plinth = new THREE.Mesh(new THREE.BoxGeometry(9.35, 0.12, 9.35), new THREE.MeshStandardMaterial({ color: 0x2e1d10, roughness: 0.6 }));
plinth.position.y = -0.45; plinth.castShadow = true; boardGroup.add(plinth);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.35 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.52; ground.receiveShadow = true; scene.add(ground);

const sqMatLight = new THREE.MeshStandardMaterial({ color: SQ_LIGHT, roughness: 0.55 });
const sqMatDark = new THREE.MeshStandardMaterial({ color: SQ_DARK, roughness: 0.55 });
const sqGeo = new THREE.BoxGeometry(1, 0.06, 1);
for (let s = 0; s < 64; s++) {
  const light = ((s >> 3) + (s & 7)) % 2 === 1;
  const m = new THREE.Mesh(sqGeo, light ? sqMatLight : sqMatDark);
  m.position.set(sqX(s), -0.03, sqZ(s)); m.receiveShadow = true; boardGroup.add(m);
}

// Overlays por casa (último lance, seleção, xeque, marcações)
function radialTexture(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 4, 64, 64, 64); r.addColorStop(0, inner); r.addColorStop(1, outer);
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function frameTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 10; g.strokeRect(5, 5, 118, 118);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const checkTex = radialTexture('rgba(255,0,0,1)', 'rgba(231,0,0,0)');
const planeGeo = new THREE.PlaneGeometry(1, 1); planeGeo.rotateX(-Math.PI / 2);
const overlays = [];
for (let s = 0; s < 64; s++) {
  const m = new THREE.Mesh(planeGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0.5, color: 0xffff33 }));
  m.position.set(sqX(s), 0.002, sqZ(s)); m.visible = false; m.renderOrder = 1; boardGroup.add(m); overlays.push(m);
}
const hoverFrame = new THREE.Mesh(planeGeo, new THREE.MeshBasicMaterial({ map: frameTexture(), transparent: true, depthWrite: false }));
hoverFrame.position.y = 0.004; hoverFrame.visible = false; hoverFrame.renderOrder = 2; boardGroup.add(hoverFrame);

// Marcadores de lances legais
const dotGeo = new THREE.CircleGeometry(0.16, 32); dotGeo.rotateX(-Math.PI / 2);
const ringGeo = new THREE.RingGeometry(0.39, 0.48, 48); ringGeo.rotateX(-Math.PI / 2);
const hintMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.2, depthWrite: false });
const dots = [], rings = [];
for (let s = 0; s < 64; s++) {
  const d = new THREE.Mesh(dotGeo, hintMat); d.position.set(sqX(s), 0.006, sqZ(s)); d.visible = false; d.renderOrder = 3; boardGroup.add(d); dots.push(d);
  const r = new THREE.Mesh(ringGeo, hintMat); r.position.set(sqX(s), 0.006, sqZ(s)); r.visible = false; r.renderOrder = 3; boardGroup.add(r); rings.push(r);
}

// Coordenadas
const labels = [];
function labelMesh(text) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  g.fillStyle = 'rgba(240,226,200,0.9)'; g.font = 'bold 40px Segoe UI, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 32, 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; boardGroup.add(m); labels.push(m); return m;
}
for (let i = 0; i < 8; i++) {
  labelMesh('abcdefgh'[i]).position.set(i - 3.5, -0.018, 4.27);
  labelMesh('abcdefgh'[i]).position.set(i - 3.5, -0.018, -4.27);
  labelMesh(String(i + 1)).position.set(-4.27, -0.018, 3.5 - i);
  labelMesh(String(i + 1)).position.set(4.27, -0.018, 3.5 - i);
}

// Peças
const GEOS = pieceGeometries();
const MATS = pieceMaterials();
const pieceGroup = new THREE.Group(); scene.add(pieceGroup);
const meshes = new Array(64).fill(null);
function createPiece(p, s) {
  const t = Math.abs(p);
  const m = new THREE.Mesh(GEOS[t], p > 0 ? MATS.white : MATS.black);
  m.castShadow = true; m.receiveShadow = true;
  m.position.set(sqX(s), 0, sqZ(s));
  if (p < 0) m.rotation.y = Math.PI;
  m.userData.p = p;
  pieceGroup.add(m);
  return m;
}
function removeMesh(m) { if (m) pieceGroup.remove(m); }
function syncPieces(board) {
  for (let s = 0; s < 64; s++) {
    const p = board[s]; let m = meshes[s];
    if (m && m.userData.p !== p) { removeMesh(m); m = meshes[s] = null; }
    if (p && !m) m = meshes[s] = createPiece(p, s);
    if (m) { m.position.set(sqX(s), 0, sqZ(s)); m.scale.setScalar(1); }
  }
  const keep = new Set(meshes.filter(Boolean));
  for (const c of [...pieceGroup.children]) if (!keep.has(c)) pieceGroup.remove(c);
}

// Setas
const arrowGroup = new THREE.Group(); scene.add(arrowGroup);
function makeArrow(from, to, color, opacity = 0.8) {
  const x1 = sqX(from), z1 = sqZ(from), x2 = sqX(to), z2 = sqZ(to);
  const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
  const start = 0.32, head = 0.42, hw = 0.3, sw = 0.11, L = len - start;
  const sh = new THREE.Shape();
  sh.moveTo(start, -sw); sh.lineTo(start + L - head, -sw); sh.lineTo(start + L - head, -hw); sh.lineTo(start + L, 0);
  sh.lineTo(start + L - head, hw); sh.lineTo(start + L - head, sw); sh.lineTo(start, sw); sh.closePath();
  const g = new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, depthTest: false, side: THREE.DoubleSide }));
  m.position.set(x1, 0.02, z1); m.rotation.y = Math.atan2(-dz, dx); m.renderOrder = 10;
  return m;
}

// Câmera
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;
controls.minDistance = 6; controls.maxDistance = 28; controls.maxPolarAngle = 1.25; controls.minPolarAngle = 0;
controls.rotateSpeed = 0.7;
controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: null };
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE };
let topView = false;
function fitRadius() {
  const vf = THREE.MathUtils.degToRad(camera.fov) / 2, hf = Math.atan(Math.tan(vf) * camera.aspect);
  return topView ? Math.max(4.95 / Math.tan(vf), 4.95 / Math.tan(hf)) : Math.max(5.25 / Math.tan(hf), 4.45 / Math.tan(vf));
}
function cameraTargetSpherical() {
  const az = state.orientation === WHITE ? 0 : Math.PI;
  return { r: fitRadius(), phi: topView ? 0.0001 : 0.68, theta: az };
}
let camTween = null;
function placeCamera(animate = true) {
  const tgt = cameraTargetSpherical();
  const cur = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
  if (!animate) { camera.position.setFromSphericalCoords(tgt.r, tgt.phi, tgt.theta); controls.update(); return; }
  let dTheta = tgt.theta - cur.theta; dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta));
  const from = { r: cur.radius, phi: cur.phi, theta: cur.theta };
  camTween = addTween(650, (t) => {
    const e = easeInOut(t);
    camera.position.setFromSphericalCoords(from.r + (tgt.r - from.r) * e, from.phi + (tgt.phi - from.phi) * e, from.theta + dTheta * e);
  }, () => { camTween = null; });
}
function updateLabelsOrientation() {
  const rot = state.orientation === WHITE ? 0 : Math.PI;
  for (const l of labels) l.rotation.z = rot;
}

// Animação
let tweens = [];
const easeInOut = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
function addTween(dur, fn, done) { const tw = { t0: performance.now(), dur, fn, done }; tweens.push(tw); return tw; }
function runTweens(now) {
  if (!tweens.length) return;
  const list = tweens; tweens = [];
  for (const tw of list) {
    const t = Math.max(0, Math.min(1, (now - tw.t0) / tw.dur));
    tw.fn(t);
    if (t < 1) tweens.push(tw); else tw.done && tw.done();
  }
}

function resize() {
  const w = viewEl.clientWidth, hh = viewEl.clientHeight;
  if (!w || !hh) return;
  renderer.setSize(w, hh, false);
  camera.aspect = w / hh; camera.updateProjectionMatrix();
  if (!camTween) {
    const sp = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    camera.position.setFromSphericalCoords(fitRadius(), sp.phi, sp.theta);
  }
}
new ResizeObserver(resize).observe(viewEl);

// =====================================================================
// Estado do jogo
// =====================================================================
const state = {
  mode: 'ai', human: WHITE, level: 4, tc: null, autoFlip: false,
  startFen: START_FEN, pos: new Position(), moves: [], result: null,
  clocks: [0, 0], viewPly: null, orientation: WHITE,
  selected: -1, legalCache: null, pendingPromo: null, lowWarned: [false, false],
  marks: new Set(), arrows: new Map(), hintArrow: null,
  initialCounts: null, started: false,
};
const prefs = { sound: true, eval: true, legal: true, newGame: { mode: 'ai', color: 'w', level: 4, time: '0', autoFlip: false } };

const legal = () => state.legalCache || (state.legalCache = state.pos.legalMoves());
const isLive = () => state.viewPly === null || state.viewPly === state.moves.length;
const humanTurn = () => !state.result && (state.mode === 'local' || state.pos.turn === state.human);
const canInteract = () => isLive() && humanTurn() && !state.pendingPromo;
const curPly = () => (isLive() ? state.moves.length : state.viewPly);

function displayPosition() {
  if (isLive()) return state.pos;
  const p = new Position(state.startFen);
  for (let i = 0; i < state.viewPly; i++) p.makeMove(p.moveFromUci(state.moves[i].uci));
  return p;
}
function countPieces(board) {
  const c = { 1: [0, 0, 0, 0, 0, 0, 0], [-1]: [0, 0, 0, 0, 0, 0, 0] };
  for (const p of board) if (p) c[p > 0 ? 1 : -1][Math.abs(p)]++;
  return c;
}

// =====================================================================
// IA (Web Workers)
// =====================================================================
let aiWorker = null, anWorker = null, aiId = 0, anId = 0, aiBusy = false, anBusy = false, aiTimer = null;
function makeWorker(onmsg) {
  const w = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
  w.onmessage = onmsg; w.onerror = (e) => console.error('Worker:', e.message || e);
  return w;
}
function aiMsg(e) {
  const d = e.data; aiBusy = false;
  if (d.id !== aiId) return;
  $('thinking').classList.add('hidden');
  if (d.type === 'error') { toast('Erro do computador: ' + d.message); return; }
  if (!d.move || state.result) return;
  const m = state.pos.moveFromUci(d.move);
  if (m) commitMove(m, {});
}
const pendingAnalysis = new Map();
function anMsg(e) {
  const d = e.data; anBusy = false;
  const cb = pendingAnalysis.get(d.id); pendingAnalysis.delete(d.id);
  if (cb) cb(d);
}
function cancelAI() {
  aiId++; clearTimeout(aiTimer); $('thinking').classList.add('hidden');
  if (aiBusy && aiWorker) { aiWorker.terminate(); aiWorker = makeWorker(aiMsg); aiBusy = false; }
}
function requestAIMove() {
  if (state.result || state.mode !== 'ai' || state.pos.turn === state.human) return;
  const id = ++aiId;
  $('thinking').classList.remove('hidden');
  updateStatus();
  aiTimer = setTimeout(() => {
    if (id !== aiId) return;
    if (!aiWorker) aiWorker = makeWorker(aiMsg);
    aiBusy = true;
    const ci = state.pos.turn === WHITE ? 0 : 1;
    aiWorker.postMessage({
      type: 'go', id, startFen: state.startFen, moves: state.moves.map(m => m.uci), level: state.level,
      clockMs: state.tc ? state.clocks[ci] : null, incMs: state.tc ? state.tc.inc : 0,
    });
  }, 300 + Math.random() * 300);
}
function analyze(timeMs, cb) {
  if (anBusy && anWorker) { anWorker.terminate(); anWorker = null; pendingAnalysis.clear(); }
  if (!anWorker) anWorker = makeWorker(anMsg);
  const id = ++anId; anBusy = true;
  pendingAnalysis.set(id, cb);
  anWorker.postMessage({ type: 'analyze', id, startFen: state.startFen, moves: state.moves.slice(0, curPly()).map(m => m.uci), timeMs });
  return id;
}

// =====================================================================
// Barra de avaliação
// =====================================================================
let evalTimer = null;
function requestEval() {
  if (!prefs.eval) return;
  clearTimeout(evalTimer);
  evalTimer = setTimeout(() => {
    const p = displayPosition(), st = p.status();
    if (st.over) { setEvalResult(st); return; }
    if (!isLive() || state.result || humanTurn() || state.mode === 'local') analyze(650, (d) => { if (d.eval) setEval(d.eval); });
    else analyze(450, (d) => { if (d.eval) setEval(d.eval); });
  }, 120);
}
function setEvalResult(st) {
  if (st.result === '1-0') setEval({ cp: 10000, text: '1-0' });
  else if (st.result === '0-1') setEval({ cp: -10000, text: '0-1' });
  else setEval({ cp: 0, text: '½-½' });
}
function setEval(ev) {
  const cp = ev.cp, hard = ev.mate != null || !!ev.text;
  const white = ev.mate != null ? (ev.mate > 0 ? 1 : 0) : (ev.text ? (cp > 0 ? 1 : cp < 0 ? 0 : 0.5) : 1 / (1 + Math.exp(-cp / 260)));
  const pct = hard ? white * 100 : Math.max(3, Math.min(97, white * 100));
  $('evalfill').style.height = pct + '%';
  const txt = ev.text || (ev.mate != null ? 'M' + Math.abs(ev.mate) : (Math.abs(cp) / 100).toFixed(1));
  const el = $('evaltext'); el.textContent = txt;
  el.classList.toggle('top', ev.mate != null ? ev.mate < 0 : cp < 0);
  $('evalbar').title = 'Avaliação: ' + (ev.text || (ev.mate != null
    ? (ev.mate > 0 ? 'Brancas' : 'Pretas') + ' dão mate em ' + Math.abs(ev.mate)
    : (cp >= 0 ? '+' : '−') + (Math.abs(cp) / 100).toFixed(2)));
}

// =====================================================================
// Realces
// =====================================================================
const COLORS = { last: [0xffff33, 0.42], sel: [0xffff33, 0.55], mark: [0xeb6150, 0.8] };
function setOverlay(s, kind) {
  const o = overlays[s];
  if (kind === 'check') { o.material.map = checkTex; o.material.color.set(0xffffff); o.material.opacity = 1; }
  else { o.material.map = null; o.material.color.set(COLORS[kind][0]); o.material.opacity = COLORS[kind][1]; }
  o.material.needsUpdate = true; o.visible = true;
}
function refreshHighlights() {
  for (const o of overlays) o.visible = false;
  for (let s = 0; s < 64; s++) { dots[s].visible = false; rings[s].visible = false; }
  const last = state.moves[curPly() - 1];
  if (last) { setOverlay(last.from, 'last'); setOverlay(last.to, 'last'); }
  const p = displayPosition();
  if (p.inCheck()) setOverlay(p.kingSq(p.turn), 'check');
  if (state.selected >= 0) {
    setOverlay(state.selected, 'sel');
    if (prefs.legal) for (const m of legal()) if (m.from === state.selected) {
      if (p.board[m.to] || (m.flags & F_EP)) rings[m.to].visible = true; else dots[m.to].visible = true;
    }
  }
  for (const s of state.marks) setOverlay(s, 'mark');
  for (const c of [...arrowGroup.children]) { c.geometry.dispose(); c.material.dispose(); arrowGroup.remove(c); }
  for (const [k, c] of state.arrows) { const [a, b] = k.split('-').map(Number); arrowGroup.add(makeArrow(a, b, c)); }
  if (state.hintArrow) arrowGroup.add(makeArrow(state.hintArrow[0], state.hintArrow[1], 0x81b64c, 0.85));
}
function clearAnnotations() { state.marks.clear(); state.arrows.clear(); state.hintArrow = null; }

// =====================================================================
// Lances
// =====================================================================
let animToken = 0;
function animateMove(m, boardAfter, { dragged = false } = {}, onDone) {
  const token = ++animToken;
  const mesh = meshes[m.from];
  if (!mesh) { syncPieces(boardAfter); onDone && onDone(); return; }
  const capSq = m.flags & F_EP ? m.to + (m.piece > 0 ? -8 : 8) : m.to;
  const capMesh = (m.flags & F_CAPTURE) ? meshes[capSq] : null;
  meshes[m.from] = null; if (capMesh) meshes[capSq] = null;
  meshes[m.to] = mesh;
  let pending = 1;
  const finish = () => { if (--pending === 0 && token === animToken) { syncPieces(boardAfter); onDone && onDone(); } };
  const sx = mesh.position.x, sz = mesh.position.z, sy = mesh.position.y, tx = sqX(m.to), tz = sqZ(m.to);
  const dist = Math.hypot(tx - sx, tz - sz);
  const knight = Math.abs(m.piece) === KNIGHT;
  const dur = dragged ? 90 : Math.min(380, 170 + dist * 32);
  const lift = dragged ? 0 : (knight ? 0.55 : 0.12 + dist * 0.025);
  let capHidden = false;
  addTween(dur, (t) => {
    const e = easeInOut(t);
    mesh.position.set(sx + (tx - sx) * e, sy * (1 - e) + Math.sin(Math.PI * e) * lift, sz + (tz - sz) * e);
    if (capMesh && !capHidden && t > 0.55) {
      capHidden = true; pending++;
      const cx = capMesh.position.x, cz = capMesh.position.z;
      addTween(200, (k) => { const q = easeOut(k); capMesh.scale.setScalar(1 - q * 0.9); capMesh.position.set(cx, -q * 0.3, cz); }, () => { removeMesh(capMesh); finish(); });
    }
  }, () => {
    if (capMesh && !capHidden) removeMesh(capMesh);
    if (m.promo) {
      removeMesh(mesh);
      const np = createPiece(m.promo * Math.sign(m.piece), m.to); meshes[m.to] = np;
      pending++;
      addTween(260, (k) => np.scale.setScalar(0.4 + 0.6 * easeOut(k)), finish);
    }
    finish();
  });
  if (m.flags & (F_CASTLE_K | F_CASTLE_Q)) {
    const rf = m.flags & F_CASTLE_K ? m.to + 1 : m.to - 2, rt = m.flags & F_CASTLE_K ? m.to - 1 : m.to + 1;
    const rook = meshes[rf];
    if (rook) {
      meshes[rf] = null; meshes[rt] = rook; pending++;
      const rx = rook.position.x, rtx = sqX(rt);
      const tw = addTween(260, (t) => { const e = easeInOut(t); rook.position.x = rx + (rtx - rx) * e; rook.position.y = Math.sin(Math.PI * e) * 0.25; }, finish);
      tw.t0 += dragged ? 0 : 90;
    }
  }
}

function tryMove(from, to, dragged) {
  const cands = legal().filter(m => m.from === from && m.to === to);
  if (!cands.length) return false;
  if (cands[0].flags & F_PROMO) { showPromo(cands, dragged); return true; }
  commitMove(cands[0], { dragged });
  return true;
}

function showPromo(cands, dragged) {
  const color = cands[0].piece > 0 ? 'w' : 'b';
  state.pendingPromo = { cands, dragged };
  const el = $('promo');
  el.className = 'promo ' + (color === 'w' ? 'white' : 'black');
  el.replaceChildren();
  for (const t of [QUEEN, KNIGHT, ROOK, BISHOP]) {
    const b = h('button', null, GLYPH[color][t], { title: ['', '', 'Cavalo', 'Bispo', 'Torre', 'Dama'][t] });
    b.onclick = () => { const m = cands.find(c => c.promo === t); el.classList.add('hidden'); state.pendingPromo = null; commitMove(m, { dragged }); };
    el.appendChild(b);
  }
  el.classList.remove('hidden');
  el.querySelector('button').focus();
}
function cancelPromo() {
  if (!state.pendingPromo) return;
  state.pendingPromo = null; $('promo').classList.add('hidden');
  state.selected = -1; syncPieces(state.pos.board); refreshHighlights();
}

function commitMove(m, opts = {}) {
  if (state.result) return;
  const pos = state.pos, mover = pos.turn, ci = mover === WHITE ? 0 : 1;
  if (state.tc) { tickClock(); if (state.result) return; if (state.moves.length >= 1) state.clocks[ci] += state.tc.inc; }
  const san = pos.san(m, legal());
  if (!isLive()) { state.viewPly = null; syncPieces(pos.board); }
  pos.makeMove(m);
  state.legalCache = null;
  state.moves.push({ uci: moveToUci(m), san, from: m.from, to: m.to, flags: m.flags, piece: m.piece, captured: m.captured, promo: m.promo });
  state.viewPly = null; state.selected = -1; clearAnnotations();
  hoverFrame.visible = false;

  const st = pos.status();
  if (st.over) state.result = st;
  if (pos.inCheck()) play('check');
  else if (m.flags & F_PROMO) play('promote');
  else if (m.flags & (F_CASTLE_K | F_CASTLE_Q)) play('castle');
  else if (m.flags & F_CAPTURE) play('capture');
  else play('move');

  animateMove(m, pos.board, opts, () => refreshHighlights());
  refreshHighlights();
  updateUI();
  save();
  if (state.result) { setTimeout(endGame, 500); return; }
  if (state.mode === 'local' && state.autoFlip) { state.orientation = pos.turn; setTimeout(() => afterOrientation(true), 250); }
  requestEval();
  if (state.mode === 'ai' && pos.turn !== state.human) requestAIMove();
}

function endGame() {
  const r = state.result;
  cancelAI();
  play('end');
  updateUI(); save();
  if (prefs.eval) setEvalResult(r);
  let title, icon = '🤝';
  if (r.result === '1/2-1/2') title = 'Empate';
  else {
    const winner = r.result === '1-0' ? WHITE : BLACK;
    if (state.mode === 'ai') { const won = winner === state.human; title = won ? 'Você venceu!' : 'Você perdeu'; icon = won ? '🏆' : '😔'; }
    else { title = (winner === WHITE ? 'Brancas' : 'Pretas') + ' venceram!'; icon = '🏆'; }
  }
  $('over-icon').textContent = icon; $('over-title').textContent = title;
  const score = r.result === '1/2-1/2' ? '½–½' : r.result.replace('-', '–');
  $('over-reason').textContent = (r.result === '1/2-1/2' ? 'Empate ' : 'Vitória ') + (REASONS[r.reason] || '') + ' · ' + score;
  openModal('modal-over');
}

// =====================================================================
// Relógio
// =====================================================================
let lastTick = performance.now();
function clockRunning() { return state.tc && !state.result && state.moves.length >= 1; }
function tickClock() {
  const now = performance.now(), dt = now - lastTick; lastTick = now;
  if (!clockRunning()) return;
  const ci = state.pos.turn === WHITE ? 0 : 1;
  state.clocks[ci] -= dt;
  if (state.clocks[ci] <= 0) {
    state.clocks[ci] = 0;
    const loser = state.pos.turn;
    state.result = state.pos.canMate(-loser)
      ? { over: true, result: loser === WHITE ? '0-1' : '1-0', reason: 'timeout' }
      : { over: true, result: '1/2-1/2', reason: 'timeout-draw' };
    cancelPromo(); state.selected = -1; refreshHighlights();
    endGame();
  } else if (state.clocks[ci] < 10000 && !state.lowWarned[ci] && (state.mode === 'local' || state.pos.turn === state.human)) {
    state.lowWarned[ci] = true; play('lowtime');
  }
}
function fmtClock(ms) {
  ms = Math.max(0, ms);
  if (ms < 20000) { const s = Math.floor(ms / 1000), d = Math.floor((ms % 1000) / 100); return `0:${String(s).padStart(2, '0')}.${d}`; }
  const t = Math.ceil(ms / 1000), hr = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return hr ? `${hr}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
const barsColors = () => [[$('bar-bottom'), state.orientation], [$('bar-top'), -state.orientation]];
function renderClocks() {
  for (const [bar, color] of barsColors()) {
    const el = bar.querySelector('[data-role=clock]');
    if (!state.tc) { el.classList.add('none'); continue; }
    el.classList.remove('none');
    const ci = color === WHITE ? 0 : 1;
    el.textContent = fmtClock(state.clocks[ci]);
    el.classList.toggle('active', !state.result && state.pos.turn === color);
    el.classList.toggle('low', state.clocks[ci] < 20000);
  }
}

// =====================================================================
// Interface
// =====================================================================
function colorOfPly(i) { const st = state.startFen.split(' ')[1] === 'b' ? BLACK : WHITE; return i % 2 === 0 ? st : -st; }
function updateUI() {
  updateStatus();
  renderPlayers();
  renderMoves();
  renderClocks();
  const live = isLive(), n = state.moves.length, ply = curPly();
  $('nav-first').disabled = $('nav-prev').disabled = ply === 0;
  $('nav-next').disabled = $('nav-last').disabled = live;
  $('btn-undo').disabled = n === 0 || (state.mode === 'ai' && !state.moves.some((_, i) => colorOfPly(i) === state.human));
  $('btn-hint').disabled = !!state.result || !humanTurn();
  $('btn-draw').disabled = $('btn-resign').disabled = !!state.result || n < 1;
  const tc = state.tc ? ` · ${state.tc.label}` : ' · sem relógio';
  $('mode-label').textContent = state.mode === 'ai' ? `vs Computador · Nível ${state.level}${tc}` : `2 jogadores${tc}`;
}
function updateStatus() {
  const el = $('status'); el.classList.remove('check');
  const pos = state.pos;
  if (state.result) {
    const r = state.result;
    el.textContent = r.result === '1/2-1/2' ? 'Empate' : (r.result === '1-0' ? 'Brancas' : 'Pretas') + ' venceram';
    return;
  }
  if (!isLive()) { el.textContent = `Revisando lance ${state.viewPly} de ${state.moves.length}`; return; }
  let t;
  if (state.mode === 'ai') t = pos.turn === state.human ? 'Sua vez' : 'Computador pensando…';
  else t = `${pos.turn === WHITE ? 'Brancas' : 'Pretas'} jogam`;
  if (pos.inCheck()) { t += ' — Xeque!'; el.classList.add('check'); }
  el.textContent = t;
}
function renderPlayers() {
  const p = displayPosition();
  const now = countPieces(p.board);
  const caps = { 1: [0, 0, 0, 0, 0, 0, 0], [-1]: [0, 0, 0, 0, 0, 0, 0] }; // peças perdidas por cada cor
  for (let k = 0; k < curPly(); k++) { const c = state.moves[k].captured; if (c) caps[c > 0 ? 1 : -1][Math.abs(c)]++; }
  const mat = (c) => { let s = 0; for (let t = 1; t <= 5; t++) s += now[c][t] * PIECE_VALUE[t]; return s; };
  const diff = Math.round((mat(1) - mat(-1)) / 100);
  for (const [bar, color] of barsColors()) {
    const av = bar.querySelector('[data-role=avatar]');
    av.className = 'avatar ' + (color === WHITE ? 'w' : 'b');
    av.textContent = state.mode === 'ai' && color !== state.human ? '🤖' : (color === WHITE ? '♔' : '♚');
    const nameEl = bar.querySelector('[data-role=name]');
    if (state.mode === 'ai' && color !== state.human) nameEl.replaceChildren('Computador', h('small', null, LEVEL_NAMES[state.level]));
    else nameEl.textContent = state.mode === 'ai' ? 'Você' : (color === WHITE ? 'Brancas' : 'Pretas');
    const opp = -color, g = GLYPH[opp === WHITE ? 'w' : 'b'];
    const capEl = bar.querySelector('[data-role=captured]');
    capEl.replaceChildren();
    for (const t of [PAWN, BISHOP, KNIGHT, ROOK, QUEEN]) {
      const k = caps[opp][t];
      if (k) capEl.append(h('span', null, g[t].repeat(k)), ' ');
    }
    const adv = diff * color;
    if (adv > 0) capEl.append(h('span', 'adv', '+' + adv));
  }
}
function renderMoves() {
  const el = $('moves');
  const ply = curPly();
  const parts = state.startFen.split(' ');
  const startBlack = parts[1] === 'b';
  let num = parseInt(parts[5] || '1', 10) || 1, i = 0;
  const cell = (k) => {
    if (k >= state.moves.length) return h('span');
    return h('span', 'mv' + (k + 1 === ply ? ' cur' : ''), state.moves[k].san, { 'data-ply': k + 1 });
  };
  const frag = document.createDocumentFragment();
  const row = (...cells) => { const r = h('div', 'mrow'); r.append(h('span', 'mnum', num + '.'), ...cells); frag.append(r); };
  if (startBlack && state.moves.length) { row(h('span', 'mv', '…'), cell(0)); i = 1; num++; }
  for (; i < state.moves.length; i += 2, num++) row(cell(i), cell(i + 1));
  el.replaceChildren(frag);
  const cur = el.querySelector('.cur');
  if (cur && !isLive()) {
    const top = cur.offsetTop - el.offsetTop;
    if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - 30) el.scrollTop = top - el.clientHeight / 2;
  } else el.scrollTop = el.scrollHeight;
}
$('moves').addEventListener('click', (e) => { const t = e.target.closest('[data-ply]'); if (t) goToPly(+t.dataset.ply); });

function goToPly(n) {
  n = Math.max(0, Math.min(state.moves.length, n));
  const cur = curPly();
  if (n === cur) return;
  cancelPromo(); state.selected = -1; clearAnnotations();
  state.viewPly = n === state.moves.length ? null : n;
  const p = displayPosition();
  if (n === cur + 1) {
    const mv = state.moves[n - 1];
    animateMove(mv, p.board, {}, () => refreshHighlights());
    play(mv.flags & F_CAPTURE ? 'capture' : 'move');
  } else { animToken++; syncPieces(p.board); }
  refreshHighlights(); updateUI(); requestEval();
}

let toastTimer = null;
function toast(msg, ms = 2600) {
  const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}
function openModal(id) { $(id).classList.remove('hidden'); const f = $(id).querySelector('.btn-green'); f && f.focus(); }
function closeModal(id) { $(id).classList.add('hidden'); }
let confirmCb = null;
function confirmBox(title, text, yes, cb) {
  $('confirm-title').textContent = title; $('confirm-text').textContent = text; $('confirm-yes').textContent = yes;
  confirmCb = cb; openModal('modal-confirm');
}
$('confirm-yes').onclick = () => { closeModal('modal-confirm'); const c = confirmCb; confirmCb = null; c && c(true); };
$('confirm-no').onclick = () => { closeModal('modal-confirm'); const c = confirmCb; confirmCb = null; c && c(false); };
for (const id of ['modal-help', 'modal-over', 'modal-confirm', 'modal-new']) {
  $(id).addEventListener('pointerdown', (e) => {
    if (e.target !== $(id)) return;
    if (id === 'modal-new' && !state.started) return;
    if (id === 'modal-confirm') { $('confirm-no').click(); return; }
    closeModal(id);
  });
}

function afterOrientation(animate) {
  updateLabelsOrientation();
  $('evalbar').classList.toggle('flipped', state.orientation === BLACK);
  placeCamera(animate);
  updateUI();
}

// =====================================================================
// Entrada (mouse / toque)
// =====================================================================
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.3);
const tmpV = new THREE.Vector3();
function setRay(e) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
}
function squareAtPlane(plane = boardPlane) {
  if (!raycaster.ray.intersectPlane(plane, tmpV)) return -1;
  const f = Math.floor(tmpV.x + 4), r = Math.floor(4 - tmpV.z);
  return f >= 0 && f < 8 && r >= 0 && r < 8 ? r * 8 + f : -1;
}
function pick(e) {
  setRay(e);
  const hits = raycaster.intersectObjects(pieceGroup.children, false);
  if (hits.length) { const s = meshes.indexOf(hits[0].object); if (s >= 0) return s; }
  return squareAtPlane();
}

let drag = null, rightStart = -1;
const cv = renderer.domElement;
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('pointerdown', (e) => {
  if (e.button === 2) { rightStart = pick(e); return; }
  if (e.button !== 0) return;
  if (state.marks.size || state.arrows.size || state.hintArrow) { clearAnnotations(); refreshHighlights(); }
  if (state.pendingPromo) { cancelPromo(); return; }
  const s = pick(e);
  if (s < 0) return;
  if (!canInteract()) {
    if (!isLive() && !state.result && state.pos.board[s]) toast('Volte à posição atual (⏭) para jogar');
    return;
  }
  const p = state.pos.board[s];
  const own = p && (p > 0) === (state.pos.turn > 0);
  if (state.selected >= 0 && !own) {
    if (tryMove(state.selected, s, false)) return;
    state.selected = -1; refreshHighlights(); return;
  }
  if (own) {
    const was = state.selected === s;
    state.selected = s; refreshHighlights();
    controls.enabled = false;
    drag = { sq: s, mesh: meshes[s], x: e.clientX, y: e.clientY, moved: false, was, id: e.pointerId };
    try { cv.setPointerCapture(e.pointerId); } catch (_) { /* ok */ }
  }
});
cv.addEventListener('pointermove', (e) => {
  if (drag) {
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 5) drag.moved = true;
    if (drag.moved && drag.mesh) {
      setRay(e);
      if (raycaster.ray.intersectPlane(dragPlane, tmpV)) {
        drag.mesh.position.set(Math.max(-4.3, Math.min(4.3, tmpV.x)), 0.3, Math.max(-4.3, Math.min(4.3, tmpV.z)));
      }
      const s = squareAtPlane(dragPlane);
      if (s >= 0) { hoverFrame.visible = true; hoverFrame.position.x = sqX(s); hoverFrame.position.z = sqZ(s); } else hoverFrame.visible = false;
      cv.style.cursor = 'grabbing';
    }
    return;
  }
  if (e.pointerType === 'mouse' && e.buttons === 0) {
    const s = pick(e);
    const p = s >= 0 ? state.pos.board[s] : 0;
    const hoverable = canInteract() && s >= 0 && ((p && (p > 0) === (state.pos.turn > 0)) || (state.selected >= 0 && legal().some(m => m.from === state.selected && m.to === s)));
    cv.style.cursor = hoverable ? 'pointer' : 'grab';
  }
});
cv.addEventListener('pointerup', (e) => {
  if (e.button === 2) {
    if (rightStart < 0) return;
    const s = pick(e);
    if (s >= 0) {
      if (s === rightStart) { if (state.marks.has(s)) state.marks.delete(s); else state.marks.add(s); }
      else {
        const k = rightStart + '-' + s;
        if (state.arrows.has(k)) state.arrows.delete(k); else state.arrows.set(k, e.altKey ? 0x4fa3e0 : e.ctrlKey ? 0xeb6150 : 0xffaa00);
      }
      refreshHighlights();
    }
    rightStart = -1; return;
  }
  if (!drag) return;
  const d = drag; drag = null; controls.enabled = true; hoverFrame.visible = false; cv.style.cursor = '';
  try { cv.releasePointerCapture(d.id); } catch (_) { /* ok */ }
  if (d.moved) {
    setRay(e);
    const s = squareAtPlane(dragPlane);
    if (s >= 0 && s !== d.sq && tryMove(d.sq, s, true)) return;
    if (s >= 0 && s !== d.sq) play('illegal');
    const m = d.mesh, sx = m.position.x, sz = m.position.z, tx = sqX(d.sq), tz = sqZ(d.sq);
    addTween(140, (t) => { const k = easeOut(t); m.position.set(sx + (tx - sx) * k, 0.3 * (1 - k), sz + (tz - sz) * k); });
  } else if (d.was) { state.selected = -1; refreshHighlights(); }
});
cv.addEventListener('pointercancel', () => {
  if (!drag) return;
  drag = null; controls.enabled = true; hoverFrame.visible = false;
  syncPieces(state.pos.board); state.selected = -1; refreshHighlights();
});

// =====================================================================
// Ações
// =====================================================================
function flipBoard() { state.orientation = -state.orientation; afterOrientation(true); save(); }
function toggleView() { topView = !topView; placeCamera(true); save(); toast(topView ? 'Visão de cima' : 'Visão 3D', 1200); }
function undo() {
  if (!state.moves.length) return;
  cancelAI(); cancelPromo(); closeModal('modal-over');
  let n = 1;
  if (state.mode === 'ai') {
    n = 0; let k = state.moves.length;
    while (k > 0) { k--; n++; if (colorOfPly(k) === state.human) break; }
  }
  rebuild(state.moves.slice(0, state.moves.length - n).map(m => m.uci));
  state.result = null; state.viewPly = null; state.selected = -1; clearAnnotations();
  animToken++; syncPieces(state.pos.board); refreshHighlights(); updateUI(); save(); requestEval();
  lastTick = performance.now();
  play('move');
  if (state.mode === 'ai' && state.pos.turn !== state.human) requestAIMove();
}
function rebuild(ucis) {
  const p = new Position(state.startFen); const list = [];
  for (const u of ucis) {
    const lg = p.legalMoves(); const m = lg.find(x => moveToUci(x) === u); if (!m) break;
    list.push({ uci: u, san: p.san(m, lg), from: m.from, to: m.to, flags: m.flags, piece: m.piece, captured: m.captured, promo: m.promo });
    p.makeMove(m);
  }
  state.pos = p; state.moves = list; state.legalCache = null;
}
function hint() {
  if (!canInteract()) return;
  toast('Calculando dica…', 1600);
  const ply = state.moves.length;
  analyze(1400, (d) => {
    if (!d.move || !isLive() || state.moves.length !== ply) return;
    const m = state.pos.moveFromUci(d.move); if (!m) return;
    state.hintArrow = [m.from, m.to]; refreshHighlights();
    toast('Dica: ' + state.pos.san(m, legal()), 3000);
  });
}
function offerDraw() {
  if (state.result || !state.moves.length) return;
  if (state.mode === 'local') {
    const side = state.pos.turn === WHITE ? 'Brancas' : 'Pretas', other = state.pos.turn === WHITE ? 'Pretas' : 'Brancas';
    confirmBox('Oferta de empate', `${side} oferecem empate. ${other} aceitam?`, 'Aceitar empate', (ok) => {
      if (ok) { state.result = { over: true, result: '1/2-1/2', reason: 'agreement' }; endGame(); } else toast('Empate recusado');
    });
    return;
  }
  toast('O computador está considerando…', 1500);
  const ply = state.moves.length;
  analyze(900, (d) => {
    if (state.result || !d.eval || state.moves.length !== ply) return;
    const aiPersp = d.eval.cp * -state.human;
    if (aiPersp < -80 || (Math.abs(aiPersp) < 30 && state.moves.length >= 40) || state.pos.insufficientMaterial()) {
      state.result = { over: true, result: '1/2-1/2', reason: 'agreement' }; endGame();
    } else toast('O computador recusou o empate');
  });
}
function resign() {
  if (state.result || !state.moves.length) return;
  confirmBox('Desistir?', 'Tem certeza que deseja abandonar a partida?', 'Desistir', (ok) => {
    if (!ok || state.result) return;
    const loser = state.mode === 'ai' ? state.human : state.pos.turn;
    state.result = { over: true, result: loser === WHITE ? '0-1' : '1-0', reason: 'resign' };
    endGame();
  });
}
function pgn() {
  const r = state.result ? state.result.result : '*';
  const d = new Date(); const date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
  const ainame = `Computador nível ${state.level}`;
  const wn = state.mode === 'ai' ? (state.human === WHITE ? 'Você' : ainame) : 'Brancas';
  const bn = state.mode === 'ai' ? (state.human === BLACK ? 'Você' : ainame) : 'Pretas';
  let hd = `[Event "Xadrez 3D"]\n[Site "${location.host || 'local'}"]\n[Date "${date}"]\n[White "${wn}"]\n[Black "${bn}"]\n[Result "${r}"]\n`;
  if (state.startFen !== START_FEN) hd += `[SetUp "1"]\n[FEN "${state.startFen}"]\n`;
  const startBlack = state.startFen.split(' ')[1] === 'b';
  let num = parseInt(state.startFen.split(' ')[5] || '1', 10) || 1, body = '';
  state.moves.forEach((m, i) => {
    const whiteMove = startBlack ? i % 2 === 1 : i % 2 === 0;
    if (whiteMove) body += `${num}. `; else if (i === 0) body += `${num}... `;
    body += m.san + ' ';
    if (!whiteMove) num++;
  });
  return hd + '\n' + (body + r).replace(/(.{1,79})(\s|$)/g, '$1\n').trim() + '\n';
}
async function copy(text, label) {
  try { await navigator.clipboard.writeText(text); toast(label + ' copiado!'); }
  catch (_) { window.prompt('Copie o texto:', text); }
}

$('btn-flip').onclick = flipBoard;
$('btn-view').onclick = toggleView;
$('btn-undo').onclick = undo;
$('btn-hint').onclick = hint;
$('btn-draw').onclick = offerDraw;
$('btn-resign').onclick = resign;
$('btn-pgn').onclick = () => copy(pgn(), 'PGN');
$('btn-fen').onclick = () => copy(displayPosition().fen(), 'FEN');
$('nav-first').onclick = () => goToPly(0);
$('nav-prev').onclick = () => goToPly(curPly() - 1);
$('nav-next').onclick = () => goToPly(curPly() + 1);
$('nav-last').onclick = () => goToPly(state.moves.length);
$('btn-sound').onclick = () => { prefs.sound = !prefs.sound; applyPrefs(); savePrefs(); toast(prefs.sound ? 'Som ativado' : 'Som desativado', 1200); };
$('btn-help').onclick = () => openModal('modal-help');
$('help-close').onclick = () => closeModal('modal-help');
$('opt-eval').onchange = (e) => { prefs.eval = e.target.checked; applyPrefs(); savePrefs(); requestEval(); };
$('opt-legal').onchange = (e) => { prefs.legal = e.target.checked; savePrefs(); refreshHighlights(); };
$('over-new').onclick = () => { closeModal('modal-over'); openNewGame(); };
$('over-review').onclick = () => closeModal('modal-over');

function applyPrefs() {
  setSoundEnabled(prefs.sound);
  $('btn-sound').textContent = prefs.sound ? '🔊' : '🔇';
  $('opt-eval').checked = prefs.eval; $('opt-legal').checked = prefs.legal;
  $('board-wrap').classList.toggle('no-eval', !prefs.eval);
  resize();
}

document.addEventListener('keydown', (e) => {
  const open = [...document.querySelectorAll('.modal')].filter(m => !m.classList.contains('hidden'));
  if (e.key === 'Escape') {
    if (state.pendingPromo) { cancelPromo(); return; }
    for (const m of open) { if (m.id === 'modal-new' && !state.started) continue; if (m.id === 'modal-confirm') $('confirm-no').click(); else closeModal(m.id); }
    return;
  }
  if (open.length || e.target.tagName === 'INPUT' || e.altKey) return;
  const k = e.key.toLowerCase();
  if (e.key === 'ArrowLeft') { e.preventDefault(); goToPly(curPly() - 1); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); goToPly(curPly() + 1); }
  else if (e.key === 'Home') goToPly(0);
  else if (e.key === 'End') goToPly(state.moves.length);
  else if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (!$('btn-undo').disabled) undo(); }
  else if (e.ctrlKey || e.metaKey) return;
  else if (k === 'f') flipBoard();
  else if (k === 'v') toggleView();
  else if (k === 'h') hint();
  else if (k === 'm') $('btn-sound').click();
  else if (k === 'n') openNewGame();
});

// =====================================================================
// Nova partida
// =====================================================================
function segValue(id) { return $(id).querySelector('.on').dataset.v; }
function setSeg(id, v) { for (const b of $(id).querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === v); }
for (const id of ['seg-mode', 'seg-color', 'seg-time']) {
  $(id).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; setSeg(id, b.dataset.v); syncNewGameForm(); });
}
function syncNewGameForm() {
  const ai = segValue('seg-mode') === 'ai';
  document.querySelectorAll('.ai-only').forEach(n => n.classList.toggle('hidden', !ai));
  document.querySelectorAll('.local-only').forEach(n => n.classList.toggle('hidden', ai));
  $('level-label').textContent = `${$('level').value} — ${LEVEL_NAMES[$('level').value]}`;
}
$('level').oninput = syncNewGameForm;
function openNewGame() {
  const g = prefs.newGame;
  setSeg('seg-mode', g.mode); setSeg('seg-color', g.color); setSeg('seg-time', g.time);
  $('level').value = g.level; $('opt-autoflip').checked = g.autoFlip; $('fen-error').textContent = '';
  syncNewGameForm();
  $('new-cancel').classList.toggle('hidden', !state.started);
  openModal('modal-new');
}
$('btn-new').onclick = openNewGame;
$('new-cancel').onclick = () => closeModal('modal-new');
$('new-start').onclick = () => {
  const fen = $('fen-input').value.trim();
  if (fen) {
    try { const p = new Position(fen); if (p.status().over) throw new Error('A posição informada já está terminada.'); }
    catch (err) { $('fen-error').textContent = err.message; return; }
  }
  const g = { mode: segValue('seg-mode'), color: segValue('seg-color'), level: +$('level').value, time: segValue('seg-time'), autoFlip: $('opt-autoflip').checked };
  prefs.newGame = g; savePrefs();
  closeModal('modal-new'); closeModal('modal-over');
  startGame(g, fen || START_FEN);
};

function parseTc(v) {
  if (v === '0') return null;
  const [m, inc] = v.split('+').map(Number);
  return { base: m * 60000, inc: inc * 1000, label: inc ? `${m}|${inc}` : `${m} min` };
}
function startGame(g, fen) {
  cancelAI(); cancelPromo();
  state.mode = g.mode; state.level = g.level; state.autoFlip = g.autoFlip; state.tc = parseTc(g.time);
  state.human = g.color === 'w' ? WHITE : g.color === 'b' ? BLACK : (Math.random() < 0.5 ? WHITE : BLACK);
  state.startFen = fen; state.pos = new Position(fen); state.moves = []; state.result = null; state.legalCache = null;
  state.initialCounts = countPieces(new Position(START_FEN).board);
  if (fen !== START_FEN) state.initialCounts = countPieces(state.pos.board);
  state.clocks = state.tc ? [state.tc.base, state.tc.base] : [0, 0]; state.lowWarned = [false, false];
  state.viewPly = null; state.selected = -1; clearAnnotations(); state.started = true;
  state.orientation = state.mode === 'ai' ? state.human : (state.autoFlip ? state.pos.turn : WHITE);
  lastTick = performance.now();
  animToken++; syncPieces(state.pos.board);
  refreshHighlights(); afterOrientation(true); save();
  play('start');
  setEval({ cp: 0 }); requestEval();
  if (state.mode === 'ai' && state.pos.turn !== state.human) requestAIMove();
}

// =====================================================================
// Persistência
// =====================================================================
const KEY = 'xadrez3d.game.v1', PKEY = 'xadrez3d.prefs.v1';
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify({
      mode: state.mode, level: state.level, human: state.human, tc: state.tc, autoFlip: state.autoFlip, startFen: state.startFen,
      moves: state.moves.map(m => m.uci), clocks: state.clocks, result: state.result ? { result: state.result.result, reason: state.result.reason } : null,
      orientation: state.orientation, topView,
    }));
  } catch (_) { /* armazenamento indisponível */ }
}
function savePrefs() { try { localStorage.setItem(PKEY, JSON.stringify(prefs)); } catch (_) { /* ok */ } }
function load() {
  try {
    const p = JSON.parse(localStorage.getItem(PKEY) || 'null');
    if (p) { const ng = Object.assign({}, prefs.newGame, p.newGame); Object.assign(prefs, p); prefs.newGame = ng; }
  } catch (_) { /* ok */ }
  try {
    const g = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!g || !g.startFen) return false;
    Object.assign(state, { mode: g.mode, level: g.level, human: g.human, tc: g.tc, autoFlip: g.autoFlip, startFen: g.startFen, orientation: g.orientation || WHITE });
    state.initialCounts = countPieces(new Position(g.startFen === START_FEN ? START_FEN : g.startFen).board);
    rebuild(g.moves || []);
    state.clocks = g.clocks || [0, 0];
    state.result = g.result ? Object.assign({ over: true }, g.result) : null;
    topView = !!g.topView; state.started = true;
    return true;
  } catch (e) { console.warn('Falha ao restaurar partida', e); localStorage.removeItem(KEY); state.pos = new Position(); state.moves = []; return false; }
}

// =====================================================================
// Loop e inicialização
// =====================================================================
let lastClockRender = 0;
renderer.setAnimationLoop((now) => {
  runTweens(now);
  controls.update();
  if (state.tc) {
    tickClock();
    if (now - lastClockRender > 100) { renderClocks(); lastClockRender = now; }
  } else lastTick = now;
  renderer.render(scene, camera);
});

applyPrefs();
const restored = load();
resize();
if (!state.initialCounts) state.initialCounts = countPieces(state.pos.board);
syncPieces(state.pos.board);
updateLabelsOrientation();
$('evalbar').classList.toggle('flipped', state.orientation === BLACK);
placeCamera(false);
refreshHighlights();
updateUI();
if (restored) {
  if (state.result) { if (prefs.eval) setEvalResult(state.result); }
  else {
    requestEval();
    if (state.moves.length) toast('Partida anterior restaurada');
    if (state.mode === 'ai' && state.pos.turn !== state.human) requestAIMove();
  }
} else {
  setEval({ cp: 0 });
  openNewGame();
}
setTimeout(() => { const l = $('loader'); if (!l) return; l.classList.add('fade'); setTimeout(() => l.remove(), 450); }, 60);

// Exposto para depuração/testes
window.__xadrez = { state, commitMove, goToPly, camera, controls };
