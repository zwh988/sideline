// A game against a friend, as the UI drives it: create a room or join one by its code, then moves, offers,
// answers and results. Talks through a Transport (relays), merges both seats with protocol.ts, keeps the
// clocks, presence and this phone's list of friend games.
import { Chess } from 'chess.js';
import type { ClockSnapshot } from '../app/clock';
import type { Color } from '../app/game';
import { FriendStore, type FriendEntry } from './friendstore';
import type { Identity } from './identity';
import { PRESENCE_KIND, SEAT_KIND, tagValue, type Filter, type NostrEvent } from './nostr';
import {
  canAbort,
  clockLeft,
  dailyDeadline,
  flagState,
  liveClock,
  merge,
  newer,
  other,
  parseSeatState,
  seatColor,
  takebackTarget,
  uciOk,
  type FlagState,
  type FriendResult,
  type FriendTC,
  type MergedGame,
  type MergedMove,
  type OfferView,
  type Seat,
  type SeatState,
  type Setup,
} from './protocol';
import { decrypt, encrypt, newRoomCode, normalizeCode, roomSecrets, type RoomSecrets } from './room';
import type { Subscription, Transport, TransportStatus } from './transport';

export type FriendErrorCode = 'bad-code' | 'not-found' | 'room-full' | 'not-your-turn' | 'illegal' | 'game-over' | 'not-allowed';

export class FriendError extends Error {
  constructor(
    readonly code: FriendErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'FriendError';
  }
}

export interface FriendGameOptions {
  store?: FriendStore;
  /** Wall clock (ms); tests inject it. */
  now?: () => number;
  /** Heartbeats and the flag check run on timers (default true; tests call `tick()`). */
  timers?: boolean;
}

export interface CreateOptions {
  tc: FriendTC;
  color: Color | 'random';
}

export interface FriendView {
  code: string;
  gid: string;
  seat: Seat;
  myColor: Color;
  tc: FriendTC;
  names: Record<Color, string>;
  opponent: {
    name: string;
    /** The friend has taken the other seat. */
    joined: boolean;
    /** A heartbeat or message from the friend's phone in the last 45 s. */
    online: boolean;
    /** When this phone last heard from the friend (ms). */
    seen?: number;
  };
  moves: MergedMove[];
  fen: string;
  turn: Color;
  myTurn: boolean;
  /** Live games: the clock as this phone shows it (`clockLeft(view.clock, side, now)`, or `ChessClock.restore`). */
  clock?: ClockSnapshot;
  /** Daily games: when the side to move runs out of time (ms). */
  deadline?: number;
  /** An offer waiting for an answer: mine (waiting) or the friend's (answer it). */
  offer?: OfferView & { mine: boolean };
  /** My latest offer, declined (for a short note); cleared by a newer offer. */
  declined?: OfferView;
  result?: FriendResult;
  canAbort: boolean;
  canTakeback: boolean;
  /** As of the last update; `game.flag()` checks at any moment. */
  flag: FlagState;
  status: TransportStatus;
  /** My latest state reached at least one relay ('pending' while sending, 'failed' when none took it yet). */
  sent: 'ok' | 'pending' | 'failed';
  /** This game is a rematch of that one. */
  rematchOf?: string;
  /** Set when another phone took the guest seat first. */
  error?: 'room-full';
}

interface Slot {
  host?: { pk: string; state: SeatState };
  guests: Map<string, { state: SeatState; first: number }>;
}

const ONLINE_MS = 45_000;
const HEARTBEAT_MS = 15_000;

