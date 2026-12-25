// Statements that change rows, each with one fault or with two, so that it shows which of the two is reported. A row
// value out of place is left out: sqlite3 finds one only as it writes the program, and a constant one last of all.

// Each fault by the clause it stands in. TARGET is the table that changes, which has the columns a, b, and c.
const faults = [
  { clause: 'set', text: 'missing_column = 1' },
  { clause: 'set', text: 'b = missing_value' },
  { clause: 'set', text: 'b = (SELECT 1 FROM missing_in_value)' },
  { clause: 'set', text: '(b, c) = (1, 2, 3)' },
  { clause: 'set', text: '(b, c) = (SELECT 1)' },
  { clause: 'set', text: 'c = missing_call(1)' },
  { clause: 'from', text: 'u, missing_source' },
  { clause: 'from', text: '(SELECT missing_in_source FROM u)' },
  { clause: 'from', text: 'u JOIN u AS w ON w.missing_in_join = 1' },
  { clause: 'from', text: 'u, TARGET' },
  { clause: 'index', text: 'INDEXED BY missing_index' },
  { clause: 'where', text: 'missing_in_where = 1' },
  { clause: 'where', text: 'sum(b) = 1' },
  { clause: 'where', text: 'a IN (SELECT 1 FROM missing_in_where)' },
  { clause: 'returning', text: 'missing_result' },
  { clause: 'returning', text: 'missing_in_returning(a)' },
  { clause: 'returning', text: 'max(a)' },
  { clause: 'returning', text: 'row_number() OVER ()' },
  { clause: 'returning', text: 'u.y' },
  { clause: 'returning', text: '(SELECT 1 FROM missing_in_returning)' },
  { clause: 'returning', text: 'TARGET.*' },
  { clause: 'returning', text: 'missing_result, TARGET.*' },
  { clause: 'returning', text: '(SELECT 1 FROM missing_in_returning), TARGET.*' },
];

const soundClauses = { set: 'a = 2', from: 'u', index: '', where: 'a = 1', returning: 'a, *' };

const keywords = { index: '', set: 'SET ', from: 'FROM ', where: 'WHERE ', returning: 'RETURNING ' };

// Each with its clauses in the order of the text.
const changes = [
  { start: 'UPDATE TARGET', clauses: ['index', 'set', 'from', 'where', 'returning'] },
  { start: 'UPDATE TARGET', clauses: ['index', 'set', 'where', 'returning'] },
  { start: 'UPDATE OR REPLACE TARGET', clauses: ['index', 'set', 'from', 'where', 'returning'] },
  { start: 'UPDATE OR REPLACE TARGET', clauses: ['index', 'set', 'where', 'returning'] },
  { start: 'DELETE FROM TARGET', clauses: ['index', 'where', 'returning'] },
];

const createOther = 'CREATE TABLE u(x, y)';

// What can change, each with a schema of its own: a table, a view, and tables whose change sets off a fault of its own
// in a trigger or in a foreign key, the last one also where REPLACE takes a row away.
const faultyTargets = [
  { target: 't', creations: [createOther, 'CREATE TABLE t(a, b, c)'] },
  {
    target: 'v',
    creations: [
      createOther,
      'CREATE VIEW v AS SELECT x AS a, y AS b, x AS c FROM u',
      'CREATE TRIGGER on_update INSTEAD OF UPDATE ON v BEGIN SELECT 1; END',
      'CREATE TRIGGER on_delete INSTEAD OF DELETE ON v BEGIN SELECT 1; END',
    ],
  },
  {
    target: 'watched',
    creations: [
      createOther,
      'CREATE TABLE watched(a, b, c)',
      'CREATE TRIGGER on_update AFTER UPDATE ON watched BEGIN SELECT missing_in_trigger FROM u; END',
      'CREATE TRIGGER on_delete AFTER DELETE ON watched BEGIN SELECT missing_in_trigger FROM u; END',
    ],
  },
  {
    target: 'child',
    creations: ['PRAGMA foreign_keys = ON', createOther, 'CREATE TABLE child(a REFERENCES missing_parent(a), b, c)'],
  },
  {
    target: 'parent',
    creations: [
      'PRAGMA foreign_keys = ON',
      createOther,
      'CREATE TABLE parent(a, b, c)',
      'CREATE TABLE child(d REFERENCES parent(a))',
    ],
  },
  {
    target: 'replaced',
    creations: [
      'PRAGMA foreign_keys = ON',
      createOther,
      'CREATE TABLE replaced(a, b UNIQUE, c UNIQUE ON CONFLICT REPLACE)',
      'CREATE TABLE child(d REFERENCES replaced(a))',
    ],
  },
];

const writeFaults = ({ start, clauses }, target, written) =>
{
  const texts = { ...soundClauses };

  for (const { clause, text } of written)
  {
    // An assignment stands behind another one, and in every other clause a fault takes the whole of it.
    texts[clause] = clause === 'set' && texts.set !== soundClauses.set ? `${texts.set}, ${text}` : text;
  }

  return [start, ...clauses.map((clause) => keywords[clause] + texts[clause])].join(' ').replaceAll('TARGET', target);
};

const canStandTogether = (first, second) => first.clause !== second.clause || first.clause === 'set';

// Each change of the target with each fault, alone and with each one behind it that can stand beside it.
export const buildFaultyStatements = (target) =>
{
  return changes.flatMap((change) =>
  {
    const own = faults.filter(({ clause }) => change.clauses.includes(clause));

    return own.flatMap((first, i) => [
      writeFaults(change, target, [first]),
      ...own
        .slice(i + 1)
        .filter((second) => canStandTogether(first, second))
        .map((second) => writeFaults(change, target, [first, second])),
    ]);
  });
};

export const faultySchemas = faultyTargets.map(({ target, creations }) => ({
  creations: creations,
  statements: buildFaultyStatements(target),
}));
