// Busca: aprofundamento iterativo, alfa-beta (PVS), tabela de transposição,
// lance nulo, LMR, killers, histórico e quiescência.
import { Position, evaluate, moveKey, moveToUci, PIECE_VALUE, F_CAPTURE, F_PROMO, PAWN, KING } from './engine.js';

const MATE = 100000, INF = 1e9;
const TT_BITS = 20, TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1;
const ttCheck = new Uint32Array(TT_SIZE), ttDepth = new Int8Array(TT_SIZE).fill(-1);
const ttScore = new Int32Array(TT_SIZE), ttFlag = new Uint8Array(TT_SIZE), ttMove = new Int32Array(TT_SIZE);
const EXACT = 1, LOWER = 2, UPPER = 3;

export class Searcher {
  constructor() { this.history = new Int32Array(64 * 64); this.killers = []; }

  search(pos, { timeMs = 1000, maxDepth = 64, onInfo } = {}) {
    this.pos = pos; this.deadline = performance.now() + timeMs; this.stop = false; this.nodes = 0;
    this.killers = Array.from({ length: 128 }, () => [0, 0]);
    this.history.fill(0);
    const rootMoves = pos.legalMoves();
    if (!rootMoves.length) return null;
    let best = { move: rootMoves[0], score: 0, depth: 0 };
    if (rootMoves.length === 1) { best.score = evaluate(pos); return best; }
    for (let d = 1; d <= maxDepth; d++) {
      const score = this.negamax(d, -INF, INF, 0, true);
      if (this.stop && d > 1) break;
      const e = this.probe();
      const mv = e && rootMoves.find(m => moveKey(m) === e);
      if (mv) best = { move: mv, score, depth: d, pv: this.pv(d) };
      onInfo && onInfo(best);
      if (Math.abs(score) > MATE - 200) break;
      if (performance.now() > this.deadline - (timeMs * 0.45)) break; // não vai concluir a próxima iteração
    }
    return best;
  }

  // Avalia cada lance da raiz com janela completa (usado pelos níveis fracos)
  scoreRootMoves(pos, depth) {
    this.pos = pos; this.deadline = performance.now() + 4000; this.stop = false; this.nodes = 0;
    this.killers = Array.from({ length: 128 }, () => [0, 0]);
    const out = [];
    for (const m of pos.legalMoves()) {
      pos.makeMove(m);
      const s = depth <= 1 ? -this.quiesce(-INF, INF, 1) : -this.negamax(depth - 1, -INF, INF, 1, true);
      pos.unmakeMove();
      out.push({ move: m, score: s });
    }
    return out;
  }

  probe() { const i = this.pos.h1 & TT_MASK; return ttCheck[i] === this.pos.h0 && ttDepth[i] >= 0 ? ttMove[i] : 0; }

  pv(depth) {
    const line = [], p = this.pos; let n = 0;
    for (; n < depth; n++) {
      const k = this.probe(); if (!k) break;
      const m = p.legalMoves().find(x => moveKey(x) === k); if (!m) break;
      line.push(moveToUci(m)); p.makeMove(m);
    }
    for (let i = 0; i < n; i++) p.unmakeMove();
    return line;
  }

  order(moves, ttm, ply) {
    const k = this.killers[ply] || [0, 0];
    for (const m of moves) {
      const key = moveKey(m);
      if (key === ttm) m.s = 1e8;
      else if (m.flags & F_CAPTURE) m.s = 1e6 + PIECE_VALUE[Math.abs(m.captured)] * 10 - PIECE_VALUE[Math.abs(m.piece)] / 10;
      else if (m.flags & F_PROMO) m.s = 9e5 + m.promo;
      else if (key === k[0]) m.s = 8e5; else if (key === k[1]) m.s = 7e5;
      else m.s = this.history[m.from * 64 + m.to];
    }
    moves.sort((a, b) => b.s - a.s);
  }

  quiesce(alpha, beta, ply) {
    if ((++this.nodes & 2047) === 0 && performance.now() > this.deadline) this.stop = true;
    if (this.stop) return 0;
    const pos = this.pos;
    const stand = evaluate(pos);
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    const moves = pos.generate(true);
    this.order(moves, 0, Math.min(ply, 127));
    const us = pos.turn;
    for (const m of moves) {
      if (!(m.flags & F_PROMO) && stand + PIECE_VALUE[Math.abs(m.captured)] + 200 < alpha) continue; // delta pruning
      pos.makeMove(m);
      if (pos.inCheck(us)) { pos.unmakeMove(); continue; }
      const s = -this.quiesce(-beta, -alpha, ply + 1);
      pos.unmakeMove();
      if (this.stop) return 0;
      if (s >= beta) return s;
      if (s > alpha) alpha = s;
    }
    return alpha;
  }

