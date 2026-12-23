import { askForValue } from '../../bench.mjs';
import { expectNoDifferences } from '../../differences.mjs';
import { openFunctions } from '../../functions.mjs';

// Those of JSON are for a package of their own, and the README of sqlite_functions says why it leaves the others out.
const isLeftOut = (description) =>
{
  return /^(?:json|->|(?:load_extension|sqlite_log|sqlite_offset|unknown)\/)/u.test(description);
};

const loadSqliteFunctions = async (sqlite) =>
{
  const sql = "SELECT name || '/' || narg || ':' || type || ':' || flags FROM pragma_function_list WHERE builtin;";

  return (await sqlite.ask(sql)).split('\n').filter((description) => !isLeftOut(description));
};

const findRegistryDifferences = async (bench) =>
{
  const { sqlite, functions } = await openFunctions(bench, { encoding: 'UTF-8' });
  const expected = await loadSqliteFunctions(sqlite);
  const actual = (await askForValue(functions, 'registry')).split(',');
  const missing = expected.filter((description) => !actual.includes(description));
  const unexpected = actual.filter((description) => !expected.includes(description));

  return [
    ...missing.map((description) => `missing ${description}`),
    ...unexpected.map((description) => `not in sqlite3 ${description}`),
  ];
};

export const registryCases = [
  {
    name: 'functions: names, numbers of arguments, and properties',
    run: async (bench) => expectNoDifferences(await findRegistryDifferences(bench)),
  },
];
