# Changelog

What changed for a user of `rattlebell__sqlite_syntax` in each release, the newest first.

## 0.1.1

### Features

- tell the words of an action, a trigger time, an operator, and a pragma value (#52)
  - `spelling` gives the words of SQL for a `ReferenceAction`, a `TriggerTime`, a `CompoundOperator`, and an
    `ObjectKind`.
  - `PragmaValue::to_text` gives the value of a pragma as one text, without quotes and with its minus.

### Performance

- share the bytes of a text between its copies (#33)

## 0.1.0

### Features

- add the package rattlebell__sqlite_syntax (#12)
