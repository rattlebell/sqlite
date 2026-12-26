import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createRandom } from '../random.mjs';
import { writeSearched } from './conditions.mjs';

const writeAll = (hasSamples) =>
{
  const random = createRandom(1);
  const scope = { columns: ['a'], searched: ['(a OR 1)'], hasSamples: hasSamples };

  return new Set(Array.from({ length: 500 }, () => writeSearched(random, scope)));
};

test('writeSearched: calls no function of what can be a constant where samples decide', () =>
{
  const texts = writeAll(true);

  assert.ok(!texts.has('likely((a OR 1))'));
  assert.ok(texts.has('likely(a)'));
  assert.ok(texts.has('(a OR 1)'));
});

test('writeSearched: calls a function of any value elsewhere', () =>
{
  assert.ok(writeAll(false).has('likely((a OR 1))'));
});
