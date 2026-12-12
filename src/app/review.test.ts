import { describe, expect, it } from 'vitest';
import { BAD_MOVE_PGN } from './import-fixtures';
import { parseGame, toSavedGame } from './pgnimport';
import { pinRows, gameStats, momentDot, momentUniverses, mergeAnalysis, moveLabels, needsAnalysis, playedSan, reviewableGames, reviewBarText, reviewIntro, sortedMoments, quizMoments, quizTarget, quizVerdict, quizPrompt, quizWords, quizHint, quizAnswerWords, quizEndWords, quizLine, lineAt, quizStep, quizStepText, performanceLine } from './review';
import { REVIEW_VERSION } from '../coach/review';
import { SCOTCH_FEN } from './import-fixtures';
import type { SavedGame, SavedMoment } from './store';

const game = toSavedGame(parseGame(BAD_MOVE_PGN), 'white', 2, 'lichess');
const mistake: SavedMoment = { kind: 'mistake', fen: SCOTCH_FEN, played: 'f1c4', better: 'c6d4', ply: 9, text: 'Careful: …' };
game.moments = [{ ...mistake, ply: 11 }, mistake, { ...mistake, ply: 99 }];

describe('review helpers', () => {
  it('orders moments by ply and drops ones outside the game', () => {
    expect(sortedMoments(game).map((m) => m.ply)).toEqual([9, 11]);
  });

  it('names the played move in SAN, or nothing for a record that does not fit', () => {
    expect(playedSan(mistake)).toBe('Bc4');
    expect(playedSan({ ...mistake, played: 'a1a8' })).toBeUndefined();
  });

  it('quizzes mistakes and missed chances with a legal better move, never the punishing reply', () => {
    // SCOTCH_FEN, White to move: 5.Bc4 was the mistake; c6d4 is Black's reply (the coach's answer), not a quiz move.
    expect(quizTarget(mistake)).toBeUndefined();
    const withLine = { ...mistake, line: ['d4d1'] };
    expect(quizTarget(withLine)).toBe('d4d1');
    expect(quizTarget({ ...mistake, line: ['a1a8'] })).toBeUndefined(); // not legal there
    const found: SavedMoment = { ...withLine, kind: 'found-tactic' };
    const theirs: SavedMoment = { ...withLine, kind: 'their-blunder' };
    expect(quizMoments([withLine, mistake, found, theirs])).toEqual([withLine]);
  });

  it('checks a quiz answer: the move, another good one, the game move again, a worse one', () => {
    const m = { ...mistake, line: ['d4d1'] };
    expect(quizVerdict(m, 'd4d1')).toBe('right');
    expect(quizVerdict(m, 'f1c4')).toBe('same');
    expect(quizVerdict(m, 'c1e3', 30)).toBe('also');
    expect(quizVerdict(m, 'c1e3', 200)).toBe('wrong');
    expect(quizVerdict(m, 'c1e3')).toBe('wrong'); // no engine
  });

  it('words the quiz from the moment and the engine only', () => {
    const m = { ...mistake, line: ['d4d1'] };
    expect(quizPrompt(game, m)).toBe('White to move. In the game you played 5.Bc4. Find a better move and play it on the board.');
    expect(quizWords(m, 'd4d1', 'right')).toBe("Yes, Qd1! That's the move.");
    expect(quizWords(m, 'c1e3', 'also')).toContain('Be3 works too');
    expect(quizWords(m, 'f1c4', 'same')).toBe('Bc4 is the move played in the game. Look for something better.');
    expect(quizWords(m, 'f1c4', 'same', undefined, true)).toBe('Bc4 is the move played in the game.');
    expect(quizWords(m, 'c1e3', 'wrong', 240)).toBe('Not Be3. The engine rates it about 2.4 pawns worse than the best move.');
    expect(quizHint(m)).toBe("Hint: it's a move with your queen on d4.");
    expect(quizAnswerWords(m)).toBe('The move was Qd1.');
    expect(quizEndWords(2, 2)).toBe('All 2 found. Nice work.');
    expect(quizEndWords(1, 2)).toContain('1 of 2');
  });

  it('plays the answer and its line on the board, numbered from the moment', () => {
    // After 1.e4 e5 2.Nf3 d6 3.Bc4 Bg4 4.Nc3, Black to move; 4…g6 was the mistake, 4…Nc6 the engine's move.
    const fen = 'rn1qkbnr/ppp2ppp/3p4/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R b KQkq - 3 4';
    const m: SavedMoment = { kind: 'mistake', fen, played: 'g7g6', ply: 8, text: '', line: ['b8c6', 'h2h3', 'g4h5'] };
    expect(quizLine(m, 'b8c6')).toEqual(['b8c6', 'h2h3', 'g4h5']);
    expect(quizLine(m, 'g8f6')).toEqual(['g8f6']); // another good move: only it
    const after = lineAt(fen, m.line!, 2);
    expect(after.last).toEqual(['h2', 'h3']);
    expect(after.turn).toBe('b');
    expect(lineAt(fen, m.line!, 0).fen).toBe(fen);
    expect(quizStep(game, m, m.line!, 1).label).toBe('4…Nc6');
    expect(quizStep(game, m, m.line!, 2).label).toBe('5.h3');
    expect(quizStep(game, m, m.line!, 3).label).toBe('5…Bh5');
    expect(quizStepText(m, { label: '5.h3', text: '' }, 2, 3)).toBe("5.h3, the engine's best reply.");
    expect(quizStepText({ ...m, text: 'g6 let the bishop go.' }, { label: '5…Bh5', text: '' }, 3, 3)).toBe("5…Bh5, the engine's next move. That's the line. In the game: g6 let the bishop go.");
    expect(quizStepText(m, { label: '6.Nxe5', text: 'It takes the pawn.' }, 2, 3)).toBe('6.Nxe5: It takes the pawn.');
  });

  it('says the kind of moment only after the answer is shown', () => {
    expect(reviewBarText(0, 2, false, mistake)).toBe('Moment 1 of 2');
    expect(reviewBarText(0, 2, true, mistake)).toBe('Moment 1 of 2 · mistake');
    expect(reviewBarText(0, 2, true, { ...mistake, lossCp: 640 })).toBe('Moment 1 of 2 · mistake · about 6.4 pawns');
    expect(reviewBarText(-1, 2, false)).toBe('2 moments found');
    expect(reviewBarText(0, 2, true, { ...mistake, kind: 'their-blunder', lossCp: 100050 })).toBe('Moment 1 of 2 · their mistake · allows mate');
    expect(reviewBarText(-1, 0, false)).toBe('No moments found in this game.');
  });

  it('introduces the game: the opponent, how each side played, the number of moments', () => {
    expect(reviewIntro(1, 'rival')).toBe('Here is your game against rival. I found 1 moment worth a look.');
    expect(reviewIntro(0, undefined)).toContain('no moments');
    expect(reviewIntro(2, 'rival', 'You: 84% accuracy, 2 blunders.')).toContain('against rival. You: 84% accuracy, 2 blunders. I found 2 moments');
    expect(reviewIntro(2, 'rival')).not.toContain('swung');
  });

  it("words a side's play from its accuracy and headline labels", () => {
    const st = { accuracy: 84, moves: 30, counts: { brilliant: 1, blunder: 2, best: 10, inaccuracy: 3 } };
    expect(performanceLine('You', st)).toBe('You: 84% accuracy, 1 brilliant move, 2 blunders.');
    expect(performanceLine('rival', { accuracy: 92, moves: 30, counts: { great: 1 } }, false)).toBe('rival: 92%, 1 great move, no big mistakes.');
    expect(performanceLine('rival', { accuracy: 70, moves: 30, counts: { overlooked: 2, mistake: 1 } }, false)).toBe('rival: 70%, 2 overlooked chances, 1 mistake.');
  });

  it('labels the moves of a game by ply', () => {
    expect(moveLabels(game).slice(0, 4)).toEqual(['1.e4', '1…e5', '2.Nf3', '2…d6']);
  });

  it('merges an analysis: new moments and words, the live outcome kept, thinking-aloud remarks kept', () => {
    const g = toSavedGame(parseGame(BAD_MOVE_PGN), 'white', 2, 'lichess');
    g.moments = [{ ...mistake, outcome: 'taken-back', showedMe: true }];
    g.remarks = [
      { ply: 3, remark: { kind: 'narration', text: 'I am putting a pawn in the centre.', mood: 'thinking' } },
      { ply: 9, remark: { kind: 'mistake', text: 'Careful: after Bc4…', mood: 'concerned', moment: { kind: 'mistake', fen: SCOTCH_FEN, played: 'f1c4' } } },
    ];
    const fresh = { ...mistake, text: 'You played 5.Bc4. …' };
    mergeAnalysis(g, { moments: [fresh], remarks: [{ ply: 9, remark: { kind: 'mistake', text: fresh.text, mood: 'concerned', moment: fresh } }], curve: [0, 10], labels: ['best'] });
    expect(g.labels).toEqual(['best']);
    expect(g.moments).toEqual([{ ...fresh, outcome: 'taken-back', showedMe: true }]);
    expect(g.remarks.map((r) => r.remark.text)).toEqual(['I am putting a pawn in the centre.', 'You played 5.Bc4. …']);
    expect(g.curve).toEqual([0, 10]);
  });
});

