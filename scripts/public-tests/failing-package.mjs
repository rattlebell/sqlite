// The package a new failure most likely belongs to. Whoever looks into one moves its line into the list of the package
// that it was, and a renewal keeps it there.

const packagesByFault = [
  // The package that opens a database says which modules it has.
  ['sqlite', /no such module: fts5|no such table: (?:\w+\.)?pragma_|gave no answer|ended before/u],
  ['sqlite_functions', /no such function: /u],
];

const packagesByStatement = [
  ['sqlite_json', /\bjsonb?(?:_\w+)?\s*\(|->/iu],
  ['sqlite_fts5', /\bfts5\b/iu],
  ['sqlite_functions', /\b(?:date|time|datetime|julianday|unixepoch|strftime|timediff|printf|format)\s*\(/iu],
];

export const findFailingPackage = ({ fault, sql }) =>
{
  const found =
    packagesByFault.find(([, pattern]) => pattern.test(fault)) ??
    packagesByStatement.find(([, pattern]) => pattern.test(sql));

  return found?.[0] ?? 'sqlite_planner';
};
