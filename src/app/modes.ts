// The game modes from the spec ("Modes" table). The coach's trigger rules
// (src/coach/coach.ts) and the game screen read these switches.
//
//   Lesson:   frequent talk, hints offered, takebacks allowed, reveals its plans.
//   Sparring: serious moments only, hints only on request, no takebacks,
//             no plans revealed.

export type ModeId = 'lesson' | 'sparring' | 'review' | 'puzzle' | 'opening' | 'endgame' | 'friend';

export interface Mode {
  id: ModeId;
  name: string;
  /** Offers help unasked: "There's something strong here", "what does my last move want?" (hint step 1). */
  prompts: boolean;
  /** Talk beyond the serious moments: phase prompts, "Good, you saw my threat", praise for a sound sacrifice. */
  smallTalk: boolean;
  /**
   * Flags hung material smaller than the level's mistake size (a loose pawn,
   * or a piece below the level's smallest taught gain). Sparring flags only
   * the level's real mistakes.
   */
  minorMistakes: boolean;
  /** Takeback button, and the takeback offer after a mistake. */
  takebacks: boolean;
  /**
   * Thinks aloud on its own moves and names what it can do next (the
   * refutation of a mistake). Off in Sparring: the coach's moves speak for
   * themselves, and a mistake is flagged without saying how it is punished.
   */
  revealsPlans: boolean;
  /** "Try a sideline": playing a move or a short line out with the coach before committing (spec: not in Sparring). */
  sidelines: boolean;
}

export const MODES: Mode[] = [
  { id: 'lesson', name: 'Lesson', prompts: true, smallTalk: true, minorMistakes: true, takebacks: true, revealsPlans: true, sidelines: true },
  { id: 'sparring', name: 'Sparring', prompts: false, smallTalk: false, minorMistakes: false, takebacks: false, revealsPlans: false, sidelines: false },
];

/**
 * Review: the coach looks back at a game that was already played (an imported one).
 * Same moment-finding as Lesson, minus everything that needs a live game: no
 * prompts or small talk, no takebacks. It is not a choice in the Mode select.
 */
export const REVIEW: Mode = { id: 'review', name: 'Review', prompts: false, smallTalk: false, minorMistakes: true, takebacks: false, revealsPlans: true, sidelines: true };

/**
 * Puzzles (task 3.2): the coach judges the player's moves against the puzzle and the engine, and words
 * the line; no prompts, small talk or takebacks (a wrong move has its own Try again). Not a Mode select choice.
 */
export const PUZZLE: Mode = { id: 'puzzle', name: 'Puzzles', prompts: false, smallTalk: false, minorMistakes: false, takebacks: false, revealsPlans: true, sidelines: true };

export const modeInfo = (id: string | undefined): Mode => (id === 'review' ? REVIEW : (MODES.find((m) => m.id === id) ?? MODES[0]));

/**
 * Opening lessons (task 6.2): one line of a course on the game screen; the player's moves are checked against the
 * course and the engine. No prompts, small talk or takebacks (a wrong move has its own Try again). Not a Mode select choice.
 */
export const OPENING: Mode = { id: 'opening', name: 'Openings', prompts: false, smallTalk: false, minorMistakes: false, takebacks: false, revealsPlans: true, sidelines: true };

/**
 * Endgames (task 8.4): a Lichess Practice position played out against full-strength Stockfish on the game screen.
 * The endgame mode words its own moments (a lost win, stalemate); no prompts, small talk or the game's takebacks.
 */
export const ENDGAME: Mode = { id: 'endgame', name: 'Endgames', prompts: false, smallTalk: false, minorMistakes: false, takebacks: false, revealsPlans: false, sidelines: false };

/**
 * A game against a friend (task 9.3): the coach is silent and plays no moves; the friend's moves come over the
 * network. Takebacks are a request the friend answers, not this switch. Not a Mode select choice.
 */
export const FRIEND: Mode = { id: 'friend', name: 'Friend', prompts: false, smallTalk: false, minorMistakes: false, takebacks: false, revealsPlans: false, sidelines: false };