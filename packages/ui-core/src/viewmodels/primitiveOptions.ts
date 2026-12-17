// Framework-neutral view-model + intents for the PrimitiveOptions bar (slice 4, task 4).
// Mirrors packages/ui-core/src/viewmodels/{inspector,timeline,layersPanel,sceneStrip}.ts:
// `primitiveOptionsViewModel` is a PURE function `EditorState -> PrimitiveOptionsVM` covering
// every store-derived value `PrimitiveOptions.tsx` used to compute inline — which control
// group is visible for the active tool, and the current param values it edits — so it would
// read identically if the bar were rewritten in Svelte or Vue. `primitiveOptionsIntents` are
// thin wrappers around store actions — no logic beyond dispatch.
//
// These are CREATION-TIME defaults for the primitive tools (fed to the Stage drag generator
// for the next stamped shape — not stored on any asset), distinct from `setPrimitiveParam`
// (which edits an ALREADY-drawn primitive's own asset; see inspector.ts's InspectorSymbolVM
// sibling `primitive` field / `inspectorIntents.setPrimitiveParam`).
import type { EditorState, SprayOptions, ToolMode } from '@savig/editor-state';
import { BUILTIN_BRUSHES, matchingBrush } from '@savig/engine';
import type { PencilMode } from '@savig/engine';

export type PrimitiveOptionsKind = 'none' | 'polygon' | 'star' | 'brush' | 'bucket' | 'inkBottle' | 'eraser' | 'lasso' | 'spray' | 'pencil';

export interface PrimitiveOptionsVM {
  kind: PrimitiveOptionsKind;
  polygonSides: number;
  starPoints: number;
  starInnerRatio: number;
  primitiveCornerRadius: number;
  brushSize: number;
  brushSmoothing: number;
  /** Tapered-brush profile: fraction [0, 0.5] of stroke length ramped at each end (0 = no
   *  taper), plus whether captured pointer pressure scales the width. */
  brushTaperIn: number;
  brushTaperOut: number;
  brushUsePressure: boolean;
  /** Symmetry brush (roadmap 20): mode, copies round the centre, and the mirror line angle. */
  brushSymmetry: { mode: 'off' | 'mirror' | 'rotate' | 'kaleidoscope'; copies: number; angle: number; customCentre: boolean };
  /** Brush library (roadmap 18): pen-pressure sensitivity 0..1, every brush (built-ins first,
   *  then the user's own) and the one the current options match ('' = custom settings). */
  brushPressureSensitivity: number;
  brushes: { id: string; name: string; builtin: boolean }[];
  currentBrushId: string;
  /** Pencil (roadmap 16): cleanup mode, stroke width and colour (#rrggbb). */
  pencilMode: PencilMode;
  pencilWidth: number;
  pencilColor: string;
  /** Paint-bucket fill colour (#rrggbb). */
  bucketColor: string;
  /** Ink Bottle stroke colour (#rrggbb) and width. */
  inkColor: string;
  inkWidth: number;
  /** Eraser diameter. */
  eraserSize: number;
  /** Lasso: freehand drag or polygon clicks. */
  lassoMode: 'freehand' | 'polygon' | 'wand';
  /** Magic Wand options (roadmap 18). */
  wandTolerance: number;
  wandContiguous: boolean;
  wandFill: 'picture' | 'color';
  /** Spray brush options (roadmap 12) and the symbols it can spray (library order). */
  spray: SprayOptions;
  spraySymbols: { id: string; name: string }[];
}

function primitiveOptionsKind(tool: ToolMode): PrimitiveOptionsKind {
  if (tool === 'polygon' || tool === 'star' || tool === 'brush' || tool === 'bucket' || tool === 'inkBottle' || tool === 'eraser' || tool === 'lasso' || tool === 'spray' || tool === 'pencil') return tool;
  return 'none';
}

