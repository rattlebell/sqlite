import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildAggregateCall, buildCall, buildColumnCalls, buildWindowCall, createLimitCases, findAnswerDifferences,
  findLimitedDifferences, isSameLength, pickWindowQuestion, toCall,
} from './functions.mjs';
import { createRandom } from './random.mjs';
import { toWordSql, toWordsSql } from './values.mjs';

// A program that keeps what it is asked and answers each command by answerOf.
const createProgram = (answerOf) =>
{
  const asked = [];

  return {
    asked: asked,
    ask: async (command) =>
    {
      asked.push(command);

      return answerOf(command);
    },
  };
};

// Both programs take each setting, sqlite3 gives every length as sqliteAnswer, and the test program the word b:00.
const createBench = (sqliteAnswer) =>
{
  const sqlite = createProgram((command) =>
  {
    const settings = { '.filectrl reserve_bytes 0': '0', 'PRAGMA encoding;': 'UTF-8' };

    return command.startsWith('SELECT octet_length') ? sqliteAnswer : settings[command] ?? '';
  });
  const functions = createProgram((command) => (command.startsWith('open') ? 'ok' : 'ok b:00'));

  return {
    steps: [],
    sqlite: sqlite,
    functions: functions,
    startSqlite: () => sqlite,
    startTestProgram: () => functions,
  };
};

describe('buildCall', () =>
{
  it('asks both programs for the same call', () =>
  {
    assert.deepEqual(buildCall({ name: 'substr', words: ['t:6162', 'i:-1'] }), {
      expression: "substr(CAST(x'6162' AS TEXT), -1)",
      sql: `WITH r(v) AS MATERIALIZED (SELECT substr(CAST(x'6162' AS TEXT), -1)) SELECT ${toWordSql('v')} FROM r;`,
      command: 'call binary substr/2 t:6162,i:-1',
    });
  });

  it('gives the first argument the collation', () =>
  {
    const { expression, command } = buildCall({ name: 'max', words: ['b:00', 'null'], collation: 'nocase' });

    assert.equal(expression, "max(x'00' COLLATE nocase, NULL)");
    assert.equal(command, 'call nocase max/2 b:00,null');
  });

  it('writes a call without arguments as the row -', () =>
  {
    assert.equal(buildCall({ name: 'pi', words: [] }).command, 'call binary pi/0 -');
  });

  it('asks sqlite3 for another answer of the result', () =>
  {
    const { sql } = buildCall({ name: 'hex', words: ['i:1'], answerSql: 'octet_length(v)' });

    assert.equal(sql, 'WITH r(v) AS MATERIALIZED (SELECT hex(1)) SELECT octet_length(v) FROM r;');
  });

  it('puts quotes around the name of an operator for sqlite3 alone', () =>
  {
    const { expression, command } = buildCall({ name: '->>', words: ['j:5b5d', 'i:0'] });

    assert.equal(expression, "\"->>\"(json(CAST(x'5b5d' AS TEXT)), 0)");
    assert.equal(command, 'call binary ->>/2 j:5b5d,i:0');
  });

  it('asks both programs for the outer function on the answer of the call', () =>
  {
    assert.deepEqual(buildCall({ name: 'json_quote', words: ['i:1'], outerName: 'jsonb' }), {
      expression: 'jsonb(json_quote(1))',
      sql: `WITH r(v) AS MATERIALIZED (SELECT jsonb(json_quote(1))) SELECT ${toWordSql('v')} FROM r;`,
      command: 'on jsonb call binary json_quote/1 i:1',
    });
  });
});

describe('toCall', () =>
{
  it('parts the name from the words, of which there can be none', () =>
  {
    assert.deepEqual(toCall(['substr', 't:61', 'i:1']), { name: 'substr', words: ['t:61', 'i:1'] });
    assert.deepEqual(toCall(['pi']), { name: 'pi', words: [] });
  });
});

