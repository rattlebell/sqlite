import { decodeText, toWordsSql } from '../values.mjs';

// Statements that change what is in a schema. An object is { database, type, name, columns }, the columns by their names.

const COLUMN_SEPARATOR = String.fromCodePoint(0x1f);

// The rows of the objects of these databases. The columns of a view are left out, since a view that names what is gone has
// none, and so are those of a virtual table.
export const buildObjectsQuery = (databases) =>
{
  const selects = databases.map((database) =>
    [
      `SELECT '${database}' AS database, type, name, CASE WHEN type = 'table' AND rootpage > 0 THEN`,
      `(SELECT group_concat(name, char(31)) FROM pragma_table_xinfo(schema_row.name, '${database}')) END AS columns`,
      `FROM ${database}.sqlite_schema AS schema_row`,
    ].join(' '),
  );

  return `SELECT ${toWordsSql(['database', 'type', 'name', 'columns'])} FROM (${selects.join(' UNION ALL ')})`;
};

export const parseObject = (row) =>
{
  const [database, type, name, columns] = row.split(',').map((word) => (word === 'null' ? '' : decodeText(word, 'UTF-8')));

  return { database: database, type: type, name: name, columns: columns.split(COLUMN_SEPARATOR) };
};

const newNames = ['n1', 'n2', 'a', 'b', 'T', '"q n"', '"q""n"', '[b k]', '`t k`', "'s t'", 'é', '"order"', 'order', 'sqlite_n'];
const columnTypes = ['', ' INT', ' INTEGER', ' TEXT', ' "odd type"(1, 2)', ' REAL'];
const columnParts = [
  '',
  '',
  ' DEFAULT 1',
  " DEFAULT 'x'",
  ' DEFAULT (1 + 2)',
  ' DEFAULT CURRENT_TIME',
  ' NOT NULL',
  ' NOT NULL DEFAULT 2',
  ' COLLATE nocase',
  ' UNIQUE',
  ' PRIMARY KEY',
  ' CHECK (1)',
  ' AS (1)',
  ' GENERATED ALWAYS AS (2) STORED',
  ' REFERENCES t(a) ON DELETE CASCADE',
];

const quoteName = (name) =>
{
  return `"${name.replaceAll('"', '""')}"`;
};

const writeName = (random, name) =>
{
  return /^[a-z_]\w*$/iu.test(name) && random.pickBelow(3) > 0 ? name : quoteName(name);
};

const writeObject = (random, object) =>
{
  const name = writeName(random, object.name);

  return random.pickBelow(3) === 0 ? `${object.database}.${name}` : name;
};

const pickNewName = (random, objects) =>
{
  return random.pickBelow(6) === 0 ? writeName(random, random.pickFrom(objects).name) : random.pickFrom(newNames);
};

const writeColumn = (random) =>
{
  return `${random.pickFrom(newNames)}${random.pickFrom(columnTypes)}${random.pickFrom(columnParts)}`;
};

const writeCondition = (random, column) =>
{
  return random.pickFrom([`${column} IS NOT 7`, `${column} > 0 /* ) */`, "'(' <> 1", 'missing = 1', 'max(1, 2)']);
};

const dropObject = (random, object) =>
{
  const ifExists = random.pickBelow(4) === 0 ? 'IF EXISTS ' : '';
  const type = random.pickBelow(20) === 0 ? random.pickFrom(['TABLE', 'VIEW', 'INDEX', 'TRIGGER']) : object.type;

  return `DROP ${type} ${ifExists}${writeObject(random, object)}`;
};

const buildAlterations = (random, column, newName) =>
{
  const keyword = random.pickFrom(['COLUMN ', '']);

  return [
    () => `RENAME TO ${newName}`,
    () => `RENAME TO ${newName}`,
    () => `RENAME ${keyword}${column} TO ${newName}`,
    () => `RENAME ${keyword}${column} TO ${newName}`,
    () => `ADD ${keyword}${writeColumn(random)}`,
    () => `ADD ${keyword}${writeColumn(random)}`,
    () => `DROP ${keyword}${column}`,
    () => `DROP ${keyword}${column}`,
    () => `ALTER ${keyword}${column} SET NOT NULL`,
    () => `ALTER ${keyword}${column} DROP NOT NULL`,
    () => `ADD CONSTRAINT ${newName} CHECK (${writeCondition(random, column)})`,
    () => `ADD CHECK (${writeCondition(random, column)})`,
    () => `DROP CONSTRAINT ${newName}`,
  ];
};

const alterTable = (random, object, objects) =>
{
  const column = writeName(random, random.pickFrom(object.columns));
  const alteration = random.pickFrom(buildAlterations(random, column, pickNewName(random, objects)));

  return `ALTER TABLE ${writeObject(random, object)} ${alteration()}`;
};

// A DROP or an ALTER TABLE of one of the objects, of which there has to be one.
export const buildSchemaChange = (random, objects) =>
{
  const object = random.pickFrom(objects);

  return object.type === 'table' && random.pickBelow(4) > 0
    ? alterTable(random, object, objects)
    : dropObject(random, object);
};
