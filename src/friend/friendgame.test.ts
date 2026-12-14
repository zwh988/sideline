import { describe, expect, it } from 'vitest';
import type { StorageLike } from '../app/store';
import { FriendError, FriendGame, refreshFriendGames } from './friendgame';
import { FriendStore } from './friendstore';
import { Identity } from './identity';
import { DAY, DAILY_GRACE, LIVE_GRACE, type FriendTC } from './protocol';
import { formatCode } from './room';
import { MemoryRelay, MemoryTransport } from './transport';

class MapStorage implements StorageLike {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

let clock = 1_700_000_000_000;
const now = () => clock;

function device(relay: MemoryRelay, name: string, storage = new MapStorage()) {
  const identity = Identity.load(storage);
  identity.name = name;
  const transport = new MemoryTransport(relay);
  const store = new FriendStore(storage);
  return { identity, transport, store, storage, opts: { store, now, timers: false } };
}

async function waitFor(cond: () => boolean, what = 'condition'): Promise<void> {
  const end = Date.now() + 2000;
  while (Date.now() < end) {
    if (cond()) return;
    await new Promise((r) => setTimeout(r, 2));
  }
  throw new Error(`timed out waiting for ${what}`);
}

const live: FriendTC = { kind: 'live', base: 60_000, inc: 2_000 };

async function pair(tc: FriendTC = live, color: 'white' | 'black' = 'white') {
  const relay = new MemoryRelay();
  const a = device(relay, 'Ann');
  const b = device(relay, 'Bo');
  const A = await FriendGame.create(a.transport, a.identity, { tc, color }, a.opts);
  const B = await FriendGame.join(b.transport, b.identity, formatCode(A.code).toLowerCase(), b.opts);
  await waitFor(() => A.view.opponent.joined && A.view.opponent.name === 'Bo', 'host sees the guest');
  return { relay, a, b, A, B };
}

const plies = (g: FriendGame) => g.view.moves.map((m) => m.san).join(' ');

async function play(A: FriendGame, B: FriendGame, moves: string[]) {
  for (const u of moves) {
    const mover = A.view.turn === A.view.myColor ? A : B;
    const n = mover.view.moves.length;
    mover.move(u);
    await waitFor(() => A.view.moves.length === n + 1 && B.view.moves.length === n + 1, `move ${u}`);
  }
}

describe('FriendGame: joining', () => {
  it('create and join: names, colours, the guest seat', async () => {
    const { A, B } = await pair(live, 'black');
    expect(A.view).toMatchObject({ seat: 'host', myColor: 'black' });
    expect(B.view).toMatchObject({ seat: 'guest', myColor: 'white', myTurn: true });
    expect(B.view.opponent.name).toBe('Ann');
    expect(A.view.names).toEqual({ white: 'Bo', black: 'Ann' });
  });

  it('a bad code and an unknown room are clear errors', async () => {
    const relay = new MemoryRelay();
    const c = device(relay, 'Cy');
    await expect(FriendGame.join(c.transport, c.identity, 'abc', c.opts)).rejects.toMatchObject({ code: 'bad-code' });
    await expect(FriendGame.join(c.transport, c.identity, 'K7MQ2P', c.opts)).rejects.toMatchObject({ code: 'not-found' });
  });

  it('a third phone with the code gets "room full"', async () => {
    const { relay, A } = await pair();
    const c = device(relay, 'Cy');
    const err = await FriendGame.join(c.transport, c.identity, A.code, c.opts).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FriendError);
    expect((err as FriendError).code).toBe('room-full');
  });

  it('two joiners at once: the host keeps the first, the other is told the room is full', async () => {
    const relay = new MemoryRelay();
    const a = device(relay, 'Ann');
    const A = await FriendGame.create(a.transport, a.identity, { tc: live, color: 'white' }, a.opts);
    const b = device(relay, 'Bo');
    const c = device(relay, 'Cy');
    const [B, C] = await Promise.all([FriendGame.join(b.transport, b.identity, A.code, b.opts), FriendGame.join(c.transport, c.identity, A.code, c.opts)]);
    await waitFor(() => !!A.view.opponent.joined && (B.view.error === 'room-full' || C.view.error === 'room-full'), 'one joiner refused');
    const winner = B.view.error ? C : B;
    expect(winner.view.error).toBeUndefined();
    expect(A.view.opponent.name).toBe(winner === B ? 'Bo' : 'Cy');
  });
});

