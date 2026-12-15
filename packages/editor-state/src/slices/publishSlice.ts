// HTML publish settings (roadmap 17, spec 2026-12-15-html-publish-settings): stored in the document
// so File > Export and agents write the same bundle. One undo step; empty settings remove the field.
import { cleanHtmlPublishSettings } from '@savig/services';
import type { SliceCreator } from '../store-internals';

export const createPublishSlice: SliceCreator<'setHtmlPublishSettings'> = (_set, get) => ({
  setHtmlPublishSettings(settings) {
    const project = get().history.present;
    const html = settings ? cleanHtmlPublishSettings(settings) : undefined;
    if (JSON.stringify(html ?? null) === JSON.stringify(project.publish?.html ?? null)) return;
    const next = { ...project };
    if (html) next.publish = { ...project.publish, html };
    else delete next.publish;
    get().commit(next);
  },
});
