# @rattlebell/sqlite_syntax

The [SQL dialect of SQLite 3](https://sqlite.org/lang.html) for Rattle: the tokenizer, the parser, and a typed syntax
tree that prints back to SQL. It does no IO and knows no schema. A text SQLite refuses for its words is an `Err` with the
message of SQLite, never a panic.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

## What parse refuses

`parse` refuses a construct for its words alone, where a rule of the grammar of SQLite or the function that rule calls
does, and for the limits. What a name or an expression means, and how the parts of a whole definition fit together, is
left to `sqlite_schema`.

These are its messages, with `…` where a text of the statement or a number stands. SQLite gives some of them for a second
reason too, which needs a schema or a whole definition, so `parse` takes such a statement.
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
| `too many terms in compound SELECT`                                                            |                                                                    |
| `too many columns on …`                                                                        | CREATE TABLE … AS SELECT with too many columns                     |
| `too many columns in set list`                                                                 |                                                                    |
| `too many columns in index`                                                                    |                                                                    |
| `too many terms in ORDER BY clause`                                                            | the ORDER BY of a query                                            |
| `too many FROM clause terms, max: …`                                                           | a query that SQLite merges with its subqueries                     |
| `too many arguments on function …`                                                             |                                                                    |
| `variable number must be between ?1 and ?…`                                                    |                                                                    |
| `too many SQL variables`                                                                       |                                                                    |

One message is not of SQLite: `statement nests too deep: the tree holds at most 4000 levels of expressions`, the kind
`TreeTooDeep`. SQLite takes such a statement, which stacks thousands of expressions through clauses that reset the height
it holds to its limit. The bound keeps the tree from overflowing the stack of whoever walks it, and no setting changes it.
