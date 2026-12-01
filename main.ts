// A deterministic two-phase (Kociemba) Rubik's Cube solver, in one file.
//
// It reads every scrambled cube under the input directory (one `cube.txt`
// per instance, a 54-letter facelet string in Kociemba's order: faces U, R,
// F, D, L, B) and writes a move string for each under the output directory
// (`/output/<id>/solution.txt`), one run for the whole set.
//
// How it solves. A cube is kept as corner and edge cubies (position +
// orientation). The solver works in Kociemba's two coordinates phases:
//
//   Phase 1 reaches the subgroup G1, where every corner and edge is
//   oriented and the four middle-slice edges sit in the middle slice.
//   It searches by iterative deepening over the phase-1 depth, guided by
//   two pruning tables (slice x twist, slice x flip).
//   Phase 2 finishes the cube inside G1, using only the ten moves that
//   stay in G1 (U, U2, U', R2, F2, D, D2, D', L2, B2), guided by two
//   more pruning tables (slice order x corner-permutation x parity,
//   slice order x edge-permutation x parity).
//
// All tables are built at run time from the move definitions below, by
// breadth-first search from the solved state. Nothing is read from the
// clock, the environment, or any file outside the input directory, and
// the search is cut off by a fixed number of search nodes, never by
// time, so two runs write byte-identical outputs.
//
// To beat the house baseline (the first solution of at most 22 moves)
// the solver first secures one valid solution of at most 22 moves, then
// keeps searching, within a fixed node budget, for a strictly shorter
// one. Shorter solutions score much better: a solution earns
// 200 + 800 * min(1, par / moves)^2 points, par being the scramble
// length less two.
//
// Run it as: node main.ts   (Node 22; plain JavaScript, no dependencies)
// The input and output directories default to /input and /output; the
// MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR variables override them, as in
// the kit's starter.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ------------------------------------------------------------------ moves
//
// Faces are numbered U=0, R=1, F=2, D=3, L=4, B=5. A move is a face times
// three plus a power: 0 a clockwise quarter turn, 1 a half turn, 2 a
// counter-clockwise quarter turn, each counting as one move in the
// half-turn metric. The six quarter turns below are the cube's geometry:
// for each face, cp[to] names the corner position whose cubie moves into
// position `to`, co[to] the twist that cubie picks up there (and likewise
// ep / eo for the edges). A clockwise turn is taken as seen looking
// straight at that face.

const FACES = 'URFDLB';
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// Corner permutation of one clockwise quarter turn of each face.
const CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U: URF -> UFL -> ULB -> UBR -> URF
  [4, 1, 2, 0, 7, 5, 6, 3], // R: URF -> UBR -> DRB -> DFR -> URF
  [1, 5, 2, 3, 0, 4, 6, 7], // F: URF -> DFR -> DLF -> UFL -> URF
  [0, 1, 2, 3, 5, 6, 7, 4], // D: DFR -> DRB -> DBL -> DLF -> DFR
  [0, 2, 6, 3, 4, 1, 5, 7], // L: UFL -> DLF -> DBL -> ULB -> UFL
  [0, 1, 3, 7, 4, 5, 2, 6], // B: UBR -> ULB -> DBL -> DRB -> UBR
];
// Corner orientation change of one clockwise quarter turn of each face.
const CO = [
  [0, 0, 0, 0, 0, 0, 0, 0], // U, D: no corner twists
  [2, 0, 0, 1, 1, 0, 0, 2], // R
  [1, 2, 0, 0, 2, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 1, 2, 0, 0, 2, 1, 0], // L
  [0, 0, 1, 2, 0, 0, 2, 1], // B
];
// Edge permutation of one clockwise quarter turn of each face.
const EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U: UR -> UF -> UL -> UB -> UR
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R: UR -> BR -> DR -> FR -> UR
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F: UF -> FR -> DF -> FL -> UF
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D: DF -> DR -> DB -> DL -> DF
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L: UL -> FL -> DL -> BL -> UL
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B: UB -> BL -> DB -> BR -> UB
];
// Edge orientation change of one clockwise quarter turn of each face:
// only F and B flip edges (UF, DF, FR, FL and UB, DB, BL, BR).
const EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// The ten moves that stay inside G1 (phase 2's move set).
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

