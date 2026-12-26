const ITEM_COUNT = 100_000;

// Without a common divisor with ITEM_COUNT, so that steps of this length meet each number below it once.
const SHUFFLING_STEP = 61_803;

const buildList = (length, buildEntry) => Array.from({ length: length }, (_, i) => buildEntry(i));

const shuffleNumber = (number) => (number * SHUFFLING_STEP) % ITEM_COUNT;

const formatCode = (number) => `item-${String(number).padStart(6, '0')}`;

const buildItem = (i) =>
{
  const number = shuffleNumber(i);

  return [
    i + 1,
    formatCode(number),
    `The ${number % 977} good things of ${number}`,
    number % 1000,
    JSON.stringify({ color: `color ${number % 7}`, size: { weight: number % 500, height: number % 90 } }),
  ];
};

const createItemTable = 'CREATE TABLE item (id INTEGER PRIMARY KEY, code TEXT, title TEXT, price INTEGER, details TEXT)';
const insertItem = 'INSERT INTO item (id, code, title, price, details) VALUES (?, ?, ?, ?, ?)';

const emptyDatabase = [{ sql: createItemTable, rows: [[]] }];

const shopDatabase = [
  ...emptyDatabase,
  { sql: insertItem, rows: buildList(ITEM_COUNT, buildItem) },
  { sql: 'CREATE UNIQUE INDEX item_code ON item (code)', rows: [[]] },
  { sql: 'CREATE TABLE sale (id INTEGER PRIMARY KEY, code TEXT, amount INTEGER)', rows: [[]] },
  {
    sql: 'INSERT INTO sale (id, code, amount) VALUES (?, ?, ?)',
    rows: buildList(ITEM_COUNT, (i) => [i + 1, formatCode(shuffleNumber(i + 5000)), (i % 9) + 1]),
  },
];

const buildQueryCase = (name, title, sql) =>
{
  return { name: name, title: title, database: shopDatabase, way: 'prepared', texts: [sql], rows: [[]] };
};

const titleByRowid = 'SELECT title FROM item WHERE id = ?';

const buildRowids = (count) => buildList(count, (i) => [shuffleNumber(i) + 1]);

const buildCodes = (count) => buildList(count, (i) => [formatCode(shuffleNumber(i))]);

// A case is { name, title, database, way, texts, rows }. The name picks it on the command line, and the title stands in
// the table. The database is a list of { sql, rows }, each a statement and the values of its runs. What is timed is
// every text with every row of values, by one of the ways that tests/src/interop/benchmark.rt describes.
//
// A compound such as UNION, a window, and a recursive query are common too, but the planner of the package refuses them
// so far.
export const cases = [
  {
    name: 'open',
    title: 'Open the file, run one query, close: 200 times',
    database: shopDatabase,
    way: 'opening',
    texts: [titleByRowid],
    rows: buildRowids(200),
  },
  {
    name: 'insert',
    title: 'INSERT 100,000 rows in one transaction',
    database: emptyDatabase,
    way: 'transaction',
    texts: [insertItem],
    rows: buildList(ITEM_COUNT, buildItem),
  },
  {
    name: 'commit',
    title: 'INSERT 1,000 rows, each in its own transaction',
    database: emptyDatabase,
    way: 'prepared',
    texts: [insertItem],
    rows: buildList(1000, buildItem),
  },
  {
    name: 'rowid',
    title: 'Find a row by its rowid, 100,000 times',
    database: shopDatabase,
    way: 'prepared',
    texts: [titleByRowid],
    rows: buildRowids(ITEM_COUNT),
  },
  {
    name: 'index',
    title: 'Find a row by an index, 100,000 times',
    database: shopDatabase,
    way: 'prepared',
    texts: ['SELECT title FROM item WHERE code = ?'],
    rows: buildCodes(ITEM_COUNT),
  },
  buildQueryCase(
    'scan',
    'Filter 100,000 rows without an index',
    'SELECT id, title FROM item WHERE price >= 500 AND price < 510',
  ),
  buildQueryCase('sort', 'Sort 100,000 rows and read them all', 'SELECT id, title FROM item ORDER BY title'),
  buildQueryCase(
    'join',
    'Join 100,000 rows with another table by its index',
    'SELECT sum(sale.amount * item.price) FROM sale JOIN item ON item.code = sale.code',
  ),
  buildQueryCase(
    'inner-query',
    'Filter 100,000 rows by a query within an expression',
    'SELECT count(*) FROM sale WHERE amount < (SELECT price FROM item WHERE item.code = sale.code)',
  ),
  {
    name: 'update',
    title: 'UPDATE a row by an index, 10,000 times in one transaction',
    database: shopDatabase,
    way: 'transaction',
    texts: ['UPDATE item SET price = price + 1 WHERE code = ?'],
    rows: buildCodes(10_000),
  },
  {
    name: 'delete',
    title: 'DELETE a row by an index, 10,000 times in one transaction',
    database: shopDatabase,
    way: 'transaction',
    texts: ['DELETE FROM item WHERE code = ?'],
    rows: buildCodes(10_000),
  },
  buildQueryCase('like', 'LIKE over 100,000 texts', "SELECT count(*) FROM item WHERE title LIKE '%77 good%'"),
  buildQueryCase(
    'json',
    '`json_extract` over 100,000 texts',
    "SELECT sum(json_extract(details, '$.size.weight')) FROM item",
  ),
  {
    name: 'same-text',
    title: 'Run the same text 20,000 times, without `prepare`',
    database: shopDatabase,
    way: 'text',
    texts: [titleByRowid],
    rows: buildRowids(20_000),
  },
  {
    name: 'new-text',
    title: 'Run 2,000 different texts',
    database: shopDatabase,
    way: 'text',
    texts: buildList(2000, (i) => `SELECT title FROM item WHERE id = ${shuffleNumber(i) + 1}`),
    rows: [[]],
  },
];
