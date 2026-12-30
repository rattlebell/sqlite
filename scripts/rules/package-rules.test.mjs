import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findCycleBreaches, findGrowthBreaches, findRuleBreaches, parsePackageTable } from './package-rules.mjs';

const buildReadme = (rows) =>
{
  return [
    '# sqlite',
    '',
    '| Package | What it holds | Builds on | State |',
    '| ------- | ------------- | --------- | ----- |',
    ...rows,
    '',
    '| Path | What it holds |',
    '| ---- | ------------- |',
    '| `tests` | the test program |',
  ].join('\n');
};

const readme = buildReadme([
  '| `sqlite_pager` | page cache | vfs, format | planned |',
  '| `sqlite_vfs` | files | none | planned |',
]);

const pagerDependencies = { rattlebell__sqlite_format: {}, rattlebell__sqlite_vfs: {} };

// The breaches of the package sqlite_pager, which keeps every rule but for what a case gives.
const findPagerBreaches = (params) =>
{
  const files = [{ path: 'packages/sqlite_pager/src/lib.rt', text: 'mod core;\n' }, ...(params.files ?? [])];

  return findRuleBreaches({
    files: files,
    manifests: [
      { packageName: 'sqlite_pager', manifest: { dependencies: pagerDependencies, ...params.manifestKeys } },
    ],
    readme: readme,
  });
};

const searchRoot = {
  path: 'packages/sqlite_fts5/src/lib.rt',
  text: '#[doc(hidden)]\npub mod core;\nmod cursor;\n#[doc(hidden)]\npub mod storage;\n',
};

// The breaches of one file beside sqlite_pager and the root of sqlite_fts5, which both keep every rule.
const findSourceBreaches = (path, text) =>
{
  return findPagerBreaches({ files: [searchRoot, { path: path, text: text }] });
};

const rootPath = 'packages/sqlite_vfs/src/lib.rt';
const modulePath = 'packages/sqlite_pager/src/pager.rt';
const corePath = 'packages/sqlite_pager/src/core/journal.rt';
const coreModulePath = 'packages/sqlite_pager/src/core.rt';
const coreFolderModulePath = 'packages/sqlite_pager/src/core/mod.rt';
const plannerRootPath = 'packages/sqlite_planner/src/lib.rt';
const plannerAccessPath = 'packages/sqlite_planner/src/access/terms.rt';
const plannerChoosePath = 'packages/sqlite_planner/src/choose/select.rt';
const plannerPlanModulePath = 'packages/sqlite_planner/src/plan.rt';
const plannerPlanPath = 'packages/sqlite_planner/src/plan/loops.rt';
const plannerWritePath = 'packages/sqlite_planner/src/write/loops.rt';
const plannerUnknownPath = 'packages/sqlite_planner/src/helpers/loops.rt';
const publicRowPath = 'packages/sqlite/src/row.rt';
const publicSettingsPath = 'packages/sqlite/src/settings.rt';
const publicRootPath = 'packages/sqlite/src/lib.rt';
const searchCorePath = 'packages/sqlite_fts5/src/core.rt';
const searchSettingsPath = 'packages/sqlite_fts5/src/core/settings.rt';
const searchQueryPath = 'packages/sqlite_fts5/src/core/query/parser.rt';
const searchUnknownPath = 'packages/sqlite_fts5/src/core/helpers.rt';
const specPath = 'packages/sqlite_pager/specs/Journal.antt';
const specExportsPath = 'packages/sqlite_pager/specs/Lib.antt';
const lemmaPath = 'packages/sqlite_pager/lemmas/Laws.antt';
const proofPath = 'packages/sqlite_pager/proofs/Invariants.antt';

