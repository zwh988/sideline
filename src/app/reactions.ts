import type { Mood } from '../coach/coach';
import type { FxTier } from './labelfx';

/** The labels the coach reacts to in Review (the board animates the rest on its own). */
export type ReactTier = Extract<FxTier, 'brilliant' | 'great' | 'blunder'>;

/** Small things that fly out of the coach's face: drawn shapes, not character art. */
export type Prop = 'sparkles' | 'confetti' | 'hearts' | 'puff' | 'star' | 'drops';

/**
 * A coach's reaction to a label in Review: faces in order (each from a time in ms), a motion of the whole
 * portrait (`.react-<motion>` in style.css), maybe a prop, and how long it lasts before the face goes back.
 * Made from the five portraits every coach has; new art (PLAN R.2) adds moods here, not code.
 */
export interface Reaction {
  faces: [Mood, number][];
  motion: string;
  prop?: Prop;
  ms: number;
}

/** In character (docs/COACHES.md): Beans hypes, Cheese barely moves, Jimmeny is loud, Kelpie comforts,
 *  Oscar is proper, Mortimer has seen it all and gives gold stars. */
export const REACTIONS: Record<string, Record<ReactTier, Reaction>> = {
  coach1: {
    brilliant: { faces: [['surprised', 0], ['pleased', 450]], motion: 'double-hop', prop: 'sparkles', ms: 1700 },
    great: { faces: [['pleased', 0]], motion: 'hop', ms: 900 },
    blunder: { faces: [['surprised', 0], ['neutral', 900]], motion: 'flinch-bounce', ms: 1300 },
  },
  coach2: {
    brilliant: { faces: [['surprised', 0], ['pleased', 900]], motion: 'lean-nod', ms: 1800 },
    great: { faces: [['pleased', 0]], motion: 'nod', ms: 900 },
    blunder: { faces: [['concerned', 0]], motion: 'lean-back', ms: 1400 },
  },
  coach3: {
    brilliant: { faces: [['pleased', 0]], motion: 'hard-shake', prop: 'confetti', ms: 1700 },
    great: { faces: [['pleased', 0]], motion: 'shake', ms: 800 },
    blunder: { faces: [['surprised', 0]], motion: 'recoil', ms: 1300 },
  },
  coach4: {
    brilliant: { faces: [['pleased', 0]], motion: 'wiggle', prop: 'hearts', ms: 1800 },
    great: { faces: [['pleased', 0]], motion: 'wiggle-small', ms: 900 },
    blunder: { faces: [['concerned', 0]], motion: 'comfort', ms: 1500 },
  },
  coach5: {
    brilliant: { faces: [['surprised', 0], ['pleased', 800]], motion: 'rise', prop: 'puff', ms: 1700 },
    great: { faces: [['pleased', 0]], motion: 'rise-small', ms: 900 },
    blunder: { faces: [['surprised', 0], ['concerned', 500]], motion: 'jolt', prop: 'drops', ms: 1400 },
  },
  coach6: {
    brilliant: { faces: [['pleased', 0]], motion: 'nod', prop: 'star', ms: 1800 },
    great: { faces: [['pleased', 0]], motion: 'nod', ms: 900 },
    blunder: { faces: [['thinking', 0]], motion: 'head-shake', ms: 1500 },
  },
};

export const reactionOf = (coach: string, tier: FxTier): Reaction | undefined =>
  tier === 'brilliant' || tier === 'great' || tier === 'blunder' ? REACTIONS[coach]?.[tier] : undefined;

const SPARK = '<path d="M12 2 L14.6 9.4 L22 12 L14.6 14.6 L12 22 L9.4 14.6 L2 12 L9.4 9.4Z"/>';
const HEART = '<path d="M12 21 C4 15 2 11 2 8 a5 5 0 0 1 10-1 a5 5 0 0 1 10 1 c0 3-2 7-10 13z"/>';
const STAR = '<path d="M12 1.5 L15.1 8.3 L22.5 9.1 L17 14.1 L18.5 21.4 L12 17.7 L5.5 21.4 L7 14.1 L1.5 9.1 L8.9 8.3Z"/>';
const PUFF = '<circle cx="12" cy="12" r="9"/>';
const DROP = '<path d="M12 2 C9 8 6 11 6 15 a6 6 0 0 0 12 0 c0-4-3-7-6-13z"/>';
const CONFETTI = '<rect x="7" y="3" width="10" height="18" rx="2"/>';

/** How many of each prop fly out, and the shape. */
const PROPS: Record<Prop, { n: number; svg: string }> = {
  sparkles: { n: 10, svg: SPARK },
  confetti: { n: 14, svg: CONFETTI },
  hearts: { n: 6, svg: HEART },
  puff: { n: 7, svg: PUFF },
  star: { n: 1, svg: STAR },
  drops: { n: 2, svg: DROP },
};

/** The prop's pieces for the overlay over the portrait; each knows its index and angle (CSS does the flight). */
export function propHtml(prop: Prop): string {
  const { n, svg } = PROPS[prop];
  return Array.from({ length: n }, (_, i) => {
    const angle = Math.round((360 / n) * i + (i % 2 ? 12 : 0));
    return `<svg class="rp rp-${prop}" style="--i:${i};--a:${angle}deg" viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>`;
  }).join('');
}
