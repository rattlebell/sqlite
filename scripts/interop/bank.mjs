import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

import { DATABASE_NAME, expectAnswer, isSqliteBusy } from './bench.mjs';
import { checkpointModes, expectLogFiles } from './logs.mjs';
import { buildNumbers } from './planner/sql-parts.mjs';
import { createRandom, isPicked, maybe } from './random.mjs';

// Many programs at once over one database in WAL mode, some of them sqlite3 and some the pager. They move amounts
// between the rows of a table, whose sum never changes, read all of them in one transaction, copy the log back in every
// mode, and come and go. A snapshot that mixes two commits shows in the sum, and so does a commit that is lost or counts
// twice. Each program counts its commits in a row of its own, in the same transactions, so that a commit that it had
// reported before it was killed has to be there.
//
// Both kinds write the same lines, which tests/src/interop/transfers.rt writes for the pager:
//
//   first|<amounts>, again|<amounts>   what a transaction read, where again is the second time in the same one
//   count|<count>                      the committed count of the program
//   commit, checkpoint                 what comes next
//   refused|<text>                     a transaction that another program was in the way of
//   end                                the last line before the program leaves

const ROW_COUNT = 24;
export const START_AMOUNT = 1000;

// The layout of a bank, as tests/src/interop/transfers.rt states it for the pager and deaths.mjs reads it. Each row is a
// page of its own, and each amount is the label and then its digits.
export const PAGE_SIZE = 1024;
export const AMOUNT_LABEL = 'AMT:';
export const AMOUNT_DIGITS = 8;

export const amountDigitsSql = `substr(amount, ${AMOUNT_LABEL.length + 1})`;
const printfAmount = (numberSql) => `printf('${AMOUNT_LABEL}%0${AMOUNT_DIGITS}d', ${numberSql})`;

// A sync makes a commit or a checkpoint so long that a kill hits it, and the others many transactions fast.
const synchronousNames = ['off', 'off', 'normal', 'full'];

// How long a program waits for the lock of another one. It is less than the time each line has to come in.
const LOCK_TIMEOUT_MS = 5000;

const readAmounts = (label) => `SELECT '${label}', group_concat(${amountDigitsSql} + 0) FROM bank;`;

const readCount = (program) => `SELECT 'count', substr(commits, 8) + 0 FROM tally WHERE id = ${program};`;

// Each row fills a leaf page of its own. The VACUUM and a full auto-vacuum leave no page behind that still holds an old
// amount, which the pager would take for one more row.
export const createBank = async (bench, programCount) =>
{
  const sqlite = bench.startSqlite();
  const layout = `PRAGMA page_size = ${PAGE_SIZE}; PRAGMA auto_vacuum = full; PRAGMA journal_mode = wal;`;
  await expectAnswer(sqlite, layout, 'wal');
  const sql = [
    'CREATE TABLE bank(id INTEGER PRIMARY KEY, amount TEXT, pad BLOB);',
    `${buildNumbers(ROW_COUNT)} INSERT INTO bank`,
    `SELECT i, ${printfAmount(START_AMOUNT)}, zeroblob(900) FROM n;`,
    'CREATE TABLE tally(id INTEGER PRIMARY KEY, commits TEXT, pad BLOB);',
    `${buildNumbers(programCount)} INSERT INTO tally SELECT i, printf('OWN:%02d:%08d', i, 0), zeroblob(900) FROM n;`,
    'CREATE TABLE history(id INTEGER PRIMARY KEY, note BLOB);',
    'VACUUM;',
  ];
  await expectAnswer(sqlite, sql.join(' '), '');
  await sqlite.finish();
};

const buildMove = (random) =>
{
  const [source, target] = [random.pickBelow(ROW_COUNT) + 1, random.pickBelow(ROW_COUNT) + 1];
  const moved = random.pickBelow(100);
  const newAmountSql = `${amountDigitsSql} + iif(id = ${source}, -${moved}, ${moved})`;

  // One statement, so that a BEGIN that was refused leaves no half of it.
  return [
    `UPDATE bank SET amount = ${printfAmount(newAmountSql)}`,
    `WHERE id IN (${source}, ${target}) AND ${source} <> ${target}`,
    `AND (SELECT ${amountDigitsSql} + 0 FROM bank WHERE id = ${source}) >= ${moved};`,
  ].join(' ');
};

