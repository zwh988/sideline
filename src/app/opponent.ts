// The coach's move choice: Maia plays like a human at the level's rating.
// If Maia can't load, weakened Stockfish takes over (feasibility tests 1–2).
import { loadMaia, movePolicies, sampleMove, type Maia3 } from '../engine/maia';
import { Stockfish } from '../engine/stockfish';
import type { Game } from './game';

export interface Opponent {
  readonly kind: 'maia' | 'stockfish';
  /** Rating to play at; can change between games without reloading. */
  elo: number;
  chooseMove(game: Game): Promise<string>;
  /** The moves players at `elo` most often choose at `fen`, most likely first (empty without Maia). */
  likelyMoves(fen: string, priorMoves?: string[], baseFen?: string): Promise<{ uci: string; p: number }[]>;
  /** The probability of its most likely move at `fen`, if its last `chooseMove` was there (Maia only). */
  topProbability(fen: string): number | undefined;
  /** How likely players at `elo` are to play `uci` at `fen` (undefined without Maia). */
  moveProbability(fen: string, uci: string, priorMoves?: string[], baseFen?: string): Promise<number | undefined>;
}

/** Moves below this probability are dropped, so Maia never plays truly random moves. */
const MIN_PROBABILITY = 0.02;

class MaiaOpponent implements Opponent {
  readonly kind = 'maia';
  private last?: { fen: string; top: number };
  constructor(
    private maia: Maia3,
    public elo: number,
  ) {}

  async chooseMove(game: Game): Promise<string> {
    // History lets Maia see the last few moves, as a human would.
    const [policy] = await movePolicies(
      this.maia,
      game.fen,
      [this.elo],
      game.moves.map((m) => m.uci),
      game.startFen,
    );
    this.last = { fen: game.fen, top: Math.max(0, ...policy.values()) };
    const likely = new Map([...policy].filter(([, p]) => p >= MIN_PROBABILITY));
    return sampleMove(likely.size ? likely : policy);
  }

  async likelyMoves(fen: string, priorMoves: string[] = [], baseFen?: string): Promise<{ uci: string; p: number }[]> {
    // The moves so far (from `baseFen`) give Maia the history a human would have.
    const [policy] = await movePolicies(this.maia, fen, [this.elo], priorMoves, baseFen);
    return [...policy].map(([uci, p]) => ({ uci, p })).sort((a, b) => b.p - a.p).slice(0, 3);
  }

  topProbability(fen: string): number | undefined {
    return this.last?.fen === fen ? this.last.top : undefined;
  }

  async moveProbability(fen: string, uci: string, priorMoves: string[] = [], baseFen?: string): Promise<number | undefined> {
    const [policy] = await movePolicies(this.maia, fen, [this.elo], priorMoves, baseFen);
    return policy.get(uci) ?? 0;
  }
}

class StockfishOpponent implements Opponent {
  readonly kind = 'stockfish';
  constructor(
    private sf: Stockfish,
    public elo: number, // not used: Stockfish's own Elo limit can't go this low
  ) {}

  async chooseMove(game: Game): Promise<string> {
    const a = await this.sf.analyse(game.fen, { depth: 8 });
    return a.bestMove;
  }

  async likelyMoves(): Promise<{ uci: string; p: number }[]> {
    return [];
  }

  topProbability(): number | undefined {
    return undefined;
  }

  async moveProbability(): Promise<number | undefined> {
    return undefined;
  }
}

export async function createOpponent(
  elo: number,
  onProgress?: (loaded: number, total: number) => void,
): Promise<Opponent> {
  try {
    return new MaiaOpponent(await loadMaia(onProgress), elo);
  } catch (err) {
    console.warn('Maia failed to load; using weakened Stockfish', err);
    const sf = await Stockfish.create();
    sf.setOption('Skill Level', 0);
    return new StockfishOpponent(sf, elo);
  }
}
