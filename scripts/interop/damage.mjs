const HEADER_LENGTH = 100;

// The fields of the database header that the check of the storage reads: the page size, the reserved bytes, the
// fractions, the change counter, the page count, the freelist, the largest root, and the incremental vacuum.
const checkedHeaderRanges = [
  [16, 18],
  [20, 40],
  [52, 56],
  [64, 68],
];

const headerOffsets = checkedHeaderRanges.flatMap(([start, end]) =>
  Array.from({ length: end - start }, (_, i) => start + i),
);

const INTERIOR_INDEX = 2;
const INTERIOR_TABLE = 5;
const LEAF_INDEX = 10;
const LEAF_TABLE = 13;

const hostileBytes = [0, 1, INTERIOR_INDEX, 3, 4, INTERIOR_TABLE, LEAF_INDEX, LEAF_TABLE, 0x7f, 0x80, 0x81, 0xff];

// A place on the page, which leaves the cells of the schema alone, since other SQL is no damage of the storage.
const pickOffset = (random, database, page) =>
{
  if (page === 1)
  {
    return random.pickBelow(2) === 0 ? random.pickFrom(headerOffsets) : HEADER_LENGTH + random.pickBelow(8);
  }

  if (database.schemaPages.includes(page))
  {
    return random.pickBelow(8);
  }

  return random.pickBelow(random.pickFrom([12, 60, database.pageSize]));
};

const changeByte = (random, database) =>
{
  const page = 1 + random.pickBelow(database.file.length / database.pageSize);
  const offset = (page - 1) * database.pageSize + pickOffset(random, database, page);
  const file = Buffer.from(database.file);
  file[offset] =
    random.pickBelow(3) === 0 ? file[offset] + random.pickFrom([-2, -1, 1, 2]) : random.pickFrom(hostileBytes);

  return { step: `the byte ${offset} becomes ${file[offset]}`, file: file };
};

const exchangePages = (random, database) =>
{
  const { file, pageSize } = database;
  const pageCount = file.length / pageSize;
  const left = (1 + random.pickBelow(pageCount - 1)) * pageSize;
  const right = (1 + random.pickBelow(pageCount - 1)) * pageSize;
  const exchanged = Buffer.from(file);
  file.copy(exchanged, left, right, right + pageSize);
  file.copy(exchanged, right, left, left + pageSize);

  return { step: `the pages at the bytes ${left} and ${right} are exchanged`, file: exchanged };
};

// With another change counter than the one the page count was written at, the size of the file counts instead, so the
// check begins although pages are missing.
const cutFile = (random, database) =>
{
  const length = HEADER_LENGTH + random.pickBelow(database.file.length - HEADER_LENGTH);
  const file = Buffer.from(database.file.subarray(0, length));
  const isPageCountOld = random.pickBelow(4) > 0;

  if (isPageCountOld)
  {
    file[27] ^= 1;
  }

  return { step: `the file is cut to ${length} bytes${isPageCountOld ? ', its page count is old' : ''}`, file: file };
};

// A damaged copy of the file of database, which is { file, pageSize, schemaPages }, and the step that says what is
// another.
export const damageDatabase = (random, database) =>
{
  const damage = random.pickFrom([changeByte, changeByte, changeByte, changeByte, exchangePages, cutFile]);

  return damage(random, database);
};

// The first eight bytes hold seven bits each, and the ninth, which has no mark for more, all eight.
const readVarint = (bytes, offset) =>
{
  let value = 0n;

  for (const [i, byte] of bytes.subarray(offset, offset + 9).entries())
  {
    if (i === 8)
    {
      return (value << 8n) | BigInt(byte);
    }

    value = (value << 7n) | BigInt(byte & 0x7f);

    if (byte < 0x80)
    {
      return value;
    }
  }

  return value;
};

// Whether page is in one of the two forms that sqlite_btree reads in another way than SQLite, as "Assumptions and
// limits" of its README says: a payload length above 32 bits, and cells that begin inside the list of their offsets.
export const isPageReadDifferently = (file, page) =>
{
  const statedPageSize = file.readUInt16BE(16);
  const pageSize = statedPageSize === 1 ? 65536 : statedPageSize;
  // What a page lacks behind the end of the file reads as zeros.
  const bytes = Buffer.alloc(pageSize);
  bytes.set(file.subarray((page - 1) * pageSize, page * pageSize));

  const headerStart = page === 1 ? HEADER_LENGTH : 0;
  const kind = bytes[headerStart];
  const isInterior = kind === INTERIOR_INDEX || kind === INTERIOR_TABLE;
  const cellCount = bytes.readUInt16BE(headerStart + 3);
  const contentStart = bytes.readUInt16BE(headerStart + 5) || 65536;
  const pointersStart = headerStart + (isInterior ? 12 : 8);

  if (contentStart < pointersStart + 2 * cellCount)
  {
    return true;
  }

  // The payload length stands behind the number of the child, and a cell inside a table has none.
  return Array.from({ length: kind === INTERIOR_TABLE ? 0 : cellCount }, (_, i) => pointersStart + 2 * i)
    .filter((pointer) => pointer + 2 <= pageSize)
    .map((pointer) => bytes.readUInt16BE(pointer) + (isInterior ? 4 : 0))
    .some((cell) => readVarint(bytes, cell) >= 2n ** 32n);
};

// Whether the first line in which the lists differ is about such a page. Every line behind it can differ in its wake.
export const isDifferenceStated = (file, sqliteLines, treesLines) =>
{
  const lineCount = Math.max(sqliteLines.length, treesLines.length);
  const first = Array.from({ length: lineCount }, (_, i) => [sqliteLines[i], treesLines[i]]).find(
    ([sqliteLine, treesLine]) => sqliteLine !== treesLine,
  );

  return (first ?? [])
    .map((line) => /^Tree \d+ page (\d+)/u.exec(line ?? '')?.[1])
    .some((page) => page !== undefined && isPageReadDifferently(file, Number(page)));
};
