// The writer of the special INSERTs of a table of FTS5, such as INSERT INTO ft(ft, rank) VALUES('merge', 4). value is a
// text of SQL or a number. A command without one leaves rank out, which FTS5 takes as NULL.
export const createCommandWriter = (table) => (name, value) =>
{
  return value === undefined
    ? `INSERT INTO ${table}(${table}) VALUES('${name}')`
    : `INSERT INTO ${table}(${table}, rank) VALUES('${name}', ${value})`;
};

// The statements that make a shadow table a virtual one. module has its arguments, such as fts5(x).
export const putVirtualTable = (table, module) => [
  `DROP TABLE ${table}`, `CREATE VIRTUAL TABLE ${table} USING ${module}`,
];
