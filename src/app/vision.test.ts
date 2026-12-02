import { describe, expect, it } from 'vitest';
import { ROUND_SIZE, SQUARES, VisionResults, VisionRound, better, formatTime, makeQuestions, type VisionResult } from './vision';
import type { StorageLike } from './store';

class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

/** A repeatable random source. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
}

const res = (o: Partial<VisionResult>): VisionResult => ({ drill: 'find', side: 'white', right: 15, total: 20, ms: 60_000, at: 1, ...o });

describe('board vision questions', () => {
  it('has 64 squares from a1 to h8', () => {
    expect(SQUARES).toHaveLength(64);
    expect(new Set(SQUARES).size).toBe(64);
    expect(SQUARES[0]).toBe('a1');
    expect(SQUARES[63]).toBe('h8');
  });

  it('makes a round of 20, never the same square twice in a row', () => {
    const qs = makeQuestions('white', ROUND_SIZE, seeded(7));
    expect(qs).toHaveLength(20);
    for (let i = 1; i < qs.length; i++) expect(qs[i].square).not.toBe(qs[i - 1].square);
    expect(qs.every((q) => SQUARES.includes(q.square) && q.orientation === 'white')).toBe(true);
  });

  it('keeps Black orientation for Black, mixes both for mixed', () => {
    expect(makeQuestions('black', 20, seeded(3)).every((q) => q.orientation === 'black')).toBe(true);
    const mixed = new Set(makeQuestions('mixed', 40, seeded(5)).map((q) => q.orientation));
    expect(mixed).toEqual(new Set(['white', 'black']));
  });
});

describe('a round', () => {
  it('scores answers, ends after the last, and measures its time', () => {
    const qs = [{ square: 'e4', orientation: 'white' as const }, { square: 'h7', orientation: 'black' as const }];
    const r = new VisionRound('name', 'mixed', qs, 1000);
    expect(r.current?.square).toBe('e4');
    expect(r.answer('e4', 2000)?.right).toBe(true);
    expect(r.done).toBe(false);
    expect(r.answer('a2', 9000)?.right).toBe(false);
    expect(r.done).toBe(true);
    expect(r.answer('h7')).toBeUndefined();
    expect(r.right).toBe(1);
    expect(r.elapsed(99_999)).toBe(8000);
    expect(r.result()).toMatchObject({ drill: 'name', side: 'mixed', right: 1, total: 2, ms: 8000, at: 9000 });
  });
});

describe('results', () => {
  it('ranks by squares right, then by time', () => {
    expect(better(res({ right: 16 }), res({ right: 15, ms: 1 }))).toBe(true);
    expect(better(res({ ms: 50_000 }), res({ ms: 60_000 }))).toBe(true);
    expect(better(res({ ms: 70_000 }), res({}))).toBe(false);
    expect(better(res({}), undefined)).toBe(true);
  });

  it('keeps bests per drill and side, on the device', () => {
    const storage = new MemoryStorage();
    const v = new VisionResults(storage);
    expect(v.add(res({ at: 1 }))).toBe(true);
    expect(v.add(res({ at: 2, ms: 80_000 }))).toBe(false);
    expect(v.add(res({ at: 3, side: 'black', right: 10 }))).toBe(true); // a side of its own
    expect(v.add(res({ at: 4, right: 20, ms: 90_000 }))).toBe(true);
    const again = new VisionResults(storage);
    expect(again.best('find', 'white')?.at).toBe(4);
    expect(again.best('find', 'black')?.right).toBe(10);
    expect(again.best('name', 'white')).toBeUndefined();
  });

  it('restores a backup without duplicates and ignores damaged records', () => {
    const v = new VisionResults(new MemoryStorage());
    v.add(res({ at: 1 }));
    expect(v.importAll([res({ at: 1 }), res({ at: 2 }), { drill: 'x' }, null])).toBe(1);
    expect(v.all()).toHaveLength(2);
    expect(v.importAll('nope')).toBe(0);
  });

  it('formats a time', () => {
    expect(formatTime(42_400)).toBe('42 s');
    expect(formatTime(67_000)).toBe('1:07');
  });
});
