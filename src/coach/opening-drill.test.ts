// Drill runs (task 6.3) on the real Vienna (White) and Caro-Kann (Black) course files.
import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import type { CourseNode, CourseTree } from './opening-tree';
import { courseLines, pathKey, quizNodes, shareAt } from './opening-lesson';
import { DUE_BOOST, MIN_SHARE, deckKeys, drillCounts, drillPath, drillSteps, gameReply, openingCardId, replyWeights } from './opening-drill';

const RAW = import.meta.glob('../../public/openings/*.json', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
const load = (id: string): CourseTree => JSON.parse(RAW[`../../public/openings/${id}.json`]);
const vienna = load('vienna-white');
const caro = load('caro-kann-black');

/** Every player move of the lines at a tier, as path keys. */
const allKeys = (t: CourseTree, tier: number) => new Set(courseLines(t, tier).flatMap((l) => quizNodes(l).map((n) => pathKey(t, n))));
/** The position where the opponent first chooses (after the defining moves and any single replies). */
function firstBranch(t: CourseTree, tier: number): CourseNode {
  let n = t.nodes[0];
  for (;;) {
    const kids = n.children.map((i) => t.nodes[i]).filter((c) => c.tier <= tier);
    if (kids.filter((c) => c.who === 'opponent' && !c.defining).length > 1) return n;
    n = kids[0];
  }
}
const under = (t: CourseTree, reply: CourseNode, keys: Set<string>) => [...keys].filter((k) => k.startsWith(pathKey(t, reply) + ' '));
const never = () => false;

describe('reply weighting', () => {
  const tier = 1;
  const branch = firstBranch(vienna, tier);
  const known = allKeys(vienna, tier);
  const isKnown = (k: string) => known.has(k);

  it('with nothing due, replies are weighted by their share at the tier', () => {
    const rows = replyWeights(vienna, branch, tier, isKnown, never);
    expect(rows.length).toBeGreaterThan(1);
    for (const r of rows) expect(r.weight).toBeCloseTo(Math.max(MIN_SHARE, shareAt(r.node, tier) ?? 0));
  });

  it('a due card below a rare reply makes it more likely than the most common one', () => {
    const rows = replyWeights(vienna, branch, tier, isKnown, never);
    const common = rows.reduce((a, b) => ((shareAt(a.node, tier) ?? 0) >= (shareAt(b.node, tier) ?? 0) ? a : b));
    const rare = rows.reduce((a, b) => ((shareAt(a.node, tier) ?? 0) <= (shareAt(b.node, tier) ?? 0) ? a : b));
    expect(rare).not.toBe(common);
    const dueKey = under(vienna, rare.node, known)[0];
    const steered = replyWeights(vienna, branch, tier, isKnown, (k) => k === dueKey);
    const w = (r: { node: CourseNode }) => steered.find((s) => s.node === r.node)!.weight;
    expect(w(rare)).toBeGreaterThan(w(common));
    expect(w(rare)).toBeCloseTo(Math.max(MIN_SHARE, shareAt(rare.node, tier) ?? 0) * (1 + DUE_BOOST));
    expect(w(common)).toBeCloseTo(Math.max(MIN_SHARE, shareAt(common.node, tier) ?? 0));
    // Over many runs the drill reaches the due card far more often than its share would.
    let hits = 0;
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 400; i++) if (drillPath(vienna, tier, isKnown, (k) => k === dueKey, rand).some((n) => pathKey(vienna, n) === dueKey)) hits++;
    expect(hits / 400).toBeGreaterThan(0.4);
    expect(hits / 400).toBeGreaterThan(3 * (shareAt(rare.node, tier) ?? 0));
  });

  it('a run rarely repeats the line of the run before it', () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let same = 0;
    let sameRecent = 0;
    let prev = drillPath(vienna, tier, isKnown, never, rand);
    for (let i = 0; i < 300; i++) {
      const plain = drillPath(vienna, tier, isKnown, never, rand);
      if (plain.at(-1) === prev.at(-1)) same++;
      const varied = drillPath(vienna, tier, isKnown, never, rand, prev);
      if (varied.at(-1) === prev.at(-1)) sameRecent++;
      prev = varied;
    }
    expect(sameRecent).toBeLessThan(same / 2);
  });

  it('a reply with no learned move below it is not chosen while another has one', () => {
    const rows = replyWeights(vienna, branch, tier, isKnown, never);
    const keep = rows[0].node;
    const only = new Set(under(vienna, keep, known));
    const learnedOnlyThere = (k: string) => only.has(k) || !rows.some((r) => k.startsWith(pathKey(vienna, r.node)));
    const w = replyWeights(vienna, branch, tier, learnedOnlyThere, never);
    for (const r of w) expect(r.weight > 0).toBe(r.node === keep);
    // With nothing learned at all, the shares decide.
    expect(replyWeights(vienna, branch, tier, never, never).every((r) => r.weight > 0)).toBe(true);
  });

  it('counts only cards reachable through learned moves', () => {
    const line = courseLines(vienna, tier).find((l) => quizNodes(l).length >= 2)!;
    const [first, second] = quizNodes(line);
    const onlySecond = (k: string) => k === pathKey(vienna, second);
    expect(drillCounts(vienna, vienna.nodes[0], tier, onlySecond, never).known).toBe(0);
    const both = (k: string) => k === pathKey(vienna, first) || k === pathKey(vienna, second);
    expect(drillCounts(vienna, vienna.nodes[0], tier, both, onlySecond)).toEqual({ known: 2, due: 1 });
  });
});

