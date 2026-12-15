import { describe, expect, it } from 'vitest';
import { boxShapes, boxStep, boxWords, kingBox } from './kingbox';

describe('kingBox', () => {
  it('lists the squares a king can go to, and knows a boxed king that is not in check', () => {
    // Black Ka8, White Qb6: a7, b7 and b8 are all covered (stalemate with Black to move)
    const box = kingBox('k7/8/1Q6/8/8/8/8/7K b - - 0 1', 'b')!;
    expect(box.king).toBe('a8');
    expect(box.squares).toEqual([]);
    expect(box.check).toBe(false);
    expect(box.noMoves).toBe(true);
  });

  it('counts for the side not to move as if it were its move', () => {
    // Black Kd5, White Qa1 (covers d4 and e5): six squares, counted with White to move
    expect(kingBox('8/8/8/3k4/8/8/8/Q6K w - - 0 1', 'b')!.squares.sort()).toEqual(['c4', 'c5', 'c6', 'd6', 'e4', 'e6']);
  });
});

describe('boxStep', () => {
  it('finds the squares the moved piece took', () => {
    // 1.Qa4: the queen now covers c4, d4, e4 (rank) and c6 (diagonal); e5 opens up again
    const step = boxStep('8/8/8/3k4/8/8/8/Q6K w - - 0 1', 'a1a4', 'b')!;
    expect(step.box.squares.sort()).toEqual(['c5', 'd6', 'e5', 'e6']);
    expect(step.taken.sort()).toEqual(['c4', 'c6', 'e4']);
    expect(step.from).toBe('a4');
    expect(boxWords(step, 'b', 'b', false)).toBe("That takes c4, c6 and e4. Black's king has 4 squares left.");
  });

  it('counts a square behind the king on the checking line as taken', () => {
    // 1.Ra5+ against Ke5: d5 and f5 (behind the king) are taken
    const step = boxStep('8/8/8/4k3/8/8/8/R6K w - - 0 1', 'a1a5', 'b')!;
    expect(step.taken.sort()).toEqual(['d5', 'f5']);
    expect(step.box.check).toBe(true);
    expect(boxWords(step, 'b', 'b', false)).toBe("That takes d5 and f5. Black's king has 6 squares left, and it is in check.");
    expect(boxShapes(step)).toContainEqual({ orig: 'e5', brush: 'red' });
  });

  it('takes nothing on the boxed side’s own move, and warns of stalemate', () => {
    // White Qb6 against Kb8; 1...Ka8 (a8 isn't covered): now a7, b7 and b8 are, with White to move
    const step = boxStep('1k6/8/1Q6/8/8/8/8/7K b - - 0 1', 'b8a8', 'b');
    expect(step!.taken).toEqual([]);
    expect(step!.box.noMoves).toBe(true);
    expect(boxWords(step!, 'b', 'w', false)).toBe("Black's king has no squares left. White's next move must give check or free a square, or it's stalemate.");
    expect(boxShapes(step!)).toContainEqual({ orig: 'a8', brush: 'yellow' });
  });

  it('says checkmate at mate', () => {
    // Ka8 against Kb6 and Qh7: 1.Qb7# (the queen is guarded by the king)
    const step = boxStep('k7/7Q/1K6/8/8/8/8/8 w - - 0 1', 'h7b7', 'b')!;
    expect(step.box.squares).toEqual([]);
    expect(step.box.check).toBe(true);
    expect(boxWords(step, 'b', 'b', true)).toBe("Checkmate: Black's king has no squares and is in check.");
  });
});
