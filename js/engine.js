// Engine de xadrez: regras completas, geração de lances legais, SAN/FEN/PGN e avaliação.
export const WHITE = 1, BLACK = -1;
export const PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const F_CAPTURE = 1, F_EP = 2, F_CASTLE_K = 4, F_CASTLE_Q = 8, F_DOUBLE = 16, F_PROMO = 32;

const FILES = 'abcdefgh';
const PIECE_CHARS = ' pnbrqk';
export const PIECE_VALUE = [0, 100, 320, 330, 500, 900, 20000];

export function sqName(s) { return FILES[s & 7] + ((s >> 3) + 1); }
export function sqFromName(n) { return (n.charCodeAt(1) - 49) * 8 + (n.charCodeAt(0) - 97); }
export function fileOf(s) { return s & 7; }
export function rankOf(s) { return s >> 3; }

// Mailbox 10x12 para detectar saída do tabuleiro
const MAILBOX = new Int8Array(120).fill(-1);
const MAILBOX64 = new Int8Array(64);
for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
  MAILBOX[21 + r * 10 + f] = r * 8 + f;
  MAILBOX64[r * 8 + f] = 21 + r * 10 + f;
}
const N_OFF = [-21, -19, -12, -8, 8, 12, 19, 21];
const B_OFF = [-11, -9, 9, 11];
const R_OFF = [-10, -1, 1, 10];
const K_OFF = [-11, -10, -9, -1, 1, 9, 10, 11];

// Direitos de roque: 1=K branco, 2=Q branco, 4=k preto, 8=q preto
const CASTLE_MASK = new Uint8Array(64).fill(15);
CASTLE_MASK[0] = 15 & ~2; CASTLE_MASK[7] = 15 & ~1; CASTLE_MASK[4] = 15 & ~3;
CASTLE_MASK[56] = 15 & ~8; CASTLE_MASK[63] = 15 & ~4; CASTLE_MASK[60] = 15 & ~12;

// Zobrist (duas palavras de 32 bits)
let seed = 0x9e3779b9;
function rnd32() { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed >>> 0; }
const Z_PIECE = [];
for (let i = 0; i < 12; i++) { Z_PIECE.push([new Uint32Array(64), new Uint32Array(64)]); for (let s = 0; s < 64; s++) { Z_PIECE[i][0][s] = rnd32(); Z_PIECE[i][1][s] = rnd32(); } }
const Z_SIDE = [rnd32(), rnd32()];
const Z_CASTLE = [new Uint32Array(16), new Uint32Array(16)];
for (let i = 0; i < 16; i++) { Z_CASTLE[0][i] = rnd32(); Z_CASTLE[1][i] = rnd32(); }
const Z_EP = [new Uint32Array(8), new Uint32Array(8)];
for (let i = 0; i < 8; i++) { Z_EP[0][i] = rnd32(); Z_EP[1][i] = rnd32(); }
function pIdx(p) { return p > 0 ? p - 1 : 5 - p; }

export function moveKey(m) { return m.from | (m.to << 6) | ((m.promo || 0) << 12); }
export function moveToUci(m) { return sqName(m.from) + sqName(m.to) + (m.promo ? PIECE_CHARS[m.promo] : ''); }

export class Position {
  constructor(fen = START_FEN) { this.load(fen); }

