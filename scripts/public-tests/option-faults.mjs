// What is wrong with the options of a run, by their names on the command line, or null. fileNames are those that the
// selection leaves.
export const findOptionFault = ({ renew, sqlite3, programs, only }, fileNames) =>
{
  if (renew && sqlite3 !== undefined)
  {
    return '--renew writes what the package does into the lists, so it cannot stand beside --sqlite3';
  }

  if (!/^[1-9]\d*$/u.test(programs))
  {
    return `--programs takes a whole number above 0, and not "${programs}"`;
  }

  return fileNames.length === 0 ? `--only "${only}" leaves no file: no name of one holds this text` : null;
};
