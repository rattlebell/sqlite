import { takeTurnsOverLogs, takeTurnsWhileOpen } from '../../connection/turns.mjs';
import { buildLayouts, encodings, formatLayout, pageSizes } from '../../layouts.mjs';
import { seedShift } from '../../planner/random-sessions.mjs';
import { buildNumbers } from '../../planner/sql-parts.mjs';
import { createSeedCases } from '../../topics.mjs';

// The package and sqlite3 work in turns on one file, over a file of each page size, encoding, and auto-vacuum mode.

const TURN_COUNT = 3;
const STATEMENT_COUNT = 8;

// More than one page of each size, so that the turns free pages and take them again.
const setup = [
  'CREATE TABLE a(a INTEGER PRIMARY KEY, b, "c d" TEXT)',
  `${buildNumbers(300)} INSERT INTO a SELECT i, i * 7919 % 301, 'text ' || i || hex(zeroblob(150)) FROM n`,
  'CREATE INDEX i1 ON a(b, "c d")',
];

const layouts = buildLayouts({ pageSizes: pageSizes, encodings: encodings });

const takeTurnsOverSharedLog = (bench, settings) =>
  takeTurnsWhileOpen(bench, { ...settings, layout: { ...settings.layout, isWalMode: true } });

// Every size of a page, encoding, and auto-vacuum mode at least once, since 7 divides the number of none of them.
const fewLayouts = layouts.filter((_, i) => i % 7 === 0);

const modes = [
  { name: 'turns over one open file', firstSeed: 2000, layouts: layouts, takeTurns: takeTurnsWhileOpen },
  { name: 'turns over the log of the other side', firstSeed: 2100, layouts: layouts, takeTurns: takeTurnsOverLogs },
  { name: 'turns over one shared log', firstSeed: 2200, layouts: fewLayouts, takeTurns: takeTurnsOverSharedLog },
];

export const connectionTurnCases = modes.flatMap(({ name, firstSeed, layouts: modeLayouts, takeTurns }) =>
  modeLayouts.flatMap((layout, i) =>
    createSeedCases(`connection: ${name}, ${formatLayout(layout)}`, [firstSeed + seedShift + i], (bench, { random }) =>
      takeTurns(bench, {
        layout: { ...layout, setup: setup },
        random: random,
        turnCount: TURN_COUNT,
        statementCount: STATEMENT_COUNT,
        enforcesKeys: i % 2 === 0,
      }))));