describe('findRuleBreaches of a source file', () =>
{
  const refusedCases = [
    { name: 'an attribute over lines', path: modulePath, text: '#[\n  unconfined\n]', rule: 'rule 1', line: 2 },
    { name: 'a ] before the word', path: modulePath, text: '#[a([b]), unconfined]', rule: 'rule 1', line: 1 },
    { name: 'an unsafe block', path: modulePath, text: '/* a\n */ unsafe { b() }', rule: 'rule 3', line: 2 },
    { name: 'unsafe after a quote literal', path: modulePath, text: `'"'; unsafe {} '"'`, rule: 'rule 3', line: 1 },
    { name: 'a type of the crate root', path: corePath, text: 'use crate::Pager;', rule: 'rule 7', line: 1 },
    { name: 'a module outside core', path: corePath, text: '\nuse crate::pager::Page;', rule: 'rule 7', line: 2 },
    { name: 'a module named core_io', path: corePath, text: 'use crate::core_io::A;', rule: 'rule 7', line: 1 },
    { name: 'a list after crate', path: corePath, text: 'use crate::{core::a, pager};', rule: 'rule 7', line: 1 },
    { name: 'a glob after crate', path: corePath, text: 'use crate::*;', rule: 'rule 7', line: 1 },
    { name: 'another name for crate', path: corePath, text: 'use crate as root;', rule: 'rule 7', line: 1 },
    { name: 'crate in a public field', path: corePath, text: 'struct A(pub (crate::B, u8));', rule: 'rule 7', line: 1 },
    { name: 'super', path: corePath, text: 'use super::journal::A;', rule: 'rule 7', line: 1 },
    { name: 'pub(super)', path: corePath, text: 'pub(super) fn a() {}', rule: 'rule 7', line: 1 },
    { name: 'super in core.rt', path: coreModulePath, text: 'use super::pager;', rule: 'rule 7', line: 1 },
    { name: 'super in core/mod.rt', path: coreFolderModulePath, text: 'use super::pager;', rule: 'rule 7', line: 1 },
    { name: 'another package', path: corePath, text: 'use rattlebell__sqlite_vfs::Vfs;', rule: 'rule 7', line: 1 },
    { name: 'the core of a sibling', path: modulePath, text: '\nuse rattlebell__a::core::b;', rule: 'rule 7', line: 2 },
    { name: 'that core in a list', path: modulePath, text: 'use rattlebell__a::{B,\n core::c};', rule: 'rule 7', line: 1 },
    ...[
      { name: 'a hidden module of a sibling', text: '\nuse rattlebell__sqlite_fts5::storage::A;', line: 2 },
      { name: 'that module in a list', text: 'use rattlebell__sqlite_fts5::{Fts5, storage::A};', line: 1 },
      { name: 'that module at the end of a path', text: 'use rattlebell__sqlite_fts5::storage;', line: 1 },
    ].map((testCase) => ({ ...testCase, path: modulePath, rule: 'rule 7' })),
    { name: 'another name for a sibling', path: modulePath, text: 'use rattlebell__a as b;', rule: 'rule 7', line: 1 },
    { name: 'that name in a list', path: modulePath, text: 'use rattlebell__a::{self as b};', rule: 'rule 7', line: 1 },
    { name: 'every name of a sibling', path: modulePath, text: 'use rattlebell__a::*;', rule: 'rule 7', line: 1 },
    { name: 'every name in a list', path: modulePath, text: 'use rattlebell__a::{B, *};', rule: 'rule 7', line: 1 },
    { name: 'every name in a root', path: rootPath, text: 'pub use rattlebell__a::*;', rule: 'rule 7', line: 1 },
    { name: 'the writer in a plan', path: plannerPlanPath, text: '\nuse crate::write::A;', rule: 'rule 7', line: 2 },
    { name: 'the writer in plan.rt', path: plannerPlanModulePath, text: 'use crate::write::A;', rule: 'rule 7', line: 1 },
    { name: 'a list of the planner', path: plannerPlanPath, text: 'use crate::{error::A};', rule: 'rule 7', line: 1 },
    { name: 'super in the planner', path: plannerPlanPath, text: 'use super::write::A;', rule: 'rule 7', line: 1 },
    ...[
      { name: 'a condition of the machine', text: '\nuse rattlebell__sqlite_vm::Condition;', line: 2 },
      { name: 'one over several lines', text: 'use rattlebell__sqlite_vm::{\n  Affinity,\n  Condition,\n};', line: 1 },
      { name: 'one in a nested list', text: 'use {\n  std::A, rattlebell__sqlite_vm::{cast, Root}};', line: 2 },
      { name: 'one in a list of its own', text: 'use rattlebell__sqlite_vm::{Affinity, {Condition}};', line: 1 },
      { name: 'one by its full path', text: 'struct A(\nrattlebell__sqlite_vm::Program);', line: 2 },
      { name: 'a longer name than one allowed', text: 'use rattlebell__sqlite_vm::Comparisons;', line: 1 },
    ].map((testCase) => ({ ...testCase, path: plannerPlanPath, rule: 'rule 7' })),
    ...[
      { name: 'the question to a virtual table outside of access', text: 'use rattlebell__sqlite_vm::IndexQuestion;' },
      { name: 'its handle in a choice', text: 'use rattlebell__sqlite_vm::{Affinity, VirtualTable};' },
    ].map((testCase) => ({ ...testCase, path: plannerChoosePath, rule: 'rule 7', line: 1 })),
    { name: 'an unknown module', path: plannerUnknownPath, text: 'use crate::error::A;', rule: 'rule 7', line: 1 },
    { name: 'a wrong edge in core', path: searchSettingsPath, text: 'use crate::core::query::A;', rule: 'rule 7', line: 1 },
    { name: 'a list of core modules', path: searchQueryPath, text: 'use crate::core::{store::A};', rule: 'rule 7', line: 1 },
    { name: 'super below core', path: searchQueryPath, text: 'use super::A;', rule: 'rule 7', line: 1 },
    { name: 'an unknown core module', path: searchUnknownPath, text: 'fn a() {}', rule: 'rule 7', line: 1 },
    ...[
      { name: 'a public module that the documents show', text: 'mod error;\npub mod core;', line: 2 },
      { name: 'a dialect in a root', text: '//! Files.\n#![dialect(Rust)]\nmod error;', line: 2 },
      { name: 'a function in a root', text: 'mod error;\n\npub fn a() {}', line: 3 },
      { name: 'a private use in a root', text: 'mod error;\nuse error::A;', line: 2 },
      { name: 'a module with a body in a root', text: 'mod error {}', line: 1 },
      { name: 'the mark of a total package behind another line', text: 'mod error;\n#![total]', line: 2 },
      { name: 'an import of a contract in a root', text: 'mod error;\nghost { from std.List use map };', line: 2 },
    ].map((testCase) => ({ ...testCase, path: rootPath, rule: 'rule 1' })),
    { name: 'the settings in a row', path: publicRowPath, text: 'use crate::settings::A;', rule: 'rule 7', line: 1 },
    { name: 'a machine in settings', path: publicSettingsPath, text: '\nstruct A(Machine);', rule: 'rule 7', line: 2 },
    { name: 'a machine in the root', path: publicRootPath, text: 'pub use b::Machine;', rule: 'rule 7', line: 1 },
    ...['tests/sqlite/src/sessions/calls.rt', 'tests/src/interop/vm.rt'].map((path) => ({
      name: `the dialect in the submodule ${path}`,
      path: path,
      text: '//! Calls.\n#![dialect(Rust)]',
      rule: 'rule 4',
      line: 2,
    })),
    ...[
      { name: 'an axiom in a proof', path: proofPath, text: '-- A.\naxiom pub wrong : ⊥', line: 2 },
      { name: 'an axiom in a spec', path: specPath, text: 'unfoldable axiom a : ℕ', line: 1 },
      { name: 'an import of axioms', path: lemmaPath, text: '\nfrom Prim.Axiom use a', line: 2 },
      { name: 'a hole', path: lemmaPath, text: 'a : ℕ\na = ?', line: 2 },
      { name: 'a hole with a name', path: proofPath, text: 'a = (?rest)', line: 1 },
      { name: 'a hole with a candidate', path: proofPath, text: 'a = {! b !}', line: 1 },
      { name: 'a hole in a contract', path: modulePath, text: 'fn a()\n    ensures { ? }\n{ b()?; }', line: 2 },
      { name: 'an axiom in an import', path: modulePath, text: 'ghost { from Prim.Axiom use a };', line: 1 },
      { name: 'a hole in a proof of a body', path: modulePath, text: 'fn a() {\n    prove! { ? }\n}', line: 2 },
      { name: 'a hole whose name starts with a digit', path: proofPath, text: 'a = ?1a', line: 1 },
      ...[
        { name: 'the module of the axioms by its name', text: 'from Prim use Axiom.lem' },
        { name: 'that module later in a list', text: 'from Prim use ⊥, Axiom.lem' },
        { name: 'that module on an indented line', text: 'from Prim use\n  ⊥,\n\n  Axiom' },
        { name: 'that module behind the levels of a path', text: 'from Prim {𝓁} use Axiom.lem' },
        { name: 'that module in braces', text: 'use Prim.{Axiom.lem}' },
        { name: 'that module between marks', text: 'from Prim.«Axiom» use lem' },
      ].map((testCase) => ({ ...testCase, path: proofPath, line: 1 })),
      ...[
        { name: 'all specs of a sibling', text: 'use Rattle.rattlebell__b.specs' },
        { name: 'all specs of a sibling by another name', text: 'use Rattle.rattlebell__b.specs as specs' },
        { name: 'all lemmas in a list', text: 'from Rattle.rattlebell__b.specs use Lemmas' },
        {
          name: 'a lemma that can change on an indented line',
          text: 'from Rattle.rattlebell__b.specs use A,\n  Lemmas.Pages.a',
        },
        { name: 'a glob of the specs', text: 'from Rattle.rattlebell__b.specs use *' },
        { name: 'a glob at the end of a path', text: 'use Rattle.rattlebell__b.specs.*' },
        { name: 'a list in braces', text: 'use Rattle.rattlebell__b.specs.{Lemmas.Pages.a}' },
        { name: 'a sibling without a part', text: 'from Rattle use rattlebell__b' },
        { name: 'the proofs of a sibling between marks', text: 'a = Rattle.«rattlebell__b».proofs.X' },
        { name: 'the lemmas between marks in a path', text: 'a = Rattle.rattlebell__b.specs.«Lemmas».Pages' },
        { name: 'the lemmas between marks in a list', text: 'from Rattle.rattlebell__b.specs use «Lemmas»' },
      ].map((testCase) => ({ ...testCase, path: proofPath, line: 1 })),
      ...[
        { name: 'a requires of a public function', text: 'pub fn a(b: [u8; 2])\n    requires { c }\n{ d }', line: 2 },
        { name: 'one with a star and a name', text: 'pub fn a() requires* b { c } { d }', line: 1 },
        { name: 'one behind another clause', text: 'pub fn a()\n  ensures { b }\n  requires { c }\n{ d }', line: 3 },
        { name: 'one behind a letter of two places', text: 'pub fn a() ensures { 𝓁 } requires { c } { d }', line: 1 },
        { name: 'one of a constant function', text: 'pub const fn a() requires { b } { c }', line: 1 },
        { name: 'one of an async function', text: 'pub async fn a() requires { b } { c }', line: 1 },
        { name: 'one of a method', text: 'impl A {\n    pub fn b(self) requires { c } { d }\n}', line: 2 },
      ].map((testCase) => ({ ...testCase, path: modulePath })),
      ...[
        { name: 'the proofs of a sibling', part: 'crate.proofs.Pages' },
        { name: 'the open goals of a sibling', part: 'crate.needs' },
        { name: 'the lemmas of a sibling that can change', part: 'specs.Lemmas.Pages' },
        { name: 'all lemmas of a sibling', part: 'specs.Lemmas' },
      ].map(({ name, part }) => ({
        name: name,
        path: proofPath,
        text: `\nfrom Rattle.rattlebell__sqlite_vfs.${part} use a`,
        line: 2,
      })),
      {
        name: 'the proofs of a sibling in a contract',
        path: modulePath,
        text: 'ghost { from Rattle.rattlebell__a.crate.proofs.B use c };',
        line: 1,
      },
      { name: 'a word in the exports of the specs', path: specExportsPath, text: 'pub mod A\n\nb : ℕ\nb = 1', line: 3 },
      { name: 'a private import there', path: specExportsPath, text: 'from std.List use map', line: 1 },
      { name: 'a module with a body there', path: specExportsPath, text: 'pub mod _ where\n  a : ℕ', line: 2 },
    ].map((testCase) => ({ ...testCase, rule: 'rule 5' })),
  ];

  for (const testCase of refusedCases)
  {
    it(`refuses ${testCase.name}`, () =>
    {
      const breaches = findSourceBreaches(testCase.path, testCase.text);

      assert.equal(breaches.length, 1);
      assert.ok(breaches[0].startsWith(`${testCase.rule}: ${testCase.path}:${testCase.line}: `), breaches[0]);
    });
  }

  it('gives a breach for each super of a list', () =>
  {
    assert.equal(findSourceBreaches(corePath, 'use super::{super::pager};').length, 2);
  });

  const acceptedCases = [
    {
      name: 'comments that name the words of the rules',
      path: corePath,
      text: '//! No unsafe, unconfined; the super-journal of rattlebell__sqlite_vfs, a crate.\n/* super */ fn a() {}',
    },
    { name: 'strings that name them', path: corePath, text: 'const A: &str = "unsafe unconfined super crate::pager";' },
    { name: 'longer names', path: corePath, text: 'fn unsafe_count(super_journal: u8, unconfined_a: u8) {}' },
    { name: 'a path below crate::core', path: corePath, text: 'use crate::core::journal::{A, B};' },
    { name: 'a path broken over lines', path: corePath, text: 'use crate::\n    core::journal::A;' },
    { name: 'pub(crate)', path: corePath, text: 'pub(crate) fn a() {}' },
    { name: 'sqlite_format in core', path: corePath, text: 'use rattlebell__sqlite_format::Header;' },
    { name: 'super and crate outside core', path: modulePath, text: 'use super::a;\nuse crate::b;' },
    { name: 'the core of std beside a sibling', path: modulePath, text: 'use rattlebell__a::{B, Score};\nuse core::cmp;' },
    { name: 'the core of a package in the tests', path: 'tests/a/src/lib.rt', text: 'use rattlebell__a::core::b;' },
    {
      name: 'a hidden module of a package in the tests',
      path: 'tests/a/src/lib.rt',
      text: 'use rattlebell__sqlite_fts5::storage::A;\nuse rattlebell__sqlite_fts5::{Fts5, storage::B};',
    },
    {
      name: 'doc comments, mod lines, and pub use lines in a root, one of them over lines',
      path: rootPath,
      text: '//! Files.\n\nmod error;\nmod traits;\n\npub use error::A;\npub use traits::{\n    B,\n    C,\n};\n',
    },
    {
      name: 'public modules that the documents hide',
      path: rootPath,
      text: '//! Files.\n\n#[doc(hidden)]\npub mod core;\nmod error;\n#[doc(hidden)]\npub mod plan;\n',
    },
    { name: 'the root of the planner', path: plannerRootPath, text: 'mod write;\npub use write::A;' },
    {
      name: 'a module of the planner that names itself and one of its row',
      path: plannerAccessPath,
      text: 'use crate::plan::A;\nuse crate::access::terms::B;\npub(crate) struct C;',
    },
    {
      name: 'the values of the machine in a plan',
      path: plannerPlanPath,
      text: 'use rattlebell__sqlite_vm::{\n  cast,\n  Affinity,\n};\nfn a(b: rattlebell__sqlite_vm::Comparison) {}',
    },
    {
      name: 'the question to a virtual table in the choice of a way',
      path: plannerAccessPath,
      text: 'use rattlebell__sqlite_vm::{IndexConstraint, IndexQuestion, PlanAnswer, VirtualTable};',
    },
    {
      name: 'an instruction in the writer of the planner',
      path: plannerWritePath,
      text: 'use crate::plan::loops::A;\nuse rattlebell__sqlite_vm::{Instruction, Label};',
    },
    {
      name: 'a module of a core that names itself and one of its row',
      path: searchQueryPath,
      text: 'use crate::core::position::A;\nuse crate::core::\n  query::B;',
    },
    {
      name: 'the settings of the machine and one of its row in the public settings',
      path: publicSettingsPath,
      text: 'use crate::uri::Uri;\nuse rattlebell__sqlite_vm::MachineSettings;',
    },
    { name: 'the modules of a core', path: searchCorePath, text: 'pub mod position;\npub mod query;' },
    ...['sqlite/src/connection.rt', 'sqlite_vfs/src/linux.rt'].map((path) => ({
      name: `the unconfined file ${path}`,
      path: `packages/${path}`,
      text: '#[unconfined]\nfn a() {}',
    })),
    { name: 'the mark of a total package', path: rootPath, text: '//! Files.\n\n#![total]\n\nmod error;' },
    {
      name: 'a contract in a core that names the specs of a sibling',
      path: corePath,
      text: 'ghost { from Rattle.rattlebell__sqlite_vfs.specs.ByteRange use IsRange };\nfn a() ensures { b } {}',
    },
    {
      name: 'a contract in the planner that names the specs of the machine',
      path: plannerPlanPath,
      text: 'ghost { use Rattle.rattlebell__sqlite_vm.specs.Program as program };',
    },
    {
      name: 'a proof that names what a sibling offers, and every part of its own package',
      path: proofPath,
      text: [
        'from Rattle.rattlebell__sqlite_vfs.specs use byte_range',
        'from Rattle.rattlebell__sqlite_vfs.specs.Lemmas.Laws use a',
        'from Rattle.rattlebell__sqlite_vfs.types use core-byte_range-ByteRange',
        'from Rattle.rattlebell__sqlite_pager.crate.needs use b',
        'from Rattle.rattlebell__sqlite_pager.specs.Lemmas.Pages use c',
      ].join('\n'),
    },
    {
      name: 'a proof whose comments, texts, and longer names hold an axiom and a hole',
      path: proofPath,
      text: '-- No axiom?\n{- ? -}\na = no-axiom "?" «axiom» get_elem? axioms',
    },
    {
      name: 'a contract whose comment and whose name between marks hold them',
      path: modulePath,
      text: 'fn a()\n    ensures {\n        -- needs no axiom ?\n        «axiom» b\n    }\n{ c }',
    },
    { name: 'what a goal prints for a term and for a level', path: proofPath, text: 'a = f ?12 (?ℓ3)' },
    { name: 'other names of Prim', path: proofPath, text: 'from Prim use ⊥,\n  Native\n\nAxiom : ℕ' },
    ...[
      { name: 'a spec of a sibling by another name', text: 'use Rattle.rattlebell__b.specs.ByteRange as byte_range' },
      { name: 'a list of specs with an operator', text: 'from Rattle.rattlebell__b.specs use A, ◌*◌,\n  B' },
      { name: 'a list of specs on an indented line', text: 'from Rattle.rattlebell__b.specs use\n  A' },
      { name: 'a list that ends before a word Lemmas', text: 'from Rattle.rattlebell__b.specs use A\n\nLemmas : ℕ' },
      { name: 'the specs with the levels of a path', text: 'from Rattle.rattlebell__b.specs {𝓁} use A' },
      { name: 'the laws of a sibling by another name', text: 'use Rattle.rattlebell__b.specs.Lemmas.Laws as laws' },
      { name: 'the laws of a sibling in a list', text: 'from Rattle.rattlebell__b.specs use A, Lemmas.Laws' },
      { name: 'a type of a sibling', text: 'a : Rattle.rattlebell__b.types.x-T' },
      { name: 'the proofs of the package itself', text: 'use Rattle.rattlebell__sqlite_pager.proofs.{A, Lemmas}' },
    ].map((testCase) => ({ ...testCase, path: proofPath })),
    ...[
      { name: 'a requires of a function for the crate', text: 'pub(crate) fn a() requires { b } { c }' },
      { name: 'a requires of a private function', text: 'pub fn a() { b }\nfn c() requires { d } { e }' },
      {
        name: 'a requires of a closure in a public function',
        text: 'pub fn a() ensures { b } {\n    let c = |d: u8| requires { e } { d };\n}',
      },
    ].map((testCase) => ({ ...testCase, path: modulePath })),
    {
      name: 'a requires of a public function of the tests',
      path: 'tests/a/src/lib.rt',
      text: 'pub fn a() requires { b } { c }',
    },
    {
      name: 'export lines of the specs, one of them over lines',
      path: specExportsPath,
      text: '-- One file per module.\npub mod A\n\npub from A use\n    b,\n    c\npub use A as a\n',
    },
    { name: 'a word in the spec of a module', path: specPath, text: 'from std.List use map\n\na : ℕ\na = 1' },
    { name: 'the dialect in the root of a test crate', path: 'tests/sqlite/src/lib.rt', text: '#![dialect(Rust)]' },
    { name: 'the dialect in the test program', path: 'tests/src/main.rt', text: '#![dialect(Rust)]' },
    { name: 'another dialect in a submodule', path: 'tests/support/src/lawful.rt', text: '#![dialect(Rattle)]' },
  ];

  for (const testCase of acceptedCases)
  {
    it(`accepts ${testCase.name}`, () =>
    {
      assert.deepEqual(findSourceBreaches(testCase.path, testCase.text), []);
    });
  }

  const refusedFiles = [
    { path: 'packages/sqlite_pager/Lib.antt', rule: 'rule 5' },
    { path: 'packages/sqlite_pager/src/Journal.antt', rule: 'rule 5' },
    { path: 'tests/sqlite_pager/proofs/Lib.antt', rule: 'rule 5' },
    { path: 'packages/sqlite_pager/src/pager.rs', rule: 'rule 1' },
  ];

  for (const refusedFile of refusedFiles)
  {
    it(`refuses the file ${refusedFile.path}`, () =>
    {
      const breaches = findSourceBreaches(refusedFile.path, '');

      assert.equal(breaches.length, 1);
      assert.ok(breaches[0].startsWith(`${refusedFile.rule}: ${refusedFile.path}: `), breaches[0]);
    });
  }
});

