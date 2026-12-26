import { cutTokens, isComment, isQuoted } from '../interop/syntax/tokens.mjs';

// What the runner has to know of a text of SQL without running it.

const blankToken = (token) =>
{
  if (isComment(token))
  {
    return ' ';
  }

  return isQuoted(token) ? "''" : token;
};

// Each comment becomes a blank, and each string and each name in quotes an empty string. The text is no string of
// bytes, so cutTokens cuts a name in other letters into several tokens, which join to the same name again.
const blankParts = (sql) => cutTokens(sql).map(blankToken).join('');

// Whether the text has a parameter that the Tcl interface of SQLite would fill from a variable.
export const hasNamedParameter = (sql) => /[$:@][A-Za-z_]/u.test(blankParts(sql));

export const hasFunctionCall =(sql, names) =>
{
  return new RegExp(`\\b(?:${names.join('|')})\\s*\\(`, 'iu').test(blankParts(sql));
};

// The pragmas that change how a connection works, and never what a later statement gives.
const tuningPragmas = [
  'automatic_index', 'cache_size', 'cache_spill', 'mmap_size', 'synchronous', 'temp_store', 'threads',
].join('|');
const checkingPragmas = [
  'foreign_key_check', 'foreign_key_list', 'index_info', 'index_list', 'index_xinfo', 'integrity_check', 'quick_check',
  'table_info', 'table_list', 'table_xinfo',
].join('|');

const readingPatterns = [
  /^(?:select|values|explain)\b/iu,
  new RegExp(`^pragma\\s+(?:\\w+\\s*\\.\\s*)?(?:${tuningPragmas}|${checkingPragmas})\\b`, 'iu'),
  // One without a value only reads, but for these two.
  /^pragma\s+(?!.*\b(?:incremental_vacuum|wal_checkpoint)\b)[\w\s.]+$/iu,
];

const isReading = (statement) =>
{
  return /^with\b/iu.test(statement)
    ? !/\b(?:insert|update|delete|replace)\b(?!\s*\()/iu.test(statement)
    : readingPatterns.some((pattern) => pattern.test(statement));
};

// Whether a statement of the text may change what those behind it give.
export const isChangingSql = (sql) =>
{
  return blankParts(sql)
    .split(';')
    .map((statement) => statement.trim())
    .some((statement) => statement !== '' && !isReading(statement));
};
