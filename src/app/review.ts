// Review of a saved game (live or imported): walking through its moments.
// Pure helpers; the screen is in ui.ts. Browsing a moment always shows the move
// and what the coach said; quizzing is its own mode (decision 78): the position
// before the move, the player plays one, the engine checks it. Every sentence
// here is a board or engine fact; the verdict is the saved moment's text.
import { Chess, type Square } from 'chess.js';
import type { SavedGame, SavedMoment } from './store';
import { REVIEW_VERSION, type ReviewedGame } from '../coach/review';
import type { MoveLabel } from '../coach/movelabels';
import { endsInMate } from '../coach/reviewwords';
import { explainLine } from '../coach/lineexplain';
import { lineMoveLabel } from '../coach/linecheck';
import { plyLabel } from './navigation';
import { PIECE_NAME } from '../coach/facts';

export const KIND_LABEL: Record<SavedMoment['kind'], string> = {
  mistake: 'mistake',
  'missed-tactic': 'missed tactic',
  'found-tactic': 'good find',
  'their-tactic': 'their tactic',
  'their-blunder': 'their mistake',
};

/** A moment's kind in words; a passed-up checkmate is named as one. */
export function kindLabel(m: SavedMoment): string {
  return m.kind === 'missed-tactic' && m.line?.length && endsInMate(m.fen, m.line) ? 'missed mate' : KIND_LABEL[m.kind];
}

/** A studied game's players by colour, called by name in its review (decision 63); undefined for your own game. */
export function studyNames(game: Pick<SavedGame, 'study' | 'imported'>): Record<'w' | 'b', string> | undefined {
  return game.study ? { w: game.imported?.white ?? 'White', b: game.imported?.black ?? 'Black' } : undefined;
}

/** The game's moments in the order they happened (a takeback can leave them out of order). */
export function sortedMoments(game: SavedGame): SavedMoment[] {
  return [...game.moments].filter((m) => m.ply >= 1 && m.ply <= game.moves.length).sort((a, b) => a.ply - b.ply);
}

/** The move the player made at this moment, in SAN ("Bc4"), or undefined if the record doesn't fit. */
export function playedSan(m: SavedMoment): string | undefined {
  try {
    return new Chess(m.fen).move({ from: m.played.slice(0, 2), to: m.played.slice(2, 4), promotion: m.played[4] }).san;
  } catch {
    return undefined;
  }
}

/** A loss this big (centipawns) only comes from a mate score: mates are scored about 90000. */
const MATE_LOSS_CP = 50000;

/** The pawns a moment cost, as the engine rates it ("3.2"), or undefined when it is small or not a cost. */
export function costText(m: SavedMoment): string | undefined {
  return m.lossCp !== undefined && m.lossCp >= 100 ? (m.lossCp / 100).toFixed(1) : undefined;
}

// --- The quiz (decision 78): a mode of its own, entered on purpose, never part of browsing ---------------------

/** A move in the quiz this close to the best (centipawns) counts as found: another good move is still good. */
export const QUIZ_OK_CP = 50;

/**
 * The move the quiz looks for at a moment: the engine's line (Review), or a missed tactic's first move. A mistake's
 * `better` is the opponent's punishing reply, never the move to find. Only a legal move from the position counts.
 */
export function quizTarget(m: SavedMoment): string | undefined {
  const t = m.line?.[0] ?? (m.kind === 'missed-tactic' ? m.better : undefined);
  return t && sanOf(m.fen, t) ? t : undefined;
}

/** The moments the quiz asks: mistakes and missed chances that have a better move to find. */
export function quizMoments(moments: SavedMoment[]): SavedMoment[] {
  return moments.filter((m) => (m.kind === 'mistake' || m.kind === 'missed-tactic') && !!quizTarget(m) && quizTarget(m) !== m.played);
}

export type QuizVerdict = 'right' | 'also' | 'same' | 'wrong';

