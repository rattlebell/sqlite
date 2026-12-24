import assert from 'node:assert/strict';

import { expectNoDifferences } from '../../differences.mjs';
import { encodings } from '../../layouts.mjs';
import { compareStatement, findDamage, openPlannerSession, startDatabase } from '../../planner/sessions.mjs';
import { buildChange, buildStatement } from '../../planner/statements.mjs';
import { buildConstrainedTable, buildIndexedTable, buildTable } from '../../planner/tables.mjs';
import { decodeStatement } from '../../syntax/questions.mjs';
import { createSeedCases } from '../../topics.mjs';

const TABLE_COUNT = 150;
const STATEMENTS_PER_TABLE = 40;

// Another seed than 0 tries statements that no run before had: PLANNER_SEED=7 scripts/check-against-sqlite.sh
const firstSeed = Number(process.env.PLANNER_SEED ?? 0);

// Left out until the planner weighs an index that a statement builds for itself: SQLite takes none for a single table,
// but the way over it changes which other ways stay in the list, and in which order. whereLoopAddBtree in where.c.
const settings = ['PRAGMA automatic_index = OFF;'];

const HIGHEST_ROWID = 9223372036854775807n;
const MOST_ROWS_OF_INSERT = 5n;

// Whether an INSERT can come to the highest rowid and go on behind it, where the next one is random. word is a value of
// a row as compareStatement gives it.
const isNearHighestRowid = (word) =>
{
  return /^i:\d+$/u.test(word) && HIGHEST_ROWID - BigInt(word.slice(2)) < MOST_ROWS_OF_INSERT;
};

// Every row of a table, with its rowid where it has one.
const readTable = ({ name, keys }) =>
{
  return `SELECT ${keys.includes('rowid') ? 'rowid, ' : ''}* FROM ${name}`;
};

// What a session does: the tables it is over, how it builds a statement, and whether that changes the table, whose rows
// are then compared behind it. fewestTaken is the smallest share of the statements that is taken, so that the comparison
// is one of rows and not of refusals.
const kinds = [
  { name: 'statements', buildTable: buildTable, build: buildStatement, isChange: false, fewestTaken: 0.5 },
  { name: 'searches', buildTable: buildIndexedTable, build: buildStatement, isChange: false, fewestTaken: 0.5 },
  { name: 'changes', buildTable: buildConstrainedTable, build: buildChange, isChange: true, fewestTaken: 0.4 },
];

// Runs statements over one table: { takenCount, differences }.
const compareOverTable = async (session, random, { kind, table, encoding }) =>
{
  const differences = [];
  let takenCount = 0;

  for (let i = 0; i < STATEMENTS_PER_TABLE; i += 1)
  {
    const statement = kind.build(random, table, encoding);
    const { isTaken, difference } = await compareStatement(session, statement);
    const read = kind.isChange ? await compareStatement(session, readTable(table)) : { rows: [], difference: null };
    takenCount += isTaken ? 1 : 0;
    differences.push(...(difference === null ? [] : [difference]));
    differences.push(...(read.difference === null ? [] : [`${decodeStatement(statement)}\n${read.difference}`]));

    // Behind a difference the two tables are not the same any more.
    const isApart = kind.isChange && differences.length > 0;

    if (isApart || read.rows.some((row) => row.split(',').some(isNearHighestRowid)))
    {
      break;
    }
  }

  return { takenCount: takenCount, differences: differences };
};

const compareRandomStatements = async (bench, { kind, seed, random, encoding }) =>
{
  const session = await openPlannerSession(bench);
  const differences = [];
  let takenCount = 0;

  for (let i = 0; i < TABLE_COUNT; i += 1)
  {
    bench.restartSteps(`seed ${seed}`, `table ${i}`);
    const table = kind.buildTable(random, encoding);
    await startDatabase(session, { encoding: encoding, setup: table.setup, settings: settings });
    const compared = await compareOverTable(session, random, { kind: kind, table: table, encoding: encoding });
    takenCount += compared.takenCount;
    differences.push(...[...compared.differences, ...(await findDamage(session))].map((difference) =>
      `seed ${seed}, table ${i} in ${encoding}: ${table.setup.join(';\n')}\n${difference}`));
  }

  bench.restartSteps(`seed ${seed}`);
  expectNoDifferences(differences);
  const statementCount = TABLE_COUNT * STATEMENTS_PER_TABLE;
  assert.ok(
    takenCount >= kind.fewestTaken * statementCount,
    `sqlite3 takes only ${takenCount} of ${statementCount} statements`,
  );
};

export const plannerStatementCases = kinds.flatMap((kind) => encodings.flatMap((encoding, i) =>
  createSeedCases(
    `planner: ${TABLE_COUNT * STATEMENTS_PER_TABLE} ${kind.name} over one table, ${encoding}`,
    [firstSeed + i],
    (bench, { seed, random }) =>
      compareRandomStatements(bench, { kind: kind, seed: seed, random: random, encoding: encoding }),
  )));
