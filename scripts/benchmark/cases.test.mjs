import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { cases } from './cases.mjs';

const findCase = (name) => cases.find((testCase) => testCase.name === name);

describe('cases', () =>
{
  it('have a name each of their own', () =>
  {
    assert.equal(new Set(cases.map(({ name }) => name)).size, cases.length);
  });

  it('look for each row once', () =>
  {
    for (const name of ['rowid', 'index', 'update', 'delete'])
    {
      const { rows } = findCase(name);
      assert.equal(new Set(rows.flat()).size, rows.length, name);
    }
  });

  it('compile more texts than a connection keeps', () =>
  {
    const { texts } = findCase('new-text');
    assert.equal(new Set(texts).size, texts.length);
    assert.ok(texts.length > 100);
  });
});
