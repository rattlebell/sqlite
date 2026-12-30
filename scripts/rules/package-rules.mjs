// The rules of CONTRIBUTING.md that no compiler holds, and the column "Builds on" of the README.

import { ANTT_WORD_BREAKS, blankAntt, splitRattle } from '../text/blank-source.mjs';
import { blockMarks, findNestedBlockEnd } from '../text/nested-block.mjs';
import { parseMarkdownTable } from './markdown-table.mjs';

const unconfinedFilePaths = ['packages/sqlite/src/connection.rt', 'packages/sqlite_vfs/src/linux.rt'];
const CRATE_NAME_PREFIX = 'rattlebell__';
const TABLE_NAME_PREFIX = 'sqlite_';

const formatBreach = (rule, place, fault) =>
{
  return `${rule}: ${place}: ${fault}`;
};

const formatPlace = (path, code, index) =>
{
  return `${path}:${code.slice(0, index).split('\n').length}`;
};

const isCoreFile = (path) =>
{
  return /^packages\/[^/]+\/src\/core(?:\.rt$|\/)/u.test(path);
};

// The word crate where it starts a path to another module than these, each a path from crate such as core::store. In
// pub(crate) it starts none.
const buildOtherModulePattern = (modulePaths) =>
{
  const paths = modulePaths.map((path) => path.replaceAll('::', '\\s*::\\s*')).join('|');

  return new RegExp(
    `\\bcrate\\b(?!\\s*::\\s*(?:${paths})\\s*::)(?!(?<=\\bpub\\s*\\(\\s*crate)\\s*\\))`,
    'gu',
  );
};

// The modules of each package whose edges are held one by one, by their paths from crate, each with the others it may
// name. The name core stands for every module below it.
const packageModules = {
  sqlite: {
    'core::additions': [],
    'core::analysis_limit': [],
    'core::blob_place': [],
    'core::column': [],
    'core::journal_mode': [],
    'core::parameter_slots': [],
    'core::pragma_values': [],
    'core::row_budget': [],
    'core::statement_cache': [],
    'core::transaction_end': [],
    backup: ['connection', 'engine', 'error'],
    blob: ['connection', 'core::blob_place', 'engine', 'error'],
    connection: ['engine', 'error', 'flags', 'limits', 'settings'],
    deep_stack: [],
    definitions: ['connection', 'error'],
    engine: ['core', 'deep_stack', 'error', 'events', 'flags', 'limits', 'settings', 'utf8_calls'],
    error: ['core::parameter_slots', 'core::transaction_end', 'uri'],
    events: [],
    flags: [],
    from_value: [],
    hooks: ['connection', 'error', 'events'],
    interrupt: ['connection'],
    limits: [],
    parameters: ['core::parameter_slots'],
    row: ['core::column', 'error', 'from_value'],
    rows: ['connection', 'core::column', 'engine', 'error', 'row'],
    settings: ['core::journal_mode', 'error', 'flags', 'limits', 'uri'],
    statement: [
      ...['connection', 'core::column', 'core::parameter_slots', 'core::row_budget', 'engine', 'error', 'parameters'],
      ...['row', 'rows'],
    ],
    transaction: ['connection', 'core::parameter_slots', 'core::transaction_end', 'engine', 'error'],
    uri: ['core::pragma_values'],
    utf8_calls: [],
  },
  sqlite_fts5: {
    'core::declaration': ['core::quoting'],
    'core::evaluation': [
      ...['core::declaration', 'core::failure', 'core::index', 'core::position', 'core::query', 'core::store'],
      'core::tokenizer',
    ],
    'core::failure': ['core::store'],
    'core::index': [
      ...['core::declaration', 'core::failure', 'core::numbers', 'core::position', 'core::settings'],
      'core::store',
    ],
    'core::numbers': [],
    'core::position': ['core::numbers'],
    'core::query': ['core::declaration', 'core::position', 'core::quoting', 'core::tokenizer'],
    'core::quoting': [],
    'core::settings': ['core::quoting'],
    'core::sizes': ['core::numbers'],
    'core::store': [],
    'core::tokenizer': [],
    'core::vocabulary': [
      ...['core::declaration', 'core::failure', 'core::index', 'core::numbers', 'core::position'],
      'core::store',
    ],
    auxiliary: ['core', 'current_match', 'failure'],
    current_match: ['core', 'failure', 'lent', 'locale', 'open_table', 'shadow', 'storage'],
    cursor: [
      ...['auxiliary', 'core', 'current_match', 'failure', 'functions', 'locale', 'open_table', 'plan', 'registry'],
      ...['shadow', 'storage'],
    ],
    failure: ['core'],
    functions: ['locale'],
    lent: [],
    locale: ['failure'],
    module: ['auxiliary', 'core', 'functions', 'plan', 'registry', 'storage', 'table', 'vocabulary'],
    open_table: ['core', 'lent', 'locale', 'storage'],
    plan: ['core::declaration', 'core::tokenizer'],
    registry: ['auxiliary', 'core', 'current_match', 'locale', 'open_table'],
    shadow: ['core', 'failure'],
    storage: ['core', 'failure', 'locale', 'shadow'],
    table: ['core', 'cursor', 'failure', 'open_table', 'plan', 'registry', 'storage', 'writer'],
    vocabulary: ['core', 'failure', 'open_table', 'registry'],
    writer: ['core', 'failure', 'open_table', 'shadow', 'storage'],
  },
  sqlite_planner: {
    access: ['cost', 'environment', 'error', 'expression', 'plan'],
    choose: ['access', 'cost', 'depth', 'environment', 'error', 'expression', 'plan', 'rewrite'],
    cost: [],
    depth: ['error', 'expression'],
    environment: ['cost', 'error'],
    error: [],
    expression: ['error'],
    plan: ['expression'],
    rewrite: ['depth', 'error', 'expression'],
    write: ['depth', 'error', 'expression', 'plan'],
  },
  sqlite_rtree: {
    'core::cell': ['core::coordinate', 'core::node_number', 'core::shape'],
    'core::check': ['core::coordinate', 'core::loose_node', 'core::node', 'core::node_number', 'core::store'],
    'core::coordinate': [],
    'core::damage': [],
    'core::loose_node': ['core::coordinate', 'core::node_bytes'],
    'core::node': ['core::cell', 'core::damage', 'core::node_bytes', 'core::shape'],
    'core::node_bytes': ['core::coordinate'],
    'core::node_number': [],
    'core::polygon': ['core::coordinate'],
    'core::search': ['core::cell', 'core::damage', 'core::node', 'core::node_number', 'core::shape', 'core::store'],
    'core::shape': ['core::coordinate', 'core::node_bytes'],
    'core::split': ['core::cell', 'core::shape'],
    'core::store': ['core::damage', 'core::node', 'core::node_number', 'core::shape'],
    'core::tree': [
      ...['core::cell', 'core::damage', 'core::node', 'core::node_number', 'core::shape', 'core::split'],
      'core::store',
    ],
    check: ['core', 'shadow', 'tree_form'],
    connected_tree: ['shadow', 'tree_form'],
    cursor: ['connected_tree', 'core', 'query', 'rowid', 'shadow', 'tree_form'],
    functions: ['check', 'core', 'geopoly'],
    geopoly: ['core', 'rowid', 'tree_form'],
    modules: ['core', 'geopoly', 'rtree', 'tree_table'],
    query: ['core::search'],
    rowid: [],
    rtree: ['core', 'query', 'rowid', 'tree_form'],
    shadow: ['core', 'tree_form'],
    tree_form: ['core', 'query'],
    tree_table: ['check', 'connected_tree', 'core', 'cursor', 'shadow', 'tree_form'],
  },
};

