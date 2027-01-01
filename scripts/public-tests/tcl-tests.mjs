import { decodeReal, toHex, wordToText } from '../interop/values.mjs';
import { formatTclReal, isSameButForLastDigits } from './numbers.mjs';
import { hasFunctionCall, hasNamedParameter } from './sql-text.mjs';
import { formatTclList, parseTclList, parseTclScript } from './tcl-text.mjs';

// The blocks of the test/*.test files of SQLite that need nothing but SQL, as tester.tcl reads them. Nothing of Tcl
// runs: a block that would need it is left out with the reason, and so that what stands behind it is not judged by
// another database, each block that is left out says whether it may change what later ones see.

const DATABASE_FILE = 'test.db';

// What ifcapable asks for that is no part of the port, or that the sqlite3 of sqlite.org does not have either.
const missingCapabilities = new Set([
  '8_3_names', 'allow_rowid_in_view', 'api_armor', 'casesensitivelike', 'crashtest', 'cursorhints', 'debug',
  'default_autovacuum', 'direct_read', 'fts1', 'fts2', 'fts3', 'fts3_unicode', 'fts4_deferred', 'geopoly', 'has_codec',
  'hiddencolumns', 'icu', 'icu_collations', 'lock_proxy_pragmas', 'memorymanage', 'ordered_set_aggregates',
  'oversize_cell_check', 'prefer_proxy_locking', 'rbu', 'rowid32', 'rtree', 'setlk_timeout', 'sqlite_stat4', 'stat4',
  'tclvar', 'unlock_notify', 'update_delete_limit', 'uri_00_error',
]);

// Functions of SQL that only the test program of SQLite has.
const testFunctions = [
  'counter', 'hex8', 'hex16', 'hex_to_utf16be', 'hex_to_utf16le', 'hex_to_utf8', 'intreal', 'randstr', 'real2hex',
  'test_\\w+', 'x_\\w+', 'md5sum', 'md5', 'tointeger', 'toreal', 'fpdecode', 'nondeterministic', 'legacy_count',
];

const reasons = {
  tcl: 'needs a run of Tcl',
  variable: 'binds a variable of Tcl',
  testFunction: 'calls a function of the test program of SQLite',
  connection: 'needs a second connection',
  plan: 'compares a plan',
  defense: 'needs a connection without the defensive mode',
  build: 'depends on how the test program of SQLite is built, such as on its page size',
  otherFile: 'attaches a second file',
  module: 'needs a virtual table that is no part of the port',
  hour: 'has an answer that depends on the hour of the day',
  chance: 'has an answer that depends on chance',
};

const missingModules = ['fts3', 'fts4', 'fts3tokenize', 'fts4aux', 'geopoly', 'rtree', 'rtree_i32'].join('|');
const missingTables = ['dbstat', 'sqlite_dbdata', 'sqlite_dbpage', 'sqlite_dbptr', 'sqlite_stmt'].join('|');
const modulePattern = new RegExp(`\\busing\\s+(?:${missingModules})\\b|\\b(?:${missingTables})\\b`, 'iu');

const buildPragmas = [
  'freelist_count', 'incremental_vacuum', 'lock_status', 'mmap_size', 'page_count', 'page_size', 'wal_checkpoint',
].join('|');
const buildPattern = new RegExp(`\\b(?:${buildPragmas})\\b`, 'iu');

