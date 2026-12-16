import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseRecoveryMeta, recoveryStore } from './recovery';

describe('recovery draft', () => {
  it('round-trips bytes and meta', async () => {
    const store = recoveryStore(path.join(mkdtempSync(path.join(tmpdir(), 'rec-')), 'recovery'));
    expect(await store.read()).toBeNull();
    const file = { name: 'Film.savig', path: path.resolve('/docs/Film.savig') };
    await store.write(new Uint8Array([1, 2, 3]), { file, dirty: false });
    const back = await store.read();
    expect([...back!.bytes]).toEqual([1, 2, 3]);
    expect(back!.meta).toEqual({ file, dirty: false });
  });

  it('parses meta defensively', () => {
    expect(parseRecoveryMeta('garbage')).toEqual({ dirty: true });
    expect(parseRecoveryMeta(JSON.stringify({ file: { name: 'a', path: 'relative/a.savig' }, dirty: false }))).toEqual({ dirty: false });
    expect(parseRecoveryMeta(JSON.stringify({}))).toEqual({ dirty: true });
  });

  it('keeps each tab\'s file and unsaved state, dropping unsafe paths (roadmap 19)', () => {
    const film = { name: 'Film.savig', path: path.resolve('/docs/Film.savig') };
    const meta = parseRecoveryMeta(JSON.stringify({ dirty: true, docs: [{ file: film, dirty: false }, { file: { name: 'x', path: 'rel/x.savig' }, dirty: true }, null] }));
    expect(meta.docs).toEqual([{ file: film, dirty: false }, { dirty: true }, { dirty: true }]);
  });
});