  load(fen) {
    const parts = fen.trim().split(/\s+/);
    if (parts.length < 4) throw new Error('FEN inválida');
    const board = new Int8Array(64);
    const rows = parts[0].split('/');
    if (rows.length !== 8) throw new Error('FEN inválida: precisa de 8 fileiras');
    let wk = 0, bk = 0;
    for (let i = 0; i < 8; i++) {
      const r = 7 - i; let f = 0;
      for (const ch of rows[i]) {
        if (/[1-8]/.test(ch)) { f += +ch; continue; }
        const t = PIECE_CHARS.indexOf(ch.toLowerCase());
        if (t <= 0 || f > 7) throw new Error('FEN inválida: peça "' + ch + '"');
        const p = ch === ch.toUpperCase() ? t : -t;
        board[r * 8 + f] = p;
        if (p === KING) wk++; if (p === -KING) bk++;
        f++;
      }
      if (f !== 8) throw new Error('FEN inválida: fileira ' + (i + 1));
    }
    if (wk !== 1 || bk !== 1) throw new Error('FEN inválida: cada lado precisa de exatamente um rei');
    this.board = board;
    if (parts[1] !== 'w' && parts[1] !== 'b') throw new Error('FEN inválida: lado a jogar');
    this.turn = parts[1] === 'w' ? WHITE : BLACK;
    let c = 0;
    if (parts[2] !== '-') for (const ch of parts[2]) c |= ({ K: 1, Q: 2, k: 4, q: 8 })[ch] || 0;
    // valida direitos de roque com as peças presentes
    if (board[4] !== KING) c &= ~3; if (board[7] !== ROOK) c &= ~1; if (board[0] !== ROOK) c &= ~2;
    if (board[60] !== -KING) c &= ~12; if (board[63] !== -ROOK) c &= ~4; if (board[56] !== -ROOK) c &= ~8;
    this.castling = c;
    this.ep = parts[3] === '-' ? -1 : sqFromName(parts[3]);
    this.halfmove = parseInt(parts[4] || '0', 10) || 0;
    this.fullmove = parseInt(parts[5] || '1', 10) || 1;
    this.kings = [0, 0];
    for (let s = 0; s < 64; s++) { if (board[s] === KING) this.kings[0] = s; if (board[s] === -KING) this.kings[1] = s; }
    this.stack = [];
    this.computeHash();
    this.hashHistory = [this.hashKey()];
    if (this.inCheck(-this.turn)) throw new Error('FEN inválida: o lado que não joga está em xeque');
  }

  kingSq(color) { return this.kings[color === WHITE ? 0 : 1]; }

  epHashable() {
    if (this.ep < 0) return false;
    const f = this.ep & 7, r = this.turn === WHITE ? 4 : 3, pawn = PAWN * this.turn;
    return (f > 0 && this.board[r * 8 + f - 1] === pawn) || (f < 7 && this.board[r * 8 + f + 1] === pawn);
  }

  computeHash() {
    let h0 = 0, h1 = 0;
    for (let s = 0; s < 64; s++) { const p = this.board[s]; if (p) { const i = pIdx(p); h0 ^= Z_PIECE[i][0][s]; h1 ^= Z_PIECE[i][1][s]; } }
    if (this.turn === BLACK) { h0 ^= Z_SIDE[0]; h1 ^= Z_SIDE[1]; }
    h0 ^= Z_CASTLE[0][this.castling]; h1 ^= Z_CASTLE[1][this.castling];
    if (this.epHashable()) { h0 ^= Z_EP[0][this.ep & 7]; h1 ^= Z_EP[1][this.ep & 7]; }
    this.h0 = h0 >>> 0; this.h1 = h1 >>> 0;
  }
  hashKey() { return this.h0 * 4294967296 + this.h1; }

