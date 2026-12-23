# @rattlebell/sqlite_syntax

The [SQL dialect of SQLite 3](https://sqlite.org/lang.html) for Rattle: the tokenizer, the parser, and a typed syntax
tree that prints back to SQL. It does no IO and knows no schema. A text SQLite refuses for its words is an `Err` with
the message of SQLite, never a panic.

**An error can hold text of the statement**, exactly where the message of SQLite does, such as the token in
`near "x": syntax error`. A statement can hold personal data, so treat the text of an error like the statement itself: a
log that may not hold the one may not hold the other. Every other package of this repository keeps content out of its
errors.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

## Example

```rust
use rattlebell__sqlite_syntax::{parse, Limit, ParseSettings, StatementKind};

let text = b"SELECT a+1 total FROM t WHERE b=?; DELETE FROM t";
let settings = ParseSettings::default();
let first = parse(text, &settings).unwrap();
let statement = first.statement.unwrap();
assert_eq!(statement.to_sql().to_string(), "SELECT a + 1 AS total FROM t WHERE b = ?");
assert_eq!(statement.parameters.count, 1);

let second = parse(&text[first.tail..], &settings).unwrap();
assert!(matches!(second.statement.unwrap().kind, StatementKind::Delete(_)));

let error = parse(b"SELECT a FORM t x", &settings).unwrap_err();
assert_eq!(error.to_string(), "near \"t\": syntax error");
assert_eq!(error.offset, Some(14));

let mut settings = ParseSettings::default();
settings.limits.set(Limit::ExpressionDepth, 2);
let error = parse(b"SELECT 1 + 2 + 3", &settings).unwrap_err();
assert_eq!(error.to_string(), "Expression tree is too large (maximum depth 2)");
```

## API

`parse(text: &[u8], settings: &ParseSettings) -> Result<Parsed, ParseError>` takes the first statement of a text, as
`sqlite3_prepare_v2` does. `Parsed` holds:

- `statement: Option<Statement>`, `None` where nothing but blanks, comments, and semicolons is left;
- `schema_text: Option<Text>`, for a CREATE statement what the column `sql` of the schema table holds;
- `tail: usize`, where the next statement begins. To read a whole text, parse `text[tail..]` until `statement` is
  `None`.

`ParseSettings` holds `limits: Limits` and `source: TextSource`:

- `Limits::set(limit, value)` and `get(limit)` are those of `sqlite3_limit` that count while SQLite parses, each with
  the default of SQLite, above which none goes: `StatementLength`, `Columns`, `ExpressionDepth`, `ParserDepth`,
  `CompoundTerms`, `FunctionArguments`, and `ParameterNumber`.
- `TextSource::StoredSchema` is for the texts of a schema table, in which SQLite takes what it refuses from a caller.

`ParseError { kind: ParseErrorKind, offset: Option<usize> }`: its `Display` is the message of SQLite, and `offset` is
the byte `sqlite3_error_offset` gives, `None` where that gives -1.

The tree:

- `Statement { explain, kind, parameters, span }`. `StatementKind` has a variant per statement.
  `Statement::to_sql() -> Text` prints it.
- `Select`, `Insert`, `Update`, `Delete`, `CreateTable`, `CreateIndex`, `CreateView`, `CreateTrigger`,
  `CreateVirtualTable`, `DropObject`, and `AlterTable` hold a statement each, with the types of their parts beside them.
  What a step of a trigger shares with a statement is a part of both: `InsertTarget`, `InsertQuery`, `UpdateChange`, and
  `DeleteChange`.
- `Expression { kind: ExpressionKind, span }`. Parentheses are not in the tree: the operands say how it is grouped.
- `Name` holds a name without its quotes, how it was quoted, and where it stands. SQLite takes a name in double quotes
  that matches no column for a string, and only the schema can tell. `Name::quoted(text)` makes a new one, such as for a
  rename.
- `Parameters { count, names }` answers what `sqlite3_bind_parameter_count` and `sqlite3_bind_parameter_name` do. SQLite
  numbers a parameter by the place it comes first at, and the tree holds that number.
- `Span { start, end }` is a range of bytes in the text given to `parse`, not in one it was cut from.
- `Text` holds bytes without a NUL, UTF-8 as a rule, and `Verbatim` a part that SQLite keeps as it was written.

`tokens(text: &[u8]) -> Tokens` gives every token of a text, blanks and comments among them, each a
`Token { kind: TokenKind, span }`. `is_complete(text: &[u8]) -> bool` is `sqlite3_complete`: whether a text ends with a
whole statement.

Every public type but the iterator `Tokens` has the lawful `Eq`, `Ord`, and `Hash`. Two trees are equal only where their
spans are.

## What parse refuses

`parse` refuses a construct for its words alone, where a rule of the grammar of SQLite or the function that rule calls
does, and for the limits. What a name or an expression means, and how the parts of a whole definition fit together, is
left to `sqlite_schema`.

These are its messages, with `…` where a text of the statement or a number stands. SQLite gives some of them for a
second reason too, which needs a schema or a whole definition, so `parse` takes such a statement.
`scripts/check-against-sqlite.sh` reads the table and holds `parse` against it.

| Message                                                                                        | What `parse` takes and SQLite refuses in the same words            |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `near "…": syntax error`                                                                       |                                                                    |
| `incomplete input`                                                                             |                                                                    |
| `unrecognized token: "…"`                                                                      |                                                                    |
| `ORDER BY clause should come after … not before`                                               |                                                                    |
| `LIMIT clause should come after … not before`                                                  |                                                                    |
| `unknown join type: …`                                                                         |                                                                    |
| `a JOIN clause is required before …`                                                           |                                                                    |
| `… columns assigned … values`                                                                  | a subquery with more or fewer columns than are assigned            |
| `IN(...) element has … - expected …`                                                           |                                                                    |
| `unsupported frame specification`                                                              |                                                                    |
| `DISTINCT is not supported for window functions`                                               |                                                                    |
| `ORDER BY may not be used with non-aggregate …()`                                              | ORDER BY in the arguments of a function that is no aggregate       |
| `unknown table option: …`                                                                      |                                                                    |
| `syntax error after column name "…"`                                                           |                                                                    |
| `error in generated column "…"`                                                                | a generated column that has a DEFAULT                              |
| `foreign key on … should reference only one column of table …`                                 |                                                                    |
| `number of columns in foreign key does not match the number of columns in the referenced table` |                                                                    |
| `unsupported use of NULLS …`                                                                   |                                                                    |
| `temporary trigger may not have qualified name`                                                |                                                                    |
| `the … clause is not allowed on UPDATE or DELETE statements within triggers`                   |                                                                    |
| `cannot use RETURNING in a trigger`                                                            |                                                                    |
| `string or blob too big`                                                                       |                                                                    |
| `Expression tree is too large (maximum depth …)`                                               | an expression that grows past the limit once its names are known   |
| `Recursion limit`                                                                              |                                                                    |
| `too many terms in compound SELECT`                                                            | rows of VALUES that are not constant, which SQLite counts too      |
| `too many columns on …`                                                                        | CREATE TABLE … AS SELECT with too many columns                     |
| `too many columns in set list`                                                                 |                                                                    |
| `too many columns in index`                                                                    |                                                                    |
| `too many terms in ORDER BY clause`                                                            | the ORDER BY of a query                                            |
| `too many FROM clause terms, max: …`                                                           | a query that SQLite merges with its subqueries                     |
| `too many arguments on function …`                                                             |                                                                    |
| `variable number must be between ?1 and ?…`                                                    |                                                                    |
| `too many SQL variables`                                                                       |                                                                    |

One message is not of SQLite: `statement nests too deep: the tree holds at most 4000 levels of expressions`, the kind
`TreeTooDeep`. SQLite takes such a statement, which stacks thousands of expressions through clauses that reset the
height it holds to its limit. The bound keeps the tree from overflowing the stack of whoever walks it, and no setting
changes it.

Taken here and refused by SQLite in other words, so due in `sqlite_schema`: two primary keys or none where one is due,
AUTOINCREMENT on what is no `INTEGER PRIMARY KEY`, two columns or two common tables of one name, a column with both
DEFAULT and AS, a DEFAULT that is not constant, the types of a STRICT table, a table of generated columns alone, an
expression in PRIMARY KEY or UNIQUE, a parameter in a view or a trigger, a qualified name for a TEMP table or inside a
trigger, too many steps of a trigger, reserved names, unknown windows, rows of VALUES of different lengths, and a row
value where one value is due.

## Assumptions and limits

- The parser runs on the tables Lemon, the parser generator of SQLite, makes from its `parse.y`, so it takes what the
  grammar of SQLite takes. The dialect is that of a build with the default options: no ORDER BY or LIMIT behind UPDATE
  and DELETE, and no WITHIN GROUP.
- The work grows with the length of the statement alone. Neither parsing nor printing, comparing, cloning, or dropping a
  tree overflows a stack of 8 MB, whatever the text and the limits are. The deepest trees need less than 4 MB of it.
- `to_sql` prints a tree that `parse` made, or one with names exchanged by `Name::quoted`. What it prints parses to the
  same tree but for the spans. For a tree built another way that is not promised, such as one with a row value of one
  expression.
- The tree holds what is written, and drops only what means nothing to SQLite: parentheses, comments, RECURSIVE, ALL
  before the arguments of a function, MATCH and ON INSERT of a foreign key, a constraint name no constraint follows, and
  the star in `count(*)`, which SQLite calls without arguments.
- SQLite computes a few forms while it parses: `0 AND x`, `x IN ()`, `x IN (1)`, `1 IS NULL`, and constant rows of
  VALUES. The tree keeps them, and the height of an expression counts them as written. So a statement within a few
  levels of the limit on the depth can be refused here and taken by SQLite, or the other way round. SQLite never looks
  up the names in what it computed away, so whoever resolves the names of a tree has to skip them there too.
- SQLite looks up some names while it still parses a definition. Of two faults in one statement it may report the other
  one.
- A DEFAULT and a CHECK hold their expression and the place of its text, which SQLite shows in messages and pragmas. A
  tree that `to_sql` printed has to be parsed again for new places.

## License

Apache License 2.0, see [LICENSE](LICENSE).
