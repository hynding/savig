import { describe, expect, it } from 'vitest';
import { SHAPE_DIALOGS, shapeDialogOp, softenDialogOptions } from './shapeDialog';
import { COMMANDS } from '../commands/registry';

describe('shape dialogs', () => {
  it('turns answers into operations, clamped', () => {
    expect(shapeDialogOp('optimize', { amount: 30 })).toEqual({ kind: 'optimize', amount: 30 });
    expect(shapeDialogOp('optimize', { amount: 500 })).toEqual({ kind: 'optimize', amount: 100 });
    expect(shapeDialogOp('expand', { distance: 6 }, 'inset')).toEqual({ kind: 'expand', distance: -6 });
    expect(shapeDialogOp('expand', { distance: Number.NaN }, 'expand')).toEqual({ kind: 'expand', distance: SHAPE_DIALOGS.expand.fields[0].value });
    expect(softenDialogOptions({ distance: 8, steps: 99.4 }, 'inset')).toEqual({ distance: 8, steps: 32, direction: 'inset' });
  });

  it('registers the Modify › Shape commands', () => {
    const ids = COMMANDS.filter((c) => c.category === 'Shape').map((c) => c.id);
    expect(ids).toEqual(['shape.smooth', 'shape.straighten', 'shape.optimize', 'shape.expand', 'shape.soften', 'shape.decoFill']);
  });
});
