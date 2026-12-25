# @rattlebell/sqlite

SQLite 3 for a program in Rattle, with no C. **This package is not finished**: it has the values, the rows, the
settings, and the errors of a connection, and no connection yet.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

## API

- `Settings` says where a database is and how a connection uses it. `Settings::default()` is a database in memory with
  the defaults of the library of SQLite. `Settings::hardened()` is for a file or for SQL that nobody vouches for:
  defensive mode, a schema that is not trusted, no string in double quotes, and `Limits::high_security()`.
  `Settings::from_uri("file:shop.db?mode=ro")` takes a path or a URI.
- `DatabasePlace` is a file, memory, or a temporary file, and `JournalMode` is how a database keeps its transactions
  whole.
- `Flags` says which `Flag` is on, one for each switch by which a PRAGMA or `sqlite3_db_config` changes what SQL means.
- `Limits` says how large a statement, a schema, a value, and a result may be. A limit of SQLite counts at most as its
  default, as for `sqlite3_limit`.
- `Parameters` are the values that a call gives to its statement: `()`, a tuple of 1 to 16 values, `&[Value]`,
  `Vec<Value>`, `[Value; N]`, or `Named`, whose values go by names such as `:title` or `?3`. Each parameter needs a
  value and each value a parameter, where SQLite takes NULL for one that is missing.
- `Row` gives the value of a column by `get(name)` or `get_at(number)` as any type that is `FromValue`, and `Column` its
  name and its declared type. No read loses a part of a value: an integer beyond the type, a real for an integer, and a
  text that is not UTF-8 for a `String` are each `ColumnFault::WrongType`.
- `Error` has a `kind()` that a program acts on, the `code()` of SQLite, a `message()`, and an `offset()` into the
  statement.

The types of the packages below that these name are here too, such as `Value`, `ConstraintKind`, and `Vfs`.

**The message of an error can hold what a row, an argument, or a path holds**, so mind where it goes. `Display` and
`Debug` of `Error` show its kind and its code alone. `Debug` of `Row`, `ParameterList`, and `Named` shows no value, and
that of `DatabasePlace` no path.

Every public type has the lawful `Eq`, `Ord`, and `Hash`, but for these: `Row`, `ParameterList`, and `Named` hold
values, which can be a real, and `Settings` holds a time zone and a file system.

## URIs

The form is that of [SQLite](https://sqlite.org/uri.html), with its messages. A parameter that this package cannot
follow is refused, since a program would miss it in silence: `immutable=1`, `nolock=1`, `psow=0`, `modeof`, and `vfs`,
in whose place `Settings::vfs` takes a file system. `cache=shared` changes nothing, since each connection has a cache of
its own.

## License

Apache License 2.0, see [LICENSE](LICENSE).
