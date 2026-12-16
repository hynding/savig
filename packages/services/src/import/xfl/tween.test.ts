import { describe, expect, it } from 'vitest';
import { strToU8 } from 'fflate';
import { tangentAngleDeg, type SceneObject } from '@savig/engine';
import { importXfl } from './importXfl';
import { tweenEase } from './tween';
import { parseXml } from './xml';

const square = `<DOMShape><fills><FillStyle index="1"><SolidColor color="#FF0000"/></FillStyle></fills>
  <edges><Edge fillStyle1="1" edges="!0 0|2000 0|2000 2000|0 2000|0 0"/></edges></DOMShape>`;
const sym = `<DOMSymbolItem name="Box"><timeline><DOMTimeline><layers><DOMLayer name="L"><frames><DOMFrame index="0"><elements>${square}</elements></DOMFrame></frames></DOMLayer></layers></DOMTimeline></timeline></DOMSymbolItem>`;
const inst = (m: string, color = '') => `<DOMSymbolInstance libraryItemName="Box"><matrix><Matrix ${m}/></matrix>${color}</DOMSymbolInstance>`;

function run(layers: string, timelines?: string) {
  const doc = `<DOMDocument width="200" height="100" frameRate="10"><symbols><Include href="Box.xml"/></symbols>
    <timelines>${timelines ?? `<DOMTimeline name="Scene 1"><layers>${layers}</layers></DOMTimeline>`}</timelines></DOMDocument>`;
  return importXfl(new Map([['DOMDocument.xml', strToU8(doc)], ['LIBRARY/Box.xml', strToU8(sym)]]));
}
const tweenLayer = (attrs: string, a: string, b: string, extra = '') => `<DOMLayer name="T"><frames>
  <DOMFrame index="0" duration="10" tweenType="motion" ${attrs}>${extra}<elements>${a}</elements></DOMFrame>
  <DOMFrame index="10"><elements>${b}</elements></DOMFrame></frames></DOMLayer>`;
const instanceObjs = (objects: SceneObject[]) => objects.filter((o) => o.assetId.includes('symbol'));