// The first cycle among the rows of one package, from a module back to itself, or null.
const findModuleCycle = (modules) =>
{
  const modulePaths = Object.keys(modules);
  const cycleFreePaths = new Set();

  const findCycleFrom = (path, callerPaths) =>
  {
    if (callerPaths.includes(path))
    {
      return [...callerPaths.slice(callerPaths.indexOf(path)), path];
    }

    if (cycleFreePaths.has(path))
    {
      return null;
    }

    const calledPaths = modules[path].flatMap((name) =>
      modulePaths.filter((modulePath) => modulePath === name || modulePath.startsWith(`${name}::`)),
    );

    for (const calledPath of calledPaths)
    {
      const cycle = findCycleFrom(calledPath, [...callerPaths, path]);

      if (cycle !== null)
      {
        return cycle;
      }
    }

    cycleFreePaths.add(path);

    return null;
  };

  for (const path of modulePaths)
  {
    const cycle = findCycleFrom(path, []);

    if (cycle !== null)
    {
      return cycle;
    }
  }

  return null;
};

export const findCycleBreaches = (packageName, modules) =>
{
  const cycle = findModuleCycle(modules);

  if (cycle === null)
  {
    return [];
  }

  return [
    formatBreach(
      'rule 7',
      'scripts/rules/package-rules.mjs',
      `the rows of ${packageName} in packageModules form the cycle ${cycle.join(' -> ')}`,
    ),
  ];
};

// What each file of sqlite_planner outside of write may name of sqlite_vm: values, and nothing a program is made of.
const plannerVmNames = [
  ...['Affinity', 'BinaryOperator', 'BuildError', 'Comparison', 'ConflictClause', 'ConflictResolution', 'DatabaseId'],
  ...['DatabaseUse', 'IntegrityScope', 'NumberExtent', 'StrictType', 'TransactionAction', 'UnaryOperator'],
  ...['apply_affinity', 'cast', 'parse_real'],
];

