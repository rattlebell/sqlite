import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildSecondShifts } from './dates.mjs';

describe('buildSecondShifts', () =>
{
  it('gives shifts SQLite takes, which add up to the whole seconds', () =>
  {
    for (const milliseconds of [2n ** 63n - 1n, -(2n ** 63n), 464_269_000_000_000_000n, 1999n, -1999n, 0n])
    {
      const amounts = buildSecondShifts(milliseconds).map((shift) => BigInt(shift.replace(/ seconds$/u, '')));

      assert.equal(amounts.reduce((sum, amount) => sum + amount, 0n), milliseconds / 1000n);
      assert.ok(amounts.every((amount) => Math.abs(Number(amount)) < 4.6427e14));
    }
  });

  it('leaves out the part of a second', () =>
  {
    assert.deepEqual(buildSecondShifts(-1999n), ['-1 seconds']);
  });
});
