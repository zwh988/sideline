// The Board vision screen (task 8.2): pick a drill and a side, play a round of 20 squares, see the result.
// Its own dialog and its own empty board (no coordinates), so it leaves the game screen alone.
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Key } from '@lichess-org/chessground/types';
import { FILES, RANKS, ROUND_SIZE, VisionResults, VisionRound, formatTime, makeQuestions, type VisionDrill, type VisionResult, type VisionSide } from './vision';

const DRILLS: { id: VisionDrill; name: string; how: string }[] = [
  { id: 'find', name: 'Find it', how: 'I name a square, you tap it.' },
  { id: 'name', name: 'Name it', how: 'A square lights up, you name it.' },
];
const SIDES: { id: VisionSide; name: string }[] = [
  { id: 'white', name: 'As White' },
  { id: 'black', name: 'As Black' },
  { id: 'mixed', name: 'Both' },
];
/** How long a right or wrong answer stays on the board before the next square. */
const SHOW_MS = { right: 350, wrong: 1100 };

export class VisionScreen {
  readonly dialog: HTMLDialogElement;
  private body: HTMLElement;
  private drill: VisionDrill = 'find';
  private side: VisionSide = 'white';
  private round?: VisionRound;
  private cg?: Api;
  private resize?: ResizeObserver;
  private waiting = false;
  private picked: { file?: string; rank?: string } = {};
  private timer?: number;

  constructor(root: HTMLElement, private results: VisionResults, private onBack: () => void) {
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
    this.renderSetup();
    if (!this.dialog.open) this.dialog.show();
  }

  close(): void {
    if (this.dialog.open) this.dialog.close();
  }

  private stop(): void {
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
    if (t.dataset.vback !== undefined) {
      if (this.round && !this.round.done) return void (this.stop(), this.renderSetup()); // a round in progress: back to the choice
      return this.onBack();
    }
    if (t.dataset.vdrill) {
      this.drill = t.dataset.vdrill as VisionDrill;
      return this.renderSetup();
    }
    if (t.dataset.vside) {
      this.side = t.dataset.vside as VisionSide;
      return this.renderSetup();
    }
    if (t.dataset.vstart !== undefined) return this.start();
    if (t.dataset.vsetup !== undefined) return void (this.stop(), this.renderSetup());
    if (t.dataset.vfile) {
      this.picked.file = t.dataset.vfile;
      return this.pickPart();
    }
    if (t.dataset.vrank) {
      this.picked.rank = t.dataset.vrank;
      return this.pickPart();
    }
  }

  // ---- setup ----

  private renderSetup(): void {
    this.dialog.querySelector('[data-vback]')!.textContent = 'Back to Train';
    const seg = (items: { id: string; name: string }[], attr: string, current: string) =>
      `<div class="v-seg" role="group">${items.map((i) => `<button type="button" data-${attr}="${i.id}" aria-pressed="${i.id === current}">${i.name}</button>`).join('')}</div>`;
    const drill = DRILLS.find((d) => d.id === this.drill)!;
    const best = this.results.best(this.drill, this.side);
    this.body.innerHTML = `
      <section class="p-focus v-setup">
        <p class="v-lead">Know every square by name, from both sides, without the letters on the board. Rounds of ${ROUND_SIZE} squares, no clock: your time shows at the end.</p>
        <h3>Drill</h3>
        ${seg(DRILLS, 'vdrill', this.drill)}
        <p class="p-meta"></p>
        <h3>Board seen from</h3>
        ${seg(SIDES, 'vside', this.side)}
        <p class="p-meta v-best"></p>
        <button type="button" class="primary p-start" data-vstart>Start</button>
      </section>`;
    this.body.querySelector('.v-setup > .p-meta')!.textContent = drill.how;
    this.body.querySelector('.v-best')!.textContent = best ? `Your best: ${bestText(best)}` : 'No rounds yet with this drill and side.';
  }

  // ---- a round ----