// What one module may name beside them: access the question to a virtual table with its answer and its handle, error the
// failure of a module, and plan the handle that a program gets.
const plannerModuleVmNames = {
  access: [
    ...['ConstraintOperator', 'ConstraintSubject', 'IndexConstraint', 'IndexQuestion', 'OrderTerm', 'PlanAnswer'],
    ...['RowsWanted', 'UsedColumns', 'VirtualTable'],
  ],
  error: ['CallError'],
  plan: ['VirtualTable'],
};

// The name of sqlite_vm where none of these names alone, or a list of them, follows: another name, a glob, a path into
// a module, or another name for the package.
const buildOtherVmNamePattern = (vmNames) =>
{
  const name = `(?:${vmNames.join('|')})\\b`;

  return new RegExp(
    `\\brattlebell__sqlite_vm\\b(?!\\s*::\\s*(?:${name}|\\{\\s*${name}(?:\\s*,\\s*${name})*\\s*,?\\s*\\}))`,
    'gu',
  );
};

// The package of packageModules and the module in it that a file belongs to. Null for a file of another package, and for
// lib.rt and core.rt, which hold no code.
const findFileModule = (path) =>
{
  const names = /^packages\/(?<packageName>\w+)\/src\/(?<path>(?:core\/)?\w+)(?:\.rt$|\/)/u.exec(path)?.groups;

  if (names === undefined || !Object.hasOwn(packageModules, names.packageName) || ['core', 'lib'].includes(names.path))
  {
    return null;
  }

  return { packageName: names.packageName, path: names.path.replace('/', '::') };
};

const findModuleEdgeBreaches = (path, code) =>
{
  const fileModule = findFileModule(path);

  if (fileModule === null)
  {
    return [];
  }

  const modules = packageModules[fileModule.packageName];

  if (!Object.hasOwn(modules, fileModule.path))
  {
    return [
      formatBreach(
        'rule 7',
        formatPlace(path, code, 0),
        'packageModules in scripts/rules/package-rules.mjs lacks the module of this file',
      ),
    ];
  }

  const modulePaths = [fileModule.path, ...modules[fileModule.path]];
  const fault =
    `${fileModule.path} of ${fileModule.packageName} names crate other than in a path to ${modulePaths.join(', ')}`;

  return Array.from(code.matchAll(buildOtherModulePattern(modulePaths)), (match) =>
    formatBreach('rule 7', formatPlace(path, code, match.index), fault),
  );
};

// The root of the crate of a package's tests, and that of the test program.
const testRootPathPattern = /^tests\/(?:[^/]+\/src\/lib|src\/main)\.rt$/u;

// What no code of the files isSearchedIn takes may hold; formatFault takes the text the pattern found.
const sourceSearches = [
  {
    rule: 'rule 1',
    isSearchedIn: (path) => !unconfinedFilePaths.includes(path),
    pattern: /\bunconfined\b/gu,
    formatFault: () => `code outside ${unconfinedFilePaths.join(', ')} names unconfined`,
  },
  {
    rule: 'rule 3',
    isSearchedIn: () => true,
    pattern: /\bunsafe\b/gu,
    formatFault: () => 'the code is unsafe',
  },
  {
    rule: 'rule 4',
    isSearchedIn: (path) => path.startsWith('tests/') && !testRootPathPattern.test(path),
    pattern: /#!\s*\[\s*dialect\s*\(\s*Rust\s*\)\s*\]/gu,
    formatFault: () => 'a submodule of a test crate names the Rust dialect, which its root alone does',
  },
  {
    rule: 'rule 7',
    isSearchedIn: (path) => isCoreFile(path) || findFileModule(path) !== null,
    pattern: /\bsuper\b/gu,
    formatFault: () => 'the file writes super: write the path from crate::, and pub(crate) for pub(super)',
  },
  {
    rule: 'rule 7',
    isSearchedIn: isCoreFile,
    pattern: buildOtherModulePattern(['core']),
    formatFault: () => 'a core file names crate other than in a path that starts with crate::core::',
  },
  {
    rule: 'rule 7',
    isSearchedIn: isCoreFile,
    pattern: /\brattlebell__(?!sqlite_format\b)\w+/gu,
    formatFault: (crateName) => `a core file names the package ${crateName}, not rattlebell__sqlite_format alone`,
  },
  {
    rule: 'rule 7',
    isSearchedIn: (path) => /^packages\/sqlite\/src\/(?!engine(?:\.rt$|\/))/u.test(path),
    pattern: /\b(?:Btree|Machine|Pager)\b/gu,
    formatFault: (typeName) => `a file of sqlite outside of engine names ${typeName}, which the engine alone holds`,
  },
  ...Object.keys(packageModules.sqlite_planner).filter((modulePath) => modulePath !== 'write').map((modulePath) =>
  {
    const vmNames = [...plannerVmNames, ...(plannerModuleVmNames[modulePath] ?? [])];

    return {
      rule: 'rule 7',
      isSearchedIn: (path) =>
      {
        const fileModule = findFileModule(path);

        return fileModule?.packageName === 'sqlite_planner' && fileModule.path === modulePath;
      },
      pattern: buildOtherVmNamePattern(vmNames),
      formatFault: (crateName) =>
        `a file of ${modulePath} names more of ${crateName} than ${vmNames.join(', ')}, each alone or in one list`,
    };
  }),
];

