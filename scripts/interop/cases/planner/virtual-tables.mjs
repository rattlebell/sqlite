import { createPlannerCases } from '../../planner/sessions.mjs';

// Queries over the tables of a module, on both sides. json_each and json_tree are the only ones that both programs
// have, so a plan with a text, an order of several columns, and a LIMIT that a module sees to are left to the tests of
// the package.

const setup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c TEXT COLLATE NOCASE)',
  `INSERT INTO t VALUES (1, '[1,2,3]', 'x'), (2, '{"a":1,"b":[4,5]}', 'Y'), (3, NULL, 'z'), (4, '[]', NULL),
    (5, '7', 'X'), (6, '[2,2,null,"x"]', 'y')`,
  'CREATE INDEX tc ON t(c)',
  'CREATE TABLE u(k, v)',
  "INSERT INTO u VALUES (1, 'one'), (2, 'two'), (2, 'deux'), (NULL, 'none'), ('x', 'text'), (0, 'zero')",
  'CREATE TABLE keyed(x TEXT, y INT, PRIMARY KEY(x, y)) WITHOUT ROWID',
  "INSERT INTO keyed VALUES ('a', 1), ('a', 2), ('b', 1), ('$.b', 3)",
  'CREATE TABLE empty(a, b)',
  'CREATE TABLE big(n INTEGER PRIMARY KEY, m)',
  "INSERT INTO big SELECT id, value FROM json_tree('[1,[2,3,[4,5,6]],7,8,9,[10,11]]')",
];

const document = `'{"a":1,"b":[2,3,{"c":null}],"d":"x","e":2.5,"f":true}'`;

const scans = [
  "SELECT * FROM json_each('[1,2,3]')",
  `SELECT * FROM json_each(${document})`,
  `SELECT * FROM json_tree(${document})`,
  `SELECT key, value, type, atom, id, parent, fullkey, path, json, root FROM json_tree(${document}, '$.b')`,
  `SELECT rowid, * FROM json_tree(${document})`,
  `SELECT j.rowid, j.* FROM json_each(${document}) AS j`,
  `SELECT _rowid_, oid, id FROM json_each(${document})`,
  "SELECT * FROM jsonb_each('[1,[2]]')",
  "SELECT * FROM jsonb_tree('[1,[2]]')",
  "SELECT * FROM main.json_each('[1]')",
  "SELECT * FROM temp.json_each('[1]')",
  "SELECT main.json_each.value FROM json_each('[1]')",
  "SELECT json_each.value FROM json_each('[1]') AS j",
  'SELECT * FROM json_each',
  'SELECT * FROM json_each()',
  'SELECT * FROM json_tree AS j',
  "SELECT nope FROM json_each('[1]')",
  "SELECT 1 FROM json_each('[1,2]')",
  "SELECT value FROM json_each('[1,2,3]') WHERE 0",
  "SELECT value FROM json_each('[1,2,3]') WHERE 1",
  "SELECT value FROM json_each('[1,2,3]') WHERE NULL",
  "SELECT value FROM json_each('[1,2,3]') INDEXED BY nope",
  "SELECT value FROM json_each('[1,2,3]') NOT INDEXED",
  "SELECT value FROM t('[1]')",
  "SELECT count(*) FROM json_each('[1,2,3]')",
  'SELECT count(*) FROM json_each',
];

const texts = [
  'NULL', '1', '2.5', "'[1]'", "'x'", "''", "'{'", "x'5b315d'", "x'00'", "x'0b13'", "json('[1,2]')", "jsonb('[1,2]')",
  '?', "'[' || 1 || ']'", 'abs(-9223372036854775808)', "'[1' || ',2]'", '1 IN (1)', '(1)', '(1, 2)',
];

const paths = ['NULL', "'$'", "'$.b'", "'$.b[2]'", "'$.nope'", "'b'", "''", '0', "x'24'", '?', "'$.b[#-1]'"];

