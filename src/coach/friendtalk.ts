// The coach's words during a game against a friend (decision 84). It may only say what both players can
// already see: the opening's name, what just happened on the board (queens off, kings castled on opposite
// sides, material, the endgame) and the clocks. Never a judgement of a move, a threat, a plan or who stands
// better: those would help one player against the other, so they wait for the summary after the game.
//
// Every remark is a state the game is in (not an event), said once, at most one every `GAP` plies, so a
// remark held back by the gap is still said at the next quiet moment if it is still true.
import { Chess, type Color } from 'chess.js';
import { materialBalance } from './facts';
import type { OpeningBook } from './openings';

/** Plies between two remarks at least. */
export const GAP = 4;
/**
 * The opening's name (the deepest one reached) is said once no new name has come for `QUIET_BOOK` plies (the
 * game has left the named lines; named positions are sparse, so one unnamed move isn't enough), or by
 * `OPENING_BY_PLY` if it stays in them.
 */
export const QUIET_BOOK = 4;
export const OPENING_BY_PLY = 16;

/** Names too general to be worth saying ("King's Pawn Game" after 1.e4). */
const GENERIC = new Set(["King's Pawn Game", "Queen's Pawn Game", 'Indian Defense', 'Zukertort Opening', "Van't Kruijs Opening", 'Hungarian Opening', "Queen's Pawn Game: Accelerated London System"]);

const pieceCount = (chess: Chess) => {
  const n: Record<string, number> = {};
  for (const row of chess.board()) for (const sq of row) if (sq) n[sq.color + sq.type] = (n[sq.color + sq.type] ?? 0) + 1;
  return (k: string) => n[k] ?? 0;
};

const amount = (n: number) => (n === 1 ? 'a pawn' : n === 2 ? 'two pawns' : `${n} points`);

export class FriendTalk {
  private said = new Set<string>();
  private last = -GAP;
  private ply = 0;
  private material = 0;
  private opening?: { name: string; ply: number };
  private castled: Partial<Record<Color, 'k' | 'q'>> = {};
  private chess: Chess;

  /** `me` is the player this coach talks to; `them` the friend's name. */
  constructor(
    private book: OpeningBook | undefined,
    private me: Color,
    private them: string,
    startFen = new Chess().fen(),
  ) {
    this.chess = new Chess(startFen);
  }

  /** Moves seen so far. */
  get plies(): number {
    return this.ply;
  }

  /**
   * The next move of the game (UCI). Returns what the coach says after it, or undefined. `quiet` replays a
   * move without speaking (a game reopened): what was true then counts as said.
   */
  after(uci: string, quiet = false): string | undefined {
    const move = this.chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    this.ply++;
    if (move.san.startsWith('O-O')) this.castled[move.color] ??= move.san === 'O-O' ? 'k' : 'q';
    const name = this.book?.lookup(this.chess.fen())?.name;
    if (name) this.opening = { name, ply: this.ply };
    const settled = !move.captured && !move.promotion && !this.chess.inCheck();
    const say = this.candidate(settled);
    if (!say) return undefined;
    if (quiet) return this.drain();
    if (this.ply - this.last < GAP) return undefined;
    this.mark(say);
    this.last = this.ply;
    return say.text;
  }

  /** When replaying quietly, every remark true now counts as said. */
  private drain(): undefined {
    for (let i = 0; i < 8; i++) {
      const more = this.candidate(true);
      if (!more) break;
      this.mark(more);
    }
    return undefined;
  }

  private mark(s: { key: string; balance?: number }): void {
    this.said.add(s.key);
    if (s.key === 'pawns') this.said.add('endgame');
    if (s.balance !== undefined) this.material = s.balance;
  }

