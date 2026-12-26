import { openSqliteFile } from '../planner/sessions.mjs';

// The commands that copy a whole database, in the form of the shell of sqlite3, which the package answers by its calls:
//
//   .backup <database> <file>     a backup into the file
//   .restore <database> <file>    a backup out of it
//   .serialize <database> <file>  the bytes of the database as the file, for which sqlite3 writes a backup
//   .open --deserialize <file>    a new connection to a database in memory that begins as the bytes of the file

const askShell = {
  backup: (sqlite, operands) => sqlite.ask(`.backup ${operands}`),
  restore: (sqlite, operands) => sqlite.ask(`.restore ${operands}`),
  serialize: (sqlite, operands) => sqlite.ask(`.backup ${operands}`),
  open: async (sqlite, operands) =>
  {
    await openSqliteFile(sqlite, operands);

    return '';
  },
};

const splitCommand = (command) =>
{
  const [, name, operands] = /^\.(\w+) (.+)$/u.exec(command);

  return { name: name, operands: operands };
};

const parseFailure = (answer, pattern) => pattern.exec(answer)?.groups.message ?? answer;

// The differences of the answers of both sides to a command, in a list of one text or of none. packageCommand is the
// command with the files of the package.
export const findCopyDifferences = async ({ sqlite, packageProgram }, { command, packageCommand }) =>
{
  const { name, operands } = splitCommand(command);
  const sqliteAnswer = parseFailure(await askShell[name](sqlite, operands), /^Error: (?<message>.*)$/u);
  const packageOperands = splitCommand(packageCommand).operands;
  const packageAnswer = parseFailure(
    await packageProgram.ask(`copy ${name} ${packageOperands}`),
    /^(?:ok|error (?<message>.*))$/u,
  );
  // A command that is taken has no text on either side.
  const packageText = packageAnswer === 'ok' ? '' : packageAnswer;

  return sqliteAnswer === packageText ? [] : [`sqlite3 answers "${sqliteAnswer}"\nthe package "${packageText}"`];
};
