import type { EditorState } from '@savig/editor-state';
import type { ShapeDialogKind } from '../viewmodels/shapeDialog';

/** Neutral keyboard event descriptor (no DOM). The app adapter maps a real KeyboardEvent to this.
 *  `code` is the PHYSICAL key (DOM KeyboardEvent.code, e.g. 'KeyC') — layout/composition-independent,
 *  unlike `key` which macOS Option-composes into a different character (Alt+C -> key:'ç', code:'KeyC'). */
export interface KeyEvent {
  key: string;
  code: string;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}

/** Neutral key descriptor. `mod` = meta OR ctrl. Matching is EXACT on modifiers and
 *  case-insensitive on the key. `key` uses DOM KeyboardEvent.key values ('v', 'z', ']',
 *  'ArrowLeft', ' '); `keys` lists alternates (e.g. Delete/Backspace). */
export interface KeyChord {
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
  key?: string;
  keys?: string[];
  /** Skip the exact-shift check — for keys where Shift is a magnitude modifier, not a distinct
   *  binding (e.g. arrow nudge: Shift = 10px step, read from the event in `run`). */
  ignoreShift?: boolean;
  /** Match this key regardless of ANY modifier — for keys the old keymap dispatched on key alone
   *  (arrows, Space). Ensures e.g. Alt/Cmd+Arrow still nudges AND still blocks the browser's
   *  back-navigation gesture (which would discard unsaved state in this no-backend app). */
  anyMod?: boolean;
}

export type CommandCategory =
  | 'Tools'
  | 'Edit'
  | 'Arrange'
  | 'Boolean'
  | 'Path'
  /** Modify › Shape (roadmap 19). */
  | 'Shape'
  | 'Effects'
  | 'Animation'
  | 'Symbols'
  | 'Scenes'
  | 'View'
  /** Workspaces: panels and layouts (roadmap 20). */
  | 'Window'
  | 'File'
  /** The user's saved commands (roadmap 17). */
  | 'Commands';

/** App-provided boundary for effects a neutral store action cannot perform (browser file pickers,
 *  overlay visibility). apps/react implements it; Svelte can implement the same interface later. */
export interface CommandHost {
  newProject(): void;
  openProject(): void;
  saveProject(): void;
  /** Save to a new file, always asking where (Roadmap 14 slice 4). Mod+Alt+S: Mod+Shift+S is
   *  Boolean Subtract. */
  saveProjectAs(): void;
  exportProject(): void;
  exportSvg(): void;
  exportAnimatedSvg(): void;
  /** CSS-only animated SVG (@keyframes, no SMIL/script — spec 2026-11-14-css-export). */
  exportCssSvg(): void;
  /** Lottie JSON for lottie-web / iOS / Android players (spec 2026-11-15-lottie-export). */
  exportLottie(): void;
  /** Import a Lottie (.json / .lottie) into the open document as a symbol (roadmap 16). Hosts
   *  without file access leave it out. */
  importLottie?(): void;
  /** File › Import Photoshop… (roadmap 19): a .psd / .psb into the open document as a symbol. */
  importPhotoshop?(): void;
  /** Captions (roadmap 19): pick an .srt / .vtt file and add it as a caption track. */
  importCaptions?(): void;
  /** Document tabs (roadmap 18): close the active tab after offering to save it. Hosts without
   *  documents leave it out. */
  closeDocumentTab?(): void;
  /** Break Apart with text outlines measured by the host (roadmap 16): hosts that can outline
   *  text (the React app, through the DOM) do it here and then call the store; others leave it
   *  out and the command calls `breakApartSelected` directly. */
  breakApart?(): void;
  /** Open the Export Video dialog (browser ffmpeg.wasm export — spec 2026-09-12). `format: 'gif'`
   *  opens it on Animated GIF, `'sprites'` on Sprite sheet (roadmap 11). */
  openExportVideo(opts?: { format?: 'gif' | 'sprites' | 'apng' | 'webp' | 'frames' | 'html' }): void;
  openPalette(): void;
  openShortcuts(): void;
  /** Help > About: the app and file format versions (spec 2026-12-12-semver-versioning). */
  openAbout(): void;
  /** Modify › Shape options (roadmap 19): Optimize Curves or Expand Fill. Hosts without dialogs
   *  leave it out and the command runs with the default settings. */
  openShapeDialog?(kind: ShapeDialogKind): void;
  /** Paste Properties (roadmap 19): pick which parts of the copied motion to paste. Hosts without
   *  dialogs leave it out and every part is pasted. */
  openPasteProperties?(): void;
  /** Code Snippets (roadmap 20): ready-made behaviors. Hosts without dialogs leave it out. */
  openCodeSnippets?(): void;
  /** Deco Fill (roadmap 20): grid, brick and vine fills. Hosts without dialogs leave it out. */
  openDecoFill?(): void;
  /** Workspaces (roadmap 20): the panel / layout dialog. */
  openWorkspace?(): void;
  /** Texture atlas export (roadmap 20): symbols' frames packed for game engines. */
  openTextureAtlas?(): void;
  openTemplates(): void;
  openGettingStarted(): void;
  closeOverlay(): void;
  /** Push the current project to the user's cloud account (M10). */
  saveToCloud(): void;
  /** Open the "browse my cloud projects" dialog (M10). */
  openCloudProjects(): void;
  /** Open the cloud sign-in/sign-out account dialog (M10). */
  openCloudAccount(): void;
}

/** Context a command runs against: the live store snapshot + the app host. */
export interface CommandContext {
  state: EditorState;
  host: CommandHost;
  /** The live state (a saved command's later steps see the earlier ones' edits). Absent = `state`. */
  getState?: () => EditorState;
}

export interface Command {
  id: string;
  title: string;
  category: CommandCategory;
  /** Absent = palette-only (no keyboard shortcut). */
  chord?: KeyChord;
  run: (ctx: CommandContext, e?: KeyEvent) => void;
  /** Availability; absent = always enabled. State-only (never needs the host). */
  when?: (s: EditorState) => boolean;
  /** Visibility; absent = always visible. Host/env-independent-of-state — hides the command
   *  entirely from BOTH the palette and the keymap (unlike `when`, which only greys it in the
   *  palette). Gate on capabilities the host environment provides, e.g. `commandCapabilities()`. */
  visible?: () => boolean;
  /** Shown greyed in the palette when `when` is false. */
  unavailableHint?: string;
  /** Extra search terms for the palette. */
  keywords?: string[];
  /** Whether the key adapter should preventDefault when this command fires. */
  preventDefault?: boolean;
}
