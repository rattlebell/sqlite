import assert from 'node:assert/strict';

import { askForValue, expectAnswer } from '../bench.mjs';
import { askPackage, PACKAGE_DATABASE } from '../planner/sessions.mjs';
import { statementToHex } from '../syntax/questions.mjs';

// The answers of tests/src/interop/statement_operations.rt to texts for which sqlite3 has none to compare: the
// sessions take a statement without a plan for one that is refused, and the shell cannot be sent a NUL.

const startOverTable = async (bench, commandSet) =>
{
  const program = bench.startTestProgram(commandSet);
  await expectAnswer(program, `open ${PACKAGE_DATABASE}`, 'ok');
  await expectAnswer(program, `run ${statementToHex('CREATE TABLE t(a)')}`, 'ok rows ');

  return program;
};

// place is where the text of a plan ends, and null where there is no statement to plan.
const plannedTexts = [
  { name: 'a statement with a parameter', text: 'SELECT a FROM t WHERE a = ?1', place: 28 },
  { name: 'a comment alone', text: '-- a', place: null },
  { name: 'a semicolon alone', text: ' ;', place: null },
  { name: 'a statement behind a semicolon', text: ';SELECT 1', place: 9 },
  { name: 'a statement behind semicolons and a comment', text: ' ; /* a */ ;SELECT 1; SELECT 2', place: 21 },
];

const checkPlan = async (bench, commandSet, { text, place }) =>
{
  const program = await startOverTable(bench, commandSet);
  const answer = await askForValue(program, `plan ${statementToHex(text)}`);

  assert.equal(answer.split(' ').slice(0, 2).join(' '), place === null ? 'empty' : `lines ${place}`);
};

// The package refuses a NUL, at which the planner ends the text as SQLite does.
const textsWithNul = [
  { commandSet: 'planner', message: null },
  { commandSet: 'fts5', message: null },
  { commandSet: 'connection', message: 'unrecognized token: ""' },
];

const checkNul = async (bench, { commandSet, message }) =>
{
  const program = await startOverTable(bench, commandSet);

  for (const { text, rows } of [{ text: '\0', rows: [] }, { text: 'SELECT 1;\0SELECT 2', rows: ['i:1'] }])
  {
    const answer = await askPackage({ packageProgram: program }, text);
    assert.deepEqual([answer.rows, answer.failure?.message ?? null], [rows, message], JSON.stringify(text));
  }
};

export const statementCommandCases = [
  ...['planner', 'connection'].flatMap((commandSet) =>
    plannedTexts.map((planned) => ({
      name: `statement commands: ${commandSet} plans ${planned.name}`,
      run: (bench) => checkPlan(bench, commandSet, planned),
    }))),
  ...textsWithNul.map((withNul) => ({
    name: `statement commands: ${withNul.commandSet} comes to an end at a NUL`,
    run: (bench) => checkNul(bench, withNul),
  })),
];
