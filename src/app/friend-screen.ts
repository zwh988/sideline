// The Friends screen (task 9.3): your name, a new game (live with a clock, or daily),
// joining with a code, and your games (your move first). Only the screen: the games
// themselves are FriendGame (src/friend/) driven from ui.ts. This builds the DOM from
// plain data and calls back; it keeps no game state.
import { BASE_MINUTES, DEFAULT_CLOCK_ID, INC_SECONDS, clockLabel, presetById } from './clock';

export type FriendColor = 'white' | 'black' | 'random';

/** What a new game is made with. */
export interface NewFriendGame {
  kind: 'live' | 'daily';
  /** Live: a time control id, "minutes+seconds" (`presetById`). */
  preset: string;
  /** Daily: days per move. */
  days: 1 | 2 | 3 | 7;
  color: FriendColor;
}

/** One of your games, as the list shows it. */
export interface FriendListItem {
  key: string;
  code: string;
  opponent?: string;
  /** "Live 5 | 3", "Daily, 3 days a move". */
  timeText: string;
  state: 'waiting' | 'your-move' | 'their-move' | 'over';
  /** e.g. "You won on time", "Draw by agreement" (over); "2 days left" (daily, your move). */
  detail?: string;
  updatedAt: number;
}

export interface FriendScreenHandlers {
  name(): string;
  setName(name: string): void;
  create(g: NewFriendGame): void;
  join(code: string): void;
  open(key: string): void;
  forget(key: string): void;
  share(code: string): void;
  cancelWaiting(): void;
  back(): void;
}

const DAYS = [1, 2, 3, 7] as const;
const NEW_KEY = 'sideline.friend.new';

