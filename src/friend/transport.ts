// How friend games reach the other phone. `Transport` is the interface (so another service could replace
// relays); `NostrTransport` talks to several public Nostr relays at once over WebSocket (NIP-01);
// `MemoryRelay` + `MemoryTransport` are an in-memory relay for tests.
import { isEphemeral, isReplaceable, matchFilter, replaceKey, verifyEvent, type Filter, type NostrEvent } from './nostr';

/**
 * The relays, in one place. Picked with `npm run friend-smoke` (Dec 15, from Windows/Node 24): each one
 * accepted kind-30078 events with a `t` tag, passed them live to another connection (≈200–330 ms), returned
 * them to a later `#t` query and passed ephemeral presence events. relay.damus.io didn't connect in that run,
 * offchain.pub worked but slowly (≈1.3 s); both stay in the smoke test's candidates.
 */
export const DEFAULT_RELAYS = ['wss://nos.lol', 'wss://relay.primal.net', 'wss://nostr.mom', 'wss://relay.snort.social', 'wss://relay.nostr.net', 'wss://nostr.bitcoiner.social'];

export type TransportStatus = 'connecting' | 'online' | 'offline' | 'closed';

export interface RelayResult {
  url: string;
  ok: boolean;
  /** Milliseconds from sending to the relay's OK. */
  ms?: number;
  message?: string;
}

export interface PublishResult {
  /** At least one relay accepted the event. */
  ok: boolean;
  relays: RelayResult[];
}

export interface Subscription {
  close(): void;
}

export interface SubscribeHandlers {
  onEvent(e: NostrEvent): void;
  /** Stored events have been sent (every connected relay said EOSE, or a short wait passed). Called once. */
  onEose?(): void;
}

export interface Transport {
  /**
   * Sends an event. Resolves at the first relay's OK (or when all answered or a timeout passed);
   * `waitAll` waits for every relay's answer (the smoke test's latencies).
   * Replaceable events are kept and sent again to relays that (re)connect.
   */
  publish(e: NostrEvent, opts?: { waitAll?: boolean }): Promise<PublishResult>;
  subscribe(filters: Filter[], h: SubscribeHandlers): Subscription;
  readonly status: TransportStatus;
  /** Calls `cb` on each status change; returns the unsubscribe. */
  onStatus(cb: (s: TransportStatus) => void): () => void;
  close(): void;
}

// ---------------------------------------------------------------------------------------------------------
// In-memory relay (tests)

/** One relay shared by the MemoryTransports in a test: stores events (replaceable rules) and passes them on. */
export class MemoryRelay {
  private events = new Map<string, NostrEvent>();
  private clients = new Set<MemoryTransport>();
  /** Every event published, in order (tests read it). */
  readonly log: NostrEvent[] = [];

  connect(t: MemoryTransport): void {
    this.clients.add(t);
  }

  disconnect(t: MemoryTransport): void {
    this.clients.delete(t);
  }

  accept(e: NostrEvent): boolean {
    this.log.push(e);
    if (isReplaceable(e.kind)) {
      const k = replaceKey(e);
      const old = this.events.get(k);
      if (old && old.created_at > e.created_at) return true; // older than what's kept: OK but not stored
      if (old && old.created_at === e.created_at && old.id < e.id) return true;
      this.events.set(k, e);
    } else if (!isEphemeral(e.kind)) {
      this.events.set(e.id, e);
    }
    for (const c of this.clients) c.deliver(e);
    return true;
  }

  stored(filters: Filter[]): NostrEvent[] {
    return [...this.events.values()].filter((e) => filters.some((f) => matchFilter(f, e)));
  }

  /** Puts an event in the store as if a relay had kept an old version (tests of stale data). */
  inject(e: NostrEvent): void {
    this.events.set(isReplaceable(e.kind) ? replaceKey(e) : e.id, e);
  }

  /** Passes an event to connected clients without storing it (a late copy from another relay). */
  replay(e: NostrEvent): void {
    for (const c of this.clients) c.deliver(e);
  }
}

interface MemorySub {
  filters: Filter[];
  h: SubscribeHandlers;
  seen: Set<string>;
  closed: boolean;
}

export class MemoryTransport implements Transport {
  private subs = new Set<MemorySub>();
  private listeners = new Set<(s: TransportStatus) => void>();
  private online = true;
  private sticky = new Map<string, NostrEvent>();
  status: TransportStatus = 'online';

  constructor(private readonly relay: MemoryRelay) {
    relay.connect(this);
  }