// What a text of SQL needs that is not there, each with its reason. EXPLAIN gives the program of a statement or its
// plan, which is no part of what SQLite promises, and the cases of scripts/interop compare plans.
const sqlNeeds = [
  [reasons.variable, hasNamedParameter],
  [reasons.testFunction, (sql) => hasFunctionCall(sql, testFunctions)],
  [reasons.plan, (sql) => /(?:^|;)\s*explain\b/iu.test(sql)],
  [reasons.defense, (sql) => /\bwritable_schema\b|\b(?:journal_mode\s*=\s*off\b|schema_version\s*=)/iu.test(sql)],
  [reasons.build, (sql) => buildPattern.test(sql)],
  [reasons.otherFile, (sql) => /\battach\s+(?:database\s+)?['"](?!:memory:|['"])/iu.test(sql)],
  [reasons.module, (sql) => modulePattern.test(sql)],
];

// The texts of SQL whose answer changes from run to run, in SQLite too, each with its reason.
const unsteadyAnswers = [
  // As a number the time is 0 between midnight and one o'clock.
  [reasons.hour, (sql) => /\bcurrent_time\b/iu.test(sql)],
  // Lines 327 and 331 of distinct2.test of SQLite 3.55.0 each take 50 draws of abs(random())%5 and expect all five
  // values. In about 1 of 14,000 runs such a test misses one, by 5 * 0.8^50.
  [reasons.chance, (sql) => /\babs\(random\(\)\)%5\b/iu.test(sql)],
];

// Commands that change neither the database nor the connection, beside what their words hold.
const harmlessCommands = new Set([
  'append', 'array', 'break', 'catch', 'concat', 'continue', 'do_eqp_test', 'do_test', 'error', 'expr', 'fconfigure',
  'finish_test', 'for', 'foreach', 'format', 'global', 'if', 'ifcapable', 'incr', 'info', 'join', 'lappend', 'lindex',
  'list', 'llength', 'lrange', 'lsort', 'optimization_control', 'proc', 'puts', 'regexp', 'regsub', 'return', 'set',
  'source', 'split', 'string', 'unset', 'verify_ex_errcode', 'while', 'do_catchsql_test', 'do_execsql_test',
  'do_timed_execsql_test',
]);

const changingWords = [
  'alter', 'analyze', 'attach', 'begin', 'commit', 'create', 'delete', 'detach', 'drop', 'drop_all_tables', 'end',
  'forcedelete', 'insert', 'pragma', 'reindex', 'release', 'replace', 'reset_db', 'rollback', 'savepoint', 'update',
  'vacuum', 'with', 'load_static_extension', 'close', 'config', 'func', 'function', 'collate', 'nullvalue', 'copy',
  'deserialize', 'restore', 'trace', 'authorizer', 'sqlite3\\w*',
];
// One of the words, or a call that runs a text of SQL which Tcl puts together.
const changingPattern = new RegExp(
  `(?<![\\w$-])(?:(?:${changingWords.join('|')})(?!\\w)|(?:eval|execsql|catchsql)\\s+["{]?\\s*[$[])`,
  'iu',
);

const testCallPattern = /^[ \t]*(?:do_\w*test|test_\w+|\w+test)\b/gmu;

const isTestCall = (name) => /^(?:do_\w*test\w*|test_\w+|\w+test)$/u.test(name);

const isOtherDatabase = (name) => name !== undefined && name !== 'db';

const isFactMet = (fact) =>
{
  const [, negation, name] = /^\s*(!?)\s*(\w+)\s*$/u.exec(fact) ?? [];

  if (name === undefined)
  {
    throw new Error(`a condition of ifcapable that this runner does not read: ${fact}`);
  }

  return missingCapabilities.has(name) === (negation === '!');
};

// The value of an expression of ifcapable, such as "!vtab || view && trigger". One place has a single &.
const isCapable = (expression) => expression.split('||').some((term) => term.split(/&+/u).every(isFactMet));

// The reason of the first row of sqlNeeds or unsteadyAnswers that holds for the text, or null.
const findReason = (rows, sql) => rows.find(([, isMet]) => isMet(sql))?.[0] ?? null;

// { sql, isCaught } for a command that runs a constant SQL, { reason } for one that runs another, or null for any other
// command.
const readSqlCommand = ({ words }) =>
{
  const values = words.map((word) => word.value);
  const isEval = values[0] === 'db' && values[1] === 'eval';

  if (!isEval && !['execsql', 'catchsql'].includes(values[0]))
  {
    return null;
  }

  const [sql, database, ...others] = values.slice(isEval ? 2 : 1);

  if (sql === undefined || sql === null || others.length > 0 || (isEval && database !== undefined))
  {
    return { reason: reasons.tcl };
  }

  if (isOtherDatabase(database))
  {
    return { reason: reasons.connection };
  }

  const reason = findReason(sqlNeeds, sql);

  return reason === null ? { sql: sql, isCaught: values[0] === 'catchsql' } : { reason: reason };
};

// The text of a word that is constant, also of a list written out by the command list, or null.
const readExpected = (word) =>
{
  if (word.value !== null)
  {
    return word.value;
  }

  if (!/^\[list\s[^]*\]$/u.test(word.source))
  {
    return null;
  }

  const [command, ...others] = parseTclScript(word.source.slice(1, -1));
  const values = command.words.slice(1).map((part) => part.value);

  return others.length > 0 || values.includes(null) ? null : formatTclList(values);
};

// do_execsql_test makes a list of its answer anew, so each blank in it becomes one.
const normalizeList = (text) =>
{
  const elements = parseTclList(text);

  return elements === null ? text : formatTclList(elements);
};

const createReader = () =>
{
  const steps = [];
  // Procedures of the file that change nothing, by their names.
  const harmlessProcedures = new Set();
  let nullText = '';
  let isFileDeleted = false;
  let hasAttached = false;
  let isEnded = false;

  const isHarmless = (name) => harmlessCommands.has(name) || harmlessProcedures.has(name);

  const isChanging = ({ source, words }) => changingPattern.test(source) || !isHarmless(words[0].value);

  const leaveOut = (command, reason) =>
  {
    const name = command.words[0].value;
    const inner = command.source.match(testCallPattern)?.length ?? 0;

    const isChange = isChanging(command);
    // It may have made a new file.
    isFileDeleted &&= !isChange;
    hasAttached ||= /\battach\b/iu.test(command.source);

    steps.push({
      type: 'leftOut',
      line: command.line,
      // A loop counts as the tests that are written in it.
      count: Math.max(inner, isTestCall(name) ? 1 : 0),
      reason: reason,
      isChanging: isChange,
    });
  };

  const addRecord = (line, sql, expectation) =>
  {
    hasAttached ||= /\battach\b/iu.test(sql);
    steps.push({ type: 'record', line: line, sql: sql, expectation: { ...expectation, nullText: nullText } });
  };

  const addSetup = (line, { sql, isCaught }) =>
  {
    addRecord(line, sql, { type: isCaught ? 'any' : 'taken' });
  };

  const openDatabase = (file) =>
  {
    const isInMemory = file === ':memory:' || file === '';
    steps.push(isFileDeleted || isInMemory ? { type: 'reset', isInMemory: isInMemory } : { type: 'reopen' });
    isFileDeleted = false;
    hasAttached = false;
    nullText = '';
  };

  // Each takes a command whose words are all constant, and answers whether it understood it.
  const connectionCommands = {
    reset_db: () =>
    {
      isFileDeleted = true;
      openDatabase(DATABASE_FILE);

      return true;
    },

    drop_all_tables: ([database]) =>
    {
      // A clear would detach what a new connection does not have.
      if (isOtherDatabase(database) || hasAttached)
      {
        return false;
      }

      steps.push({ type: 'clear' });

      return true;
    },

    forcedelete: (files) =>
    {
      isFileDeleted ||= files.includes(DATABASE_FILE);

      return true;
    },

    file: ([action, ...files]) => action === 'delete' && connectionCommands.forcedelete(files),

    sqlite3: ([name, file, ...others]) =>
    {
      const isKnown = name === 'db' && others.length === 0 &&
        [DATABASE_FILE, `./${DATABASE_FILE}`, ':memory:', ''].includes(file);

      if (isKnown)
      {
        openDatabase(file);
      }

      return isKnown;
    },

    db: ([action, text, ...others]) =>
    {
      if (['null', 'nullvalue'].includes(action) && text !== undefined && others.length === 0)
      {
        nullText = text;

        return true;
      }

      return ['close', 'cache', 'version'].includes(action);
    },

    catch: ([script]) => runConnectionScript(script),
  };

  const runConnectionCommand = ({ words }) =>
  {
    const [name, ...values] = words.map((word) => word.value);

    return Object.hasOwn(connectionCommands, name) && !values.includes(null) && connectionCommands[name](values);
  };

  function runConnectionScript(script)
  {
    const commands = parseTclScript(script);
    const isKnown = commands.every(({ words }) =>
      ['db', 'forcedelete', 'file'].includes(words[0].value) && words[1]?.value !== 'eval');

    return isKnown && commands.every(runConnectionCommand);
  }

  // A command that only prepares what a test asks for.
  const prepare = (command) =>
  {
    const read = readSqlCommand(command);

    if (read?.sql !== undefined)
    {
      addSetup(command.line, read);
    }

    return read?.sql !== undefined || runConnectionCommand(command);
  };

  const readTest = (command) =>
  {
    const [, , bodyWord, expectedWord, ...others] = command.words;
    const expected = expectedWord === undefined ? null : readExpected(expectedWord);

    if (bodyWord?.value === null || expected === null || others.length > 0)
    {
      return leaveOut(command, reasons.tcl);
    }

    // The body starts on the line on which its brace opens, or somewhere behind it.
    const commands = parseTclScript(bodyWord.value, command.line);
    const read = commands.map(readSqlCommand);
    const last = read.at(-1);
    const before = { stepCount: steps.length, nullText: nullText, isFileDeleted: isFileDeleted };

    if (last?.sql === undefined || !commands.slice(0, -1).every(prepare))
    {
      // What the first commands of the body did goes with it.
      steps.length = before.stepCount;
      nullText = before.nullText;
      isFileDeleted = before.isFileDeleted;

      return leaveOut(command, read.find((given) => given?.reason !== undefined)?.reason ?? reasons.tcl);
    }

    return addRecord(command.line, last.sql, { type: last.isCaught ? 'caught' : 'rows', text: expected });
  };

  const readSqlTest = (command, type) =>
  {
    const words = command.words.slice(1);
    const database = words[0]?.value === '-db' ? words[1].value : 'db';
    const [, sqlWord, expectedWord, ...others] = words[0]?.value === '-db' ? words.slice(2) : words;
    const expected = expectedWord === undefined ? '' : readExpected(expectedWord);

    if (sqlWord === undefined || sqlWord.value === null || expected === null || others.length > 0)
    {
      return leaveOut(command, reasons.tcl);
    }

    const reason = isOtherDatabase(database) ? reasons.connection : findReason(sqlNeeds, sqlWord.value);

    if (reason !== null)
    {
      return leaveOut(command, reason);
    }

    const unsteadyReason = type === 'rows' ? findReason(unsteadyAnswers, sqlWord.value) : null;

    if (unsteadyReason !== null)
    {
      // Later tests may need what its statements leave, so they still run.
      steps.push({ type: 'leftOut', line: command.line, count: 1, reason: unsteadyReason, isChanging: false });

      return addRecord(command.line, sqlWord.value, { type: 'taken' });
    }

    const text = type === 'rows' ? normalizeList(expected) : expected;

    return addRecord(command.line, sqlWord.value, { type: type, text: text });
  };

  const testCommands = {
    do_test: readTest,
    do_execsql_test: (command) => readSqlTest(command, 'rows'),
    do_timed_execsql_test: (command) => readSqlTest(command, 'rows'),
    do_catchsql_test: (command) => readSqlTest(command, 'caught'),
    do_eqp_test: (command) => leaveOut(command, reasons.plan),

    integrity_check: (command) =>
    {
      const isOther = isOtherDatabase(command.words[2]?.value);

      return isOther
        ? leaveOut(command, reasons.connection)
        : addRecord(command.line, 'PRAGMA integrity_check', { type: 'rows', text: 'ok' });
    },

    ifcapable: (command) =>
    {
      const [, condition, body, , otherwise = ''] = command.words.map((word) => word.value);

      if ([condition, body, otherwise].includes(null))
      {
        leaveOut(command, reasons.tcl);
      }
      else
      {
        readScript(isCapable(condition) ? body : otherwise, command.line);
      }
    },

    proc: (command) =>
    {
      const [, nameWord, , bodyWord] = command.words;

      if (bodyWord?.value && !changingPattern.test(bodyWord.value))
      {
        harmlessProcedures.add(nameWord.value);
      }
    },

    finish_test: () =>
    {
      isEnded = true;
    },
    return: () =>
    {
      isEnded = true;
    },
  };

  function readScript(text, firstLine)
  {
    for (const command of parseTclScript(text, firstLine))
    {
      if (isEnded)
      {
        return;
      }

      const name = command.words[0].value;

      if (name !== null && Object.hasOwn(testCommands, name))
      {
        testCommands[name](command);
      }
      else if (!prepare(command))
      {
        leaveOut(command, readSqlCommand(command)?.reason ?? reasons.tcl);
      }
    }
  }

  return { steps: steps, readScript: readScript };
};

// The steps of a file in their order: a record, a reset to an empty database, in memory or in a file, a clear, which is
// a reset that keeps whether foreign keys count, a reopen of the same file by a new connection, or what is left out:
// { line, count, reason, isChanging }, where count is how many tests it stands for.
export const readTclTests = (text) =>
{
  const reader = createReader();
  reader.readScript(text.replaceAll('\r\n', '\n'), 1);

  return reader.steps;
};

const wordToTclText = (word, nullText) =>
{
  if (word === 'null')
  {
    return nullText;
  }

  if (word.startsWith('r:'))
  {
    return formatTclReal(decodeReal(word));
  }

  if (word.startsWith('b:'))
  {
    return Buffer.from(toHex(word), 'hex').toString('latin1');
  }

  // The Tcl interface of SQLite reads a text up to its first NUL.
  return word.startsWith('i:') ? toHex(word) : wordToText(word).replace(/\0[^]*$/u, '');
};

// What a pattern of the tests stands for in JavaScript: a # is any number.
const toRegExp = (pattern) => new RegExp(pattern.replaceAll('#', '[-0-9.]+'), 's');

const globParts = { '*': '[^]*', '?': '[^]' };

const globToRegExp = (glob) =>
{
  const source = glob.replaceAll(/\\([^])|(\[[^\]]*\])|([^])/gu, (part, escaped, set, character) =>
  {
    if (set !== undefined)
    {
      return set;
    }

    return globParts[character] ?? (escaped ?? character).replace(/[$()*+.?[\\\]^{|}/]/u, '\\$&');
  });

  return new RegExp(`^${source}$`, 'u');
};

// Within a tenth of the number, or in a range such as 3..5.
const isNearNumber = (text, expected) =>
{
  const range = /^(?<least>-?\d+)\.\.(?<most>-?\d)$/u.exec(expected)?.groups;
  const [least, most] = range === undefined
    ? [0.9 * Number(expected), 1.1 * Number(expected)]
    : [Number(range.least), Number(range.most)];

  return Number(text) >= least && Number(text) <= most;
};

// Whether the result of a test is the one that do_test of tester.tcl takes for expected.
export const isExpectedResult = (result, expected) =>
{
  const pattern = /^(?<kind>[~#]?)\/(?<body>.*)\/$/su.exec(expected)?.groups;

  if (pattern?.kind === '#')
  {
    const [texts, numbers] = [parseTclList(result), parseTclList(pattern.body)];

    return texts.length === numbers.length && texts.every((text, i) => isNearNumber(text, numbers[i]));
  }

  if (pattern !== undefined)
  {
    const isFound = (pattern.body.startsWith('*') ? globToRegExp : toRegExp)(pattern.body).test(result);

    return isFound === (pattern.kind === '');
  }

  const glob = /^(?<kind>~?)(?<body>\*.*\*)$/su.exec(expected)?.groups;

  if (glob !== undefined)
  {
    return globToRegExp(glob.body).test(result) === (glob.kind === '');
  }

  return result === expected || isSameButForLastDigits(result, expected);
};

const formatResult = ({ rows, failure }, { type, nullText }) =>
{
  const values = failure === null ? formatTclList(rows.flat().map((word) => wordToTclText(word, nullText))) : '';

  if (type !== 'caught')
  {
    return values;
  }

  return formatTclList(failure === null ? ['0', values] : ['1', failure.message]);
};

// Gives the fault of an answer to a record, or null.
export const judgeTclTest = ({ expectation }, answer) =>
{
  const { failure } = answer;

  if (expectation.type === 'any')
  {
    return null;
  }

  if (failure !== null && expectation.type !== 'caught')
  {
    return `fails: ${failure.message}`;
  }

  if (expectation.type === 'taken' || isExpectedResult(formatResult(answer, expectation), expectation.text))
  {
    return null;
  }

  if (failure === null)
  {
    return 'gives other rows';
  }

  return expectation.text.startsWith('1') ? `gives another message: ${failure.message}` : `fails: ${failure.message}`;
};
