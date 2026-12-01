// A course taught as one tree in the Lines chart (task 6.6, STATE decision 61). Pure logic over the
// course file: the course's moves at a node, the rating a course move gets in the chart (from the
// file, no search), the coach's route (Next follows the most common branch with a move of yours not
// learned yet, and goes back to the nearest fork that still has one), and the words for a reply.
// The screen is in ui.ts; the other words come from opening-words.ts.
import type { CourseNode, CourseTree } from './opening-tree';
import { childrenAt, pathKey, shareAt } from './opening-lesson';
import { nodeLabel, shownTags, ideaPhrase, trapWords } from './opening-words';
import { laneOf, type Rating } from '../app/linetree';

/** The node the tree opens at: the end of the course's defining moves (the fork of the chart). */
export function forkNode(tree: CourseTree): CourseNode {
  let n = tree.nodes[0];
  for (;;) {
    const d = n.children.map((c) => tree.nodes[c]).find((c) => c.defining);
    if (!d) return n;
    n = d;
  }
}

/** The course node reached by `ucis` from the course's start (undefined when a move leaves the course). */
export function nodeByUcis(tree: CourseTree, ucis: string[], tier: number): CourseNode | undefined {
  let n: CourseNode | undefined = tree.nodes[0];
  for (const u of ucis) {
    n = childrenAt(tree, n, tier).find((c) => c.uci === u);
    if (!n) return undefined;
  }
  return n;
}

/** The node a path key (`pathKey`) names, at this tier. */
export const nodeByKey = (tree: CourseTree, key: string, tier: number): CourseNode | undefined => nodeByUcis(tree, key ? key.split(' ') : [], tier);

/** The course's move `uci` from `node` at this tier, if it is one. */
export const courseChild = (tree: CourseTree, node: CourseNode, tier: number, uci: string): CourseNode | undefined => childrenAt(tree, node, tier).find((c) => c.uci === uci);

/** Who moves next in the course from `node`: the player (one course move), the opponent (replies), or nobody (the end of a branch). */
export function toMove(tree: CourseTree, node: CourseNode, tier: number): 'player' | 'opponent' | 'end' {
  const kids = childrenAt(tree, node, tier);
  return kids.length ? (kids[0].who === 'player' ? 'player' : 'opponent') : 'end';
}

/** The moves of the path from the start down to `node` (the root left out). */
export function pathTo(tree: CourseTree, node: CourseNode): CourseNode[] {
  const out: CourseNode[] = [];
  for (let n = node; n.parent >= 0; n = tree.nodes[n.parent]) out.unshift(n);
  return out;
}

/** The chart's rating of a course move, from the course file (`loss`, `eval`): no engine search. */
export function courseRating(node: CourseNode): Rating {
  return { lane: laneOf(node.loss), lossCp: node.loss, evalCp: node.eval };
}

/** A player move below `node` (itself included) at this tier that is not learned yet. */
export function hasUnlearned(tree: CourseTree, node: CourseNode, tier: number, learned: (key: string) => boolean): boolean {
  if (node.who === 'player' && !node.defining && !learned(pathKey(tree, node))) return true;
  return childrenAt(tree, node, tier).some((c) => hasUnlearned(tree, c, tier, learned));
}

/** Their replies at `node`, most played at this tier first. */
export function repliesByShare(tree: CourseTree, node: CourseNode, tier: number): CourseNode[] {
  return childrenAt(tree, node, tier)
    .filter((c) => c.who === 'opponent')
    .sort((a, b) => (shareAt(b, tier) ?? 0) - (shareAt(a, tier) ?? 0) || Number(!!a.trap) - Number(!!b.trap));
}

/** The reply the route takes at `node`: the most common one with an unlearned move of yours below it. */
export function routeReply(tree: CourseTree, node: CourseNode, tier: number, learned: (key: string) => boolean): CourseNode | undefined {
  return repliesByShare(tree, node, tier).find((r) => hasUnlearned(tree, r, tier, learned));
}

/**
 * Where the route goes after the end of a branch (or a branch that is all learned): the nearest fork above
 * `node` with a reply still to learn, and that reply. Undefined when the whole course is learned at this tier.
 * A fork further from the start is nearer; the course's start is the last place looked.
 */
