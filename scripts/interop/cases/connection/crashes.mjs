import { checkCrash, victims } from '../../connection/crashes.mjs';
import { formatLayout, plainLayout } from '../../layouts.mjs';

// The package or sqlite3 is killed within a transaction, over the rollback journal and in WAL mode, and both read the
// same rows behind that.

const layouts = [
  { ...plainLayout, pageSize: 512, encoding: 'UTF-16le', autoVacuum: 'full' },
  plainLayout,
  { ...plainLayout, pageSize: 65536, encoding: 'UTF-16be', autoVacuum: 'incremental' },
];

const modes = [
  { name: 'over the rollback journal', isWalMode: false },
  { name: 'in WAL mode', isWalMode: true },
];

export const connectionCrashCases = victims.flatMap((victim) =>
  modes.flatMap(({ name, isWalMode }) =>
    layouts.map((layout) => ({
      name: `connection: ${victim.name} is killed ${name}, ${formatLayout(layout)}`,
      run: (bench) => checkCrash(bench, { victim: victim, isWalMode: isWalMode, layout: layout }),
    }))));