describe('findRuleBreaches of the examples in a README', () =>
{
  const example = 'fn a() -> u8 {\n    1\n}';
  const exampleReadme = `# a\n\n- b:\n\n  \`\`\`rust\n  ${example.replaceAll('\n', '\n  ')}\n  \`\`\`\n\n\`\`\`sh\nls\n\`\`\`\n`;

  const findExampleBreaches = (testPath, testText) =>
  {
    return findPagerBreaches({
      files: [
        { path: 'packages/sqlite/README.md', text: exampleReadme },
        { path: testPath, text: testText },
      ],
    });
  };

  it('accepts one that a test of the package holds, whatever its blank space', () =>
  {
    assert.deepEqual(findExampleBreaches('tests/sqlite/src/readme.rt', `use b;\n\n${example}\n\nfn c() {}\n`), []);
  });

  const refusedCases = [
    { name: 'one that differs', path: 'tests/sqlite/src/readme.rt', text: example.replace('1', '2') },
    { name: 'one that the tests of another package hold', path: 'tests/sqlite_vfs/src/readme.rt', text: example },
  ];

  for (const testCase of refusedCases)
  {
    it(`refuses ${testCase.name}`, () =>
    {
      assert.deepEqual(findExampleBreaches(testCase.path, testCase.text), [
        'readme: packages/sqlite/README.md:5: no file of tests/sqlite/ holds this example',
      ]);
    });
  }
});

