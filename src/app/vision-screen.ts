// The Board vision screen (task 8.2, reworked Dec 4): pick a drill, a side and a coach's stage, play a round of 20,
// see the result against the stage's pass mark. Its own dialog and its own board, so it leaves the game screen alone.
//   Find it: an empty board without coordinates; the square to tap shows large and faint over the board.
//   Name the move: a real position from the puzzle pool, a random legal move played on it; you build the move on
//            pads (piece, then file and rank in compact blocks that do not line up with the board).
//   Make the move: a real position and a move written in notation (Nbd2, Bxf7+); you play it on the board.
import { Chess } from 'chess.js';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Dests, Key } from '@lichess-org/chessground/types';
import { LEVELS } from './levels';
import { bandsFor, loadBand } from './puzzlepool';
import {
  FILES, PASS_RIGHT, RANKS, ROUND_SIZE, STAGE_SECONDS, VisionResults, VisionRound, expected, formatTime, makeMakeQuestions, makeMoveQuestions, makeQuestions, passes, targetMs,
  type VisionDrill, type VisionResult, type VisionSide,
} from './vision';

const DRILLS: { id: VisionDrill; name: string; how: string }[] = [
  { id: 'find', name: 'Find it', how: 'I name a square, you tap it.' },
  { id: 'moves', name: 'Name the move', how: 'A move is played in a real position: you say which, piece and square (N f3).' },
  { id: 'make', name: 'Make the move', how: 'A move is written (Nbd2, Bxf7+, O-O): you play it on the board, the piece then its square.' },
];
const SIDES: { id: VisionSide; name: string }[] = [
  { id: 'white', name: 'As White' },
  { id: 'black', name: 'As Black' },
  { id: 'mixed', name: 'Both' },
];
const PIECES: [string, string][] = [['k', 'K'], ['q', 'Q'], ['r', 'R'], ['b', 'B'], ['n', 'N'], ['p', 'Pawn']];
/** How long a right or wrong answer stays on the board before the next question. */
const SHOW_MS = { right: 400, wrong: 1400 };
/** Moves: the position shows this long before the move is played. */
const BEFORE_MOVE_MS = 450;

export class VisionScreen {
  readonly dialog: HTMLDialogElement;
  private body: HTMLElement;
  private drill: VisionDrill = 'find';
  private side: VisionSide = 'white';
  private stage?: number;
  private round?: VisionRound;
  private cg?: Api;
  private resize?: ResizeObserver;
  private waiting = false;
  private picked: { piece?: string; file?: string; rank?: string } = {};
  private timer?: number;
  private token = 0;

  /** `level()` is the coach chosen on Train (the stage a visit starts at). */
  constructor(root: HTMLElement, private results: VisionResults, private onBack: () => void, private level: () => number) {
    this.dialog = document.createElement('dialog');
    this.dialog.id = 'vision-screen';
    this.dialog.className = 'history puzzles-screen vision-screen';
    this.dialog.setAttribute('aria-label', 'Board vision');
    this.dialog.innerHTML = '<div class="history-head"><h2>Board vision</h2><button class="ghost" data-vback>Back to Train</button></div><div class="v-body"></div>';
    this.body = this.dialog.querySelector('.v-body')!;
    root.append(this.dialog);
    this.dialog.addEventListener('click', (e) => this.onClick(e));
    this.dialog.addEventListener('close', () => this.stop());
  }

  get isOpen(): boolean {
    return this.dialog.open;
  }

  open(): void {
    this.stop();
    this.stage = this.level();
    this.renderSetup();
    if (!this.dialog.open) this.dialog.show();
  }

  close(): void {
    if (this.dialog.open) this.dialog.close();
  }

  /** A round is under way (back goes to the choice first). */
  get inRound(): boolean {
    return !!this.round && !this.round.done;
  }

  /** Stops the round and shows the choice again (what Back does during a round). */
  toSetup(): void {
    this.stop();
    this.renderSetup();
  }

