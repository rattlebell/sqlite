import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { askForValue, expectAnswer } from '../bench.mjs';
import { formatHeredoc, hexToStatement, statementToHex } from '../syntax/questions.mjs';
import { parsePlannerRefusals } from './refusals.mjs';

// What the cases share that hold a schema and statements over it against sqlite3.

export const readmePath = join(import.meta.dirname, '..', '..', '..', 'packages/sqlite_schema/README.md');

export const openSchemaSession = async (bench) =>
{
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, '.mode list\n.explain off', '');

  return {
    restartSteps: bench.restartSteps,
    sqlite: sqlite,
    schema: bench.startTestProgram('schema'),
    plannerRefusals: parsePlannerRefusals(await readFile(readmePath, 'utf8')),
  };
};

// The statements of tests/src/sqlite_schema/corpus, those over one schema together: { creations, statements }.
export const askForSchemaCorpus = async (session) =>
{
  const rows = (await askForValue(session.schema, 'corpus')).split(';').map((row) => row.split(':'));
  const statementsBySchema = Map.groupBy(rows, ([, creations]) => creations);

  return Array.from(statementsBySchema, ([creations, entries]) => ({
    creations: creations.split(',').filter((creation) => creation !== '').map(hexToStatement),
    statements: entries.map(([statement]) => hexToStatement(statement)),
  }));
};

// Has both programs begin anew with what the CREATE statements make.
export const setSchema = async (session, creations) =>
{
  await expectAnswer(session.sqlite, '.open :memory:', '');
  await session.sqlite.ask(['.dbconfig dqs_ddl on', '.dbconfig dqs_dml on'].join('\n'));

  for (const creation of creations)
  {
    await expectAnswer(session.sqlite, formatHeredoc([creation]), '');
  }

  await expectAnswer(session.schema, `define ${creations.map(statementToHex).join(',')}`, 'ok defined');
};
