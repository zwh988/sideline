// Live check against REAL Nostr relays (`npm run friend-smoke`; a normal `npm test` skips it).
// 1. Each candidate relay: does it accept a kind-30078 event with a `t` tag, pass it live to another
//    connection, return it to a later `#t` query, and pass an ephemeral presence event? With latencies.
// 2. Two FriendGames over the chosen relays: create, join, moves, a takeback, resign; round-trip times.
import { describe, expect, it } from 'vitest';
import type { StorageLike } from '../app/store';
import { FriendGame } from './friendgame';
import { FriendStore } from './friendstore';
import { Identity } from './identity';
import { PRESENCE_KIND, SEAT_KIND, type NostrEvent } from './nostr';
import { DEFAULT_RELAYS, NostrTransport } from './transport';

const run = !!process.env.FRIEND_SMOKE;

const CANDIDATES = [
  ...DEFAULT_RELAYS,
  'wss://relay.damus.io',
  'wss://offchain.pub',
  'wss://relay.nostr.band',
  'wss://relay.snort.social',
  'wss://nostr.wine',
  'wss://nostr-pub.wellorder.net',
  'wss://relay.nostr.bg',
  'wss://nostr.bitcoiner.social',
  'wss://relay.nostr.net',
  'wss://nostr.oxtr.dev',
  'wss://relay.nos.social',
  'wss://nostr21.com',
  'wss://relay.mostr.pub',
  'wss://nostr.land',
].filter((u, i, a) => a.indexOf(u) === i);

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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(cond: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return true;
    await sleep(20);
  }
  return cond();
}

interface Probe {
  url: string;
  connected: boolean;
  ok: boolean;
  okMs?: number;
  message?: string;
  liveMs?: number;
  stored: boolean;
  presenceMs?: number;
}

async function probe(url: string): Promise<Probe> {
  const r: Probe = { url, connected: false, ok: false, stored: false };
  const opts = { publishTimeout: 8000, eoseTimeout: 6000 };
  const pub = new NostrTransport([url], opts);
  const sub = new NostrTransport([url], opts);
  try {
    r.connected = (await waitFor(() => pub.openRelays.length > 0 && sub.openRelays.length > 0, 8000)) as boolean;
    if (!r.connected) return r;
    const id = Identity.load(new MapStorage());
    const tag = `sl-smoke-${Math.random().toString(36).slice(2, 10)}`;
    let gotAt = 0;
    let presenceAt = 0;
    let eose = false;
    const s = sub.subscribe(
      [
        { kinds: [SEAT_KIND], '#t': [tag] },
        { kinds: [PRESENCE_KIND], '#t': [tag] },
      ],
      {
        onEvent: (e) => {
          if (e.kind === SEAT_KIND) gotAt ||= Date.now();
          else presenceAt ||= Date.now();
        },
        onEose: () => (eose = true),
      },
    );
    await waitFor(() => eose, 6000);
    const e = id.sign({ kind: SEAT_KIND, created_at: Math.floor(Date.now() / 1000), tags: [['d', `sideline:smoke:${tag}`], ['t', tag]], content: 'smoke test' });
    const sent = Date.now();
    const res = await pub.publish(e, { waitAll: true });
    r.ok = res.relays[0].ok;
    r.okMs = res.relays[0].ms;
    r.message = res.relays[0].message;
    if (await waitFor(() => gotAt > 0, 5000)) r.liveMs = gotAt - sent;
    const p = id.sign({ kind: PRESENCE_KIND, created_at: Math.floor(Date.now() / 1000), tags: [['t', tag]], content: 'here' });
    const pSent = Date.now();
    await pub.publish(p);
    if (await waitFor(() => presenceAt > 0, 4000)) r.presenceMs = presenceAt - pSent;
    s.close();
    // a fresh connection asks for stored events by tag
    const later = new NostrTransport([url], opts);
    const found: NostrEvent[] = [];
    let done = false;
    later.subscribe([{ kinds: [SEAT_KIND], '#t': [tag] }], { onEvent: (x) => found.push(x), onEose: () => (done = true) });
    await waitFor(() => done, 7000);
    r.stored = found.some((x) => x.id === e.id);
    later.close();
  } finally {
    pub.close();
    sub.close();
  }
  return r;
}

