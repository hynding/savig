import { describe, expect, it } from 'vitest';
import { encodeWav } from '@savig/services';
import { wavDuration } from './videoImport';

describe('wavDuration', () => {
  it('reads seconds from a PCM header', () => {
    const wav = encodeWav([new Float32Array(22050)], 22050);
    expect(wavDuration(wav)).toBeCloseTo(1, 3);
  });
  it('is undefined for a truncated file', () => {
    expect(wavDuration(new Uint8Array(10))).toBeUndefined();
  });
});
