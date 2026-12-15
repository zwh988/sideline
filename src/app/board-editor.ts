// The board editor (decision 92): set up a position by hand (from a video, a book, a picture) and play it against
// the coach. Phone-first: tap a piece in the tray, then tap squares to place it; tap a placed piece with the same
// tool to take it off (or use Erase); with Move, tap a piece then a square to move it. The rules are in
// `boardsetup.ts`; this is the screen. Its own dialog and board, like Board vision, so the game screen stays as it is.
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Key, Piece, Role } from '@lichess-org/chessground/types';
import { RIGHTS, START_FEN, checkSetup, possibleRights, type Right, type Setup, type Side } from './boardsetup';

const ROLE: Record<string, Role> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const LETTER: Record<Role, string> = { king: 'k', queen: 'q', rook: 'r', bishop: 'b', knight: 'n', pawn: 'p' };
const RIGHT_NAMES: Record<Right, string> = { K: 'White O-O', Q: 'White O-O-O', k: 'Black O-O', q: 'Black O-O-O' };

/** A tray tool: a piece letter (capital for White), Move, or Erase. */
type Tool = string | 'move' | 'erase';

export interface EditorDeps {
  /** Play this position against the coach, the player on `color`. */
  play: (fen: string, color: 'white' | 'black') => void;
  /** The editor was left without playing (Cancel, back). */
  cancel: () => void;
  /** The game on the board now, to start from it. */
  currentFen: () => string | undefined;
}

export class BoardEditor {
  readonly dialog: HTMLDialogElement;
  private cg?: Api;
  private resize?: ResizeObserver;
  private tool: Tool = 'move';
  private turn: Side = 'w';
  private wanted: Record<Right, boolean> = { K: true, Q: true, k: true, q: true };
  private playAs?: 'white' | 'black';
  private q: <T extends HTMLElement>(sel: string) => T;

