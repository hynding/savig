import { beforeEach, describe, expect, it } from 'vitest';
import { createProject } from '@savig/engine';
import { store } from './store';

beforeEach(() => store.getState().setProject(createProject({ width: 400, height: 300 })));

describe('HTML publish settings in the editor (roadmap 17)', () => {
  it('stores cleaned settings as one undo step and clears them with null', () => {
    const before = store.getState().history.past.length;
    store.getState().setHtmlPublishSettings({ scale: 'fill', autoplay: false, bogus: 1 } as never);
    expect(store.getState().history.present.publish).toEqual({ html: { scale: 'fill', autoplay: false } });
    expect(store.getState().history.past.length).toBe(before + 1);
    // The same settings again change nothing.
    store.getState().setHtmlPublishSettings({ scale: 'fill', autoplay: false });
    expect(store.getState().history.past.length).toBe(before + 1);
    store.getState().setHtmlPublishSettings(null);
    expect('publish' in store.getState().history.present).toBe(false);
    store.getState().undo();
    expect(store.getState().history.present.publish?.html?.scale).toBe('fill');
  });
});
