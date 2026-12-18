import { Position, START_FEN, moveToUci } from './engine.js';
import { Searcher, formatScore } from './ai.js';
import { bookMove } from './book.js';

export const LEVELS = [
  null,
  { depth: 1, noise: 450, blunder: 0.35 },
  { depth: 1, noise: 260, blunder: 0.2 },
  { depth: 2, noise: 160, blunder: 0.1 },
  { depth: 2, noise: 90, blunder: 0.05 },
  { depth: 3, noise: 45, book: true },
  { depth: 4, noise: 20, book: true },
  { maxDepth: 5, time: 900, book: true },
  { maxDepth: 7, time: 1500, book: true },
  { maxDepth: 12, time: 3000, book: true },
  { maxDepth: 64, time: 6000, book: true },
];

const searcher = new Searcher();

function build(startFen, moves) {
  const pos = new Position(startFen || START_FEN);
  for (const u of moves) { const m = pos.moveFromUci(u); if (!m) break; pos.makeMove(m); }
  return pos;
}
function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

self.onmessage = (e) => {
  const d = e.data;
  try {
    const pos = build(d.startFen, d.moves || []);
    if (d.type === 'go') {
      const cfg = LEVELS[d.level] || LEVELS[5];
      const legal = pos.legalMoves();
      if (!legal.length) { self.postMessage({ type: 'bestmove', id: d.id, move: null }); return; }
      // livro de aberturas
      if (cfg.book && (!d.startFen || d.startFen === START_FEN)) {
        const bm = bookMove(d.moves || []);
        if (bm && pos.moveFromUci(bm)) { self.postMessage({ type: 'bestmove', id: d.id, move: bm, book: true }); return; }
      }
      if (cfg.blunder && Math.random() < cfg.blunder) {
        const m = legal[Math.floor(Math.random() * legal.length)];
        self.postMessage({ type: 'bestmove', id: d.id, move: moveToUci(m) }); return;
      }
      if (cfg.noise) {
        const scored = searcher.scoreRootMoves(pos, cfg.depth);
        let best = null, bs = -Infinity;
        for (const s of scored) { const v = s.score + gauss() * cfg.noise; if (v > bs) { bs = v; best = s; } }
        self.postMessage({ type: 'bestmove', id: d.id, move: moveToUci(best.move), eval: formatScore(best.score, pos.turn) });
        return;
      }
      let time = cfg.time;
      if (d.clockMs != null) time = Math.max(150, Math.min(time, d.clockMs / 25 + (d.incMs || 0) * 0.8));
      const r = searcher.search(pos, { timeMs: time, maxDepth: cfg.maxDepth });
      self.postMessage({ type: 'bestmove', id: d.id, move: moveToUci(r.move), eval: formatScore(r.score, pos.turn), depth: r.depth });
    } else if (d.type === 'analyze') {
      const legal = pos.legalMoves();
      if (!legal.length) { self.postMessage({ type: 'analysis', id: d.id, move: null, eval: null }); return; }
      const r = searcher.search(pos, { timeMs: d.timeMs || 700, maxDepth: 64 });
      self.postMessage({ type: 'analysis', id: d.id, move: moveToUci(r.move), eval: formatScore(r.score, pos.turn), depth: r.depth, pv: r.pv });
    }
  } catch (err) {
    self.postMessage({ type: 'error', id: d.id, message: String(err && err.message || err) });
  }
};
