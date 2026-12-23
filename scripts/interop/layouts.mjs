import { expectAnswer } from './bench.mjs';

// A layout is what a database is made with: { pageSize, reserved, encoding, autoVacuum }.

export const pageSizes = [512, 1024, 2048, 4096, 8192, 16384, 32768, 65536];

export const encodings = ['UTF-8', 'UTF-16le', 'UTF-16be'];

// Each at the index PRAGMA auto_vacuum has for it.
export const autoVacuumModes = ['none', 'full', 'incremental'];

// The most a page of 512 bytes can spare.
export const MOST_RESERVED = 32;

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
