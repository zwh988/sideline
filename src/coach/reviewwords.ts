// The coach's words about a moment of a game already played (Review). Every
// sentence is built from the moment's saved facts (the position, the move, the
// engine's line from it) and board code (`explainLine`), in the past tense and
// about both sides: "You played 5.Bc4. After that your opponent can play Nxd4,
// winning a queen for a knight." Nothing here judges a position; when no
// detector found a reason, the text says so (rule 1).
import { Chess, type Color } from 'chess.js';
import { plyLabel } from '../app/navigation';
import { HABIT, offeredMaterial, type NoteConcept } from './explain';
import { explainLine, taughtFrom } from './lineexplain';
import type { Moment } from './coach';
import { pieceRef, winsPhrase } from './templates';

export interface WordsContext {
  /** The game's start position, for move numbers. */
  startFen: string;
  /** The player's colour (the one called "you"). */
  me: Color;
  /** The opponent's name, if the game has one. */
  opponent?: string;
  /** Concepts whose habit was already said in this game. */
  seen: Set<NoteConcept>;
  /**
   * A game studied (decision 63): nobody in it is "you". Each moment is about the side that moved, called by
   * this name ("Gukesh D"), the other side by theirs; pieces are named by colour ("White's knight").
   */
  study?: Record<Color, string>;
}

/** Pieces by colour in a studied game. */
const COLOUR_OWNER: Record<Color, string> = { w: "White's", b: "Black's" };

