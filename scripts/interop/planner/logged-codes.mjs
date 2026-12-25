const BROKEN_KEY = 'FOREIGN KEY constraint failed';

const toPrimaryCode = (code) => String(Number(code) % 256);

// The shell shows the primary code alone, so the extended one of a failure comes out of what sqlite3 logged for the
// statement. Each entry begins a line. Without an entry the code is null.

// The code of a statement that was refused before it ran, as sqlite3RunParser in tokenize.c logs it.
export const parseRefusalCode = (log) =>
{
  // A statement that ran before in the same text can have entries of its own, and so can a name in double quotes that
  // counts as a string.
  return [...log.matchAll(/^\((\d+)\) (?:(?!^\(\d+\) )[^])*? in "/gmu)].at(-1)?.[1] ?? null;
};

// The code of a statement that failed with message while it ran.
export const parseLoggedCode = (log, message) =>
{
  // A statement that ends by OR FAIL checks its foreign keys behind the entry of the log, and fails by those instead.
  if (message === BROKEN_KEY && !log.includes(BROKEN_KEY))
  {
    return null;
  }

  // The entries of the statements that a virtual table ran within this one stand before its own. The table hears of
  // their primary codes alone, as the shell does not ask for more, so an entry of its own can lack what they say.
  const codes = [...log.matchAll(/^\((\d+)\) statement aborts /gmu)].map(([, code]) => code);
  const last = codes.at(-1);

  return codes.findLast((code) => code !== last && toPrimaryCode(code) === last) ?? last ?? null;
};
