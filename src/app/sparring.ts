// The Sparring record: every finished Sparring game against a coach (no takebacks, no prompts: the
// real games), kept apart from the saved games so it survives their limit of 100, in the backup
// and the sync. One entry per game id; a game never counts twice.
import type { StorageLike } from './store';

export type SparringOutcome = 'win' | 'draw' | 'loss';

export interface SparringResult {
  /** The saved game's id. */
  id: string;
  /** When the game ended. */
  at: number;
  /** The coach's level (1–6). */
  level: number;
  outcome: SparringOutcome;
  color: 'white' | 'black';
  /** How it ended: 'checkmate', 'resignation', 'timeout', 'stalemate'… (Game.result.reason). */
  reason: string;
  /** The time control as minutes | seconds added ("10|5"); none for an untimed game. */
  clock?: string;
  /** Hints asked for during the game. */
  hints: number;
}

export interface SparringTally {
  win: number;
  draw: number;
  loss: number;
}

const KEY = 'sideline.sparring';

export class SparringRecord {
  private cache?: Map<string, SparringResult>;

  constructor(private storage: StorageLike | undefined = browserStorage()) {}

  private load(): Map<string, SparringResult> {
    if (this.cache) return this.cache;
    let list: unknown = [];
    try {
      list = JSON.parse(this.storage?.getItem(KEY) ?? '[]');
    } catch {
      /* damaged or blocked: start empty */
    }
    this.cache = new Map((Array.isArray(list) ? list : []).filter(isResult).map((r) => [r.id, r]));
    return this.cache;
  }

  private write(): void {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.all()));
    } catch {
      /* full or blocked: kept for this session */
    }
  }

  has(id: string): boolean {
    return this.load().has(id);
  }

  /** Records a finished game once; returns false if it was already in. */
  add(r: SparringResult): boolean {
    if (this.load().has(r.id)) return false;
    this.load().set(r.id, r);
    this.write();
    return true;
  }

  /** Oldest first. */
  all(): SparringResult[] {
    return [...this.load().values()].sort((a, b) => a.at - b.at);
  }

  /** Wins, draws and losses, against one coach or all. */
  tally(level?: number): SparringTally {
    const t: SparringTally = { win: 0, draw: 0, loss: 0 };
    for (const r of this.load().values()) if (level === undefined || r.level === level) t[r.outcome]++;
    return t;
  }

  importAll(list: unknown): number {
    if (!Array.isArray(list)) return 0;
    let added = 0;
    for (const r of list.filter(isResult)) {
      if (this.load().has(r.id)) continue;
      this.load().set(r.id, r);
      added++;
    }
    if (added) this.write();
    return added;
  }
}

/** The outcome for the player, from the game's winner. */
export function outcomeFor(winner: 'white' | 'black' | null, color: 'white' | 'black'): SparringOutcome {
  return winner === null ? 'draw' : winner === color ? 'win' : 'loss';
}

/** "3 wins, 1 draw, 5 losses" (parts at 0 left out; "No games yet" when empty). */
export function tallyText(t: SparringTally): string {
  const parts = [
    t.win && `${t.win} win${t.win === 1 ? '' : 's'}`,
    t.draw && `${t.draw} draw${t.draw === 1 ? '' : 's'}`,
    t.loss && `${t.loss} loss${t.loss === 1 ? '' : 'es'}`,
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : 'No games yet';
}

function isResult(r: unknown): r is SparringResult {
  const v = r as SparringResult;
  return (
    !!v &&
    typeof v.id === 'string' &&
    typeof v.at === 'number' &&
    typeof v.level === 'number' &&
    (v.outcome === 'win' || v.outcome === 'draw' || v.outcome === 'loss') &&
    (v.color === 'white' || v.color === 'black') &&
    typeof v.reason === 'string' &&
    typeof v.hints === 'number'
  );
}

function browserStorage(): StorageLike | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
