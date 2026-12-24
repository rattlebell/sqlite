# Changelog

What changed for a user of `rattlebell__sqlite_functions` in each release, the newest first.

## 0.2.1

### Features

- let another package put a text into the encoding of a database (#21)

## 0.2.0

### Breaking changes

- build on `rattlebell__sqlite_vm` 0.2.0 (#16)
  - A function fails with the `CallError` of `sqlite_vm`, in place of a `FunctionError`.
  - A function is a closure without a name, so `ScalarForms` and `Implementation` hold an `Arc<ScalarFunction>`, an
    `Arc<AggregateFunction>`, or an `Arc<WindowFunction>` of `sqlite_vm`.
  - The name stands in the definition alone: `FunctionDefinition::new` takes it as its first argument,
    `Implementation::Inline` holds the `InlineFunction` alone, and `DefinitionError::NamesDiffer` is gone.
  - `Trust` is the type of `sqlite_vm`, which this package exports under the name it had.

### Features

- let another package define built-in functions (#17)

## 0.1.0

### Features

- add the package rattlebell__sqlite_functions (#15)
