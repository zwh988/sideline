// Saved games, on this device only (localStorage; no server, no accounts).
// One record per game, a pointer to the game in progress, and a backup file
// format. Every storage call is wrapped: private windows and full or blocked
// storage must never break the game, they just mean nothing is saved.
import type { Moment, Remark } from '../coach/coach';
import type { MoveLabel } from '../coach/movelabels';
import type { ModeId } from './modes';
import type { Takeback } from './summary';
import type { ClockSnapshot } from './clock';

export interface SavedMoment extends Moment {
  /** Moves played when the coach said it. */
  ply: number;
  text: string;
  /** What the player chose after a mistake: take it back or play on (Lesson only). */
  outcome?: 'taken-back' | 'played-on';
  /** The player asked the coach to show the answer in a sideline. */
  showedMe?: boolean;
}

/** A sideline the player tried, rooted at the position after `ply` moves of the game. */
export interface SavedSideline {
  ply: number;
  rootFen: string;
  moves: { uci: string; san: string; mine: boolean }[];
}

/** Where an imported game came from, and the PGN details to write back out. */
export interface ImportedInfo {
  source: 'pgn' | 'chess.com' | 'lichess';
  /** Names as in the game (the player's own side is in `playerColor`). */
  white: string;
  black: string;
  /** PGN date, "2024.01.31" (may contain ?). */
  date?: string;
  event?: string;
  site?: string;
  whiteElo?: string;
  blackElo?: string;
  timeControl?: string;
}

export interface SavedGame {
  version: 1;
  id: string;
  startedAt: number;
  updatedAt: number;
  /** The position the game started from (the normal start unless set by `?fen=`). */
  startFen: string;
  playerColor: 'white' | 'black';
  level: number;
  mode: ModeId;
  /** The game's moves, UCI. */
  moves: string[];
  remarks: { ply: number; remark: Remark }[];
  sidelines: SavedSideline[];
  moments: SavedMoment[];
  /** Review's evaluation curve: White's score after 0..n moves (centipawns, clamped). Present once Review has analysed the game. */
  curve?: number[];
  /** Every move's label (Best, Blunder, …), both sides, by ply - 1; made with the curve. */
  labels?: MoveLabel[];
  /** The version of the moment-finding that made the curve and moments (see `REVIEW_VERSION`). */
  reviewVersion?: number;
  hintsUsed: number;
  /** Moves the player took back (task 1.12b), with the concept of the flagged ones. */
  takebacks?: Takeback[];
  /** The deepest named opening the game reached (both sides' moves), for the openings training later. */
  opening?: { eco: string; name: string; ply: number };
  /**
   * A game the player wasn't in, imported to study (decision 63): both sides' moments, each player by name, no
   * "you". `playerColor` is White then (the board's side).
   */
  study?: boolean;
  /** Set on games imported for review (not played here); the coach's words are then about the past. */
  imported?: ImportedInfo;
  result?: { winner: 'white' | 'black' | null; reason: string };
  /** A timed game (Sparring's clock, task 9.1): the clock as last saved, to resume it after a reload. */
  clock?: ClockSnapshot;
  /** The mover's time left after each move (ms), by ply - 1; PGN `[%clk]`. */
  clocks?: number[];
  /** A game against a friend (task 9.3): the friend's name and the room, for History and PGN. */
  friend?: { name: string; code: string; gid: string; myName?: string };
}

export interface BackupFile {
  app: 'sideline';
  version: 1;
  exportedAt: number;
  games: SavedGame[];
  /** Puzzle results (task 3.2; `PuzzleResult` in puzzlestore.ts). Older backups have none. */
  puzzles?: unknown[];
  /** The player's level per puzzle theme (task 3.2b; `ThemeLevel` in puzzlestore.ts). */
  puzzleLevels?: Record<string, unknown>;
  /** Learned opening moves per course (task 6.2; `OpeningProgress` in openingstore.ts). */
  openings?: Record<string, unknown>;
  /** Practice cards and their due dates (task 6.3; `Card` in practice.ts). */
  practice?: unknown[];
  /** Board vision rounds (task 8.2; `VisionResult` in vision.ts). */
  vision?: unknown[];
  /** Endgame positions solved (task 8.4; `EndgameSolved` in endgames.ts). */
  endgames?: unknown[];
  /** Finished Sparring games (`SparringResult` in sparring.ts). */
  sparring?: unknown[];
  /** Games deleted on purpose: id → when (for sync, so a deleted game doesn't come back from another device). */
  deleted?: Record<string, number>;
}

