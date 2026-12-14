// The friend-game protocol, pure. Each seat (host, guest) publishes one replaceable event holding its whole
// view of the game (a SeatState); `merge` builds the game from the two. Rules:
// - each ply's move is trusted only from the side that played it, and checked legal with chess.js;
// - a takeback is a "cut": both seats keep the list of cuts (the ply count each takeback went back to), and
//   a seat that hasn't seen the latest cut is trusted only below it, so a stale event can't bring moves back;
// - clocks: each side's time is measured on its own phone and reported with its move (increment included);
//   the phone that shows the clock runs the side to move from when that phone got the last move (no clock skew);
// - results the seats record (resign, abort, timeout, agreement, a timeout claim) plus the board's own.
// Friends only: this keeps honest phones in step; it isn't built to stop a friend who edits their app.
import { Chess } from 'chess.js';
import type { ClockSnapshot, TimeControl } from '../app/clock';
import type { Color } from '../app/game';

export type DailyDays = 1 | 2 | 3 | 7;
export type FriendTC = ({ kind: 'live' } & TimeControl) | { kind: 'daily'; days: DailyDays };
export type Seat = 'host' | 'guest';
export type OfferType = 'draw' | 'takeback' | 'rematch';

export const DAY = 86_400_000;
/** The opponent's phone may claim a live flag this long after the clock reached zero (the flagged phone is quiet). */
export const LIVE_GRACE = 5_000;
/** The same for a daily deadline (phones' clocks may differ a little). */
export const DAILY_GRACE = 60_000;

/** The game's setup, in the host's event only. */
export interface Setup {
  gid: string;
  tc: FriendTC;
  /** Resolved at creation ("random" picks here). */
  hostColor: Color;
  /** Wall time the game was made (ms; the host's phone). */
  created: number;
  /** The game this one is a rematch of. */
  prev?: string;
  /** A rematch keeps the seat for the same friend. */
  guestPk?: string;
}

/** A ply as a seat reports it. Own moves carry the mover's time left after the move (`l`, live games). */
export interface SeatMove {
  /** UCI, e.g. "e2e4", "e7e8q". */
  u: string;
  /** Mover's time left after this move, increment included (ms; live games, own moves). */
  l?: number;
  /** Wall time on the reporting phone when the move was made or first seen (ms). */
  t: number;
}

export interface Offer {
  id: string;
  type: OfferType;
  /** Ply count when offered. */
  at: number;
  /** Takeback: the ply count to go back to. */
  to?: number;
}

export interface Answer {
  /** The other seat's offer id. */
  id: string;
  accept: boolean;
}

export type EndReason = 'resign' | 'abort' | 'timeout' | 'claim' | 'agreement';

/**
 * A result a seat records: about itself (resign, abort, its own flag), a draw it agreed to, or a claim that
 * the other side's time ran out (void if a move of theirs then shows up).
 */
export interface SeatEnd {
  reason: EndReason;
  /** Ply count when recorded. */
  at: number;
  t: number;
}

export interface SeatState {
  v: 1;
  gid: string;
  seat: Seat;
  /** Grows with every publish; the newest state wins whatever order relays deliver in. */
  seq: number;
  /** Wall time of this publish (ms). */
  t: number;
  name: string;
  setup?: Setup;
  /** Host: the guest's key it accepted (the first joiner). */
  guest?: string;
  /** The whole game as this seat sees it. */
  moves: SeatMove[];
  /** Takebacks so far: the ply count each went back to. */
  cuts: number[];
  offer?: Offer;
  answer?: Answer;
  end?: SeatEnd;
  /** The event's created_at (s), kept so a phone that comes back keeps its events newer than before. */
  c?: number;
}

export type ResultReason = 'checkmate' | 'stalemate' | 'insufficient' | 'repetition' | 'fifty' | 'resign' | 'timeout' | 'agreement' | 'abort';

export interface FriendResult {
  winner: Color | null;
  reason: ResultReason;
  /** Who resigned, aborted or ran out of time. */
  by?: Color;
  /** Ply count at the end. */
  at: number;
}

export interface MergedMove {
  uci: string;
  san: string;
  by: Color;
  /** Mover's time left after the move (live). */
  left?: number;
  /** Mover's wall time of the move (ms; daily deadlines). */
  t: number;
}