/**
 * A quiz answer: the move looked for, another move the engine rates as good (`lossCp` against its best, when it
 * was asked), the move played in the game again, or a worse one.
 */
export function quizVerdict(m: SavedMoment, played: string, lossCp?: number): QuizVerdict {
  if (played === quizTarget(m)) return 'right';
  if (played === m.played) return 'same';
  return lossCp !== undefined && lossCp <= QUIZ_OK_CP ? 'also' : 'wrong';
}

const sideName = (fen: string): string => (fen.split(' ')[1] === 'w' ? 'White' : 'Black');

/** The coach's question at a quiz moment: whose move, what was played, find better. */
export function quizPrompt(game: SavedGame, m: SavedMoment): string {
  const san = playedSan(m);
  const side = sideName(m.fen);
  const names = studyNames(game);
  const who = names ? `${names[m.fen.split(' ')[1] as 'w' | 'b']} played` : 'you played';
  const played = san ? ` In the game ${who} ${plyLabel(game.startFen, m.ply, san)}.` : '';
  return `${side} to move.${played} Find a better move and play it on the board.`;
}

/** The SAN of a UCI move from a position, or undefined if it isn't legal there. */
export function sanOf(fen: string, uci: string): string | undefined {
  try {
    return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return undefined;
  }
}

/** A hint after a wrong try: which piece moves (its square is circled on the board). */
export function quizHint(m: SavedMoment): string | undefined {
  const target = quizTarget(m);
  if (!target) return undefined;
  const piece = new Chess(m.fen).get(target.slice(0, 2) as Square);
  return piece ? `Hint: it's a move with your ${PIECE_NAME[piece.type]} on ${target.slice(0, 2)}.` : undefined;
}

/** The coach's words after a quiz answer. `lossCp` is the engine's rating of a wrong move against its best; `last`: no try is left. */
export function quizWords(m: SavedMoment, played: string, verdict: QuizVerdict, lossCp?: number, last = false): string {
  const san = sanOf(m.fen, played) ?? played;
  const target = quizTarget(m);
  const best = target ? sanOf(m.fen, target) : undefined;
  switch (verdict) {
    case 'right':
      return `Yes, ${san}! That's the move.`;
    case 'also':
      return best ? `${san} works too: the engine rates it about as good as ${best}, the move I had in mind.` : `${san} works too: the engine rates it about as good.`;
    case 'same':
      return `${san} is the move played in the game.${last ? '' : ' Look for something better.'}`;
    case 'wrong': {
      const pawns = lossCp !== undefined && lossCp >= 100 && lossCp < 50000 ? ` The engine rates it about ${(lossCp / 100).toFixed(1)} pawns worse than the best move.` : '';
      return `Not ${san}.${pawns}`;
    }
  }
}

/** The answer, after two wrong tries or Show the answer (the move is played on the board). */
export function quizAnswerWords(m: SavedMoment): string {
  const target = quizTarget(m);
  const best = target ? sanOf(m.fen, target) : undefined;
  return best ? `The move was ${best}.` : 'Here is the move.';
}

/** The line the quiz plays out after the answer: the engine's line when it starts with `first`, else just `first`. */
export function quizLine(m: SavedMoment, first: string): string[] {
  return m.line?.[0] === first ? m.line : [first];
}

/** The position after the first `n` moves of a line, with the last move's squares and whether it gives check. */
export function lineAt(fen: string, ucis: string[], n: number): { fen: string; last?: [string, string]; check: boolean; turn: 'w' | 'b' } {
  const chess = new Chess(fen);
  let last: [string, string] | undefined;
  for (const u of ucis.slice(0, n)) {
    chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    last = [u.slice(0, 2), u.slice(2, 4)];
  }
  return { fen: chess.fen(), last, check: chess.inCheck(), turn: chess.turn() };
}

/**
 * The `n`th move of the quiz line (1 = the answer itself): its number, and what board code found in it
 * (`explainLine`, review voice), empty when there is nothing checked to say.
 */
