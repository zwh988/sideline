// The game screen: board, coach bubble, move list and controls.
// The coach speaks only when its rules say so (src/coach/coach.ts); the
// status line under the bubble carries routine game information.
import { Chessground } from '@lichess-org/chessground';
import { VisionScreen } from './vision-screen';
import { BoardEditor } from './board-editor';
import { VisionResults, formatTime } from './vision';
import type { Api } from '@lichess-org/chessground/api';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import { Chess, DEFAULT_POSITION, type Square } from 'chess.js';
import { Analyst } from '../coach/analyst';
import { loadOpeningBook, openingBookIfLoaded, type OpeningBook } from '../coach/openings';
import { FriendTalk, clockRemark, friendSummary, longThink } from '../coach/friendtalk';
import { boxShapes, boxStep, boxWords } from '../coach/kingbox';
import { moveLoss, type LineMove as LineMoveLike } from '../coach/linecheck';
import { Coach, joinRemarks, type Mark, type Mood, type Remark, type Shape } from '../coach/coach';
import { HEADLINE, LABEL_INFO, type MoveLabel } from '../coach/movelabels';
import { FxOnce, fxSvg, fxTier, type FxTier } from './labelfx';
import { propHtml, reactionOf, type Reaction } from './reactions';
import { richSegments } from './richtext';
import { afterPhrase, cueForSidelineMove, fixedLine, Voice, type Cue } from '../coach/voices';
import { Sound } from './sound';
import { LANE_ARROW, LANE_COLOUR, drawChart, laneBadgeSvg } from './linechart';
import { LANE_NAME, LANES, LineTree, badgeOf, isCommon, verdictOf, type LineNode, type Option } from './linetree';
import { gameToPgn } from './pgn';
import { ImportDialog } from './import-dialog';
import { GistSync, TOKEN_URL } from './sync';
import { GameStore, newGameId, type SavedGame, type SavedMoment, type StorageLike } from './store';
import { studyNames, gameStats, kindLabel, momentDot, momentUniverses, needsAnalysis, reviewableGames, type SideStats, type Universe, reviewBarText, reviewIntro, sortedMoments, quizMoments, quizPrompt, quizTarget, quizVerdict, quizWords, quizHint, quizAnswerWords, quizEndWords, quizLine, quizStep, quizStepText, lineAt, sanOf as reviewSan, mergeAnalysis, moveLabels, performanceLine, pinRows } from './review';
import { REVIEW_VERSION, reviewCoachLevel, reviewGame } from '../coach/review';
import { Game, hasMatingMaterial, resultOf, type Color } from './game';
import { LEVELS, levelInfo, levelLabel, type Level } from './levels';
import { ENDGAME, FRIEND, MODES, OPENING, PUZZLE, REVIEW, modeInfo, type Mode, type ModeId } from './modes';
import { EndgameSolved, loadEndgames, studyTitle, type EndgameChapter, type EndgameStudy } from './endgames';
import { ENDGAME_DEPTH, HOLD_MOVES, OPEN_TOPICS, TIER_STUDIES, endWords, endgameCardId, fastestMate, freshFen, goalWords, slipWords, slipped, solvedWords as endgameSolvedWords, startVerdict, verdictOf as endgameVerdict, wonByMaterial, type Verdict as EndgameVerdict } from './endgame-run';
import { CATALOG, courseShown, courseTitle, loadCourse, loadIndex } from './openingcatalog';
import { OpeningProgress } from './openingstore';
import { PracticeDeck, isDue as cardDue, newCard } from './practice';
import { deckKeys, drillPath, drillSteps, gameReply, openingCardId } from '../coach/opening-drill';
import { childrenAt, courseLines, isCourseMove, lineStatuses, pathKey, playerNodes, quizNodes, sanOf, shareAt, type CourseLine, type LineStatus, type LessonStep } from '../coach/opening-lesson';
import type { CourseNode, CourseTree } from '../coach/opening-tree';
import { routeLeaf, backToForkWords, courseChild, courseRating, nearestOpenFork, nodeByUcis, openingPoint, pathTo, replyWords, repliesByShare, routeReply, toMove } from '../coach/opening-route';
import { branchWords, compareWords, foundSentence, foundTags, goalQuestion, goalShapes, shownTags, tagShapes, type IdeaShape, ideaHint, ideaSentence, introWords, lineAfterReply, lineText, nodeLabel, punishWords, shownWords, trapWords } from '../coach/opening-words';
import { PuzzleRun, judgeOther, puzzleHint, solvedWords } from './puzzle';
import { STAGE_SIZE, choosePuzzle, isMastered, nextLevel, pickTheme, stageFloor, stageOf, stageProgress, startLevel } from './puzzlechoice';
import { POOL_BANDS, bandsFor, loadBand, themeName, type Puzzle } from './puzzlepool';
import { PuzzleResults, type Attempt } from './puzzlestore';
import { materialOf } from './material';
import { gameSummary } from './summary';
import { Navigation, RemarkLog, plyLabel } from './navigation';
import { createOpponent, type Opponent } from './opponent';
import { applyLoaded, fetchTheme, portraitUrl, type LoadedTheme } from './theme';
import { listAnd } from '../coach/templates';
import { PIECE_NAME } from '../coach/facts';
import { defends } from '../coach/opening-ideas';
import { BASE_MINUTES, ChessClock, DEFAULT_CLOCK_ID, INC_SECONDS, clockLabel, presetById } from './clock';
import { ClockView } from './clock-view';
import { coachThinkMs } from './thinktime';
import { SparringRecord, outcomeFor, tallyText } from './sparring';
import { FriendScreen, timeText, type FriendListItem, type NewFriendGame } from './friend-screen';
import { FriendError, FriendGame, refreshFriendGames, type FriendView } from '../friend/friendgame';
import { FriendStore } from '../friend/friendstore';
import { Identity } from '../friend/identity';
import { NostrTransport } from '../friend/transport';
import { BackNav } from './backnav';
import { formatCode, joinLink, normalizeCode } from '../friend/room';
import type { FriendResult, FriendTC } from '../friend/protocol';

type ColorChoice = Color | 'random';

interface FriendAnalysis {
  id: string;
  progress: { done: number; total: number };
  done: Promise<void>;
}

interface Settings {
  level: number;
  color: ColorChoice;
  mode: ModeId;
  /** "Plain coach": no phrases in the coach's voice, only the facts (task 1.14b). */
  plain?: boolean;
  /** Sounds on moves and big moments (task 1.12f); off unless the player turns them on. */
  sound?: boolean;
  /** Endgames: the defending king's squares marked while the player plays a mate (off unless turned on). */
  kingSquares?: boolean;
  /** Openings tab groups the player collapsed ("w 1.e4"); all open until then. */
  collapsed?: string[];
  /** Sparring's clock: "minutes+seconds" (`presetById`), or "off" (task 9.1; 10 min until chosen). */
  clock?: string;
}

const DEFAULT_CLOCK = DEFAULT_CLOCK_ID;
/**
 * In dev, `?as=2` gives a tab its own friend identity and game list (two players in one browser, for testing).
 * Undefined means the normal storage.
 */
function friendStorage(): StorageLike | undefined {
  const as = import.meta.env.DEV ? new URLSearchParams(location.search).get('as') : null;
  if (!as) return undefined;
  return {
    getItem: (k) => localStorage.getItem(`${as}:${k}`),
    setItem: (k, v) => localStorage.setItem(`${as}:${k}`, v),
    removeItem: (k) => localStorage.removeItem(`${as}:${k}`),
  };
}

/** The friend game on the board, to reopen after a reload (this tab only). */
const FRIEND_OPEN_KEY = 'sideline.friend.open';

/** "you won on time", "Alex resigned", "a draw by agreement" (`me` is "you" or "You"). */
function friendResultText(r: FriendResult, myColor: Color, me: string, them: string): string {
  const mine = r.winner === myColor;
  const byMe = r.by === myColor;
  switch (r.reason) {
    case 'checkmate':
      return mine ? `${me} won by checkmate` : `${them} won by checkmate`;
    case 'resign':
      return byMe ? `${me} resigned` : `${them} resigned`;
    case 'timeout':
      return !r.winner ? 'a draw: time ran out, but no mate was possible' : mine ? `${me} won on time` : `${them} won on time`;
    case 'abort':
      return 'the game was aborted';
    case 'agreement':
      return 'a draw by agreement';
    case 'stalemate':
      return 'a draw by stalemate';
    case 'insufficient':
      return 'a draw: not enough pieces to mate';
    case 'repetition':
      return 'a draw by repetition';
    case 'fifty':
      return 'a draw by the fifty-move rule';
  }
}
/**
 * A live friend game's clock left after each move (the mover's own report, increment included); the first two
 * moves are free (the clocks start after both), so they count as the full base time.
 */
function friendClocks(v: FriendView): number[] | undefined {
  if (v.tc.kind !== 'live') return undefined;
  const base = v.tc.base;
  return v.moves.map((m, i) => (i < 2 ? base : (m.left ?? NaN)));
}

/** A move's time taken: "0.8s" under 10 s, "12s", "1:05". */
function spentText(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  if (s < 10) return `${s.toFixed(1)}s`;
  if (s < 60) return `${Math.round(s)}s`;
  const r = Math.round(s);
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`;
}

/**
 * The game's think times as a small chart: a bar per move, White's up and Black's down from the middle line,
 * the height by the square root of the time against the longest; long thinks in the warning colour.
 */
function timeChart(times: (number | undefined)[], avg: number[]): string {
  if (!times.some((t) => t !== undefined)) return '';
  const longest = Math.max(1, ...times.map((t) => t ?? 0));
  const n = Math.max(times.length, 20);
  const W = 200;
  const H = 40;
  const mid = H / 2;
  const step = W / n;
  const bars = times
    .map((t, i) => {
      if (t === undefined) return '';
      const h = Math.max(1, Math.sqrt(t / longest) * (mid - 1));
      const long = t > 2 * avg[i % 2] && t > 10_000;
      const x = (i * step + step * 0.15).toFixed(1);
      const y = (i % 2 === 0 ? mid - h : mid).toFixed(1);
      return `<rect x="${x}" y="${y}" width="${(step * 0.7).toFixed(1)}" height="${h.toFixed(1)}" class="${i % 2 === 0 ? 'w' : 'b'}${long ? ' long' : ''}"><title>${i % 2 === 0 ? 'White' : 'Black'}: ${spentText(t)}</title></rect>`;
    })
    .join('');
  return `<svg class="time-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Time taken per move"><line x1="0" y1="${mid}" x2="${W}" y2="${mid}"/>${bars}</svg>`;
}

/** The clock's two selects: base time (or Off) and the increment. */
const baseOptions = (): string => `<option value="off">Off</option>${BASE_MINUTES.map((b) => `<option value="${b}">${b} min</option>`).join('')}`;
const incOptions = (): string => INC_SECONDS.map((i) => `<option value="${i}">${i ? `+${i} s` : 'No increment'}</option>`).join('');

/** Shows a clock id ("10+0" or "off") in a base and an increment select. */
function showClock(base: HTMLSelectElement, inc: HTMLSelectElement, id: string): void {
  const p = presetById(id);
  base.value = p ? String(p.tc.base / 60_000) : 'off';
  inc.value = String(p ? p.tc.inc / 1000 : 0);
  inc.disabled = !p;
}

/** The clock id the two selects show. */
function readClock(base: HTMLSelectElement, inc: HTMLSelectElement): string {
  inc.disabled = base.value === 'off';
  return base.value === 'off' ? 'off' : `${base.value}+${inc.value}`;
}

const SETTINGS_KEY = 'sideline.settings';
const MIN_THINK_MS = 600; // the coach shouldn't reply instantly
const DEMO_STEP_MS = 900; // one move of the ghost line (task 1.12a)
const REWIND_STEP_MS = 220; // one move back on the way to the next line's fork

function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null');
    if (saved && typeof saved.level === 'number') return { ...saved, mode: modeInfo(saved.mode).id };
  } catch {
    /* storage unavailable: use defaults */
  }
  return { level: 2, color: 'white', mode: 'lesson' };
}

/** The theme to load before the app starts: the tier of the game in progress, else the saved tier. */
export function initialTheme(): string {
  return levelInfo(new GameStore().current()?.level ?? loadSettings().level).theme;
}

const MOODS: Mood[] = ['neutral', 'thinking', 'pleased', 'concerned', 'surprised'];

function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* not critical */
  }
}

/** A coach shape in chessground's form (a numbered arrow carries its label). */
function drawShape(s: Shape): DrawShape {
  return { orig: s.orig as Key, dest: s.dest as Key | undefined, brush: s.brush, label: s.label ? { text: s.label } : undefined };
}

/** An idea's arrow or circle (opening-words.ts) in chessground's form. */
const ideaDraw = (s: IdeaShape): DrawShape => ({ orig: s.orig as Key, dest: s.dest as Key | undefined, brush: s.brush });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const MARK_COLOUR = { bad: 'var(--mark-bad)', blunder: 'var(--mark-blunder)', good: 'var(--mark-good)' } as const;
const MARK_GLYPH = { bad: '?', blunder: '??', good: '!' } as const;

/** A mark on a square: a pulsing ring on the piece in danger, or a badge (? ?? !) on the piece just moved. */
function markShape(m: Mark): DrawShape {
  if (m.kind === 'ring') {
    return { orig: m.square as Key, customSvg: { html: '<circle class="mark-ring" cx="50" cy="50" r="43" fill="none" stroke="var(--mark-blunder)" stroke-width="7"/>', center: 'orig' } };
  }
  return badgeShape(m.square, MARK_GLYPH[m.kind], MARK_COLOUR[m.kind]);
}

/** A badge on a square (top right of the piece): a coloured disc with its mark. */
function badgeShape(square: string, glyph: string, colour: string, fx?: { tier: FxTier; play: boolean }): DrawShape {
  const size = glyph.length > 1 ? 26 : 32;
  // In Review a label's entrance scales with it (labelfx.ts); shown again later, the badge only pops.
  const effect = fx?.play ? fxSvg(fx.tier, colour) : '';
  const cls = fx?.play ? ` badge-${fx.tier}` : '';
  return {
    orig: square as Key,
    customSvg: {
      html: `${effect}<g class="mark-badge${cls}"><circle cx="72" cy="28" r="26" fill="${colour}" stroke="var(--on-accent)" stroke-width="4"/><text x="72" y="${glyph.length > 1 ? 37 : 39}" text-anchor="middle" font-size="${size}" font-weight="800" font-family="system-ui,sans-serif" fill="var(--on-accent)">${glyph}</text></g>`,
      center: 'orig',
    },
  };
}

/** A move label's badge on the piece that moved. */
function labelShape(square: string, label: MoveLabel, play = false): DrawShape {
  const tier = fxTier(label);
  return badgeShape(square, LABEL_INFO[label].glyph, LABEL_INFO[label].colour, tier ? { tier, play } : undefined);
}

/** Puts text into an element with the moves as chips and the key words in bold (formatting only: no words added). */
/** A coach's name with its rating beside it ("Beans 300"), for labels under faces and in the bubble. */
function setCoachName(el: HTMLElement, l: Level, mark = ''): void {
  const rating = document.createElement('span');
  rating.className = 'c-rating';
  rating.textContent = String(l.shownRating);
  rating.title = `Plays at about ${l.shownRating}`;
  el.replaceChildren(`${l.coach.name}${mark} `, rating);
}

/** A remark in the bubble: the coach's phrase (unless plain), then the facts as rich text. */
function setRemark(el: HTMLElement, r: Remark, plain: boolean): void {
  setPhrased(el, r.text, r.phrase, plain);
}

/** The coach's words with its phrase in front (unless plain): the text is untouched but for a listed opener. */
function setPhrased(el: HTMLElement, text: string, phrase: string | undefined, plain: boolean): void {
  if (plain) phrase = undefined;
  setRich(el, phrase ? afterPhrase(text) : text);
  if (!phrase) return;
  const span = document.createElement('span');
  span.className = 'phrase';
  span.textContent = phrase;
  el.prepend(span, el.childNodes.length ? ' ' : '');
}

function setRich(el: HTMLElement, text: string): void {
  el.replaceChildren(
    ...richSegments(text).map((s) => {
      if (s.kind === 'text') return document.createTextNode(s.text);
      const span = document.createElement(s.kind === 'move' ? 'span' : 'strong');
      span.className = s.kind === 'move' ? 'mv-chip' : 'key';
      span.textContent = s.text;
      return span;
    }),
  );
}

/** Everything a remark draws on the board: its arrows and its marks. */
function remarkShapes(r: Remark): DrawShape[] {
  return [...(r.shapes ?? []).map(drawShape), ...(r.marks ?? []).map(markShape)];
}

/**
 * The coach: a person with glasses, flat, drawn in the theme's accent (task 1.12e). The mood changes the
 * brows, pupils and mouth; the head, hair and glasses stay, so it is always the same person.
 */
export function faceSvg(mood: Mood): string {
  const ink = 'var(--coach-ink)';
  const stroke = (d: string, w = 1.8) => `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const pupil = (x: number, y: number, r = 1.9) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${ink}"/>`;
  let eyes: string;
  let brows: string;
  let mouth: string;
  switch (mood) {
    case 'pleased':
      eyes = stroke('M22 31q4-5 8 0') + stroke('M34 31q4-5 8 0');
      brows = stroke('M21 23q5-3 9 0') + stroke('M34 23q5-3 9 0');
      mouth = stroke('M26 40q6 6 12 0');
      break;
    case 'concerned':
      eyes = pupil(26, 32) + pupil(38, 32);
      brows = stroke('M20 26l10-4') + stroke('M34 22l10 4');
      mouth = stroke('M27 43q5-4 10 0');
      break;
    case 'surprised':
      eyes = pupil(26, 31, 2.6) + pupil(38, 31, 2.6);
      brows = stroke('M21 21q5-3 9 0') + stroke('M34 21q5-3 9 0');
      mouth = `<ellipse cx="32" cy="42" rx="2.6" ry="3.2" fill="none" stroke="${ink}" stroke-width="1.8"/>`;
      break;
    case 'thinking':
      eyes = pupil(27.5, 29.5) + pupil(39.5, 29.5);
      brows = stroke('M21 24h9') + stroke('M34 20l9-2');
      mouth = stroke('M28 42h8');
      break;
    default:
      eyes = pupil(26, 31) + pupil(38, 31);
      brows = stroke('M21 24h9') + stroke('M34 24h9');
      mouth = stroke('M27 41q5 3 10 0');
  }
  const lens = (cx: number) => `<circle cx="${cx}" cy="31" r="5.4" fill="none" stroke="${ink}" stroke-width="1.6"/>`;
  return `<svg viewBox="0 0 64 64" role="img" aria-label="Coach looks ${mood}">
    <path d="M10 64c0-13 10-19 22-19s22 6 22 19z" style="fill:color-mix(in srgb, var(--coach-accent) 55%, #000)"/>
    <rect x="28" y="40" width="8" height="8" rx="3" fill="var(--coach-skin)"/>
    <circle cx="32" cy="30" r="14" fill="var(--coach-skin)"/>
    <path d="M18 28c-1-10 6-16 14-16s15 6 14 16c-3-5-8-8-14-8s-11 3-14 8z" fill="var(--coach-hair)"/>
    ${lens(26)}${lens(38)}${stroke('M31.4 31h1.2', 1.6)}
    ${eyes}${brows}${mouth}
  </svg>`;
}


const TIMELINE_W = 300;
const TIMELINE_H = 100;

/** The timeline's pin callouts: the height of a row of badges, the room a badge needs, how many rows at most. */
const PIN_ROW = 26;
const PIN_GAP = 28;
const PIN_ROWS = 3;

/** Text for innerHTML (player names come from imported games). */
const escapeHtml = (t: string): string => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Where a ply and an evaluation fall on the Review timeline. */
function timelineScale(curve: number[]): { x: (ply: number) => number; y: (cp: number) => number } {
  const most = Math.max(300, ...curve.map(Math.abs));
  return {
    x: (ply) => (ply / (curve.length - 1)) * TIMELINE_W,
    y: (cp) => TIMELINE_H / 2 - (cp / most) * (TIMELINE_H / 2 - 4),
  };
}

/** How many of the game's own moves a sideline in Review starts with (each is rated, so not the whole game). */
const REVIEW_SEED_PLIES = 8;

const RAIL_ICONS = {
  play: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M9 4l9 8-9 8z" fill="currentColor"/></svg>',
  review: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M5 6h14M5 12h14M5 18h9" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/></svg>',
  settings: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M4 8h10M18 8h2M4 16h2M10 16h10" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/><circle cx="16" cy="8" r="2.6" fill="currentColor"/><circle cx="8" cy="16" r="2.6" fill="currentColor"/></svg>',
  puzzles: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M5 5h5v2.5a2 2 0 1 0 4 0V5h5v5h-2.5a2 2 0 1 0 0 4H19v5h-5v-2.5a2 2 0 1 0-4 0V19H5z" stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="none"/></svg>',
  openings: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M12 7c-2-1.6-4.6-2-8-2v13c3.4 0 6 .4 8 2 2-1.6 4.6-2 8-2V5c-3.4 0-6 .4-8 2zM12 7v13" stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="none"/></svg>',
  train: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="12" cy="12" r="4.5" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/></svg>',
  endgames: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M9 4h6M12 4v4M8.5 8h7l-1 5h-5zM9.5 13 8 19h8l-1.5-6M6.5 20h11" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" fill="none"/></svg>',
  friends: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><circle cx="8.5" cy="8" r="3.2" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="16.5" cy="9.5" r="2.6" stroke="currentColor" stroke-width="2" fill="none"/><path d="M3 19c.6-3.4 2.8-5.2 5.5-5.2S13.4 15.6 14 19M14.5 14.6c.6-.3 1.3-.4 2-.4 2.3 0 4 1.5 4.5 4.8" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>',
  vision: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M4 4h16v16H4zM4 12h16M12 4v16" stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="none"/><path d="M12 4h8v8h-8zM4 12h8v8H4z" fill="currentColor" opacity=".35"/></svg>',
};

/** A coach's face in their own accent and portrait, without switching the page's theme (Puzzles and Openings tabs). */
function coachFace(l: Level, size: 'sm' | 'lg'): HTMLElement {
  const d = document.createElement('div');
  d.className = `p-face ${size}`;
  d.innerHTML = faceSvg('neutral');
  void fetchTheme(l.theme).then((t) => {
    d.style.setProperty('--p-accent', t.theme.coach.accent);
    d.style.setProperty('--p-soft', t.theme.coach.accentSoft ?? t.theme.coach.accent);
    const url = portraitUrl(t, size === 'lg' ? 'pleased' : 'neutral');
    if (url) d.innerHTML = `<img src="${url}" alt="">`;
  }).catch(() => undefined);
  return d;
}

/** A small static board for a course card (no chessground: fourteen of them on one screen). */
function miniBoard(fen: string, side: 'w' | 'b', pieceUrl: (code: string) => string): HTMLElement {
  const d = document.createElement('span');
  d.className = 'o-board';
  d.setAttribute('aria-hidden', 'true');
  const cells: (string | null)[] = [];
  for (const ch of fen.split(' ')[0].replaceAll('/', '')) {
    if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) cells.push(null);
    else cells.push(ch);
  }
  (side === 'w' ? cells : [...cells].reverse()).forEach((c, i) => {
    const sq = document.createElement('i');
    sq.className = (Math.floor(i / 8) + (i % 8)) % 2 ? 'd' : 'l';
    if (c) {
      const img = document.createElement('img');
      img.src = pieceUrl((c === c.toUpperCase() ? 'w' : 'b') + c.toUpperCase());
      img.alt = '';
      sq.append(img);
    }
    d.append(sq);
  });
  return d;
}

type Screen = 'play' | 'review' | 'settings' | 'puzzles' | 'openings' | 'train' | 'vision' | 'endgames' | 'friends';

/** A puzzle session (task 3.2): the coach's set, the puzzle on the board and how this try is going. */
/** "3. " or "3… " for the `ply`th move (1-based) from a start FEN. */
function endgameMoveNumber(ply: number, fen: string): string {
  const [, turn, , , , full] = fen.split(' ');
  const idx = ply - 1 + (turn === 'b' ? 1 : 0); // plies from White's first move of the start's move number
  return `${Number(full) + Math.floor(idx / 2)}${idx % 2 ? '… ' : '. '}`;
}

/** An endgame position on the board (task 8.4). */
interface EndgameSession {
  study: EndgameStudy;
  chapter: EndgameChapter;
  level: Level;
  /** The start, counters reset, and the line to watch in UCI: Lichess's when it has one, else the tablebase's best. */
  fen: string;
  line: string[];
  /** The watched line is Lichess Practice's own (else the tablebase's best line). */
  lichess: boolean;
  phase: 'watch' | 'play' | 'done';
  watched: number;
  /** The engine's last clear verdict for the player's side. */
  verdict: EndgameVerdict;
  hints: number;
  hintStep: number;
  takebacks: number;
  /** The player played on after throwing the goal away: this try is not solved. */
  failed: boolean;
  /** The player's moves in this try. */
  moves: number;
}

interface PuzzleSession {
  level: Level;
  /** The theme picked in the Puzzles tab, or none for the coach's mix. */
  theme?: string;
  /** The theme of the puzzle on the board (its level moves with the result). */
  current?: string;
  /** Puzzles per theme this session (a mix plays the least played theme next). */
  played: Map<string, number>;
  /** Puzzles played this session (not offered again). */
  seen: Set<string>;
  solvedCount: number;
  run?: PuzzleRun;
  /** The moves from the solver's first position: the player's and the replies. */
  line: string[];
  attempt: Attempt;
  hintStep: number;
  phase: 'intro' | 'solving' | 'wrong' | 'solved';
  /** The current try is written to the results already. */
  recorded: boolean;
}

/** An opening lesson on the board (task 6.2): one line of a course, walked step by step. */
interface LessonSession {
  tree: CourseTree;
  level: Level;
  lines: CourseLine[];
  line: CourseLine;
  steps: LessonStep[];
  /** The step being played or asked. */
  index: number;
  practice: boolean;
  phase: 'auto' | 'quiz' | 'wrong' | 'done';
  hintStep: number;
  /** Moves learned in this lesson (found without a hint), and moves asked. */
  learnedNow: number;
  found: number;
  asked: number;
  /** A drill run (task 6.3) instead of a lesson: their replies chosen toward due moves, every move of yours asked. */
  drill?: DrillRun;
  /** Wrong tries on the move being asked; after two the coach shows it (then it is not learned). */
  tries?: number;
  shown?: boolean;
  /** "Skip to my move": the shown moves play without waiting for Next until the next question. */
  skip?: boolean;
  /** Learn (task 6.6): the course as one tree in the Lines chart. A drill has none. */
  course?: CourseRun;
}

/** A course being learned as a tree in the sideline screen (task 6.6, STATE decision 61). */
interface CourseRun {
  /** The course's start position: the chart's root (the defining moves are the first course moves in it). */
  start: CourseNode;
  /** The course node of each move opened as the course's (`LineNode.id`). */
  nodeOf: Map<number, CourseNode>;
  /** What the board draws at a move (the ideas the words name, the goal, a hint). */
  shapes: Map<number, DrawShape[]>;
  /** A question (the move before your move): wrong tries, the course move shown, hint steps. */
  asks: Map<number, { tries: number; shown: boolean; hint: number }>;
  /** "We've left the course" was said. */
  leftSaid: boolean;
  /** At a question: what is asked (the goal, then "Try again" or the course move), shown first; and the words on their move, after it. */
  ask: Map<number, string>;
  about: Map<number, string>;
  /** Moves found with a hint or shown this visit: not learned (they come back next time), but done for now, so › goes on to the next line instead of back to them. */
  seen: Set<string>;
}

interface DrillRun {
  /** Started from the tab (the course with the most moves due) or from a course page. */
  from: 'tab' | 'course';
  hits: number;
  misses: number;
  /** The move being asked was missed (a wrong move or a hint); its card is recorded once. */
  missed: boolean;
  /** Moves due in the course when the run started. */
  due: number;
}

export class App {
  private settings = loadSettings();
  private game!: Game;
  private board!: Api;
  private opponent: Promise<Opponent>;
  private analyst: Promise<Analyst>;
  private book: Promise<OpeningBook>;
  /** The book once loaded, for words that can't wait (a line's name). */
  private bookNow?: OpeningBook;
  private coach!: Promise<Coach>;
  /** The mode of the game in progress (a new setting applies from the next game). */
  private mode: Mode = MODES[0];
  /** Bumped on every new game, so work for an old game is dropped. */
  private gameId = 0;
  private thinking = false;
  /** The coach is choosing its reply in a plain game: the player may queue a premove. */
  private waitingReply = false;
  /** Sparring's clock in this game (task 9.1), and its two faces by the board. */
  private clock?: ChessClock;
  private clockView!: ClockView;
  /** Friend play (task 9.3): this phone's identity, its games, the relays (opened on first use), the game on the board. */
  private identity = Identity.load(friendStorage());
  private friendStore = new FriendStore(friendStorage());
  private transport?: NostrTransport;
  private friendScreen?: FriendScreen;
  private friend?: { fg: FriendGame; off: () => void; gid: string; said: Set<string>; ply?: number; talk?: FriendTalk };
  private nav = new Navigation();
  private log = new RemarkLog();
  private voice = new Voice();
  private sound = new Sound();
  /** True while the board shows arrows from a viewed position's remark. */
  private viewShapes = false;
  /** The sideline the player is trying, if any ("Try a sideline"): a tree of Lines, the game is paused. */
  private sideline?: LineTree;
  /** Resolves the wait for the sideline to be closed (used by "Show me" after a mistake). */
  private onSidelineClosed?: () => void;
  /** Bumped whenever the cursor or the tree changes, so a late engine answer for an old state is dropped. */
  private sidelineToken = 0;
  /** True while the engine ranks the options at the cursor. */
  private sidelineBusy = false;
  /** The options for the next move, ranked for one position (the cursor's). */
  private optionsAt?: { nodeId: number; options: Option[] };
  /** Moves of the sideline that are being rated or worded now. */
  private pendingNodes = new Set<LineNode>();
  /** The engine's moves are shown (dashed on the chart, arrows on the board). */
  private arrowsOn = false;
  /** The last move before the fork, for the chart ("4…d6"). */
  private forkLabel = 'Start';
  /** Saved games on this device (localStorage). */
  private store = new GameStore();
  /** Sync through the player's own GitHub gist (off until a token is given). */
  private syncer = new GistSync();
  /** This device's data as last synced (export time left out), to tell whether there is anything to send. */
  private syncedJson?: string;
  /** The record of the game in progress, saved as it changes. */
  private record?: SavedGame;
  /** Which Review labels have had their entrance (labelfx.ts). */
  private labelFx = new FxOnce();
  /** The coach's reaction to a label in Review while it plays (reactions.ts): its timers. */
  private reacting?: number[];
  private el: Record<string, HTMLElement> = {};
  private importDialog!: ImportDialog;
  /** The import dialog is closing to start a game from a pasted FEN (stay on the board, not Game review). */
  private leavingImport = false;
  /** Game review's background analysis of games without a (current) one, while the screen is open. */
  private historyJob?: AbortController;
  private historyProgress?: { id: string; done: number; total: number };
  /** A saved game being looked at (Review): moments to walk through; the board is read-only. */
  private reviewing?: {
    moments: SavedMoment[];
    /** The moment shown, or -1 before the first. */
    index: number;
    /** What the coach says at `ply` instead of the game's log (the question before a moment, the intro). */
    say?: { ply: number; text: string; offerAnswer: boolean; phrase?: string };
    opponent?: string;
    /** White's evaluation by ply, for the strip over the board. */
    curve?: number[];
    /** The whole-game analysis is running (it starts when a game without one is opened). */
    analysing?: { done: number; total: number };
    abort?: AbortController;
  };
  /**
   * Review's quiz (decision 78): a mode of its own over the review. Each item is a moment's position before the
   * move; the player plays a move, the engine checks it; a wrong try gets a hint, a second the answer.
   */
  private quiz?: {
    items: SavedMoment[];
    i: number;
    tries: number;
    found: number;
    /** What the coach says now, and the board's marks. */
    text: string;
    shapes: DrawShape[];
    state: 'ask' | 'checking' | 'solved' | 'shown' | 'end';
    /** After the answer: the line played out on the board from the moment's position, and how far. */
    line: string[];
    at: number;
    /** The coach's words at the line's first move (the verdict with them), for stepping back to it. */
    head?: string;
    /** The player found another good move: the engine's line can still be shown. */
    alt: boolean;
    /** The move the review showed before the quiz, to come back to. */
    from: number;
  };
  /** A puzzle session (task 3.2): the board holds a puzzle; the game in progress waits in storage. */
  private puzzling?: PuzzleSession;
  private puzzleResults = new PuzzleResults();
  /** The coach shown in the Puzzles tab (task 3.2b). */
  private puzzlePick = 0;
  /**
   * A puzzle set aside while the player went back to their game (the game and the puzzle are separate:
   * Play shows the game as it was left, the Puzzles tab offers to continue the puzzle). Kept with the coach's
   * words so far; the board is rebuilt from the puzzle when it comes back.
   */
  private parked?: { session: PuzzleSession; remarks: { ply: number; remark: Remark }[] };
  /** Takes down a Try again / Explore card that is waiting (the puzzle was skipped or left). */
  private retryCleanup?: () => void;
  /** The opening lesson on the board (task 6.2); the game in progress waits in storage, as with puzzles. */
  private lesson?: LessonSession;
  private openingProgress = new OpeningProgress();
  /** Spaced repetition cards (task 6.3): learned opening moves (puzzles later, 3.3). */
  private deck = new PracticeDeck();
  /** A game played from a course (6.5): the coach answers with the course's replies while the game is in it. */
  private courseGame?: { tree: CourseTree; tier: number; offSaid: boolean; endSaid: boolean };
  /** The course the new-game sheet is open for, if any. */
  private pendingCourse?: { tree: CourseTree; tier: number };
  /** Board vision rounds (task 8.2) and its screen, made with the page. */
  private visionResults = new VisionResults();
  private vision?: VisionScreen;
  /** The board editor (decision 92), and where it was opened from (Cancel and back return there). */
  private editor?: BoardEditor;
  private editorFrom?: 'newgame' | 'import';
  /** Endgames (task 8.4): positions solved, the study open on the Endgames screen, the position on the board. */
  private endgameSolved = new EndgameSolved();
  private sparring = new SparringRecord();
  private endgameView?: string;
  private endgame?: EndgameSession;
  /** The last drill run's path per course, so the next run takes other replies when it can. */
  private lastDrill = new Map<string, CourseNode[]>();
  /** The coach shown in the Openings tab, and the course page open there (none: the tab itself). */
  private openingPick = 0;
  private openingView?: string;
  /** Bumped when a lesson starts or ends, so its walk stops. */
  private lessonToken = 0;
  /** The game ply a sideline started from (a sideline can start from an earlier viewed position). */
  private sidelinePly = 0;
  /** The phone's back button: one level up per press (`backDepth`, `backStep`). */
  private back!: BackNav;
  /** The live friend game whose first back press was already caught (back again leaves the app). */
  private backGuardSpent?: string;

  constructor(
    private root: HTMLElement,
    /** The theme pack in use: the coach of the game on the board (task 1.14). */
    private loaded: LoadedTheme,
  ) {
    this.back = new BackNav(() => this.backDepth(), () => this.backStep());
    this.render();
    // Any tap or key may open or close a level; dialogs closing (Escape included) report it too.
    this.root.addEventListener('click', () => this.back.changed());
    document.addEventListener('keydown', () => this.back.changed());
    this.root.addEventListener('close', () => this.back.changed(), { capture: true });
    this.analyst = Analyst.create();
    this.book = loadOpeningBook();
    void this.book.then((b) => (this.bookNow = b)).catch(() => {});
    this.opponent = createOpponent(levelInfo(this.settings.level).maiaElo, (loaded, total) => {
      if (this.game.moves.length === 0 && total) this.status(`Getting ready… ${Math.round((loaded / total) * 100)}%`);
    });
    // Ask the browser to keep this site's data (it may refuse); the game and its history live there.
    try {
      void navigator.storage?.persist?.();
    } catch {
      /* not critical */
    }
    void this.start();
  }

  /** Resumes the game left unfinished, or starts a new one (`?fen=` always starts a new one). */
  private async start(): Promise<void> {
    await this.startCoachGame();
    // A friend's join link (?join=CODE), or the friend game this tab had on the board before a reload.
    const join = new URLSearchParams(location.search).get('join');
    let open: { code: string; gid: string } | undefined;
    try {
      open = JSON.parse(sessionStorage.getItem(FRIEND_OPEN_KEY) ?? 'null') ?? undefined;
    } catch {
      open = undefined;
    }
    if (join) {
      const as = new URLSearchParams(location.search).get('as');
      history.replaceState(history.state, '', location.pathname + (import.meta.env.DEV && as ? `?as=${as}` : ''));
      this.showScreen('friends');
      void this.joinFriendGame(join);
    } else if (open && this.friendStore.get(open.gid)) {
      void this.openFriendEntry(open.gid);
    }
    if (this.friendStore.list().some((e) => !e.finished)) {
      void this.refreshFriends();
      // Daily games: look again now and then while the app is open.
      window.setInterval(() => document.visibilityState === 'visible' && void this.refreshFriends(), 120_000);
    }
  }

  private async startCoachGame(): Promise<void> {
    const saved = new URLSearchParams(location.search).has('fen') ? undefined : this.store.current();
    if (saved && saved.moves.length) {
      try {
        await this.newGame(saved);
        return;
      } catch {
        /* a damaged record: fall through to a new game */
      }
    }
    await this.newGame();
  }

  private render(): void {
    this.root.innerHTML = `
      <nav class="rail" aria-label="Main">
        <button id="rail-play" class="rail-item" aria-current="page">${RAIL_ICONS.play}<span>Play</span></button>
        <button id="rail-friends" class="rail-item">${RAIL_ICONS.friends}<span>Friends</span><span id="rail-dot" class="rail-dot" hidden></span></button>
        <button id="rail-train" class="rail-item">${RAIL_ICONS.train}<span>Train</span></button>
        <button id="history-open" class="rail-item">${RAIL_ICONS.review}<span>Game review</span></button>
        <button id="rail-settings" class="rail-item">${RAIL_ICONS.settings}<span>Settings</span></button>
      </nav>
      <header class="top">
        <h1 class="wordmark" aria-label="Sideline"><span aria-hidden="true">s<span class="eye">ı</span>del<span class="eye">ı</span>ne</span></h1>
        <div class="controls">
          <button id="new-game" class="primary">New game</button>
          <button id="focus-back" class="primary" hidden>Back to game</button>
        </div>
      </header>
      <dialog id="newgame" class="sheet" aria-label="New game">
        <h2>New game</h2>
        <label>Coach <select id="ng-level">${LEVELS.map((l) => `<option value="${l.level}">${levelLabel(l)}</option>`).join('')}</select></label>
        <label>Mode <select id="ng-mode">${MODES.map((m) => `<option value="${m.id}">${m.name}</option>`).join('')}</select></label>
        <label id="ng-clock-row">Clock <span class="clock-pick"><select id="ng-clock" aria-label="Time">${baseOptions()}</select><select id="ng-inc" aria-label="Added per move">${incOptions()}</select></span></label>
        <p id="ng-clock-note" class="sheet-note">The coach uses its own clock too, like a person: you can think while it thinks.</p>
        <p id="ng-record" class="sheet-note sparring-record"></p>
        <label>Play as
          <select id="ng-color">
            <option value="white">White</option>
            <option value="black">Black</option>
            <option value="random">Random</option>
          </select>
        </label>
        <button id="ng-setup" class="link sheet-link">Set up a position…</button>
        <div class="sheet-buttons">
          <button id="ng-cancel" class="ghost">Cancel</button>
          <button id="ng-start" class="primary">Start</button>
        </div>
      </dialog>
      <dialog id="settings-screen" class="history settings-screen" aria-label="Settings">
        <div class="history-head"><h2>Settings</h2><button id="settings-close" class="ghost">Back to play</button></div>
        <p class="history-note">These are the choices New game starts with. A change applies from your next game.</p>
        <div class="settings-list">
          <label>Coach <select id="level">${LEVELS.map((l) => `<option value="${l.level}">${levelLabel(l)}</option>`).join('')}</select></label>
          <label>Mode <select id="mode">${MODES.map((m) => `<option value="${m.id}">${m.name}</option>`).join('')}</select></label>
          <label>Sparring clock <span class="clock-pick"><select id="clock" aria-label="Time">${baseOptions()}</select><select id="clock-inc" aria-label="Added per move">${incOptions()}</select></span></label>
          <label>Coach personality
            <select id="plain">
              <option value="on">On</option>
              <option value="plain">Plain (facts only)</option>
            </select>
          </label>
          <label>Sound
            <select id="sound">
              <option value="off">Off</option>
              <option value="on">On</option>
            </select>
          </label>
          <label>King's squares in endgame mates
            <select id="king-squares">
              <option value="off">Off</option>
              <option value="on">Show while I play</option>
            </select>
          </label>
          <label>Play as
            <select id="color">
              <option value="white">White</option>
              <option value="black">Black</option>
              <option value="random">Random</option>
            </select>
          </label>
        </div>
        <h3 class="settings-head">Your data</h3>
        <p id="data-note" class="history-note" aria-live="polite">Games, puzzles, openings and practice are saved on this device. Back up to a file, or turn on sync below, to keep them safe or use them on another device.</p>
        <div class="history-foot">
          <button id="backup">Back up all data</button>
          <button id="restore">Restore from file</button>
          <input id="restore-file" type="file" accept="application/json,.json" hidden>
        </div>
        <h3 class="settings-head">Sync</h3>
        <p id="sync-note" class="history-note" aria-live="polite"></p>
        <div id="sync-off" class="sync-off">
          <p class="history-note">Keeps your data in a secret gist on your GitHub account, and the same on every device where you turn this on. <a href="${TOKEN_URL}" target="_blank" rel="noopener">Make a token</a> with only the <b>gist</b> permission and paste it here. It stays on this device.</p>
          <div class="history-foot">
            <input id="sync-token" class="sync-token" type="password" placeholder="GitHub token" autocomplete="off" spellcheck="false" aria-label="GitHub token">
            <button id="sync-connect" class="primary">Turn on sync</button>
          </div>
        </div>
        <div id="sync-on" class="history-foot" hidden>
          <button id="sync-now">Sync now</button>
          <button id="sync-disconnect">Turn off sync</button>
        </div>
      </dialog>
      <dialog id="train-screen" class="history puzzles-screen train-screen" aria-label="Train">
        <div class="history-head"><h2>Train</h2><button id="train-close" class="ghost">Back to play</button></div>
        <div id="train-list" class="puzzles-list"></div>
      </dialog>
      <dialog id="endgames-screen" class="history puzzles-screen endgames-screen" aria-label="Endgames">
        <div class="history-head"><h2 id="endgames-title">Endgames</h2><button id="endgames-close" class="ghost">Back to Train</button></div>
        <div id="endgames-list" class="puzzles-list"></div>
        <p id="endgames-note" class="history-note" aria-live="polite"></p>
      </dialog>
      <dialog id="puzzles-screen" class="history puzzles-screen" aria-label="Puzzles">
        <div class="history-head"><h2>Puzzles</h2><button id="puzzles-close" class="ghost">Back to Train</button></div>
        <div id="puzzles-list" class="puzzles-list"></div>
        <p id="puzzles-note" class="history-note" aria-live="polite"></p>
      </dialog>
      <dialog id="openings-screen" class="history puzzles-screen openings-screen" aria-label="Openings">
        <div class="history-head"><h2 id="openings-title">Openings</h2><button id="openings-close" class="ghost">Back to play</button></div>
        <div id="openings-list" class="puzzles-list"></div>
        <p id="openings-note" class="history-note" aria-live="polite"></p>
      </dialog>
      <main class="layout">
        <div id="board-area" class="board-area">
          <div class="board-stack">
            <div class="player-row"><div id="cap-top" class="captured" role="img"></div><span id="name-top" class="clock-name" hidden></span><span id="clock-top" class="clock" hidden></span></div>
            <div class="board-frame">
              <div id="board" class="cg-wrap"></div>
              <div id="promotion" class="promotion" hidden></div>
              <div id="board-note" class="board-note" aria-live="assertive" hidden></div>
            </div>
            <div class="player-row"><div id="cap-bottom" class="captured" role="img"></div><span id="name-bottom" class="clock-name" hidden></span><span id="clock-bottom" class="clock" hidden></span></div>
          </div>
          <div class="nav" role="group" aria-label="Move navigation">
            <button id="nav-start" aria-label="First position">«</button>
            <button id="nav-back" aria-label="Previous move">‹</button>
            <button id="nav-forward" aria-label="Next move">›</button>
            <button id="nav-live" aria-label="Latest position">»</button>
            <button id="takeback" class="undo">↶ Take back</button>
            <button id="sideline-undo" class="sl-only" title="Remove the last move of this line" aria-label="Remove the last move of this line">Remove</button>
            <button id="sideline-arrows" class="sl-only" aria-pressed="false">Engine moves</button>
            <div id="review-moments" class="moment-nav" role="group" aria-label="Moments" hidden>
              <button id="review-prev" class="primary" aria-label="Previous moment">‹</button>
              <span id="review-here" class="moment-here"><span id="review-here-label">Moment</span> <span id="review-count" class="count"></span></span>
              <button id="review-next" class="primary" aria-label="Next moment">›</button>
            </div>
          </div>
          <div id="friend-bar" class="friend-bar" hidden></div>
          <div id="viewbar" class="viewbar" hidden>
            <span id="viewtext"></span>
            <button id="back-to-game" class="primary">Back to game</button>
          </div>
        </div>
        <dialog id="history" class="history" aria-label="Game review">
          <div class="history-head"><h2>Game review</h2><button id="history-close" class="ghost">Back to play</button></div>
          <div class="history-tabrow">
            <div class="history-tabs seg" role="tablist" aria-label="Which games">
              <button id="htab-played" class="seg-item" role="tab" aria-selected="true">Coach games</button>
              <button id="htab-friends" class="seg-item" role="tab" aria-selected="false">Friends</button>
              <button id="htab-imported" class="seg-item" role="tab" aria-selected="false">Imported</button>
            </div>
            <button id="import-open" class="primary" aria-label="Import games">＋ Import</button>
          </div>
          <p id="history-note" class="history-note" aria-live="polite">Saved on this device only.</p>
          <div id="sparring-record" class="sparring-table" hidden></div>
          <ol id="history-list" class="history-list"></ol>
        </dialog>
        <aside class="side">
          <div class="coach">
            <div class="coach-face">
              <div class="portrait-wrap">
                <div id="portrait" class="portrait" aria-hidden="true">
                  ${faceSvg('neutral')}
                </div>
                <div id="react-props" class="react-props" aria-hidden="true"></div>
                <button id="ask" class="ask" aria-haspopup="menu" aria-expanded="false" aria-controls="ask-menu">Ask</button>
              </div>
              <div class="face-name js-coach-name"></div>
            </div>
            <div id="ask-menu" class="menu ask-menu" role="menu" hidden>
              <button id="hint" role="menuitem"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.5.4.6 1 .6 1.7v.5h6v-.5c0-.7.1-1.3.6-1.7A6 6 0 0 0 12 3z"/></svg><span>Hint</span></button>
              <button id="sideline" role="menuitem"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4v16M6 14c0-5 4-4 9-6M14 5l4 3-3 4"/></svg><span>Try a sideline</span></button>
              <button id="review-play" role="menuitem" hidden title="Start a new game against the coach from the position on the board"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4l12 8-12 8z"/></svg><span>Play from here</span></button>
              <button id="flip" role="menuitem"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4v16M4 8l4-4 4 4M16 20V4M12 16l4 4 4-4"/></svg><span>Flip board</span></button>
            </div>
            <div id="bubble-box" class="bubble">
              <div class="coach-name"><span class="js-coach-name"></span> <span id="mood" class="mood"></span></div>
              <div id="bubble" class="log" aria-live="polite"></div>
            </div>
          </div>
          <div class="turn">
            <div id="choices" class="choices" hidden></div>
            <p id="status" class="status"></p>
          </div>
          <div id="sideline-bar" class="sidelinebar" hidden>
            <div id="chart-wrap" class="chart-wrap"><svg id="chart" role="group" aria-label="Lines: moves in lanes by quality"></svg></div>
            <div class="sideline-buttons">
              <button id="sideline-hint" hidden>Hint</button>
            </div>
          </div>
          <div id="review-bar" class="viewbar reviewbar" hidden>
            <div id="review-head" class="review-head"><span id="review-text"></span></div>
            <div id="review-timeline" class="timeline">
              <div class="plot">
                <svg id="review-strip" class="review-strip" viewBox="0 0 300 100" preserveAspectRatio="none" role="img" aria-label="The evaluation through the game. Tap to jump to a move."></svg>
                <div id="review-dots" class="review-dots" role="group" aria-label="Moments in this game"></div>
              </div>
            </div>
          </div>
          <div id="puzzle-bar" class="viewbar reviewbar puzzlebar" hidden>
            <span id="puzzle-text"></span>
            <div class="review-buttons">
              <button id="puzzle-skip">Skip</button>
              <button id="puzzle-exit">Back to puzzles</button>
            </div>
          </div>
          <div id="endgame-bar" class="viewbar reviewbar puzzlebar" hidden>
            <span id="endgame-text"></span>
            <div class="review-buttons">
              <button id="endgame-back">‹ Back</button>
              <button id="endgame-next" class="primary">Next ›</button>
              <button id="endgame-watch">Watch it</button>
              <button id="endgame-restart">Restart</button>
              <button id="endgame-exit">Back to endgames</button>
            </div>
          </div>
          <div id="lesson-bar" class="viewbar reviewbar puzzlebar lessonbar" hidden>
            <span id="lesson-text"></span>
            <div class="review-buttons">
              <button id="lesson-exit">Back to course</button>
            </div>
          </div>
          <ol id="moves" class="moves"></ol>
        </aside>
      </main>`;

    for (const id of ['board', 'promotion', 'bubble', 'bubble-box', 'mood', 'portrait', 'react-props', 'choices', 'status', 'moves', 'level', 'mode', 'color', 'takeback', 'hint', 'board-area', 'viewbar', 'viewtext', 'nav-start', 'nav-back', 'nav-forward', 'nav-live', 'back-to-game', 'cap-top', 'cap-bottom', 'clock-top', 'clock-bottom', 'name-top', 'name-bottom', 'friend-bar', 'rail-friends', 'rail-dot', 'clock', 'ng-clock', 'ng-clock-row', 'ng-clock-note', 'board-note', 'ask', 'ask-menu', 'sideline', 'sideline-bar', 'chart', 'chart-wrap', 'sideline-arrows', 'sideline-undo', 'sideline-hint', 'focus-back', 'history', 'history-open', 'history-close', 'history-note', 'history-list', 'rail-play', 'rail-settings', 'newgame', 'ng-level', 'ng-mode', 'plain', 'sound', 'ng-color', 'ng-cancel', 'ng-start', 'settings-screen', 'settings-close', 'review-bar', 'review-text', 'review-strip', 'review-dots', 'review-timeline', 'review-next', 'review-prev', 'review-here', 'review-here-label', 'review-moments', 'review-play', 'review-head', 'review-count', 'import-open', 'data-note', 'sync-note', 'sync-off', 'sync-on', 'sync-token', 'sync-connect', 'sync-now', 'sync-disconnect', 'backup', 'restore', 'restore-file', 'rail-train', 'train-screen', 'train-close', 'train-list', 'puzzles-screen', 'puzzles-close', 'puzzles-note', 'puzzles-list', 'puzzle-bar', 'puzzle-text', 'puzzle-skip', 'puzzle-exit', 'openings-screen', 'openings-close', 'openings-note', 'openings-list', 'openings-title', 'lesson-bar', 'lesson-text', 'lesson-exit', 'endgames-screen', 'endgames-title', 'endgames-close', 'endgames-list', 'endgames-note', 'endgame-bar', 'endgame-text', 'endgame-back', 'endgame-next', 'endgame-watch', 'endgame-restart', 'endgame-exit', 'king-squares', 'ng-record', 'sparring-record', 'ng-inc', 'clock-inc', 'htab-played', 'htab-friends', 'htab-imported', 'ng-setup']) {
      this.el[id] = this.root.querySelector(`#${id}`)!;
    }
    this.clockView = new ClockView(this.el['clock-top'], this.el['clock-bottom']);
    const level = this.el.level as HTMLSelectElement;
    const mode = this.el.mode as HTMLSelectElement;
    const color = this.el.color as HTMLSelectElement;
    level.value = String(this.settings.level);
    mode.value = this.settings.mode;
    color.value = this.settings.color;

    level.addEventListener('change', () => {
      this.updateSettings({ level: Number(level.value) });
      this.screenCoach();
    });
    this.el['ng-level'].addEventListener('change', () => {
      this.screenCoach();
      this.sheetRecord();
    });
    this.el.newgame.addEventListener('close', () => this.screenCoach());
    mode.addEventListener('change', () => this.updateSettings({ mode: modeInfo(mode.value).id }));
    color.addEventListener('change', () => this.updateSettings({ color: color.value as ColorChoice }));
    const clock = this.el.clock as HTMLSelectElement;
    const clockInc = this.el['clock-inc'] as HTMLSelectElement;
    showClock(clock, clockInc, this.settings.clock ?? DEFAULT_CLOCK);
    for (const e of [clock, clockInc]) e.addEventListener('change', () => this.updateSettings({ clock: readClock(clock, clockInc) }, true));
    const ngBase = this.el['ng-clock'] as HTMLSelectElement;
    const ngInc = this.el['ng-inc'] as HTMLSelectElement;
    ngBase.addEventListener('change', () => readClock(ngBase, ngInc));
    this.el['ng-mode'].addEventListener('change', () => this.sheetClock());
    const plain = this.el.plain as HTMLSelectElement;
    plain.value = this.settings.plain ? 'plain' : 'on';
    plain.addEventListener('change', () => {
      this.updateSettings({ plain: plain.value === 'plain' }, true);
      this.renderBubble(); // applies at once, to what is already said too
    });
    const kingSquares = this.el['king-squares'] as HTMLSelectElement;
    kingSquares.value = this.settings.kingSquares ? 'on' : 'off';
    kingSquares.addEventListener('change', () => this.updateSettings({ kingSquares: kingSquares.value === 'on' }, true));
    const sound = this.el.sound as HTMLSelectElement;
    sound.value = this.settings.sound ? 'on' : 'off';
    this.sound.enabled = !!this.settings.sound;
    sound.addEventListener('change', () => {
      this.updateSettings({ sound: sound.value === 'on' }, true);
      this.sound.enabled = !!this.settings.sound;
      this.sound.play('move', ''); // a sample, and it starts audio inside this tap
    });
    // Phones start audio only inside a tap: the coach's moves come later, so wake it on the player's taps.
    this.root.addEventListener('pointerdown', () => this.sound.unlock(), { capture: true });
    // A long coach remark opens on a tap (phones).
    this.el['bubble-box'].addEventListener('click', () => this.root.querySelector('.coach')!.classList.toggle('expanded'));
    this.root.querySelector('#new-game')!.addEventListener('click', () => this.openNewGameSheet());
    this.el['ng-cancel'].addEventListener('click', () => {
      (this.el.newgame as HTMLDialogElement).close();
      this.screenCoach(); // back to the board's coach now (the close event can come late)
    });
    this.el['ng-start'].addEventListener('click', () => {
      const pending = this.pendingCourse;
      this.updateSettings({ clock: readClock(this.el['ng-clock'] as HTMLSelectElement, this.el['ng-inc'] as HTMLSelectElement) }, true);
      if (pending) {
        // A course game keeps the course's coach and side; the mode is this game's only (settings unchanged).
        (this.el.newgame as HTMLDialogElement).close();
        (this.el['openings-screen'] as HTMLDialogElement).close();
        this.showScreen('play');
        void this.newGame(undefined, undefined, undefined, { ...pending, mode: modeInfo((this.el['ng-mode'] as HTMLSelectElement).value).id });
        return;
      }
      this.updateSettings({
        level: Number((this.el['ng-level'] as HTMLSelectElement).value),
        mode: modeInfo((this.el['ng-mode'] as HTMLSelectElement).value).id,
        color: (this.el['ng-color'] as HTMLSelectElement).value as ColorChoice,
      }, true);
      (this.el.newgame as HTMLDialogElement).close();
      this.showScreen('play');
      void this.newGame();
    });
    // The rail (a column on desktop, the tab bar on phones) switches screens; Game review and Settings sit over the game.
    for (const [id, screen] of [['rail-play', 'play'], ['rail-friends', 'friends'], ['rail-train', 'train'], ['history-open', 'review'], ['rail-settings', 'settings']] as const) {
      this.el[id].addEventListener('click', () => {
        if (screen === 'play' && (this.puzzling || this.lesson || this.endgame)) return void this.backToGame();
        if (screen === 'train') this.openingView = undefined; // Train always opens on its hub
        this.showScreen(screen);
      });
    }
    // The Train hub (task 8.1): a coach row and a card per kind of training.
    this.el['train-screen'].addEventListener('close', () => this.railCurrent());
    this.el['train-close'].addEventListener('click', () => this.showScreen('play'));
    this.el['train-list'].addEventListener('click', (e) => this.onTrainClick(e));
    this.vision = new VisionScreen(this.root, this.visionResults, () => this.showScreen('train'), () => this.puzzlePick || this.settings.level);
    this.vision.dialog.addEventListener('close', () => this.railCurrent());
    this.el['endgames-screen'].addEventListener('close', () => this.railCurrent());
    this.el['endgames-close'].addEventListener('click', () => (this.endgameView ? (this.endgameView = undefined, void this.renderEndgamesScreen()) : this.showScreen('train')));
    this.el['endgames-list'].addEventListener('click', (e) => this.onEndgamesClick(e));
    this.el['endgame-next'].addEventListener('click', () => this.endgameNext());
    this.el['endgame-back'].addEventListener('click', () => this.endgameBack());
    this.el['endgame-watch'].addEventListener('click', () => this.endgame && void this.startEndgame(this.endgame.study, this.endgame.chapter, this.endgame.level, true));
    this.el['endgame-restart'].addEventListener('click', () => this.endgame && void this.startEndgame(this.endgame.study, this.endgame.chapter, this.endgame.level, false));
    this.el['endgame-exit'].addEventListener('click', () => void this.exitEndgame());
    this.el['openings-screen'].addEventListener('close', () => this.railCurrent());
    this.el['openings-close'].addEventListener('click', () => (this.openingView ? (this.openingView = undefined, this.renderOpeningsScreen()) : this.showScreen('train')));
    this.el['openings-list'].addEventListener('click', (e) => this.onOpeningsClick(e));
    this.el['lesson-exit'].addEventListener('click', () => void this.exitLesson());
    this.el['settings-close'].addEventListener('click', () => this.showScreen('play'));
    this.el.history.addEventListener('close', () => {
      this.historyJob?.abort(); // the list's background analysis stops with the screen
      this.railCurrent();
    });
    this.el['settings-screen'].addEventListener('close', () => this.railCurrent());
    this.el['puzzles-screen'].addEventListener('close', () => this.railCurrent());
    this.el['puzzles-close'].addEventListener('click', () => this.showScreen('train'));
    this.el['puzzles-list'].addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button[data-continue]')) return void this.continuePuzzle();
      const pick = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-pick]');
      if (pick) {
        this.puzzlePick = Number(pick.dataset.pick);
        this.keepPickerScroll(this.el['puzzles-list'], () => this.renderPuzzlesScreen());
        this.screenCoach();
        return;
      }
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-level]');
      if (b) void this.openPuzzles(levelInfo(Number(b.dataset.level)), b.dataset.theme || undefined);
    });
    this.el['puzzle-skip'].addEventListener('click', () => void this.skipPuzzle());
    this.el['puzzle-exit'].addEventListener('click', () => void this.exitPuzzles());
    this.root.querySelector('#flip')!.addEventListener('click', () => {
      this.board.toggleOrientation();
      this.renderMaterial(this.nav.viewing ? this.game.positionAt(this.nav.ply).fen : this.game.fen);
    });
    this.wireMenu('ask', 'ask-menu', this.el.portrait);
    this.el.takeback.addEventListener('click', () => void this.takeback());
    this.el.hint.addEventListener('click', () => void this.hint());
    this.el['history-close'].addEventListener('click', () => this.showScreen('play'));
    this.el['history-list'].addEventListener('click', (e) => this.onHistoryClick(e));
    this.el['htab-played'].addEventListener('click', () => this.historyTabTo('played'));
    this.el['htab-friends'].addEventListener('click', () => this.historyTabTo('friends'));
    this.el['htab-imported'].addEventListener('click', () => this.historyTabTo('imported'));
    this.el['import-open'].addEventListener('click', () => {
      (this.el.history as HTMLDialogElement).close();
      this.importDialog.open();
    });
    // Review and sidelines are a focus mode: the way out is in the header (the tab bar hides on phones).
    this.el['focus-back'].addEventListener('click', () => {
      if (this.sideline) return this.lesson?.course ? void this.exitLesson() : this.exitSideline();
      if (this.lesson?.drill) return void this.exitLesson();
      if (this.reviewing) void this.exitReview();
    });
    this.el['review-play'].addEventListener('click', () => void this.playFromReview());
    this.el['review-next'].addEventListener('click', () => this.gotoMoment((this.reviewing?.index ?? -1) + 1));
    this.el['review-prev'].addEventListener('click', () => this.gotoMoment((this.reviewing?.index ?? 0) - 1));
    this.el.backup.addEventListener('click', () => this.backup());
    this.el.restore.addEventListener('click', () => this.el['restore-file'].click());
    this.el['restore-file'].addEventListener('change', () => void this.restore());
    this.el['sync-connect'].addEventListener('click', () => void this.connectSync());
    this.el['sync-token'].addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter') void this.connectSync();
    });
    this.el['sync-now'].addEventListener('click', () => void this.syncNow(true));
    this.el['sync-disconnect'].addEventListener('click', () => {
      this.syncer.disconnect();
      this.syncedJson = undefined;
      this.renderSync('Sync is off on this device. Your gist stays on GitHub.');
    });
    this.renderSync();
    // Sync when the app opens, when it comes back to the front (pull) or goes to the back (push),
    // and every two minutes while open if something changed.
    void this.syncNow();
    document.addEventListener('visibilitychange', () => void this.syncNow(document.visibilityState === 'visible'));
    // Against the coach, the clocks stop while the app is in the background (a call, another app).
    document.addEventListener('visibilitychange', () => this.pauseClockWhileAway(document.visibilityState === 'hidden'));
    setInterval(() => void this.syncNow(), 2 * 60_000);
    this.el.sideline.addEventListener('click', () => this.startSideline());
    this.el['sideline-undo'].addEventListener('click', () => this.sidelineUndo());
    this.el['sideline-arrows'].addEventListener('click', () => {
      this.arrowsOn = !this.arrowsOn;
      // In a course the engine is asked only when its moves are wanted.
      const sl = this.sideline;
      if (sl && this.arrowsOn && this.optionsAt?.nodeId !== sl.cursor.id) void this.loadOptions(sl, this.sidelineToken);
      this.renderSideline();
    });
    this.el['sideline-hint'].addEventListener('click', () => this.courseHint());

    this.importDialog = new ImportDialog(this.root, {
      store: this.store,
      level: () => this.settings.level,
      createAnalyst: () => Analyst.create(),
      onChange: () => this.renderHistory(),
      onAnalysed: (message) => {
        // The dialog's close brings back Game review: on the Imported tab, with what was saved.
        this.historyTab = 'imported';
        this.historyNote = message;
        this.renderHistory();
        this.el['history-note'].textContent = message;
      },
      playFrom: (fen) => {
        this.leavingImport = true;
        this.showScreen('play');
        void this.newGame(undefined, fen);
      },
      setUp: () => {
        this.leavingImport = true;
        this.root.querySelector<HTMLDialogElement>('dialog.import')?.close();
        this.openEditor('import');
      },
    });
    // Import opens from the Game review screen, so closing it returns there (not when it started a game from a FEN).
    this.root.querySelector('dialog.import')?.addEventListener('close', () => {
      if (this.leavingImport) this.leavingImport = false;
      else this.showScreen('review');
    });

    this.editor = new BoardEditor(this.root, {
      play: (fen, color) => {
        if (this.editorFrom === 'newgame') {
          // The sheet's coach, mode and clock, as Start would take them (the side comes from the editor).
          this.updateSettings({
            level: Number((this.el['ng-level'] as HTMLSelectElement).value),
            mode: modeInfo((this.el['ng-mode'] as HTMLSelectElement).value).id,
            clock: readClock(this.el['ng-clock'] as HTMLSelectElement, this.el['ng-inc'] as HTMLSelectElement),
          }, true);
        }
        this.editorFrom = undefined;
        this.showScreen('play');
        void this.newGame(undefined, undefined, { startFen: fen, moves: [], color });
      },
      cancel: () => {
        const from = this.editorFrom;
        this.editorFrom = undefined;
        if (from === 'import') {
          this.showScreen('review');
          this.importDialog.open();
        } else if (from === 'newgame') {
          (this.el.newgame as HTMLDialogElement).showModal();
          this.screenCoach();
        }
        this.railCurrent();
      },
      // The game on the board, if it has gone anywhere (moves, or a position of its own).
      currentFen: () => (this.game && (this.game.moves.length || this.game.startFen !== DEFAULT_POSITION) ? this.game.fen : undefined),
    });
    this.el['ng-setup'].addEventListener('click', () => this.openEditor('newgame'));

    // The same four buttons step through a sideline, one move per tap.
    this.el['nav-start'].addEventListener('click', () => (this.sideline ? this.sideStep('start') : this.quiz ? this.quizNav('start') : this.navigate(() => this.nav.start())));
    this.el['nav-back'].addEventListener('click', () => (this.sideline ? this.sideStep('back') : this.quiz ? this.quizNav('back') : this.navigate(() => this.nav.back())));
    this.el['nav-forward'].addEventListener('click', () => (this.sideline ? this.sideStep('forward') : this.quiz ? this.quizNav('forward') : this.navigate(() => this.nav.forward())));
    this.el['nav-live'].addEventListener('click', () => (this.sideline ? this.sideStep('end') : this.quiz ? this.quizNav('end') : this.navigate(() => this.nav.goLive())));
    this.el['back-to-game'].addEventListener('click', () => this.navigate(() => this.nav.goLive()));
    this.el.moves.addEventListener('click', (e) => {
      const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-ply]');
      if (cell) this.pickPly(Number(cell.dataset.ply));
    });
    document.addEventListener('keydown', (e) => this.onKey(e));

    this.board = Chessground(this.el.board, {
      coordinates: true,
      animation: { enabled: !matchMedia('(prefers-reduced-motion: reduce)').matches, duration: 200 },
      highlight: { lastMove: true, check: true },
      // A move can be queued while the coach is choosing its reply (`waitingReply`); it plays as soon as the reply lands.
      premovable: { enabled: true, showDests: true },
      draggable: { showGhost: true },
      movable: {
        free: false,
        showDests: true,
        events: { after: (orig, dest) => void this.onPlayerMove(orig as Square, dest as Square) },
      },
    });
    // One arrow colour and width per quality of move, the same colours as the chart (task 1.12d).
    const brushes = { ...this.board.state.drawable.brushes };
    for (const l of LANES) brushes[`q-${l}`] = { key: `q-${l}`, color: LANE_COLOUR[l], opacity: 0.85, lineWidth: LANE_ARROW[l] };
    this.board.set({ drawable: { brushes } });
    // Chessground measures the board once and only re-measures on a window resize. A sideline changes the
    // board's size through CSS alone (the side column grows), so clicks would land on the wrong square.
    let pending = 0;
    new ResizeObserver(() => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => this.board.redrawAll());
    }).observe(this.el.board);
    // Belt and braces: whatever moved or resized the board since, every press measures it afresh (capture
    // phase, so before chessground reads its cached size).
    for (const type of ['mousedown', 'touchstart', 'pointerdown']) {
      this.el.board.addEventListener(type, () => this.board.state.dom.bounds.clear(), { capture: true, passive: true });
    }
  }

  private updateSettings(change: Partial<Settings>, quiet = false): void {
    this.settings = { ...this.settings, ...change };
    saveSettings(this.settings);
    if (quiet) return;
    if (change.level !== undefined) this.status(`${levelInfo(change.level).coach.name} will coach your next game.`);
    if (change.mode !== undefined) this.status(`${modeInfo(change.mode).name} mode set. It applies from your next game.`);
  }

  /** The sheet New game opens: level, mode and colour for this game, starting from the saved choices. */
  private openNewGameSheet(): void {
    this.sheetFor();
    (this.el['ng-level'] as HTMLSelectElement).value = String(this.settings.level);
    (this.el['ng-mode'] as HTMLSelectElement).value = this.settings.mode;
    (this.el['ng-color'] as HTMLSelectElement).value = this.settings.color;
    this.sheetClock();
    this.showScreen('play');
    (this.el.newgame as HTMLDialogElement).showModal();
    this.screenCoach();
  }

  /** Opens the board editor over the screen it came from (the New game sheet or Import). */
  private openEditor(from: 'newgame' | 'import'): void {
    if (from === 'newgame') (this.el.newgame as HTMLDialogElement).close();
    this.editorFrom = from;
    this.editor?.open();
    this.screenCoach();
    this.railCurrent();
  }

  /** The sheet's line on your Sparring record against the coach picked. */
  private sheetRecord(): void {
    const lv = levelInfo(Number((this.el['ng-level'] as HTMLSelectElement).value));
    const t = this.sparring.tally(lv.level);
    this.el['ng-record'].textContent = t.win + t.draw + t.loss ? `Your record against ${lv.coach.name}: ${tallyText(t)}.` : `Your first Sparring game against ${lv.coach.name}.`;
  }

  /** The sheet's clock choice: only in Sparring (Lesson is untimed), starting from the saved one. */
  private sheetClock(): void {
    const sparring = (this.el['ng-mode'] as HTMLSelectElement).value === 'sparring';
    this.el['ng-clock-row'].hidden = this.el['ng-clock-note'].hidden = this.el['ng-record'].hidden = !sparring;
    this.sheetRecord();
    showClock(this.el['ng-clock'] as HTMLSelectElement, this.el['ng-inc'] as HTMLSelectElement, this.settings.clock ?? DEFAULT_CLOCK);
    showClock(this.el.clock as HTMLSelectElement, this.el['clock-inc'] as HTMLSelectElement, this.settings.clock ?? DEFAULT_CLOCK);
  }

  /** Switches screen: Play is the game itself; Game review and Settings are full screens over it (not modal, so the rail stays usable). */
  private showScreen(screen: Screen): void {
    if (this.editor?.isOpen) {
      this.editor.close();
      this.editorFrom = undefined;
    }
    if (screen !== 'play') this.backGuardSpent = undefined; // back on Play catches the first press again
    const history = this.el.history as HTMLDialogElement;
    const settings = this.el['settings-screen'] as HTMLDialogElement;
    const puzzles = this.el['puzzles-screen'] as HTMLDialogElement;
    const openings = this.el['openings-screen'] as HTMLDialogElement;
    const train = this.el['train-screen'] as HTMLDialogElement;
    if (screen !== 'train' && train.open) train.close();
    if (screen !== 'friends') this.friendScreen?.close();
    if (screen === 'friends') this.openFriends();
    if (screen !== 'vision') this.vision?.close();
    const endgames = this.el['endgames-screen'] as HTMLDialogElement;
    if (screen !== 'endgames' && endgames.open) endgames.close();
    if (screen === 'endgames') {
      void this.renderEndgamesScreen();
      if (!endgames.open) endgames.show();
    }
    if (screen === 'vision') this.vision?.open();
    if (screen === 'train') {
      this.renderTrainScreen();
      if (!train.open) train.show();
    }
    if (screen !== 'openings' && openings.open) openings.close();
    if (screen === 'openings') {
      this.renderOpeningsScreen();
      if (!openings.open) openings.show();
    }
    if (screen !== 'review' && history.open) history.close();
    if (screen !== 'settings' && settings.open) settings.close();
    if (screen !== 'puzzles' && puzzles.open) puzzles.close();
    if (screen === 'puzzles' && !puzzles.open) {
      this.renderPuzzlesScreen();
      puzzles.show();
    }
    if (screen === 'review' && !history.open) this.openHistory();
    if (screen === 'settings' && !settings.open) {
      (this.el.level as HTMLSelectElement).value = String(this.settings.level);
      (this.el.mode as HTMLSelectElement).value = this.settings.mode;
      (this.el.color as HTMLSelectElement).value = this.settings.color;
      (this.el.plain as HTMLSelectElement).value = this.settings.plain ? 'plain' : 'on';
      (this.el.sound as HTMLSelectElement).value = this.settings.sound ? 'on' : 'off';
      (this.el['king-squares'] as HTMLSelectElement).value = this.settings.kingSquares ? 'on' : 'off';
      settings.show();
    }
    this.railCurrent();
  }

  /** Marks the rail item of the screen that is open. */
  private railCurrent(): void {
    const open = (id: string) => (this.el[id] as HTMLDialogElement).open;
    const training = !!this.vision?.isOpen || open('endgames-screen') || !!this.endgame || open('train-screen') || open('openings-screen') || open('puzzles-screen') || !!this.puzzling || !!this.lesson;
    const screen = open('history') ? 'history-open' : open('settings-screen') ? 'rail-settings' : training ? 'rail-train' : this.friendScreen?.isOpen ? 'rail-friends' : 'rail-play';
    for (const id of ['rail-play', 'rail-friends', 'rail-train', 'history-open', 'rail-settings']) {
      if (id === screen) this.el[id].setAttribute('aria-current', 'page');
      else this.el[id].removeAttribute('aria-current');
    }
    this.screenCoach();
    this.back.changed();
  }

  // --- The back button -------------------------------------------------------------------------------------
  // Levels, from the Play screen with nothing open (0): a rail screen (Settings, Game review's list, Friends,
  // Train) is 1; a Train screen (Puzzles, Openings, Endgames, Board vision) 2; a course page, a study or a
  // vision round 3; a puzzle, lesson or endgame on the board is one more than the screen it goes back to.
  // A game in review is 1, its quiz 2; a sideline is one more than what it was opened over; the New game
  // sheet one more than the board under it. `backStep` must take exactly one of these steps.

  /** How many back presses lead to the Play screen with nothing open. */
  private backDepth(): number {
    const open = (id: string) => (this.el[id] as HTMLDialogElement).open;
    if (this.editor?.isOpen) return this.editorFrom === 'import' ? 3 : this.boardDepth() + (this.editorFrom === 'newgame' ? 2 : 1);
    if ((this.root.querySelector('dialog.import') as HTMLDialogElement | null)?.open) return 2;
    if (open('newgame')) return this.boardDepth() + 1;
    if (this.vision?.isOpen) return this.vision.inRound ? 3 : 2;
    if (open('endgames-screen')) return this.endgameView ? 3 : 2;
    if (open('openings-screen')) return this.openingView ? 3 : 2;
    if (open('puzzles-screen')) return 2;
    if (open('train-screen') || open('settings-screen') || open('history') || this.friendScreen?.isOpen) return 1;
    const board = this.boardDepth();
    // A live friend game: the first back press on Play is caught, so the game isn't left by accident.
    const f = this.friend;
    const v = f && !board ? f.fg.view : undefined;
    if (v && !v.result && !v.error && v.tc.kind === 'live' && this.backGuardSpent !== f!.gid) return 1;
    return board;
  }

  /** The level of what is on the board (no screen over it). */
  private boardDepth(): number {
    if (this.sideline && this.lesson?.course) return this.lessonDepth();
    const under = this.lesson ? this.lessonDepth() : this.quiz ? 2 : this.reviewing ? 1 : this.puzzling ? 3 : this.endgame ? 4 : 0;
    return under + (this.sideline ? 1 : 0);
  }

  private lessonDepth(): number {
    return this.lesson?.drill?.from === 'tab' ? 3 : 4;
  }

  /** One back press: closes the top level (the app's own Back, Close and Cancel do the same). */
  private async backStep(): Promise<void> {
    const open = (id: string) => (this.el[id] as HTMLDialogElement).open;
    if (this.editor?.isOpen) return this.editor.leave();
    const importer = this.root.querySelector('dialog.import') as HTMLDialogElement | null;
    if (importer?.open) return importer.close();
    if (open('newgame')) {
      (this.el.newgame as HTMLDialogElement).close();
      return this.screenCoach();
    }
    if (this.vision?.isOpen) return this.vision.inRound ? this.vision.toSetup() : this.showScreen('train');
    if (open('endgames-screen')) return this.endgameView ? ((this.endgameView = undefined), void (await this.renderEndgamesScreen())) : this.showScreen('train');
    if (open('openings-screen')) return this.openingView ? ((this.openingView = undefined), void (await this.renderOpeningsScreen())) : this.showScreen('train');
    if (open('puzzles-screen')) return this.showScreen('train');
    if (open('train-screen') || open('settings-screen') || open('history') || this.friendScreen?.isOpen) return this.showScreen('play');
    if (this.sideline) return this.lesson?.course ? this.exitLesson() : this.exitSideline();
    if (this.lesson) return this.exitLesson();
    if (this.quiz) return this.stopQuiz();
    if (this.reviewing) return this.exitReview();
    if (this.puzzling) return this.exitPuzzles();
    if (this.endgame) return this.exitEndgame();
    if (this.friend) {
      this.backGuardSpent = this.friend.gid;
      this.status('The game goes on, and so does your clock. Press back again to leave Sideline.');
    }
  }

  /**
   * Starts a game (from `fromFen` when given: a pasted FEN; from `playOn`: a reviewed game's moves up to a
   * position, the player keeping their side), or resumes a saved one exactly where it stopped.
   */
  private newGame(resume?: SavedGame, fromFen?: string, playOn?: { startFen: string; moves: string[]; color: Color }, course?: { tree: CourseTree; tier: number; mode: ModeId }): Promise<void> {
    return this.back.hold(() => this.loadGame(resume, fromFen, playOn, course));
  }

  private async loadGame(resume?: SavedGame, fromFen?: string, playOn?: { startFen: string; moves: string[]; color: Color }, course?: { tree: CourseTree; tier: number; mode: ModeId }): Promise<void> {
    this.leaveFriend();
    this.parkPuzzle();
    this.courseGame = course && { tree: course.tree, tier: course.tier, offSaid: false, endSaid: false };
    this.endLesson();
    this.endEndgame();
    const id = ++this.gameId;
    this.waitingReply = false;
    this.reviewing?.abort?.abort();
    this.reviewing = undefined;
    this.puzzling = undefined;
    this.railCurrent();
    this.thinking = false;
    this.sideline = undefined;
    this.sidelineToken++;
    this.sidelineBusy = false;
    this.onSidelineClosed?.();
    this.onSidelineClosed = undefined;
    // A pasted FEN or `?fen=` starts from a position, playing the side to move
    // (`?fen=` is for testing, and later for starting games from repertoire positions).
    const startFen = course ? undefined : resume?.startFen ?? playOn?.startFen ?? fromFen ?? new URLSearchParams(location.search).get('fen') ?? undefined;
    const color: Color = course
      ? course.tree.side === 'w' ? 'white' : 'black'
      : resume
      ? resume.playerColor
      : playOn
        ? playOn.color
        : startFen
        ? startFen.split(' ')[1] === 'b'
          ? 'black'
          : 'white'
        : this.settings.color === 'random'
          ? Math.random() < 0.5
            ? 'white'
            : 'black'
          : this.settings.color;
    const level = levelInfo(course?.tier ?? resume?.level ?? this.settings.level);
    void this.showCoach(level);
    const mode = (this.mode = modeInfo(course?.mode ?? resume?.mode ?? this.settings.mode));
    let game: Game;
    try {
      game = new Game(color, startFen);
    } catch {
      if (resume) throw new Error('damaged saved game');
      game = new Game(color); // invalid FEN: normal start
    }
    if (resume) for (const uci of resume.moves) game.play(uci); // throws on a damaged record: the caller starts fresh
    if (resume?.result && !game.result.over) game.end(resume.result.winner, resume.result.reason); // on time, resigned
    if (playOn) for (const uci of playOn.moves) game.play(uci);
    this.game = game;
    this.store.setCurrent(undefined); // until this game has a move, a reload starts fresh
    this.record = resume ?? {
      version: 1,
      id: newGameId(),
      startedAt: Date.now(),
      updatedAt: Date.now(),
      startFen: game.startFen,
      playerColor: color,
      level: level.level,
      mode: mode.id,
      moves: [],
      remarks: [],
      sidelines: [],
      moments: [],
      hintsUsed: 0,
    };
    const hintsUsed = this.record.hintsUsed;
    this.startClock(resume, mode);
    this.coach = Promise.all([this.analyst, this.book]).then(([a, book]) => {
      const c = new Coach(a, level, color === 'white' ? 'w' : 'b', mode, book);
      c.hintsUsed = hintsUsed;
      return c;
    });
    this.nav.reset(game.moves.length);
    this.log.clear();
    for (const e of resume?.remarks ?? []) this.log.add(e.ply, e.remark);
    this.viewShapes = false;
    this.board.set({ orientation: color, lastMove: undefined });
    this.board.setAutoShapes([]);
    this.el.choices.hidden = true;
    this.stopDemo();
    this.sync();

    const opponent = await this.opponent;
    if (id !== this.gameId) return;
    opponent.elo = level.maiaElo;

    if (resume) {
      if (game.result.over) {
        this.status('Game over.');
        return;
      }
      if (game.isPlayerTurn) {
        // Silent: what the coach said here is already in the log. Only the analysis is rebuilt.
        this.status('Welcome back. Your move.');
        void (await this.coach).prepare(game.fen);
      } else {
        this.status('Welcome back.');
        await this.opponentMove(id);
      }
      return;
    }
    const side = color === 'white' ? 'White' : 'Black';
    const start = course
      ? `Let's play the ${course.tree.opening}! I'll answer with lines you've learned while the course lasts, then play on as usual. You're ${side}`
      : playOn ? `Let's play on from here! You're ${side}` : `Let's play! You're ${side}`;
    if (this.game.isPlayerTurn) {
      this.say({ kind: 'phase', text: `${start}, so you go ${playOn ? 'next' : 'first'}.`, mood: 'neutral', cue: 'start' });
      await this.startPlayerTurn(id);
    } else {
      this.say({ kind: 'phase', text: `${start}, so I'll ${playOn ? 'move' : 'start'}.`, mood: 'neutral', cue: 'start' });
      await this.opponentMove(id);
    }
  }

  // --- Friends (task 9.3) ------------------------------------------------------
  // A friend game is played on the game screen with the coach silent. The game itself is a
  // FriendGame (src/friend/): moves go to it, and its views come back here and are laid on the
  // board (the friend's moves, a takeback both agreed to, the result, a rematch). Each phone saves
  // the game to its own History, where the coach reviews it like any other.

  private net(): NostrTransport {
    return (this.transport ??= new NostrTransport());
  }

  private ensureFriendScreen(): FriendScreen {
    if (this.friendScreen) return this.friendScreen;
    const s = new FriendScreen(this.root, {
      name: () => this.identity.name,
      setName: (n) => {
        this.identity.name = n;
        if (this.friend && !this.friend.fg.view.result) this.friend.fg.rename(this.identity.name);
        s.say(this.identity.name ? `Your friends will see you as ${this.identity.name}.` : '');
      },
      create: (g) => void this.createFriendGame(g),
      join: (code) => void this.joinFriendGame(code),
      open: (gid) => void this.openFriendEntry(gid),
      forget: (gid) => this.forgetFriendGame(gid),
      share: (code) => void this.shareCode(code),
      cancelWaiting: () => this.cancelWaiting(),
      back: () => this.showScreen('play'),
    });
    s.dialog.addEventListener('close', () => this.railCurrent());
    return (this.friendScreen = s);
  }

  private openFriends(): void {
    const s = this.ensureFriendScreen();
    s.open(this.friendItems());
    if (this.friendStore.list().some((e) => !e.finished)) void this.refreshFriends();
  }

  /** Asks the relays for the state of every open game (one query): "your move" in the list and on the rail. */
  private async refreshFriends(): Promise<void> {
    try {
      await refreshFriendGames(this.net(), this.identity, this.friendStore, 4000);
    } catch {
      /* offline: the list shows what this phone knew */
    }
    this.renderRailDot();
    if (this.friendScreen?.isOpen) this.friendScreen.render(this.friendItems());
  }

  private renderRailDot(): void {
    const n = this.friendStore.list().filter((e) => !e.finished && e.myTurn && e.opponent && e.gid !== this.friend?.fg.view.gid).length;
    this.el['rail-dot'].hidden = !n;
    this.el['rail-friends'].setAttribute('aria-label', n ? `Friends, your move in ${n} game${n === 1 ? '' : 's'}` : 'Friends');
  }

  private friendItems(): FriendListItem[] {
    const now = Date.now();
    return this.friendStore.list().map((e) => {
      const joined = !!e.opponent || e.plies > 0;
      const state: FriendListItem['state'] = e.finished ? 'over' : !joined ? 'waiting' : e.myTurn ? 'your-move' : 'their-move';
      let detail: string | undefined;
      if (e.finished && e.result) detail = friendResultText(e.result, e.myColor, 'You', e.opponent || 'Your friend');
      else if (e.deadline && joined) {
        const h = Math.max(0, Math.round((e.deadline - now) / 3_600_000));
        detail = h >= 48 ? `${Math.round(h / 24)} days left` : h >= 1 ? `${h} h left` : 'Under an hour left';
      }
      return { key: e.gid, code: formatCode(e.code), opponent: e.opponent || undefined, timeText: timeText(e.tc), state, detail, updatedAt: e.updated };
    });
  }

  private friendError(e: unknown): string {
    return e instanceof FriendError ? e.message : 'Could not reach the relays. Check your connection and try again.';
  }

  private needName(): boolean {
    if (this.identity.name) return false;
    const s = this.ensureFriendScreen();
    s.say('Put in your name first, so your friend knows it is you.');
    (s.dialog.querySelector('.friend-name input') as HTMLInputElement | null)?.focus();
    return true;
  }

  private async createFriendGame(g: NewFriendGame): Promise<void> {
    const s = this.ensureFriendScreen();
    if (this.needName()) return;
    s.say('Making the game…');
    const tc: FriendTC = g.kind === 'live' ? { kind: 'live', ...(presetById(g.preset) ?? presetById(DEFAULT_CLOCK_ID)!).tc } : { kind: 'daily', days: g.days };
    try {
      const fg = await FriendGame.create(this.net(), this.identity, { tc, color: g.color }, { store: this.friendStore });
      s.waiting = { code: formatCode(fg.code), timeText: timeText(tc) };
      s.say('');
      this.playFriend(fg, true);
      s.render(this.friendItems());
    } catch (e) {
      s.say(this.friendError(e));
    }
  }

  private async joinFriendGame(code: string): Promise<void> {
    const s = this.ensureFriendScreen();
    if (!normalizeCode(code)) return s.say('That is not a game code. It has six letters, like KRT-MZP.');
    if (this.needName()) {
      s.joinCode = formatCode(normalizeCode(code)!);
      s.render(this.friendItems());
      return;
    }
    s.say('Joining…');
    try {
      const fg = await FriendGame.join(this.net(), this.identity, code, { store: this.friendStore });
      s.say('');
      s.joinCode = undefined;
      this.playFriend(fg);
      this.showScreen('play');
    } catch (e) {
      s.say(this.friendError(e));
    }
  }

  private async openFriendEntry(gid: string): Promise<void> {
    if (this.friend?.fg.view.gid === gid) return this.showScreen('play');
    const e = this.friendStore.get(gid);
    if (!e) return;
    const s = this.ensureFriendScreen();
    s.say('Opening…');
    try {
      const fg = await FriendGame.rejoin(this.net(), this.identity, e.code, gid, { store: this.friendStore });
      s.say('');
      this.playFriend(fg);
      if (fg.view.opponent.joined || e.finished) this.showScreen('play');
      else {
        s.waiting = { code: formatCode(e.code), timeText: timeText(e.tc) };
        s.render(this.friendItems());
      }
    } catch (err) {
      s.say(this.friendError(err));
    }
  }

  private forgetFriendGame(gid: string): void {
    if (this.friend?.fg.view.gid === gid) {
      const fg = this.friend.fg;
      if (fg.view.canAbort && !fg.view.result) {
        try {
          fg.abort();
        } catch {
          /* already over */
        }
      }
      this.leaveFriend();
    }
    this.friendStore.remove(gid);
    if (this.friendScreen?.waiting && !this.friend) this.friendScreen.waiting = undefined;
    this.friendScreen?.render(this.friendItems());
  }

  private cancelWaiting(): void {
    const gid = this.friend?.fg.view.gid;
    if (this.friendScreen) this.friendScreen.waiting = undefined;
    if (gid) this.forgetFriendGame(gid);
    else this.friendScreen?.render(this.friendItems());
  }

  private async shareCode(code: string): Promise<void> {
    const link = joinLink(code, location.origin + location.pathname);
    const text = `Play me on Sideline! Game code ${code}`;
    try {
      const nav: Partial<Navigator> = navigator;
      if (nav.share) await nav.share({ title: 'Sideline', text, url: link });
      else {
        await navigator.clipboard.writeText(`${text}: ${link}`);
        this.friendScreen?.say('Link copied. Send it to your friend.');
      }
    } catch {
      /* the share sheet was closed */
    }
  }

  /** Leaves the friend game on the board (it goes on on the relays and stays in the list). */
  private leaveFriend(): void {
    const f = this.friend;
    if (!f) return;
    f.off();
    f.fg.close();
    this.friend = undefined;
    this.el['friend-bar'].hidden = true;
    this.el['name-top'].hidden = this.el['name-bottom'].hidden = true;
    this.clockView.hide();
    try {
      sessionStorage.removeItem(FRIEND_OPEN_KEY);
    } catch {
      /* not critical */
    }
    this.renderRailDot();
  }

  /** Puts a friend game on the board. `stay`: keep the Friends screen open (the code is shown until the friend joins). */
  private playFriend(fg: FriendGame, stay = false): void {
    this.save(); // the coach game in progress is kept as it is, to come back to
    this.parkPuzzle();
    this.endLesson();
    this.endEndgame();
    this.leaveFriend();
    ++this.gameId;
    this.waitingReply = false;
    this.reviewing?.abort?.abort();
    this.reviewing = undefined;
    this.puzzling = undefined;
    this.thinking = false;
    this.sideline = undefined;
    this.sidelineToken++;
    this.sidelineBusy = false;
    this.onSidelineClosed?.();
    this.onSidelineClosed = undefined;
    this.clock = undefined;
    this.mode = FRIEND;
    this.friend = { fg, off: () => {}, gid: '', said: new Set() };
    this.friend.off = fg.on((v) => this.onFriendView(v));
    try {
      sessionStorage.setItem(FRIEND_OPEN_KEY, JSON.stringify({ code: fg.code, gid: fg.view.gid }));
    } catch {
      /* not critical */
    }
    this.loadFriendGame(fg.view);
    if (!stay) this.showScreen('play');
    this.railCurrent();
  }

  /** Builds the board, the record and the clocks from a view (a new game, or a rematch). */
  private loadFriendGame(v: FriendView): void {
    const f = this.friend!;
    f.gid = v.gid;
    f.said = new Set();
    const game = new Game(v.myColor);
    for (const m of v.moves) game.play(m.uci);
    this.game = game;
    f.talk = this.newFriendTalk(v, game);
    if (v.tc.kind === 'live') {
      const other = v.myColor === 'white' ? 'black' : 'white';
      const mine = f.fg.timeLeft(v.myColor);
      const theirs = f.fg.timeLeft(other);
      // what is already true of the clocks counts as said (a reopened game)
      if (mine !== undefined && theirs !== undefined) while (clockRemark(v.tc.base, mine, theirs, '', f.said));
    }
    this.applyFriendResult(v);
    const id = `friend-${v.gid}`;
    this.record = this.store.get(id) ?? {
      version: 1,
      id,
      startedAt: Date.now(),
      updatedAt: Date.now(),
      startFen: game.startFen,
      playerColor: v.myColor,
      level: this.settings.level,
      mode: 'friend',
      moves: [],
      remarks: [],
      sidelines: [],
      moments: [],
      hintsUsed: 0,
    };
    this.record.playerColor = v.myColor;
    this.record.friend = { name: v.opponent.name, code: formatCode(v.code), gid: v.gid, myName: this.identity.name || undefined };
    if (v.tc.kind === 'live') this.record.clock = { tc: { base: v.tc.base, inc: v.tc.inc }, white: v.tc.base, black: v.tc.base, running: null, since: 0 };
    const level = levelInfo(this.settings.level);
    void this.showCoach(level);
    this.coach = Promise.all([this.analyst, this.book]).then(([a, book]) => new Coach(a, level, v.myColor === 'white' ? 'w' : 'b', FRIEND, book));
    this.nav.reset(game.moves.length);
    this.log.clear();
    this.viewShapes = false;
    this.board.set({ orientation: v.myColor, lastMove: undefined });
    this.board.setAutoShapes([]);
    this.el.choices.hidden = true;
    this.stopDemo();
    if (v.tc.kind === 'live') this.clockView.show((now) => this.friendFace(now), () => this.board.state.orientation, (now) => this.friendTick(now));
    else this.clockView.hide();
    const name = v.opponent.name || 'your friend';
    const side = v.myColor === 'white' ? 'White' : 'Black';
    if (v.result) this.say({ kind: 'phase', text: `This game with ${name} is over: ${friendResultText(v.result, v.myColor, 'you', name)}.`, mood: 'neutral' });
    else if (!v.opponent.joined) this.say({ kind: 'phase', text: `Waiting for your friend to join with code ${formatCode(v.code)}. You're ${side}. I'll just watch this one, and we can look at it together afterwards.`, mood: 'neutral' });
    else
      this.say({
        kind: 'phase',
        text: `You're playing ${name}, and you're ${side}${v.moves.length ? '' : v.myColor === 'white' ? ', so you go first' : `, so ${name} goes first`}. I'll only mention what you can both see on the board, and look the game over with you afterwards.`,
        mood: 'neutral',
        cue: 'start',
      });
    if (v.opponent.joined) f.said.add('joined');
    f.ply = game.moves.length;
    this.waitingReply = !v.myTurn && !v.result;
    this.sync();
    this.friendStatus(v);
    this.renderFriendBar(v);
  }

  /** A view came in: the friend's moves, a takeback, offers, the end, a rematch. */
  private onFriendView(v: FriendView): void {
    const f = this.friend;
    if (!f) return;
    if (v.gid !== f.gid) {
      // A rematch: the next game in the room, colours swapped.
      this.loadFriendGame(v);
      this.say({ kind: 'phase', text: `Rematch! You're ${v.myColor === 'white' ? 'White' : 'Black'} this time.`, mood: 'pleased', cue: 'start' });
      return this.friendScreen?.render(this.friendItems());
    }
    if (this.reviewing || this.puzzling || this.lesson || this.endgame) return; // something else is on the board
    if (v.opponent.joined && !f.said.has('joined')) {
      f.said.add('joined');
      const name = v.opponent.name || 'Your friend';
      this.say({ kind: 'phase', text: `${name} joined! You're ${v.myColor === 'white' ? 'White, so you go first' : `Black, so ${name} goes first`}.`, mood: 'pleased', cue: 'start' });
      if (this.record?.friend) this.record.friend.name = v.opponent.name;
      if (this.friendScreen) this.friendScreen.waiting = undefined;
      if (this.friendScreen?.isOpen) this.showScreen('play');
    }
    const local = this.game.moves.map((m) => m.uci);
    const remote = v.moves.map((m) => m.uci);
    const extends_ = local.length <= remote.length && local.every((u, i) => u === remote[i]);
    let theirMove: string | undefined;
    const premoved = !!this.board.state.premovable.current;
    if (extends_ && remote.length > local.length) {
      for (const u of remote.slice(local.length)) {
        const m = this.played(this.game.play(u));
        if (m.color !== v.myColor) theirMove = m.san;
      }
    } else if (!extends_) {
      // A takeback both agreed to (or a correction): the board follows the game.
      const game = new Game(v.myColor);
      for (const u of remote) game.play(u);
      this.game = game;
      this.log.truncate(game.moves.length);
      this.board.cancelPremove();
      this.say({ kind: 'phase', text: 'The move was taken back.', mood: 'neutral' });
    }
    const wasOver = this.game.result.over;
    this.applyFriendResult(v);
    this.waitingReply = !v.myTurn && !v.result;
    this.sync();
    if (!this.game.result.over) this.friendTalk();
    if (!wasOver && this.game.result.over) this.friendEnded(v);
    else if (theirMove) {
      this.friendStatus(v, theirMove);
      if (premoved && v.myTurn && this.board.playPremove()) return;
    } else this.friendStatus(v);
    this.renderFriendBar(v);
    this.renderRailDot();
  }

  /** The board's result, or the one the phones recorded (resignation, time, agreement, abort). */
  private applyFriendResult(v: FriendView): void {
    const r = v.result;
    if (!r || this.game.result.over) return;
    const reason = r.reason === 'resign' ? 'resignation' : r.reason === 'timeout' ? 'time' : r.reason === 'abort' ? 'abort' : r.reason === 'agreement' ? 'agreement' : r.reason;
    this.game.end(r.winner, reason);
  }

  private friendEnded(v: FriendView): void {
    const r = v.result;
    const name = v.opponent.name || 'your friend';
    if (r) {
      const won = r.winner === v.myColor;
      const text = friendResultText(r, v.myColor, 'you', name);
      const summary = r.reason !== 'abort' && this.game.moves.length >= 6;
      this.say({ kind: won ? 'praise' : 'phase', text: `${text[0].toUpperCase()}${text.slice(1)}. ${summary ? 'Let me look over the game, both sides.' : ''}`.trim(), mood: won ? 'pleased' : 'neutral', cue: won ? 'win' : r.winner ? 'loss' : 'draw' });
      this.status('Game over.');
      this.save();
      if (summary) void this.summariseFriendGame(v);
      return;
    }
    this.status('Game over.');
    this.save();
  }

  /** The coach's neutral remarks during a friend game (`friendtalk.ts`), caught up quietly with the moves already played. */
  private newFriendTalk(v: FriendView, game: Game): FriendTalk {
    const think = v.tc.kind === 'live' ? longThink(v.tc.base) : undefined;
    const t = new FriendTalk(openingBookIfLoaded(), v.myColor === 'white' ? 'w' : 'b', v.opponent.name || 'Your friend', game.startFen, think);
    for (const m of game.moves) t.after(m.uci, true);
    return t;
  }

  /** Feeds the remarks the moves they haven't seen, and says the last one, if any, while the game is on. */
  private friendTalk(): void {
    const f = this.friend;
    if (!f?.talk) return;
    const moves = this.game.moves;
    if (moves.length < f.talk.plies) {
      f.talk = this.newFriendTalk(f.fg.view, this.game); // a takeback
      return;
    }
    let text: string | undefined;
    const v = f.fg.view;
    f.talk.them = v.opponent.name || 'Your friend'; // the name arrives when they join
    const left = friendClocks(v);
    const inc = v.tc.kind === 'live' ? v.tc.inc : 0;
    for (let i = f.talk.plies; i < moves.length; i++) {
      const spent = left && i >= 2 && Number.isFinite(left[i - 2]) && Number.isFinite(left[i]) ? left[i - 2] - left[i] + inc : undefined;
      text = f.talk.after(moves[i].uci, false, spent) ?? text;
    }
    if (text && !this.game.result.over && f.fg.view.opponent.joined) this.say({ kind: 'phase', text, mood: 'neutral' });
  }

  /**
   * Right after a friend game: the coach looks over the whole game (Review's analysis, both sides, saved so
   * Review opens at once) and names the moments that stood out. Quiet if the board has moved on meanwhile.
   */
  private async summariseFriendGame(v: FriendView): Promise<void> {
    const id = this.record?.id;
    if (!id) return;
    const them = v.opponent.name || 'Your friend';
    // Review opened meanwhile waits for this analysis instead of running a second one (two at once on a phone's
    // single engine took twice as long and looked stuck).
    let finish: () => void = () => {};
    const job: FriendAnalysis = { id, progress: { done: 0, total: 0 }, done: new Promise<void>((res) => (finish = res)) };
    this.friendAnalysis = job;
    try {
      const [analyst, book] = await Promise.all([this.analyst, this.book]);
      const saved = this.store.get(id);
      if (!saved) return;
      const result = await reviewGame(analyst, { startFen: saved.startFen, moves: saved.moves, playerColor: saved.playerColor, opponent: them }, {
        book,
        onProgress: (done, total) => {
          job.progress = { done, total };
          const r = this.reviewing;
          if (r?.analysing && this.record?.id === id) {
            r.analysing = { done, total };
            this.renderReviewBar();
          }
        },
      });
      const fresh = this.store.get(id);
      if (!result || !fresh) return;
      mergeAnalysis(fresh, result);
      this.store.save(fresh);
      if (this.record?.id === id) this.record = fresh;
      if (this.friend?.gid !== v.gid || this.reviewing || this.puzzling || this.lesson || this.endgame) return;
      const stats = gameStats(fresh.curve, fresh.startFen, fresh.labels);
      const mine = fresh.playerColor;
      const theirs = mine === 'white' ? 'black' : 'white';
      const perf = stats ? `${performanceLine('You', stats[mine])} ${performanceLine(them, stats[theirs], false)}` : '';
      this.say({ kind: 'phase', text: friendSummary(fresh.moments, perf, them), mood: 'neutral' });
    } catch (e) {
      console.error(e);
    } finally {
      if (this.friendAnalysis === job) this.friendAnalysis = undefined;
      finish();
    }
  }

  private friendStatus(v: FriendView, _theirMove?: string): void {
    const name = v.opponent.name || 'Your friend';
    const last = this.game.lastMove;
    const theirMove = last && last.color !== v.myColor ? last.san : undefined;
    if (v.result) return this.status('Game over.');
    if (!v.opponent.joined) return this.status(`Waiting for your friend. Code ${formatCode(v.code)}.`);
    const net = v.status === 'offline' ? ' (No connection: moves are sent when it comes back.)' : v.sent === 'failed' ? ' (Not sent yet: retrying.)' : '';
    if (v.myTurn) this.status(`${theirMove ? `${name} played ${theirMove}${this.game.inCheck ? ', check' : ''}. ` : ''}Your move.${net}`);
    else this.status(`${name}'s move.${v.tc.kind === 'daily' ? ' You can close the app; the game waits in Friends.' : ''}${net}`);
  }

  /** The bar under the board: Resign / Abort, Offer draw, Ask to take back; the friend's offer to answer; Rematch. */
  private renderFriendBar(v: FriendView): void {
    const bar = this.el['friend-bar'];
    bar.hidden = false;
    bar.replaceChildren();
    const name = v.opponent.name || 'Your friend';
    const button = (text: string, act: () => void, primary = false) => {
      const b = document.createElement('button');
      b.textContent = text;
      if (primary) b.className = 'primary';
      b.addEventListener('click', () => {
        try {
          act();
        } catch (e) {
          this.status(this.friendError(e));
        }
      });
      return b;
    };
    const fg = this.friend!.fg;
    // Names by the clocks (the friend's at the top unless the board is flipped).
    const top = this.board.state.orientation === 'white' ? 'black' : 'white';
    const label = (el: HTMLElement, side: Color) => {
      el.hidden = false;
      el.replaceChildren();
      if (side !== v.myColor) {
        const dot = document.createElement('span');
        dot.className = `presence${v.opponent.online ? ' on' : ''}`;
        dot.title = v.opponent.online ? 'Online' : 'Not online right now';
        el.append(dot);
      }
      el.append(side === v.myColor ? this.identity.name || 'You' : v.opponent.name || 'Friend');
    };
    label(this.el['name-top'], top);
    label(this.el['name-bottom'], top === 'white' ? 'black' : 'white');

    const o = v.offer;
    if (o && !o.mine && !v.result !== (o.type === 'rematch')) {
      const box = document.createElement('div');
      box.className = 'friend-offer';
      const t = document.createElement('span');
      t.textContent = o.type === 'draw' ? `${name} offers a draw.` : o.type === 'takeback' ? `${name} asks to take back their last move.` : `${name} wants a rematch.`;
      box.append(t, button(o.type === 'rematch' ? 'Play again' : 'Accept', () => fg.answer(true), true), button('No thanks', () => fg.answer(false)));
      bar.append(box);
    }
    if (v.result) {
      if (!(o && !o.mine && o.type === 'rematch')) bar.append(button(o?.mine && o.type === 'rematch' ? 'Rematch asked…' : 'Rematch', () => fg.rematch(), !o));
      bar.append(button('Review', () => this.record && void this.openReview(this.store.get(this.record.id) ?? this.record)));
      bar.append(button('Friends', () => this.showScreen('friends')));
    } else if (v.opponent.joined) {
      if (v.canAbort) bar.append(button('Abort', () => confirm('Abort this game? It ends without a result.') && fg.abort()));
      else bar.append(button('Resign', () => confirm('Resign this game?') && fg.resign()));
      const mineOffer = o?.mine ? o.type : undefined;
      const draw = button(mineOffer === 'draw' ? 'Draw offered…' : 'Offer draw', () => fg.offerDraw());
      (draw as HTMLButtonElement).disabled = !!mineOffer || v.canAbort;
      const tb = button(mineOffer === 'takeback' ? 'Asked…' : 'Ask to take back', () => fg.askTakeback());
      (tb as HTMLButtonElement).disabled = !!mineOffer || !v.canTakeback;
      bar.append(draw, tb);
    } else {
      bar.append(button('Share the code', () => void this.shareCode(formatCode(v.code)), true), button('Friends', () => this.showScreen('friends')));
    }
    const notes: string[] = [];
    if (v.declined && !o && !v.result) notes.push(`${name} said no to your ${v.declined.type === 'draw' ? 'draw offer' : v.declined.type === 'takeback' ? 'takeback' : 'rematch'}.`);
    if (v.tc.kind === 'daily' && v.deadline && !v.result) {
      const h = Math.max(0, (v.deadline - Date.now()) / 3_600_000);
      const left = h >= 48 ? `${Math.round(h / 24)} days` : h >= 1 ? `${Math.round(h)} hours` : 'under an hour';
      notes.push(`${v.myTurn ? 'You have' : `${name} has`} ${left} for this move.`);
    }
    if (notes.length) {
      const p = document.createElement('p');
      p.className = 'friend-line';
      p.textContent = notes.join(' ');
      bar.append(p);
    }
  }

  private friendFace(now: number) {
    const fg = this.friend?.fg;
    if (!fg || this.reviewing || this.puzzling || this.lesson || this.endgame) return undefined;
    const v = fg.view;
    const w = fg.timeLeft('white', now);
    const b = fg.timeLeft('black', now);
    if (w === undefined || b === undefined) return undefined;
    return { white: w, black: b, running: v.result ? null : (v.clock?.running ?? null) };
  }

  /** Ten times a second in a live game: the friend's flag, claimed when their phone has gone quiet. */
  private friendTick(now: number): void {
    const fg = this.friend?.fg;
    if (!fg || fg.view.result) return;
    const v = fg.view;
    if (v.tc.kind === 'live' && v.opponent.joined && v.clock?.running) {
      const mine = fg.timeLeft(v.myColor, now);
      const theirs = fg.timeLeft(v.myColor === 'white' ? 'black' : 'white', now);
      const text = mine !== undefined && theirs !== undefined ? clockRemark(v.tc.base, mine, theirs, v.opponent.name || 'Your friend', this.friend!.said) : undefined;
      if (text) this.say({ kind: 'phase', text, mood: 'neutral' });
    }
    if (fg.flag(now).claimable) {
      try {
        fg.claimTimeout();
      } catch {
        /* claimed already */
      }
    }
  }

  private async onFriendMove(from: Square, to: Square): Promise<void> {
    const f = this.friend!;
    const id = this.gameId;
    let promotion = '';
    if (this.game.isPromotion(from, to)) {
      promotion = await this.askPromotion(this.game.playerColor);
      if (id !== this.gameId) return;
    }
    const before = this.game.moves.length;
    try {
      f.fg.move(from + to + promotion);
    } catch (e) {
      this.status(this.friendError(e));
      return this.sync();
    }
    // The view may already have played it on the board; if not, play it now.
    if (this.game.moves.length === before) {
      this.played(this.game.play(from + to + promotion));
      this.waitingReply = !this.game.result.over;
      this.sync();
      if (this.game.result.over) this.friendEnded(f.fg.view);
      else {
        this.friendStatus(f.fg.view);
        this.friendTalk();
      }
    }
  }

  // --- Sparring's clock (task 9.1) -------------------------------------------
  // The coach spends its own clock like a person (thinktime.ts), so the player can
  // think on the coach's time. The first move is free (the clock starts after it).

  /** A new game's clock: Sparring with a clock chosen, or a saved game's clock resumed (the time away doesn't count). */
  private startClock(resume: SavedGame | undefined, mode: Mode): void {
    const snap = resume?.clock;
    const preset = !resume && mode.id === 'sparring' ? presetById(this.settings.clock ?? DEFAULT_CLOCK) : undefined;
    this.clock = snap ? ChessClock.restore({ ...snap, since: Date.now() }) : preset ? new ChessClock(preset.tc) : undefined;
    if (this.clock && resume?.result) this.clock.stop(Date.now());
    if (this.clock && this.record) this.record.clock = this.clock.snapshot();
    if (!this.clock) return this.clockView.hide();
    this.clockView.show((now) => this.clockFace(now), () => this.board.state.orientation, (now) => this.checkFlag(now));
  }

  /** The live game with a clock is on screen (not Review, a puzzle, a lesson or an endgame over it). */
  private clockLive(): boolean {
    return !!this.clock && !this.reviewing && !this.puzzling && !this.lesson && !this.endgame;
  }

  private clockFace(now: number) {
    const c = this.clock;
    if (!c || !this.clockLive()) return undefined;
    return { white: c.timeLeft('white', now), black: c.timeLeft('black', now), running: c.running, paused: c.paused };
  }

  /** A move was just played: the mover's time stops (with the increment) and the other side's starts. */
  private pressClock(): void {
    const c = this.clock;
    const r = this.record;
    const mover = this.game.lastMove?.color;
    if (!c || !r || !mover || this.game.result.over && this.game.result.reason === 'time') return;
    const now = Date.now();
    const away = c.paused;
    if (away) c.resume(now);
    let left: number;
    if (!c.running) {
      // The game's first move is free: the clock starts after it.
      c.start(mover === 'white' ? 'black' : 'white', now);
      left = c.timeLeft(mover, now);
    } else {
      left = c.press(now);
    }
    if (this.game.result.over) c.stop(now);
    else if (away) c.pause(now);
    (r.clocks ??= [])[this.game.moves.length - 1] = left;
    r.clocks.length = this.game.moves.length;
    r.clock = c.snapshot();
    this.clockView.tick();
  }

  /** Called ten times a second: a side out of time loses (a draw if the other side can't mate). */
  private checkFlag(now: number): void {
    const c = this.clock;
    if (!c || !this.clockLive() || this.game.result.over) return;
    const side = c.flagged(now);
    if (!side) return;
    c.stop(now);
    const winner: Color = side === 'white' ? 'black' : 'white';
    const canMate = hasMatingMaterial(this.game.fen, winner);
    this.game.end(canMate ? winner : null, canMate ? 'time' : 'time, but no mating material');
    ++this.gameId; // the coach's pending move is dropped
    this.thinking = false;
    this.waitingReply = false;
    this.board.cancelPremove();
    if (this.record) this.record.clock = c.snapshot();
    this.checkGameOver();
  }

  private pauseClockWhileAway(hidden: boolean): void {
    const c = this.clock;
    if (!c || !this.clockLive() || this.game.result.over) return;
    if (hidden && c.running) {
      c.pause(Date.now());
      if (this.record) this.record.clock = c.snapshot();
      this.save();
    } else if (!hidden && c.paused) {
      c.resume(Date.now());
      this.status('The clocks stopped while you were away. They run again now.');
    }
  }

  /** Waits `ms` of time with the app on screen (the coach doesn't think while the clocks are paused). */
  private async visibleSleep(ms: number, id: number): Promise<void> {
    let rest = ms;
    while (rest > 0 && id === this.gameId) {
      const step = Math.min(rest, 100);
      await sleep(step);
      if (document.visibilityState === 'visible') rest -= step;
    }
  }

  /** Writes the game in progress to this device (nothing is saved before the first move). */
  private save(): void {
    const r = this.record;
    if (!r || !this.game || this.reviewing || this.puzzling || this.lesson || this.endgame) return; // a reviewed game is saved only when a sideline is kept
    r.moves = this.game.moves.map((m) => m.uci);
    if (!r.moves.length) {
      // Nothing worth keeping yet; and if moves were saved before (a takeback to the start), forget that game
      // so a reload doesn't bring back the position that was taken back.
      if (this.store.get(r.id)) {
        this.store.delete(r.id);
        this.store.setCurrent(undefined);
      }
      return;
    }
    r.opening = openingBookIfLoaded()?.openingOf(r.startFen, r.moves) ?? r.opening;
    r.remarks = this.log.all.map((e) => ({ ply: e.ply, remark: e.remark }));
    if (this.clock) r.clock = this.clock.snapshot();
    if (this.friend && r.clock) r.clocks = friendClocks(this.friend.fg.view); // each move's time left, for its time taken
    const res = this.game.result;
    r.result = res.over ? { winner: res.winner, reason: res.reason } : undefined;
    if (this.store.save(r) && !this.friend) this.store.setCurrent(res.over ? undefined : r.id);
    if (res.over) this.logSparring(r);
  }

  /** A finished Sparring game against the coach from the normal start goes into the record (once). */
  private logSparring(r: SavedGame): void {
    const res = this.game.result;
    if (r.mode !== 'sparring' || r.friend || r.imported || this.sparring.has(r.id) || !res.over) return;
    if (r.startFen.split(' ')[0] !== new Chess().fen().split(' ')[0]) return; // a set-up position is practice, not a game
    const tc = r.clock?.tc;
    this.sparring.add({
      id: r.id,
      at: Date.now(),
      level: r.level,
      outcome: outcomeFor(res.winner, r.playerColor),
      color: r.playerColor,
      reason: res.reason ?? '',
      clock: tc ? `${tc.base / 60_000}|${tc.inc / 1000}` : undefined,
      hints: r.hintsUsed,
    });
  }

  /** Pushes the game state to the board and controls. */
  private sync(): void {
    this.back.changed();
    const g = this.game;
    const nav = this.nav;
    nav.setLive(g.moves.length);
    this.el['board-area'].classList.toggle('sidelining', !!this.sideline);
    this.el['sideline-bar'].hidden = !this.sideline;
    this.renderFocus();
    this.renderReviewBar();
    this.renderPuzzleBar();
    this.renderEndgameBar();
    this.renderLessonBar();
    if (this.sideline) return this.renderSideline();
    this.board.set({ viewOnly: false });
    const view = nav.viewing ? g.positionAt(nav.ply) : undefined;
    const shown = view ?? { fen: g.fen, turn: g.turn, inCheck: g.inCheck, lastMove: g.lastMove };
    // The quiz's line is played on the board: its position is the one set, so each step animates one move.
    const qp = this.reviewing && this.quiz && this.quiz.at > 0 ? lineAt(this.quiz.items[this.quiz.i].fen, this.quiz.line, this.quiz.at) : undefined;
    const last = shown.lastMove;
    // Viewing the past: the board is read-only.
    const canMove = !this.reviewing && !nav.viewing && g.isPlayerTurn && !g.result.over && !this.thinking && (!this.friend || this.friend.fg.view.opponent.joined) && (!this.puzzling || this.puzzling.phase === 'solving') && (!this.lesson || this.lesson.phase === 'quiz') && (!this.endgame || this.endgame.phase === 'play');
    // While the coach picks its reply in a plain game, the player may queue a move (a premove).
    const canPremove = !canMove && this.waitingReply && !this.reviewing && !nav.viewing && !this.puzzling && !this.lesson && !this.endgame && !g.result.over;
    if (!canMove && !canPremove) this.board.cancelPremove();
    const qTurn = qp && (qp.turn === 'w' ? 'white' : 'black');
    this.board.set({
      fen: qp ? qp.fen : shown.fen,
      turnColor: qTurn ?? shown.turn,
      check: qp ? (qp.check ? qTurn : false) : shown.inCheck ? shown.turn : false,
      lastMove: qp ? (qp.last as Key[] | undefined) : last ? [last.from as Key, last.to as Key] : undefined,
      movable: { color: canMove || canPremove ? g.playerColor : undefined, dests: canMove ? (g.dests as Map<Key, Key[]>) : new Map() },
    });
    // Arrows from the remark said at a viewed position; back to the live ones after.
    if (nav.viewing) {
      this.board.setAutoShapes(this.asking() ? [] : this.shapesAt(nav.ply));
      this.viewShapes = true;
    } else if (this.viewShapes) {
      this.board.setAutoShapes(this.shapesAt(nav.live));
      this.viewShapes = false;
    }
    // In Review the move just played wears its label on the board.
    if (this.reviewing && this.quiz) {
      // The answer and its line are played on the board (set above, the pieces move), not drawn as arrows.
      this.board.setAutoShapes(this.quiz.shapes);
    } else if (this.reviewing) {
      const label = this.reviewLabel(nav.ply);
      const move = g.moves[nav.ply - 1];
      const play = this.labelFx.play(this.fxKey(nav.ply), performance.now());
      this.board.setAutoShapes(label && move ? [labelShape(move.to, label, play)] : []);
      // The coach reacts to the player's own big moves (every move of a studied game), on arrival only.
      if (this.labelFx.arrived) {
        const tier = play && label && move && (move.color === g.playerColor || this.record?.study) ? fxTier(label) : undefined;
        const r = tier && reactionOf(this.loaded.id, tier);
        if (r) this.reactToLabel(r);
        else this.stopReaction();
      }
    } else {
      this.labelFx.leave(performance.now());
      this.stopReaction();
    }
    // In Review nothing is played in the game: a move of either side on the shown position opens a sideline with it.
    if (this.reviewing && !this.reviewing.analysing && !(this.quiz && this.quiz.at > 0)) {
      const dests = new LineTree(shown.fen, g.playerColor).dests;
      this.board.set({ movable: { color: shown.turn, dests: dests as Map<Key, Key[]> } });
    }
    this.renderMaterial(shown.fen);
    this.renderEndSignals(shown.fen, !nav.viewing && !this.reviewing && !this.puzzling && !this.lesson && !this.endgame && g.result.over);
    this.renderMoves();
    this.renderBubble();
    this.renderNav(shown.lastMove?.san);
    this.el.takeback.hidden = !this.mode.takebacks;
    (this.el.takeback as HTMLButtonElement).disabled = nav.viewing || this.thinking || !g.moves.some((m) => m.color === g.playerColor);
    (this.el.hint as HTMLButtonElement).disabled = !canMove;
    // No help during a game against a friend: the coach only watches.
    this.el.hint.hidden = !!this.reviewing || !!this.friend;
    this.el.ask.hidden = !!this.friend;
    if (!this.friend) this.el['friend-bar'].hidden = true;
    this.el['review-play'].hidden = !this.reviewing;
    // A sideline can start from any shown position (also an earlier one), unless the coach is busy.
    this.el.sideline.hidden = !this.mode.sidelines;
    (this.el.sideline as HTMLButtonElement).disabled = this.thinking || (g.result.over && !nav.viewing);
    this.el.portrait.classList.toggle('busy', this.thinking);
    this.save();
  }

  /** Pieces each side has captured, and the point balance (board only, no engine). */
  private renderMaterial(fen: string): void {
    const m = materialOf(fen);
    // The strip under the board belongs to the side at the bottom (it follows the board when it is flipped).
    const bottom = this.board.state.orientation === 'white' ? 'w' : 'b';
    const strip = (el: HTMLElement, side: 'w' | 'b') => {
      const pieces = side === 'w' ? m.capturedByWhite : m.capturedByBlack; // what this side has taken
      const taken = side === 'w' ? 'b' : 'w'; // the colour of those pieces
      const ahead = side === 'w' ? m.balance : -m.balance;
      el.replaceChildren();
      if (this.endgame) return; // a built endgame position: missing pieces were never captured
      for (const type of ['q', 'r', 'b', 'n', 'p']) {
        const n = pieces.filter((p) => p === type).length;
        if (!n) continue;
        const group = document.createElement('span');
        group.className = 'cap-group';
        for (let i = 0; i < n; i++) {
          const img = document.createElement('img');
          img.src = `${this.loaded.base}${this.loaded.theme.pieces.folder}/${taken}${type.toUpperCase()}.${this.loaded.theme.pieces.format}`;
          img.alt = '';
          group.append(img);
        }
        el.append(group);
      }
      if (ahead > 0) {
        const plus = document.createElement('span');
        plus.className = `cap-plus lead-${side}`;
        plus.textContent = `+${ahead}`;
        el.append(plus);
      }
      const who = this.record?.study && this.reviewing ? (side === 'w' ? 'White' : 'Black') : side === (this.game.playerColor === 'white' ? 'w' : 'b') ? 'you' : this.reviewing ? 'the opponent' : 'the coach';
      el.setAttribute('aria-label', pieces.length ? `Pieces taken by ${who}: ${pieces.length}${ahead > 0 ? `, ${ahead} points ahead` : ''}` : `${who[0].toUpperCase()}${who.slice(1)} has taken nothing`);
    };
    strip(this.el['cap-bottom'], bottom);
    strip(this.el['cap-top'], bottom === 'w' ? 'b' : 'w');
  }

  private signalKey = '';
  private signalTimer?: number;

  /**
   * Check and the end of a game, made hard to miss (everywhere a position is shown). A new check rings the king,
   * shakes the board and pops a "Check" tag for a moment; checkmate dims the board and puts the result on it
   * until the position changes. `final`: this is the live game's last position, so New game and Review are offered.
   * Each position signals once (the same position redrawn does nothing new).
   */
  private renderEndSignals(fen: string, final: boolean): void {
    const area = this.el['board-area'];
    const note = this.el['board-note'];
    const c = new Chess(fen);
    // A position alone can't show a repetition (or the fifty-move count from its history): the live game's own result can.
    const res = final ? this.game.result : resultOf(c);
    // A game won off the board (on time, by resignation) shows its card like a checkmate.
    const decided = final && res.over && !!res.winner && !c.isCheckmate();
    const mate = c.isCheckmate() || decided;
    const draw = res.over && !mate;
    const check = c.inCheck() && !mate;
    const kind = mate ? 'mate' : draw && final ? 'draw' : check ? 'check' : '';
    const key = `${fen}|${kind}|${final}`;
    area.classList.toggle('ended', kind === 'mate' || kind === 'draw');
    if (key === this.signalKey) return;
    this.signalKey = key;
    window.clearTimeout(this.signalTimer);
    area.classList.remove('checking', 'shake');
    note.replaceChildren();
    note.className = 'board-note';
    note.hidden = !kind;
    if (!kind) return;
    note.classList.add(kind);
    if (kind === 'check') {
      void area.offsetWidth; // restart the animations
      area.classList.add('checking', 'shake');
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = 'Check';
      note.append(tag);
      this.signalTimer = window.setTimeout(() => {
        note.hidden = true;
        area.classList.remove('checking', 'shake');
      }, 1800);
      return;
    }
    const card = document.createElement('div');
    card.className = 'card';
    const title = document.createElement('strong');
    const sub = document.createElement('span');
    if (mate) {
      const winner = res.over && res.winner ? res.winner : undefined;
      title.textContent = !decided ? 'Checkmate' : res.over && res.reason === 'time' ? 'Out of time' : res.over && res.reason === 'resignation' ? 'Resigned' : 'Game over';
      sub.textContent = !winner ? '' : this.reviewing || (this.sideline && !this.puzzling) ? `${winner === 'white' ? 'White' : 'Black'} wins` : this.winnerText(winner);
    } else {
      title.textContent = 'Draw';
      sub.textContent = res.over ? (res.reason === 'agreement' ? 'by agreement' : `by ${res.reason}`) : '';
    }
    card.append(title, sub);
    if (final) {
      const buttons = document.createElement('div');
      buttons.className = 'buttons';
      const again = document.createElement('button');
      again.className = 'primary';
      again.textContent = 'New game';
      again.addEventListener('click', () => this.openNewGameSheet());
      const review = document.createElement('button');
      review.textContent = 'Review';
      review.addEventListener('click', () => {
        const rec = this.record;
        if (rec) void this.openReview(this.store.get(rec.id) ?? rec);
      });
      buttons.append(again, review);
      card.append(buttons);
    }
    note.append(card);
  }

  /** The end card's line for the live game's winner. */
  private winnerText(winner: Color): string {
    if (winner === this.game.playerColor) return 'You win';
    return this.friend ? `${this.friend.fg.view.opponent.name || 'Your friend'} wins` : 'The coach wins';
  }

  /** A button that opens a small menu under it; any tap outside, Esc or choosing an item closes it. */
  private wireMenu(buttonId: string, menuId: string, alsoOpenedBy?: HTMLElement): void {
    const button = this.el[buttonId];
    const menu = this.el[menuId];
    const close = () => {
      menu.hidden = true;
      button.setAttribute('aria-expanded', 'false');
    };
    const toggle = (e: Event) => {
      e.stopPropagation();
      const open = menu.hidden;
      for (const m of this.root.querySelectorAll<HTMLElement>('.menu')) m.hidden = true;
      menu.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
    };
    button.addEventListener('click', toggle);
    alsoOpenedBy?.addEventListener('click', toggle);
    menu.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) close();
    });
    document.addEventListener('click', (e) => {
      if (!menu.hidden && !menu.contains(e.target as Node)) close();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !menu.hidden) close();
    });
  }

  private shapesAt(ply: number): DrawShape[] {
    if (this.reviewing) return []; // Review draws no arrows: a line is played through in a sideline (Show line)
    return this.log
      .at(ply)
      .flatMap((e) => remarkShapes(e.remark));
  }

  /** Buttons, the "Viewing…" bar and the highlighted move. */
  private renderNav(san: string | undefined): void {
    const nav = this.nav;
    (this.el['nav-start'] as HTMLButtonElement).disabled = !nav.canBack;
    (this.el['nav-back'] as HTMLButtonElement).disabled = !nav.canBack;
    (this.el['nav-forward'] as HTMLButtonElement).disabled = !nav.canForward;
    (this.el['nav-live'] as HTMLButtonElement).disabled = !nav.canForward;
    const q = this.reviewing ? this.quiz : undefined;
    if (q) {
      // In a quiz the arrows step through the shown line only.
      const shown = this.quizLineShown(q);
      for (const id of ['nav-start', 'nav-back']) (this.el[id] as HTMLButtonElement).disabled = !shown || q.at <= 1;
      for (const id of ['nav-forward', 'nav-live']) (this.el[id] as HTMLButtonElement).disabled = !shown || q.at >= q.line.length;
    }
    this.el.viewbar.hidden = !nav.viewing || !!this.reviewing; // the review bar takes its place
    // In Review only ‹ › step; the chart and the move list jump (decision 90).
    this.el['nav-start'].hidden = this.el['nav-live'].hidden = !!this.reviewing;
    this.el['board-area'].classList.toggle('viewing', nav.viewing);
    this.el.viewtext.textContent = nav.viewing
      ? `Viewing ${plyLabel(this.game.startFen, nav.ply, san)}${nav.hasNewMove ? ' · new move played' : ''}`
      : '';
    this.el.moves.querySelector('.cur')?.classList.remove('cur');
    const cur = this.el.moves.querySelector<HTMLElement>(`[data-ply="${nav.ply}"]`);
    cur?.classList.add('cur');
    if (cur && nav.viewing) this.el.moves.scrollLeft = cur.offsetLeft - this.el.moves.clientWidth / 2;
  }

  /** Runs a navigation change, then redraws. */
  private navigate(change: () => void): void {
    if (this.quiz) return; // the quiz moves the board itself (`quizGo`)
    change();
    this.sync();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.target instanceof Element && e.target.closest('select, input, textarea')) return;
    if (this.sideline) {
      if (e.key === 'Escape') {
        if (this.lesson?.course) void this.exitLesson();
        else this.exitSideline();
      }
      const steps: Record<string, 'start' | 'back' | 'forward' | 'end'> = { ArrowLeft: 'back', ArrowRight: 'forward', Home: 'start', End: 'end' };
      if (steps[e.key]) {
        e.preventDefault();
        this.sideStep(steps[e.key]);
      }
      return;
    }
    if (this.quiz) {
      const steps: Record<string, 'start' | 'back' | 'forward' | 'end'> = { ArrowLeft: 'back', ArrowRight: 'forward', Home: 'start', End: 'end' };
      if (steps[e.key]) {
        e.preventDefault();
        this.quizNav(steps[e.key]);
      }
      return;
    }
    const actions: Record<string, () => void> = {
      ArrowLeft: () => this.nav.back(),
      ArrowRight: () => this.nav.forward(),
      Home: () => this.nav.start(),
      End: () => this.nav.goLive(),
    };
    const action = actions[e.key];
    if (!action || !this.game) return;
    e.preventDefault();
    this.navigate(action);
  }

  private renderMoves(): void {
    // Games can start mid-game (from a position), possibly with Black to move.
    const [, turn, , , , full] = this.game.startFen.split(' ');
    // Each cell is a button: tapping it shows the position after that move.
    const cells = this.game.moves.map((m, i) => ({ san: m.san, ply: i + 1 }));
    if (turn === 'b') cells.unshift({ san: '…', ply: 0 });
    // In Review every move wears its label (the asked moment's move only once it is revealed).
    const mark = (ply: number) => {
      const label = this.reviewLabel(ply);
      return label ? `<i class="mv-badge" style="--c:${LABEL_INFO[label].colour}" title="${LABEL_INFO[label].name}" aria-label="${LABEL_INFO[label].name}">${LABEL_INFO[label].glyph}</i>` : '';
    };
    // A timed game: the time control on top and each move's time taken (from the clock left after it).
    const tc = this.record?.clock?.tc;
    const left = tc ? (this.friend ? friendClocks(this.friend.fg.view) : this.record?.clocks) : undefined;
    // Free moves, before the clocks start: the first against the coach, both sides' first against a friend.
    const free = this.record?.friend ? 2 : 1;
    const spentMs = (ply: number): number | undefined => {
      const now = left?.[ply - 1];
      if (now === undefined || now === null || ply <= free) return undefined; // null: a report missing (saved as JSON)
      const before = ply > 2 ? left![ply - 3] : tc!.base;
      return !Number.isFinite(before) || !Number.isFinite(now) ? undefined : Math.max(0, before - now + tc!.inc);
    };
    // A bar under each move, as long as its think against the game's longest (square root, so short thinks still
    // show); a long think (over twice the side's average and 10 s) stands out in colour.
    const times = this.game.moves.map((_, i) => spentMs(i + 1));
    const longest = Math.max(1, ...times.map((t) => t ?? 0));
    const average = (side: number): number => {
      const own = times.filter((t, i) => t !== undefined && i % 2 === side) as number[];
      return own.length ? own.reduce((x, y) => x + y, 0) / own.length : 0;
    };
    const avg = [average(0), average(1)];
    const spent = (ply: number): string => {
      const ms = times[ply - 1];
      if (ms === undefined) return '';
      const long = ms > 2 * avg[(ply - 1) % 2] && ms > 10_000;
      const w = Math.max(0.04, Math.sqrt(ms / longest));
      return `<small class="mv-time">${spentText(ms)}</small><i class="mv-bar${long ? ' long' : ''}" style="--w:${w.toFixed(3)}" aria-hidden="true"></i>`;
    };
    const cell = (c?: { san: string; ply: number }) =>
      !c ? '<span></span>' : c.ply === 0 ? `<span>${c.san}</span>` : `<button data-ply="${c.ply}" class="mv">${c.san}${mark(c.ply)}${spent(c.ply)}</button>`;
    const first = Number(full) || 1;
    const rows: string[] = tc ? [`<li class="moves-tc"><span>${clockLabel(tc.base / 60_000, tc.inc / 1000)}</span>${timeChart(times, avg)}</li>`] : [];
    for (let i = 0; i < cells.length; i += 2) {
      rows.push(`<li><span class="num">${first + i / 2}.</span>${cell(cells[i])}${cell(cells[i + 1])}</li>`);
    }
    this.el.moves.innerHTML = rows.join('');
    if (!this.nav.viewing) {
      this.el.moves.scrollTop = this.el.moves.scrollHeight;
      this.el.moves.scrollLeft = this.el.moves.scrollWidth; // phones show the moves as a strip
    }
  }

  /** A move's label in Review, unless it is the move the coach is asking about (that would give the answer away). */
  private reviewLabel(ply: number): MoveLabel | undefined {
    const r = this.reviewing;
    if (!r || r.analysing || ply < 1) return undefined;
    if (this.asking() && r.moments[r.index]?.ply === ply) return undefined;
    return this.record?.labels?.[ply - 1];
  }

  /** The bubble: the coach's remarks for the position, newest at the bottom. */
  private renderBubble(): void {
    const nav = this.nav;
    const bubble = this.el.bubble;
    const sideline = this.sideline;
    if (sideline) {
      // In a sideline the bubble shows only what the coach said about the move on the board (and its lane
      // and who is better after it); earlier moves are one tap back (‹).
      const node = sideline.cursor;
      const lines = node.notes.length ? node.notes : node === sideline.root ? [] : ['Thinking…'];
      const entries = lines.map((text, i) => {
        const p = document.createElement('p');
        p.className = 'entry';
        setPhrased(p, text, i === 0 && node.notes.length ? node.phrase : undefined, !!this.settings.plain);
        return p;
      });
      if (node.rating) {
        const v = verdictOf(node.rating.evalCp);
        const p = document.createElement('p');
        p.className = `entry verdict ${v.side}`;
        p.innerHTML = `${laneBadgeSvg(node.rating.lane, 18)}<span></span>`;
        p.title = LANE_NAME[node.rating.lane];
        p.setAttribute('aria-label', `${LANE_NAME[node.rating.lane]}. ${v.text}${node.rating.common ? '. Common at your level' : ''}`);
        p.lastElementChild!.textContent = `${v.text}${node.rating.common ? ' · common at your level' : ''}`;
        entries.unshift(p); // first, so it stays visible when the note is long
      }
      if (node.reason) {
        const p = document.createElement('p');
        p.className = 'entry reason';
        setRich(p, node.reason.text);
        entries.push(p);
      }
      if (node.course?.wrong || node.course?.missed) {
        // In a course: say plainly, first, that this is not the course's move (also at the question it was taken back to).
        const p = document.createElement('p');
        p.className = 'entry verdict them';
        p.textContent = node.course.missed ? `✗ ${node.course.missed} is not the course move` : '✗ Not the course move';
        entries.unshift(p);
      }
      bubble.replaceChildren(...entries);
      this.el.mood.textContent = '';
      this.setMood(node.course?.wrong || node.course?.missed ? 'concerned' : node.course?.end ? 'pleased' : 'neutral');
      bubble.scrollTop = 0;
      return;
    }
    if (this.reviewing && this.quiz) {
      const p = document.createElement('p');
      p.className = 'entry';
      setRich(p, this.quiz.text);
      bubble.replaceChildren(p);
      this.el.mood.textContent = '';
      const st = this.quiz.state;
      this.setMood(st === 'solved' ? 'pleased' : st === 'shown' ? 'concerned' : 'thinking');
      return;
    }
    const say = this.reviewing?.say;
    if (say && say.ply === nav.ply) {
      const p = document.createElement('p');
      p.className = 'entry';
      setPhrased(p, say.text, say.phrase, !!this.settings.plain);
      bubble.replaceChildren(p);
      this.el.mood.textContent = '';
      this.setMood('thinking');
      return;
    }
    // In Review every move, the last one too, shows only what was said at it.
    const oneMove = nav.viewing || !!this.reviewing;
    const entries = oneMove ? this.log.at(nav.ply) : this.log.recent(nav.live);
    bubble.replaceChildren();
    if (!entries.length) {
      const p = document.createElement('p');
      p.className = 'entry none';
      p.textContent = oneMove && nav.ply > 0 ? 'I didn’t say anything at this move.' : '';
      bubble.append(p);
    }
    entries.forEach((e, i) => {
      const p = document.createElement('p');
      p.className = !nav.viewing && i < entries.length - 1 ? 'entry old' : 'entry';
      setRemark(p, e.remark, !!this.settings.plain);
      bubble.append(p);
    });
    const newest = entries.at(-1)?.remark;
    this.el.mood.textContent = !newest || newest.mood === 'neutral' ? '' : newest.mood;
    this.setMood(newest?.mood ?? 'neutral');
    // Live: the newest remark starts at the top edge, so a long one is read from its first line.
    const last = bubble.lastElementChild as HTMLElement | null;
    bubble.scrollTop = 0;
    if (!nav.viewing && last) bubble.scrollTop = Math.max(0, last.getBoundingClientRect().top - bubble.getBoundingClientRect().top);
  }

  private face?: Mood;
  private coachToken = 0;
  /** The coach of what is on the board (game, review, puzzle or lesson); a picker on another screen only previews. */
  private boardCoach?: Level;

  /**
   * The whole app takes the look of the coach on screen: the one picked on Puzzles, Openings or Settings while
   * that screen is open (or in the New game sheet), else the board's coach.
   */
  private screenCoach(): void {
    const open = (id: string) => (this.el[id] as HTMLDialogElement).open;
    const mine = this.settings.level;
    const picked = open('newgame')
      ? Number((this.el['ng-level'] as HTMLSelectElement).value)
      : open('puzzles-screen') || open('train-screen') || open('endgames-screen')
        ? this.puzzlePick || mine
        : open('openings-screen')
          ? this.openingPick || mine
          : open('settings-screen')
            ? mine
            : undefined;
    if (picked) void this.showCoach(levelInfo(picked), true);
    else if (this.boardCoach) void this.showCoach(this.boardCoach);
  }

  /** Shows the coach of a tier: its name, and its theme pack (board, pieces, accent, portraits). */
  private async showCoach(level: Level, preview = false): Promise<void> {
    if (!preview) this.boardCoach = level;
    const token = ++this.coachToken;
    for (const el of this.root.querySelectorAll<HTMLElement>('.js-coach-name')) setCoachName(el, level);
    this.el.portrait.title = level.coach.name;
    if (this.loaded.id === level.theme) {
      if (this.face === undefined) this.setMood((this.el.portrait.dataset.mood as Mood | undefined) ?? 'neutral');
      return;
    }
    let t: LoadedTheme;
    try {
      t = await fetchTheme(level.theme);
    } catch (err) {
      console.warn('Theme not loaded', err);
      return; // the previous coach's look stays
    }
    if (token !== this.coachToken) return; // another coach was asked for meanwhile
    applyLoaded(t);
    this.loaded = t;
    // Fetch the other faces now, so a change of mood does not flash an empty circle.
    for (const m of MOODS) {
      const url = portraitUrl(t, m);
      if (url) new Image().src = url;
    }
    this.face = undefined;
    this.setMood((this.el.portrait.dataset.mood as Mood | undefined) ?? 'neutral');
    if (this.game) this.sync(); // the captured pieces' images come from the pack
  }

  /** The coach's face follows the mood; a mistake or blunder makes it start (the signal to look at the board). */
  private setMood(mood: Mood, alert?: 'mistake' | 'blunder' | 'opportunity'): void {
    const p = this.el.portrait;
    p.dataset.mood = mood;
    if (this.reacting) return; // the reaction's faces show; this mood comes back after it
    this.showFace(mood);
    p.classList.remove('alert', 'alert-big', 'alert-good');
    if (alert) {
      void p.offsetWidth; // restart the animation
      p.classList.add(alert === 'blunder' ? 'alert-big' : alert === 'opportunity' ? 'alert-good' : 'alert');
    }
  }

  /** Puts a mood's face in the portrait (the theme pack's image, or the drawn face). */
  private showFace(mood: Mood): void {
    const p = this.el.portrait;
    if (this.face !== mood) {
      const url = portraitUrl(this.loaded, mood);
      if (url) {
        const img = document.createElement('img');
        img.src = url;
        img.alt = '';
        p.replaceChildren(img);
      } else p.innerHTML = faceSvg(mood);
      this.face = mood;
    }
  }

  /** The coach reacts to a label in Review, in character: faces in turn, a motion, maybe a prop; then the mood comes back. */
  private reactToLabel(r: Reaction): void {
    this.stopReaction();
    const p = this.el.portrait;
    const START = 250; // with the badge's entrance on the board
    const timers: number[] = [];
    this.reacting = timers;
    timers.push(window.setTimeout(() => {
      p.classList.remove('alert', 'alert-big', 'alert-good');
      p.classList.add(`react-${r.motion}`);
      if (r.prop) {
        this.el['react-props'].className = `react-props props-${r.prop}`;
        this.el['react-props'].innerHTML = propHtml(r.prop);
      }
    }, START));
    for (const [mood, at] of r.faces) timers.push(window.setTimeout(() => this.showFace(mood), START + at));
    timers.push(window.setTimeout(() => this.stopReaction(), START + r.ms));
  }

  private stopReaction(): void {
    if (!this.reacting) return;
    for (const t of this.reacting) clearTimeout(t);
    this.reacting = undefined;
    const p = this.el.portrait;
    for (const c of [...p.classList]) if (c.startsWith('react-')) p.classList.remove(c);
    this.el['react-props'].className = 'react-props';
    this.el['react-props'].replaceChildren();
    this.showFace((p.dataset.mood as Mood | undefined) ?? 'neutral');
  }

  // --- The coach reacts on the board (task 1.12a) ----------------------------
  // After a flagged move the board itself reacts: a ring on the piece in danger, a badge on the moved piece,
  // and the coach's line plays out once as a ghost line, then the real position comes back.

  /** The refutation shown for the move being decided on, and whether it is playing now. */
  private demo?: { fenAfter: string; ucis: string[]; remark: Remark; running: boolean };
  private demoToken = 0;

  private async playDemo(): Promise<void> {
    const d = this.demo;
    if (!d) return;
    const token = ++this.demoToken;
    const area = this.el['board-area'];
    d.running = true;
    await sleep(700); // the player's own move settles, with its badge and ring
    if (token !== this.demoToken) return;
    this.board.setAutoShapes([]);
    area.classList.add('ghosting');
    const chess = new Chess(d.fenAfter);
    for (const uci of d.ucis) {
      chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      this.board.set({
        fen: chess.fen(),
        turnColor: chess.turn() === 'w' ? 'white' : 'black',
        check: chess.inCheck() ? (chess.turn() === 'w' ? 'white' : 'black') : false,
        lastMove: [uci.slice(0, 2) as Key, uci.slice(2, 4) as Key],
      });
      await sleep(DEMO_STEP_MS);
      if (token !== this.demoToken) return;
    }
    await sleep(900); // stay where the damage is
    if (token !== this.demoToken) return;
    this.endDemo();
  }

  /** Back to the real position, with the ring, badge and arrow. */
  private endDemo(): void {
    this.demoToken++;
    if (this.demo) this.demo.running = false;
    this.el['board-area'].classList.remove('ghosting');
    this.sync();
    if (this.demo) this.board.setAutoShapes(remarkShapes(this.demo.remark));
  }

  /** The choice is made (or the game moved on): no demo, no tint. */
  private stopDemo(): void {
    this.demoToken++;
    this.demo = undefined;
    this.el['board-area'].classList.remove('ghosting', 'blunder');
  }

  /** The coach's reaction to the player's move: face, board marks, and the ghost line for a mistake. */
  private react(r: Remark, fenBefore: string, moment?: SavedMoment): void {
    if (!r.severity) return;
    if (r.severity === 'mistake' || r.severity === 'blunder' || r.severity === 'slip') {
      this.setMood(r.mood, r.severity === 'blunder' ? 'blunder' : 'mistake');
    }
    if (r.severity === 'blunder') this.el['board-area'].classList.add('blunder');
    if (moment?.answer?.length && this.mode.revealsPlans) {
      const chess = new Chess(fenBefore);
      chess.move({ from: moment.played.slice(0, 2), to: moment.played.slice(2, 4), promotion: moment.played[4] });
      this.demo = { fenAfter: chess.fen(), ucis: moment.answer, remark: r, running: false };
      void this.playDemo();
    }
  }

  /** The coach speaks: new text in the bubble, with arrows or circles on the board. */
  private say(r: Remark): void {
    // The coach's phrase (voices.ts): its budget counts every bubble. Sparring games keep to the rare ones.
    const sparring = !this.puzzling && !this.lesson && this.mode.id === 'sparring';
    const phrase = this.voice.next(this.boardCoach?.coach.id ?? '', r.cue, { plain: this.settings.plain, sparring });
    r = { ...r, phrase };
    this.sound.cue(r.cue, this.boardCoach?.coach.id ?? '');
    // Kept with its ply: it stays readable after the coach moves, and shows
    // again when that position is viewed.
    this.log.add(this.game.moves.length, r);
    if (r.moment && this.record) {
      this.record.moments.push({ ...r.moment, ply: this.game.moves.length, text: r.text });
    }
    this.el['bubble-box'].classList.remove('stale');
    // While looking at the past, the new remark waits in the log (arrows too).
    if (!this.nav.viewing && !this.sideline) {
      this.board.setAutoShapes(remarkShapes(r));
    }
    this.renderBubble();
    this.save();
  }

  /** A move just played on the game board, live (not a replay): its sound. */
  private played<M extends { san: string }>(m: M): M {
    this.sound.board(m.san);
    return m;
  }

  /** Routine game information, outside the coach's bubble. */
  private status(text: string): void {
    this.el.status.textContent = text;
  }

  /** True if the game moved on (new game, or more moves) since `ply`. */
  private stale(id: number, ply: number): boolean {
    return id !== this.gameId || this.game.moves.length !== ply;
  }

  /** `coachMove`: the coach's move just played, so it can think aloud about it. */
  private async startPlayerTurn(
    id: number,
    statusText = 'Your move.',
    coachMove?: { fenBefore: string; uci: string; lastMove?: { san: string; to: Square } },
  ): Promise<void> {
    this.status(statusText);
    const ply = this.game.moves.length;
    const coach = await this.coach;
    const narration = coachMove
      ? await coach.onCoachMove(coachMove.fenBefore, coachMove.uci, ply, coachMove.lastMove)
      : undefined;
    const remark = joinRemarks(narration, await coach.onPlayerTurn(this.game.fen, ply));
    if (!this.stale(id, ply) && remark) {
      this.say(remark);
      if (remark.offerSideline && this.mode.prompts) this.signalOpportunity();
      if (remark.offerSideline && this.mode.prompts && this.mode.sidelines) this.offerSideline();
    }
  }

  /**
   * A tactic is available: it does not stop the player like a mistake does, but it must not be missed. The coach
   * perks up with a green pop, the board's edge pulses twice, and the bubble keeps a green edge until the next move
   * (that edge is also the signal for people who turn motion off).
   */
  private signalOpportunity(): void {
    this.setMood('pleased', 'opportunity');
    const area = this.el['board-area'];
    area.classList.remove('opportunity');
    void area.offsetWidth; // restart the animation
    area.classList.add('opportunity');
    this.el['bubble-box'].classList.add('opportunity');
  }

  private clearOpportunity(): void {
    this.el['board-area'].classList.remove('opportunity');
    this.el['bubble-box'].classList.remove('opportunity');
  }

  private async onPlayerMove(from: Square, to: Square): Promise<void> {
    if (this.sideline) return this.onSidelineMove(from, to);
    if (this.quiz) return this.onQuizMove(from, to);
    if (this.reviewing) return this.sidelineFromReview(from, to);
    if (this.puzzling) return this.onPuzzleMove(from, to);
    if (this.lesson) return this.onLessonMove(from, to);
    if (this.endgame) return this.onEndgameMove(from, to);
    if (this.friend) return this.onFriendMove(from, to);
    this.clearOpportunity();
    const id = this.gameId;
    let promotion = '';
    if (this.game.isPromotion(from, to)) {
      promotion = await this.askPromotion(this.game.playerColor);
      if (id !== this.gameId) return;
    }
    this.el.choices.hidden = true;
    this.stopDemo();
    const fenBefore = this.game.fen;
    const move = this.played(this.game.play(from + to + promotion));
    this.pressClock();
    const ply = this.game.moves.length;
    const courseNote = this.courseGameMove(move.uci);
    this.board.setAutoShapes([]);
    this.el['bubble-box'].classList.add('stale');
    this.sync();
    if (this.checkGameOver()) return;

    this.thinking = true;
    this.waitingReply = true; // a premove may be queued from now on
    this.sync();
    this.status('Thinking…');

    // The coach judges the move while the opponent already picks a reply.
    const coach = await this.coach;
    const reply = this.opponent.then((o) => o.chooseMove(this.game));
    const remark = await coach.onPlayerMove(fenBefore, move.uci, ply);
    if (this.stale(id, ply)) return;

    if (remark) {
      this.say(remark);
      let choice: 'takeback' | 'play-on' | 'show' = 'play-on';
      const moment = remark.moment ? this.record?.moments.at(-1) : undefined;
      this.react(remark, fenBefore, moment);
      // The coach stops the game (a takeback offer, a ghost line on the board): no move is queued past that.
      if ((remark.offerTakeback && this.mode.takebacks) || this.demo) {
        this.waitingReply = false;
        this.board.cancelPremove();
        this.board.set({ movable: { color: undefined, dests: new Map() } }); // not sync(): a ghost line may be playing
      }
      if (remark.offerTakeback && this.mode.takebacks) {
        choice = await this.askTakeback();
        // "Show me": the coach plays its answer in a sideline; afterwards the choice is offered again.
        while (choice === 'show') {
          if (moment) moment.showedMe = true;
          // From the position before the move, with its universes: what happens now, and what the engine wanted.
          if (moment) {
            await this.openSideline(moment.fen, 'This is the position before your move. The gray line is what happened; the arrows are the moves worth a look. Play any move to try it. Nothing here changes your game; tap Back to game when you are ready.', this.game.moves.length - 1, momentUniverses(moment));
          } else {
            await this.openSideline(this.game.fen, 'Here are the moves I could play. Tap one to see it. Nothing here changes your game; tap Back to game when you are ready.');
          }
          if (this.stale(id, ply)) return;
          choice = await this.askTakeback();
        }
        if (moment) moment.outcome = choice === 'takeback' ? 'taken-back' : 'played-on';
      } else if (!this.demo?.running) {
        this.stopDemo();
      }
      if (choice === 'takeback') {
        if (this.stale(id, ply)) return;
        this.noteTakeback(ply, move.san);
        this.game.takeback();
        this.log.truncate(this.game.moves.length);
        this.pruneSidelines();
        this.thinking = false;
        this.board.setAutoShapes([]);
        this.sync();
        this.status('Your move. Try another one.');
        void coach.prepare(this.game.fen);
        return;
      }
      if (this.stale(id, ply)) return;
    }
    if (courseNote) this.say({ kind: 'line', text: courseNote, mood: 'neutral' });
    await this.opponentMove(id, reply);
  }

  // --- A game from a course (6.5; the user's calls: a random learned line, drill results count, Lesson by default) ---

  /** Opens the new-game sheet for a game of this course: the course's coach and side fixed, the mode to pick. */
  private async askCourseGame(courseId: string, tier: number): Promise<void> {
    let tree: CourseTree;
    try {
      tree = await loadCourse(courseId);
    } catch {
      this.el['openings-note'].textContent = 'This course could not be loaded. Check your connection and try again.';
      return;
    }
    this.sheetFor({ tree, tier });
    (this.el['ng-level'] as HTMLSelectElement).value = String(tier);
    (this.el['ng-color'] as HTMLSelectElement).value = tree.side === 'w' ? 'white' : 'black';
    (this.el['ng-mode'] as HTMLSelectElement).value = 'lesson';
    this.sheetClock();
    (this.el.newgame as HTMLDialogElement).showModal();
  }

  /** The sheet as New game, or for a course game (title, and the coach and side fixed). */
  private sheetFor(course?: { tree: CourseTree; tier: number }): void {
    this.pendingCourse = course;
    this.el.newgame.querySelector('h2')!.textContent = course ? `Play the ${courseTitle(course.tree.id)}` : 'New game';
    (this.el['ng-level'] as HTMLSelectElement).disabled = !!course;
    (this.el['ng-color'] as HTMLSelectElement).disabled = !!course;
    this.el['ng-setup'].hidden = !!course;
  }

  /** The course node the game is at (undefined once it left the course or the course has no more moves there). */
  private courseGameNode(moves = this.game.moves): CourseNode | undefined {
    const cg = this.courseGame;
    return cg && nodeByUcis(cg.tree, moves.map((m) => m.uci), cg.tier);
  }

  /** The coach's reply from the course, while the game is in it; undefined hands over to Maia. */
  private courseReply(): string | undefined {
    const cg = this.courseGame;
    const node = this.courseGameNode();
    if (!cg || !node) return undefined;
    const r = gameReply(cg.tree, node, cg.tier, (k) => this.openingProgress.isLearned(cg.tree.id, k));
    if (!r && !cg.endSaid) {
      cg.endSaid = true;
      if (this.mode.prompts) this.say({ kind: 'phase', text: `That's as far as the ${cg.tree.opening} course goes. From here it's a normal game.`, mood: 'neutral' });
    }
    return r?.uci;
  }

  /**
   * The player's move in a course game: a learned course move asked here is a drill result (hit or miss), and
   * leaving the course is said once (Lesson only). Returns the words to say, if any.
   */
  private courseGameMove(uci: string): string | undefined {
    const cg = this.courseGame;
    if (!cg) return undefined;
    const node = this.courseGameNode(this.game.moves.slice(0, -1));
    if (!node || toMove(cg.tree, node, cg.tier) !== 'player') return undefined;
    const mine = childrenAt(cg.tree, node, cg.tier)[0];
    const key = pathKey(cg.tree, mine);
    const learned = this.openingProgress.learned(cg.tree.id)[key];
    if (learned && !mine.defining) {
      const id = openingCardId(cg.tree.id, key);
      this.deck.add(id, learned.at);
      this.deck.record(id, uci === mine.uci);
    }
    if (uci === mine.uci || cg.offSaid) return undefined;
    cg.offSaid = true;
    if (!this.mode.prompts) return undefined;
    return `That leaves the ${cg.tree.opening} course: it plays ${nodeLabel(cg.tree, mine)} here.${learned ? ' It comes back sooner in your drill.' : ''} Fine, we play on from here.`;
  }

  /**
   * Where the coach's move `uci` stands in opening theory: 'in' while the game keeps reaching named positions
   * (one within the last 3 plies, by move 15), 'first-out' on its first move past that.
   */
  private coachBook(uci: string): 'in' | 'first-out' | undefined {
    const book = this.bookNow;
    if (!book) return undefined;
    const moves = [...this.game.moves.map((m) => m.uci), uci];
    const named = book.openingOf(this.game.startFen, moves)?.ply;
    if (named === undefined) return undefined;
    const after = moves.length;
    if (after - named <= 3 && after <= 30) return 'in';
    return after - 2 - named <= 3 ? 'first-out' : undefined;
  }

  private async opponentMove(id: number, reply?: Promise<string>): Promise<void> {
    this.thinking = true;
    this.sync();
    this.status('Thinking…');

    this.waitingReply = true;
    this.sync();
    const opponent = await this.opponent;
    const fromCourse = this.courseReply();
    // With a clock: how likely Maia thought the player's move was (a surprise takes a fresh look).
    // Asked after the move is chosen: one Maia question at a time.
    const timed = !!this.clock?.running;
    const prevMove = this.game.lastMove;
    const playerP = () =>
      timed && prevMove
        ? opponent
            .moveProbability(this.game.positionAt(this.game.moves.length - 1).fen, prevMove.uci, this.game.moves.slice(0, -1).map((m) => m.uci), this.game.startFen)
            .catch(() => undefined)
        : undefined;
    const [uci] = await Promise.all([fromCourse ?? reply ?? opponent.chooseMove(this.game), sleep(MIN_THINK_MS)]);
    if (id !== this.gameId) return; // a new game started meanwhile
    // With a clock, the coach takes a person's time over its move (it already took MIN_THINK_MS).
    const c = this.clock;
    if (c && c.running) {
      const side = this.game.turn;
      const prev = this.game.lastMove;
      const here = new Chess(this.game.fen);
      const think = coachThinkMs({
        left: c.timeLeft(side, Date.now()),
        inc: c.tc.inc,
        ply: this.game.moves.length,
        legalMoves: here.moves().length,
        recapture: !!prev && prev.san.includes('x') && uci.slice(2, 4) === prev.to,
        inCheck: here.inCheck(),
        book: fromCourse ? 'in' : this.coachBook(uci),
        topP: opponent.topProbability(this.game.fen),
        playerP: await playerP(),
        random: Math.random,
      });
      await this.visibleSleep(think - MIN_THINK_MS, id);
      if (id !== this.gameId) return;
    }

    const fenBefore = this.game.fen;
    const prev = this.game.lastMove;
    const lastMove = prev && prev.color === this.game.playerColor ? { san: prev.san, to: prev.to } : undefined;
    const move = this.played(this.game.play(uci));
    this.pressClock();
    this.thinking = false;
    const premoved = !!this.board.state.premovable.current;
    this.board.setAutoShapes([]);
    this.el['bubble-box'].classList.add('stale');
    this.sync();
    this.waitingReply = false;
    if (this.checkGameOver()) return;
    // A queued move plays at once (chessground checks it is legal now); the coach's thoughts on its own move
    // and the new position are skipped, as the player has already moved.
    if (premoved && this.board.playPremove()) return;
    this.board.cancelPremove();
    await this.startPlayerTurn(id, `I played ${move.san}.${this.game.inCheck ? ' Check!' : ''} Your move.`, {
      fenBefore,
      uci,
      lastMove,
    });
  }

  private checkGameOver(): boolean {
    const r = this.game.result;
    if (!r.over) return false;
    this.clock?.stop(Date.now());
    if (r.reason.startsWith('time')) {
      const mine = this.clock?.timeLeft(this.game.playerColor, Date.now()) === 0;
      if (r.winner === this.game.playerColor) this.say({ kind: 'praise', text: 'My clock ran out, so you win on time!', mood: 'pleased', cue: 'win' });
      else if (r.winner) this.say({ kind: 'phase', text: 'Your time ran out, so I win this one. Keep an eye on the clock, and think while I think.', mood: 'concerned', cue: 'loss' });
      else this.say({ kind: 'phase', text: mine ? "Your time ran out, but I can't checkmate with what I have left, so it's a draw." : "My time ran out, but you can't checkmate with what you have left, so it's a draw.", mood: 'neutral', cue: 'draw' });
    } else if (r.winner === this.game.playerColor) this.say({ kind: 'praise', text: 'Well played! Checkmate, you win.', mood: 'pleased', cue: 'win' });
    else if (r.winner) {
      const next = this.mode.takebacks ? 'Take back to see what happened, or start a new game.' : 'Start a new game when you’re ready.';
      this.say({ kind: 'phase', text: `Checkmate, I win this one. ${next}`, mood: 'concerned', cue: 'loss' });
    }
    else this.say({ kind: 'phase', text: `It's a draw by ${r.reason}.`, mood: 'neutral', cue: 'draw' });
    // What the game's moments and takebacks add up to (task 1.12b).
    const summary = this.record ? gameSummary(this.record) : '';
    if (summary) this.say({ kind: 'phase', text: `This game: ${summary}`, mood: 'neutral' });
    this.status('Game over.');
    this.thinking = false;
    this.sync();
    return true;
  }

  /** After a takeback: sidelines from positions that no longer exist are dropped. */
  private pruneSidelines(): void {
    if (this.record) this.record.sidelines = this.record.sidelines.filter((x) => x.ply <= this.game.moves.length);
  }

  /**
   * Records a takeback with the game (task 1.12b): the move, and the moment the coach had flagged on it,
   * whose outcome becomes "taken back" (also when the player first played on and changed their mind).
   */
  private noteTakeback(ply: number, san: string): void {
    const r = this.record;
    if (!r) return;
    const moment = r.moments.findLast((m) => m.ply === ply && (m.kind === 'mistake' || m.kind === 'missed-tactic'));
    if (moment) moment.outcome = 'taken-back';
    (r.takebacks ??= []).push({ ply, san, flagged: !!moment, concept: moment?.concept });
  }

  private async takeback(): Promise<void> {
    if (this.sideline || this.thinking || this.nav.viewing || !this.mode.takebacks) return;
    const taken = this.game.moves;
    const idx = taken.findLastIndex((m) => m.color === this.game.playerColor);
    if (idx >= 0) this.noteTakeback(idx + 1, taken[idx].san);
    if (!this.game.takeback()) return;
    this.log.truncate(this.game.moves.length);
    this.pruneSidelines();
    this.board.setAutoShapes([]);
    this.sync();
    this.say({ kind: 'phase', text: 'Sure, take it back. Try another move.', mood: 'neutral' });
    this.status('Your move.');
    const coach = await this.coach;
    void coach.prepare(this.game.fen);
  }

  private async hint(): Promise<void> {
    if (this.nav.viewing || this.sideline) return;
    if (this.puzzling) return this.puzzleHint();
    if (this.lesson) return this.lessonHint();
    if (this.endgame) return this.endgameHint();
    const id = this.gameId;
    const ply = this.game.moves.length;
    const coach = await this.coach;
    const remark = await coach.hint();
    if (this.record) this.record.hintsUsed++;
    if (!this.stale(id, ply)) this.say(remark);
  }

  // --- Review: a saved game, moment by moment -------------------------------
  // The saved game is laid out on the same board with the same move list,
  // navigation and "Try a sideline" as a live game, but nothing can be played
  // in it. Each moment shows the move and what was saved then (the coach's words
  // and arrows); the quiz (decision 78) asks for the better move. Sidelines tried here
  // are kept with the game (PGN variations at that move).

  private async openReview(saved: SavedGame): Promise<void> {
    let game: Game;
    try {
      game = new Game(saved.playerColor, saved.startFen);
      for (const uci of saved.moves) game.play(uci);
    } catch {
      this.status('That game could not be opened.');
      return;
    }
    this.save(); // the game in progress stays as it is, to come back to
    this.leaveFriend();
    this.parkPuzzle();
    this.endLesson();
    this.endEndgame();
    ++this.gameId; // drops whatever the live game was waiting for
    this.waitingReply = false;
    this.puzzling = undefined;
    this.thinking = false;
    this.sideline = undefined;
    this.sidelineToken++;
    this.sidelineBusy = false;
    this.onSidelineClosed?.();
    this.onSidelineClosed = undefined;
    const moments = sortedMoments(saved);
    const im = saved.imported;
    const opponent = im ? (saved.playerColor === 'white' ? im.black : im.white) : saved.friend?.name;
    this.game = game;
    this.mode = REVIEW;
    this.record = saved;
    this.reviewing = { moments, index: -1, opponent, curve: saved.curve, say: { ply: 0, text: this.reviewIntroOf(saved, moments.length), offerAnswer: false, phrase: this.reviewOpener(saved) } };
    const level = levelInfo(saved.level);
    // A game played against a coach is reviewed by that coach; an imported game by the current tier's coach.
    void this.showCoach(saved.imported ? levelInfo(this.settings.level) : level);
    // The coach's face is the game's (above); what it checks in Review and its sidelines is always full depth.
    this.coach = Promise.all([this.analyst, this.book]).then(([a, book]) => new Coach(a, reviewCoachLevel(level), saved.playerColor === 'white' ? 'w' : 'b', REVIEW, book));
    this.nav.reset(game.moves.length);
    this.nav.start();
    this.log.clear();
    for (const e of saved.remarks) this.log.add(e.ply, e.remark);
    this.viewShapes = false;
    this.board.set({ orientation: saved.playerColor, lastMove: undefined });
    this.board.setAutoShapes([]);
    this.el.choices.hidden = true;
    this.stopDemo();
    this.status('Reviewing a saved game.');
    this.sync();
    // Review looks at the whole game once, both sides, every pattern (task 1.7e); older records get it now.
    if (!saved.curve || saved.reviewVersion !== REVIEW_VERSION) {
      const pending = this.friendAnalysis;
      if (pending?.id === saved.id) void this.waitForFriendAnalysis(pending);
      else void this.analyseForReview(saved);
    }
  }

  /** Review of a friend game whose end-of-game analysis is still running: show its progress, then the result. */
  private async waitForFriendAnalysis(job: FriendAnalysis): Promise<void> {
    const r = this.reviewing;
    if (!r) return;
    r.analysing = job.progress.total ? job.progress : { done: 0, total: this.game.moves.length };
    r.say = { ply: 0, text: 'Let me look through the whole game first, both sides. This takes a few seconds.', offerAnswer: false };
    this.status('Looking at the game…');
    this.sync();
    await job.done;
    if (this.reviewing !== r) return;
    const fresh = this.store.get(job.id);
    if (fresh?.curve && fresh.reviewVersion === REVIEW_VERSION) return void this.openReview(fresh);
    r.analysing = undefined;
    if (fresh) void this.analyseForReview(fresh); // it failed: Review's own analysis
  }

  /** The coach's first words in Review: the opponent, one line per side on how they played, the moments. */
  /** The reviewing coach's greeting in front of Review's intro (the game's coach; an imported game's: the current tier's). */
  private reviewOpener(saved: SavedGame): string | undefined {
    const reviewer = saved.imported ? levelInfo(this.settings.level) : levelInfo(saved.level);
    return this.voice.next(reviewer.coach.id, 'start', { plain: this.settings.plain });
  }

  private reviewIntroOf(saved: SavedGame, total: number): string {
    const stats = needsAnalysis(saved) ? undefined : gameStats(saved.curve, saved.startFen, saved.labels);
    const them = this.opponentName(saved);
    const mine = saved.playerColor;
    const theirs = mine === 'white' ? 'black' : 'white';
    const names = studyNames(saved);
    if (names) {
      const perf = stats ? `${performanceLine(names.w, stats.white)} ${performanceLine(names.b, stats.black, false)}` : '';
      return reviewIntro(total, undefined, perf, names);
    }
    const perf = stats ? `${performanceLine('You', stats[mine])} ${performanceLine(them, stats[theirs], false)}` : '';
    return reviewIntro(total, them, perf);
  }

  /** Looks at the whole game with the engine and replaces the saved moments with what Review finds. */
  private async analyseForReview(saved: SavedGame): Promise<void> {
    const r = this.reviewing;
    if (!r || !saved.moves.length) return;
    const abort = (r.abort = new AbortController());
    r.analysing = { done: 0, total: saved.moves.length };
    r.say = { ply: 0, text: 'Let me look through the whole game first, both sides. This takes a few seconds.', offerAnswer: false };
    this.status('Looking at the game…');
    this.sync();
    try {
      const [analyst, book] = await Promise.all([this.analyst, this.book]);
      const result = await reviewGame(
        analyst,
        { startFen: saved.startFen, moves: saved.moves, playerColor: saved.playerColor, opponent: r.opponent, study: studyNames(saved) },
        {
          book,
          signal: abort.signal,
          onProgress: (done, total) => {
            if (this.reviewing !== r) return;
            r.analysing = { done, total };
            this.renderReviewBar();
          },
        },
      );
      if (!result || this.reviewing !== r) return;
      mergeAnalysis(saved, result);
      this.store.save(saved);
      r.moments = sortedMoments(saved);
      r.index = -1;
      r.curve = saved.curve;
      this.log.clear();
      for (const e of saved.remarks) this.log.add(e.ply, e.remark);
      r.say = { ply: 0, text: this.reviewIntroOf(saved, r.moments.length), offerAnswer: false, phrase: this.reviewOpener(saved) };
      this.status('Reviewing a saved game.');
    } catch (e) {
      console.error(e);
      if (this.reviewing === r) r.say = { ply: 0, text: 'I could not look through this game. You can still step through it and try sidelines.', offerAnswer: false };
    } finally {
      if (this.reviewing === r) {
        r.analysing = undefined;
        r.abort = undefined;
        this.sync();
      }
    }
  }

  /** Back to the game that was in progress (or a new one). */
  private async exitReview(): Promise<void> {
    this.reviewing?.abort?.abort();
    if (this.sideline) this.exitSideline();
    const current = this.store.current();
    await this.newGame(current && current.moves.length ? current : undefined);
  }

  /**
   * Review → a new game against the current coach from the position on the board: the reviewed game's moves up
   * to there (so the move list and opening carry over), the player keeping their side. The reviewed game is unchanged.
   */
  private async playFromReview(): Promise<void> {
    if (!this.reviewing) return;
    const g = this.game;
    const moves = g.moves.slice(0, this.nav.ply).map((m) => m.uci);
    this.reviewing.abort?.abort();
    if (this.sideline) this.exitSideline();
    await this.newGame(undefined, undefined, { startFen: g.startFen, moves, color: g.playerColor });
  }

  /** The coach has asked its question at this position and the answer is not shown yet. */
  private asking(): boolean {
    const say = this.reviewing?.say;
    return !!say?.offerAnswer && say.ply === this.nav.ply;
  }

  /**
   * The timeline's moments as pin callouts: a small dot on the curve where the move left the evaluation, and the
   * badge on a stem in a band above the graph, so the curve's height stays readable. Pins side by side sit at
   * different heights (`pinRows`); the band is as tall as the rows used. A badge opens that moment, question first.
   */
  private renderDots(r: { moments: SavedMoment[]; index: number }, busy: boolean): void {
    const box = this.el['review-dots'];
    const plot = box.parentElement!;
    const curve = this.reviewing?.curve;
    box.hidden = !r.moments.length || !curve || curve.length < 2;
    if (box.hidden || !curve) {
      plot.style.setProperty('--band', '0px');
      box.replaceChildren();
      return;
    }
    const scale = timelineScale(curve);
    const width = box.clientWidth || 300;
    const xs = r.moments.map((m) => scale.x(m.ply) / TIMELINE_W);
    const rows = pinRows(xs.map((f) => f * width), PIN_GAP, PIN_ROWS);
    const used = Math.max(0, ...rows) + 1;
    const band = used * PIN_ROW + 8;
    plot.style.setProperty('--band', `${band}px`);
    const labels = moveLabels(this.record!);
    const parts: HTMLElement[] = [];
    r.moments.forEach((m, i) => {
      const dot = momentDot(m);
      const tag = this.record?.labels?.[m.ply - 1];
      const colour = tag ? LABEL_INFO[tag].colour : undefined;
      const left = `${xs[i] * 100}%`;
      // Where the move left the evaluation, inside the graph under the band.
      const pointTop = `calc(${band}px + (100% - ${band}px) * ${(scale.y(curve[m.ply] ?? 0) / TIMELINE_H).toFixed(4)})`;
      const pinY = band - 8 - PIN_ROW / 2 - rows[i] * PIN_ROW;
      const stem = document.createElement('span');
      stem.className = `pin-stem ${dot.tone}${i === r.index ? ' current' : ''}`;
      stem.style.left = left;
      stem.style.top = `${pinY}px`;
      stem.style.height = `calc(${pointTop} - ${pinY}px)`;
      if (colour) stem.style.setProperty('--c', colour);
      const point = document.createElement('span');
      point.className = `pin-point ${dot.tone}`;
      point.style.left = left;
      point.style.top = pointTop;
      if (colour) point.style.setProperty('--c', colour);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `dot ${dot.tone}${i === r.index ? ' current' : ''}`;
      // The move's label when the analysis has one: the same mark as in the move list and on the board.
      b.textContent = tag ? LABEL_INFO[tag].glyph : dot.glyph;
      if (colour) b.style.setProperty(dot.tone === 'theirs' ? 'border-color' : 'background', colour);
      b.style.left = left;
      b.style.top = `${pinY}px`;
      b.disabled = busy;
      const label = labels[m.ply - 1];
      b.setAttribute('aria-label', `Moment ${i + 1} of ${r.moments.length}: ${kindLabel(m)}, ${label}`);
      b.title = `${label} · ${kindLabel(m)}`;
      if (i === r.index) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => this.gotoMoment(i));
      parts.push(stem, point, b);
    });
    // Badges last, so a stem never covers one.
    box.replaceChildren(...parts.filter((p) => p.tagName !== 'BUTTON'), ...parts.filter((p) => p.tagName === 'BUTTON'));
  }

  /**
   * Goes to a moment: always the move itself, with what the coach says about it (decision 78: browsing never
   * quizzes; the quiz is its own mode).
   */
  private gotoMoment(index: number): void {
    const r = this.reviewing;
    if (!r || this.sideline || this.quiz || !r.moments.length) return;
    r.index = Math.min(Math.max(index, 0), r.moments.length - 1);
    r.say = r.say?.ply === 0 ? r.say : undefined; // the intro stays at the start
    const m = r.moments[r.index];
    // The coach's phrase for the moment, picked once when it is first shown (kept with the remark, not its text).
    for (const e of this.log.at(m.ply)) {
      if (e.remark.cue && e.remark.phrase === undefined) e.remark.phrase = this.voice.next(this.boardCoach?.coach.id ?? '', e.remark.cue, { plain: this.settings.plain }) ?? '';
    }
    this.pickPly(m.ply);
  }

  /** Goes to a move picked on purpose: in Review its label's entrance and the coach's reaction play again
   *  (stepping with the arrows plays them once per review). */
  private pickPly(ply: number): void {
    if (this.quiz) return;
    if (this.reviewing) this.labelFx.replay(this.fxKey(ply));
    this.navigate(() => this.nav.goTo(ply));
  }

  private fxKey(ply: number): string {
    return `${this.record?.id}:${ply}`;
  }

  /**
   * Review and sidelines are a focus mode (decision 62): the header's New game becomes the way back, and on a
   * phone the tab bar hides so the board, the coach and the mode's controls fit one screen.
   */
  private renderFocus(): void {
    const focus = !!this.sideline || !!this.reviewing;
    document.documentElement.classList.toggle('focus', focus);
    document.documentElement.classList.toggle('reviewing', !!this.reviewing && !this.sideline);
    // A drill's way out is in the header too, where New game would be (it is not a game).
    const drill = !this.sideline ? this.lesson?.drill : undefined;
    this.el['focus-back'].hidden = !focus && !drill;
    (this.root.querySelector('#new-game') as HTMLElement).hidden = focus || !!drill;
    if (drill) this.el['focus-back'].textContent = drill.from === 'tab' ? 'Back to openings' : 'Back to course';
    else if (!this.sideline) this.el['focus-back'].textContent = 'Back to game';
  }

  private renderReviewBar(): void {
    const r = this.reviewing;
    const bar = this.el['review-bar'];
    bar.hidden = !r || !!this.sideline;
    if (!r) this.quiz = undefined;
    const q = this.quiz;
    this.el['review-moments'].hidden = true; // one main button, the chart's dots and ‹ › do its job (decision 90)
    document.documentElement.classList.toggle('quizzing', !!q);
    const box = this.el.choices;
    if (!r) return;
    if (q) return this.renderQuizBar(q);
    // The moment on the board, however the player got there (the moment control, a dot, or stepping with the arrows):
    // stepping onto one makes it the current moment, so the count and ‹ › follow.
    const found = r.moments.findIndex((x) => x.ply === this.nav.ply);
    if (found >= 0) r.index = found;
    const m = r.moments[r.index];
    const here = m?.ply === this.nav.ply ? m : undefined;
    // Words said at another move (the intro, a question left behind) don't hide this move's buttons.
    const revealed = !!here && !this.asking();
    const busy = r.analysing;
    this.el['review-text'].textContent = busy
      ? `Looking at the game… move ${busy.done} of ${busy.total}`
      : reviewBarText(r.index, r.moments.length, revealed, m);
    // The text line: the analysis in progress, which moment this is, or a game with no moments.
    this.el['review-head'].hidden = !busy && r.moments.length > 0 && !here;
    const n = r.moments.length;
    this.el['review-here-label'].textContent = r.index >= 0 ? 'Moment' : n === 1 ? 'Moment' : 'Moments';
    this.el['review-count'].textContent = r.index >= 0 ? `${r.index + 1}/${n}` : `${n}`;
    (this.el['review-prev'] as HTMLButtonElement).disabled = !!busy || r.index <= 0;
    this.renderDots(r, !!busy);
    (this.el['review-next'] as HTMLButtonElement).disabled = !!busy || r.index >= r.moments.length - 1;
    (this.el['review-play'] as HTMLButtonElement).disabled = new Chess(this.game.positionAt(this.nav.ply).fen).isGameOver();
    this.renderStrip();
    if (busy) {
      box.hidden = true;
    } else if (this.sideline) {
      // the sideline's own controls
    } else if (this.nav.ply === 0 && n) {
      // The start: walk through the moments, or be quizzed on them before seeing any answers.
      const quizN = quizMoments(r.moments).length;
      box.innerHTML = `<button data-choice="walk" class="primary">Go through the ${n === 1 ? 'moment' : `${n} moments`}</button>${quizN ? `<button data-choice="quiz" class="link">Quiz me instead</button>` : ''}`;
      box.hidden = false;
      box.onclick = (e) => {
        const choice = (e.target as HTMLElement).closest('button')?.dataset.choice;
        if (choice === 'walk') this.gotoMoment(0);
        else if (choice === 'quiz') this.startQuiz();
      };
    } else if (revealed && here) {
      // One button for the moment: the line. Your own idea is a move on the board (it opens a sideline).
      const good = here.kind === 'found-tactic' || here.kind === 'their-tactic' || !!here.label;
      const last = r.index === n - 1;
      const next = last ? `<button data-choice="done" class="primary">Done</button>` : `<button data-choice="next" class="primary">Next moment ›</button>`;
      const line = here.line?.length || here.answer?.length ? `<button data-choice="line">${good ? 'Show the line' : 'Show the better line'}</button>` : '';
      // The last moment: the walk is done; the quiz on the ones that went wrong is offered.
      const quizN = last ? quizMoments(r.moments).length : 0;
      const quiz = quizN ? `<button data-choice="quiz" class="link">Practise the ${quizN === 1 ? 'one' : quizN} that went wrong</button>` : '';
      box.innerHTML = `${next}${line}${quiz}<p class="choices-hint">Move any piece to try your own idea.</p>`;
      box.hidden = false;
      box.onclick = (e) => {
        const choice = (e.target as HTMLElement).closest('button')?.dataset.choice;
        if (choice === 'line') void this.showMomentLine(here);
        else if (choice === 'next') this.gotoMoment(r.index + 1);
        else if (choice === 'done') this.showScreen('review');
        else if (choice === 'quiz') this.startQuiz();
      };
    } else if (!this.asking() && n) {
      // Between moments (stepping, or the chart): the next one ahead, if any.
      const ahead = r.moments.findIndex((x) => x.ply > this.nav.ply);
      box.innerHTML = ahead >= 0 ? `<button data-choice="next" class="primary">${r.index < 0 ? `Go through the ${n === 1 ? 'moment' : `${n} moments`}` : 'Next moment ›'}</button>` : `<button data-choice="done" class="primary">Done</button>`;
      box.hidden = false;
      box.onclick = (e) => {
        const choice = (e.target as HTMLElement).closest('button')?.dataset.choice;
        if (choice === 'next') this.gotoMoment(ahead);
        else if (choice === 'done') this.showScreen('review');
      };
    } else {
      box.hidden = true;
    }
  }

  // --- Review's quiz (decision 78) ----------------------------------------------------------------------------

  private startQuiz(): void {
    const r = this.reviewing;
    if (!r || this.sideline) return;
    const items = quizMoments(r.moments);
    if (!items.length) return;
    this.quiz = { items, i: 0, tries: 0, found: 0, text: '', shapes: [], state: 'ask', from: this.nav.ply, line: [], at: 0, alt: false };
    this.showQuizItem();
  }

  private showQuizItem(): void {
    const q = this.quiz;
    if (!q) return;
    const m = q.items[q.i];
    q.tries = 0;
    q.state = 'ask';
    q.text = quizPrompt(this.record!, m);
    q.shapes = this.playedArrow(m);
    q.line = [];
    q.at = 0;
    q.alt = false;
    this.quizGo(m.ply - 1);
  }

  /** The move played in the game at a quiz moment, as a grey arrow (the move to improve on). */
  private playedArrow(m: { played?: string }): DrawShape[] {
    return m.played ? [{ orig: m.played.slice(0, 2) as Key, dest: m.played.slice(2, 4) as Key, brush: 'paleGrey' }] : [];
  }

  private quizGo(ply: number): void {
    this.nav.goTo(ply);
    this.sync();
  }

  private stopQuiz(): void {
    const q = this.quiz;
    if (!q) return;
    this.quiz = undefined;
    this.quizGo(q.from);
  }

  /** The player's move in the quiz: checked against the moment's move, then by the engine. */
  private async onQuizMove(from: Square, to: Square): Promise<void> {
    const q = this.quiz;
    if (!q || q.state !== 'ask') return this.sync();
    const m = q.items[q.i];
    const color = m.fen.split(' ')[1] === 'w' ? 'white' : 'black';
    const promotion = new Chess(m.fen).moves({ verbose: true }).some((x) => x.from === from && x.to === to && x.promotion) ? await this.askPromotion(color) : '';
    if (this.quiz !== q) return;
    const uci = from + to + promotion;
    if (!reviewSan(m.fen, uci)) return this.sync();
    let verdict = quizVerdict(m, uci);
    let lossCp: number | undefined;
    if (verdict === 'wrong') {
      q.state = 'checking';
      q.text = 'Checking that move…';
      this.sync();
      try {
        const analyst = await this.analyst;
        const best = await analyst.evaluate(m.fen, 1);
        const chess = new Chess(m.fen);
        chess.move({ from, to, promotion: promotion || undefined });
        const after = chess.isGameOver() ? { fen: chess.fen(), bestCp: chess.isCheckmate() ? -100000 : 0, lines: [] } : await analyst.evaluate(chess.fen(), 1);
        lossCp = moveLoss(best, uci, after).lossCp;
        verdict = quizVerdict(m, uci, lossCp);
      } catch {
        // no engine: only the moment's own move counts
      }
      if (this.quiz !== q) return;
    }
    const arrow = (u: string, brush: string): DrawShape => ({ orig: u.slice(0, 2) as Key, dest: u.slice(2, 4) as Key, brush });
    const lastTry = verdict !== 'right' && verdict !== 'also' && q.tries + 1 >= 2;
    const words = quizWords(m, uci, verdict, lossCp, lastTry);
    if (verdict === 'right' || verdict === 'also') {
      q.found++;
      q.state = 'solved';
      q.alt = verdict === 'also';
      this.playQuizLine(q, quizLine(m, uci), words);
    } else if (++q.tries < 2) {
      q.state = 'ask';
      q.text = `${words} ${quizHint(m) ?? 'Try again.'}`;
      const target = quizTarget(m)!;
      q.shapes = [...this.playedArrow(m), arrow(uci, 'red'), { orig: target.slice(0, 2) as Key, brush: 'yellow' }];
    } else {
      q.state = 'shown';
      this.playQuizLine(q, quizLine(m, quizTarget(m)!), `${words} ${quizAnswerWords(m)}`);
    }
    this.sync();
  }

  /** Plays the answer on the board (the line's first move) with what it does; the rest follows on "Show why". */
  private playQuizLine(q: NonNullable<typeof this.quiz>, line: string[], before: string): void {
    const m = q.items[q.i];
    q.line = line;
    q.at = 1;
    q.shapes = [];
    const step = quizStep(this.record!, m, line, 1);
    q.text = step.text ? `${before} ${step.text}` : before;
    if (line.length === 1 && m.text && !q.alt) q.text += ` In the game: ${m.text}`;
    q.head = q.text;
  }

  /** The line is shown (solved or answer shown): the four arrows step through it, from its first move to its end. */
  private quizLineShown(q: NonNullable<typeof this.quiz>): boolean {
    return (q.state === 'solved' || q.state === 'shown') && q.line.length > 0 && q.at >= 1;
  }

  /** The arrows (buttons and keys) during a quiz: back and forth through the shown line; nothing while it asks. */
  private quizNav(step: 'start' | 'back' | 'forward' | 'end'): void {
    const q = this.quiz;
    if (!q || !this.quizLineShown(q)) return;
    const want = step === 'start' ? 1 : step === 'back' ? q.at - 1 : step === 'forward' ? q.at + 1 : q.line.length;
    const to = Math.max(1, Math.min(q.line.length, want));
    if (to === q.at) return;
    const m = q.items[q.i];
    q.at = to;
    q.text = to === 1 && q.head ? q.head : quizStepText(m, quizStep(this.record!, m, q.line, to), to, q.line.length);
    this.sync();
  }

  /** The next move of the quiz line, with the coach's words for it. */
  private quizStepOn(q: NonNullable<typeof this.quiz>): void {
    const m = q.items[q.i];
    q.at = Math.min(q.at + 1, q.line.length);
    q.text = quizStepText(m, quizStep(this.record!, m, q.line, q.at), q.at, q.line.length);
    this.sync();
  }

  private renderQuizBar(q: NonNullable<typeof this.quiz>): void {
    const box = this.el.choices;
    const last = q.i >= q.items.length - 1;
    this.el['review-head'].hidden = false;
    this.el['review-text'].textContent = q.state === 'end' ? 'Quiz done' : `Quiz · ${q.i + 1} of ${q.items.length}`;
    this.el['review-timeline'].hidden = true;
    const buttons =
      q.state === 'end'
        ? '<button data-choice="back" class="primary">Back to review</button>'
        : q.state === 'solved' || q.state === 'shown'
          ? q.at < q.line.length
            ? `<button data-choice="why" class="primary">${q.at === 1 ? 'Show why ›' : 'Next move ›'}</button><button data-choice="next">${last ? 'Finish' : 'Skip to next'}</button>`
            : `<button data-choice="next" class="primary">${last ? 'Finish' : 'Next'}</button>${q.alt && quizTarget(q.items[q.i]) ? '<button data-choice="mine">Show my line</button>' : ''}<button data-choice="stop">Stop quiz</button>`
          : q.state === 'checking'
            ? ''
            : '<button data-choice="answer">Show the answer</button><button data-choice="stop">Stop quiz</button>';
    box.innerHTML = buttons;
    box.hidden = !buttons;
    box.onclick = (e) => {
      const choice = (e.target as HTMLElement).closest('button')?.dataset.choice;
      if (choice === 'stop' || choice === 'back') this.stopQuiz();
      else if (choice === 'answer') {
        const m = q.items[q.i];
        q.state = 'shown';
        this.playQuizLine(q, quizLine(m, quizTarget(m)!), quizAnswerWords(m));
        this.sync();
      } else if (choice === 'why') this.quizStepOn(q);
      else if (choice === 'mine') {
        const m = q.items[q.i];
        q.alt = false;
        this.playQuizLine(q, quizLine(m, quizTarget(m)!), 'Here is the line I had in mind.');
        this.sync();
      } else if (choice === 'next') {
        if (last) {
          q.state = 'end';
          q.text = quizEndWords(q.found, q.items.length);
          q.shapes = [];
          this.sync();
        } else {
          q.i++;
          this.showQuizItem();
        }
      }
    };
  }

  /**
   * The evaluation through the game (White's view; tap to jump to a move) with the moments sitting on the line.
   * The scale fits this game's own swings (never tighter than ±3 pawns), so they stand out.
   */
  private renderStrip(): void {
    const r = this.reviewing;
    const strip = this.el['review-strip'] as unknown as SVGElement;
    const curve = r?.curve;
    this.el['review-timeline'].hidden = !r || !curve || curve.length < 2;
    if (!r || !curve || curve.length < 2) return;
    const { x, y } = timelineScale(curve);
    const W = TIMELINE_W;
    const H = TIMELINE_H;
    const points = curve.map((cp, i) => `${x(i).toFixed(1)},${y(cp).toFixed(1)}`).join(' ');
    const mid = `<line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" class="strip-mid"/>`;
    const area = `<polygon points="0,${H / 2} ${points} ${W},${H / 2}" class="strip-area"/>`;
    const line = `<polyline points="${points}" class="strip-line"/>`;
    const here = `<line x1="${x(this.nav.ply).toFixed(1)}" y1="0" x2="${x(this.nav.ply).toFixed(1)}" y2="${H}" class="strip-here"/>`;
    strip.innerHTML = mid + area + line + here;
    strip.onclick = (e) => {
      if (this.sideline) return;
      const box = strip.getBoundingClientRect();
      const ply = Math.round(((e.clientX - box.left) / box.width) * (curve.length - 1));
      this.pickPly(Math.max(0, Math.min(curve.length - 1, ply)));
    };
  }

  /** "Show the line": a sideline from the position before the moment, with the engine's better line played out. */
  private async showMomentLine(m: SavedMoment): Promise<void> {
    if ((!m.line?.length && !m.answer?.length) || this.sideline) return;
    const fresh = m.kind === 'mistake' || m.kind === 'missed-tactic' ? 'Here is the line the engine preferred.' : 'Here is the line.';
    await this.openSideline(m.fen, `${fresh} Gray is what was played in the game. Tap along the other moves to see what the engine wanted. Nothing here changes your game.`, m.ply - 1, momentUniverses(m));
  }

  // --- Saved games: history, PGN and backup ------------------------------

  private openHistory(): void {
    this.save(); // the game in progress shows up with its latest moves
    this.renderHistory();
    this.el['history-note'].textContent = this.historyNote ?? 'Pick a game to review it with the coach. Saved on this device only; back up in Settings to move them elsewhere.';
    this.historyNote = undefined;
    (this.el.history as HTMLDialogElement).show();
    void this.analyseHistory();
  }

  /**
   * Analyses, one at a time in a worker of its own, the listed games that have no current analysis, so
   * every card gets its graph and accuracy. Stops when the screen closes; what finished is kept.
   */
  private async analyseHistory(): Promise<void> {
    if (this.historyJob) return;
    const abort = (this.historyJob = new AbortController());
    const failed = new Set<string>();
    let analyst: Analyst | undefined;
    try {
      const book = await this.book;
      while (!abort.signal.aborted) {
        const g = reviewableGames(this.store.list()).find((x) => needsAnalysis(x) && !failed.has(x.id));
        if (!g) break;
        analyst ??= await Analyst.create();
        if (abort.signal.aborted) break;
        this.historyProgress = { id: g.id, done: 0, total: g.moves.length };
        this.renderCardGraph(g);
        const opponent = g.imported ? (g.playerColor === 'white' ? g.imported.black : g.imported.white) : undefined;
        let result;
        try {
          result = await reviewGame(analyst, { startFen: g.startFen, moves: g.moves, playerColor: g.playerColor, opponent, study: studyNames(g) }, {
            book,
            signal: abort.signal,
            onProgress: (done, total) => {
              this.historyProgress = { id: g.id, done, total };
              this.renderCardGraph(g);
            },
          });
        } catch (e) {
          console.error(e);
          failed.add(g.id); // a record the engine can't read is skipped, the rest go on
          continue;
        }
        if (!result) break;
        const fresh = this.store.get(g.id);
        if (!fresh) continue; // deleted meanwhile
        mergeAnalysis(fresh, result);
        // Saving would move it to the front of the store's order; the list is by date, so that is fine.
        this.store.save(fresh);
        if (fresh.id === this.record?.id) this.record = fresh;
        this.historyProgress = undefined;
        this.renderHistory(); // the card's moment count changes too
      }
    } catch (e) {
      console.error(e);
    } finally {
      analyst?.terminate();
      if (this.historyJob === abort) {
        this.historyJob = undefined;
        this.historyProgress = undefined;
      }
    }
  }

  /** Game review's Sparring record: wins, draws and losses per coach played, then in all. */
  private renderSparringRecord(): void {
    const box = this.el['sparring-record'];
    const played = LEVELS.filter((lv) => {
      const t = this.sparring.tally(lv.level);
      return t.win + t.draw + t.loss > 0;
    });
    box.hidden = !played.length;
    if (!played.length) return box.replaceChildren();
    // One row a coach: face, name and rating, the score as W–D–L (wins green, draws grey, losses red) and a bar of
    // the same split; then all coaches together.
    const score = (t: { win: number; draw: number; loss: number }) => {
      const n = t.win + t.draw + t.loss;
      const part = (k: 'win' | 'draw' | 'loss') => (t[k] ? `<i class="sr-${k}" style="flex-grow:${t[k]}"></i>` : '');
      return `<span class="sr-score" aria-label="${t.win} won, ${t.draw} drawn, ${t.loss} lost"><b class="sr-win">${t.win}</b>–<b class="sr-draw">${t.draw}</b>–<b class="sr-loss">${t.loss}</b></span>` +
        `<span class="sr-bar" aria-hidden="true">${part('win')}${part('draw')}${part('loss')}</span><span class="sr-games">${n} game${n === 1 ? '' : 's'}</span>`;
    };
    const list = document.createElement('ul');
    list.className = 'sr-list';
    for (const lv of played) {
      const li = document.createElement('li');
      const who = document.createElement('span');
      who.className = 'sr-who';
      who.innerHTML = `<strong>${lv.coach.name}</strong><span class="muted">about ${lv.shownRating}</span>`;
      const right = document.createElement('span');
      right.className = 'sr-right';
      right.innerHTML = score(this.sparring.tally(lv.level));
      li.append(coachFace(lv, 'sm'), who, right);
      list.append(li);
    }
    if (played.length > 1) {
      const li = document.createElement('li');
      li.className = 'sr-total';
      li.innerHTML = `<span class="sr-who"><strong>All coaches</strong></span><span class="sr-right">${score(this.sparring.tally())}</span>`;
      list.append(li);
    }
    box.innerHTML = '<h3>Sparring record</h3><p class="sr-key"><b class="sr-win">W</b>–<b class="sr-draw">D</b>–<b class="sr-loss">L</b>: won, drawn, lost</p>';
    box.append(list);
  }

  /** Game review's tab: games against the coach (with the Sparring record), against friends, or imported. */
  private historyTab: 'played' | 'friends' | 'imported' = 'played';
  /** A finished friend game's analysis in progress (the summary after it), for Review opened meanwhile. */
  private friendAnalysis?: FriendAnalysis;
  /** What Game review says next time it opens, instead of its usual line (after an import). */
  private historyNote?: string;

  private historyTabTo(tab: 'played' | 'friends' | 'imported'): void {
    this.historyTab = tab;
    this.renderHistory();
  }

  private renderHistory(): void {
    const tab = this.historyTab;
    const imported = tab === 'imported';
    for (const t of ['played', 'friends', 'imported'] as const) this.el[`htab-${t}`].setAttribute('aria-selected', String(t === tab));
    this.renderSparringRecord();
    if (tab !== 'played') this.el['sparring-record'].hidden = true;
    const all = this.store.list().filter((g) => (g.imported ? 'imported' : g.friend ? 'friends' : 'played') === tab);
    const games = reviewableGames(all);
    const list = this.el['history-list'];
    // A card's open "more" panel stays open when the list is drawn again (the background analysis redraws it).
    const opened = new Set([...list.querySelectorAll<HTMLElement>('li')].filter((li) => li.querySelector<HTMLElement>('.history-buttons')?.hidden === false).map((li) => li.dataset.id));
    list.replaceChildren();
    if (!games.length) {
      const li = document.createElement('li');
      li.className = 'history-empty';
      li.textContent = tab === 'friends'
        ? 'No finished games with a friend yet. Start one from Friends, and when it ends the coach looks it over with you here.'
        : imported
        ? 'No imported games yet. Import your games from Chess.com (or Lichess, or a PGN), and the coach goes through them with you here.'
        : all.length
          ? 'No finished games yet. Finish a game with the coach, and it shows up here to review.'
          : 'No games yet. Play a game with the coach, and it shows up here to review.';
      list.append(li);
      return;
    }
    for (const g of games) {
      const li = document.createElement('li');
      li.dataset.id = g.id;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'h-card';
      card.dataset.action = 'review';
      const main = document.createElement('div');
      main.className = 'h-main';
      const title = document.createElement('span');
      title.className = 'h-title';
      const chip = document.createElement('span');
      chip.className = 'chip';
      const meta = document.createElement('p');
      meta.className = 'h-meta';
      const date = new Date(g.startedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
      const moments = g.moments.length ? ` · ${g.moments.length} moment${g.moments.length === 1 ? '' : 's'}` : '';
      const takebacks = g.takebacks?.length ? ` · ${g.takebacks.length} takeback${g.takebacks.length === 1 ? '' : 's'}` : '';
      const moveCount = `${Math.ceil(g.moves.length / 2)} move${g.moves.length > 2 ? 's' : ''}${g.opening ? ` (${g.opening.name})` : ''}`;
      const side = g.playerColor === 'white' ? 'White' : 'Black';
      const names = studyNames(g);
      // An imported game may have no result (a pasted PGN without one): it is listed all the same.
      const winner = g.result?.winner;
      const won = !names && !!winner && winner === g.playerColor;
      const result = !g.result ? 'no result' : !winner ? 'draw' : names ? `${winner === 'white' ? 'White' : 'Black'} won` : won ? 'you won' : g.imported || g.friend ? 'you lost' : 'coach won';
      chip.textContent = result;
      chip.classList.toggle('win', won);
      chip.classList.toggle('loss', !names && !!winner && !won);
      title.textContent = names ? `${date} · ${names.w} vs ${names.b} · study` : `${date} · ${side} vs ${this.opponentName(g)}`;
      meta.textContent = `${g.imported ? '' : g.friend ? 'Friend game · ' : `${modeInfo(g.mode).name} · `}${moveCount}${moments}${takebacks}`;
      const graph = document.createElement('div');
      graph.className = 'h-graph';
      const buttons = document.createElement('div');
      buttons.className = 'history-buttons';
      buttons.hidden = !opened.has(g.id);
      for (const [action, label] of [['copy', 'Copy PGN'], ['download', 'Download PGN'], ['delete', 'Delete']] as const) {
        const b = document.createElement('button');
        b.dataset.action = action;
        b.textContent = label;
        // The card itself opens the review; these are quiet, and Delete says what it does.
        b.className = action === 'delete' ? 'ghost danger' : 'ghost';
        buttons.append(b);
      }
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'ghost h-more';
      more.dataset.action = 'more';
      more.textContent = '⋯';
      more.setAttribute('aria-label', 'More: copy, download or delete this game');
      more.setAttribute('aria-expanded', String(!buttons.hidden));
      const tag = document.createElement('span');
      tag.className = 'h-source';
      tag.textContent = g.imported ? { pgn: 'Pasted', 'chess.com': 'Chess.com', lichess: 'Lichess' }[g.imported.source] : `With ${levelInfo(g.level).coach.name}`;
      main.append(title, chip);
      card.append(main, graph, meta, tag);
      const row = document.createElement('div');
      row.className = 'h-row';
      row.append(card, more);
      li.append(row, buttons);
      list.append(li);
      this.renderCardGraph(g);
    }
  }

  /** The other side's name on a card: the imported game's player, or the coach the game was played against. */
  private opponentName(g: SavedGame): string {
    if (g.imported) return (g.playerColor === 'white' ? g.imported.black : g.imported.white) || 'opponent';
    if (g.friend) return g.friend.name || 'a friend';
    return levelInfo(g.level).coach.name;
  }

  /**
   * A card's picture of the game: the evaluation through it (White above the line) with the player's moments
   * on it, and each side's accuracy with its blunders and mistakes. Before the analysis: where it stands.
   */
  private renderCardGraph(g: SavedGame): void {
    const box = this.el['history-list'].querySelector<HTMLElement>(`li[data-id="${CSS.escape(g.id)}"] .h-graph`);
    if (!box) return;
    const p = this.historyProgress?.id === g.id ? this.historyProgress : undefined;
    const stats = needsAnalysis(g) ? undefined : gameStats(g.curve, g.startFen, g.labels);
    if (!stats || !g.curve) {
      box.className = 'h-graph pending';
      const pct = p && p.total ? Math.round((p.done / p.total) * 100) : 0;
      box.innerHTML = `<div class="h-bar"><span style="width:${pct}%"></span></div><span class="h-wait">${p ? `The coach is looking at this game… ${pct}%` : 'Waiting for the coach to look at it'}</span>`;
      return;
    }
    box.className = 'h-graph';
    const curve = g.curve;
    const W = 300;
    const H = 56;
    const most = Math.max(300, ...curve.map(Math.abs));
    const x = (ply: number) => (ply / (curve.length - 1)) * W;
    const y = (cp: number) => H / 2 - (cp / most) * (H / 2 - 3);
    const pts = curve.map((cp, i) => `${x(i).toFixed(1)},${y(cp).toFixed(1)}`).join(' ');
    const dots = sortedMoments(g)
      .map((m) => {
        const label = g.labels?.[m.ply - 1];
        const fill = label ? ` style="fill:${LABEL_INFO[label].colour}"` : '';
        return `<circle cx="${x(m.ply).toFixed(1)}" cy="${y(curve[m.ply] ?? 0).toFixed(1)}" r="3.2" class="g-dot ${momentDot(m).tone}"${fill}/>`;
      })
      .join('');
    // White's share is the light area above the middle, Black's the dark one below.
    const svg = `<svg class="h-eval" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <rect x="0" y="0" width="${W}" height="${H}" class="g-black"/>
      <polygon points="0,${H} ${pts} ${W},${H}" class="g-white"/>
      <line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" class="g-mid"/>
      <polyline points="${pts}" class="g-line"/>${dots}</svg>`;
    const mine = g.playerColor;
    // Each side on one line: who, the important labels as marks with a count (words only in the tooltip), accuracy.
    const side = (who: string, color: 'white' | 'black', st: SideStats) => {
      const chips = HEADLINE.filter((l) => st.counts[l])
        .map((l) => {
          const n = st.counts[l]!;
          const words = `${n} ${n === 1 ? LABEL_INFO[l].name : LABEL_INFO[l].plural}`;
          return `<span class="g-chip" style="--c:${LABEL_INFO[l].colour}" title="${words}" aria-label="${words}"><b>${LABEL_INFO[l].glyph}</b>${n}</span>`;
        })
        .join('');
      return `<div class="g-side ${color}"><span class="g-who"><i class="g-swatch ${color}"></i>${escapeHtml(who)}</span><span class="g-marks">${chips}</span><b class="g-acc">${st.accuracy}%</b></div>`;
    };
    const names = studyNames(g);
    const theirs = mine === 'white' ? 'black' : 'white';
    const myName = names ? names[mine === 'white' ? 'w' : 'b'] : 'You';
    const you = side(myName, mine, stats[mine]);
    const them = side(this.opponentName(g), theirs, stats[theirs]);
    box.innerHTML = `${svg}<div class="g-sides" aria-label="Accuracy: ${escapeHtml(names ? myName : 'you')} ${stats[mine].accuracy}%, ${escapeHtml(this.opponentName(g))} ${stats[theirs].accuracy}%">${you}${them}</div>`;
  }

  private onHistoryClick(e: MouseEvent): void {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
    const id = btn?.closest<HTMLElement>('li')?.dataset.id;
    const game = id ? this.store.get(id) : undefined;
    if (!btn || !game) return;
    const note = this.el['history-note'];
    if (btn.dataset.action === 'review') {
      (this.el.history as HTMLDialogElement).close();
      void this.openReview(game);
    } else if (btn.dataset.action === 'more') {
      const panel = btn.closest('li')!.querySelector<HTMLElement>('.history-buttons')!;
      panel.hidden = !panel.hidden;
      btn.setAttribute('aria-expanded', String(!panel.hidden));
    } else if (btn.dataset.action === 'copy') {
      navigator.clipboard
        .writeText(gameToPgn(game))
        .then(() => (note.textContent = 'PGN copied.'))
        .catch(() => (note.textContent = 'Could not copy here. Use Download PGN instead.'));
    } else if (btn.dataset.action === 'download') {
      this.download(gameToPgn(game), `sideline-${new Date(game.startedAt).toISOString().slice(0, 10)}-${game.id}.pgn`, 'application/x-chess-pgn');
      note.textContent = 'PGN downloaded.';
    } else if (btn.dataset.action === 'delete') {
      // Two taps, so a stray tap doesn't lose a game.
      if (btn.dataset.sure !== '1') {
        btn.dataset.sure = '1';
        btn.textContent = 'Tap again to delete';
        return;
      }
      this.store.delete(game.id);
      if (game.id === this.record?.id) this.record = undefined; // the running game is no longer saved
      this.renderHistory();
      note.textContent = 'Deleted.';
    }
  }

  private download(text: string, name: string, type: string): void {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private backup(): void {
    this.save();
    const data = this.allData();
    this.download(JSON.stringify(data), `sideline-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
    this.el['data-note'].textContent = `Backed up ${data.games.length} game${data.games.length === 1 ? '' : 's'} and ${data.puzzles.length} puzzle result${data.puzzles.length === 1 ? '' : 's'} to a file.`;
  }

  /** Everything kept on this device, as the backup file and the sync gist hold it. */
  private allData() {
    return { ...this.store.exportAll(), puzzles: this.puzzleResults.all(), puzzleLevels: this.puzzleResults.allLevels(), openings: this.openingProgress.all(), practice: this.deck.all(), vision: this.visionResults.all(), endgames: this.endgameSolved.all(), sparring: this.sparring.all() };
  }

  /** Merges everything but the games (each store's own rule). Returns how many puzzle results were taken. */
  private mergeRest(data: Record<string, unknown>): number {
    const puzzles = this.puzzleResults.importAll(data.puzzles);
    this.puzzleResults.importLevels(data.puzzleLevels);
    this.openingProgress.importAll(data.openings);
    this.deck.importAll(data.practice);
    this.visionResults.importAll(data.vision);
    this.endgameSolved.importAll(data.endgames);
    this.sparring.importAll(data.sparring);
    return puzzles;
  }

  private async connectSync(): Promise<void> {
    const input = this.el['sync-token'] as HTMLInputElement;
    if (!input.value.trim()) return void (this.el['sync-note'].textContent = 'Paste a token first.');
    this.syncer.connect(input.value);
    input.value = '';
    this.renderSync('Connecting…');
    const r = await this.syncNow(true);
    if (r && !r.ok && r.auth) this.syncer.disconnect();
    this.renderSync(r && !r.ok ? r.error : undefined);
  }

  /**
   * One sync, when sync is on: `always` pulls even if nothing changed here (opening, coming back,
   * Sync now); otherwise it runs only when this device has something new to send.
   */
  private async syncNow(always = false): Promise<Awaited<ReturnType<GistSync['sync']>> | undefined> {
    if (!this.syncer.config()) return undefined;
    const json = () => JSON.stringify({ ...this.allData(), exportedAt: 0 });
    if (!always && this.syncedJson !== undefined && json() === this.syncedJson) return undefined;
    const r = await this.syncer.sync(
      () => this.allData(),
      (remote) => {
        const d = remote as Record<string, unknown>;
        if (this.store.mergeAll(d)) this.mergeRest(d);
      },
    );
    if (r.ok) {
      this.syncedJson = json();
      if (r.pulled && (this.el.history as HTMLDialogElement).open) this.renderHistory();
    }
    this.renderSync(r.ok ? undefined : r.error);
    return r;
  }

  /** The Sync part of Settings: the token box when off, Sync now / Turn off when on, and the last sync. */
  private renderSync(message?: string): void {
    const c = this.syncer.config();
    this.el['sync-off'].hidden = !!c;
    this.el['sync-on'].hidden = !c;
    const when = c?.lastSyncAt ? `Last synced ${new Date(c.lastSyncAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.` : '';
    this.el['sync-note'].textContent = message ?? (c ? `Sync is on. ${when || 'Not synced yet.'}` : '');
  }

  private async restore(): Promise<void> {
    const input = this.el['restore-file'] as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const note = this.el['data-note'];
    try {
      const data = JSON.parse(await file.text());
      const result = this.store.importAll(data);
      const puzzles = result ? this.mergeRest(data) : 0;
      note.textContent = result ? `Restored ${result.added} game${result.added === 1 ? '' : 's'}${puzzles ? ` and ${puzzles} puzzle result${puzzles === 1 ? '' : 's'}` : ''}; ${result.skipped} skipped (already here or unreadable).` : 'That file is not a Sideline backup.';
    } catch {
      note.textContent = 'That file could not be read.';
    }
    this.renderHistory();
  }

  // --- Puzzles (task 3.2) ----------------------------------------------------
  // A coach's set is a filter over the pool (its themes at its band). A puzzle is played on the game screen:
  // the opponent's first move is played, the coach asks what it wants, and the player's moves are checked
  // against the solution (another mate counts; a move the engine calls just as good means "try again"). A wrong
  // move plays its refutation as a ghost line, then Try again / Explore. The game in progress waits in storage.

  /**
   * The Puzzles tab (task 3.2b): the six coaches' faces in a row (yours marked), and the chosen coach large, with
   * a line, their themes as tiles with your stage and level (the bar fills through the stage), and Start for a mix.
   */
  private renderPuzzlesScreen(): void {
    const box = this.el['puzzles-list'];
    const mine = this.settings.level;
    const chosen = levelInfo(this.puzzlePick || mine);
    const face = coachFace;

    const picker = this.coachPicker(chosen, mine, 'pick');

    const focus = document.createElement('section');
    focus.className = 'p-focus';
    void fetchTheme(chosen.theme).then((t) => {
      focus.style.setProperty('--p-accent', t.theme.coach.accent);
      focus.style.setProperty('--p-soft', t.theme.coach.accentSoft ?? t.theme.coach.accent);
    }).catch(() => undefined);
    const hero = document.createElement('div');
    hero.className = 'p-hero';
    const who = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = `${chosen.coach.name} · about ${chosen.shownRating}`;
    const say = document.createElement('p');
    say.className = 'p-say';
    const names = chosen.specialty.puzzleThemes.map((t) => themeName(t).toLowerCase());
    setPhrased(say, `My puzzles: ${listAnd(names)}. Tap one to practise it, or start a mix.`, fixedLine(chosen.coach.id, 'puzzlesTab'), !!this.settings.plain);
    who.append(title, say);
    hero.append(face(chosen, 'lg'), who);

    const levels = this.puzzleResults.allLevels();
    const start = startLevel(chosen.puzzleBand);
    const tiles = document.createElement('div');
    tiles.className = 'p-themes';
    for (const t of chosen.specialty.puzzleThemes) {
      const level = this.puzzleResults.levelOf(t, start);
      const tried = t in levels;
      const done = tried && isMastered(level, chosen.puzzleBand);
      const stage = stageOf(level);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `p-tile${done ? ' mastered' : ''}`;
      b.dataset.level = String(chosen.level);
      b.dataset.theme = t;
      const name = document.createElement('span');
      name.className = 'p-name';
      name.textContent = themeName(t);
      const bar = document.createElement('span');
      bar.className = 'p-bar';
      bar.setAttribute('role', 'progressbar');
      bar.setAttribute('aria-valuemin', String(stageFloor(stage)));
      bar.setAttribute('aria-valuemax', String(stageFloor(stage) + STAGE_SIZE));
      bar.setAttribute('aria-valuenow', String(level));
      const fill = document.createElement('i');
      fill.style.width = `${tried ? stageProgress(level) * 100 : 0}%`;
      bar.append(fill);
      const meta = document.createElement('span');
      meta.className = 'p-meta';
      meta.textContent = !tried ? 'New' : `${done ? 'Mastered ✓ · ' : ''}Stage ${stage} · ${level}`;
      b.append(name, bar, meta);
      b.setAttribute('aria-label', `Practise ${themeName(t)}: ${meta.textContent}`);
      tiles.append(b);
    }
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'primary p-start';
    go.dataset.level = String(chosen.level);
    go.textContent = 'Start a mix';
    go.setAttribute('aria-label', `Start a mix of ${chosen.coach.name}'s puzzles`);
    focus.append(hero, tiles, go);
    const waiting = this.puzzling ?? this.parked?.session;
    const p = waiting?.run?.puzzle;
    if (waiting && p) {
      const cont = document.createElement('button');
      cont.type = 'button';
      cont.className = 'p-continue';
      cont.dataset.continue = '1';
      const what = waiting.current && waiting.theme ? themeName(waiting.current) : 'Puzzle'; // a mix's theme is a clue
      cont.innerHTML = '<strong>Continue your puzzle</strong><span></span>';
      cont.lastElementChild!.textContent = `${what} · ${waiting.level.coach.name} · rated ${p.rating}`;
      box.replaceChildren(cont, picker, focus);
    } else box.replaceChildren(picker, focus);
  }

  /**
   * The Train hub (task 8.1, agreed Dec 2): the coach row, then a card per kind of training with its progress
   * for the chosen coach. A card opens that screen as it works on its own; its back button returns here.
   */
  private renderTrainScreen(): void {
    const box = this.el['train-list'];
    const mine = this.settings.level;
    const chosen = levelInfo(this.puzzlePick || mine);
    const picker = this.coachPicker(chosen, mine, 'tpick');
    const focus = this.tinted(document.createElement('section'), chosen);
    focus.className = 'p-focus';
    const hero = document.createElement('div');
    hero.className = 'p-hero';
    const who = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = `${chosen.coach.name} · about ${chosen.shownRating}`;
    const say = document.createElement('p');
    say.className = 'p-say';
    say.textContent = 'What shall we train?';
    who.append(title, say);
    hero.append(coachFace(chosen, 'lg'), who);

    // Openings: moves learned with this coach, and how many are due.
    const over = this.drillOverview(chosen.level);
    const openings = over.known ? `${over.known} move${over.known === 1 ? '' : 's'} learned${over.due ? ` · ${over.due} due` : ''}` : 'Learn an opening move by move';
    // Puzzles: the coach's themes mastered.
    const themes = chosen.specialty.puzzleThemes;
    const levels = this.puzzleResults.allLevels();
    const start = startLevel(chosen.puzzleBand);
    const mastered = themes.filter((t) => t in levels && isMastered(this.puzzleResults.levelOf(t, start), chosen.puzzleBand)).length;
    const tried = themes.some((t) => t in levels);
    const puzzles = tried ? `${mastered} / ${themes.length} themes mastered` : `${themes.length} themes, from real games`;

    const cards = document.createElement('div');
    cards.className = 't-cards';
    const card = (key: string, icon: string, name: string, meta: string, ready = true) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 't-card';
      b.dataset.train = key;
      b.disabled = !ready;
      b.innerHTML = `<span class="t-icon">${icon}</span><span class="t-text"><strong></strong><span class="p-meta"></span></span>`;
      b.querySelector('strong')!.textContent = name;
      b.querySelector('.p-meta')!.textContent = meta;
      cards.append(b);
    };
    card('openings', RAIL_ICONS.openings, 'Openings', openings);
    card('puzzles', RAIL_ICONS.puzzles, 'Puzzles', puzzles);
    const egSolved = this.endgameSolved.all().length;
    card('endgames', RAIL_ICONS.endgames, 'Endgames', egSolved ? `${egSolved} position${egSolved === 1 ? '' : 's'} solved` : 'Mates and pawn endings, from Lichess Practice');
    const last = this.visionResults.all().at(-1);
    card('vision', RAIL_ICONS.vision, 'Board vision', last ? `Last round: ${last.right} / ${last.total} in ${formatTime(last.ms)}` : 'Find and name squares, from both sides');
    focus.append(hero, cards);
    box.replaceChildren(picker, focus);
  }

  private onTrainClick(e: MouseEvent): void {
    const t = e.target as HTMLElement;
    const pick = t.closest<HTMLElement>('[data-tpick]');
    if (pick) {
      // One coach across the training screens: picked here, it is the one Openings and Puzzles open with.
      this.puzzlePick = this.openingPick = Number(pick.dataset.tpick);
      this.keepPickerScroll(this.el['train-list'], () => this.renderTrainScreen());
      return this.screenCoach();
    }
    const go = t.closest<HTMLButtonElement>('[data-train]');
    if (!go || go.disabled) return;
    const what = go.dataset.train;
    if (what === 'vision') return this.showScreen('vision');
    if (what === 'endgames') {
      this.endgameView = undefined;
      return this.showScreen('endgames');
    }
    if (what === 'openings' || what === 'puzzles') {
      this.openingPick = this.puzzlePick; // the hub's coach
      if (what === 'openings') this.openingView = undefined;
      this.showScreen(what);
    }
  }

  /** Starts a puzzle session with a coach's set (or one theme of it). */
  private async openPuzzles(level: Level, theme?: string): Promise<void> {
    this.el['puzzles-note'].textContent = '';
    this.save(); // the game in progress stays as it is, to come back to
    this.endLesson();
    this.endEndgame();
    this.reviewing?.abort?.abort();
    this.reviewing = undefined;
    if (this.sideline) this.exitSideline();
    this.mode = PUZZLE;
    void this.showCoach(level);
    const session: PuzzleSession = { level, theme, played: new Map(), seen: new Set(), solvedCount: 0, line: [], attempt: { solved: false, misses: 0, hints: 0 }, hintStep: 0, phase: 'intro', recorded: false };
    const prev = this.puzzling;
    const old = prev ?? this.parked?.session;
    if (old) this.endTry(old);
    this.puzzling = session;
    if (!(await this.nextPuzzle())) {
      this.puzzling = prev;
      return;
    }
    this.parked = undefined;
    this.showScreen('play');
    this.railCurrent();
  }

  /**
   * The next puzzle: the session's theme (or, in a mix, the coach's theme played least; `theme` overrides it
   * once, for "Another fork?") near your level in that theme. Loads the band files around the level.
   */
  private async nextPuzzle(theme?: string): Promise<boolean> {
    const pz = this.puzzling;
    if (!pz) return false;
    const t = theme ?? pz.theme ?? pickTheme(pz.level.specialty.puzzleThemes, pz.played);
    const target = this.puzzleResults.levelOf(t, startLevel(pz.level.puzzleBand));
    let p: Puzzle | undefined;
    try {
      // Near the level first; wider when a rare theme has nothing there.
      for (const reach of [150, 400, 2000]) {
        const bands = bandsFor([target - reach, target + reach + 1]);
        const pool = (await Promise.all(bands.map((b) => loadBand(b)))).flat();
        p = choosePuzzle(pool.filter((x) => x.themes.includes(t)), (id) => this.puzzleResults.get(id), { target, exclude: pz.seen });
        if (p || bands.length === POOL_BANDS.length) break;
      }
    } catch (e) {
      console.error(e);
      this.el['puzzles-note'].textContent = 'The puzzles could not be loaded. Check your connection and try again.';
      if (pz === this.puzzling && pz.run) this.status('The next puzzle could not be loaded.');
      return false;
    }
    if (pz !== this.puzzling) return false;
    if (!p) {
      this.say({ kind: 'phase', text: 'That is every puzzle of this theme for now. Pick another one.', mood: 'neutral' });
      return false;
    }
    pz.current = t;
    pz.played.set(t, (pz.played.get(t) ?? 0) + 1);
    await this.startPuzzle(p);
    return true;
  }

  private async startPuzzle(p: Puzzle): Promise<void> {
    const pz = this.puzzling;
    if (!pz) return;
    const id = ++this.gameId;
    this.waitingReply = false;
    this.retryCleanup?.();
    const run = new PuzzleRun(p);
    Object.assign(pz, { run, line: [], attempt: { solved: false, misses: 0, hints: 0 }, hintStep: 0, phase: 'intro', recorded: false });
    pz.seen.add(p.id);
    this.thinking = true;
    this.game = new Game(run.solverColor, p.fen);
    this.record = undefined;
    this.coach = Promise.all([this.analyst, this.book]).then(([a, book]) => new Coach(a, pz.level, run.solverColor === 'white' ? 'w' : 'b', PUZZLE, book));
    this.nav.reset(0);
    this.log.clear();
    this.viewShapes = false;
    this.stopDemo();
    this.el.choices.hidden = true;
    this.board.set({ orientation: run.solverColor, lastMove: undefined });
    this.board.setAutoShapes([]);
    this.status('Their move…');
    this.sync();
    await sleep(700); // the position first, then their move
    if (id !== this.gameId) return;
    const first = this.played(this.game.play(run.firstMove));
    this.thinking = false;
    pz.phase = 'solving';
    this.sync();
    const side = run.solverColor === 'white' ? 'White' : 'Black';
    this.say({ kind: 'phase', text: `They played ${first.san}. What does that move want? Then find the best move for ${side}.`, mood: 'thinking', cue: 'puzzleStart' });
    this.status(`${side} to move.`);
    void (await this.coach).prepare(this.game.fen);
  }

  private async onPuzzleMove(from: Square, to: Square): Promise<void> {
    const pz = this.puzzling;
    const run = pz?.run;
    if (!pz || !run || pz.phase !== 'solving') return;
    const id = this.gameId;
    let promotion = '';
    if (this.game.isPromotion(from, to)) {
      promotion = await this.askPromotion(this.game.playerColor);
      if (id !== this.gameId) return;
    }
    const uci = from + to + promotion;
    const fenBefore = this.game.fen;
    const kind = run.check(uci);
    this.stopDemo();
    this.el.choices.hidden = true;
    const move = this.played(this.game.play(uci));
    const ply = this.game.moves.length;
    this.board.setAutoShapes([]);
    this.el['bubble-box'].classList.add('stale');
    this.sync();

    if (kind !== 'other') {
      pz.line.push(uci);
      const reply = run.advance(kind);
      if (run.solved) return this.puzzleSolved();
      this.thinking = true;
      this.setMood('pleased');
      this.status('Right! Their reply…');
      this.sync();
      await sleep(MIN_THINK_MS);
      if (this.stale(id, ply) || !reply) return;
      const r = this.played(this.game.play(reply));
      pz.line.push(reply);
      pz.hintStep = 0;
      this.thinking = false;
      this.sync();
      this.say({ kind: 'phase', text: `Right. They answered ${r.san}. Keep going.`, mood: 'pleased' });
      this.status('Your move.');
      return;
    }

    // Not the solution: the engine decides whether it also holds up or is a wrong move.
    this.thinking = true;
    this.status('Thinking…');
    this.sync();
    const coach = await this.coach;
    const rating = await coach.rateMove(fenBefore, uci).catch(() => undefined);
    if (this.stale(id, ply)) return;
    if (rating && judgeOther(rating) === 'also-good') {
      this.game.takeback();
      this.log.truncate(this.game.moves.length);
      this.thinking = false;
      this.board.setAutoShapes([]);
      this.sync();
      this.say({ kind: 'line', text: `${move.san} works too, but there is something stronger here. Try again.`, mood: 'thinking' });
      this.status('Your move. Look for something stronger.');
      return;
    }
    pz.attempt.misses++;
    pz.phase = 'wrong';
    const played = { from, to, promotion: (promotion || undefined) as LineMoveLike['promotion'], uci, san: move.san, mine: true };
    const [judged, ev] = await Promise.all([
      coach.judgeSidelineMove(fenBefore, played).catch(() => undefined),
      this.analyst.then((a) => a.evaluate(this.game.fen, 1)).catch(() => undefined),
    ]);
    if (this.stale(id, ply)) return;
    this.thinking = false;
    const answer = (ev?.lines[0]?.pv ?? []).slice(0, 4);
    const remark: Remark = {
      kind: 'line',
      text: `Not this one. ${judged?.text ?? ''}`.trim(),
      mood: 'concerned',
      severity: 'mistake',
      cue: 'missed',
      marks: [{ square: to, kind: 'bad' }],
    };
    this.say(remark);
    this.setMood('concerned', 'mistake');
    if (answer.length) {
      this.demo = { fenAfter: this.game.fen, ucis: answer, remark, running: false };
      void this.playDemo();
    }
    this.sync();
    this.status('Try again, or explore why it fails.');
    let choice = await this.askPuzzleRetry();
    while (choice === 'explore') {
      // Engine moves start hidden here: they would give the puzzle away.
      await this.openSideline(fenBefore, 'This is the puzzle position. The gray line is your move and the reply; play any move to try another idea. Tap Back to game to return to the puzzle.', ply - 1, [{ label: 'What happened', ucis: [uci, ...answer] }], true);
      if (this.stale(id, ply)) return;
      this.status('Try again, or explore why it fails.');
      choice = await this.askPuzzleRetry();
    }
    this.stopDemo();
    this.game.takeback();
    this.log.truncate(this.game.moves.length);
    pz.phase = 'solving';
    this.board.setAutoShapes([]);
    this.sync();
    this.status('Your move. Try again.');
  }

  /** After a wrong move: Try again (back to the puzzle position) or Explore (the sideline). */
  private askPuzzleRetry(): Promise<'retry' | 'explore'> {
    const box = this.el.choices;
    box.innerHTML =
      `<button data-choice="retry" class="primary">Try again</button><button data-choice="explore">Explore</button>` +
      (this.demo ? `<button data-choice="replay" class="icon ghost" aria-label="Replay the line">↻</button>` : '');
    box.hidden = false;
    return new Promise((resolve) => {
      const board = this.el.board;
      const tap = () => {
        if (this.demo?.running) this.endDemo();
      };
      board.addEventListener('click', tap, true);
      this.retryCleanup = () => {
        box.hidden = true;
        box.onclick = null;
        board.removeEventListener('click', tap, true);
        this.retryCleanup = undefined;
      };
      box.onclick = (e) => {
        const btn = (e.target as HTMLElement).closest('button');
        if (!btn) return;
        if (btn.dataset.choice === 'replay') {
          this.sync();
          void this.playDemo();
          return;
        }
        this.retryCleanup?.();
        this.demoToken++;
        if (this.demo) this.demo.running = false;
        resolve(btn.dataset.choice as 'retry' | 'explore');
      };
    });
  }

  private async puzzleHint(): Promise<void> {
    const pz = this.puzzling;
    const want = pz?.run?.expected;
    if (!pz || !want || pz.phase !== 'solving') return;
    pz.hintStep = Math.min(pz.hintStep + 1, 4);
    pz.attempt.hints = Math.max(pz.attempt.hints, pz.hintStep);
    const h = puzzleHint(this.game.fen, want, pz.hintStep);
    this.say({ kind: 'hint', text: h.text, mood: 'thinking', shapes: h.shapes });
  }

  /** Writes this try to the results (once). Returns the theme's level before and after, when it has one. */
  private recordPuzzle(solved: boolean): { from: number; to: number } | undefined {
    const pz = this.puzzling;
    if (!pz?.run || pz.recorded) return;
    pz.attempt.solved = solved;
    this.puzzleResults.record(pz.run.puzzle, pz.attempt);
    pz.recorded = true;
    // The theme's level follows the result (task 3.2b), through stages that are kept once reached.
    if (!pz.current) return;
    const from = this.puzzleResults.levelOf(pz.current, startLevel(pz.level.puzzleBand));
    const to = nextLevel(from, pz.attempt);
    this.puzzleResults.setLevel(pz.current, to);
    return { from, to };
  }

  /** The words for reaching a new stage in a theme (and mastering it, at the top of the coach's band). */
  private stageWords(theme: string, from: number, to: number, band: [number, number]): string {
    const stage = stageOf(to);
    if (stage <= stageOf(from)) return '';
    const name = themeName(theme);
    if (isMastered(to, band) && !isMastered(from, band)) return ` ${name}, stage ${stage}: the top of my range, so you have mastered it. They keep getting harder if you go on.`;
    return ` ${name}, stage ${stage}: they get harder from here.`;
  }

  private puzzleSolved(): void {
    const pz = this.puzzling;
    const run = pz?.run;
    if (!pz || !run) return;
    pz.phase = 'solved';
    pz.solvedCount++;
    const moved = this.recordPuzzle(true);
    this.thinking = false;
    const words = solvedWords(run, pz.line);
    const stageUp = moved && pz.current ? this.stageWords(pz.current, moved.from, moved.to, pz.level.puzzleBand) : '';
    const last = pz.line.at(-1)!;
    const hinted = pz.attempt.hints >= 3 ? ' Next time, try it with fewer hints.' : '';
    const cue: Cue = !pz.attempt.misses && !pz.attempt.hints ? 'solvedFirstTry' : 'solved';
    this.say({ kind: 'praise', text: words.text + hinted + stageUp, mood: 'pleased', marks: [{ square: last.slice(2, 4) as Square, kind: 'good' }], cue });
    this.setMood('pleased');
    this.sync();
    this.status('Solved.');
    const box = this.el.choices;
    // The user's call: just two ways on, as in a drill's end (a theme's own puzzles are picked on the tab).
    box.innerHTML = `<button data-choice="tab">Back to puzzles</button><button data-choice="next" class="primary">Next puzzle</button>`;
    box.hidden = false;
    box.onclick = (e) => {
      const c = (e.target as HTMLElement).closest('button')?.dataset.choice;
      if (!c) return;
      box.hidden = true;
      box.onclick = null;
      if (c === 'tab') void this.exitPuzzles();
      else void this.nextPuzzle();
    };
  }

  /** Skip: counted as a try that was not solved (the next one is a little easier), never as a miss. */
  private async skipPuzzle(): Promise<void> {
    const pz = this.puzzling;
    if (!pz || pz.phase === 'intro') return;
    if (this.sideline) this.exitSideline();
    if (pz.phase !== 'solved') this.recordPuzzle(false);
    this.el.choices.hidden = true;
    await this.nextPuzzle();
  }

  /** Back to the Puzzles tab: the puzzle is set aside (Continue brings it back) and the game is back underneath. */
  private async exitPuzzles(): Promise<void> {
    if (!this.puzzling) return;
    await this.backToGame();
    this.showScreen('puzzles');
  }

  /** Play while a puzzle is on the board: the puzzle is set aside and the game comes back as it was left. */
  private async backToGame(): Promise<void> {
    this.showScreen('play');
    const current = this.store.current();
    await this.newGame(current && current.moves.length ? current : undefined); // parks the puzzle first
  }

  /** A try left half-way counts as tried if the player did something in it (once). */
  private endTry(pz: PuzzleSession): void {
    if (pz.phase === 'solved' || pz.recorded || !(pz.line.length || pz.attempt.misses || pz.attempt.hints)) return;
    const keep = this.puzzling;
    this.puzzling = pz;
    this.recordPuzzle(false);
    this.puzzling = keep;
  }

  /** Sets the puzzle on the board aside (see `parked`); nothing when no puzzle is on the board. */
  private parkPuzzle(): void {
    const pz = this.puzzling;
    if (!pz) return;
    if (this.sideline) this.exitSideline();
    this.retryCleanup?.();
    this.stopDemo();
    this.el.choices.hidden = true;
    this.thinking = false;
    this.parked = { session: pz, remarks: this.log.all.map((e) => ({ ply: e.ply, remark: e.remark })) };
    this.puzzling = undefined;
  }

  /** Brings the parked puzzle back where it was: the position after the moves found so far, and the coach's words. */
  private async continuePuzzle(): Promise<void> {
    if (this.puzzling) return this.showScreen('play');
    const parked = this.parked;
    const pz = parked?.session;
    const run = pz?.run;
    if (!parked || !pz || !run) return;
    this.parked = undefined;
    this.save(); // the game in progress stays as it is
    this.endLesson();
    this.endEndgame();
    ++this.gameId;
    this.waitingReply = false;
    this.reviewing?.abort?.abort();
    this.reviewing = undefined;
    this.puzzling = pz;
    this.mode = PUZZLE;
    void this.showCoach(pz.level);
    this.showScreen('play');
    this.railCurrent();
    if (pz.phase === 'solved' || run.solved) {
      await this.nextPuzzle();
      return;
    }
    // Rebuilt from the puzzle itself: a reply or an engine answer that was still on its way is not lost or doubled.
    const game = new Game(run.solverColor, run.puzzle.fen);
    game.play(run.firstMove);
    const found = run.solution.slice(0, run.index);
    for (const u of found) game.play(u);
    this.game = game;
    this.record = undefined;
    pz.line = [...found];
    pz.phase = 'solving';
    pz.hintStep = 0;
    this.coach = Promise.all([this.analyst, this.book]).then(([a, book]) => new Coach(a, pz.level, run.solverColor === 'white' ? 'w' : 'b', PUZZLE, book));
    this.nav.reset(game.moves.length);
    this.log.clear();
    for (const e of parked.remarks) if (e.ply <= game.moves.length) this.log.add(e.ply, e.remark);
    this.viewShapes = false;
    this.thinking = false;
    this.board.set({ orientation: run.solverColor, lastMove: undefined });
    this.board.setAutoShapes([]);
    this.sync();
    this.status('Welcome back. Your move.');
  }

  /** The bar under the board in a puzzle: what it is, and Skip / Back to puzzles. */
  private renderPuzzleBar(): void {
    const pz = this.puzzling;
    const bar = this.el['puzzle-bar'];
    bar.hidden = !pz || !!this.sideline;
    if (!pz) return;
    const p = pz.run?.puzzle;
    // In the coach's mix the theme is a clue, so it shows once the puzzle is solved; a theme you picked shows always.
    const mix = `${pz.level.coach.name}'s puzzles`;
    const what = pz.current && (pz.theme || pz.phase === 'solved') ? (pz.theme ? themeName(pz.current) : `${mix} · ${themeName(pz.current)}`) : mix;
    this.el['puzzle-text'].textContent = [what, p ? `rated ${p.rating}` : '', pz.solvedCount ? `${pz.solvedCount} solved` : ''].filter(Boolean).join(' · ');
    (this.el['puzzle-skip'] as HTMLButtonElement).disabled = pz.phase === 'intro';
    this.el['puzzle-skip'].hidden = pz.phase === 'solved'; // the card under the coach offers Next puzzle then
    this.el['puzzle-exit'].hidden = pz.phase === 'solved'; // and Back to puzzles
  }

  // --- Endgames (task 8.4, agreed Dec 2) ------------------------------------------------------------------------
  // Lichess Practice's endgame positions, played on the game screen against full-strength Stockfish. A position
  // with Lichess's line is watched first (Next), then played from the start. The coach says the goal, a move that
  // throws the goal away (with a takeback offer), stalemate, and at the end the moves against the tablebase's best.

  /** The Endgames screen: the coach row and the studies by group, or one study's positions. */
  private async renderEndgamesScreen(): Promise<void> {
    const box = this.el['endgames-list'];
    const note = this.el['endgames-note'];
    note.textContent = '';
    let data;
    try {
      data = await loadEndgames();
    } catch {
      note.textContent = 'The endgames could not be loaded. Check your connection and try again.';
      return;
    }
    const mine = this.settings.level;
    const chosen = levelInfo(this.puzzlePick || mine);
    const study = this.endgameView ? data.studies.find((s) => s.id === this.endgameView) : undefined;
    this.el['endgames-close'].textContent = study ? 'All endgames' : 'Back to Train';
    this.el['endgames-title'].textContent = study ? studyTitle(study) : 'Endgames';
    if (study) {
      const focus = this.tinted(document.createElement('section'), chosen);
      focus.className = 'p-focus';
      const intro = document.createElement('p');
      intro.className = 'p-say';
      intro.textContent = `From Lichess Practice, in its order. ${study.chapters.some((c) => c.line.length || c.demo?.length) ? 'A position marked “watch first” shows its line first (Lichess’s, or the tablebase’s best play), then you play it. ' : ''}Stockfish defends; the goal comes from the tablebase.`;
      const list = document.createElement('div');
      list.className = 'e-list';
      for (const c of study.chapters) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'e-item';
        b.dataset.echapter = c.id;
        const done = this.endgameSolved.has(c.id);
        b.innerHTML = '<span class="e-name"></span><span class="p-meta"></span>';
        b.querySelector('.e-name')!.textContent = `${done ? '✓ ' : ''}${c.name}`;
        b.querySelector('.p-meta')!.textContent = [c.goal === 'draw' ? 'Hold the draw' : c.goal === 'win' ? 'Win' : 'Play it out', `as ${c.side === 'white' ? 'White' : 'Black'}`, c.line.length || c.demo?.length ? 'watch first' : ''].filter(Boolean).join(' · ');
        list.append(b);
      }
      focus.append(intro, list);
      box.replaceChildren(focus);
      return;
    }
    const picker = this.coachPicker(chosen, mine, 'epick');
    const focus = this.tinted(document.createElement('section'), chosen);
    focus.className = 'p-focus';
    const hero = document.createElement('div');
    hero.className = 'p-hero';
    const who = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = `${chosen.coach.name} · about ${chosen.shownRating}`;
    const say = document.createElement('p');
    say.className = 'p-say';
    const next = TIER_STUDIES[chosen.level] ?? [];
    const names = data.studies.filter((s) => next.includes(s.id)).map(studyTitle);
    say.textContent = `Lichess Practice's endgames. At my level, start with ${listAnd(names)}.`;
    who.append(title, say);
    hero.append(coachFace(chosen, 'lg'), who);
    focus.append(hero);
    const groups: [string, string][] = [['mates', 'Checkmates'], ['pawns', 'Pawn endings'], ['rooks', 'Rook endings']];
    for (const [topic, name] of groups) {
      const h = document.createElement('h4');
      h.className = 'o-group';
      h.textContent = OPEN_TOPICS.has(topic) ? name : `${name} · coming later`;
      const tiles = document.createElement('div');
      tiles.className = 'p-themes';
      for (const s of data.studies.filter((x) => x.topic === topic)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'p-tile';
        b.dataset.estudy = s.id;
        b.disabled = !OPEN_TOPICS.has(topic);
        const solved = this.endgameSolved.count(s.chapters.map((c) => c.id));
        const bar = document.createElement('span');
        bar.className = 'p-bar';
        const fill = document.createElement('i');
        fill.style.width = `${(solved / s.chapters.length) * 100}%`;
        bar.append(fill);
        b.innerHTML = '<span class="p-name"></span>';
        b.querySelector('.p-name')!.textContent = studyTitle(s);
        const meta = document.createElement('span');
        meta.className = 'p-meta';
        meta.textContent = `${solved} / ${s.chapters.length} solved${next.includes(s.id) ? ` · ${chosen.coach.name}'s pick` : ''}`;
        b.append(bar, meta);
        if (next.includes(s.id)) b.classList.add('e-next');
        tiles.append(b);
      }
      focus.append(h, tiles);
    }
    box.replaceChildren(picker, focus);
  }

  private async onEndgamesClick(e: MouseEvent): Promise<void> {
    const t = e.target as HTMLElement;
    const pick = t.closest<HTMLElement>('[data-epick]');
    if (pick) {
      this.puzzlePick = this.openingPick = Number(pick.dataset.epick);
      this.keepPickerScroll(this.el['endgames-list'], () => this.renderEndgamesScreen());
      return this.screenCoach();
    }
    const st = t.closest<HTMLButtonElement>('[data-estudy]');
    if (st && !st.disabled) {
      this.endgameView = st.dataset.estudy;
      await this.renderEndgamesScreen();
      this.el['endgames-list'].scrollTop = 0;
      return;
    }
    const ch = t.closest<HTMLElement>('[data-echapter]');
    if (ch && this.endgameView) {
      const data = await loadEndgames();
      const study = data.studies.find((s) => s.id === this.endgameView);
      const chapter = study?.chapters.find((c) => c.id === ch.dataset.echapter);
      if (study && chapter) await this.startEndgame(study, chapter, levelInfo(this.puzzlePick || this.settings.level), true);
    }
  }

  /** Puts a position on the game screen: Lichess's line to watch first (when it has one and `watch`), else play. */
  private async startEndgame(study: EndgameStudy, chapter: EndgameChapter, level: Level, watch: boolean): Promise<void> {
    if (!this.endgame) this.save(); // the game in progress stays as it is, to come back to
    this.parkPuzzle();
    this.endLesson();
    this.endEndgame();
    this.reviewing?.abort?.abort();
    this.reviewing = undefined;
    if (this.sideline) this.exitSideline();
    const id = ++this.gameId;
    this.waitingReply = false;
    this.mode = ENDGAME;
    void this.showCoach(level);
    const fen = freshFen(chapter.fen);
    const line: string[] = [];
    const walk = new Chess(fen);
    for (const san of chapter.line) {
      const m = walk.move(san);
      line.push(m.from + m.to + (m.promotion ?? ''));
    }
    const lichess = line.length > 0;
    if (!lichess) line.push(...(chapter.demo ?? []));
    const eg: EndgameSession = { study, chapter, level, fen, line, lichess, phase: line.length && watch ? 'watch' : 'play', watched: 0, verdict: startVerdict(chapter.goal), hints: 0, hintStep: 0, takebacks: 0, failed: false, moves: 0 };
    this.endgame = eg;
    this.game = new Game(chapter.side, fen);
    this.record = undefined;
    this.coach = Promise.all([this.analyst, this.book]).then(([a, book]) => new Coach(a, level, chapter.side === 'white' ? 'w' : 'b', ENDGAME, book));
    this.nav.reset(0);
    this.log.clear();
    this.viewShapes = false;
    this.stopDemo();
    this.thinking = false;
    this.el.choices.hidden = true;
    this.board.set({ orientation: chapter.side, lastMove: undefined });
    this.board.setAutoShapes([]);
    this.showScreen('play');
    this.railCurrent();
    if (id !== this.gameId) return;
    if (eg.phase === 'watch') {
      this.sayWatchStart(eg);
      this.status(eg.lichess ? 'Watching Lichess’s line.' : 'Watching the best line.');
    } else this.sayGoal();
    this.sync();
  }

  /** Lichess's square marks and arrows of a position, in chessground's form (G green, R red, B blue, Y yellow). */
  private lichessShapes(ch: EndgameChapter): Shape[] {
    const brush = (c: string) => (({ G: 'green', R: 'red', B: 'blue', Y: 'yellow' }) as Record<string, Shape['brush']>)[c] ?? 'green';
    return [
      ...ch.shapes.squares.map((q) => ({ orig: q.square as Square, brush: brush(q.colour) })),
      ...ch.shapes.arrows.map((a) => ({ orig: a.from as Square, dest: a.to as Square, brush: brush(a.colour) })),
    ];
  }

  private sayGoal(): void {
    const eg = this.endgame;
    if (!eg) return;
    this.say({ kind: 'phase', text: goalWords(eg.study, eg.chapter), mood: 'thinking' });
    this.status(`${eg.chapter.side === 'white' ? 'White' : 'Black'} to move.`);
    if (!this.game.isPlayerTurn) void this.endgameReply(this.gameId);
  }

  /** The words before the first watched move: whose line it is, and how to step through it. */
  private sayWatchStart(eg: EndgameSession): void {
    const what = eg.lichess
      ? "Lichess Practice's line for this position"
      : `the best line, from the Lichess tablebase (perfect play with this few pieces)${eg.chapter.goal === 'draw' ? ': its first moves of the held draw' : eg.study.topic === 'pawns' ? ', up to the promotion' : ', to mate'}`;
    const marks = this.boxedSide(eg) ? " The green circles are the squares the king can still go to; red arrows show the squares each move takes away." : '';
    this.say({ kind: 'phase', text: `${eg.chapter.name}. First, watch ${what}: tap Next to step through it, Back to go back. Then it's your turn from the start.${marks}`, mood: 'neutral', shapes: eg.lichess ? this.lichessShapes(eg.chapter) : [] });
  }

  /** The side whose king is being mated, when the king's squares are worth marking (a mate to give). */
  private boxedSide(eg: EndgameSession): 'w' | 'b' | undefined {
    if (eg.study.topic !== 'mates' || eg.chapter.goal !== 'win') return undefined;
    return eg.chapter.side === 'white' ? 'b' : 'w';
  }

  /** Says the watched move just played (`fenBefore` → `uci`), with the king's squares in a mate. */
  private sayWatched(eg: EndgameSession, fenBefore: string, uci: string, san: string): void {
    const boxed = this.boxedSide(eg);
    const last = eg.watched === eg.line.length;
    let text = `${endgameMoveNumber(this.game.moves.length, eg.fen)}${san}.`;
    let shapes: Shape[] = [];
    const step = boxed ? boxStep(fenBefore, uci, boxed) : undefined;
    if (boxed && step) {
      const mate = new Chess(this.game.fen).isCheckmate();
      text += ` ${boxWords(step, boxed, this.game.fen.split(' ')[1] as 'w' | 'b', mate)}`;
      shapes = boxShapes(step) as Shape[];
    }
    if (last) text += ' That is the end of the line. Tap Next for your turn.';
    this.say({ kind: 'line', text, mood: 'neutral', shapes });
  }

  /** Back while watching: one move back (the board is set again from the start). */
  private endgameBack(): void {
    const eg = this.endgame;
    if (!eg || eg.phase !== 'watch' || eg.watched === 0) return;
    eg.watched--;
    const game = new Game(eg.chapter.side, eg.fen);
    for (const u of eg.line.slice(0, eg.watched)) game.play(u);
    this.game = game;
    this.nav.reset(game.moves.length);
    const last = game.lastMove;
    this.board.set({ lastMove: last ? [last.from, last.to] : undefined });
    // What was said about the later moves goes; the bubble and marks show this move's words again.
    this.log.truncate(eg.watched);
    const said = this.log.all.at(-1)?.remark;
    this.board.setAutoShapes(said ? remarkShapes(said) : []);
    this.renderBubble();
    this.sync();
  }

  /** Next while watching: the line's next move; after the last one, back to the start for your turn. */
  private endgameNext(): void {
    const eg = this.endgame;
    if (!eg || eg.phase !== 'watch') return;
    if (eg.watched < eg.line.length) {
      const before = this.game.fen;
      const uci = eg.line[eg.watched++];
      const m = this.played(this.game.play(uci));
      this.nav.reset(this.game.moves.length);
      this.sayWatched(eg, before, uci, m.san);
      this.sync();
      return;
    }
    eg.phase = 'play';
    this.game = new Game(eg.chapter.side, eg.fen);
    this.nav.reset(0);
    this.log.clear();
    this.board.set({ lastMove: undefined });
    this.board.setAutoShapes([]);
    this.say({ kind: 'phase', text: 'Your turn, from the start.', mood: 'neutral' });
    this.sayGoal();
    this.sync();
  }

  private async onEndgameMove(from: Square, to: Square): Promise<void> {
    const eg = this.endgame;
    if (!eg || eg.phase !== 'play') return;
    const id = this.gameId;
    let promotion = '';
    if (this.game.isPromotion(from, to)) {
      promotion = await this.askPromotion(this.game.playerColor);
      if (id !== this.gameId) return;
    }
    this.el.choices.hidden = true;
    eg.hintStep = 0;
    const fenBefore = this.game.fen;
    const move = this.played(this.game.play(from + to + promotion));
    eg.moves++;
    this.nav.reset(this.game.moves.length);
    this.board.setAutoShapes([]);
    this.el['bubble-box'].classList.add('stale');
    this.sync();
    this.markKingSquares(eg, fenBefore, from + to + promotion);
    if (this.game.result.over) return this.endgameOver();
    this.thinking = true;
    this.status('Thinking…');
    this.sync();
    const ev = await (await this.analyst).evaluate(this.game.fen, 1, ENDGAME_DEPTH);
    if (id !== this.gameId || this.endgame !== eg) return;
    // Scores are from the side to move (the engine now): the player's side is the negation.
    const v: EndgameVerdict = endgameVerdict(-ev.bestCp, ev.mateIn === undefined ? undefined : -ev.mateIn);
    const player = eg.chapter.side === 'white' ? 'w' : 'b';
    if (!eg.failed && slipped(eg.chapter.goal, eg.verdict, v)) {
      this.thinking = false;
      this.sync();
      this.say({ kind: 'mistake', text: slipWords(eg.chapter.goal, move.san, v), mood: 'concerned' });
      const choice = await this.askEndgame([['takeback', 'Take back', true], ['play', 'Play on', false]]);
      if (id !== this.gameId || this.endgame !== eg) return;
      if (choice === 'takeback') {
        eg.takebacks++;
        eg.moves--;
        this.game.takeback();
        this.nav.reset(this.game.moves.length);
        this.board.setAutoShapes([]);
        this.say({ kind: 'phase', text: 'Taken back. Try another move.', mood: 'neutral' });
        this.status('Your move. Try another one.');
        this.sync();
        return;
      }
      eg.failed = true;
      this.say({ kind: 'phase', text: 'Playing on: this try no longer counts as solved. Restart any time.', mood: 'neutral' });
    }
    if (v !== 'unclear') eg.verdict = v;
    if (!eg.failed && eg.chapter.goal === 'win' && wonByMaterial(eg.study, this.game.fen, player, v)) return this.endgameSolvedNow(false, false);
    if (!eg.failed && eg.chapter.goal === 'draw' && eg.moves >= HOLD_MOVES && v !== 'loss') return this.endgameSolvedNow(false, true);
    await this.endgameReply(id, ev.lines[0]?.pv[0]);
  }

  /** The engine's move (`uci` from the search just made, else a new one), then the player's turn. */
  private async endgameReply(id: number, uci?: string): Promise<void> {
    const eg = this.endgame;
    if (!eg) return;
    this.thinking = true;
    this.sync();
    const [best] = await Promise.all([uci ?? (await this.analyst).evaluate(this.game.fen, 1, ENDGAME_DEPTH).then((e) => e.lines[0]?.pv[0]), sleep(MIN_THINK_MS)]);
    if (id !== this.gameId || this.endgame !== eg || !best) return;
    const fenBefore = this.game.fen;
    this.played(this.game.play(best));
    this.nav.reset(this.game.moves.length);
    this.thinking = false;
    this.board.setAutoShapes([]);
    this.sync();
    this.markKingSquares(eg, fenBefore, best);
    if (this.game.result.over) return this.endgameOver();
    this.status('Your move.');
  }

  /** The game on the board ended: solved, or a fail with Take back / Try again. */
  private async endgameOver(): Promise<void> {
    const eg = this.endgame;
    if (!eg) return;
    const r = this.game.result;
    if (!r.over) return;
    this.thinking = false;
    const me = eg.chapter.side;
    const them = me === 'white' ? 'black' : 'white';
    const w = endWords(eg.chapter.goal, r.winner === me, r.winner === them, r.reason, this.game.turn);
    if (w.solved && !eg.failed) {
      this.say({ kind: 'praise', text: w.text, mood: 'pleased', cue: r.winner === me ? 'win' : undefined });
      return this.endgameSolvedNow(r.winner === me, eg.chapter.goal === 'draw');
    }
    eg.phase = 'done';
    this.say({ kind: 'phase', text: w.text, mood: 'concerned', cue: r.winner === them ? 'loss' : 'draw' });
    this.status('Over.');
    this.sync();
    const id = this.gameId;
    const choice = await this.askEndgame([['takeback', 'Take back', false], ['restart', 'Try again', true]]);
    if (id !== this.gameId || this.endgame !== eg) return;
    if (choice === 'restart') return void this.startEndgame(eg.study, eg.chapter, eg.level, false);
    eg.takebacks++;
    eg.phase = 'play';
    this.game.takeback();
    eg.moves = this.game.moves.filter((m) => m.color === this.game.playerColor).length;
    this.nav.reset(this.game.moves.length);
    this.status('Your move. Try another one.');
    this.sync();
  }

  /** The goal is met: recorded (clean when no hint and no takeback), and the way on. */
  private async endgameSolvedNow(mated: boolean, heldDraw: boolean): Promise<void> {
    const eg = this.endgame;
    if (!eg) return;
    eg.phase = 'done';
    this.thinking = false;
    const clean = !eg.hints && !eg.takebacks;
    this.endgameSolved.add(eg.chapter.id, clean);
    this.deck.record(endgameCardId(eg.chapter.id), clean);
    this.say({ kind: 'praise', text: endgameSolvedWords({ mated, moves: eg.moves, fastest: fastestMate(eg.chapter), clean, heldDraw }), mood: 'pleased' });
    this.setMood('pleased');
    this.status('Solved.');
    this.sync();
    const idx = eg.study.chapters.indexOf(eg.chapter);
    const next = eg.study.chapters[idx + 1];
    const id = this.gameId;
    const choice = await this.askEndgame(next ? [['list', 'All positions', false], ['next', 'Next position', true]] : [['list', 'All positions', true]]);
    if (id !== this.gameId || this.endgame !== eg) return;
    if (choice === 'next' && next) return void this.startEndgame(eg.study, next, eg.level, true);
    await this.exitEndgame();
  }

  /** Buttons under the coach; resolves with the tapped one's key. */
  private askEndgame(buttons: [string, string, boolean][]): Promise<string> {
    const box = this.el.choices;
    box.innerHTML = buttons.map(([k, label, primary]) => `<button data-choice="${k}"${primary ? ' class="primary"' : ''}>${label}</button>`).join('');
    box.hidden = false;
    return new Promise((resolve) => {
      box.onclick = (e) => {
        const c = (e.target as HTMLElement).closest<HTMLElement>('button')?.dataset.choice;
        if (!c) return;
        box.hidden = true;
        box.onclick = null;
        resolve(c);
      };
    });
  }

  /** Hints: first the square the engine's move starts from, then the move itself (counted: not a clean solve). */
  private async endgameHint(): Promise<void> {
    const eg = this.endgame;
    if (!eg || eg.phase !== 'play' || !this.game.isPlayerTurn || this.thinking) return;
    const id = this.gameId;
    const ply = this.game.moves.length;
    const ev = await (await this.analyst).evaluate(this.game.fen, 1, ENDGAME_DEPTH);
    if (id !== this.gameId || ply !== this.game.moves.length) return;
    const best = ev.lines[0]?.pv[0];
    if (!best) return;
    eg.hints++;
    const from = best.slice(0, 2) as Square;
    if (eg.hintStep === 0) {
      eg.hintStep = 1;
      this.say({ kind: 'hint', text: `The engine's move starts from ${from}.`, mood: 'thinking', shapes: [{ orig: from, brush: 'green' }] });
    } else {
      const san = new Chess(this.game.fen).move({ from, to: best.slice(2, 4), promotion: best[4] }).san;
      this.say({ kind: 'hint', text: `The engine plays ${san}.`, mood: 'thinking', shapes: [{ orig: from, dest: best.slice(2, 4) as Square, brush: 'green' }] });
    }
  }

  /** While the player plays a mate, with the setting on: the king's squares after a move (and what it took away). */
  private markKingSquares(eg: EndgameSession, fenBefore: string, uci: string): void {
    const boxed = this.boxedSide(eg);
    if (!boxed || !this.settings.kingSquares || eg.phase !== 'play') return;
    const step = boxStep(fenBefore, uci, boxed);
    if (step) this.board.setAutoShapes(boxShapes(step) as DrawShape[]);
  }

  /** The bar under the board in an endgame: the study and position, Next while watching, Restart, Back. */
  private renderEndgameBar(): void {
    const eg = this.endgame;
    const bar = this.el['endgame-bar'];
    bar.hidden = !eg;
    if (!eg) return;
    const pos = eg.study.chapters.indexOf(eg.chapter) + 1;
    this.el['endgame-text'].textContent = `${studyTitle(eg.study)} · ${eg.chapter.name} · ${pos} / ${eg.study.chapters.length}`;
    this.el['endgame-next'].hidden = eg.phase !== 'watch';
    this.el['endgame-back'].hidden = eg.phase !== 'watch';
    (this.el['endgame-back'] as HTMLButtonElement).disabled = eg.watched === 0;
    this.el['endgame-watch'].hidden = eg.phase === 'watch' || !eg.line.length;
    this.el['endgame-next'].textContent = eg.watched >= eg.line.length ? 'Your turn ›' : 'Next ›';
    (this.el['endgame-restart'] as HTMLButtonElement).disabled = this.thinking;
  }

  /** Back to the Endgames screen at this study; the game in progress comes back underneath. */
  private async exitEndgame(): Promise<void> {
    const eg = this.endgame;
    if (!eg) return;
    this.endgameView = eg.study.id;
    await this.backToGame();
    this.showScreen('endgames');
  }

  /** Stops the endgame on the board; nothing when there is none. */
  private endEndgame(): void {
    if (!this.endgame) return;
    this.endgame = undefined;
    this.el.choices.hidden = true;
    this.el.choices.onclick = null;
    this.thinking = false;
  }

  // --- Openings (task 6.2) ------------------------------------------------
  // The Openings tab (laid out like Puzzles): the coaches' faces, Continue, then the courses by side and by
  // what you face, with progress for the chosen coach. A course page: the intro from the data and every line
  // for that coach, most common first. A lesson is one line on the game screen: the defining and learned moves
  // play by themselves, the player's other moves are asked and checked against the course and the engine.

  /** The six coaches' faces in a row (yours marked); `attr` names the data attribute a tap sets. */
  private coachPicker(chosen: Level, mine: number, attr: string): HTMLElement {
    const picker = document.createElement('div');
    picker.className = 'p-picker';
    picker.setAttribute('role', 'group');
    picker.setAttribute('aria-label', 'Coaches');
    for (const l of LEVELS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'p-pick';
      b.dataset[attr] = String(l.level);
      b.setAttribute('aria-pressed', String(l.level === chosen.level));
      b.setAttribute('aria-label', `${l.coach.name}, about ${l.shownRating}${l.level === mine ? ', your coach' : ''}`);
      const name = document.createElement('span');
      name.className = 'p-pick-name';
      setCoachName(name, l, l.level === mine ? ' ★' : '');
      b.append(coachFace(l, 'sm'), name);
      picker.append(b);
    }
    return picker;
  }

  /**
   * A tab rebuilds its coach row when a coach is picked, which would scroll the row back to the start (the user,
   * on a phone): keep the row where it was and bring the chosen coach fully into view.
   */
  private keepPickerScroll(box: HTMLElement, render: () => void | Promise<void>): void {
    const left = box.querySelector<HTMLElement>('.p-picker')?.scrollLeft ?? 0;
    const done = render();
    if (done) return void done.then(() => this.restorePicker(box, left));
    this.restorePicker(box, left);
  }

  private restorePicker(box: HTMLElement, left: number): void {
    const row = box.querySelector<HTMLElement>('.p-picker');
    if (!row) return;
    row.scrollLeft = left;
    const on = row.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!on) return;
    const r = row.getBoundingClientRect();
    const b = on.getBoundingClientRect();
    if (b.left < r.left) row.scrollLeft -= r.left - b.left + 8;
    else if (b.right > r.right) row.scrollLeft += b.right - r.right + 8;
  }

  /** A panel in a coach's accent, without switching the page's theme. */
  private tinted(el: HTMLElement, l: Level): HTMLElement {
    void fetchTheme(l.theme).then((t) => {
      el.style.setProperty('--p-accent', t.theme.coach.accent);
      el.style.setProperty('--p-soft', t.theme.coach.accentSoft ?? t.theme.coach.accent);
    }).catch(() => undefined);
    return el;
  }

  private pieceUrl = (code: string) => `${this.loaded.base}${this.loaded.theme.pieces.folder}/${code}.${this.loaded.theme.pieces.format}`;

  private progressBar(done: number, total: number): HTMLElement {
    const bar = document.createElement('span');
    bar.className = 'p-bar';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(total));
    bar.setAttribute('aria-valuenow', String(done));
    const fill = document.createElement('i');
    fill.style.width = `${total ? (Math.min(done, total) / total) * 100 : 0}%`;
    bar.append(fill);
    return bar;
  }

  private renderOpeningsScreen(): void | Promise<void> {
    this.el['openings-note'].textContent = '';
    if (this.openingView) return this.renderCoursePage(this.openingView);
    this.el['openings-title'].textContent = 'Openings';
    this.el['openings-close'].textContent = 'Back to Train';
    const box = this.el['openings-list'];
    const mine = this.settings.level;
    const chosen = levelInfo(this.openingPick || mine);
    const picker = this.coachPicker(chosen, mine, 'opick');

    const focus = this.tinted(document.createElement('section'), chosen);
    focus.className = 'p-focus';
    const hero = document.createElement('div');
    hero.className = 'p-hero';
    const who = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = `${chosen.coach.name} · about ${chosen.shownRating}`;
    const say = document.createElement('p');
    say.className = 'p-say';
    setPhrased(say, 'Pick an opening. I teach the replies players at my level play most, from Lichess games.', fixedLine(chosen.coach.id, 'openingsTab'), !!this.settings.plain);
    who.append(title, say);
    hero.append(coachFace(chosen, 'lg'), who);
    focus.append(hero);
    // Drill (task 6.3): the moves due over every course this coach teaches.
    const over = this.drillOverview(chosen.level);
    const drill = document.createElement('div');
    drill.className = 'o-drill';
    const dtext = document.createElement('span');
    dtext.className = 'p-meta';
    if (over.known) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = over.due ? 'primary' : '';
      b.dataset.odrill = 'tab';
      b.textContent = 'Drill';
      dtext.textContent = over.due ? `${over.due} move${over.due === 1 ? '' : 's'} due for review` : `Nothing due right now · ${over.known} move${over.known === 1 ? '' : 's'} learned`;
      drill.append(b, dtext);
    } else {
      dtext.textContent = 'Learn the moves, then drill them here: they come back for review after 1, 3, 7, 14 and 30 days.';
      drill.append(dtext);
    }
    focus.append(drill);

    const metas = new Map<string, HTMLElement>();
    const boards = new Map<string, HTMLElement>();
    // Three levels, each its own look (user's pick, Nov 29): the side as a big header with its king,
    // each first move in a box with the coach's accent bar, a reply sub-group under a muted label and a divider.
    CATALOG.forEach((side, si) => {
      const sec = document.createElement('section');
      sec.className = 'o-sidebox';
      const h = document.createElement('h3');
      h.className = 'o-side';
      const king = document.createElement('img');
      king.alt = '';
      king.src = this.pieceUrl(si === 0 ? 'wK' : 'bK');
      h.append(king, side.title);
      sec.append(h);
      focus.append(sec);
      for (const g of side.groups) {
        const gbox = document.createElement('div');
        gbox.className = 'o-groupbox';
        sec.append(gbox);
        const gh = document.createElement('h4');
        gh.className = 'o-group';
        // A group folds away from its heading (the user's request); the choice is kept in the settings.
        const key = `${si === 0 ? 'w' : 'b'} ${g.title}`;
        const fold = document.createElement('button');
        fold.type = 'button';
        fold.className = 'o-fold';
        fold.textContent = g.title;
        const closed = () => (this.settings.collapsed ?? []).includes(key);
        const show = () => {
          gbox.classList.toggle('collapsed', closed());
          fold.setAttribute('aria-expanded', String(!closed()));
        };
        fold.addEventListener('click', () => {
          const set = new Set(this.settings.collapsed ?? []);
          if (!set.delete(key)) set.add(key);
          this.settings.collapsed = [...set];
          saveSettings(this.settings);
          show();
        });
        show();
        gh.append(fold);
        gbox.append(gh);
        for (const row of g.rows) {
          if (row.hidden) continue;
          if (row.label) {
            const p = document.createElement('p');
            p.className = 'o-row-label';
            p.textContent = row.label;
            if (row.note) {
              const n = document.createElement('span');
              n.textContent = ` ${row.note}`;
              p.append(n);
            }
            gbox.append(p);
          }
          const grid = document.createElement('div');
          grid.className = 'o-cards';
          for (const c of row.courses) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'o-card';
            b.dataset.course = c.id;
            const board = document.createElement('span');
            board.className = 'o-mini';
            const name = document.createElement('span');
            name.className = 'p-name';
            name.textContent = c.title;
            const meta = document.createElement('span');
            meta.className = 'p-meta';
            meta.textContent = ' ';
            const text = document.createElement('span');
            text.className = 'o-card-text';
            text.append(name, this.progressBar(0, 1), meta);
            b.append(board, text);
            metas.set(c.id, meta);
            boards.set(c.id, board);
            grid.append(b);
          }
          gbox.append(grid);
        }
      }
    });

    const cur = this.openingProgress.current;
    const parts: HTMLElement[] = [];
    if (cur) {
      const cont = document.createElement('button');
      cont.type = 'button';
      cont.className = 'p-continue';
      cont.dataset.ocontinue = '1';
      cont.innerHTML = '<strong>Continue learning</strong><span></span>';
      cont.lastElementChild!.textContent = `${courseTitle(cur.course)} · ${levelInfo(cur.tier).coach.name}`;
      parts.push(cont);
    }
    box.replaceChildren(...parts, picker, focus);

    void loadIndex().then((index) => {
      for (const [id, meta] of metas) {
        const c = index.get(id);
        if (!c) continue;
        const total = c.playerNodes[chosen.level - 1] ?? 0;
        const done = Math.min(total, this.openingProgress.countFor(id, chosen.level));
        const due = this.drillDeck(id, chosen.level).due.size;
        meta.textContent = (done >= total && total ? `All ${total} moves learned ✓` : `${done} / ${total} moves learned`) + (due ? ` · ${due} due` : '');
        const card = meta.closest('button')!;
        card.querySelector('.p-bar')!.replaceWith(this.progressBar(done, total));
        card.setAttribute('aria-label', `${courseTitle(id)}: ${meta.textContent} with ${chosen.coach.name}`);
        boards.get(id)!.replaceChildren(miniBoard(c.startFen, c.side, this.pieceUrl));
      }
    }).catch(() => {
      this.el['openings-note'].textContent = 'The courses could not be loaded. Check your connection and try again.';
    });
  }

  /** A course page: the intro, then every line for the chosen coach (most common first), each to (re)play. */
  private async renderCoursePage(id: string): Promise<void> {
    this.el['openings-title'].textContent = courseTitle(id);
    this.el['openings-close'].textContent = 'All openings';
    const box = this.el['openings-list'];
    let tree: CourseTree;
    let book: OpeningBook | undefined;
    try {
      [tree, book] = await Promise.all([loadCourse(id), loadOpeningBook().catch(() => undefined)]);
    } catch {
      this.el['openings-note'].textContent = 'This course could not be loaded. Check your connection and try again.';
      return;
    }
    if (this.openingView !== id) return;
    const mine = this.settings.level;
    const chosen = levelInfo(this.openingPick || mine);
    const tier = chosen.level;
    const learned = (k: string) => this.openingProgress.isLearned(id, k);
    const lines = courseLines(tree, tier);
    // "Next" marks the line Learn opens (the route: the most common reply at each fork), not the most reached one.
    const status: LineStatus[] = lineStatuses(tree, lines, learned).map((st) => (st === 'next' ? 'new' : st));
    const leaf = routeLeaf(tree, tier, learned);
    const nextAt = leaf ? lines.findIndex((l) => l.key === pathKey(tree, leaf)) : -1;
    if (nextAt >= 0 && status[nextAt] !== 'learned') status[nextAt] = 'next';
    const total = new Set(lines.flatMap((l) => quizNodes(l).map((n) => n.id))).size;
    const done = Math.min(total, this.openingProgress.countFor(id, tier));

    const focus = this.tinted(document.createElement('section'), chosen);
    focus.className = 'p-focus';
    const hero = document.createElement('div');
    hero.className = 'p-hero';
    const who = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = `With ${chosen.coach.name} · about ${chosen.shownRating}`;
    const say = document.createElement('p');
    say.className = 'p-say';
    say.textContent = introWords(tree, tier);
    who.append(title, say);
    hero.append(coachFace(chosen, 'lg'), who);
    const prog = document.createElement('div');
    prog.className = 'o-progress';
    const meta = document.createElement('span');
    meta.className = 'p-meta';
    meta.textContent = `${done} / ${total} moves learned · ${lines.length} lines`;
    prog.append(this.progressBar(done, total), meta);
    // Learn opens the course as a tree at the route's next question (task 6.6); a line below opens it at that line.
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'primary p-start';
    go.dataset.oline = '';
    go.textContent = status.includes('next') ? (done ? 'Continue learning' : 'Start learning') : 'Explore the course';
    focus.append(hero, prog, go);
    const deck = this.drillDeck(id, tier);
    if (deck.keys.length) {
      const dr = document.createElement('button');
      dr.type = 'button';
      dr.className = 'p-start';
      dr.dataset.odrill = 'course';
      dr.textContent = deck.due.size ? `Drill · ${deck.due.size} due` : 'Drill (nothing due)';
      focus.append(dr);
    }
    // A real game from move 1: the coach answers with the course's replies, then plays on as usual (6.5).
    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'p-start';
    play.dataset.oplay = '1';
    play.textContent = 'Play a game with it';
    focus.append(play);

    // Moves after the defining ones, numbered from where the course starts.
    let start = tree.nodes[0];
    for (let i = 0; i < tree.defining.length; i++) start = tree.nodes[start.children.find((c) => tree.nodes[c].defining)!];
    const list = document.createElement('ol');
    list.className = 'o-lines';
    lines.forEach((l, i) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `o-line ${status[i]}`;
      b.dataset.oline = l.key;
      // "Line 2 · Queen's Gambit Accepted": the Lichess name the line reaches, or just its number.
      const named = book?.nameBeyond(start.fen, l.nodes.slice(tree.defining.length).map((n) => n.fen));
      const name = document.createElement('span');
      name.className = 'o-name';
      name.textContent = named ? `Line ${i + 1} · ${named}` : `Line ${i + 1}`;
      const moves = document.createElement('span');
      moves.className = 'o-moves';
      moves.textContent = lineText(start.fen, l.nodes.slice(tree.defining.length).map((n) => n.san));
      const tags = document.createElement('span');
      tags.className = 'o-tags';
      const share = document.createElement('span');
      share.textContent = `${l.reach >= 0.01 ? Math.round(l.reach * 100) : '<1'}% of games`;
      tags.append(share);
      const chip = (text: string, cls: string) => {
        const c = document.createElement('span');
        c.className = `o-chip ${cls}`;
        c.textContent = text;
        tags.append(c);
      };
      if (status[i] === 'learned') chip('Learned ✓', 'learned');
      if (status[i] === 'next') chip('Next', 'next');
      if (l.trap) chip('Trap', 'trap');
      b.append(name, moves, tags);
      b.setAttribute('aria-label', `${name.textContent}: ${moves.textContent}. ${[...tags.children].map((c) => c.textContent).join(', ')}`);
      li.append(b);
      list.append(li);
    });
    const head = document.createElement('h4');
    head.className = 'o-group';
    head.textContent = 'Every line, most common first (tap one to open the tree there)';
    box.replaceChildren(this.coachPicker(chosen, mine, 'opick'), focus, head, list);
  }

  private onOpeningsClick(e: MouseEvent): void {
    const t = e.target as HTMLElement;
    const pick = t.closest<HTMLElement>('[data-opick]');
    if (pick) {
      this.openingPick = Number(pick.dataset.opick);
      this.keepPickerScroll(this.el['openings-list'], () => this.renderOpeningsScreen());
      return this.screenCoach();
    }
    if (t.closest('[data-ocontinue]')) return void this.continueLesson();
    if (t.closest('[data-oplay]') && this.openingView) return void this.askCourseGame(this.openingView, levelInfo(this.openingPick || this.settings.level).level);
    const drill = t.closest<HTMLElement>('[data-odrill]');
    if (drill) {
      const tier = levelInfo(this.openingPick || this.settings.level).level;
      return void this.startDrill(drill.dataset.odrill === 'course' ? this.openingView : undefined, tier, drill.dataset.odrill === 'course' ? 'course' : 'tab');
    }
    const course = t.closest<HTMLElement>('[data-course]');
    if (course) {
      this.openingView = course.dataset.course;
      this.renderOpeningsScreen();
      this.el['openings-screen'].scrollTop = 0;
      return;
    }
    const line = t.closest<HTMLElement>('[data-oline]');
    if (line && this.openingView) void this.startLesson(this.openingView, levelInfo(this.openingPick || this.settings.level).level, line.dataset.oline);
  }

  private async continueLesson(): Promise<void> {
    const cur = this.openingProgress.current;
    if (!cur) return;
    const ls = this.lesson;
    // The lesson still on the board is kept only while a question of yours waits there; after a finished line
    // (or anywhere else) it opens again at the next move to learn, not where you left it (the user's report).
    const cn = ls?.course && this.sideline ? this.courseAt(ls, this.sideline.cursor) : undefined;
    if (ls?.course && ls.tree.id === cur.course && ls.level.level === cur.tier && cn && this.courseQuestion(ls, cn)) return this.showScreen('play');
    await this.startLesson(cur.course, cur.tier, cur.line, true);
  }

  // --- Learn: the course as one tree in the Lines chart (task 6.6, STATE decision 61) ------------------
  // The course opens in the sideline screen at the end of its defining moves. Their replies are the options
  // at the cursor, with their shares; your move is asked with no option shown (the goal first). › follows
  // the coach's route (the most common branch with a move of yours to learn, then back to the nearest fork
  // with one left); any move can be tapped instead. A wrong move is a real Line to step into; a move off the
  // course turns it into an ordinary sideline. Ratings come from the course file, so nothing is searched
  // unless the engine's moves are asked for.

  /** Opens a course as a tree with a coach: at the route's next question, or at a line of the course page (`lineKey`). */
  private async startLesson(courseId: string, tier: number, lineKey?: string, resume = false): Promise<void> {
    let tree: CourseTree;
    try {
      tree = await loadCourse(courseId);
    } catch {
      this.el['openings-note'].textContent = 'This course could not be loaded. Check your connection and try again.';
      return;
    }
    const level = levelInfo(tier);
    const lines = courseLines(tree, tier);
    if (!lines.length) return;
    const start = tree.nodes[0];
    const run: CourseRun = { start, nodeOf: new Map(), shapes: new Map(), asks: new Map(), leftSaid: false, ask: new Map(), about: new Map(), seen: new Set() };
    const ls: LessonSession = { tree, level, lines, line: lines[0], steps: [], index: 0, practice: false, phase: 'auto', hintStep: 0, learnedNow: 0, found: 0, asked: 0, course: run };
    this.lessonOnBoard(ls);
    this.openingView = courseId;
    this.thinking = false;
    const learned = this.courseLearned(ls);
    const point = openingPoint(tree, tier, learned, lineKey || undefined, resume);
    // The first visit to a course starts at the start position, so › walks the defining moves (shown with a
    // sentence each, never asked); later visits open at the route's next question, the defining moves one tap back.
    const first = !lineKey && !Object.keys(this.openingProgress.learned(courseId)).length;
    // The course page already gave the intro: here one line on what to do (Next is the button under the coach).
    const intro = first
      ? `Tap Next to see how the ${tree.opening} starts. Their replies are the dashed moves in the chart; when it is your move, find it on the board.`
      : `The ${tree.opening}. Tap any move in the chart, or Next to follow me.`;
    void this.openSideline(start.fen, intro, 0, [], true);
    const sl = this.sideline;
    if (!sl) return;
    let node = sl.root;
    let at = sl.root;
    for (const n of pathTo(tree, point)) {
      node = this.openCourseNode(ls, node, n, 'shown');
      if (!first) at = node;
    }
    sl.goto(at);
    this.say({ kind: 'phase', text: introWords(tree, tier), mood: 'neutral', cue: 'lessonStart' });
    this.cursorMoved(sl);
  }

  /** Whether a move of the course is done for this visit: learned, or found with help just now (it comes back next time). */
  private courseLearned(ls: LessonSession): (key: string) => boolean {
    return (k) => this.openingProgress.isLearned(ls.tree.id, k) || !!ls.course?.seen.has(k);
  }

  /** The course node at a move of the chart: one opened as the course's, or the fork; undefined off the course. */
  private courseAt(ls: LessonSession | undefined, node: LineNode): CourseNode | undefined {
    const run = ls?.course;
    const sl = this.sideline;
    if (!run || !sl) return undefined;
    return run.nodeOf.get(node.id) ?? (node === sl.root ? run.start : undefined);
  }

  /** The move of yours asked after `cn`: the course's next move when it is yours, not defining and not learned yet. */
  private courseQuestion(ls: LessonSession, cn: CourseNode): CourseNode | undefined {
    if (toMove(ls.tree, cn, ls.level.level) !== 'player') return undefined;
    const mine = childrenAt(ls.tree, cn, ls.level.level)[0];
    return mine.defining || this.courseLearned(ls)(pathKey(ls.tree, mine)) ? undefined : mine;
  }

  /** What comes after `cn`, in words (and drawn into `shapes`): your move asked with its goal, their replies, or the end of a branch. */
  private courseNext(ls: LessonSession, cn: CourseNode, shapes: DrawShape[]): string {
    const { tree } = ls;
    const tier = ls.level.level;
    const who = toMove(tree, cn, tier);
    if (who === 'player') {
      const mine = childrenAt(tree, cn, tier)[0];
      if (mine.defining) return 'Tap › for the next move.';
      if (this.courseLearned(ls)(pathKey(tree, mine))) return 'You know your answer here: tap › to see it.';
      shapes.push(...goalShapes(cn.fen, mine).map(ideaDraw));
      return goalQuestion(cn.fen, mine); // a trap's own words already say to punish it
    }
    if (who === 'opponent') return childrenAt(tree, cn, tier).some((c) => c.defining) ? 'Tap › for the next move.' : 'Their replies are the dashed moves: tap one, or › for the most common.';
    // The line's name at its end, as on the course page, so the name sticks to the moves (the user's request).
    const name = this.lineName(tree, cn);
    const end = name ? `That's the end of this line: the ${name}.` : "That's the end of this line.";
    if (!nearestOpenFork(tree, cn, tier, this.courseLearned(ls))) return `${end} You know every line of this course with me now. Drill keeps them fresh; a stronger coach adds more.`;
    return `${end} Tap › for the next one.`;
  }

  /** The Lichess name a course line reaches past the course's defining moves (as on the course page), if any. */
  private lineName(tree: CourseTree, cn: CourseNode): string | undefined {
    const path = pathTo(tree, cn);
    const d = tree.defining.length;
    if (path.length <= d) return undefined;
    const startFen = d ? path[d - 1].fen : tree.nodes[0].fen;
    return this.bookNow?.nameBeyond(startFen, path.slice(d).map((n) => n.fen));
  }

  /** Opens a move of the course from `parent` (or finds it open), with its words: `found` when the player just played it. */
  private openCourseNode(ls: LessonSession, parent: LineNode, cn: CourseNode, how: 'shown' | 'found'): LineNode {
    const run = ls.course!;
    const sl = this.sideline!;
    const { tree } = ls;
    const tier = ls.level.level;
    const ln = sl.open(parent, cn.uci, 'course', courseRating(cn));
    run.nodeOf.set(ln.id, cn);
    const share = cn.who === 'opponent' && !cn.defining ? (shareAt(cn, tier) ?? undefined) : undefined;
    ln.course = { share, trap: cn.trap, learned: cn.who === 'player' && this.courseLearned(ls)(pathKey(tree, cn)), end: toMove(tree, cn, tier) === 'end' };
    if (how === 'found' || !ln.notes.length) this.courseWords(ls, parent, ln, cn, how);
    return ln;
  }

  /** The coach's words at a course move, and what the board draws there. A move of yours found without help is learned. */
  private courseWords(ls: LessonSession, parent: LineNode, ln: LineNode, cn: CourseNode, how: 'shown' | 'found'): void {
    const run = ls.course!;
    const { tree } = ls;
    const tier = ls.level.level;
    const to = cn.uci.slice(2, 4) as Square;
    const shapes: DrawShape[] = [];
    let text: string;
    ln.phrase = undefined;
    if (cn.who === 'opponent') {
      text = replyWords(tree, cn, tier);
      shapes.push(...tagShapes(shownTags(cn, tier), to, cn.fen, 'red').map(ideaDraw));
    } else if (how === 'shown') {
      text = shownWords(tree, { node: cn }, tier);
      shapes.push(...tagShapes(shownTags(cn, tier), to, cn.fen, 'green').map(ideaDraw));
    } else {
      const prev = tree.nodes[cn.parent];
      const key = pathKey(tree, cn);
      const ask = run.asks.get(parent.id);
      const hinted = !!ask && (ask.hint > 0 || ask.shown);
      const idea = foundSentence(cn.tags, tier);
      text = `Right: ${nodeLabel(tree, cn)}.${idea ? ` ${idea}` : ''}`;
      const punish = prev.trap ? punishWords(tree, prev, cn) : '';
      if (punish) text += ` ${punish}`;
      else if (!prev.trap && tier >= 4) {
        const more = lineAfterReply(prev, cn, tier >= 6 ? 4 : 2);
        if (more) text += ` The engine's line goes on ${more}.`;
      }
      // A defining move is the course's name, not something to learn: it is never a card.
      if (!cn.defining && !this.openingProgress.isLearned(tree.id, key)) {
        if (!hinted) {
          this.openingProgress.learn(tree.id, key, tier, cn.tier);
          this.deck.add(openingCardId(tree.id, key));
          ls.learnedNow++;
          ln.course = { ...ln.course, learned: true };
          ln.phrase = this.voice.next(this.boardCoach?.coach.id ?? '', 'lessonRight', { plain: this.settings.plain });
        } else {
          run.seen.add(key);
          text += ask!.shown ? ' I showed you this one, so it comes back next time.' : ' You had a hint, so this move comes back next time.';
        }
      }
      shapes.push(...tagShapes(foundTags(cn.tags, tier), to, cn.fen, 'green').map(ideaDraw), ...defends(prev.fen, cn.uci).map((p) => ({ orig: p.square as Key, brush: 'green' })));
    }
    const next = this.courseNext(ls, cn, shapes);
    if (this.courseQuestion(ls, cn)) {
      // The question first: on a phone the bubble shows about three lines, and the goal is what the player needs.
      run.ask.set(ln.id, next);
      run.about.set(ln.id, text);
      ln.notes = [next, text];
    } else ln.notes = [`${text} ${next}`.trim()];
    run.shapes.set(ln.id, shapes);
  }

  /** A move on the board at a course move: the course's (found, or their reply), a wrong move of yours, or a move off the course. */
  private async courseMove(ls: LessonSession, sl: LineTree, uci: string): Promise<void> {
    const run = ls.course!;
    const { tree } = ls;
    const tier = ls.level.level;
    const at = sl.cursor;
    const cn = this.courseAt(ls, at)!;
    const child = courseChild(tree, cn, tier, uci);
    if (child) {
      if (at.course?.missed) at.course = { ...at.course, missed: undefined };
      const ln = this.openCourseNode(ls, at, child, child.who === 'player' ? 'found' : 'shown');
      sl.goto(ln);
      this.sound.board(ln.san);
      return this.cursorMoved(sl);
    }
    if (!sl.canOpen(at, uci)) {
      this.status('That is as many Lines as fit on one chart. Remove a move, or go back to the course.');
      return this.sync();
    }
    const who = toMove(tree, cn, tier);
    const ln = sl.open(at, uci, 'you');
    if (who === 'player') {
      // Not the course move: a red cross on the piece and in the chart, and the coach looks concerned.
      ln.course = { wrong: true };
      run.shapes.set(ln.id, [badgeShape(uci.slice(2, 4), '✗', MARK_COLOUR.bad)]);
    }
    sl.goto(ln);
    this.sound.board(ln.san);
    this.cursorMoved(sl);
    let pre: string;
    if (who === 'player') {
      // Not the course move: what it does against what was needed; the question is asked again at the move before.
      const mine = childrenAt(tree, cn, tier)[0];
      const ask = run.asks.get(at.id) ?? { tries: 0, shown: false, hint: 0 };
      ask.tries++;
      run.asks.set(at.id, ask);
      const previous = cn.parent >= 0 ? { to: cn.uci.slice(2, 4) as Square, captured: cn.san.includes('x') } : undefined;
      pre = compareWords(at.fen, uci, mine, tier, previous);
      const shapes = (run.shapes.get(at.id) ?? []).filter((s) => s.brush !== 'green');
      let again: string;
      if (ask.tries >= 2 || ask.shown) {
        ask.shown = true;
        const idea = foundSentence(mine.tags, tier);
        again = `This course plays ${nodeLabel(tree, mine)}.${idea ? ` ${idea}` : ''} Play it on the board.`;
        shapes.push({ orig: mine.uci.slice(0, 2) as Key, dest: mine.uci.slice(2, 4) as Key, brush: 'green' });
      } else again = `Try again. ${goalQuestion(cn.fen, mine)}`;
      run.ask.set(at.id, again);
      // The move is taken back by itself: the question shows again, its reason under it. Its Line stays in the chart.
      at.notes = [again, pre, run.about.get(at.id) ?? ''].filter(Boolean);
      at.course = { ...at.course, missed: ln.san };
      run.shapes.set(at.id, shapes);
      ln.notes = [pre]; // the reason at once, while the engine's note on the move is still coming
      this.sync();
      setTimeout(() => {
        if (this.sideline !== sl || sl.cursor !== ln) return;
        sl.goto(at);
        this.cursorMoved(sl);
      }, 1000);
    } else {
      pre = who === 'opponent' ? 'That is not in this course: few players at this level play it here.' : 'The course ends here.';
      if (!run.leftSaid) {
        run.leftSaid = true;
        pre += " We've left the course, so from here it's an ordinary sideline.";
      }
    }
    await this.noteFor(sl, ln, true);
    ln.notes = [pre, ...ln.notes];
    if (this.sideline === sl) this.sync();
  }

  /** › at a course move: the route's next move (your known answer, their most common reply to learn), or back to the nearest open fork. */
  private courseForward(ls: LessonSession, sl: LineTree, cn: CourseNode): void {
    const { tree } = ls;
    const tier = ls.level.level;
    const learned = this.courseLearned(ls);
    const cur = sl.cursor;
    const go = (ln: LineNode) => {
      sl.goto(ln);
      this.sound.board(ln.san);
      this.cursorMoved(sl);
    };
    const who = toMove(tree, cn, tier);
    if (who === 'player') {
      const mine = childrenAt(tree, cn, tier)[0];
      const open = cur.kids.find((k) => k.uci === mine.uci);
      if (open) return go(open);
      if (mine.defining || learned(pathKey(tree, mine))) return go(this.openCourseNode(ls, cur, mine, 'shown'));
      return void this.status('Your move: find it on the board, or tap Hint.');
    }
    if (who === 'opponent') {
      const pref = sl.nextOf(cur);
      if (pref && ls.course!.nodeOf.has(pref.id)) return go(pref);
      const reply = routeReply(tree, cn, tier, learned) ?? repliesByShare(tree, cn, tier)[0];
      return go(this.openCourseNode(ls, cur, reply, 'shown'));
    }
    const back = nearestOpenFork(tree, cn, tier, learned);
    if (!back) return void this.status('You know every line of this course with me.');
    let forkLn: LineNode = sl.root;
    for (let n: LineNode | undefined = cur; n; n = n.parent) {
      if (this.courseAt(ls, n) === back.fork) {
        forkLn = n;
        break;
      }
    }
    // Back to the fork a move at a time (the user's request: see where the next line leaves this one), then on.
    void this.rewindTo(sl, forkLn).then((ok) => {
      if (!ok || this.lesson !== ls) return;
      if (back.reply.who === 'player') return this.cursorMoved(sl);
      const ln = this.openCourseNode(ls, forkLn, back.reply, 'shown');
      const words = backToForkWords(tree, back.fork);
      // At a question the question stays first; "Back to …" goes in front of the words on their move.
      const at = ln.notes.length > 1 ? 1 : 0;
      if (!ln.notes.some((n) => n.startsWith('Back to'))) ln.notes = ln.notes.map((n, i) => (i === at ? `${words} ${n}` : n));
      go(ln);
    });
  }

  /** The options at a course move: their replies (with shares), or your move once it is learned (never before: that is the question). */
  private courseOptions(ls: LessonSession, cn: CourseNode): Option[] {
    const { tree } = ls;
    const tier = ls.level.level;
    const opt = (c: CourseNode, mark: Option['course']): Option => ({ uci: c.uci, san: c.san, ...courseRating(c), course: mark });
    const who = toMove(tree, cn, tier);
    if (who === 'opponent') return repliesByShare(tree, cn, tier).map((c) => opt(c, { share: shareAt(c, tier) ?? undefined, trap: c.trap }));
    if (who === 'player') {
      const mine = childrenAt(tree, cn, tier)[0];
      if (mine.defining) return [opt(mine, {})];
      return this.courseLearned(ls)(pathKey(tree, mine)) ? [opt(mine, { learned: true })] : [];
    }
    return [];
  }

  /** Hint at a question of the course: the piece first (a ring), then the move (an arrow). It is then not learned this time. */
  private courseHint(): void {
    const ls = this.lesson;
    const sl = this.sideline;
    if (!ls?.course || !sl) return;
    const cn = this.courseAt(ls, sl.cursor);
    if (!cn || toMove(ls.tree, cn, ls.level.level) !== 'player') return;
    const run = ls.course;
    const mine = childrenAt(ls.tree, cn, ls.level.level)[0];
    const ask = run.asks.get(sl.cursor.id) ?? { tries: 0, shown: false, hint: 0 };
    ask.hint = Math.min(ask.hint + 1, 2);
    run.asks.set(sl.cursor.id, ask);
    const from = mine.uci.slice(0, 2) as Square;
    const p = new Chess(cn.fen).get(from);
    const shapes = (run.shapes.get(sl.cursor.id) ?? []).filter((s) => s.brush !== 'green');
    let text: string;
    if (ask.hint === 1 && p) {
      text = `The piece to move is your ${PIECE_NAME[p.type]} on ${from}.`;
      shapes.push({ orig: from as Key, brush: 'green' });
    } else {
      ask.hint = 2;
      text = `This course plays ${nodeLabel(ls.tree, mine)}. Play it on the board.`;
      shapes.push({ orig: from as Key, dest: mine.uci.slice(2, 4) as Key, brush: 'green' });
    }
    sl.cursor.notes = [run.ask.get(sl.cursor.id) ?? '', text, run.about.get(sl.cursor.id) ?? ''].filter(Boolean);
    run.shapes.set(sl.cursor.id, shapes);
    this.renderSideline();
  }

  /** Puts a lesson or drill on the board from the start position (the game in progress waits in storage). Returns its token. */
  private lessonOnBoard(ls: LessonSession): number {
    const { tree, level } = ls;
    this.save(); // the game in progress stays as it is, to come back to
    this.parkPuzzle();
    this.reviewing?.abort?.abort();
    this.reviewing = undefined;
    if (this.sideline) this.exitSideline();
    this.endLesson();
    this.endEndgame();
    ++this.gameId;
    this.waitingReply = false;
    const token = ++this.lessonToken;
    this.mode = OPENING;
    void this.showCoach(level);
    this.lesson = ls;
    this.openingPick = level.level;
    const color: Color = tree.side === 'w' ? 'white' : 'black';
    this.game = new Game(color);
    this.record = undefined;
    this.coach = Promise.all([this.analyst, this.book]).then(([a, book]) => new Coach(a, level, tree.side, OPENING, book));
    this.nav.reset(0);
    this.log.clear();
    this.viewShapes = false;
    this.stopDemo();
    this.el.choices.hidden = true;
    this.thinking = true;
    this.board.set({ orientation: color, lastMove: undefined });
    this.board.setAutoShapes([]);
    this.showScreen('play');
    this.sync();
    return token;
  }

  /** A drill plays its steps from `index` until the next move to ask, or the end of the run. */
  private async walkLesson(ls: LessonSession, token: number): Promise<void> {
    const live = () => token === this.lessonToken && this.lesson === ls;
    const tier = ls.level.level;
    while (live() && ls.index < ls.steps.length) {
      const step = ls.steps[ls.index];
      if (step.kind === 'quiz') return this.askLessonMove(ls);
      const n = step.node;
      const words = n.who !== 'opponent' || n.defining ? '' : step.trap ? trapWords(ls.tree, n, tier) : step.branch ? branchWords(ls.tree, step, tier) : '';
      if (words) {
        this.say({ kind: 'phase', text: words, mood: step.trap ? 'surprised' : 'thinking' });
        await sleep(Math.min(2600, 900 + words.length * 12));
      } else await sleep(n.defining ? 450 : 700);
      if (!live()) return;
      ls.phase = 'auto';
      this.thinking = true;
      this.played(this.game.play(n.uci));
      this.board.setAutoShapes([]);
      this.status(n.who === 'player' ? `You know this one: ${nodeLabel(ls.tree, n)}.` : `${nodeLabel(ls.tree, n)}.`);
      this.sync();
      ls.index++;
    }
    if (live()) this.drillDone(ls);
  }

  /** The player's turn in a drill: asked cold. */
  private askLessonMove(ls: LessonSession): void {
    ls.phase = 'quiz';
    ls.hintStep = 0;
    ls.tries = 0;
    ls.shown = false;
    if (ls.drill) ls.drill.missed = false;
    this.thinking = false;
    this.sync();
    const tier = ls.level.level;
    const prev = ls.steps[ls.index - 1]?.node;
    let text = '';
    if (prev?.who === 'opponent' && !prev.defining && !prev.trap && tier >= 3) {
      const idea = ideaSentence(prev.tags, tier, nodeLabel(ls.tree, prev));
      if (idea) text = `${idea} `;
    }
    text += prev?.trap ? 'Your move: punish it.' : 'What would you play here?';
    this.say({ kind: 'phase', text, mood: 'thinking' });
    this.status('Your move (drill).');
  }

  private async onLessonMove(from: Square, to: Square): Promise<void> {
    const ls = this.lesson;
    if (!ls || ls.phase !== 'quiz') return;
    const token = this.lessonToken;
    const live = () => token === this.lessonToken && this.lesson === ls;
    let promotion = '';
    if (this.game.isPromotion(from, to)) {
      promotion = await this.askPromotion(this.game.playerColor);
      if (!live()) return;
    }
    const uci = from + to + promotion;
    const fenBefore = this.game.fen;
    const node = ls.steps[ls.index].node;
    this.el.choices.hidden = true;
    this.stopDemo();
    this.board.setAutoShapes([]);
    this.el['bubble-box'].classList.add('stale');
    if (isCourseMove(fenBefore, uci, node)) {
      this.played(this.game.play(node.uci));
      this.sync();
      return this.drillFound(ls, token);
    }
    return this.drillMiss(ls, fenBefore, uci);
  }

  private lessonHint(): void {
    const ls = this.lesson;
    if (!ls || ls.phase !== 'quiz') return;
    const node = ls.steps[ls.index].node;
    ls.hintStep = Math.min(ls.hintStep + 1, 2);
    // A drill asks cold: the first hint is the idea, then the move.
    if (ls.hintStep === 1) this.say({ kind: 'hint', text: ideaHint(node.tags), mood: 'thinking' });
    else this.say({ kind: 'hint', text: `This course plays ${nodeLabel(ls.tree, node)}.`, mood: 'thinking', shapes: [{ orig: node.uci.slice(0, 2) as Square, dest: node.uci.slice(2, 4) as Square, brush: 'green' }] });
  }

  /** Back to the course page: the game comes back underneath (Continue on the tab brings the lesson back). */
  private async exitLesson(): Promise<void> {
    const ls = this.lesson;
    if (!ls) return;
    this.openingView = ls.drill?.from === 'tab' ? undefined : ls.tree.id;
    this.openingPick = ls.level.level;
    await this.backToGame();
    this.showScreen('openings');
  }

  /** Stops the lesson on the board (its walk, a waiting Try again card); nothing when there is none. */
  private endLesson(): void {
    if (!this.lesson) return;
    this.lessonToken++;
    this.retryCleanup?.();
    this.stopDemo();
    this.el.choices.hidden = true;
    this.el.choices.onclick = null;
    this.thinking = false;
    const sl = this.sideline;
    this.lesson = undefined;
    if (sl) this.exitSideline();
  }

  // --- Drill (task 6.3) ------------------------------------------------------
  // Spaced repetition of the learned moves: a card per learned player move (app/practice.ts). A drill plays a
  // course from the start with the lesson's walk; their replies are picked by share at the coach's tier, steered
  // toward due cards (coach/opening-drill.ts); every move of yours is asked. A miss shows the course move with its
  // idea (the card comes back in a day), and a clean find pushes the card out.

  /** A course's deck for a coach: the learned moves that coach teaches (lower tiers included), and the due ones. */
  private drillDeck(course: string, tier: number, now = Date.now()): { keys: string[]; due: Set<string> } {
    const learned = this.openingProgress.learned(course);
    const keys = deckKeys(learned, tier);
    const due = new Set(
      keys.filter((k) => {
        const id = openingCardId(course, k);
        return cardDue(this.deck.get(id) ?? newCard(id, learned[k].at), now);
      }),
    );
    return { keys, due };
  }

  /** Moves due over every course for a coach, and the course a drill from the tab takes (most due, else most learned). */
  private drillOverview(tier: number): { due: number; known: number; course?: string } {
    let due = 0;
    let known = 0;
    let best: { id: string; due: number; known: number } | undefined;
    for (const id of Object.keys(this.openingProgress.all())) {
      if (!courseShown(id)) continue; // a hidden course is not drilled from the tab
      const d = this.drillDeck(id, tier);
      if (!d.keys.length) continue;
      due += d.due.size;
      known += d.keys.length;
      if (!best || d.due.size > best.due || (d.due.size === best.due && d.keys.length > best.known)) best = { id, due: d.due.size, known: d.keys.length };
    }
    return { due, known, course: best?.id };
  }

  /** Starts a drill run of a course (from the tab: the course with the most moves due) with a coach. */
  private async startDrill(courseId: string | undefined, tier: number, from: 'tab' | 'course'): Promise<void> {
    const note = this.el['openings-note'];
    const id = courseId ?? this.drillOverview(tier).course;
    if (!id) {
      note.textContent = 'Learn a line first: a drill asks the moves you have learned.';
      return;
    }
    let tree: CourseTree;
    try {
      tree = await loadCourse(id);
    } catch {
      note.textContent = 'This course could not be loaded. Check your connection and try again.';
      return;
    }
    const { keys, due } = this.drillDeck(id, tier);
    const known = new Set(keys);
    const path = drillPath(tree, tier, (k) => known.has(k), (k) => due.has(k), Math.random, this.lastDrill.get(id));
    this.lastDrill.set(id, path);
    const steps = drillSteps(path);
    const asked = steps.filter((s) => s.kind === 'quiz').length;
    if (!asked) {
      note.textContent = 'Learn a line of this course first: a drill asks the moves you have learned.';
      return;
    }
    const learned = this.openingProgress.learned(id);
    for (const k of keys) this.deck.add(openingCardId(id, k), learned[k].at);
    const level = levelInfo(tier);
    const line: CourseLine = { nodes: path, reach: 0, trap: path.some((n) => n.trap), key: pathKey(tree, path.at(-1)!) };
    const ls: LessonSession = { tree, level, lines: courseLines(tree, tier), line, steps, index: 0, practice: true, phase: 'auto', hintStep: 0, learnedNow: 0, found: 0, asked, drill: { from, hits: 0, misses: 0, missed: false, due: due.size } };
    const token = this.lessonOnBoard(ls);
    this.openingView = from === 'course' ? id : undefined;
    const text = due.size
      ? `Drill: ${due.size} move${due.size === 1 ? ' is' : 's are'} due in this course. I'll pick their replies the way players at my level do, leaning toward the moves that are due. You play yours.`
      : "Drill: nothing is due in this course right now, so this is extra practice. I'll pick their replies the way players at my level do. You play yours.";
    this.say({ kind: 'phase', text, mood: 'neutral' });
    this.status('Watch the moves…');
    await sleep(1200);
    await this.walkLesson(ls, token);
  }

  /** Records the asked move's card once: a clean find is a hit, a wrong move or a hint a miss. */
  private recordDrill(ls: LessonSession, hit: boolean): void {
    const d = ls.drill;
    if (!d || d.missed) return;
    const node = ls.steps[ls.index].node;
    this.deck.record(openingCardId(ls.tree.id, pathKey(ls.tree, node)), hit);
    if (hit) d.hits++;
    else {
      d.misses++;
      d.missed = true;
    }
  }

  /** A move other than the course's in a drill: the course move with its idea (an arrow), to play next. */
  private drillMiss(ls: LessonSession, fenBefore: string, uci: string): void {
    const node = ls.steps[ls.index].node;
    this.recordDrill(ls, false);
    const san = sanOf(fenBefore, uci) ?? uci;
    const idea = ideaSentence(node.tags, ls.level.level);
    // The tapped move is only on chessground's board: put the position back once its move handling is over.
    setTimeout(() => this.lesson === ls && this.sync());
    this.say({
      kind: 'line',
      text: `This course plays ${nodeLabel(ls.tree, node)} here, not ${san}.${idea ? ` ${idea}` : ''} Play it to go on; this move comes back sooner.`,
      mood: 'concerned',
      shapes: [{ orig: node.uci.slice(0, 2) as Square, dest: node.uci.slice(2, 4) as Square, brush: 'green' }],
    });
    this.status('Play the course move.');
  }

  /** The course move is on the board in a drill: right, or found after a miss. */
  private async drillFound(ls: LessonSession, token: number): Promise<void> {
    const live = () => token === this.lessonToken && this.lesson === ls;
    const tree = ls.tree;
    const tier = ls.level.level;
    const node = ls.steps[ls.index].node;
    const prev = tree.nodes[node.parent];
    const label = nodeLabel(tree, node);
    const idea = ideaSentence(node.tags, tier);
    const wrongBefore = ls.drill!.missed;
    const clean = !wrongBefore && ls.hintStep === 0;
    this.recordDrill(ls, clean);
    ls.phase = 'auto';
    this.thinking = true;
    this.sync();
    const marks = [{ square: node.uci.slice(2, 4) as Square, kind: 'good' as const }];
    let text: string;
    if (clean) text = `Right: ${label}.${idea ? ` ${idea}` : ''}`;
    else text = !wrongBefore ? `That's it: ${label}. You had a hint, so it comes back sooner.` : `That's it: ${label}.`;
    const punish = prev.trap ? punishWords(tree, prev, node) : '';
    if (punish) text += ` ${punish}`;
    this.say({ kind: 'praise', text, mood: clean ? 'pleased' : 'neutral', marks, cue: clean ? 'lessonRight' : undefined });
    if (clean) this.setMood('pleased');
    ls.index++;
    this.sync();
    this.status(ls.index < ls.steps.length ? 'Their move…' : '');
    await sleep(Math.min(3200, 1200 + text.length * 10));
    if (!live()) return;
    await this.walkLesson(ls, token);
  }

  /** The end of a drill run: how it went and what is still due, then Drill again / back. */
  private drillDone(ls: LessonSession): void {
    const d = ls.drill!;
    ls.phase = 'done';
    this.thinking = false;
    const tier = ls.level.level;
    const total = d.hits + d.misses;
    const left = d.from === 'tab' ? this.drillOverview(tier).due : this.drillDeck(ls.tree.id, tier).due.size;
    const where = d.from === 'tab' ? 'over all your courses' : 'in this course';
    const name = ls.line.nodes.length ? this.lineName(ls.tree, ls.line.nodes.at(-1)!) : undefined;
    this.lineCard(name, 'Run done');
    let text = `That's the end of this run${name ? `, the ${name}` : ''}: ${d.hits} of ${total} move${total === 1 ? '' : 's'} found without a hint.`;
    text += left ? ` ${left} move${left === 1 ? ' is' : 's are'} still due ${where}.` : ` Nothing else is due ${where}.`;
    if (d.misses) text += ` ${d.misses === 1 ? 'The one' : `The ${d.misses}`} you missed come${d.misses === 1 ? 's' : ''} back tomorrow.`;
    this.say({ kind: 'praise', text, mood: 'pleased', cue: 'lessonDone' });
    this.status('Run done.');
    this.sync();
    const box = this.el.choices;
    box.innerHTML = `<button data-choice="course">${d.from === 'tab' ? 'Back to openings' : 'Back to course'}</button><button data-choice="again" class="primary">${left ? `Next run · ${left} due` : 'Extra practice'}</button>`;
    box.hidden = false;
    box.onclick = (e) => {
      const c = (e.target as HTMLElement).closest('button')?.dataset.choice;
      if (!c) return;
      box.hidden = true;
      box.onclick = null;
      if (c === 'again') void this.startDrill(d.from === 'tab' ? undefined : ls.tree.id, tier, d.from);
      else void this.exitLesson();
    };
  }

  /** The bar under the board in a lesson: the course, the coach and which line. */
  private renderLessonBar(): void {
    const ls = this.lesson;
    const bar = this.el['lesson-bar'];
    bar.hidden = !ls || !!this.sideline;
    if (!ls) return;
    this.el['lesson-exit'].hidden = ls.phase === 'done' || !!ls.drill; // a drill's way out is in the header; at the end the card offers it
    if (ls.drill) {
      const done = ls.drill.hits + ls.drill.misses;
      this.el['lesson-text'].textContent = [courseTitle(ls.tree.id), ls.level.coach.name, `drill · ${done} of ${ls.asked} move${ls.asked === 1 ? '' : 's'}`].join(' · ');
      this.el['lesson-exit'].textContent = ls.drill.from === 'tab' ? 'Back to openings' : 'Back to course';
      return;
    }
    this.el['lesson-exit'].textContent = 'Back to course';
    this.el['lesson-text'].textContent = [courseTitle(ls.tree.id), ls.level.coach.name].join(' · ');
  }

  // --- Lines (task 1.9) ---------------------------------------------------
  // "Try a sideline" opens a tree of Lines from a position: the chart next to the board shows every
  // opened move in its lane (how good it was against the engine's best move in its own position),
  // and at the cursor the options for the next move as dashed moves. The player chooses both sides'
  // moves (a tap on an option, or a move on the board); nothing here changes the game. The coach
  // words the move on the board (its lane, then what the board code found) and nothing else.
  // The game is paused and untouched. Lesson only.

  /** A button in the bubble that opens a sideline (the coach suggests it, e.g. at a tactic). */
  private offerSideline(): void {
    const box = this.el.choices;
    box.innerHTML = `<button data-choice="try" class="primary">Try it out</button>`;
    box.hidden = false;
    box.onclick = (e) => {
      if (!(e.target as HTMLElement).closest('button')) return;
      box.hidden = true;
      this.startSideline();
    };
  }

  /** From the button: the position shown (the live one, or an earlier one being viewed). */
  private startSideline(): void {
    if (!this.mode.sidelines || this.sideline || this.thinking) return;
    void this.openSideline(this.nav.viewing ? this.game.positionAt(this.nav.ply).fen : this.game.fen, undefined, this.nav.viewing ? this.nav.ply : this.game.moves.length, [], true);
  }

  /**
   * Opens a sideline from `fen`. `seeds` are Lines opened at the start: what happened in the game
   * (gray) and what the engine wanted (amber). Resolves when the player goes back to the game.
   */
  private async openSideline(fen: string, intro?: string, ply = this.game.moves.length, seeds: Universe[] = [], spoilerFree = false): Promise<void> {
    const sl = new LineTree(fen, this.game.playerColor);
    if (sl.result.over) {
      this.status('The game is over here, so there is nothing to try.');
      return;
    }
    this.sideline = sl;
    this.sidelinePly = ply;
    this.sidelineToken++;
    this.optionsAt = undefined;
    this.pendingNodes.clear();
    // The engine's moves are shown from the start, except where seeing them would give the answer away.
    this.arrowsOn = !spoilerFree;
    const last = ply > 0 ? this.game.moves[ply - 1]?.san : undefined;
    this.forkLabel = last ? plyLabel(this.game.startFen, ply, last) : 'Start';
    this.el.choices.hidden = true;
    this.stopDemo();
    this.board.setAutoShapes([]);
    sl.root.notes.push(
      intro ??
        (sl.isPlayerTurn
          ? (spoilerFree ? 'Play a move on the board, or tap Engine moves to see what the engine would play. Nothing here changes your game.' : 'Tap a dashed move to try it, or play any move on the board. Nothing here changes your game.')
          : 'Here is what I could play. Tap one to see it. Nothing here changes your game.'),
    );
    const roots: LineNode[] = [];
    // In Review the moves the game really went on with are always there, as the gray Line.
    if (this.reviewing) {
      const played = this.game.moves.slice(ply, ply + REVIEW_SEED_PLIES).map((m) => m.uci);
      if (played.length) {
        // A moment's own "What happened" carries the coach's reply, not necessarily what was played.
        seeds = [{ label: 'What happened', ucis: played }, ...seeds.map((s) => (s.label === 'What happened' ? { ...s, label: 'The reply' } : s))];
      }
    }
    for (const s of seeds) {
      let node = sl.root;
      try {
        for (const [i, uci] of s.ucis.entries()) {
          node = sl.open(node, uci, s.label === 'What happened' ? 'game' : 'engine');
          if (i === 0) roots.push(node);
        }
      } catch {
        /* a saved line that does not fit the position: keep what opened */
      }
    }
    this.status('Trying a sideline.');
    const closed = new Promise<void>((resolve) => (this.onSidelineClosed = resolve));
    this.sync();
    void this.rateSeeded(sl);
    void this.loadOptions(sl, this.sidelineToken);
    return closed;
  }

  /** A move made on the board in Review: a sideline opens at the position shown, with that move already played. */
  private async sidelineFromReview(from: Square, to: Square): Promise<void> {
    if (this.reviewing?.analysing) return;
    const ply = this.nav.ply;
    const fen = this.nav.viewing ? this.game.positionAt(ply).fen : this.game.fen;
    // Not awaited: the promise resolves when the sideline closes; the sideline itself is open at once.
    void this.openSideline(fen, 'You are in a sideline now. Nothing here changes your game.', ply, [], true);
    await this.onSidelineMove(from, to);
  }

  /** Back to the game, exactly as it was. */
  private exitSideline(): void {
    if (!this.sideline) return;
    const sl = this.sideline;
    // Kept with the game (as a PGN variation) when the player explored something: the path to the cursor.
    const path = sl.path();
    if (path.some((n) => n.author !== 'game') && this.record) {
      this.record.sidelines.push({
        ply: this.sidelinePly,
        rootFen: sl.rootFen,
        moves: path.map((n) => ({ uci: n.uci, san: n.san, mine: (n.color === 'w') === (this.game.playerColor === 'white') })),
      });
      if (this.reviewing) this.store.save(this.record);
    }
    this.sideline = undefined;
    this.sidelineToken++;
    this.optionsAt = undefined;
    this.pendingNodes.clear();
    this.board.setAutoShapes(this.shapesAt(this.nav.ply));
    this.sync();
    this.status('Back to the game.');
    this.onSidelineClosed?.();
    this.onSidelineClosed = undefined;
  }

  /** Removes the move on the board (and everything after it) from the chart. */
  private sidelineUndo(): void {
    const sl = this.sideline;
    if (!sl || sl.cursor === sl.root) return;
    sl.removeFrom(sl.cursor);
    this.cursorMoved(sl);
    this.status('Move removed.');
  }

  /** After the cursor moved: redraw, and rank the options for the new position. */
  private cursorMoved(sl: LineTree): void {
    const ls = this.lesson;
    const cn = this.courseAt(ls, sl.cursor);
    if (ls && cn) this.openingProgress.setCurrent({ course: ls.tree.id, tier: ls.level.level, line: pathKey(ls.tree, cn), at: Date.now() });
    this.sidelineToken++;
    this.optionsAt = undefined;
    this.sync();
    if (ls?.course) {
      // How far the course is learned with this coach, always in view while learning.
      const total = playerNodes(ls.tree, ls.level.level).length;
      const done = Math.min(total, this.openingProgress.countFor(ls.tree.id, ls.level.level));
      this.status(`${courseTitle(ls.tree.id)} with ${ls.level.coach.name} · ${done} / ${total} learned`);
      // The line's name, big on the board at its end (the user's request: the name should stick, not pass by).
      if (cn && toMove(ls.tree, cn, ls.level.level) === 'end') this.lineCard(this.lineName(ls.tree, cn), 'End of the line');
    }
    void this.loadOptions(sl, this.sidelineToken);
  }

  /** A card on the board with a line's name, until the position changes (`renderEndSignals` clears it then). */
  private lineCard(name: string | undefined, caption: string): void {
    const note = this.el['board-note'];
    const card = document.createElement('div');
    card.className = 'card';
    const cap = document.createElement('span');
    cap.textContent = caption;
    card.append(cap);
    if (name) {
      const strong = document.createElement('strong');
      strong.textContent = name;
      card.append(strong);
    }
    note.className = 'board-note line';
    note.replaceChildren(card);
    note.hidden = false;
  }

  /** Steps the cursor back one move at a time to `target` (an ancestor), so the eye follows; false if something else moved it. */
  private async rewindTo(sl: LineTree, target: LineNode): Promise<boolean> {
    const token = ++this.rewindToken;
    while (sl.cursor !== target && sl.cursor.parent) {
      const at = sl.cursor;
      await sleep(REWIND_STEP_MS);
      if (token !== this.rewindToken || this.sideline !== sl || sl.cursor !== at) return false;
      sl.goto(at.parent!);
      this.sync();
    }
    return true;
  }
  private rewindToken = 0;

  /** Steps along the Lines: to the fork, back, forward (an opened move, else the engine's best option), to the end. */
  private sideStep(to: 'start' | 'back' | 'forward' | 'end'): void {
    const sl = this.sideline;
    if (!sl) return;
    if (to === 'start') sl.start();
    else if (to === 'back') sl.prev();
    else if (to === 'end') sl.end();
    else {
      const cn = this.courseAt(this.lesson, sl.cursor);
      if (cn) return this.courseForward(this.lesson!, sl, cn);
      const next = sl.nextOf(sl.cursor);
      if (next) sl.goto(next);
      else {
        const best = this.optionsAt?.nodeId === sl.cursor.id ? this.optionsAt.options[0] : undefined;
        if (!best) return;
        this.openOption(best);
        return;
      }
    }
    this.cursorMoved(sl);
  }

  /** Rates the cursor's position: the options for the next move. */
  private async loadOptions(sl: LineTree, token: number): Promise<void> {
    const node = sl.cursor;
    if (sl.result.over) return;
    if (this.lesson?.course) {
      // A course: its options are the course's own (no search); the engine's moves are not offered in openings.
      this.sidelineBusy = false;
      this.renderSideline();
      return;
    }
    this.sidelineBusy = true;
    this.renderSideline();
    let options: Option[] = [];
    try {
      const coach = await this.coach;
      options = await coach.options(node.fen, 4);
      // What players at the level often choose, even if the engine rates it lower.
      const h = this.maiaHistory(sl, node);
      const likely = await (await this.opponent).likelyMoves(node.fen, h.moves, h.base).catch(() => []);
      if (token === this.sidelineToken && this.sideline === sl) options = await coach.withCommon(node.fen, options, likely);
    } catch {
      /* no engine: the player can still play moves on the board */
    }
    if (token !== this.sidelineToken || this.sideline !== sl) return;
    this.sidelineBusy = false;
    this.optionsAt = { nodeId: node.id, options };
    this.renderSideline();
  }

  /** The options at the cursor that are not opened yet. */
  private ghosts(sl: LineTree): Option[] {
    const ls = this.lesson;
    const cn = this.courseAt(ls, sl.cursor);
    if (cn) {
      const opened = (u: string) => sl.cursor.kids.some((k) => k.uci === u);
      const course = this.courseOptions(ls!, cn).filter((o) => !opened(o.uci));
      return course;
    }
    if (this.optionsAt?.nodeId !== sl.cursor.id || !this.arrowsOn) return [];
    return this.optionsAt.options.filter((o) => !sl.cursor.kids.some((k) => k.uci === o.uci));
  }

  /** Opens an option (the engine's move, from the chart) and goes to it. */
  private openOption(o: Option): void {
    const sl = this.sideline;
    if (!sl) return;
    const cn = o.course ? this.courseAt(this.lesson, sl.cursor) : undefined;
    const child = cn ? courseChild(this.lesson!.tree, cn, this.lesson!.level.level, o.uci) : undefined;
    if (child) {
      const ln = this.openCourseNode(this.lesson!, sl.cursor, child, 'shown');
      sl.goto(ln);
      this.sound.board(ln.san);
      return this.cursorMoved(sl);
    }
    if (!sl.canOpen(sl.cursor, o.uci)) return void this.status('That is as many Lines as fit on one chart. Remove a move, or go back to the game.');
    const node = sl.open(sl.cursor, o.uci, o.lane === 'other' ? 'you' : 'engine', o);
    sl.goto(node);
    this.sound.board(node.san);
    this.cursorMoved(sl);
    void this.noteFor(sl, node);
  }

  /** A move played on the board at the cursor: any side, opened as the player's own Line. */
  private async onSidelineMove(from: Square, to: Square): Promise<void> {
    const sl = this.sideline;
    if (!sl || sl.result.over) return;
    let promotion = '';
    if (sl.isPromotion(from, to)) promotion = await this.askPromotion(sl.turn);
    if (this.sideline !== sl) return;
    const uci = from + to + promotion;
    if (this.courseAt(this.lesson, sl.cursor)) return this.courseMove(this.lesson!, sl, uci);
    if (!sl.canOpen(sl.cursor, uci)) {
      this.status('That is as many Lines as fit on one chart. Remove a move, or go back to the game.');
      this.sync();
      return;
    }
    const opt = this.optionsAt?.nodeId === sl.cursor.id ? this.optionsAt.options.find((o) => o.uci === uci) : undefined;
    const node = sl.open(sl.cursor, uci, opt && opt.lane !== 'other' ? 'engine' : 'you', opt);
    sl.goto(node);
    this.sound.board(node.san);
    this.cursorMoved(sl);
    void this.noteFor(sl, node, true);
  }

  /** The moves that led to `node`, for Maia: the game up to where the sideline starts, then the Line. */
  private maiaHistory(sl: LineTree, node: LineNode): { moves: string[]; base: string } {
    return { moves: [...this.game.moves.slice(0, this.sidelinePly).map((m) => m.uci), ...sl.ucis(node)], base: this.game.startFen };
  }

  /** Rates a move if needed (one search when it is not among the engine's lines) and words it. */
  /** `voiced`: a move the player played on the board, which may get the coach's phrase. */
  private async noteFor(sl: LineTree, node: LineNode, voiced = false): Promise<void> {
    this.pendingNodes.add(node);
    try {
      const coach = await this.coach;
      if (!node.rating) node.rating = await coach.rateMove(node.parent!.fen, node.uci);
      // A move that is already open (the game's own, or one played on the board) is marked too.
      if (!node.rating.common) {
        const h = this.maiaHistory(sl, node.parent!);
        const likely = await (await this.opponent).likelyMoves(node.parent!.fen, h.moves, h.base).catch(() => []);
        if (isCommon(likely, node.uci)) node.rating = { ...node.rating, common: true };
      }
      if (this.sideline === sl) this.renderSideline();
      node.notes = [await coach.lineNote(sl.rootFen, sl.ucis(node), node.rating)];
      node.reason = coach.reason(sl.rootFen, sl.ucis(node), node.fen, node.rating);
      if (voiced) node.phrase = this.voice.next(this.boardCoach?.coach.id ?? '', cueForSidelineMove(node.rating), { plain: this.settings.plain });
    } catch {
      node.notes = ['I could not rate this move.'];
    }
    this.pendingNodes.delete(node);
    if (this.sideline === sl) this.sync();
  }

  /** Rates the Lines a sideline opened with, one after the other (each costs a search at most). */
  private async rateSeeded(sl: LineTree): Promise<void> {
    for (const node of sl.all()) {
      if (this.sideline !== sl) return;
      await this.noteFor(sl, node);
    }
  }

  /** The board, chart and buttons for the open sideline. */
  private renderSideline(): void {
    const sl = this.sideline;
    if (!sl) return;
    const cur = sl.cursor;
    const over = sl.result.over;
    const turn = sl.turn;
    const last = cur === sl.root ? undefined : cur;
    this.board.set({
      fen: cur.fen,
      turnColor: turn,
      check: sl.inCheck ? turn : false,
      lastMove: last ? [last.uci.slice(0, 2) as Key, last.uci.slice(2, 4) as Key] : undefined,
      viewOnly: false,
      movable: { color: over ? undefined : turn, dests: over ? new Map() : (sl.dests as Map<Key, Key[]>) },
    });
    this.renderMaterial(cur.fen); // the material of the sideline's position, so the strips are never missing
    this.renderEndSignals(cur.fen, false);
    const ghosts = this.ghosts(sl);
    const at = drawChart(
      this.el.chart as unknown as SVGSVGElement,
      { tree: sl, ghosts, forkLabel: this.forkLabel, thinking: this.sidelineBusy, pending: this.pendingNodes, minWidth: this.el['chart-wrap'].clientWidth },
      { node: (n) => this.pickNode(n), ghost: (o) => this.openOption(o) },
    );
    const wrap = this.el['chart-wrap'];
    wrap.scrollLeft = at.x - wrap.clientWidth / 2;
    wrap.scrollTop = at.y - wrap.clientHeight / 2;
    const reasonShapes: DrawShape[] = (cur.reason?.squares ?? []).map((s) => ({ orig: s as Key, brush: 'yellow' }));
    // Options are arrows in their quality's colour and width (no numbers: the chart shows the same colours),
    // strongest drawn last so it stays on top; the cursor's move wears its badge on the piece.
    const arrows: DrawShape[] = [...ghosts].reverse().map((g) => ({ orig: g.uci.slice(0, 2) as Key, dest: g.uci.slice(2, 4) as Key, brush: `q-${g.lane}` }));
    const badge = cur === sl.root || cur.course?.wrong ? undefined : badgeOf(cur.rating);
    const badgeMark: DrawShape[] = badge ? [labelShape(cur.uci.slice(2, 4), badge)] : [];
    const ls = this.lesson;
    const cn = this.courseAt(ls, cur);
    const courseShapes = ls?.course?.shapes.get(cur.id) ?? [];
    this.board.setAutoShapes([...reasonShapes, ...courseShapes, ...arrows, ...badgeMark]);
    const who = cn ? toMove(ls!.tree, cn, ls!.level.level) : undefined;
    const mine = cn ? this.courseQuestion(ls!, cn) : undefined;
    const question = !!mine && !cur.kids.some((k) => k.uci === mine.uci);
    this.el['sideline-hint'].hidden = !question;
    this.el['sideline-arrows'].hidden = !!ls?.course; // no engine moves in openings: the course is the content
    if (ls?.course) this.courseCard(ls, sl, cn, who, question);
    this.el['focus-back'].textContent = ls?.course ? 'Back to course' : this.reviewing ? 'Back to review' : 'Back to game';
    const opts = this.el['sideline-arrows'];
    opts.classList.toggle('on', this.arrowsOn);
    opts.setAttribute('aria-pressed', String(this.arrowsOn));
    opts.title = this.arrowsOn ? 'Hide the engine’s moves' : 'Show the engine’s moves';
    (this.el['sideline-undo'] as HTMLButtonElement).disabled = cur === sl.root;
    (this.el['nav-start'] as HTMLButtonElement).disabled = cur === sl.root;
    (this.el['nav-back'] as HTMLButtonElement).disabled = cur === sl.root;
    (this.el['nav-forward'] as HTMLButtonElement).disabled = cn
      ? question || (who === 'end' && !nearestOpenFork(ls!.tree, cn, ls!.level.level, this.courseLearned(ls!)))
      : !sl.nextOf(cur) && !ghosts.length;
    (this.el['nav-live'] as HTMLButtonElement).disabled = !sl.nextOf(cur);
    this.el.viewbar.hidden = true;
    this.el['board-area'].classList.remove('viewing');
    for (const id of ['hint', 'sideline', 'takeback']) (this.el[id] as HTMLButtonElement).disabled = true;
    this.el.portrait.classList.toggle('busy', this.sidelineBusy);
    this.renderBubble();
  }

  /**
   * The card under the coach in a course: after a wrong move, Try again (back to the question); at the end of a
   * line, what is learned and Next line (the route's next branch), or Back to course when every line is learned.
   */
  private courseCard(ls: LessonSession, sl: LineTree, cn: CourseNode | undefined, who: string | undefined, question: boolean): void {
    const box = this.el.choices;
    const cur = sl.cursor;
    const tier = ls.level.level;
    let html = '';
    if (cur.course?.wrong) html = `<button data-choice="retry" class="primary">Try again</button>`;
    else if (cn && who === 'end') {
      const total = playerNodes(ls.tree, tier).length;
      const done = Math.min(total, this.openingProgress.countFor(ls.tree.id, tier));
      const more = !!nearestOpenFork(ls.tree, cn, tier, this.courseLearned(ls));
      html =
        `<p class="choices-hint course-done">Line done · ${done} / ${total} moves learned with ${ls.level.coach.name}</p>` +
        (more ? `<button data-choice="next" class="primary">Next line ›</button>` : `<button data-choice="course" class="primary">Back to course</button>`);
    } else if (cn && !question) html = `<button data-choice="next" class="primary">Next ›</button>`; // the coach waits for you to go on
    box.innerHTML = html;
    box.hidden = !html;
    box.onclick = (e) => {
      const c = (e.target as HTMLElement).closest('button')?.dataset.choice;
      if (!c || this.sideline !== sl) return;
      if (c === 'retry' && cur.parent) {
        sl.goto(cur.parent);
        this.cursorMoved(sl);
      } else if (c === 'next') this.sideStep('forward');
      else if (c === 'course') void this.exitLesson();
    };
  }

  private pickNode(n: LineNode): void {
    const sl = this.sideline;
    if (!sl || sl.cursor === n) return;
    sl.goto(n);
    this.cursorMoved(sl);
  }

  /**
   * The three choices after a flagged move: Take back, Explore (a sideline on what happened), Play on.
   * A tap on the board is Play on (once the ghost line has finished; a tap during it skips to the end).
   */
  private askTakeback(): Promise<'takeback' | 'play-on' | 'show'> {
    const box = this.el.choices;
    const hasDemo = !!this.demo;
    box.innerHTML =
      `<button data-choice="takeback">Take back</button><button data-choice="show" class="primary">Explore</button><button data-choice="play-on" class="ghost">Play on</button>` +
      (hasDemo ? `<button data-choice="replay" class="icon ghost" aria-label="Replay the line">↻</button>` : '') +
      `<p class="choices-hint">Tap the board to play on.</p>`;
    box.hidden = false;
    this.status('Take it back, explore it, or play on?');
    const shown = Date.now();
    return new Promise((resolve) => {
      const board = this.el.board;
      const finish = (c: 'takeback' | 'play-on' | 'show') => {
        box.hidden = true;
        box.onclick = null;
        board.removeEventListener('click', tap, true);
        if (c !== 'show') this.stopDemo();
        else {
          this.demoToken++;
          if (this.demo) this.demo.running = false;
        } // the sideline takes the board; the line can be replayed afterwards
        resolve(c);
      };
      const tap = () => {
        if (Date.now() - shown < 600) return; // the tap that made the move
        if (this.demo?.running) this.endDemo();
        else finish('play-on');
      };
      board.addEventListener('click', tap, true);
      box.onclick = (e) => {
        const btn = (e.target as HTMLElement).closest('button');
        if (!btn) return;
        if (btn.dataset.choice === 'replay') {
          this.sync();
          void this.playDemo();
          return;
        }
        finish(btn.dataset.choice as 'takeback' | 'play-on' | 'show');
      };
    });
  }

  /** Shows a picker over the board and resolves with q, r, b or n. */
  private askPromotion(color: Color): Promise<string> {
    const c = color === 'white' ? 'w' : 'b';
    const box = this.el.promotion;
    box.innerHTML = (['q', 'r', 'b', 'n'] as const)
      .map(
        (p) =>
          `<button data-piece="${p}" aria-label="Promote to ${p}"><img src="${this.loaded.base}${this.loaded.theme.pieces.folder}/${c}${p.toUpperCase()}.${this.loaded.theme.pieces.format}" alt=""></button>`,
      )
      .join('');
    box.hidden = false;
    return new Promise((resolve) => {
      box.onclick = (e) => {
        const btn = (e.target as HTMLElement).closest('button');
        if (!btn) return;
        box.hidden = true;
        resolve(btn.dataset.piece!);
      };
    });
  }
}
