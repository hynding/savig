import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import type { SymbolAsset, TextAsset, VectorAsset } from '@savig/engine';
import { FlaImportError } from '../../errors';
import { importFla, importXfl, isFlaArchive } from './importXfl';

const enc = (s: string) => strToU8(s);

function doc(layers: string, extra = '', attrs = 'width="400" height="300" frameRate="12"') {
  return `<?xml version="1.0" encoding="UTF-8"?>
<DOMDocument xmlns="http://ns.adobe.com/xfl/2008/" ${attrs}>
  ${extra}
  <timelines><DOMTimeline name="Scene 1"><layers>${layers}</layers></DOMTimeline></timelines>
</DOMDocument>`;
}

const square = `<DOMShape><fills><FillStyle index="1"><SolidColor color="#FF0000"/></FillStyle></fills>
  <edges><Edge fillStyle1="1" edges="!0 0|2000 0!2000 0|2000 2000!2000 2000|0 2000!0 2000|0 0"/></edges></DOMShape>`;

function files(map: Record<string, string>): Map<string, Uint8Array> {
  return new Map(Object.entries(map).map(([k, v]) => [k, enc(v)]));
}

describe('importXfl', () => {
  it('reads the stage and turns a one-keyframe layer into a group with a filled shape', () => {
    const r = importXfl(files({ 'DOMDocument.xml': doc(`<DOMLayer name="Art"><frames><DOMFrame index="0" duration="24"><elements>${square}</elements></DOMFrame></frames></DOMLayer>`) }));
    const { meta, objects, assets } = r.project;
    expect(meta).toMatchObject({ width: 400, height: 300, fps: 12, duration: 2, loop: true });
    expect(objects).toHaveLength(2);
    const layer = objects.find((o) => o.isGroup)!;
    expect(layer.name).toBe('Art');
    const shape = objects.find((o) => !o.isGroup)!;
    expect(shape.parentId).toBe(layer.id);
    const asset = assets.find((a) => a.id === shape.assetId) as VectorAsset;
    expect(asset.style.fill).toBe('#ff0000');
    expect(asset.path!.closed).toBe(true);
    expect(asset.path!.nodes.map((n) => [n.anchor.x, n.anchor.y])).toEqual([[0, 0], [100, 0], [100, 100], [0, 100]]);
    expect(r.warnings).toEqual([]);
  });

  it('keeps a hole as a compound ring and strokes as separate objects above the fill', () => {
    const shape = `<DOMShape>
      <fills><FillStyle index="1"><SolidColor color="#00ff00" alpha="0.5"/></FillStyle></fills>
      <strokes><StrokeStyle index="1"><SolidStroke weight="3" caps="none" joints="miter"><fill><SolidColor color="#0000ff"/></fill></SolidStroke></StrokeStyle></strokes>
      <edges>
        <Edge fillStyle1="1" strokeStyle="1" edges="!0 0|4000 0|4000 4000|0 4000|0 0"/>
        <Edge fillStyle0="1" edges="!1000 1000|3000 1000|3000 3000|1000 3000|1000 1000"/>
      </edges></DOMShape>`;
    const r = importXfl(files({ 'DOMDocument.xml': doc(`<DOMLayer name="L"><frames><DOMFrame index="0"><elements>${shape}</elements></DOMFrame></frames></DOMLayer>`) }));
    const leaves = r.project.objects.filter((o) => !o.isGroup).sort((a, b) => a.zOrder - b.zOrder);
    expect(leaves.map((o) => o.name)).toEqual(['Fill', 'Stroke']);
    const fill = r.project.assets.find((a) => a.id === leaves[0].assetId) as VectorAsset;
    expect(fill.compoundRings).toHaveLength(1);
    expect(leaves[0].base.opacity).toBe(0.5);
    const stroke = r.project.assets.find((a) => a.id === leaves[1].assetId) as VectorAsset;
    expect(stroke.style).toMatchObject({ stroke: '#0000ff', strokeWidth: 3, strokeLinecap: 'butt', strokeLinejoin: 'miter', fill: 'none' });
  });

  it('turns changing content into a frame-by-frame layer with labels and blank keys', () => {
    const layer = `<DOMLayer name="Walk"><frames>
      <DOMFrame index="0" duration="2" name="start"><elements>${square}</elements></DOMFrame>
      <DOMFrame index="2" duration="2"><elements/></DOMFrame>
      <DOMFrame index="4" duration="3"><elements>${square}</elements></DOMFrame>
    </frames></DOMLayer>`;
    const r = importXfl(files({ 'DOMDocument.xml': doc(layer) }));
    const fl = r.project.objects.find((o) => o.frames)!;
    expect(fl.frames!.keys.map((k) => k.time)).toEqual([0, 2 / 12, 4 / 12]);
    expect(fl.frames!.keys[0].label).toBe('start');
    expect(fl.frames!.end).toBeCloseTo(7 / 12);
    const kids = r.project.objects.filter((o) => o.parentId === fl.id);
    expect(kids.map((k) => k.frameKeyId).sort()).toEqual([fl.frames!.keys[0].id, fl.frames!.keys[2].id].sort());
    expect(r.project.meta.duration).toBeCloseTo(7 / 12);
  });

  it('nests layers in folders and marks guide layers', () => {
    const layers = `
      <DOMLayer name="Folder" layerType="folder"/>
      <DOMLayer name="Inside" parentLayerIndex="0"><frames><DOMFrame index="0"><elements>${square}</elements></DOMFrame></frames></DOMLayer>
      <DOMLayer name="Guide" layerType="guide"><frames><DOMFrame index="0"><elements>${square}</elements></DOMFrame></frames></DOMLayer>`;
    const r = importXfl(files({ 'DOMDocument.xml': doc(layers) }));
    const byName = (n: string) => r.project.objects.find((o) => o.name === n)!;
    expect(byName('Inside').parentId).toBe(byName('Folder').id);
    expect(byName('Guide').guide).toBe(true);
    // Top first in Animate = drawn last: the folder sits above the guide.
    expect(byName('Folder').zOrder).toBeGreaterThan(byName('Guide').zOrder);
  });

  it('builds symbols once and places instances about their transformation point', () => {
    const sym = `<DOMSymbolItem name="Ball" symbolType="graphic"><timeline><DOMTimeline name="Ball"><layers>
      <DOMLayer name="L"><frames><DOMFrame index="0"><elements>${square}</elements></DOMFrame></frames></DOMLayer>
    </layers></DOMTimeline></timeline></DOMSymbolItem>`;
    const inst = (tx: number, extra = '') => `<DOMSymbolInstance libraryItemName="Ball" ${extra}>
      <matrix><Matrix a="0" b="2" c="-2" d="0" tx="${tx}" ty="50"/></matrix>
      <transformationPoint><Point x="50" y="50"/></transformationPoint>
      <color><Color alphaMultiplier="0.25" tintMultiplier="0.5" tintColor="#336699"/></color></DOMSymbolInstance>`;
    const r = importXfl(files({
      'DOMDocument.xml': doc(`<DOMLayer name="L"><frames><DOMFrame index="0"><elements>${inst(10)}${inst(200, 'blendMode="multiply"')}</elements></DOMFrame></frames></DOMLayer>`,
        '<symbols><Include href="Ball.xml"/></symbols>'),
      'LIBRARY/Ball.xml': sym,
    }));
    const symbols = r.project.assets.filter((a) => a.kind === 'symbol') as SymbolAsset[];
    expect(symbols).toHaveLength(1);
    expect(symbols[0]).toMatchObject({ name: 'Ball', width: 100, height: 100, duration: 0 });
    const instances = r.project.objects.filter((o) => o.assetId === symbols[0].id);
    expect(instances).toHaveLength(2);
    const a = instances.find((o) => o.base.x < 100)!;
    expect(a).toMatchObject({ anchorX: 50, anchorY: 50 });
    expect(a.filters).toEqual([{ id: `${a.id}-color`, kind: 'colorTransform', params: {
      redMultiplier: 0.5, redOffset: 25.5, greenMultiplier: 0.5, greenOffset: 51, blueMultiplier: 0.5, blueOffset: 76.5,
    } }]);
    expect(a.base).toMatchObject({ rotation: 90, scaleX: 2, scaleY: 2, opacity: 0.25 });
    // The pivot lands where the matrix puts it: (10 - 2·50, 50 + 2·50) = (-90, 150).
    expect(a.base.x + 50).toBeCloseTo(-90);
    expect(a.base.y + 50).toBeCloseTo(150);
    expect(instances.find((o) => o !== a)!.blendMode).toBe('multiply');
  });

  it('keeps guided and masked layers beside their guide or mask, and hidden layers hidden', () => {
    const one = (name: string, extra = '') => `<DOMLayer name="${name}" ${extra}><frames><DOMFrame index="0"><elements>${square}</elements></DOMFrame></frames></DOMLayer>`;
    const r = importXfl(files({ 'DOMDocument.xml': doc(one('Path', 'layerType="guide"') + one('Rider', 'parentLayerIndex="0"') + one('Off', 'visible="false"')) }));
    const byName = (n: string) => r.project.objects.find((o) => o.name === n)!;
    expect(byName('Rider').parentId).toBeUndefined();
    expect(byName('Rider').guide).toBeUndefined();
    expect(byName('Off').hidden).toBe(true);
  });

  it('plays graphic symbols from their first frame, once or frozen, and movie clips from their keyframe', () => {
    const frames = [0, 1, 2, 3].map((i) => `<DOMFrame index="${i}"><elements>${square}</elements></DOMFrame>`).join('');
    const sym = `<DOMSymbolItem name="Anim"><timeline><DOMTimeline><layers><DOMLayer name="L"><frames>${frames}</frames></DOMLayer></layers></DOMTimeline></timeline></DOMSymbolItem>`;
    const still = `<DOMSymbolItem name="Still" symbolType="button"><timeline><DOMTimeline><layers><DOMLayer name="L"><frames>${frames}</frames></DOMLayer></layers></DOMTimeline></timeline></DOMSymbolItem>`;
    const inst = (name: string, label: string, attrs: string) => `<DOMSymbolInstance libraryItemName="${name}" name="${label}" ${attrs}/>`;
    const layer = `<DOMLayer name="L"><frames>
      <DOMFrame index="0" duration="6"><elements>
        ${inst('Anim', 'loopFrom2', 'symbolType="graphic" loop="loop" firstFrame="2"')}
        ${inst('Anim', 'once', 'symbolType="graphic" loop="play once"')}
        ${inst('Anim', 'frame3', 'symbolType="graphic" loop="single frame" firstFrame="3"')}
        ${inst('Anim', 'frame0', 'symbolType="graphic" loop="single frame"')}
        ${inst('Still', 'button', 'symbolType="button"')}
      </elements></DOMFrame>
      <DOMFrame index="6" duration="6"><elements>${inst('Anim', 'clip', '')}</elements></DOMFrame>
    </frames></DOMLayer>`;
    const r = importXfl(files({ 'DOMDocument.xml': doc(layer), 'LIBRARY/Anim.xml': sym, 'LIBRARY/Still.xml': still }));
    const o = (n: string) => r.project.objects.find((x) => x.name === n)!;
    expect(o('loopFrom2').symbolTime).toEqual({ startOffset: 0, loop: true, speed: 1, phase: 2 / 12 });
    expect(o('once').symbolTime).toEqual({ startOffset: 0, loop: false, speed: 1 });
    expect(o('frame3').symbolTimeTrack).toEqual([{ time: 0, value: 3 / 12, easing: 'linear' }]);
    expect(o('frame0').freezeFirstFrame).toBe(true);
    expect(o('button').freezeFirstFrame).toBe(true);
    expect(o('clip').symbolTime).toEqual({ startOffset: 0.5, loop: true, speed: 1 });
    expect((r.project.assets.find((a) => a.name === 'Anim') as SymbolAsset).duration).toBeCloseTo(4 / 12);
  });

  it('maps 9-slice guides onto the symbol content box', () => {
    const sym = `<DOMSymbolItem name="Panel" scaleGridLeft="10" scaleGridRight="90" scaleGridTop="10" scaleGridBottom="30"><timeline><DOMTimeline><layers>
      <DOMLayer name="L"><frames><DOMFrame index="0"><elements><DOMRectangleObject x="0" y="0" objectWidth="100" objectHeight="40"><fill><SolidColor color="#000000"/></fill></DOMRectangleObject></elements></DOMFrame></frames></DOMLayer>
    </layers></DOMTimeline></timeline></DOMSymbolItem>`;
    const r = importXfl(files({
      'DOMDocument.xml': doc(`<DOMLayer name="L"><frames><DOMFrame index="0"><elements><DOMSymbolInstance libraryItemName="Panel"/></elements></DOMFrame></frames></DOMLayer>`),
      'LIBRARY/Panel.xml': sym,
    }));
    expect((r.project.assets.find((a) => a.kind === 'symbol') as SymbolAsset).scale9).toEqual({ left: 10, right: 10, top: 10, bottom: 10, x: 0, y: 0, width: 100, height: 40 });
  });

  it('puts a coloured stage on a locked background layer', () => {
    const r = importXfl(files({ 'DOMDocument.xml': doc('', '', 'width="100" height="50" backgroundColor="#336699"') }));
    const layer = r.project.objects.find((o) => o.name === 'Background')!;
    expect(layer).toMatchObject({ locked: true, zOrder: 0 });
    const fill = r.project.objects.find((o) => o.parentId === layer.id)!;
    expect((r.project.assets.find((a) => a.id === fill.assetId) as VectorAsset).style.fill).toBe('#336699');
  });

  it('reads static text with runs and input fields', () => {
    const text = `<DOMStaticText left="0" width="120" height="20" autoExpand="true">
      <matrix><Matrix tx="30" ty="40"/></matrix>
      <textRuns>
        <DOMTextRun><characters>Hello&#xD;</characters><textAttrs><DOMTextAttrs face="Arial-BoldMT" size="20" fillColor="#112233" alignment="center"/></textAttrs></DOMTextRun>
        <DOMTextRun><characters>world</characters><textAttrs><DOMTextAttrs face="Arial-BoldMT" size="10" fillColor="#112233"/></textAttrs></DOMTextRun>
      </textRuns></DOMStaticText>
      <DOMInputText name="answer" width="80" variableName="reply" maxCharacters="5"><textRuns><DOMTextRun><characters>type</characters></DOMTextRun></textRuns></DOMInputText>`;
    const r = importXfl(files({ 'DOMDocument.xml': doc(`<DOMLayer name="T"><frames><DOMFrame index="0"><elements>${text}</elements></DOMFrame></frames></DOMLayer>`) }));
    const texts = r.project.assets.filter((a) => a.kind === 'text') as TextAsset[];
    const hello = texts.find((t) => t.content.startsWith('Hello'))!;
    expect(hello).toMatchObject({ content: 'Hello\nworld', fontSize: 20, fontFamily: 'Arial', bold: true, fill: '#112233', align: 'center' });
    expect(hello.styles).toEqual([{ start: 6, end: 11, fontSize: 10 }]);
    const obj = r.project.objects.find((o) => o.assetId === hello.id)!;
    expect([obj.base.x, obj.base.y]).toEqual([32, 42]);
    const input = texts.find((t) => t.content === 'type')!;
    expect(input.field).toEqual({ kind: 'input', variable: 'reply', maxChars: 5 });
    expect(input.width).toBe(80);
  });

  it('maps gradients to the shape box and reports what it leaves out', () => {
    const shape = `<DOMShape><fills><FillStyle index="1"><LinearGradient>
        <matrix><Matrix a="0.061035" d="0.061035" tx="50" ty="50"/></matrix>
        <GradientEntry color="#000000" ratio="0"/><GradientEntry color="#FFFFFF" ratio="1"/>
      </LinearGradient></FillStyle></fills>
      <edges><Edge fillStyle1="1" edges="!0 0|2000 0|2000 2000|0 2000|0 0"/></edges></DOMShape>`;
    const layers = `<DOMLayer name="A"><frames><DOMFrame index="0" tweenType="motion"><elements>${shape}<DOMBitmapInstance libraryItemName="pic.png"/><DOMVideoInstance/></elements></DOMFrame></frames></DOMLayer>`;
    const r = importXfl(files({ 'x/DOMDocument.xml': doc(layers) }));
    const asset = r.project.assets.find((a) => a.kind === 'vector') as VectorAsset;
    expect(asset.style.fillGradient).toMatchObject({ type: 'linear', x1: 0, y1: 0.5, x2: 1, y2: 0.5 });
    expect(r.warnings).toEqual(expect.arrayContaining([
      'Tweens are imported as their keyframes for now.',
      'Bitmaps are not imported yet.',
      'VideoInstance elements were left out.',
    ]));
  });

  it('makes rectangles and ovals into paths', () => {
    const prims = `<DOMRectangleObject x="10" y="20" objectWidth="30" objectHeight="40"><fill><SolidColor color="#123456"/></fill></DOMRectangleObject>
      <DOMRectangleObject x="0" y="0" objectWidth="30" objectHeight="40" topLeftRadius="5" bottomRightRadius="0"><fill><SolidColor color="#000001"/></fill></DOMRectangleObject>
      <DOMOvalObject x="0" y="0" objectWidth="20" objectHeight="10"><stroke><SolidStroke weight="2"><fill><SolidColor color="#654321"/></fill></SolidStroke></stroke></DOMOvalObject>`;
    const r = importXfl(files({ 'DOMDocument.xml': doc(`<DOMLayer name="P"><frames><DOMFrame index="0"><elements>${prims}</elements></DOMFrame></frames></DOMLayer>`) }));
    const vectors = r.project.assets.filter((a) => a.kind === 'vector') as VectorAsset[];
    const rect = vectors.find((v) => v.name === 'Rectangle' && v.style.fill === '#123456')!;
    const round = vectors.find((v) => v.style.fill === '#000001')!;
    // Three rounded corners (two nodes each) and one square one.
    expect(round.path!.nodes).toHaveLength(7);
    expect(round.path!.nodes[0].anchor).toEqual({ x: 0, y: 5 });
    expect(round.path!.nodes[0].out!.x).toBe(0);
    expect(round.path!.nodes[0].out!.y).toBeCloseTo(-5 * 0.5523, 2);
    expect(rect.style.fill).toBe('#123456');
    expect(rect.path!.nodes.map((n) => n.anchor)).toEqual([{ x: 10, y: 20 }, { x: 40, y: 20 }, { x: 40, y: 60 }, { x: 10, y: 60 }]);
    const oval = vectors.find((v) => v.name === 'Oval')!;
    expect(oval.style).toMatchObject({ fill: 'none', stroke: '#654321', strokeWidth: 2 });
    expect(oval.path!.nodes).toHaveLength(4);
  });

  it('guards against self-containing symbols and missing items', () => {
    const loop = `<DOMSymbolItem name="Loop"><timeline><DOMTimeline><layers><DOMLayer name="L"><frames><DOMFrame index="0"><elements>
      <DOMSymbolInstance libraryItemName="Loop"/></elements></DOMFrame></frames></DOMLayer></layers></DOMTimeline></timeline></DOMSymbolItem>`;
    const r = importXfl(files({
      'DOMDocument.xml': doc(`<DOMLayer name="L"><frames><DOMFrame index="0"><elements><DOMSymbolInstance libraryItemName="Loop"/><DOMSymbolInstance libraryItemName="Gone"/></elements></DOMFrame></frames></DOMLayer>`),
      'LIBRARY/Loop.xml': loop,
    }));
    expect(r.warnings).toEqual(expect.arrayContaining(['A symbol that contains itself was left out.', 'The library item "Gone" is missing from the file.']));
    expect(r.project.objects.filter((o) => !o.isGroup)).toHaveLength(1);
  });

  it('refuses things that are not Animate documents', () => {
    expect(() => importXfl(files({ 'a.xml': '<a/>' }))).toThrow(FlaImportError);
    expect(() => importXfl(files({ 'DOMDocument.xml': '<oops' }))).toThrow(/not readable XML/);
    expect(() => importFla(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0]))).toThrow(/CS4 or earlier/);
    expect(() => importFla(enc('not a zip'))).toThrow(FlaImportError);
  });

  it('opens a zipped .fla', () => {
    const zip = zipSync({ 'DOMDocument.xml': enc(doc(`<DOMLayer name="Art"><frames><DOMFrame index="0"><elements>${square}</elements></DOMFrame></frames></DOMLayer>`)) });
    expect(isFlaArchive(zip)).toBe(true);
    expect(isFlaArchive(zipSync({ 'a.txt': enc('x') }))).toBe(false);
    expect(importFla(zip, { name: 'Walk' }).project.meta.name).toBe('Walk');
  });
});
