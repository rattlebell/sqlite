# @rattlebell/sqlite_schema

The schema of a [SQLite 3](https://sqlite.org/schematab.html) database in memory for Rattle: what its CREATE texts
define, what each name of a statement means against it, and what a statement that changes it has to do. A statement or a
schema that SQLite refuses is an `Err` with the message of SQLite, never a panic.

**An error can hold names and text of the statement and of the schema**, exactly where the message of SQLite does, such
as in `no such column: x`. Treat it as you treat the statement and the schema, which can hold personal data.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

## License

Apache License 2.0, see [LICENSE](LICENSE).
