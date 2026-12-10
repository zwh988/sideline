import type { MoveLabel } from '../coach/movelabels';

/**
 * How big a move label's entrance is on the board in Review. Most moves get none (the badge only pops);
 * the rare and the costly get more: Brilliant the most, then Blunder, then Great, then the smaller losses.
 */
export type FxTier = 'small' | 'great' | 'blunder' | 'brilliant';

const TIERS: Partial<Record<MoveLabel, FxTier>> = {
  inaccuracy: 'small',
  mistake: 'small',
  overlooked: 'small',
  great: 'great',
  blunder: 'blunder',
  brilliant: 'brilliant',
};

export const fxTier = (label: MoveLabel): FxTier | undefined => TIERS[label];

/** A four-point sparkle centred on the square (the square is 100 × 100). */
const SPARK = 'M50 41 L52.6 47.4 L59 50 L52.6 52.6 L50 59 L47.4 52.6 L41 50 L47.4 47.4Z';

/**
 * The effect drawn under the badge, in chessground's custom-svg units (one square is 0–100).
 * Only shapes and classes: the motion is in style.css (`.lab-fx`), off under reduced motion.
 */
export function fxSvg(tier: FxTier, colour: string): string {
  const ring = (n: number, width: number) =>
    `<circle class="fx-ring fx-ring${n}" cx="50" cy="50" r="38" fill="none" stroke="${colour}" stroke-width="${width}"/>`;
  const flash = `<rect class="fx-flash" x="0" y="0" width="100" height="100" fill="${colour}"/>`;
  switch (tier) {
    case 'small':
      return '';
    case 'great':
      return `<g class="lab-fx fx-great">${flash}${ring(1, 6)}</g>`;
    case 'blunder':
      return `<g class="lab-fx fx-blunder">${flash}${ring(1, 9)}${ring(2, 6)}</g>`;
    case 'brilliant': {
      const sparks = Array.from({ length: 12 }, (_, i) =>
        `<g transform="rotate(${i * 30} 50 50)"><path class="fx-spark${i % 2 ? ' fx-far' : ''}" d="${SPARK}" fill="${colour}"/></g>`,
      ).join('');
      return `<g class="lab-fx fx-brilliant">${flash}${ring(1, 8)}${ring(2, 6)}${ring(3, 4)}${sparks}</g>`;
    }
  }
}

/** How long a label must stay on screen to count as seen: stepping past it faster leaves its entrance for later. */
export const SEEN_MS = 700;

/**
 * Plays each label's entrance once per review: the first time its move is shown, and again only if it was
 * stepped past before it could be seen. A re-render on the same move keeps the same answer, so the effect
 * is not cut off.
 */
export class FxOnce {
  private seen = new Set<string>();
  private cur?: { key: string; at: number };
  /** Whether the last `play` came to a new move (not a re-render on the same one). */
  arrived = false;

  play(key: string, now: number): boolean {
    this.arrived = this.cur?.key !== key;
    if (this.arrived) {
      this.leave(now);
      this.cur = { key, at: now };
    }
    return !this.seen.has(key);
  }

  /** A move picked on purpose (tapped in the list, a moment, the graph): its entrance plays again. */
  replay(key: string): void {
    this.seen.delete(key);
    if (this.cur?.key === key) this.cur = undefined;
  }

  /** The shown move goes away (another move, or Review closes). */
  leave(now: number): void {
    if (this.cur && now - this.cur.at >= SEEN_MS) this.seen.add(this.cur.key);
    this.cur = undefined;
  }
}
