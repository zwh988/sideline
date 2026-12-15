// A chess clock: two sides' time, an increment, the side whose time runs.
// Pure: every call takes `now` (ms), so tests and the network code can drive it.
// Used by Sparring against the coach and by games against a friend.
import type { Color } from './game';

/** Base time and increment, in milliseconds. */
export interface TimeControl {
  base: number;
  inc: number;
}

export interface ClockPreset {
  id: string;
  label: string;
  tc: TimeControl;
}

const min = 60_000;
const sec = 1000;

/** The base times offered (minutes) and the increments (seconds added per move), chosen apart. */
export const BASE_MINUTES = [1, 3, 5, 10, 15, 30, 60];
export const INC_SECONDS = [0, 1, 2, 3, 5, 10, 20];
/** The usual online game (Chess.com's default): 10 minutes, nothing added. */
export const DEFAULT_CLOCK_ID = '10+0';

/** "10 min", or "3 | 2" with an increment. */
export const clockLabel = (minutes: number, seconds: number): string => (seconds ? `${minutes} | ${seconds}` : `${minutes} min`);

/** A time control from its id, "minutes+seconds" ("10+0", "3+2"); only the offered values. */
export function presetById(id: string | undefined): ClockPreset | undefined {
  const m = /^(\d+)\+(\d+)$/.exec(id ?? '');
  if (!m) return undefined;
  const [b, i] = [Number(m[1]), Number(m[2])];
  if (!BASE_MINUTES.includes(b) || !INC_SECONDS.includes(i)) return undefined;
  return { id: `${b}+${i}`, label: clockLabel(b, i), tc: { base: b * min, inc: i * sec } };
}

/** Every offered time control (base × increment). */
export const CLOCK_PRESETS: ClockPreset[] = BASE_MINUTES.flatMap((b) => INC_SECONDS.map((i) => presetById(`${b}+${i}`)!));

/** PGN TimeControl tag: "600+5" (seconds). */
export function pgnTimeControl(tc: TimeControl): string {
  return `${Math.round(tc.base / 1000)}+${Math.round(tc.inc / 1000)}`;
}

/** The clock's state, to save with a game and restore after a reload. */
export interface ClockSnapshot {
  tc: TimeControl;
  white: number;
  black: number;
  /** The side whose time runs, or null when stopped. */
  running: Color | null;
  /** When the running side's time last started (ms). */
  since: number;
}

const other = (c: Color): Color => (c === 'white' ? 'black' : 'white');

export class ChessClock {
  readonly tc: TimeControl;
  private left: Record<Color, number>;
  private runningSide: Color | null = null;
  private since = 0;
  /** The side that was running when paused, to resume it. */
  private pausedSide: Color | null = null;

  constructor(tc: TimeControl) {
    this.tc = tc;
    this.left = { white: tc.base, black: tc.base };
  }

  static restore(s: ClockSnapshot): ChessClock {
    const c = new ChessClock(s.tc);
    c.left = { white: s.white, black: s.black };
    c.runningSide = s.running;
    c.since = s.since;
    return c;
  }

  snapshot(): ClockSnapshot {
    return { tc: this.tc, white: this.left.white, black: this.left.black, running: this.runningSide, since: this.since };
  }

  get running(): Color | null {
    return this.runningSide;
  }

  get paused(): boolean {
    return this.pausedSide !== null;
  }

  /** Time left for a side at `now` (never below 0). */
  timeLeft(side: Color, now: number): number {
    const base = this.left[side];
    if (this.runningSide !== side) return Math.max(0, base);
    return Math.max(0, base - (now - this.since));
  }

  /** Starts a side's time (the first move of a game, or after a stop). */
  start(side: Color, now: number): void {
    this.settle(now);
    this.pausedSide = null;
    this.runningSide = side;
    this.since = now;
  }

  /**
   * The running side made its move: its time stops, it gets the increment, and the other side's time starts.
   * Returns the mover's time left after the increment.
   */
  press(now: number): number {
    const mover = this.runningSide;
    if (!mover) return 0;
    this.settle(now);
    this.left[mover] += this.tc.inc;
    this.runningSide = other(mover);
    this.since = now;
    return this.left[mover];
  }

  /** Stops both sides' time (game over). */
  stop(now: number): void {
    this.settle(now);
    this.runningSide = null;
    this.pausedSide = null;
  }

  /** Stops the time for a while (the app went to the background); `resume` starts the same side again. */
  pause(now: number): void {
    if (!this.runningSide) return;
    this.settle(now);
    this.pausedSide = this.runningSide;
    this.runningSide = null;
  }

  resume(now: number): void {
    if (!this.pausedSide) return;
    this.runningSide = this.pausedSide;
    this.pausedSide = null;
    this.since = now;
  }

  /** Sets a side's time (a takeback restores the time from before the move). */
  set(side: Color, ms: number, now: number): void {
    this.settle(now);
    this.left[side] = ms;
  }

  /** The side whose time ran out, if any. */
  flagged(now: number): Color | undefined {
    for (const side of ['white', 'black'] as const) if (this.timeLeft(side, now) <= 0) return side;
    return undefined;
  }

  /** Books the running side's used time into its total. */
  private settle(now: number): void {
    const side = this.runningSide;
    if (!side) return;
    this.left[side] = Math.max(0, this.left[side] - (now - this.since));
    this.since = now;
  }
}

/**
 * A clock's face: "5:03", "1:02:00" over an hour, and tenths under 20 seconds ("0:08.4"),
 * when every tenth starts to count.
 */
export function formatClock(ms: number): string {
  const t = Math.max(0, ms);
  if (t < 20_000) {
    const tenths = Math.floor(t / 100);
    return `0:${String(Math.floor(tenths / 10)).padStart(2, '0')}.${tenths % 10}`;
  }
  const total = Math.ceil(t / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
