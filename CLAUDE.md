# Sideline

A chess app where you play an AI coach who thinks aloud, hints at the right moments and gives feedback on your ideas. Target players: beginner to ~1600. Runs fully in the browser as a static site (no server).

- Product spec: [Sideline — Product Spec.md](./Sideline%20—%20Product%20Spec.md). This is the "what" and "why".
- The idea behind the product (read before designing any feature): the spec's "The idea behind the product". Every feature is a step in its improvement loop.
- Where things stand: [docs/STATE.md](docs/STATE.md). Read this first in every session.
- What to build next: [docs/PLAN.md](docs/PLAN.md). Work on one task from it per session.
- The six coaches (looks, personalities, voice rules): [docs/COACHES.md](docs/COACHES.md).

## Commands

```
npm install
npm run dev          # app at http://localhost:5173, tests page at /tests.html
npm run dev:phone    # also serves on your Wi-Fi, for phone testing
npm test             # Vitest unit tests (src/**/*.test.ts)
npm run build        # tsc + vite build into dist/
npx tsc              # type-check only
```

`predev`/`prebuild` copy Stockfish and the Maia model from `node_modules` into `public/engine/` and `public/models/` (git-ignored). If the engine 404s, run `node scripts/copy-engine.mjs`.

## Code map

| Path | What |
|---|---|
| `src/main.ts`, `src/app/ui.ts` | Game screen: board (chessground), coach bubble, status line, hints, takebacks, promotion |
| `src/app/game.ts` | Game state over chess.js (moves, results, takeback, start from FEN) |
| `src/app/levels.ts` | The 6 levels: Maia rating, max taught line, min gain, mistake threshold, patterns flagged |
| `src/app/modes.ts` | Lesson / Sparring: switches the coach and game screen read (prompts, small talk, takebacks, reveals plans, sidelines) |
| `src/app/branches.ts` | A sideline: a line played out from a position, one level deep (state only; the screen is in `ui.ts`) |
| `src/app/sync.ts` | Sync through a secret GitHub gist (the player's own token): read, merge with the stores' rules, write back; the Settings part is in `ui.ts` |
| `src/app/store.ts`, `src/app/pgn.ts` | Saved games on the device (localStorage, backup file) and a game as PGN with comments and sidelines as variations |
| `src/app/review.ts` | Review of a saved game: moment order, the question before a moment (the screen is in `ui.ts`) |
| `src/app/pgnimport.ts`, `src/app/sources.ts`, `src/app/import-dialog.ts` | Game import: PGN text to games and saved records, Chess.com / Lichess fetch (player-started), the import dialog (pick games and side, progress, cancel) |
| `src/app/puzzlepool.ts`, `src/app/puzzlepool-build.ts` | Puzzle pool: band files in `public/puzzles/pool/`, a coach's set (`coachSet`); `npm run puzzle-pool` rebuilds it from the Lichess database in `data/` |
| `src/app/puzzle.ts`, `src/app/puzzlechoice.ts`, `src/app/puzzlestore.ts` | A puzzle being solved (checking moves, hints, solved words), the next puzzle's choice, results on the device; the Puzzles tab and puzzle mode are in `ui.ts` |
| `src/app/openingcatalog.ts`, `src/app/openingstore.ts` | Openings tab layout (courses by side, then what you face) and course file loading; learned opening moves on the device (in the backup). The tab, course page and lesson mode (`OPENING`) are in `ui.ts` |
| `src/friend/` | Friend play (9.2, no screens yet): `friendgame.ts` (`FriendGame` the UI drives), `protocol.ts` (seat states, `merge`, clocks), `transport.ts` (Nostr relays, `DEFAULT_RELAYS`; memory relay for tests), `room.ts` (codes, encryption), `identity.ts`, `friendstore.ts`; `npm run friend-smoke` checks the real relays |
| `src/app/practice.ts` | The practice scheduler: cards, due dates, results (1, 3, 7, 14, 30 days; a miss resets), on the device and in the backup. Opening drill uses it; puzzles (3.3) will |
| `src/app/clock.ts`, `clock-view.ts`, `thinktime.ts` | Chess clock (presets, format), its two faces by the board, and the coach's think time in a timed Sparring game (book, Maia's confidence, surprise) |
| `src/app/sparring.ts` | The Sparring record: every finished Sparring game's result on the device, in the backup and sync |
| `src/app/boardsetup.ts`, `board-editor.ts` | Board editor: a set-up board as a FEN and its checks; the screen (tray, tap to place, side to move, castling), opened from the New game sheet and Import |
| `src/app/friend-screen.ts` | The Friends screen (name, new live/daily game, join, your games); the friend game on the board is in `ui.ts` |
| `src/coach/friendtalk.ts` | The coach's words in a friend game: neutral remarks during it (only what both see), the summary after |
| `src/app/opponent.ts` | Coach's move choice: Maia (human-like), weakened Stockfish fallback |
| `src/app/sound.ts` | Sounds made with Web Audio: board (move, capture, check) and moments by cue, timbre per coach; off by default (Settings) |
| `src/app/theme.ts`, `public/themes/<id>/` | Theme packs: `theme.json` + piece images, no code changes to reskin |
| `src/engine/stockfish.ts` | UCI wrapper for Stockfish WASM (single-threaded lite build) |
| `src/engine/maia.ts` | Maia3 via maia3-js + ONNX Runtime Web (wasm build) |
| `src/engine/llm.ts` | WebLLM wrapper (only used by the tests page so far) |
| `src/coach/facts.ts` | Board facts per move: material, captures, forks, discovered attacks, check/mate |
| `src/coach/linecheck.ts` | Checks a move or line against Stockfish scores: refuted, holds up, better reply |
| `src/coach/explain.ts`, `src/coach/sideline.ts` | Concept sentences ("That's a fork: …") from board facts, and the coach's words for a move in a sideline |
| `src/coach/motifs.ts` | Board geometry for concepts: pins, skewers, discovered attacks, trapped pieces |
| `src/coach/concepts.ts` | Concepts (Lichess theme names) detected in a line; `npm run concepts` scores them against sampled Lichess puzzles |
| `src/coach/lines.ts` | Cuts engine lines to the taught part, names the motif |
| `src/coach/analyst.ts` | Second Stockfish: position evals, threats (pass the move), forced replies |
| `src/coach/narration.ts` | Facts for the coach's own move: threat answered, captures, idea, move quality vs Stockfish |
| `src/coach/openings.ts`, `openings-data.json` | Known openings and gambits by position (Lichess names; `node scripts/build-openings.mjs <folder>` rebuilds the data) |
| `src/coach/opening-tree.ts`, `opening-ideas.ts`, `opening-courses.ts` | Opening courses (6.1): tree rules per coach tier, idea tags from board code, the 14 course definitions; files in `public/openings/` (`npm run openings`) |
| `src/coach/opening-lesson.ts`, `opening-words.ts` | Learning a course (6.2): lines per coach, the lesson walk, answer checking; the coach's words from tags, shares and stored lines |
| `src/coach/opening-drill.ts` | Drill (6.3): a card per learned move, a run's replies weighted by share and steered toward due cards, "Why this move?" choices checked against the idea tags |
| `src/coach/review.ts` | The coach's moment-finding over a whole game already played (imported games), with progress and cancel; every move's label |
| `src/coach/movelabels.ts` | Move labels (Brilliant … Blunder, Overlooked): rules from engine and board facts, marks and colours |
| `src/app/richtext.ts` | The coach's words split for display: moves as chips, key ideas bold (never changes the text) |
| `src/coach/coach.ts` | Trigger rules (when the coach speaks, by level and mode), hint ladder, comment budget |
| `src/coach/templates.ts` | Sentences built from facts. This is the coach's voice |
| `src/tests/`, `tests.html` | Feasibility test page (Stockfish, Maia, WebLLM benchmarks) |

