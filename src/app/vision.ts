// Board vision trainer (task 8.2, reworked Dec 4): a round of squares to find, moves to name or moves to make
// (Dec 16: a move written in notation, played on the board), and the results
// kept on the device. Pure state, no DOM. Untimed: a round only measures its time, shown at the end (agreed Dec 2).
// Each coach is a stage: the same drills, a faster target time up the ladder (agreed Dec 4).
import { Chess } from 'chess.js';
import type { StorageLike } from './store';

/**
 * 'moves' is Name the move (a move is played, you name it), 'make' is Make the move (a move is written, you play
 * it). 'name' is the old Name it drill (dropped Dec 4); its rounds stay readable in old backups.
 */
export type VisionDrill = 'find' | 'moves' | 'make' | 'name';
export type VisionSide = 'white' | 'black' | 'mixed';
export type Orientation = 'white' | 'black';

export const FILES = 'abcdefgh';
export const RANKS = '12345678';
export const ROUND_SIZE = 20;

export interface VisionQuestion {
  /** The square to find, or where the move went. */
  square: string;
  /** The side the board is seen from for this question. */
  orientation: Orientation;
  /** Moves: the position before, the move (UCI, SAN) and the moved piece ('p', 'n', 'b', 'r', 'q', 'k'). */
  move?: { fen: string; uci: string; san: string; piece: string };
  /** Make the move: the move is shown written and played on the board (the answer is its from and to squares). */
  make?: boolean;
}

/** The answer a question expects: the square, or for a move the piece letter then the square ('nf3', 'pe4'). */
export const expected = (q: VisionQuestion): string => (q.move ? (q.make ? q.move.uci.slice(0, 4) : q.move.piece + q.square) : q.square);

/** A SAN that names which piece moves (Nbd2, R1e7, Qh4e1): the reading people get wrong. */
export const disambiguated = (san: string): boolean => /^[NBRQK][a-h1-8]{1,2}x?[a-h][1-8]/.test(san);
/** Share of Make the move questions taken from such moves when the position has one. */
export const DISAMBIGUATED_SHARE = 0.4;

/**
 * Make the move questions: a random position from `fens` with the side to move matching `side` (any for mixed),
 * seen from the side to move, and a random legal move of it, more often one that names its piece (Nbd2). No
 * underpromotions: a promotion is played by its squares and becomes a queen.
 */
export function makeMakeQuestions(side: VisionSide, fens: string[], count = ROUND_SIZE, rand: () => number = Math.random): VisionQuestion[] {
  const turn = side === 'white' ? 'w' : side === 'black' ? 'b' : undefined;
  const matching = turn ? fens.filter((f) => f.split(' ')[1] === turn) : fens;
  const pool = matching.length ? matching : fens;
  const out: VisionQuestion[] = [];
  for (let tries = 0; out.length < count && tries < count * 20 && pool.length; tries++) {
    const fen = pool[Math.floor(rand() * pool.length)];
    const moves = new Chess(fen).moves({ verbose: true }).filter((m) => !m.promotion || m.promotion === 'q');
    if (!moves.length) continue;
    const named = moves.filter((m) => disambiguated(m.san));
    const from = named.length && rand() < DISAMBIGUATED_SHARE ? named : moves;
    const m = from[Math.floor(rand() * from.length)];
    const orientation: Orientation = fen.split(' ')[1] === 'b' ? 'black' : 'white';
    out.push({ square: m.to, orientation, make: true, move: { fen, uci: m.from + m.to + (m.promotion ?? ''), san: m.san, piece: m.piece } });
  }
  return out;
}

/**
 * Moves questions: a random position from `fens` (real game positions, the puzzle pool) and a random legal move
 * of the side to move. The board is seen from `side` (mixed: random per question).
 */
export function makeMoveQuestions(side: VisionSide, fens: string[], count = ROUND_SIZE, rand: () => number = Math.random): VisionQuestion[] {
  const out: VisionQuestion[] = [];
  for (let tries = 0; out.length < count && tries < count * 20 && fens.length; tries++) {
    const fen = fens[Math.floor(rand() * fens.length)];
    const chess = new Chess(fen);
    const moves = chess.moves({ verbose: true });
    if (!moves.length) continue;
    const m = moves[Math.floor(rand() * moves.length)];
    const orientation: Orientation = side === 'mixed' ? (rand() < 0.5 ? 'white' : 'black') : side;
    out.push({ square: m.to, orientation, move: { fen, uci: m.from + m.to + (m.promotion ?? ''), san: m.san, piece: m.piece } });
  }
  return out;
}

/** Seconds per question for a round to pass, by coach tier 1–6 (agreed Dec 4; to tune after trying). */
export const STAGE_SECONDS: Record<'find' | 'moves', number[]> = {
  find: [4, 3.5, 3, 2.5, 2, 1.5],
  moves: [8, 7, 6, 5, 4, 3],
};
/** Questions right out of a round of 20 to pass a stage. */
export const PASS_RIGHT = 18;

/** A stage's target time for a whole round, in ms. */
export function targetMs(drill: VisionDrill, level: number, total = ROUND_SIZE): number {
  const secs = STAGE_SECONDS[drill === 'moves' || drill === 'make' ? 'moves' : 'find'][Math.min(Math.max(level, 1), 6) - 1];
  return secs * total * 1000;
}

/** True when a round passes its coach's stage: 18 of 20 right (scaled), within the target time. */
export function passes(r: VisionResult): boolean {
  if (!r.level || r.drill === 'name') return false;
  return r.right >= Math.ceil((PASS_RIGHT / ROUND_SIZE) * r.total) && r.ms <= targetMs(r.drill, r.level, r.total);
}