describe('drill runs', () => {
  it('plays a legal line from the start, asks every learned move, and ends on a move of yours', () => {
    for (const [tree, tier] of [[vienna, 1], [vienna, 6], [caro, 1], [caro, 6]] as const) {
      const known = allKeys(tree, tier);
      let seed = 7;
      const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 30; i++) {
        const path = drillPath(tree, tier, (k) => known.has(k), never, rand);
        const c = new Chess();
        for (const n of path) expect(c.move(n.san).san).toBe(n.san);
        expect(path.at(-1)!.who).toBe('player');
        const steps = drillSteps(path);
        expect(steps.filter((s) => s.kind === 'quiz').map((s) => s.node)).toEqual(path.filter((n) => n.who === 'player' && !n.defining));
        expect(steps.filter((s) => s.trap).every((s) => s.node.trap)).toBe(true);
      }
    }
  });

  it('stops before a move not learned yet', () => {
    const line = courseLines(vienna, 1).find((l) => quizNodes(l).length >= 2)!;
    const [first, second] = quizNodes(line);
    const onlyFirst = (k: string) => k === pathKey(vienna, first);
    const path = drillPath(vienna, 1, onlyFirst, never, () => 0.5);
    expect(path.at(-1)).toBe(first);
    expect(path).not.toContain(second);
    // Nothing learned: nothing to ask.
    expect(drillPath(vienna, 1, never, never)).toEqual([]);
  });

  it('the deck of a tier keeps the lower tiers\' moves and leaves out deeper ones', () => {
    const learned = { 'a': { node: 1 }, 'b': { node: 3 }, 'c': { node: 6 } };
    expect(deckKeys(learned, 3).sort()).toEqual(['a', 'b']);
    expect(deckKeys(learned, 6).length).toBe(3);
    expect(openingCardId('vienna-white', 'e2e4 e7e5')).toBe('opening:vienna-white:e2e4 e7e5');
  });
});

describe('a game from a course (6.5)', () => {
  const tier = 1;
  it('plays the defining moves first (Black course: 1.e4 for White)', () => {
    expect(gameReply(caro, caro.nodes[0], tier, never)?.san).toBe('e4');
  });

  it('picks at random among replies with a learned move below, never one without', () => {
    const branch = firstBranch(vienna, tier);
    const replies = branch.children.map((i) => vienna.nodes[i]).filter((c) => c.tier <= tier && c.who === 'opponent');
    // Learn only the lines under two replies.
    const two = replies.slice(0, 2);
    const keys = new Set([...allKeys(vienna, tier)].filter((k) => two.some((r) => k.startsWith(pathKey(vienna, r) + ' '))));
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) seen.add(gameReply(vienna, branch, tier, (k) => keys.has(k), () => (i % 10) / 10)!.san);
    expect([...seen].sort()).toEqual(two.map((r) => r.san).sort());
  });

  it('with nothing learned, by share; none at the end of the course', () => {
    const branch = firstBranch(vienna, tier);
    const top = gameReply(vienna, branch, tier, never, () => 0)!;
    expect(top.who).toBe('opponent');
    const leaf = vienna.nodes.find((n) => n.children.length === 0)!;
    expect(gameReply(vienna, leaf, tier, never)).toBeUndefined();
  });
});