  async publish(e: NostrEvent): Promise<PublishResult> {
    if (isReplaceable(e.kind)) this.sticky.set(replaceKey(e), e);
    await Promise.resolve();
    if (!this.online || this.status === 'closed') return { ok: false, relays: [{ url: 'memory', ok: false, message: 'offline' }] };
    this.relay.accept(e);
    return { ok: true, relays: [{ url: 'memory', ok: true, ms: 0 }] };
  }

  subscribe(filters: Filter[], h: SubscribeHandlers): Subscription {
    const sub: MemorySub = { filters, h, seen: new Set(), closed: false };
    this.subs.add(sub);
    void Promise.resolve().then(() => {
      if (sub.closed) return;
      if (this.online) for (const e of this.relay.stored(filters)) this.deliverTo(sub, e);
      sub.h.onEose?.();
    });
    return {
      close: () => {
        sub.closed = true;
        this.subs.delete(sub);
      },
    };
  }

  deliver(e: NostrEvent): void {
    if (!this.online) return;
    for (const sub of this.subs) if (sub.filters.some((f) => matchFilter(f, e))) this.deliverTo(sub, e);
  }

  private deliverTo(sub: MemorySub, e: NostrEvent): void {
    if (sub.closed || sub.seen.has(e.id)) return;
    sub.seen.add(e.id);
    sub.h.onEvent(e);
  }

  /** Drops or restores the connection (tests of a phone losing signal). Coming back resends and refetches. */
  setOnline(on: boolean): void {
    if (on === this.online) return;
    this.online = on;
    this.setStatus(on ? 'online' : 'offline');
    if (on) {
      for (const e of this.sticky.values()) this.relay.accept(e);
      for (const sub of this.subs) for (const e of this.relay.stored(sub.filters)) this.deliverTo(sub, e);
    }
  }

  onStatus(cb: (s: TransportStatus) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  close(): void {
    this.relay.disconnect(this);
    this.subs.clear();
    this.setStatus('closed');
  }

  private setStatus(s: TransportStatus): void {
    if (s === this.status) return;
    this.status = s;
    for (const l of this.listeners) l(s);
  }
}

// ---------------------------------------------------------------------------------------------------------
// Nostr relays over WebSocket

export interface NostrTransportOptions {
  /** WebSocket constructor (tests; defaults to the global one). */
  WebSocket?: typeof WebSocket;
  /** How long a publish waits for OKs (ms). */
  publishTimeout?: number;
  /** After the first relay's EOSE, how long to wait for the others (ms). */
  eoseGrace?: number;
  /** With no EOSE at all, when to give up waiting (ms). */
  eoseTimeout?: number;
}

interface NostrSub {
  id: string;
  filters: Filter[];
  h: SubscribeHandlers;
  seen: Set<string>;
  eosed: Set<string>;
  eoseFired: boolean;
  timer?: ReturnType<typeof setTimeout>;
  overall?: ReturnType<typeof setTimeout>;
}

interface PendingPublish {
  sentAt: Map<string, number>;
  results: Map<string, RelayResult>;
  done(): void;
  check(): void;
}

class RelayConn {
  ws?: WebSocket;
  open = false;
  private attempt = 0;
  private retry?: ReturnType<typeof setTimeout>;
  private ping?: ReturnType<typeof setInterval>;
  private pingSent = 0;
  private pingId = '';
  failedOnce = false;
  closed = false;

  constructor(
    readonly url: string,
    private readonly owner: NostrTransport,
    private readonly WS: typeof WebSocket,
  ) {}

  connect(): void {
    if (this.closed || this.ws) return;
    clearTimeout(this.retry);
    let ws: WebSocket;
    try {
      ws = new this.WS(this.url);
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.open = true;
      this.attempt = 0;
      this.startPing();
      this.owner.relayOpened(this);
    };
    ws.onmessage = (m) => {
      let msg: unknown;
      try {
        msg = JSON.parse(typeof m.data === 'string' ? m.data : String(m.data));
      } catch {
        return;
      }
      if (Array.isArray(msg)) this.onMessage(msg);
    };
    ws.onclose = () => this.dropped();
    ws.onerror = () => {
      try {
        ws.close();
      } catch {
        // ignore
      }
      this.dropped();
    };
  }

  /** Reconnects now (the page came back, the network returned). */
  wake(): void {
    if (this.closed || this.ws) return;
    this.attempt = 0;
    this.connect();
  }

