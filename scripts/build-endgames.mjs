// Builds public/endgames/practice.json from Lichess Practice's endgame lessons (task 8.3, agreed Dec 2:
// positions are never invented). For each study, from Lichess's study PGN API: every chapter's start FEN, the
// side the lesson is played from, the line shown and its square and arrow marks. Each start with 7 pieces or
// fewer gets the Lichess tablebase's verdict, which sets the goal for the player's side (win or hold the draw).
// Lichess Practice's own goal tags and lesson text sit on its HTML pages, which refuse scripts, so they are not
// used (rule 1 keeps the coach to engine and board facts anyway). Downloads are cached in data/practice-cache/
// (git-ignored), so a rebuild works offline; delete the cache to fetch again.
//
//   npm run endgames
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { Chess } from 'chess.js';

const CACHE = 'data/practice-cache';
const OUT = 'public/endgames/practice.json';
const UA = 'sideline-build (static chess trainer; one-off download)';

/** Lichess Practice's endgame studies, in its order (lichess.org/practice). */
const STUDIES = [
  { id: 'BJy6fEDf', section: 'checkmates', slug: 'practicestnampiececheckmatesi', topic: 'mates' },
  { id: 'Rg2cMBZ6', section: 'checkmates', slug: 'practicestnampiececheckmatesii', topic: 'mates' },
  { id: 'ByhlXnmM', section: 'checkmates', slug: 'practicestnamknightandbishopmate', topic: 'mates' },
  { id: 'xebrDvFe', section: 'pawn-endgames', slug: 'practicestnamkeysquares', topic: 'pawns' },
  { id: 'A4ujYOer', section: 'pawn-endgames', slug: 'practicestnamopposition', topic: 'pawns' },
  { id: 'pt20yRkT', section: 'pawn-endgames', slug: 'practicestnam7thrankrookpawn', topic: 'pawns' },
  { id: 'MkDViieT', section: 'rook-endgames', slug: 'practicestnam7thrankrookpawn', topic: 'rooks' },
  { id: 'pqUSUw8Y', section: 'rook-endgames', slug: 'practicestnambasicrookendgames', topic: 'rooks' },
  { id: 'heQDnvq7', section: 'rook-endgames', slug: 'practicestnamintermediaterookendings', topic: 'rooks' },
  { id: 'wS23j5Tm', section: 'rook-endgames', slug: 'practicestnampracticalrookendings', topic: 'rooks' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A URL's text, from the cache or fetched once (politely: one request every 1.5 s, waiting when told to slow down). */
async function cached(name, url) {
  const file = `${CACHE}/${name}`;
  if (existsSync(file)) return readFile(file, 'utf8');
  let res;
  for (let wait = 60_000; ; wait *= 2) {
    await sleep(1500);
    res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (res.status !== 429 || wait > 480_000) break;
    console.log(`\n429 from ${new URL(url).host}: waiting ${wait / 1000} s`);
    await sleep(wait); // asked to slow down: wait, then try again
  }
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const text = await res.text();
  await writeFile(file, text);
  return text;
}

/** The PGN export split into chapters: tags and the movetext. */
function splitPgn(pgn) {
  const games = [];
  for (const block of pgn.split(/\n\n(?=\[Event )/)) {
    const tags = {};
    for (const m of block.matchAll(/^\[(\w+) "(.*)"\]$/gm)) tags[m[1]] = m[2];
    const body = block.replace(/^\[.*\]$/gm, '').trim();
    if (tags.Event) games.push({ tags, body });
  }
  return games;
}

/** Square marks (%csl) and arrows (%cal) from the comments, e.g. Gb4 → { colour: 'G', square: 'b4' }. */
function shapes(body) {
  const squares = [];
  const arrows = [];
  for (const m of body.matchAll(/\[%csl ([^\]]*)\]/g)) for (const s of m[1].split(',')) if (s.length === 3) squares.push({ colour: s[0], square: s.slice(1) });
  for (const m of body.matchAll(/\[%cal ([^\]]*)\]/g)) for (const s of m[1].split(',')) if (s.length === 5) arrows.push({ colour: s[0], from: s.slice(1, 3), to: s.slice(3) });
  return { squares, arrows };
}

/** The main line of the movetext as SAN moves, checked by chess.js from the start FEN. */
function mainLine(body, fen) {
  // Drop comments and variations, keep move tokens.
  let text = body.replace(/\{[^}]*\}/g, ' ');
  let prev;
  do {
    prev = text;
    text = text.replace(/\([^()]*\)/g, ' ');
  } while (text !== prev);
  const tokens = text.split(/\s+/).filter((t) => t && !/^\d+\.+$/.test(t) && !/^(\*|1-0|0-1|1\/2-1\/2)$/.test(t)).map((t) => t.replace(/^\d+\.+/, '')).filter(Boolean);
  const chess = new Chess(fen);
  const moves = [];
  for (const t of tokens) {
    const m = chess.move(t, { strict: false });
    moves.push(m.san);
  }
  return moves;
}