const rootPathPattern = /^packages\/(?<packageName>[^/]+)\/src\/lib\.rt$/u;

const hiddenModulePattern = /#\[doc\(hidden\)\]\s*pub\s+mod\s+(?<moduleName>\w+)\s*;/gu;

// A path into a hidden public module, such a module in a list, and a glob or another name for the crate, behind which
// the module would not be found.
const buildHiddenModuleReachSource = (packageNameSource, moduleNames) =>
{
  const name = `(?:\\*|(?:${moduleNames.join('|')})\\b)`;

  return `${packageNameSource}\\b\\s*(?:as\\b|::\\s*(?:${name}|\\{(?:[^;]*?[\\s,{])?(?:${name}|self\\s+as\\b)))`;
};

// The core counts as hidden in every package, also in one whose root is not among the files.
const buildHiddenModuleSearch = (files) =>
{
  const packageSources = files
    .filter((file) => rootPathPattern.test(file.path))
    .map((file) =>
    {
      const hiddenModules = splitRattle(file.text).code.matchAll(hiddenModulePattern);
      const moduleNames = Array.from(hiddenModules, (match) => match.groups.moduleName);

      return buildHiddenModuleReachSource(rootPathPattern.exec(file.path).groups.packageName, ['core', ...moduleNames]);
    });
  const reachSources = [...packageSources, buildHiddenModuleReachSource('\\w+', ['core'])];

  return {
    rule: 'rule 7',
    isSearchedIn: (path) => path.startsWith('packages/'),
    pattern: new RegExp(`\\b${CRATE_NAME_PREFIX}(?:${reachSources.join('|')})`, 'gu'),
    formatFault: () => 'a package reaches a hidden module of another one, such as its core, which is no part of its API',
  };
};

// A word between marks, such as «axiom», is a name and never a word of the language, so it has none of these edges.
const anttWordStart = `(?<![^${ANTT_WORD_BREAKS}]|«)`;
const anttWordEnd = `(?![^${ANTT_WORD_BREAKS}]|»)`;

// A name means the same with marks and without them.
const buildAnttNameSource = (name) =>
{
  return `(?:«${name}»|${anttWordStart}${name}${anttWordEnd})`;
};

// The word use behind a path, which can take levels such as {𝓁} before it, and the names it brings: they end with a
// brace or with the line, but go on in the indented lines behind it.
const anttUseListSource = `\\s*(?:\\{[^{}]*\\}\\s*)?use${anttWordEnd}(?:[^\\n{}]|\\n(?=\\s*[ \\t]))*`;

const axiomModuleSource =
  `${buildAnttNameSource('Prim')}(?:\\s*\\.\\s*(?:\\{[^{}]*)?|${anttUseListSource})${buildAnttNameSource('Axiom')}`;

// What neither an .antt file nor a contract of an .rt file may hold. bell check refuses both too, but takes half an
// hour longer.
const proofSearches = [
  {
    rule: 'rule 5',
    isSearchedIn: () => true,
    pattern: new RegExp(`${anttWordStart}axiom${anttWordEnd}|${axiomModuleSource}`, 'gu'),
    formatFault: () => 'a proof takes an axiom',
  },
  {
    // A goal prints _ as ?12 and as ?ℓ3, which are no holes.
    rule: 'rule 5',
    isSearchedIn: () => true,
    pattern: new RegExp(`${anttWordStart}\\?(?!ℓ?\\d+${anttWordEnd})|\\{!`, 'gu'),
    formatFault: () => 'a proof has a hole, so its goal is unproven',
  },
];

const privateSpecSource =
  `(?:${anttWordStart}\\*${anttWordEnd}|${buildAnttNameSource('Lemmas')}(?!\\s*\\.\\s*Laws${anttWordEnd}))`;

const offeredSpecSource = `\\s*\\.\\s*(?!${privateSpecSource})[^${ANTT_WORD_BREAKS}]`;
const offeredSpecListSource = `(?!${anttUseListSource}${privateSpecSource})${anttUseListSource}`;

