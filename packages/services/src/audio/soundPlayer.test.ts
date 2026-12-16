import { describe, expect, it, vi } from 'vitest';
import { createSoundPlayer } from './soundPlayer';
import type { AudioContextLike, AudioBufferSourceLike } from './audioEngine';

function fakeCtx() {
  const sources: (AudioBufferSourceLike & { asset?: string })[] = [];
  const ctx: AudioContextLike = {
    currentTime: 0,
    destination: {},
    decodeAudioData: vi.fn().mockResolvedValue({ duration: 1 }),
    createGain: () => ({ gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() }, connect: vi.fn() }),
    createBufferSource: () => {
      const s = { buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
      sources.push(s);
      return s;
    },
  };
  return { ctx, sources };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('createSoundPlayer (roadmap 19)', () => {
  it('decodes once per sound, plays at the volume, and stops one sound or all', async () => {
    const { ctx, sources } = fakeCtx();
    const p = createSoundPlayer(() => ctx, (id) => (id === 'none' ? undefined : new Uint8Array([1])));
    p.play('a', 0.5);
    p.play('a', 1);
    p.play('b', 1);
    p.play('none', 1);
    await flush();
    expect(ctx.decodeAudioData).toHaveBeenCalledTimes(2);
    expect(sources).toHaveLength(3);
    p.stop('a');
    expect(sources[0].stop).toHaveBeenCalled();
    expect(sources[2].stop).not.toHaveBeenCalled();
    p.stop();
    expect(sources[2].stop).toHaveBeenCalled();
  });

  it('a stop while a sound decodes keeps it silent; no Web Audio is silent', async () => {
    const { ctx, sources } = fakeCtx();
    const p = createSoundPlayer(() => ctx, () => new Uint8Array([1]));
    p.play('a', 1);
    p.stop();
    await flush();
    expect(sources).toHaveLength(0);
    const silent = createSoundPlayer(() => { throw new Error('no audio'); }, () => new Uint8Array([1]));
    expect(() => silent.play('a', 1)).not.toThrow();
  });
});
