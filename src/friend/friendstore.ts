// This phone's friend games (localStorage): enough to list them ("your move" first) and reopen one,
// plus the last state this phone published, so a rejoin never goes back even if relays lost it.
import type { StorageLike } from '../app/store';
import type { Color } from '../app/game';
import type { FriendResult, FriendTC, Seat, SeatState } from './protocol';

const KEY = 'sideline.friend.games';
/** Finished games beyond this many are dropped (oldest first). */
export const MAX_FRIEND_GAMES = 200;

export interface FriendEntry {
  code: string;
  gid: string;
  seat: Seat;
  myColor: Color;
  tc: FriendTC;
  opponent: string;
  /** When the game was made (ms). */
  created: number;
  /** Last change seen (ms). */
  updated: number;
  /** Plies played. */
  plies: number;
  myTurn: boolean;
  /** Daily games: when the side to move runs out of time. */
  deadline?: number;
  result?: FriendResult;
  finished: boolean;
  /** The last state this phone published for its seat. */
  own?: SeatState;
}

export class FriendStore {
  constructor(private readonly storage: StorageLike | undefined = browserStorage()) {}

  private read(): FriendEntry[] {
    try {
      const raw = this.storage?.getItem(KEY);
      const list = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(list) ? list.filter((e): e is FriendEntry => !!e && typeof e.gid === 'string' && typeof e.code === 'string') : [];
    } catch {
      return [];
    }
  }

  private write(list: FriendEntry[]): void {
    const finished = list.filter((e) => e.finished).sort((a, b) => b.updated - a.updated);
    const keep = new Set(finished.slice(0, MAX_FRIEND_GAMES).map((e) => e.gid));
    const out = list.filter((e) => !e.finished || keep.has(e.gid));
    try {
      this.storage?.setItem(KEY, JSON.stringify(out));
    } catch {
      // storage full or blocked: the list isn't kept this time
    }
  }

  /** Games in progress first (your move first, then the nearest deadline), then finished ones, newest first. */
  list(): FriendEntry[] {
    return this.read().sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? 1 : -1;
      if (!a.finished) {
        if (a.myTurn !== b.myTurn) return a.myTurn ? -1 : 1;
        const da = a.deadline ?? Infinity;
        const db = b.deadline ?? Infinity;
        if (da !== db) return da - db;
      }
      return b.updated - a.updated;
    });
  }

  get(gid: string): FriendEntry | undefined {
    return this.read().find((e) => e.gid === gid);
  }

  /** The newest game in a room (to reopen by code). */
  latestInRoom(code: string): FriendEntry | undefined {
    return this.read()
      .filter((e) => e.code === code)
      .sort((a, b) => b.created - a.created)[0];
  }

  /** Adds or updates a game (fields given replace the stored ones). */
  upsert(e: Partial<FriendEntry> & Pick<FriendEntry, 'gid'>): void {
    const list = this.read();
    const i = list.findIndex((x) => x.gid === e.gid);
    if (i >= 0) list[i] = { ...list[i], ...e };
    else if (isComplete(e)) list.push(e);
    else return;
    this.write(list);
  }

  remove(gid: string): void {
    this.write(this.read().filter((e) => e.gid !== gid));
  }

  /** Games where it's this phone's move. */
  myMoveCount(): number {
    return this.read().filter((e) => !e.finished && e.myTurn).length;
  }
}

function isComplete(e: Partial<FriendEntry>): e is FriendEntry {
  return !!(e.gid && e.code && e.seat && e.myColor && e.tc && typeof e.created === 'number');
}

function browserStorage(): StorageLike | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