export interface OfferView {
  id: string;
  type: OfferType;
  from: Seat;
  color: Color;
  at: number;
  to?: number;
}

export interface Rejected {
  seat: Seat;
  ply: number;
  uci: string;
  why: 'illegal' | 'off-line';
}

export interface MergedGame {
  gid: string;
  setup?: Setup;
  colors?: Record<Seat, Color>;
  names: Record<Color, string>;
  moves: MergedMove[];
  cuts: number[];
  fen: string;
  turn: Color;
  result?: FriendResult;
  /** An offer waiting for an answer. */
  offer?: OfferView;
  /** Offers answered (the latest of each seat), for "declined" notes and rematch / takeback follow-up. */
  answered: (OfferView & { accept: boolean })[];
  /** Moves not taken (diagnostics). */
  rejected: Rejected[];
}

export const other = (c: Color): Color => (c === 'white' ? 'black' : 'white');
const START = new Chess().fen();

export function seatColor(setup: Setup, seat: Seat): Color {
  return seat === 'host' ? setup.hostColor : other(setup.hostColor);
}

/** Builds the game from the two seats' latest states (either may be missing). */
export function merge(host?: SeatState, guest?: SeatState): MergedGame {
  const setup = host?.setup;
  const gid = setup?.gid ?? host?.gid ?? guest?.gid ?? '';
  const empty: MergedGame = { gid, setup, names: { white: '', black: '' }, moves: [], cuts: [], fen: START, turn: 'white', answered: [], rejected: [] };
  if (!setup) return empty;
  const colors: Record<Seat, Color> = { host: setup.hostColor, guest: other(setup.hostColor) };
  const seats: Record<Seat, SeatState | undefined> = { host, guest };
  const bySide: Record<Color, SeatState | undefined> = { white: undefined, black: undefined };
  bySide[colors.host] = host;
  bySide[colors.guest] = guest;
  const names: Record<Color, string> = { white: bySide.white?.name ?? '', black: bySide.black?.name ?? '' };

  // takebacks: the longest list of cuts is the truth; a seat behind it is trusted only below the cuts it missed
  const cuts = [host?.cuts ?? [], guest?.cuts ?? []].reduce((a, b) => (b.length > a.length ? b : a));
  const trustUntil = (s: SeatState): number => {
    const missed = cuts.slice(s.cuts.length);
    return missed.length ? Math.min(...missed) : Infinity;
  };

  const chess = new Chess();
  const moves: MergedMove[] = [];
  const rejected: Rejected[] = [];
  const agree = new Map<SeatState, number>();
  for (let i = 0; ; i++) {
    const by: Color = i % 2 === 0 ? 'white' : 'black';
    const s = bySide[by];
    if (!s || i >= s.moves.length || i >= trustUntil(s)) break;
    // the mover's own list must match the game so far (its move was made on this position)
    let a = agree.get(s) ?? 0;
    while (a < i && s.moves[a].u === moves[a].uci) a++;
    agree.set(s, a);
    const m = s.moves[i];
    if (a < i) {
      rejected.push({ seat: s.seat, ply: i, uci: m.u, why: 'off-line' });
      break;
    }
    let san: string;
    try {
      san = chess.move({ from: m.u.slice(0, 2), to: m.u.slice(2, 4), promotion: m.u[4] || undefined }).san;
    } catch {
      rejected.push({ seat: s.seat, ply: i, uci: m.u, why: 'illegal' });
      break;
    }
    moves.push({ uci: m.u, san, by, left: typeof m.l === 'number' ? m.l : undefined, t: m.t });
    if (chess.isGameOver()) break;
  }

  const n = moves.length;
  const fen = chess.fen();
  const turn: Color = chess.turn() === 'w' ? 'white' : 'black';

  // results: the board's, and the seats'; the earliest (by ply count) wins
  type Cand = FriendResult & { rank: number; t: number };
  const cands: Cand[] = [];
  const board = boardResult(chess, turn, n);
  if (board) cands.push({ ...board, rank: 0, t: 0 });
  (['host', 'guest'] as const).forEach((seat, idx) => {
    const s = seats[seat];
    const e = s?.end;
    if (!e) return;
    const me = colors[seat];
    let r: FriendResult | undefined;
    switch (e.reason) {
      case 'resign':
        r = { winner: other(me), reason: 'resign', by: me, at: e.at };
        break;
      case 'abort':
        if (e.at < 2) r = { winner: null, reason: 'abort', by: me, at: e.at };
        break;
      case 'agreement':
        r = { winner: null, reason: 'agreement', at: e.at };
        break;
      case 'timeout':
        if (n <= e.at) r = timeoutResult(chess, me, e.at, n);
        break;
      case 'claim':
        if (n <= e.at) r = timeoutResult(chess, other(me), e.at, n);
        break;
    }
    if (r) cands.push({ ...r, rank: 1 + idx, t: e.t });
  });
  cands.sort((x, y) => x.at - y.at || x.rank - y.rank || x.t - y.t);
  const result = cands[0] ? stripCand(cands[0]) : undefined;

  // offers
  let offer: OfferView | undefined;
  const answered: MergedGame['answered'] = [];
  for (const seat of ['host', 'guest'] as const) {
    const s = seats[seat];
    const o = s?.offer;
    if (!o) continue;
    const view: OfferView = { id: o.id, type: o.type, from: seat, color: colors[seat], at: o.at, to: o.to };
    const ans = seats[seat === 'host' ? 'guest' : 'host']?.answer;
    if (ans && ans.id === o.id) {
      answered.push({ ...view, accept: ans.accept });
      continue;
    }
    if (!offer && offerValid(o, colors[seat], moves, result)) offer = view;
  }

  return { gid, setup, colors, names, moves, cuts, fen, turn, result, offer, answered, rejected };
}

