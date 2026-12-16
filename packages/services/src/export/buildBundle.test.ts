import { describe, expect, it } from 'vitest';
import { createProject, type Project, type SvgAsset } from '@savig/engine';
import { MissingAssetError } from '../errors';
import { buildExportBundle, type AssetBinaries } from './buildBundle';

function svgProject(): Project {
  const asset: SvgAsset = {
    id: 'aaaa1111',
    kind: 'svg',
    name: 'box.svg',
    normalizedContent: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect/></svg>',
    viewBox: '0 0 10 10',
    width: 10,
    height: 10,
  };
  const project = createProject({ name: 'Demo' });
  project.assets.push(asset);
  return project;
}

describe('buildExportBundle', () => {
  it('leaves notes, tags and markers out of the embedded project (roadmap 15 slice 7)', () => {
    const plain = buildExportBundle(svgProject(), {}, 'X')['index.html'];
    const annotated = buildExportBundle({ ...svgProject(), notes: 'private note', tags: ['wip'], markers: [{ id: 'm', time: 0, label: 'beat' }] }, {}, 'X')['index.html'];
    expect(annotated).toBe(plain);
  });

  it('writes the runtime js verbatim', () => {
    const files = buildExportBundle(svgProject(), {}, 'console.log("rt");');
    expect(files['savig-runtime.js']).toBe('console.log("rt");');
  });

  it('references the runtime and embeds project JSON', () => {
    const files = buildExportBundle(svgProject(), {}, 'X');
    expect(files['index.html']).toContain('<script src="savig-runtime.js"></script>');
    expect(files['index.html']).toContain('id="savig-project"');
    expect(files['index.html']).toContain('"name":"Demo"');
  });

  it('embeds audio as base64 keyed by asset id', () => {
    const project = svgProject();
    project.assets.push({ id: 'b0b0b0b0', kind: 'audio', name: 'a.mp3', mimeType: 'audio/mpeg' });
    project.audioClips.push({ id: 'clip1', assetId: 'b0b0b0b0', startTime: 0, inPoint: 0, outPoint: 1, volume: 1 });
    const binaries: AssetBinaries = { b0b0b0b0: new Uint8Array([1, 2, 3]) };
    const files = buildExportBundle(project, binaries, 'X');
    expect(files['index.html']).toContain('id="savig-audio"');
    expect(files['index.html']).toContain('"b0b0b0b0":"AQID"'); // base64 of [1,2,3]
  });

  it('throws MissingAssetError when audio binary is absent', () => {
    const project = svgProject();
    project.assets.push({ id: 'b0b0b0b0', kind: 'audio', name: 'a.mp3', mimeType: 'audio/mpeg' });
    project.audioClips.push({ id: 'clip1', assetId: 'b0b0b0b0', startTime: 0, inPoint: 0, outPoint: 1, volume: 1 });
    expect(() => buildExportBundle(project, {}, 'X')).toThrow(MissingAssetError);
  });

  it('escapes "</script>" inside embedded JSON to prevent breakout', () => {
    const project = svgProject();
    project.meta.name = '</script><img src=x onerror=alert(1)>';
    const html = buildExportBundle(project, {}, 'X')['index.html'];
    expect(html).not.toContain('</script><img');
    expect(html).toContain('\\u003c/script>');
  });

  it('is byte-stable across calls (golden)', () => {
    const a = buildExportBundle(svgProject(), {}, 'X')['index.html'];
    const b = buildExportBundle(svgProject(), {}, 'X')['index.html'];
    expect(a).toBe(b);
  });
});

// HTML publish settings (roadmap 17, spec 2026-12-15-html-publish-settings).
describe('buildExportBundle publish settings', () => {
  const withSettings = (html: Record<string, unknown>) => ({ ...svgProject(), publish: { html } }) as Project;

  it('parity: no or empty settings give the original page, without the settings embedded', () => {
    const plain = buildExportBundle(svgProject(), {}, 'X')['index.html'];
    expect(buildExportBundle(withSettings({}), {}, 'X')['index.html']).toBe(plain);
    expect(buildExportBundle(withSettings({ scale: 'bogus' }), {}, 'X')['index.html']).toBe(plain);
  });

  it('scale modes set preserveAspectRatio or a fixed size; background and title are applied safely', () => {
    expect(buildExportBundle(withSettings({ scale: 'fill' }), {}, 'X')['index.html']).toContain('<svg preserveAspectRatio="xMidYMid slice"');
    expect(buildExportBundle(withSettings({ scale: 'stretch' }), {}, 'X')['index.html']).toContain('<svg preserveAspectRatio="none"');
    const none = buildExportBundle(withSettings({ scale: 'none' }), {}, 'X')['index.html'];
    expect(none).toContain('justify-content:center');
    const { width, height } = svgProject().meta;
    expect(none).toContain(`width:${width}px;height:${height}px`);
    expect(buildExportBundle(withSettings({ scale: 'none', align: 'top-left' }), {}, 'X')['index.html']).not.toContain('justify-content');
    const page = buildExportBundle(withSettings({ background: '#ff0000', title: '<b>Hi</b>' }), {}, 'X')['index.html'];
    expect(page).toContain('background:#ff0000');
    expect(page).toContain('<title>&lt;b&gt;Hi&lt;/b&gt;</title>');
    expect(buildExportBundle(withSettings({ background: 'red}body{display:none' }), {}, 'X')['index.html']).toContain('background:#111');
    expect(page).not.toContain('"publish"');
  });

  it('autoplay, poster, loop and preloader reach the player', () => {
    const page = buildExportBundle(withSettings({ autoplay: false, posterTime: 1.5, loop: false, preloader: true }), {}, 'X')['index.html'];
    expect(page).toContain('autoplay: false');
    expect(page).toContain('posterTime: 1.5');
    expect(page).toContain('loop: false');
    expect(page).toContain('<div id="savig-loader" role="status">Loading…</div>');
    expect(page).toContain("getElementById('savig-loader')");
    expect(buildExportBundle(withSettings({ posterTime: 2 }), {}, 'X')['index.html']).not.toContain('posterTime');
  });

  it('accessibility (roadmap 19): reduced motion, page description and a focus ring for buttons', () => {
    const page = buildExportBundle(withSettings({ reducedMotion: 'pause', posterTime: 1, title: 'Show', description: 'A </script> trick' }), {}, 'X')['index.html'];
    expect(page).toContain("reducedMotion: 'pause'");
    expect(page).toContain('posterTime: 1');
    expect(page).toContain('label: "Show"');
    expect(page).toContain('description: "A \\u003c/script> trick"');
    expect(page).not.toContain(':focus-visible'); // nothing focusable here
    const plain = buildExportBundle(withSettings({ title: 'Show' }), {}, 'X')['index.html'];
    expect(plain).not.toMatch(/reducedMotion|label:|description:/);
  });

  it('separate files move the project and audio out of the page', () => {
    const files = buildExportBundle(withSettings({ separateFiles: true }), { aud: new Uint8Array([1, 2]) }, 'X');
    expect(files['index.html']).not.toContain('id="savig-project"');
    expect(files['index.html']).toContain("fetch('savig-project.json')");
    expect(JSON.parse(files['savig-project.json']!).meta.name).toBe('Demo');
    expect(JSON.parse(files['savig-audio.json']!)).toEqual({});
  });
});