  negamax(depth, alpha, beta, ply, allowNull) {
    const pos = this.pos;
    if ((++this.nodes & 2047) === 0 && performance.now() > this.deadline) this.stop = true;
    if (this.stop) return 0;
    if (ply > 0) {
      if (pos.halfmove >= 100) return 0;
      // repetição (uma vez já basta dentro da busca)
      const h = pos.hashHistory, k = h[h.length - 1];
      for (let i = h.length - 3, lim = Math.max(0, h.length - 1 - pos.halfmove); i >= lim; i -= 2) if (h[i] === k) return 0;
      // mate distance pruning
      alpha = Math.max(alpha, -MATE + ply); beta = Math.min(beta, MATE - ply - 1);
      if (alpha >= beta) return alpha;
    }
    const inCheck = pos.inCheck();
    if (inCheck) depth++;
    if (depth <= 0) return this.quiesce(alpha, beta, ply);

    const idx = pos.h1 & TT_MASK;
    let ttm = 0;
    if (ttCheck[idx] === pos.h0 && ttDepth[idx] >= 0) {
      ttm = ttMove[idx];
      if (ply > 0 && ttDepth[idx] >= depth) {
        let s = ttScore[idx];
        if (s > MATE - 500) s -= ply; else if (s < -MATE + 500) s += ply;
        const f = ttFlag[idx];
        if (f === EXACT || (f === LOWER && s >= beta) || (f === UPPER && s <= alpha)) return s;
      }
    }
    const isPV = beta - alpha > 1;

    // Lance nulo
    if (allowNull && !inCheck && !isPV && depth >= 3 && ply > 0 && this.hasPieces(pos.turn)) {
      pos.makeNull();
      const s = -this.negamax(depth - 3, -beta, -beta + 1, ply + 1, false);
      pos.unmakeNull();
      if (this.stop) return 0;
      if (s >= beta) return beta;
    }

    const moves = pos.generate();
    this.order(moves, ttm, Math.min(ply, 127));
    const us = pos.turn, alpha0 = alpha;
    let legal = 0, bestScore = -INF, bestKey = 0;
    for (const m of moves) {
      pos.makeMove(m);
      if (pos.inCheck(us)) { pos.unmakeMove(); continue; }
      legal++;
      const quiet = !(m.flags & (F_CAPTURE | F_PROMO));
      let s;
      if (legal === 1) s = -this.negamax(depth - 1, -beta, -alpha, ply + 1, true);
      else {
        let r = 0;
        if (depth >= 3 && legal > 3 && quiet && !inCheck && !pos.inCheck()) r = legal > 8 ? 2 : 1;
        s = -this.negamax(depth - 1 - r, -alpha - 1, -alpha, ply + 1, true);
        if (s > alpha && (r || isPV) && !this.stop) s = -this.negamax(depth - 1, -beta, -alpha, ply + 1, true);
      }
      pos.unmakeMove();
      if (this.stop) return 0;
      if (s > bestScore) { bestScore = s; bestKey = moveKey(m); }
      if (s > alpha) alpha = s;
      if (alpha >= beta) {
        if (quiet) {
          const k = this.killers[Math.min(ply, 127)];
          if (k[0] !== bestKey) { k[1] = k[0]; k[0] = bestKey; }
          this.history[m.from * 64 + m.to] += depth * depth;
        }
        break;
      }
    }
    if (!legal) return inCheck ? -MATE + ply : 0;

    let store = bestScore;
    if (store > MATE - 500) store += ply; else if (store < -MATE + 500) store -= ply;
    if (ttDepth[idx] <= depth || ttCheck[idx] !== pos.h0) {
      ttCheck[idx] = pos.h0; ttDepth[idx] = depth; ttScore[idx] = store; ttMove[idx] = bestKey;
      ttFlag[idx] = bestScore >= beta ? LOWER : bestScore <= alpha0 ? UPPER : EXACT;
    }
    return bestScore;
  }

  hasPieces(color) {
    const b = this.pos.board;
    for (let s = 0; s < 64; s++) { const p = b[s] * color; if (p > PAWN && p < KING) return true; }
    return false;
  }
}

export function formatScore(score, turn) {
  // score do ponto de vista do lado a jogar -> ponto de vista das brancas
  const s = score * turn;
  if (Math.abs(s) > MATE - 500) { const n = Math.ceil((MATE - Math.abs(s)) / 2); return { mate: s > 0 ? n : -n, cp: s > 0 ? 10000 : -10000 }; }
  return { cp: s };
}
export { MATE };