export class FriendGame {
  private slots = new Map<string, Slot>();
  private sub?: Subscription;
  private own!: SeatState;
  private merged!: MergedGame;
  private listeners = new Set<(v: FriendView) => void>();
  private arrivals = new Map<number, { uci: string; at: number }>();
  private cutsSeen = 0;
  private arrivalsReady = false;
  private cutAt = 0;
  private seen?: number;
  private bye = false;
  private loaded = false;
  private pendingDecrypts = new Set<Promise<void>>();
  private lastCreated = 0;
  private queue: Promise<void> = Promise.resolve();
  private sent: FriendView['sent'] = 'pending';
  private retry?: ReturnType<typeof setTimeout>;
  private timers: ReturnType<typeof setInterval>[] = [];
  private unStatus?: () => void;
  private rematchMade = new Set<string>();
  private error?: 'room-full';
  private closed = false;
  private readonly now: () => number;
  private readonly store: FriendStore;
  private readonly useTimers: boolean;
  private currentView!: FriendView;

  private constructor(
    private readonly transport: Transport,
    private readonly identity: Identity,
    readonly code: string,
    private readonly secrets: RoomSecrets,
    opts: FriendGameOptions,
    private gid: string,
    private seat: Seat,
  ) {
    this.now = opts.now ?? Date.now;
    this.store = opts.store ?? new FriendStore();
    this.useTimers = opts.timers ?? true;
  }

  // ------------------------------------------------------------------------------------------------------
  // Opening a game

  /** Makes a room and its first game; share `game.code` with the friend. */
  static async create(transport: Transport, identity: Identity, o: CreateOptions, opts: FriendGameOptions = {}): Promise<FriendGame> {
    const code = newRoomCode();
    const secrets = await roomSecrets(code);
    const now = (opts.now ?? Date.now)();
    const hostColor: Color = o.color === 'random' ? (crypto.getRandomValues(new Uint8Array(1))[0] & 1 ? 'white' : 'black') : o.color;
    const setup: Setup = { gid: newGid(), tc: o.tc, hostColor, created: now };
    const g = new FriendGame(transport, identity, code, secrets, opts, setup.gid, 'host');
    g.own = freshState(setup.gid, 'host', identity.name, now, setup);
    g.recordHost(identity.pubkey, g.own);
    void g.subscribe();
    g.loaded = true;
    g.recompute();
    g.start();
    await g.push();
    return g;
  }

  /** Joins the room's latest game by its code (or continues it, when this phone already has a seat). */
  static join(transport: Transport, identity: Identity, codeInput: string, opts: FriendGameOptions = {}): Promise<FriendGame> {
    return FriendGame.open(transport, identity, codeInput, undefined, opts);
  }

  /** Reopens a given game of a room (from this phone's list). */
  static rejoin(transport: Transport, identity: Identity, code: string, gid: string, opts: FriendGameOptions = {}): Promise<FriendGame> {
    return FriendGame.open(transport, identity, code, gid, opts);
  }

  private static async open(transport: Transport, identity: Identity, codeInput: string, wantGid: string | undefined, opts: FriendGameOptions): Promise<FriendGame> {
    const code = normalizeCode(codeInput);
    if (!code) throw new FriendError('bad-code', 'That is not a game code.');
    const secrets = await roomSecrets(code);
    const g = new FriendGame(transport, identity, code, secrets, opts, wantGid ?? '', 'guest');
    await g.subscribe();
    await Promise.all([...g.pendingDecrypts]);
    try {
      g.pickSeat(wantGid);
    } catch (e) {
      g.sub?.close();
      throw e;
    }
    g.recompute();
    g.loaded = true;
    g.start();
    if (g.needsPush) await g.push();
    return g;
  }

  private needsPush = false;