function stripCand(c: FriendResult & { rank: number; t: number }): FriendResult {
  const r: FriendResult = { winner: c.winner, reason: c.reason, at: c.at };
  if (c.by) r.by = c.by;
  return r;
}

function offerValid(o: Offer, from: Color, moves: MergedMove[], result: FriendResult | undefined): boolean {
  const n = moves.length;
  switch (o.type) {
    case 'rematch':
      return !!result;
    case 'draw':
      // stands until the other side has moved (an offer made with one's own move stays)
      return !result && (n === o.at || (n === o.at + 1 && moves[o.at].by === from));
    case 'takeback':
      return !result && n === o.at && o.to !== undefined && o.to >= 0 && o.to < n;
  }
}

function boardResult(chess: Chess, turn: Color, n: number): FriendResult | undefined {
  if (chess.isCheckmate()) return { winner: other(turn), reason: 'checkmate', at: n };
  if (chess.isStalemate()) return { winner: null, reason: 'stalemate', at: n };
  if (chess.isInsufficientMaterial()) return { winner: null, reason: 'insufficient', at: n };
  if (chess.isThreefoldRepetition()) return { winner: null, reason: 'repetition', at: n };
  if (chess.isDrawByFiftyMoves()) return { winner: null, reason: 'fifty', at: n };
  return undefined;
}

/** A side out of time: the other side wins if it has mating material; before both have moved, an abort. */
function timeoutResult(chess: Chess, flagged: Color, at: number, n: number): FriendResult {
  if (n < 2) return { winner: null, reason: 'abort', by: flagged, at };
  const winner = other(flagged);
  return { winner: canMate(chess, winner) ? winner : null, reason: 'timeout', by: flagged, at };
}

/** Whether a side has the material to mate at all (a lone king, or king and one minor piece, can't). */
export function canMate(chess: Chess, side: Color): boolean {
  const c = side === 'white' ? 'w' : 'b';
  let minors = 0;
  for (const row of chess.board())
    for (const sq of row) {
      if (!sq || sq.color !== c) continue;
      if (sq.type === 'p' || sq.type === 'r' || sq.type === 'q') return true;
      if (sq.type === 'n' || sq.type === 'b') minors++;
    }
  return minors >= 2;
}

// ---------------------------------------------------------------------------------------------------------
// Clocks and deadlines

/**
 * The live clock as this phone shows it. Each side's time is its own last report; the side to move runs
 * from `since` (when this phone got the last move or made it). The clocks start after both sides' first moves.
 */
