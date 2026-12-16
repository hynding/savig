// Semver for the Savig app and the .savig file format (spec 2026-12-12-semver-versioning-design).
//
// SAVIG_VERSION is the app's release version. It is stamped into every saved file as
// `meta.savedWith` and kept equal to the root and desktop package.json versions (a unit test
// checks this), so a release bumps all three together with `pnpm version:set <x.y.z>`.
//
// FORMAT_VERSION is the .savig file format. Its major continues the old whole-number
// `meta.version` line (12 was the last integer-only format), and `meta.version` keeps mirroring
// the major so builds from before semver still refuse files they cannot read.
//   major: older builds must refuse the file (a migration reshapes data, or ignoring new fields
//          would draw the file wrongly).
//   minor: new optional fields. An older build of the same major opens the file but warns that
//          saving may drop what it does not understand.
//   patch: no model change (a sanitizer fix, a stamp-only step).

export const SAVIG_VERSION = '1.0.0';
export const FORMAT_VERSION = '13.10.0';
/** FORMAT_VERSION's major as a whole number: what `meta.version` holds in every saved file. A
 *  literal (a unit test keeps it equal to FORMAT_VERSION) so the runtime bundle tree-shakes it. */
export const FORMAT_MAJOR = 13;

export interface SemVer {
  major: number;
  minor: number;
  patch: number;
}

const SEMVER = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;

/** Strict `MAJOR.MINOR.PATCH` (no pre-release or build tags). Anything else is null. */
export function parseSemver(value: unknown): SemVer | null {
  if (typeof value !== 'string') return null;
  const m = SEMVER.exec(value);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

export function formatSemver(v: SemVer): string {
  return `${v.major}.${v.minor}.${v.patch}`;
}

/** Negative when a < b, zero when equal, positive when a > b. */
export function compareSemver(a: SemVer, b: SemVer): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}

