// Endgame lessons (Phase 8): Lichess Practice's endgame positions, built by `npm run endgames` into
// public/endgames/practice.json. Positions are never invented (agreed Dec 2); goals come from the tablebase.

export type EndgameTopic = 'mates' | 'pawns' | 'rooks';
export type EndgameGoal = 'win' | 'draw' | 'lose';

export interface EndgameChapter {
  id: string;
  name: string;
  fen: string;
  /** The side the player plays. */
  side: 'white' | 'black';
  /** From the tablebase verdict for the player's side; absent with more than 7 pieces. */
  goal?: EndgameGoal;
  /** The line Lichess Practice shows (SAN from `fen`), often empty for an exercise. */
  line: string[];
  shapes: { squares: { colour: string; square: string }[]; arrows: { colour: string; from: string; to: string }[] };
  /** Tablebase verdict for the side to move (dtm: moves to mate in plies, signed; null when unknown). */
  tb?: { category: string; dtm: number | null; dtz: number | null; best: string | null };
}

export interface EndgameStudy {
  id: string;
  topic: EndgameTopic;
  name: string;
  url: string;
  chapters: EndgameChapter[];
}

export interface EndgameData {
  source: string;
  builtAt: string;
  studies: EndgameStudy[];
}

let loading: Promise<EndgameData> | undefined;

/** The endgame data, fetched once. */
export function loadEndgames(base = import.meta.env.BASE_URL): Promise<EndgameData> {
  loading ??= fetch(`${base}endgames/practice.json`).then((r) => {
    if (!r.ok) throw new Error(`endgames: ${r.status}`);
    return r.json() as Promise<EndgameData>;
  });
  loading.catch(() => (loading = undefined));
  return loading;
}

/** A study's name without Lichess's prefix and beta mark. */
export function studyTitle(s: EndgameStudy): string {
  return s.name.replace(/^\(BETA\)\s*/, '').replace(/^Lichess Practice:\s*/, '');
}
