# Changelog

What changed for a user of `rattlebell__sqlite_syntax` in each release, the newest first.

## 0.2.0

### Breaking changes

- let a module declare its table by SQL (#68)
  - `TextSource` has the new variant `ModuleDeclaration`, and `ParseErrorKind` has `GeneratedModuleColumn`.

### Features

- tell the words of an action, a trigger time, an operator, and a pragma value (#52)
  - `spelling` gives the words of SQL for a `ReferenceAction`, a `TriggerTime`, a `CompoundOperator`, and an
    `ObjectKind`.
  - `PragmaValue::to_text` gives the value of a pragma as one text, without quotes and with its minus.
- let a module declare its table by SQL (#68)
  - `TextSource::ModuleDeclaration` reads the `CREATE TABLE` by which a module declares a virtual table. It refuses
    generated columns, and the tree holds no UNIQUE, no CHECK, and no foreign key, which do nothing there.
  - `TokenKind::is_blank_or_comment` tells the tokens that say nothing to the grammar.
  - `Direction` and the `SortDirection` of `sqlite_format` turn into each other by `From`.

### Performance

- share the bytes of a text between its copies (#33)

## 0.1.0

### Features

- add the package rattlebell__sqlite_syntax (#12)