describe('classic tweens', () => {
  it('eases: classic -100..100 as an exact cubic, one custom cubic, several cubics sampled', () => {
    expect(tweenEase(parseXml('<F acceleration="-100"/>'), 'position')).toEqual({ easing: { type: 'cubicBezier', p1: 1 / 3, p2: 0, p3: 2 / 3, p4: 0.3333 } });
    expect(tweenEase(parseXml('<F/>'), 'position')).toEqual({ easing: 'linear' });
    const one = parseXml('<F hasCustomEase="true"><tweens><CustomEase target="all"><Point/><Point x="0.7" y="0"/><Point x="0.3" y="1"/><Point x="1" y="1"/></CustomEase></tweens></F>');
    expect(tweenEase(one, 'rotation')).toEqual({ easing: { type: 'cubicBezier', p1: 0.7, p2: 0, p3: 0.3, p4: 1 } });
    const per = parseXml(`<F hasCustomEase="true" useSingleEaseCurve="false"><tweens>
      <CustomEase target="position"><Point/><Point x="0.1" y="0.5"/><Point x="0.2" y="1"/><Point x="0.5" y="1"/><Point x="0.6" y="1"/><Point x="0.9" y="1"/><Point x="1" y="1"/></CustomEase>
    </tweens></F>`);
    const pos = tweenEase(per, 'position');
    expect('curve' in pos && pos.curve(0.5)).toBeCloseTo(1, 3);
    expect(tweenEase(per, 'scale')).toEqual({ easing: 'linear' });
  });

  it('moves, scales and turns an instance between its keyframes', () => {
    const r = run(tweenLayer('acceleration="50" motionTweenRotate="clockwise" motionTweenRotateTimes="1"', inst('tx="10" ty="20"'), inst('a="0" b="2" c="-2" d="0" tx="110" ty="20"')));
    const [start, end] = instanceObjs(r.project.objects).sort((a, b) => a.base.x - b.base.x);
    expect(end).toBeDefined();
    const t = start.tracks;
    expect(t.x).toEqual([{ time: 0, value: 10, easing: { type: 'cubicBezier', p1: 1 / 3, p2: 0.5, p3: 2 / 3, p4: 0.8333 } }, { time: 1, value: 110, easing: 'linear' }]);
    expect(t.scaleX!.map((k) => k.value)).toEqual([1, 2]);
    // Clockwise: 0 -> 90 plus one extra turn.
    expect(t.rotation!.map((k) => [k.value, k.rotationMode])).toEqual([[0, 'raw'], [450, 'raw']]);
    expect(t.y).toBeUndefined();
  });

  it('tweens colour effects: brightness travels as brightness, frame by frame', () => {
    const dim = `<color><Color brightness="-1"/></color>`;
    const lit = `<color><Color brightness="0.6"/></color>`;
    const r = run(tweenLayer('', inst('tx="0"', dim), inst('tx="0"', lit)));
    const obj = instanceObjs(r.project.objects).find((o) => o.filterTracks)!;
    expect(obj.filters).toEqual([{ id: `${obj.id}-color`, kind: 'colorTransform', params: { redMultiplier: 0, greenMultiplier: 0, blueMultiplier: 0 } }]);
    const mul = obj.filterTracks![`${obj.id}-color.redMultiplier`];
    expect(mul).toHaveLength(11);
    // Halfway the brightness is -0.2: multiplier 0.8, no offset (a straight line would give 0.2).
    expect(mul[5].value).toBeCloseTo(0.8);
    expect(obj.filterTracks![`${obj.id}-color.redOffset`][5].value).toBe(0);
    expect(obj.filterTracks![`${obj.id}-color.redOffset`][10].value).toBeCloseTo(153);
  });

  it('follows a motion guide, turning with it when asked', () => {
    const guide = `<DOMLayer name="Arc" layerType="guide"><frames><DOMFrame index="0" duration="11"><elements><DOMShape>
      <strokes><StrokeStyle index="1"><SolidStroke weight="1"><fill><SolidColor color="#FF00FF"/></fill></SolidStroke></StrokeStyle></strokes>
      <edges><Edge strokeStyle="1" edges="!0 2000[2000 0 4000 2000"/></edges></DOMShape></elements></DOMFrame></frames></DOMLayer>`;
    const rider = tweenLayer('motionTweenOrientToPath="true"', inst('tx="0" ty="100"'), inst('tx="200" ty="100"')).replace('<DOMLayer name="T">', '<DOMLayer name="T" parentLayerIndex="0">');
    const r = run(guide + rider);
    const obj = instanceObjs(r.project.objects).find((o) => o.motionPath)!;
    expect(obj.motionPath!.orient).toBe(true);
    expect(obj.motionPath!.progress.map((k) => k.value)).toEqual([0, 1]);
    expect(obj.motionPath!.path.nodes[0].anchor).toEqual({ x: 0, y: 100 });
    expect(obj.tracks.x).toBeUndefined();
    // Starts level, the path heads up at 45°: the box keeps its angle relative to the path.
    // Rendering adds the path's tangent, so the box starts at exactly its own angle (0).
    expect(obj.base.rotation + tangentAngleDeg(obj.motionPath!.path, 0)).toBeCloseTo(0, 3);
    expect(Math.abs(obj.base.rotation - 45)).toBeLessThan(3);
    expect(r.project.objects.find((o) => o.name === 'T')!.parentId).toBeUndefined();
  });

  it('tweens a group by the change between its keyframes', () => {
    const grp = (x: number) => `<DOMGroup><members><DOMRectangleObject x="${x}" y="0" objectWidth="10" objectHeight="10"><fill><SolidColor color="#000000"/></fill></DOMRectangleObject></members></DOMGroup>`;
    const r = run(tweenLayer('', grp(0), grp(50)));
    const g = r.project.objects.find((o) => o.isGroup && o.tracks.x)!;
    expect(g.tracks.x!.map((k) => k.value)).toEqual([0, 50]);
    expect([g.anchorX, g.anchorY]).toEqual([5, 5]);
  });

  it('masks the layers under a mask layer and imports scenes', () => {
    const layers = `<DOMLayer name="M" layerType="mask"><frames><DOMFrame index="0"><elements>${square}</elements></DOMFrame></frames></DOMLayer>
      <DOMLayer name="Under" parentLayerIndex="0"><frames><DOMFrame index="0"><elements>${inst('tx="0"')}</elements></DOMFrame></frames></DOMLayer>`;
    const r = run('', `<DOMTimeline name="One"><layers>${layers}</layers></DOMTimeline><DOMTimeline name="Two"><layers>${tweenLayer('', inst('tx="0"'), inst('tx="10"'))}</layers></DOMTimeline>`);
    expect(r.project.objects).toEqual([]);
    expect(r.project.scenes!.map((s) => [s.name, s.duration])).toEqual([['One', 0.1], ['Two', 1.1]]);
    expect(r.project.meta.duration).toBeCloseTo(1.2);
    const one = r.project.scenes![0].objects;
    const mask = one.find((o) => o.name === 'M')!;
    expect(mask.isMask).toBe(true);
    expect(one.find((o) => o.name === 'Under')!.maskedBy).toBe(mask.id);
  });
});
