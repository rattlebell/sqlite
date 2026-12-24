import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createRandom } from '../random.mjs';
import { listTokens, writeName, writeObject, writeTokens } from './writing.mjs';

const buildMany = (build) =>
{
  const random = createRandom(1);

  return Array.from({ length: 300 }, () => build(random));
};

const collectForms = (build) => [...new Set(buildMany(build))].sort();

describe('writeName', () =>
{
  it('writes a plain name bare and in every kind of quotes', () =>
  {
    assert.deepEqual(collectForms((random) => writeName(random, 'a')), ['"a"', '[a]', '`a`', 'a']);
  });

  it('never writes a name bare that needs quotes, and doubles the quotes in it', () =>
  {
    assert.deepEqual(collectForms((random) => writeName(random, 'a "`')), ['"a ""`"', '[a "`]', '`a "```']);
  });

  it('keeps a bracket out of brackets', () =>
  {
    assert.deepEqual(collectForms((random) => writeName(random, 'a]')), ['"a]"', '`a]`']);
  });
});

describe('writeObject', () =>
{
  it('writes the database before some of the names', () =>
  {
    const forms = buildMany((random) => writeObject(random, { database: 'aux', name: 'a' }));

    assert.ok(forms.some((tokens) => tokens.length === 1));
    assert.ok(forms.some((tokens) => tokens.length === 3 && tokens[0] === 'aux' && tokens[1] === '.'));
  });
});

describe('listTokens', () =>
{
  it('sets commas between items of one or more tokens', () =>
  {
    assert.deepEqual(listTokens([['a', 'INT'], ['b']]), ['a', 'INT', ',', 'b']);
  });
});

describe('writeTokens', () =>
{
  it('sets a blank between two words', () =>
  {
    const texts = buildMany((random) => writeTokens(random, ['DROP', 'TABLE', 't']));

    assert.ok(texts.every((text) => !/DROPTABLE|TABLEt/u.test(text)));
  });

  it('writes comments, and lines of their own', () =>
  {
    const texts = buildMany((random) => writeTokens(random, ['DROP', 'TABLE', 't']));

    assert.ok(texts.some((text) => text.includes('/* c */')));
    assert.ok(texts.some((text) => text.includes('-- d )\n')));
    assert.ok(texts.includes('DROP TABLE t'));
  });

  it('keeps a statement with a semicolon inside on one line', () =>
  {
    const texts = buildMany((random) => writeTokens(random, ['BEGIN', 'SELECT', '1', ';', 'END']));

    assert.ok(texts.every((text) => !text.includes('\n')));
  });
});