  send(msg: unknown[]): boolean {
    if (!this.open || !this.ws) return false;
    try {
      this.ws.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.retry);
    clearInterval(this.ping);
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
    this.ws = undefined;
    this.open = false;
  }

  private onMessage(msg: unknown[]): void {
    const [type] = msg;
    if (type === 'EOSE' && msg[1] === this.pingId) {
      this.pingId = '';
      this.send(['CLOSE', msg[1]]);
      return;
    }
    this.owner.relayMessage(this, msg);
  }

  /**
   * A phone's socket can look open but be dead. Every 30 s a tiny REQ checks it; no EOSE within 10 s
   * means reconnect.
   */
  private startPing(): void {
    clearInterval(this.ping);
    this.ping = setInterval(() => {
      if (this.pingId && Date.now() - this.pingSent > 10_000) {
        try {
          this.ws?.close();
        } catch {
          // ignore
        }
        this.dropped();
        return;
      }
      if (this.pingId) return;
      this.pingId = `ping${Math.random().toString(36).slice(2, 8)}`;
      this.pingSent = Date.now();
      this.send(['REQ', this.pingId, { ids: ['0'.repeat(64)], limit: 1 }]);
    }, 30_000);
  }

  private dropped(): void {
    if (!this.ws) return;
    const wasOpen = this.open;
    this.ws.onopen = this.ws.onmessage = this.ws.onclose = this.ws.onerror = null;
    this.ws = undefined;
    this.open = false;
    this.pingId = '';
    clearInterval(this.ping);
    if (!wasOpen) this.failedOnce = true;
    this.owner.relayClosed(this);
    this.scheduleRetry();
  }

  private scheduleRetry(): void {
    if (this.closed) return;
    const delay = Math.min(30_000, 1000 * 2 ** this.attempt) * (0.75 + Math.random() * 0.5);
    this.attempt = Math.min(this.attempt + 1, 6);
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.connect(), delay);
  }
}

export class NostrTransport implements Transport {
  private conns: RelayConn[];
  private subs = new Map<string, NostrSub>();
  private pending = new Map<string, PendingPublish>();
  private sticky = new Map<string, NostrEvent>();
  private verified = new Set<string>();
  private listeners = new Set<(s: TransportStatus) => void>();
  private opts: Required<Omit<NostrTransportOptions, 'WebSocket'>>;
  private unhook: (() => void)[] = [];
  status: TransportStatus = 'connecting';

  constructor(
    readonly urls: string[] = DEFAULT_RELAYS,
    options: NostrTransportOptions = {},
  ) {
    const WS = options.WebSocket ?? globalThis.WebSocket;
    this.opts = { publishTimeout: options.publishTimeout ?? 8000, eoseGrace: options.eoseGrace ?? 1500, eoseTimeout: options.eoseTimeout ?? 6000 };
    this.conns = urls.map((u) => new RelayConn(u, this, WS));
    for (const c of this.conns) c.connect();
    this.hookPage();
  }

  publish(e: NostrEvent, opts: { waitAll?: boolean } = {}): Promise<PublishResult> {
    if (isReplaceable(e.kind)) {
      const k = replaceKey(e);
      const old = this.sticky.get(k);
      if (!old || old.created_at <= e.created_at) this.sticky.set(k, e);
    }
    return new Promise((resolve) => {
      const p: PendingPublish = {
        sentAt: new Map(),
        results: new Map(),
        check: () => {
          const anyOk = [...p.results.values()].some((r) => r.ok);
          if ((!opts.waitAll && anyOk) || p.results.size === this.conns.length) p.done();
        },
        done: () => {
          clearTimeout(timer);
          this.pending.delete(e.id);
          const relays = this.urls.map((url) => p.results.get(url) ?? { url, ok: false, message: 'no answer' });
          resolve({ ok: relays.some((r) => r.ok), relays });
        },
      };
      const timer = setTimeout(() => p.done(), this.opts.publishTimeout);
      this.pending.set(e.id, p);
      for (const c of this.conns) {
        if (c.send(['EVENT', e])) p.sentAt.set(c.url, Date.now());
      }
    });
  }

  subscribe(filters: Filter[], h: SubscribeHandlers): Subscription {
    const id = `s${Math.random().toString(36).slice(2, 10)}`;
    const sub: NostrSub = { id, filters, h, seen: new Set(), eosed: new Set(), eoseFired: false };
    this.subs.set(id, sub);
    for (const c of this.conns) c.send(['REQ', id, ...filters]);
    sub.overall = setTimeout(() => this.fireEose(sub), this.opts.eoseTimeout);
    return {
      close: () => {
        this.subs.delete(id);
        clearTimeout(sub.timer);
        clearTimeout(sub.overall);
        for (const c of this.conns) c.send(['CLOSE', id]);
      },
    };
  }

