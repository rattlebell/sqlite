const BROKEN_KEY = 'FOREIGN KEY constraint failed';

const toPrimaryCode = (code) => String(Number(code) % 256);

// The extended result code of a statement that failed with message while it ran, out of what sqlite3 logged for it, or
// null. The shell shows the primary code alone.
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