/** The part of localStorage used here (tests pass a Map-backed one). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const INDEX_KEY = 'sideline.index';
const CURRENT_KEY = 'sideline.current';
const DELETED_KEY = 'sideline.deleted';
/** Deleted-game marks kept (the newest), so the list can't grow without end. */
const MAX_DELETED = 500;
const gameKey = (id: string) => `sideline.game.${id}`;
/** Oldest games beyond this many are dropped (the game in progress is never dropped). */
export const MAX_GAMES = 100;

export function newGameId(now = Date.now()): string {
  return `${now.toString(36)}${Math.floor(Math.random() * 1296).toString(36).padStart(2, '0')}`;
}

/** A record that has the shape this version reads; anything else is ignored. */
export function isSavedGame(x: unknown): x is SavedGame {
  const g = x as Partial<SavedGame> | null;
  return (
    !!g &&
    g.version === 1 &&
    typeof g.id === 'string' &&
    typeof g.startFen === 'string' &&
    (g.playerColor === 'white' || g.playerColor === 'black') &&
    typeof g.level === 'number' &&
    Array.isArray(g.moves) &&
    Array.isArray(g.remarks) &&
    Array.isArray(g.sidelines) &&
    Array.isArray(g.moments)
  );
}

export class GameStore {
  constructor(private storage: StorageLike | undefined = browserStorage()) {}

  private read<T>(key: string): T | undefined {
    try {
      const raw = this.storage?.getItem(key);
      return raw ? (JSON.parse(raw) as T) : undefined;
    } catch {
      return undefined; // blocked storage or a damaged entry
    }
  }

  private write(key: string, value: unknown): boolean {
    try {
      this.storage?.setItem(key, JSON.stringify(value));
      return !!this.storage;
    } catch {
      return false; // full or blocked
    }
  }

  /** Ids of the saved games, newest first. */
  ids(): string[] {
    const ids = this.read<unknown>(INDEX_KEY);
    return Array.isArray(ids) ? ids.filter((i): i is string => typeof i === 'string') : [];
  }

  get(id: string): SavedGame | undefined {
    const g = this.read<unknown>(gameKey(id));
    return isSavedGame(g) ? g : undefined;
  }

  /** All saved games, newest first. */
  list(): SavedGame[] {
    return this.ids()
      .map((id) => this.get(id))
      .filter((g): g is SavedGame => !!g);
  }

  /** Saves (or updates) a game and moves it to the front of the list. Returns false if nothing could be saved. */
  save(game: SavedGame): boolean {
    game.updatedAt = Date.now();
    let ok = this.write(gameKey(game.id), game);
    if (!ok) {
      // Storage full: drop the oldest game that is not this one, once, and try again.
      const victim = this.ids().filter((i) => i !== game.id).at(-1);
      if (victim) {
        this.drop(victim);
        ok = this.write(gameKey(game.id), game);
      }
    }
    if (!ok) return false;
    const ids = [game.id, ...this.ids().filter((i) => i !== game.id)];
    const current = this.currentId();
    while (ids.length > MAX_GAMES) {
      const victim = ids.findLast((i) => i !== current && i !== game.id);
      if (!victim) break;
      ids.splice(ids.indexOf(victim), 1);
      this.remove(gameKey(victim));
    }
    return this.write(INDEX_KEY, ids);
  }

  private remove(key: string): void {
    try {
      this.storage?.removeItem(key);
    } catch {
      /* nothing to do */
    }
  }

  /** Deletes a game on purpose: it is also marked deleted, so sync removes it from other devices. */
  delete(id: string, now = Date.now()): void {
    this.drop(id);
    this.writeDeleted({ ...this.deleted(), [id]: now });
  }

  /** Removes a game without marking it deleted (storage full, the 100-game cap). */
  private drop(id: string): void {
    this.remove(gameKey(id));
    this.write(INDEX_KEY, this.ids().filter((i) => i !== id));
    if (this.currentId() === id) this.setCurrent(undefined);
  }

