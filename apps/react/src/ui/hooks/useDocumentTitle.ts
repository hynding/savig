import { useEffect } from 'react';
import { documentTitleVM } from '@savig/ui-core';
import { useEditor } from '../store/store';

/** Keeps the tab / window title in step with the document name and its unsaved state. In the
 *  desktop app Electron mirrors document.title onto the window title. */
export function useDocumentTitle(): void {
  const title = useEditor((s) => documentTitleVM(s).title); // a string, so re-renders only on change
  useEffect(() => {
    document.title = title;
  }, [title]);
}
