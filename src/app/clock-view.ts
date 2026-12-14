// The two clock faces by the board: the bottom one is the side at the bottom of the board
// (they follow a flip). The source decides the times (a ChessClock against the coach, the
// friend game's view against a friend); this only draws them, ten times a second.
import type { Color } from './game';
import { formatClock } from './clock';

export interface ClockFace {
  white: number;
  black: number;
  running: Color | null;
  paused?: boolean;
}

export class ClockView {
  private timer?: number;
  private source?: (now: number) => ClockFace | undefined;
  private orientation: () => Color = () => 'white';
  private onTick?: (now: number) => void;

  constructor(
    private top: HTMLElement,
    private bottom: HTMLElement,
  ) {}

  /** Shows the clocks; `onTick` runs on every tick (flag checks). */
  show(source: (now: number) => ClockFace | undefined, orientation: () => Color, onTick?: (now: number) => void): void {
    this.source = source;
    this.orientation = orientation;
    this.onTick = onTick;
    window.clearInterval(this.timer);
    this.timer = window.setInterval(() => this.tick(), 100);
    this.tick();
  }

  hide(): void {
    window.clearInterval(this.timer);
    this.timer = undefined;
    this.source = undefined;
    this.onTick = undefined;
    this.top.hidden = this.bottom.hidden = true;
  }

  get shown(): boolean {
    return !!this.source;
  }

  /** Draws now (after a move, without waiting for the next tick). */
  tick(): void {
    const now = Date.now();
    this.onTick?.(now);
    const face = this.source?.(now);
    if (!face) {
      this.top.hidden = this.bottom.hidden = true;
      return;
    }
    const bottom = this.orientation();
    const top: Color = bottom === 'white' ? 'black' : 'white';
    this.draw(this.bottom, bottom, face);
    this.draw(this.top, top, face);
  }

  private draw(el: HTMLElement, side: Color, face: ClockFace): void {
    const ms = face[side];
    const text = formatClock(ms);
    el.hidden = false;
    if (el.textContent !== text) el.textContent = text;
    const running = face.running === side;
    el.classList.toggle('running', running);
    el.classList.toggle('paused', !!face.paused && !face.running);
    el.classList.toggle('low', ms < 20_000);
    el.classList.toggle('out', ms <= 0);
    el.setAttribute('aria-label', `${side === 'white' ? 'White' : 'Black'}'s clock: ${text}${running ? ', running' : ''}`);
  }
}
