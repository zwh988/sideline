// Drilling a course (task 6.3): spaced repetition of the player moves learned
// in 6.2. A card is one learned player move (a position: the course and its
// path from the start). A drill plays the course from the start: the player
// plays their side, the opponent picks its replies weighted by their share at
// the coach's tier and steered toward branches with due cards. The run ends at
// the end of the branch, or before a move the player has not learned yet.
//
// Pure logic over the course file; the scheduler is app/practice.ts, the
// screen is in ui.ts (it reuses the lesson's walk).
import type { CourseNode, CourseTree } from './opening-tree';
import { childrenAt, pathKey, shareAt, type LessonStep } from './opening-lesson';

/** The scheduler id of a learned move's card. */
export const openingCardId = (course: string, key: string): string => `opening:${course}:${key}`;

/** A reply's weight is its share, never below this (so a rare reply with due cards can still be steered to). */
export const MIN_SHARE = 0.02;
/** How much a due card below a reply adds to its weight, per card, relative to a reply with none. */
export const DUE_BOOST = 20;
/** A reply the last run took keeps this much of its weight, so runs vary even when nothing is due. */
export const RECENT_FACTOR = 0.15;

export interface DrillCounts {
  /** Learned player moves reachable below (and at) the node: a drill only follows learned moves. */
  known: number;
  /** Of those, the due ones. */
  due: number;
}

/**
 * Cards reachable from `node` at this tier: learned player moves, counted until the first unlearned player move on
 * each branch (a drill stops there). `node` itself counts when it is a learned player move.
 */
export function drillCounts(tree: CourseTree, node: CourseNode, tier: number, known: (key: string) => boolean, due: (key: string) => boolean): DrillCounts {
  const out = { known: 0, due: 0 };
  const walk = (n: CourseNode) => {
    if (n.who === 'player' && !n.defining) {
      const k = pathKey(tree, n);
      if (!known(k)) return;
      out.known++;
      if (due(k)) out.due++;
    }
    for (const c of childrenAt(tree, n, tier)) walk(c);
  };
  walk(node);
  return out;
}

/**
 * The weights of the opponent's replies at `node`: the share at the tier (at least `MIN_SHARE`), times
 * `1 + DUE_BOOST × due cards below it`. A reply with no learned move below it gets 0, unless no reply has one.
 */
export function replyWeights(tree: CourseTree, node: CourseNode, tier: number, known: (key: string) => boolean, due: (key: string) => boolean): { node: CourseNode; weight: number; counts: DrillCounts }[] {
  const kids = childrenAt(tree, node, tier).filter((c) => c.who === 'opponent');
  const rows = kids.map((c) => ({ node: c, counts: drillCounts(tree, c, tier, known, due), share: Math.max(MIN_SHARE, shareAt(c, tier) ?? 0) }));
  const anyKnown = rows.some((r) => r.counts.known > 0);
  return rows.map((r) => ({ node: r.node, counts: r.counts, weight: anyKnown && !r.counts.known ? 0 : r.share * (1 + DUE_BOOST * r.counts.due) }));
}

/** Picks by weight with `rand` in [0, 1). */
function pick<T extends { weight: number }>(rows: T[], rand: number): T | undefined {
  const total = rows.reduce((s, r) => s + r.weight, 0);
  if (!(total > 0)) return rows[0];
  let x = rand * total;
  for (const r of rows) {
    x -= r.weight;
    if (x < 0) return r;
  }
  return rows.at(-1);
}

/**
 * One drill run: the nodes from the first move to where it stops (the end of the branch, or before the first
 * player move not learned yet). `rand` is called once per choice of reply. Replies on `recent` (the last run's
 * path) are weighted down by `RECENT_FACTOR` when another reply has learned moves below it.
 */
export function drillPath(tree: CourseTree, tier: number, known: (key: string) => boolean, due: (key: string) => boolean, rand: () => number = Math.random, recent?: readonly CourseNode[]): CourseNode[] {
  const last = new Set(recent ?? []);
  const path: CourseNode[] = [];
  let node = tree.nodes[0];
  for (;;) {
    const kids = childrenAt(tree, node, tier);
    if (!kids.length) break;
    let next: CourseNode | undefined;
    const defining = kids.find((k) => k.defining);
    if (defining) next = defining;
    else if (kids[0].who === 'player') {
      next = kids[0];
      if (!known(pathKey(tree, next))) break;
    } else {
      const rows = replyWeights(tree, node, tier, known, due);
      if (rows.some((r) => r.weight > 0 && !last.has(r.node))) for (const r of rows) if (last.has(r.node)) r.weight *= RECENT_FACTOR;
      next = pick(rows, rand())?.node;
    }
    if (!next) break;
    path.push(next);
    node = next;
  }
  // A run ends with a move of the player's to ask (a reply with nothing asked after it teaches nothing).
  while (path.length && (path.at(-1)!.who !== 'player' || path.at(-1)!.defining)) path.pop();
  return path;
}

/** The run as lesson steps: the defining moves and their moves are shown, every learned move of yours is asked. */
export function drillSteps(path: CourseNode[]): LessonStep[] {
  return path.map((node): LessonStep => {
    if (node.who === 'player' && !node.defining) return { node, kind: 'quiz' };
    return node.trap && !node.defining ? { node, kind: 'auto', trap: true } : { node, kind: 'auto' };
  });
}

/** Learned moves of the course that this tier's coach teaches (the drill's deck), with their path keys. */
export function deckKeys(learned: Record<string, { node: number }>, tier: number): string[] {
  return Object.entries(learned)
    .filter(([, m]) => m.node <= tier)
    .map(([k]) => k);
}

/**
 * The coach's reply in a game played from a course (6.5, the user's call: a random pick among the replies with a
 * learned move of yours below them). The course's own defining move first; with nothing learned below any reply,
 * by share. Undefined when the course has no reply here: the game goes on with Maia.
 */
export function gameReply(tree: CourseTree, node: CourseNode, tier: number, known: (key: string) => boolean, rand: () => number = Math.random): CourseNode | undefined {
  const kids = childrenAt(tree, node, tier).filter((c) => c.who === 'opponent');
  if (!kids.length) return undefined;
  const defining = kids.find((c) => c.defining);
  if (defining) return defining;
  const learned = kids.filter((c) => drillCounts(tree, c, tier, known, () => false).known > 0);
  if (learned.length) return learned[Math.min(learned.length - 1, Math.floor(rand() * learned.length))];
  return pick(kids.map((c) => ({ node: c, weight: Math.max(MIN_SHARE, shareAt(c, tier) ?? 0) })), rand())?.node;
}
