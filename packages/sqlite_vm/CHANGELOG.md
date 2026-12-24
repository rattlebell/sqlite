# Changelog

What changed for a user of `rattlebell__sqlite_vm` in each release, the newest first.

## 0.3.0

### Breaking changes

- give the message of SQLite for every failure (#24)
  - `CallError::text` is an `Option<String>`: `None` for an error that `?` turns into a `CallError`, where it was what
    the error prints. The new `CallError::message` gives what to show: the text, or without one, that of SQLite.

### Features

- add Bloom filters (#20)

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
