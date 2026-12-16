import { describe, expect, it } from 'vitest';
import { createProject, createSymbolAsset } from '@savig/engine';
import type { SymbolAsset } from '@savig/engine';
import { runTool, type Session, type ToolResult } from './tools';

const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n');
const session = (): Session => ({
  project: {
    ...createProject(),
    assets: [{ id: 'snd', kind: 'audio', name: 'beep.wav', mimeType: 'audio/wav', duration: 1 }, createSymbolAsset({ id: 'S', name: 'Btn', objects: [] })],
  },
});
const sym = (s: Session) => s.project.assets.find((a) => a.id === 'S') as SymbolAsset;

describe('sound tools (roadmap 19)', () => {
  it('add_audio_clip / set_audio_clip take sync, repeat and loop', () => {
    const s = session();
    expect(runTool(s, 'add_audio_clip', { assetId: 'snd', at: 0, inPoint: 0, outPoint: 1, sync: 'event', repeat: 2 }).isError).toBeFalsy();
    const id = s.project.audioClips[0].id;
    expect(s.project.audioClips[0]).toMatchObject({ sync: 'event', repeat: 2 });
    runTool(s, 'set_audio_clip', { clipId: id, sync: 'stream', loop: true, volume: 0.5 });
    expect(s.project.audioClips[0]).toMatchObject({ loop: true, volume: 0.5 });
    expect(s.project.audioClips[0].sync).toBeUndefined();
  });

  it('add_symbol_sound, set_audio_clip on it, remove_symbol_sound', () => {
    const s = session();
    const r = runTool(s, 'add_symbol_sound', { symbolId: 'S', assetId: 'snd', at: 0.5, sync: 'start' });
    expect(textOf(r)).toContain('added to symbol "S"');
    const id = sym(s).audioClips![0].id;
    runTool(s, 'set_audio_clip', { clipId: id, repeat: 3 });
    expect(sym(s).audioClips![0]).toMatchObject({ sync: 'start', repeat: 3, startTime: 0.5, outPoint: 1 });
    runTool(s, 'remove_symbol_sound', { symbolId: 'S', clipId: id });
    expect(sym(s).audioClips).toBeUndefined();
  });

  it('set_button_sound sets, clears and rejects an unknown state', () => {
    const s = session();
    runTool(s, 'set_button_sound', { symbolId: 'S', state: 'over', assetId: 'snd' });
    expect(sym(s).buttonSounds).toEqual({ over: 'snd' });
    expect(runTool(s, 'set_button_sound', { symbolId: 'S', state: 'hit', assetId: 'snd' }).isError).toBe(true);
    runTool(s, 'set_button_sound', { symbolId: 'S', state: 'over' });
    expect(sym(s).buttonSounds).toBeUndefined();
  });

  it('add_behavior accepts playSound', () => {
    const s = session();
    const r = runTool(s, 'add_behavior', { event: 'keydown', key: ' ', actions: [{ kind: 'playSound', args: { assetId: 'snd', volume: '0.5' } }] });
    expect(r.isError).toBeFalsy();
    expect(s.project.interactions!.handlers![0].actions[0].kind).toBe('playSound');
  });
});