describe('findCycleBreaches', () =>
{
  it('refuses a cycle through the name core with its path', () =>
  {
    const modules = { table: ['core'], 'core::store': [], 'core::query': ['core::store', 'plan'], plan: ['core'] };

    assert.deepEqual(findCycleBreaches('sqlite_a', modules), [
      'rule 7: scripts/rules/package-rules.mjs: the rows of sqlite_a in packageModules form the cycle ' +
        'core::query -> plan -> core::query',
    ]);
  });

  it('accepts a module that several rows name', () =>
  {
    assert.deepEqual(findCycleBreaches('sqlite_a', { table: ['plan', 'error'], plan: ['error'], error: [] }), []);
  });
});

describe('findGrowthBreaches', () =>
{
  const errorPath = 'packages/sqlite_vfs/src/error.rt';

  // The breaches of a root that exports one type of sqlite_vfs, whose definition a case gives.
  const findTypeBreaches = (definition, closedNames, exported = 'A') =>
  {
    return findGrowthBreaches(
      [
        { path: publicRootPath, text: `mod row;\npub use rattlebell__sqlite_vfs::{\n    ${exported},\n};\n` },
        { path: errorPath, text: definition },
      ],
      { 'what a program fills in': closedNames },
    );
  };

  const acceptedCases = [
    { name: 'a marked enum', definition: '#[non_exhaustive]\n/// A.\n#[derive(Eq)]\npub enum A {}', closedNames: [] },
    { name: 'a marked struct', definition: '#[non_exhaustive]\npub struct A { pub b: u8 }', closedNames: [] },
    { name: 'a listed enum', definition: 'pub enum A { B }', closedNames: ['A'] },
    {
      name: 'a listed struct whose types hold commas and arrows',
      definition: "pub struct A<'a> { pub b: Map<u8, (u8, u8)>, /* c */ pub d: &'a dyn Fn(u8) -> u8, }",
      closedNames: ['A'],
    },
    { name: 'a listed tuple struct', definition: 'pub struct A(pub (u8, u8), pub u8);', closedNames: ['A'] },
    {
      name: 'a listed struct with an invariant',
      definition: 'pub struct A { pub b: u8, ghost is_small: { b < 9, c }, }',
      closedNames: ['A'],
    },
    { name: 'a struct with a private field', definition: 'pub struct A { pub b: u8, c: Vec<u8> }', closedNames: [] },
    { name: 'a field for the crate', definition: 'pub struct A { pub b: u8, pub(crate) c: u8 }', closedNames: [] },
    { name: 'a unit struct', definition: 'pub struct A;', closedNames: [] },
    { name: 'a trait', definition: 'pub trait A { fn b(); }', closedNames: [] },
    { name: 'a type that is not exported', definition: 'pub trait A {}\npub enum B { C }', closedNames: [] },
    { name: 'a type listed by another name', definition: 'pub enum A { B }', closedNames: ['C'], exported: 'A as C' },
    {
      name: 'a listed struct with an arrow in its generics',
      definition: 'pub struct A<F: Fn(u8) -> u8> { pub f: F }',
      closedNames: ['A'],
    },
    {
      name: 'a listed struct with an arrow in its where clause',
      definition: 'pub struct A<F> where F: Fn(u8) -> u8 { pub f: F }',
      closedNames: ['A'],
    },
    {
      name: 'a listed tuple struct with a where clause behind its fields',
      definition: 'pub struct A<F>(pub F, pub u8) where F: Fn(u8) -> u8;',
      closedNames: ['A'],
    },
    {
      name: 'a listed struct with an array type in its where clause',
      definition: 'pub struct A<T> where T: Into<[u8; 4]> { pub f: T }',
      closedNames: ['A'],
    },
    {
      name: 'a struct with a private field behind an arrow in its generics',
      definition: 'pub struct A<F: Fn(u8) -> u8> { f: F }',
      closedNames: [],
    },
  ];

  for (const testCase of acceptedCases)
  {
    it(`accepts ${testCase.name}`, () =>
    {
      assert.deepEqual(findTypeBreaches(testCase.definition, testCase.closedNames, testCase.exported), []);
    });
  }

  const refusedCases = [
    {
      name: 'an enum that is neither marked nor listed',
      definition: '\npub enum A { B }',
      closedNames: [],
      breach: `rule 2: ${errorPath}:2: nothing says whether A, which sqlite exports, can grow: `,
    },
    {
      name: 'a struct that is neither',
      definition: 'pub struct A { #[doc(hidden)] pub b: u8 }',
      closedNames: [],
      breach: `rule 2: ${errorPath}:1: nothing says whether A, which sqlite exports, can grow: `,
    },
    {
      name: 'a type that is both',
      definition: '#[non_exhaustive]\npub enum A { B }',
      closedNames: ['A'],
      breach: `rule 2: ${errorPath}:2: A is #[non_exhaustive] and stands in closedTypes `,
    },
    {
      name: 'a listed name that is exported no more',
      definition: '#[non_exhaustive]\npub enum A { B }',
      closedNames: ['C'],
      breach: 'rule 2: scripts/rules/package-rules.mjs: closedTypes names C, ',
    },
    {
      name: 'a listed struct that got a private field',
      definition: 'pub struct A { pub b: u8, c: u8 }',
      closedNames: ['A'],
      breach: 'rule 2: scripts/rules/package-rules.mjs: closedTypes names A, ',
    },
    {
      name: 'an export whose definition is not in its package',
      definition: 'pub use b::A;',
      closedNames: [],
      breach: `rule 2: ${publicRootPath}:2: no file of sqlite_vfs defines A: `,
    },
    {
      name: 'a struct with an arrow in its generics',
      definition: 'pub struct A<F: Fn(u8) -> u8> { pub f: F }',
      closedNames: [],
      breach: `rule 2: ${errorPath}:1: nothing says whether A, which sqlite exports, can grow: `,
    },
    {
      name: 'a struct with an arrow in its where clause',
      definition: 'pub struct A<F> where F: Fn(u8) -> u8 { pub f: F }',
      closedNames: [],
      breach: `rule 2: ${errorPath}:1: nothing says whether A, which sqlite exports, can grow: `,
    },
    {
      name: 'a struct with a tuple in its generics',
      definition: 'pub struct A<T: Into<(u8, u8)>> { pub f: T }',
      closedNames: [],
      breach: `rule 2: ${errorPath}:1: nothing says whether A, which sqlite exports, can grow: `,
    },
  ];

  for (const testCase of refusedCases)
  {
    it(`refuses ${testCase.name}`, () =>
    {
      const breaches = findTypeBreaches(testCase.definition, testCase.closedNames);

      assert.equal(breaches.length, 1);
      assert.ok(breaches[0].startsWith(testCase.breach), breaches[0]);
    });
  }

  it('looks for a type of a module in the package itself', () =>
  {
    const files = [
      { path: publicRootPath, text: 'mod row;\npub use crate::row::A;\npub use row::B;' },
      { path: publicRowPath, text: 'pub enum A { C }\npub enum B { C }' },
    ];

    assert.equal(findGrowthBreaches(files, {}).length, 2);
    assert.deepEqual(findGrowthBreaches(files, { 'the format of the file': ['A', 'B'] }), []);
  });
});

