import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { configDefaults } from 'vitest/config';
import { renderSw, type BuiltFile } from './src/pwa/build';

/** Writes dist/sw.js from scripts/sw-template.js, listing the files the build produced (see src/pwa/build.ts). */
function serviceWorker(): Plugin {
  let outDir = '';
  return {
    name: 'sideline-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const files: BuiltFile[] = [];
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const full = join(dir, name);
          if (statSync(full).isDirectory()) walk(full);
          else files.push({ path: relative(outDir, full).split('\\').join('/'), size: statSync(full).size, hash: createHash('sha1').update(readFileSync(full)).digest('hex').slice(0, 12) });
        }
      };
      walk(outDir);
      const template = readFileSync(resolve(import.meta.dirname, 'scripts/sw-template.js'), 'utf8');
      writeFileSync(join(outDir, 'sw.js'), renderSw(template, files));
    },
  };
}

/**
 * Chessground draws every arrow straight. A knight's move reads better as an L (long leg first, then the
 * short one), so its arrow renderer is patched where the module is loaded. Fails the build if chessground's
 * code no longer matches, so an upgrade can't silently drop the patch.
 */
function knightArrows(): Plugin {
  const from = `return setAttributes(createElement('line'), {`;
  const to = `const kdx = to[0] - from[0], kdy = to[1] - from[1];
        if (Math.abs(Math.round(kdx)) * Math.abs(Math.round(kdy)) === 2 && Math.abs(Math.abs(kdx) - Math.abs(kdy)) > 0.5) {
            const corner = Math.abs(kdx) > Math.abs(kdy) ? [to[0], from[1]] : [from[0], to[1]];
            const ka = Math.atan2(to[1] - corner[1], to[0] - corner[0]);
            const ex = to[0] - Math.cos(ka) * m, ey = to[1] - Math.sin(ka) * m;
            return setAttributes(createElement('path'), {
                stroke: isHilite ? hilite.color : brush.color,
                'stroke-width': lineWidth(brush, current) * (isHilite ? 1.14 : 1),
                'stroke-linecap': 'round',
                'stroke-linejoin': 'round',
                fill: 'none',
                'marker-end': \`url(#arrowhead-\${isHilite ? hilite.key : brush.key})\`,
                opacity: s.modifiers?.hilite && !pendingErase ? 1 : opacity(brush, current, pendingErase),
                d: \`M\${from[0]},\${from[1]} L\${corner[0]},\${corner[1]} L\${ex},\${ey}\`,
            });
        }
        ${from}`;
  return {
    name: 'sideline-knight-arrows',
    enforce: 'pre',
    transform(code, id) {
      if (!/chessground[\\/]dist[\\/]svg\.js$/.test(id.split('?')[0])) return;
      if (!code.includes(from)) throw new Error('knight arrows: chessground svg.js changed, update the patch in vite.config.ts');
      return code.replace(from, to);
    },
  };
}

export default defineConfig({
  plugins: [knightArrows(), serviceWorker()],
  // Relative asset paths, so the build works on GitHub Pages under /<repo-name>/.
  base: './',
  resolve: {
    alias: [
      // maia3-js imports the default ONNX Runtime build, which loads the WebGPU
      // variant. Use the plain WebAssembly build: smaller, works everywhere, and
      // a 5M-parameter model is fast enough on the CPU.
      { find: /^onnxruntime-web$/, replacement: 'onnxruntime-web/wasm' },
    ],
  },
  optimizeDeps: {
    // chessground is left unbundled in dev so the knight-arrow patch (a transform) applies to it.
    exclude: ['onnxruntime-web', '@lichess-org/chessground'],
  },
  // Other sessions' worktrees live in .claude/worktrees: their tests are not this checkout's.
  test: { exclude: [...configDefaults.exclude, '.claude/**'] },
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'), // the app
        tests: resolve(import.meta.dirname, 'tests.html'), // feasibility tests
      },
    },
  },
});