describe('buildColumnCalls', () =>
{
  it('gives each call its own arguments from one row, and keeps the order of the calls', () =>
  {
    const calls = [
      { name: 'max', words: ['i:1', 'i:2'], collation: 'nocase' },
      { name: 'pi', words: [] },
      { name: 'json', words: ['t:31'], outerName: 'jsonb' },
    ];
    const input = "input(id, sort_key, a1, a2, a3) AS MATERIALIZED (VALUES (1, 0, 1, 2, CAST(x'31' AS TEXT)))";
    const columns = 'max(a1 COLLATE nocase, a2), pi(), jsonb(json(a3))';
    const results = `r(v1, v2, v3) AS MATERIALIZED (SELECT ${columns} FROM input)`;

    assert.deepEqual(buildColumnCalls(calls), {
      expression: `${columns} over the row i:1,i:2,t:31`,
      sql: `WITH ${input}, ${results} SELECT ${toWordsSql(['v1', 'v2', 'v3'])} FROM r;`,
      command: 'columns call nocase max/2 i:1,i:2 then call binary pi/0 - then on jsonb call binary json/1 t:31',
    });
  });
});

describe('buildAggregateCall', () =>
{
  it('asks both programs for the outer function on what the rows give', () =>
  {
    const call = { name: 'max', argumentCount: 1, rows: [['i:1']], outerName: 'subtype' };
    const { expression, sql, command } = buildAggregateCall(call);

    assert.equal(expression, 'subtype(max(a1)) over the rows i:1');
    assert.ok(sql.includes('r(v) AS MATERIALIZED (SELECT subtype(max(a1)) FROM input)'));
    assert.equal(command, 'on subtype aggregate binary max/1 i:1');
  });

  it('gives a text of JSON its subtype in the call, in the rows that have one', () =>
  {
    const call = { name: 'json_group_object', argumentCount: 2, rows: [['t:61', 'j:5b5d'], ['t:62', 'i:1']] };
    const { expression, sql, command } = buildAggregateCall(call);
    const rows = "(1, 0, CAST(x'61' AS TEXT), CAST(x'5b5d' AS TEXT), 1), (2, 1, CAST(x'62' AS TEXT), 1, 0)";

    assert.ok(sql.startsWith(`WITH input(id, sort_key, a1, a2, is_json2) AS MATERIALIZED (VALUES ${rows}),`));
    assert.ok(expression.startsWith('json_group_object(a1, iif(is_json2, json(a2), a2)) over the rows'));
    assert.equal(command, 'aggregate binary json_group_object/2 t:61,j:5b5d t:62,i:1');
  });

  it('gathers the rows in their order', () =>
  {
    const call = { name: 'group_concat', argumentCount: 2, rows: [['i:1', 'b:2c'], ['null', 'i:0']] };
    const input = "input(id, sort_key, a1, a2) AS MATERIALIZED (VALUES (1, 0, 1, x'2c'), (2, 1, NULL, 0))";
    const result = 'r(v) AS MATERIALIZED (SELECT group_concat(a1, a2) FROM input)';

    assert.deepEqual(buildAggregateCall(call), {
      expression: 'group_concat(a1, a2) over the rows i:1,b:2c null,i:0',
      sql: `WITH ${input}, ${result} SELECT ${toWordSql('v')} FROM r;`,
      command: 'aggregate binary group_concat/2 i:1,b:2c null,i:0',
    });
  });

  it('takes a group without rows, and rows without arguments', () =>
  {
    const empty = buildAggregateCall({ name: 'max', argumentCount: 1, rows: [], collation: 'rtrim' });

    assert.ok(empty.sql.startsWith('WITH input(id, sort_key, a1) AS MATERIALIZED (SELECT NULL, NULL, NULL WHERE 0),'));
    assert.ok(empty.sql.includes('SELECT max(a1 COLLATE rtrim) FROM input'));
    assert.equal(empty.command, 'aggregate rtrim max/1');
    assert.equal(
      buildAggregateCall({ name: 'count', argumentCount: 0, rows: [[], []] }).command,
      'aggregate binary count/0 - -',
    );
  });
});

