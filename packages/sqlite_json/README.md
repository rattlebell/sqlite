# @rattlebell/sqlite_json

The [JSON functions of SQLite 3](https://sqlite.org/json1.html), for Rattle: every function and operator with its form
for [JSONB](https://sqlite.org/jsonb.html), the aggregates, and `json_each` and `json_tree` as virtual tables. The
functions join the registry of `sqlite_functions`, and the tables are modules of `sqlite_vm`. It parses no SQL and runs
no statement: the planner builds the programs that call them.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

## Example

The functions of a connection, with those of JSON among them:

```rust
use rattlebell__sqlite_functions::{FunctionRegistry, FunctionSettings};
use rattlebell__sqlite_json::{modules, register};

let mut registry = FunctionRegistry::new(FunctionSettings::default());
register(&mut registry);
assert_eq!(registry.find("->>", 2).unwrap().name(), "->>");
let names: Vec<String> = modules().iter().map(|module| module.name().to_string()).collect();
assert_eq!(names, ["json_each", "json_tree", "jsonb_each", "jsonb_tree"]);
```

## API

- `register(&mut FunctionRegistry)` adds every function as one of `Origin::BuiltIn`, the operators `->` and `->>` under
  their own names.
- `modules()` gives the modules of `json_each`, `json_tree`, `jsonb_each`, and `jsonb_tree`. Each has an eponymous table
  alone, which `VirtualTable::eponymous` of `sqlite_vm` makes the handle of. The arguments of the call are its hidden
  columns `json` and `root`.
- `JSON_SUBTYPE` is the subtype of a text that is JSON. A function puts such a text into other JSON as it is, and any
  other text as a string.

## What a caller can rest on

- **JSON goes in as a text or as a blob.** A text is JSON or JSON5 of any form SQLite reads, and ends at its first NUL.
  A number is read as its text. A blob is JSONB where one element fills it, and else the text of JSON as a blob, in the
  encoding of the database. A blob whose first byte is `[`, `{`, or a digit could be either. With a payload of at most 7
  bytes it is JSONB only if it is well-formed as a whole, and with a longer one it always is JSONB if its size fits.
- **JSON goes out as SQLite writes it**: the members in their order, a double key as often as it stands there, and each
  number of JSON with the digits it was written with. JSON5 becomes plain JSON: a number in base 16 one in base 10, an
  infinity `9e999`, and `NaN` the `null` that SQLite makes of it.
- **JSONB is that of SQLite byte by byte**, so each of the two reads what the other wrote. It keeps the digits and
  the escapes of the text: only a value of SQL has the character for an escape, and only a comparison of keys looks
  behind one.
- **A damaged blob** is an error where the walk meets the damage, `malformed JSON`, and not before, as in SQLite, which
  checks a blob only as far as it walks. So `json_type` or `json_extract` can answer for one that `json` refuses. No
  blob makes a function panic or read past its end. `json_valid` with the flag 8 checks the whole of one, and with the
  flag 4 only what tells it from a text.
- **A wrong path** is an error only where the walk comes to the fault: behind a step that finds nothing it stays unseen.
  The error quotes the path, so it can hold content of the database.
- **The rows of a table** come in the order of the JSON, their rowids counted from 0. `id` and `parent` are places in
  the JSONB, which rise but leave gaps. `root` is `$` where the call gives none. Without the JSON, with NULL for it or
  for the root, and with a root that leads nowhere, a table is empty. `value` has the subtype of JSON where it is an
  array or an object, in the tables for JSONB too.
- **A table over a damaged blob** gives the rows before the damage, and then the error `malformed JSON`. The row of the
  damaged element can still come out where the statement does not read its value.
- **The subtype** `JSON_SUBTYPE` is on what `json` and `->` give, and on what `json_extract` gives if it is an array or
  an object. JSONB needs none, and `json_pretty` gives a plain text.
- **The parsed text** stays in the memory of the statement, the four used last, so the next row with the same text does
  not parse it again. `json_valid` and `json_error_position` parse theirs each time.

## Limits

- Arrays and objects nest at most 1000 deep, which is `JSON_MAX_DEPTH`. A text with deeper ones is malformed, and JSONB
  with them, which SQLite can be given but does not make, is the error `JSON nested too deep` where it becomes a text.
  `json_pretty` stops one level before. A path of 1000 steps that all lead somewhere is `JSON path too deep`.
- `FunctionContext::length_limit` binds each value a function gives and what an aggregate gathers. As in SQLite a text
  can fail some bytes before the limit, up to 100 where the package writes a number of its own.
- That limit is also the only bound on what `json_pretty` makes of a damaged blob: SQLite writes some bytes of one again
  and again, so a hundred of them can become megabytes. Set a lower limit for blobs of an unknown origin.
- `json_tree` and `jsonb_tree` go into JSONB of any depth, since the bound of 1000 is one of the text. The walk takes
  linear time, but `value` and `fullkey` are written anew for each row, so over deep JSON a statement that reads them
  takes time and gives bytes that grow with the square of its size, as in SQLite.

## License

Apache License 2.0, see [LICENSE](LICENSE).
