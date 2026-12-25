# Changelog

What changed for a user of `rattlebell__sqlite_vm` in each release, the newest first.

## 0.3.0

### Breaking changes

- give the message of SQLite for every failure (#24)
  - `CallError::text` is an `Option<String>`: `None` for an error that `?` turns into a `CallError`, where it was what
    the error prints. The new `CallError::message` gives what to show: the text, or without one, that of SQLite.
- find misplaced index entries, pin cursors, and fail by a constraint of no kind (#29)
  - `IndexSource::Stored` takes an `IndexColumn` for each column of its key in place of a `KeyColumn`: that as `order`,
    and with `is_computed` whether the column is an expression or a virtual column.
  - `Instruction::DeleteKey` has the new field `may_be_missing`. With `false` it does what it did.
  - `ConstraintKind` has the new variant `Unspecified`.
- clear a stored tree without a cursor (#32)
  - `Instruction::Clear` has the field `cursor` alone: `count` and `is_counted` are gone. `Instruction::Count` before it
    gives the number of entries, and the new `Instruction::ClearTree` clears a stored tree whose rows count as changes.

### Features

- add Bloom filters (#20)
- find misplaced index entries, pin cursors, and fail by a constraint of no kind (#29)
  - `Instruction::DeleteKey` finds the entry of a row also where a computed column of the index has another value in it
    than the row gives now. Its key has a value for each column of such an index, which `build` checks. As in SQLite,
    this holds for the first 64 columns of the key, and not for a UNIQUE index whose key is known to be never NULL: a
    program declares that one without a computed column, and deletes from it by the key without the rowid.
  - `Instruction::DeleteKey` with `may_be_missing` passes over an entry that is not there, as SQLite does under
    `PRAGMA writable_schema`.
  - `Instruction::PinCursor` keeps the tree of a cursor from a change through any other one until
    `Instruction::UnpinCursor`. Such a change fails with the new `VmError::TreePinned`, `SQLITE_CONSTRAINT_PINNED`.
  - `ConstraintKind::Unspecified` is the bare `SQLITE_CONSTRAINT`, with the message `constraint failed`.
  - `RoutineBuilder::filling_cursor` gives a cursor for entries that come in the order of their index, whose pages it
    leaves full.
- clear a stored tree without a cursor (#32)
  - `Instruction::ClearTree` takes every entry out of the tree at a `Root`, as `OP_Clear` does. `Instruction::Clear`
    stays for the tree of a cursor.

### Fixes

- give the message of SQLite for every failure (#24)
  - A statement that fails with an error alone has the message that SQLite prints for its code, such as `database is
    locked` or `constraint failed`. The error itself still says what happened, but for `VmError::Failed`, which knows no
    more and prints `SQL logic error` too.
  - A virtual table whose constructor fails with an error and no text of its own gets `vtable constructor failed: ` with
    its name.

## 0.2.0

### Breaking changes

- run virtual tables (#16)
  - `FunctionError` and `FunctionErrorKind` are gone: a function and a virtual table fail with a `CallError`, which holds
    a `VmError` and the text.
  - `ScalarFunction`, `AggregateFunction`, and `WindowFunction` are the types of closures in place of traits, held as
    `Arc<ScalarFunction>` and so on. The name of a function is the first argument of `RoutineBuilder::scalar_call` and
    `RoutineBuilder::accumulator`.
  - `WindowAccumulator` has a `step` and a `finish` of its own and is no `Accumulator` any more. Its `finish` gives the
    `value` where an implementation writes none.
  - `FunctionContext::new` takes the `StatementMemory` in place of the time of the step.
  - `Instruction::SetNullRow` and `Condition::OnNullRow` take a `JoinCursor`, which every cursor of a tree turns into.
  - `OtherStatements` is gone. `Instruction::RequireNoOther` has no operand and counts every other statement, and
    `Instruction::RequireNoWriter` counts those that change the tree it names.
  - `VmError`, `Instruction`, and `BuildFault` are `#[non_exhaustive]`.

## 0.1.0

### Features

- add the package rattlebell__sqlite_vm (#8)
