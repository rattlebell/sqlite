import assert from 'node:assert/strict';

import { startDatabase } from '../planner/sessions.mjs';
import { isPicked, repeatByWeight } from '../random.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { findSearchDifferences, openSearchSession } from './sessions.mjs';

// Tables of FTS5 whose shadow tables were written over by SQL, so that both sides meet the same damage.

const inTransaction = (statements) => statements.flatMap((statement) => ['BEGIN', statement, 'ROLLBACK']);

// What each damaged table is asked for, by the words first and second, which its rows have: whole doclists in both
// directions, parts of them, their positions, the check, and changes, each of which is undone.
export const buildDamageStatements = ({ table, first, second, rowid }) =>
{
  const match = `FROM ${table} WHERE ${table} MATCH`;

  return [
    `SELECT rowid ${match} '${first}'`,
    `SELECT rowid ${match} '${first}' ORDER BY rowid DESC`,
    `SELECT rowid ${match} '${first}' AND rowid > ${rowid}`,
    `SELECT rowid ${match} '${first} AND ${second}'`,
    `SELECT rowid ${match} '${first} NOT ${second}*'`,
    `SELECT rowid ${match} '${first.slice(0, 1)}*'`,
    `SELECT rowid, highlight(${table}, 0, '[', ']'), snippet(${table}, -1, '[', ']', '...', 5) ${match} '${second}'`,
    `SELECT rowid, rank ${match} '${second}*' ORDER BY rank`,
    `SELECT rowid FROM ${table} WHERE rowid = ${rowid}`,
    `INSERT INTO ${table}(${table}) VALUES('integrity-check')`,
    ...inTransaction([
      `DELETE FROM ${table} WHERE rowid = ${rowid}`,
      `INSERT INTO ${table}(rowid) VALUES(${rowid + 1000})`,
      `INSERT INTO ${table}(${table}, rank) VALUES('merge', -100)`,
      `INSERT INTO ${table}(${table}) VALUES('optimize')`,
      `INSERT INTO ${table}(${table}) VALUES('rebuild')`,
    ]),
  ];
};

// Whether the package ends in an error for damage where sqlite3 gives an answer or tells of another place. The README
// of sqlite_fts5 names the damage that SQLite reads on behind, so that it meets another one later on or none.
const isStricter = (difference) => difference.includes('\nthe package fails running with 267: ');

const expectCount = (reason, differences, count) =>
{
  assert.equal(differences.length, count, `${differences.length} answers differ ${reason}, where the case states ${count}:

${differences.join('\n\n')}`);
};

// Throws unless as many answers differ as is stated: strictCount of them since the package is stricter, and
// readOnCount since SQLite reads on behind the end of a position list or of a segment, and so has other rows or an
// error where the package has none. What makes the damages is fixed, so another number is a change of an answer.
export const expectStatedDifferences = (differences, { strictCount = 0, readOnCount = 0 }) =>
{
  const strict = differences.filter(isStricter);
  const others = differences.filter((difference) => !isStricter(difference));
  expectCount('since the package is stricter', strict, strictCount);
  expectCount('since SQLite reads on', others, readOnCount);
};

// Runs statements over the table that setup makes, once for each damage: a statement or a list of them, which sqlite3
// runs behind it. An answer that differs leaves the counters of a connection others, so they do not count.
export const findDamageDifferences = async (bench, { encoding, setup, damages, statements }) =>
{
  const session = await openSearchSession(bench, { encoding: encoding });
  const differences = [];

  for (const damage of damages)
  {
    // Until a commit FTS5 holds the rows in memory, where no damage meets them.
    const damaged = [...setup, 'COMMIT', 'BEGIN', ...[damage].flat()].map(encodeStatement);
    await startDatabase(session, { encoding: encoding, setup: damaged, writesShadowTables: true });
    const found = await findSearchDifferences(session, statements, { toComparedCounters: () => [] });
    differences.push(...found.map((difference) => `${[damage].flat().join('\n')}\n${difference}`));
  }

  return differences;
};

const pickByte = (random) => random.pickFrom([0, 1, 2, 3, 4, 127, 128, 255, random.pickBelow(256), random.pickBelow(256)]);

const toHex = (bytes) => bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');

// One of the first rows of a table in the order of its key, or of the last ones.
const writeRowCondition = (random, table, key) =>
{
  const direction = random.pickFrom(['ASC', 'DESC']);

  return `(${key}) = (SELECT ${key} FROM ${table} ORDER BY ${key} ${direction} LIMIT 1 OFFSET ${random.pickBelow(8)})`;
};

// Writes over a few bytes of a blob, which can make it longer, or ends it early.
const writeBlob = (random, column) =>
{
  const start = `abs(${random.pickBelow(4000)} % max(length(${column}), 1))`;
  const bytes = toHex(Array.from({ length: random.pickFrom([1, 1, 1, 2, 5]) }, () => pickByte(random)));
  const width = random.pickFrom([bytes.length / 2, bytes.length / 2, 0, 3]);
  const kept = `substr(${column}, 1, ${start})`;

  return isPicked(random, 6)
    ? `CAST(${kept} AS BLOB)`
    : `CAST(${kept} || x'${bytes}' || substr(${column}, ${start} + ${width + 1}) AS BLOB)`;
};

const damageKinds = repeatByWeight([
  [12, (random, table) => `UPDATE ${table}_data SET block = ${writeBlob(random, 'block')}
    WHERE ${writeRowCondition(random, `${table}_data`, 'id')}`],
  [2, (random, table) => `UPDATE ${table}_data SET block = ${writeBlob(random, 'block')} WHERE id = 10`],
  [1, (random, table) => `UPDATE ${table}_data SET block = ${writeBlob(random, 'block')} WHERE id = 1`],
  [1, (random, table) => `DELETE FROM ${table}_data WHERE ${writeRowCondition(random, `${table}_data`, 'id')}`],
  [1, (random, table) => `UPDATE OR REPLACE ${table}_idx SET term = ${writeBlob(random, 'term')}
    WHERE ${writeRowCondition(random, `${table}_idx`, 'segid, term')}`],
  [1, (random, table) => `UPDATE ${table}_idx SET pgno = pgno + ${random.pickFrom([-2, -1, 1, 2, 100])}
    WHERE ${writeRowCondition(random, `${table}_idx`, 'segid, term')}`],
  [1, (random, table) => `DELETE FROM ${table}_idx WHERE ${writeRowCondition(random, `${table}_idx`, 'segid, term')}`],
]);

// A statement that damages the index of a table.
export const buildDamage = (random, table) => random.pickFrom(damageKinds)(random, table);
