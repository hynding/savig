import type { EditorState } from '@savig/editor-state';
import { BUILTIN_MOTION_PRESETS } from '@savig/engine';
import { selectActiveAssetId, DEFAULT_WORKSPACE, PANEL_IDS, PANEL_TITLES, WORKSPACE_PRESETS } from '@savig/editor-state';
import type { Command, KeyEvent } from './types';
import { chordMatches } from './chord';
import { canAlign, canDistribute, canBool, canGroup, canUngroup, canCreateSymbol, canOutlineStroke, canShapeBuilder, canBlend, canCreateMask, canReleaseMask, canUnmask, selectedIsMask, canAddFilter, hasFrameLayerTarget, hasShapeTweenAtPlayhead, canAddShapeHint, hasShapeHintsAtPlayhead, canAttachToBone, canDetachFromBone, canBindSkin, canUnbindSkin, hasSelection, vectorSelected, canWarp, canTraceBitmap, canConvertTweenToFrames, canModifyShape } from './predicates';
import { attachSelectedToBone, bindSelectedSkin, toggleLumaMask, toggleMaskInvert, toggleShapeBuilder } from './intents';
import { commandCapabilities } from './capabilities';

const cloudVisible = (): boolean => commandCapabilities().cloudConfigured;

// --- shared availability helpers -----------------------------------------------------------------

const keysSelected = (s: EditorState): boolean => !!s.keySelection;
const kfSelected = (s: EditorState): boolean =>
  !!(
    s.selectedKeyframe ||
    s.selectedShapeKeyframe ||
    s.selectedColorKeyframe ||
    s.selectedGradientKeyframe ||
    s.selectedDashKeyframe ||
    s.selectedTrimKeyframe ||
    s.selectedRemapKeyframe ||
    s.selectedProgressKeyframe ||
    s.selectedFilterKeyframe ||
    s.selectedCameraKeyframe
  );

/** The Node tool is active with a node selected — the Delete target takes precedence over kf/object. */
const nodeTargeted = (s: EditorState): boolean => s.activeTool === 'node' && s.selectedNodeIndex != null;

const tool = (id: string, title: string, mode: string, key: string): Command => ({
  id,
  title,
  category: 'Tools',
  // ignoreShift: holding Shift while pressing the letter (uppercase e.key) still selects the tool,
  // matching the old dual-case (`case 'v': case 'V':`) switch.
  chord: { key, ignoreShift: true },
  run: (ctx) => ctx.state.setActiveTool(mode as EditorState['activeTool']),
  keywords: ['tool'],
});

