import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildSeries, createRandom, damageText, isPicked, maybe, repeatByWeight } from './random.mjs';

// Gives the numbers of a list one after the other.
const createFixedRandom = (numbers) =>
{
  const left = [...numbers];
  const pickBelow = (limit) => left.shift() % limit;

  return { pickBelow: pickBelow, pickFrom: (choices) => choices[pickBelow(choices.length)] };
};

describe('isPicked', () =>
{
  it('is true for the first of the numbers below its limit alone', () =>
  {
    const random = createFixedRandom([0, 1, 2, 3]);

    assert.deepEqual(Array.from({ length: 4 }, () => isPicked(random, 3)), [true, false, false, true]);
  });
});

describe('maybe', () =>
{
  it('gives the text where it is picked, and draws the numbers of the text there alone', () =>
  {
    const random = createFixedRandom([0, 7, 1, 0, 8]);
    const texts = Array.from({ length: 3 }, () => maybe(random, 4, () => ` LIMIT ${random.pickBelow(10)}`));

    assert.deepEqual(texts, [' LIMIT 7', '', ' LIMIT 8']);
  });
});

describe('repeatByWeight', () =>
{
  it('gives each value as often as its weight says, in the order of the entries', () =>
  {
    assert.deepEqual(repeatByWeight([[2, 'a'], [1, 'b'], [0, 'c'], [3, 'd']]), ['a', 'a', 'b', 'd', 'd', 'd']);
  });
});

describe('damageText', () =>
{
  it('takes a character out, puts a piece in, or does both in one place', () =>
  {
    // How many changes, and for each the place, whether a piece comes in, which one, and how many characters go out.
    const damage = (...numbers) => damageText(createFixedRandom([0, ...numbers]), 'aéb', ['xy', 'z']);

    assert.equal(damage(1, 0, 1), 'ab');
    assert.equal(damage(1, 1, 0, 0), 'axyéb');
    assert.equal(damage(3, 1, 1, 0), 'aébz');
    assert.equal(damage(0, 2, 1, 1), 'zéb');
  });

  it('makes up to three changes, the later ones in what the earlier ones left', () =>
  {
    const random = createFixedRandom([3, 0, 0, 1, 0, 0, 1, 1, 1, 0, 0]);

    assert.equal(damageText(random, 'abcd', ['x']), 'cxd');
  });
});

describe('buildSeries', () =>
{
  it('builds each value of the numbers behind those of the one before', () =>
  {
    const random = createRandom(5);
    const numbers = Array.from({ length: 6 }, () => random.pickBelow(1000));

    assert.deepEqual(
      buildSeries(5, 3, (source) => [source.pickBelow(1000), source.pickBelow(1000)]),
      [numbers.slice(0, 2), numbers.slice(2, 4), numbers.slice(4)],
    );
  });
});