const calls = [
  ...texts.map((text) => `SELECT key, value, json, root FROM json_each(${text})`),
  ...paths.map((path) => `SELECT key, value, path, root FROM json_tree(${document}, ${path})`),
  "SELECT * FROM json_each('[1]', '$', 1)",
  "SELECT * FROM json_each('[1]', '$', 1, 2)",
  // The same by a condition on a hidden column.
  "SELECT value FROM json_each WHERE json = '[1,2]'",
  "SELECT value FROM json_each WHERE '[1,2]' = json",
  "SELECT value FROM json_each WHERE json IS '[1,2]'",
  "SELECT value FROM json_each WHERE json LIKE '[1,2]'",
  "SELECT value FROM json_each WHERE json > '[1,2]'",
  "SELECT value FROM json_each WHERE json IS NULL",
  "SELECT value FROM json_each WHERE json = NULL",
  "SELECT value FROM json_each WHERE root = '$'",
  `SELECT value FROM json_each WHERE json = ${document} AND root = '$.b'`,
  "SELECT value FROM json_each('[1,2]') WHERE json = '[3]'",
  "SELECT value FROM json_each('[1,2]') WHERE json = '[1,2]'",
  "SELECT value FROM json_each('[3]') WHERE json = '[1,2]' AND root = '$'",
  `SELECT value FROM json_each(${document}) WHERE root = '$.b'`,
  "SELECT value FROM json_each('[1,2]') WHERE root = 5",
  "SELECT value FROM json_each('[1,2]') WHERE root IS NULL",
  "SELECT value FROM json_each WHERE json = json",
  "SELECT value FROM json_each WHERE json = '[' || value || ']'",
  "SELECT value FROM json_each WHERE json = ('[1,2]')",
  "SELECT value FROM json_each WHERE +json = '[1,2]'",
  "SELECT value FROM json_each WHERE (json, root) = ('[[1,2]]', '$[0]')",
  "SELECT value FROM json_each WHERE json BETWEEN '[1]' AND '[2]'",
  "SELECT value FROM json_each WHERE json = '[1,2]' COLLATE NOCASE",
];

const lists = [
  ...["'[1]'", "'[1]', '[2,3]'", "'[2,3]', '[1]', '[1]'", "NULL, '[1]'", 'NULL', '', "'[1]', '{'", "?, '[4]'"].flatMap(
    (list) => [
      `SELECT value FROM json_each WHERE json IN (${list})`,
      `SELECT value FROM json_each WHERE json IN (${list}) AND value > 1`,
      `SELECT value FROM json_each WHERE json IN (${list}) ORDER BY rowid`,
      `SELECT value FROM json_each WHERE json NOT IN (${list})`,
      `SELECT t.a, value FROM t LEFT JOIN json_each ON json IN (${list}) AND value = a`,
    ],
  ),
  `SELECT key, root FROM json_each WHERE json = ${document} AND root IN ('$', '$.b')`,
  `SELECT key, root FROM json_each(${document}) WHERE root IN ('$', '$.b')`,
  `SELECT key, root FROM json_each(${document}) WHERE root IN ('$', '$.b') ORDER BY id DESC`,
  `SELECT key, json, root FROM json_each WHERE json IN ('[1,[2]]', '[[3],4]') AND root IN ('$', '$[1]', '$[0]')`,
  "SELECT value FROM json_each WHERE json IN ('[1]', '[2]') LIMIT 1",
  "SELECT value FROM json_each WHERE json IN ('[1]', '[2]') LIMIT 1 OFFSET 1",
  "SELECT value FROM json_each('[1,2,3]') WHERE value IN (3, 1)",
  "SELECT value FROM json_each('[1,2,3]') WHERE rowid IN (3, 1)",
  "SELECT value FROM json_each('[1,2,3]') WHERE key IN (2, '0', NULL)",
  "SELECT a, value FROM t, json_each WHERE json IN (b, '[8,9]')",
  "SELECT a, value FROM t, json_each WHERE json IN (b, b)",
];