  /** After the stored events are in: which game, which seat; throws when the room is full or unknown. */
  private pickSeat(wantGid: string | undefined): void {
    const me = this.identity.pubkey;
    const now = this.now();
    let gid = wantGid;
    if (!gid) {
      let best: Setup | undefined;
      for (const s of this.slots.values()) {
        const setup = s.host?.state.setup;
        if (setup && (!best || setup.created > best.created)) best = setup;
      }
      gid = best?.gid ?? this.store.latestInRoom(this.code)?.gid;
    }
    const stored = gid ? this.store.get(gid) : undefined;
    const slot = gid ? this.slots.get(gid) : undefined;
    if (!gid || (!slot?.host && !stored?.own)) throw new FriendError('not-found', 'No game with this code yet. Check the code, or ask your friend to keep the app open a moment.');
    this.gid = gid;
    if (slot?.host?.pk === me || (stored?.seat === 'host' && stored.own)) {
      this.seat = 'host';
      this.own = newer(stored?.own, slot?.host?.pk === me ? slot.host.state : undefined)!;
      if (!slot?.host) this.recordHost(me, this.own);
      if (this.own.name !== this.identity.name && this.identity.name) this.needsPush = true;
      return;
    }
    const guestPk = this.chosenGuest(gid);
    if (guestPk && guestPk !== me) throw new FriendError('room-full', 'Two players are already in this game.');
    this.seat = 'guest';
    const mine = slot?.guests.get(me)?.state;
    this.own = newer(stored?.own, mine) ?? freshState(gid, 'guest', this.identity.name, now);
    if (!mine || (this.identity.name && this.own.name !== this.identity.name)) this.needsPush = true;
  }

  /** The guest seat's key: kept for a rematch, else the host's choice, else the first joiner. */
  private chosenGuest(gid: string): string | undefined {
    const slot = this.slots.get(gid);
    const host = slot?.host?.state;
    if (host?.setup?.guestPk) return host.setup.guestPk;
    if (host?.guest) return host.guest;
    let best: [string, number] | undefined;
    for (const [pk, g] of slot?.guests ?? []) if (!best || g.first < best[1] || (g.first === best[1] && pk < best[0])) best = [pk, g.first];
    return best?.[0];
  }

  // ------------------------------------------------------------------------------------------------------
  // Reading

  get view(): FriendView {
    return this.currentView;
  }

  get gameId(): string {
    return this.gid;
  }

