import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { ROUND_SIZE, SQUARES, VisionResults, VisionRound, better, disambiguated, expected, formatTime, makeMakeQuestions, makeMoveQuestions, makeQuestions, passes, targetMs, type VisionResult } from './vision';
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

describe('Moves and coach stages (Dec 4)', () => {
  // Real positions: the start, and 1.e4 e5 2.Nf3 Nc6 (both legal, hand-checked).
  const FENS = ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'];

  it('a moves question is a legal move from a given position, answered as piece + square', () => {
    const qs = makeMoveQuestions('white', FENS, 30, seeded(11));
    expect(qs).toHaveLength(30);
    for (const q of qs) {
      expect(FENS).toContain(q.move!.fen);
      const c = new Chess(q.move!.fen);
      const m = c.move(q.move!.san);
      expect(m.to).toBe(q.square);
      expect(m.piece).toBe(q.move!.piece);
      expect(expected(q)).toBe(m.piece + m.to);
    }
    const r = new VisionRound('moves', 'white', qs.slice(0, 1), 0, 2);
    expect(r.answer(expected(qs[0]))?.right).toBe(true);
    expect(r.result().level).toBe(2);
  });

  it('a stage passes with 18 of 20 inside its target; targets shrink up the ladder', () => {
    expect(targetMs('find', 1)).toBe(80_000); // Beans: 4 s a square
    expect(targetMs('moves', 6)).toBe(60_000); // Mortimer: 3 s a move
    expect(targetMs('find', 6)).toBeLessThan(targetMs('find', 1));
    expect(passes(res({ level: 1, right: 18, ms: 80_000 }))).toBe(true);
    expect(passes(res({ level: 1, right: 17, ms: 10_000 }))).toBe(false);
    expect(passes(res({ level: 6, right: 20, ms: 31_000 }))).toBe(false); // 1.5 s × 20 = 30 s
    expect(passes(res({ right: 20, ms: 1 }))).toBe(false); // no stage: an old round
    const v = new VisionResults(new MemoryStorage());
    v.add(res({ level: 3, right: 19, ms: 50_000 }));
    expect(v.passed('find', 3)).toBe(true);
    expect(v.passed('find', 4)).toBe(false);
    expect(v.passed('moves', 3)).toBe(false);
  });
});

describe('Make the move', () => {
  // 1.d4 and Nf3 played: both knights reach d2 (Nbd2, Nfd2). White to move.
  const twoKnights = 'rnbqkbnr/ppp1pppp/8/3p4/3P4/5N2/PPP1PPPP/RNBQKB1R w KQkq - 0 1';
  // 1.e4 d5 with Black to move (a legal position for the drill: chess.js accepts it)
  const blackToMove = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'.replace(' w ', ' b ');

  it('tells a move that names its piece', () => {
    expect(disambiguated('Nbd2')).toBe(true);
    expect(disambiguated('R1e7')).toBe(true);
    expect(disambiguated('Nf3')).toBe(false);
    expect(disambiguated('exd5')).toBe(false);
    expect(disambiguated('O-O')).toBe(false);
  });

  it('asks moves written in notation, from the side to move, often the ones that name the piece', () => {
    const qs = makeMakeQuestions('mixed', [twoKnights], 5, () => 0.1);
    expect(qs).toHaveLength(5);
    for (const q of qs) {
      expect(q.make).toBe(true);
      expect(q.orientation).toBe('white');
      expect(disambiguated(q.move!.san)).toBe(true); // rand 0.1 < 0.4: from the named ones
      expect(['b1d2', 'f3d2']).toContain(expected(q));
      expect(new Chess(twoKnights).move(q.move!.san)).toBeTruthy();
    }
  });

  it('keeps to the side picked, and scores the squares played', () => {
    const qs = makeMakeQuestions('black', [twoKnights, blackToMove], 3, () => 0.7);
    for (const q of qs) {
      expect(q.move!.fen).toBe(blackToMove);
      expect(q.orientation).toBe('black');
    }
    const round = new VisionRound('make', 'black', qs, 0, 2);
    expect(round.answer(expected(qs[0]))!.right).toBe(true);
    expect(round.answer('a7a6' === expected(qs[1]) ? 'h7h6' : 'a7a6')!.right).toBe(false);
    expect(targetMs('make', 2)).toBe(targetMs('moves', 2));
  });
});
