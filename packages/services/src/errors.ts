// Distinct error types so callers (UI toasts in Plan 3) can branch on cause.
export class SvgImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SvgImportError';
  }
}

export class AudioImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AudioImportError';
  }
}

export class ImageImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageImportError';
  }
}

export class LottieImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LottieImportError';
  }
}

export class MissingAssetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MissingAssetError';
  }
}

export class SavigLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SavigLoadError';
  }
}

export class UnsupportedVersionError extends Error {
  /** The file's format (semver) and the Savig version that saved it, when known. */
  constructor(
    message: string,
    readonly fileFormat?: string,
    readonly savedWith?: string,
  ) {
    super(message);
    this.name = 'UnsupportedVersionError';
  }
}

/** An Animate document (.fla / XFL) that cannot be imported (roadmap 18). */
export class FlaImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FlaImportError';
  }
}

/** A Photoshop document (.psd / .psb) that cannot be imported (roadmap 19). */
export class PsdImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PsdImportError';
  }
}