// What may stand behind the name of a crate.
const offeredPartSource =
  `\\s*\\.\\s*(?:types${anttWordEnd}|specs${anttWordEnd}(?:${offeredSpecSource}|${offeredSpecListSource}))`;

// Holds the proofs of one package to what each other one offers them. A package names its own parts by whole paths too.
const buildForeignPartSearch = (packageName) =>
{
  const otherCrateSource = buildAnttNameSource(`${CRATE_NAME_PREFIX}(?!${packageName}\\b)\\w+`);

  return {
    rule: 'rule 5',
    isSearchedIn: (path) => path.startsWith(`packages/${packageName}/`),
    pattern: new RegExp(`${otherCrateSource}(?!${offeredPartSource})`, 'gu'),
    formatFault: (crateName) =>
      `a proof names more of ${crateName} than it offers: write a whole path to its types, to specs.<Module>, or to ` +
      'specs.Lemmas.Laws',
  };
};

const requiresPattern = new RegExp(`${anttWordStart}requires\\s*(?:\\*\\s*)?(?:\\w+\\s*)?\\{`, 'gu');

// The contracts are blank in the code, so a brace behind the word fn is that of the body.
const openPublicSignaturePattern = /\bpub\s+(?:[a-z]+\s+)*fn\b(?:(?!\bfn\s+[\w$])[^{}])*$/u;

const findPublicRequiresBreaches = (path, { code, antt }) =>
{
  if (!path.startsWith('packages/'))
  {
    return [];
  }

  return Array.from(antt.matchAll(requiresPattern))
    .filter((match) => openPublicSignaturePattern.test(code.slice(0, match.index)))
    .map((match) =>
      formatBreach(
        'rule 5',
        formatPlace(path, antt, match.index),
        'a public function states a requires, so each caller owes a proof: answer bad input with an Err',
      ),
    );
};

const findSearchBreaches = (path, text, searches) =>
{
  return searches
    .filter((search) => search.isSearchedIn(path))
    .flatMap((search) =>
      Array.from(text.matchAll(search.pattern), (match) =>
        formatBreach(search.rule, formatPlace(path, text, match.index), search.formatFault(match[0])),
      ),
    );
};

const allowedRootLinesPattern = new RegExp(
  `^\\s*(?:#!\\[total\\])?(?:\\s*(?:mod\\s+\\w+\\s*;|${hiddenModulePattern.source}|pub\\s+use\\s[\\w\\s:{},*]+;))*\\s*`,
  'u',
);

const proofFilePathPattern = /^packages\/[^/]+\/(?:lemmas|proofs|specs)\/.+\.antt$/u;

// The names that a pub from or a pub use line brings can go on in the indented lines behind it.
const allowedSpecExportsPattern =
  /^(?:(?:pub mod\b[^\n]*|pub (?:from|use)\b[^\n]*(?:\n[ \t]+[^\n]*)*|[ \t]*)(?:\n|$))*/u;

// The files that hold lines of a few kinds alone. The pattern of these lines matches from the start of the text on.
const lineRules = [
  {
    rule: 'rule 1',
    pathPattern: rootPathPattern,
    allowedLinesPattern: allowedRootLinesPattern,
    fault: 'the root holds more than doc comments, #![total], mod lines, and pub use lines',
  },
  {
    rule: 'rule 5',
    pathPattern: /^packages\/[^/]+\/specs\/Lib\.antt$/u,
    allowedLinesPattern: allowedSpecExportsPattern,
    fault: 'the file holds more than pub mod, pub from, and pub use lines: a word stands in the file of its module',
  },
];

// At most one breach for each rule, at the first place behind the allowed lines.
const findOtherLineBreaches = (path, text) =>
{
  return lineRules
    .filter((lineRule) => lineRule.pathPattern.test(path))
    .map((lineRule) => ({ ...lineRule, allowedLength: lineRule.allowedLinesPattern.exec(text)[0].length }))
    .filter(({ allowedLength }) => allowedLength < text.length)
    .map(({ rule, fault, allowedLength }) => formatBreach(rule, formatPlace(path, text, allowedLength), fault));
};

const findSourceBreaches = (file, searches) =>
{
  const { code, antt } = splitRattle(file.text);

  return [
    ...findOtherLineBreaches(file.path, code),
    ...findSearchBreaches(file.path, code, searches.code),
    ...findSearchBreaches(file.path, antt, searches.proof),
    ...findPublicRequiresBreaches(file.path, { code: code, antt: antt }),
    ...findModuleEdgeBreaches(file.path, code),
  ];
};

