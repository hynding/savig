import { describe, expect, test } from 'vitest';
import { buildOutline, outlineText, outlineCategory } from './outline';
import { ROOT_SCENE_ID } from './scenes';
import type { Project, SceneObject } from './types';

const obj = (id: string, assetId: string, extra: Partial<SceneObject> = {}): SceneObject => ({
  id, name: id, assetId, zOrder: 0, base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, tracks: {}, ...extra,
} as SceneObject);

function project(): Project {
  return {
    meta: { version: 1, name: 'p', width: 100, height: 100, fps: 24, duration: 2, background: '#fff' },
    assets: [
      { id: 'v', kind: 'vector', name: 'V', shapeType: 'ellipse', style: { fill: '#f00', stroke: 'none', strokeWidth: 0 } },
      { id: 't', kind: 'text', name: 'T', content: 'Hello there', fontSize: 12, fill: '#000' },
      { id: 'sym', kind: 'symbol', name: 'Bird', objects: [obj('wing', 'v'), obj('self', 'sym')] },
    ],
    objects: [
      obj('g', '', { isGroup: true, zOrder: 1 }),
      obj('dot', 'v', { parentId: 'g', hidden: true }),
      obj('title', 't', { zOrder: 2 }),
      obj('bird', 'sym', { zOrder: 0, locked: true }),
    ],
    audioClips: [],
  } as unknown as Project;
}

describe('buildOutline (roadmap 17 slice 6)', () => {
  test('scene > objects front-first, groups nest, instances show their symbol (cycle-safe)', () => {
    const o = buildOutline(project());
    expect(o.truncated).toBe(false);
    const scene = o.scenes[0];
    expect(scene).toMatchObject({ kind: 'scene', sceneId: ROOT_SCENE_ID, name: 'Scene 1' });
    expect(scene.children.map((n) => [n.name, n.kind, n.detail])).toEqual([
      ['title', 'text', '"Hello there"'],
      ['g', 'group', ''],
      ['bird', 'symbol', 'Bird'],
    ]);
    expect(scene.children[1].children[0]).toMatchObject({ name: 'dot', hidden: true, detail: 'ellipse' });
    const bird = scene.children[2];
    expect(bird.children.map((n) => n.key)).toEqual([`${ROOT_SCENE_ID}/sym/wing`, `${ROOT_SCENE_ID}/sym/self`]);
    expect(bird.children[1].path).toEqual(['sym']);
    expect(bird.children[1].children).toEqual([]);
    expect(o.count).toBe(7);
  });

  test('caps huge trees and prints as text', () => {
    const o = buildOutline(project(), 3);
    expect(o.truncated).toBe(true);
    const text = outlineText(buildOutline(project()));
    expect(text).toContain('- Scene "Scene 1" (0s)');
    expect(text).toContain('  - bird (symbol Bird) #bird [locked]');
    expect(text).toContain('    - dot (shape ellipse) #dot [hidden]');
    expect(outlineCategory('svg')).toBe('shapes');
  });
});