  fen() {
    let s = '';
    for (let r = 7; r >= 0; r--) {
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const p = this.board[r * 8 + f];
        if (!p) { empty++; continue; }
        if (empty) { s += empty; empty = 0; }
        const ch = PIECE_CHARS[Math.abs(p)];
        s += p > 0 ? ch.toUpperCase() : ch;
      }
      if (empty) s += empty;
      if (r) s += '/';
    }
    let c = '';
    if (this.castling & 1) c += 'K'; if (this.castling & 2) c += 'Q';
    if (this.castling & 4) c += 'k'; if (this.castling & 8) c += 'q';
    return `${s} ${this.turn === WHITE ? 'w' : 'b'} ${c || '-'} ${this.ep >= 0 ? sqName(this.ep) : '-'} ${this.halfmove} ${this.fullmove}`;
  }

  attacked(sq, by) {
    const b = this.board, s120 = MAILBOX64[sq];
    // peões
    const pc = PAWN * by;
    const p1 = MAILBOX[s120 - by * 9], p2 = MAILBOX[s120 - by * 11];
    if ((p1 >= 0 && b[p1] === pc) || (p2 >= 0 && b[p2] === pc)) return true;
    const kn = KNIGHT * by;
    for (const o of N_OFF) { const t = MAILBOX[s120 + o]; if (t >= 0 && b[t] === kn) return true; }
    const kg = KING * by;
    for (const o of K_OFF) { const t = MAILBOX[s120 + o]; if (t >= 0 && b[t] === kg) return true; }
    const bi = BISHOP * by, rk = ROOK * by, qn = QUEEN * by;
    for (const o of B_OFF) {
      let t120 = s120 + o;
      for (;;) { const t = MAILBOX[t120]; if (t < 0) break; const p = b[t]; if (p) { if (p === bi || p === qn) return true; break; } t120 += o; }
    }
    for (const o of R_OFF) {
      let t120 = s120 + o;
      for (;;) { const t = MAILBOX[t120]; if (t < 0) break; const p = b[t]; if (p) { if (p === rk || p === qn) return true; break; } t120 += o; }
    }
    return false;
  }

  inCheck(color = this.turn) { return this.attacked(this.kingSq(color), -color); }

  generate(capturesOnly = false) {
    const moves = [], b = this.board, us = this.turn;
    const add = (from, to, piece, flags, promo = 0) => moves.push({ from, to, piece, captured: flags & F_EP ? -PAWN * us : b[to], promo, flags });
    for (let s = 0; s < 64; s++) {
      const p = b[s];
      if (!p || (p > 0) !== (us > 0)) continue;
      const t = p * us, s120 = MAILBOX64[s];
      if (t === PAWN) {
        const r = s >> 3, lastRank = us === WHITE ? 6 : 1, startRank = us === WHITE ? 1 : 6;
        const one = MAILBOX[s120 + 10 * us];
        if (one >= 0 && !b[one] && (!capturesOnly || r === lastRank)) {
          if (r === lastRank) { for (const pr of [QUEEN, ROOK, BISHOP, KNIGHT]) add(s, one, p, F_PROMO, pr); }
          else {
            add(s, one, p, 0);
            if (r === startRank) { const two = MAILBOX[s120 + 20 * us]; if (!b[two]) add(s, two, p, F_DOUBLE); }
          }
        }
        for (const o of [9, 11]) {
          const to = MAILBOX[s120 + o * us];
          if (to < 0) continue;
          if (b[to] && (b[to] > 0) !== (us > 0)) {
            if (r === lastRank) { for (const pr of [QUEEN, ROOK, BISHOP, KNIGHT]) add(s, to, p, F_CAPTURE | F_PROMO, pr); }
            else add(s, to, p, F_CAPTURE);
          } else if (to === this.ep) add(s, to, p, F_CAPTURE | F_EP);
        }
        continue;
      }
      if (t === KNIGHT || t === KING) {
        for (const o of (t === KNIGHT ? N_OFF : K_OFF)) {
          const to = MAILBOX[s120 + o];
          if (to < 0) continue;
          const q = b[to];
          if (!q) { if (!capturesOnly) add(s, to, p, 0); }
          else if ((q > 0) !== (us > 0)) add(s, to, p, F_CAPTURE);
        }
        if (t === KING && !capturesOnly) this.genCastles(s, p, add);
        continue;
      }
      const dirs = t === BISHOP ? B_OFF : t === ROOK ? R_OFF : K_OFF;
      for (const o of dirs) {
        let t120 = s120 + o;
        for (;;) {
          const to = MAILBOX[t120];
          if (to < 0) break;
          const q = b[to];
          if (!q) { if (!capturesOnly) add(s, to, p, 0); }
          else { if ((q > 0) !== (us > 0)) add(s, to, p, F_CAPTURE); break; }
          t120 += o;
        }
      }
    }
    return moves;
  }

  genCastles(s, p, add) {
    const us = this.turn, b = this.board, them = -us;
    if (us === WHITE && s === 4) {
      if ((this.castling & 1) && !b[5] && !b[6] && b[7] === ROOK && !this.attacked(4, them) && !this.attacked(5, them) && !this.attacked(6, them)) add(4, 6, p, F_CASTLE_K);
      if ((this.castling & 2) && !b[3] && !b[2] && !b[1] && b[0] === ROOK && !this.attacked(4, them) && !this.attacked(3, them) && !this.attacked(2, them)) add(4, 2, p, F_CASTLE_Q);
    } else if (us === BLACK && s === 60) {
      if ((this.castling & 4) && !b[61] && !b[62] && b[63] === -ROOK && !this.attacked(60, them) && !this.attacked(61, them) && !this.attacked(62, them)) add(60, 62, p, F_CASTLE_K);
      if ((this.castling & 8) && !b[59] && !b[58] && !b[57] && b[56] === -ROOK && !this.attacked(60, them) && !this.attacked(59, them) && !this.attacked(58, them)) add(60, 58, p, F_CASTLE_Q);
    }
  }

  xorPiece(p, s) { const i = pIdx(p); this.h0 = (this.h0 ^ Z_PIECE[i][0][s]) >>> 0; this.h1 = (this.h1 ^ Z_PIECE[i][1][s]) >>> 0; }

  makeMove(m) {
    const b = this.board, us = this.turn;
    this.stack.push({ m, castling: this.castling, ep: this.ep, halfmove: this.halfmove, h0: this.h0, h1: this.h1, k0: this.kings[0], k1: this.kings[1] });
    // remove ep/castling do hash
    if (this.epHashable()) { this.h0 = (this.h0 ^ Z_EP[0][this.ep & 7]) >>> 0; this.h1 = (this.h1 ^ Z_EP[1][this.ep & 7]) >>> 0; }
    this.h0 = (this.h0 ^ Z_CASTLE[0][this.castling]) >>> 0; this.h1 = (this.h1 ^ Z_CASTLE[1][this.castling]) >>> 0;

    const piece = b[m.from];
    if (m.flags & F_EP) { const cs = m.to - 8 * us; this.xorPiece(b[cs], cs); b[cs] = 0; }
    else if (b[m.to]) this.xorPiece(b[m.to], m.to);
    this.xorPiece(piece, m.from);
    b[m.from] = 0;
    const placed = m.promo ? m.promo * us : piece;
    b[m.to] = placed;
    this.xorPiece(placed, m.to);
    if (m.flags & (F_CASTLE_K | F_CASTLE_Q)) {
      const rf = m.flags & F_CASTLE_K ? m.to + 1 : m.to - 2, rt = m.flags & F_CASTLE_K ? m.to - 1 : m.to + 1;
      const rook = b[rf];
      this.xorPiece(rook, rf); b[rf] = 0; b[rt] = rook; this.xorPiece(rook, rt);
    }
    if (piece * us === KING) this.kings[us === WHITE ? 0 : 1] = m.to;
    this.castling &= CASTLE_MASK[m.from] & CASTLE_MASK[m.to];
    this.ep = (m.flags & F_DOUBLE) ? m.from + 8 * us : -1;
    this.halfmove = (piece * us === PAWN || (m.flags & F_CAPTURE)) ? 0 : this.halfmove + 1;
    if (us === BLACK) this.fullmove++;
    this.turn = -us;
    this.h0 = (this.h0 ^ Z_SIDE[0]) >>> 0; this.h1 = (this.h1 ^ Z_SIDE[1]) >>> 0;
    this.h0 = (this.h0 ^ Z_CASTLE[0][this.castling]) >>> 0; this.h1 = (this.h1 ^ Z_CASTLE[1][this.castling]) >>> 0;
    if (this.epHashable()) { this.h0 = (this.h0 ^ Z_EP[0][this.ep & 7]) >>> 0; this.h1 = (this.h1 ^ Z_EP[1][this.ep & 7]) >>> 0; }
    this.hashHistory.push(this.hashKey());
  }

  unmakeMove() {
    const u = this.stack.pop(), m = u.m, b = this.board;
    this.turn = -this.turn;
    const us = this.turn;
    const piece = m.promo ? PAWN * us : b[m.to];
    b[m.from] = piece;
    if (m.flags & F_EP) { b[m.to] = 0; b[m.to - 8 * us] = -PAWN * us; }
    else b[m.to] = m.captured;
    if (m.flags & (F_CASTLE_K | F_CASTLE_Q)) {
      const rf = m.flags & F_CASTLE_K ? m.to + 1 : m.to - 2, rt = m.flags & F_CASTLE_K ? m.to - 1 : m.to + 1;
      b[rf] = b[rt]; b[rt] = 0;
    }
    if (us === BLACK) this.fullmove--;
    this.castling = u.castling; this.ep = u.ep; this.halfmove = u.halfmove;
    this.h0 = u.h0; this.h1 = u.h1; this.kings[0] = u.k0; this.kings[1] = u.k1;
    this.hashHistory.pop();
    return m;
  }

  makeNull() {
    this.stack.push({ m: null, castling: this.castling, ep: this.ep, halfmove: this.halfmove, h0: this.h0, h1: this.h1, k0: this.kings[0], k1: this.kings[1] });
    if (this.epHashable()) { this.h0 = (this.h0 ^ Z_EP[0][this.ep & 7]) >>> 0; this.h1 = (this.h1 ^ Z_EP[1][this.ep & 7]) >>> 0; }
    this.ep = -1; this.turn = -this.turn; this.halfmove++;
    this.h0 = (this.h0 ^ Z_SIDE[0]) >>> 0; this.h1 = (this.h1 ^ Z_SIDE[1]) >>> 0;
    this.hashHistory.push(this.hashKey());
  }
  unmakeNull() {
    const u = this.stack.pop();
    this.turn = -this.turn; this.ep = u.ep; this.halfmove = u.halfmove; this.h0 = u.h0; this.h1 = u.h1;
    this.hashHistory.pop();
  }

  legalMoves() {
    const out = [], us = this.turn;
    for (const m of this.generate()) {
      this.makeMove(m);
      if (!this.inCheck(us)) out.push(m);
      this.unmakeMove();
    }
    return out;
  }

  moveFromUci(uci) {
    const from = sqFromName(uci.slice(0, 2)), to = sqFromName(uci.slice(2, 4));
    const promo = uci.length > 4 ? PIECE_CHARS.indexOf(uci[4].toLowerCase()) : 0;
    return this.legalMoves().find(m => m.from === from && m.to === to && (m.promo || 0) === promo) || null;
  }

  repetitionCount() {
    const k = this.hashKey(), h = this.hashHistory;
    let n = 0;
    for (let i = h.length - 1, lim = Math.max(0, h.length - 1 - this.halfmove); i >= lim; i -= 2) if (h[i] === k) n++;
    return n;
  }

  insufficientMaterial() {
    const minors = []; // [tipo, corDaCasa]
    for (let s = 0; s < 64; s++) {
      const p = Math.abs(this.board[s]);
      if (!p || p === KING) continue;
      if (p === PAWN || p === ROOK || p === QUEEN) return false;
      minors.push([p, ((s >> 3) + (s & 7)) & 1]);
    }
    if (minors.length <= 1) return true;
    if (minors.every(x => x[0] === BISHOP)) return minors.every(x => x[1] === minors[0][1]);
    return false;
  }

  // Material suficiente para um lado dar mate (usado em queda de bandeira)
  canMate(color) {
    let n = 0, b = 0, minor = 0;
    for (let s = 0; s < 64; s++) {
      const p = this.board[s] * color;
      if (p <= 0 || p === KING) continue;
      if (p === PAWN || p === ROOK || p === QUEEN) return true;
      if (p === KNIGHT) n++; else b++;
      minor++;
    }
    return minor >= 2;
  }

  status() {
    const legal = this.legalMoves();
    if (legal.length === 0) {
      if (this.inCheck()) return { over: true, result: this.turn === WHITE ? '0-1' : '1-0', reason: 'checkmate', winner: -this.turn };
      return { over: true, result: '1/2-1/2', reason: 'stalemate' };
    }
    if (this.insufficientMaterial()) return { over: true, result: '1/2-1/2', reason: 'insufficient' };
    if (this.halfmove >= 100) return { over: true, result: '1/2-1/2', reason: 'fifty' };
    if (this.repetitionCount() >= 3) return { over: true, result: '1/2-1/2', reason: 'repetition' };
    return { over: false, legal };
  }

  san(m, legal = this.legalMoves()) {
    let s;
    if (m.flags & F_CASTLE_K) s = 'O-O';
    else if (m.flags & F_CASTLE_Q) s = 'O-O-O';
    else {
      const t = Math.abs(m.piece);
      if (t === PAWN) {
        s = (m.flags & F_CAPTURE) ? FILES[m.from & 7] + 'x' : '';
        s += sqName(m.to);
        if (m.promo) s += '=' + PIECE_CHARS[m.promo].toUpperCase();
      } else {
        s = PIECE_CHARS[t].toUpperCase();
        const amb = legal.filter(o => o !== m && o.to === m.to && o.piece === m.piece && o.from !== m.from);
        if (amb.length) {
          const sameFile = amb.some(o => (o.from & 7) === (m.from & 7));
          const sameRank = amb.some(o => (o.from >> 3) === (m.from >> 3));
          if (!sameFile) s += FILES[m.from & 7];
          else if (!sameRank) s += (m.from >> 3) + 1;
          else s += sqName(m.from);
        }
        if (m.flags & F_CAPTURE) s += 'x';
        s += sqName(m.to);
      }
    }
    this.makeMove(m);
    if (this.inCheck()) s += this.legalMoves().length ? '+' : '#';
    this.unmakeMove();
    return s;
  }
}

