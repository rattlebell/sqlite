import { buildMutatedStatement, createMutationSource } from '../syntax/mutations.mjs';
import { decodeStatement, encodeStatement } from '../syntax/questions.mjs';
import { decodeText, encodeText, toSqlLiteral, toWordsSql } from '../values.mjs';

// The rows of a schema table and what damages them. A value is a word, as values.mjs has it, whose text is in the
// encoding of the database.

const columns = ['type', 'name', 'tbl_name', 'rootpage', 'sql'];

export const storedRowsQuery = `SELECT ${toWordsSql(['rowid', ...columns])} FROM sqlite_schema ORDER BY rowid`;

export const parseStoredRow = (line) =>
{
  const [rowid, ...words] = line.split(',');

  return { rowid: rowid.slice('i:'.length), ...Object.fromEntries(columns.map((column, i) => [column, words[i]])) };
};

export const formatStoredRow = (row, encoding) =>
{
  const values = columns.map((column) =>
    row[column].startsWith('t:') ? decodeText(row[column], encoding) : row[column].replace(/^[ib]:/u, ''),
  );

  return `${row.rowid}|${values.join('|')}`;
};

const kindTexts = ['table', 'index', 'view', 'trigger', 'TABLE', 'tables', ''];
const nameTexts = ['', 'zz', 'sqlite_schema', 'sqlite_master', 'sqlite_autoindex_t_1', 'sqlite_x'];
const sqlTexts = ['', 'cr', 'CREATE', 'SELECT 1', 'CREATE TABLE t(a); SELECT 1', ' CREATE TABLE t(a)', '-- create'];
const hostileWords = ['null', 'null', 'i:1', 'b:', 'b:7400'];
// Roots that are no page. The package refuses 0 and 1 too, where SQLite reads a table or an index that has no tree or
// the one of the schema, so no row gets them here.
const rootWords = ['null', 'i:-1', 'i:100000', 'i:4294967298', 'r:4004000000000000', 'b:', 'b:32'];
const rootTexts = ['', 'x', '3x', '+3', '3'];

const pickOwnMutation = (random, row, params) =>
{
  const { encoding, source } = params;

  if (!row.sql.startsWith('t:'))
  {
    return row.sql;
  }

  const statement = encodeStatement(decodeText(row.sql, encoding));
  const { tokenLists } = createMutationSource([statement]);
  const mutated = buildMutatedStatement(random, { tokenLists: tokenLists, tokens: source.tokens });

  return encodeText(decodeStatement(mutated), encoding);
};

const isUsableRoot = (word) =>
{
  return !['i:0', 'i:1'].includes(word);
};

const pickWord = (random, row, column, params) =>
{
  const { rows, encoding } = params;
  const pickText = (texts) => encodeText(random.pickFrom(texts), encoding);
  const pickOtherWord = () => random.pickFrom(rows)[column];
  const pickName = () => random.pickFrom([random.pickFrom(rows).name, pickText(nameTexts), random.pickFrom(hostileWords)]);
  const picks = {
    type: () => random.pickFrom([pickOtherWord(), pickText(kindTexts), random.pickFrom(hostileWords)]),
    name: pickName,
    tbl_name: pickName,
    rootpage: () =>
    {
      const otherRoots = rows.map((other) => other.rootpage).filter(isUsableRoot);

      return random.pickFrom([...otherRoots, pickText(rootTexts), random.pickFrom(rootWords)]);
    },
    sql: () =>
      random.pickFrom([
        ...Array.from({ length: 5 }, () => pickOwnMutation(random, row, params)),
        pickOtherWord(),
        pickText(sqlTexts),
        random.pickFrom(hostileWords),
      ]),
  };

  return picks[column]();
};

const changeValue = (random, row, params) =>
{
  const column = random.pickFrom([...columns, 'sql', 'sql', 'sql']);
  const literal = toSqlLiteral(pickWord(random, row, column, params));

  return `UPDATE sqlite_schema SET ${column} = ${literal} WHERE rowid = ${row.rowid};`;
};

const moveToEnd = (random, row) =>
{
  return `UPDATE sqlite_schema SET rowid = (SELECT max(rowid) + 1 FROM sqlite_schema) WHERE rowid = ${row.rowid};`;
};

const deleteRow = (random, row) =>
{
  return `DELETE FROM sqlite_schema WHERE rowid = ${row.rowid};`;
};

const copyToEnd = (random, row) =>
{
  const names = columns.join(', ');

  return `INSERT INTO sqlite_schema(${names}) SELECT ${names} FROM sqlite_schema WHERE rowid = ${row.rowid};`;
};

const damages = [changeValue, changeValue, changeValue, changeValue, changeValue, moveToEnd, deleteRow, copyToEnd];

// SQL that damages one of the rows. params holds rows, encoding, and source, from which a changed text takes tokens.
export const buildRowDamage = (random, params) =>
{
  return random.pickFrom(damages)(random, random.pickFrom(params.rows), params);
};
