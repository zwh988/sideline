import { describe, expect, it } from 'vitest';
import { FxOnce, SEEN_MS, fxSvg, fxTier } from './labelfx';

describe('fxTier', () => {
  it('scales the entrance with the label', () => {
    expect(fxTier('brilliant')).toBe('brilliant');
    expect(fxTier('blunder')).toBe('blunder');
    expect(fxTier('great')).toBe('great');
    for (const l of ['inaccuracy', 'mistake', 'overlooked'] as const) expect(fxTier(l)).toBe('small');
    for (const l of ['best', 'excellent', 'good', 'book', 'forced'] as const) expect(fxTier(l)).toBeUndefined();
  });

  it('draws more for a brilliant than a blunder, and more for a blunder than a great', () => {
    const parts = (t: Parameters<typeof fxSvg>[0]) => (fxSvg(t, 'red').match(/<(circle|path|rect)/g) ?? []).length;
    expect(parts('small')).toBe(0);
    expect(parts('great')).toBeLessThan(parts('blunder'));
    expect(parts('blunder')).toBeLessThan(parts('brilliant'));
  });
});

describe('FxOnce', () => {
  it('plays a label once it has been seen, and keeps playing while it stays on screen', () => {
    const fx = new FxOnce();
    expect(fx.play('g:5', 0)).toBe(true);
    expect(fx.play('g:5', 100)).toBe(true); // a re-render on the same move
    expect(fx.play('g:6', SEEN_MS + 1)).toBe(true);
    expect(fx.play('g:5', SEEN_MS + 2)).toBe(false); // back to it: already seen
  });

  it('plays it again if it was stepped past too fast to see', () => {
    const fx = new FxOnce();
    fx.play('g:5', 0);
    fx.play('g:6', 50);
    expect(fx.play('g:5', 100)).toBe(true);
  });

  it('counts a move as seen when Review closes on it', () => {
    const fx = new FxOnce();
    fx.play('g:5', 0);
    fx.leave(SEEN_MS);
    expect(fx.play('g:5', SEEN_MS + 10)).toBe(false);
  });

  it('plays a seen label again when its move is picked on purpose', () => {
    const fx = new FxOnce();
    fx.play('g:5', 0);
    fx.play('g:6', SEEN_MS + 1);
    fx.replay('g:5');
    expect(fx.play('g:5', SEEN_MS + 2)).toBe(true);
    expect(fx.arrived).toBe(true);
  });
});
