// How long the coach takes over a move in a timed game (task 9.1).
// The engine answers at once; a person doesn't. Against a clock an instant
// reply would be unfair (the player could never think on the opponent's time)
// and would feel like playing a machine. So the coach spends its own clock
// like a person would, though only about half as much (waiting is dull):
// quick on the first moves, recaptures and forced moves, longer in busy
// positions, with some randomness, and fast when its own time runs short.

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
  /** A number in [0, 1), for the variation (Math.random in the app). */
  random: () => number;
}

/** A normal-ish random number (mean 0, sd 1) from two uniform ones. */
function gauss(random: () => number): number {
  const u = Math.max(random(), 1e-9);
  const v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** The coach's think time for one move (ms): what the clock loses before its move shows. */
export function coachThinkMs(t: ThinkInput): number {
  const moveNo = Math.floor(t.ply / 2) + 1;
  if (t.legalMoves <= 1) return Math.min(700, t.left / 20);
  // A person's even share of the time left: the moves still to play, plus most of the increment.
  const movesToGo = Math.min(35, Math.max(15, 38 - moveNo * 0.6));
  const share = t.left / movesToGo + t.inc * 0.8;
  let ms = share * 0.5;
  if (moveNo <= 4) ms *= 0.25; // the opening moves come quickly
  else if (moveNo <= 8) ms *= 0.6;
  if (t.recapture) ms *= 0.3;
  ms *= Math.min(1.5, Math.max(0.7, 0.6 + t.legalMoves / 50)); // busier positions take longer
  ms *= Math.exp(0.45 * gauss(t.random)); // some moves quick, some long
  // Never more than a slice of what is left; in time trouble, fast.
  const cap = t.left < 20_000 ? t.left / 15 : t.left / 8;
  return Math.round(Math.max(Math.min(ms, cap), Math.min(800, t.left / 30)));
}
