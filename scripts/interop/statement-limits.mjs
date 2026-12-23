// The statements that grow past the limits of SQLite.

const repeatTerm = (term, count, separator) =>
{
  return Array(count).fill(term).join(separator);
};

// message is the row of the README of sqlite_syntax a statement past the limit is refused with. limit is the name of
// the limit in the shell, or null for the one that no setting changes. values are those the limit is tried with: a low
// one, and the default but for the length of a statement, which is a billion bytes. buildStatement gives a statement
// that first passes a limit of value for a count from a little below value to one above it.
export const statementLimits = [
  {
    message: 'string or blob too big',
    limit: 'sql_length',
    values: [40],
    buildStatement: (count) => `SELECT '${'a'.repeat(count)}'`,
  },
  {
    message: 'Expression tree is too large (maximum depth …)',
    limit: 'expr_depth',
    values: [40, 1000],
    buildStatement: (count) => `SELECT ${repeatTerm('1', count, '+')}`,
  },
  {
    message: 'Recursion limit',
    limit: 'parser_depth',
    // The stack of the parser begins with 50 entries, whatever the limit is.
    values: [60, 2500],
    buildStatement: (count) => `SELECT ${'('.repeat(count)}1${')'.repeat(count)}`,
  },
  {
    message: 'too many terms in compound SELECT',
    limit: 'compound_select',
    values: [40, 500],
    buildStatement: (count) => repeatTerm('SELECT 1', count, ' UNION ALL '),
  },
  {
    message: 'too many columns on …',
    limit: 'column',
    values: [40, 2000],
    buildStatement: (count) => `CREATE TABLE wide(${Array.from({ length: count }, (_, i) => `c${i}`).join(',')})`,
  },
  {
    message: 'too many columns in set list',
    limit: 'column',
    values: [40, 2000],
    buildStatement: (count) => `UPDATE t SET ${repeatTerm('b=1', count, ',')}`,
  },
  {
    message: 'too many columns in index',
    limit: 'column',
    values: [40, 2000],
    buildStatement: (count) => `CREATE INDEX wide ON t(${repeatTerm('b', count, ',')})`,
  },
  {
    message: 'too many terms in ORDER BY clause',
    limit: 'column',
    values: [40, 2000],
    buildStatement: (count) => `SELECT group_concat(b ORDER BY ${repeatTerm('c', count, ',')}) FROM t`,
  },
  {
    message: 'too many FROM clause terms, max: …',
    limit: null,
    values: [200],
    buildStatement: (count) => `SELECT 1 FROM ${repeatTerm('t', count, ',')}`,
  },
  {
    message: 'too many arguments on function …',
    limit: 'function_arg',
    values: [40, 1000],
    buildStatement: (count) => `SELECT max(${repeatTerm('1', count, ',')})`,
  },
  {
    message: 'variable number must be between ?1 and ?…',
    limit: 'variable_number',
    values: [40, 32_766],
    buildStatement: (count) => `SELECT ?${count}`,
  },
  {
    message: 'too many SQL variables',
    limit: 'variable_number',
    values: [40, 32_766],
    // A parameter without a number takes the one behind the largest so far.
    buildStatement: (count) => `SELECT ?${count - 1}, ?`,
  },
];