const pieces = (fen) => fen.split(' ')[0].replace(/[^a-zA-Z]/g, '').length;

/**
 * The player's goal from the tablebase verdict, which is from the side to move: 'win' or 'draw' for the player's
 * side ('lose' would be a lesson in the wrong side's shoes); undefined with more than 7 pieces (decided later).
 */
function goalFor(tb, fen, side) {
  if (!tb) return undefined;
  const toMove = fen.split(' ')[1] === 'w' ? 'white' : 'black';
  const flip = { win: 'loss', loss: 'win', draw: 'draw', 'cursed-win': 'blessed-loss', 'blessed-loss': 'cursed-win', 'maybe-win': 'maybe-loss', 'maybe-loss': 'maybe-win' };
  const mine = toMove === side ? tb.category : flip[tb.category] ?? tb.category;
  return mine === 'win' ? 'win' : mine === 'loss' ? 'lose' : 'draw';
}

async function tablebase(fen, key) {
  if (pieces(fen) > 7) return undefined;
  const json = JSON.parse(await cached(`tb-${key}.json`, `https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(fen)}`));
  return { category: json.category, dtm: json.dtm ?? null, dtz: json.dtz ?? null, best: json.moves?.[0]?.san ?? null };
}

/** Plies of a held draw shown (the player's side and the attacker's best tries). */
const DRAW_PLIES = 16;

/**
 * "Watch it done" (Dec 16, the user's call: the answer from the engine, never written by hand): best play from
 * the start, from the Lichess tablebase. A win follows its mainline (DTZ-optimal, to mate; a pawn ending stops at
 * the player's promotion). A held draw has no mainline: each ply takes the tablebase's first move (best for the
 * side to move) for DRAW_PLIES. UCI moves, checked with chess.js.
 */
/** A pawnless win of up to 5 pieces by distance to mate (the tablebase's DTM): the winner takes the
 * fastest mate, the defender the longest resistance. */
async function mateLine(fen, me, key) {
  const chess = new Chess(fen);
  const out = [];
  for (let i = 0; i < 80 && !chess.isGameOver(); i++) {
    const json = JSON.parse(await cached(`tbdtm-${key}-${i}.json`, `https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(chess.fen())}`));
    const moves = (json.moves ?? []).filter((m) => m.checkmate || typeof m.dtm === 'number');
    if (!moves.length) throw new Error(`${key}: no DTM at ply ${i}`);
    // m.dtm is from the side to move after the move: negative means that side gets mated.
    const pick = chess.turn() === me
      ? moves.find((m) => m.checkmate) ?? moves.filter((m) => m.dtm < 0).sort((x, y) => y.dtm - x.dtm)[0]
      : moves.sort((x, y) => y.dtm - x.dtm)[0];
    if (!pick) throw new Error(`${key}: no winning move at ply ${i}`);
    chess.move({ from: pick.uci.slice(0, 2), to: pick.uci.slice(2, 4), promotion: pick.uci[4] });
    out.push(pick.uci);
  }
  if (!chess.isCheckmate()) throw new Error(`${key}: mate line does not end in mate`);
  return out;
}

