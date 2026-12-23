import { expectAnswer } from '../../bench.mjs';
import { expectNoDifferences } from '../../differences.mjs';
import { buildCall, DEFAULT_LENGTH_LIMIT, findAnswerDifferences, openFunctions } from '../../functions.mjs';
import { encodings } from '../../layouts.mjs';
import { createRandom } from '../../random.mjs';
import { buildEdgeValues, encodeReal, encodeText, pickOperand, toSqlLiteral } from '../../values.mjs';

const RANDOM_TIMES = 12_000;
const RANDOM_ROWS = 20_000;
const RANDOM_FORMATS = 8_000;
const RANDOM_PAIRS = 10_000;
const ZONE_CALLS = 14_000;
const LIMITED_CALLS = 3_000;

const functionNames = ['julianday', 'unixepoch', 'date', 'time', 'datetime'];
const conversions = [...'defFgGHIjJklmMpPRsSTuUVwWY%'];
const allConversions = conversions.map((letter) => `%${letter}`).join('|');

// Every ASCII character but NUL, which ends a format.
const asciiCharacters = Array.from({ length: 127 }, (_, i) => String.fromCharCode(i + 1));

const pad = (number, width = 2) =>
{
  return String(number).padStart(width, '0');
};

const timeTexts = [
  ...['2000-01-01', '2024-02-29', '2023-02-29', '2023-02-31', '2023-04-31', '1900-02-29', '0000-01-01', '0000-02-30'],
  ...['-0001-12-31', '-4713-11-24', '-4713-11-24 12:00', '-4713-11-24 11:59:59.999', '-4713-01-01', '-4714-12-31'],
  ...['-5000-01-01', '-9999-12-31', '-0000-01-01', '9999-12-31', '9999-12-31 23:59:59.999', '9999-12-31 24:00'],
  ...['9999-12-31T23:59-00:01', '-5000-01-01T00:00+01:00', '9999-12-31 24:00+01:00', '1970-01-01', '2038-01-19'],
  ...['2023-02-28 24:00', '2023-12-31 24:00:00', '2023-02-31 24:00', '2023-01-01 24:00:01', '2023-01-01 24:00:00.0'],
  ...['2023-01-01 24:00:00.1', '2023-01-01 25:00', '2023-01-01 12:60', '2023-01-01 12:00:60', '2023-13-01'],
  ...['2023-00-01', '2023-01-00', '2023-01-32', '2023-1-1', '23-01-01', '02023-01-01', '+2023-01-01', '2023/01/01'],
  ...['2023-01-01T12:34', '2023-01-01TT12:34', '2023-01-01 T \t12:34', '2023-01-01t12:34', '2023-01-01T'],
  ...['2023-01-01 ', '2023-01-0112:34', ' 2023-01-01', '2023-01-01x', '2023-01-01 x', '2023-01-01 12'],
  ...['2023-01-01 12:3'],
  ...['12:34', '12:34:56', '12:34:56.789', '24:00', '24:00:00', '24:00:00.000', '24:01', '24:00+01:00', '00:00-14:59'],
  ...['12:34Z', '12:34z', '12:34 Z ', '12:34 Zx', '12:34 +01:00', '12:34 +01:00 ', '12:34+00:00', '12:34-00:00'],
  ...['12:34+15:00', '12:34+14:59', '12:34+1:00', '12:34+01:60', '12:34+0100', '12:34 + 01:00', '12:34 x', '1:34'],
  ...[':34', '12:34:','12:34:5', '12:34:56.', '12:34:56.x', '12:34:56.Z', '12:34:56.5Z', '12:34:56.789 +02:30'],
  ...['00:00:00.9994', '00:00:00.9995', '23:59:59.9999', '00:00:00.0005', '00:00:00.00049999', '12:34:56.1235'],
  ...['12:34:56.0000000000000000000000000000001', `12:34:56.${'1'.repeat(308)}`, `12:34:56.${'1'.repeat(309)}`],
  ...[`12:34:56.${'9'.repeat(309)}`, `2023-01-01 12:34:56.${'9'.repeat(400)}`, `12:34:56.${'0'.repeat(400)}1`],
  ...['', ' ', '0', '-0', '2451545', '2451545.25', ' 2451545.25 ', '+2451545', '2.451545e6', '5373484.4999999'],
  ...['5373484.5', '1e3', '1e', '1e400', 'Inf', '-Inf', 'nan', '0x10', '2023', '2023-01', '-1', '1700000000'],
  ...['today', 'nowx', ' now', 'subsecx', 'sub', '2023-01-01\0x', '12:34\0', '2023-01-01 12:34:56\0.5', 'é'],
  ...['12:34é'],
];