// ---------------- Avaliação ----------------
// Tabelas (visual: fileira 8 primeiro), perspectiva das brancas
const PST_MG = {
  1: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,22,22,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-22,-22,10,10,5, 0,0,0,0,0,0,0,0],
  2: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,12,15,15,12,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-35,-30,-30,-30,-30,-35,-50],
  3: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-12,-10,-10,-12,-10,-20],
  4: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,3,0,0],
  5: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
  6: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
};
const KING_EG = [-50,-40,-30,-20,-20,-30,-40,-50, -30,-20,-10,0,0,-10,-20,-30, -30,-10,20,30,30,20,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,20,30,30,20,-10,-30, -30,-30,0,0,0,0,-30,-30, -50,-30,-30,-30,-30,-30,-30,-50];
const PAWN_EG = [0,0,0,0,0,0,0,0, 80,80,80,80,80,80,80,80, 50,50,50,50,50,50,50,50, 30,30,30,30,30,30,30,30, 15,15,15,15,15,15,15,15, 5,5,5,5,5,5,5,5, 0,0,0,0,0,0,0,0, 0,0,0,0,0,0,0,0];
const PASSED = [0, 5, 10, 20, 35, 60, 100, 0];
const PHASE_W = [0, 0, 1, 1, 2, 4, 0];