export function primitiveOptionsViewModel(s: EditorState): PrimitiveOptionsVM {
  return {
    kind: primitiveOptionsKind(s.activeTool),
    polygonSides: s.polygonSides,
    starPoints: s.starPoints,
    starInnerRatio: s.starInnerRatio,
    primitiveCornerRadius: s.primitiveCornerRadius,
    brushSize: s.brushSize,
    brushSmoothing: s.brushSmoothing,
    brushTaperIn: s.brushTaperIn,
    brushTaperOut: s.brushTaperOut,
    brushUsePressure: s.brushUsePressure,
    brushSymmetry: { mode: s.brushSymmetry.mode, copies: s.brushSymmetry.copies, angle: s.brushSymmetry.angle, customCentre: s.brushSymmetry.cx !== null },
    brushPressureSensitivity: s.brushPressureSensitivity,
    brushes: [...BUILTIN_BRUSHES, ...s.brushLibrary].map((b) => ({ id: b.id, name: b.name, builtin: b.builtin === true })),
    currentBrushId:
      matchingBrush(
        {
          size: s.brushSize,
          smoothing: s.brushSmoothing,
          taperIn: s.brushTaperIn,
          taperOut: s.brushTaperOut,
          usePressure: s.brushUsePressure,
          ...(s.brushPressureSensitivity !== 1 ? { pressureSensitivity: s.brushPressureSensitivity } : {}),
        },
        s.brushLibrary,
      )?.id ?? '',
    pencilMode: s.pencilMode,
    pencilWidth: s.pencilWidth,
    pencilColor: s.pencilColor,
    bucketColor: s.bucketColor,
    inkColor: s.inkColor,
    inkWidth: s.inkWidth,
    eraserSize: s.eraserSize,
    lassoMode: s.lassoMode,
    wandTolerance: s.wandTolerance,
    wandContiguous: s.wandContiguous,
    wandFill: s.wandFill,
    spray: s.spray,
    spraySymbols: s.history.present.assets.filter((a) => a.kind === 'symbol').map((a) => ({ id: a.id, name: a.name })),
  };
}

/** The minimal shape `primitiveOptionsIntents` needs from the vanilla `@savig/editor-state`
 *  store — avoids importing zustand's `StoreApi` type just for this signature. `store` (the
 *  real vanilla StoreApi) satisfies this structurally. */
export interface PrimitiveOptionsStore {
  getState: () => EditorState;
}

export function primitiveOptionsIntents(store: PrimitiveOptionsStore) {
  const s = () => store.getState();
  return {
    setPolygonSides: (n: number) => s().setPolygonSides(n),
    setStarPoints: (n: number) => s().setStarPoints(n),
    setStarInnerRatio: (r: number) => s().setStarInnerRatio(r),
    setPrimitiveCornerRadius: (n: number) => s().setPrimitiveCornerRadius(n),
    setBrushSize: (n: number) => s().setBrushSize(n),
    setBrushSmoothing: (r: number) => s().setBrushSmoothing(r),
    setBrushTaperIn: (n: number) => s().setBrushTaperIn(n),
    setBrushTaperOut: (n: number) => s().setBrushTaperOut(n),
    setBrushUsePressure: (b: boolean) => s().setBrushUsePressure(b),
    setBrushSymmetry: (patch: { mode?: 'off' | 'mirror' | 'rotate' | 'kaleidoscope'; copies?: number; angle?: number; cx?: number | null; cy?: number | null }) => s().setBrushSymmetry(patch),
    setBrushPressureSensitivity: (n: number) => s().setBrushPressureSensitivity(n),
    pickBrush: (id: string) => s().pickBrush(id),
    saveBrush: (name: string) => s().saveBrush(name),
    deleteBrush: (id: string) => s().deleteBrush(id),
    importBrushPack: (json: string) => s().importBrushPack(json),
    brushPackJson: () => s().brushPackJson(),
    setPencilMode: (m: PencilMode) => s().setPencilMode(m),
    setPencilWidth: (n: number) => s().setPencilWidth(n),
    setPencilColor: (c: string) => s().setPencilColor(c),
    setBucketColor: (c: string) => s().setBucketColor(c),
    setInkColor: (c: string) => s().setInkColor(c),
    setInkWidth: (n: number) => s().setInkWidth(n),
    setEraserSize: (n: number) => s().setEraserSize(n),
    setLassoMode: (m: 'freehand' | 'polygon' | 'wand') => s().setLassoMode(m),
    setWandTolerance: (n: number) => s().setWandTolerance(n),
    setWandContiguous: (b: boolean) => s().setWandContiguous(b),
    setWandFill: (f: 'picture' | 'color') => s().setWandFill(f),
    setSprayOptions: (patch: Partial<SprayOptions>) => s().setSprayOptions(patch),
  };
}