const boundNumbers = [
  ...[0, 0.5, 1, 1721059.5, 2440587.5, 2451545, 5373484, 5373484.4999999, 5373484.499999999, 5373484.5, 5373485],
  ...[5373484.49999999, 210866760000, 210866760000.001, 210866760001, 253402300799, 253402300799.4],
  ...[253402300799.9, 253402300800, 253402300799.001, 1e10, 1.7e9, 1700000000.123, 0.0005, 0.0004999, 1e300],
  ...[4.6427e14, 9.3e15, 2 ** 53, 2 ** 63, Infinity, 5e-324, 2130141456, 4294967296.5, 2461000.123456789],
];

const boundWords = [
  ...boundNumbers.flatMap((number) => [encodeReal(number), encodeReal(-number)]),
  ...boundNumbers.filter(Number.isSafeInteger).flatMap((number) => [`i:${number}`, `i:${-number}`]),
  ...['i:9223372036854775807', 'i:-9223372036854775808', 'null'],
];

const amounts = [
  ...['0', '1', '+1', '-1', '1.5', '-1.5', '0.0005', '-0.0005', '0.4', '11', '12', '-11', '-12', '13', '-13', '1e2'],
  ...['.5', '+.5', '5.', '1e300', '-1e300', '9223372036854775807', '-9223372036854775808', '1e', '1x', '--1', '+'],
  ...['-', '0.0', '14712', '14712.9', '14713', '-14712.9', '-14713', '176545.9', '176546', '-176546'],
  ...['5373484.9', '5373485', '-5373485', '464269992787967', '464269992787968', '-464269992787967', '464270000000000'],
  ...['7737900007423', '7737900007424', '128969998335', '128969998336', '-128969998336', '253402300799', '1e-400'],
  ...['2147483648'],
];

const units = ['second', 'minute', 'hour', 'day', 'month', 'year'];

const amountModifiers = [
  ...amounts.flatMap((amount) => units.map((unit, i) => `${amount} ${unit}${i % 2 === 0 ? 's' : ''}`)),
  ...units.flatMap((unit) =>
  {
    return [`+3 ${unit}`, `+3 ${unit}s`, `-40.25 ${unit.toUpperCase()}S`, `3${unit}s`, `3 ${unit}ss`];
  }),
  ...['3', '3 ', '3 s', '3 da', '3 weeks', '3  \t days', '3 days ', ' 3 days', '3 days x', '3 centuries', '3\vdays'],
];

const shiftModifiers = [
  ...['+01:30', '-01:30', '01:30', '+24:00', '-24:00', '24:00', '+24:01', '+25:00', '+01:60', '+1:30', '+001:30'],
  ...['+01:30:15', '-01:30:15.250', '+01:30:15.9999', '+01:30:15.0005', '+01:30:60', '+01:30 ', '+01:30x', '+01:30Z'],
  ...['+01:30+01:00', '+ 01:30', '1e1:30', '-00:00', '-00:00:00.001', '+01:30:', '+01:30:15.', '--01:30', '+-1:30'],
  ...[`+01:30:15.${'9'.repeat(320)}`, `-01:30:15.${'9'.repeat(320)}`],
  ...['+0001-01-01', '-0001-01-01', '+0000-00-00', '+0000-11-30', '-0000-11-30', '+0000-12-00', '+0000-00-31'],
  ...['0001-01-01', '+001-01-01', '+00001-01-01', '-00001-01-01', '+14712-11-30', '-14712-11-30', '+14713-00-00'],
  ...['+9999-00-00', '-9999-00-00', '+0001-01-01 01:30', '-0001-01-01 01:30:15.5', '+0001-01-01 24:00'],
  ...['-0001-01-01 24:00', '+0001-01-01T01:30', '+0001-01-01  01:30', '+0001-01-01 01:30 ', '+0001-01-01 1:30'],
  ...['+0001-01-01 ', '+0001-01-01x', '+0001-1-01', '+0001-01-1', '+0001-01', '+0001', '+0001-01-01\t01:30:15'],
  ...['-00001-01-01 01:30', '+00001-01-01 01:30x', '+0001/01/01', '+0001-01/01', '+0000-01-00', '-0000-01-00'],
];

