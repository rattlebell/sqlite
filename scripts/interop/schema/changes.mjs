import { decodeText, toWordsSql } from '../values.mjs';
import { buildCreation } from './creations.mjs';
import { columnTypes, constraintNames, newNames, writeName, writeObject, writeTokens } from './writing.mjs';

// Statements that change what is in a schema. An object is { database, type, name, columns }, the columns by their names.

const COLUMN_SEPARATOR = String.fromCodePoint(0x1f);

// The rows of the objects of these databases. The columns of a view are left out, since a view that names what is gone has
// none, and so are those of a virtual table.
export const buildObjectsSelect = (databases) =>
{
  const selects = databases.map((database) =>
    [
      `SELECT '${database}' AS database, type, name, CASE WHEN type = 'table' AND rootpage > 0 THEN`,
      `(SELECT group_concat(name, char(31)) FROM pragma_table_xinfo(schema_row.name, '${database}')) END AS columns`,
      `FROM ${database}.sqlite_schema AS schema_row`,
    ].join(' '),
  );

  return selects.join(' UNION ALL ');
};

// The same rows as words, for a session that shows the values as they are.
export const buildObjectsQuery = (databases) =>
{
  return `SELECT ${toWordsSql(['database', 'type', 'name', 'columns'])} FROM (${buildObjectsSelect(databases)})`;
};

// The object of a row of words. One without columns gets a single column with an empty name.
export const parseObject = (row) =>
{
  const [database, type, name, columns] = row.split(',').map((word) => (word === 'null' ? '' : decodeText(word, 'UTF-8')));

  return { database: database, type: type, name: name, columns: columns.split(COLUMN_SEPARATOR) };
};

const columnParts = [
  [],
  [],
  ['DEFAULT', '1'],
  ['DEFAULT', "'x'"],
  ['DEFAULT', '"x"'],
  ['DEFAULT', 'word'],
  ['DEFAULT', '-', '5'],
  ['DEFAULT', 'NULL'],
  ['DEFAULT', '(', '1', '+', '2', ')'],
  ['DEFAULT', 'CURRENT_TIME'],
  ['NOT NULL'],
  ['NOT NULL', 'DEFAULT', '2'],
  ['CONSTRAINT', 'c1', 'NOT', 'NULL', 'ON CONFLICT IGNORE', 'DEFAULT', '2'],
  ['CONSTRAINT', '"c 2"'],
  ['COLLATE', 'nocase'],
  ['UNIQUE'],
  ['PRIMARY KEY'],
  ['CHECK', '(', '1', ')'],
  ['CONSTRAINT', '[c3]', 'CHECK', '(', "')'", '<>', '1', ')'],
  ['AS', '(', '1', ')'],
  ['GENERATED ALWAYS', 'AS', '(', '2', ')', 'STORED'],
  ['REFERENCES', 't', '(', 'a', ')', 'ON DELETE CASCADE'],
];

const pickNewName = (random, objects) =>
{
  return random.pickBelow(6) === 0 ? writeName(random, random.pickFrom(objects).name) : random.pickFrom(newNames);
};

const buildColumn = (random) =>
{
  return [random.pickFrom(newNames), ...random.pickFrom(columnTypes), ...random.pickFrom(columnParts)];
};

const buildCondition = (random, column) =>
{
  return random.pickFrom([
    [column, 'IS NOT', '7'],
    [column, '>', '0'],
    ["'('", '<>', '1'],
    ['"no such"', '=', column],
    ['missing', '=', '1'],
    ['max', '(', '1', ',', '2', ')'],
  ]);
};

const buildDrop = (random, object) =>
{
  const ifExists = random.pickBelow(4) === 0 ? ['IF EXISTS'] : [];
  const type = random.pickBelow(20) === 0 ? random.pickFrom(['TABLE', 'VIEW', 'INDEX', 'TRIGGER']) : object.type;

  return ['DROP', type, ...ifExists, ...writeObject(random, object)];
};

const buildAlterations = (random, column, newName) =>
{
  const keyword = random.pickFrom([['COLUMN'], []]);
  const conflict = random.pickFrom([[], [], ['ON CONFLICT', 'FAIL']]);
  const constraintName = random.pickFrom([...constraintNames, newName]);
  const condition = ['CHECK', '(', ...buildCondition(random, column), ')', ...conflict];

  return [
    ['RENAME', 'TO', newName],
    ['RENAME', 'TO', newName],
    ['RENAME', 'TO', newName],
    ['RENAME', ...keyword, column, 'TO', newName],
    ['RENAME', ...keyword, column, 'TO', newName],
    ['RENAME', ...keyword, column, 'TO', newName],
    ['ADD', ...keyword, ...buildColumn(random)],
    ['ADD', ...keyword, ...buildColumn(random)],
    ['DROP', ...keyword, column],
    ['DROP', ...keyword, column],
    ['ALTER', ...keyword, column, 'SET', 'NOT', 'NULL', ...conflict],
    ['ALTER', ...keyword, column, 'DROP', 'NOT', 'NULL'],
    ['ADD', 'CONSTRAINT', constraintName, ...condition],
    ['ADD', ...condition],
    ['DROP', 'CONSTRAINT', constraintName],
  ];
};

const buildAlteration = (random, object, objects) =>
{
  const column = writeName(random, random.pickFrom(object.columns));
  const alteration = random.pickFrom(buildAlterations(random, column, pickNewName(random, objects)));

  return ['ALTER', 'TABLE', ...writeObject(random, object), ...alteration];
};

// A CREATE over one of the objects, or a DROP or an ALTER TABLE of one, of which there has to be one.
export const buildSchemaChange = (random, objects) =>
{
  const object = random.pickFrom(objects);
  const tables = objects.filter(({ type, columns }) => type === 'table' && columns[0] !== '');
  const kind = random.pickBelow(8);

  if (kind < 2 && tables.length > 0)
  {
    return writeTokens(random, buildCreation(random, tables));
  }

  return writeTokens(
    random,
    object.type === 'table' && kind > 2 ? buildAlteration(random, object, objects) : buildDrop(random, object),
  );
};