  /** Calls `cb` on every change; returns the unsubscribe. */
  on(cb: (v: FriendView) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Whether a side's time has run out, and whether this phone may claim it (at `now`). */
  flag(now = this.now()): FlagState {
    return flagState(this.merged, this.myColor, now, this.since());
  }

  /** A side's time left (live games). */
  timeLeft(side: Color, now = this.now()): number | undefined {
    const c = this.currentView.clock;
    return c ? Math.max(0, clockLeft(c, side, now)) : undefined;
  }

  // ------------------------------------------------------------------------------------------------------
  // Actions

  move(uci: string): void {
    const g = this.merged;
    this.assertPlaying();
    if (g.turn !== this.myColor) throw new FriendError('not-your-turn', 'It is not your move.');
    if (!uciOk(uci)) throw new FriendError('illegal', 'That move is not legal.');
    const chess = new Chess(g.fen);
    try {
      chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
    } catch {
      throw new FriendError('illegal', 'That move is not legal.');
    }
    const now = this.now();
    let left: number | undefined;
    const tc = g.setup!.tc;
    if (tc.kind === 'live') {
      if (g.moves.length < 2) left = tc.base;
      else {
        const c = liveClock(g, this.since())!;
        const mine = clockLeft(c, this.myColor, now);
        if (mine <= 0) {
          this.declareOwnFlag();
          throw new FriendError('game-over', 'Your time ran out.');
        }
        left = Math.round(mine + tc.inc);
      }
    }
    this.syncMoves();
    this.own.moves.push(left === undefined ? { u: uci, t: now } : { u: uci, l: left, t: now });
    if (this.own.offer?.type === 'takeback') delete this.own.offer;
    this.arrivals.set(g.moves.length, { uci, at: now });
    this.changed();
  }

  resign(): void {
    this.assertPlaying();
    this.end('resign');
  }

  abort(): void {
    this.assertPlaying();
    if (!canAbort(this.merged)) throw new FriendError('not-allowed', 'Too late to abort: resign instead.');
    this.end('abort');
  }

  offerDraw(): void {
    this.assertPlaying();
    const o = this.merged.offer;
    if (o && !this.isMine(o) && o.type === 'draw') return this.answer(true);
    this.makeOffer('draw');
  }

  askTakeback(): void {
    this.assertPlaying();
    const o = this.merged.offer;
    if (o && !this.isMine(o) && o.type === 'takeback') return this.answer(true);
    const to = takebackTarget(this.merged, this.myColor);
    if (to === undefined) throw new FriendError('not-allowed', 'Nothing of yours to take back.');
    this.makeOffer('takeback', to);
  }

  /** Answers the friend's offer (draw, takeback, rematch). */
  answer(accept: boolean): void {
    const o = this.merged.offer;
    if (!o || this.isMine(o)) throw new FriendError('not-allowed', 'No offer to answer.');
    this.own.answer = { id: o.id, accept };
    if (accept && o.type === 'draw') this.own.end = { reason: 'agreement', at: this.merged.moves.length, t: this.now() };
    if (accept && o.type === 'takeback' && o.to !== undefined) {
      this.syncMoves();
      this.own.moves = this.own.moves.slice(0, o.to);
      this.own.cuts = [...this.merged.cuts, o.to];
    }
    this.changed();
  }

  /** Records the friend's time running out (when `flag().claimable`), or this phone's own. */
  claimTimeout(): void {
    this.assertPlaying();
    const f = this.flag();
    if (f.flagged === this.myColor) return this.declareOwnFlag();
    if (!f.claimable) throw new FriendError('not-allowed', 'Their time has not run out.');
    this.end('claim');
  }

  /** After a game: asks for a rematch (colours swapped), or accepts the friend's. */
  rematch(): void {
    if (!this.merged.result) throw new FriendError('not-allowed', 'The game is still on.');
    const o = this.merged.offer;
    if (o && !this.isMine(o) && o.type === 'rematch') return this.answer(true);
    this.makeOffer('rematch');
  }

  /** Changes my display name in this game (the identity keeps the name for later games). */
  rename(name: string): void {
    this.identity.name = name;
    this.own.name = this.identity.name;
    this.changed();
  }

  /** Stops listening; the game stays on the relays and in this phone's list. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.sendPresence(true);
    this.sub?.close();
    this.unStatus?.();
    for (const t of this.timers) clearInterval(t);
    clearTimeout(this.retry);
    this.listeners.clear();
  }

  /** The periodic check (timers call it; tests call it with an injected clock): this phone's own flag. */
  tick(): void {
    if (this.closed || !this.loaded) return;
    const f = this.flag();
    if (f.flagged === this.myColor && !this.merged.result && !this.own.end) return this.declareOwnFlag();
    // show changes that come with time alone: a claim becoming possible, the friend going quiet
    const v = this.currentView;
    const online = !!this.seen && !this.bye && this.now() - this.seen < ONLINE_MS;
    if (v && (v.flag.claimable !== f.claimable || v.flag.flagged !== f.flagged || v.opponent.online !== online)) this.emit();
  }

  // ------------------------------------------------------------------------------------------------------
  // Internals

  private get myColor(): Color {
    return seatColor(this.merged.setup!, this.seat);
  }

  private isMine(o: OfferView): boolean {
    return o.from === this.seat;
  }

  private assertPlaying(): void {
    if (!this.merged.setup) throw new FriendError('not-found', 'The game has not loaded.');
    if (this.merged.result) throw new FriendError('game-over', 'The game is over.');
    if (this.error) throw new FriendError('room-full', 'Two players are already in this game.');
  }

  private makeOffer(type: 'draw' | 'takeback' | 'rematch', to?: number): void {
    const o = this.merged.offer;
    if (o && this.isMine(o) && o.type === type) return; // already waiting
    this.own.offer = { id: newGid(), type, at: this.merged.moves.length, ...(to !== undefined ? { to } : {}) };
    this.changed();
  }

  private end(reason: 'resign' | 'abort' | 'claim' | 'timeout'): void {
    this.own.end = { reason, at: this.merged.moves.length, t: this.now() };
    this.changed();
  }

  private declareOwnFlag(): void {
    if (this.merged.result) return;
    this.end('timeout');
  }

  /** My state's move list and cuts follow the merged game before I add to it. */
  private syncMoves(): void {
    this.own.moves = this.merged.moves.map((m) => (m.left === undefined ? { u: m.uci, t: m.t } : { u: m.uci, l: m.left, t: m.t }));
    this.own.cuts = [...this.merged.cuts];
  }

  /** My state changed: merge, show, publish. */
  private changed(): void {
    this.recompute();
    void this.push();
  }

  private since(): number {
    const n = this.merged.moves.length;
    const last = n ? (this.arrivals.get(n - 1)?.at ?? this.merged.moves[n - 1].t) : (this.merged.setup?.created ?? 0);
    return Math.max(last, this.cutAt);
  }

  private subscribe(): Promise<void> {
    const filters: Filter[] = [
      { kinds: [SEAT_KIND], '#t': [this.secrets.tag] },
      { kinds: [PRESENCE_KIND], '#t': [this.secrets.tag], since: Math.floor(this.now() / 1000) - 60 },
    ];
    return new Promise((resolve) => {
      this.sub = this.transport.subscribe(filters, {
        onEvent: (e) => {
          const p = this.receive(e).finally(() => this.pendingDecrypts.delete(p));
          this.pendingDecrypts.add(p);
        },
        onEose: () => resolve(),
      });
    });
  }

  private async receive(e: NostrEvent): Promise<void> {
    const text = await decrypt(this.secrets.key, e.content);
    if (text === undefined || this.closed) return;
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return;
    }
    if (e.kind === PRESENCE_KIND) {
      const p = data as { gid?: string; bye?: boolean };
      if (e.pubkey !== this.identity.pubkey && p.gid === this.gid && e.pubkey === this.opponentPk()) {
        this.seen = this.now();
        this.bye = !!p.bye;
        if (this.loaded) this.emit();
      }
      return;
    }
    const s = parseSeatState(data);
    if (!s || tagValue(e, 'd') !== `sideline:${s.gid}:${s.seat}`) return;
    if (e.pubkey === this.identity.pubkey) this.lastCreated = Math.max(this.lastCreated, e.created_at);
    if (s.seat === 'host') {
      if (!s.setup && !this.slots.get(s.gid)?.host) return;
      this.recordHost(e.pubkey, s);
    } else {
      const slot = this.slot(s.gid);
      const old = slot.guests.get(e.pubkey);
      slot.guests.set(e.pubkey, { state: newer(old?.state, s)!, first: Math.min(old?.first ?? Infinity, e.created_at) });
    }
    if (!this.loaded) return;
    if (e.pubkey !== this.identity.pubkey && s.gid === this.gid && e.pubkey === this.opponentPk()) {
      this.seen = this.now();
      this.bye = false;
    }
    if (s.gid === this.gid) this.recompute();
    else this.maybeFollowRematch(s);
  }

