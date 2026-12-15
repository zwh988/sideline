import { describe, expect, it } from 'vitest';
import { SparringRecord, outcomeFor, tallyText, type SparringResult } from './sparring';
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

const result = (id: string, level: number, outcome: SparringResult['outcome'], at = 1): SparringResult => ({ id, at, level, outcome, color: 'white', reason: 'checkmate', hints: 0 });

describe('SparringRecord', () => {
  it('counts each game once, per coach and in all, and keeps it on the device', () => {
    const storage = new MemoryStorage();
    const rec = new SparringRecord(storage);
    expect(rec.add(result('a', 3, 'win'))).toBe(true);
    expect(rec.add(result('a', 3, 'win'))).toBe(false);
    rec.add(result('b', 3, 'loss'));
    rec.add(result('c', 4, 'draw'));
    expect(rec.tally(3)).toEqual({ win: 1, draw: 0, loss: 1 });
    expect(rec.tally()).toEqual({ win: 1, draw: 1, loss: 1 });
    expect(new SparringRecord(storage).tally()).toEqual({ win: 1, draw: 1, loss: 1 });
  });

  it('merges a backup or another device by game id, skipping broken entries', () => {
    const rec = new SparringRecord(new MemoryStorage());
    rec.add(result('a', 2, 'win'));
    expect(rec.importAll([result('a', 2, 'win'), result('b', 2, 'loss', 5), { id: 'x' }, null])).toBe(1);
    expect(rec.all().map((r) => r.id)).toEqual(['a', 'b']);
    expect(rec.importAll('nope')).toBe(0);
  });

  it('words the outcome and the tally', () => {
    expect(outcomeFor('white', 'white')).toBe('win');
    expect(outcomeFor('black', 'white')).toBe('loss');
    expect(outcomeFor(null, 'black')).toBe('draw');
    expect(tallyText({ win: 3, draw: 1, loss: 5 })).toBe('3 wins, 1 draw, 5 losses');
    expect(tallyText({ win: 1, draw: 0, loss: 1 })).toBe('1 win, 1 loss');
    expect(tallyText({ win: 0, draw: 0, loss: 0 })).toBe('No games yet');
  });
});
