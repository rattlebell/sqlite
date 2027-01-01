# @rattlebell/sqlite_syntax

The [SQL dialect of SQLite 3](https://sqlite.org/lang.html) for Rattle: the tokenizer, the parser, and a typed syntax
tree that prints back to SQL. It does no IO and knows no schema. A text SQLite refuses for its words is an `Err` with
the message of SQLite, never a panic.

**An error can hold text of the statement**, exactly where the message of SQLite does, such as the token in
`near "x": syntax error`. A statement can hold personal data, so treat the text of an error like the statement itself: a
log that may not hold the one may not hold the other.

## What is proven

`bell check` proves these claims, which the contracts in `src/text.rt`, `src/settings.rt`, `src/tokens.rt`,
`src/literals.rt`, and `src/complete.rt` state in the words of `specs/`:

- A `Text` never holds a NUL. `Text::new` returns `None` exactly for bytes that hold one, and else a text of exactly
  these bytes, which `as_bytes` returns.
- `eq_ignore_case` answers whether two texts have the same length and at each place the same byte but for the case of A
  to Z. No other byte folds, and the answer is an equivalence.
- No limit in a `Limits` is ever above the default of SQLite. The default holds each of these defaults, `set` changes the
  one limit it names to the smaller of the value and the default, and `get` returns what a limit holds.
- These functions are total: none panics and each ends, so a `#[total]` caller can call them. For `Text::new` that rests
  on the conversion of its argument into bytes, which has to be total too.
- Parts of the tokenizer are total as well and follow the rules of SQLite, written down in `specs/Tokens.antt` and
  `specs/Grammar.antt`, whatever the bytes are. A string, a name between `"` or backticks, and a blob get their kind and
  their length, a comment from `/*` on the place where it ends or `None` while it is open, and a word its keyword, in
  either case of the letters, or the kind of a name. Where the tokenizer looks for a sign, such as `<` or `<<`, the
  longest that stands there counts, and a byte that begins none is illegal. That it looks for one only where no other
  token begins, such as the comment at `--`, is not proven yet. Of a decimal number it is proven how far its digits, its
  fraction, and its exponent reach, and whether they make an integer or a float, not yet what a letter behind them or a
  separator among them makes of the token.
- What the parser reads out of a token that is a blob or a number follows `specs/Literals.antt`. A blob gives the bytes
  that its pairs of digits write. A number gives its form and its digits without the separators, or, exactly where a
  separator lacks a digit on one of its sides, the text that the message of SQLite shows. The digits are proven for a
  token of ASCII, which each number is, though no proof says so yet. Both readings end, and only a token outside of
  the text can make them panic, or, where a blob is due, a token that is none.
- What `is_complete` keeps from one part of a text to the next follows the state table of `sqlite3_complete`, written
  down in `specs/Complete.antt`, for each state and each kind of a part. Of how it splits a text into these parts only
  the end of a comment and of a quoted text is proven, so not yet what it answers.

Not proven: every other public function is partial, so a `#[total]` caller cannot call it yet, and no contract says what
the tokenizer as a whole, `is_complete`, the parser, and the printer return. That holds as well for what `Display` and
`Debug` write.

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
- `TextSource::StoredSchema` is for the texts of a schema table, in which SQLite takes what it refuses from a caller, and
  `TextSource::ModuleDeclaration` for the `CREATE TABLE` by which a module declares its virtual table. A UNIQUE, a CHECK,
  and a foreign key do nothing there, so the tree holds none of them.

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
- `Text` holds bytes without a NUL, UTF-8 as a rule, which its clones share, and `Verbatim` a part that SQLite keeps as it
  was written.
- `spelling()` gives the words of SQL for a `ReferenceAction`, a `TriggerTime`, a `CompoundOperator`, or an `ObjectKind`,
  such as `SET NULL`, and `PragmaValue::to_text()` the value of a pragma as one text, without quotes and with its minus.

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
| `cannot use RETURNING in a trigger`                                                            | a trigger with IF NOT EXISTS that is not there yet                 |
| `string or blob too big`                                                                       |                                                                    |
| `Expression tree is too large (maximum depth …)`                                               | an expression that grows past the limit once its names are known   |
| `Recursion limit`                                                                              |                                                                    |
| `too many terms in compound SELECT`                                                            | rows of VALUES that are not constant or hold a CAST or a COLLATE   |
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

Another message comes under `TextSource::ModuleDeclaration` alone: `virtual tables cannot use computed columns`, the kind
`GeneratedModuleColumn`.

SQLite gives the messages below too while it prepares a statement, and `parse` takes each such statement. So they are due
in `sqlite_schema` and the packages above it. The check fails at a message of SQLite that stands in neither table. Left
out is what only an extension, an authorizer, or a damaged file brings up.

| Message of SQLite alone                                                                          | What decides it                                                          |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `unknown database …`                                                                             | the databases that are attached                                          |
| `no such table: …`                                                                               | the schema, and the common tables in reach                               |
| `no such view: …`                                                                                | the schema                                                               |
| `no such index: …`                                                                               | the schema                                                               |
| `no such trigger: …`                                                                             | the schema                                                               |
| `no such column: …`                                                                              | the columns in reach                                                     |
| `ambiguous column name: …`                                                                       | the columns in reach                                                     |
| `no such collation sequence: …`                                                                  | the collations there are                                                 |
| `no such module: …`                                                                              | the modules there are                                                    |
| `no such function: …`                                                                            | the functions there are                                                  |
| `unknown function: …()`                                                                          | the function a DEFAULT calls, once an INSERT leaves the column out       |
| `'…' is not a function`                                                                          | a table with arguments is no table-valued function                       |
| `too many arguments on …() - max …`                                                              | the columns of a table-valued function                                   |
| `wrong number of arguments to function …()`                                                      | the function                                                             |
| `unsafe use of …`                                                                                | a function or a module that the schema may not use                       |
| `second argument to …() must be a constant between 0.0 and 1.0`                                  | the function                                                             |
| `FILTER may not be used with non-aggregate …()`                                                  | whether the function is an aggregate                                     |
| `FILTER clause may only be used with aggregate window functions`                                 | the function                                                             |
| `…() may not be used as a window function`                                                       | the function                                                             |
| `DISTINCT aggregates must have exactly one argument`                                             | the function                                                             |
| `misuse of aggregate: …()`                                                                       | where the function stands                                                |
| `misuse of … function …()`                                                                       | where the function stands                                                |
| `misuse of aliased aggregate …`                                                                  | where the alias stands                                                   |
| `misuse of aliased window function …`                                                            | where the alias stands                                                   |
| `no such window: …`                                                                              | the windows of the query                                                 |
| `cannot override … of window: …`                                                                 | the window that another one continues                                    |
| `RANGE with offset PRECEDING/FOLLOWING requires one ORDER BY expression`                         | the window with what it continues                                        |
| `RAISE() may only be used within a trigger-program`                                              | where the expression stands                                              |
| `… prohibited in …`                                                                              | what the expression of an index, a CHECK, or a generated column may hold |
| `expressions prohibited in PRIMARY KEY and UNIQUE constraints`                                   | whether each term is a column                                            |
| `parameters are not allowed in views`                                                            | a parameter in a view                                                    |
| `… cannot use variables`                                                                         | a parameter in a trigger                                                 |
| `row value misused`                                                                              | a row value where one value is due, or of another length                 |
| `sub-select returns … columns - expected …`                                                      | the columns of the subquery                                              |
| `hex literal too big: …`                                                                         | the value of the number                                                  |
| `… references tables to its right`                                                               | the order of the tables in FROM                                          |
| `no tables specified`                                                                            | a star without FROM                                                      |
| `a NATURAL join may not have an ON or USING clause`                                              | the clauses of the join                                                  |
| `cannot join using column … - column not present in both tables`                                 | the columns of both tables                                               |
| `ambiguous reference to … in USING()`                                                            | the columns of the tables before                                         |
| `at most … tables in a join`                                                                     | the tables with those of the subqueries merged into the query            |
| `too many RIGHT JOINs`                                                                           | the plan of the query                                                    |
| `no query solution`                                                                              | whether the index of INDEXED BY serves the query                         |
| `VIEWs and/or subqueries nested too deep`                                                        | the views with what they read                                            |
| `all VALUES must have the same number of terms`                                                  | the rows of VALUES                                                       |
| `SELECTs to the left and right of … do not have the same number of result columns`               | the columns of each query                                                |
| `… ORDER BY term does not match any column in the result set`                                    | the columns of a compound                                                |
| `… BY term out of range - should be between 1 and …`                                             | the columns of the query                                                 |
| `too many terms in GROUP BY clause`                                                              | the limit on columns                                                     |
| `too many columns in result set`                                                                 | the limit on columns, with the columns of each star                      |
| `more than … aggregate terms`                                                                    | the limit on columns                                                     |
| `aggregate functions are not allowed in the GROUP BY clause`                                     | the functions                                                            |
| `HAVING clause on a non-aggregate query`                                                         | the functions                                                            |
| `duplicate WITH table name: …`                                                                   | the common tables of one WITH                                            |
| `table … has … values for … columns`                                                             | the columns of a common table                                            |
| `circular reference: …`                                                                          | the common tables that read each other                                   |
| `multiple references to recursive table: …`                                                      | the queries of a recursive table                                         |
| `multiple recursive references: …`                                                               | the queries of a recursive table                                         |
| `recursive reference in a subquery: …`                                                           | the queries of a recursive table                                         |
| `recursive aggregate queries not supported`                                                      | the queries of a recursive table                                         |
| `cannot use window functions in recursive queries`                                               | the queries of a recursive table                                         |
| `too many CTEs`                                                                                  | a limit on the common tables in use                                      |
| `too many references to "…": max 65535`                                                          | how often a table is read                                                |
| `view … is circularly defined`                                                                   | the views that read each other                                           |
| `access to view "…" prohibited`                                                                  | a setting of the connection                                              |
| `expected … columns for '…' but got …`                                                           | the columns a view declares                                              |
| `table … has no column named …`                                                                  | the columns of the table                                                 |
| `table … has … columns but … values were supplied`                                               | the columns of the table                                                 |
| `… values for … columns`                                                                         | the columns the INSERT names                                             |
| `cannot INSERT into generated column "…"`                                                        | the columns of the table                                                 |
| `cannot UPDATE generated column "…"`                                                             | the columns of the table                                                 |
| `…ON CONFLICT clause does not match any PRIMARY KEY or UNIQUE constraint`                        | the indexes of the table                                                 |
| `cannot UPSERT a view`                                                                           | the kind of the table                                                    |
| `UPSERT not implemented for virtual table "…"`                                                   | the kind of the table                                                    |
| `cannot modify … because it is a view`                                                           | the view has no INSTEAD OF trigger                                       |
| `table … may not be modified`                                                                    | a table SQLite keeps for itself, or one of a module that only reads      |
| `target object/alias may not appear in FROM clause: …`                                           | the tables of an UPDATE                                                  |
| `RETURNING may not use "TABLE.*" wildcards`                                                      | a star behind a table in RETURNING                                       |
| `… RETURNING is not available on virtual tables`                                                 | the kind of the table                                                    |
| `foreign key mismatch - "…" referencing "…"`                                                     | the indexes of the parent table                                          |
| `… already exists`                                                                               | the schema                                                               |
| `there is already … named …`                                                                     | the schema                                                               |
| `there is already another table or index with this name: …`                                      | the schema                                                               |
| `object name reserved for internal use: …`                                                       | a name that begins with `sqlite_`                                        |
| `temporary table name must be unqualified`                                                       | a TEMP table with the name of a database                                 |
| `duplicate column name: …`                                                                       | the columns of the table                                                 |
| `table "…" has more than one primary key`                                                        | the constraints of the table                                             |
| `PRIMARY KEY missing on table …`                                                                 | a table WITHOUT ROWID                                                    |
| `AUTOINCREMENT is only allowed on an INTEGER PRIMARY KEY`                                        | the type of the column                                                   |
| `AUTOINCREMENT not allowed on WITHOUT ROWID tables`                                              | the options of the table                                                 |
| `default value of column […] is not constant`                                                    | what a DEFAULT holds                                                     |
| `cannot use DEFAULT on a generated column`                                                       | a column with DEFAULT behind AS                                          |
| `generated columns cannot be part of the PRIMARY KEY`                                            | the columns of the key                                                   |
| `must have at least one non-generated column`                                                    | the columns of the table                                                 |
| `generated column loop on "…"`                                                                   | the generated columns that read each other                               |
| `generated columns nested too deep`                                                              | how many generated columns read one another in a row                     |
| `missing datatype for …`                                                                         | a column of a STRICT table                                               |
| `unknown datatype for …`                                                                         | a column of a STRICT table                                               |
| `unknown column "…" in foreign key definition`                                                   | the columns of the table                                                 |
| `conflicting ON CONFLICT clauses specified`                                                      | two constraints over the same columns                                    |
| `views may not be indexed`                                                                       | the kind of the table                                                    |
| `virtual tables may not be indexed`                                                              | the kind of the table                                                    |
| `table … may not be indexed`                                                                     | a table SQLite keeps for itself                                          |
| `cannot create a TEMP index on non-TEMP table "…"`                                               | the database of the table                                                |
| `… cannot reference objects in database …`                                                       | a view or a trigger with a table of another database                     |
| `cannot create … trigger on …`                                                                   | the kind of the table                                                    |
| `cannot create trigger on system table`                                                          | a table SQLite keeps for itself                                          |
| `cannot create triggers on …`                                                                    | the kind of the table                                                    |
| `trigger "…" contains too many steps`                                                            | a limit on the steps                                                     |
| `triggers nested too deep`                                                                       | a limit on the triggers that set each other off                          |
| `trigger "…" may not write to shadow table "…"`                                                  | a table that belongs to a module                                         |
| `qualified table names are not allowed on INSERT, UPDATE, and DELETE statements within triggers` | a step that names a database, in a trigger outside of `temp`             |
| `use DROP … to delete …`                                                                         | the kind of the table                                                    |
| `table … may not be dropped`                                                                     | a table SQLite keeps for itself                                          |
| `index associated with UNIQUE or PRIMARY KEY constraint cannot be dropped`                       | the index of a constraint                                                |
| `unable to identify the object to be reindexed`                                                  | the schema, and the collations there are                                 |
| `… may not be altered`                                                                           | the kind of the table                                                    |
| `cannot rename columns of …`                                                                     | the kind of the table                                                    |
| `cannot drop column from …`                                                                      | the kind of the table                                                    |
| `cannot edit constraints of …`                                                                   | the kind of the table                                                    |
| `cannot … rowid alias: …`                                                                        | a column with a name of the rowid                                        |
| `cannot drop … column: "…"`                                                                      | the constraints of the column                                            |
| `cannot drop column "…": no other columns exist`                                                 | the columns of the table                                                 |
| `Cannot add a … column`                                                                          | the constraints of the new column                                        |
| `Cannot add a column to a view`                                                                  | the kind of the table                                                    |
| `unsupported encoding: …`                                                                        | the value of PRAGMA encoding                                             |
| `temporary storage cannot be changed …`                                                          | PRAGMA temp_store inside a transaction                                   |
| `Safety level may not be changed inside a transaction`                                           | PRAGMA synchronous inside a transaction                                  |
| `not a writable directory`                                                                       | the folder PRAGMA temp_store_directory names                             |

## Assumptions and limits

- The parser runs on the tables Lemon, the parser generator of SQLite, makes from its `parse.y`, so it takes what the
  grammar of SQLite takes. The dialect is that of a build with the default options: no ORDER BY or LIMIT behind UPDATE
  and DELETE, and no WITHIN GROUP.
- The work grows with the length of the statement alone. Neither parsing nor printing, comparing, cloning, or dropping a
  tree overflows a stack of 8 MB, whatever the text and the limits are. The deepest trees need less than 4 MB of it.
- `to_sql` prints a tree that `parse` made, or one with names exchanged by `Name::quoted`. What it prints parses to the
  same tree but for the spans. For a tree built another way that is not promised, such as one with a row value of one
  expression.
- The parser can need a few entries more of its stack for what `to_sql` prints than for the text the tree came from,
  such as for `IS NULL` in place of `ISNULL`, and one more for each CASE that ends with a bare `window` and stands
  before an AS. So `parse` can refuse the print of a statement that comes that near to `Limit::ParserDepth`, with
  `Recursion limit`.
- The tree holds what is written, and drops only what means nothing to SQLite: parentheses, comments, RECURSIVE, ALL
  before the arguments of a function, MATCH and ON INSERT of a foreign key, a constraint name no constraint follows, and
  the star in `count(*)`, which SQLite calls without arguments. `to_sql` writes that star into every pair of empty
  parentheses of a call, so `f()` prints as `f(*)`.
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
