// The coach's words during a game against a friend (decisions 84, 91). It may only say what both players can
// already see: the opening's name, what just happened on the board (a trade, a check, castling, a piece moved
// off an attack, a promotion, material, queens off, the endgame) and the clocks (a long think, after it). Never a judgement of a move, a threat, a plan or who stands
// better: those would help one player against the other, so they wait for the summary after the game.
//
// Two kinds of remark, at most one every `GAP` plies: events of the move just played (said then or never) and
// states the game is in (said once; one held back by the gap is said at the next quiet moment if still true).
import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';
import { materialBalance } from './facts';
import type { OpeningBook } from './openings';

/** Plies between two remarks at least. */
export const GAP = 2;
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

/** How much one side is up: in pawns when only pawns differ, else in points (a knight for a pawn is 2 points, not "two pawns"). */
const amount = (n: number, pawnsOnly: boolean) => (pawnsOnly ? (n === 1 ? 'a pawn' : n === 2 ? 'two pawns' : `${n} pawns`) : `${n} points`);

const NAME: Record<PieceSymbol, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const WORTH: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

/** "1:05" or "45 seconds". */
const duration = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} seconds` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** A think long enough to mention in a game of `base` ms: a tenth of the clock, from 20 s to a minute. */
export const longThink = (base: number) => Math.min(60_000, Math.max(20_000, base / 10));

type Remark = { key: string; text: string; balance?: number };

export class FriendTalk {
  private said = new Set<string>();
  private last = -GAP;
  private ply = 0;
  private material = 0;
  private opening?: { name: string; ply: number };
  private castled: Partial<Record<Color, 'k' | 'q'>> = {};
  private chess: Chess;
  private prev?: Move;
  /** Captures since the material last settled. */
  private taken: Move[] = [];

  /** `me` is the player this coach talks to; `them` the friend's name. */
  constructor(
    private book: OpeningBook | undefined,
    private me: Color,
    /** The friend's name; set again once they join. */
    public them: string,
    startFen = new Chess().fen(),
    /** A move's time worth a remark (`longThink`); none in a game without a clock. */
    private think?: number,
  ) {
    this.chess = new Chess(startFen);
    this.material = materialBalance(this.chess, me); // a game from a position may start unlevel
  }

  /** Moves seen so far. */
  get plies(): number {
    return this.ply;
  }

  /**
   * The next move of the game (UCI). Returns what the coach says after it, or undefined. `quiet` replays a
   * move without speaking (a game reopened): what was true then counts as said. `spent` is the mover's time
   * on it, when known.
   */
  after(uci: string, quiet = false, spent?: number): string | undefined {
    const escaped = this.escapes(uci);
    const move = this.chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    this.ply++;
    if (move.san.startsWith('O-O')) this.castled[move.color] ??= move.san === 'O-O' ? 'k' : 'q';
    const name = this.book?.lookup(this.chess.fen())?.name;
    if (name) this.opening = { name, ply: this.ply };
    if (move.captured) this.taken.push(move);
    const settled = !move.captured && !move.promotion && !this.chess.inCheck();
    const event = this.event(move, escaped, spent);
    const say = event ?? this.candidate(settled);
    this.prev = move;
    if (settled) this.taken = [];
    if (event?.key.startsWith('once:')) this.said.add(event.key); // said or not, it was this move's
    if (!say) return undefined;
    if (quiet) return this.drain();
    if (this.ply - this.last < GAP) return undefined;
    this.mark(say);
    this.last = this.ply;
    return say.text;
  }

  private who(c: Color): string {
    return c === this.me ? 'You' : this.them;
  }

  private whose(c: Color): string {
    return c === this.me ? 'your' : `${this.them}'s`;
  }

  /**
   * Before `uci` is played: is it a piece (not a pawn or king) stepping off an attack, one by a cheaper piece
   * or one on an undefended piece, without taking anything? Board code only, and only what was on the board.
   */
  private escapes(uci: string): PieceSymbol | undefined {
    const c = this.chess;
    const from = uci.slice(0, 2) as Square;
    const piece = c.get(from);
    if (!piece || piece.type === 'p' || piece.type === 'k' || c.get(uci.slice(2, 4) as Square)) return undefined;
    if (c.inCheck()) return undefined;
    const foe: Color = piece.color === 'w' ? 'b' : 'w';
    const attackers = c.attackers(from, foe);
    if (!attackers.length) return undefined;
    const cheaper = attackers.some((sq) => WORTH[c.get(sq)!.type] < WORTH[piece.type]);
    const defended = c.attackers(from, piece.color).length > 0;
    return cheaper || !defended ? piece.type : undefined;
  }

  /** A remark about the move just played, said now or never. */
  private event(move: Move, escaped: PieceSymbol | undefined, spent: number | undefined): Remark | undefined {
    const by = this.who(move.color);
    if (move.promotion) return { key: `promo:${this.ply}`, text: move.promotion === 'q' ? `A new queen for ${by === 'You' ? 'you' : by}.` : `${by} ${by === 'You' ? 'promote' : 'promotes'} to a ${NAME[move.promotion]}.` };
    if (this.chess.inCheck() && !this.chess.isCheckmate() && !this.said.has('once:check')) return { key: 'once:check', text: 'The first check of the game.' };
    const p = this.prev;
    if (move.captured && p?.captured && p.to === move.to && move.captured !== 'q' && move.captured !== 'p' && WORTH[move.captured] === WORTH[p.captured]) {
      const text = move.captured === p.captured ? `${NAME[move.captured][0].toUpperCase()}${NAME[move.captured].slice(1)}s traded.` : `A ${NAME[p.captured]} and a ${NAME[move.captured]} traded.`;
      return { key: `trade:${this.ply}`, text };
    }
    if (move.san.startsWith('O-O') && !this.said.has(`once:castle:${move.color}`)) {
      const side = move.san === 'O-O' ? 'kingside' : 'queenside';
      return { key: `once:castle:${move.color}`, text: `${by} ${by === 'You' ? 'castle' : 'castles'} ${side}.` };
    }
    if (spent !== undefined && this.think && spent >= this.think) return { key: `think:${this.ply}`, text: `${by} spent ${duration(spent)} on that move.` };
    if (escaped) return { key: `escape:${this.ply}`, text: by === 'You' ? `You move your ${NAME[escaped]} off the attack.` : `${by} moves the ${NAME[escaped]} off the attack.` };
    return undefined;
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

  private candidate(settled: boolean): Remark | undefined {
    const c = this.chess;
    const count = pieceCount(c);
    // Material first: a capture just settled is fresher than the other states, which can wait.
    if (settled) {
      const bal = materialBalance(c, this.me);
      if (bal !== this.material) {
        const pawnsOnly = ['n', 'b', 'r', 'q'].every((p) => count('w' + p) === count('b' + p));
        const level = bal === 0 ? 'Material is level again.' : bal > 0 ? `You’re ${amount(bal, pawnsOnly)} up on material.` : `${this.them} is ${amount(-bal, pawnsOnly)} up on material.`;
        const t = this.taken.length === 1 ? this.taken[0] : undefined;
        const took = t?.captured && t.captured !== 'p' ? `${this.who(t.color)} took ${this.whose(t.color === 'w' ? 'b' : 'w')} ${NAME[t.captured]}. ` : '';
        const text = took + level;
        return { key: `material:${bal}:${this.ply}`, text, balance: bal };
      }
    }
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
