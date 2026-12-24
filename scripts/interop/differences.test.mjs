import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { expectNoDifferences } from './differences.mjs';

describe('expectNoDifferences', () =>
{
  it('fails with the first texts, a blank line before each, and the number of all', () =>
  {
    expectNoDifferences([]);
    const differences = Array.from({ length: 30 }, (_, i) => `text ${i}.\nsqlite3: 1`);

    assert.throws(() => expectNoDifferences(differences), ({ message }) =>
    {
      return (
        message.startsWith('30 answers differ, of which the first are:\n\ntext 0.\nsqlite3: 1\n\ntext 1.') &&
        message.includes('text 19.') &&
        !message.includes('text 20.')
      );
    });
  });
});
