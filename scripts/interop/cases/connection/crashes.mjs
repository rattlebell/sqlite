import { checkCrash, victims } from '../../connection/crashes.mjs';
import { formatLayout, plainLayout } from '../../layouts.mjs';

// The package or sqlite3 is killed within a transaction, over the rollback journal and in WAL mode, and both read the
// same rows behind that. In WAL mode another sqlite3 can have the database open all along.

const layouts = [
  { ...plainLayout, pageSize: 512, encoding: 'UTF-16le', autoVacuum: 'full' },
  plainLayout,
  { ...plainLayout, pageSize: 65536, encoding: 'UTF-16be', autoVacuum: 'incremental' },
];

const modes = [
  { name: 'over the rollback journal', isWalMode: false, isWatched: false },
  { name: 'in WAL mode', isWalMode: true, isWatched: false },
  { name: 'in WAL mode beside a sqlite3 that reads on', isWalMode: true, isWatched: true },
];

export const connectionCrashCases = victims.flatMap((victim) =>
  modes.flatMap(({ name, ...mode }) =>
    layouts.map((layout) => ({
      name: `connection: ${victim.name} is killed ${name}, ${formatLayout(layout)}`,
      run: (bench) => checkCrash(bench, { victim: victim, layout: layout, ...mode }),
    }))));