  private candidate(settled: boolean): { key: string; text: string; balance?: number } | undefined {
    const c = this.chess;
    const count = pieceCount(c);
    const op = this.opening;
    if (op && !this.said.has('opening') && (this.ply - op.ply >= QUIET_BOOK || this.ply >= OPENING_BY_PLY) && this.ply >= 3 && !GENERIC.has(op.name))
      return { key: 'opening', text: `This opening is the ${op.name}.` };
    const queens = count('wq') + count('bq');
    if (!queens && !this.said.has('queens') && this.ply > 1) return { key: 'queens', text: 'The queens are off the board.' };
    const w = this.castled.w;
    const b = this.castled.b;
    if (w && b && w !== b && !this.said.has('opposite')) return { key: 'opposite', text: 'The kings have castled on opposite sides.' };
    const pieces = (col: Color) => count(col + 'n') + count(col + 'b') + count(col + 'r') + count(col + 'q');
    const total = pieces('w') + pieces('b');
    if (!total && !this.said.has('pawns')) return { key: 'pawns', text: 'Just kings and pawns left now.' };
    if (!queens && total <= 4 && !this.said.has('endgame')) {
      const rooksOnly = total === count('wr') + count('br');
      return { key: 'endgame', text: rooksOnly ? 'A rook endgame now.' : 'We’re into the endgame now.' };
    }
    if (settled) {
      const bal = materialBalance(c, this.me);
      if (bal !== this.material) {
        const text = bal === 0 ? 'Material is level again.' : bal > 0 ? `You’re ${amount(bal)} up on material.` : `${this.them} is ${amount(-bal)} up on material.`;
        return { key: `material:${bal}:${this.ply}`, text, balance: bal };
      }
    }
    return undefined;
  }
}

/** A remark about the clocks in a live game: a side under a minute, once each, when the game started with 3 minutes or more. */
export function clockRemark(base: number, mine: number, theirs: number, them: string, said: Set<string>): string | undefined {
  if (base < 180_000) return undefined;
  if (mine < 60_000 && !said.has('clock:me')) {
    said.add('clock:me');
    return 'Under a minute on your clock.';
  }
  if (theirs < 60_000 && !said.has('clock:them')) {
    said.add('clock:them');
    return `${them} is under a minute.`;
  }
  return undefined;
}

/** What the summary needs of a moment the review found (`SavedMoment`). */
export interface SummaryMoment {
  kind: 'mistake' | 'missed-tactic' | 'found-tactic' | 'their-tactic' | 'their-blunder';
  ply: number;
  lossCp?: number;
}

/** Most moments named in the summary; the rest wait in Game review. */
export const SUMMARY_MOMENTS = 3;

/**
 * The coach's words right after a friend game, from the review of the whole game (both sides, the engine's):
 * how each side played (`performance`, `performanceLine`'s words) and the moments that stood out, by move.
 */
export function friendSummary(moments: SummaryMoment[], performance: string, them: string): string {
  const total = moments.length;
  const head = performance ? `${performance} ` : '';
  if (!total) return `${head}No big swings in this one. You can still step through it in Review.`;
  const top = [...moments]
    .sort((a, b) => (b.lossCp ?? 0) - (a.lossCp ?? 0))
    .slice(0, SUMMARY_MOMENTS)
    .sort((a, b) => a.ply - b.ply);
  const move = (m: SummaryMoment) => `move ${Math.ceil(m.ply / 2)}`;
  const words = top.map((m) => {
    switch (m.kind) {
      case 'mistake':
        return `a slip of yours on ${move(m)}`;
      case 'missed-tactic':
        return `a chance you missed on ${move(m)}`;
      case 'found-tactic':
        return `your tactic on ${move(m)}`;
      case 'their-tactic':
        return `${them}'s tactic on ${move(m)}`;
      case 'their-blunder':
        return `${them}'s slip on ${move(m)}`;
    }
  });
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
  const more = total > top.length ? ` (${total} moments in all)` : '';
  return `${head}What stood out: ${list}${more}. Tap Review and we'll go through ${total === 1 ? 'it' : 'them'} together.`;
}