// The moves allowed after a move on face `last` (6 means "no move yet"):
// never the same face twice running, and of a pair of opposite faces
// only one order is allowed (U before D, R before L, F before B), which
// drops move strings that say the same thing twice.
function allowedAfter(last, pool) {
  const out = [];
  for (const m of pool) {
    const f = (m / 3) | 0;
    if (last !== 6 && (f === last || f === last - 3)) continue;
    out.push(m);
  }
  return out;
}
const ALL18 = Array.from({ length: 18 }, (_, m) => m);
const NEXT1 = Array.from({ length: 7 }, (_, last) => allowedAfter(last, ALL18));
const NEXT2 = Array.from({ length: 7 }, (_, last) => allowedAfter(last, MOVES2));

// ------------------------------------------------------------------ cubies
//
// Corner positions: URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB.
// Edge positions:   UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR.
// A corner's three facelets are listed with its U/D facelet first; an
// edge's two facelets with its U/D or F/B facelet first. Facelet numbers
// count 0..53 over the faces U, R, F, D, L, B, nine each, row by row as
// the face is seen from outside (on the B face, seen from behind, the
// back-right edge is the middle facelet of the left column).

const CORNER_FACELETS = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const CORNER_COLORS = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_FACELETS = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const EDGE_COLORS = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** The cubies a 54-letter facelet string names, or null when it names none. */
function parseCubelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  const seenC = new Set();
  const seenE = new Set();
  for (let i = 0; i < 8; i++) {
    const fl = CORNER_FACELETS[i];
    let ori = -1;
    for (let k = 0; k < 3; k++) {
      const ch = s[fl[k]];
      if (ch === 'U' || ch === 'D') { ori = k; break; }
    }
    if (ori < 0) return null;
    const key = s[fl[ori]] + s[fl[(ori + 1) % 3]] + s[fl[(ori + 2) % 3]];
    const j = CORNER_COLORS.indexOf(key);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j;
    co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const fl = EDGE_FACELETS[i];
    const a = s[fl[0]];
    const b = s[fl[1]];
    let j = EDGE_COLORS.indexOf(a + b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLORS.indexOf(b + a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j;
    eo[i] = o;
  }
  return { cp, co, ep, eo };
}

/** The parity of a corner permutation: inversions counted mod 2. */
function cornerParity(cp) {
  let s = 0;
  for (let i = 7; i >= 1; i--) {
    for (let j = i - 1; j >= 0; j--) if (cp[j] > cp[i]) s++;
  }
  return s % 2;
}

// ------------------------------------------------------------------ combinatorics

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function cnk(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

/**
 * One permutation coordinate: the number of a chosen set of `pieces`
 * among `nPos` positions. The index is (combination rank) * k! +
 * (Lehmer rank of the pieces' order), where the combination rank is the
 * combinadic sum over the pieces' positions. `get` reads the index off a
 * cubie array, `set` writes a cubie array holding that index (other
 * entries -1).
 */
function permCoord(pieces, nPos) {
  const k = pieces.length;
  const factK = FACT[k];
  const member = new Set(pieces);
  return {
    size: cnk(nPos, k) * factK,
    get(arr) {
      let a = 0;
      let x = 0;
      const seq = [];
      for (let j = 0; j < nPos; j++) {
        if (member.has(arr[j])) {
          a += cnk(j, x + 1);
          seq.push(arr[j]);
          x++;
        }
      }
      let b = 0;
      const rem = pieces.slice();
      for (let i = 0; i < k; i++) {
        const d = rem.indexOf(seq[i]);
        b += d * FACT[k - 1 - i];
        rem.splice(d, 1);
      }
      return a * factK + b;
    },
    set(arr, v) {
      const b0 = v % factK;
      let a = (v / factK) | 0;
      const pos = new Array(k);
      for (let i = k; i >= 1; i--) {
        let p = i - 1;
        while (cnk(p + 1, i) <= a) p++;
        pos[i - 1] = p;
        a -= cnk(p, i);
      }
      let b = b0;
      const rem = pieces.slice();
      const seq = new Array(k);
      for (let i = 0; i < k; i++) {
        const f = FACT[k - 1 - i];
        const d = (b / f) | 0;
        seq[i] = rem[d];
        rem.splice(d, 1);
        b %= f;
      }
      for (let j = 0; j < nPos; j++) arr[j] = -1;
      for (let i = 0; i < k; i++) arr[pos[i]] = seq[i];
      return arr;
    },
  };
}

// Corner twist: base-3 digits of co[0..6]; co[7] follows from the sum.
function twistGet(co) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + co[i];
  return v;
}
function twistSet(co, v) {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = v % 3;
    parity += co[i];
    v = (v / 3) | 0;
  }
  co[7] = (3 - (parity % 3)) % 3;
  return co;
}
// Edge flip: base-2 digits of eo[0..10]; eo[11] follows from the sum.
function flipGet(eo) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + eo[i];
  return v;
}
function flipSet(eo, v) {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = v % 2;
    parity += eo[i];
    v = (v / 2) | 0;
  }
  eo[11] = (2 - (parity % 2)) % 2;
  return eo;
}