## Rules that must not break

1. **The engine decides what's true.** Every chess claim comes from Stockfish or board code (`facts.ts`, `lines.ts`). Templates only word facts. An AI model may later rephrase, never add facts. Never let text claim something the facts don't contain.
2. **Honest narration.** The coach plays weaker moves on purpose (Maia). It must never call those moves good.
3. **The coach mostly stays quiet.** Rules in `coach.ts` decide when it speaks; only flag patterns in the player's level (`levels.ts` `motifs`).
4. **Static site only.** No server, no API keys, nothing fetched from a CDN at runtime except the WebLLM model download and, when the player asks, their own public games from the Chess.com/Lichess APIs (game import) their own GitHub gist with a token they paste (sync), and public Nostr relays over WebSocket for games against a friend (encrypted with the room code). Must work on GitHub Pages (no COOP/COEP headers, so single-threaded engines).
5. **Phone-first UI.** Tap to move (no drag needed), board full width under 760px, 16px gutters.

## How to work here

- **One task from `docs/PLAN.md` per session.** Start by reading `docs/STATE.md` and the task. If a task turns out bigger than one session, split it in the plan.
- **Test chess logic with real positions.** Add Vitest tests next to the code (`*.test.ts`), using FENs and hand-checked engine lines. Verify every FEN and line is legal; tests have caught wrong test positions before.
- **Check behaviour in the browser.** `?fen=<FEN>` starts a game from any position (the player plays the side to move), which makes triggers easy to reproduce. In the page console, modules can be imported directly (`await import('/src/coach/coach.ts')`) to script scenarios with the real engine. In dev, `window.sideline` is the app: call its methods (e.g. `await sideline.onPlayerMove('e2', 'e4')`) to play moves, since chessground ignores synthetic clicks.
- **Before finishing a task:** `npm test`, `npx tsc`, `npm run build` all pass; check it in the browser; update `docs/STATE.md` (what changed, how verified, new known issues) and tick the task in `docs/PLAN.md`; commit.
- Keep the user's spec in sync: when a decision changes the spec, note it in `docs/STATE.md` under "Decisions" (the spec update itself is a task in the plan).

## Gotchas

- `vite.config.ts` aliases `onnxruntime-web` to `onnxruntime-web/wasm`; the default build tries to load a WebGPU file and fails.
- Chessground measures the board once and re-measures only on a window resize. If CSS changes the board's size (a sideline widens the side column), clicks land on the wrong square: `ui.ts` has a `ResizeObserver` on the board that calls `redrawAll()`.
- chess.js `history()` and `moves` cover only moves since the start FEN; `Game.startFen` matters for games started from a position (Maia needs it as `baseFen`).
- The analyst's Stockfish handles one search at a time; `Analyst.run` queues jobs. Don't call `Stockfish.analyse` concurrently on one instance.
- Stockfish scores are from the side to move. Convert carefully (`scoreToCp`, negate across a move).
- Licenses: Stockfish and chessground are GPL-3.0, so the app is GPL-compatible open source. Pieces are mpchess (GPL-3.0-or-later, Maxime Chupin), tinted per coach by `scripts/tint-pieces.mjs`; the `default` pack still has rhosgfx (CC0). Maia3 weights' license is unconfirmed (see STATE).
