// Room codes: 6 letters, shown as "KRT-MZP". Letters only (easy to type on a phone), no vowels (so a code
// never spells a word) and no look-alikes (I, L, O). Codes made before Dec 2026 also had digits; they still join.
// The code is the room's only secret: it gives the tag relays filter by (a hash, so the code isn't readable)
// and the AES-GCM key every message is encrypted with.

export const CODE_ALPHABET = 'BCDFGHJKMNPQRSTVWXYZ';
/** What a typed code may contain: today's letters plus the digits older codes used. */
export const JOIN_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LENGTH = 6;

export function newRoomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH * 2));
  let out = '';
  // rejection sampling keeps the characters equally likely
  for (const b of bytes) {
    if (b >= 240) continue; // 240 = 12 * 20
    out += CODE_ALPHABET[b % CODE_ALPHABET.length];
    if (out.length === CODE_LENGTH) return out;
  }
  return newRoomCode();
}

/** "K7MQ2P" → "K7M-Q2P". */
export function formatCode(code: string): string {
  return `${code.slice(0, 3)}-${code.slice(3)}`;
}

/**
 * A code as typed or pasted: any case, spaces or dashes, or a whole `?join=` link. Returns the bare
 * 6-character code, or undefined when it isn't one.
 */
export function normalizeCode(input: string): string | undefined {
  let s = input.trim();
  const m = s.match(/[?&#]join=([^&#\s]+)/i);
  if (m) s = decodeURIComponent(m[1]);
  s = s.toUpperCase().replace(/[\s\-_.]/g, '');
  if (s.length !== CODE_LENGTH) return undefined;
  for (const ch of s) if (!JOIN_ALPHABET.includes(ch)) return undefined;
  return s;
}

/** The link a friend opens to join: the app's address with `?join=K7MQ2P`. */
export function joinLink(code: string, base: string): string {
  const u = new URL(base);
  u.search = '';
  u.hash = '';
  u.searchParams.set('join', code);
  return u.toString();
}

export interface RoomSecrets {
  /** What relays filter by (the `t` tag): a hash of the code. */
  tag: string;
  key: CryptoKey;
}

const enc = new TextEncoder();
const dec = new TextDecoder();
const secretsCache = new Map<string, Promise<RoomSecrets>>();

export function roomSecrets(code: string): Promise<RoomSecrets> {
  let p = secretsCache.get(code);
  if (!p) {
    p = deriveSecrets(code);
    secretsCache.set(code, p);
  }
  return p;
}

async function deriveSecrets(code: string): Promise<RoomSecrets> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(`sideline-room-tag:${code}`)));
  const tag = `sl-${toHex(digest).slice(0, 32)}`;
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('sideline-friend-room'), info: enc.encode('aes-gcm-v1') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  return { tag, key };
}

/** base64(iv ‖ ciphertext). */
export async function encrypt(key: CryptoKey, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text)));
  const all = new Uint8Array(iv.length + ct.length);
  all.set(iv);
  all.set(ct, iv.length);
  return toBase64(all);
}

/** The plain text, or undefined when it wasn't encrypted with this key (another room, tampering). */
export async function decrypt(key: CryptoKey, data: string): Promise<string | undefined> {
  try {
    const all = fromBase64(data);
    if (all.length < 13) return undefined;
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, key, all.slice(12));
    return dec.decode(pt);
  } catch {
    return undefined;
  }
}

function toHex(b: Uint8Array): string {
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function toBase64(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}

function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