const namedModifiers = [
  ...['start of', 'end of'].flatMap((edge) =>
  {
    return ['day', 'month', 'year', 'week', 'days', ' day', 'day ', 'DAY', ''].map((period) => `${edge} ${period}`);
  }),
  ...[0, 1, 2, 3, 4, 5, 6, 7, 2.5].flatMap((day) => [`weekday ${day}`, `weekday -${day}`]),
  ...['weekday', 'weekday ', 'weekday x', 'weekday 1 ', 'weekday  1', 'weekday +1', 'weekday 1e0', 'weekday 1e-0'],
  ...['weekday 1x', 'weekday 6.0', 'weekday 6.0000000001', 'WeekDay 3', 'weekday 0-', 'weekday 10e-1', 'weekday Inf'],
  ...['ceiling', 'floor', 'subsec', 'subsecond', 'auto', 'julianday', 'unixepoch', 'localtime', 'utc'],
  ...['CEILING', 'Floor', 'SubSec', 'Auto', 'JulianDay', 'UnixEpoch', 'LocalTime', 'UTC'],
  ...['ceil', 'floors', 'subseconds', 'autos', 'julian', 'epoch', 'unixepoch ', ' utc', 'local', 'now', '', 'x', 'é'],
  ...['utc\0x', 'end of month\0', 'start  of day', 'startof day'],
];

// Amounts around the limits of their units, which lead so far out of range that only the way back shows a difference.
const largeAmounts = [
  ...['464269992787967', '464269992787968', '464269995000000', '464270000000000'].map((amount) => `${amount} seconds`),
  ...['7737900000000', '7737900007423', '7737900007424'].map((amount) => `${amount} minutes`),
  ...['128969998335', '128969998336', '128969999000'].map((amount) => `${amount} hours`),
  ...['5373484', '5373485'].map((amount) => `${amount} days`),
];

const modifiers = [...amountModifiers, ...shiftModifiers, ...namedModifiers];

// Those of which a row of several has a good chance to mean a time.
const validModifiers = [
  ...['start of day', 'start of month', 'start of year', 'end of day', 'end of month', 'end of year', 'weekday 0'],
  ...['weekday 3', 'weekday -5', 'ceiling', 'floor', 'floor', 'subsec', 'localtime', 'utc', 'localtime', 'utc'],
  ...['+0001-01-01', '-0000-01-00', '+0000-01-30 12:00', '-00012-11-30 23:59:59.999', '+24:00', '-00:30:00.500'],
];

const pickDate = (random) =>
{
  const pickYears = [
    () => 1970 + random.pickBelow(70),
    () => 1900 + random.pickBelow(200),
    () => random.pickBelow(10000),
    () => -random.pickBelow(4714),
    () => random.pickFrom([0, 4, 100, 400, 1600, 1900, 2000, 2024, 9999, -4713, -4712]),
  ];
  const year = random.pickFrom(pickYears)();
  const day = random.pickFrom([1, 28, 29, 30, 31, 1 + random.pickBelow(31), 1 + random.pickBelow(31)]);

  return `${year < 0 ? '-' : ''}${pad(Math.abs(year), 4)}-${pad(1 + random.pickBelow(12))}-${pad(day)}`;
};

const pickFraction = (random) =>
{
  const digits = Array.from({ length: 1 + random.pickBelow(random.pickFrom([3, 6, 20])) }, () => random.pickBelow(10));

  return random.pickFrom(['', `.${digits.join('')}`, `.${pad(random.pickBelow(1000), 3)}5`]);
};

const pickTimeOfDay = (random) =>
{
  const time = `${pad(random.pickBelow(24))}:${pad(random.pickBelow(60))}`;

  return random.pickFrom([time, `${time}:${pad(random.pickBelow(60))}${pickFraction(random)}`]);
};

