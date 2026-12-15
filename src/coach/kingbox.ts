// The king's box (Dec 16, the user's call): which squares a king can still go to, counted by board code, to
// show how a mate squeezes the king. Used by an endgame's "watch it done" and, if the player turns it on, while
// they play it. Every claim here is a count on the board: no engine, no written method.
import { Chess, type Color, type Square } from 'chess.js';

export interface KingBox {
  /** The boxed king's square. */
  king: Square;
  /** The squares that king can move to now (as if it were its move). */
  squares: Square[];
  /** The king is in check. */
  check: boolean;
  /** The boxed side has no legal move at all and isn't in check: stalemate if it were its move. */
  noMoves: boolean;
}

/** The position with `color` to move (en passant cleared), for counting its moves. */
function asMover(fen: string, color: Color): Chess {
  const parts = fen.split(' ');
  if (parts[1] === color) return new Chess(fen);
  parts[1] = color;
  parts[3] = '-';
  return new Chess(parts.join(' '), { skipValidation: true });
}

function kingOf(chess: Chess, color: Color): Square | undefined {
  for (const row of chess.board()) for (const sq of row) if (sq?.type === 'k' && sq.color === color) return sq.square;
  return undefined;
}

/** `color`'s king's squares in this position. Undefined when it has no king (a broken position). */
export function kingBox(fen: string, color: Color): KingBox | undefined {
  const chess = asMover(fen, color);
  const king = kingOf(chess, color);
  if (!king) return undefined;
  const moves = chess.moves({ verbose: true });
  const squares = moves.filter((m) => m.piece === 'k' && !m.flags.includes('k') && !m.flags.includes('q')).map((m) => m.to);
  const check = chess.inCheck();
  return { king, squares, check, noMoves: !moves.length && !check };
}

export interface BoxStep {
  box: KingBox;
  /** Squares the move took from the king (it could go there before; the moved piece covers them now). */
  taken: Square[];
  /** Where the moved piece stands (the arrows start there). */
  from: Square;
}

/**
 * What a move did to `boxed`'s king: its squares after the move, and those the moved piece took away. A move by
 * the boxed side itself takes nothing (its king moved, or it blocked).
 */
export function boxStep(fenBefore: string, uci: string, boxed: Color): BoxStep | undefined {
  const chess = new Chess(fenBefore);
  const mover = chess.turn();
  const before = kingBox(fenBefore, boxed);
  const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  const after = kingBox(chess.fen(), boxed);
  if (!before || !after) return undefined;
  let taken: Square[] = [];
  if (mover !== boxed) {
    // Attacks counted with the boxed king lifted off, so a line through its square still counts.
    const probe = new Chess(chess.fen());
    probe.remove(after.king);
    taken = before.squares.filter((sq) => !after.squares.includes(sq) && probe.attackers(sq, mover).includes(move.to));
  }
  return { box: after, taken, from: move.to };
}

const SIDE: Record<Color, string> = { w: 'White', b: 'Black' };

const list = (sqs: string[]) => (sqs.length === 1 ? sqs[0] : `${sqs.slice(0, -1).join(', ')} and ${sqs[sqs.length - 1]}`);

/** The note for a step: "That takes d7 and d8. Black's king has 2 squares left." `toMove` is who moves next. */
export function boxWords(step: BoxStep, boxed: Color, toMove: Color, mate: boolean): string {
  const { box, taken } = step;
  const who = `${SIDE[boxed]}'s king`;
  if (mate) return `Checkmate: ${who} has no squares and is in check.`;
  const took = taken.length ? `That takes ${list(taken)}. ` : '';
  const n = box.squares.length;
  const count = n === 0 ? `${who} has no squares left` : `${who} has ${n} square${n === 1 ? '' : 's'} left`;
  const check = box.check ? ', and it is in check' : '';
  let warn = '';
  if (box.noMoves && toMove !== boxed) warn = ` ${SIDE[toMove]}'s next move must give check or free a square, or it's stalemate.`;
  return `${took}${count}${check}.${warn}`;
}

/** Board marks for a step: a circle on each square the king has, arrows for the squares taken, a ring on the king. */
export function boxShapes(step: BoxStep): { orig: Square; dest?: Square; brush: string }[] {
  const { box, taken, from } = step;
  const shapes: { orig: Square; dest?: Square; brush: string }[] = box.squares.map((sq) => ({ orig: sq, brush: 'green' }));
  for (const sq of taken) shapes.push({ orig: from, dest: sq, brush: 'red' });
  if (box.check) shapes.push({ orig: box.king, brush: 'red' });
  else if (box.noMoves) shapes.push({ orig: box.king, brush: 'yellow' });
  return shapes;
}
