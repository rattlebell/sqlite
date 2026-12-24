import { formatRow } from '../values.mjs';

// The difference of two lists of rows of words, with subject before it, or none. Two rows of other words can look the
// same to a reader, such as those of 1 and '1', so the words stand behind each row.
export const findRowDifferences = (subject, { sqliteRows, packageRows }, encoding) =>
{
  if (sqliteRows.join('\n') === packageRows.join('\n'))
  {
    return [];
  }

  const formatRows = (rows) => rows.map((row) => `${formatRow(row, encoding)} [${row}]`).join('\n');

  return [`${subject}\nsqlite3: ${formatRows(sqliteRows)}\npackage: ${formatRows(packageRows)}`];
};
