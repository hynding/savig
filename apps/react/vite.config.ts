/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const alias = {
  '@savig/engine/color': r('../../packages/engine/src/color.ts'),
  '@savig/engine/gradientAnim': r('../../packages/engine/src/gradientAnim.ts'),
  '@savig/engine/geom/boolean-curves': r('../../packages/engine/src/geom/boolean-curves.ts'),
  '@savig/engine': r('../../packages/engine/src/index.ts'),
  '@savig/core/node': r('../../packages/core/src/node.ts'),
  '@savig/core/schema': r('../../packages/core/src/schema.ts'),
  '@savig/core': r('../../packages/core/src/index.ts'),
  '@savig/interaction': r('../../packages/interaction/src/index.ts'),
  '@savig/editor-state': r('../../packages/editor-state/src/index.ts'),
  '@savig/ui-core': r('../../packages/ui-core/src/index.ts'),
  '@savig/services/export/renderDocument': r('../../packages/services/src/export/renderDocument.ts'),
  '@savig/services/export/cssSvg': r('../../packages/services/src/export/cssSvg.ts'),
  '@savig/services/export/pathLength': r('../../packages/services/src/export/pathLength.ts'),
  '@savig/services/export/animatedSvg': r('../../packages/services/src/export/animatedSvg.ts'),
  '@savig/services': r('../../packages/services/src/index.ts'),
  '@savig/runtime/runtimeSource.generated': r('../../packages/runtime/src/runtimeSource.generated.ts'),
  '@savig/runtime/frame': r('../../packages/runtime/src/frame.ts'),
  '@savig/runtime': r('../../packages/runtime/src/index.ts'),
};

export default defineConfig(({ command, mode }) => ({
  // Project site lives at https://hynding.github.io/savig/ — built assets need
  // the subpath. Only apply for `vite build`; dev/preview stay at '/'. The desktop build
  // (`--mode desktop`, apps/desktop) is served from app://savig/, so it keeps '/'.
  base: command === 'build' && mode !== 'desktop' ? '/savig/' : '/',
  plugins: [react()],
  resolve: { alias },
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] },
}));