// The coordinates the search tracks.
//   twist / flip: corner twist (2187), edge flip (2048).
//   FRtoBR: the four slice edges FR..BR among the 12 edge positions
//     (11880); its high part is the slice coordinate (495 ways to
//     choose the slice's 4 positions) and its low part the order of
//     the four edges inside the slice (24).
//   URFtoDLF: corners URF..DLF among the 8 corner positions (20160).
//   URtoUL / UBtoDF: edges UR..UL and UB..DF among the 12 edge
//     positions (1320 each). Inside G1 the two halves merge into the
//     six edges UR..DF among the 8 top/bottom positions (20160),
//     which is the edge coordinate phase 2 uses.
const TWIST_N = 2187;
const FLIP_N = 2048;
const FRTOBR = permCoord([8, 9, 10, 11], 12);
const URFTOFL = permCoord([0, 1, 2, 3, 4, 5], 8);
const URTOUL = permCoord([0, 1, 2], 12);
const UBTODF = permCoord([3, 4, 5], 12);
const URTODF = permCoord([0, 1, 2, 3, 4, 5], 8);
const SLICE_N = 495; // ways to choose the slice's 4 positions out of 12
const SLICE2_N = 24; // orders of the 4 slice edges inside the slice
// The combination rank of the slice edges when they sit at their home
// positions (8, 9, 10, 11): C(8,1)+C(9,2)+C(10,3)+C(11,4) = 494.
const SLICE_HOME = 494;

// ------------------------------------------------------------------ tables

/**
 * One quarter turn of face `f` applied to a corner state (cp, co) and
 * an edge state (ep, eo), in place. Each entry moves to the position
 * the face's permutation names, picking up its orientation change.
 */
function turnCorners(cp, co, f) {
  const p = CP[f];
  const d = CO[f];
  const ocp = cp.slice();
  const oco = co.slice();
  for (let to = 0; to < 8; to++) {
    cp[to] = ocp[p[to]];
    co[to] = (oco[p[to]] + d[to]) % 3;
  }
}
function turnEdges(ep, eo, f) {
  const p = EP[f];
  const d = EO[f];
  const oep = ep.slice();
  const oeo = eo.slice();
  for (let to = 0; to < 12; to++) {
    ep[to] = oep[p[to]];
    eo[to] = (oeo[p[to]] + d[to]) % 2;
  }
}

/**
 * A move table for one coordinate: table[v * 18 + m] is the coordinate
 * after move m. `decode` builds a fresh working state holding v,
 * `apply` turns that state by one quarter turn of a face, `encode`
 * reads the coordinate back off the state.
 */
function buildMoveTable(size, decode, encode, apply) {
  const table = new Int32Array(size * 18);
  for (let v = 0; v < size; v++) {
    for (let f = 0; f < 6; f++) {
      const state = decode(v);
      for (let p = 0; p < 3; p++) {
        apply(state, f);
        table[v * 18 + f * 3 + p] = encode(state);
      }
    }
  }
  return table;
}

