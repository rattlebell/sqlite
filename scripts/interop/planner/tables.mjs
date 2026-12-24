import { buildEdgeValues, collations, encodeText, pickOperand, toSqlLiteral } from '../values.mjs';

// A table made from a seed: { name, keys, columns, setup }. keys holds each name by which a statement reaches the
// rowid or the first column of the key, in the order of which the rows stand. setup holds the statements by which
// sqlite3 makes and fills it. No table has a further index.

const MOST_ROWS = 12;

const columnNames = ['a', 'b', 'c', '"d e"', 'f'];
const types = ['', '', 'INTEGER', 'INT', 'TEXT', 'VARCHAR(10)', 'REAL', 'NUMERIC', 'BLOB', 'ANY'];
const strictTypes = ['INTEGER', 'INT', 'TEXT', 'REAL', 'BLOB', 'ANY'];
const rowidNames = ['rowid', '_rowid_', 'oid'];

// What a column that comes later can have behind its type, each with the types it fits in a STRICT table.
const defaults = [
  { sql: 'DEFAULT 5', strictTypes: ['INTEGER', 'INT', 'ANY'] },
  { sql: 'DEFAULT -1.5', strictTypes: ['REAL', 'ANY'] },
  { sql: "DEFAULT '7' NOT NULL", strictTypes: ['TEXT', 'ANY'] },
  { sql: "DEFAULT x'31'", strictTypes: ['BLOB', 'ANY'] },
  { sql: 'DEFAULT NULL', strictTypes: strictTypes },
  { sql: '', strictTypes: strictTypes },
];

// Of a sound row none of them fails, so that every row can be read.
const generatedExpressions = [
  (column) => `${column} || 'x'`,
  (column) => `typeof(${column})`,
  (column) => `coalesce(${column}, 1) + 1`,
  (column) => `${column} IS NOT NULL`,
  (column) => column,
];

// A COLLATE for one of four, and an empty text for the others.
export const collate = (random) =>
{
  return random.pickBelow(4) === 0 ? ` COLLATE ${random.pickFrom(collations)}` : '';
};

const pickStoredValue = (random, encoding) =>
{
  const pick = random.pickFrom([
    () => 'null',
    () => `i:${random.pickBelow(5)}`,
    () => encodeText(random.pickFrom(['a', 'A', 'a ', 'b', '', '1', '1.0', 'é']), encoding),
    () => random.pickFrom(buildEdgeValues(encoding)),
    () => pickOperand(random, encoding),
  ]);

  return toSqlLiteral(pick());
};

const buildInsert = (random, table, encoding) =>
{
  const values = table.columns
    .filter((column) => !column.isGenerated)
    .map((column) =>
    {
      const value = pickStoredValue(random, encoding);

      if (column.isRowid)
      {
        return `${random.pickBelow(40) - 20}`;
      }

      // A STRICT table refuses a value of another type.
      return table.isStrict && column.type !== 'ANY' ? `CAST(${value} AS ${column.type})` : value;
    });

  // A row whose key is there already, or is NULL, is left out.
  return `INSERT OR IGNORE INTO ${table.name} VALUES(${values.join(', ')})`;
};

const buildInserts = (random, table, encoding) =>
{
  return Array.from({ length: random.pickBelow(MOST_ROWS) }, () => buildInsert(random, table, encoding));
};

const buildGeneratedColumn = (random, name, columns, isStrict) =>
{
  const source = random.pickFrom(columns).name;
  const type = isStrict ? 'ANY' : random.pickFrom(types);
  const storage = random.pickFrom(['', ' STORED']);
  const expression = random.pickFrom(generatedExpressions)(source);

  return { name: name, type: type, isGenerated: true, end: `${collate(random)} AS (${expression})${storage}` };
};

const buildCreation = (table, constraints, options) =>
{
  const columns = table.columns.map((column) => `${column.name} ${column.type}${column.end}`);

  return `CREATE TABLE ${table.name}(${[...columns, ...constraints].join(', ')})${options.join(', ')}`;
};

// Has rows that are older than their last column, whose DEFAULT stands for it.
const buildAddition = (random, table, encoding) =>
{
  if (random.pickBelow(2) === 0)
  {
    return { columns: table.columns, setup: [] };
  }

  const type = random.pickFrom(table.isStrict ? strictTypes : types);
  const fitting = defaults.filter((entry) => !table.isStrict || entry.strictTypes.includes(type));
  const column = { name: 'late', type: type, end: ` ${random.pickFrom(fitting).sql}${collate(random)}` };
  const columns = [...table.columns, column];

  return {
    columns: columns,
    setup: [
      `ALTER TABLE ${table.name} ADD COLUMN ${column.name} ${type}${column.end}`,
      ...buildInserts(random, { ...table, columns: columns }, encoding),
    ],
  };
};

const buildKey = (random, columns) =>
{
  const kind = random.pickFrom(['rowid', 'alias', 'without rowid']);

  if (kind === 'rowid')
  {
    return { columns: columns, keys: rowidNames, constraints: [], options: [] };
  }

  const place = random.pickBelow(columns.length);
  const { name } = columns[place];

  if (kind === 'alias')
  {
    const alias = { ...columns[place], type: 'INTEGER', isRowid: true, end: ' PRIMARY KEY' };

    return { columns: columns.with(place, alias), keys: [name, ...rowidNames], constraints: [], options: [] };
  }

  const others = columns.filter((column) => column.name !== name && random.pickBelow(2) === 0);
  const terms = [name, ...others.map((column) => column.name)].map(
    (term) => `${term}${collate(random)}${random.pickFrom(['', ' DESC'])}`,
  );

  const constraint = `PRIMARY KEY(${terms.join(', ')})`;

  return { columns: columns, keys: [name], constraints: [constraint], options: ['WITHOUT ROWID'] };
};

export const buildTable = (random, encoding) =>
{
  const isStrict = random.pickBelow(4) === 0;
  const stored = columnNames.slice(0, 2 + random.pickBelow(3)).map((name) =>
    ({ name: name, type: random.pickFrom(isStrict ? strictTypes : types), end: collate(random) }));
  const key = buildKey(random, stored);
  const generated = random.pickBelow(3) === 0
    ? [buildGeneratedColumn(random, columnNames[stored.length], key.columns, isStrict)]
    : [];
  const table = { name: random.pickFrom(['t', '"t 1"']), isStrict: isStrict, columns: [...key.columns, ...generated] };
  const options = [...key.options, ...(isStrict ? ['STRICT'] : [])];
  const creation = buildCreation(table, key.constraints, options);
  const inserts = buildInserts(random, table, encoding);
  const addition = buildAddition(random, table, encoding);

  return {
    name: table.name,
    keys: key.keys,
    columns: addition.columns.map((column) => column.name),
    setup: [creation, ...inserts, ...addition.setup],
  };
};