// Entries sharing a chord (Copy/Cut/Paste/Delete) use MUTUALLY EXCLUSIVE `when` predicates, so the
// keymap matcher resolves exactly one and the registry-integrity test holds. Ordering is
// specific-first for readability; correctness comes from the exclusive predicates.
export const COMMANDS: Command[] = [
  // --- Tools ---
  tool('tool.select', 'Select tool', 'select', 'v'),
  tool('tool.pen', 'Pen tool', 'pen', 'p'),
  tool('tool.node', 'Node tool', 'node', 'n'),
  tool('tool.rect', 'Rectangle tool', 'rect', 'r'),
  tool('tool.ellipse', 'Ellipse tool', 'ellipse', 'e'),
  tool('tool.polygon', 'Polygon tool', 'polygon', 'g'),
  tool('tool.star', 'Star tool', 'star', 's'),
  tool('tool.line', 'Line tool', 'line', 'l'),
  tool('tool.brush', 'Brush tool', 'brush', 'b'),
  tool('tool.pencil', 'Pencil tool', 'pencil', 'd'),
  tool('tool.spray', 'Spray brush tool', 'spray', 'y'),
  tool('tool.motion', 'Motion path tool', 'motion', 'm'),
  tool('tool.eyedropper', 'Eyedropper tool', 'eyedropper', 'i'),
  tool('tool.bucket', 'Paint bucket tool', 'bucket', 'k'),
  tool('tool.inkBottle', 'Ink bottle tool', 'inkBottle', 'f'),
  tool('tool.eraser', 'Eraser tool', 'eraser', 'x'),
  tool('tool.width', 'Width tool', 'width', 'w'),
  tool('tool.lasso', 'Lasso tool', 'lasso', 'q'),
  tool('tool.camera', 'Camera tool', 'camera', 'a'),
  tool('tool.rotate3d', '3D Rotation tool', 'rotate3d', 'u'),
  tool('tool.scissors', 'Scissors tool', 'scissors', 'c'),
  tool('tool.text', 'Text tool', 'text', 't'),
  tool('tool.bone', 'Bone tool', 'bone', 'j'),
  tool('tool.rotateView', 'Rotate view tool', 'rotateView', 'h'),
  tool('tool.timeScrub', 'Time scrub tool', 'timeScrub', 'z'),

  // --- Edit ---
  { id: 'edit.undo', title: 'Undo', category: 'Edit', chord: { mod: true, key: 'z' }, preventDefault: true, run: (c) => c.state.undo() },
  { id: 'edit.redo', title: 'Redo', category: 'Edit', chord: { mod: true, shift: true, key: 'z' }, preventDefault: true, run: (c) => c.state.redo() },
  { id: 'edit.duplicate', title: 'Duplicate', category: 'Edit', chord: { mod: true, key: 'd' }, preventDefault: true, when: hasSelection, unavailableHint: 'Select an object', run: (c) => c.state.duplicateSelected() },
  // Multi-keyframe selection (spec 2026-11-19-key-selection): listed first so a key range wins
  // the shared chords over single-keyframe and object commands.
  { id: 'edit.copyKeys', title: 'Copy keyframes', category: 'Edit', chord: { mod: true, key: 'c' }, preventDefault: true, when: keysSelected, unavailableHint: 'Select keyframes on the Timeline', run: (c) => c.state.copyKeySelection() },
  { id: 'edit.cutKeys', title: 'Cut keyframes', category: 'Edit', chord: { mod: true, key: 'x' }, preventDefault: true, when: keysSelected, unavailableHint: 'Select keyframes on the Timeline', run: (c) => c.state.cutKeySelection() },
  { id: 'edit.pasteKeys', title: 'Paste keyframes', category: 'Edit', chord: { mod: true, key: 'v' }, preventDefault: true, when: (s) => !!s.keysClipboard, unavailableHint: 'Copy keyframes first', run: (c) => c.state.pasteKeys() },
  { id: 'edit.deleteKeys', title: 'Delete keyframes', category: 'Edit', chord: { keys: ['Delete', 'Backspace'] }, when: (s) => !nodeTargeted(s) && keysSelected(s), unavailableHint: 'Select keyframes on the Timeline', run: (c) => c.state.deleteKeySelection() },
  { id: 'edit.copyKeyframe', title: 'Copy keyframe', category: 'Edit', chord: { mod: true, key: 'c' }, preventDefault: true, when: kfSelected, unavailableHint: 'Select a keyframe', run: (c) => c.state.copyKeyframe() },
  { id: 'edit.copyObject', title: 'Copy', category: 'Edit', chord: { mod: true, key: 'c' }, preventDefault: true, when: (s) => hasSelection(s) && !kfSelected(s), unavailableHint: 'Select an object', run: (c) => c.state.copySelected() },
  { id: 'edit.cutKeyframe', title: 'Cut keyframe', category: 'Edit', chord: { mod: true, key: 'x' }, preventDefault: true, when: kfSelected, unavailableHint: 'Select a keyframe', run: (c) => c.state.cutKeyframe() },
  { id: 'edit.cutObject', title: 'Cut', category: 'Edit', chord: { mod: true, key: 'x' }, preventDefault: true, when: (s) => hasSelection(s) && !kfSelected(s), unavailableHint: 'Select an object', run: (c) => c.state.cut() },
  { id: 'edit.pasteKeyframe', title: 'Paste keyframe', category: 'Edit', chord: { mod: true, key: 'v' }, preventDefault: true, when: (s) => !!s.keyframeClipboard && !s.keysClipboard, unavailableHint: 'Copy a keyframe first', run: (c) => c.state.pasteKeyframe() },
  { id: 'edit.pasteObject', title: 'Paste', category: 'Edit', chord: { mod: true, key: 'v' }, preventDefault: true, when: (s) => !s.keyframeClipboard && !s.keysClipboard && !!s.clipboard, unavailableHint: 'Copy an object first', run: (c) => c.state.paste() },
  { id: 'edit.deleteNode', title: 'Delete node', category: 'Edit', chord: { keys: ['Delete', 'Backspace'] }, when: nodeTargeted, unavailableHint: 'Select a path node', run: (c) => c.state.deleteSelectedNode() },
  { id: 'edit.deleteKeyframe', title: 'Delete keyframe', category: 'Edit', chord: { keys: ['Delete', 'Backspace'] }, when: (s) => !nodeTargeted(s) && kfSelected(s), unavailableHint: 'Select a keyframe', run: (c) => c.state.deleteSelectedKeyframe() },
  { id: 'edit.deleteObject', title: 'Delete', category: 'Edit', chord: { keys: ['Delete', 'Backspace'] }, when: (s) => !nodeTargeted(s) && !kfSelected(s) && !!s.selectedObjectId, unavailableHint: 'Select an object', run: (c) => c.state.deleteSelectedObject() },
  { id: 'edit.copyStyle', title: 'Copy style', category: 'Edit', chord: { mod: true, alt: true, key: 'c' }, preventDefault: true, when: vectorSelected, unavailableHint: 'Select a vector object', run: (c) => c.state.copyStyle() },
  { id: 'edit.pasteStyle', title: 'Paste style', category: 'Edit', chord: { mod: true, alt: true, key: 'v' }, preventDefault: true, when: (s) => !!s.styleClipboard && hasSelection(s), unavailableHint: 'Copy a style first', run: (c) => c.state.pasteStyle() },
  { id: 'edit.copyMotion', title: 'Copy Motion', category: 'Edit', when: (s) => !!s.selectedObjectId, unavailableHint: 'Select an object', keywords: ['copy animation', 'motion', 'tween'], run: (c) => void c.state.copyMotion() },
  { id: 'edit.pasteMotion', title: 'Paste Motion', category: 'Edit', when: (s) => !!s.motionClipboard && hasSelection(s), unavailableHint: 'Copy Motion from an object first', keywords: ['paste animation', 'motion', 'tween'], run: (c) => void c.state.pasteMotion() },
  { id: 'edit.pasteProperties', title: 'Paste Properties…', category: 'Edit', when: (s) => !!s.motionClipboard && hasSelection(s), unavailableHint: 'Copy Motion from an object first', keywords: ['paste motion special', 'paste attributes', 'position', 'scale', 'rotation', 'filters', 'eases'], run: (c) => (c.host.openPasteProperties ? c.host.openPasteProperties() : void c.state.pasteMotion({ staticValues: true })) },
  { id: 'edit.bringForward', title: 'Bring forward', category: 'Edit', chord: { mod: true, keys: [']', '}'] }, preventDefault: true, when: hasSelection, unavailableHint: 'Select an object', run: (c) => c.state.reorderSelected('forward') },
  { id: 'edit.bringToFront', title: 'Bring to front', category: 'Edit', chord: { mod: true, shift: true, keys: [']', '}'] }, preventDefault: true, when: hasSelection, unavailableHint: 'Select an object', run: (c) => c.state.reorderSelected('front') },
  { id: 'edit.sendBackward', title: 'Send backward', category: 'Edit', chord: { mod: true, keys: ['[', '{'] }, preventDefault: true, when: hasSelection, unavailableHint: 'Select an object', run: (c) => c.state.reorderSelected('backward') },
  { id: 'edit.sendToBack', title: 'Send to back', category: 'Edit', chord: { mod: true, shift: true, keys: ['[', '{'] }, preventDefault: true, when: hasSelection, unavailableHint: 'Select an object', run: (c) => c.state.reorderSelected('back') },

  // --- Arrange ---
  ...(['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom'] as const).map((edge): Command => ({
    id: `arrange.align.${edge}`,
    title: `Align ${edge}`,
    category: 'Arrange',
    when: canAlign,
    unavailableHint: 'Select 2+ objects',
    keywords: ['align'],
    run: (c) => c.state.alignSelected(edge),
  })),
  { id: 'arrange.distribute.h', title: 'Distribute horizontally', category: 'Arrange', when: canDistribute, unavailableHint: 'Select 3+ objects', run: (c) => c.state.distributeSelected('h') },
  { id: 'arrange.distribute.v', title: 'Distribute vertically', category: 'Arrange', when: canDistribute, unavailableHint: 'Select 3+ objects', run: (c) => c.state.distributeSelected('v') },
  { id: 'arrange.distributeCenters.h', title: 'Distribute horizontal centers', category: 'Arrange', when: canDistribute, unavailableHint: 'Select 3+ objects', run: (c) => c.state.distributeCentersSelected('h') },
  { id: 'arrange.distributeCenters.v', title: 'Distribute vertical centers', category: 'Arrange', when: canDistribute, unavailableHint: 'Select 3+ objects', run: (c) => c.state.distributeCentersSelected('v') },
  ...(['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom'] as const).map((edge): Command => ({
    id: `arrange.alignCanvas.${edge}`,
    title: `Align ${edge} to canvas`,
    category: 'Arrange',
    when: hasSelection,
    unavailableHint: 'Select an object',
    keywords: ['align', 'canvas', 'artboard'],
    run: (c) => c.state.alignToCanvas(edge),
  })),
  { id: 'arrange.centerOnCanvas', title: 'Center on canvas', category: 'Arrange', when: hasSelection, unavailableHint: 'Select an object', run: (c) => c.state.centerOnCanvas() },
  { id: 'arrange.group', title: 'Group', category: 'Arrange', chord: { mod: true, key: 'g' }, preventDefault: true, when: canGroup, unavailableHint: 'Select 2+ objects', run: (c) => c.state.groupSelected() },
  { id: 'arrange.ungroup', title: 'Ungroup', category: 'Arrange', chord: { mod: true, shift: true, key: 'g' }, preventDefault: true, when: canUngroup, unavailableHint: 'Select a group', run: (c) => c.state.ungroupSelected() },
  { id: 'arrange.breakApart', title: 'Break apart', category: 'Arrange', chord: { mod: true, key: 'b' }, preventDefault: true, when: hasSelection, unavailableHint: 'Select a group, symbol instance or text', keywords: ['break apart', 'explode', 'letters', 'outline text', 'convert to shapes', 'unlink symbol'], run: (c) => (c.host.breakApart ? c.host.breakApart() : c.state.breakApartSelected()) },
  { id: 'arrange.distributeToLayers', title: 'Distribute to layers', category: 'Arrange', chord: { mod: true, shift: true, key: 'd' }, preventDefault: true, when: hasSelection, unavailableHint: 'Select objects or a group', keywords: ['distribute', 'layers', 'own layer', 'split', 'rows'], run: (c) => c.state.distributeSelectedToLayers() },
  { id: 'arrange.createMask', title: 'Create mask', category: 'Arrange', chord: { mod: true, alt: true, key: 'm' }, preventDefault: true, when: canCreateMask, unavailableHint: 'Select the mask shape and the objects below it', keywords: ['mask', 'mask layer', 'reveal', 'clip', 'wipe'], run: (c) => c.state.createMask() },
  { id: 'arrange.releaseMask', title: 'Release mask', category: 'Arrange', when: canReleaseMask, unavailableHint: 'Select a mask or a masked object', keywords: ['mask', 'unmask', 'remove mask'], run: (c) => c.state.releaseMask() },
  { id: 'arrange.invertMask', title: 'Invert mask', category: 'Arrange', when: selectedIsMask, unavailableHint: 'Select a mask', keywords: ['mask', 'inverse', 'invert', 'hole', 'cut out'], run: (c) => toggleMaskInvert(c.state) },
  { id: 'arrange.lumaMask', title: 'Toggle luminance mask', category: 'Arrange', when: selectedIsMask, unavailableHint: 'Select a mask', keywords: ['mask', 'luminance', 'luma', 'brightness', 'alpha'], run: (c) => toggleLumaMask(c.state) },
  { id: 'transform.distort', title: 'Distort (drag corners)', category: 'Arrange', when: canWarp, unavailableHint: 'Select one shape', keywords: ['distort', 'free transform', 'corner pin', 'perspective', 'warp'], run: (c) => c.state.setWarpMode(c.state.warpMode === 'distort' ? null : 'distort') },
  { id: 'transform.envelope', title: 'Envelope (bend with a mesh)', category: 'Arrange', when: canWarp, unavailableHint: 'Select one shape', keywords: ['envelope', 'free transform', 'warp', 'bend', 'mesh', 'bulge'], run: (c) => c.state.setWarpMode(c.state.warpMode === 'envelope' ? null : 'envelope') },
  { id: 'transform.assetWarp', title: 'Asset Warp (bend with pins)', category: 'Arrange', when: canWarp, unavailableHint: 'Select one shape', keywords: ['asset warp', 'puppet', 'pins', 'warp', 'bend', 'deform', 'rig'], run: (c) => c.state.setWarpMode(c.state.warpMode === 'pins' ? null : 'pins') },
  { id: 'transform.bakePerspective', title: 'Bake perspective (3D rotation)', category: 'Arrange', when: canWarp, unavailableHint: 'Select one shape', keywords: ['perspective', '3d', 'bake', 'foreshorten', 'vanishing'], run: (c) => c.state.bakePerspective() },
  { id: 'arrange.toggleGuide', title: 'Toggle guide', category: 'Arrange', when: hasSelection, unavailableHint: 'Select an object', keywords: ['guide', 'guide layer', 'reference', 'trace', 'tracing', 'editor only', 'not exported'], run: (c) => c.state.toggleGuide() },
  { id: 'arrange.unmask', title: 'Unmask selected', category: 'Arrange', when: canUnmask, unavailableHint: 'Select a masked object', keywords: ['mask', 'unlink'], run: (c) => c.state.unmaskSelected() },
  // --- Effects (filters spec 2026-11-13) ---
  ...([
    ['blur', 'Add blur filter', ['blur', 'soften', 'defocus']],
    ['dropShadow', 'Add drop shadow', ['shadow', 'drop shadow', 'filter']],
    ['glow', 'Add glow', ['glow', 'outer glow', 'neon', 'filter']],
    ['adjustColor', 'Add color adjustment', ['brightness', 'contrast', 'saturation', 'hue', 'color effect', 'filter']],
    ['bevel', 'Add bevel', ['bevel', 'emboss', 'raised', 'highlight', 'filter']],
    ['gradientGlow', 'Add gradient glow', ['gradient glow', 'glow', 'ramp', 'neon', 'filter']],
    ['gradientBevel', 'Add gradient bevel', ['gradient bevel', 'bevel', 'ramp', 'metal', 'filter']],
    ['colorTransform', 'Add color transform', ['color transform', 'advanced color', 'color effect', 'tint', 'brightness', 'channel', 'filter']],
  ] as const).map(([kind, title, keywords]): Command => ({
    id: `filter.add.${kind}`,
    title,
    category: 'Effects',
    when: canAddFilter,
    unavailableHint: 'Select one unlocked object',
    keywords: [...keywords],
    run: (c) => c.state.addFilter(kind),
  })),
  { id: 'arrange.createSymbol', title: 'Create symbol', category: 'Symbols', when: canCreateSymbol, unavailableHint: 'Select an unlocked object', run: (c) => c.state.createSymbol() },
  { id: 'arrange.createButton', title: 'Convert to button', category: 'Symbols', when: canCreateSymbol, unavailableHint: 'Select an unlocked object', run: (c) => c.state.createSymbol({ button: true }) },

  // --- Boolean (base + Alt = live/animated variant, which becomes discoverable in the palette) ---
  ...(['union', 'subtract', 'intersect', 'exclude'] as const).flatMap((op, i): Command[] => {
    const letter = ['u', 's', 'i', 'e'][i];
    const Title = op[0].toUpperCase() + op.slice(1);
    return [
      // NOTE: Ctrl+Shift+I (Intersect) is the browser DevTools toggle on Windows/Linux — the OS eats
      // it before the page sees it, so its shortcut is shadowed there; the palette entry is the fallback.
      { id: `boolean.${op}`, title: Title, category: 'Boolean', chord: { mod: true, shift: true, key: letter }, preventDefault: true, when: canBool, unavailableHint: 'Select 2+ shapes', run: (c) => c.state.booleanOp(op, { live: false }) },
      { id: `boolean.${op}.live`, title: `${Title} (animated)`, category: 'Boolean', chord: { mod: true, shift: true, alt: true, key: letter }, preventDefault: true, when: canBool, unavailableHint: 'Select 2+ shapes', keywords: ['live'], run: (c) => c.state.booleanOp(op, { live: true }) },
    ];
  }),

  // --- Path (M6 outline-stroke) ---
  { id: 'path.traceBitmap', title: 'Trace Bitmap…', category: 'Path', when: canTraceBitmap, unavailableHint: 'Select one picture', keywords: ['trace', 'bitmap', 'vectorize', 'image', 'picture', 'raster', 'convert'], run: (c) => c.state.requestTraceBitmap() },
  { id: 'edit.find', title: 'Find and replace', category: 'Edit', chord: { mod: true, key: 'f' }, preventDefault: true, keywords: ['find', 'search', 'replace', 'text', 'font', 'color', 'colour', 'rename'], run: (c) => c.state.openFind() },
  { id: 'edit.findNext', title: 'Find next', category: 'Edit', chord: { key: 'F3' }, preventDefault: true, when: (s) => s.find.query.find !== '', unavailableHint: 'Search with Find and replace first', keywords: ['find', 'search', 'next'], run: (c) => c.state.findNext(1) },
  { id: 'edit.findPrevious', title: 'Find previous', category: 'Edit', chord: { shift: true, key: 'F3' }, preventDefault: true, when: (s) => s.find.query.find !== '', unavailableHint: 'Search with Find and replace first', keywords: ['find', 'search', 'previous'], run: (c) => c.state.findNext(-1) },
  { id: 'edit.addSwatch', title: 'Add fill color to swatches', category: 'Edit', when: vectorSelected, unavailableHint: 'Select a shape', keywords: ['swatch', 'palette', 'color', 'colour', 'save'], run: (c) => { c.state.addSwatch(); } },
  { id: 'shape.smooth', title: 'Smooth', category: 'Shape', when: canModifyShape, unavailableHint: 'Select a shape drawn with paths', keywords: ['modify shape', 'smooth', 'round', 'soften corners'], run: (c) => void c.state.modifyShape({ kind: 'smooth' }) },
  { id: 'shape.straighten', title: 'Straighten', category: 'Shape', when: canModifyShape, unavailableHint: 'Select a shape drawn with paths', keywords: ['modify shape', 'straighten', 'straight', 'recognize shapes'], run: (c) => void c.state.modifyShape({ kind: 'straighten' }) },
  { id: 'shape.optimize', title: 'Optimize Curves…', category: 'Shape', chord: { mod: true, alt: true, shift: true, key: 'c' }, preventDefault: true, when: canModifyShape, unavailableHint: 'Select a shape drawn with paths', keywords: ['modify shape', 'optimize', 'simplify', 'fewer points', 'reduce nodes'], run: (c) => (c.host.openShapeDialog ? c.host.openShapeDialog('optimize') : void c.state.modifyShape({ kind: 'optimize' })) },
  { id: 'shape.expand', title: 'Expand Fill…', category: 'Shape', when: canModifyShape, unavailableHint: 'Select a shape drawn with paths', keywords: ['modify shape', 'expand', 'inset', 'grow', 'shrink', 'offset'], run: (c) => (c.host.openShapeDialog ? c.host.openShapeDialog('expand') : void c.state.modifyShape({ kind: 'expand', distance: 4 })) },
  { id: 'shape.soften', title: 'Soften Fill Edges…', category: 'Shape', when: canModifyShape, unavailableHint: 'Select a closed shape drawn with paths', keywords: ['modify shape', 'soften', 'feather', 'blur edges', 'glow'], run: (c) => (c.host.openShapeDialog ? c.host.openShapeDialog('soften') : void c.state.softenFillEdges({ distance: 4, steps: 4 })) },
  { id: 'path.outlineStroke', title: 'Outline stroke', category: 'Path', when: canOutlineStroke, unavailableHint: 'Select a path with a stroke', run: (c) => c.state.outlineStroke() },

  // --- Path (art-tools #7 Shape Builder) --- toggle: enter when eligible, exit when already active
  // (the `when` ORs in the live flag so the command stays available to EXIT even off its own entry
  // gate — mirrors the design doc's "the command again (toggle)" exit path).
  { id: 'path.shapeBuilder', title: 'Shape Builder', category: 'Path', when: (s) => canShapeBuilder(s) || !!s.shapeBuilder, unavailableHint: 'Select 2-6 plain closed shapes', run: (c) => toggleShapeBuilder(c.state) },

  // --- Path (art-tools #9 Blend) ---
  { id: 'path.blend', title: 'Blend', category: 'Path', when: canBlend, unavailableHint: 'Select 2 vector paths', run: (c) => c.state.blendSelected(3) },

  // --- Animation ---
  { id: 'anim.playPause', title: 'Play / pause', category: 'Animation', chord: { key: ' ', anyMod: true }, preventDefault: true, run: (c) => c.state.setPlaying(!c.state.playing) },
  { id: 'anim.stepBack', title: 'Previous frame', category: 'Animation', chord: { key: ',' }, run: (c) => c.state.stepFrame(-1) },
  { id: 'anim.addMarker', title: 'Add marker at playhead', category: 'Animation', when: (s) => selectActiveAssetId(s) == null, unavailableHint: 'Leave the symbol first', keywords: ['marker', 'label', 'cue', 'beat', 'bookmark', 'note'], run: (c) => { c.state.addMarker(); } },
  { id: 'anim.stepFwd', title: 'Next frame', category: 'Animation', chord: { key: '.' }, run: (c) => c.state.stepFrame(1) },
  // --- Frame-by-frame (spec 2026-11-07) --- Flash's F-keys. preventDefault even when unavailable
  // (the keymap's "owned chord" fallback): F5 would otherwise RELOAD the page and drop unsaved work.
  { id: 'anim.newFrameLayer', title: 'New frame-by-frame layer', category: 'Animation', keywords: ['frame by frame', 'flipbook', 'cel', 'layer'], run: (c) => c.state.newFrameLayer() },
  { id: 'anim.convertToFrameLayer', title: 'Convert to frame-by-frame layer', category: 'Animation', when: hasSelection, unavailableHint: 'Select objects', keywords: ['frame by frame', 'flipbook', 'cel', 'layer'], run: (c) => c.state.convertToFrameLayer() },
  { id: 'anim.convertTweenToFrames', title: 'Convert tween to frame-by-frame', category: 'Animation', when: canConvertTweenToFrames, unavailableHint: 'Select an animated object', keywords: ['frame by frame', 'bake', 'flipbook', 'keys', 'tween', 'convert'], run: (c) => c.state.convertTweenToFrames(1) },
  { id: 'anim.convertTweenToFramesTwos', title: 'Convert tween to frame-by-frame on twos', category: 'Animation', when: canConvertTweenToFrames, unavailableHint: 'Select an animated object', keywords: ['frame by frame', 'bake', 'twos', 'every other frame', 'tween', 'convert'], run: (c) => c.state.convertTweenToFrames(2) },
  { id: 'anim.insertKeyframe', title: 'Insert keyframe (copy drawing)', category: 'Animation', chord: { key: 'F6' }, preventDefault: true, when: hasFrameLayerTarget, unavailableHint: 'Select a frame-by-frame layer', keywords: ['frame by frame', 'F6'], run: (c) => c.state.insertFrameKeyframe() },
  { id: 'anim.insertBlankKeyframe', title: 'Insert blank keyframe', category: 'Animation', chord: { key: 'F7' }, preventDefault: true, when: hasFrameLayerTarget, unavailableHint: 'Select a frame-by-frame layer', keywords: ['frame by frame', 'F7', 'empty'], run: (c) => c.state.insertBlankFrameKeyframe() },
  { id: 'anim.insertFrame', title: 'Insert frame (hold drawing)', category: 'Animation', chord: { key: 'F5' }, preventDefault: true, when: hasFrameLayerTarget, unavailableHint: 'Select a frame-by-frame layer', keywords: ['frame by frame', 'F5', 'extend', 'hold'], run: (c) => c.state.insertFrames(1) },
  { id: 'anim.removeFrame', title: 'Remove frame', category: 'Animation', chord: { shift: true, key: 'F5' }, preventDefault: true, when: hasFrameLayerTarget, unavailableHint: 'Select a frame-by-frame layer', keywords: ['frame by frame', 'F5', 'shorten'], run: (c) => c.state.removeFrames(1) },
  { id: 'anim.clearKeyframe', title: 'Clear keyframe', category: 'Animation', chord: { shift: true, key: 'F6' }, preventDefault: true, when: hasFrameLayerTarget, unavailableHint: 'Select a frame-by-frame layer', keywords: ['frame by frame', 'F6', 'delete'], run: (c) => c.state.clearFrameKeyframe() },
  { id: 'anim.createShapeTween', title: 'Create shape tween', category: 'Animation', when: hasFrameLayerTarget, unavailableHint: 'Select a frame-by-frame layer', keywords: ['frame by frame', 'morph', 'tween', 'update', 'shape'], run: (c) => c.state.createShapeTween() },
  { id: 'anim.removeShapeTween', title: 'Remove shape tween', category: 'Animation', when: hasShapeTweenAtPlayhead, unavailableHint: 'Put the playhead on a shape tween', keywords: ['frame by frame', 'morph', 'tween'], run: (c) => c.state.removeShapeTween() },
  { id: 'anim.addShapeHint', title: 'Add shape hint', category: 'Animation', chord: { mod: true, shift: true, keys: ['h', 'H'] }, preventDefault: true, when: canAddShapeHint, unavailableHint: 'Put the playhead on a shape tween (at most 26 hints)', keywords: ['morph', 'tween', 'hint', 'correspond', 'twist'], run: (c) => c.state.addShapeHint() },
  { id: 'anim.reverseKeyframes', title: 'Reverse keyframes', category: 'Animation', when: keysSelected, unavailableHint: 'Select keyframes on the Timeline (drag across them)', keywords: ['reverse', 'backwards', 'flip', 'keys'], run: (c) => c.state.reverseKeySelection() },
  { id: 'anim.removeShapeHints', title: 'Remove all shape hints', category: 'Animation', when: hasShapeHintsAtPlayhead, unavailableHint: 'Put the playhead on a shape tween that has hints', keywords: ['morph', 'tween', 'hint'], run: (c) => c.state.removeShapeHints() },
  { id: 'anim.attachToBone', title: 'Attach to bone', category: 'Animation', when: canAttachToBone, unavailableHint: 'Select a bone and the drawings to attach', keywords: ['bone', 'armature', 'rig', 'bind', 'IK'], run: (c) => attachSelectedToBone(c.state) },
  { id: 'anim.bindSkin', title: 'Bind to bones (skin)', category: 'Animation', when: canBindSkin, unavailableHint: 'Select one drawing and the bones that should bend it', keywords: ['bone', 'skin', 'armature', 'bend', 'shape armature', 'rig'], run: (c) => bindSelectedSkin(c.state) },
  { id: 'anim.unbindSkin', title: 'Unbind from bones', category: 'Animation', when: canUnbindSkin, unavailableHint: 'Select a skinned drawing', keywords: ['bone', 'skin', 'unbind'], run: (c) => { for (const id of c.state.selectedObjectIds) c.state.unbindSkin(id); } },
  { id: 'anim.detachFromBone', title: 'Detach from bone', category: 'Animation', when: canDetachFromBone, unavailableHint: 'Select drawings attached to a bone', keywords: ['bone', 'armature', 'rig', 'unbind'], run: (c) => c.state.detachFromBone(c.state.selectedObjectIds) },
  { id: 'anim.prevFrameKey', title: 'Previous keyframe (frame layer)', category: 'Animation', when: hasFrameLayerTarget, unavailableHint: 'Select a frame-by-frame layer', keywords: ['frame by frame', 'jump'], run: (c) => c.state.stepFrameKey(-1) },
  { id: 'anim.nextFrameKey', title: 'Next keyframe (frame layer)', category: 'Animation', when: hasFrameLayerTarget, unavailableHint: 'Select a frame-by-frame layer', keywords: ['frame by frame', 'jump'], run: (c) => c.state.stepFrameKey(1) },
  { id: 'anim.toggleAutoKey', title: 'Toggle auto-key', category: 'Animation', run: (c) => c.state.toggleAutoKey() },
  ...([['ArrowLeft', -1, 0], ['ArrowRight', 1, 0], ['ArrowUp', 0, -1], ['ArrowDown', 0, 1]] as const).map(
    ([k, dx, dy]): Command => ({
      id: `anim.nudge.${k}`,
      title: `Nudge ${k.replace('Arrow', '').toLowerCase()}`,
      category: 'Animation',
      // anyMod: arrows dispatched on key alone in the old keymap — so Alt/Cmd+Arrow still nudges and
      // still blocks the browser back-navigation gesture. Shift = 10px step (read from the event).
      chord: { key: k, anyMod: true },
      preventDefault: true,
      when: hasSelection,
      unavailableHint: 'Select an object',
      keywords: ['move', 'arrow'],
      run: (c, e) => {
        const step = e?.shiftKey ? 10 : 1;
        c.state.nudgeSelected(dx * step, dy * step);
      },
    }),
  ),

  // --- View ---
  { id: 'view.onionSkin', title: 'Toggle onion skin', category: 'View', chord: { key: 'o', ignoreShift: true }, run: (c) => c.state.toggleOnionSkin() },
  { id: 'view.resetRotation', title: 'Reset view rotation', category: 'View', when: (s) => s.viewRotation !== 0, unavailableHint: 'The view is not rotated', keywords: ['rotate view', 'straighten view', 'rotation tool', 'canvas rotation'], run: (c) => c.state.setViewRotation(0) },
  { id: 'view.captions', title: 'Toggle captions', category: 'View', run: (c) => c.state.toggleCaptions(), keywords: ['captions', 'subtitles', 'cc'] },
  { id: 'view.playRange', title: 'Toggle loop playback range', category: 'View', run: (c) => c.state.setPlayRange(!c.state.playRange), keywords: ['loop playback', 'play range', 'loop range', 'repeat section', 'in out points'] },
  { id: 'view.frameThumbnails', title: 'Toggle frame thumbnails', category: 'View', run: (c) => c.state.toggleFrameThumbnails(), keywords: ['timeline preview', 'thumbnails', 'frame preview', 'cell pictures'] },
  { id: 'view.editMultipleFrames', title: 'Toggle edit multiple frames', category: 'View', run: (c) => c.state.setEditMultipleFrames(!c.state.multiFrame), keywords: ['multi-frame', 'multiple frames', 'frame by frame', 'move all frames', 'onion'] },
  { id: 'edit.selectFramesInRange', title: 'Select drawings in all frames', category: 'Edit', when: (s) => !!s.multiFrame, unavailableHint: 'Turn on Edit multiple frames', keywords: ['select all', 'frames', 'frame by frame', 'multi-frame'], run: (c) => c.state.selectFramesInRange() },
  { id: 'view.snap', title: 'Toggle snapping', category: 'View', run: (c) => c.state.toggleSnap() },
  { id: 'view.grid', title: 'Toggle grid', category: 'View', run: (c) => c.state.toggleGrid() },
  // Rulers and guides (spec 2026-11-19-rulers-guides).
  { id: 'view.rulers', title: 'Toggle rulers', category: 'View', chord: { mod: true, alt: true, shift: true, key: 'r' }, preventDefault: true, keywords: ['ruler', 'guides', 'measure'], run: (c) => c.state.toggleRulers() },
  { id: 'view.guides', title: 'Toggle guides', category: 'View', chord: { mod: true, key: ';' }, preventDefault: true, keywords: ['guide', 'ruler', 'snap', 'lines'], run: (c) => c.state.toggleGuides() },
  { id: 'view.lockGuides', title: 'Lock guides', category: 'View', keywords: ['guide', 'ruler', 'lock', 'unlock'], run: (c) => c.state.toggleGuidesLocked() },
  { id: 'view.clearGuides', title: 'Clear guides', category: 'View', when: (s) => !!s.history.present.guides?.length, unavailableHint: 'Drag a guide out of a ruler first', keywords: ['guide', 'ruler', 'remove', 'delete'], run: (c) => c.state.clearGuides() },
  { id: 'view.timelineZoomIn', title: 'Zoom timeline in', category: 'View', keywords: ['timeline', 'zoom', 'frames', 'wider'], run: (c) => c.state.stepTimelineZoom(1) },
  { id: 'view.timelineZoomOut', title: 'Zoom timeline out', category: 'View', keywords: ['timeline', 'zoom', 'frames', 'narrower'], run: (c) => c.state.stepTimelineZoom(-1) },
  { id: 'view.timelineZoomReset', title: 'Reset timeline zoom', category: 'View', keywords: ['timeline', 'zoom', '100%'], run: (c) => c.state.setTimelineZoom(1) },
  // Workspaces (roadmap 20): show / hide each panel, the layout dialog, back to the default.
  ...PANEL_IDS.map((id): Command => ({
    id: `window.panel.${id}`,
    title: `Show or hide ${PANEL_TITLES[id]}`,
    category: 'Window',
    keywords: ['workspace', 'window', 'dock', 'hide', 'show', PANEL_TITLES[id].toLowerCase()],
    run: (c) => c.state.togglePanel(id),
  })),
  ...WORKSPACE_PRESETS.map((p): Command => ({
    id: `window.preset.${p.id}`,
    title: `${p.name} workspace`,
    category: 'Window',
    keywords: ['workspace', 'layout', 'preset', p.id],
    run: (c) => c.state.applyWorkspacePreset(p.id),
  })),
  { id: 'window.workspace', title: 'Workspace…', category: 'Window', keywords: ['workspace', 'layout', 'panels', 'arrange panels', 'dock', 'move panel'], run: (c) => c.host.openWorkspace?.() },
  { id: 'window.resetWorkspace', title: 'Reset workspace', category: 'Window', when: (s) => JSON.stringify(s.workspace) !== JSON.stringify(DEFAULT_WORKSPACE), unavailableHint: 'The workspace is already the default', keywords: ['workspace', 'layout', 'default', 'restore panels'], run: (c) => c.state.resetWorkspace() },
  { id: 'shape.decoFill', title: 'Deco Fill…', category: 'Shape', keywords: ['deco', 'pattern', 'grid', 'brick', 'tile', 'vine', 'leaves', 'flowers', 'fill', 'decorate'], run: (c) => c.host.openDecoFill?.() },
  { id: 'view.codeSnippets', title: 'Code Snippets…', category: 'View', keywords: ['snippets', 'actions', 'behaviors', 'script', 'interactivity', 'drag', 'timer', 'movie clip'], run: (c) => c.host.openCodeSnippets?.() },
  { id: 'view.outline', title: 'Toggle Outline panel', category: 'View', keywords: ['outline', 'explorer', 'movie explorer', 'tree', 'document', 'navigator'], run: (c) => c.state.toggleOutlinePanel() },
  { id: 'view.history', title: 'Toggle History panel', category: 'View', keywords: ['history', 'undo', 'redo', 'steps', 'revert'], run: (c) => c.state.toggleHistoryPanel() },
  { id: 'view.graphEditor', title: 'Toggle motion editor graph', category: 'View', keywords: ['graph', 'curves', 'motion', 'easing', 'bezier', 'value', 'timeline'], run: (c) => c.state.toggleGraphEditor() },
  { id: 'view.frame', title: 'Toggle stage frame', category: 'View', keywords: ['artboard', 'bounds', 'stage', 'size'], run: (c) => c.state.toggleFrame() },
  { id: 'view.commandPalette', title: 'Command palette', category: 'View', chord: { mod: true, key: 'k' }, preventDefault: true, run: (c) => c.host.openPalette() },
  { id: 'view.shortcuts', title: 'Keyboard shortcuts', category: 'View', chord: { shift: true, key: '?' }, run: (c) => c.host.openShortcuts() },
  { id: 'help.about', title: 'About Savig', category: 'View', keywords: ['help', 'version', 'format', 'semver'], run: (c) => c.host.openAbout() },
  { id: 'help.gettingStarted', title: 'Getting started', category: 'View', keywords: ['help', 'onboarding', 'checklist', 'tutorial'], run: (c) => c.host.openGettingStarted() },

  // --- File ---
  { id: 'file.new', title: 'New project', category: 'File', keywords: ['document', 'tab'], run: (c) => c.host.newProject() },
  { id: 'file.newTab', title: 'New tab', category: 'File', keywords: ['document', 'tab', 'new', 'untitled', 'window'], run: (c) => c.state.newDocumentTab() },
  { id: 'file.closeTab', title: 'Close tab', category: 'File', keywords: ['document', 'tab', 'close'], run: (c) => c.host.closeDocumentTab?.() },
  { id: 'file.nextTab', title: 'Next tab', category: 'File', keywords: ['document', 'tab', 'switch'], when: (s) => s.documentTabs.length > 1, run: (c) => c.state.cycleDocumentTab(1) },
  { id: 'file.previousTab', title: 'Previous tab', category: 'File', keywords: ['document', 'tab', 'switch'], when: (s) => s.documentTabs.length > 1, run: (c) => c.state.cycleDocumentTab(-1) },
  { id: 'file.templates', title: 'New from template…', category: 'File', keywords: ['gallery', 'example'], run: (c) => c.host.openTemplates() },
  { id: 'file.open', title: 'Open project…', category: 'File', keywords: ['document', 'tab', 'file'], run: (c) => c.host.openProject() },
  { id: 'file.save', title: 'Save project', category: 'File', chord: { mod: true, key: 's' }, preventDefault: true, run: (c) => c.host.saveProject() },
  { id: 'file.saveAs', title: 'Save project as…', category: 'File', keywords: ['copy', 'rename', 'duplicate'], chord: { mod: true, alt: true, key: 's' }, preventDefault: true, run: (c) => c.host.saveProjectAs() },
  { id: 'file.export', title: 'Export bundle (.zip)…', category: 'File', keywords: ['export', 'zip', 'bundle'], run: (c) => c.host.exportProject() },
  { id: 'file.exportSvg', title: 'Export SVG snapshot', category: 'File', keywords: ['export', 'svg', 'vector', 'still'], run: (c) => c.host.exportSvg() },
  { id: 'file.exportAnimatedSvg', title: 'Export animated SVG', category: 'File', keywords: ['export', 'svg', 'animated', 'smil', 'animation'], run: (c) => c.host.exportAnimatedSvg() },
  { id: 'file.exportCssSvg', title: 'Export CSS-animated SVG', category: 'File', keywords: ['export', 'svg', 'css', 'keyframes', 'animated', 'animation', 'no smil'], run: (c) => c.host.exportCssSvg() },
  { id: 'file.importCaptions', title: 'Import Captions…', category: 'File', keywords: ['import', 'captions', 'subtitles', 'srt', 'vtt', 'webvtt', 'accessibility'], run: (c) => c.host.importCaptions?.() },
  { id: 'file.removeCaptions', title: 'Remove Captions', category: 'File', when: (s) => (s.history.present.captions?.length ?? 0) > 0, unavailableHint: 'The document has no captions', keywords: ['captions', 'subtitles', 'delete'], run: (c) => c.state.removeCaptionTrack() },
  { id: 'file.importPhotoshop', title: 'Import Photoshop…', category: 'File', keywords: ['import', 'photoshop', 'psd', 'psb', 'layers', 'adobe'], run: (c) => c.host.importPhotoshop?.() },
  { id: 'file.importLottie', title: 'Import Lottie…', category: 'File', keywords: ['import', 'lottie', 'bodymovin', 'dotlottie', 'json', 'animation', 'after effects'], run: (c) => c.host.importLottie?.() },
  { id: 'file.exportLottie', title: 'Export Lottie JSON', category: 'File', keywords: ['export', 'lottie', 'bodymovin', 'json', 'ios', 'android', 'animation'], run: (c) => c.host.exportLottie() },
  { id: 'file.exportVideo', title: 'Export Video…', category: 'File', keywords: ['export', 'video', 'mp4', 'webm', 'movie', 'ffmpeg'], run: (c) => c.host.openExportVideo() },
  { id: 'file.exportGif', title: 'Export GIF…', category: 'File', keywords: ['export', 'gif', 'animated', 'loop', 'image'], run: (c) => c.host.openExportVideo({ format: 'gif' }) },
  { id: 'file.exportApng', title: 'Export Animated PNG (APNG)…', category: 'File', keywords: ['export', 'apng', 'png', 'animated', 'lossless', 'transparent', 'image'], run: (c) => c.host.openExportVideo({ format: 'apng' }) },
  { id: 'file.exportWebp', title: 'Export Animated WebP…', category: 'File', keywords: ['export', 'webp', 'animated', 'lossless', 'transparent', 'image'], run: (c) => c.host.openExportVideo({ format: 'webp' }) },
  { id: 'file.exportHtml', title: 'Export HTML (Publish Settings)…', category: 'File', keywords: ['export', 'html', 'publish', 'settings', 'web', 'page', 'bundle', 'autoplay', 'preloader', 'responsive'], run: (c) => c.host.openExportVideo({ format: 'html' }) },
  { id: 'file.exportFrames', title: 'Export Frame Sequence…', category: 'File', keywords: ['export', 'frames', 'sequence', 'png', 'jpeg', 'jpg', 'svg', 'images', 'folder', 'zip'], run: (c) => c.host.openExportVideo({ format: 'frames' }) },
  { id: 'file.exportTextureAtlas', title: 'Export Texture Atlas…', category: 'File', when: (s) => s.history.present.assets.some((a) => a.kind === 'symbol'), unavailableHint: 'Convert something to a symbol first', keywords: ['export', 'texture', 'atlas', 'symbols', 'sprite', 'packed', 'trim', 'png', 'json', 'game', 'phaser', 'pixi', 'texturepacker'], run: (c) => c.host.openTextureAtlas?.() },
  { id: 'file.exportSpriteSheet', title: 'Export Sprite Sheet…', category: 'File', keywords: ['export', 'sprite', 'sheet', 'atlas', 'png', 'json', 'game', 'phaser', 'pixi'], run: (c) => c.host.openExportVideo({ format: 'sprites' }) },

  // --- Cloud (M10) — hidden entirely (palette + keymap) unless the host has a cloud backend
  // configured; see capabilities.ts. Palette-only: no chord.
  { id: 'file.saveToCloud', title: 'Save to Cloud', category: 'File', keywords: ['cloud', 'sync', 'save', 'upload'], visible: cloudVisible, run: (c) => c.host.saveToCloud() },
  { id: 'file.openFromCloud', title: 'Open from Cloud…', category: 'File', keywords: ['cloud', 'open', 'projects', 'sync'], visible: cloudVisible, run: (c) => c.host.openCloudProjects() },
  // --- Motion presets (spec 2026-11-15-motion-presets): one palette entry per built-in preset ---
  ...BUILTIN_MOTION_PRESETS.map(
    (p): Command => ({
      id: `animation.preset.${p.id}`,
      title: `Motion preset: ${p.name}`,
      category: 'Animation',
      keywords: ['preset', 'motion', 'animate', p.category, ...p.name.toLowerCase().split(' ')],
      when: hasSelection,
      unavailableHint: 'Select an object',
      run: (c) => {
        c.state.applyMotionPreset(p.id);
      },
    }),
  ),
  { id: 'account.signInOut', title: 'Cloud Account…', category: 'File', keywords: ['cloud', 'account', 'sign in', 'sign out', 'login', 'logout'], visible: cloudVisible, run: (c) => c.host.openCloudAccount() },
];

/** First registry command that is VISIBLE, whose chord matches the event, AND whose `when` (if
 *  any) passes. An invisible command (see `Command.visible`) must never fire from a shortcut. */
export function findMatchingCommand(state: EditorState, e: KeyEvent): Command | undefined {
  return COMMANDS.find(
    (c) => (!c.visible || c.visible()) && !!c.chord && chordMatches(c.chord, e) && (!c.when || c.when(state)),
  );
}
