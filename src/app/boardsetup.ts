// The board editor's rules (decision 92): a set-up board as a FEN, which castling it allows, and whether it is a
// position the app can play from. Board code only; the screen is `board-editor.ts`.
import { ImportError, readFen } from './pgnimport';

/** A set-up board: square ("e4") to a FEN letter (capital for White: "K", "p"…). */
export type Setup = Record<string, string>;
export type Side = 'w' | 'b';
export type Right = 'K' | 'Q' | 'k' | 'q';
export const RIGHTS: Right[] = ['K', 'Q', 'k', 'q'];

const FILES = 'abcdefgh';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** The pieces of a FEN's board part. */
export function setupFromFen(fen: string): Setup {
  const out: Setup = {};
  const rows = fen.trim().split(/\s+/)[0].split('/');
  rows.forEach((row, i) => {
    let file = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) file += Number(ch);
      else {
        if (file < 8 && i < 8) out[FILES[file] + (8 - i)] = ch;
        file++;
      }
    }
  });
  return out;
}

/** The board part of a FEN. */
export function boardFen(setup: Setup): string {
  const rows: string[] = [];
  for (let rank = 8; rank >= 1; rank--) {
    let row = '';
    let empty = 0;
    for (const f of FILES) {
      const p = setup[f + rank];
      if (!p) empty++;
      else {
        if (empty) row += empty;
        empty = 0;
        row += p;
      }
    }
    rows.push(row + (empty ? empty : ''));
  }
  return rows.join('/');
}

/** The castling rights the pieces allow: king and that rook still on their starting squares. */
export function possibleRights(setup: Setup): Record<Right, boolean> {
  return {
    K: setup.e1 === 'K' && setup.h1 === 'R',
    Q: setup.e1 === 'K' && setup.a1 === 'R',
    k: setup.e8 === 'k' && setup.h8 === 'r',
    q: setup.e8 === 'k' && setup.a8 === 'r',
  };
}

/** The whole FEN: side to move, the rights wanted that the pieces allow, no en passant, move 1. */
export function setupFen(setup: Setup, turn: Side, wanted: Partial<Record<Right, boolean>>): string {
  const can = possibleRights(setup);
  const rights = RIGHTS.filter((r) => wanted[r] && can[r]).join('') || '-';
  return `${boardFen(setup)} ${turn} ${rights} - 0 1`;
}

/**
 * Can the app play from this set-up? `ok` with the FEN, or a sentence saying what to fix. The common slips come
 * first in the player's words (kings, pawns on the end ranks), then the import's own check (the side that just
 * moved in check, a position already over).
 */
export function checkSetup(setup: Setup, turn: Side, wanted: Partial<Record<Right, boolean>>): { ok: true; fen: string } | { ok: false; message: string } {
  const pieces = Object.entries(setup);
  const count = (p: string) => pieces.filter(([, v]) => v === p).length;
  for (const [king, side] of [['K', 'White'], ['k', 'Black']] as const) {
    const n = count(king);
    if (n === 0) return { ok: false, message: `${side} needs a king.` };
    if (n > 1) return { ok: false, message: `${side} has ${n} kings: one only.` };
  }
  const endPawn = pieces.find(([sq, p]) => (p === 'P' || p === 'p') && (sq[1] === '1' || sq[1] === '8'));
  if (endPawn) return { ok: false, message: `A pawn can’t stand on ${endPawn[0]} (the first or last rank).` };
  for (const [p, side] of [['P', 'White'], ['p', 'Black']] as const) if (count(p) > 8) return { ok: false, message: `${side} has more than 8 pawns.` };
  const fen = setupFen(setup, turn, wanted);
  try {
    readFen(fen);
  } catch (e) {
    const text = e instanceof ImportError ? e.message : 'That position can’t be played.';
    return { ok: false, message: text.replace(/^That FEN is not a position the app can use: /, '').replace(/^./, (c) => c.toUpperCase()) };
  }
  return { ok: true, fen };
}