// Avaliação estática, em centipeões, do ponto de vista do lado a jogar
export function evaluate(pos) {
  const b = pos.board;
  let mg = 0, eg = 0, phase = 0;
  const pawnFiles = [new Int8Array(8), new Int8Array(8)];
  const pawnMinRank = [new Int8Array(8).fill(8), new Int8Array(8).fill(8)]; // pretos: menor fileira; brancos: guardamos maior
  const pawnMaxRank = [new Int8Array(8).fill(-1), new Int8Array(8).fill(-1)];
  let wb = 0, bb = 0;
  for (let s = 0; s < 64; s++) {
    const p = b[s]; if (!p) continue;
    const t = Math.abs(p), col = p > 0 ? 0 : 1, r = s >> 3, f = s & 7;
    phase += PHASE_W[t];
    if (t === PAWN) { pawnFiles[col][f]++; if (r < pawnMinRank[col][f]) pawnMinRank[col][f] = r; if (r > pawnMaxRank[col][f]) pawnMaxRank[col][f] = r; }
    if (t === BISHOP) { if (col === 0) wb++; else bb++; }
  }
  for (let s = 0; s < 64; s++) {
    const p = b[s]; if (!p) continue;
    const t = Math.abs(p), white = p > 0, r = s >> 3, f = s & 7;
    const idx = white ? (7 - r) * 8 + f : r * 8 + f;
    const sign = white ? 1 : -1;
    const v = PIECE_VALUE[t];
    let m = t === KING ? 0 : v, e = t === KING ? 0 : v;
    m += PST_MG[t][idx];
    if (t === KING) e += KING_EG[idx];
    else if (t === PAWN) {
      e += PST_MG[1][idx] * 0.3 + PAWN_EG[idx];
      const col = white ? 0 : 1, opp = 1 - col;
      // peão passado
      let passed = true;
      for (let df = -1; df <= 1 && passed; df++) {
        const ff = f + df; if (ff < 0 || ff > 7) continue;
        if (white) { if (pawnMaxRank[opp][ff] > r) passed = false; }
        else { if (pawnFiles[opp][ff] && pawnMinRank[opp][ff] < r) passed = false; }
      }
      if (passed) { const adv = white ? r : 7 - r; m += PASSED[adv] * 0.5; e += PASSED[adv] * 1.3; }
      // isolado
      if ((f === 0 || !pawnFiles[col][f - 1]) && (f === 7 || !pawnFiles[col][f + 1])) { m -= 12; e -= 15; }
    } else if (t === ROOK) {
      const col = white ? 0 : 1;
      if (!pawnFiles[col][f]) { const open = !pawnFiles[1 - col][f]; m += open ? 20 : 10; e += open ? 10 : 5; }
      e += PST_MG[4][idx] * 0.5;
    } else e += PST_MG[t][idx];
    mg += sign * m; eg += sign * e;
  }
  // peões dobrados
  for (let f = 0; f < 8; f++) {
    if (pawnFiles[0][f] > 1) { mg -= 10 * (pawnFiles[0][f] - 1); eg -= 20 * (pawnFiles[0][f] - 1); }
    if (pawnFiles[1][f] > 1) { mg += 10 * (pawnFiles[1][f] - 1); eg += 20 * (pawnFiles[1][f] - 1); }
  }
  if (wb >= 2) { mg += 30; eg += 45; }
  if (bb >= 2) { mg -= 30; eg -= 45; }
  if (phase > 24) phase = 24;
  let score = (mg * phase + eg * (24 - phase)) / 24;
  // Final: empurra rei inimigo para a borda quando há vantagem grande
  if (phase <= 6 && Math.abs(score) > 300) {
    const winner = score > 0 ? WHITE : BLACK;
    const lk = pos.kingSq(-winner), wk = pos.kingSq(winner);
    const cd = Math.max(3 - (lk & 7), (lk & 7) - 4) + Math.max(3 - (lk >> 3), (lk >> 3) - 4);
    const kd = Math.abs((lk & 7) - (wk & 7)) + Math.abs((lk >> 3) - (wk >> 3));
    score += winner * (cd * 10 + (14 - kd) * 4);
  }
  score += 10 * pos.turn; // tempo
  return Math.round(score * pos.turn);
}

export function pieceChar(p) { const c = PIECE_CHARS[Math.abs(p)]; return p > 0 ? c.toUpperCase() : c; }
