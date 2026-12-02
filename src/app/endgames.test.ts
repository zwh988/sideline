import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { studyTitle, type EndgameData } from './endgames';

const file = import.meta.glob<{ default: EndgameData }>('/public/endgames/practice.json', { eager: true });
const data = file['/public/endgames/practice.json'].default;
const chapters = data.studies.flatMap((s) => s.chapters.map((c) => ({ s, c })));

describe('endgame data (Lichess Practice)', () => {
  it('has the agreed studies in Lichess order', () => {
    expect(data.studies.map(studyTitle)).toEqual([
      'Piece Checkmates I', 'Piece Checkmates II', 'Checkmating with a Knight and Bishop', 'Key Squares', 'Opposition',
      'Queen vs 7th-Rank Pawn', '7th-Rank Rook Pawn with a Passive Rook', 'Basic Rook Endgames', 'Intermediate Rook Endings', 'Practical Rook Endings',
    ]);
    expect(chapters.length).toBe(104);
  });

  it('every start is a legal position and every shown line is legal from it', () => {
    for (const { c } of chapters) {
      const chess = new Chess(c.fen);
      for (const san of c.line) chess.move(san);
    }
  });

  it('every position with 7 pieces or fewer has a tablebase goal; the mates and pawn lessons all do', () => {
    for (const { s, c } of chapters) {
      const n = c.fen.split(' ')[0].replace(/[^a-zA-Z]/g, '').length;
      if (n <= 7) expect(c.goal, c.name).toBeDefined();
      if (s.topic !== 'rooks') expect(['win', 'draw']).toContain(c.goal);
    }
  });

  it('goals read the verdict from the player\'s side (hand-checked)', () => {
    const find = (name: string) => chapters.find(({ c }) => c.name === name)!.c;
    // White to move, K+R+R vs K: a win.
    expect(find('Two rook mate').goal).toBe('win');
    // 8/8/8/8/pk6/8/3K4/8 w: White's king reaches the corner in time; a draw to hold.
    expect(find('Rook pawn #2').goal).toBe('draw');
    // Black to move in a lost position, the lesson played as White: a win for the player.
    const second = find('Restricting the King to the Second Triangle');
    expect(second.fen.split(' ')[1]).toBe('b');
    expect(second.tb?.category).toBe('loss');
    expect(second.goal).toBe('win');
  });
});