const historyChanges = [
  'INSERT INTO history(note) VALUES (zeroblob(3000));',
  'INSERT INTO history(note) VALUES (zeroblob(300));',
  'DELETE FROM history WHERE id % 2 = 0;',
  'DELETE FROM history;',
];

// Where BEGIN is refused, each of the statements behind it commits by itself.
const buildSqliteTransaction = (random, program) =>
{
  const kind = random.pickBelow(12);

  if (kind === 0)
  {
    return ["SELECT 'checkpoint';", `PRAGMA wal_checkpoint(${random.pickFrom(checkpointModes)});`];
  }

  if (kind <= 3)
  {
    return ['BEGIN;', readAmounts('first'), readAmounts('again'), 'COMMIT;'];
  }

  return [
    random.pickFrom(['BEGIN IMMEDIATE;', 'BEGIN IMMEDIATE;', 'BEGIN;']),
    maybe(random, 4, () => readAmounts('first')),
    ...Array.from({ length: random.pickBelow(3) + 1 }, () => buildMove(random)),
    maybe(random, 5, () => random.pickFrom(historyChanges)),
    `UPDATE tally SET commits = printf('OWN:%02d:%08d', id, substr(commits, 8) + 1) WHERE id = ${program};`,
    ...(isPicked(random, 8) ? ['ROLLBACK;'] : ["SELECT 'commit';", 'COMMIT;']),
    readCount(program),
    readAmounts('first'),
  ];
};

const buildSqliteInput = (random, { program, transactionCount }) =>
{
  const transactions = Array.from({ length: transactionCount }, () => buildSqliteTransaction(random, program));

  return [
    `.timeout ${LOCK_TIMEOUT_MS}`,
    `PRAGMA synchronous = ${random.pickFrom(synchronousNames)};`,
    `PRAGMA wal_autocheckpoint = ${random.pickFrom([0, 10, 1000])};`,
    `PRAGMA cache_size = ${random.pickFrom([1, 5, 500])};`,
    readCount(program),
    ...transactions.flat().filter((sql) => sql !== ''),
    "SELECT 'end';",
  ];
};

const buildPagerInput = (random, { program, transactionCount }) =>
{
  const seed = random.pickBelow(2 ** 31);

  return [
    `open ${DATABASE_NAME} delete ${random.pickFrom([1, 5, 500])}`,
    `change synchronous ${random.pickFrom(synchronousNames)}`,
    `change auto_checkpoint_frames ${random.pickFrom([0, 10, 1000])}`,
    `wait ${LOCK_TIMEOUT_MS}`,
    `transfers ${seed} ${transactionCount} ${String(program).padStart(2, '0')}`,
  ].map((command) => `pager ${command}`);
};

const kinds = [
  { name: 'the pager', start: (bench) => bench.startTestProgram('pager'), buildInput: buildPagerInput },
  { name: 'sqlite3', start: (bench) => bench.startSqlite(), buildInput: buildSqliteInput },
];

const knownLines = [
  /^(?:commit|checkpoint|end|ok)$/u,
  // The values of the pragmas, and the rows of the checkpoints.
  /^\d+(?:\|-?\d+\|-?\d+)?$/u,
  /^refused\|/u,
  /^Error near line \d+: cannot (?:commit|rollback) - no transaction is active$/u,
];

const sumAmounts = (amounts) => amounts.split(',').reduce((sum, amount) => sum + Number(amount), 0);