  private slot(gid: string): Slot {
    let s = this.slots.get(gid);
    if (!s) this.slots.set(gid, (s = { guests: new Map() }));
    return s;
  }

  private recordHost(pk: string, state: SeatState): void {
    const slot = this.slot(state.gid);
    if (slot.host && slot.host.pk !== pk) return; // the seat belongs to whoever made the game
    slot.host = { pk, state: newer(slot.host?.state, state)! };
  }

  private opponentPk(): string | undefined {
    return this.seat === 'host' ? this.chosenGuest(this.gid) : this.slots.get(this.gid)?.host?.pk;
  }

  /** The friend made the rematch game (the host does): follow it. */
  private maybeFollowRematch(s: SeatState): void {
    const setup = this.slots.get(s.gid)?.host?.state.setup;
    if (!setup || setup.prev !== this.gid || this.seat !== 'guest' || setup.guestPk !== this.identity.pubkey) return;
    this.switchTo(setup, 'guest');
    this.own = freshState(setup.gid, 'guest', this.identity.name, this.now());
    this.recompute();
    void this.push();
  }

  private switchTo(setup: Setup, seat: Seat): void {
    this.gid = setup.gid;
    this.seat = seat;
    this.arrivals.clear();
    this.arrivalsReady = true;
    this.cutsSeen = 0;
    this.cutAt = 0;
    this.error = undefined;
  }

