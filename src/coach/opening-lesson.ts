// A course's lines for a coach (task 6.2), the steps a drill walks (6.3) and
// how a move is matched to the course's. Pure logic over the course file
// (`CourseTree`, task 6.1); the screen is in ui.ts and the words in
// opening-words.ts. Learn itself is the tree of task 6.6 (opening-route.ts).
//
// A line is one path from the start to the end of a branch at the coach's
// tier; the course page lists them and opens the tree at one.
import { Chess } from 'chess.js';
import type { CourseNode, CourseTree } from './opening-tree';

export interface CourseLine {
  /** The nodes from the first move to the end of the branch (the root is left out). */
  nodes: CourseNode[];
  /** How often the line is reached at the tier's band: the product of the opponent replies' shares. */
  reach: number;
  /** The line has a trap in it (a reply that loses material; the line ends with its punishment). */
  trap: boolean;
  /** The path key of the last node (`pathKey`): names the line. */
  key: string;
}

/** A node's place in the course, robust to rebuilds that renumber nodes: the UCI moves from the start. */
export function pathKey(tree: CourseTree, node: CourseNode): string {
  const ucis: string[] = [];
  for (let n = node; n.parent >= 0; n = tree.nodes[n.parent]) ucis.push(n.uci);
  return ucis.reverse().join(' ');
}

/** The share of an opponent reply at this tier (null when the build did not count it). */
export const shareAt = (node: CourseNode, tier: number): number | null => node.share?.[tier - 1] ?? null;

/** The children of a node that the course teaches at this tier. */
export const childrenAt = (tree: CourseTree, node: CourseNode, tier: number): CourseNode[] =>
  node.children.map((id) => tree.nodes[id]).filter((c) => c.tier <= tier);

/** Every line of the course at this tier, most common first (traps, at the same reach, after plain lines). */
export function courseLines(tree: CourseTree, tier: number): CourseLine[] {
  const out: CourseLine[] = [];
  const walk = (node: CourseNode, path: CourseNode[], reach: number) => {
    const kids = childrenAt(tree, node, tier);
    if (!kids.length) {
      if (path.length) out.push({ nodes: path, reach, trap: path.some((n) => n.trap), key: pathKey(tree, node) });
      return;
    }
    for (const k of kids) walk(k, [...path, k], k.who === 'opponent' && !k.defining ? reach * (shareAt(k, tier) ?? 0) : reach);
  };
  walk(tree.nodes[0], [], 1);
  return out.sort((a, b) => b.reach - a.reach || Number(a.trap) - Number(b.trap) || a.key.localeCompare(b.key));
}

/** The player's moves a line teaches (not the defining ones). */
export const quizNodes = (line: CourseLine): CourseNode[] => line.nodes.filter((n) => n.who === 'player' && !n.defining);

/** All player moves of the course at a tier (the "12 / 25 moves learned" total). */
export const playerNodes = (tree: CourseTree, tier: number): CourseNode[] =>
  tree.nodes.filter((n) => n.tier <= tier && n.who === 'player' && !n.defining);

export type StepKind =
  /** A defining move, a move of theirs, or one of yours already learned: shown, not asked. */
  | 'auto'
  /** Your move, asked. */
  | 'quiz';

export interface LessonStep {
  node: CourseNode;
  kind: StepKind;
  /** Their move where they have more than one reply at this tier: the coach gives the shares first. */
  branch?: CourseNode[];
  /** Their move is a trap: it gets its own beat, and the next step is its punishment. */
  trap?: boolean;
}

/** The status of a line on the course page. */
export type LineStatus = 'learned' | 'next' | 'new';

/** Each line's status: learned when all its moves are; the most common line not learned yet is "next". */
export function lineStatuses(tree: CourseTree, lines: CourseLine[], learned: (key: string) => boolean): LineStatus[] {
  let next = false;
  return lines.map((l) => {
    if (quizNodes(l).every((n) => learned(pathKey(tree, n)))) return 'learned';
    if (!next) {
      next = true;
      return 'next';
    }
    return 'new';
  });
}

/** The move the player made, as SAN in the position before (undefined if illegal). */
export function sanOf(fen: string, uci: string): string | undefined {
  try {
    return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return undefined;
  }
}

/** Is this the course's move? Compared as SAN, so castling written either way matches. */
export const isCourseMove = (fenBefore: string, uci: string, node: CourseNode): boolean => sanOf(fenBefore, uci) === node.san;

/** The first line a lesson should take: the "next" one, else (all learned) the most common. */
export function nextLine(tree: CourseTree, lines: CourseLine[], learned: (key: string) => boolean): CourseLine | undefined {
  const st = lineStatuses(tree, lines, learned);
  const i = st.indexOf('next');
  return lines[i >= 0 ? i : 0];
}
