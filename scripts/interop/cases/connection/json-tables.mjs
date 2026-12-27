import { createStatementCases } from '../../planner/sessions.mjs';

// json_each and json_tree behind FROM with a column of another table as their argument, wherever a query can stand.

const setup = [
  'CREATE TABLE book(id INTEGER PRIMARY KEY, title TEXT, tags TEXT, place TEXT)',
  `INSERT INTO book VALUES (1, 'Emma', '["novel","comedy"]', '$'), (2, 'Lodore', '{"kind":"novel","in":[1,2]}', '$.in'),
    (3, 'Persuasion', '[]', '$'), (4, 'Evelina', NULL, '$'), (5, 'Camilla', '["novel",null,5]', NULL)`,
  'CREATE TABLE tag(name PRIMARY KEY, rank)',
  "INSERT INTO tag VALUES ('comedy', 1), ('novel', 2), (5, 3)",
];

const topics = [
  {
    name: 'json tables, an argument from another table',
    setup: setup,
    statements: ['json_each', 'json_tree'].flatMap((table) => [
      `SELECT b.id, j.key, j.value, j.type FROM book AS b, ${table}(b.tags) AS j`,
      `SELECT b.id, j.key, j.value, j.type FROM ${table}(b.tags) AS j, book AS b`,
      `SELECT b.id, j.key, j.value FROM book AS b JOIN ${table} AS j ON j.json = b.tags WHERE b.id < 3`,
      `SELECT b.id, j.key, j.fullkey FROM book AS b, ${table}(b.tags, '$.in') AS j`,
      `SELECT b.id, j.key, j.fullkey FROM book AS b, ${table}(b.tags, b.place) AS j`,
      `SELECT b.id, j.value FROM book AS b LEFT JOIN ${table}(b.tags) AS j`,
      `SELECT b.id, j.value FROM book AS b LEFT JOIN ${table}(b.tags, b.place) AS j ON j.type = 'text'`,
      `SELECT b.id, t.rank FROM book AS b, ${table}(b.tags) AS j, tag AS t WHERE t.name = j.value`,
      `SELECT b.id, t.name FROM book AS b, ${table}(b.tags) AS j LEFT JOIN tag AS t ON t.name = j.value`,
      `SELECT id FROM book AS b WHERE EXISTS (SELECT 1 FROM ${table}(b.tags) WHERE value = 'novel')`,
      `SELECT id FROM book AS b WHERE NOT EXISTS (SELECT 1 FROM ${table}(b.tags, b.place))`,
      `SELECT id FROM book AS b WHERE 'novel' IN (SELECT value FROM ${table}(b.tags))`,
      `SELECT name FROM tag WHERE name IN (SELECT value FROM book AS b, ${table}(b.tags) WHERE type = 'text')`,
      `SELECT id, (SELECT count(*) FROM ${table}(b.tags)) FROM book AS b`,
      `SELECT id, (SELECT group_concat(value) FROM ${table}(b.tags, b.place) WHERE atom IS NOT NULL) FROM book AS b`,
      `SELECT b.id, k.value FROM book AS b, json_each(b.tags) AS j, ${table}(j.value) AS k WHERE j.type = 'array'`,
      `SELECT j.value, count(*) FROM book AS b, ${table}(b.tags) AS j WHERE j.atom IS NOT NULL
        GROUP BY j.value ORDER BY 2, 1`,
      `SELECT b.id, j.value FROM book AS b, ${table}(b.title) AS j`,
      `SELECT b.id FROM book AS b, ${table}(b.tags, b.title) AS j`,
    ]),
  },
];

export const connectionJsonTableCases = createStatementCases('connection', topics);