const pickOffset = (random) =>
{
  const offset = `${random.pickFrom(['+', '-'])}${pad(random.pickBelow(15))}:${pad(random.pickBelow(60))}`;

  return random.pickFrom(['', '', '', 'Z', ' z', offset, ` ${offset}`]);
};

const pickTimeText = (random) =>
{
  const date = pickDate(random);
  const time = `${pickTimeOfDay(random)}${pickOffset(random)}`;

  return random.pickFrom([date, `${date} ${time}`, `${date}T${time}`, `${date} ${time}`, time]);
};

// A text with one character taken out, doubled, or put in the place of another.
const damageText = (random, text) =>
{
  const place = random.pickBelow(text.length);
  const other = random.pickFrom([...'0123456789-+:. TZze', '\t', '\0', 'é']);
  const middle = random.pickFrom(['', other, text[place] + other]);

  return text.slice(0, place) + middle + text.slice(place + 1);
};

const pickNumberWord = (random) =>
{
  const pickNumbers = [
    () => random.pickBelow(5373485) + random.pickBelow(86_400_000) / 86_400_000,
    () => random.pickBelow(5373485),
    () => (random.pickBelow(2 ** 32) - 2 ** 31) * random.pickFrom([1, 1.001, 0.001]),
    () => (random.pickBelow(2 ** 32) / 2 ** 32) * 464269060800 - 210866760000,
  ];
  const number = random.pickFrom(pickNumbers)();

  return Number.isSafeInteger(number) && random.pickBelow(2) === 0 ? `i:${number}` : encodeReal(number);
};

const pickTimeWord = (random, encoding) =>
{
  const pickWords = [
    ...Array.from({ length: 5 }, () => () => encodeText(pickTimeText(random), encoding)),
    () => encodeText(damageText(random, pickTimeText(random)), encoding),
    () => encodeText(random.pickFrom(timeTexts), encoding),
    () => pickNumberWord(random),
    () => pickNumberWord(random),
    () => random.pickFrom(boundWords),
  ];

  return random.pickFrom(pickWords)();
};

const pickModifier = (random) =>
{
  const pickAmount = () => random.pickBelow(random.pickFrom([10, 100, 5000])) / random.pickFrom([1, 1, 1, 7, 1000]);
  const pickSign = () => random.pickFrom(['', '+', '-']);
  const pickShiftDate = () =>
  {
    const years = pad(random.pickBelow(random.pickFrom([3, 300, 5000])), random.pickFrom([4, 5]));

    return `${random.pickFrom(['+', '-'])}${years}-${pad(random.pickBelow(12))}-${pad(random.pickBelow(31))}`;
  };
  const pickModifiers = [
    () => random.pickFrom(validModifiers),
    () => random.pickFrom(validModifiers),
    () => `${pickSign()}${pickAmount()} ${random.pickFrom(units)}${random.pickFrom(['', 's'])}`,
    () => `${pickSign()}${pickAmount()} ${random.pickFrom(units)}${random.pickFrom(['', 's'])}`,
    () => `${pickSign()}${pickTimeOfDay(random)}`,
    () => pickShiftDate(),
    () => `${pickShiftDate()} ${pickTimeOfDay(random)}`,
  ];

  return random.pickBelow(30) === 0 ? random.pickFrom(modifiers) : random.pickFrom(pickModifiers)();
};

const pickModifiers = (random, isNumber) =>
{
  const first = isNumber ? random.pickFrom([[], ['auto'], ['auto'], ['unixepoch'], ['julianday']]) : [];

  return [...first, ...Array.from({ length: random.pickBelow(6 - first.length) }, () => pickModifier(random))];
};

const buildTimeCall = (random, encoding, params) =>
{
  const { timeWord, rowModifiers } = params;
  const words = [timeWord, ...rowModifiers.map((modifier) => encodeText(modifier, encoding))];
  const name = random.pickFrom([...functionNames, 'datetime', 'strftime']);

  return name === 'strftime'
    ? buildCall({ name: name, words: [encodeText(allConversions, encoding), ...words] })
    : buildCall({ name: name, words: words });
};

