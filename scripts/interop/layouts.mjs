import { expectAnswer } from './bench.mjs';

// A layout is what a database is made with: { pageSize, reserved, encoding, autoVacuum }.

export const pageSizes = [512, 1024, 2048, 4096, 8192, 16384, 32768, 65536];

export const encodings = ['UTF-8', 'UTF-16le', 'UTF-16be'];

// Each at the index PRAGMA auto_vacuum has for it.
export const autoVacuumModes = ['none', 'full', 'incremental'];

export const plainLayout = { pageSize: 4096, reserved: 0, encoding: 'UTF-8', autoVacuum: 'none' };

// Each topic once in each auto-vacuum mode, which stands in its name and in its field autoVacuum.
export const withAutoVacuumModes = (topics) =>
{
  return autoVacuumModes.flatMap((autoVacuum) =>
    topics.map((topic) => ({ ...topic, name: `${topic.name}, auto_vacuum ${autoVacuum}`, autoVacuum: autoVacuum })));
};

// The most a page of 512 bytes can spare.
export const MOST_RESERVED = 32;

// A layout for each page size of lists with each of its numbers of reserved bytes, each of its encodings, and each
// auto-vacuum mode. The later of these changes first. Without its list, no bytes are reserved, and the texts are UTF-8.
export const buildLayouts = (lists) =>
{
  return lists.pageSizes.flatMap((pageSize) =>
    (lists.reservedByteCounts ?? [0]).flatMap((reserved) =>
      (lists.encodings ?? ['UTF-8']).flatMap((encoding) =>
        autoVacuumModes.map((autoVacuum) => ({
          pageSize: pageSize,
          reserved: reserved,
          encoding: encoding,
          autoVacuum: autoVacuum,
        })),
      ),
    ),
  );
};

// layout as the name of a case has it.
export const formatLayout = (layout) =>
{
  const { pageSize, reserved, encoding, autoVacuum } = layout;

  return `${pageSize} bytes, ${reserved} reserved, ${encoding}, auto-vacuum ${autoVacuum}`;
};

// Has sqlite3 make its empty database with layout.
export const applyLayout = async (sqlite, layout) =>
{
  await expectAnswer(sqlite, `.filectrl reserve_bytes ${layout.reserved}`, `${layout.reserved}`);
  const pragmas = [
    `PRAGMA page_size = ${layout.pageSize};`,
    `PRAGMA encoding = '${layout.encoding}';`,
    `PRAGMA auto_vacuum = ${layout.autoVacuum};`,
  ];
  await expectAnswer(sqlite, pragmas.join(' '), '');
};