  /** The host makes the rematch game once either side accepted. */
  private maybeMakeRematch(): void {
    const g = this.merged;
    if (this.seat !== 'host' || !g.result || this.rematchMade.has(g.gid)) return;
    if (!g.answered.some((a) => a.type === 'rematch' && a.accept)) return;
    for (const s of this.slots.values()) if (s.host?.state.setup?.prev === g.gid) return;
    this.rematchMade.add(g.gid);
    const old = g.setup!;
    const guestPk = this.chosenGuest(g.gid);
    const setup: Setup = { gid: newGid(), tc: old.tc, hostColor: other(old.hostColor), created: this.now(), prev: old.gid, ...(guestPk ? { guestPk } : {}) };
    this.switchTo(setup, 'host');
    this.own = freshState(setup.gid, 'host', this.identity.name, this.now(), setup);
    if (guestPk) this.own.guest = guestPk;
    this.recordHost(this.identity.pubkey, this.own);
    this.recompute();
    void this.push();
  }

  private recompute(): void {
    const slot = this.slot(this.gid);
    let host: SeatState | undefined;
    let guest: SeatState | undefined;
    // my own seat is always my in-memory state: it is never older than what I published
    if (this.seat === 'host') {
      const guestPk = this.chosenGuest(this.gid);
      host = this.own;
      slot.host = { pk: this.identity.pubkey, state: this.own };
      // the host takes the first joiner and says so
      if (!this.own.guest && guestPk && this.loaded) {
        this.own.guest = guestPk;
        void this.push();
      }
      guest = guestPk ? slot.guests.get(guestPk)?.state : undefined;
    } else {
      host = slot.host?.state;
      // only the host's word (or a seat kept for a rematch) can turn this phone away
      const decided = host?.setup?.guestPk ?? host?.guest;
      if (decided && decided !== this.identity.pubkey) {
        this.error = 'room-full';
        guest = slot.guests.get(decided)?.state;
      } else {
        this.error = undefined;
        guest = this.own;
      }
    }
    this.merged = merge(host, guest);
    this.trackArrivals();
    this.maybeMakeRematch();
    this.emit();
  }

  /** When this phone first saw each ply (its clock runs the side to move from there). */
  private trackArrivals(): void {
    const moves = this.merged.moves;
    const now = this.now();
    for (const k of [...this.arrivals.keys()]) if (k >= moves.length) this.arrivals.delete(k);
    moves.forEach((m, i) => {
      const a = this.arrivals.get(i);
      // on opening, a ply's time is the mover's own (best known); afterwards, when this phone got it
      if (!a || a.uci !== m.uci) this.arrivals.set(i, { uci: m.uci, at: this.arrivalsReady ? now : m.t });
    });
    if (this.merged.cuts.length > this.cutsSeen) {
      this.cutsSeen = this.merged.cuts.length;
      this.cutAt = this.arrivalsReady ? now : 0;
    }
    this.arrivalsReady = true;
  }