  onStatus(cb: (s: TransportStatus) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  close(): void {
    for (const s of this.subs.values()) {
      clearTimeout(s.timer);
      clearTimeout(s.overall);
    }
    this.subs.clear();
    for (const p of [...this.pending.values()]) p.done();
    for (const c of this.conns) c.close();
    for (const u of this.unhook) u();
    this.setStatus('closed');
  }

  /** Relays open right now. */
  get openRelays(): string[] {
    return this.conns.filter((c) => c.open).map((c) => c.url);
  }

  // called by RelayConn

  relayOpened(c: RelayConn): void {
    for (const s of this.subs.values()) c.send(['REQ', s.id, ...s.filters]);
    for (const e of this.sticky.values()) c.send(['EVENT', e]);
    this.updateStatus();
  }

  relayClosed(c: RelayConn): void {
    for (const s of this.subs.values()) {
      if (!s.eoseFired && !s.eosed.has(c.url)) this.checkEose(s);
    }
    this.updateStatus();
  }

  relayMessage(c: RelayConn, msg: unknown[]): void {
    const [type] = msg;
    if (type === 'EVENT') {
      const sub = this.subs.get(String(msg[1]));
      const e = msg[2] as NostrEvent;
      if (!sub || !e || typeof e.id !== 'string' || sub.seen.has(e.id)) return;
      if (!sub.filters.some((f) => matchFilter(f, e))) return;
      if (!this.verified.has(e.id)) {
        if (!verifyEvent(e)) return;
        this.verified.add(e.id);
      }
      sub.seen.add(e.id);
      sub.h.onEvent(e);
    } else if (type === 'EOSE') {
      const sub = this.subs.get(String(msg[1]));
      if (!sub) return;
      sub.eosed.add(c.url);
      this.checkEose(sub);
    } else if (type === 'OK') {
      const p = this.pending.get(String(msg[1]));
      if (!p) return;
      const sent = p.sentAt.get(c.url);
      p.results.set(c.url, { url: c.url, ok: msg[2] === true, ms: sent ? Date.now() - sent : undefined, message: typeof msg[3] === 'string' ? msg[3] : undefined });
      p.check();
    } else if (type === 'CLOSED') {
      const sub = this.subs.get(String(msg[1]));
      if (sub) {
        sub.eosed.add(c.url);
        this.checkEose(sub);
      }
    }
  }

  private checkEose(sub: NostrSub): void {
    if (sub.eoseFired) return;
    const open = this.conns.filter((c) => c.open);
    if (open.length && open.every((c) => sub.eosed.has(c.url))) return this.fireEose(sub);
    if (sub.eosed.size && !sub.timer) sub.timer = setTimeout(() => this.fireEose(sub), this.opts.eoseGrace);
  }

  private fireEose(sub: NostrSub): void {
    if (sub.eoseFired) return;
    sub.eoseFired = true;
    clearTimeout(sub.timer);
    clearTimeout(sub.overall);
    if (this.subs.has(sub.id)) sub.h.onEose?.();
  }

  private updateStatus(): void {
    if (this.status === 'closed') return;
    if (this.conns.some((c) => c.open)) this.setStatus('online');
    else if (this.conns.every((c) => c.failedOnce)) this.setStatus('offline');
    else this.setStatus('connecting');
  }

  private setStatus(s: TransportStatus): void {
    if (s === this.status) return;
    this.status = s;
    for (const l of this.listeners) l(s);
  }

  /** In a browser: reconnect at once when the network returns or the page is shown again. */
  private hookPage(): void {
    const g = globalThis as unknown as { addEventListener?: Window['addEventListener']; removeEventListener?: Window['removeEventListener']; document?: Document };
    if (typeof g.addEventListener !== 'function' || !g.document) return;
    const wake = () => {
      if (g.document?.visibilityState === 'hidden') return;
      for (const c of this.conns) c.wake();
    };
    g.addEventListener('online', wake);
    g.document.addEventListener('visibilitychange', wake);
    this.unhook.push(() => {
      g.removeEventListener?.('online', wake);
      g.document?.removeEventListener('visibilitychange', wake);
    });
  }
}