const conditions = [
  ...[
    'value > 1', 'value = 2', "value = '2'", 'value <> 2', 'value IS NOT 2', 'value IS NULL', 'value IS NOT NULL',
    'value NOTNULL', "value LIKE 'X%'", "value GLOB 'x*'", "value MATCH 'x'", "type = 'integer'",
    "type <> 'integer'", "type LIKE 'INT%'", 'key = 1', "key = 'a'", 'key IS NOT NULL', 'rowid = 1', 'rowid > 1',
    'rowid <> 1', 'id BETWEEN 1 AND 3', 'atom IS NOT value', 'atom <> value', 'parent IS NULL', 'parent = 0',
    "key = 1 OR value = 'x'", "key IN (0, 1) OR type = 'text'", 'NOT value', "path = '$'", 'value AND key',
    'abs(value) = 2', "json_type(json, fullkey) = 'text'", 'value = key', "like('X%', value)", "match('x', value)",
    'value IS TRUE', 'value IS NOT FALSE', '(key, value) = (1, 2)', '(key, value) > (1, 2)',
  ].map((condition) => `SELECT key, value FROM json_tree('[1,2,[3,2],"x",null]') WHERE ${condition}`),
  "SELECT value FROM json_each WHERE json = '[1]' OR json = '[2,3]'",
  "SELECT value FROM json_each WHERE json = '[1]' OR json = '[1,2]' OR json = '{'",
  "SELECT value FROM json_each WHERE (json = '[1,2]' AND value = 2) OR (json = '[2,3]' AND value = 2)",
  "SELECT value FROM json_each WHERE json = '[1]' OR value = 2",
  "SELECT value FROM json_each('[1,2]') WHERE json = '[1,2]' OR json = '[2,3]'",
  "SELECT a, value FROM t, json_each WHERE json = '[1]' OR json = b",
  "SELECT a, value FROM t LEFT JOIN json_each ON json = '[1]' OR json = b",
  "SELECT a, value FROM json_each('[1,2,5]') JOIN t ON a = value OR c = 'x'",
];

const orders = [
  ...[
    'rowid', 'rowid DESC', 'id', 'id DESC', 'key', 'value', 'value DESC', 'type, value', 'rowid, key', 'key, rowid',
    '+rowid', 'value COLLATE NOCASE', 'value NULLS LAST', 'rowid NULLS LAST', 'fullkey DESC', 'json, rowid', '1', "'k'",
    '-value', 'type DESC, rowid', 'rowid, 1 COLLATE RTRIM', 'rowid, 1 COLLATE BINARY', '1 COLLATE RTRIM',
  ].flatMap((order) => [
    `SELECT value, type FROM json_tree('[3,1,[2,"b","A"],null,1]') ORDER BY ${order}`,
    `SELECT value, type FROM json_tree('[3,1,[2,"b","A"],null,1]') ORDER BY ${order} LIMIT 3 OFFSET 1`,
  ]),
  'SELECT value FROM json_each ORDER BY rowid',
  // A COLLATE around the name of a result counts, also behind one that the result has itself.
  ...['', ' COLLATE nocase', ' COLLATE binary'].flatMap((own) =>
    ['r', 'r COLLATE nocase', 'r COLLATE binary'].flatMap((order) => [
      `SELECT atom${own} AS r FROM json_each('["b","A"]') ORDER BY rowid, ${order}`,
      `SELECT DISTINCT atom${own} AS r FROM json_each('["b","A"]') ORDER BY rowid, ${order}`,
      `SELECT rowid${own} AS r FROM json_each('["b","A"]') ORDER BY ${order} LIMIT 1`,
    ])),
  ...['type', 'value', 'rowid', 'rowid, type', 'json', 'type, value', 'type COLLATE NOCASE', 'key % 2'].flatMap((key) => [
    `SELECT DISTINCT ${key.replace(' COLLATE NOCASE', '')} FROM json_each('[3,1,"b",3,null,1]')`,
    `SELECT DISTINCT ${key} FROM json_each('[3,1,"b",3,null,1]') ORDER BY 1`,
    `SELECT ${key}, count(*), sum(value) FROM json_each('[3,1,"b",3,null,1]') GROUP BY ${key}`,
    `SELECT ${key}, count(*) FROM json_each('[3,1,"b",3,null,1]') GROUP BY ${key} ORDER BY 1 DESC`,
    `SELECT count(DISTINCT ${key.split(',')[0]}) FROM json_each('[3,1,"b",3,null,1]')`,
  ]),
  ...['min', 'max'].flatMap((name) =>
    ['value', 'rowid', 'id', 'key'].flatMap((column) => [
      `SELECT ${name}(${column}) FROM json_each('[3,1,2]')`,
      `SELECT ${name}(${column}), type FROM json_each('[3,1,2]') WHERE value > 1`,
      `SELECT ${name}(${column}) FROM json_each('[]')`,
    ])),
  "SELECT sum(value), avg(value), group_concat(value) FROM json_each('[3,1,2]')",
  "SELECT DISTINCT type FROM json_each('[1,2,\"a\"]') LIMIT 1",
];

