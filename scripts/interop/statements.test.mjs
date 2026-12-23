import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createRandom } from './random.mjs';
import { buildMutatedStatement, createMutationSource, decodeStatement, parseCorpus } from './statements.mjs';

const toBytes = (text) =>
{
  return Buffer.from(text).toString('latin1');
};

const buildCorpusModule = (blocks) =>
{
  return `//! A blank line ends a block.\n\npub const CORPUS: &str = r##"\n${blocks.join('\n\n')}\n"##;\n`;
};

describe('parseCorpus', () =>
{
  it('reads each statement with its message, without the headings and the printed texts', () =>
  {
    const corpus = buildCorpusModule([
      '-- select',
      'SELECT a\nFROM t',
      'select a b\n=> SELECT a AS b',
      'SELECT\n!! incomplete input',
      "SELECT '=> '",
    ]);

    assert.deepEqual(parseCorpus(corpus), [
      { statement: 'SELECT a\nFROM t', message: null },
      { statement: 'select a b', message: null },
      { statement: 'SELECT', message: 'incomplete input' },
      { statement: "SELECT '=> '", message: null },
    ]);
  });

  it('keeps the bytes of a statement and decodes a message', () =>
  {
    const [entry] = parseCorpus(toBytes(buildCorpusModule(['é é\n!! near "é": syntax error'])));

    assert.equal(entry.statement, toBytes('é é'));
    assert.equal(decodeStatement(entry.statement), 'é é');
    assert.equal(entry.message, 'near "é": syntax error');
  });

  it('refuses a module without the raw string', () =>
  {
    assert.throws(() => parseCorpus('SELECT 1\n"##;'), /the corpus has no text/u);
    assert.throws(() => parseCorpus('r##"\nSELECT 1\n'), /the corpus has no text/u);
  });
});

describe('createMutationSource', () =>
{
  it('cuts a statement into tokens that joined are the statement', () =>
  {
    const statement = toBytes(`SELECT é, 'a''b' /* c\n */ ->> "d e"<=[f g]-- h\n 'open`);
    const source = createMutationSource([statement, 'é']);

    assert.equal(source.tokenLists[0].join(''), statement);
    assert.ok(source.tokenLists[0].includes("'a''b'"));
    assert.ok(source.tokenLists[0].includes('->>'));
    assert.ok(source.tokenLists[0].includes('-- h'));
    assert.equal(new Set(source.tokens).size, source.tokens.length);
  });
});

describe('buildMutatedStatement', () =>
{
  const source = createMutationSource(['SELECT a FROM t WHERE b = 1', "INSERT INTO t VALUES (1, 'a')", ';']);

  const buildStatements = (seed) =>
  {
    const random = createRandom(seed);

    return Array.from({ length: 500 }, () => buildMutatedStatement(random, source));
  };

  it('gives the same statements for the same seed', () =>
  {
    assert.deepEqual(buildStatements(1), buildStatements(1));
    assert.notDeepEqual(buildStatements(1), buildStatements(2));
  });

  it('gives bytes without a NUL', () =>
  {
    assert.ok(buildStatements(1).every((statement) => /^[\u0001-\u00ff]*$/u.test(statement)));
  });
});