describe('buildWindowCall', () =>
{
  const rows = [{ key: 0, words: ['i:7'] }, { key: 0, words: ['null'] }];

  it('asks for the answer of each row', () =>
  {
    const frame = { preceding: 'unbounded', following: 2, excludesCurrent: true };
    const frameSql = 'ORDER BY sort_key ROWS BETWEEN unbounded PRECEDING AND 2 FOLLOWING EXCLUDE CURRENT ROW';
    const input = 'input(id, sort_key, a1) AS MATERIALIZED (VALUES (1, 0, 7), (2, 0, NULL))';
    const results = `r(id, v) AS MATERIALIZED (SELECT id, sum(a1) OVER (${frameSql}) FROM input)`;

    assert.deepEqual(buildWindowCall({ name: 'sum', argumentCount: 1, rows: rows, frame: frame }), {
      expression: `sum(a1) OVER (${frameSql}) over the rows 0=i:7 0=null`,
      sql: `WITH ${input}, ${results} SELECT group_concat(${toWordSql('v')}, ',' ORDER BY id) FROM r;`,
      command: 'window binary sum/1 unbounded:2:exclude 0=i:7 0=null',
    });
  });

  it('leaves out EXCLUDE for a frame with the current row', () =>
  {
    const frame = { preceding: 1, following: 0, excludesCurrent: false };
    const { sql, command } = buildWindowCall({ name: 'sum', argumentCount: 1, rows: rows, frame: frame });

    assert.ok(sql.includes('ROWS BETWEEN 1 PRECEDING AND 0 FOLLOWING)'));
    assert.equal(command, 'window binary sum/1 1:0 0=i:7 0=null');
  });
});

describe('pickWindowQuestion', () =>
{
  const random = createRandom(0);
  const commands = Array.from({ length: 500 }, () =>
  {
    return pickWindowQuestion(random, { name: 'rank', argumentCount: 0 }, () => []).command;
  });
  const keysOf = (command) => command.split(' ').slice(4).map((row) => Number(row.slice(0, row.indexOf('='))));

  it('gives at least one row, and keys that do not fall', () =>
  {
    for (const command of commands)
    {
      const keys = keysOf(command);

      assert.ok(keys.length >= 1);
      assert.deepEqual(keys, keys.toSorted((left, right) => left - right));
    }
  });

  it('gives peers and rows without one, and frames with and without a start and the current row', () =>
  {
    const hasPeers = (command) => new Set(keysOf(command)).size < keysOf(command).length;

    for (const isKind of [hasPeers, (command) => / unbounded:/u.test(command), (command) => /:exclude /u.test(command)])
    {
      assert.ok(commands.some(isKind));
      assert.ok(!commands.every(isKind));
    }
  });
});

describe('isSameLength', () =>
{
  it('takes a text or a blob that is as long as sqlite3 says', () =>
  {
    assert.equal(isSameLength('ok 2', 'ok t:6162'), true);
    assert.equal(isSameLength('ok 1', 'ok b:ff'), true);
    assert.equal(isSameLength('ok 0', 'ok t:'), true);
    assert.equal(isSameLength('ok ', 'ok null'), true);
  });

  it('refuses another length, and NULL in place of an empty text', () =>
  {
    assert.equal(isSameLength('ok 3', 'ok t:6162'), false);
    assert.equal(isSameLength('ok 4', 'ok t:6162'), false);
    assert.equal(isSameLength('ok ', 'ok t:'), false);
    assert.equal(isSameLength('ok 0', 'ok null'), false);
  });

  it('takes the same error alone', () =>
  {
    assert.equal(isSameLength('error string or blob too big', 'error string or blob too big'), true);
    assert.equal(isSameLength('error string or blob too big', 'error out of memory'), false);
    assert.equal(isSameLength('error string or blob too big', 'ok t:6162'), false);
    assert.equal(isSameLength('ok 2', 'error string or blob too big'), false);
  });
});