describe('FriendGame: moves', () => {
  it('alternating moves reach both phones; wrong turn and illegal moves are refused', async () => {
    const { A, B } = await pair();
    expect(() => B.move('e7e5')).toThrow(/not your move/);
    expect(() => A.move('e2e5')).toThrow(/not legal/);
    await play(A, B, ['e2e4', 'e7e5', 'g1f3', 'b8c6']);
    expect(plies(A)).toBe('e4 e5 Nf3 Nc6');
    expect(plies(B)).toBe('e4 e5 Nf3 Nc6');
    expect(A.view.myTurn).toBe(true);
  });

  it('duplicate and out-of-order events change nothing', async () => {
    const { relay, A, B } = await pair();
    await play(A, B, ['e2e4', 'e7e5', 'g1f3']);
    // the guest's first event (no moves) arrives again, late
    const old = relay.log.find((e) => e.kind === 30078 && e.tags.some((t) => t[1].endsWith(':guest')))!;
    relay.replay(old);
    relay.replay(relay.log[relay.log.length - 1]);
    await new Promise((r) => setTimeout(r, 30));
    expect(plies(A)).toBe('e4 e5 Nf3');
    expect(plies(B)).toBe('e4 e5 Nf3');
  });
});

describe('FriendGame: offers', () => {
  it('takeback: asked, accepted, the move is gone, and a stale event does not bring it back', async () => {
    const { relay, A, B } = await pair();
    await play(A, B, ['e2e4', 'e7e5', 'g1f3']);
    const withNf3 = relay.log.filter((e) => e.tags.some((t) => t[1].endsWith(':host'))).at(-1)!;
    A.askTakeback();
    await waitFor(() => B.view.offer?.type === 'takeback', 'offer reaches B');
    expect(B.view.offer).toMatchObject({ mine: false, to: 2 });
    expect(A.view.offer).toMatchObject({ mine: true });
    B.answer(true);
    await waitFor(() => A.view.moves.length === 2 && B.view.moves.length === 2, 'takeback on both');
    expect(A.view.myTurn).toBe(true);
    relay.replay(withNf3);
    await new Promise((r) => setTimeout(r, 30));
    expect(plies(B)).toBe('e4 e5');
    await play(A, B, ['f1c4']);
    expect(plies(B)).toBe('e4 e5 Bc4');
    relay.replay(withNf3);
    await new Promise((r) => setTimeout(r, 30));
    expect(plies(A)).toBe('e4 e5 Bc4');
    expect(plies(B)).toBe('e4 e5 Bc4');
  });

  it('a declined takeback leaves the game and says so', async () => {
    const { A, B } = await pair();
    await play(A, B, ['e2e4', 'e7e5']);
    A.askTakeback(); // undoes e4 and e5
    await waitFor(() => !!B.view.offer, 'offer');
    expect(B.view.offer?.to).toBe(0);
    B.answer(false);
    await waitFor(() => !!A.view.declined, 'declined');
    expect(A.view.declined?.type).toBe('takeback');
    expect(A.view.moves.length).toBe(2);
  });

  it('draw: offer and accept ends the game; offering back accepts', async () => {
    const { A, B } = await pair();
    await play(A, B, ['d2d4', 'd7d5']);
    A.offerDraw();
    await waitFor(() => B.view.offer?.type === 'draw', 'draw offer');
    B.offerDraw(); // offering back is accepting
    await waitFor(() => !!A.view.result && !!B.view.result, 'result');
    expect(A.view.result).toMatchObject({ winner: null, reason: 'agreement' });
    expect(() => A.move('e2e4')).toThrow(/over/);
  });

  it('resign', async () => {
    const { A, B } = await pair();
    await play(A, B, ['e2e4', 'e7e5']);
    B.resign();
    await waitFor(() => !!A.view.result, 'result');
    expect(A.view.result).toMatchObject({ winner: 'white', reason: 'resign', by: 'black' });
  });

  it('abort before both have moved, not after', async () => {
    const { A, B } = await pair();
    await play(A, B, ['e2e4']);
    expect(B.view.canAbort).toBe(true);
    B.abort();
    await waitFor(() => !!A.view.result, 'abort');
    expect(A.view.result).toMatchObject({ reason: 'abort', winner: null });
    const p = await pair();
    await play(p.A, p.B, ['e2e4', 'e7e5']);
    expect(() => p.A.abort()).toThrow(/Too late/);
  });

  it('rematch: colours swap, a new game in the same room (the guest accepts, the host makes it)', async () => {
    const { a, b, A, B } = await pair();
    const first = A.gameId;
    await play(A, B, ['e2e4']);
    A.resign();
    await waitFor(() => !!B.view.result, 'result');
    A.rematch();
    await waitFor(() => B.view.offer?.type === 'rematch', 'rematch offer');
    B.rematch(); // accepts
    await waitFor(() => A.gameId !== first && B.gameId === A.gameId, 'both on the new game');
    expect(A.view).toMatchObject({ myColor: 'black', rematchOf: first, moves: [] });
    expect(B.view).toMatchObject({ myColor: 'white', myTurn: true });
    expect(A.view.result).toBeUndefined();
    await play(A, B, ['d2d4', 'g8f6']);
    expect(plies(A)).toBe('d4 Nf6');
    // both phones list both games
    expect(a.store.list().map((e) => e.gid).sort()).toEqual([first, A.gameId].sort());
    expect(b.store.get(first)?.finished).toBe(true);
  });
});

