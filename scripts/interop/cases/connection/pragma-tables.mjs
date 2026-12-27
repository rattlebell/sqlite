import { byOtherConnection, compareSideStatements } from '../../connection/side-files.mjs';
import { createStatementCases } from '../../planner/sessions.mjs';
import { beforeRunning } from '../../rtree/failures.mjs';
import { encodeStatement } from '../../syntax/questions.mjs';
import { createTopicCases } from '../../topics.mjs';
import { encodeText } from '../../values.mjs';

// The PRAGMAs that a statement reads as tables, such as pragma_table_info: their columns, their rows beside those of
// the statement, their arguments, what else SQL does with a table, and which databases they open and look at. What a
// statement does that is prepared before a change of the schema stands in tests/sqlite/src/pragma_tables.rt, since the
// shell of sqlite3 keeps none.

// Every PRAGMA that is a table whose rows are the same on both sides.
const comparedNames = [
  'analysis_limit', 'application_id', 'auto_vacuum', 'automatic_index', 'busy_timeout', 'cache_size', 'cache_spill',
  'cell_size_check', 'checkpoint_fullfsync', 'count_changes', 'data_version', 'default_cache_size',
  'defer_foreign_keys', 'empty_result_callbacks', 'encoding', 'foreign_key_check', 'foreign_key_list', 'foreign_keys',
  'freelist_count', 'full_column_names', 'fullfsync', 'hard_heap_limit', 'ignore_check_constraints', 'index_info',
  'index_list', 'index_xinfo', 'integrity_check', 'journal_mode', 'journal_size_limit', 'legacy_alter_table',
  'locking_mode', 'max_page_count', 'page_count', 'page_size', 'query_only', 'quick_check', 'read_uncommitted',
  'recursive_triggers', 'reverse_unordered_selects', 'schema_version', 'secure_delete', 'short_column_names',
  'soft_heap_limit', 'synchronous', 'table_info', 'table_xinfo', 'temp_store', 'threads', 'trusted_schema',
  'user_version', 'writable_schema',
];

// Those that tell of the build, that name the file, whose rows come in another order, or that would write.
const otherNames = [
  'collation_list', 'compile_options', 'database_list', 'function_list', 'module_list', 'optimize', 'pragma_list',
  'table_list',
];

// The PRAGMAs that are no table, and names that no PRAGMA has.
const missingNames = [
  'case_sensitive_like', 'incremental_vacuum', 'mmap_size', 'shrink_memory', 'temp_store_directory',
  'wal_autocheckpoint', 'wal_checkpoint', 'nope', '', 'table_info2',
];

const setup = [
  'CREATE TABLE author(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE)',
  `CREATE TABLE book(title TEXT PRIMARY KEY, author INTEGER REFERENCES author ON DELETE CASCADE, stock INT DEFAULT 7,
    twice AS (stock * 2), UNIQUE (author, stock))`,
  'CREATE INDEX byStock ON book(stock DESC, title COLLATE NOCASE) WHERE stock > 0',
  `CREATE TABLE sale(k, title REFERENCES book, day, PRIMARY KEY (k, day), FOREIGN KEY (title, k) REFERENCES missing)
    WITHOUT ROWID`,
  "INSERT INTO author VALUES (1, 'Jane'), (2, 'Mary')",
  "INSERT INTO book(title, author, stock) VALUES ('Emma', 1, 2), ('Persuasion', 9, 0), ('Lodore', NULL, 3)",
  "INSERT INTO sale VALUES (1, 'Emma', 1), (2, 'Lolita', 1), (3, NULL, 2)",
  'CREATE VIEW stocked AS SELECT title, stock FROM book WHERE stock > 0',
  // Names that have to go through quotes, or are written as a number.
  `CREATE TABLE "it's"(a, "b c")`,
  encodeStatement('CREATE TABLE "größe"(a)'),
  'CREATE TABLE "12"(a)',
  'CREATE TABLE "1.5"(a, b)',
  'CREATE TABLE "-3"(a, b, c)',
  'CREATE TABLE pragma(a STRICT)',
];

