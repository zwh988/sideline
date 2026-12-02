// Sync through a secret GitHub gist (the player's own token, kept on this device only).
// A sync reads the gist's file, merges it into this device's data, and writes the
// result back when it differs. Nothing else is sent anywhere; the token needs only
// the Gist permission. The merge itself is the caller's (the stores' own rules).
import type { StorageLike } from './store';

export const SYNC_FILE = 'sideline-sync.json';
const CONFIG_KEY = 'sideline.sync';
const API = 'https://api.github.com';
/** A classic token with only the gist scope, named, ready to create. */
export const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=gist&description=Sideline%20sync';

export interface SyncConfig {
  token: string;
  gistId?: string;
  lastSyncAt?: number;
}

export type SyncResult = { ok: true; pushed: boolean; pulled: boolean; at: number } | { ok: false; error: string; auth?: boolean };

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

interface GistFile {
  content?: string;
  truncated?: boolean;
  raw_url?: string;
}

class SyncError extends Error {
  constructor(message: string, readonly auth = false) {
    super(message);
  }
}

/** The data compared without its export time, so an unchanged device doesn't write again. */
export function sameData(a: unknown, b: unknown): boolean {
  const strip = (x: unknown) => (x && typeof x === 'object' ? JSON.stringify({ ...(x as object), exportedAt: 0 }) : JSON.stringify(x));
  return strip(a) === strip(b);
}

export class GistSync {
  private busy?: Promise<SyncResult>;

  constructor(
    private storage: StorageLike | undefined = browserStorage(),
    private fetchFn: FetchLike = (u, i) => fetch(u, i),
  ) {}

  config(): SyncConfig | undefined {
    try {
      const c = JSON.parse(this.storage?.getItem(CONFIG_KEY) ?? 'null') as Partial<SyncConfig> | null;
      return c && typeof c.token === 'string' && c.token ? (c as SyncConfig) : undefined;
    } catch {
      return undefined;
    }
  }

  private setConfig(c: SyncConfig | undefined): void {
    try {
      if (c) this.storage?.setItem(CONFIG_KEY, JSON.stringify(c));
      else this.storage?.removeItem(CONFIG_KEY);
    } catch {
      /* sync just stays off */
    }
  }

  /** Turns sync on with a token; the first sync finds the gist or makes one. */
  connect(token: string): void {
    this.setConfig({ token: token.trim() });
  }

  /** Turns sync off on this device; the token is forgotten, the gist stays. */
  disconnect(): void {
    this.setConfig(undefined);
  }

  /**
   * One sync: reads the gist, hands its data to `merge`, then writes `local()` back if it differs.
   * Calls made while one runs share it.
   */
  sync(local: () => unknown, merge: (remote: unknown) => void, now = () => Date.now()): Promise<SyncResult> {
    this.busy ??= this.run(local, merge, now).finally(() => (this.busy = undefined));
    return this.busy;
  }

  private async run(local: () => unknown, merge: (remote: unknown) => void, now: () => number): Promise<SyncResult> {
    const c = this.config();
    if (!c) return { ok: false, error: 'Sync is off.' };
    try {
      let remote: unknown;
      let pulled = false;
      let file = c.gistId ? await this.readGist(c.token, c.gistId) : undefined;
      if (!file) {
        c.gistId = undefined; // gone, or never found: look again
        const found = await this.findGist(c.token);
        if (found) {
          c.gistId = found;
          file = await this.readGist(c.token, found);
        }
      }
      if (file) {
        remote = await this.contentOf(file);
        if (remote !== undefined) {
          merge(remote);
          pulled = true;
        }
      }
      const data = local();
      let pushed = false;
      if (!c.gistId) {
        c.gistId = await this.createGist(c.token, data);
        pushed = true;
      } else if (!sameData(data, remote)) {
        await this.writeGist(c.token, c.gistId, data);
        pushed = true;
      }
      const at = now();
      // The config may have been turned off while this ran; don't bring it back.
      if (this.config()?.token === c.token) this.setConfig({ ...c, lastSyncAt: at });
      return { ok: true, pushed, pulled, at };
    } catch (e) {
      if (e instanceof SyncError) return { ok: false, error: e.message, auth: e.auth };
      return { ok: false, error: 'Could not reach GitHub. Check your connection.' };
    }
  }

  private async call(token: string, path: string, init: RequestInit = {}): Promise<Response> {
    const res = await this.fetchFn(`${API}${path}`, {
      ...init,
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    });
    if (res.status === 401) throw new SyncError('GitHub refused the token. It may have expired; paste a new one.', true);
    if (res.status === 403 || res.status === 429) {
      if (res.headers.get('x-ratelimit-remaining') === '0' || res.status === 429) throw new SyncError('GitHub asked us to slow down. Sync will try again later.');
      throw new SyncError('The token is missing the Gist permission.', true);
    }
    return res;
  }

  /** The sync file of a gist, or undefined when the gist or the file is gone. */
  private async readGist(token: string, id: string): Promise<GistFile | undefined> {
    const res = await this.call(token, `/gists/${id}`);
    if (res.status === 404) return undefined;
    if (!res.ok) throw new SyncError(`GitHub answered ${res.status}.`);
    const g = (await res.json()) as { files?: Record<string, GistFile> };
    return g.files?.[SYNC_FILE];
  }

  /** The newest of the player's gists that holds the sync file. */
  private async findGist(token: string): Promise<string | undefined> {
    for (let page = 1; page <= 10; page++) {
      const res = await this.call(token, `/gists?per_page=100&page=${page}`);
      if (!res.ok) throw new SyncError(`GitHub answered ${res.status}.`);
      const list = (await res.json()) as { id: string; files?: Record<string, unknown> }[];
      const hit = list.find((g) => g.files && SYNC_FILE in g.files);
      if (hit) return hit.id;
      if (list.length < 100) return undefined;
    }
    return undefined;
  }

  private async contentOf(file: GistFile): Promise<unknown> {
    let text = file.content;
    if (file.truncated && file.raw_url) {
      // The API cuts files over about 1 MB; the raw file has it all.
      const res = await this.fetchFn(file.raw_url, { cache: 'no-store' });
      if (!res.ok) throw new SyncError(`GitHub answered ${res.status} for the sync file.`);
      text = await res.text();
    }
    try {
      return text ? JSON.parse(text) : undefined;
    } catch {
      return undefined; // a damaged file is overwritten by this device's data
    }
  }

  private async createGist(token: string, data: unknown): Promise<string> {
    const res = await this.call(token, '/gists', {
      method: 'POST',
      body: JSON.stringify({ description: 'Sideline sync (games, puzzles, openings, practice)', public: false, files: { [SYNC_FILE]: { content: JSON.stringify(data) } } }),
    });
    if (!res.ok) throw new SyncError(`GitHub answered ${res.status} when making the sync gist.`);
    return ((await res.json()) as { id: string }).id;
  }

  private async writeGist(token: string, id: string, data: unknown): Promise<void> {
    const res = await this.call(token, `/gists/${id}`, { method: 'PATCH', body: JSON.stringify({ files: { [SYNC_FILE]: { content: JSON.stringify(data) } } }) });
    if (!res.ok) throw new SyncError(`GitHub answered ${res.status} when saving.`);
  }
}

function browserStorage(): StorageLike | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