describe('findRuleBreaches of a manifest', () =>
{
  it('refuses a package without a root', () =>
  {
    const breaches = findRuleBreaches({
      files: [],
      manifests: [{ packageName: 'sqlite_vfs', manifest: {} }],
      readme: readme,
    });

    assert.deepEqual(breaches, [`rule 1: ${rootPath}: the root of the package does not exist`]);
  });

  const refusedCases = [
    { name: 'root', manifestKeys: { root: 'src/main.rt' }, rule: 'rule 1' },
    { name: 'unsafeDependencies', manifestKeys: { unsafeDependencies: { rattlebell__hex: {} } }, rule: 'rule 3' },
    { name: 'proof', manifestKeys: { proof: {} }, rule: 'rule 5' },
    { name: 'minimumReleaseAgeExclude', manifestKeys: { minimumReleaseAgeExclude: [] }, rule: 'rule 6' },
  ];

  for (const testCase of refusedCases)
  {
    it(`refuses the key ${testCase.name}`, () =>
    {
      assert.deepEqual(findPagerBreaches({ manifestKeys: testCase.manifestKeys }), [
        `${testCase.rule}: packages/sqlite_pager/rattlebell.json: the manifest has the key ${testCase.name}`,
      ]);
    });
  }

  it('refuses a dependency from outside the repository, also against the table', () =>
  {
    const breaches = findPagerBreaches({
      manifestKeys: { dependencies: { ...pagerDependencies, rattlebell__hex: {} } },
    });

    assert.deepEqual(breaches.map((breach) => breach.split(':')[0]), ['rule 3', 'table']);
  });

  it('refuses a manifest that could not be read', () =>
  {
    const breaches = findRuleBreaches({
      files: [{ path: 'packages/sqlite_vfs/src/lib.rt', text: '' }],
      manifests: [{ packageName: 'sqlite_vfs', manifest: null }],
      readme: readme,
    });

    assert.deepEqual(breaches, [
      'manifest: packages/sqlite_vfs/rattlebell.json: the file is missing or no JSON object',
    ]);
  });
});

