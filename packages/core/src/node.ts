// @savig/core/node — Node-only rasterization surface (native deps).
export { renderFrameSvg, renderFramePng, renderFrameRgba, renderThumbnail, renderFrames, regionViewBox, type RasterOpts, type Region } from './node/render';
export { renderContactSheet, contactSheetTimes, CONTACT_SHEET_MAX, type ContactSheet, type ContactSheetOpts } from './node/contactSheet';
export { renderGif, type GifOpts } from './node/gif';
export { renderSpriteSheet, encodePng, type SpriteSheetRenderOpts, type SpriteSheetRender } from './node/spriteSheet';
export { renderTextureAtlas, resolveAtlasSymbols, type TextureAtlasRenderOpts, type TextureAtlasRender } from './node/textureAtlas';
export { renderAnimatedSvgNode, renderCssSvgNode } from './node/animatedSvg';
export { decodeImageAsset, magicWandObject, traceImageObject, TRACE_MAX_SIDE, type MagicWandInput } from './node/trace';
export { migrateFile, type MigrateFileOptions, type MigrateFileResult } from './node/migrateFile';
export { installNodeTextMetrics, resvgCharStarts, resvgOutline, pathDToRings } from './node/textMetrics';
export { renderAnimatedImage, renderFrameSequence, NODE_ANIMATED_IMAGE_MAX_FPS, NODE_ANIMATED_IMAGE_MAX_WIDTH, NODE_ANIMATED_IMAGE_MAX_FRAMES, type AnimatedImageFormat, type AnimatedImageOpts, type AnimatedImageRender, type FrameSequenceRenderOpts, type FrameSequenceRender } from './node/animatedImage';
export { decodeVideo, findFfmpeg, wavSeconds, type DecodedVideo } from './node/video';
export { renderVideo, NODE_VIDEO_MAX_FRAMES, VIDEO_FORMATS, type NodeVideoOpts, type NodeVideoRender } from './node/videoExport';
export { readAnimateSource, isAnimatePath, animateName } from './node/animate';
