import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { endsInMate, momentWords } from './reviewwords';
import type { Moment } from './coach';

// From the user's review (2026-11-30): Black, far ahead, plays ...Bf1?? and White mates with Rxe8#
// (the knight on b8 blocks the a8 rook, the f7-g7-h7 pawns box the king in).
const FEN = 'rn2r1k1/pp3ppp/2p5/8/1P1N4/8/2P1b1PP/4R1K1 b - - 0 30';
const blunder: Moment = { kind: 'their-blunder', fen: FEN, played: 'e2f1', better: 'e8e1', lossCp: 91000, line: ['e1e8'] };
const ctx = () => ({ startFen: FEN, me: 'w' as const, seen: new Set<never>() });

describe('their-blunder words', () => {
  it('the position is legal and Rxe8 is mate after Bf1', () => {
    const c = new Chess(FEN);
    c.move('Bf1');
    expect(endsInMate(c.fen(), ['e1e8'])).toBe(true);
  });

  it('a blunder that allows mate says so, not a pawn count', () => {
    const { text } = momentWords(blunder, 1, ctx());
    expect(text).toContain('allowed checkmate');
    expect(text).not.toContain('pawns worse');
  });

  it('folded into a found reply, it points at the next move', () => {
    const { text } = momentWords({ ...blunder, answered: 'found' }, 1, ctx());
    expect(text).toContain('You found the answer on your next move');
    expect(text).toContain('Rxe8');
    expect(text).not.toContain('could have punished');
  });

  it('folded into a missed reply, it gives the answer and points at the next move', () => {
    const { text } = momentWords({ ...blunder, answered: 'missed' }, 1, ctx());
    expect(text).toContain('The answer was');
    expect(text).toContain('next move is the moment');
  });
});