const findSnapshotFault = (line, [, label, amounts], lastAmounts) =>
{
  if (amounts.split(',').length !== ROW_COUNT || sumAmounts(amounts) !== ROW_COUNT * START_AMOUNT)
  {
    return [`${line}, which adds up to ${sumAmounts(amounts)} and not to ${ROW_COUNT * START_AMOUNT}`];
  }

  return label === 'again' && amounts !== lastAmounts ? [`${line}, where the same transaction read ${lastAmounts}`] : [];
};

const findCountFault = (line, count, { least, most }) =>
{
  return count >= least && count <= most ? [] : [`${line}, where the count is from ${least} to ${most}`];
};

// Reads what a program wrote from its begin to its end or its kill: { faults, counts }, where counts says how often it
// can have committed by then. The parameter counts is the same before it began. A program that was killed may have
// committed once more than it could say.
export const judgeLines = (lines, { counts, isKilled }) =>
{
  const faults = [];
  let { least, most } = counts;
  let lastAmounts = null;

  for (const line of lines)
  {
    const snapshot = /^(first|again)\|([\d,]+)$/u.exec(line);
    const count = /^count\|(\d+)$/u.exec(line);

    if (snapshot !== null)
    {
      faults.push(...findSnapshotFault(line, snapshot, lastAmounts));
      [, , lastAmounts] = snapshot;
    }
    else if (count !== null)
    {
      const value = Number(count[1]);
      faults.push(...findCountFault(line, value, { least: least, most: most }));
      // Each transaction says its count behind itself, and counts once at most.
      least = value;
      most = value + 1;
    }
    else if (!isSqliteBusy(line) && !knownLines.some((known) => known.test(line)))
    {
      faults.push(line);
    }
  }

  const isWhole = lines.includes('end');

  if (!isWhole && !isKilled)
  {
    faults.push(`no end behind ${JSON.stringify(lines.slice(-3))}`);
  }

  // A last count stands behind every transaction of a program that came to its end, and one before the first.
  return { faults: faults, counts: { least: least, most: isWhole ? least : most } };
};

// The place at which a program is killed: once it has written the line marker for the time that count says, or right
// after its start, and delayMs later. The lines come a moment before what they announce, so the kill hits that or
// something close behind.
const planKill = (random) =>
{
  return {
    marker: random.pickFrom(['start', 'commit', 'commit', 'checkpoint', 'end']),
    count: random.pickBelow(8) + 1,
    delayMs: random.pickFrom([0, 0, 0, 1, 3]),
  };
};

// Tells of each line whether it is the one at which plan has the program killed.
export const createKillTrigger = ({ marker, count }) =>
{
  let seenCount = 0;
  const neededCount = marker === 'end' ? 1 : count;

  return (line) =>
  {
    seenCount += line === marker ? 1 : 0;

    return line === marker && seenCount === neededCount;
  };
};

// Runs one program from its start to its end, and calls onKill where its plan has it killed, or never without a plan.
const runLife = async (started, input, { plan, onKill }) =>
{
  const lines = [];
  const isTriggered = plan === null ? () => false : createKillTrigger(plan);
  const kills = [];

  const killLater = async () =>
  {
    if (plan.delayMs > 0)
    {
      await wait(plan.delayMs);
    }

    await onKill();
  };

  if (plan?.marker === 'start')
  {
    kills.push(killLater());
  }

  for await (const line of started.runThrough(`${input.join('\n')}\n`))
  {
    lines.push(line);

    if (isTriggered(line))
    {
      kills.push(killLater());
    }
  }

  await Promise.all(kills);

  return lines;
};

const createPrograms = (random, programsPerKind) =>
{
  return Array.from({ length: programsPerKind * kinds.length }, (_, i) => ({
    kind: kinds[i % kinds.length],
    program: i + 1,
    // Numbers of its own, so that the seed decides what each does, whoever is faster.
    random: createRandom(random.pickBelow(2 ** 31)),
    counts: { least: 0, most: 0 },
  }));
};

const nameProgram = ({ kind, program }) => `${kind.name} as program ${program}`;