const findProofBreaches = (file, searches) =>
{
  if (!proofFilePathPattern.test(file.path))
  {
    return [formatBreach('rule 5', file.path, 'a proof file outside of specs/, lemmas/, and proofs/ of a package')];
  }

  const proof = blankAntt(file.text);

  return [...findOtherLineBreaches(file.path, proof), ...findSearchBreaches(file.path, proof, searches.proof)];
};

const findFileBreaches = (file, searches) =>
{
  if (file.path.endsWith('.rt'))
  {
    return findSourceBreaches(file, searches);
  }

  if (file.path.endsWith('.rs'))
  {
    return [formatBreach('rule 1', file.path, 'a .rs file is in the Rust dialect without naming it: end its name in .rt')];
  }

  return file.path.endsWith('.antt') ? findProofBreaches(file, searches) : [];
};

const refusedManifestKeys = [
  { rule: 'rule 1', key: 'root' },
  { rule: 'rule 3', key: 'unsafeDependencies' },
  { rule: 'rule 5', key: 'proof' },
  { rule: 'rule 6', key: 'minimumReleaseAgeExclude' },
];

const findManifestBreaches = (path, manifest) =>
{
  const keyBreaches = refusedManifestKeys
    .filter((refused) => Object.hasOwn(manifest, refused.key))
    .map((refused) => formatBreach(refused.rule, path, `the manifest has the key ${refused.key}`));

  const dependencyBreaches = Object.keys(manifest.dependencies ?? {})
    .filter((dependency) => !/^rattlebell__sqlite(?:_|$)/u.test(dependency))
    .map((dependency) =>
      formatBreach('rule 3', path, `the manifest depends on ${dependency}, which is no package of this repository`),
    );

  return [...keyBreaches, ...dependencyBreaches];
};

// The rows of the table whose header names the columns "Package" and "Builds on", each with the crate names of its
// cell. Empty for a text without that table.
export const parsePackageTable = (readme) =>
{
  return parseMarkdownTable(readme, ['Package', 'Builds on']).map((row) =>
  {
    const buildsOn = row['Builds on'];

    return {
      packageName: row.Package.replaceAll('`', ''),
      dependencies:
        buildsOn === 'none'
          ? []
          : buildsOn.split(',').map((name) => `${CRATE_NAME_PREFIX}${TABLE_NAME_PREFIX}${name.trim()}`),
    };
  });
};

const formatDependencies = (dependencies) =>
{
  return dependencies.length === 0 ? 'none' : dependencies.toSorted().join(', ');
};

const findTableBreaches = (packageName, manifest, tableRows) =>
{
  const row = tableRows.find((tableRow) => tableRow.packageName === packageName);

  if (row === undefined)
  {
    return [formatBreach('table', 'README.md', `packages/${packageName} has no row in "The parts of the port"`)];
  }

  const tableDependencies = formatDependencies(row.dependencies);
  const manifestDependencies = formatDependencies(Object.keys(manifest.dependencies ?? {}));

  if (tableDependencies === manifestDependencies)
  {
    return [];
  }

  return [
    formatBreach(
      'table',
      'README.md',
      `${packageName} builds on ${tableDependencies}, but its manifest depends on ${manifestDependencies}`,
    ),
  ];
};

// The package that a program uses, whose root exports what it takes from the packages below too.
const PROGRAM_PACKAGE_NAME = 'sqlite';

// The types that sqlite exports without #[non_exhaustive], by what closes them: one more case or field in them breaks a
// program.
const closedTypes = {
  'what a program fills in': [
    ...['BlobPlace', 'ColumnDeclaration', 'FunctionProperties', 'IndexPlan', 'KeyTerm', 'LikeShape', 'Limits'],
    ...['NewDatabase', 'PlannedArgument', 'Settings', 'SubtypedValue', 'TableOverload', 'TextSettings'],
    'TransactionOptions',
  ],
  'the format of the file': ['AutoVacuum', 'ObjectKind', 'SortDirection', 'TextEncoding', 'Value'],
  'the interface of SQLite': [
    ...['Affinity', 'Authorization', 'BlobAccess', 'Comparison', 'ConflictResolution', 'JournalMode', 'LockingMode'],
    ...['RowChangeKind', 'SavepointOperation', 'SecureDelete', 'Step', 'Synchronous', 'TableChange'],
    ...['TemporaryStorage', 'TransactionMode', 'TransactionOperation', 'Trust'],
  ],
  'what a function, a module, or a file system has to answer': [
    ...['AccumulatorFunction', 'AggregateShortcut', 'ArgumentCount', 'Collation', 'ColumnUse', 'Creation'],
    ...['FixedFrame', 'FrameRow', 'Implementation', 'InlineFunction', 'KeyDeclaration', 'LockKind', 'OffsetRow'],
    ...['OpenMode', 'RowUse', 'SchemaPlace', 'Stability', 'SyncMode'],
  ],
};

