// Board vision trainer (task 8.2): a round of squares to find or name, and the results kept on the device.
// Pure state, no DOM. Untimed: a round only measures its time, shown at the end (agreed Dec 2).
import type { StorageLike } from './store';

export type VisionDrill = 'find' | 'name';
export type VisionSide = 'white' | 'black' | 'mixed';
export type Orientation = 'white' | 'black';

export const FILES = 'abcdefgh';
export const RANKS = '12345678';
export const ROUND_SIZE = 20;

export interface VisionQuestion {
  square: string;
  /** The side the board is seen from for this question. */
  orientation: Orientation;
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

  constructor(readonly drill: VisionDrill, readonly side: VisionSide, readonly questions: VisionQuestion[], now = Date.now()) {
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
    const a = { ...q, given, right: given === q.square };
    this.answers.push(a);
    if (this.done) this.endedAt = now;
    return a;
  }

  /** Milliseconds from the start to the last answer (or to `now` while running). */
  elapsed(now = Date.now()): number {
    return (this.endedAt ?? now) - this.startedAt;
  }

  result(): VisionResult {
    return { drill: this.drill, side: this.side, right: this.right, total: this.questions.length, ms: this.elapsed(), at: this.endedAt ?? Date.now() };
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
  return !!v && (v.drill === 'find' || v.drill === 'name') && (v.side === 'white' || v.side === 'black' || v.side === 'mixed')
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