describe.skipIf(!run)('friend play against real relays', () => {
  it('probes each relay', async () => {
    const results = await Promise.all(CANDIDATES.map((u) => probe(u).catch(() => ({ url: u, connected: false, ok: false, stored: false }) as Probe)));
    console.log('\nrelay                              conn  OK(ms)   live(ms)  stored  presence(ms)  note');
    for (const r of results) {
      console.log(
        `${r.url.padEnd(34)} ${r.connected ? 'yes ' : 'no  '}  ${r.ok ? String(r.okMs ?? '?').padStart(6) : '  fail'}   ${r.liveMs !== undefined ? String(r.liveMs).padStart(6) : '     -'}    ${r.stored ? 'yes   ' : 'no    '}  ${r.presenceMs !== undefined ? String(r.presenceMs).padStart(6) : '     -'}        ${r.message ?? ''}`,
      );
    }
    const good = results.filter((r) => r.ok && r.liveMs !== undefined && r.stored);
    console.log(`\nfully working: ${good.map((r) => r.url).join(', ')}`);
    expect(good.length).toBeGreaterThanOrEqual(3);
  }, 60_000);

  it('two phones play a game with a takeback over the default relays', async () => {
    const ta = new NostrTransport();
    const tb = new NostrTransport();
    const ia = Identity.load(new MapStorage());
    ia.name = 'Ann';
    const ib = Identity.load(new MapStorage());
    ib.name = 'Bo';
    const opts = (s: MapStorage) => ({ store: new FriendStore(s) });
    try {
      await waitFor(() => ta.openRelays.length > 0 && tb.openRelays.length > 0, 8000);
      let t = Date.now();
      const A = await FriendGame.create(ta, ia, { tc: { kind: 'live', base: 300_000, inc: 3_000 }, color: 'white' }, opts(new MapStorage()));
      console.log(`\ncreate: ${Date.now() - t} ms (code ${A.code}); relays open: ${ta.openRelays.length}/${DEFAULT_RELAYS.length}`);
      t = Date.now();
      const B = await FriendGame.join(tb, ib, A.code, opts(new MapStorage()));
      console.log(`join: ${Date.now() - t} ms`);
      t = Date.now();
      expect(await waitFor(() => A.view.opponent.name === 'Bo', 10_000)).toBe(true);
      console.log(`host sees the guest: ${Date.now() - t} ms`);
      const trips: number[] = [];
      for (const u of ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5']) {
        const mover = A.view.turn === A.view.myColor ? A : B;
        const watcher = mover === A ? B : A;
        const n = mover.view.moves.length;
        t = Date.now();
        mover.move(u);
        expect(await waitFor(() => watcher.view.moves.length === n + 1, 10_000)).toBe(true);
        trips.push(Date.now() - t);
      }
      console.log(`move delivery (ms): ${trips.join(', ')}`);
      t = Date.now();
      A.askTakeback();
      expect(await waitFor(() => B.view.offer?.type === 'takeback', 10_000)).toBe(true);
      B.answer(true);
      expect(await waitFor(() => A.view.moves.length === 4 && B.view.moves.length === 4, 10_000)).toBe(true);
      console.log(`takeback asked → both back to 4 plies: ${Date.now() - t} ms`);
      A.move('f1c4');
      expect(await waitFor(() => B.view.moves.length === 5, 10_000)).toBe(true);
      expect(B.view.moves.map((m) => m.san).join(' ')).toBe('e4 e5 Nf3 Nc6 Bc4');
      console.log(`clocks on B: white ${B.timeLeft('white')} ms, black ${B.timeLeft('black')} ms; friend online: ${B.view.opponent.online}`);
      // B comes back on a fresh connection and finds the game
      const gid = B.gameId;
      B.close();
      const tb2 = new NostrTransport();
      t = Date.now();
      const B2 = await FriendGame.join(tb2, ib, A.code, opts(new MapStorage()));
      console.log(`rejoin rebuilt from relays: ${Date.now() - t} ms, ${B2.view.moves.length} plies, same game: ${B2.gameId === gid}`);
      expect(B2.view.moves.map((m) => m.san).join(' ')).toBe('e4 e5 Nf3 Nc6 Bc4');
      B2.resign();
      expect(await waitFor(() => !!A.view.result, 10_000)).toBe(true);
      console.log(`result on A: ${JSON.stringify(A.view.result)}`);
      A.close();
      B2.close();
      tb2.close();
    } finally {
      ta.close();
      tb.close();
    }
  }, 120_000);
});