describe('findAnswerDifferences', () =>
{
  const askBoth = (sqliteAnswer, functionsAnswer, calls = [{ name: 'abs', words: ['i:-1'] }]) =>
  {
    const programs = {
      sqlite: createProgram(() => sqliteAnswer),
      functions: createProgram(() => functionsAnswer),
      encoding: 'UTF-8',
    };

    return findAnswerDifferences(programs, calls.map(buildCall));
  };

  it('reads the answer and the error of sqlite3 as the test program writes them', async () =>
  {
    assert.deepEqual(await askBoth('i:1', 'ok i:1'), []);
    assert.deepEqual(await askBoth('Error near line 7: integer overflow', 'error integer overflow'), []);
    assert.deepEqual(await askBoth('Parse error near line 7: no such column', 'error no such column'), []);
  });

  it('names the call and both answers where they differ', async () =>
  {
    assert.deepEqual(await askBoth('i:1', 'ok i:2'), [
      'abs(-1) in UTF-8: sqlite3 ok i:1, sqlite_functions ok i:2',
    ]);
  });

  it('writes the call whole, so that a reader can ask it again', async () =>
  {
    const zeros = '00'.repeat(100);
    const differences = await askBoth('i:1', 'ok i:2', [{ name: 'instr', words: [`b:${zeros}`, 'i:7'] }]);

    assert.deepEqual(differences, [`instr(x'${zeros}', 7) in UTF-8: sqlite3 ok i:1, sqlite_functions ok i:2`]);
  });

  it('cuts a very long call, and names its place among the questions', async () =>
  {
    const calls = ['00', '00'.repeat(5000)].map((digits) => ({ name: 'hex', words: [`b:${digits}`] }));
    const [, difference] = await askBoth('i:1', 'ok i:2', calls);

    assert.ok(difference.length < 5000);
    assert.ok(difference.includes('00 (cut from 10008 characters, question 2) in UTF-8: sqlite3 ok i:1,'));
  });
});

describe('findLimitedDifferences', () =>
{
  it('leaves out each call with an argument over the limit, and asks the others by their place', async () =>
  {
    const bench = createBench('1');
    const calls = [60, 61, 59].map((length) => ({ name: 'hex', words: ['i:1', `b:${'00'.repeat(length)}`] }));
    const differences = await findLimitedDifferences(bench, { encoding: 'UTF-8', lengthLimit: 60 }, calls);

    assert.deepEqual(differences, []);
    assert.deepEqual(bench.functions.asked, [
      'open UTF-8 utc 60',
      `call binary hex/2 i:1,b:${'00'.repeat(60)}`,
      `call binary hex/2 i:1,b:${'00'.repeat(59)}`,
    ]);
    assert.deepEqual(bench.sqlite.asked.slice(-3), [
      '.limit length 60',
      'SELECT octet_length(hex(a1,a2))FROM t WHERE id=1;',
      'SELECT octet_length(hex(a1,a2))FROM t WHERE id=2;',
    ]);
  });

  it('gives an aggregate all of its rows', async () =>
  {
    const bench = createBench('1');
    const aggregate = { name: 'group_concat', argumentCount: 1, rows: [['i:1'], ['null']] };
    const differences = await findLimitedDifferences(bench, { encoding: 'UTF-8', lengthLimit: 70 }, [aggregate]);

    assert.deepEqual(differences, []);
    assert.equal(bench.functions.asked.at(-1), 'aggregate binary group_concat/1 i:1 null');
    assert.ok(bench.sqlite.asked.includes('INSERT INTO t VALUES (1, 1), (1, NULL);'));
    assert.equal(bench.sqlite.asked.at(-1), 'SELECT octet_length(group_concat(a1))FROM t WHERE id=1;');
  });
});

describe('createLimitCases', () =>
{
  it('goes through every limit before it fails with the differences of all', async () =>
  {
    const bench = createBench('2');
    const buildCalls = (_, encoding, limit) => [{ name: 'zeroblob', words: [`i:${limit}`] }];
    const [firstCase] = createLimitCases(0, [{ name: 'zeroblob', limits: [60, 1000], buildCalls: buildCalls }]);

    assert.equal(firstCase.name, 'functions: zeroblob, UTF-8');
    await assert.rejects(firstCase.run(bench), (error) =>
    {
      return ['2 answers differ', 'limit 60: zeroblob(60)', 'limit 1000: zeroblob(1000)'].every((text) =>
        error.message.includes(text),
      );
    });
  });
});