const limits = ['0', '1', '2', '-1', 'NULL', "'2'", "'x'", '1 + 1', '?', '9223372036854775807'].flatMap((count) => [
  `SELECT value FROM json_each('[1,2,3,4]') LIMIT ${count}`,
  `SELECT value FROM json_each('[1,2,3,4]') LIMIT 2 OFFSET ${count}`,
  `SELECT value FROM json_each('[1,2,3,4]') WHERE value > 1 LIMIT ${count} OFFSET 1`,
  `SELECT value FROM json_each('[1,2,3,4]') ORDER BY value DESC LIMIT ${count} OFFSET 1`,
]);

const joins = [
  'SELECT a, key, value FROM t, json_each(b)',
  'SELECT a, key, value FROM json_each(b), t',
  'SELECT a, key, value FROM t JOIN json_each(t.b) ON key = a',
  'SELECT a, key, value FROM t, json_each(t.b) WHERE key = a',
  'SELECT a, key, value FROM t CROSS JOIN json_tree(b) WHERE value = 2',
  'SELECT a, key, value FROM json_each(b) CROSS JOIN t',
  'SELECT a, key, value FROM json_each AS j CROSS JOIN t ON j.json = b',
  'SELECT a, value FROM t, json_each WHERE json = b',
  'SELECT a, value FROM json_each, t WHERE b = json',
  "SELECT a, value FROM t, json_each('[1,2,9]') WHERE a = value",
  "SELECT a, value FROM json_each('[1,2,9]'), t WHERE a = value",
  "SELECT a, value FROM json_each('[1,2,9]') JOIN t ON a = value",
  "SELECT c, value FROM json_each('[\"x\",\"q\"]'), t WHERE c = value",
  "SELECT k, v, value FROM u, json_each('[1,2,\"x\"]') WHERE k = value",
  "SELECT k, v, value FROM json_each('[1,2,\"x\"]') CROSS JOIN u WHERE k = value",
  'SELECT x, y, value FROM keyed, json_each(\'["a","b"]\') WHERE x = value',
  "SELECT x, y, value FROM json_each('[1,3]') JOIN keyed ON y = value",
  'SELECT a.value, b.value FROM json_each(\'[1,2]\') AS a, json_each(\'[3,4]\') AS b',
  'SELECT a.value, b.value FROM json_each(\'[[1,2],[3]]\') AS a, json_each(a.value) AS b',
  'SELECT a.value, b.value FROM json_each(a.value) AS b, json_each(\'[[1,2],[3]]\') AS a',
  'SELECT a.value, b.value FROM json_each(b.value) AS a, json_each(a.value) AS b',
  'SELECT * FROM json_each(value)',
  'SELECT * FROM json_each(json_each.value)',
  'SELECT a.key FROM json_each(\'[1,2]\') AS a JOIN json_each(\'[2,3]\') AS b USING (value)',
  "SELECT * FROM json_each('[1,2]') AS a NATURAL JOIN json_each('[1,3]') AS b",
  "SELECT * FROM json_each('[1,2]') AS a JOIN json_each('[1,3]') AS b USING (key)",
  'SELECT t.a, i.value, u.v FROM t, json_each(t.b) AS i, u WHERE u.k = i.value',
  'SELECT t.a, i.value, u.v FROM u, t, json_each(t.b) AS i WHERE u.k = i.value ORDER BY t.a, u.v',
  'SELECT t.a, i.value FROM t, json_each(t.b) AS i ORDER BY t.a',
  'SELECT t.a, i.value FROM t, json_each(t.b) AS i ORDER BY t.a, i.rowid',
  'SELECT t.a, i.value FROM t, json_each(t.b) AS i ORDER BY t.a DESC, i.rowid DESC LIMIT 4',
  'SELECT t.a, i.value FROM t, json_each(t.b) AS i ORDER BY i.value, t.a',
  'SELECT DISTINCT i.value FROM t, json_each(t.b) AS i',
  'SELECT DISTINCT t.a FROM t, json_each(t.b) AS i',
  'SELECT t.a, count(*), sum(i.value) FROM t, json_each(t.b) AS i GROUP BY t.a',
  'SELECT i.value, count(*) FROM t, json_each(t.b) AS i GROUP BY i.value ORDER BY 2 DESC, 1',
  'SELECT count(*) FROM t, json_each(t.b)',
  'SELECT max(t.a) FROM t, json_each(t.b)',
  'SELECT t.a, i.value FROM t, json_each(t.b) AS i LIMIT 2 OFFSET 1',
  "SELECT t.a FROM t, json_each('[1]') AS i, json_each('[2]') AS j WHERE t.a = i.value + j.value",
  'SELECT m, value FROM big, json_each(m) WHERE n < 6',
  'SELECT a.n, value FROM big AS a, json_tree(a.m) AS j, big AS b WHERE b.n = j.value AND a.n > 1',
  'SELECT a, value FROM empty, json_each(a)',
  "SELECT a, value FROM json_each('[1]'), empty",
  "SELECT a, key, value FROM t, json_each(b, '$.b')",
  "SELECT a, x, value FROM t, keyed, json_each(b, x) WHERE y = 3 AND a = 2",
  "SELECT a, x, value FROM t, keyed, json_each(b, x) WHERE y = 1 AND a = 2",
];

