import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// @blueprintsjs/particles is developed in the blueprintsjs monorepo next to this app. While that
// checkout is there, it is used from source (no build of the package needed); without it, the
// installed package is used. core / dom / editor always come from this app's node_modules (npm),
// so the monorepo's own copies are never bundled twice.
const particles = fileURLToPath(new URL('../../../npm/blueprintsjs/packages/particles/src/', import.meta.url));
const fromSource = existsSync(particles);

// @blueprintsjs/dom and /editor 1.0.0 on npm still import the core by its old name `blueprintsjs`
// (the same code as @blueprintsjs/core 1.0.0). Point that name at @blueprintsjs/core so there is
// one core — one NodeRegistry and GraphState — in the bundle. Drop this once they import @blueprintsjs/core.
const core = [{ find: /^blueprintsjs$/, replacement: '@blueprintsjs/core' }];

export default defineConfig({
  base: './',
  server: { port: 5180, open: true, fs: { allow: ['.', ...(fromSource ? [particles] : [])] } },
  resolve: {
    dedupe: ['@blueprintsjs/core', '@blueprintsjs/dom', '@blueprintsjs/editor'],
    alias: [
      ...core,
      ...(fromSource
        ? [
            { find: /^@blueprintsjs\/particles\/editor$/, replacement: particles + 'editor/index.ts' },
            { find: /^@blueprintsjs\/particles\/locales$/, replacement: particles + 'locales/index.ts' },
            { find: /^@blueprintsjs\/particles$/, replacement: particles + 'index.ts' },
          ]
        : []),
    ],
  },
  build: { target: 'es2020', chunkSizeWarningLimit: 2000 },
});
