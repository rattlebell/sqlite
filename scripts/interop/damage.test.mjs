import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { damageDatabase, isDifferenceStated, isPageReadDifferently } from './damage.mjs';
import { createRandom } from './random.mjs';

const PAGE_SIZE = 512;

// A file of two pages whose second is a leaf of a table with one cell at the byte 400 of it.
const buildFile = (payloadLength, contentStart) =>
{
  const file = Buffer.alloc(2 * PAGE_SIZE);
  file.writeUInt16BE(PAGE_SIZE, 16);
  file.set([13, 0, 0, 0, 1], PAGE_SIZE);
  file.writeUInt16BE(contentStart, PAGE_SIZE + 5);
  file.writeUInt16BE(400, PAGE_SIZE + 8);
  file.set(payloadLength, PAGE_SIZE + 400);

  return file;
};

const soundFile = buildFile([5], 400);
// 2^32 and 2^32 - 1 as varints.
const longPayloadFile = buildFile([0x90, 0x80, 0x80, 0x80, 0x00], 400);
const longestPayloadFile = buildFile([0x8f, 0xff, 0xff, 0xff, 0x7f], 400);
const earlyContentFile = buildFile([5], 9);

describe('isPageReadDifferently', () =>
{
  it('finds a payload length above 32 bits', () =>
  {
    assert.equal(isPageReadDifferently(longPayloadFile, 2), true);
    assert.equal(isPageReadDifferently(longestPayloadFile, 2), false);
    assert.equal(isPageReadDifferently(buildFile(Array(9).fill(0xff), 400), 2), true);
  });

  it('finds cells that begin inside the list of their offsets', () =>
  {
    assert.equal(isPageReadDifferently(earlyContentFile, 2), true);
    assert.equal(isPageReadDifferently(buildFile([5], 10), 2), false);
  });

  it('reads a page behind the end of the file as zeros', () =>
  {
    assert.equal(isPageReadDifferently(soundFile, 9), false);
  });
});

describe('isDifferenceStated', () =>
{
  const fault = 'Tree 2 page 2 cell 0: Extends off end of page';

  it('takes a difference on a page of a stated form, whichever list names it', () =>
  {
    assert.equal(isDifferenceStated(longPayloadFile, [fault], ['Page 3: never used']), true);
    assert.equal(isDifferenceStated(longPayloadFile, [], [fault]), true);
  });

  it('takes no other difference', () =>
  {
    assert.equal(isDifferenceStated(soundFile, [fault], []), false);
    assert.equal(isDifferenceStated(longPayloadFile, ['Page 3: never used'], []), false);
    // The page is named only behind the first difference.
    assert.equal(isDifferenceStated(longPayloadFile, ['Page 3: never used', fault], ['Page 4: never used']), false);
  });

  it('takes no equal lists', () =>
  {
    assert.equal(isDifferenceStated(longPayloadFile, [fault], [fault]), false);
  });
});

describe('damageDatabase', () =>
{
  const database = { file: Buffer.alloc(8 * PAGE_SIZE, 7), pageSize: PAGE_SIZE, schemaPages: [1, 3] };

  const damageMany = (seed) =>
  {
    const random = createRandom(seed);

    return Array.from({ length: 300 }, () => damageDatabase(random, database));
  };

  it('repeats with its seed', () =>
  {
    assert.deepEqual(damageMany(1), damageMany(1));
    assert.notDeepEqual(damageMany(1), damageMany(2));
  });

  it('leaves the file it damages and the cells of the schema alone', () =>
  {
    const changed = damageMany(3).filter(({ step }) => step.startsWith('the byte'));

    for (const { file } of changed)
    {
      const cells = [file.subarray(108, PAGE_SIZE), file.subarray(2 * PAGE_SIZE + 8, 3 * PAGE_SIZE)];
      assert.ok(cells.every((bytes) => bytes.every((byte) => byte === 7)));
    }

    assert.ok(changed.length > 100);
    assert.ok(database.file.every((byte) => byte === 7));
  });
});