const outerJoins = ['LEFT', 'RIGHT', 'FULL'].flatMap((join) => [
  `SELECT a, key, value FROM t ${join} JOIN json_each(b)`,
  `SELECT a, key, value FROM t ${join} JOIN json_each(b) ON value > 1`,
  `SELECT a, key, value FROM t ${join} JOIN json_each(b) ON key = 1 WHERE a > 1`,
  `SELECT a, value FROM t ${join} JOIN json_each('[1,2,9]') ON a = value`,
  `SELECT a, value FROM t ${join} JOIN json_each('[1,2,9]') ON a = value WHERE value IS NULL`,
  `SELECT a, value FROM t ${join} JOIN json_each('[1,2,9]') ON a = value WHERE a IS NULL`,
  `SELECT a, value FROM t ${join} JOIN json_each('[1,2,9]') ON a = value AND key = 1`,
  `SELECT a, value, json, root FROM t ${join} JOIN json_each('[1,2,9]') ON a = value`,
  `SELECT a, value FROM json_each('[1,2,9]') ${join} JOIN t ON a = value`,
  `SELECT a, value FROM json_each('[1,2,9]') ${join} JOIN t ON a = value WHERE value <> 1`,
  `SELECT a, value FROM json_each('[1,2,9]') ${join} JOIN t ON a = value WHERE value IS NOT 1`,
  `SELECT i.value, j.value FROM json_each('[1,2]') AS i ${join} JOIN json_each('[2,3]') AS j ON i.value = j.value`,
  `SELECT i.value, j.value FROM json_each('[1,2]') AS i ${join} JOIN json_each('[2,3]') AS j USING (value)`,
  `SELECT value, count(*) FROM t ${join} JOIN json_each('[1,2,9]') ON a < value GROUP BY value`,
  `SELECT a, value FROM t ${join} JOIN json_each('[1,2,9]') ON a = value ORDER BY a, value`,
  `SELECT a, value FROM t ${join} JOIN json_each ON json = b`,
  `SELECT a, value FROM t ${join} JOIN json_each ON json = b WHERE json IS NULL`,
  `SELECT a, value FROM t ${join} JOIN json_each ON json = '[1]' OR json = b`,
  `SELECT a, value FROM t ${join} JOIN json_each ON json IN ('[1]', '[2]') AND value = a`,
  `SELECT a, value, v FROM t ${join} JOIN json_each('[1,2,9]') ON a = value LEFT JOIN u ON k = value`,
  `SELECT a, value, v FROM u LEFT JOIN t ON k = a ${join} JOIN json_each('[1,2,9]') ON a = value`,
  `SELECT x, value FROM keyed ${join} JOIN json_each('["a","c"]') ON x = value`,
  `SELECT a, value FROM t ${join} JOIN json_each('[]')`,
  `SELECT a, value FROM t ${join} JOIN json_each`,
  `SELECT a.a, value FROM empty AS a ${join} JOIN json_each('[1,2]')`,
]);

