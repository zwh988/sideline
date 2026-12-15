import { describe, expect, it } from 'vitest';
import { FriendTalk, clockRemark, friendSummary } from './friendtalk';
import { OpeningBook } from './openings';
import data from './openings-data.json';

const book = new OpeningBook(data as unknown as ConstructorParameters<typeof OpeningBook>[0]);

function play(moves: string[], me: 'w' | 'b' = 'w') {
  const t = new FriendTalk(book, me, 'Ben');
  return moves.map((u) => t.after(u));
}

describe('FriendTalk', () => {
  it('says who is up material once a capture has settled, from the listener’s side', () => {
    // 1.e4 d5 2.exd5 Nf6: White is a pawn up after Black's quiet move
    const moves = ['e2e4', 'd7d5', 'e4d5', 'g8f6'];
    expect(play(moves, 'w')[3]).toBe('You’re a pawn up on material.');
    expect(play(moves, 'b')[3]).toBe('Ben is a pawn up on material.');
    expect(play(moves).slice(0, 3)).toEqual([undefined, undefined, undefined]); // mid-trade: quiet
  });

  it('names the opening and notices the queens coming off', () => {
    // 1.e4 e5 2.d4 exd4 3.Qxd4 Qf6 4.Qxf6 Nxf6 5.Nc3 Bb4 6.Bd2 O-O 7.O-O-O Re8
    const said = play(['e2e4', 'e7e5', 'd2d4', 'e5d4', 'd1d4', 'd8f6', 'd4f6', 'g8f6', 'b1c3', 'f8b4', 'c1d2', 'e8g8', 'e1c1', 'f8e8', 'a2a3', 'b4f8', 'g1f3', 'd7d6']).filter(Boolean);
    expect(said.some((s) => /^This opening is the Center Game/.test(s!))).toBe(true);
    expect(said).toContain('The queens are off the board.');
    expect(said).toContain('The kings have castled on opposite sides.');
  });

  it('keeps a gap between remarks', () => {
    const out = play(['e2e4', 'e7e5', 'd2d4', 'e5d4', 'd1d4', 'd8f6', 'd4f6', 'g8f6', 'b1c3', 'f8b4', 'c1d2', 'e8g8', 'e1c1', 'f8e8', 'a2a3', 'b4f8', 'g1f3', 'd7d6']);
    const at = out.flatMap((s, i) => (s ? [i] : []));
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(4);
  });

  it('never judges a move or the position', () => {
    const out = play(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'f3g5', 'd7d5', 'e4d5', 'f6d5', 'g5f7', 'e8f7', 'd1f3', 'f7e6', 'b1c3', 'c6b4']).filter(Boolean);
    expect(out.length).toBeGreaterThan(0);
    for (const s of out) expect(s).not.toMatch(/good|bad|mistake|blunder|better|best|threat|should|winning|losing/i);
  });

  it('says nothing again for a reopened game', () => {
    const moves = ['e2e4', 'd7d5', 'e4d5', 'g8f6', 'b1c3', 'f6d5', 'g1f3', 'd5c3', 'd2c3', 'd8d1', 'e1d1', 'c8g4'];
    const t = new FriendTalk(book, 'w', 'Ben');
    for (const u of moves) expect(t.after(u, true)).toBeUndefined();
    expect(t.after('f1e2')).toBeUndefined(); // queens off and level material were true already
  });

  it('names the kind of endgame', () => {
    // White K+R+P v K+R: a rook endgame after a quiet move
    const t = new FriendTalk(book, 'w', 'Ben', '4k3/7r/8/8/8/8/4P3/R3K3 w - - 0 1');
    expect(t.after('a1a8')).toBe('A rook endgame now.');
    const p = new FriendTalk(book, 'w', 'Ben', '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
    expect(p.after('e2e4')).toBe('Just kings and pawns left now.');
  });
});

describe('clockRemark', () => {
  it('says once per side when a clock goes under a minute, only for 3 minutes or more', () => {
    const said = new Set<string>();
    expect(clockRemark(300_000, 59_000, 120_000, 'Ben', said)).toBe('Under a minute on your clock.');
    expect(clockRemark(300_000, 50_000, 120_000, 'Ben', said)).toBeUndefined();
    expect(clockRemark(300_000, 50_000, 40_000, 'Ben', said)).toBe('Ben is under a minute.');
    expect(clockRemark(60_000, 30_000, 30_000, 'Ben', new Set())).toBeUndefined();
  });
});

describe('friendSummary', () => {
  it('names the costliest moments in move order', () => {
    const text = friendSummary(
      [
        { kind: 'mistake', ply: 21, lossCp: 300 },
        { kind: 'their-blunder', ply: 30, lossCp: 500 },
        { kind: 'found-tactic', ply: 9, lossCp: 0 },
        { kind: 'missed-tactic', ply: 13, lossCp: 200 },
      ],
      'You: 80% accuracy.',
      'Ben',
    );
    expect(text).toBe("You: 80% accuracy. What stood out: a chance you missed on move 7, a slip of yours on move 11 and Ben's slip on move 15 (4 moments in all). Tap Review and we'll go through them together.");
  });
  it('says so when nothing stood out', () => {
    expect(friendSummary([], '', 'Ben')).toBe('No big swings in this one. You can still step through it in Review.');
  });
});
