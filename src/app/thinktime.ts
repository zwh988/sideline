// How long the coach takes over a move in a timed game (task 9.1).
// The engine answers at once; a person doesn't. Against a clock an instant
// reply would be unfair (the player could never think on the opponent's time)
// and would feel like playing a machine. So the coach spends its own clock
// like a person would, though only about half as much (waiting is dull):
// opening moves it knows come almost at once (with one longer think where its
// memory ends), quick on recaptures and forced moves, long where the move is
// hard to find (Maia's own choices are close) and when the player's move was a
// surprise, with some randomness, and fast when its own time runs short.

export interface ThinkInput {
  /** The coach's time left (ms) and the increment (ms). */
  left: number;
  inc: number;
  /** Moves played so far in the game (both sides). */
  ply: number;
  /** Legal moves the coach had. */
  legalMoves: number;
  /** The move takes back on the square where the player just captured. */
  recapture: boolean;
  /** The coach is in check. */
  inCheck?: boolean;
  /** Where the coach's move stands in opening theory: still in it (played from memory), or the first move out of it. */
  book?: 'in' | 'first-out';
  /** Maia's probability for its most likely move here: high when the move is obvious, low when choices are close. */
  topP?: number;
  /** Maia's probability, at the coach's rating, for the move the player just made: low is a surprise. */
  playerP?: number;
  /** A number in [0, 1), for the variation (Math.random in the app). */
  random: () => number;
}

/** A normal-ish random number (mean 0, sd 1) from two uniform ones. */
function gauss(random: () => number): number {
  const u = Math.max(random(), 1e-9);
  const v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** The coach's think time for one move (ms): what the clock loses before its move shows. */
export function coachThinkMs(t: ThinkInput): number {
  const moveNo = Math.floor(t.ply / 2) + 1;
  if (t.legalMoves <= 1) return Math.min(700, t.left / 20);
  // Theory it knows: played from memory, half a second to a second and a half.
  if (t.book === 'in') return Math.round(Math.min(500 + t.random() * 1000, t.left / 20));
  // A person's even share of the time left: the moves still to play, plus most of the increment.
  const movesToGo = Math.min(35, Math.max(15, 38 - moveNo * 0.6));
  const share = t.left / movesToGo + t.inc * 0.8;
  let ms = share * 0.5;
  if (t.book === 'first-out') ms *= 1.5; // where memory ends, a longer look
  else if (moveNo <= 4) ms *= 0.25; // the opening moves come quickly
  else if (moveNo <= 8) ms *= 0.6;
  if (t.recapture) ms *= 0.3;
  if (t.inCheck) ms *= t.legalMoves <= 3 ? 0.4 : 0.7;
  // How hard the move is to find: Maia's confidence when there is one (an obvious move is quick even
  // among many; close choices take long even among few), else how many moves there are.
  ms *= t.topP !== undefined ? clamp(0.4 + 1.2 * (1 - t.topP), 0.4, 1.5) : clamp(0.6 + t.legalMoves / 50, 0.7, 1.5);
  // The player's move: expected ones were thought about on their time; a surprise takes a fresh look.
  if (t.playerP !== undefined) ms *= t.playerP >= 0.4 ? 0.6 : t.playerP < 0.05 ? 1.3 : 1;
  ms *= Math.exp(0.45 * gauss(t.random)); // some moves quick, some long
  // Never more than one fair share (the reasons above multiply: a first move out of book, close choices and
  // a surprise together once took 31 s at 10+0), nor a slice of what is left; in time trouble, fast.
  const cap = Math.min(share, t.left < 20_000 ? t.left / 15 : t.left / 8);
  return Math.round(Math.max(Math.min(ms, cap), Math.min(800, t.left / 30)));
}