describe('momentUniverses', () => {
  it('a mistake: what happened (with their answer) and what the engine wanted', () => {
    expect(momentUniverses({ ...mistake, answer: ['c6d4', 'f3d4'], line: ['d4a4'] })).toEqual([
      { label: 'What happened', ucis: ['f1c4', 'c6d4', 'f3d4'] },
      { label: 'What the engine wanted', ucis: ['d4a4'] },
    ]);
  });
  it('a missed tactic, a found tactic and their blunder', () => {
    expect(momentUniverses({ ...mistake, kind: 'missed-tactic', line: ['a1a2', 'a8a7'] }).map((u) => u.label)).toEqual(['What happened', 'The tactic']);
    expect(momentUniverses({ ...mistake, kind: 'found-tactic', line: ['d5c7'] })).toEqual([{ label: 'What happened', ucis: ['d5c7'] }]);
    expect(momentUniverses({ ...mistake, kind: 'their-blunder', better: 'h2h3', line: ['x1x2'] })[1]).toEqual({ label: 'What they should have played', ucis: ['h2h3'] });
  });
});

describe('the timeline dots', () => {
  it('marks moments like the board badges', () => {
    expect(momentDot({ kind: 'mistake', lossCp: 150 })).toEqual({ glyph: '?', tone: 'bad' });
    expect(momentDot({ kind: 'mistake', lossCp: 450 })).toEqual({ glyph: '??', tone: 'blunder' });
    expect(momentDot({ kind: 'missed-tactic', lossCp: undefined })).toEqual({ glyph: '?', tone: 'bad' });
    expect(momentDot({ kind: 'found-tactic' })).toEqual({ glyph: '!', tone: 'good' });
    expect(momentDot({ kind: 'their-tactic' }).tone).toBe('theirs');
    expect(momentDot({ kind: 'their-blunder' }).tone).toBe('theirs');
  });

});

