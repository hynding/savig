import { describe, expect, it, test } from 'vitest';
import { FORMAT_VERSION, SAVIG_VERSION, compareSemver, createProject, createSceneObject, createSymbolAsset, parseSemver } from '@savig/engine';
import { SavigLoadError, UnsupportedVersionError } from '../errors';
import { CURRENT_VERSION, describeVersionReport, formatMigrations, migrateProject, migrateProjectWithReport, stampFormat } from './migrate';
import v4fixture from './__fixtures__/project-v4.json';

describe('migrateProject', () => {
  it('passes through a current-version project', () => {
    const project = createProject();
    expect(migrateProject(project).meta.version).toBe(CURRENT_VERSION);
  });

  it('throws UnsupportedVersionError for a newer file', () => {
    const future = createProject();
    future.meta.version = CURRENT_VERSION + 1;
    expect(() => migrateProject(future)).toThrow(UnsupportedVersionError);
  });

  it('throws SavigLoadError for non-project input', () => {
    expect(() => migrateProject({ nope: true })).toThrow(SavigLoadError);
    expect(() => migrateProject(null)).toThrow(SavigLoadError);
  });
});

describe('v1 -> v2 migration', () => {
  it('upgrades a v1 project to the current version, leaving content unchanged', () => {
    const v1 = createProject();
    v1.meta.version = 1; // simulate an M1-era file
    const migrated = migrateProject(v1);
    expect(migrated.meta.version).toBe(CURRENT_VERSION);
    expect(CURRENT_VERSION).toBe(13);
    expect(migrated.objects).toEqual(v1.objects);
    expect(migrated.assets).toEqual(v1.assets);
    expect(migrated.audioClips).toEqual(v1.audioClips);
  });

  it('migrates a v2 project (no paths) to the current version, content unchanged except the version', () => {
    const v2 = createProject();
    v2.meta.version = 2;
    const migrated = migrateProject(v2);
    expect(migrated.meta.version).toBe(CURRENT_VERSION);
    expect(migrated.assets).toEqual(v2.assets);
    expect(migrated.objects).toEqual(v2.objects);
  });
});

describe('v3 -> v4 (path shape morphing)', () => {
  it('migrates a v3 project (no shapeTrack) to the current version unchanged except version', () => {
    const base = createProject();
    const v3 = { ...base, meta: { ...base.meta, version: 3 } };
    const migrated = migrateProject(v3);
    expect(migrated.meta.version).toBe(CURRENT_VERSION);
    expect(migrated.objects).toEqual(v3.objects);
  });
});

describe('migration v4 -> current (8b-1a)', () => {
  test('migrates a v4 fixture to CURRENT_VERSION, leaves scenes absent, preserves objects (parity)', () => {
    const migrated = migrateProject(structuredClone(v4fixture));
    expect(migrated.meta.version).toBe(CURRENT_VERSION);
    expect((migrated as { scenes?: unknown }).scenes).toBeUndefined();
    expect(migrated.objects).toHaveLength(1);
    expect(migrated.objects[0].id).toBe('o1');
  });

  test('CURRENT_VERSION is 13', () => {
    expect(CURRENT_VERSION).toBe(13);
  });
});

describe('migration v5 -> v6 (multitrack audio)', () => {
  test('stamps CURRENT_VERSION, leaves audioTracks absent (parity)', () => {
    const v5 = createProject();
    v5.meta.version = 5;
    const migrated = migrateProject(v5);
    expect(migrated.meta.version).toBe(CURRENT_VERSION);
    expect(migrated.audioTracks).toBeUndefined();
  });
});

describe('migration v6 -> v7 (M9 interactivity/scripting)', () => {
  test('stamps CURRENT_VERSION, leaves interactions absent and objects behaviors-free (parity)', () => {
    const v6 = createProject();
    v6.meta.version = 6;
    const migrated = migrateProject(v6);
    expect(migrated.meta.version).toBe(CURRENT_VERSION);
    expect(migrated.interactions).toBeUndefined();
  });
});

