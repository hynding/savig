import { importPsdAsSymbol } from '@savig/services';
import { useEditor } from '../../store/store';
import { readFileBytes } from './readFile';

/** Photoshop import into the open document (roadmap 19, spec 2026-12-16-psd-import): the layers
 *  join the library as one symbol and an instance is placed, centred on `at` (the artboard centre
 *  by default), in one undo step. What couldn't be carried over is listed once. */
export function importPsdIntoDocument(fileName: string, bytes: Uint8Array, at?: { x: number; y: number }): void {
  const s = useEditor.getState();
  try {
    const name = fileName.replace(/^.*[\\/]/, '').replace(/\.(psd|psb)$/i, '');
    const { symbol, assets, warnings } = importPsdAsSymbol(bytes, s.history.present, name ? { name } : {});
    useEditor.getState().importSymbol(symbol, assets, at);
    const done = useEditor.getState();
    done.pushToast('info', `Imported the Photoshop document "${symbol.name}" as a symbol.`);
    warnings.forEach((w) => done.pushToast('info', w));
  } catch (err) {
    s.pushToast('error', (err as Error).message);
  }
}

/** A picked or dropped File: read it, then import it as above. */
export async function importPsdFile(file: File, at?: { x: number; y: number }): Promise<void> {
  let bytes: Uint8Array;
  try {
    bytes = await readFileBytes(file);
  } catch (err) {
    useEditor.getState().pushToast('error', (err as Error).message);
    return;
  }
  importPsdIntoDocument(file.name, bytes, at);
}
