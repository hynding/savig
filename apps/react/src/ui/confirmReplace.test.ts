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
  it('resets on confirm, keeps the project on cancel', async () => {
    addContent();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const before = useEditor.getState().history.present;
    await requestNewProject();
    expect(useEditor.getState().history.present).toBe(before);
    confirm.mockReturnValue(true);
    await requestNewProject();
    expect(useEditor.getState().history.present.assets).toHaveLength(0);
  });
});