describe('findRuleBreaches of the table', () =>
{
  it('accepts the dependencies of the cell in any order', () =>
  {
    assert.deepEqual(findPagerBreaches({}), []);
  });

  const refusedCases = [
    { name: 'a dependency the cell lacks', dependencies: { ...pagerDependencies, rattlebell__sqlite_wal: {} } },
    { name: 'a cell with a name the manifest lacks', dependencies: { rattlebell__sqlite_vfs: {} } },
    { name: 'a manifest without dependencies', dependencies: undefined },
  ];

  for (const testCase of refusedCases)
  {
    it(`refuses ${testCase.name}`, () =>
    {
      const breaches = findPagerBreaches({ manifestKeys: { dependencies: testCase.dependencies } });

      assert.equal(breaches.length, 1);
      assert.ok(breaches[0].startsWith('table: README.md: sqlite_pager builds on '), breaches[0]);
    });
  }

  it('refuses a package without a row', () =>
  {
    const breaches = findRuleBreaches({
      files: [{ path: 'packages/sqlite_wal/src/lib.rt', text: '' }],
      manifests: [{ packageName: 'sqlite_wal', manifest: {} }],
      readme: readme,
    });

    assert.deepEqual(breaches, ['table: README.md: packages/sqlite_wal has no row in "The parts of the port"']);
  });

  it('gives no breach without a package', () =>
  {
    assert.deepEqual(findRuleBreaches({ files: [], manifests: [], readme: readme }), []);
  });
});

describe('parsePackageTable', () =>
{
  it('reads the rows of the table with the column alone', () =>
  {
    assert.deepEqual(parsePackageTable(readme), [
      { packageName: 'sqlite_pager', dependencies: ['rattlebell__sqlite_vfs', 'rattlebell__sqlite_format'] },
      { packageName: 'sqlite_vfs', dependencies: [] },
    ]);
  });

  it('reads no row from a text without the table', () =>
  {
    assert.deepEqual(parsePackageTable('# sqlite\n'), []);
  });
});
