import { describe, expect, it } from 'vitest';
import { LEVELS } from './levels';
import { REACTIONS, propHtml, reactionOf, type Prop } from './reactions';

const MOODS = ['neutral', 'thinking', 'pleased', 'concerned', 'surprised'];

describe('coach reactions', () => {
  it('every coach reacts to Brilliant, Great and Blunder, only with faces every pack has', () => {
    for (const l of LEVELS) {
      for (const tier of ['brilliant', 'great', 'blunder'] as const) {
        const r = reactionOf(l.theme, tier);
        expect(r, `${l.coach.name} ${tier}`).toBeDefined();
        for (const [mood, at] of r!.faces) {
          expect(MOODS).toContain(mood);
          expect(at).toBeLessThan(r!.ms);
        }
        expect(r!.faces[0][1]).toBe(0);
      }
    }
  });

  it('a brilliant lasts longer than a great, and the small labels get none', () => {
    for (const id of Object.keys(REACTIONS)) {
      expect(REACTIONS[id].brilliant.ms).toBeGreaterThan(REACTIONS[id].great.ms);
      expect(reactionOf(id, 'small')).toBeUndefined();
    }
    expect(reactionOf('default', 'brilliant')).toBeUndefined();
  });

  it('draws each prop as its pieces', () => {
    for (const p of ['sparkles', 'confetti', 'hearts', 'puff', 'star', 'drops'] as Prop[]) {
      const n = (propHtml(p).match(/<svg /g) ?? []).length;
      expect(n).toBeGreaterThan(0);
      expect(propHtml(p)).toContain(`rp-${p}`);
    }
    expect((propHtml('star').match(/<svg /g) ?? []).length).toBe(1);
  });
});
