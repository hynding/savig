import { describe, expect, it } from 'vitest';
import { createProject } from '@savig/engine';
import { compileShort, decompileProject } from './dsl';
import { describeProject } from './describe';
import { publishSettingsOf, setPublishSettings } from './publish';

describe('publish settings for agents (roadmap 17)', () => {
  it('merges, clears with null, replaces, and removes empty settings', () => {
    let p = setPublishSettings(createProject(), { scale: 'fill', autoplay: false, posterTime: 1 });
    expect(publishSettingsOf(p)).toEqual({ scale: 'fill', autoplay: false, posterTime: 1 });
    p = setPublishSettings(p, { posterTime: null, title: 'Hi' });
    expect(publishSettingsOf(p)).toEqual({ scale: 'fill', autoplay: false, title: 'Hi' });
    p = setPublishSettings(p, { loop: true }, { replace: true });
    expect(publishSettingsOf(p)).toEqual({ loop: true });
    p = setPublishSettings(p, { loop: null });
    expect('publish' in p).toBe(false);
  });

  it('fails loud on bad values and unknown keys', () => {
    expect(() => setPublishSettings(createProject(), { scale: 'zoom' as never })).toThrow(/scale/);
    expect(() => setPublishSettings(createProject(), { background: 'red;}' })).toThrow(/background/);
    expect(() => setPublishSettings(createProject(), { width: 3 } as never)).toThrow(/unknown publish setting/);
  });

  it('describe shows them and the DSL round-trips them', () => {
    const p = setPublishSettings(createProject(), { scale: 'none', align: 'top-left', autoplay: false, posterTime: 0.5, preloader: true, separateFiles: true });
    expect(describeProject(p)).toContain('Publish (HTML): scale none top-left · click to play (poster 0.5s) · preloader · separate data files');
    expect(describeProject(createProject())).not.toContain('Publish');
    const doc = decompileProject(p);
    expect(doc.publish).toEqual({ html: p.publish!.html });
    expect(compileShort(doc).publish).toEqual(p.publish);
    expect(() => compileShort({ objects: [], publish: { html: { scale: 'x' as never } } })).toThrow(/scale/);
  });
});