describe('migrateProject — malformed audio shapes never throw a raw TypeError', () => {
  test('audioTracks: {} does not throw and comes out absent', () => {
    const doc = { ...createProject(), audioTracks: {} };
    expect(() => migrateProject(doc)).not.toThrow();
    const migrated = migrateProject(doc);
    expect(migrated.audioTracks).toBeUndefined();
    expect('audioTracks' in migrated).toBe(false);
  });

  test('audioClips: {} does not throw', () => {
    const doc = { ...createProject(), audioClips: {} };
    expect(() => migrateProject(doc)).not.toThrow();
  });

  test('assets: {} does not throw', () => {
    const doc = { ...createProject(), assets: {} };
    expect(() => migrateProject(doc)).not.toThrow();
  });
});

describe('migration v7 -> v8 (frame-by-frame layers)', () => {
  test('stamps CURRENT_VERSION, leaves objects frame-free (parity)', () => {
    const v7 = createProject();
    v7.meta.version = 7;
    const migrated = migrateProject(v7);
    expect(migrated.meta.version).toBe(CURRENT_VERSION);
    expect(migrated.objects).toEqual(v7.objects);
  });
});

describe('migration v8 -> v9 (mask layers)', () => {
  test('stamps CURRENT_VERSION, leaves objects mask-free (parity)', () => {
    const v8 = createProject();
    v8.meta.version = 8;
    const migrated = migrateProject(v8);
    expect(migrated.meta.version).toBe(CURRENT_VERSION);
    expect(migrated.objects).toEqual(v8.objects);
  });

  test('drops malformed isMask / maskedBy everywhere (root, scenes, symbols); keeps valid ones', () => {
    const bad = (id: string, extra: Record<string, unknown>) => ({ ...createSceneObject('a', { id }), ...extra });
    const doc = createProject();
    doc.objects.push(bad('ok', { isMask: true, maskedBy: 'x' }) as never, bad('b', { isMask: 'yes', maskedBy: 7 }) as never);
    doc.assets.push({ ...createSymbolAsset({ id: 'S' }), objects: [bad('c', { maskedBy: '' }) as never] });
    const m = migrateProject(doc);
    expect(m.objects[0]).toMatchObject({ isMask: true, maskedBy: 'x' });
    expect('isMask' in m.objects[1] || 'maskedBy' in m.objects[1]).toBe(false);
    expect('maskedBy' in (m.assets[0] as { objects: object[] }).objects[0]).toBe(false);
  });

  test('mask modes: keeps maskType luminance / maskInvert true, drops anything else', () => {
    const o = (id: string, extra: Record<string, unknown>) => ({ ...createSceneObject('a', { id }), isMask: true, ...extra });
    const doc = createProject();
    doc.objects.push(o('ok', { maskType: 'luminance', maskInvert: true }) as never, o('bad', { maskType: 'alpha', maskInvert: false }) as never, o('worse', { maskType: 3, maskInvert: 'yes' }) as never);
    const m = migrateProject(doc);
    expect(m.objects[0]).toMatchObject({ maskType: 'luminance', maskInvert: true });
    for (const x of m.objects.slice(1)) expect('maskType' in x || 'maskInvert' in x).toBe(false);
  });

  test('a clean project is returned reference-equal by the sanitizer', () => {
    const doc = createProject();
    doc.objects.push(createSceneObject('a', { id: 'o' }));
    expect(migrateProject(doc).objects).toBe(doc.objects);
  });
});