  private emit(): void {
    if (!this.merged?.setup) return;
    const g = this.merged;
    const me = this.myColor;
    const now = this.now();
    const offer = g.offer ? { ...g.offer, mine: this.isMine(g.offer) } : undefined;
    const myLast = this.own.offer;
    const declined = g.answered.find((a) => a.from === this.seat && !a.accept && a.id === myLast?.id);
    const guestJoined = !!this.chosenGuest(this.gid);
    const opp = other(me);
    const view: FriendView = {
      code: this.code,
      gid: this.gid,
      seat: this.seat,
      myColor: me,
      tc: g.setup!.tc,
      names: g.names,
      opponent: {
        name: g.names[opp],
        joined: this.seat === 'guest' || guestJoined,
        online: !!this.seen && !this.bye && now - this.seen < ONLINE_MS,
        seen: this.seen,
      },
      moves: g.moves,
      fen: g.fen,
      turn: g.turn,
      myTurn: !g.result && g.turn === me && !this.error,
      clock: liveClock(g, this.since()),
      deadline: dailyDeadline(g),
      offer,
      declined: declined ? { id: declined.id, type: declined.type, from: declined.from, color: declined.color, at: declined.at, to: declined.to } : undefined,
      result: g.result,
      canAbort: canAbort(g),
      canTakeback: !g.result && takebackTarget(g, me) !== undefined && !g.offer,
      flag: flagState(g, me, now, this.since()),
      status: this.transport.status,
      sent: this.sent,
      rematchOf: g.setup!.prev,
      error: this.error,
    };
    this.currentView = view;
    this.saveEntry(view);
    for (const l of [...this.listeners]) l(view);
  }

  private saveEntry(v: FriendView): void {
    const entry: Partial<FriendEntry> & Pick<FriendEntry, 'gid'> = {
      gid: v.gid,
      code: v.code,
      seat: v.seat,
      myColor: v.myColor,
      tc: v.tc,
      opponent: v.opponent.name,
      created: this.merged.setup!.created,
      updated: this.now(),
      plies: v.moves.length,
      myTurn: v.myTurn,
      deadline: v.deadline,
      result: v.result,
      finished: !!v.result || !!v.error,
      own: this.own,
    };
    const old = this.store.get(v.gid);
    if (old && old.plies === entry.plies && old.myTurn === entry.myTurn && !!old.result === !!entry.result && old.own?.seq === this.own.seq && old.opponent === entry.opponent) return;
    this.store.upsert(entry);
  }

  /** Publishes my seat's state (queued, so states go out in order). */
  private push(): Promise<void> {
    if (this.closed) return Promise.resolve();
    this.own.seq += 1;
    this.own.t = this.now();
    if (this.identity.name) this.own.name = this.identity.name;
    // created_at grows by at least a second per event (relays keep the newest), so fast moves don't tie
    const created_at = Math.max(Math.floor(this.now() / 1000), this.lastCreated + 1, (this.own.c ?? 0) + 1);
    this.lastCreated = created_at;
    this.own.c = created_at;
    const snapshot = JSON.stringify(this.own);
    const d = `sideline:${this.own.gid}:${this.own.seat}`;
    this.sent = 'pending';
    const run = async () => {
      const content = await encrypt(this.secrets.key, snapshot);
      const e = this.identity.sign({ kind: SEAT_KIND, created_at, tags: [['d', d], ['t', this.secrets.tag]], content });
      await this.send(e);
    };
    this.queue = this.queue.then(run, run);
    return this.queue;
  }

  private async send(e: NostrEvent, attempt = 0): Promise<void> {
    if (this.closed) return;
    const r = await this.transport.publish(e);
    this.sent = r.ok ? 'ok' : 'failed';
    if (this.loaded) this.emit();
    if (!r.ok && this.useTimers && attempt < 20) {
      clearTimeout(this.retry);
      this.retry = setTimeout(() => void this.send(e, attempt + 1), Math.min(30_000, 2000 * 2 ** Math.min(attempt, 4)));
    }
  }

  private sendPresence(bye = false): void {
    const run = async () => {
      const content = await encrypt(this.secrets.key, JSON.stringify({ gid: this.gid, seat: this.seat, ...(bye ? { bye: true } : {}) }));
      const e = this.identity.sign({ kind: PRESENCE_KIND, created_at: Math.floor(this.now() / 1000), tags: [['t', this.secrets.tag]], content });
      await this.transport.publish(e);
    };
    void run().catch(() => undefined);
  }