/**
 * The words for a move of the quiz line after the answer: what board code found, or else whose engine move it is
 * (no claim made); the last move also gives what the coach said at the moment in the game (`m.text`).
 */
export function quizStepText(m: SavedMoment, step: { label: string; text: string }, n: number, total: number): string {
  const own = n % 2 === 1;
  const words = step.text ? `${step.label}: ${step.text}` : `${step.label}, the engine's ${own ? 'next move' : 'best reply'}.`;
  return n < total ? words : `${words} That's the line.${m.text ? ` In the game: ${m.text}` : ''}`;
}

export function quizStep(game: SavedGame, m: SavedMoment, ucis: string[], n: number): { label: string; text: string } {
  const mover = m.fen.split(' ')[1] as 'w' | 'b';
  const steps = explainLine(m.fen, ucis.slice(0, n), { player: mover, voice: 'review', names: studyNames(game) });
  const step = steps[n - 1];
  return step ? { label: lineMoveLabel(m.fen, n - 1, step.san), text: step.text } : { label: '', text: '' };
}

/** The end of a quiz run. */
export function quizEndWords(found: number, total: number): string {
  if (found === total) return `All ${total} found. Nice work.`;
  return `You found ${found} of ${total}. The ones you missed are worth another look later.`;
}

/** The text over the board: where we are in the list, and the kind (and cost) once the answer is shown. */
export function reviewBarText(index: number, total: number, revealed: boolean, m?: SavedMoment): string {
  if (!total) return 'No moments found in this game.';
  if (index < 0) return `${total} moment${total === 1 ? '' : 's'} found`;
  const cost = revealed && m ? costText(m) : undefined;
  // A mate in the engine's score is not a pawn count ("about 1000.5 pawns").
  const mate = !!m && (m.lossCp ?? 0) >= MATE_LOSS_CP;
  const costWords = mate ? (m!.kind === 'missed-tactic' ? ' · missed mate' : ' · allows mate') : cost ? ` · about ${cost} pawns` : '';
  return `Moment ${index + 1} of ${total}${revealed && m ? ` · ${kindLabel(m)}${costWords}` : ''}`;
}

/** The labels ("14.Bc4") of the moves of a game, by ply. */
export function moveLabels(game: SavedGame): string[] {
  const chess = new Chess(game.startFen);
  const out: string[] = [];
  for (const uci of game.moves) {
    const san = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
    out.push(plyLabel(game.startFen, out.length + 1, san));
  }
  return out;
}

/** The dot for a moment on the timeline: the same marks as the board's badges (? mistake, ?? blunder, ! good find). */
export interface MomentDot {
  glyph: '?' | '??' | '!' | '•';
  tone: 'bad' | 'blunder' | 'good' | 'theirs';
}

/** Costs from this many centipawns are a blunder (the board's ?? badge). */
export const BLUNDER_DOT_CP = 300;

export function momentDot(m: Pick<SavedMoment, 'kind' | 'lossCp' | 'answer'>): MomentDot {
  if (m.kind === 'found-tactic') return { glyph: '!', tone: 'good' };
  if (m.kind === 'their-tactic' || m.kind === 'their-blunder') return { glyph: '•', tone: 'theirs' };
  // A missed mate that also gave something away carries the answer.
  return (m.lossCp ?? 0) >= BLUNDER_DOT_CP || (m.kind === 'missed-tactic' && !!m.answer?.length) ? { glyph: '??', tone: 'blunder' } : { glyph: '?', tone: 'bad' };
}

/**
 * The coach's opening words for a reviewed game: who it was against, one short line on how each side played
 * (`performanceLine`), and how many moments there are to look at.
 */