const buildTimeQuestions = (random, encoding) =>
{
  const fixedWords = [
    ...boundWords,
    ...timeTexts.map((text) => encodeText(text, encoding)),
    ...timeTexts.map((text) => encodeText(text, encoding).replace('t:', 'b:')),
    ...buildEdgeValues(encoding),
  ];
  const fixed = fixedWords.flatMap((word) =>
  {
    const plain = functionNames.map((name) => buildCall({ name: name, words: [word] }));
    const settled = ['auto', 'julianday', 'unixepoch', 'subsec'].flatMap((modifier) =>
    {
      const words = [word, encodeText(modifier, encoding)];

      return ['datetime', 'unixepoch'].map((name) => buildCall({ name: name, words: words }));
    });

    return [...plain, ...settled];
  });
  const picked = Array.from({ length: RANDOM_TIMES }, () =>
  {
    const isOperand = random.pickBelow(20) === 0;
    const timeWord = isOperand ? pickOperand(random, encoding) : pickTimeWord(random, encoding);

    return buildTimeCall(random, encoding, { timeWord: timeWord, rowModifiers: random.pickFrom([[], ['subsec']]) });
  });

  return [...fixed, ...picked];
};

const modifiedTimes = [
  ...['2024-01-31 12:34:56.789', '2023-02-31', '24:00', '12:00+01:00', '-4713-11-24 12:00', '9999-12-31 23:59:59.999'],
  ...['-5000-01-01', '-5000-01-01T00:00+01:00', '-4713-01-01', '9999-12-31 24:00', `12:34:56.${'9'.repeat(320)}`],
  ...[`2023-02-31 12:34:56.${'9'.repeat(320)}`],
];

// Each modifier alone, behind times that lie in the middle, at the ends, and beyond them.
const buildModifierQuestions = (random, encoding) =>
{
  const timeWords = [
    ...modifiedTimes.map((text) => encodeText(text, encoding)),
    ...['i:2451545', 'i:1700000000', 'i:-5', encodeReal(1e300)],
  ];
  const single = modifiers.flatMap((modifier) =>
  {
    const modifierWord = encodeText(modifier, encoding);

    return timeWords.map((timeWord) =>
    {
      return buildCall({ name: 'datetime', words: [timeWord, modifierWord, encodeText('subsec', encoding)] });
    });
  });
  const foreign = buildEdgeValues(encoding).map((word) =>
  {
    return buildCall({ name: 'datetime', words: [encodeText('2024-01-31', encoding), word] });
  });
  const roundTrips = largeAmounts.flatMap((amount) => [['+', '-'], ['-', '+']].map((signs) =>
  {
    const words = ['2024-01-31', ...signs.map((sign) => `${sign}${amount}`)].map((text) => encodeText(text, encoding));

    return buildCall({ name: 'datetime', words: words });
  }));

  return [...single, ...foreign, ...roundTrips];
};

const buildRowQuestions = (random, encoding) =>
{
  return Array.from({ length: RANDOM_ROWS }, () =>
  {
    const timeWord = pickTimeWord(random, encoding);
    const isNumber = /^[ir]:/u.test(timeWord);

    return buildTimeCall(random, encoding, { timeWord: timeWord, rowModifiers: pickModifiers(random, isNumber) });
  });
};

// So many shifts that the sum of the milliseconds passes the end of 64 bits, once and more often.
const buildLongRowQuestions = (random, encoding) =>
{
  const shifts = ['464269992787967 seconds', '-464269992787967 seconds', '7737900007423 minutes'];
  const counts = [1, 18, 19, 20, 21, 39, 40, 41, 100, 900];

  return shifts.flatMap((shift) => counts.flatMap((count) =>
  {
    const words = Array.from({ length: count }, () => encodeText(shift, encoding));
    // What is missing to the next multiple of 2^64 milliseconds, so that the sum comes back to a valid day.
    const step = BigInt(shift.split(' ')[0]) * (shift.endsWith('minutes') ? 60_000n : 1000n);
    const rest = BigInt.asIntN(64, -(step * BigInt(count)));
    const back = [];
    const most = 464_269_000_000_000_000n;

    for (let left = rest; left !== 0n;)
    {
      const part = left > most ? most : left < -most ? -most : left;
      back.push(encodeText(`${part / 1000n} seconds`, encoding));
      left = part / 1000n === 0n ? 0n : left - (part / 1000n) * 1000n;
    }

    const time = encodeText('2024-01-31', encoding);

    return [
      buildCall({ name: 'datetime', words: [time, ...words] }),
      buildCall({ name: 'datetime', words: [time, ...words, ...back] }),
      buildCall({ name: 'datetime', words: [time, ...words, encodeText('start of day', encoding)] }),
      buildCall({ name: 'datetime', words: [time, ...words, encodeText('weekday 1', encoding)] }),
    ];
  }));
};

