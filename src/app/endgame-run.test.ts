import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import type { EndgameData } from './endgames';
import { EndgameSolved } from './endgames';
import { endWords, fastestMate, freshFen, goalWords, piecesOf, slipped, solvedWords, startVerdict, verdictOf, wonByMaterial, TIER_STUDIES } from './endgame-run';
import type { StorageLike } from './store';

const file = import.meta.glob<{ default: EndgameData }>('/public/endgames/practice.json', { eager: true });
const data = file['/public/endgames/practice.json'].default;
const study = (name: string) => data.studies.find((s) => s.name.includes(name))!;
const chapter = (name: string) => data.studies.flatMap((s) => s.chapters).find((c) => c.name === name)!;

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

describe('verdicts from engine numbers', () => {
  it('reads mates, clear scores and leaves the middle unclear', () => {
    expect(verdictOf(0, 5)).toBe('win');
    expect(verdictOf(0, -3)).toBe('loss');
    expect(verdictOf(900)).toBe('win');
    expect(verdictOf(-400)).toBe('loss');
    expect(verdictOf(12)).toBe('draw');
    expect(verdictOf(150)).toBe('unclear');
  });

  it('a slip is a win lost, or a draw lost; unclear never counts', () => {
    expect(slipped('win', 'win', 'draw')).toBe(true);
    expect(slipped('win', 'win', 'unclear')).toBe(false);
    expect(slipped('win', 'draw', 'draw')).toBe(false); // already gone: said once
    expect(slipped('draw', 'draw', 'loss')).toBe(true);
    expect(slipped('draw', 'draw', 'win')).toBe(false);
    expect(startVerdict('win')).toBe('win');
  });
});

describe('positions', () => {
  it('resets the move counters of an old FEN', () => {
    const f = freshFen('6k1/5N2/5K2/8/2B5/8/8/8 w - - 20 11');
    expect(f).toBe('6k1/5N2/5K2/8/2B5/8/8/8 w - - 0 1');
    new Chess(f);
  });

  it('counts pieces other than kings', () => {
    expect(piecesOf('8/8/3k4/8/8/4K3/8/Q6R w - - 0 1', 'w')).toEqual(['q', 'r']);
    expect(piecesOf('8/8/3k4/8/8/4K3/8/Q6R w - - 0 1', 'b')).toEqual([]);
  });

  it('a pawn ending is won when they have a bare king and you a queen, still winning', () => {
    const pawns = study('Key Squares');
    // After 1.c8=Q in 8/1kP1K3/... the black king is bare (hand-built from "Pawn on the 7th rank").
    const c = new Chess('8/1kP1K3/8/8/8/8/8/8 w - - 0 1');
    c.move('c8=Q+');
    expect(wonByMaterial(pawns, c.fen(), 'w', 'win')).toBe(true);
    expect(wonByMaterial(pawns, c.fen(), 'w', 'draw')).toBe(false);
    expect(wonByMaterial(study('Piece Checkmates I'), '8/8/3k4/8/8/4K3/8/4Q3 w - - 0 1', 'w', 'win')).toBe(false); // mates need the mate
  });

  it('fastest mate from tablebase plies, from the player\'s side', () => {
    expect(fastestMate(chapter('Queen and rook mate'))).toBe(3); // dtm 5, White to move
    expect(fastestMate(chapter('Rook mate'))).toBe(11); // dtm 21
    expect(fastestMate(chapter('Restricting the King to the Second Triangle'))).toBe(19); // dtm -38, Black to move
    expect(fastestMate(chapter('Rook pawn #2'))).toBeUndefined(); // a draw
  });
});

describe('the coach\'s words', () => {
  it('says the goal first, with the tablebase\'s numbers only', () => {
    expect(goalWords(study('Piece Checkmates I'), chapter('Rook mate'))).toContain('Best play mates in 11.');
    expect(goalWords(study('Key Squares'), chapter('Rook pawn #2'))).toContain('hold it');
  });

  it('a stalemate is a draw: a fail when winning, a solve when holding', () => {
    expect(endWords('win', false, false, 'stalemate', 'black')).toEqual({ text: 'Stalemate: Black has no legal move and is not in check, so it is a draw.', solved: false });
    // 8/8/8/8/8/1k6/p7/K7 w (Rook pawn #2 after 3.Ka1 a2): White to move, stalemated.
    expect(new Chess('8/8/8/8/8/1k6/p7/K7 w - - 0 4').isStalemate()).toBe(true);
    expect(endWords('draw', false, false, 'stalemate', 'white')).toEqual({ text: 'Stalemate: White has no legal move and is not in check, so it is a draw.', solved: true });
    expect(endWords('win', true, false, 'checkmate', 'black').solved).toBe(true);
  });

  it('compares the mate with best play', () => {
    expect(solvedWords({ mated: true, moves: 11, fastest: 11, clean: true })).toContain('as fast as best play');
    expect(solvedWords({ mated: true, moves: 14, fastest: 9, clean: false })).toContain('Best play mates in 9. Solved with help');
  });

  it('every tier recommends studies that exist', () => {
    const ids = new Set(data.studies.map((s) => s.id));
    for (const list of Object.values(TIER_STUDIES)) for (const id of list) expect(ids.has(id)).toBe(true);
  });
});

describe('solved positions', () => {
  it('keeps a clean solve clean and restores a backup', () => {
    const s = new EndgameSolved(new MemoryStorage());
    s.add('a', true, 1);
    s.add('a', false, 2);
    expect(s.all()).toEqual([{ id: 'a', at: 2, clean: true }]);
    expect(s.importAll([{ id: 'b', at: 3, clean: false }, { id: 'a', at: 1, clean: false }, 'x'])).toBe(1);
    expect(s.count(['a', 'b', 'c'])).toBe(2);
  });
});