// Another database, and the temporary one, each with a table that main has too.
const beside = [
  "ATTACH ':memory:' AS side",
  'CREATE TABLE side.author(other PRIMARY KEY, x REFERENCES book)',
  'CREATE TABLE side.only(a UNIQUE)',
  "INSERT INTO side.author VALUES (1, 'nowhere')",
  'CREATE TEMP TABLE book(t REFERENCES author, u UNIQUE)',
  "INSERT INTO temp.book VALUES ('none', 1)",
];

// How a row begins that names one of these tables. Both answers have their texts in UTF-8.
const modulePrefix = encodeText('pragma_', 'UTF-8');

const databaseList ="SELECT seq, name, file <> '' FROM pragma_database_list";

const readAsBoth = (name) =>
{
  return [
    `SELECT * FROM pragma_table_xinfo('pragma_${name}')`,
    `PRAGMA ${name}`,
    `SELECT rowid, * FROM pragma_${name}`,
  ];
};

const describedNames = [
  { name: 'table_info', argument: 'book' },
  { name: 'table_xinfo', argument: 'book' },
  { name: 'index_list', argument: 'book' },
  { name: 'index_info', argument: 'byStock' },
  { name: 'index_xinfo', argument: 'byStock' },
  { name: 'foreign_key_list', argument: 'sale' },
  { name: 'foreign_key_check', argument: 'book' },
];

// A table with both hidden columns, asked in every way.
const askWithArguments = ({ name, argument }) =>
{
  const table = `pragma_${name}`;
  const everything = `SELECT rowid, *, arg, schema FROM ${table}`;

  return [
    `PRAGMA ${name}(${argument})`,
    everything,
    `${everything}()`,
    `${everything}('${argument}')`,
    `${everything}('${argument.toUpperCase()}')`,
    `${everything} WHERE arg = '${argument}'`,
    `${everything} WHERE '${argument}' = arg AND schema = 'main'`,
    `${everything} WHERE schema = 'main'`,
    ...['main', 'MAIN', 'temp', 'side', 'nope', ''].map((schema) => `${everything}('${argument}', '${schema}')`),
    ...['only', 'author', 'missing', ''].map((other) => `${everything}('${other}')`),
    `${everything}('author', 'side')`,
    `${everything}(NULL)`,
    `${everything}('${argument}', NULL)`,
    `${everything}(NULL, 'main')`,
    `${everything}(NULL, 'nope')`,
    `${everything}('${argument}', 1)`,
    `${everything}('${argument}', 'main', 1)`,
    `${everything}('${argument}') WHERE arg = '${argument}'`,
    `${everything}('${argument}') WHERE arg = 'author'`,
    `${everything}('${argument}') WHERE schema = 'main'`,
    `${everything} WHERE arg IS '${argument}'`,
    `${everything} WHERE arg IS NULL`,
    `${everything} WHERE arg LIKE '${argument}'`,
    `${everything} WHERE arg IN ('${argument}', 'author')`,
    `${everything} WHERE arg IN ('${argument}', 'author') AND schema IN ('main', 'side')`,
    `${everything} WHERE arg = '${argument}' OR arg = 'author'`,
    `${everything} WHERE rowid = 2 AND arg = '${argument}'`,
    `${everything}('${argument}') ORDER BY rowid DESC LIMIT 2 OFFSET 1`,
    `SELECT count(*) FROM ${table}('${argument}')`,
  ];
};