const changes = [
  "INSERT INTO u SELECT value, key FROM json_each('[10,11]')",
  "INSERT INTO u SELECT key, value FROM t, json_each(t.b)",
  "INSERT INTO t(a, b) SELECT value, value FROM json_each('[1,20]') WHERE true ON CONFLICT DO UPDATE SET b = excluded.b",
  "INSERT INTO t(a, b) SELECT value, 'n' FROM json_each('[2,30]') RETURNING a, b",
  "UPDATE u SET v = value FROM json_each('[1,2]') WHERE k = value",
  "UPDATE t SET c = value FROM json_each('{\"1\":\"p\",\"6\":\"q\"}') WHERE a = key",
  "UPDATE t SET c = value FROM json_each('{\"1\":\"p\",\"6\":\"q\"}') WHERE a = CAST(key AS INTEGER) RETURNING a, c",
  'UPDATE t SET c = j.value FROM json_each(t.b) AS j WHERE j.key = 1',
  "UPDATE keyed SET y = value FROM json_each('{\"a\":7}') WHERE x = key AND y = 1",
  "CREATE TRIGGER exploded AFTER INSERT ON empty BEGIN INSERT INTO u SELECT NEW.a, value FROM json_each(NEW.b); END",
  "INSERT INTO empty VALUES (1, '[100,101]'), (2, NULL), (3, '{\"k\":102}')",
  "INSERT INTO empty VALUES (4, '{')",
  "INSERT INTO json_each VALUES (1)",
  "DELETE FROM json_each",
  "UPDATE json_each SET key = 1",
  'SELECT * FROM t',
  'SELECT * FROM u',
  'SELECT * FROM keyed',
  'SELECT * FROM empty',
];

// What a virtual table changes for the ways to a stored one.
const indexedSetup = [
  'CREATE TABLE few(a INTEGER, b, c AS (typeof(b)) STORED)',
  'CREATE INDEX few_c ON few(c DESC)',
  'INSERT INTO few VALUES (1, 2), (2, 3), (5, 6)',
  'CREATE TABLE partly(a, b, k PRIMARY KEY) WITHOUT ROWID',
  'CREATE INDEX of_one ON partly(a, b) WHERE a = 1',
  'CREATE INDEX of_b ON partly(b, a) WHERE b IS NOT NULL',
  "INSERT INTO partly VALUES (1, 'x', 1), (2, 'y', 2), (1, NULL, 3)",
  'ANALYZE few',
];

const besideIndexes = [
  // The sort counts for less than the search by rowid, also behind the plans for the arguments.
  `SELECT j.fullkey FROM json_tree('[1]') AS i LEFT JOIN json_tree('[2]') AS j RIGHT JOIN json_tree(i.fullkey) AS h
    RIGHT JOIN few AS k ON k.rowid = 'integer' JOIN few ORDER BY 1, i.root`,
  // What the module gets of a condition is not one that a partial index asks for.
  "SELECT p.b FROM partly AS p CROSS JOIN json_tree('[1]') AS j ON j.type <> (p.a = 1)",
  "SELECT p.b FROM partly AS p CROSS JOIN json_tree('[1]') AS j ON j.atom IS NOT p.b",
  "SELECT p.b FROM partly AS p JOIN json_tree('[1]') AS j ON j.atom LIKE p.b",
  "SELECT p.b FROM partly AS p JOIN json_tree('[1]') AS j ON p.b <> j.atom",
];

const joinedSetup = [
  'CREATE TABLE a(x)',
  'INSERT INTO a VALUES (1), (2), (3)',
  'CREATE TABLE b(x, y)',
  'CREATE INDEX by_y ON b(y)',
  'INSERT INTO b VALUES (3, 1), (2, 1), (1, 1)',
  'CREATE TABLE stored(value, key)',
  'INSERT INTO stored VALUES (1, 0)',
];

