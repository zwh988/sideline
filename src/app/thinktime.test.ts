import { describe, expect, it } from 'vitest';
import { coachThinkMs } from './thinktime';

/** A repeatable random source. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

const base = { inc: 5_000, recapture: false, legalMoves: 30, random: () => 0.5 };

describe('coachThinkMs', () => {
  it('moves quickly in the opening and takes longer in the middlegame (10 | 5)', () => {
    const opening = coachThinkMs({ ...base, left: 600_000, ply: 2 });
    const middle = coachThinkMs({ ...base, left: 450_000, ply: 30 });
    expect(opening).toBeLessThan(5_000);
    expect(middle).toBeGreaterThan(opening);
    expect(middle).toBeGreaterThan(4_000);
    expect(middle).toBeLessThan(20_000);
  });

  it('recaptures and forced moves come fast', () => {
    const normal = coachThinkMs({ ...base, left: 300_000, ply: 30 });
    expect(coachThinkMs({ ...base, left: 300_000, ply: 30, recapture: true })).toBeLessThan(normal / 2);
    expect(coachThinkMs({ ...base, left: 300_000, ply: 30, legalMoves: 1 })).toBeLessThanOrEqual(700);
  });

  it('plays fast in time trouble and never thinks longer than a slice of its time', () => {
    expect(coachThinkMs({ ...base, inc: 0, left: 10_000, ply: 80 })).toBeLessThanOrEqual(10_000 / 15);
    for (let i = 0; i < 200; i++) {
      const r = seeded(i);
      const ms = coachThinkMs({ ...base, left: 60_000, ply: 40, random: r });
      expect(ms).toBeLessThanOrEqual(60_000 / 8);
    }
  });

  it('never loses on time over long games, even at one minute with no increment', () => {
    for (const [left0, inc] of [
      [60_000, 0],
      [180_000, 2_000],
      [600_000, 5_000],
    ]) {
      const random = seeded(left0 + inc);
      let left = left0;
      for (let ply = 1; ply < 300; ply += 2) {
        left -= coachThinkMs({ left, inc, ply, legalMoves: 25, recapture: false, random });
        expect(left).toBeGreaterThan(0);
        left += inc;
      }
    }
  });
});
