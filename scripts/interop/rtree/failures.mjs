// Where the package fails by another code or at another stage than the shell shows, as adaptFailure of compareStatement
// has it.

const DAMAGED_TABLE = '267';
const NO_INTEGER = '20';
const LOGIC_ERROR = 'SQL logic error';

// The shell asks for no extended result codes, so sqlite3 cuts that of a statement within a function to 11.
export const withExtendedCode = (sqliteFailure, packageFailure) =>
{
  const isCut = sqliteFailure.code === '11' && packageFailure?.code === DAMAGED_TABLE;

  return isCut ? { ...sqliteFailure, code: DAMAGED_TABLE } : sqliteFailure;
};

// sqlite3 keeps the message of a row that OR IGNORE has passed over for the failure of a later one by damage, or by a
// rowid that is no integer.
export const withoutMessageOfOtherRow = (sqliteFailure, packageFailure) =>
{
  const isOfOtherRow = [DAMAGED_TABLE, NO_INTEGER].includes(sqliteFailure.code) &&
    packageFailure?.code === sqliteFailure.code && / constraint failed: /u.test(sqliteFailure.message);

  return isOfOtherRow ? { ...sqliteFailure, message: packageFailure.message } : sqliteFailure;
};

// A search looks at its argument before the first node of the tree, and sqlite3 the other way round.
export const withArgumentFirst = (sqliteFailure, packageFailure) =>
{
  const isOfArgument =
    sqliteFailure.code === DAMAGED_TABLE && packageFailure?.code === '1' && packageFailure.message === LOGIC_ERROR;

  return isOfArgument ? packageFailure : sqliteFailure;
};

// The planner looks at the names of the shadow tables before a rename runs, sqlite3 as the module renames them.
export const beforeRunning = (sqliteFailure) => ({ ...sqliteFailure, stage: 'preparing', code: null });