  private start(): void {
    this.stop();
    this.round = new VisionRound(this.drill, this.side, makeQuestions(this.side));
    this.dialog.querySelector('[data-vback]')!.textContent = 'Stop';
    const pads = this.drill === 'name'
      ? `<div class="v-pads">
          <div class="v-pad" role="group" aria-label="File">${[...FILES].map((f) => `<button type="button" data-vfile="${f}">${f}</button>`).join('')}</div>
          <div class="v-pad" role="group" aria-label="Rank">${[...RANKS].map((r) => `<button type="button" data-vrank="${r}">${r}</button>`).join('')}</div>
        </div>`
      : '';
    this.body.innerHTML = `
      <div class="v-round">
        <div class="v-top"><p class="v-ask" aria-live="polite"></p><span class="p-meta v-count"></span></div>
        <div class="v-board-wrap"><div class="cg-wrap v-board"></div></div>
        ${pads}
      </div>`;
    const el = this.body.querySelector<HTMLElement>('.v-board')!;
    this.cg = Chessground(el, {
      fen: '8/8/8/8/8/8/8/8',
      coordinates: false,
      movable: { free: false, color: undefined },
      draggable: { enabled: false },
      premovable: { enabled: false },
      highlight: { lastMove: false, check: false },
      animation: { enabled: false },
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
    this.picked = {};
    this.waiting = false;
    this.cg.set({ orientation: q.orientation });
    this.mark(this.drill === 'name' ? new Map([[q.square as Key, 'v-target']]) : new Map());
    const side = this.side === 'mixed' ? ` <span class="p-meta">(as ${q.orientation === 'white' ? 'White' : 'Black'})</span>` : '';
    const ask = this.body.querySelector('.v-ask')!;
    ask.innerHTML = this.drill === 'find' ? `Tap <strong>${q.square}</strong>${side}` : `Which square is lit?${side}`;
    this.body.querySelector('.v-count')!.textContent = `${r.index + 1} / ${r.questions.length}`;
    this.markPads();
  }

  /** Replaces the marked squares (chessground's `set` merges highlight maps, so old marks would stay). */
  private mark(marks: Map<Key, string>): void {
    if (!this.cg) return;
    this.cg.state.highlight.custom = marks;
    this.cg.redrawAll();
  }

  private onSquare(key: Key): void {
    this.cg?.selectSquare(null);
    if (this.drill !== 'find' || this.waiting) return;
    this.submit(key);
  }

  private pickPart(): void {
    if (this.waiting) return;
    this.markPads();
    if (this.picked.file && this.picked.rank) this.submit(this.picked.file + this.picked.rank);
  }

  private markPads(): void {
    for (const b of this.body.querySelectorAll<HTMLButtonElement>('[data-vfile]')) b.setAttribute('aria-pressed', String(b.dataset.vfile === this.picked.file));
    for (const b of this.body.querySelectorAll<HTMLButtonElement>('[data-vrank]')) b.setAttribute('aria-pressed', String(b.dataset.vrank === this.picked.rank));
  }

  private submit(given: string): void {
    const r = this.round;
    const a = r?.answer(given);
    if (!r || !a || !this.cg) return;
    this.waiting = true;
    const marks = new Map<Key, string>([[a.square as Key, 'v-right']]);
    if (!a.right) marks.set(a.given as Key, 'v-wrong');
    this.mark(marks);
    const ask = this.body.querySelector('.v-ask')!;
    ask.innerHTML = a.right ? `<strong>${a.square}</strong> ✓` : `That was <strong>${a.given}</strong>. This is <strong>${a.square}</strong>.`;
    this.timer = window.setTimeout(() => (r.done ? this.finish() : this.show()), a.right ? SHOW_MS.right : SHOW_MS.wrong);
  }

  private finish(): void {
    const r = this.round;
    if (!r) return;
    const result = r.result();
    const isBest = this.results.add(result);
    const misses = r.answers.filter((a) => !a.right);
    this.stop();
    this.dialog.querySelector('[data-vback]')!.textContent = 'Back to Train';
    this.body.innerHTML = `
      <section class="p-focus v-end">
        <p class="v-score"></p>
        <p class="p-meta v-best"></p>
        ${misses.length ? '<h3>To look at again</h3><ul class="v-misses"></ul>' : ''}
        <div class="v-buttons"><button type="button" data-vsetup>Change drill</button><button type="button" class="primary" data-vstart>Again</button></div>
      </section>`;
    this.body.querySelector('.v-score')!.textContent = `${result.right} / ${result.total} right in ${formatTime(result.ms)}`;
    const best = this.results.best(result.drill, result.side);
    this.body.querySelector('.v-best')!.textContent = isBest ? 'A new best for this drill and side.' : best ? `Your best: ${bestText(best)}` : '';
    const list = this.body.querySelector('.v-misses');
    for (const m of misses) {
      const li = document.createElement('li');
      const view = this.side === 'mixed' ? ` (as ${m.orientation === 'white' ? 'White' : 'Black'})` : '';
      li.textContent = this.drill === 'find' ? `${m.square}: you tapped ${m.given}${view}` : `${m.square}: you said ${m.given}${view}`;
      list?.append(li);
    }
  }
}

function bestText(r: VisionResult): string {
  return `${r.right} / ${r.total} in ${formatTime(r.ms)}`;
}