describe('semver file format (13.x)', () => {
  const at = (version: number, extra: Record<string, unknown> = {}) => {
    const p = createProject();
    return { ...p, meta: { ...p.meta, version, ...extra } };
  };

  it('the migration list is ordered and ends at FORMAT_VERSION', () => {
    const tos = formatMigrations.map((m) => parseSemver(m.to)!);
    for (let i = 1; i < tos.length; i++) expect(compareSemver(tos[i - 1], tos[i])).toBeLessThan(0);
    expect(formatMigrations.at(-1)!.to).toBe(FORMAT_VERSION);
  });

  it('a pre-semver file reads as N.0.0 and reports every step it ran', () => {
    const { project, report } = migrateProjectWithReport(at(10));
    expect(report).toEqual({ fileFormat: '10.0.0', format: FORMAT_VERSION, status: 'upgraded', steps: ['11.0.0', '12.0.0', '13.0.0', '13.1.0', '13.2.0', '13.3.0', '13.4.0', '13.5.0', '13.6.0', '13.7.0', '13.8.0', '13.9.0', '13.10.0', '13.11.0', '13.12.0', '13.13.0', '13.14.0', '13.15.0', '13.16.0', '13.17.0', '13.18.0', '13.19.0'] });
    expect(project.meta.version).toBe(13);
    expect('format' in project.meta).toBe(false);
  });

  it('a current file reports current, keeps savedWith in the report and strips the stamps from the project', () => {
    const { project, report } = migrateProjectWithReport(at(13, { format: FORMAT_VERSION, savedWith: '1.0.0' }));
    expect(report).toEqual({ fileFormat: FORMAT_VERSION, savedWith: '1.0.0', format: FORMAT_VERSION, status: 'current', steps: [] });
    expect('format' in project.meta || 'savedWith' in project.meta).toBe(false);
  });

  it('a newer minor of the same major opens and says so; a newer patch is just current', () => {
    expect(migrateProjectWithReport(at(13, { format: '13.20.0', savedWith: '1.6.0' })).report.status).toBe('newer-minor');
    expect(migrateProjectWithReport(at(13, { format: '13.19.9' })).report.status).toBe('current');
  });

  it('a newer major is refused with the saving version in the message and on the error', () => {
    const doc = at(14, { format: '14.1.0', savedWith: '2.3.0' });
    let err: unknown;
    try {
      migrateProject(doc);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(UnsupportedVersionError);
    const e = err as UnsupportedVersionError;
    expect(e.fileFormat).toBe('14.1.0');
    expect(e.savedWith).toBe('2.3.0');
    expect(e.message).toContain('saved by Savig 2.3.0');
    expect(e.message).toContain(`(${SAVIG_VERSION}) opens format 13 and older`);
  });

  it('meta.version is authoritative: a format whose major disagrees, or that is not semver, is ignored', () => {
    expect(migrateProjectWithReport(at(12, { format: '13.20.0' })).report.fileFormat).toBe('12.0.0');
    expect(migrateProjectWithReport(at(13, { format: 'thirteen', savedWith: 7 })).report).toMatchObject({ fileFormat: '13.0.0', status: 'upgraded' });
    expect(migrateProjectWithReport(at(13, { savedWith: 7 })).report.savedWith).toBeUndefined();
    expect(() => migrateProject(at(99, { format: '13.0.0' }))).toThrow(UnsupportedVersionError);
  });

  it('refuses non-integer and non-positive versions', () => {
    for (const v of [0, -1, 12.5, Number.NaN]) expect(() => migrateProject(at(v))).toThrow(SavigLoadError);
  });

  it('stampFormat writes the format, the app version and the mirrored major', () => {
    const stamped = stampFormat(createProject());
    expect(stamped.meta).toMatchObject({ version: 13, format: FORMAT_VERSION, savedWith: SAVIG_VERSION });
  });

  it('describeVersionReport has a line for upgrades and newer minors only', () => {
    expect(describeVersionReport(migrateProjectWithReport(at(12)).report)).toContain(`Upgraded from file format 12.0.0 to ${FORMAT_VERSION}`);
    expect(describeVersionReport(migrateProjectWithReport(at(13, { format: '13.20.0', savedWith: '1.4.0' })).report)).toContain('saved by Savig 1.4.0');
    expect(describeVersionReport(migrateProjectWithReport(at(13, { format: FORMAT_VERSION })).report)).toBeNull();
  });
});
