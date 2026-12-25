import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createCommandWriter } from './commands.mjs';

describe('createCommandWriter', () =>
{
  const command = createCommandWriter('ft');

  it('writes the value of a command into rank, also 0 and NULL', () =>
  {
    assert.equal(command('merge', -100), "INSERT INTO ft(ft, rank) VALUES('merge', -100)");
    assert.equal(command('automerge', 0), "INSERT INTO ft(ft, rank) VALUES('automerge', 0)");
    assert.equal(command('rank', 'NULL'), "INSERT INTO ft(ft, rank) VALUES('rank', NULL)");
  });

  it('leaves rank out of a command without a value', () =>
  {
    assert.equal(command('optimize'), "INSERT INTO ft(ft) VALUES('optimize')");
  });
});