export function reviewIntro(total: number, opponent: string | undefined, performance = '', study?: Record<'w' | 'b', string>): string {
  const vs = opponent ? ` against ${opponent}` : '';
  const perf = performance ? ` ${performance}` : '';
  if (study) {
    const game = `Here is ${study.w} against ${study.b}, both sides looked at.${perf}`;
    if (!total) return `${game} I found no moments to look at. Step through the moves with the arrows, or try a sideline from any position.`;
    return `${game} I found ${total} moment${total === 1 ? '' : 's'} worth a look.`;
  }
  if (!total) return `Here is your game${vs}.${perf} I found no moments to look at. Step through the moves with the arrows, or try a sideline from any position.`;
  return `Here is your game${vs}.${perf} I found ${total} moment${total === 1 ? '' : 's'} worth a look.`;
}

/** The headline labels in words, singular and plural, for the intro ("2 blunders", "1 brilliant move"). */
const PERF_WORDS: [MoveLabel, string, string][] = [
  ['brilliant', 'brilliant move', 'brilliant moves'],
  ['great', 'great move', 'great moves'],
  ['blunder', 'blunder', 'blunders'],
  ['overlooked', 'overlooked chance', 'overlooked chances'],
  ['mistake', 'mistake', 'mistakes'],
];

/** One side's play in a few words: "You: 84% accuracy, 1 brilliant move, 2 blunders." (all from the analysis). */
export function performanceLine(who: string, st: SideStats, first = true): string {
  const parts = PERF_WORDS.filter(([l]) => st.counts[l]).map(([l, one, many]) => `${st.counts[l]} ${st.counts[l] === 1 ? one : many}`);
  const clean = !st.counts.blunder && !st.counts.mistake && !st.counts.overlooked;
  if (clean) parts.push('no big mistakes');
  return `${who}: ${st.accuracy}%${first ? ' accuracy' : ''}, ${parts.join(', ')}.`;
}

/**
 * Puts a fresh analysis into a saved game: the curve, the new moments (what the
 * player chose after a live mistake is kept) and the coach's words for them.
 * Remarks that were not moments (the live game's thinking aloud) stay.
 */
export function mergeAnalysis(game: SavedGame, result: ReviewedGame): void {
  const old = new Map(game.moments.map((m) => [`${m.ply}:${m.played}`, m]));
  game.moments = result.moments.map((m) => {
    const before = old.get(`${m.ply}:${m.played}`);
    return before ? { ...m, ...(before.outcome ? { outcome: before.outcome } : {}), ...(before.showedMe ? { showedMe: true } : {}) } : m;
  });
  game.remarks = [...game.remarks.filter((r) => !r.remark.moment), ...result.remarks].sort((a, b) => a.ply - b.ply);
  game.curve = result.curve;
  game.labels = result.labels;
  game.reviewVersion = REVIEW_VERSION;
}

/** One universe of a moment: a line from the position before the played move. */
export interface Universe {
  label: string;
  ucis: string[];
}

/**
 * The universes a moment starts with, from its saved facts: what happened in the game, and what the
 * engine wanted instead (or, for what the opponent gave away, what they should have played).
 */
export function momentUniverses(m: SavedMoment): Universe[] {
  const out: Universe[] = [];
  const played = [m.played];
  switch (m.kind) {
    case 'mistake':
      out.push({ label: 'What happened', ucis: [...played, ...(m.answer ?? [])] });
      if (m.line?.length) out.push({ label: 'What the engine wanted', ucis: m.line });
      break;
    case 'missed-tactic':
      out.push({ label: 'What happened', ucis: played });
      if (m.line?.length) out.push({ label: 'The tactic', ucis: m.line });
      break;
    case 'found-tactic':
    case 'their-tactic':
      out.push({ label: 'What happened', ucis: m.line?.length ? m.line : played });
      break;
    case 'their-blunder':
      out.push({ label: 'What happened', ucis: [...played, ...(m.line ?? [])] });
      if (m.better) out.push({ label: 'What they should have played', ucis: [m.better] });
      break;
  }
  return out;
}

// --- Game review list: which games, and how well each side played --------------