  private start(): void {
    this.unStatus = this.transport.onStatus(() => this.emit());
    this.sendPresence();
    if (!this.useTimers) return;
    this.timers.push(setInterval(() => this.sendPresence(), HEARTBEAT_MS));
    this.timers.push(setInterval(() => this.tick(), 250));
  }
}

function freshState(gid: string, seat: Seat, name: string, now: number, setup?: Setup): SeatState {
  return { v: 1, gid, seat, seq: 0, t: now, name, ...(setup ? { setup } : {}), moves: [], cuts: [] };
}

function newGid(): string {
  const b = crypto.getRandomValues(new Uint8Array(8));
  return [...b].map((x) => x.toString(36).padStart(2, '0').slice(-2)).join('').slice(0, 12);
}

/**
 * Updates this phone's list of friend games from the relays in one go (for the Friends screen's
 * "your move" marks), without opening each game. Returns the refreshed list.
 */
export async function refreshFriendGames(transport: Transport, identity: Identity, store: FriendStore = new FriendStore(), waitMs = 6000): Promise<FriendEntry[]> {
  const open = store.list().filter((e) => !e.finished);
  if (!open.length) return store.list();
  const byTag = new Map<string, { secrets: RoomSecrets; entries: FriendEntry[] }>();
  for (const e of open) {
    const secrets = await roomSecrets(e.code);
    const b = byTag.get(secrets.tag) ?? { secrets, entries: [] };
    b.entries.push(e);
    byTag.set(secrets.tag, b);
  }
  type Found = { host?: SeatState; hostPk?: string; guests: Map<string, SeatState> };
  const states = new Map<string, Found>();
  const pending: Promise<void>[] = [];
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => done(), waitMs);
    const done = () => {
      clearTimeout(timer);
      sub.close();
      resolve();
    };
    const sub = transport.subscribe([{ kinds: [SEAT_KIND], '#t': [...byTag.keys()] }], {
      onEvent: (ev) => {
        const b = byTag.get(tagValue(ev, 't') ?? '');
        if (!b) return;
        pending.push(
          decrypt(b.secrets.key, ev.content).then((text) => {
            if (!text) return;
            let s: SeatState | undefined;
            try {
              s = parseSeatState(JSON.parse(text));
            } catch {
              return;
            }
            if (!s || !b.entries.some((x) => x.gid === s!.gid)) return;
            const g: Found = states.get(s.gid) ?? { guests: new Map() };
            if (s.seat === 'host') {
              if (!g.hostPk || g.hostPk === ev.pubkey) {
                g.hostPk = ev.pubkey;
                g.host = newer(g.host, s);
              }
            } else g.guests.set(ev.pubkey, newer(g.guests.get(ev.pubkey), s)!);
            states.set(s.gid, g);
          }),
        );
      },
      onEose: () => done(),
    });
  });
  await Promise.all(pending);
  for (const e of open) {
    const g = states.get(e.gid);
    if (!g?.host?.setup) continue;
    const host = e.seat === 'host' ? newer(g.host, e.own) : g.host;
    const guestPk = host?.setup?.guestPk ?? host?.guest ?? (e.seat === 'guest' ? identity.pubkey : [...g.guests.keys()][0]);
    const guest = e.seat === 'guest' ? newer(g.guests.get(identity.pubkey), e.own) : guestPk ? g.guests.get(guestPk) : undefined;
    const m = merge(host, guest);
    if (!m.setup) continue;
    store.upsert({
      gid: e.gid,
      opponent: m.names[other(e.myColor)] || e.opponent,
      plies: m.moves.length,
      myTurn: !m.result && m.turn === e.myColor,
      deadline: dailyDeadline(m),
      result: m.result,
      finished: !!m.result,
      updated: Math.max(e.updated, host?.t ?? 0, guest?.t ?? 0),
    });
  }
  return store.list();
}