  private stop(): void {
    this.token++;
    window.clearTimeout(this.timer);
    this.round = undefined;
    this.waiting = false;
    this.resize?.disconnect();
    this.resize = undefined;
    this.cg?.destroy();
    this.cg = undefined;
  }

  private onClick(e: MouseEvent): void {
    const t = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!t) return;
    const d = t.dataset;
    if (d.vback !== undefined) {
      if (this.round && !this.round.done) return void (this.stop(), this.renderSetup()); // a round in progress: back to the choice
      return this.onBack();
    }
    if (d.vdrill) return void ((this.drill = d.vdrill as VisionDrill), this.renderSetup());
    if (d.vside) return void ((this.side = d.vside as VisionSide), this.renderSetup());
    if (d.vstage) return void ((this.stage = Number(d.vstage)), this.renderSetup());
    if (d.vstart !== undefined) return void this.start();
    if (d.vsetup !== undefined) return void (this.stop(), this.renderSetup());
    if (d.vpiece) this.picked.piece = d.vpiece;
    else if (d.vfile) this.picked.file = d.vfile;
    else if (d.vrank) this.picked.rank = d.vrank;
    else return;
    this.pickPart();
  }

  // ---- setup ----

  private renderSetup(): void {
    this.dialog.querySelector('[data-vback]')!.textContent = 'Back to Train';
    const stage = this.stage ?? 1;
    const seg = (items: { id: string; name: string }[], attr: string, current: string) =>
      `<div class="v-seg" role="group">${items.map((i) => `<button type="button" data-${attr}="${i.id}" aria-pressed="${i.id === current}">${i.name}</button>`).join('')}</div>`;
    const ladder = LEVELS.map((l) => {
      const ticks = (['find', 'moves', 'make'] as const).map((dr) => {
        const on = this.results.passed(dr, l.level);
        return `<span class="v-tick${on ? ' on' : ''}">${on ? '✓ ' : ''}${dr === 'find' ? 'Find' : dr === 'moves' ? 'Name' : 'Make'}</span>`;
      }).join('');
      return `<button type="button" class="v-stage" data-vstage="${l.level}" aria-pressed="${l.level === stage}"><span class="v-stage-name">${l.coach.name}</span><span class="v-ticks">${ticks}</span></button>`;
    }).join('');
    const drill = DRILLS.find((d) => d.id === this.drill)!;
    const best = this.results.best(this.drill, this.side);
    this.body.innerHTML = `
      <section class="p-focus v-setup">
        <p class="v-lead">Know every square by name, from both sides, without the letters on the board. Rounds of ${ROUND_SIZE}, no clock: your time shows at the end.</p>
        <h3>Drill</h3>
        ${seg(DRILLS, 'vdrill', this.drill)}
        <p class="p-meta v-how"></p>
        <h3>Board seen from</h3>
        ${seg(SIDES, 'vside', this.side)}
        <h3>Stage: each coach, a faster target</h3>
        <div class="v-ladder" role="group" aria-label="Coach stages">${ladder}</div>
        <p class="p-meta v-target"></p>
        <p class="p-meta v-best"></p>
        <button type="button" class="primary p-start" data-vstart>Start</button>
      </section>`;
    this.body.querySelector('.v-how')!.textContent = drill.how;
    const name = LEVELS[stage - 1].coach.name;
    const secs = STAGE_SECONDS[this.drill === 'find' ? 'find' : 'moves'][stage - 1];
    this.body.querySelector('.v-target')!.textContent = `${name}'s stage: ${PASS_RIGHT} of ${ROUND_SIZE} right within ${formatTime(targetMs(this.drill, stage))} (${secs} s each).${this.results.passed(this.drill, stage) ? ' Passed ✓' : ''}`;
    this.body.querySelector('.v-best')!.textContent = best ? `Your best (${drill.name}, ${SIDES.find((s) => s.id === this.side)!.name.toLowerCase()}): ${bestText(best)}` : 'No rounds yet with this drill and side.';
  }

  // ---- a round ----

  private async start(): Promise<void> {
    this.stop();
    const token = this.token;
    const stage = this.stage ?? 1;
    let questions;
    if (this.drill === 'moves' || this.drill === 'make') {
      this.body.innerHTML = '<p class="p-meta">Loading positions…</p>';
      try {
        // Real game positions near the stage coach's rating (the puzzle pool's start positions).
        const rating = LEVELS[stage - 1].shownRating;
        const [band] = bandsFor([rating, rating + 1]);
        const pool = await loadBand(band);
        const fens = pool.map((p) => p.fen);
        questions = this.drill === 'make' ? makeMakeQuestions(this.side, fens) : makeMoveQuestions(this.side, fens);
      } catch {
        if (token === this.token) this.body.innerHTML = '<p class="p-meta">The positions could not be loaded. Check your connection and try again.</p><button type="button" data-vsetup>Back</button>';
        return;
      }
      if (token !== this.token) return;
    } else questions = makeQuestions(this.side);
    this.round = new VisionRound(this.drill, this.side, questions, Date.now(), stage);
    this.dialog.querySelector('[data-vback]')!.textContent = 'Stop';
    const grid = (attr: string, keys: string[], label: string) =>
      `<div class="v-grid" role="group" aria-label="${label}">${keys.map((k) => `<button type="button" data-${attr}="${k}">${k}</button>`).join('')}</div>`;
    const pads = this.drill === 'moves'
      ? `<div class="v-pads">
          <div class="v-pieces" role="group" aria-label="Piece">${PIECES.map(([k, label]) => `<button type="button" data-vpiece="${k}">${label}</button>`).join('')}</div>
          <div class="v-squares">${grid('vfile', [...FILES], 'File')}${grid('vrank', [...RANKS], 'Rank')}</div>
        </div>`
      : '';
    this.body.innerHTML = `
      <div class="v-round${this.drill === 'moves' ? ' v-moves' : ''}">
        <div class="v-top"><p class="v-ask" aria-live="polite"></p><span class="p-meta v-count"></span></div>
        <div class="v-board-wrap"><div class="cg-wrap v-board"></div><div class="v-overlay" aria-hidden="true"></div></div>
        ${pads}
      </div>`;
    const el = this.body.querySelector<HTMLElement>('.v-board')!;
    this.cg = Chessground(el, {
      fen: '8/8/8/8/8/8/8/8',
      coordinates: false,
      viewOnly: this.drill === 'moves',
      // Make the move: the side to move plays (tap the piece, then its square; dragging works too).
      movable: { free: false, color: undefined, showDests: false, events: { after: (orig, dest) => this.onMade(orig, dest) } },
      draggable: { enabled: this.drill === 'make' },
      premovable: { enabled: false },
      highlight: { lastMove: true, check: false },
      animation: { enabled: this.drill !== 'find', duration: 250 },
      events: { select: (key) => this.onSquare(key) },
    });
    // Chessground measures once: re-measure when the board's box changes (CLAUDE.md gotcha).
    this.resize = new ResizeObserver(() => this.cg?.redrawAll());
    this.resize.observe(el);
    this.show();
  }

  /** Shows the current question. */
  private show(): void {
    const r = this.round;
    const q = r?.current;
    if (!r || !q || !this.cg) return;
    const token = this.token;
    this.picked = {};
    this.markPads();
    this.mark(new Map());
    const side = this.side === 'mixed' ? ` <span class="p-meta">(as ${q.orientation === 'white' ? 'White' : 'Black'})</span>` : '';
    const ask = this.body.querySelector('.v-ask')!;
    const overlay = this.body.querySelector<HTMLElement>('.v-overlay')!;
    this.body.querySelector('.v-count')!.textContent = `${r.index + 1} / ${r.questions.length}`;
    if (q.move && q.make) {
      // The written move over the position; the side to move may play any legal move (a wrong one counts as wrong).
      const chess = new Chess(q.move.fen);
      const dests: Dests = new Map();
      for (const m of chess.moves({ verbose: true })) dests.set(m.from as Key, [...(dests.get(m.from as Key) ?? []), m.to as Key]);
      this.cg.set({ orientation: q.orientation, fen: q.move.fen, lastMove: undefined, turnColor: q.orientation, movable: { color: q.orientation, dests } });
      overlay.textContent = q.move.san;
      ask.innerHTML = `Play <strong>${q.move.san}</strong>`;
      this.waiting = false;
      return;
    }
    if (q.move) {
      // The position first, then the move with the last-move highlight; answers wait until it has been played.
      this.waiting = true;
      overlay.textContent = '';
      this.cg.set({ orientation: q.orientation, fen: q.move.fen, lastMove: undefined });
      ask.innerHTML = `Watch the move…${side}`;
      this.timer = window.setTimeout(() => {
        if (token !== this.token || !this.cg || !q.move) return;
        const after = new Chess(q.move.fen);
        after.move(q.move.san);
        this.cg.set({ fen: after.fen(), lastMove: [q.move.uci.slice(0, 2) as Key, q.square as Key] });
        ask.innerHTML = `Which move was that?${side}`;
        this.waiting = false;
      }, BEFORE_MOVE_MS);
      return;
    }
    this.waiting = false;
    this.cg.set({ orientation: q.orientation });
    overlay.textContent = q.square;
    ask.innerHTML = `Tap <strong>${q.square}</strong>${side}`;
  }

  /** Replaces the marked squares (chessground's `set` merges highlight maps, so old marks would stay). */
  private mark(marks: Map<Key, string>): void {
    if (!this.cg) return;
    this.cg.state.highlight.custom = marks;
    this.cg.redrawAll();
  }

  private onSquare(key: Key): void {
    if (this.drill === 'make') return; // a piece picked up stays picked up: the move is made on the board
    this.cg?.selectSquare(null);
    if (this.drill !== 'find' || this.waiting) return;
    this.submit(key);
  }

  private pickPart(): void {
    if (this.waiting) return;
    this.markPads();
    const p = this.picked;
    if (p.file && p.rank && (this.drill !== 'moves' || p.piece)) this.submit((this.drill === 'moves' ? p.piece : '') + p.file + p.rank);
  }

  private markPads(): void {
    const set = (attr: string, value?: string) => {
      for (const b of this.body.querySelectorAll<HTMLButtonElement>(`[data-${attr}]`)) b.setAttribute('aria-pressed', String(b.dataset[attr.replace(/-(\w)/g, (_, c) => c.toUpperCase())] === value));
    };
    set('vpiece', this.picked.piece);
    set('vfile', this.picked.file);
    set('vrank', this.picked.rank);
  }

  /** Make the move: the player moved `orig` to `dest` on the board. */
  private onMade(orig: Key, dest: Key): void {
    if (this.drill !== 'make' || this.waiting) return;
    this.submit(orig + dest);
  }

  private submit(given: string): void {
    const r = this.round;
    const a = r?.answer(given);
    if (!r || !a || !this.cg) return;
    this.waiting = true;
    if (a.make && a.move) return this.madeFeedback(a, given, r.done);
    const givenSquare = given.slice(-2);
    const marks = new Map<Key, string>([[a.square as Key, 'v-right']]);
    if (!a.right && givenSquare !== a.square) marks.set(givenSquare as Key, 'v-wrong');
    this.mark(marks);
    this.body.querySelector<HTMLElement>('.v-overlay')!.textContent = '';
    const ask = this.body.querySelector('.v-ask')!;
    const say = (g: string) => (a.move ? `${pieceLabel(g[0])} ${g.slice(1)}` : g);
    ask.innerHTML = a.right
      ? `<strong>${a.move ? a.move.san : a.square}</strong> ✓`
      : a.move
        ? `It was <strong>${a.move.san}</strong> (${say(expected(a))}); you said ${say(given)}.`
        : `That was <strong>${a.given}</strong>. This is <strong>${a.square}</strong>.`;
    this.timer = window.setTimeout(() => (r.done ? this.finish() : this.show()), a.right ? SHOW_MS.right : SHOW_MS.wrong);
  }

  /** Make the move's answer: right, the move stays; wrong, the board shows the written move instead. */
  private madeFeedback(a: { right: boolean; square: string; move?: { fen: string; uci: string; san: string } }, given: string, done: boolean): void {
    if (!this.cg || !a.move) return;
    this.cg.set({ movable: { color: undefined, dests: new Map() } });
    this.body.querySelector<HTMLElement>('.v-overlay')!.textContent = '';
    const ask = this.body.querySelector('.v-ask')!;
    const from = a.move.uci.slice(0, 2) as Key;
    if (a.right) {
      this.mark(new Map([[from, 'v-right'], [a.square as Key, 'v-right']]));
      ask.innerHTML = `<strong>${a.move.san}</strong> ✓`;
    } else {
      const playedSan = sanOf(a.move.fen, given);
      const after = new Chess(a.move.fen);
      after.move(a.move.san);
      this.cg.set({ fen: after.fen(), lastMove: [from, a.square as Key] });
      this.mark(new Map([[from, 'v-right'], [a.square as Key, 'v-right']]));
      ask.innerHTML = `<strong>${a.move.san}</strong> is this move${playedSan ? `; you played ${playedSan}` : ''}.`;
    }
    this.timer = window.setTimeout(() => (done ? this.finish() : this.show()), a.right ? SHOW_MS.right : SHOW_MS.wrong);
  }

  private finish(): void {
    const r = this.round;
    if (!r) return;
    const result = r.result();
    const isBest = this.results.add(result);
    const misses = r.answers.filter((a) => !a.right);
    this.stop();
    const stage = result.level ?? 1;
    const coach = LEVELS[stage - 1].coach.name;
    this.dialog.querySelector('[data-vback]')!.textContent = 'Back to Train';
    this.body.innerHTML = `
      <section class="p-focus v-end">
        <p class="v-score"></p>
        <p class="v-pass"></p>
        <p class="p-meta v-best"></p>
        ${misses.length ? '<h3>To look at again</h3><ul class="v-misses"></ul>' : ''}
        <div class="v-buttons"><button type="button" data-vsetup>Change drill</button><button type="button" class="primary" data-vstart>Again</button></div>
      </section>`;
    this.body.querySelector('.v-score')!.textContent = `${result.right} / ${result.total} right in ${formatTime(result.ms)}`;
    this.body.querySelector('.v-pass')!.textContent = passes(result)
      ? `${coach}'s stage passed ✓`
      : `${coach}'s stage: ${PASS_RIGHT} right within ${formatTime(targetMs(result.drill, stage, result.total))} to pass.`;
    const best = this.results.best(result.drill, result.side);
    this.body.querySelector('.v-best')!.textContent = isBest ? 'A new best for this drill and side.' : best ? `Your best: ${bestText(best)}` : '';
    const list = this.body.querySelector('.v-misses');
    for (const m of misses) {
      const li = document.createElement('li');
      const view = this.side === 'mixed' ? ` (as ${m.orientation === 'white' ? 'White' : 'Black'})` : '';
      li.textContent = m.make && m.move ? `${m.move.san}: you played ${sanOf(m.move.fen, m.given) ?? m.given}${view}` : m.move ? `${m.move.san}: you said ${pieceLabel(m.given[0])} ${m.given.slice(1)}${view}` : `${m.square}: you tapped ${m.given}${view}`;
      list?.append(li);
    }
  }
}

/** The SAN of a move given by its squares in `fen` (a pawn reaching the last rank becomes a queen). */
function sanOf(fen: string, squares: string): string | undefined {
  try {
    return new Chess(fen).move({ from: squares.slice(0, 2), to: squares.slice(2, 4), promotion: 'q' }).san;
  } catch {
    return undefined;
  }
}

function pieceLabel(k: string): string {
  return PIECES.find(([p]) => p === k)?.[1] ?? k;
}

function bestText(r: VisionResult): string {
  return `${r.right} / ${r.total} in ${formatTime(r.ms)}`;
}