describe('FriendGame: clocks', () => {
  it('the mover reports its time; the other phone runs the next clock from when it got the move', async () => {
    const { A, B } = await pair();
    await play(A, B, ['e2e4', 'e7e5']); // first moves are free
    expect(A.view.clock).toMatchObject({ white: 60_000, black: 60_000, running: 'white' });
    clock += 10_000;
    A.move('g1f3'); // 10 s used, +2 s
    await waitFor(() => B.view.moves.length === 3, 'move');
    expect(A.view.clock?.white).toBe(52_000);
    expect(B.view.clock).toMatchObject({ white: 52_000, black: 60_000, running: 'black', since: clock });
    clock += 5_000;
    expect(B.timeLeft('black')).toBe(55_000);
    expect(A.timeLeft('black')).toBe(55_000);
  });

  it('a phone out of time declares its own flag', async () => {
    const { A, B } = await pair();
    await play(A, B, ['e2e4', 'e7e5']);
    clock += 61_000;
    A.tick();
    await waitFor(() => !!B.view.result, 'flag');
    expect(B.view.result).toMatchObject({ reason: 'timeout', winner: 'black', by: 'white' });
  });

  it('the friend’s phone may claim after the grace when the flagged phone is quiet; a late move voids nothing after', async () => {
    const { A, B } = await pair();
    await play(A, B, ['e2e4', 'e7e5']);
    clock += 61_000;
    expect(B.flag()).toEqual({ flagged: 'white', claimable: false });
    expect(() => B.claimTimeout()).toThrow(/not run out/);
    clock += LIVE_GRACE;
    expect(B.flag().claimable).toBe(true);
    B.claimTimeout();
    await waitFor(() => !!A.view.result, 'claim');
    expect(A.view.result).toMatchObject({ reason: 'timeout', winner: 'black' });
  });

  it('daily: the deadline is the last move plus the days; then either phone can record it', async () => {
    const { A, B } = await pair({ kind: 'daily', days: 1 });
    await play(A, B, ['e2e4', 'e7e5']);
    const last = B.view.moves[1].t;
    expect(A.view.deadline).toBe(last + DAY);
    expect(A.view.clock).toBeUndefined();
    clock = last + DAY + DAILY_GRACE;
    expect(B.flag()).toEqual({ flagged: 'white', claimable: true });
    B.claimTimeout();
    await waitFor(() => !!A.view.result, 'daily timeout');
    expect(A.view.result).toMatchObject({ reason: 'timeout', winner: 'black' });
  });
});