// Values that reach the text of the PRAGMA as a number or in quotes.
const argumentValues = [
  '12', '1.5', '-3', "'12'", '12.0', '9e999', '-9e999', '1e300', '-9223372036854775807 - 1', "x'626f6f6b'", "x''",
  "'it''s'", "'\"it''s\"'", "'gr' || char(246, 223) || 'e'", "'book; DROP TABLE book'", "'book) --'", "'[book]'",
  "' book'", "'bo' || 'ok'", 'char(98, 10, 34)', "char(98, 111, 111, 107, 0, 120)", 'abs(-12)',
  "(SELECT name FROM sqlite_schema WHERE name LIKE 'boo%' LIMIT 1)", '(1, 2)', 'nope',
];

const topics = [
  {
    name: 'pragma tables, their columns and rows beside the statement',
    setup: setup,
    statements: comparedNames.flatMap(readAsBoth),
  },
  {
    name: 'pragma tables, those of the build',
    setup: setup,
    statements: [
      ...otherNames.map((name) => `SELECT * FROM pragma_table_xinfo('pragma_${name}')`),
      'SELECT * FROM pragma_pragma_list',
      "SELECT name, builtin, type, enc, narg FROM pragma_function_list('x')",
      "SELECT DISTINCT name, builtin, type, enc, narg FROM pragma_function_list WHERE name IN ('abs', 'count')",
      "SELECT name FROM pragma_collation_list WHERE name IN ('BINARY', 'NOCASE', 'RTRIM') ORDER BY name",
      'SELECT count(*) > 0, min(typeof(compile_options)) FROM pragma_compile_options',
      "SELECT name FROM pragma_module_list WHERE name IN ('fts5', 'rtree') ORDER BY name",
      // sqlite3 goes over many tables in the order of a hash.
      'SELECT * FROM pragma_optimize(-1) ORDER BY optimize',
      'SELECT *, arg FROM pragma_optimize WHERE arg = -1 ORDER BY optimize',
    ],
  },
  {
    name: 'pragma tables, the names that are none',
    setup: setup,
    statements: [
      ...missingNames.flatMap((name) => [`SELECT * FROM pragma_${name}`, `SELECT * FROM pragma_${name}(1)`]),
      'SELECT * FROM PRAGMA_Table_Info(\'book\')',
      'SELECT * FROM "pragma_table_info"(\'book\')',
      'SELECT * FROM pragmatable_info',
      'SELECT * FROM table_info',
      'SELECT nope FROM pragma_foreign_keys',
    ],
  },
  {
    name: 'pragma tables, settings that change between two reads',
    setup: setup,
    statements: [
      ...['foreign_keys = ON', 'user_version = 7', 'cache_size = -100', 'synchronous = 1', 'busy_timeout = 50',
        'max_page_count = 500', 'journal_size_limit = 9', 'locking_mode = exclusive', 'locking_mode = normal',
        'journal_mode = persist', 'journal_mode = wal','secure_delete = fast', 'temp_store = 2', 'analysis_limit = 10']
        .flatMap((change) => [
          `SELECT * FROM pragma_${change.split(' ')[0]}`,
          `PRAGMA ${change}`,
          `SELECT * FROM pragma_${change.split(' ')[0]}`,
        ]),
      // Neither a value nor another database than main reaches these.
      'SELECT * FROM pragma_foreign_keys(0)',
      'SELECT * FROM pragma_foreign_keys(0, 1)',
      'SELECT * FROM pragma_user_version(9)',
      "SELECT *, schema FROM pragma_cache_size('main')",
      "SELECT *, schema FROM pragma_cache_size WHERE schema = 'main'",
      "SELECT *, schema FROM pragma_page_count('main')",
      "SELECT *, schema FROM pragma_page_count('nope')",
      'SELECT *, schema FROM pragma_page_size(NULL)',
      "SELECT *, schema FROM pragma_journal_mode('main')",
      "SELECT *, schema FROM pragma_locking_mode('temp')",
      'SELECT arg FROM pragma_page_count',
      'SELECT schema FROM pragma_foreign_keys',
      'BEGIN',
      'PRAGMA user_version = 8',
      'SELECT * FROM pragma_user_version, pragma_foreign_keys',
      'ROLLBACK',
      'SELECT * FROM pragma_user_version',
    ],
  },
  {
    name: 'pragma tables, database_list and table_list',
    setup: setup,
    statements: [
      databaseList,
      `${databaseList} WHERE name = 'main'`,
      `${databaseList}('main')`,
      ...beside,
      databaseList,
      `${databaseList} ORDER BY seq DESC`,
      "SELECT file FROM pragma_database_list WHERE name = 'side'",
      ...['', "('book')", "('BOOK')", "('book', 'main')", "('book', 'side')", "('book', 'main', 1)", '(NULL)', '(12)',
        "('missing')", " WHERE arg = 'book'", " WHERE schema = 'main'", " WHERE schema = 'temp' AND arg = 'book'",
        " WHERE type = 'view'"]
        .map((rest) => `SELECT *, arg FROM pragma_table_list${rest} ORDER BY schema, name`),
      'DETACH side',
      databaseList,
    ],
  },
  ...describedNames.map((described) => ({
    name: `pragma tables, the arguments of ${described.name}`,
    setup: setup,
    statements: [...beside, ...askWithArguments(described)],
  })),
  {
    name: 'pragma tables, the values of an argument',
    setup: setup,
    statements: [
      ...argumentValues.flatMap((value) => [
        `SELECT name, arg, typeof(arg) FROM pragma_table_info(${value})`,
        `SELECT name, arg, schema FROM pragma_table_info WHERE arg = ${value}`,
        `SELECT name, schema FROM pragma_table_info('book', ${value})`,
      ]),
      ...["'book'", '12', '1.5', 'NULL', "x'626f6f6b'"].map((value) => ({
        sql: 'SELECT name, arg, typeof(arg) FROM pragma_table_info(?1)',
        parameters: [value],
      })),
    ],
  },
  {
    name: 'pragma tables, a parent that a foreign key cannot use',
    setup: [...setup, 'CREATE TABLE off(x REFERENCES book(stock))', 'INSERT INTO off VALUES (1)'],
    statements: [
      'PRAGMA foreign_key_check',
      'SELECT * FROM pragma_foreign_key_check',
      "SELECT * FROM pragma_foreign_key_check('off')",
      "SELECT * FROM pragma_foreign_key_check('book')",
      "SELECT m.name, f.* FROM sqlite_schema AS m, pragma_foreign_key_check(m.name) AS f WHERE m.type = 'table'",
    ],
  },
  {
    name: 'pragma tables, joins',
    setup: setup,
    statements: [
      `SELECT m.name, c.name, c.type FROM sqlite_master AS m, pragma_table_info(m.name) AS c
        WHERE m.type = 'table'`,
      `SELECT m.name, c.name, c.type FROM pragma_table_info(m.name) AS c, sqlite_master AS m
        WHERE m.type = 'table'`,
      "SELECT m.name, c.* FROM pragma_table_info AS c JOIN sqlite_master AS m ON c.arg = m.name WHERE m.name = 'book'",
      `SELECT m.name, i.name, c.seqno, c.name FROM sqlite_schema AS m, pragma_index_list(m.name) AS i,
        pragma_index_info(i.name) AS c WHERE m.type = 'table'`,
      `SELECT m.name, i.name, c.name, c."desc", c.coll FROM pragma_index_xinfo(i.name) AS c,
        pragma_index_list(m.name) AS i, sqlite_schema AS m WHERE m.type = 'table' AND c.key`,
      `SELECT m.name, f."table", f."from", f."to" FROM sqlite_schema AS m LEFT JOIN pragma_foreign_key_list(m.name) AS f
        WHERE m.type = 'table'`,
      `SELECT m.name, f."table" FROM sqlite_schema AS m LEFT JOIN pragma_foreign_key_list AS f
        ON f.arg = m.name AND f.id = 0 WHERE m.type = 'table'`,
      `SELECT m.name, f."table" FROM pragma_foreign_key_list(m.name) AS f RIGHT JOIN sqlite_schema AS m
        WHERE m.type = 'table'`,
      `SELECT d.name, t.name, c.name FROM pragma_database_list AS d, pragma_table_list AS t,
        pragma_table_xinfo(t.name, d.name) AS c WHERE t.schema = d.name AND t.name IN ('book', 'sale')
        ORDER BY 1, 2, c.cid`,
      `SELECT a.name, b.name FROM pragma_table_info('book') AS a JOIN pragma_index_info('byStock') AS b
        USING (cid)`,
      `SELECT a.name, b.name FROM pragma_index_info('byStock') AS b NATURAL JOIN pragma_table_info('book') AS a`,
      `SELECT * FROM pragma_table_info('book') CROSS JOIN pragma_foreign_keys`,
      "SELECT a.name, b.name FROM pragma_table_info('author') AS a, pragma_table_info('book') AS b WHERE a.cid < b.cid",
      'SELECT * FROM pragma_table_info(b.name) AS a, pragma_table_info(a.name) AS b',
      'SELECT * FROM pragma_table_info(a.name) AS a',
      'SELECT * FROM pragma_table_info AS a, pragma_table_info AS b WHERE a.arg = b.name AND b.arg = a.name',
      "SELECT b.title, c.name FROM book AS b, pragma_table_info('book') AS c WHERE b.author = c.cid",
    ],
  },
  {
    name: 'pragma tables, queries within others',
    setup: setup,
    statements: [
      `SELECT name FROM sqlite_schema AS m WHERE type = 'table'
        AND EXISTS (SELECT 1 FROM pragma_table_info(m.name) WHERE name = 'title')`,
      `SELECT name FROM sqlite_schema AS m WHERE type = 'table'
        AND NOT EXISTS (SELECT 1 FROM pragma_index_list(m.name) WHERE "unique")`,
      `SELECT name FROM sqlite_schema AS m WHERE 'title' IN (SELECT name FROM pragma_table_info(m.name))`,
      "SELECT name FROM sqlite_schema WHERE name IN (SELECT \"table\" FROM pragma_foreign_key_list('book'))",
      "SELECT name FROM pragma_table_info('book') WHERE name NOT IN (SELECT name FROM pragma_table_info('author'))",
      `SELECT name, (SELECT count(*) FROM pragma_table_xinfo(m.name)) FROM sqlite_schema AS m WHERE type = 'table'`,
      `SELECT name, (SELECT name FROM pragma_table_info(m.name) WHERE pk = 1) FROM sqlite_schema AS m`,
      `SELECT (SELECT group_concat(name) FROM pragma_table_info('book')), (SELECT * FROM pragma_foreign_keys)`,
      `SELECT type, count(*) FROM pragma_table_xinfo('book') GROUP BY type ORDER BY type`,
      'CREATE TABLE told AS SELECT name, type, pk FROM pragma_table_info(\'book\')',
      'SELECT * FROM told',
      "INSERT INTO told SELECT name, type, pk FROM pragma_table_info('told')",
      "SELECT * FROM told WHERE name = (SELECT name FROM pragma_table_info('told') WHERE cid = 1)",
    ],
  },
  ...['OFF', 'ON'].map((isTrusted) => ({
    name: `pragma tables, in a view and a trigger with trusted_schema ${isTrusted}`,
    setup: [
      ...setup,
      'CREATE TABLE log(a, b)',
      "CREATE VIEW columns AS SELECT m.name AS t, c.name AS c FROM sqlite_schema AS m, pragma_table_info(m.name) AS c",
      'CREATE VIEW enforced AS SELECT * FROM pragma_foreign_keys',
      `CREATE TRIGGER told AFTER INSERT ON author BEGIN
        INSERT INTO log SELECT new.id, name FROM pragma_table_info(new.name); END`,
    ],
    statements: [
      `PRAGMA trusted_schema = ${isTrusted}`,
      // The planner takes no query behind FROM yet, so only the refusal of a view is the same on both sides.
      ...(isTrusted === 'OFF'
        ? ["SELECT * FROM columns WHERE t = 'book'", 'SELECT * FROM enforced', 'SELECT * FROM enforced, author']
        : []),
      "SELECT * FROM pragma_table_info('columns')",
      "SELECT * FROM pragma_table_info('enforced')",
      "INSERT INTO author VALUES (3, 'book')",
      "INSERT INTO author VALUES (4, 'missing'), (5, 'author')",
      'SELECT * FROM log',
      'CREATE TEMP VIEW own AS SELECT name FROM pragma_table_info(\'book\')',
      'PRAGMA table_info(own)',
      `CREATE TEMP TRIGGER mine AFTER DELETE ON main.author BEGIN
        INSERT INTO log SELECT old.id, name FROM pragma_table_info('sale'); END`,
      'DELETE FROM author WHERE id = 2',
      'SELECT * FROM log',
    ],
  })),
  {
    name: 'pragma tables, a table of the same name',
    setup: setup,
    statements: [
      "SELECT name FROM pragma_table_info('book')",
      "SELECT name FROM main.pragma_table_info('book')",
      "SELECT name FROM temp.pragma_table_info('book')",
      "SELECT name FROM nope.pragma_table_info('book')",
      'CREATE TABLE pragma_table_info(x)',
      'INSERT INTO pragma_table_info VALUES (1)',
      'SELECT * FROM pragma_table_info',
      "SELECT * FROM pragma_table_info('book')",
      "SELECT name FROM temp.pragma_table_info('book')",
      'PRAGMA table_info(pragma_table_info)',
      'DROP TABLE pragma_table_info',
      "SELECT name FROM pragma_table_info('book')",
      'CREATE TEMP TABLE pragma_foreign_keys AS SELECT 5 AS five',
      'SELECT * FROM pragma_foreign_keys',
      'SELECT * FROM main.pragma_foreign_keys',
      'DROP TABLE pragma_foreign_keys',
      'SELECT * FROM pragma_foreign_keys',
    ],
  },
  {
    name: 'pragma tables, what no such table takes',
    setup: setup,
    statements: [
      'CREATE VIRTUAL TABLE v USING pragma_table_info',
      'CREATE VIRTUAL TABLE v USING pragma_table_info(book)',
      "SELECT name FROM pragma_table_info('author')",
      'CREATE VIRTUAL TABLE v USING pragma_table_info',
      'CREATE VIRTUAL TABLE pragma_table_info USING pragma_table_info',
      'CREATE VIRTUAL TABLE v USING pragma_nope',
      'INSERT INTO pragma_table_info(name) VALUES (1)',
      'UPDATE pragma_table_info SET name = 1',
      'DELETE FROM pragma_table_info',
      'DROP TABLE pragma_table_info',
      'DROP TABLE IF EXISTS pragma_table_info',
      'DROP TABLE pragma_index_list',
      'ALTER TABLE pragma_table_info RENAME TO other',
      'ALTER TABLE pragma_table_info ADD COLUMN x',
      'CREATE INDEX i ON pragma_table_info(name)',
      'CREATE TRIGGER r AFTER INSERT ON pragma_table_info BEGIN SELECT 1; END',
      "SELECT name FROM pragma_table_info INDEXED BY i WHERE arg = 'book'",
      "SELECT name FROM pragma_table_info NOT INDEXED WHERE arg = 'book'",
      'SELECT name FROM sqlite_schema WHERE name LIKE \'pragma%\'',
    ].map((sql) => ({
      sql: sql,
      // A module that is not there refuses the statement as it is prepared, and in sqlite3 as it runs.
      ...(sql.startsWith('CREATE VIRTUAL TABLE') ? { adaptFailure: beforeRunning } : {}),
    })),
  },
  {
    name: 'pragma tables, the modules that a statement has named',
    setup: setup,
    statements: [
      'PRAGMA module_list',
      "SELECT name FROM pragma_table_info('book')",
      'PRAGMA module_list',
      'SELECT * FROM pragma_nope',
      'SELECT * FROM pragma_shrink_memory',
      'SELECT * FROM PRAGMA_Foreign_Keys',
      'PRAGMA table_info(pragma_user_version)',
      'PRAGMA module_list',
      "SELECT name FROM pragma_module_list WHERE name GLOB 'pragma_*' ORDER BY name",
    ].map((sql) => ({
      sql: sql,
      // The other modules are those of each program, in the order of a hash in sqlite3.
      ...(sql === 'PRAGMA module_list'
        ? { toComparedRows: (rows) => rows.filter((row) => row.startsWith(modulePrefix)).toSorted() }
        : {}),
    })),
  },
  {
    name: 'pragma tables, a schema that changes',
    setup: setup,
    statements: [
      'CREATE TEMP TABLE seen(a)',
      ...['ALTER TABLE book ADD COLUMN price', 'ALTER TABLE book RENAME COLUMN price TO cost', 'DROP INDEX byStock',
        'ALTER TABLE author RENAME TO writer', 'CREATE TABLE late(a UNIQUE)', 'DROP TABLE sale', 'BEGIN',
        'DROP TABLE book', 'ROLLBACK']
        .flatMap((change) => [
          change,
          `SELECT m.name, c.name, c.type FROM sqlite_schema AS m, pragma_table_xinfo(m.name) AS c
            WHERE m.type = 'table'`,
          `SELECT m.name, i.name, i.origin FROM sqlite_schema AS m, pragma_index_list(m.name) AS i
            WHERE m.type = 'table'`,
          'SELECT "table", "from" FROM pragma_foreign_key_list(\'book\')',
        ]),
    ],
  },
  {
    name: 'pragma tables, an empty database',
    statements: [
      'SELECT * FROM pragma_table_info',
      "SELECT * FROM pragma_table_info('sqlite_schema')",
      'SELECT * FROM pragma_foreign_key_check',
      'SELECT * FROM pragma_page_count',
      "SELECT * FROM pragma_page_count('temp')",
      databaseList,
      'SELECT * FROM pragma_integrity_check',
      'SELECT integrity_check, arg FROM pragma_integrity_check(5)',
    ],
  },
];

