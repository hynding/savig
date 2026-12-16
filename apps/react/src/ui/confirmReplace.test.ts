import { vi } from 'vitest';
import { confirmReplaceProject, requestNewProject } from './confirmReplace';
import { useEditor } from './store/store';

beforeEach(() => {
  useEditor.getState().newProject();
  vi.restoreAllMocks();
});

const addContent = () =>
  useEditor.getState().addAsset({ id: 'a', kind: 'svg', name: 'x', normalizedContent: '<svg xmlns="http://www.w3.org/2000/svg"/>', viewBox: '0 0 1 1', width: 1, height: 1 });

describe('confirmReplaceProject', () => {
  it('passes silently on a pristine project', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    expect(await confirmReplaceProject('replace?')).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('asks when the project has content and returns the user answer', async () => {
    addContent();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    expect(await confirmReplaceProject('replace?')).toBe(false);
    confirm.mockReturnValue(true);
    expect(await confirmReplaceProject('replace?')).toBe(true);
    expect(confirm).toHaveBeenCalledWith('replace?');
  });
});

describe('requestNewProject', () => {
  it('opens a new tab without asking, keeping the edited document in its tab (roadmap 18)', async () => {
    addContent();
    const confirm = vi.spyOn(window, 'confirm');
    const before = useEditor.getState().history.present;
    await requestNewProject();
    expect(confirm).not.toHaveBeenCalled();
    expect(useEditor.getState().history.present.assets).toHaveLength(0);
    expect(useEditor.getState().documentTabs).toHaveLength(2);
    useEditor.getState().switchDocumentTab(useEditor.getState().documentTabs[0].id);
    expect(useEditor.getState().history.present).toBe(before);
    useEditor.getState().closeDocumentTab(useEditor.getState().documentTabs[1].id);
  });

  it('resets an untouched Untitled in place', async () => {
    await requestNewProject();
    expect(useEditor.getState().documentTabs).toHaveLength(1);
  });
});
