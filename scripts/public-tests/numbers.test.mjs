import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatFixedReal, formatTclReal, isSameButForLastDigits } from './numbers.mjs';

describe('formatFixedReal', () =>
{
  const spellings = [
    [0, '0.000'], [1.25, '1.250'], [-0.0001, '-0.000'], [0.00123, '0.001'], [0.9996, '1.000'], [999.9996, '1000.000'],
    // 16 digits of this one end in a five, which its bits do not reach.
    [1.0005, '1.001'],
    [-(2 ** 63), '-9223372036854776000.000'],
    [Infinity, 'Inf'],
  ];

  for (const [real, spelling] of spellings)
  {
    it(`spells ${real} as ${spelling}`, () =>
    {
      assert.equal(formatFixedReal(real, 3), spelling);
    });
  }
});

describe('formatTclReal', () =>
{
  const spellings = [
    [1, '1.0'], [-0, '-0.0'], [0.1, '0.1'], [12.5, '12.5'], [0.0001, '0.0001'], [0.00001, '1e-5'],
    [1e16, '10000000000000000.0'], [1e17, '1e+17'], [1.5e300, '1.5e+300'], [-Infinity, '-Inf'],
  ];

  for (const [real, spelling] of spellings)
  {
    it(`spells ${spelling}`, () =>
    {
      assert.equal(formatTclReal(real), spelling);
    });
  }
});

describe('isSameButForLastDigits', () =>
{
  it('takes a real with fewer digits for the same, also one above the largest', () =>
  {
    assert.equal(isSameButForLastDigits('a 0.333333333333333 b', 'a 0.3333333333333333  b'), true);
    assert.equal(isSameButForLastDigits('1.7976931348623157e+308', '1.79769313486232e+308'), true);
  });

  it('refuses another real, an integer, a text, and another count of words', () =>
  {
    assert.equal(isSameButForLastDigits('0.33', '0.34'), false);
    assert.equal(isSameButForLastDigits('1', '1.0'), false);
    assert.equal(isSameButForLastDigits('-1.0', '1.0'), false);
    assert.equal(isSameButForLastDigits('a', 'b'), false);
    assert.equal(isSameButForLastDigits('1 2', '1'), false);
  });
});
