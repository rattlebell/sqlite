import { askForValue } from '../../bench.mjs';
import { expectNoDifferences } from '../../differences.mjs';
import { openFunctions } from '../../functions.mjs';

// The README of sqlite_functions says why it leaves these out.
const leftOutNames = ['load_extension', 'sqlite_log', 'sqlite_offset', 'unknown'];

const isLeftOut = (description) =>
{
  return leftOutNames.includes(description.slice(0, description.indexOf('/')));
};

const DETERMINISTIC_FLAG = 0x800;

// This package calls a function that gathers rows, of the kind w, deterministic where its answer depends on its rows
// alone. Of these SQLite marks those of JSON alone so, since no expression of a schema can call one. So the flag is not
// compared there.
const dropGatheringStability = (description) =>
{
  const [name, kind, flags] = description.split(':');

  return kind === 'w' ? `${name}:${kind}:${Number(flags) & ~DETERMINISTIC_FLAG}` : description;
};

const loadSqliteFunctions = async (sqlite) =>
{
  const sql = "SELECT name || '/' || narg || ':' || type || ':' || flags FROM pragma_function_list WHERE builtin;";

  return (await sqlite.ask(sql)).split('\n').filter((description) => !isLeftOut(description));
};

const findRegistryDifferences = async (bench) =>
{
  const { sqlite, functions } = await openFunctions(bench, { encoding: 'UTF-8' });
  const expected = (await loadSqliteFunctions(sqlite)).map(dropGatheringStability);
  const actual = (await askForValue(functions, 'registry')).split(',').map(dropGatheringStability);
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
