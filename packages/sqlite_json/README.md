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

- **JSON goes in as a text or as a blob.** A text is JSON or JSON5 of any form SQLite reads. A blob is JSONB, or the
  text of JSON as a blob, as SQLite takes it.
- **JSON goes out as SQLite writes it**: the members in their order, a double key as often as it stands there, and each
  number with the digits it was written with. JSON5 becomes plain JSON.
- **JSONB is that of SQLite byte by byte**, so each of the two reads what the other wrote.
- **A damaged blob** is an error where the walk meets the damage, `malformed JSON`, and not before, as in SQLite, which
  checks a blob only as far as it walks. No blob makes a function panic or read past its end. `json_valid` with the
  flag 8 checks the whole of one.
- **The parsed text** stays in the memory of the statement, the four used last, so the next row with the same text does
  not parse it again.

## Limits

- Arrays and objects nest at most 1000 deep, which is `JSON_MAX_DEPTH`. Deeper ones are malformed.
- `FunctionContext::length_limit` binds each value a function gives and what an aggregate gathers.

## License

Apache License 2.0, see [LICENSE](LICENSE).