// Beside a column of a virtual table no condition proves the row of an outer join, so that the join stays one. That
// holds for a column around the query too, but not once its row is gathered.
const joinAround = '(SELECT group_concat(a.x) FROM a LEFT JOIN b ON b.x = a.x WHERE b.y = j.value)';
const besideColumnsAround = ["json_each('[1]')", 'stored'].flatMap((around) => [
  `SELECT ${joinAround} FROM ${around} AS j`,
  `SELECT DISTINCT ${joinAround} FROM ${around} AS j`,
  `SELECT DISTINCT ${joinAround} AS v FROM ${around} AS j ORDER BY v`,
  `SELECT DISTINCT j.value, ${joinAround} FROM ${around} AS j ORDER BY 1`,
  `SELECT j.value FROM ${around} AS j ORDER BY ${joinAround}`,
  `SELECT j.value FROM ${around} AS j WHERE ${joinAround} = '1,2,3'`,
  `SELECT count(*) FROM ${around} AS j WHERE ${joinAround} = '1,2,3' GROUP BY j.value`,
  `SELECT ${joinAround} FROM ${around} AS j GROUP BY j.value`,
  `SELECT ${joinAround}, group_concat(j.key) FROM ${around} AS j GROUP BY j.value ORDER BY 1`,
  `SELECT count(*), ${joinAround} FROM ${around} AS j`,
  `SELECT min(j.key), ${joinAround} FROM ${around} AS j`,
  `SELECT max(${joinAround}) FROM ${around} AS j`,
  `SELECT DISTINCT count(*), ${joinAround} FROM ${around} AS j GROUP BY j.value ORDER BY 2`,
  `SELECT count(*) FROM ${around} AS j GROUP BY ${joinAround}`,
  `SELECT count(*) FROM ${around} AS j GROUP BY j.value HAVING ${joinAround} = '1,2,3'`,
  `SELECT count(*) FROM ${around} AS j GROUP BY j.value ORDER BY ${joinAround}`,
  `SELECT (SELECT ${joinAround} FROM b LIMIT 1) FROM ${around} AS j`,
  `SELECT (SELECT ${joinAround} FROM b GROUP BY y) FROM ${around} AS j`,
  `SELECT (SELECT ${joinAround} FROM b GROUP BY y) FROM ${around} AS j GROUP BY j.value`,
  `SELECT (SELECT group_concat(a.x) FROM b RIGHT JOIN a ON b.x = a.x WHERE b.y = j.value) FROM ${around} AS j`,
  `SELECT (SELECT group_concat(a.x) FROM a FULL JOIN b ON b.x = a.x WHERE b.y = j.value) FROM ${around} AS j`,
  `SELECT j.value IN (SELECT a.x FROM a LEFT JOIN b ON b.x = a.x WHERE b.y = j.value) FROM ${around} AS j`,
  `SELECT EXISTS (SELECT 1 FROM a LEFT JOIN b ON b.x = a.x WHERE b.y = j.value) FROM ${around} AS j GROUP BY j.value`,
  `SELECT value, ${joinAround} FROM a LEFT JOIN ${around} AS j ON j.value = a.x`,
]);

export const plannerVirtualTableCases = createPlannerCases([
  { name: 'scans of json_each and json_tree', setup: setup, statements: scans },
  { name: 'arguments of json_each and json_tree', setup: setup, statements: calls },
  { name: 'lists for a virtual table', setup: setup, statements: lists },
  { name: 'conditions over a virtual table', setup: setup, statements: conditions },
  { name: 'orders of a virtual table', setup: setup, statements: orders },
  { name: 'limits over a virtual table', setup: setup, statements: limits },
  { name: 'joins with virtual tables', setup: setup, statements: joins },
  { name: 'outer joins with virtual tables', setup: setup, statements: outerJoins },
  { name: 'changes out of virtual tables', setup: setup, statements: changes },
  { name: 'indexes beside virtual tables', setup: indexedSetup, statements: besideIndexes },
  { name: 'outer joins beside a virtual table around', setup: joinedSetup, statements: besideColumnsAround },
]);