/** The edge-position permutation one move induces (new[to] = old[perm[to]]). */
function moveEdgePerm(m) {
  const f = (m / 3) | 0;
  const times = (m % 3) + 1;
  const perm = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  for (let k = 0; k < times; k++) {
    const old = perm.slice();
    for (let to = 0; to < 12; to++) perm[to] = old[EP[f][to]];
  }
  return perm;
}

/**
 * A pruning table by breadth-first search from the solved state: table[i]
 * is the fewest moves that reach i, 255 when unreachable. `moves` are
 * the move numbers tried, `next(i, m)` the index after m. `start` is
 * the solved state's index: 0, except for the phase-1 tables, where
 * the solved slice coordinate is SLICE_HOME, not 0 (the slice edges
 * sit at their home positions, the combination rank of which is 494).
 */
function buildPrune(size, moves, next, start = 0) {
  const table = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  table[start] = 0;
  queue[0] = start;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const i = queue[head++];
    const d = table[i] + 1;
    for (let k = 0; k < moves.length; k++) {
      const j = next(i, moves[k]);
      if (table[j] === 255) {
        table[j] = d;
        queue[tail++] = j;
      }
    }
  }
  return table;
}

let T = null;
function initTables() {
  if (T) return T;
  // Twist and flip move tables, from the corner / edge orientations.
  const twistMove = buildMoveTable(
    TWIST_N,
    (v) => {
      const cp = [0, 1, 2, 3, 4, 5, 6, 7];
      const co = new Array(8);
      twistSet(co, v);
      return { cp, co };
    },
    (s) => twistGet(s.co),
    (s, f) => turnCorners(s.cp, s.co, f),
  );
  const flipMove = buildMoveTable(
    FLIP_N,
    (v) => {
      const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
      const eo = new Array(12);
      flipSet(eo, v);
      return { ep, eo };
    },
    (s) => flipGet(s.eo),
    (s, f) => turnEdges(s.ep, s.eo, f),
  );
  // Permutation move tables, from the cubie arrays the coordinate names.
  const frtobrMove = buildMoveTable(
    FRTOBR.size,
    (v) => FRTOBR.set(new Array(12), v),
    (ep) => FRTOBR.get(ep),
    (ep, f) => {
      const old = ep.slice();
      for (let to = 0; to < 12; to++) ep[to] = old[EP[f][to]];
    },
  );
  const urftodlfMove = buildMoveTable(
    URFTOFL.size,
    (v) => URFTOFL.set(new Array(8), v),
    (cp) => URFTOFL.get(cp),
    (cp, f) => {
      const old = cp.slice();
      for (let to = 0; to < 8; to++) cp[to] = old[CP[f][to]];
    },
  );
  const urtoulMove = buildMoveTable(
    URTOUL.size,
    (v) => URTOUL.set(new Array(12), v),
    (ep) => URTOUL.get(ep),
    (ep, f) => {
      const old = ep.slice();
      for (let to = 0; to < 12; to++) ep[to] = old[EP[f][to]];
    },
  );
  const ubtodfMove = buildMoveTable(
    UBTODF.size,
    (v) => UBTODF.set(new Array(12), v),
    (ep) => UBTODF.get(ep),
    (ep, f) => {
      const old = ep.slice();
      for (let to = 0; to < 12; to++) ep[to] = old[EP[f][to]];
    },
  );
  // The edge coordinate phase 2 uses (UR..DF among the 8 top/bottom
  // positions) is only defined inside G1, so its move table is built
  // from phase-2 moves alone: those keep the six edges among the 8
  // positions, so the table reads off an 8-entry array.
  const urtodfMove = new Int32Array(URTODF.size * 18);
  for (let v = 0; v < URTODF.size; v++) {
    for (const m of MOVES2) {
      const perm = moveEdgePerm(m);
      const ep = URTODF.set(new Array(8), v);
      const old = ep.slice();
      for (let to = 0; to < 8; to++) ep[to] = old[perm[to]];
      urtodfMove[v * 18 + m] = URTODF.get(ep);
    }
  }
  // The two halves merge into that coordinate at the G1 boundary:
  // inside G1 both halves sit among the 8 top/bottom positions, so
  // each half's index is below 336 (C(8,3) * 3!); a pair whose
  // positions overlap names no cube and merges to -1.
  const merge = new Int32Array(336 * 336);
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      const a = URTOUL.set(new Array(12), x);
      const b = UBTODF.set(new Array(12), y);
      let bad = false;
      for (let i = 0; i < 12; i++) {
        if (a[i] !== -1) {
          if (b[i] !== -1) { bad = true; break; }
          b[i] = a[i];
        }
      }
      merge[x * 336 + y] = bad ? -1 : URTODF.get(b.slice(0, 8));
    }
  }
  // The slice coordinate alone: which 4 positions hold the slice edges.
  // A move's effect on it depends only on it, so it reads off the
  // FRtoBR table's rows with the order part zero.
  const sliceMove = new Int32Array(SLICE_N * 18);
  for (let a = 0; a < SLICE_N; a++) {
    for (let m = 0; m < 18; m++) sliceMove[a * 18 + m] = (frtobrMove[a * 24 * 18 + m] / 24) | 0;
  }
  // The slice order alone (the FRtoBR index's low part): phase-2 moves
  // keep the slice edges at their home positions, so the rows with the
  // combination rank SLICE_HOME stay there, and their low part is the
  // order after the move.
  const slicePermMove = new Int32Array(SLICE2_N * 18);
  for (let s = 0; s < SLICE2_N; s++) {
    for (let m = 0; m < 18; m++) slicePermMove[s * 18 + m] = frtobrMove[(SLICE_HOME * 24 + s) * 18 + m] % 24;
  }
  // Phase 1's pruning tables: slice x twist and slice x flip. The
  // solved state sits at index SLICE_HOME in both (twist / flip 0,
  // slice SLICE_HOME), so the search starts there.
  const sliceTwist = buildPrune(SLICE_N * TWIST_N, ALL18, (i, m) => {
    const slice = i % SLICE_N;
    const twist = (i / SLICE_N) | 0;
    return twistMove[twist * 18 + m] * SLICE_N + sliceMove[slice * 18 + m];
  }, SLICE_HOME);
  const sliceFlip = buildPrune(SLICE_N * FLIP_N, ALL18, (i, m) => {
    const slice = i % SLICE_N;
    const flip = (i / SLICE_N) | 0;
    return flipMove[flip * 18 + m] * SLICE_N + sliceMove[slice * 18 + m];
  }, SLICE_HOME);
  // Phase 2's pruning tables: slice order x corner (or edge) x parity.
  // A quarter turn flips the corner parity, a half turn does not.
  const parityAfter = (p, m) => p ^ (m % 3 === 1 ? 0 : 1);
  const sliceCorner = buildPrune(SLICE2_N * URFTOFL.size * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const rest = (i / 2) | 0;
    const slice = rest % SLICE2_N;
    const corner = (rest / SLICE2_N) | 0;
    return (urftodlfMove[corner * 18 + m] * SLICE2_N + slicePermMove[slice * 18 + m]) * 2 + parityAfter(parity, m);
  });
  const sliceEdge = buildPrune(SLICE2_N * URTODF.size * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const rest = (i / 2) | 0;
    const slice = rest % SLICE2_N;
    const edge = (rest / SLICE2_N) | 0;
    return (urtodfMove[edge * 18 + m] * SLICE2_N + slicePermMove[slice * 18 + m]) * 2 + parityAfter(parity, m);
  });
  T = { twistMove, flipMove, frtobrMove, urftodlfMove, urtoulMove, ubtodfMove, urtodfMove, merge, sliceMove, slicePermMove, sliceTwist, sliceFlip, sliceCorner, sliceEdge };
  return T;
}

