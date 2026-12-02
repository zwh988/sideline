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

/** A URL's text, from the cache or fetched once (politely: one request a second). */
async function cached(name, url) {
  const file = `${CACHE}/${name}`;
  if (existsSync(file)) return readFile(file, 'utf8');
  await sleep(1000);
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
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
      chapters.push({
        id: chapterId,
        name: tags.ChapterName,
        fen,
        side,
        goal: goalFor(tb, fen, side),
        line: mainLine(body, fen),
        shapes: shapes(body),
        tb,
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
