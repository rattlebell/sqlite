import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { describeTreePage, LEAF_TABLE } from './tree-pages.mjs';

const PAGE_SIZE = 512;

// A file of two pages, the second of which is a leaf of a table with the cells, each { offset, bytes }.
const buildFile = (cells) =>
{
  const file = Buffer.alloc(2 * PAGE_SIZE);
  file.writeUInt16BE(PAGE_SIZE, 16);
  file[PAGE_SIZE] = LEAF_TABLE;
  file.writeUInt16BE(cells.length, PAGE_SIZE + 3);

  for (const [i, { offset, bytes }] of cells.entries())
  {
    file.writeUInt16BE(offset, PAGE_SIZE + 8 + 2 * i);
    file.set(bytes, PAGE_SIZE + offset);
  }

  return file;
};

const firstCell = [2, 1, 0xaa, 0xbb];
const secondCell = [3, 2, 1, 2, 3];

describe('describeTreePage', () =>
{
  it('gives the cells in their order, wherever they stand', () =>
  {
    const described = describeTreePage(buildFile([
      { offset: 500, bytes: firstCell },
      { offset: 400, bytes: secondCell },
    ]), 2);

    assert.deepEqual(described, ['kind 13, last child 0, 491 free bytes', '0201aabb', '0302010203']);
    assert.deepEqual(
      describeTreePage(buildFile([{ offset: 420, bytes: firstCell }, { offset: 450, bytes: secondCell }]), 2),
      described,
    );
  });

  it('counts four bytes for a shorter cell', () =>
  {
    assert.deepEqual(
      describeTreePage(buildFile([{ offset: 500, bytes: [1, 1, 9] }]), 2),
      ['kind 13, last child 0, 498 free bytes', '01010900'],
    );
  });

  it('ends a cell behind the number of its first overflow page', () =>
  {
    // A payload of 600 bytes, of which 39 + (600 - 39) % 508 stand in the cell.
    const cell = [0x84, 0x58, 1, ...Array(92).fill(7), 0, 0, 0, 9];
    const [, described] = describeTreePage(buildFile([{ offset: 300, bytes: cell }]), 2);

    assert.equal(described, Buffer.from(cell).toString('hex'));
  });
});