/**
 * The games Game review lists, newest first: finished games with the coach (one left unfinished is resumed, not
 * reviewed), and every imported game, finished or not (a pasted PGN often has no result: it was imported to review).
 */
export function reviewableGames(games: SavedGame[]): SavedGame[] {
  return games.filter((g) => (!!g.result || !!g.imported) && g.moves.length > 0).sort((a, b) => b.startedAt - a.startedAt);
}

/** The game has no analysis yet, or one made by an older version of the moment-finding. */
export function needsAnalysis(g: SavedGame): boolean {
  return g.moves.length > 0 && (!g.curve || g.curve.length !== g.moves.length + 1 || g.labels?.length !== g.moves.length || g.reviewVersion !== REVIEW_VERSION);
}

/** A side's chances of winning (0..100) at an evaluation from its own view, centipawns (Lichess's curve). */
export function winChance(cp: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/** A move's accuracy (0..100) from the winning chances it gave up (Lichess's formula). */
export function moveAccuracy(chanceLost: number): number {
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, chanceLost)) - 3.1669));
}

export interface SideStats {
  /** 0..100, from the engine's evaluations only (see `gameStats`). */
  accuracy: number;
  moves: number;
  /** How many of the side's moves got each label. */
  counts: Partial<Record<MoveLabel, number>>;
}

/**
 * How well each side played. Accuracy comes from the evaluation curve alone (White's view, one value per
 * position): every move's accuracy from the winning chances it gave up; a side's accuracy is the average of
 * the plain mean and the harmonic mean of its moves, so one blunder pulls it down the way it should (close
 * to Lichess, which also weights by how sharp the position was). The counts are the moves' labels. Undefined
 * when the curve doesn't fit.
 */
export function gameStats(curve: number[] | undefined, startFen: string, labels: MoveLabel[] = []): { white: SideStats; black: SideStats } | undefined {
  if (!curve || curve.length < 2) return undefined;
  const acc = { w: [] as number[], b: [] as number[] };
  const blank = (): SideStats => ({ accuracy: 0, moves: 0, counts: {} });
  const out = { white: blank(), black: blank() };
  let mover: 'w' | 'b' = startFen.split(' ')[1] === 'b' ? 'b' : 'w';
  for (let i = 0; i + 1 < curve.length; i++) {
    const sign = mover === 'w' ? 1 : -1;
    const lost = winChance(sign * curve[i]) - winChance(sign * curve[i + 1]);
    acc[mover].push(moveAccuracy(lost));
    const s = mover === 'w' ? out.white : out.black;
    s.moves++;
    const label = labels[i];
    if (label) s.counts[label] = (s.counts[label] ?? 0) + 1;
    mover = mover === 'w' ? 'b' : 'w';
  }
  for (const [side, list] of [['white', acc.w], ['black', acc.b]] as const) {
    if (!list.length) continue;
    const mean = list.reduce((a, b) => a + b, 0) / list.length;
    const harmonic = list.length / list.reduce((a, b) => a + 1 / Math.max(b, 1), 0);
    out[side].accuracy = Math.round((mean + harmonic) / 2);
  }
  return out;
}

/**
 * Rows for the timeline's pin callouts: each pin sits in the lowest row (nearest the graph) where it is at
 * least `minGap` from the pin before it, so moments side by side get stems of different heights. When every
 * row is taken, the row whose last pin is farthest away. `xs` in pixels, any order; rows are returned in that order.
 */
export function pinRows(xs: number[], minGap: number, maxRows: number): number[] {
  const order = xs.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x);
  const last: number[] = [];
  const rows = new Array<number>(xs.length);
  for (const { x, i } of order) {
    let row = last.findIndex((lx) => x - lx >= minGap);
    if (row < 0) row = last.length < maxRows ? last.length : last.indexOf(Math.min(...last));
    last[row] = x;
    rows[i] = row;
  }
  return rows;
}
