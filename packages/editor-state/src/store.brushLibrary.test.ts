// Roadmap 18: brush library in the store (personal, outside the project and undo).
import { describe, it, expect, beforeEach } from 'vitest';
import { store } from './store';
import { brushPack } from '@savig/engine';

const st = () => store.getState();

beforeEach(() => {
  st().setBrushLibrary([]);
  st().pickBrush('Pen');
});

describe('brush library', () => {
  it('picks a built-in brush into the Brush tool options', () => {
    expect(st().pickBrush('Inker')).toBe(true);
    expect(st()).toMatchObject({ brushSize: 4, brushSmoothing: 0.6, brushTaperIn: 0.15, brushTaperOut: 0.25, brushUsePressure: true, brushPressureSensitivity: 0.6 });
    expect(st().pickBrush('nope')).toBe(false);
  });

  it('saves the current options, replacing a same-named brush', () => {
    st().pickBrush('Marker');
    st().setBrushPressureSensitivity(0.3);
    const id = st().saveBrush('  Fat  ');
    expect(st().brushLibrary).toEqual([{ id, name: 'Fat', size: 10, smoothing: 0.4, taperIn: 0, taperOut: 0, usePressure: false, pressureSensitivity: 0.3 }]);
    st().pickBrush('Pen');
    expect(st().saveBrush('fat')).toBe(id);
    expect(st().brushLibrary).toHaveLength(1);
    expect(st().brushLibrary[0].size).toBe(2);
    expect(st().saveBrush('   ')).toBeNull();
    st().deleteBrush(id!);
    expect(st().brushLibrary).toEqual([]);
  });

  it('does not touch undo history', () => {
    const past = st().history.past.length;
    st().saveBrush('X');
    expect(st().history.past.length).toBe(past);
  });

  it('imports and exports packs', () => {
    const json = brushPack([{ id: 'a', name: 'A', size: 5, smoothing: 0.5, taperIn: 0, taperOut: 0, usePressure: false }]);
    expect(st().importBrushPack(json)).toEqual({ added: 1, skipped: 0 });
    expect(st().importBrushPack(json)).toEqual({ added: 0, skipped: 1 });
    expect(JSON.parse(st().brushPackJson()).brushes).toHaveLength(1);
  });

  it('clamps sensitivity', () => {
    st().setBrushPressureSensitivity(3);
    expect(st().brushPressureSensitivity).toBe(1);
    st().setBrushPressureSensitivity(-1);
    expect(st().brushPressureSensitivity).toBe(0);
  });
});
