import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildSeries } from '../random.mjs';
import { buildMutatedStatement, createMutationSource, narrowMutationSource } from './mutations.mjs';

describe('createMutationSource', () =>
{
  it('cuts a statement into tokens that joined are the statement', () =>
  {
    const text = `SELECT é, 'a''b' /* c\n */ ->> "d e"<=[f g]-- h\n 'open`;
    const statement = Buffer.from(text).toString('latin1');
    const source = createMutationSource([statement, 'é']);

    assert.equal(source.tokenLists[0].join(''), statement);
    assert.ok(source.tokenLists[0].includes("'a''b'"));
    assert.ok(source.tokenLists[0].includes('->>'));
    assert.ok(source.tokenLists[0].includes('-- h'));
    assert.equal(new Set(source.tokens).size, source.tokens.length);
  });
});

describe('narrowMutationSource', () =>
{
  it('keeps the tokens of the source beside the statements it is given', () =>
  {
    const source = createMutationSource(['SELECT a', 'DROP b']);

    assert.deepEqual(narrowMutationSource(source, ['c d']), {
      tokenLists: [['c', ' ', 'd']],
      tokens: ['SELECT', ' ', 'a', 'DROP', 'b'],
    });
  });
});

describe('buildMutatedStatement', () =>
{
  const source = createMutationSource(['SELECT a FROM t WHERE b = 1', "INSERT INTO t VALUES (1, 'a')", ';']);
  const buildStatements = (seed) => buildSeries(seed, 500, (random) => buildMutatedStatement(random, source));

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
