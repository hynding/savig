/** `@savig/core` — the headless, store-free authoring surface for agents / SDK / MCP / CLI.
 *
 * Pure functions over `Project` (the engine document); no React, no Zustand, no DOM. The editor's
 * Zustand store wraps the same engine for humans; this is the programmatic API. See the
 * M5 (Agent Authoring) design spec. v1 = slice 1: id-addressed builders + describe + validate. */
export { createIdFactory } from './ids';
export { groupObjects, ungroupObjects, createSymbol, placeInstance, withSymbol, type CreateSymbolOpts } from './groups';
export { findObjects, renameObject, updateObject, setStyle, duplicateObjects, arrangeObject, type ObjectRow, type FindQuery, type ObjectPatch, type StylePatch } from './objects';
export { addRect, addEllipse, addPath, addText, setKeyframe, setTrim, setTrimKeyframe, setRepeat, setBaseTransform, setAnchor, removeObjects, outlineStrokePath, blendPaths, addAudioTrack, addAudioClip, setClipFades, setTrackEffect, addBehavior, updateBehavior, removeBehavior, setVariable, removeVariable } from './build';
export { describeProject } from './describe';
export { validateProject, type ValidationIssue } from './validate';
export {
  compileShort,
  decompileProject,
  addShortObjects,
  type ShortGroup,
  type ShortInstance,
  type ShortSymbol,
  type ShortMarker,
  type ShortDoc,
  type ShortObject,
  type ShortShape,
  type ShortFrames,
  type ShortTween,
  type ShortRect,
  type ShortEllipse,
  type ShortPath,
  type ShortText,
  type ShortImage,
  type ShortAnimate,
  type ShortKeyframe,
  type ShortCamera,
  type ShortTrim,
  type ShortAudio,
  type ShortAudioClip,
  type ShortBehavior,
  type ShortInteractions,
} from './dsl';
export { fadeIn, fadeOut, moveTo, scaleTo, rotateTo, spin, pulse, drawOn, stagger, motionPreset, saveMotionPreset, exportPresetPack, importPresetPack, type TimingOpts } from './macros';
export { BUILTIN_MOTION_PRESETS, type MotionPreset } from '@savig/engine';
export { setCamera, setCameraKeyframe, panTo, zoomTo, kenBurns } from './camera';
export { addFrameLayer, putInFrameKey, frameKeyAtTime, addFrameKey, insertFrames, removeFrames, clearFrameKey, flipbook, shapeTween, removeShapeTween, type FrameLayerOpts } from './frames';
export { createMask, releaseMask, unmask, reveal, setMaskStyle, type MaskStyleOpts, type RevealOpts, type RevealStyle, type RevealFrom } from './masks';
export { addFilter, setFilter, removeFilter, setFilterKeyframe, animateFilter, listFilterPresets, applyFilterPresetTo, filterPresetOf, filterPresetPack, readFilterPresets, type FilterSpec } from './filters';
export { addImage, addImageSequence, addVideoReference, setGuide, type ImageOpts, type ImageSequenceInput, type VideoReferenceInput } from './images';
export { setBlendMode } from './blend';
export { setDepth, type DepthInput } from './cameraDepth';
export { setParentLayer, parentLayers, type ParentLayerOptions } from './layerParent';
export { listLibrary, deleteUnusedItems, duplicateSymbol, newSymbol, replaceBitmap, setBitmapSmoothing, swapBitmap, importLibraryFrom, type LibraryItemInfo, type ListLibraryOpts } from './library';
export { convertToFrames, resolveEasing, saveEase, deleteEase, listEases } from './timelineAgents';
export { setPublishSettings, publishSettingsOf, describePublish, type HtmlPublishPatch } from './publish';
export { createButton, setSymbolButton, setButtonStates, type CreateButtonOpts } from './buttons';
export { setClipSound, addSymbolSound, removeSymbolSound, setButtonSound, type SoundOpts } from './sound';
export { modifyShape, smoothShape, straightenShape, optimizeShape, expandFill, softenFillEdges, applyStroke } from './shape';
export { copyMotion, pasteMotion, transferMotion, type PasteMotionOptions } from './motion';
export { setAccessibility, type AccessibilityPatch } from './a11y';
export { addCaptions, removeCaptions, type AddCaptionsOptions } from './captions';
export { setSymbolScale9, symbolContentBox } from './scale9';
export { addGuide, setGuides, clearGuides } from './guides';
export { createLibraryFolder, renameLibraryFolder, deleteLibraryFolder, moveToLibraryFolder } from './libraryFolders';
export { addSwatch, editSwatch, applySwatch } from './swatches';
export { spray } from './spray';
export { pencilPath, type PencilInput } from './pencil';
export { brushPath, brushSymmetric, setFillPicture, type BrushInput, type BrushSymmetryInput } from './painting';
export { decoFill, type DecoFillInput } from './deco';
export { addPin, movePin, removePin, paintSkinWeights, setSkinWeights, getSkinWeights } from './warpAgents';
export { breakApart, distributeToLayers, type SceneEditReport } from './breakApart';
export { transformFrames, type TransformFramesInput } from './multiFrame';
export type { SprayInput } from './spray';
export { lipSync, parseWav, wavLevels, wavVowels } from './lipSync';
export type { LipSyncInput, LipSyncResult } from './lipSync';
export { setSkew, type SkewInput } from './skew';
export { setRotation3D, bakePerspective, type Rotation3DInput } from './rotation3d';
export { setWidthProfile } from './width';
export { setStrokeBrush, type StrokeBrushInput } from './strokeBrush';
export { cutRegion } from './lasso';
export { warpShape, type WarpInput } from './warp';
export { setCameraModifier, setModifier, type ModifierInput } from './modifiers';
export { paintBucket, erase, type PaintBucketOpts, type PaintBucketResult, type EraseOpts, type EraseResult } from './paintBucket';
export { addBone, attachToBone, poseIK, setBoneRotation, setBoneSpring, bindSkin, unbindSkin, type BoneOpts, type SpringOpts } from './bones';
export { bakeProjectSprings } from '@savig/engine';
export { templates, getTemplate, type Template } from './templates';
// Lottie JSON (spec 2026-11-15-lottie-export): pure, so it lives here rather than in core/node.
export { exportLottie, type LottieAnimation, type LottieExportResult } from '@savig/services';
export { openLottie, importLottieInto, type ImportLottieOpts } from './lottie';
export { openAnimate, importAnimateInto, type ImportAnimateOpts, type AnimateSource } from './animate';
export { openPsd, importPsdInto, type ImportPsdOpts } from './psd';
export { addDataTable, setDataTable, setDriver, bindDataDriver, bindAudioDriver, unbindDriver, type DataTableInput, type DataDriverInput, type AudioDriverInput, type DriverShaping } from './drivers';

