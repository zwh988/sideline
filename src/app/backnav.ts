/**
 * The phone's back button inside the app (PWA and browser). The screen works out how deep the player is
 * (`depth`: how many back presses lead to the Play screen with nothing open) and how to go up one level
 * (`step`). This keeps one history entry per level above the page's own entry: deeper pushes entries,
 * leaving a level through the app's own buttons takes them off again (`history.go`), and a back press
 * (`popstate`) runs `step`. On the base entry (depth 0) back is the browser's own: it leaves the app.
 *
 * Entries carry `{ sidelineDepth: n }` and keep the URL as it is (no hash, no query added).
 */

export interface BackHistory {
  readonly state: unknown;
  pushState(data: unknown, unused: string): void;
  go(delta: number): void;
}

export interface BackWindow {
  addEventListener(type: 'popstate', listener: () => void): void;
  setTimeout(handler: () => void, ms: number): number;
  clearTimeout(id: number): void;
}

const KEY = 'sidelineDepth';

export function entryDepth(state: unknown): number {
  const n = state && typeof state === 'object' ? (state as Record<string, unknown>)[KEY] : undefined;
  return typeof n === 'number' && n > 0 ? n : 0;
}

export class BackNav {
  /** The level of the history entry we are on (0: the page's own). */
  private index: number;
  /** A `history.go` of ours is under way: its popstate is not a back press. */
  private trimming = false;
  /** Changes in progress (a back step, a game loading): the levels settle when they are done. */
  private holds = 0;
  private timer = 0;

  constructor(
    private depth: () => number,
    private step: () => void | Promise<void>,
    private h: BackHistory = history,
    private w: BackWindow = window,
  ) {
    this.index = entryDepth(h.state);
    w.addEventListener('popstate', () => void this.onPop());
  }

  /** Something may have opened or closed: lines the history up with the screen once things settle. */
  changed(): void {
    this.w.clearTimeout(this.timer);
    this.timer = this.w.setTimeout(() => this.settle(), 0);
  }

  /** Runs `work` with the history left alone until it ends (its in-between states are not levels). */
  async hold<T>(work: () => Promise<T>): Promise<T> {
    this.holds++;
    try {
      return await work();
    } finally {
      this.holds--;
      this.changed();
    }
  }

  /** The entry level now (for tests and checks in the console). */
  get level(): number {
    return this.index;
  }

  private settle(): void {
    if (this.holds || this.trimming) return;
    const want = this.depth();
    if (want > this.index) {
      for (let i = this.index + 1; i <= want; i++) this.h.pushState({ [KEY]: i }, '');
      this.index = want;
    } else if (want < this.index) {
      this.trimming = true;
      this.h.go(want - this.index);
    }
  }

  private async onPop(): Promise<void> {
    const at = entryDepth(this.h.state);
    if (this.trimming) {
      this.trimming = false;
      this.index = at;
      return this.changed();
    }
    const back = at < this.index;
    this.index = at;
    if (!back) return this.changed(); // forward: settle takes the extra entries off again
    // One press, one level up (several quick presses each come as their own popstate).
    if (this.depth() > at) await this.hold(async () => this.step());
    else this.changed();
  }
}
