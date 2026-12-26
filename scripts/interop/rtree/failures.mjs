// Where the package fails by another code or at another stage than the shell shows, as adaptFailure of compareStatement
// has it.

const DAMAGED_TABLE = '267';

// The shell asks for no extended result codes, so sqlite3 cuts that of a statement within a function to 11.
export const withExtendedCode = (sqliteFailure, packageFailure) =>
{
  const isCut = sqliteFailure.code === '11' && packageFailure?.code === DAMAGED_TABLE;

  return isCut ? { ...sqliteFailure, code: DAMAGED_TABLE } : sqliteFailure;
};

// sqlite3 keeps the message of a row that OR IGNORE has passed over for the failure of a later one by damage.
export const withoutMessageOfOtherRow = (sqliteFailure, packageFailure) =>
{
  const isOfOtherRow = sqliteFailure.code === DAMAGED_TABLE && packageFailure?.code === DAMAGED_TABLE &&
    / constraint failed: /u.test(sqliteFailure.message);

  return isOfOtherRow ? { ...sqliteFailure, message: packageFailure.message } : sqliteFailure;
};

// The planner looks at the names of the shadow tables before a rename runs, sqlite3 as the module renames them.
export const beforeRunning = (sqliteFailure) => ({ ...sqliteFailure, stage: 'preparing', code: null });