export function liveClock(g: MergedGame, since: number): ClockSnapshot | undefined {
  const tc = g.setup?.tc;
  if (!tc || tc.kind !== 'live') return undefined;
  const left: Record<Color, number> = { white: tc.base, black: tc.base };
  for (const m of g.moves) if (m.left !== undefined) left[m.by] = m.left;
  if (g.result?.reason === 'timeout' && g.result.by) left[g.result.by] = 0;
  const running = !g.result && g.moves.length >= 2 ? g.turn : null;
  return { tc: { base: tc.base, inc: tc.inc }, white: left.white, black: left.black, running, since };
}

/** A side's time left at `now`. */
export function clockLeft(c: ClockSnapshot, side: Color, now: number): number {
  const base = c[side];
  return c.running === side ? base - (now - c.since) : base;
}

/** Daily games: when the side to move runs out of time (ms), or undefined when the game is over. */
export function dailyDeadline(g: MergedGame): number | undefined {
  const tc = g.setup?.tc;
  if (!tc || tc.kind !== 'daily' || g.result) return undefined;
  const last = g.moves.length ? g.moves[g.moves.length - 1].t : g.setup!.created;
  return last + tc.days * DAY;
}

export interface FlagState {
  /** The side whose time has run out. */
  flagged?: Color;
  /** This phone's side may claim it now (the other side's time ran out and its phone has gone quiet). */
  claimable: boolean;
}

export function flagState(g: MergedGame, me: Color, now: number, since: number): FlagState {
  if (g.result || !g.setup) return { claimable: false };
  if (g.setup.tc.kind === 'live') {
    const c = liveClock(g, since)!;
    if (!c.running) return { claimable: false };
    const left = clockLeft(c, c.running, now);
    if (left > 0) return { claimable: false };
    return { flagged: c.running, claimable: c.running !== me && left <= -LIVE_GRACE };
  }
  const d = dailyDeadline(g)!;
  if (now < d) return { claimable: false };
  return { flagged: g.turn, claimable: g.turn !== me && now >= d + DAILY_GRACE };
}

// ---------------------------------------------------------------------------------------------------------
// Helpers for the game driver

/** The ply count a takeback by `side` goes back to (its own last move undone), or undefined. */
export function takebackTarget(g: MergedGame, side: Color): number | undefined {
  for (let i = g.moves.length - 1; i >= 0; i--) if (g.moves[i].by === side) return i;
  return undefined;
}

/** Abort instead of resign: before both sides have made a move. */
export function canAbort(g: MergedGame): boolean {
  return !g.result && g.moves.length < 2;
}

export function uciOk(u: unknown): u is string {
  return typeof u === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u);
}

/** A decrypted message as a SeatState, or undefined when it doesn't have the shape. */
export function parseSeatState(x: unknown): SeatState | undefined {
  const s = x as Partial<SeatState> | null;
  if (!s || typeof s !== 'object' || s.v !== 1) return undefined;
  if (typeof s.gid !== 'string' || (s.seat !== 'host' && s.seat !== 'guest') || typeof s.seq !== 'number') return undefined;
  if (!Array.isArray(s.moves) || !Array.isArray(s.cuts)) return undefined;
  if (!s.moves.every((m) => m && uciOk(m.u) && typeof m.t === 'number')) return undefined;
  if (!s.cuts.every((c) => typeof c === 'number' && c >= 0)) return undefined;
  if (s.setup) {
    const u = s.setup;
    const tcOk =
      (u.tc?.kind === 'live' && typeof u.tc.base === 'number' && typeof u.tc.inc === 'number') ||
      (u.tc?.kind === 'daily' && [1, 2, 3, 7].includes(u.tc.days));
    if (!tcOk || (u.hostColor !== 'white' && u.hostColor !== 'black') || u.gid !== s.gid) return undefined;
  }
  return { ...s, name: typeof s.name === 'string' ? s.name.slice(0, 40) : '', t: typeof s.t === 'number' ? s.t : 0 } as SeatState;
}

/** The newer of two states of one seat. */
export function newer(a: SeatState | undefined, b: SeatState | undefined): SeatState | undefined {
  if (!a) return b;
  if (!b) return a;
  return b.seq > a.seq ? b : a;
}
