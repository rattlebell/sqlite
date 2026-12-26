// The tables, conditions, and words of the joins that several case files hold.

export const joinWords = ['JOIN', 'LEFT JOIN', 'CROSS JOIN'];

export const smallTables = [
  'CREATE TABLE a(id INTEGER PRIMARY KEY, x, y)',
  'CREATE TABLE b(id INTEGER PRIMARY KEY, x, z)',
  'CREATE INDEX bx ON b(x)',
  'CREATE TABLE c(k TEXT PRIMARY KEY, x, w) WITHOUT ROWID',
  'CREATE INDEX cx ON c(x, w)',
  "INSERT INTO a VALUES (1, 1, 'p'), (2, 2, 'q'), (3, NULL, 'r'), (4, 2, NULL), (5, 9, 's')",
  "INSERT INTO b VALUES (1, 1, 'p'), (2, 2, 'x'), (3, 2, 'y'), (4, NULL, 'r'), (5, 7, 's')",
  "INSERT INTO c VALUES ('k1', 1, 10), ('k2', 2, 20), ('k3', 2, 30), ('k4', NULL, 40), ('k5', 5, 50)",
  'CREATE TABLE empty(id INTEGER PRIMARY KEY, x)',
];

// For a join of a and b of smallTables.
export const conditionsOfOn = [
  'a.x = b.x', 'a.id = b.id', 'a.id = b.x', '1', '0', 'NULL', '?', 'a.id > 2', 'a.x IS NULL', 'b.id > 3', 'b.x = 2',
  'b.x IS NULL', 'b.x IS NOT NULL', 'a.x = b.x AND a.id > 1', 'a.x = b.x AND b.z > \'x\'', 'a.x < b.x', 'a.x IS b.x',
  '+(a.x = b.x OR a.id = b.id)', 'b.x IN (1, a.id)', 'b.id IN (a.id, a.x)', 'b.id BETWEEN a.id AND a.id + 1',
  '(b.x, b.id) = (a.x, a.id)', '(b.x, b.id) > (a.x, 2)', 'a.x + b.x = 4', 'b.x IN (1, 2) AND b.id = NULL',
  'b.id = max(1, a.id)', 'b.x COLLATE nocase = a.x', 'a.id = 1 AND a.y = \'p\'',
];

// The tables from t1 to t<count>, without an index.
export const buildChainTables = (count) => {
  const places = Array.from({ length: count }, (_, i) => i + 1);

  return places.flatMap((place) => [
    `CREATE TABLE t${place}(a INTEGER PRIMARY KEY, b, c)`,
    `INSERT INTO t${place} VALUES (1, ${place}, 2), (2, 1, ${place % 3}), (3, NULL, 1), (${place + 3}, 3, 3)`,
  ]);
};
