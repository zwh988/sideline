import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { START_FEN, boardFen, checkSetup, possibleRights, setupFen, setupFromFen } from './boardsetup';

describe('board setup', () => {
  it('reads and writes the board part of a FEN', () => {
    const fen = '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1';
    const s = setupFromFen(fen);
    expect(s).toEqual({ g8: 'k', f7: 'p', g7: 'p', h7: 'p', f2: 'P', g2: 'P', h2: 'P', e1: 'R', g1: 'K' });
    expect(boardFen(s)).toBe('6k1/5ppp/8/8/8/8/5PPP/4R1K1');
    expect(boardFen(setupFromFen(START_FEN))).toBe(START_FEN.split(' ')[0]);
  });

  it('allows a castling right only with king and rook at home', () => {
    const s = setupFromFen('r3k2r/8/8/8/8/8/8/4K2R w - - 0 1');
    expect(possibleRights(s)).toEqual({ K: true, Q: false, k: true, q: true });
    // Q is wanted but the a1 rook is missing: dropped
    expect(setupFen(s, 'b', { K: true, Q: true, k: true, q: false })).toBe('r3k2r/8/8/8/8/8/8/4K2R b Kk - 0 1');
    expect(setupFen(s, 'w', {})).toBe('r3k2r/8/8/8/8/8/8/4K2R w - - 0 1');
  });

  it('gives a playable position its FEN', () => {
    const s = setupFromFen('6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1');
    const r = checkSetup(s, 'w', {});
    expect(r).toEqual({ ok: true, fen: '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1' });
    if (r.ok) expect(new Chess(r.fen).moves().length).toBeGreaterThan(0);
  });

  it('says what to fix, in plain words', () => {
    const msg = (fen: string, turn: 'w' | 'b' = 'w') => {
      const r = checkSetup(setupFromFen(fen), turn, {});
      return r.ok ? 'ok' : r.message;
    };
    expect(msg('8/8/8/8/8/8/8/4K3 w')).toBe('Black needs a king.');
    expect(msg('4k3/8/8/8/8/8/8/K3K3 w')).toBe('White has 2 kings: one only.');
    expect(msg('4k2P/8/8/8/8/8/8/4K3 w')).toBe('A pawn can’t stand on h8 (the first or last rank).');
    // White to move while Black's king is in check from the rook: the side that just moved is in check
    expect(msg('4k3/8/8/8/8/8/8/4RK2 w')).toBe('The side that just moved is in check.');
    // Black to move, mated: over already
    expect(msg('R5k1/5ppp/8/8/8/8/8/6K1 w', 'b')).toMatch(/^That position is already over/);
  });
});