// Statements that are the first of their connection to open the temporary database.
const openingTopics = [
  {
    name: 'a table made of the list of the databases',
    statements: ['CREATE TEMP TABLE dbs AS SELECT seq, name FROM pragma_database_list', 'SELECT * FROM dbs'],
  },
  {
    name: 'the list beside a PRAGMA of the temporary database',
    statements: ["SELECT d.name FROM pragma_page_count('temp') AS p, pragma_database_list AS d"],
  },
  {
    name: 'the list beside the temporary schema',
    statements: ['SELECT d.name FROM pragma_database_list AS d LEFT JOIN temp.sqlite_schema AS s'],
  },
  {
    name: 'the list behind a PRAGMA of the schema of the temporary database',
    statements: ["SELECT * FROM pragma_table_info('x', 'temp')", 'PRAGMA database_list'],
  },
  {
    name: 'the list behind a setting of the temporary database',
    statements: ["SELECT * FROM pragma_locking_mode('temp')", 'PRAGMA database_list'],
  },
  {
    name: 'the list behind a check of the foreign keys of the temporary database, as a table',
    statements: ["SELECT * FROM pragma_foreign_key_check(NULL, 'temp')", 'PRAGMA database_list'],
  },
  {
    name: 'the list behind a check of the foreign keys of the temporary database',
    statements: ['PRAGMA temp.foreign_key_check', 'PRAGMA database_list'],
  },
  {
    // Here nothing opens it.
    name: 'the list behind a table that is not there',
    statements: [
      "SELECT * FROM pragma_table_info('missing')",
      "SELECT * FROM pragma_table_info('x', 'nope')",
      'PRAGMA database_list',
    ],
  },
];