const settleLife = (state, lines, isKilled, life) =>
{
  const { faults, counts } = judgeLines(lines, { counts: state.counts, isKilled: isKilled });
  assert.deepEqual(faults.slice(0, 3), [], `${nameProgram(state)} in its life ${life}`);
  state.counts = counts;
};

// Waits for all of the runs, also behind the first one that fails, whose error it throws: a program that goes on would
// keep the folder of the bench in use.
const finishAll = async (runs) =>
{
  const failed = (await Promise.allSettled(runs)).find(({ status }) => status === 'rejected');

  if (failed !== undefined)
  {
    throw failed.reason;
  }
};

// Every program goes through its lives, whatever the others do, until one of them fails.
const runApart = async (bench, states, { lifeCount, transactionCount, killOutOf }) =>
{
  let hasFailed = false;

  const liveThrough = async (state) =>
  {
    for (let life = 1; life <= lifeCount && !hasFailed; life += 1)
    {
      const input = state.kind.buildInput(state.random, { program: state.program, transactionCount: transactionCount });
      const plan = killOutOf > 0 && isPicked(state.random, killOutOf) ? planKill(state.random) : null;
      const started = state.kind.start(bench);
      let isKilled = false;

      const kill = async () =>
      {
        isKilled = true;
        await started.kill();
      };

      settleLife(state, await runLife(started, input, { plan: plan, onKill: kill }), isKilled, life);
    }
  };

  await finishAll(states.map((state) => liveThrough(state).catch((error) =>
  {
    hasFailed = true;
    throw error;
  })));
};

// All programs start at once, and the plan of one of them has all of them killed, so that the next ones find a log that
// nobody has open and an index that somebody has to build anew.
const runTogether = async (bench, states, { lifeCount, transactionCount }) =>
{
  for (let life = 1; life <= lifeCount; life += 1)
  {
    const runs = states.map((state, i) => ({
      state: state,
      input: state.kind.buildInput(state.random, { program: state.program, transactionCount: transactionCount }),
      plan: life % states.length === i ? planKill(state.random) : null,
      started: state.kind.start(bench),
    }));

    const killAll = async () =>
    {
      await Promise.all(runs.map(({ started }) => started.kill()));
    };

    await finishAll(runs.map(async ({ state, input, plan, started }) =>
    {
      settleLife(state, await runLife(started, input, { plan: plan, onKill: killAll }), true, life);
    }));
  }
};

// The database is sound and has the whole sum.
export const expectSoundBank = async (sqlite) =>
{
  await expectAnswer(sqlite, 'PRAGMA integrity_check;', 'ok');
  const snapshot = await sqlite.ask(readAmounts('first'));
  assert.deepEqual(judgeLines([snapshot, 'end'], { counts: { least: 0, most: 0 }, isKilled: false }).faults, []);
};

const expectWholeBank = async (bench, states) =>
{
  const sqlite = bench.startSqlite();
  await expectSoundBank(sqlite);

  for (const state of states)
  {
    const { faults } = judgeLines([await sqlite.ask(readCount(state.program)), 'end'], { ...state, isKilled: false });
    assert.deepEqual(faults, [], `the commits of ${nameProgram(state)} at the end`);
  }

  await sqlite.finish();
  expectLogFiles(bench, false, 'behind the last one');
};

// options are { programsPerKind, lifeCount, transactionCount } for how much is done, and killing: none, some, where one
// life in two ends by a kill of its own, or all, where every program is killed at once.
export const runBank = async (bench, { random, programsPerKind, lifeCount, transactionCount, killing }) =>
{
  const states = createPrograms(random, programsPerKind);
  await createBank(bench, states.length);
  const amount = { lifeCount: lifeCount, transactionCount: transactionCount };

  if (killing === 'all')
  {
    await runTogether(bench, states, amount);
  }
  else
  {
    await runApart(bench, states, { ...amount, killOutOf: killing === 'some' ? 2 : 0 });
  }

  await expectWholeBank(bench, states);
  const idle = states.filter(({ counts }) => counts.most === 0).map(nameProgram);
  assert.deepEqual(idle, [], 'the programs that committed nothing');
};
