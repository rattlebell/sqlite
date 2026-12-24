import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { cutGroup, cutPlainTokens, cutTokens } from './tokens.mjs';

describe('cutTokens', () =>
{
  it('gives tokens that joined are the statement, and none of an empty one', () =>
  {
    const statement = `SELECT "a ""b""", 'it''s'/* or */>=[c d] -- end`;

    assert.equal(cutTokens(statement).join(''), statement);
    assert.ok(cutTokens(statement).includes(`"a ""b"""`));
    assert.deepEqual(cutTokens(''), []);
  });
});

describe('cutPlainTokens', () =>
{
  it('leaves out blanks and comments, but not what looks like one in a string', () =>
  {
    assert.deepEqual(cutPlainTokens(`SELECT /* 1 */ A--b\nOR '--c'`), ['select', 'a', 'or', `'--c'`]);
  });
});

describe('cutGroup', () =>
{
  it('ends at the parenthesis that closes the first one, or with the tokens', () =>
  {
    const tokens = ['(', 'a', '(', 'b', ')', ')', 'c'];

    assert.deepEqual(cutGroup(tokens, 0), ['a', '(', 'b', ')']);
    assert.deepEqual(cutGroup(tokens.slice(0, 4), 0), ['a', '(', 'b']);
  });
});