const shop = [
  'CREATE TABLE author(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE)',
  'CREATE TABLE book(title TEXT PRIMARY KEY, author INTEGER REFERENCES author)',
  "INSERT INTO author VALUES (1, 'Jane')",
  "INSERT INTO book VALUES ('Emma', 1)",
];

const attachSide = ["ATTACH 'side.db' AS side", 'SELECT count(*) FROM side.item'];

// What names main does not look at the database that another connection has locked.
const mainQuestions = [
  ['table_info', 'author'], ['table_xinfo', 'author'], ['index_list', 'author'],
  ['index_info', 'sqlite_autoindex_author_1'], ['index_xinfo', 'sqlite_autoindex_author_1'],
  ['foreign_key_list', 'book'], ['foreign_key_check', 'book'], ['table_list', 'book'],
];

// What looks at the database alone in which it finds the name, also where none is written.
const namedQuestions = mainQuestions.filter(([name]) => /^(?:index_|foreign_key_list$)/u.test(name));

const sideTopics = [
  {
    name: 'a lock on another database',
    files: { 'side.db': { setup: ['CREATE TABLE item(a UNIQUE)', 'INSERT INTO item VALUES (1)'] } },
    statements: [
      'CREATE TEMP TABLE draft(a UNIQUE REFERENCES draft)',
      ...attachSide,
      byOtherConnection('BEGIN EXCLUSIVE'),
      ...mainQuestions.flatMap(([name, argument]) => [
        `PRAGMA main.${name}(${argument})`,
        ...(name === 'table_list' ? [] : [`SELECT * FROM pragma_${name}('${argument}', 'main')`]),
      ]),
      'PRAGMA main.optimize(-1)',
      'PRAGMA main.optimize',
      'SELECT tbl FROM main.sqlite_stat1 ORDER BY tbl',
      ...namedQuestions.flatMap(([name, argument]) => [
        `PRAGMA ${name}(${argument})`,
        `SELECT * FROM pragma_${name}('${argument}')`,
        `PRAGMA ${name}(missing)`,
        `SELECT * FROM pragma_${name}('missing')`,
        `PRAGMA ${name}`,
      ]),
      ...namedQuestions.flatMap(([name]) => {
        const argument = name.endsWith('info') ? 'sqlite_autoindex_draft_1' : 'draft';
        return [`PRAGMA temp.${name}(${argument})`, `SELECT * FROM pragma_${name}('${argument}', 'temp')`];
      }),
      'PRAGMA index_list(item)',
      'PRAGMA side.cache_spill',
      "SELECT * FROM pragma_cache_spill('side')",
      // Without a name each database counts for these.
      'PRAGMA table_info(author)',
      'PRAGMA optimize(-1)',
      byOtherConnection('COMMIT'),
      'PRAGMA table_info(author)',
    ],
  },
  {
    name: 'statistics that another connection wrote',
    files: { 'side.db': { setup: ['CREATE TABLE item(a UNIQUE)', 'INSERT INTO item VALUES (1)'] } },
    statements: [
      ...attachSide,
      'ANALYZE main',
      'SELECT * FROM pragma_optimize(-1)',
      byOtherConnection('ANALYZE'),
      'SELECT * FROM pragma_optimize(-1)',
      'SELECT * FROM pragma_optimize(-1)',
      'PRAGMA optimize(-1)',
    ],
  },
];

export const connectionPragmaTableCases = [
  ...createStatementCases('connection', topics),
  ...createTopicCases({
    subject: 'pragma tables',
    firstSeed: 0,
    topics: [...openingTopics, ...sideTopics],
    check: (bench, { statements, files }, { encoding }) =>
      compareSideStatements(bench, statements, { encoding: encoding, files: files, setup: shop }),
  }),
];