async function demoLine(fen, goal, side, key) {
  if (pieces(fen) > 7 || !goal) return undefined;
  const chess = new Chess(fen);
  const out = [];
  const play = (uci) => {
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    out.push(uci);
  };
  const me = side === 'white' ? 'w' : 'b';
  if (goal === 'win') {
    const json = JSON.parse(await cached(`tbline-${key}.json`, `https://tablebase.lichess.ovh/standard/mainline?fen=${encodeURIComponent(fen)}`));
    const hasPawns = /p/i.test(fen.split(' ')[0]);
    for (const m of json.mainline ?? []) {
      const mover = chess.turn();
      const move = chess.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] });
      out.push(m.uci);
      // The tablebase's mainline counts moves to a capture or pawn move (DTZ), so in a pawnless mate
      // it may give a piece away to "reset" the count: no way to teach the mate. Walk by moves to mate instead.
      if (!hasPawns && move.captured && move.color !== me && pieces(fen) <= 5) return mateLine(fen, me, key);
      if (hasPawns && mover === me && m.uci.length === 5) break; // promoted: the ending is won from here
    }
  } else {
    for (let i = 0; i < DRAW_PLIES && !chess.isGameOver(); i++) {
      const at = chess.fen();
      const json = JSON.parse(await cached(`tbply-${key}-${i}.json`, `https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(at)}`));
      const best = json.moves?.[0]?.uci;
      if (!best) break;
      play(best);
    }
  }
  return out.length ? out : undefined;
}

async function main() {
  await mkdir(CACHE, { recursive: true });
  await mkdir('public/endgames', { recursive: true });
  const studies = [];
  for (const s of STUDIES) {
    const pgn = await cached(`${s.id}.pgn`, `https://lichess.org/api/study/${s.id}.pgn?comments=true&variations=true&clocks=false&orientation=true`);
    const chapters = [];
    let studyName = '';
    for (const { tags, body } of splitPgn(pgn)) {
      studyName = (tags.StudyName ?? '').replace(/^Lichess Practice: /, '');
      const chapterId = (tags.ChapterURL ?? '').split('/').pop();
      const fen = tags.FEN;
      if (!chapterId) throw new Error(`${s.id}: chapter without id`);
      if (!fen) continue; // a whole game from the start (B+N "Epic Failure"): not an endgame position
      new Chess(fen); // throws on an illegal FEN
      const side = tags.Orientation === 'black' ? 'black' : 'white';
      const tb = await tablebase(fen, `${s.id}-${chapterId}`);
      const goal = goalFor(tb, fen, side);
      const demo = await demoLine(fen, goal, side, `${s.id}-${chapterId}`);
      chapters.push({
        id: chapterId,
        name: tags.ChapterName,
        fen,
        side,
        goal,
        line: mainLine(body, fen),
        shapes: shapes(body),
        tb,
        ...(demo ? { demo } : {}),
      });
      process.stdout.write('.');
    }
    studies.push({ id: s.id, topic: s.topic, name: studyName, url: `https://lichess.org/practice/${s.section}/${s.slug}/${s.id}`, chapters });
    console.log(` ${studyName}: ${chapters.length}`);
  }
  const out = { source: 'Lichess Practice (lichess.org/practice), endgame sections', builtAt: new Date().toISOString().slice(0, 10), studies };
  await writeFile(OUT, JSON.stringify(out, null, 1) + '\n');
  console.log(`Wrote ${OUT}: ${studies.reduce((n, s) => n + s.chapters.length, 0)} positions`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