export function nearestOpenFork(tree: CourseTree, node: CourseNode, tier: number, learned: (key: string) => boolean): { fork: CourseNode; reply: CourseNode } | undefined {
  for (let n: CourseNode | undefined = node; n; n = n.parent >= 0 ? tree.nodes[n.parent] : undefined) {
    const reply = toMove(tree, n, tier) === 'opponent' ? routeReply(tree, n, tier, learned) : undefined;
    if (reply) return { fork: n, reply };
  }
  // Nothing above: an unlearned branch elsewhere (the course's start is an ancestor of all, so this only
  // happens when no reply is left at all, or the unlearned move follows a defining move directly).
  const first = firstUnlearned(tree, forkNode(tree), tier, learned);
  return first ? { fork: tree.nodes[first.parent], reply: first } : undefined;
}

/** The first move on the route from `from` that is still to learn, walking replies by share (for the opening position). */
function firstUnlearned(tree: CourseTree, from: CourseNode, tier: number, learned: (key: string) => boolean): CourseNode | undefined {
  for (const c of childrenAt(tree, from, tier)) {
    if (!hasUnlearned(tree, c, tier, learned)) continue;
    return c;
  }
  return undefined;
}

/**
 * Where a lesson opens: the node whose next move is the first unlearned move of yours on the route from the
 * fork (the question), or for a line given by its key, the first unlearned move of that line. When nothing is
 * left to learn, the end of the line (or the fork).
 */
export function openingPoint(tree: CourseTree, tier: number, learned: (key: string) => boolean, lineKey?: string, resume = false): CourseNode {
  const fork = forkNode(tree);
  if (lineKey) {
    const end = nodeByKey(tree, lineKey, tier);
    if (end) {
      const path = pathTo(tree, end);
      const first = path.find((n) => n.who === 'player' && !n.defining && !learned(pathKey(tree, n)));
      if (first) return tree.nodes[first.parent];
      // Resuming (Continue learning) from a line already learned: the route's next question instead of its end.
      if (!resume) return end;
    }
  }
  let n = fork;
  for (;;) {
    const who = toMove(tree, n, tier);
    if (who === 'end') return fork;
    if (who === 'player') {
      const mine = childrenAt(tree, n, tier)[0];
      if (!learned(pathKey(tree, mine))) return n;
      n = mine;
      continue;
    }
    const r = routeReply(tree, n, tier, learned);
    if (!r) return fork;
    n = r;
  }
}

/**
 * The end of the line the route takes next (from `openingPoint`, following your move and their reply with
 * something to learn), so the course page can mark the line Learn will open. Undefined when all is learned.
 */
export function routeLeaf(tree: CourseTree, tier: number, learned: (key: string) => boolean): CourseNode | undefined {
  if (!hasUnlearned(tree, forkNode(tree), tier, learned)) return undefined;
  let n = openingPoint(tree, tier, learned);
  for (;;) {
    const who = toMove(tree, n, tier);
    if (who === 'end') return n;
    if (who === 'player') n = childrenAt(tree, n, tier)[0];
    else n = routeReply(tree, n, tier, learned) ?? repliesByShare(tree, n, tier)[0];
  }
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/**
 * Their reply in the tree: what it does and how often it is played at this level (the other replies are in the
 * chart with their shares, so they are not listed). A trap has its own words (`trapWords`).
 */
export function replyWords(tree: CourseTree, node: CourseNode, tier: number): string {
  if (node.trap) return trapWords(tree, node, tier);
  const label = nodeLabel(tree, node);
  const shown = shownTags(node, tier).map(ideaPhrase);
  const idea = shown.length ? `${label} ${shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`}.` : `${label}.`;
  if (node.defining) return idea;
  const s = shareAt(node, tier);
  const share = s ? ` At this level ${pct(s)} of players play it.` : '';
  return `${idea}${share}`;
}

/** "Back to 4.e5 for another reply." when the route jumps to an earlier fork (the reply's own words follow). */
export function backToForkWords(tree: CourseTree, fork: CourseNode): string {
  return fork.parent >= 0 ? `Back to ${nodeLabel(tree, fork)} for another reply.` : 'Back to the start for another reply.';
}
