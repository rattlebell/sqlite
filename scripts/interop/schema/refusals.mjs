import { parseMarkdownTable } from '../../rules/markdown-table.mjs';
import { compareAnswers } from '../syntax/judging.mjs';
import { findRefusal, parseMessageCell } from '../syntax/refusals.mjs';

const MESSAGE_COLUMN = 'Message of SQLite';
const REASON_COLUMN = 'What decides it';

// The table of the section "Messages that are due elsewhere" in the README of sqlite_schema: those of the part of SQLite
// that plans and codes a query.
export const parsePlannerRefusals = (readme) =>
{
  return parseMarkdownTable(readme, [MESSAGE_COLUMN, REASON_COLUMN]).map((row) => parseMessageCell(row[MESSAGE_COLUMN]));
};

// Holds the answer of the package about a statement to that of sqlite3. What the package takes and sqlite3 refuses is
// left to the planner, or a fault.
export const judgePreparation = (plannerRefusals, sqliteAnswer, packageAnswer) =>
{
  return compareAnswers(sqliteAnswer, packageAnswer, ({ message }) =>
    packageAnswer.isTaken && findRefusal(plannerRefusals, message) === null ? 'only sqlite3 refuses it' : null,
  );
};