const closedTypesPlace = 'closedTypes in scripts/rules/package-rules.mjs';

const exportPattern = /\bpub\s+use\s+(?<path>[^;]+);/gu;

const exportedNamePattern = /(?<definedName>\w+|\*)(?:\s+as\s+(?<name>\w+))?\s*(?:[,}]|$)/gu;

// What a root exports: each name with the one it has where it is defined, the package that defines it, and the place of
// its line. A glob keeps its star as the name.
const parseExports = (packageName, code) =>
{
  return Array.from(code.matchAll(exportPattern)).flatMap((match) =>
  {
    const path = match.groups.path;
    const crateName = /^rattlebell__(?<packageName>\w+)/u.exec(path)?.groups.packageName;
    const names = path.slice(path.indexOf('{') + 1).matchAll(exportedNamePattern);

    return Array.from(names, ({ groups }) => ({
      name: groups.name ?? groups.definedName,
      definedName: groups.definedName,
      packageName: crateName ?? packageName,
      index: match.index,
    }));
  });
};

const definitionPattern =
  /(?<attributes>(?:#\s*\[[^\]]*\]\s*)*)\bpub\s+(?<kind>enum|fn|struct|trait|type)\s+(?<name>\w+)/gu;

const removeBracketed = (text) =>
{
  const shorterText = text.replaceAll(/<[^<>()[\]{}]*>|\([^<>()[\]{}]*\)|\[[^<>()[\]{}]*\]|\{[^<>()[\]{}]*\}/gu, '');

  return shorterText === text ? text : removeBracketed(shorterText);
};

const restrictedVisibilityPattern = /\bpub\s*\(\s*(?:crate|self|super|in\s[^)]*)\s*\)/gu;

// Whether the fields of the struct whose body opens at start are all public. A unit struct has none that says so.
const hasPublicFieldsAlone = (code, start) =>
{
  const marks = blockMarks[code[start]];
  const end = marks === undefined ? null : findNestedBlockEnd(code, start, marks);

  if (end === null)
  {
    return false;
  }

  const body = code.slice(start + 1, end - 1).replaceAll(restrictedVisibilityPattern, '');
  const fields = removeBracketed(body).split(',').filter((field) => field.trim() !== '');

  return fields.length > 0 && fields.every((field) => /^[\s#]*pub\b/u.test(field));
};

// A clause before the body goes up to a brace, since that of a tuple struct stands behind its fields.
const whereClausePattern = /^\s*(?:where\b[^{]*)?/u;

const findStructBodyStart = (code, nameEnd) =>
{
  const genericsEnd = code[nameEnd] === '<' ? findNestedBlockEnd(code, nameEnd, blockMarks['<']) : nameEnd;
  const bodyStart = genericsEnd ?? code.length;

  return bodyStart + whereClausePattern.exec(code.slice(bodyStart))[0].length;
};

// needsDecision says whether a program could be broken by one more case or field.
const parseDefinitions = (path, sourceCode) =>
{
  // An arrow would close a bracket that nothing opened, so each one stands as two blanks, which keeps every place.
  const code = sourceCode.replaceAll('->', '  ');

  return Array.from(code.matchAll(definitionPattern), (match) =>
  {
    const { attributes, kind, name } = match.groups;
    const nameEnd = match.index + match[0].length;

    return {
      name: name,
      place: formatPlace(path, code, match.index + attributes.length),
      isMarked: /#\s*\[\s*non_exhaustive\s*\]/u.test(attributes),
      needsDecision:
        kind === 'enum' || (kind === 'struct' && hasPublicFieldsAlone(code, findStructBodyStart(code, nameEnd))),
    };
  });
};

const findDecisionBreaches = (name, definition, closedNames) =>
{
  const isClosed = closedNames.includes(name);

  if (definition.isMarked && isClosed)
  {
    return [
      formatBreach(
        'rule 2',
        definition.place,
        `${name} is #[non_exhaustive] and stands in ${closedTypesPlace}: take away one of the two`,
      ),
    ];
  }

  if (!definition.isMarked && !isClosed)
  {
    return [
      formatBreach(
        'rule 2',
        definition.place,
        `nothing says whether ${name}, which ${PROGRAM_PACKAGE_NAME} exports, can grow: mark it #[non_exhaustive], ` +
          `or write it into ${closedTypesPlace} under the reason that closes it`,
      ),
    ];
  }

  return [];
};

// closedNamesByReason has the form of closedTypes.
export const findGrowthBreaches = (files, closedNamesByReason) =>
{
  const rootPath = `packages/${PROGRAM_PACKAGE_NAME}/src/lib.rt`;
  const root = files.find((file) => file.path === rootPath);

  if (root === undefined)
  {
    return [];
  }

  const rootCode = splitRattle(root.text).code;
  const exportedNames = parseExports(PROGRAM_PACKAGE_NAME, rootCode);
  const packageNames = new Set(exportedNames.map((entry) => entry.packageName));
  const definitionsByPackage = new Map(
    Array.from(packageNames, (packageName) => [
      packageName,
      files
        .filter((file) => file.path.startsWith(`packages/${packageName}/src/`) && file.path.endsWith('.rt'))
        .flatMap((file) => parseDefinitions(file.path, splitRattle(file.text).code)),
    ]),
  );
  const exports = exportedNames.map((entry) => ({
    ...entry,
    definitions: definitionsByPackage
      .get(entry.packageName)
      .filter((definition) => definition.name === entry.definedName),
  }));
  const closedNames = Object.values(closedNamesByReason).flat();
  const decidedNames = exports
    .filter((entry) => entry.definitions.some((definition) => definition.needsDecision))
    .map((entry) => entry.name);

  return [
    ...exports.flatMap((entry) =>
      entry.definitions.length === 0
        ? [
            formatBreach(
              'rule 2',
              formatPlace(rootPath, rootCode, entry.index),
              `no file of ${entry.packageName} defines ${entry.definedName}: export it from the package that does`,
            ),
          ]
        : entry.definitions
            .filter((definition) => definition.needsDecision)
            .flatMap((definition) => findDecisionBreaches(entry.name, definition, closedNames)),
    ),
    ...closedNames
      .filter((name) => !decidedNames.includes(name))
      .map((name) =>
        formatBreach(
          'rule 2',
          'scripts/rules/package-rules.mjs',
          `closedTypes names ${name}, but ${PROGRAM_PACKAGE_NAME} exports no enum and no struct of public fields ` +
            'alone by that name: take it out',
        ),
      ),
  ];
};

// The packages whose README shows only code that their tests run.
const testedReadmePackageNames = ['sqlite'];

const rustBlockPattern = /^ *```rust\b[^\n]*\n(?<code>[^]*?)^ *```$/gmu;

const removeBlankSpace = (text) =>
{
  return text.replaceAll(/\s+/gu, '');
};

const findReadmeBreaches = (packageName, files) =>
{
  const path = `packages/${packageName}/README.md`;
  const readme = files.find((file) => file.path === path)?.text ?? '';
  const testFolderPath = `tests/${packageName}/`;
  const testTexts = files
    .filter((file) => file.path.startsWith(testFolderPath))
    .map((file) => removeBlankSpace(file.text));

  return Array.from(readme.matchAll(rustBlockPattern))
    .filter((block) => !testTexts.some((text) => text.includes(removeBlankSpace(block.groups.code))))
    .map((block) =>
      formatBreach('readme', formatPlace(path, readme, block.index), `no file of ${testFolderPath} holds this example`),
    );
};

const findPackageBreaches = (params) =>
{
  const folderPath = `packages/${params.packageName}`;
  const rootPath = `${folderPath}/src/lib.rt`;
  const manifestPath = `${folderPath}/rattlebell.json`;
  const rootBreaches = params.files.some((file) => file.path === rootPath)
    ? []
    : [formatBreach('rule 1', rootPath, 'the root of the package does not exist')];

  if (params.manifest === null)
  {
    return [...rootBreaches, formatBreach('manifest', manifestPath, 'the file is missing or no JSON object')];
  }

  return [
    ...rootBreaches,
    ...findManifestBreaches(manifestPath, params.manifest),
    ...findTableBreaches(params.packageName, params.manifest, params.tableRows),
    ...(params.packageName === PROGRAM_PACKAGE_NAME ? findGrowthBreaches(params.files, closedTypes) : []),
  ];
};

// files are those below packages/ and tests/, each { path, text } with the path from the root of the repository.
// manifests holds one { packageName, manifest } for each name that findPackageNames gives, with null for a manifest that
// is missing or no object.
export const findRuleBreaches = (params) =>
{
  const tableRows = parsePackageTable(params.readme);
  const searches = {
    code: [...sourceSearches, buildHiddenModuleSearch(params.files)],
    proof: [...proofSearches, ...params.manifests.map((entry) => buildForeignPartSearch(entry.packageName))],
  };

  return [
    ...Object.entries(packageModules).flatMap(([packageName, modules]) => findCycleBreaches(packageName, modules)),
    ...params.files.flatMap((file) => findFileBreaches(file, searches)),
    ...testedReadmePackageNames.flatMap((packageName) => findReadmeBreaches(packageName, params.files)),
    ...params.manifests.flatMap((entry) =>
      findPackageBreaches({
        packageName: entry.packageName,
        manifest: entry.manifest,
        files: params.files,
        tableRows: tableRows,
      }),
    ),
  ];
};
