import { describe, expect, it } from 'vitest';
import { BackNav, type BackHistory, type BackWindow } from './backnav';

/** A browser history and timers run by hand: `go` and timers wait until `flush`. */
class FakeBrowser implements BackHistory, BackWindow {
  entries: unknown[] = [null];
  at = 0;
  private pops: (() => void)[] = [];
  private queue: (() => void)[] = [];
  left = false;
  get state(): unknown {
    return this.entries[this.at];
  }
  pushState(data: unknown): void {
    this.entries = this.entries.slice(0, this.at + 1);
    this.entries.push(data);
    this.at++;
  }
  go(delta: number): void {
    this.queue.push(() => this.traverse(delta));
  }
  /** The phone's back button. */
  back(): void {
    if (this.at === 0) this.left = true;
    else this.traverse(-1);
  }
  private traverse(delta: number): void {
    this.at += delta;
    for (const p of this.pops) p();
  }
  addEventListener(_type: 'popstate', listener: () => void): void {
    this.pops.push(listener);
  }
  setTimeout(handler: () => void): number {
    this.queue.push(handler);
    return this.queue.length;
  }
  clearTimeout(): void {}
  async flush(): Promise<void> {
    for (let i = 0; i < 20 && this.queue.length; i++) {
      const q = this.queue;
      this.queue = [];
      q.forEach((f) => f());
      await new Promise((r) => setTimeout(r, 0));
    }
  }
}

/** A screen as a stack of open levels; `step` closes the top one. */
function setup(guard = false) {
  const b = new FakeBrowser();
  const open: string[] = [];
  let guardSpent = false;
  const depth = () => open.length || (guard && !guardSpent ? 1 : 0);
  const nav = new BackNav(depth, () => {
    if (open.length) open.pop();
    else guardSpent = true;
  }, b, b);
  const go = async (change: () => void) => {
    change();
    nav.changed();
    await b.flush();
  };
  return { b, open, nav, go };
}

describe('BackNav', () => {
  it('pushes one entry per level and a back press closes one level', async () => {
    const { b, open, go } = setup();
    await go(() => open.push('train'));
    await go(() => open.push('puzzles'));
    expect(b.at).toBe(2);
    b.back();
    await b.flush();
    expect(open).toEqual(['train']);
    b.back();
    await b.flush();
    expect(open).toEqual([]);
    expect(b.at).toBe(0);
    b.back();
    expect(b.left).toBe(true);
  });

  it('closing through the app takes the entry off, so the next back press is not stale', async () => {
    const { b, open, go } = setup();
    await go(() => open.push('settings'));
    await go(() => open.pop()); // the Close button
    expect(b.at).toBe(0);
    await go(() => open.push('train'));
    await go(() => open.push('puzzles'));
    await go(() => open.pop()); // Back to Train
    expect(b.at).toBe(1);
    b.back();
    await b.flush();
    expect(open).toEqual([]);
    expect(b.at).toBe(0);
  });

  it('a sideways move (Settings to Friends) keeps one level', async () => {
    const { b, open, go } = setup();
    await go(() => open.push('settings'));
    await go(() => (open[0] = 'friends'));
    expect(b.at).toBe(1);
    b.back();
    await b.flush();
    expect(open).toEqual([]);
  });

  it('in-between states while a change is held are not levels', async () => {
    const { b, open, nav, go } = setup();
    await go(() => open.push('train', 'puzzles', 'puzzle'));
    expect(b.at).toBe(3);
    await nav.hold(async () => {
      open.length = 0; // the game loads underneath
      nav.changed();
      await new Promise((r) => setTimeout(r, 0));
      open.push('train', 'puzzles');
    });
    await b.flush();
    expect(b.at).toBe(2);
  });

  it('a live friend game catches the first back press on Play', async () => {
    const { b, go } = setup(true);
    await go(() => {});
    expect(b.at).toBe(1);
    b.back();
    await b.flush();
    expect(b.at).toBe(0);
    expect(b.left).toBe(false);
    b.back();
    expect(b.left).toBe(true);
  });
});