/** A moment's concept (a Lichess theme) as the habit it belongs to. */
const HABIT_OF: Record<string, NoteConcept | undefined> = {
  hangingPiece: 'loosePiece',
  loosePiece: 'loosePiece',
  fork: 'fork',
  discoveredAttack: 'discoveredAttack',
  pin: 'pin',
  skewer: 'skewer',
  backRankMate: 'backRankMate',
  smotheredMate: 'smotheredMate',
  trappedPiece: 'trappedPiece',
  capturingDefender: 'capturingDefender',
  sacrifice: 'sacrifice',
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const pawns = (cp: number) => (Math.abs(cp) / 100).toFixed(1);

/**
 * A concept sentence said about a move of a line: each sentence says which move it is about, since a later
 * move is not on the board yet. "That's a fork: …" becomes "Nd5 is a fork: …"; other forms keep "Nd5: …".
 */
export function aboutMove(san: string, text: string): string {
  if (text.startsWith("That's ")) return `${san} is ${text.slice(7)}`;
  if (/^That (traps|takes|offers) /.test(text)) return `${san} ${text.slice(5)}`;
  return `${san}: ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}

/** Whether playing `ucis` from `fen` ends in checkmate. */
export function endsInMate(fen: string, ucis: string[]): boolean {
  const chess = new Chess(fen);
  try {
    for (const u of ucis) chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
  } catch {
    return false;
  }
  return chess.isCheckmate();
}

/** The text for one moment (`ply` = moves played once the player's or opponent's move was made). */
export function momentWords(m: Moment, ply: number, ctx: WordsContext): { text: string } {
  const before = new Chess(m.fen);
  const move = before.move({ from: m.played.slice(0, 2), to: m.played.slice(2, 4), promotion: m.played[4] });
  const fenAfter = before.fen();
  const label = plyLabel(ctx.startFen, ply, move.san);
  const study = ctx.study;
  const moverColour = move.color;
  const otherColour: Color = moverColour === 'w' ? 'b' : 'w';
  const opp = study ? study[otherColour] : (ctx.opponent ?? 'your opponent');
  /** Who made the moment's move: "You", or the player's name in a studied game. */
  const subject = study ? study[moverColour] : 'You';
  const lineOpts = (player: Color) => (study ? { player, voice: 'review' as const, names: COLOUR_OWNER } : { player: ctx.me, voice: 'review' as const });
  const previous = { fen: m.fen, uci: m.played };
  const sentences: string[] = [];

  /** What a line wins: "winning a rook and a pawn" / "ending in checkmate" / "" when material doesn't change. */
  const winning = (fen: string, ucis: string[]) => {
    const t = taughtFrom(fen, ucis);
    return !t ? '' : t.mate ? 'ending in checkmate' : t.gain >= 1 ? `winning ${winsPhrase(t)}` : '';
  };
  const wins = (fen: string, ucis: string[]) => (winning(fen, ucis) ? `, ${winning(fen, ucis)}` : '');
  const itWins = (fen: string, ucis: string[]) => {
    const t = taughtFrom(fen, ucis);
    return !t ? '' : t.mate ? ' It ends in checkmate.' : t.gain >= 1 ? ` It wins ${winsPhrase(t)}.` : '';
  };
  const sans = (fen: string, ucis: string[]) => explainLine(fen, ucis, lineOpts(ctx.me)).map((s) => s.san).join(' ');
  /**
   * The concept sentences of a line: the first steps that name something (the idea is in the first
   * moves; later ones are follow-up), at most two, and the concept the habit belongs to.
   */
  const concepts = (fen: string, ucis: string[], prev?: typeof previous) => {
    // Only the moves of the side the line is good for: the other side's replies are forced or desperate,
    // and naming them ("b4 offers material") pulls the reader away from the idea.
    const named = explainLine(fen, ucis, { ...lineOpts(ctx.me), previous: prev })
      .slice(0, 3)
      .filter((s, i) => i % 2 === 0 && s.concept && s.text && !(i === 0 && m.label === 'brilliant' && s.concept === 'sacrifice'))
      .slice(0, 2);
    return { texts: named.map((s) => aboutMove(s.san, s.text)), first: named[0]?.concept as string | undefined };
  };
  /** A line that is the engine's best play, not a win the detectors found: named as such, nothing claimed. */
  const engineRuns = (fen: string, ucis: string[]) => (ucis.length > 1 ? ` The engine's line runs ${sans(fen, ucis)}.` : '');
  const runs = (fen: string, ucis: string[]) => (ucis.length > 1 ? ` The line runs ${sans(fen, ucis)}.` : '');
  const habit = (concept: string | undefined) => {
    const h = concept ? HABIT_OF[concept] : undefined;
    if (h && !ctx.seen.has(h)) {
      ctx.seen.add(h);
      sentences.push(HABIT[h]);
    }
  };
  const beyond = () => {
    if (m.beyond) sentences.push('This idea is a little beyond the patterns your level usually trains, but it was there.');
  };
  const poss = opp === 'your opponent' ? 'your opponent’s' : `${opp}'s`;
  const subjectWas = study ? subject : 'you';
  /** The opponent's move that gave the chance, "3…Nf6", when the moment knows it. */
  const blunderLabel = (() => {
    if (!m.blunder) return undefined;
    try {
      const san = new Chess(m.blunder.fen).move({ from: m.blunder.played.slice(0, 2), to: m.blunder.played.slice(2, 4), promotion: m.blunder.played[4] }).san;
      return plyLabel(ctx.startFen, ply - 1, san);
    } catch {
      return undefined;
    }
  })();
  const slip = m.prompted ? (blunderLabel ? `After ${poss} ${blunderLabel}, a mistake, ${subjectWas}` : `After ${opp === 'your opponent' ? 'their' : `${opp}'s`} mistake, ${subjectWas}`) : subject;

  /** A Brilliant or Great move in words: the engine's verdict and, for Brilliant, the material it offers. */
  const labelWords = (kind: 'brilliant' | 'great', moveLabel: string, mine: boolean): string => {
    if (kind === 'great') return `${mine ? moveLabel : 'It'} was the only good move here: every other move was much worse.`;
    const offer = offeredMaterial(m.fen, m.played);
    const what = offer ? `: it offered ${study ? pieceRef(offer.offered, move.to, true, { mine: COLOUR_OWNER[moverColour], other: '' }) : pieceRef(offer.offered, move.to, mine, 'their')}, and the engine says it holds up` : '';
    return `${mine ? `${moveLabel} was` : 'That was'} a brilliant move${what}.`;
  };

  switch (m.kind) {
    case 'mistake': {
      sentences.push(`${slip} played ${label}.`);
      if (m.answer?.length) {
        const first = m.answer[0];
        const firstSan = sans(fenAfter, [first]);
        sentences.push(`After that, ${opp} can play ${firstSan}${wins(fenAfter, m.answer)}.`);
        if (m.answer.length > 1 && m.answer.length <= 4) sentences.push(runs(fenAfter, m.answer).trim());
        const c = concepts(fenAfter, m.answer, previous);
        sentences.push(...c.texts);
        if (m.line?.length) sentences.push(`The engine preferred ${sans(m.fen, m.line)}.`);
        habit(c.first);
      } else if (m.line?.length) {
        sentences.push(`The engine preferred ${sans(m.fen, m.line)}, about ${pawns(m.lossCp ?? 0)} pawns better for ${study ? subject : 'you'}. I can't name a reason I can check.`);
      }
      beyond();
      break;
    }
    case 'missed-tactic': {
      const line = m.line ?? [];
      sentences.push(
        endsInMate(m.fen, line)
          ? `${slip} played ${label} and missed checkmate: ${sans(m.fen, line)}.`
          : `${slip} played ${label}, but ${study ? 'there was' : 'you had'} something stronger: ${sans(m.fen, line)}${wins(m.fen, line)}.`,
      );
      if (m.answer?.length) sentences.push(`It also lets ${opp} play ${sans(fenAfter, [m.answer[0]])}${wins(fenAfter, m.answer)}.`);
      const c = concepts(m.fen, line);
      sentences.push(...c.texts);
      habit(c.first);
      beyond();
      break;
    }
    case 'found-tactic': {
      const line = m.line ?? [m.played];
      const named = m.labelOnly ? [m.played] : line;
      if (m.prompted && blunderLabel) {
        const mates = endsInMate(m.fen, line);
        sentences.push(`${cap(poss)} ${blunderLabel} ${mates ? 'allowed checkmate' : 'was a mistake'}, and ${subjectWas} found the answer: ${label}.${mates ? '' : itWins(m.fen, line)}${runs(m.fen, line)}`);
      } else if (m.label) {
        sentences.push(`${study ? `${subject} played ${label}. ${labelWords(m.label, label, false)}` : labelWords(m.label, label, true)}${m.labelOnly ? engineRuns(m.fen, line) : itWins(m.fen, line) + runs(m.fen, line)}`);
      } else {
        sentences.push(`${study ? `Good find by ${subject}` : 'Good find'}: ${label}.${m.prompted ? ` ${cap(opp)} had just given something away.` : ''}${itWins(m.fen, line)}${runs(m.fen, line)}`);
      }
      const c = concepts(m.fen, named, undefined);
      sentences.push(...c.texts);
      habit(c.first);
      break;
    }
    case 'their-tactic': {
      const line = m.line ?? [m.played];
      sentences.push(`${cap(opp)} played ${label}.${m.label ? ` ${labelWords(m.label, label, false)}` : ''}${m.labelOnly ? engineRuns(m.fen, line) : itWins(m.fen, line) + runs(m.fen, line)}`);
      const c = concepts(m.fen, m.labelOnly ? [m.played] : line, undefined);
      sentences.push(...c.texts);
      habit(c.first);
      beyond();
      break;
    }
    case 'their-blunder': {
      const allowsMate = !!m.line?.length && endsInMate(fenAfter, m.line);
      sentences.push(
        allowsMate
          ? `${cap(opp)} played ${label}, which allowed checkmate.`
          : `${cap(opp)} played ${label}, which the engine rates about ${pawns(m.lossCp ?? 0)} pawns worse than ${m.better ? sans(m.fen, [m.better]) : 'the best move'}.`,
      );
      if (m.answered && m.line?.length) {
        sentences.push(
          m.answered === 'found'
            ? `You found the answer on your next move: ${sans(fenAfter, m.line)}${allowsMate ? '' : wins(fenAfter, m.line)}.`
            : `The answer was ${sans(fenAfter, m.line)}${allowsMate ? '' : wins(fenAfter, m.line)}. Your next move is the moment to look at.`,
        );
      } else if (m.line?.length) {
        sentences.push(`You could have punished it with ${sans(fenAfter, m.line)}${wins(fenAfter, m.line)}.`);
        const c = concepts(fenAfter, m.line);
        sentences.push(...c.texts);
        habit(c.first);
      } else {
        sentences.push("I can't name a reason I can check.");
      }
      beyond();
      break;
    }
  }
  return { text: sentences.filter(Boolean).join(' ') };
}
