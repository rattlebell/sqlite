// How SQLite and Tcl spell a real.

// The digits that the formats of SQLite take from a real at most.
const FORMAT_DIGITS = 16;

// The digits by which the tests of SQLite compare a real at least, since the versions of Tcl show another number.
const COMPARED_DIGITS = 14;

const formatSpecialReal = (real) => `${real}`.replace('inity', '');

// The first digits of a text of them, rounded up from the half on, which can be one more than count.
const roundDigits = (digits, count) =>
{
  if (count >= digits.length)
  {
    return digits.padEnd(count, '0');
  }

  const rounded = BigInt(digits.slice(0, count)) + (digits[count] >= '5' ? 1n : 0n);

  return `${rounded}`.padStart(count, '0');
};

// { digits, pointPlace }: the digits of the number without its sign, and how many of them stand before the point.
const splitReal = (exponential) =>
{
  const [mantissa, exponent] = exponential.split('e');

  return { digits: mantissa.replace('.', ''), pointPlace: Number(exponent) + 1 };
};

// What %.<decimals>f of sqlite3_snprintf gives, which rounds to 16 digits before it rounds to the decimals.
export const formatFixedReal = (real, decimals) =>
{
  if (!Number.isFinite(real))
  {
    return formatSpecialReal(real);
  }

  const { digits, pointPlace } = splitReal(Math.abs(real).toExponential(FORMAT_DIGITS - 1));
  const leadingZeros = '0'.repeat(Math.max(0, -pointPlace));
  const rounded = roundDigits(leadingZeros + digits, Math.max(0, pointPlace) + decimals).padStart(decimals + 1, '0');

  return `${real < 0 ? '-' : ''}${rounded.slice(0, -decimals)}.${rounded.slice(-decimals)}`;
};

// The shortest text that is the real again, as Tcl_PrintDouble of Tcl spells it.
export const formatTclReal = (real) =>
{
  if (!Number.isFinite(real))
  {
    return formatSpecialReal(real);
  }

  const exponential = Math.abs(real).toExponential();
  const { digits, pointPlace } = splitReal(exponential);
  const sign = real < 0 || Object.is(real, -0) ? '-' : '';

  if (pointPlace < -3 || pointPlace > 17)
  {
    return `${sign}${exponential}`;
  }

  if (pointPlace <= 0)
  {
    return `${sign}0.${'0'.repeat(-pointPlace)}${digits}`;
  }

  return `${sign}${digits.slice(0, pointPlace).padEnd(pointPlace, '0')}.${digits.slice(pointPlace) || '0'}`;
};

const realPattern = /^(?<sign>-?)(?<whole>\d+)\.(?<decimals>\d*)(?:e(?<exponent>[+-]?\d+))?$/u;

// The digits that count of a real and its exponent, or null for any other text. A text that was rounded up can stand
// for more than the largest real, so no number is made of it.
const toComparedReal = (text) =>
{
  const parts = realPattern.exec(text)?.groups;

  if (parts === undefined)
  {
    return null;
  }

  const digits = `${parts.whole}${parts.decimals}`;
  const significant = digits.replace(/^0+/u, '');
  const exponent = Number(parts.exponent ?? 0) + parts.whole.length - (digits.length - significant.length);

  return `${parts.sign}${roundDigits(significant, COMPARED_DIGITS)}e${exponent}`;
};

// Whether two texts have the same words but for the last digits of a real, as fpnum_compare in test1.c of SQLite asks.
export const isSameButForLastDigits = (left, right) =>
{
  const [leftWords, rightWords] = [left, right].map((text) => text.trim().split(/\s+/u));

  return leftWords.length === rightWords.length && leftWords.every((word, i) =>
  {
    const real = toComparedReal(word);

    return word === rightWords[i] || (real !== null && real === toComparedReal(rightWords[i]));
  });
};
