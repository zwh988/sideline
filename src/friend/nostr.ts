// Nostr events (NIP-01): hashing, signing with schnorr/secp256k1, checking, and matching a filter.
// The transports and the friend game use these; nothing here talks to the network.
import { schnorr } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

export interface NostrEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
}

export type EventTemplate = Pick<NostrEvent, 'created_at' | 'kind' | 'tags' | 'content'>;

/** The filter fields this app uses (NIP-01). */
export interface Filter {
  ids?: string[];
  kinds?: number[];
  authors?: string[];
  '#t'?: string[];
  '#d'?: string[];
  since?: number;
  until?: number;
  limit?: number;
}

/** Each seat's whole view of a game: a parameterized replaceable event (NIP-78 app data). */
export const SEAT_KIND = 30078;
/** "I'm here" heartbeats: ephemeral, relays pass them on without keeping them. */
export const PRESENCE_KIND = 21078;

export function eventHash(e: Omit<NostrEvent, 'id' | 'sig'>): string {
  const ser = JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]);
  return bytesToHex(sha256(utf8ToBytes(ser)));
}

export function newSecretKey(): string {
  return bytesToHex(schnorr.utils.randomSecretKey());
}

export function publicKeyOf(secretHex: string): string {
  return bytesToHex(schnorr.getPublicKey(hexToBytes(secretHex)));
}

export function signEvent(t: EventTemplate, secretHex: string): NostrEvent {
  const pubkey = publicKeyOf(secretHex);
  const base = { pubkey, created_at: t.created_at, kind: t.kind, tags: t.tags, content: t.content };
  const id = eventHash(base);
  const sig = bytesToHex(schnorr.sign(hexToBytes(id), hexToBytes(secretHex)));
  return { ...base, id, sig };
}

/** The id matches the content and the signature is the author's. */
export function verifyEvent(e: NostrEvent): boolean {
  try {
    if (eventHash(e) !== e.id) return false;
    return schnorr.verify(hexToBytes(e.sig), hexToBytes(e.id), hexToBytes(e.pubkey));
  } catch {
    return false;
  }
}

export function tagValue(e: Pick<NostrEvent, 'tags'>, name: string): string | undefined {
  return e.tags.find((t) => t[0] === name)?.[1];
}

export function matchFilter(f: Filter, e: NostrEvent): boolean {
  if (f.ids && !f.ids.includes(e.id)) return false;
  if (f.kinds && !f.kinds.includes(e.kind)) return false;
  if (f.authors && !f.authors.includes(e.pubkey)) return false;
  if (f.since !== undefined && e.created_at < f.since) return false;
  if (f.until !== undefined && e.created_at > f.until) return false;
  for (const name of ['t', 'd'] as const) {
    const want = f[`#${name}`];
    if (want && !e.tags.some((t) => t[0] === name && want.includes(t[1]))) return false;
  }
  return true;
}

export const isReplaceable = (kind: number) => kind >= 30000 && kind < 40000;
export const isEphemeral = (kind: number) => kind >= 20000 && kind < 30000;

/** The key a relay replaces by: author, kind and `d` tag. */
export function replaceKey(e: NostrEvent): string {
  return `${e.pubkey}:${e.kind}:${tagValue(e, 'd') ?? ''}`;
}