  /** Games deleted on purpose: id → when. */
  deleted(): Record<string, number> {
    const d = this.read<unknown>(DELETED_KEY);
    if (!d || typeof d !== 'object' || Array.isArray(d)) return {};
    return Object.fromEntries(Object.entries(d).filter(([, at]) => typeof at === 'number')) as Record<string, number>;
  }

  private writeDeleted(d: Record<string, number>): void {
    const keep = Object.entries(d).sort((a, b) => b[1] - a[1]).slice(0, MAX_DELETED);
    this.write(DELETED_KEY, Object.fromEntries(keep));
  }

  currentId(): string | undefined {
    const id = this.read<unknown>(CURRENT_KEY);
    return typeof id === 'string' ? id : undefined;
  }

  /** The game in progress, if one was left unfinished. */
  current(): SavedGame | undefined {
    const id = this.currentId();
    return id ? this.get(id) : undefined;
  }

  /** Marks the game in progress, or clears it (the game ended). */
  setCurrent(id: string | undefined): void {
    if (id) this.write(CURRENT_KEY, id);
    else this.remove(CURRENT_KEY);
  }

  exportAll(): BackupFile {
    return { app: 'sideline', version: 1, exportedAt: Date.now(), games: this.list(), deleted: this.deleted() };
  }

  /**
   * Sync: merges another device's games in. A game in both keeps the copy changed last; a game deleted
   * on either side (after its last change) is deleted here too. The list is then ordered by last change
   * and capped. Returns how many games were added, updated and removed, or undefined for a foreign file.
   */
  mergeAll(data: unknown): { added: number; updated: number; removed: number } | undefined {
    const b = data as Partial<BackupFile> | null;
    if (!b || b.app !== 'sideline' || b.version !== 1 || !Array.isArray(b.games)) return undefined;
    const deleted = { ...this.deleted() };
    for (const [id, at] of Object.entries(b.deleted ?? {})) if (typeof at === 'number' && !(deleted[id] >= at)) deleted[id] = at;
    let added = 0;
    let updated = 0;
    let removed = 0;
    for (const g of b.games) {
      if (!isSavedGame(g) || deleted[g.id] >= (g.updatedAt ?? 0)) continue;
      const mine = this.get(g.id);
      if (mine && (mine.updatedAt ?? 0) >= (g.updatedAt ?? 0)) continue;
      if (!this.write(gameKey(g.id), g)) continue;
      if (mine) updated++;
      else added++;
    }
    const ids = new Set([...this.ids(), ...b.games.filter(isSavedGame).map((g) => g.id)]);
    const games: SavedGame[] = [];
    for (const id of ids) {
      const g = this.get(id);
      if (!g) continue;
      if (deleted[id] >= (g.updatedAt ?? 0)) {
        this.remove(gameKey(id));
        if (this.currentId() === id) this.setCurrent(undefined);
        removed++;
      } else games.push(g);
    }
    games.sort((x, y) => (y.updatedAt ?? 0) - (x.updatedAt ?? 0));
    const current = this.currentId();
    while (games.length > MAX_GAMES) {
      const i = games.findLastIndex((g) => g.id !== current);
      if (i < 0) break;
      this.remove(gameKey(games[i].id));
      games.splice(i, 1);
    }
    this.write(INDEX_KEY, games.map((g) => g.id));
    this.writeDeleted(deleted);
    return { added, updated, removed };
  }

  /** Adds the games of a backup that are not already here. Returns how many were added and skipped. */
  importAll(data: unknown): { added: number; skipped: number } | undefined {
    const b = data as Partial<BackupFile> | null;
    if (!b || b.app !== 'sideline' || b.version !== 1 || !Array.isArray(b.games)) return undefined;
    const have = new Set(this.ids());
    let added = 0;
    let skipped = 0;
    // Oldest first, so the newest ends up first in the list.
    for (const g of [...b.games].reverse()) {
      if (!isSavedGame(g) || have.has(g.id)) {
        skipped++;
        continue;
      }
      const keepStamp = g.updatedAt;
      if (this.save(g)) {
        g.updatedAt = keepStamp;
        added++;
        have.add(g.id);
      } else skipped++;
    }
    return { added, skipped };
  }
}

function browserStorage(): StorageLike | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined; // access can throw when site data is blocked
  }
}
