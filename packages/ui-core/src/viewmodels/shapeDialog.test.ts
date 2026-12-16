import { describe, expect, it } from 'vitest';
import { SHAPE_DIALOGS, shapeDialogOp } from './shapeDialog';
import { COMMANDS } from '../commands/registry';

describe('shape dialogs', () => {
  it('turns answers into operations, clamped', () => {
    expect(shapeDialogOp('optimize', 30)).toEqual({ kind: 'optimize', amount: 30 });
    expect(shapeDialogOp('optimize', 500)).toEqual({ kind: 'optimize', amount: 100 });
    expect(shapeDialogOp('expand', 6, 'inset')).toEqual({ kind: 'expand', distance: -6 });
    expect(shapeDialogOp('expand', Number.NaN, 'expand')).toEqual({ kind: 'expand', distance: SHAPE_DIALOGS.expand.field.value });
  });

  it('registers the Modify › Shape commands', () => {
    const ids = COMMANDS.filter((c) => c.category === 'Shape').map((c) => c.id);
    expect(ids).toEqual(['shape.smooth', 'shape.straighten', 'shape.optimize', 'shape.expand']);
  });
});
