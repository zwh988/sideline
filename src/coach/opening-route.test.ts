// The course as a tree (task 6.6): the route Next follows and the words for a reply, on the real course
// files: the Vienna (White) and the Caro-Kann (Black).
import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import type { CourseNode, CourseTree } from './opening-tree';
import { pathKey } from './opening-lesson';
import { routeLeaf, backToForkWords, courseChild, courseRating, forkNode, hasUnlearned, nearestOpenFork, nodeByKey, nodeByUcis, openingPoint, pathTo, replyWords, repliesByShare, routeReply, toMove } from './opening-route';

const RAW = import.meta.glob('../../public/openings/*.json', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
const load = (id: string): CourseTree => JSON.parse(RAW[`../../public/openings/${id}.json`]);
const vienna = load('vienna-white');
const caro = load('caro-kann-black');

/** The course node after these SAN moves from the start (checked legal on the way). */
function at(tree: CourseTree, sans: string): CourseNode {
  const c = new Chess();
  const ucis = sans.split(' ').map((s) => {
    const m = c.move(s);
    return m.from + m.to + (m.promotion ?? '');
  });
  const n = nodeByUcis(tree, ucis, 6);
  if (!n) throw new Error(`not in the course: ${sans}`);
  return n;
}

const none = () => false;

describe('the course tree', () => {
  it('opens at the end of the defining moves', () => {
    expect(pathTo(vienna, forkNode(vienna)).map((n) => n.san)).toEqual(['e4', 'e5', 'Nc3']);
    expect(pathTo(caro, forkNode(caro)).map((n) => n.san)).toEqual(['e4', 'c6']);
    expect(toMove(vienna, forkNode(vienna), 1)).toBe('opponent');
  });

  it('finds nodes by moves and by path key, and only at the tier', () => {
    const f4 = at(vienna, 'e4 e5 Nc3 Nf6 f4');
    expect(nodeByKey(vienna, pathKey(vienna, f4), 1)).toBe(f4);
    // 4…d6 after 3.f4 exf4 is taught from tier 2 only.
    const d6 = at(vienna, 'e4 e5 Nc3 Nf6 f4 d6');
    expect(d6.tier).toBe(2);
    expect(nodeByKey(vienna, pathKey(vienna, d6), 1)).toBeUndefined();
    expect(nodeByKey(vienna, pathKey(vienna, d6), 2)).toBe(d6);
    expect(courseChild(vienna, f4, 1, 'e5f4')?.san).toBe('exf4');
    expect(courseChild(vienna, f4, 1, 'h7h6')).toBeUndefined();
  });

  it('rates a course move from the file: 3.Nc3 is Excellent, not the top move; a trap reply is Other', () => {
    const nc3 = forkNode(vienna);
    expect(courseRating(nc3)).toMatchObject({ lane: 'great', lossCp: 25 });
    const ng4 = at(vienna, 'e4 e5 Nc3 Nf6 f4 exf4 e5 Ng4');
    expect(ng4.trap).toBe(true);
    expect(courseRating(ng4).lane).toBe('other');
  });

  it('lists replies by share at the tier', () => {
    const fork = forkNode(vienna);
    expect(repliesByShare(vienna, fork, 1).map((n) => n.san)).toEqual(['Nf6', 'Nc6', 'Bc5']);
  });

  it('routes Next to the most common reply with something to learn, and skips learned branches', () => {
    const fork = forkNode(vienna);
    expect(routeReply(vienna, fork, 1, none)?.san).toBe('Nf6');
    // Everything under 2…Nf6 learned: the route goes to 2…Nc6.
    const nf6 = at(vienna, 'e4 e5 Nc3 Nf6');
    const learnedNf6 = (k: string) => k.startsWith(pathKey(vienna, nf6));
    expect(hasUnlearned(vienna, nf6, 1, learnedNf6)).toBe(false);
    expect(routeReply(vienna, fork, 1, learnedNf6)?.san).toBe('Nc6');
  });

  it('goes back to the nearest fork with an unlearned reply at the end of a branch', () => {
    // At the end of 3.f4 exf4 4.e5 Ng4 5.Qxg4 with only that move learned, the nearest open fork is 4.e5's replies.
    const qxg4 = at(vienna, 'e4 e5 Nc3 Nf6 f4 exf4 e5 Ng4 Qxg4');
    expect(toMove(vienna, qxg4, 1)).toBe('end');
    const learned = (k: string) => k === pathKey(vienna, qxg4);
    const back = nearestOpenFork(vienna, qxg4, 1, learned)!;
    expect(back.fork.san).toBe('e5');
    expect(back.reply.san).toBe('Ng8');
    expect(backToForkWords(vienna, back.fork)).toBe('Back to 4.e5 for another reply.');
    // When the whole course is learned there is nowhere to go.
    expect(nearestOpenFork(vienna, qxg4, 1, () => true)).toBeUndefined();
  });

  it('opens a lesson at the first question on the route, or on a line', () => {
    // Nothing learned: 2…Nf6 (35%) is the most common reply, so the first question is after it.
    expect(openingPoint(vienna, 1, none).san).toBe('Nf6');
    const caroStart = openingPoint(caro, 1, none);
    expect(toMove(caro, caroStart, 1)).toBe('player');
    // A line by its key: the question before its first unlearned move of yours.
    const end = at(vienna, 'e4 e5 Nc3 Nc6 Nf3 Nf6 d4 exd4 Nxd4');
    const learned = (k: string) => k === pathKey(vienna, at(vienna, 'e4 e5 Nc3 Nc6 Nf3'));
    expect(openingPoint(vienna, 1, learned, pathKey(vienna, end)).san).toBe('Nf6');
    // All learned: the end of the line.
    expect(openingPoint(vienna, 1, () => true, pathKey(vienna, end))).toBe(end);
    // Resuming from a learned line goes on to the route's next question, not that line's end.
    const learnedLine = (k: string) => pathTo(vienna, end).some((n) => pathKey(vienna, n) === k);
    expect(openingPoint(vienna, 1, learnedLine, pathKey(vienna, end), true)).toBe(openingPoint(vienna, 1, learnedLine));
    expect(openingPoint(vienna, 1, learnedLine, pathKey(vienna, end), true)).not.toBe(end);
  });

  it('names the line Learn opens next, for the course page', () => {
    // Nothing learned: the route follows 2…Nf6 (the most common reply), then 3…exf4, 4…Ng8 at Beans's tier.
    expect(pathTo(vienna, routeLeaf(vienna, 1, none)!).map((n) => n.san).join(' ')).toBe('e4 e5 Nc3 Nf6 f4 exf4 e5 Ng8 Nf3');
    expect(routeLeaf(vienna, 1, () => true)).toBeUndefined();
  });

  it('words a reply with its share; a trap has its own words', () => {
    const nf6 = at(vienna, 'e4 e5 Nc3 Nf6');
    const words = replyWords(vienna, nf6, 1);
    expect(words).toContain('At this level 35% of players play it.');
    expect(words).toBe('2…Nf6 attacks the pawn on e4 and develops the knight. At this level 35% of players play it.');
    const ng4 = at(vienna, 'e4 e5 Nc3 Nf6 f4 exf4 e5 Ng4');
    expect(replyWords(vienna, ng4, 1)).toMatch(/^Some players play 4…Ng4\?/);
  });
});
