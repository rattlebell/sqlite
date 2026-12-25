// The rules of CONTRIBUTING.md that no compiler holds, and the column "Builds on" of the README.

import { findNestedBlockEnd } from '../text/nested-block.mjs';
import { parseMarkdownTable } from './markdown-table.mjs';

const UNCONFINED_FILE_PATH = 'packages/sqlite_vfs/src/linux.rt';
const PROOF_FILE_PATH = 'packages/sqlite_vfs/proofs/Lib.antt';
const SCHEMA_READING_FILE_PATH = 'packages/sqlite_schema/src/reading.rt';
const CRATE_NAME_PREFIX = 'rattlebell__';
const TABLE_NAME_PREFIX = 'sqlite_';

// bell leaves copies of the sources of a package and of its siblings in a folder .rattlebell of the package.
export const isWrittenByBell = (path) =>
{
  return path.split('/').includes('.rattlebell');
};

// The first token of Rattle at a place, as compiler/syntax/src/scan.rt of the language reads it. A word is read whole,
// so the r of a longer name starts no raw string. A quote that closes nothing, as in a lifetime, is a token alone.
const rawStringPattern = /\b(?:r|br|cr)(?<hashes>#*)"[^]*?"\k<hashes>/u;
const stringPattern = /"(?:[^"\\]|\\[^])*"/u;
const characterPattern = /'(?:\\[^](?:[^'\\]|\\[^])*|[^'\\])'/u;
const literalSource = [rawStringPattern, stringPattern, characterPattern].map((pattern) => pattern.source).join('|');
const tokenPattern = new RegExp(
  `(?<comment>//[^\\n]*)|(?<blockStart>/\\*)|(?<literal>${literalSource})|\\w+|[^]`,
  'uy',
);

// Line breaks stay, so a place keeps its line.
const blankText = (text) =>
{
  return text.replaceAll(/[^\n]/gu, ' ');
};

// Block comments nest.
const blockCommentMarks = { pattern: /\/\*|\*\//gu, opening: '/*' };

// A literal keeps its first and its last character, so it does not vanish from between two words.
export const blankCommentsAndLiterals = (source) =>
{
  const parts = [];
  let index = 0;

  while (index < source.length)
  {
    tokenPattern.lastIndex = index;
    const token = tokenPattern.exec(source);
    const text = token[0];
    const blockEnd =
      token.groups.blockStart === undefined ? null : findNestedBlockEnd(source, index, blockCommentMarks);

    if (blockEnd !== null)
    {
      parts.push(blankText(source.slice(index, blockEnd)));
      index = blockEnd;
      continue;
    }

    if (token.groups.comment !== undefined)
    {
      parts.push(blankText(text));
    }
    else if (token.groups.literal !== undefined)
    {
      parts.push(`${text[0]}${blankText(text.slice(1, -1))}${text.at(-1)}`);
    }
    else
    {
      parts.push(text);
    }

    index += text.length;
  }

  return parts.join('');
};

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
// name.
const packageModules = {
  sqlite_fts5: [
    { path: 'core::declaration', namedPaths: ['core::quoting'] },
    {
      path: 'core::evaluation',
      namedPaths: [
        ...['core::declaration', 'core::failure', 'core::index', 'core::position', 'core::query', 'core::store'],
        'core::tokenizer',
      ],
    },
    { path: 'core::failure', namedPaths: ['core::store'] },
    {
      path: 'core::index',
      namedPaths: [
        ...['core::declaration', 'core::failure', 'core::numbers', 'core::position', 'core::settings'],
        ...['core::store'],
      ],
    },
    { path: 'core::numbers', namedPaths: [] },
    { path: 'core::position', namedPaths: ['core::numbers'] },
    {
      path: 'core::query',
      namedPaths: ['core::declaration', 'core::position', 'core::quoting', 'core::tokenizer'],
    },
    { path: 'core::quoting', namedPaths: [] },
    { path: 'core::settings', namedPaths: ['core::quoting'] },
    { path: 'core::sizes', namedPaths: ['core::declaration', 'core::numbers'] },
    { path: 'core::store', namedPaths: [] },
    { path: 'core::tokenizer', namedPaths: [] },
    {
      path: 'auxiliary',
      namedPaths: ['core', 'current_match', 'failure', 'locale', 'open_table', 'shadow', 'storage'],
    },
    {
      path: 'current_match',
      namedPaths: ['core', 'failure', 'lent', 'locale', 'open_table', 'shadow', 'storage'],
    },
    {
      path: 'cursor',
      namedPaths: [
        ...['auxiliary', 'core', 'current_match', 'failure', 'locale', 'open_table', 'plan', 'registry', 'shadow'],
        'storage',
      ],
    },
    { path: 'failure', namedPaths: ['core'] },
    { path: 'lent', namedPaths: [] },
    { path: 'locale', namedPaths: ['failure'] },
    {
      path: 'module',
      namedPaths: ['auxiliary', 'core', 'locale', 'plan', 'registry', 'storage', 'table'],
    },
    { path: 'open_table', namedPaths: ['core', 'lent', 'storage'] },
    { path: 'plan', namedPaths: ['core::declaration', 'core::tokenizer'] },
    { path: 'registry', namedPaths: ['auxiliary', 'core', 'current_match', 'locale', 'open_table'] },
    { path: 'shadow', namedPaths: ['core', 'failure'] },
    { path: 'storage', namedPaths: ['core', 'failure', 'locale', 'shadow'] },
    {
      path: 'table',
      namedPaths: ['core', 'cursor', 'failure', 'open_table', 'plan', 'registry', 'storage', 'writer'],
    },
    { path: 'writer', namedPaths: ['core', 'failure', 'locale', 'open_table', 'shadow', 'storage'] },
  ],
  sqlite_planner: [
    { path: 'access', namedPaths: ['cost', 'environment', 'error', 'expression', 'plan'] },
    { path: 'choose', namedPaths: ['access', 'depth', 'environment', 'error', 'expression', 'plan', 'rewrite'] },
    { path: 'cost', namedPaths: [] },
    { path: 'depth', namedPaths: ['error'] },
    { path: 'environment', namedPaths: ['cost', 'error'] },
    { path: 'error', namedPaths: [] },
    { path: 'expression', namedPaths: ['error'] },
    { path: 'plan', namedPaths: ['expression'] },
    { path: 'rewrite', namedPaths: ['error', 'expression'] },
    { path: 'write', namedPaths: ['depth', 'error', 'expression', 'plan'] },
  ],
};

// What a file of sqlite_planner outside of write may name of sqlite_vm: values, and nothing a program is made of.
const plannerVmNames = [
  ...['Affinity', 'BinaryOperator', 'BuildError', 'Comparison', 'ConflictClause', 'ConflictResolution', 'DatabaseId'],
  ...['DatabaseUse', 'TransactionAction', 'UnaryOperator', 'apply_affinity', 'cast'],
];

// The name of sqlite_vm where no such name alone, or list of them, follows: another name, a glob, a path into a module,
// or another name for the package.
const buildOtherVmNamePattern = () =>
{
  const name = `(?:${plannerVmNames.join('|')})\\b`;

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

const isFileOfModule = (path, packageName, modulePath) =>
{
  const fileModule = findFileModule(path);

  return fileModule?.packageName === packageName && fileModule.path === modulePath;
};

const moduleEdgeSearches = Object.entries(packageModules).flatMap(([packageName, modules]) =>
  modules.map((module) =>
  {
    const modulePaths = [module.path, ...module.namedPaths];

    return {
      rule: 'rule 7',
      isSearchedIn: (path) => isFileOfModule(path, packageName, module.path),
      pattern: buildOtherModulePattern(modulePaths),
      formatFault: () => `${module.path} of ${packageName} names crate other than in a path to ${modulePaths.join(', ')}`,
    };
  }),
);

// What no code of the files isSearchedIn takes may hold; formatFault takes the text the pattern found.
const sourceSearches = [
  {
    rule: 'rule 1',
    isSearchedIn: (path) => path !== UNCONFINED_FILE_PATH,
    pattern: /\bunconfined\b/gu,
    formatFault: () => `code outside ${UNCONFINED_FILE_PATH} names unconfined`,
  },
  {
    rule: 'rule 3',
    isSearchedIn: () => true,
    pattern: /\bunsafe\b/gu,
    formatFault: () => 'the code is unsafe',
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
    isSearchedIn: (path) => path.startsWith('packages/'),
    // A path into core, core in a list, and another name for the crate, below which core would not be found.
    pattern: /\brattlebell__\w+\s*(?:as\b|::\s*(?:core\b|\{(?:[^;]*?[\s,{])?(?:core\b|self\s+as\b)))/gu,
    formatFault: () => 'a package reaches the core of another one, which is no part of its API',
  },
  {
    rule: 'rule 7',
    isSearchedIn: (path) => path.startsWith('packages/sqlite_schema/src/') && path !== SCHEMA_READING_FILE_PATH,
    pattern: /\brattlebell__sqlite_btree\b/gu,
    formatFault: () => `a file of sqlite_schema beside ${SCHEMA_READING_FILE_PATH} names rattlebell__sqlite_btree`,
  },
  ...moduleEdgeSearches,
  {
    rule: 'rule 7',
    isSearchedIn: (path) =>
    {
      const fileModule = findFileModule(path);

      return (
        fileModule !== null && packageModules[fileModule.packageName].every((module) => module.path !== fileModule.path)
      );
    },
    // Once, at the start of the file.
    pattern: /^/gu,
    formatFault: () => 'packageModules in scripts/rules/package-rules.mjs lacks the module of this file',
  },
  {
    rule: 'rule 7',
    isSearchedIn: (path) =>
      findFileModule(path)?.packageName === 'sqlite_planner' && !isFileOfModule(path, 'sqlite_planner', 'write'),
    pattern: buildOtherVmNamePattern(),
    formatFault: (crateName) =>
      `a file outside of write names more of ${crateName} than ${plannerVmNames.join(', ')}, each alone or in one list`,
  },
];

// The modules of each package beside its core that work over the types of a sibling, so that they stand outside the core,
// and that its root may show to the tests as it shows the core.
const testedModules = { sqlite_fts5: ['locale', 'plan', 'shadow', 'storage'] };

// At most one breach, at the first place that is no mod line, no pub use line, and not a hidden public module.
const findRootBreaches = (path, code) =>
{
  const hiddenNames = ['core', ...(testedModules[path.split('/')[1]] ?? [])].join('|');
  const allowedLinesPattern = new RegExp(
    `^(?:\\s*(?:mod\\s+\\w+\\s*;|#\\[doc\\(hidden\\)\\]\\s*pub\\s+mod\\s+(?:${hiddenNames})\\s*;` +
      '|pub\\s+use\\s[\\w\\s:{},*]+;))*\\s*',
    'u',
  );
  const allowedLines = allowedLinesPattern.exec(code)[0];

  if (allowedLines.length === code.length)
  {
    return [];
  }

  return [
    formatBreach(
      'rule 1',
      formatPlace(path, code, allowedLines.length),
      'the root holds more than doc comments, mod lines, and pub use lines',
    ),
  ];
};

const findSourceBreaches = (file) =>
{
  const code = blankCommentsAndLiterals(file.text);
  const searchBreaches = sourceSearches
    .filter((search) => search.isSearchedIn(file.path))
    .flatMap((search) =>
      Array.from(code.matchAll(search.pattern), (match) =>
        formatBreach(search.rule, formatPlace(file.path, code, match.index), search.formatFault(match[0])),
      ),
    );

  return [
    ...(/^packages\/[^/]+\/src\/lib\.rt$/u.test(file.path) ? findRootBreaches(file.path, code) : []),
    ...searchBreaches,
  ];
};

const findFileBreaches = (file) =>
{
  if (file.path.endsWith('.rt'))
  {
    return findSourceBreaches(file);
  }

  if (file.path.endsWith('.rs'))
  {
    return [formatBreach('rule 1', file.path, 'a .rs file is in the Rust dialect without naming it: end its name in .rt')];
  }

  if (file.path.endsWith('.antt') && file.path !== PROOF_FILE_PATH)
  {
    return [formatBreach('rule 5', file.path, `a proof file beside ${PROOF_FILE_PATH}`)];
  }

  return [];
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
  ];
};

// files are those below packages/, each { path, text } with the path from the root of the repository. manifests holds
// one { packageName, manifest } for each folder in packages/, with null for a manifest that is missing or no object.
export const findRuleBreaches = (params) =>
{
  const tableRows = parsePackageTable(params.readme);

  return [
    ...params.files.flatMap(findFileBreaches),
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
