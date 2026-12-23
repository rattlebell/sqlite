// The rules of CONTRIBUTING.md that no compiler holds, and the column "Builds on" of the README.

const UNCONFINED_FILE_PATH = 'packages/sqlite_vfs/src/linux.rt';
const PROOF_FILE_PATH = 'packages/sqlite_vfs/proofs/Lib.antt';
const CORE_DEPENDENCY = 'rattlebell__sqlite_format';
const CRATE_NAME_PREFIX = 'rattlebell__';
const TABLE_NAME_PREFIX = 'sqlite_';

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

// Block comments nest. null for one that never closes.
const findBlockCommentEnd = (source, start) =>
{
  let depth = 0;

  for (const mark of source.slice(start).matchAll(/\/\*|\*\//gu))
  {
    depth += mark[0] === '/*' ? 1 : -1;

    if (depth === 0)
    {
      return start + mark.index + mark[0].length;
    }
  }

  return null;
};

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
    const blockEnd = token.groups.blockStart === undefined ? null : findBlockCommentEnd(source, index);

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

const findPatternBreaches = (params) =>
{
  return Array.from(params.code.matchAll(params.pattern), (match) =>
    formatBreach(params.rule, formatPlace(params.path, params.code, match.index), params.fault),
  );
};

// At most one breach, at the first place that is neither a mod line nor a pub use line.
const findRootBreaches = (path, code) =>
{
  const allowedLines = /^(?:\s*(?:mod\s+\w+\s*;|pub\s+use\s[\w\s:{},*]+;))*\s*/u.exec(code)[0];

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

const isCoreFile = (path) =>
{
  return /^packages\/[^/]+\/src\/core(?:\.rt$|\/)/u.test(path);
};

const findCoreBreaches = (path, code) =>
{
  const superBreaches = findPatternBreaches({
    rule: 'rule 7',
    path: path,
    code: code,
    pattern: /\bsuper\b/gu,
    fault: 'a core file writes super: write the path from crate::core::, and pub(crate) for pub(super)',
  });

  const crateBreaches = Array.from(
    code.matchAll(/\bpub\s*\(\s*crate\s*\)|\bcrate\s*::\s*core\s*::|(?<refused>\bcrate\b)/gu),
  )
    .filter((match) => match.groups.refused !== undefined)
    .map((match) =>
      formatBreach(
        'rule 7',
        formatPlace(path, code, match.index),
        'a core file names crate other than in a path that starts with crate::core::',
      ),
    );

  const packageBreaches = Array.from(code.matchAll(/\brattlebell__\w+/gu))
    .filter((match) => match[0] !== CORE_DEPENDENCY)
    .map((match) =>
      formatBreach(
        'rule 7',
        formatPlace(path, code, match.index),
        `a core file names the package ${match[0]}, not ${CORE_DEPENDENCY} alone`,
      ),
    );

  return [...superBreaches, ...crateBreaches, ...packageBreaches];
};

const findSourceBreaches = (file) =>
{
  const code = blankCommentsAndLiterals(file.text);
  const unconfinedBreaches = findPatternBreaches({
    rule: 'rule 1',
    path: file.path,
    code: code,
    pattern: /\bunconfined\b/gu,
    fault: `code outside ${UNCONFINED_FILE_PATH} names unconfined`,
  });

  return [
    ...(file.path === UNCONFINED_FILE_PATH ? [] : unconfinedBreaches),
    ...(/^packages\/[^/]+\/src\/lib\.rt$/u.test(file.path) ? findRootBreaches(file.path, code) : []),
    ...findPatternBreaches({
      rule: 'rule 3',
      path: file.path,
      code: code,
      pattern: /\bunsafe\b/gu,
      fault: 'the code is unsafe',
    }),
    ...(isCoreFile(file.path) ? findCoreBreaches(file.path, code) : []),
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

const parseTableCells = (line) =>
{
  return line
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
};

// The rows of the table whose header names the columns "Package" and "Builds on", each with the crate names of its
// cell. Empty for a text without that table.
export const parsePackageTable = (readme) =>
{
  const lines = readme.split('\n');
  const headerIndex = lines.findIndex((line) =>
  {
    const cells = parseTableCells(line);

    return cells.includes('Package') && cells.includes('Builds on');
  });

  if (headerIndex === -1)
  {
    return [];
  }

  const header = parseTableCells(lines[headerIndex]);
  const linesBelowHeader = lines.slice(headerIndex + 1);
  const endIndex = linesBelowHeader.findIndex((line) => !line.startsWith('|'));
  // The first line below the header is the rule that parts it from the rows.
  const rowLines = linesBelowHeader.slice(1, endIndex === -1 ? undefined : endIndex);

  return rowLines.map((line) =>
  {
    const cells = parseTableCells(line);
    const buildsOn = cells[header.indexOf('Builds on')];

    return {
      packageName: cells[header.indexOf('Package')].replaceAll('`', ''),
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
