import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { expectStatedDifferences } from './damage.mjs';

describe('expectStatedDifferences', () =>
{
  const strict = 'damage\nquery\nsqlite3 takes it\nthe package fails running with 267: database disk image is malformed';
  const fewerRows = 'damage\nquery\nrow 1, of 1 in sqlite3 and 0 in the package\nsqlite3: 1\npackage: ';

  it('takes as many differences of each kind as the case states', () =>
  {
    expectStatedDifferences([], {});
    expectStatedDifferences([strict, fewerRows, strict], { strictCount: 2, readOnCount: 1 });
  });

  it('fails with the texts of a kind of which there are more or fewer', () =>
  {
    assert.throws(() => expectStatedDifferences([strict, fewerRows], { strictCount: 1 }), ({ message }) =>
    {
      return message.startsWith('1 answers differ since SQLite reads on, where the case states 0:') &&
        message.includes(fewerRows) && !message.includes(strict);
    });
    assert.throws(() => expectStatedDifferences([], { strictCount: 1 }), /^AssertionError.*: 0 answers differ since the/u);
  });

  it('does not take another error of the package for a stricter one', () =>
  {
    const other = 'damage\nquery\nsqlite3 takes it\nthe package fails running with 1: no such table';

    assert.throws(() => expectStatedDifferences([other], { strictCount: 1 }));
  });
});