export interface VisionAnswer extends VisionQuestion {
  given: string;
  right: boolean;
}

/** Every square name, a1 … h8. */
export const SQUARES: string[] = [...FILES].flatMap((f) => [...RANKS].map((r) => f + r));

/** The questions of a round: no square twice in a row, orientation from the side (mixed: random per question). */
export function makeQuestions(side: VisionSide, count = ROUND_SIZE, rand: () => number = Math.random): VisionQuestion[] {
  const out: VisionQuestion[] = [];
  let last = '';
  for (let i = 0; i < count; i++) {
    let sq = last;
    while (sq === last) sq = SQUARES[Math.floor(rand() * SQUARES.length)];
    last = sq;
    const orientation: Orientation = side === 'mixed' ? (rand() < 0.5 ? 'white' : 'black') : side;
    out.push({ square: sq, orientation });
  }
  return out;
}

export class VisionRound {
  readonly answers: VisionAnswer[] = [];
  readonly startedAt: number;
  endedAt?: number;

  constructor(readonly drill: VisionDrill, readonly side: VisionSide, readonly questions: VisionQuestion[], now = Date.now(), readonly level?: number) {
    this.startedAt = now;
  }

  get index(): number {
    return this.answers.length;
  }

  get current(): VisionQuestion | undefined {
    return this.questions[this.index];
  }

  get done(): boolean {
    return this.index >= this.questions.length;
  }

  get right(): number {
    return this.answers.filter((a) => a.right).length;
  }

  /** The player's answer to the current question (a square name). Returns the answer, or undefined when done. */
  answer(given: string, now = Date.now()): VisionAnswer | undefined {
    const q = this.current;
    if (!q) return undefined;
    const a = { ...q, given, right: given === expected(q) };
    this.answers.push(a);
    if (this.done) this.endedAt = now;
    return a;
  }

  /** Milliseconds from the start to the last answer (or to `now` while running). */
  elapsed(now = Date.now()): number {
    return (this.endedAt ?? now) - this.startedAt;
  }

  result(): VisionResult {
    return { drill: this.drill, side: this.side, right: this.right, total: this.questions.length, ms: this.elapsed(), at: this.endedAt ?? Date.now(), ...(this.level ? { level: this.level } : {}) };
  }
}

export interface VisionResult {
  drill: VisionDrill;
  side: VisionSide;
  right: number;
  total: number;
  ms: number;
  /** When the round ended (epoch ms). */
  at: number;
  /** The coach stage the round was played at (tier 1–6); older rounds have none. */
  level?: number;
}

/** True when `a` beats `b`: more squares right, then faster. */
export function better(a: VisionResult, b: VisionResult | undefined): boolean {
  if (!b) return true;
  if (a.right !== b.right) return a.right > b.right;
  return a.ms < b.ms;
}

/** "1:07" or "42 s". */
export function formatTime(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const KEY = 'sideline.vision';
const KEEP = 50;

function isResult(r: unknown): r is VisionResult {
  const v = r as VisionResult;
  return !!v && (v.drill === 'find' || v.drill === 'name' || v.drill === 'moves' || v.drill === 'make') && (v.side === 'white' || v.side === 'black' || v.side === 'mixed')
    && Number.isFinite(v.right) && Number.isFinite(v.total) && Number.isFinite(v.ms) && Number.isFinite(v.at);
}

/** Finished rounds on the device (the last 50), and in the backup. */
export class VisionResults {
  private cache?: VisionResult[];

  constructor(private storage: StorageLike | undefined = browserStorage()) {}

  all(): VisionResult[] {
    if (this.cache) return this.cache;
    let list: unknown = [];
    try {
      list = JSON.parse(this.storage?.getItem(KEY) ?? '[]');
    } catch {
      /* damaged or blocked: start empty */
    }
    this.cache = (Array.isArray(list) ? list : []).filter(isResult);
    return this.cache;
  }

  private write(): void {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.all()));
    } catch {
      /* full or blocked: kept in memory for this session */
    }
  }

  /** The best round of a drill from a side, if any. */
  best(drill: VisionDrill, side: VisionSide): VisionResult | undefined {
    let top: VisionResult | undefined;
    for (const r of this.all()) if (r.drill === drill && r.side === side && better(r, top)) top = r;
    return top;
  }

  /** True when a coach's stage of a drill has a passing round (any side). */
  passed(drill: VisionDrill, level: number): boolean {
    return this.all().some((r) => r.drill === drill && r.level === level && passes(r));
  }

  /** Records a round; true when it is a new best for its drill and side. */
  add(r: VisionResult): boolean {
    const isBest = better(r, this.best(r.drill, r.side));
    const list = this.all();
    list.push(r);
    if (list.length > KEEP) list.splice(0, list.length - KEEP);
    this.write();
    return isBest;
  }

  /** Restores from a backup: adds rounds not already here. Returns how many were added. */
  importAll(list: unknown): number {
    if (!Array.isArray(list)) return 0;
    const have = new Set(this.all().map((r) => `${r.at} ${r.drill} ${r.side}`));
    let added = 0;
    for (const r of list.filter(isResult)) {
      const k = `${r.at} ${r.drill} ${r.side}`;
      if (have.has(k)) continue;
      have.add(k);
      this.all().push(r);
      added++;
    }
    if (added) {
      this.all().sort((a, b) => a.at - b.at);
      if (this.all().length > KEEP) this.all().splice(0, this.all().length - KEEP);
      this.write();
    }
    return added;
  }
}

function browserStorage(): StorageLike | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