const buildFormatQuestions = (random, encoding) =>
{
  const buildFormatCall = (format, text) =>
  {
    return buildCall({ name: 'strftime', words: [format, text].map((content) => encodeText(content, encoding)) });
  };
  const letters = [...asciiCharacters, 'é', '\0', '\0d'].flatMap((letter) =>
  {
    return ['2024-02-29 12:34:56.789', '-0044-03-05 00:05:06'].map((time) => buildFormatCall(`a%${letter}b`, time));
  });
  const edges = ['', '%', '%%', '%%%', 'a%', '%Y%', 'text', 'é%Yé', '%Y\0%q', '%5d', '%-d', '%Ey', '% d', '%%d'];
  const years = [...Array.from({ length: 60 }, (_, i) => 1990 + i), -4713, -4712, -1, 0, 1, 4, 100, 400, 1900, 9999];
  const newYears = years.flatMap((year) =>
  {
    const text = `${year < 0 ? '-' : ''}${pad(Math.abs(year), 4)}`;
    const days = ['12-26', '12-27', '12-28', '12-29', '12-30', '12-31'];
    const firstDays = ['01-01', '01-02', '01-03', '01-04', '01-05', '01-06', '01-07', '01-08'];

    return [...firstDays, ...days].map((day) => buildFormatCall('%G %g %V %U %W %u %w %j', `${text}-${day}`));
  });
  const hours = Array.from({ length: 24 }, (_, hour) => buildFormatCall('%H %I %k %l %p %P', `${pad(hour)}:00`));
  const picked = Array.from({ length: RANDOM_FORMATS }, () =>
  {
    const pieces = Array.from({ length: 1 + random.pickBelow(8) }, () =>
    {
      return random.pickFrom([`%${random.pickFrom(conversions)}`, `%${random.pickFrom(conversions)}`, '-', 'é', ' ']);
    });
    const ending = random.pickBelow(20) === 0 ? random.pickFrom(['%', '%q', '%E']) : '';
    const words = [encodeText(pieces.join('') + ending, encoding), pickTimeWord(random, encoding)];
    const subsec = random.pickFrom([[], [encodeText('subsec', encoding)]]);

    return buildCall({ name: 'strftime', words: [...words, ...subsec] });
  });
  const foreign = buildEdgeValues(encoding).map((word) => buildCall({ name: 'strftime', words: [word, 'i:0'] }));

  return [
    ...[...letters, ...newYears, ...hours, ...foreign, ...picked],
    ...edges.map((format) => buildFormatCall(format, '2024-02-29')),
    buildFormatCall('%q', 'no time'),
    buildCall({ name: 'strftime', words: [] }),
    buildCall({ name: 'strftime', words: ['null'] }),
    buildCall({ name: 'strftime', words: ['null', 'i:1'] }),
  ];
};

