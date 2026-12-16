import { describe, expect, it } from 'vitest';
import { scaledStrokeWidth } from './strokeScale';
import type { VectorStyle } from './types';

const style = (strokeScale?: VectorStyle['strokeScale'], strokeWidth = 4): VectorStyle => ({ fill: 'none', stroke: '#000', strokeWidth, ...(strokeScale ? { strokeScale } : {}) });

describe('scaledStrokeWidth', () => {
  it('is undefined for normal strokes and no stroke', () => {
    expect(scaledStrokeWidth(style(), 'scale(2, 2)')).toBeUndefined();
    expect(scaledStrokeWidth({ ...style('none'), stroke: 'none' }, 'scale(2, 2)')).toBeUndefined();
  });

  it('none keeps the width under any scale', () => {
    expect(scaledStrokeWidth(style('none'), 'scale(2, 2)')).toBeCloseTo(2);
    expect(scaledStrokeWidth(style('none'), 'translate(5, 5) rotate(30) scale(4, 1)')).toBeCloseTo(2);
  });

  it('horizontal and vertical follow one axis', () => {
    // scale(3, 1): area scale 3, sqrt 1.732; horizontal keeps 4*3 on screen
    expect(scaledStrokeWidth(style('horizontal'), 'scale(3, 1)')! * Math.sqrt(3)).toBeCloseTo(12);
    expect(scaledStrokeWidth(style('vertical'), 'scale(3, 1)')! * Math.sqrt(3)).toBeCloseTo(4);
  });

  it('hairline is 1 px, even with width 0', () => {
    expect(scaledStrokeWidth(style('hairline', 0), 'scale(5, 5)')).toBeCloseTo(0.2);
  });
});