// ------------------------------------------------------------------ search

// Search budgets, counted in nodes, never in time, so the search is
// identical on every run and every machine.
const FIRST_NODE_CAP = 20000000; // securing one valid solution (at most 22)
const IMPROVE_NODE_CAP = 10000000; // hunting for a shorter one, per cube
const FIRST_MAX_LEN = 22;
const ESCALATE_MAX_LEN = 24;

/**
 * The shortest solution of `cube` this search finds: phase 1 by
 * iterative deepening to G1, then for each phase-1 solution phase 2
 * inside the moves left. With `firstOnly` it stops at its first
 * solution; otherwise it goes on for shorter ones until `nodeCap`
 * search nodes are spent. Returns {moves, nodes}; moves is null when
 * no solution within maxLength was found in the budget.
 */
function searchCube(cube, maxLength, nodeCap, firstOnly) {
  const t = initTables();
  const flip0 = flipGet(cube.eo);
  const twist0 = twistGet(cube.co);
  const frtobr0 = FRTOBR.get(cube.ep);
  const slice0 = (frtobr0 / SLICE2_N) | 0;
  const parity0 = cornerParity(cube.cp);
  const urftodlf0 = URFTOFL.get(cube.cp);
  const urtoul0 = URTOUL.get(cube.ep);
  const ubtodf0 = UBTODF.get(cube.ep);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) =>
    Math.max(t.sliceFlip[flip * SLICE_N + slice], t.sliceTwist[twist * SLICE_N + slice]);
  const dist2 = (urtodf, urftodlf, slice, parity) =>
    Math.max(
      t.sliceEdge[(urtodf * SLICE2_N + slice) * 2 + parity],
      t.sliceCorner[(urftodlf * SLICE2_N + slice) * 2 + parity],
    );

  function phase2(depth, togo, urtodf, urftodlf, slice, parity, last) {
    if (++spent > nodeCap) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(urtodf, urftodlf, slice, parity) === 0;
    if (dist2(urtodf, urftodlf, slice, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (
        phase2(
          depth + 1,
          togo - 1,
          t.urtodfMove[urtodf * 18 + m],
          t.urftodlfMove[urftodlf * 18 + m],
          t.slicePermMove[slice * 18 + m],
          parity ^ (m % 3 === 1 ? 0 : 1),
          (m / 3) | 0,
        )
      ) {
        return true;
      }
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    // Replay the phase-1 moves from the start state to reach G1's
    // coordinates. The slice edges are in the slice there, so the
    // FRtoBR index's low part is their order in the slice, and the
    // two edge halves merge into the phase-2 edge coordinate.
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = t.urftodlfMove[urftodlf * 18 + m];
      frtobr = t.frtobrMove[frtobr * 18 + m];
      parity ^= m % 3 === 1 ? 0 : 1;
      urtoul = t.urtoulMove[urtoul * 18 + m];
      ubtodf = t.ubtodfMove[ubtodf * 18 + m];
    }
    const urtodf = t.merge[urtoul * 336 + ubtodf];
    const slice = frtobr % SLICE2_N;
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, slice, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, slice, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (firstOnly) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeCap) {
      stop = true;
      return;
    }
    if (togo === 0) {
      // In G1, and the last phase-1 move must not be a phase-2 move,
      // or the same solution would turn up one depth sooner.
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(
        depth + 1,
        togo - 1,
        t.flipMove[flip * 18 + m],
        t.twistMove[twist * 18 + m],
        t.sliceMove[slice * 18 + m],
        (m / 3) | 0,
      );
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodeCap) };
}

/** One cube's answer: secure a valid solution, then hunt shorter. */
function solveCube(cube) {
  let best = searchCube(cube, FIRST_MAX_LEN, FIRST_NODE_CAP, true).moves;
  if (!best) {
    // Insurance for a cube no 22-move two-phase solution was found for
    // inside the securing budget: allow two more moves.
    best = searchCube(cube, ESCALATE_MAX_LEN, FIRST_NODE_CAP, true).moves;
  }
  if (best && best.length > 16) {
    // 16 moves is the most par can be, so at 16 or fewer nothing more
    // is to be gained; above it, a shorter answer is worth hunting.
    const shorter = searchCube(cube, best.length - 1, IMPROVE_NODE_CAP, false).moves;
    if (shorter) best = shorter;
  }
  return best || [];
}

// ------------------------------------------------------------------ driver

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

initTables();
for (const id of readdirSync(INPUT_DIR).sort()) {
  const cube = parseCubelets(readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const moves = solveCube(cube);
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