const buildDifferenceQuestions = (random, encoding) =>
{
  const dates = [
    ...['2023-01-31', '2023-02-28', '2024-02-29', '2024-03-01', '2023-03-31', '2023-12-31', '2024-01-01', '9999-12-31'],
    ...['0000-01-01', '-4713-11-24 12:00', '2024-02-29 23:59:59.999', '2024-01-31 00:00:00.001', '2023-02-31', '24:00'],
  ];
  const pairs = dates.flatMap((first) => dates.map((second) => [first, second]));
  const pickNear = () =>
  {
    const day = random.pickFrom([1, 27, 28, 29, 30, 31, 1 + random.pickBelow(31)]);
    const date = `${2019 + random.pickBelow(6)}-${pad(1 + random.pickBelow(12))}-${pad(day)}`;

    return random.pickFrom([date, `${date} ${pickTimeOfDay(random)}`]);
  };
  const picked = Array.from({ length: RANDOM_PAIRS }, () =>
  {
    const pickWord = random.pickFrom([() => encodeText(pickNear(), encoding), () => pickTimeWord(random, encoding)]);

    return buildCall({ name: 'timediff', words: [pickWord(), pickWord()] });
  });
  const foreign = buildEdgeValues(encoding).flatMap((word) => [
    buildCall({ name: 'timediff', words: [word, encodeText('2024-02-29', encoding)] }),
    buildCall({ name: 'timediff', words: [encodeText('2024-02-29', encoding), word] }),
  ]);

  return [
    ...pairs.map((pair) => buildCall({ name: 'timediff', words: pair.map((text) => encodeText(text, encoding)) })),
    ...picked,
    ...foreign,
  ];
};

const zoneRows = [
  ...[['localtime'], ['utc'], ['localtime', 'utc'], ['utc', 'localtime'], ['localtime', 'localtime'], ['utc', 'utc']],
  ...[['subsec', 'localtime'], ['subsec', 'utc'], ['localtime', 'start of day', 'utc'], ['utc', '+1 day', 'utc']],
  ...[['localtime', '+1 month', 'localtime'], ['floor', 'localtime', 'floor'], ['+1 month', 'localtime', 'floor']],
];

// The last Sundays of March and October in 2025, 2024, 2000, and 1996, and the same days in years SQLite maps.
const changeDays = [
  ...['2025-03-30', '2025-10-26', '2024-03-31', '2024-10-27', '2000-03-26', '2000-10-29', '1970-01-01', '1996-03-31'],
  ...['1960-03-26', '1960-10-29', '1961-03-25', '1962-10-27', '1900-02-28', '1900-03-01', '2040-03-26', '2041-03-25'],
  ...['2100-02-28', '2038-01-17', '2038-01-18', '2038-01-19', '-0001-03-25', '-0003-10-28', '9999-12-31'],
  ...['-4713-11-24', '1969-12-31'],
];

const buildZoneQuestions = (random, encoding) =>
{
  const hours = ['00:00', '00:59:59.999', '01:00', '01:30', '02:00', '02:30', '02:59:59.5', '03:00', '03:30', '23:30'];
  const fixed = changeDays.flatMap((day) => hours.map((hour) => encodeText(`${day} ${hour}`, encoding)));
  const numbers = ['i:-5', 'i:0', 'i:2440587', encodeReal(2440587.5), encodeReal(2440587.49999), encodeReal(1e300)];
  const others = ['-5000-01-01', '-5000-01-01T00:00+01:00', '12:00', '12:00+01:00', '24:00', '12:00Z', '12:00-00:00'];
  const words = [...fixed, ...numbers, ...others.map((text) => encodeText(text, encoding))];
  const rows = words.flatMap((word) => zoneRows.map((row) =>
  {
    return buildCall({ name: 'datetime', words: [word, ...row.map((modifier) => encodeText(modifier, encoding))] });
  }));
  const picked = Array.from({ length: ZONE_CALLS }, () =>
  {
    const row = random.pickBelow(3) === 0 ? pickModifiers(random, false) : [];
    const place = random.pickBelow(row.length + 1);
    const rowModifiers = [...row.slice(0, place), ...random.pickFrom(zoneRows), ...row.slice(place)];
    const isNearChange = random.pickBelow(2) === 0;
    const near = `${random.pickFrom(changeDays)} ${pickTimeOfDay(random)}${pickOffset(random)}`;
    const timeWord = isNearChange ? encodeText(near, encoding) : pickTimeWord(random, encoding);

    return buildTimeCall(random, encoding, { timeWord: timeWord, rowModifiers: rowModifiers });
  });

  return [...rows, ...picked];
};

const findDifferencesOf = async (bench, params) =>
{
  const { encoding, seed, buildQuestions, timeZone } = params;
  bench.steps.push(`seed ${seed}`);
  const programs = await openFunctions(bench, { encoding: encoding, timeZone: timeZone });

  return findAnswerDifferences(programs, buildQuestions(createRandom(seed), encoding));
};

