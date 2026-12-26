import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { encodeReal, encodeText } from '../interop/values.mjs';
import { hashValues, judgeSqllogictest, readSqllogictest, rowsToValues } from './sqllogictest.mjs';

const text = (value) => encodeText(value, 'UTF-8');

const buildQuery = (settings) =>
{
  const expectation = { type: 'query', types: 'I', sortMode: 'nosort', label: null, hashThreshold: 8, values: [] };

  return { expectation: { ...expectation, ...settings } };
};

describe('readSqllogictest', () =>
{
  it('reads statements and queries with their lines, also with CRLF and comments', () =>
  {
    const file = [
      '# about', 'statement ok', 'CREATE TABLE t(a,', '# why', 'b)', '', '', 'statement error', 'SELECT', '',
      'query IT rowsort x1', 'SELECT 1,', "'a b'", '----', '1', 'a b', '', 'query I', 'SELECT 2',
    ].join('\r\n');

    assert.deepEqual(readSqllogictest(file), [
      { type: 'record', line: 2, sql: 'CREATE TABLE t(a,\nb)', expectation: { type: 'statement', isTaken: true } },
      { type: 'record', line: 8, sql: 'SELECT', expectation: { type: 'statement', isTaken: false } },
      {
        type: 'record',
        line: 11,
        sql: "SELECT 1,\n'a b'",
        ...buildQuery({ types: 'IT', sortMode: 'rowsort', label: 'x1', values: ['1', 'a b'] }),
      },
      { type: 'record', line: 18, sql: 'SELECT 2', ...buildQuery({}) },
    ]);
  });

  it('takes the records that are meant for SQLite, up to a halt, and each threshold from its place on', () =>
  {
    const file = [
      'onlyif mysql\nhalt', 'skipif sqlite\nstatement ok\nA', 'onlyif SQLite\nskipif mysql\nstatement ok\nB',
      'hash-threshold 3', 'query I\nC', 'halt', 'nonsense',
    ].join('\n\n');

    assert.deepEqual(
      readSqllogictest(file).map(({ sql, expectation }) => [sql, expectation.hashThreshold]),
      [['B', undefined], ['C', 3]],
    );
  });

  const faults = [
    ['a\n\nb', 'line 1: no such record: a'],
    ['\nstatement maybe\nA', 'line 2: a statement is ok or error'],
    ['query X\nA', 'line 1: no types of columns: X'],
    ['query I upwards\nA', 'line 1: no way to sort: upwards'],
    ['hash-threshold x', 'line 1: no threshold: hash-threshold x'],
    ['skipif sqlite', 'line 1: a condition without a record'],
  ];

  for (const [file, message] of faults)
  {
    it(`refuses a file with "${message}"`, () =>
    {
      assert.throws(() => readSqllogictest(file), { message: message });
    });
  }
});

describe('rowsToValues', () =>
{
  const show = (type, word) => rowsToValues([[word]], { types: type, sortMode: 'nosort' })[0];

  it('shows an integer as the lower 32 bits of what a value begins with', () =>
  {
    assert.equal(show('I', 'i:4294967297'), '1');
    assert.equal(show('I', encodeReal(-2.9)), '-2');
    assert.equal(show('I', encodeReal(1e300)), '-1');
    assert.equal(show('I', text(' 12abc')), '12');
    assert.equal(show('I', text('true')), '0');
    assert.equal(show('I', 'null'), 'NULL');
  });

  it('shows a real with three decimals', () =>
  {
    assert.equal(show('R', 'i:2'), '2.000');
    assert.equal(show('R', encodeReal(0.5)), '0.500');
    assert.equal(show('R', text('1.5e1x')), '15.000');
    assert.equal(show('R', text('x')), '0.000');
  });

  it('shows a text by its bytes, with a mark for each that does not print', () =>
  {
    assert.equal(show('T', text('')), '(empty)');
    assert.equal(show('T', text('a\té')), 'a@@@');
    assert.equal(show('T', 'i:7'), '7');
    assert.throws(() => show('T', encodeReal(1)), /a real in a column of texts/u);
  });

  it('sorts whole rows or all values, by their bytes', () =>
  {
    const rows = [['i:9', 'i:1'], ['i:10', 'i:2'], ['i:10', 'i:1']];

    assert.deepEqual(rowsToValues(rows, { types: 'II', sortMode: 'nosort' }), ['9', '1', '10', '2', '10', '1']);
    assert.deepEqual(rowsToValues(rows, { types: 'II', sortMode: 'rowsort' }), ['10', '1', '10', '2', '9', '1']);
    assert.deepEqual(rowsToValues(rows, { types: 'II', sortMode: 'valuesort' }), ['1', '1', '10', '10', '2', '9']);
  });
});

describe('judgeSqllogictest', () =>
{
  const failure = { stage: 'preparing', message: 'no such table: t' };
  const taken = { rows: [], failure: null };

  it('holds a statement to whether it is taken', () =>
  {
    const [good, bad] = [true, false].map((isTaken) => ({ expectation: { type: 'statement', isTaken: isTaken } }));

    assert.equal(judgeSqllogictest(good, taken, new Map()), null);
    assert.equal(judgeSqllogictest(bad, { rows: [], failure: failure }, new Map()), null);
    assert.equal(judgeSqllogictest(good, { rows: [], failure: failure }, new Map()), 'fails: no such table: t');
    assert.equal(judgeSqllogictest(bad, taken, new Map()), 'takes what is an error');
  });

  it('holds the rows of a query to their values, or to their hash above the threshold', () =>
  {
    const answer = { rows: [['i:1'], ['i:2']], failure: null };
    const hash = hashValues(['1', '2']);

    assert.equal(hash, '2 values hashing to 6ddb4095eb719e2a9f0a3f95677d24e0');
    assert.equal(judgeSqllogictest(buildQuery({ values: ['1', '2'] }), answer, new Map()), null);
    assert.equal(judgeSqllogictest(buildQuery({ hashThreshold: 1, values: [hash] }), answer, new Map()), null);
    assert.equal(judgeSqllogictest(buildQuery({ hashThreshold: 0, values: ['1', '2'] }), answer, new Map()), null);
    assert.equal(judgeSqllogictest(buildQuery({ values: ['1'] }), answer, new Map()), 'gives other rows');
    assert.equal(judgeSqllogictest(buildQuery({ types: 'II' }), answer, new Map()), 'gives another number of columns');
  });

  it('takes a fault of the run for the end of the rows, and one before it for a failure', () =>
  {
    const running = { rows: [['i:1']], failure: { ...failure, stage: 'running' } };

    assert.equal(judgeSqllogictest(buildQuery({ values: ['1'] }), running, new Map()), null);
    assert.equal(
      judgeSqllogictest(buildQuery({}), { rows: [], failure: failure }, new Map()),
      'fails: no such table: t',
    );
  });

  it('wants one result for each label', () =>
  {
    const labels = new Map();
    const judge = (value) =>
      judgeSqllogictest(buildQuery({ label: 'x', values: [value] }), { rows: [[`i:${value}`]], failure: null }, labels);

    assert.equal(judge('1'), null);
    assert.equal(judge('1'), null);
    assert.equal(judge('2'), 'gives another result than the records before with the label x');
  });
});
