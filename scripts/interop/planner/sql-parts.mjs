// Pieces of SQL that the statements of several case files hold.

// A call that fails as it runs, with an integer overflow.
export const FAILING = 'abs(-9223372036854775808)';

// Begins a statement that reads the numbers from 1 to 3000 from n.
export const MANY_ROWS = 'WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i + 1 FROM n WHERE i < 3000)';

// A literal of length characters, a multiple of 5.
export const buildLongText = (length) => `'${'long '.repeat(length / 5)}'`;