// A statement has to fit into the limit too, so none is below 70.
const limits = [70, 71, 72, 73, 80, 127, 128, 129, 200, 1199, 1200, 1201, 2500];

const isSameLength = (expected, actual) =>
{
  const word = actual.match(/^ok t:([0-9a-f]*)$/u);

  return expected === (word === null ? actual : `ok ${word[1].length / 2}`);
};

// Formats whose text ends near the limit. sqlite3 answers with the length alone, since the hexadecimal digits of the
// text would be over the limit, and takes the format from a table, which it fills before it gets the limit.
const findLimitedDifferences = async (bench, encoding, seed) =>
{
  bench.steps.push(`seed ${seed}`);
  const random = createRandom(seed);
  const programs = await openFunctions(bench, { encoding: encoding });
  const { sqlite, functions } = programs;
  const unitLength = encoding === 'UTF-8' ? 1 : 2;
  const differences = [];

  for (const limit of limits)
  {
    const mostCharacters = Math.floor(limit / unitLength);
    const calls = Array.from({ length: Math.floor(LIMITED_CALLS / limits.length) }, () =>
    {
      const pieces = Array.from({ length: 1 + random.pickBelow(8) }, () => `%${random.pickFrom(conversions)}`);
      const directives = pieces.join(random.pickFrom(['', '', '-']));
      const filled = Math.max(0, mostCharacters - random.pickBelow(random.pickFrom([12, 60])) - directives.length);
      const literal = 'x'.repeat(filled);
      const format = random.pickFrom([literal + directives, directives + literal, `${directives}%Y${literal}%q`]);

      return { format: encodeText(format, encoding), time: `i:${random.pickBelow(5373485)}` };
    }).filter(({ format }) => (format.length - 'f:'.length) / 2 <= limit);
    const rows = calls.map(({ format, time }, i) => `(${i + 1}, ${toSqlLiteral(format)}, ${toSqlLiteral(time)})`);
    await expectAnswer(sqlite, `.limit length ${DEFAULT_LENGTH_LIMIT}`, '');
    await expectAnswer(sqlite, 'CREATE TEMP TABLE IF NOT EXISTS t(id INTEGER PRIMARY KEY, f, a);', '');
    await expectAnswer(sqlite, 'DELETE FROM t;', '');
    await expectAnswer(sqlite, `INSERT INTO t VALUES ${rows.join(', ')};`, '');
    await expectAnswer(sqlite, `.limit length ${limit}`, '');
    await expectAnswer(functions, `open ${encoding} utc ${limit}`, 'ok');
    const questions = calls.map(({ format, time }, i) => ({
      ...buildCall({ name: 'strftime', words: [format, time] }),
      sql: `SELECT ifnull(octet_length(strftime(f,a)),'null')FROM t WHERE id=${i + 1};`,
    }));
    const found = await findAnswerDifferences(programs, questions, isSameLength);
    differences.push(...found.map((difference) => `under the limit ${limit}: ${difference}`));
  }

  return differences;
};

const groups = [
  { name: 'time values', buildQuestions: buildTimeQuestions },
  { name: 'each modifier', buildQuestions: buildModifierQuestions },
  { name: 'random rows of modifiers', buildQuestions: buildRowQuestions },
  { name: 'shifts past the end of 64 bits', buildQuestions: buildLongRowQuestions },
  { name: 'strftime', buildQuestions: buildFormatQuestions },
  { name: 'timediff', buildQuestions: buildDifferenceQuestions },
  { name: 'the time zone', buildQuestions: buildZoneQuestions, timeZone: 'central_europe' },
];

export const dateCases = encodings.flatMap((encoding, i) => [
  ...groups.map(({ name, buildQuestions, timeZone }, j) => ({
    name: `dates: ${name} in ${encoding}`,
    run: async (bench) =>
    {
      const params = { encoding: encoding, seed: 81500 + 10 * i + j, buildQuestions: buildQuestions };
      expectNoDifferences(await findDifferencesOf(bench, { ...params, timeZone: timeZone }));
    },
  })),
  {
    name: `dates: lengths around a small limit in ${encoding}`,
    run: async (bench) => expectNoDifferences(await findLimitedDifferences(bench, encoding, 81590 + i)),
  },
]);
