import { describe, expect, it } from 'vitest';
import { FORMAT_VERSION, SAVIG_VERSION } from '@savig/engine';
import { aboutVM } from './about';

describe('aboutVM', () => {
  it('shows the app and format versions, and no document line for a new document', () => {
    expect(aboutVM({ documentFile: null })).toEqual({ app: `Savig ${SAVIG_VERSION}`, format: `File format ${FORMAT_VERSION}`, document: null });
  });

  it('describes a current file and the version that saved it', () => {
    expect(aboutVM({ documentFile: { name: 'Film.savig', format: '13.0.0', savedWith: '1.0.0' } }).document).toBe('Film.savig: format 13.0.0, saved by Savig 1.0.0');
  });

  it('says when an older file was upgraded on open and not saved yet', () => {
    expect(aboutVM({ documentFile: { name: 'Old.savig', format: '12.0.0', upgradedFrom: '12.0.0' } }).document).toBe(
      `Old.savig: format 12.0.0, saved before Savig 1.0. Upgraded to ${FORMAT_VERSION} on open; not saved yet.`,
    );
  });
});
