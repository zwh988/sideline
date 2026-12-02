import { describe, expect, it } from 'vitest';
import { GistSync, SYNC_FILE, sameData } from './sync';
import type { StorageLike } from './store';

class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

/** A small stand-in for the gist API: the player's gists by id, and every call made. */
class FakeGitHub {
  gists = new Map<string, Record<string, string>>();
  calls: string[] = [];
  token = 'good';
  /** Files over this many characters come back truncated, like the real API over 1 MB. */
  truncateAt = Infinity;
  next = 1;

  fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const method = init.method ?? 'GET';
    this.calls.push(`${method} ${url.replace('https://api.github.com', '')}`);
    if (url.startsWith('https://raw/')) {
      const [, id] = url.split('raw/');
      return new Response(this.gists.get(id)?.[SYNC_FILE] ?? '', { status: 200 });
    }
    if ((init.headers as Record<string, string>).Authorization !== `Bearer ${this.token}`) return new Response('{}', { status: 401 });
    const path = url.replace('https://api.github.com', '');
    const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
    const view = (id: string) => ({
      id,
      files: Object.fromEntries(Object.entries(this.gists.get(id)!).map(([n, c]) => [n, c.length > this.truncateAt ? { content: c.slice(0, this.truncateAt), truncated: true, raw_url: `https://raw/${id}` } : { content: c }])),
    });
    if (method === 'GET' && path.startsWith('/gists?')) return json([...this.gists.keys()].reverse().map(view));
    if (method === 'POST' && path === '/gists') {
      const id = `g${this.next++}`;
      const body = JSON.parse(init.body as string) as { files: Record<string, { content: string }>; public: boolean };
      expect(body.public).toBe(false);
      this.gists.set(id, Object.fromEntries(Object.entries(body.files).map(([n, f]) => [n, f.content])));
      return json({ id }, 201);
    }
    const id = path.split('/')[2];
    if (!this.gists.has(id)) return json({ message: 'Not Found' }, 404);
    if (method === 'GET') return json(view(id));
    if (method === 'PATCH') {
      const body = JSON.parse(init.body as string) as { files: Record<string, { content: string }> };
      for (const [n, f] of Object.entries(body.files)) this.gists.get(id)![n] = f.content;
      return json(view(id));
    }
    return json({}, 405);
  };
}

const data = (games: string[], exportedAt = 1) => ({ app: 'sideline', version: 1, exportedAt, games });

describe('GistSync', () => {
  it('makes a secret gist on the first sync, then reads it back on another device and merges', async () => {
    const gh = new FakeGitHub();
    const desktop = new GistSync(new MemoryStorage(), gh.fetch);
    desktop.connect(' good ');
    const r1 = await desktop.sync(() => data(['a']), () => {});
    expect(r1).toMatchObject({ ok: true, pushed: true, pulled: false });
    expect(gh.gists.size).toBe(1);
    expect(desktop.config()?.gistId).toBe('g1');

    // The phone finds the same gist by its file, merges, and writes back the union.
    const phone = new GistSync(new MemoryStorage(), gh.fetch);
    phone.connect('good');
    let mine = ['b'];
    const r2 = await phone.sync(
      () => data(mine),
      (remote) => (mine = [...new Set([...mine, ...(remote as { games: string[] }).games])]),
    );
    expect(r2).toMatchObject({ ok: true, pushed: true, pulled: true });
    expect(gh.gists.size).toBe(1);
    expect(JSON.parse(gh.gists.get('g1')![SYNC_FILE]).games).toEqual(['b', 'a']);
  });

  it("doesn't write when nothing changed (the export time doesn't count)", async () => {
    const gh = new FakeGitHub();
    const s = new GistSync(new MemoryStorage(), gh.fetch);
    s.connect('good');
    await s.sync(() => data(['a'], 1), () => {});
    gh.calls = [];
    const r = await s.sync(() => data(['a'], 2), () => {});
    expect(r).toMatchObject({ ok: true, pushed: false, pulled: true });
    expect(gh.calls).toEqual(['GET /gists/g1']);
  });

  it('reads a big file from its raw url', async () => {
    const gh = new FakeGitHub();
    gh.truncateAt = 10;
    gh.gists.set('g9', { [SYNC_FILE]: JSON.stringify(data(['x', 'y'])) });
    const s = new GistSync(new MemoryStorage(), gh.fetch);
    s.connect('good');
    let got: unknown;
    await s.sync(() => data(['x', 'y']), (remote) => (got = remote));
    expect(got).toEqual(data(['x', 'y']));
  });

  it('finds or makes a new gist when the stored one was deleted', async () => {
    const gh = new FakeGitHub();
    const storage = new MemoryStorage();
    const s = new GistSync(storage, gh.fetch);
    s.connect('good');
    await s.sync(() => data(['a']), () => {});
    gh.gists.clear();
    const r = await s.sync(() => data(['a']), () => {});
    expect(r).toMatchObject({ ok: true, pushed: true });
    expect(s.config()?.gistId).toBe('g2');
  });

  it('says plainly when the token is refused, and when offline', async () => {
    const gh = new FakeGitHub();
    const s = new GistSync(new MemoryStorage(), gh.fetch);
    s.connect('bad');
    expect(await s.sync(() => data([]), () => {})).toMatchObject({ ok: false, auth: true });
    const offline = new GistSync(new MemoryStorage(), () => Promise.reject(new TypeError('Failed to fetch')));
    offline.connect('good');
    expect(await offline.sync(() => data([]), () => {})).toMatchObject({ ok: false, error: expect.stringContaining('connection') });
    expect(await new GistSync(new MemoryStorage(), gh.fetch).sync(() => data([]), () => {})).toMatchObject({ ok: false });
  });

  it('disconnect forgets the token; calls during a sync share it', async () => {
    const gh = new FakeGitHub();
    const s = new GistSync(new MemoryStorage(), gh.fetch);
    s.connect('good');
    const [a, b] = [s.sync(() => data([]), () => {}), s.sync(() => data([]), () => {})];
    expect(a).toBe(b);
    await a;
    expect(gh.gists.size).toBe(1);
    s.disconnect();
    expect(s.config()).toBeUndefined();
  });

  it('compares data without the export time', () => {
    expect(sameData(data(['a'], 1), data(['a'], 2))).toBe(true);
    expect(sameData(data(['a']), data(['b']))).toBe(false);
    expect(sameData(data(['a']), undefined)).toBe(false);
  });
});
