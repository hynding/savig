import { describe, expect, it } from 'vitest';
import { createProject, type Project } from '@savig/engine';
import { migrateProjectWithReport } from './migrate';
import { cleanHtmlPublishSettings, sanitizePublish } from './sanitizePublish';

describe('sanitizePublish', () => {
  it('keeps valid settings and returns the same project when nothing changes', () => {
    const p = { ...createProject(), publish: { html: { scale: 'fill', background: '#fff', autoplay: false, posterTime: 1, title: 'Hi' } } } as Project;
    expect(sanitizePublish(p)).toBe(p);
    const plain = createProject();
    expect(sanitizePublish(plain)).toBe(plain);
  });

  it('drops junk fields, hostile colors and empty settings', () => {
    expect(cleanHtmlPublishSettings({ scale: 'zoom', align: 1, background: 'red;}body{', posterTime: -1, title: '  ', loop: 'yes' })).toBeUndefined();
    expect(cleanHtmlPublishSettings({ background: 'url(x)' })).toBeUndefined();
    expect(cleanHtmlPublishSettings({ background: 'rgb(1, 2, 3)', loop: true })).toEqual({ background: 'rgb(1, 2, 3)', loop: true });
    expect(cleanHtmlPublishSettings({ title: 'x'.repeat(500) })!.title!.length).toBe(200);
    const bad = { ...createProject(), publish: { html: { scale: 'nope' }, extra: 1 } } as unknown as Project;
    expect('publish' in sanitizePublish(bad)).toBe(false);
    const mixed = { ...createProject(), publish: { html: { scale: 'none', bogus: 1 } } } as unknown as Project;
    expect(sanitizePublish(mixed).publish).toEqual({ html: { scale: 'none' } });
  });

  it('runs on load', () => {
    const p = { ...createProject(), publish: 'yes' } as unknown as Project;
    expect('publish' in migrateProjectWithReport(p).project).toBe(false);
  });
});