export { addScene, removeScene, reorderScene, setSceneDuration, setSceneTransition, withScene, isolateScene } from './scenes';

// Re-export the engine's project constructor + core types so a caller imports everything from here.
export { createProject } from '@savig/engine';
export type { Project, SceneObject, PathData, VectorStyle, AnimatableProperty, Easing, Transform2D, RepeatSpec } from '@savig/engine';
export { setTextAnimation, type TextAnimationInput } from './textAnimator';
export { bakeTextBreaks, setTextField, setTextStyle, type TextLayoutInput, type TextStyleInput } from './richText';
export { findInDocument, replaceInDocument, documentOutline, documentOutlineText, type ReplaceSummary } from './workflow';
export {
  pathFromSvg, twoLinkIK, buildCharacter, blinkKeys, walkCycleKeys, bounceInKeys, textToVisemes, lipSyncTextKeys,
  type CharacterJoint, type CharacterRig, type JointPose, type CharacterKey, type BuildCharacterOpts, type WalkJoints, type Viseme,
} from './character';
export {
  setObjectNotes, setDocumentNotes, setSceneNotes, listMarkers, addMarker, updateMarker, removeMarker, markerTime,
  type NotesPatch,
} from './notes';
export { stripAuthoringNotes, type TimeMarker } from '@savig/engine';
export { addCodeSnippet, codeSnippetList, symbolFrameLabels } from './snippets';
