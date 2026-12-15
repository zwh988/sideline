import { describe, expect, it } from 'vitest';
import { ChessClock, formatClock, pgnTimeControl, presetById } from './clock';

const tc = { base: 60_000, inc: 2_000 };

describe('ChessClock', () => {
  it('runs one side at a time and adds the increment on a press', () => {
    const c = new ChessClock(tc);
    c.start('white', 0);
    expect(c.timeLeft('white', 5_000)).toBe(55_000);
    expect(c.timeLeft('black', 5_000)).toBe(60_000);
    expect(c.press(5_000)).toBe(57_000);
    expect(c.running).toBe('black');
    expect(c.timeLeft('black', 8_000)).toBe(57_000);
    expect(c.timeLeft('white', 8_000)).toBe(57_000);
  });

  it('pauses and resumes the same side', () => {
    const c = new ChessClock(tc);
    c.start('black', 0);
    c.pause(10_000);
    expect(c.paused).toBe(true);
    expect(c.running).toBe(null);
    expect(c.timeLeft('black', 50_000)).toBe(50_000);
    c.resume(50_000);
    expect(c.timeLeft('black', 51_000)).toBe(49_000);
  });

  it('flags the side at zero and never shows below zero', () => {
    const c = new ChessClock({ base: 1_000, inc: 0 });
    c.start('white', 0);
    expect(c.flagged(999)).toBeUndefined();
    expect(c.flagged(1_000)).toBe('white');
    expect(c.timeLeft('white', 9_000)).toBe(0);
  });

  it('restores from a snapshot', () => {
    const c = new ChessClock(tc);
    c.start('white', 0);
    c.press(3_000);
    const r = ChessClock.restore(c.snapshot());
    expect(r.timeLeft('black', 4_000)).toBe(59_000);
    expect(r.timeLeft('white', 4_000)).toBe(59_000);
  });

  it('stop freezes both sides', () => {
    const c = new ChessClock(tc);
    c.start('white', 0);
    c.stop(2_000);
    expect(c.timeLeft('white', 90_000)).toBe(58_000);
    expect(c.press(90_000)).toBe(0);
  });
});

describe('formatClock', () => {
  it('shows minutes, hours and tenths at the end', () => {
    expect(formatClock(303_000)).toBe('5:03');
    expect(formatClock(3_720_000)).toBe('1:02:00');
    expect(formatClock(8_450)).toBe('0:08.4');
    expect(formatClock(20_000)).toBe('0:20');
    expect(formatClock(-5)).toBe('0:00.0');
  });

  it('presets and PGN tags', () => {
    expect(pgnTimeControl(presetById('10+5')!.tc)).toBe('600+5');
    expect(presetById('nope')).toBeUndefined();
    expect(presetById('10+0')).toMatchObject({ label: '10 min', tc: { base: 600_000, inc: 0 } });
    expect(presetById('3+2')?.label).toBe('3 | 2');
    expect(presetById('7+0')).toBeUndefined(); // only the offered base times
  });
});
