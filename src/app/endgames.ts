// Endgame lessons (Phase 8): Lichess Practice's endgame positions, built by `npm run endgames` into
// public/endgames/practice.json. Positions are never invented (agreed Dec 2); goals come from the tablebase.
import type { StorageLike } from './store';

export type EndgameTopic = 'mates' | 'pawns' | 'rooks';
export type EndgameGoal = 'win' | 'draw' | 'lose';

export interface EndgameChapter {
  id: string;
  name: string;
  fen: string;
  /** The side the player plays. */
  side: 'white' | 'black';
  /** From the tablebase verdict for the player's side; absent with more than 7 pieces. */
  goal?: EndgameGoal;
  /** The line Lichess Practice shows (SAN from `fen`), often empty for an exercise. */
  line: string[];
  shapes: { squares: { colour: string; square: string }[]; arrows: { colour: string; from: string; to: string }[] };
  /** Best play from the start (UCI) from the Lichess tablebase: to mate, to the promotion, or a held draw's first moves. */
  demo?: string[];
  /** Tablebase verdict for the side to move (dtm: moves to mate in plies, signed; null when unknown). */
  tb?: { category: string; dtm: number | null; dtz: number | null; best: string | null };
}

export interface EndgameStudy {
  id: string;
  topic: EndgameTopic;
  name: string;
  url: string;
  chapters: EndgameChapter[];
}

export interface EndgameData {
  source: string;
  builtAt: string;
  studies: EndgameStudy[];
}

let loading: Promise<EndgameData> | undefined;

/** The endgame data, fetched once. */
export function loadEndgames(base = import.meta.env.BASE_URL): Promise<EndgameData> {
  loading ??= fetch(`${base}endgames/practice.json`).then((r) => {
    if (!r.ok) throw new Error(`endgames: ${r.status}`);
    return r.json() as Promise<EndgameData>;
  });
  loading.catch(() => (loading = undefined));
  return loading;
}

/** A study's name without Lichess's prefix and beta mark. */
export function studyTitle(s: EndgameStudy): string {
  return s.name.replace(/^\(BETA\)\s*/, '').replace(/^Lichess Practice:\s*/, '');
}


const SOLVED_KEY = 'sideline.endgames';

/** Endgame positions solved at least once (clean or with help), on the device and in the backup. */
export class EndgameSolved {
  private cache?: Map<string, { id: string; at: number; clean: boolean }>;

  constructor(private storage: StorageLike | undefined = browserStorage()) {}

  private load() {
    if (this.cache) return this.cache;
    let list: unknown = [];
    try {
      list = JSON.parse(this.storage?.getItem(SOLVED_KEY) ?? '[]');
    } catch {
      /* damaged or blocked: start empty */
    }
    this.cache = new Map((Array.isArray(list) ? list : []).filter(isSolved).map((r) => [r.id, r]));
    return this.cache;
  }

  private write(): void {
    try {
      this.storage?.setItem(SOLVED_KEY, JSON.stringify([...this.load().values()]));
    } catch {
      /* full or blocked: kept for this session */
    }
  }

  has(id: string): boolean {
    return this.load().has(id);
  }

  /** Records a solve; a clean solve stays clean. */
  add(id: string, clean: boolean, at = Date.now()): void {
    const old = this.load().get(id);
    this.load().set(id, { id, at, clean: clean || !!old?.clean });
    this.write();
  }

  count(ids: Iterable<string>): number {
    let n = 0;
    for (const id of ids) if (this.has(id)) n++;
    return n;
  }

  all(): { id: string; at: number; clean: boolean }[] {
    return [...this.load().values()];
  }

  importAll(list: unknown): number {
    if (!Array.isArray(list)) return 0;
    let added = 0;
    for (const r of list.filter(isSolved)) {
      const old = this.load().get(r.id);
      if (!old) added++;
      this.load().set(r.id, { id: r.id, at: Math.max(r.at, old?.at ?? 0), clean: r.clean || !!old?.clean });
    }
    this.write();
    return added;
  }
}

function isSolved(r: unknown): r is { id: string; at: number; clean: boolean } {
  const v = r as { id: string; at: number; clean: boolean };
  return !!v && typeof v.id === 'string' && typeof v.at === 'number' && typeof v.clean === 'boolean';
}

function browserStorage(): StorageLike | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
