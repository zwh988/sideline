// Tinted piece sets per coach (task 1.14b): each theme pack whose theme.json has
// "pieces": { "source": "../pieces/<set>", "tint": { "white": { "fill", "line" }, "black": { "fill", "line" } } }
// gets a copy of the source set in its own "folder", with the set's white fill and outline and its black fill
// replaced by the coach's colours. The source sets are one-colour line art (mpchess: white #fff with a #000
// outline, black solid #000). Run after changing a tint or the source: node scripts/tint-pieces.mjs
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const THEMES = 'public/themes';
const ROLES = ['K', 'Q', 'R', 'B', 'N', 'P'];
const LINE = 0.6; // light line width, times the source's stroke width
const RIM = 1.8; // rim stroke width (drawn under the line, so 0.6 of it shows outside the line)

/** Every <path> drawn twice: first all rims (wide, fill colour, round joins), then the shapes with a thin line. */
function rimmed(svg, fill, line) {
  const paths = svg.match(/<path [^>]*\/>/g) ?? [];
  const width = (p) => parseFloat(/stroke-width:([0-9.]+)/.exec(p)?.[1] ?? '0.386');
  const stroke = (p, colour, k) =>
    p.replace(/stroke:(?:none|#[0-9a-f]+)\b/i, `stroke:${colour}`).replace(/stroke-width:[0-9.]+/, `stroke-width:${+(width(p) * k).toFixed(5)}`);
  const rims = paths.map((p) => stroke(p, fill, RIM).replace(/stroke-linejoin:miter/, 'stroke-linejoin:round'));
  paths.forEach((p, i) => (svg = svg.replace(p, (i === 0 ? rims.join('') : '') + stroke(p, line, LINE))));
  return svg;
}

for (const id of readdirSync(THEMES)) {
  let theme;
  try {
    theme = JSON.parse(readFileSync(join(THEMES, id, 'theme.json'), 'utf8'));
  } catch {
    continue; // not a pack (the shared piece sets live here too)
  }
  const { source, tint, folder } = theme.pieces ?? {};
  if (!source || !tint) continue;
  const from = resolve(THEMES, id, source);
  const to = resolve(THEMES, id, folder);
  mkdirSync(to, { recursive: true });
  for (const side of ['w', 'b']) {
    const c = side === 'w' ? tint.white : tint.black;
    for (const r of ROLES) {
      let svg = readFileSync(join(from, `${side}${r}.svg`), 'utf8');
      if (side === 'w') {
        svg = svg.replace(/fill:#fff(?:fff)?\b/gi, `fill:${c.fill}`).replace(/stroke:#000(?:000)?\b/gi, `stroke:${c.line}`);
      } else {
        // Black: solid shapes (#000000…#000004 in mpchess). With a line colour, each shape gets a thin line in
        // that colour with a rim in the fill colour outside it (the user picked this, "A2", Nov 29): the light
        // line separates the piece from dark squares, the dark rim keeps its edge on light squares.
        svg = svg.replace(/fill:#0000[0-9a-f]{2}\b|fill:#000\b/gi, `fill:${c.fill}`);
        if (c.line) svg = rimmed(svg, c.fill, c.line);
      }
      writeFileSync(join(to, `${side}${r}.svg`), svg);
    }
  }
  console.log(`${id}: ${folder} from ${source}`);
}
