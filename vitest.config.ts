/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const alias = {
  '@savig/engine/color': r('./packages/engine/src/color.ts'),
  '@savig/engine/gradientAnim': r('./packages/engine/src/gradientAnim.ts'),
  '@savig/engine/geom/boolean-curves': r('./packages/engine/src/geom/boolean-curves.ts'),
  '@savig/engine': r('./packages/engine/src/index.ts'),
  '@savig/core/node': r('./packages/core/src/node.ts'),
  '@savig/core/schema': r('./packages/core/src/schema.ts'),
  '@savig/core': r('./packages/core/src/index.ts'),
  '@savig/interaction': r('./packages/interaction/src/index.ts'),
  '@savig/editor-state': r('./packages/editor-state/src/index.ts'),
  '@savig/ui-core': r('./packages/ui-core/src/index.ts'),
  '@savig/services/export/renderDocument': r('./packages/services/src/export/renderDocument.ts'),
  '@savig/services/export/cssSvg': r('./packages/services/src/export/cssSvg.ts'),
  '@savig/services/export/pathLength': r('./packages/services/src/export/pathLength.ts'),
  '@savig/services/export/animatedSvg': r('./packages/services/src/export/animatedSvg.ts'),
  '@savig/services': r('./packages/services/src/index.ts'),
  '@savig/runtime/runtimeSource.generated': r('./packages/runtime/src/runtimeSource.generated.ts'),
  '@savig/runtime/frame': r('./packages/runtime/src/frame.ts'),
  '@savig/runtime': r('./packages/runtime/src/index.ts'),
  '@savig/mcp': r('./packages/mcp/src/server.ts'),
};

export default defineConfig({
  plugins: [react()],
  resolve: { alias },
  test: {
    globals: true,
    environment: 'node',
    exclude: ['e2e/**', '**/node_modules/**'],
    // Default env is 'node'; packages/interaction is deliberately node-only (pure
    // geometry math, no DOM) — add a jsdom glob here if a future interaction test
    // needs the DOM.
    environmentMatchGlobs: [
      ['apps/react/src/**', 'jsdom'],
      ['packages/services/src/**', 'jsdom'],
      ['packages/runtime/src/**', 'jsdom'],
      ['packages/engine/src/geom/svg/**', 'jsdom'], // SVG flatten/operand tests use DOMParser
    ],
    setupFiles: ['./vitest.setup.ts'],
    alias,
  },
});
