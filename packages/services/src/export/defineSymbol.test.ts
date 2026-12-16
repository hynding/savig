import { describe, expect, it } from 'vitest';
import type { ImageAsset } from '@savig/engine';
import { defineSymbol } from './defineSymbol';

const img = (extra: Partial<ImageAsset> = {}): ImageAsset => ({
  id: 'img', kind: 'image', name: 'Photo', mimeType: 'image/png', dataUrl: 'data:image/png;base64,iVBORw0KGgo=', width: 4, height: 2, ...extra,
});

describe('defineSymbol bitmap smoothing (roadmap 17)', () => {
  it('smoothing off draws sharp pixels; absent is unchanged (parity)', () => {
    expect(defineSymbol(img())).not.toContain('image-rendering');
    expect(defineSymbol(img({ smoothing: false }))).toContain('preserveAspectRatio="none" image-rendering="pixelated"/>');
  });
});
