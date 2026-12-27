# Changelog

What changed for a user of `rattlebell__sqlite_syntax` in each release, the newest first.

## 0.2.0

### Breaking changes

- let a module declare its table by SQL (#69)
  - `TextSource` has the new variant `ModuleDeclaration`, and `ParseErrorKind` has `GeneratedModuleColumn`.
  - `Direction` is gone. An order goes by the `SortDirection` of `sqlite_format`, which has the same variants.
- leave a RETURNING in a trigger with IF NOT EXISTS to the schema (#81)
  - `TriggerStepKind::Insert` has the field `returning`. `parse` takes a RETURNING in a statement of a `CREATE TRIGGER IF
    NOT EXISTS`, since SQLite refuses it only where the trigger is not there yet. Whoever knows the schema refuses it
    then, with `ParseErrorKind::ReturningInTrigger`. Without IF NOT EXISTS, and in a stored text, `parse` refuses it as
    before.
- tell a planner what functions over windows need (#107)
  - `FrameExclusion` has the new variant `Unwritten` for a frame without an EXCLUDE, which was `NoOthers`. That one is
    the `EXCLUDE NO OTHERS` that is written there, which the printed text keeps now. To SQLite the two are different
    windows.

### Features

- tell the words of an action, a trigger time, an operator, and a pragma value (#52)
  - `spelling` gives the words of SQL for a `ReferenceAction`, a `TriggerTime`, a `CompoundOperator`, and an
    `ObjectKind`.
  - `PragmaValue::to_text` gives the value of a pragma as one text, without quotes and with its minus.
- let a module declare its table by SQL (#69)
  - `TextSource::ModuleDeclaration` reads the `CREATE TABLE` by which a module declares a virtual table. It refuses
    generated columns, and the tree holds no UNIQUE, no CHECK, and no foreign key, which do nothing there.
  - `TokenKind::is_blank_or_comment` tells the tokens that say nothing to the grammar.

### Performance

- share the bytes of a text between its copies (#33)

## 0.1.0

### Features

- add the package rattlebell__sqlite_syntax (#12)