  constructor(root: HTMLElement, private deps: EditorDeps) {
    this.dialog = document.createElement('dialog');
    this.dialog.id = 'editor-screen';
    this.dialog.className = 'history editor-screen';
    this.dialog.setAttribute('aria-label', 'Set up a position');
    const tray = (color: 'w' | 'b') =>
      ['k', 'q', 'r', 'b', 'n', 'p']
        .map((l) => {
          const letter = color === 'w' ? l.toUpperCase() : l;
          const name = `${color === 'w' ? 'White' : 'Black'} ${ROLE[l]}`;
          return `<button class="be-tool" data-tool="${letter}" aria-label="${name}" title="${name}"><span class="piece-icon ${ROLE[l]} ${color === 'w' ? 'white' : 'black'}"></span></button>`;
        })
        .join('');
    this.dialog.innerHTML = `
      <div class="history-head"><h2>Set up a position</h2><button class="ghost" data-id="cancel">Cancel</button></div>
      <p class="history-note">Tap a piece below, then tap squares to place it. Tap it again on a square to take it off. Move: tap a piece, then where it goes.</p>
      <div class="be-tray" role="toolbar" aria-label="Pieces">
        <div class="be-row">${tray('w')}<button class="be-tool be-word" data-tool="move" aria-pressed="true">Move</button></div>
        <div class="be-row">${tray('b')}<button class="be-tool be-word" data-tool="erase">Erase</button></div>
      </div>
      <div class="be-board-wrap"><div class="cg-wrap be-board"></div></div>
      <div class="be-quick">
        <button class="ghost" data-id="empty">Clear</button>
        <button class="ghost" data-id="start">Start position</button>
        <button class="ghost" data-id="current">This game</button>
        <button class="ghost" data-id="flip">Flip board</button>
      </div>
      <div class="be-options">
        <label>To move <select data-id="turn"><option value="w">White</option><option value="b">Black</option></select></label>
        <label>You play <select data-id="color"><option value="turn">The side to move</option><option value="white">White</option><option value="black">Black</option></select></label>
        <fieldset class="be-castle"><legend>Castling still allowed</legend>${RIGHTS.map((r) => `<label><input type="checkbox" data-right="${r}" checked> ${RIGHT_NAMES[r]}</label>`).join('')}</fieldset>
        <label class="be-fen">FEN <input data-id="fen" spellcheck="false" autocomplete="off" autocapitalize="off"></label>
      </div>
      <p class="be-note" data-id="note" aria-live="polite"></p>
      <div class="sheet-buttons"><button class="primary" data-id="play">Play from here</button></div>`;
    root.append(this.dialog);
    this.q = <T extends HTMLElement>(sel: string) => this.dialog.querySelector<T>(`[data-id="${sel}"]`)!;

    this.dialog.querySelector('.be-tray')!.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tool]');
      if (b) this.pickTool(b.dataset.tool!);
    });
    this.q('cancel').addEventListener('click', () => this.leave());
    this.q('empty').addEventListener('click', () => this.load('4k3/8/8/8/8/8/8/4K3 w - - 0 1', true));
    this.q('start').addEventListener('click', () => this.load(START_FEN));
    this.q('current').addEventListener('click', () => {
      const fen = this.deps.currentFen();
      if (fen) this.load(fen);
    });
    this.q('flip').addEventListener('click', () => this.cg?.toggleOrientation());
    this.q<HTMLSelectElement>('turn').addEventListener('change', (e) => {
      this.turn = (e.target as HTMLSelectElement).value as Side;
      this.update();
    });
    this.q<HTMLSelectElement>('color').addEventListener('change', (e) => {
      const v = (e.target as HTMLSelectElement).value;
      this.playAs = v === 'white' || v === 'black' ? v : undefined;
      this.update();
    });
    this.dialog.querySelector('.be-castle')!.addEventListener('change', (e) => {
      const box = e.target as HTMLInputElement;
      this.wanted[box.dataset.right as Right] = box.checked;
      this.update();
    });
    // A FEN typed or pasted in loads onto the board (the way in for a FEN found somewhere).
    this.q<HTMLInputElement>('fen').addEventListener('change', (e) => {
      const text = (e.target as HTMLInputElement).value.trim();
      if (text.split('/').length === 8) this.load(text);
    });
    this.q('play').addEventListener('click', () => this.play());
  }

  get isOpen(): boolean {
    return this.dialog.open;
  }

  /** Opens on a position: the game on the board if there is one, else the start. */
  open(): void {
    this.tool = 'move';
    this.playAs = undefined;
    this.q<HTMLSelectElement>('color').value = 'turn';
    if (!this.dialog.open) this.dialog.show();
    if (!this.cg) this.makeBoard();
    this.q('current').hidden = !this.deps.currentFen();
    this.load(this.deps.currentFen() ?? START_FEN);
    this.pickTool('move');
  }

  close(): void {
    if (this.dialog.open) this.dialog.close();
  }

  /** Cancel, and the back button: closes, and the opener comes back. */
  leave(): void {
    this.close();
    this.deps.cancel();
  }

  private makeBoard(): void {
    const el = this.dialog.querySelector<HTMLElement>('.be-board')!;
    this.cg = Chessground(el, {
      fen: START_FEN,
      coordinates: true,
      movable: { free: true, color: 'both', showDests: false },
      draggable: { enabled: true, deleteOnDropOff: true },
      premovable: { enabled: false },
      highlight: { lastMove: false, check: false },
      animation: { enabled: true, duration: 150 },
      events: { select: (key) => this.onSquare(key), change: () => this.update() },
    });
    // Chessground measures once: re-measure when the board's box changes (CLAUDE.md gotcha).
    this.resize = new ResizeObserver(() => this.cg?.redrawAll());
    this.resize.observe(el);
  }

  /** Puts a FEN on the board, with its side to move and castling. `fresh`: an empty board keeps the options. */
  private load(fen: string, fresh = false): void {
    const fields = fen.trim().split(/\s+/);
    this.cg?.set({ fen: fields[0], lastMove: undefined });
    this.cg?.selectSquare(null);
    if (!fresh) {
      this.turn = fields[1] === 'b' ? 'b' : 'w';
      const rights = fields[2] ?? '-';
      for (const r of RIGHTS) this.wanted[r] = fields.length < 3 || rights.includes(r);
    }
    this.q<HTMLSelectElement>('turn').value = this.turn;
    this.update();
  }

  private pickTool(tool: Tool): void {
    this.tool = tool;
    this.cg?.selectSquare(null);
    for (const b of this.dialog.querySelectorAll<HTMLElement>('[data-tool]')) b.setAttribute('aria-pressed', String(b.dataset.tool === tool));
    // Placing or erasing: a tap is a square, not a pick-up (no dragging pieces around by accident).
    this.cg?.set({ movable: { free: true, color: tool === 'move' ? 'both' : undefined }, draggable: { enabled: tool === 'move' } });
  }

  private onSquare(key: Key): void {
    if (!this.cg || this.tool === 'move') return;
    const here = this.cg.state.pieces.get(key);
    let piece: Piece | undefined;
    if (this.tool !== 'erase') {
      const color = this.tool === this.tool.toUpperCase() ? 'white' : 'black';
      const role = ROLE[this.tool.toLowerCase()];
      // The same piece again takes it off: one tool both places and removes.
      piece = here && here.role === role && here.color === color ? undefined : { role, color };
    }
    this.cg.setPieces(new Map([[key, piece]]));
    this.cg.selectSquare(null);
    this.update();
  }

  private setup(): Setup {
    const out: Setup = {};
    for (const [key, p] of this.cg?.state.pieces ?? []) out[key] = p.color === 'white' ? LETTER[p.role].toUpperCase() : LETTER[p.role];
    return out;
  }

  /** The FEN, castling boxes, the note and the Play button follow the board. */
  private update(): void {
    const setup = this.setup();
    const can = possibleRights(setup);
    for (const box of this.dialog.querySelectorAll<HTMLInputElement>('[data-right]')) {
      const r = box.dataset.right as Right;
      box.disabled = !can[r];
      box.checked = can[r] && this.wanted[r];
    }
    const result = checkSetup(setup, this.turn, this.wanted);
    const fenBox = this.q<HTMLInputElement>('fen');
    const play = this.q<HTMLButtonElement>('play');
    const note = this.q('note');
    if (result.ok) {
      if (document.activeElement !== fenBox) fenBox.value = result.fen;
      const color = this.playAs ?? (this.turn === 'w' ? 'white' : 'black');
      const side = color === 'white' ? 'White' : 'Black';
      play.textContent = `Play from here as ${side}`;
      play.disabled = false;
      const first = (this.turn === 'w') === (color === 'white') ? 'you move first' : 'the coach moves first';
      note.textContent = `${this.turn === 'w' ? 'White' : 'Black'} to move, so ${first}.`;
      note.classList.remove('be-wrong');
    } else {
      play.textContent = 'Play from here';
      play.disabled = true;
      note.textContent = result.message;
      note.classList.add('be-wrong');
    }
  }

  private play(): void {
    const result = checkSetup(this.setup(), this.turn, this.wanted);
    if (!result.ok) return;
    const color = this.playAs ?? (this.turn === 'w' ? 'white' : 'black');
    this.close();
    this.deps.play(result.fen, color);
  }
}
