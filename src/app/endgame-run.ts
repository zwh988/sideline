// An endgame position being played out (task 8.4): the verdict from Stockfish's numbers, when the goal is met or
// thrown away, and the coach's words. Pure, no DOM. Rule 1: every sentence words a board fact (checkmate,
// stalemate, material) or an engine / tablebase number; the coach never explains why a move is good.
import type { EndgameChapter, EndgameGoal, EndgameStudy } from './endgames';

export type Verdict = 'win' | 'draw' | 'loss' | 'unclear';

/** A drawn-looking score is within this of 0; a won one at least WIN_CP (conservative: silence in between). */
export const DRAW_CP = 60;
export const WIN_CP = 250;
/** A draw is held once the player has made this many moves with the engine still not seeing a loss. */
export const HOLD_MOVES = 10;
/** Stockfish's depth in endgames: few pieces, so deep is cheap. */
export const ENDGAME_DEPTH = 18;

/** Stockfish's score from the player's side as a verdict (`mateIn` > 0: the player mates). */
export function verdictOf(cp: number, mateIn?: number): Verdict {
  if (mateIn !== undefined && mateIn !== 0) return mateIn > 0 ? 'win' : 'loss';
  if (cp >= WIN_CP) return 'win';
  if (cp <= -WIN_CP) return 'loss';
  if (Math.abs(cp) <= DRAW_CP) return 'draw';
  return 'unclear';
}

/** The verdict a goal starts from (the tablebase's, for the player's side). */
export function startVerdict(goal: EndgameGoal | undefined): Verdict {
  return goal === 'win' ? 'win' : goal === 'draw' ? 'draw' : goal === 'lose' ? 'loss' : 'unclear';
}

/** True when a move turned the goal's verdict worse: a win into a draw or loss, a draw into a loss. */
export function slipped(goal: EndgameGoal | undefined, before: Verdict, after: Verdict): boolean {
  if (goal === 'win') return before === 'win' && (after === 'draw' || after === 'loss');
  if (goal === 'draw') return before !== 'loss' && after === 'loss';
  return false;
}

/** The start FEN with the move counters reset, so an old halfmove clock cannot end the lesson early. */
export function freshFen(fen: string): string {
  const f = fen.split(' ');
  return [...f.slice(0, 4), '0', '1'].join(' ');
}

/** Pieces other than kings for a colour ('w' / 'b') in a FEN board. */
export function piecesOf(fen: string, colour: 'w' | 'b'): string[] {
  const board = fen.split(' ')[0];
  return [...board].filter((c) => /[a-zA-Z]/.test(c) && (colour === 'w' ? c === c.toUpperCase() : c === c.toLowerCase()) && c.toLowerCase() !== 'k').map((c) => c.toLowerCase());
}

/**
 * A pawn ending is won once the other side has a bare king and the player has a queen or rook, with the engine
 * still seeing a win (the mating itself is taught in the checkmate lessons).
 */
export function wonByMaterial(study: EndgameStudy, fen: string, player: 'w' | 'b', verdict: Verdict): boolean {
  if (study.topic === 'mates' || verdict !== 'win') return false;
  const them = piecesOf(fen, player === 'w' ? 'b' : 'w');
  const mine = piecesOf(fen, player);
  return them.length === 0 && mine.some((p) => p === 'q' || p === 'r');
}

/** The player's moves to mate with best play from the start, from the tablebase's plies; undefined if unknown. */
export function fastestMate(ch: EndgameChapter): number | undefined {
  const dtm = ch.tb?.dtm;
  if (dtm === null || dtm === undefined || dtm === 0) return undefined;
  const playerToMove = (ch.fen.split(' ')[1] === 'w') === (ch.side === 'white');
  const plies = Math.abs(dtm);
  return playerToMove ? Math.ceil(plies / 2) : Math.floor(plies / 2);
}

const sideName = (side: 'white' | 'black') => (side === 'white' ? 'White' : 'Black');

/** The goal, said first. */
export function goalWords(study: EndgameStudy, ch: EndgameChapter): string {
  const me = sideName(ch.side);
  if (ch.goal === 'draw') return `You are ${me}. The tablebase says this is a draw: hold it. The engine plays for a win as well as it can.`;
  if (ch.goal === 'win') {
    const fast = study.topic === 'mates' ? fastestMate(ch) : undefined;
    const them = piecesOf(ch.fen, ch.side === 'white' ? 'b' : 'w');
    const how = study.topic === 'mates' ? 'Checkmate the king' : them.length ? 'Win: leave them with only their king, keeping the win' : 'Win: promote, keeping the win';
    return `You are ${me}. The tablebase says this wins. ${how}. The engine defends as well as it can.${fast ? ` Best play mates in ${fast}.` : ''}`;
  }
  return `You are ${me}. Play it out against the engine.`;
}

/** Words for a move that threw away the goal. */
export function slipWords(goal: EndgameGoal | undefined, san: string, after: Verdict): string {
  if (goal === 'win') return `After ${san} the engine no longer sees a win: it sees ${after === 'loss' ? 'a loss for you' : 'a draw'}. Take it back?`;
  return `After ${san} the engine sees a loss for you. Take it back?`;
}

/** Words when the game on the board ended (a draw by `reason` when nobody won); `toMove` is the side to move. */
export function endWords(goal: EndgameGoal | undefined, playerWon: boolean, playerLost: boolean, reason: string, toMove: 'white' | 'black'): { text: string; solved: boolean } {
  if (playerWon) return { text: 'Checkmate.', solved: goal === 'win' || goal === 'draw' };
  if (playerLost) return { text: 'Checkmate: the engine won this one.', solved: false };
  if (reason === 'stalemate') {
    const t = `Stalemate: ${sideName(toMove)} has no legal move and is not in check, so it is a draw.`;
    return { text: t, solved: goal === 'draw' };
  }
  return { text: `A draw by ${reason}.`, solved: goal === 'draw' };
}

/** The closing line after a solve: moves against the fastest mate, and when it comes back. */
export function solvedWords(opts: { mated: boolean; moves: number; fastest?: number; clean: boolean; heldDraw?: boolean }): string {
  const parts: string[] = [];
  if (opts.heldDraw) parts.push(`You held the draw for ${opts.moves} moves.`);
  else if (opts.mated && opts.fastest) parts.push(opts.moves <= opts.fastest ? `Mate in ${opts.moves}: as fast as best play.` : `Mate in ${opts.moves}. Best play mates in ${opts.fastest}.`);
  else if (!opts.mated) parts.push('They have only their king left, and the engine still sees a win.');
  parts.push(opts.clean ? 'Solved cleanly; it comes back for practice in a few days.' : 'Solved with help; it comes back tomorrow to try cleanly.');
  return parts.join(' ');
}

/** The practice card of an endgame position. */
export const endgameCardId = (chapterId: string) => `endgame:${chapterId}`;

/** Which studies each coach tier marks as next (agreed Dec 2), by Lichess study id. */
export const TIER_STUDIES: Record<number, string[]> = {
  1: ['BJy6fEDf'],
  2: ['BJy6fEDf'],
  3: ['xebrDvFe', 'A4ujYOer'],
  4: ['pt20yRkT', 'Rg2cMBZ6'],
  5: ['ByhlXnmM'],
  6: ['ByhlXnmM'],
};

/** Topics shown now; rook endings come in 8.5. */
export const OPEN_TOPICS = new Set(['mates', 'pawns']);
