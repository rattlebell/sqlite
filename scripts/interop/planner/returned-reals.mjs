import { encodeReal } from '../values.mjs';

// sqlite3 stores a real as an integer where it is one of 48 bits.
const isStoredAsInteger = (number) => number >= -(2 ** 47) && number < 2 ** 47;

const isKnownDifference = (sqliteWord, packageWord) =>
{
  const number = sqliteWord.startsWith('i:') ? Number(sqliteWord.slice('i:'.length)) : NaN;

  return isStoredAsInteger(number) && packageWord === encodeReal(number);
};

// What is expected of the package for the rows of a RETURNING in sqlite3. Of a new row, sqlite3 gives out a real that
// it stores as an integer as that integer, where an expression hands on the column, and the package gives the real.
// computedPlaces are the places of such expressions: a column alone is a real on both sides. This goes once sqlite_vm
// keeps such a value as sqlite3 does. The README of the package says more.
export const adaptReturnedReals = (sqliteRows, packageRows, computedPlaces) =>
{
  return sqliteRows.map((row, i) =>
  {
    const packageWords = packageRows[i]?.split(',') ?? [];

    return row.split(',').map((word, place) =>
    {
      const isAdapted = computedPlaces.includes(place) && isKnownDifference(word, packageWords[place]);

      return isAdapted ? packageWords[place] : word;
    }).join(',');
  });
};
