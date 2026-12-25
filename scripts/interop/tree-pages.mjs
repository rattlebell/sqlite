// The pages of a database file that hold a part of a tree, read from the bytes of the file alone.

export const HEADER_LENGTH = 100;

export const INTERIOR_INDEX = 2;
export const INTERIOR_TABLE = 5;
export const LEAF_INDEX = 10;
export const LEAF_TABLE = 13;

const SMALLEST_CELL = 4;
export const PAGE_NUMBER_LENGTH = 4;

export const readPageSize = (file) =>
{
  const stated = file.readUInt16BE(16);

  return stated === 1 ? 65536 : stated;
};

// { value, end }, where end is the offset behind it. The first eight bytes hold seven bits each, and the ninth, which
// has no mark for more, all eight.
export const readVarint = (bytes, offset) =>
{
  let value = 0n;
  let end = offset;

  for (const [i, byte] of bytes.subarray(offset, offset + 9).entries())
  {
    end = offset + i + 1;

    if (i === 8)
    {
      return { value: (value << 8n) | BigInt(byte), end: end };
    }

    value = (value << 7n) | BigInt(byte & 0x7f);

    if (byte < 0x80)
    {
      break;
    }
  }

  return { value: value, end: end };
};

// The header of a page: { bytes, start, kind, isInterior, cellCount, contentStart, pointersStart }, where start is
// where the header stands in bytes. What the page lacks behind the end of the file reads as zeros.
export const readTreePage = (file, page) =>
{
  const pageSize = readPageSize(file);
  const bytes = Buffer.alloc(pageSize);
  bytes.set(file.subarray((page - 1) * pageSize, page * pageSize));

  const start = page === 1 ? HEADER_LENGTH : 0;
  const kind = bytes[start];
  const isInterior = kind === INTERIOR_INDEX || kind === INTERIOR_TABLE;

  return {
    bytes: bytes,
    start: start,
    kind: kind,
    isInterior: isInterior,
    cellCount: bytes.readUInt16BE(start + 3),
    contentStart: bytes.readUInt16BE(start + 5) || 65536,
    pointersStart: start + (isInterior ? 12 : 8),
  };
};

// The least that a payload with overflow pages leaves in its cell, as sqlite3BtreeOpen of btree.c has it.
export const computeLeastLocalLength = (usableSize) => Math.floor(((usableSize - 12) * 32) / 255) - 23;

// How many bytes of a payload stand in its cell, as btreePayloadToLocal of btree.c has it. The others stand on overflow
// pages.
const computeLocalLength = (payloadLength, kind, usableSize) =>
{
  const most = kind === LEAF_TABLE ? usableSize - 35 : Math.floor(((usableSize - 12) * 64) / 255) - 23;

  if (payloadLength <= most)
  {
    return payloadLength;
  }

  const least = computeLeastLocalLength(usableSize);
  const length = least + ((payloadLength - least) % (usableSize - PAGE_NUMBER_LENGTH));

  return length <= most ? length : least;
};

const findCellEnd = ({ bytes, kind, isInterior }, offset, usableSize) =>
{
  const first = readVarint(bytes, offset + (isInterior ? PAGE_NUMBER_LENGTH : 0));

  if (kind === INTERIOR_TABLE)
  {
    return first.end;
  }

  const payloadLength = Number(first.value);
  const payloadStart = kind === LEAF_TABLE ? readVarint(bytes, first.end).end : first.end;
  const localLength = computeLocalLength(payloadLength, kind, usableSize);

  return payloadStart + localLength + (localLength < payloadLength ? PAGE_NUMBER_LENGTH : 0);
};

// What a page of a tree says, wherever on the page its cells stand: one text for each cell in the order of the cells,
// behind one with its kind, its last child, and its free bytes.
export const describeTreePage = (file, page) =>
{
  const treePage = readTreePage(file, page);
  const { bytes, start, kind, isInterior, cellCount, pointersStart } = treePage;
  const usableSize = bytes.length - file[20];
  const cells = Array.from({ length: cellCount }, (_, i) => bytes.readUInt16BE(pointersStart + 2 * i)).map((offset) =>
    bytes.subarray(offset, Math.max(findCellEnd(treePage, offset, usableSize), offset + SMALLEST_CELL)));
  const usedLength = pointersStart + 2 * cellCount + cells.reduce((sum, { length }) => sum + length, 0);
  const lastChild = isInterior ? bytes.readUInt32BE(start + 8) : 0;

  return [
    `kind ${kind}, last child ${lastChild}, ${usableSize - usedLength} free bytes`,
    ...cells.map((cell) => cell.toString('hex')),
  ];
};
