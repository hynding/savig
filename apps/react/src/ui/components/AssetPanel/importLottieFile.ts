import { importLottieAsSymbol } from '@savig/services';
import { useEditor } from '../../store/store';
import { readFileBytes } from './readFile';

/** Lottie import into the open document (roadmap 16, spec 2026-12-14-lottie-import): the
 *  animation joins the library as one symbol and an instance is placed, centred on `at` (the
 *  artboard centre by default), in one undo step. What couldn't be carried over is listed once. */
export function importLottieIntoDocument(fileName: string, bytes: Uint8Array, at?: { x: number; y: number }): void {
  const s = useEditor.getState();
  try {
    const name = fileName.replace(/^.*[\\/]/, '').replace(/\.(json|lottie)$/i, '');
    const { symbol, assets, warnings } = importLottieAsSymbol(bytes, s.history.present, name ? { name } : {});
    useEditor.getState().importSymbol(symbol, assets, at);
    const done = useEditor.getState();
    done.pushToast('info', `Imported the Lottie animation "${symbol.name}" as a symbol.`);
    warnings.forEach((w) => done.pushToast('info', w));
  } catch (err) {
    s.pushToast('error', (err as Error).message);
  }
}

/** A picked or dropped File: read it, then import it as above. */
export async function importLottieFile(file: File, at?: { x: number; y: number }): Promise<void> {
  let bytes: Uint8Array;
  try {
    bytes = await readFileBytes(file);
  } catch (err) {
    useEditor.getState().pushToast('error', (err as Error).message);
    return;
  }
  importLottieIntoDocument(file.name, bytes, at);
}