describe('Game review list and accuracy', () => {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const base = (over: Partial<SavedGame>): SavedGame => ({
    version: 1, id: 'x', startedAt: 0, updatedAt: 0, startFen: START, playerColor: 'white', level: 2, mode: 'lesson',
    moves: ['e2e4'], remarks: [], sidelines: [], moments: [], hintsUsed: 0, ...over,
  });

  it('lists finished games only, newest first', () => {
    const games = [
      base({ id: 'old', startedAt: 1, result: { winner: 'white', reason: 'checkmate' } }),
      base({ id: 'open', startedAt: 3 }),
      base({ id: 'new', startedAt: 2, result: { winner: null, reason: 'stalemate' } }),
      base({ id: 'empty', startedAt: 4, moves: [], result: { winner: 'black', reason: 'resign' } }),
    ];
    expect(reviewableGames(games).map((g) => g.id)).toEqual(['new', 'old']);
  });

  it('lists imported games even without a result (a pasted PGN often has none)', () => {
    const imported = { source: 'pgn' as const, white: 'a', black: 'b' };
    const games = [base({ id: 'open', startedAt: 3 }), base({ id: 'pasted', startedAt: 2, imported })];
    expect(reviewableGames(games).map((g) => g.id)).toEqual(['pasted']);
  });

  it('a level game played perfectly is 100% for both sides', () => {
    const s = gameStats([20, 20, 20, 20], START)!;
    expect(s.white).toMatchObject({ accuracy: 100, moves: 2, counts: {} });
    expect(s.black).toMatchObject({ accuracy: 100, moves: 1 });
  });

  it("a blunder counts against the side that made it, and pulls its accuracy down", () => {
    // White keeps +0.2; Black's move drops from +0.2 to +5.0 for White.
    const s = gameStats([20, 20, 500, 500, 500], START, ['best', 'blunder', 'best', 'excellent'])!;
    expect(s.black.counts).toEqual({ blunder: 1, excellent: 1 });
    expect(s.white.counts).toEqual({ best: 2 });
    expect(s.white.accuracy).toBe(100);
    expect(s.black.accuracy).toBeLessThan(60);
  });

  it('starts with Black when the position does', () => {
    const s = gameStats([0, 600], '4k3/8/8/8/8/8/4P3/4K3 b - - 0 1', ['blunder'])!;
    expect(s.black.counts.blunder).toBe(1);
    expect(s.white.moves).toBe(0);
  });

  it('a stale or missing analysis needs doing again', () => {
    expect(needsAnalysis(base({}))).toBe(true);
    expect(needsAnalysis(base({ curve: [0, 0], labels: ['book'], reviewVersion: REVIEW_VERSION }))).toBe(false);
    expect(needsAnalysis(base({ curve: [0, 0], labels: ['book'], reviewVersion: REVIEW_VERSION - 1 }))).toBe(true);
    expect(needsAnalysis(base({ curve: [0, 0], reviewVersion: REVIEW_VERSION }))).toBe(true); // no labels yet
  });
});

describe('pin callouts on the timeline', () => {
  it('keeps pins in the row nearest the graph when there is room', () => {
    expect(pinRows([10, 60, 120], 28, 3)).toEqual([0, 0, 0]);
  });

  it('lifts a pin that would touch its neighbour, and comes back down when there is room', () => {
    expect(pinRows([10, 20, 30, 80], 28, 3)).toEqual([0, 1, 2, 0]);
    expect(pinRows([30, 10, 20], 28, 3)).toEqual([2, 0, 1]); // the order given is kept
  });

  it('reuses the row whose last pin is farthest when all rows are taken', () => {
    expect(pinRows([0, 5, 10, 15], 28, 3)).toEqual([0, 1, 2, 0]);
    expect(pinRows([], 28, 3)).toEqual([]);
  });
});