function loadNew(): NewFriendGame {
  try {
    const s = JSON.parse(localStorage.getItem(NEW_KEY) ?? 'null');
    if (s && (s.kind === 'live' || s.kind === 'daily')) return { kind: s.kind, preset: presetById(s.preset) ? s.preset! : DEFAULT_CLOCK_ID, days: s.days ?? 3, color: s.color ?? 'random' };
  } catch {
    /* defaults */
  }
  return { kind: 'live', preset: DEFAULT_CLOCK_ID, days: 3, color: 'random' };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function timeText(tc: { kind: 'live'; base: number; inc: number } | { kind: 'daily'; days: number } | undefined): string {
  if (!tc) return 'No clock';
  if (tc.kind === 'daily') return `Daily, ${tc.days} day${tc.days === 1 ? '' : 's'} a move`;
  return `Live ${clockLabel(Math.round(tc.base / 60000), Math.round(tc.inc / 1000))}`;
}

export class FriendScreen {
  readonly dialog: HTMLDialogElement;
  private body: HTMLElement;
  readonly note: HTMLElement;
  private choice = loadNew();
  /** A game just made, waiting for the friend: its code is shown big. */
  waiting?: { code: string; timeText: string };
  /** A code to join, kept in the box (from a join link, waiting for the player's name). */
  joinCode?: string;

  constructor(
    root: HTMLElement,
    private h: FriendScreenHandlers,
  ) {
    this.dialog = el('dialog', 'history puzzles-screen friends-screen');
    this.dialog.setAttribute('aria-label', 'Play a friend');
    this.dialog.id = 'friends-screen';
    const head = el('div', 'history-head');
    head.append(el('h2', '', 'Play a friend'));
    const back = el('button', 'ghost', 'Back to play');
    back.addEventListener('click', () => h.back());
    head.append(back);
    this.body = el('div', 'friends-body');
    this.note = el('p', 'history-note');
    this.note.setAttribute('aria-live', 'polite');
    this.dialog.append(head, this.body, this.note);
    root.append(this.dialog);
  }

  get isOpen(): boolean {
    return this.dialog.open;
  }

  open(items: FriendListItem[]): void {
    this.render(items);
    if (!this.dialog.open) this.dialog.show();
  }

  close(): void {
    if (this.dialog.open) this.dialog.close();
  }

  say(text: string): void {
    this.note.textContent = text;
  }

  render(items: FriendListItem[]): void {
    const b = this.body;
    b.replaceChildren();

    if (this.waiting) {
      const card = el('section', 'friend-card friend-waiting');
      card.append(el('h3', '', 'Send this code to your friend'));
      const code = el('div', 'friend-code', this.waiting.code);
      code.setAttribute('aria-label', `Code ${[...this.waiting.code].join(' ')}`);
      card.append(code, el('p', 'history-note', `${this.waiting.timeText}. The game starts on the board when they join. You can leave this screen; the game waits in your list.`));
      const row = el('div', 'history-foot');
      const share = el('button', 'primary', 'share' in navigator ? 'Share the link' : 'Copy the link');
      share.addEventListener('click', () => this.h.share(this.waiting!.code));
      const cancel = el('button', '', 'Cancel this game');
      cancel.addEventListener('click', () => this.h.cancelWaiting());
      row.append(share, cancel);
      card.append(row);
      b.append(card);
    }

    // Your name.
    const nameCard = el('section', 'friend-card');
    const nameLabel = el('label', 'friend-name', 'Your name ');
    const name = el('input');
    name.type = 'text';
    name.maxLength = 24;
    name.placeholder = 'Shown to your friend';
    name.value = this.h.name();
    name.addEventListener('change', () => this.h.setName(name.value));
    nameLabel.append(name);
    nameCard.append(nameLabel);
    b.append(nameCard);

    // New game.
    const make = el('section', 'friend-card');
    make.append(el('h3', '', 'New game'));
    const kinds = el('div', 'seg');
    kinds.setAttribute('role', 'group');
    kinds.setAttribute('aria-label', 'Kind of game');
    for (const [k, label] of [['live', 'Live'], ['daily', 'Daily']] as const) {
      const btn = el('button', 'seg-item', label);
      btn.setAttribute('aria-pressed', String(this.choice.kind === k));
      btn.addEventListener('click', () => {
        this.choice.kind = k;
        this.render(items);
      });
      kinds.append(btn);
    }
    make.append(kinds);
    make.append(
      el('p', 'history-note', this.choice.kind === 'live' ? 'Both of you play now, with a clock each.' : 'A move a day, like letters: play when you have a minute. Several at once is fine.'),
    );
    const opts = el('div', 'settings-list');
    if (this.choice.kind === 'live') {
      // Base time and increment apart, like Chess.com.
      const [b0, i0] = (presetById(this.choice.preset)?.id ?? DEFAULT_CLOCK_ID).split('+');
      const base = el('select');
      for (const b of BASE_MINUTES) base.append(new Option(`${b} min`, String(b), false, String(b) === b0));
      const inc = el('select');
      for (const i of INC_SECONDS) inc.append(new Option(i ? `+${i} s` : 'No increment', String(i), false, String(i) === i0));
      const pick = () => (this.choice.preset = `${base.value}+${inc.value}`);
      base.addEventListener('change', pick);
      inc.addEventListener('change', pick);
      const l = el('label', '', 'Time ');
      l.append(base);
      const l2 = el('label', '', 'Added per move ');
      l2.append(inc);
      opts.append(l, l2);
    } else {
      const l = el('label', '', 'Time per move ');
      const s = el('select');
      for (const d of DAYS) s.append(new Option(`${d} day${d === 1 ? '' : 's'}`, String(d), false, d === this.choice.days));
      s.addEventListener('change', () => (this.choice.days = Number(s.value) as NewFriendGame['days']));
      l.append(s);
      opts.append(l);
    }
    const cl = el('label', '', 'You play ');
    const cs = el('select');
    for (const [v, t] of [['random', 'Random'], ['white', 'White'], ['black', 'Black']]) cs.append(new Option(t, v, false, v === this.choice.color));
    cs.addEventListener('change', () => (this.choice.color = cs.value as FriendColor));
    cl.append(cs);
    opts.append(cl);
    make.append(opts);
    const create = el('button', 'primary', 'Create game');
    create.addEventListener('click', () => {
      try {
        localStorage.setItem(NEW_KEY, JSON.stringify(this.choice));
      } catch {
        /* not critical */
      }
      this.h.create({ ...this.choice });
    });
    const foot = el('div', 'history-foot');
    foot.append(create);
    make.append(foot);
    b.append(make);

    // Join.
    const join = el('section', 'friend-card');
    join.append(el('h3', '', 'Join a game'));
    const jrow = el('div', 'history-foot');
    const code = el('input', 'friend-code-input');
    code.type = 'text';
    code.placeholder = 'Code, e.g. KRT-MZP';
    code.autocapitalize = 'characters';
    code.spellcheck = false;
    code.autocomplete = 'off';
    code.setAttribute('autocorrect', 'off');
    code.setAttribute('aria-label', 'Game code');
    if (this.joinCode) code.value = this.joinCode;
    const go = el('button', 'primary', 'Join');
    const doJoin = () => code.value.trim() && this.h.join(code.value);
    go.addEventListener('click', doJoin);
    code.addEventListener('keydown', (e) => e.key === 'Enter' && doJoin());
    jrow.append(code, go);
    join.append(jrow);
    b.append(join);

    // Your games: your move first, then theirs, waiting, and the last few finished.
    const order = { 'your-move': 0, 'their-move': 1, waiting: 2, over: 3 } as const;
    const sorted = [...items].sort((a, x) => order[a.state] - order[x.state] || x.updatedAt - a.updatedAt);
    const active = sorted.filter((i) => i.state !== 'over');
    const over = sorted.filter((i) => i.state === 'over').slice(0, 5);
    if (active.length || over.length) {
      const games = el('section', 'friend-card');
      games.append(el('h3', '', 'Your games'));
      const list = el('ul', 'friend-list');
      for (const i of [...active, ...over]) list.append(this.item(i));
      games.append(list);
      if (over.length) games.append(el('p', 'history-note', 'Finished games are also in Game review, where the coach can go through them with you.'));
      // When a friend waits for you, your games come first.
      if (active.some((i) => i.state === 'your-move')) b.insertBefore(games, nameCard);
      else b.append(games);
    }

    b.append(
      el(
        'p',
        'history-note',
        'No accounts. Moves travel through public Nostr relays, encrypted with the game code, so only someone with the code can read them. Each phone keeps its own copy of the game.',
      ),
    );
  }

  private item(i: FriendListItem): HTMLElement {
    const li = el('li', `friend-item ${i.state}`);
    const open = el('button', 'friend-open');
    const who = el('span', 'friend-who', i.opponent ? i.opponent : 'Waiting for a friend');
    const state = el(
      'span',
      'friend-state',
      i.state === 'your-move' ? 'Your move' : i.state === 'their-move' ? 'Their move' : i.state === 'waiting' ? `Code ${i.code}` : i.detail ?? 'Finished',
    );
    if (i.state === 'your-move') {
      const dot = el('span', 'friend-dot');
      dot.setAttribute('aria-hidden', 'true');
      open.append(dot);
    }
    const meta = el('span', 'friend-meta', i.timeText + (i.detail && i.state !== 'over' ? ` · ${i.detail}` : ''));
    open.append(who, state, meta);
    open.addEventListener('click', () => this.h.open(i.key));
    li.append(open);
    if (i.state === 'over' || i.state === 'waiting') {
      const x = el('button', 'ghost friend-forget', '×');
      x.setAttribute('aria-label', i.state === 'waiting' ? 'Cancel this game' : 'Remove from this list');
      x.addEventListener('click', () => this.h.forget(i.key));
      li.append(x);
    }
    return li;
  }
}
