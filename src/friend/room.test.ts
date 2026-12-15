import { describe, expect, it } from 'vitest';
import type { StorageLike } from '../app/store';
import { FriendStore, type FriendEntry } from './friendstore';
import { Identity, cleanName } from './identity';
import { matchFilter, verifyEvent } from './nostr';
import { CODE_ALPHABET, decrypt, encrypt, formatCode, joinLink, newRoomCode, normalizeCode, roomSecrets } from './room';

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

describe('room codes', () => {
  it('6 characters from the alphabet without look-alikes', () => {
    for (let i = 0; i < 200; i++) {
      const c = newRoomCode();
      expect(c).toHaveLength(6);
      for (const ch of c) expect(CODE_ALPHABET).toContain(ch);
    }
    expect(CODE_ALPHABET).toMatch(/^[A-Z]+$/);
    expect(CODE_ALPHABET).not.toMatch(/[AEIOUL]/);
    expect(normalizeCode('krt-mzp')).toBe('KRTMZP');
    expect(formatCode('K7MQ2P')).toBe('K7M-Q2P');
  });

  it('normalizes what a player types or pastes', () => {
    expect(normalizeCode('k7m-q2p')).toBe('K7MQ2P');
    expect(normalizeCode(' K7M Q2P ')).toBe('K7MQ2P');
    expect(normalizeCode('https://example.github.io/sideline/?join=K7MQ2P')).toBe('K7MQ2P');
    expect(normalizeCode('Join me: https://x.io/app/?a=1&join=k7m-q2p#top')).toBe('K7MQ2P');
    expect(normalizeCode('K7MQ2')).toBeUndefined();
    expect(normalizeCode('K7MQ20')).toBeUndefined(); // 0 is not in the alphabet
    expect(joinLink('K7MQ2P', 'https://x.io/app/?fen=abc#h')).toBe('https://x.io/app/?join=K7MQ2P');
  });

  it('the code gives the same tag and key on every phone; other codes cannot read', async () => {
    const a = await roomSecrets('K7MQ2P');
    const b = await roomSecrets('K7MQ2P');
    const other = await roomSecrets('K7MQ2Q');
    expect(a.tag).toBe(b.tag);
    expect(a.tag).not.toContain('K7MQ2P');
    expect(other.tag).not.toBe(a.tag);
    const box = await encrypt(a.key, 'hello');
    expect(await decrypt(b.key, box)).toBe('hello');
    expect(await decrypt(other.key, box)).toBeUndefined();
    expect(await decrypt(a.key, 'not base64!')).toBeUndefined();
  });
});

describe('identity and events', () => {
  it('a key pair is made once and kept; the name is cleaned', () => {
    const s = new MapStorage();
    const a = Identity.load(s);
    expect(a.pubkey).toMatch(/^[0-9a-f]{64}$/);
    expect(Identity.load(s).pubkey).toBe(a.pubkey);
    expect(Identity.load(new MapStorage()).pubkey).not.toBe(a.pubkey);
    a.name = '  Ann \n  Lee ';
    expect(Identity.load(s).name).toBe('Ann Lee');
    expect(cleanName('x'.repeat(40))).toHaveLength(24);
  });

  it('signed events verify; a changed one does not; filters match tags', () => {
    const id = Identity.load(new MapStorage());
    const e = id.sign({ kind: 30078, created_at: 1700000000, tags: [['d', 'x'], ['t', 'room']], content: 'hi' });
    expect(verifyEvent(e)).toBe(true);
    expect(verifyEvent({ ...e, content: 'ho' })).toBe(false);
    expect(matchFilter({ kinds: [30078], '#t': ['room'] }, e)).toBe(true);
    expect(matchFilter({ kinds: [30078], '#t': ['other'] }, e)).toBe(false);
  });
});

describe('FriendStore', () => {
  const base = (gid: string, x: Partial<FriendEntry>): FriendEntry => ({
    code: 'K7MQ2P',
    gid,
    seat: 'host',
    myColor: 'white',
    tc: { kind: 'daily', days: 1 },
    opponent: 'Bo',
    created: 0,
    updated: 0,
    plies: 0,
    myTurn: false,
    finished: false,
    ...x,
  });

  it('lists my move first (nearest deadline first), then waiting, then finished newest first', () => {
    const st = new FriendStore(new MapStorage());
    st.upsert(base('done-old', { finished: true, updated: 1 }));
    st.upsert(base('waiting', { updated: 9 }));
    st.upsert(base('mine-late', { myTurn: true, deadline: 500 }));
    st.upsert(base('mine-soon', { myTurn: true, deadline: 100 }));
    st.upsert(base('done-new', { finished: true, updated: 5 }));
    expect(st.list().map((e) => e.gid)).toEqual(['mine-soon', 'mine-late', 'waiting', 'done-new', 'done-old']);
    expect(st.myMoveCount()).toBe(2);
    st.upsert({ gid: 'waiting', myTurn: true });
    expect(st.myMoveCount()).toBe(3);
    st.upsert({ gid: 'unknown', myTurn: true }); // partial entry for a game not listed: ignored
    expect(st.get('unknown')).toBeUndefined();
  });
});
