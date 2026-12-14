// This phone's identity for friend games: a key pair made on first use (kept on the device; no account),
// and the display name the friend sees.
import type { StorageLike } from '../app/store';
import { publicKeyOf, newSecretKey, signEvent, type EventTemplate, type NostrEvent } from './nostr';

const KEY_KEY = 'sideline.friend.key';
const NAME_KEY = 'sideline.friend.name';
export const MAX_NAME = 24;

export class Identity {
  readonly pubkey: string;
  private constructor(
    private readonly secret: string,
    private readonly storage: StorageLike | undefined,
  ) {
    this.pubkey = publicKeyOf(secret);
  }

  /** The device's identity; a key pair is made and saved the first time. */
  static load(storage: StorageLike | undefined = browserStorage()): Identity {
    let secret: string | null = null;
    try {
      secret = storage?.getItem(KEY_KEY) ?? null;
    } catch {
      secret = null;
    }
    if (!secret || !/^[0-9a-f]{64}$/.test(secret)) {
      secret = newSecretKey();
      try {
        storage?.setItem(KEY_KEY, secret);
      } catch {
        // site data blocked: the identity lasts this visit only
      }
    }
    return new Identity(secret, storage);
  }

  /** The name set on this phone ('' when none yet). */
  get name(): string {
    try {
      return this.storage?.getItem(NAME_KEY) ?? '';
    } catch {
      return '';
    }
  }

  set name(value: string) {
    const clean = cleanName(value);
    try {
      if (clean) this.storage?.setItem(NAME_KEY, clean);
      else this.storage?.removeItem(NAME_KEY);
    } catch {
      // ignore
    }
  }

  sign(t: EventTemplate): NostrEvent {
    return signEvent(t, this.secret);
  }
}

/** Trimmed, inner spaces collapsed, control characters removed, at most MAX_NAME characters. */
export function cleanName(s: string): string {
  return [...s.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim()].slice(0, MAX_NAME).join('');
}

function browserStorage(): StorageLike | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