describe('FriendGame: coming back', () => {
  it('the same phone rejoins with the code and continues; the game is rebuilt from the relay', async () => {
    const { relay, b, A, B } = await pair();
    await play(A, B, ['e2e4', 'e7e5', 'g1f3']);
    const gid = B.gameId;
    B.close();
    // the same phone (same storage, so the same key) opens the app again, with a fresh connection
    const b2 = device(relay, 'Bo', b.storage);
    const B2 = await FriendGame.join(b2.transport, b2.identity, A.code, { ...b2.opts, store: new FriendStore(new MapStorage()) });
    expect(B2.view).toMatchObject({ seat: 'guest', gid, myColor: 'black', myTurn: true });
    expect(plies(B2)).toBe('e4 e5 Nf3');
    B2.move('b8c6');
    await waitFor(() => A.view.moves.length === 4, 'move after rejoin');
    expect(plies(A)).toBe('e4 e5 Nf3 Nc6');
  });

  it('rejoin by game id from the list; the host can come back too', async () => {
    const { relay, a, A, B } = await pair();
    await play(A, B, ['e2e4']);
    const entry = a.store.list()[0];
    expect(entry).toMatchObject({ code: A.code, seat: 'host', myColor: 'white', opponent: 'Bo', plies: 1, myTurn: false, finished: false });
    A.close();
    const a2 = device(relay, 'Ann', a.storage);
    const A2 = await FriendGame.rejoin(a2.transport, a2.identity, entry.code, entry.gid, a2.opts);
    expect(A2.view.seat).toBe('host');
    B.move('e7e5');
    await waitFor(() => A2.view.moves.length === 2, 'host sees the move');
    expect(A2.view.myTurn).toBe(true);
  });

  it('a phone that was offline catches up when it comes back', async () => {
    const { A, B, b } = await pair();
    await play(A, B, ['e2e4']);
    b.transport.setOnline(false);
    B.move('e7e5'); // sent while offline: kept and sent on return
    await new Promise((r) => setTimeout(r, 20));
    expect(A.view.moves.length).toBe(1);
    expect(B.view.sent).toBe('failed');
    b.transport.setOnline(true);
    await waitFor(() => A.view.moves.length === 2, 'catch up');
    expect(plies(A)).toBe('e4 e5');
  });

  it('refreshFriendGames updates "your move" without opening the game', async () => {
    const { a, A, B } = await pair({ kind: 'daily', days: 3 });
    A.move('e2e4');
    await waitFor(() => B.view.moves.length === 1, 'move');
    A.close();
    B.move('e7e5');
    await new Promise((r) => setTimeout(r, 20));
    expect(a.store.list()[0].myTurn).toBe(false);
    const list = await refreshFriendGames(a.transport, a.identity, a.store, 500);
    expect(list[0]).toMatchObject({ myTurn: true, plies: 2 });
  });
});

describe('FriendGame: presence', () => {
  it('the friend shows as online after a heartbeat or a message, and gone after a bye', async () => {
    const { A, B } = await pair();
    await play(A, B, ['e2e4', 'e7e5']);
    expect(A.view.opponent.online).toBe(true);
    B.close();
    await waitFor(() => !A.view.opponent.online, 'bye');
  });
});
