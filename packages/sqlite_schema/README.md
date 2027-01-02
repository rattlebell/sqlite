# @rattlebell/sqlite_schema

The schema of a [SQLite 3](https://sqlite.org/schematab.html) database in memory for Rattle: what its CREATE texts
define, what each name of a statement means against it, and what a statement that changes it has to do. It opens no
database: it is handed the rows of the schema table, and a change is a value that says which rows, trees, and records
have to change, for the package that builds programs. A statement or a schema that SQLite refuses is an `Err` with the
message of SQLite, never a panic.

**An error can hold names and text of the statement and of the schema**, exactly where the message of SQLite does, such
as in `no such column: x`. Treat it as you treat the statement and the schema, which can hold personal data.

## What is proven

`bell check` proves these claims, which the contracts in `src/` state in the words of `specs/`. But for the databases of a
connection, the rows of a schema table, the name of a relation, and the types of places, they are about functions within
the package and no part of its API. `lemmas/Laws.antt` holds the laws for the proofs of a caller, who imports them from
`Rattle.rattlebell__sqlite_schema.specs.Lemmas.Laws`.

Of names, in `src/definition/names.rt` and `src/definition/named_list.rt`:

- **Two names are the same** exactly where they have the same bytes but for the case of A to Z. The law `same_key` says
  so of the keys that names are found by.
- **A list of values** keeps them in the order they came in. A search by name gives the first one that came in under
  that name, and none exactly where no value has it. The search for all of them gives each, in the order they came in.
- **The search for the first value before that of another name** gives it exactly where both names have a value and the
  first one came in earlier.
- **The values whose name and an underscore begin a name**, as a virtual table stands to its shadow tables, are found
  without one missing and without another one, the shortest name first. So are those whose name begins with a name and
  an underscore, in the order of their names. That SQLite goes by the last underscore alone where it looks for the owner
  of a shadow table is a rule of `src/protection.rt`, which is not proven.
- None of these searches panics, whatever the name and however many values there are, and each ends.
- **The comparison of a name with a known word**, such as `true`, says yes exactly where the two have the same bytes but
  for the case of A to Z. It never panics.
- **A text that the package writes**, be it a word or parts one behind the other, has the bytes it was made of as they
  are where these hold no NUL, and can panic only where they hold one. An owner, a dot, and a name are joined without a
  panic, whatever the two are, and the collation that counts where nothing names another one is `BINARY`.
- **A text without its quotes** is what stands behind the quote that it begins with, up to the one that ends it or to the
  end of the text, where two in a row mean one. A text that begins with none stays as it is. Taking the quotes off is
  total.

Of the databases of a connection, in `src/catalog.rt`, `src/definition/schema.rt`, and `src/definition/table.rt`:

- **The name of a table or a view** with no database before it means the one of the first schema that has the name: that
  of the temporary database, then the main one, then the attached ones in their order. Behind a database it is looked for
  there alone. The same holds of an index. Nothing is found behind a database that is not there.
- **The schema tables** answer to further names where nothing else has them: `sqlite_schema` means that of the main
  database and `sqlite_temp_schema` that of the temporary one, and behind a database each name that SQLite knows for its
  schema table means that.
- **The name of a database** means the first one in the same order that goes by it, and `main` the main one where none
  does. This search ends and never panics.
- **`attach`** puts a schema behind the attached ones, and an earlier one of its database goes. **`detach`** takes out the
  attached schema of the database that it names, and nothing changes where there is none. Both leave the others, the main
  one, and the temporary one as they were.
- **`replace`** and `replace_after_own_change` put a schema in each place of its database and leave each other one as
  it was, and all of them where that database is not there.
- **A schema** gives its database, its name, and its schema table. All three are total. Its search for a table or a
  view, and that for an index, gives the first one of the name. A new catalog has the two schemas that it was given and
  nothing attached, and `schema` gives that of a database, or none where it is not there.
- **`Relation::name`** gives the name of the table, the view, or the virtual table that the relation is. It is total.

Of common tables, in `src/binder/reach.rt`:

- **The search for a common table** goes through the WITHs from the inside outwards and gives the first table of the
  name in the first WITH that has one, together with that WITH and those around it. It gives none exactly where no WITH
  has the name. It ends and never panics.
- **A WITH that is entered** stands in front of those that were in reach, with its number and its tables. The query of a
  common table has in reach the WITH that the table stands in and those around it.

Of the rows of a schema table, in `src/definition/schema_row.rt`, `src/stored/root.rt`, and
`src/definition/index_copies.rt`:

- **`SchemaRows::new`** has no row, and its limit is the number of pages times the size of a page. It is total, as is
  `SchemaRows::rows`.
- **`SchemaRows::push`** counts 4 bytes and those of the texts and the blobs of a row, also of one that it refuses. It is
  an error exactly where all that was counted is more than the database has. Then the rows before stay, and each further
  one is refused too. The law `stays_refused` says the latter. Otherwise the row stands behind the others.
- **All rows that were taken** have together no more bytes than the database, as long as none was refused. The law
  `rows_fit` says so.
- **A column of a row** that is a text or a blob holds its bytes in UTF-8 up to the first NUL, and NULL gives none.
- **The root of a row** is its number where the text has digits alone and fits 32 bits, leading zeros among them, and -1
  for everything else, also for an empty text. Reading it is total.
- **A root is within the file** exactly for 0 and for the pages up to the last one. It names a page exactly where it is a
  number from 1 on that fits 32 bits, and an index never begins at the first page.
- **What indexes may copy of their tables** ends at 100,000,000 counted bytes: 100 for each term, and the length of each
  name over 100 bytes. The count never goes back, and it is an error exactly once it is past the limit.

Of the indexes of constraints, in `src/definition/constraint_index.rt`:

- **Constraints over the same columns under the same collations** share one index, whatever their directions. One over
  others makes exactly one more, behind those that are there. Each index is found by its own columns and collations
  alone, also after a COLLATE behind the constraint changed them.
- **The ON CONFLICT clause of a shared index** is the one that either constraint has. Two that differ are refused, and an
  explicit ABORT is not the same as no clause. A constraint is refused only for such clauses, or where its index would be
  a new one.
- **The order of the indexes** holds each of them once. Those that do not replace rows come first, the newest in front,
  and behind them those that do, the last one to become so in front. Working it out ends and never panics.
- **The indexes that come out** are as many as were made. Each has the table and the number that it was made under in
  its name, its uniqueness, and whether it is that of the PRIMARY KEY, and none has a WHERE.
- **The columns of a key that an index lacks** are found in the order of the key, each where no term of the index is the
  same column under the same collation. A rowid and an expression are never among them.

Of what the rows of a schema table define, in `src/stored/objects.rt`:

- **Every place that the reader keeps** is one in its lists, however damaged the file is: that of the table of an index
  and of a relation, and those of the indexes of a table. So none of its looks at a place can panic.
- **A name** finds the relation or the index that came in under it last, with its place and its table, and none exactly
  where no row gave that name. The names that triggers took are found in the same way.
- **The roots** that it keeps are those of its indexes and no others, so it answers exactly whether a table has an index
  at a root. The indexes of a table never share one where each gets its root only once none of them has it.
- **A table, a view, an index, and a trigger** stand behind those that came in before. A table brings each index of its
  constraints with it once.
- **The schema at the end** holds everything that came in, once, in its order, and under its name. A table has its
  indexes of CREATE INDEX first, the newest in front, and behind them those of its constraints.

Of the stored texts that ALTER TABLE edits, in `src/alter/scan.rt` and `src/alter/constraint_text.rt`. SQLite goes over
them by their tokens, and a parenthesis counts as one token with all up to the one that closes it. These scans are
total, also on a damaged text, such as one with a parenthesis that nothing closes, and no place that they give lies
before the one they start at or behind the end of the text:

- **A column, or a constraint of the table**, ends at the first comma or closing parenthesis behind it. The text counts
  as damaged exactly where neither comes before something illegal or the end.
- **What goes of a statement into a stored text** ends behind its last token or closed comment. No semicolon and no open
  comment behind that comes along.
- **The search for a constraint** finds the first one of a name, or the first NOT NULL of a column with a name or
  without one, and tells where it begins, where it ends, and what it is. It finds none exactly where the parts of the
  table hold none before its end or something illegal, and the text counts as damaged exactly where no parenthesis
  opens the table.
- **The name of a constraint** is taken exactly where it stands behind a CONSTRAINT, in quotes or without, in whatever
  case of A to Z. As in SQLite, this search begins behind the parenthesis that opens the table or behind something
  illegal before that, and it goes on past the end of the table, up to the next illegal part or the end of the text.

Of the names and strings that ALTER TABLE writes anew in such a text, in `src/alter/edit.rt`, which is given their
places:

- **A rename, and the change of strings in double quotes to single ones**, writes something else in the place of each
  token that it is given, and every other byte stays as it is. Without a place the text stays whole. Both are total.
- **One blank comes in** behind what was written, exactly where that ends with the quote that the text goes on with. The
  two would mean one quote otherwise.
- **The places may come in any order**, and more than once, as a name does that was looked at twice. One is passed over
  where it holds nothing, ends behind the text, or begins before the end of one that was taken. Of several names for one
  place the first one counts.
- **A new name** stands there without quotes exactly where the old one begins as a name without quotes does and the
  caller asks for none, and in double quotes otherwise, each one within it twice. **A string** in single quotes means
  what it did in double ones.

Of the columns and the constraints that ALTER TABLE puts into such a text and takes out of it, in
`src/alter/column_text.rt` and `src/alter/constraint_text.rt`. All is total but taking a column out and the search for the
place of a new one:

- **A new column** comes in at the place that is given, behind a comma and a blank, and every other byte stays as it is.
  In a text that is shorter it stands at the end.
- **A column that goes** leaves the text up to one place and the text from another one on, and nothing new comes in
  between. No proof says that the second place is behind the first one: the list below names a text where it is not, and
  a part of that text stands there twice.
- **A new constraint** comes in at the end of its column behind a blank. One of the table comes in at the parenthesis
  that closes the table, behind a comma and a blank. Every other byte stays as it is.
- **A constraint that goes** takes with it what stands from its first token to its end, and the blanks and comments
  behind it. One blank takes the place of that, but none does where a comma or a closing parenthesis follows, and then a
  comma right before the constraint goes too.
- **DROP CONSTRAINT** ends with `no such constraint` exactly where the search finds none of the name, and refuses one
  that is no NOT NULL, no CHECK, and no foreign key. **DROP NOT NULL** leaves the text as it is where the column has
  none.

Of types and places:

- **The affinity of a declared type** is the one that the five rules of section 3.1 of
  [Datatypes In SQLite](https://sqlite.org/datatype3.html) give, in their order and whatever the case of the letters. A
  column without a type, or with an empty one, has BLOB, and every other column has the affinity of the text of its
  type.
- **The order in which ANALYZE and REINDEX go through the relations** of a schema has the place of each exactly once,
  also where two names are the same.
- **`new` of a type for a place**, such as `ColumnIndex`, keeps its position up to 2^32 - 1 and takes that one for every
  greater position, and `position` gives it back. Both are total, so a `#[total]` caller can call them.

### Not proven yet

- What any other function that the package exports returns. That holds for all that reads a schema, binds a statement,
  or plans a change. A `#[total]` caller can call none of them, and of those above only the ones that are said to be
  total or to end without a panic.
- That a search in a catalog and a change of it end, and do so without a panic. Both compare the ids of databases, and
  `sqlite_vm` proves to no other package that this ends. A schema also holds syntax trees, of which no proof knows that
  letting go of one ends. Only the search for a database by its name is proven to end without a panic.
- That the schemas a catalog is made of are those of the main and the temporary database, and that `attach` takes that of
  an attached one. A debug build checks both.
- Which trigger a name means, which triggers a table has, and what becomes of the temporary ones whose table went with a
  DETACH.
- That `databases` goes through the same order, since it returns an `impl Iterator`, which can state nothing.
- That the key a WITH keeps for each table is the one of the name of that table, since `Name::text` of `sqlite_syntax`
  states no contract. Proven is that there is one key for each table. For the same reason no proof says that a WITH can
  be entered without a panic.
- Which fault a common table gets that is read inside its own query.
- Which text a row of a schema table has for an integer or a real, since `c_text_of` of `sqlite_functions` leaves that
  open. So its root is proven from that text on. Nor is that text proven to come without a panic.
- That the counted bytes of indexes are bytes of memory. They are an estimate, and a name of up to 100 bytes counts for
  nothing. Nor is proven which sum one index adds.
- That the binder and the parser count all their work. Only the count itself is proven.
- What the key of the index of a constraint and the columns behind it hold, since a closure of the caller decides that.
  Nor which index gets the tree of a table WITHOUT ROWID, and that the key of such a table names each column once.
- What a COLLATE, a NOT NULL, and a value of its own behind a constraint change in its index. Proven is that the index is
  still found by its own columns and keeps its place in the order. Nor that the place they are given has an index: where
  it has none they panic.
- That joining two ON CONFLICT clauses and the search for the columns that an index lacks end, since they compare by an
  order that the compiler derives and that does not say so. Nor which fault a refused constraint gives.
- What the reader makes of a row, since it calls the parser and the binder, and that it ends and never panics. Proven is
  only what it keeps, and there only that no look at a place can panic.
- That each table with a name of a virtual table in front of it is marked as a shadow table. Proven is that no other
  relation is.
- In which order the indexes of the constraints of a table came in. Proven is that each one came in once.
- That no two indexes of a table share a root in a schema that may be written. There an index keeps the root of its row
  although another one has it, as in SQLite, and the row counts as damaged.
- That an index with the root of its row still has the same terms. It can be a copy, and no proof knows that the copy of
  an expression is equal to it. Proven is that it keeps its name, its table, and its origin.
- Which names of a stored text a rename is given, since the binder finds them. Proven is what becomes of the text then.
- At which place of a stored text ALTER TABLE puts a new column in, and which piece goes with one that it takes out, since
  `Name::span` of `sqlite_syntax` states no contract. Proven is that everything else stays. Nor that the search for these
  places ends without a panic. Nor that the piece that goes ends where it begins or behind that. SQLite counts on
  `CREATE TABLE ` before the name. Where somebody wrote more into the schema table, such as further blanks or a comment,
  the piece of the last column can end before it begins, and then a part of the text is there twice, as in SQLite: DROP
  COLUMN `bb` makes `CREATE TABLE      t(aa, bb)` of `CREATE TABLE      t(a, bb)`.
- That the grammar takes for a constraint what the search by tokens does. Where the two differ, the search decides, as in
  SQLite.
- Which text a declared type has once its quotes are gone, and that reading it never panics.
- That the order of ANALYZE and REINDEX is the one of the hash table of SQLite. No document promises it, and the tests
  hold it against SQLite 3.55.0.
- That ANALYZE and REINDEX visit the relation at each place of that order, since the functions that give them these
  relations return an `impl Iterator` too.

No proof says that `specs/` says what a name or a type means in SQLite, which a reader has to compare.

## Example

```rust
use std::sync::Arc;

use rattlebell__sqlite_format::{SchemaFormat, TextEncoding, ValueRef};
use rattlebell__sqlite_functions::{FunctionRegistry, FunctionSettings};
use rattlebell__sqlite_schema::{
    prepare, BoundStatement, BuiltInCollations, Catalog, DatabaseAccess, DatabaseSchema, Environment, NoModules,
    OpenDatabase, SchemaHeader, SchemaRows, SchemaSettings,
};
use rattlebell__sqlite_syntax::Text;
use rattlebell__sqlite_vm::{DatabaseId, TextSettings};

let environment = Environment {
    functions: Arc::new(FunctionRegistry::new(FunctionSettings::default())),
    collations: Arc::new(BuiltInCollations),
    modules: Arc::new(NoModules),
    authorizer: None,
    settings: SchemaSettings::default(),
    text: TextSettings::default(),
    is_within_statement: false,
};

// What the schema table holds after `CREATE TABLE t(a INTEGER PRIMARY KEY, b TEXT UNIQUE)`, in pages of 4096 bytes.
let format = SchemaFormat::NEWEST;
let header = SchemaHeader { cookie: 1, format, encoding: TextEncoding::Utf8, page_count: 3 };
let mut rows = SchemaRows::new(header, 4096);
let text = |text: &'static str| ValueRef::Text(text.as_bytes());
let (name, sql) = (text("t"), text("CREATE TABLE t(a INTEGER PRIMARY KEY, b TEXT UNIQUE)"));
rows.push(1, &[text("table"), name, name, ValueRef::Integer(2), sql]).unwrap();
let index = text("sqlite_autoindex_t_1");
rows.push(2, &[text("index"), index, name, ValueRef::Integer(3), ValueRef::Null]).unwrap();

let [main, temporary] = [(DatabaseId::MAIN, "main"), (DatabaseId::TEMPORARY, "temp")]
    .map(|(id, name)| OpenDatabase { id, name: Text::new(name).unwrap(), access: DatabaseAccess::ReadWrite });
let main = DatabaseSchema::from_rows(main, rows, &environment).unwrap();
let temporary = DatabaseSchema::empty(temporary, header);
let catalog = Catalog::new(Arc::new(main), Arc::new(temporary));

let query = prepare(b"SELECT * FROM t WHERE b = 'x'", &catalog, &environment).unwrap().statement.unwrap();
let BoundStatement::Select(select) = query.kind else { panic!("no query") };
let names: Vec<String> = select.columns.iter().map(|column| column.name.to_string()).collect();
assert_eq!(names, ["a", "b"]);

let error = prepare(b"SELECT c FROM t", &catalog, &environment).unwrap_err();
assert_eq!(error.to_string(), "no such column: c");
assert_eq!(error.offset, Some(7));

let change = prepare(b"CREATE INDEX i ON t(b)", &catalog, &environment).unwrap().statement.unwrap();
let BoundStatement::Schema(plan) = change.kind else { panic!("no change of the schema") };
assert_eq!(plan.databases[0].added_rows[0].sql, Text::new("CREATE INDEX i ON t(b)"));
assert_eq!(plan.databases[0].cookie, 2);
```

## API

The schema:

- `DatabaseSchema::from_rows(database, rows, &environment)` makes the schema of one database from the `SchemaRows` of its
  schema table. `empty` is the schema of a database nothing was put into yet. It holds each `Table`, `View`,
  `VirtualTable`, `Index`, and `Trigger`, and `opened` gives back the `OpenDatabase` it is of, for whoever reads the
  schema again.
- `SchemaRows::new(header, page_size)` collects the rows for `from_rows` as a program reads them: `push` takes the five
  values of each as they are stored. In a damaged file many rows can share a page, so `push` refuses rows that are
  together larger than the database. Whoever hands it each row as it comes, and ends with the first one it refuses,
  bounds the memory by that.
- `SchemaHeader::empty(encoding)` is the header of a database without a page. No header names the encoding that it gets
  with its first table, so the caller says it.
- `OpenDatabase` says which database that is: its `DatabaseId`, its name, and its `DatabaseAccess`. Of one that can only
  be read, the triggers and the CHECK constraints are left out, as SQLite does.
- `Catalog` holds the schemas of a connection, each under its own id: `new(main, temporary)`, `attach`, `detach`, and
  `replace`. `find_relation`, `find_index`, and `find_trigger` look a name up as SQLite does: in the temporary database
  first, then in the main one, then in those that are attached.
- A temporary trigger whose table went with a `detach` keeps its name and never runs, until `replace` has it look for the
  table again. Behind an own CREATE or DROP, and for the first read of an attached database, SQLite does not read the
  temporary schema anew, so `replace_after_own_change` takes the schema there.
- `Table` says what its CREATE means: each `Column` with its affinity, collation, and `ColumnValue`, the `RowKey`, the
  indexes, the CHECK constraints, and the foreign keys. An expression of it stands there as a tree of `sqlite_syntax`;
  `BoundTable` holds the bound one.
- `read_schema_pragma(pragma, database, argument, &catalog, &environment)` gives the rows of `table_info`,
  `table_xinfo`, `table_list`, `index_list`, `index_info`, `index_xinfo`, and `foreign_key_list`.
  `SchemaPragma::from_name` finds the one a statement names, `ALL` lists them, and each has its `name` and the names of
  its `columns`.
- `find_checked_relations(database, table, &catalog, &environment)` gives what `PRAGMA integrity_check` goes over, for
  each database a `CheckedRelations`, and `find_checked_children` the tables whose foreign keys
  `PRAGMA foreign_key_check` follows, each with its keys and what they find in their parents. The database and the name
  of the table are those of the pragma, each `None` where it is not written. Without a database the first one goes over
  every database and the second one over the main one. What they give comes in the order in which SQLite goes through a
  schema.

Statements:

- `prepare(text, &catalog, &environment)` takes the first statement of a text and gives a `Prepared` with the `tail`, as
  `sqlite3_prepare_v2` does. It changes nothing.
- `PreparedStatement` holds a `BoundStatement`, the parameters, the databases it uses with the cookie of each, what its
  parts share: the common tables and the programs of triggers and foreign keys, and for its planner the `Numbering` and
  the `SchemaSettings` it was bound under. A database counts as read too where only a trigger of it runs, which SQLite
  leaves out.
- `BoundSelect`, `BoundInsert`, `BoundUpdate`, and `BoundDelete` are trees in which every name is bound. `SchemaPlan`
  says what CREATE, DROP, and ALTER TABLE have to do, database by database.
- `SchemaError { kind, offset }`: its `Display` is the message of SQLite, and `offset` the byte
  `sqlite3_error_offset` gives.

What a planner does with a bound statement:

- `BoundExpression<Q>` and all that stands in one take the form of a query as `Q`, which is a `BoundSelect` in what
  `prepare` gives. `try_map_parts` puts others in place of the operands and the query of one expression by a `PartMap`,
  and so turns a tree into one over the queries of a planner.
- `parts` gives what stands right below a `BoundExpression` or a `BoundSelect`, each as a `TreePart`: an expression or a
  query. `operands`, `subquery`, and `levels` say more of an expression.
- `descent` of either is an iterator over the whole tree, the `Descent`, with the `ExpressionPosition` of each part, and
  `Descent::expressions` leaves the queries out. `BoundRowProgram::descent` goes through the condition and the steps of a
  trigger. `expressions_outside_queries` enters no query and takes any form of them.
- `try_rewrite` of either changes the whole tree where it stands, by one closure over each `TreePartMut`. `parts_mut`
  gives the parts of one step, and `BoundExpression::rewrite_outside_queries` changes what
  `expressions_outside_queries` goes through. A copy of a tree shares what no change reaches.
- `Element` and `IfMatched` are kinds of expressions that a planner makes and `prepare` never gives.
- `BoundExpression::compared`, `binary`, and `joined` make a comparison, two operands with an operator between them, and
  a row of conditions as one tree that stays low. `RowField::of` says what holds a column of a table, which is the rowid
  for another name of it, `SourceName::of` is the name of a source that no statement wrote, and `BoundSource::new` such
  a source, which nothing is joined to yet.
- `Table::of_columns` is a table that no statement declares: columns with a rowid, and no constraint and no index.
  `numbered_column` is the name of a column that has none, `column1` for the first one, as in rows of VALUES.
- `GroupTerm::result` is the result that a term of GROUP BY stands for. SQLite takes the value of it from the group
  where the result, behind COLLATE and `likely` with its kin, is no plain column of a source of the query. Such a column
  it reads from a row of the group, like every other result.
- `OrderedValue::Result` names the result that a term of ORDER BY stands for, and says in `is_collated` whether a
  COLLATE stands around the term. `BoundExpression::is_collated` answers that for any expression, and `collated` puts
  one there. `OrderedValue::Expression` is any other term. A planner sets its `copied` to the result that it is a copy
  of where it computes the term apart from that, so that a query around still takes the rows for ordered by the result.
- `BoundSelect::is_ordered_outside` says that SQLite reads a compound through a `SELECT * FROM (…)`, which orders it,
  and `names_inside`, by which it goes, what the columns are called there. `BoundQuery::of_sources` builds a query with
  nothing but sources, results, and a filter, as a planner adds one, `BoundSelect::of_source` the same over one source,
  and `of_core` one of rows of VALUES or of any other query that stands alone. `BoundCore::nothing` is a query without a
  row in place of another one.
- `merges_queries` says whether SQLite merges the queries of a compound by their columns or writes one behind the other.
  It goes by the LIMIT that SQLite computes, which `limit_to_one` gives for a query of which one row is enough, such as
  one behind EXISTS. `is_exactly_one` tells a LIMIT 1, by which a UNION ends at its first row. `BoundCore::collated_result`
  is the result of each query by which a column of the compound compares.
- Each `BoundWindowCall` has a window of its own, and `BoundWindow::is_same` tells which calls go through the rows
  together. `is_from_alias` marks a call that an alias brought into ORDER BY, which SQLite computes once more in a query
  within, unless its query or one around that is an `is_copy`. `BoundFrame::try_map_distances` gives a frame other
  distances. `BoundQuery::ends_values` marks the last one of several rows of VALUES that are queries because of a
  window, of which EXPLAIN QUERY PLAN says nothing unless it has one itself.
- `BoundAggregate::keeps_asked_subtype` is for a planner to set where it moves an aggregate out of a function that asked
  for its subtype, which SQLite still knows then. `prepare` gives false.
- `BoundCall::is_infix` tells `x LIKE y` from `like(y, x)`, which are one call otherwise. In `x NOT LIKE y` the call
  counts as not infix, since SQLite marks the NOT there. `BoundCall::overloading_argument` goes by it and gives the
  argument whose virtual table SQLite asks for a function of its own.
- `keeps_left` and `keeps_right` say which rows without a match a join gives, `last_right` which of several joins is the
  last one that gives those on its right, and `may_lack_row` whether one of them may leave a source without a row.
- `Numbering` gives new sources and queries their numbers, and `renew` copies a query so that it can stand beside the
  first one. `read_common_tables` says which common tables the copy reads once more. `next_copy_of` numbers a copy of one
  query. `condition_height` says how many levels the conditions of a query have together, for a planner that puts those
  of two queries into one: that has one level more than the higher one of them. A condition that is one column alone is
  as high as the result that takes its place, which `result_height` gives, with the COLLATE that SQLite puts around it,
  but behind an outer join the mark around a result has no height, whatever is in it. A result that is one column alone
  goes by the same rule; `note_condition_height` and `note_result_height` take the new height. They know the queries that
  `prepare` bound from a text and their copies, but none with a number of `next_query`.
- `BoundQuery::original` is the number that EXPLAIN QUERY PLAN shows for a query. It is that of another one where SQLite
  makes a copy: of what stands behind an alias, of the lists of a window with a name, and of a common table for each
  time that it is read, but not within a view. `Numbering::renew` keeps it. Rows of VALUES have one too, and
  `BoundCore::original` gives that of either.
- `BoundSource::original` is the number of the source that it is a copy of, or its own. A copy of a query whose sources
  are known already, such as of a result that ORDER BY names or of one in a window behind WINDOW, shares with it what
  SQLite knows of the rows of a source. `Numbering::renew` makes such copies too.
- `BoundSelect::result_type` is what the query brings to a comparison in the expression that it stands in, `last_result`
  the result that this type is of, if it is that of one, and `BoundExpression::collation_for_compound` the collation by
  which a compound compares its rows, which lacks a COLLATE that stands behind the first value of a row.
  `BoundIn::set_types` is what the set behind IN brings. Whoever makes the rules of an IN anew takes it from there and
  not from the results of the query: SQLite finds the types of what stands below a window twice, and an IN goes by the
  first ones.
- `likeness` tells whether two expressions are the same for SQLite, `computed_part` what is left where a constant
  decides an AND or an OR, `constant_truth` whether a number is such a constant, and which truth it has, `conjuncts`
  what the ANDs of a condition join, each of which SQLite writes a program for, `without_collations` what stands behind
  COLLATE, `without_marks` what stands behind COLLATE and `likely` with its kin, and `ComparisonRule::between` how two
  values compare, each of which brings a `ValueType`.
- `BoundAggregate::written` and `BoundWindowCall::written` are the name of the function as the statement has it, with
  its place, for the messages that name it.
- `likeness_by` compares as `likeness` does and asks a rule of the planner for each pair of parts first. A `Likeness` as
  the answer settles the pair, such as `Same` for a parameter whose value is the constant of a partial index.
- `BoundExpression::is_folded` marks a 0 or a 1 that the parser of SQLite has in place of a condition, such as
  `x IN ()`. Behind a plus or a minus, SQLite takes it for no number where it guesses how many rows `y = +0` keeps.
  `literal_integer` is the integer of 32 bits that an expression is as it is written, with a sign or without one, and
  `integer_with_literal` gives the literal in it too.
- `BoundExpression::decides_nothing` marks a number that `computed_part` lets decide no AND and no OR, so that both
  sides are computed: one with separators, such as `1_0`, and the 0 or the 1 of a test for NULL in a WHERE over a column
  that is never NULL.
- `BoundExpression::on` is the `OnClause` of what is written in an ON: that of an `Inner` join, or of an `Outer` one,
  whose numbers decide no AND and no OR either. What an alias brings into an ON has none. SQLite takes it for a part of
  WHERE, so that `SELECT u.x = t.a AS n FROM t LEFT JOIN u ON n` has no row for a `t` without a match. A planner that
  makes a LEFT JOIN an inner one marks its ON anew as `Inner`, but leaves the lists of a row, of IN, of BETWEEN, and of
  CASE as they are, since SQLite does not look into them. The arguments of a function behind an outer join are `Outer`
  too, with what an alias brings along. Where such a join becomes an inner one, all of them is `Inner`, every list too.
- `ComputedColumns` finds the faults of generated columns: `of` a stored row, and `of_new_row` for the one an INSERT or
  an UPDATE makes, whose generated columns are computed in the order of `order_in_new_row`.
- `BoundUpdate::changed` and `BoundUpsertUpdate::changed` are the `ChangedColumns`: which columns get a new value, the
  generated ones that rest on them among them (`has`), whether the rowid does (`has_rowid`), whether the row can leave
  its place (`moves_row`), whether all of it is written again for a foreign key (`rewrites_for_keys`), whether an
  expression over the row names what changes, such as a CHECK constraint, also one that is `Refused` (`is_named_by`),
  and whether the entry in an index is written again (`touches`). Two of them count a key that the statement names also
  where the authorizer has the row keep it, as SQLite does. An INTEGER PRIMARY KEY is in `has` then, since SQLite looks
  at its foreign keys, but not in `has_rowid`. For the key of a table WITHOUT ROWID it is the other way round:
  `moves_row` is true, so that the row is written anew at its old place with every entry, but `has` leaves the column
  out.
- `BoundAssignment::value` is an `AssignedValue`: an expression that is `Given`, a query `OfRow` for a list of columns in
  parentheses, or `Default`, by which SET DEFAULT of a foreign key names the DEFAULT of its column. That stands once, in
  the `BoundTable` of the target, however many keys set it. `BoundAssignment::expression` gives either of the first two.
- `CommonTableUses` are the reads of a common table in front of a change that `BoundCommonTable::use_count` leaves out,
  because SQLite looks for the tables in that part of the change only once it wrote what stands before it. The part has
  them beside it, and a planner adds them once for each copy that SQLite writes of the part, or, as in `BoundViewRows`,
  once behind the query that the part is asked over.
- The assignments of a `BoundUpdate` and of a `BoundUpsertUpdate` are those whose values SQLite computes, and each field
  stands once among them, with the last value that the statement gives it. Beside a FROM the query computes the values.
  For a stored table and for a view it computes every one, so all of them stand there, and of several to one field the
  last one counts. Those of a virtual table are the last ones alone there too, that of the key first and then the others
  in the order of the columns.
- `BoundQuery::gives_other_rows` tells that a query can give other rows each time it runs in one statement, for which
  SQLite makes no Bloom filter in a change: it names a row around it, or it stands in RETURNING and reads the changed
  table. `BoundSubquery::is_correlated` says the same of a query within an expression as a whole, while that of a source
  says only that its query names a row around it.
- `BoundInsert::is_in_order` says that the values of a row stand in the order of the columns, so that SQLite computes
  them right where the row is written from.
- `BoundInsert::transfer` is a `RowTransfer` where `INSERT INTO … SELECT * FROM …` can copy the rows of a table as they
  are: the source, the `IndexPosition` of its index for each one of the target, and whether the target has to be empty
  for it. Where it has not, SQLite reads nothing else of the statement, so its HAVING and its ON CONFLICT clauses are
  not there and no fault in them counts.
- `InsertedRows::Row` holds the values of `VALUES (…)` with one row, which is no query, and `BoundInsert::is_alone` says
  that nothing but the one row changes in the whole statement, whatever REPLACE takes out of its way.
- `Table` answers what its CREATE declares: `is_own_tree`, `rowid_conflict`, `is_autoincrement`, `can_be_null` for a
  field of a row that is there, and `key_fields`, the fields that find a row. `BoundTable::own_index` is the index that
  holds the rows of a table WITHOUT ROWID, `BoundTable::column` a column of it as an expression over a row, and
  `BoundExpression::can_be_null` asks its caller about each column.
- `DatabaseSchema::sequence_table` gives `sqlite_sequence` where AUTOINCREMENT can use it, and `statistics_queries` the
  statements that read what ANALYZE left: one for the rows of `sqlite_stat1` where that table is there, then one for the
  samples in `sqlite_stat4`, which only a SQLite with `SQLITE_ENABLE_STAT4` writes.
- `Index::entry_terms` gives what an entry of an index holds, the key and the payload behind it, and `Table::is_indexed`
  whether an index rests on a column, by its key or by its WHERE, so that nobody may write a value of it in place.
- `KeyPair::condition` compares a column of a parent with that of a child as SQLite does, by an index of the child where
  one can serve.
- `Uniqueness::has_no_nulls` tells whether SQLite takes a unique index for one whose key is never NULL, on which the
  weight of the index, the entries it compares, and what ANALYZE counts depend. An expression in `Index::key` stands
  there with its COLLATE, which counts where another one is compared with it.
- `Uniqueness::is_before_value` tells of the index of `x UNIQUE AS (…)` that SQLite never looks in it for the expression
  of the column, as it does in that of `x AS (…) UNIQUE` and in one of CREATE INDEX.
- `SourceName` is how EXPLAIN QUERY PLAN calls a source or a target.
- `BoundSource::named_columns` is what SQLite asks whether an index covers a source: `colUsed`. It can hold more than
  the expressions read, since a test for NULL that is answered leaves no column behind. A generated column in it means
  every column of the table. Where a planner makes one query of two, as `flattenSubquery` does, SQLite works the list
  out anew from the expressions.
- `BoundUpdate::named_columns` and `BoundDelete::named_columns` are the same for the search of the rows that change: the
  columns that WHERE names, and all of them for an UPDATE of a virtual table.
- `BoundUpdate::from` holds the `BoundJoinedRows` of an UPDATE with a FROM clause, the query that SQLite makes of it. The
  target is its first source, a view with its query, and has its `named_columns` there: those of the `BoundUpdate` are
  `None` then.
- `BoundView::affinities` is what an UPDATE of a view converts its new row by before the INSTEAD OF triggers run. An
  INSERT converts nothing.

What the caller hands in, an `Environment`. It owns its parts, each behind an `Arc`, so a clone of it is cheap, outlives
the call, and can go to another thread. A connection that changes its functions puts the changed registry behind a new
`Arc`, and whoever holds a clone keeps those from before.

- `functions` is the registry of the connection, a `FunctionRegistry` of `sqlite_functions`.
- `Collations` finds a collation, the three of SQLite among them. `BuiltInCollations` finds these three alone, and
  `BuiltInCollations::ALL` lists them with their names, in the order of `PRAGMA collation_list`.
- `Modules` gives the virtual tables, each as a `ModuleTable`: the handle that programs name it by, a `VirtualTable` of
  `sqlite_vm`, its `TableDeclaration`, and whether it takes writes, both as the connected handle has them. The pragmas
  show the key that the module declares. A `KeyDeclaration::Integer`, as `sqlite_dbpage` has one in `pgno`, is no name of
  the rowid, and any other key has an index in `Table::indexes`, also beside a rowid. `ModuleRequest` names a table by the
  texts of the schema, which need not be UTF-8, and the connection finds the table by them. `NoModules` is for a
  connection without any. A bound statement holds the `DeclaredTable` made of it, with the handle and the declaration in
  it: `has_constraint_support` is no matter of this package, and the planner reads it there. A `ModuleCall` of a
  `SchemaPlan` has the `DeclaredTable` too, and its `ModuleWork` says what becomes of the handle. For CREATE VIRTUAL
  TABLE it is a new one, which `Instruction::VirtualCreate` connects and the connection keeps. DROP TABLE and a rename
  ask for the table as every statement over it does, so without its module they are `no such module`, as in SQLite. A
  declaration with more columns than `SchemaSettings::limits` allows or with a NUL in a text is
  `vtable constructor failed`, and so is a table WITHOUT ROWID that takes writes with a key of several columns.
- `Modules::find_kept` gives the handle of a virtual table in the place of a shadow table, which a rename takes along
  with its owner, and what `VirtualTable::keeps_shadow` says it keeps in turn. It is `None` for one that nobody can
  connect, which is no fault of the statement before the module of the owner comes upon it. By default it asks
  `declare`; a connection that fails a statement over a table it cannot connect answers for these by itself.
- `Environment::read_declaration` reads the CREATE TABLE by which a module declares its table, with the messages of
  `sqlite3_declare_vtab`. A `SqlCompiler` of `sqlite_vm` answers a call of that name by it.
- `Authorizer`, if there is one, is asked for each `Access` of a statement, as `sqlite3_set_authorizer` sets it.
- `SchemaSettings` holds the limits and the switches of the connection, each with the default of SQLite.
- `TextSettings` of `sqlite_vm` belongs to one text, with the default of a plain statement. For the SQL that a virtual
  table runs it is what `SqlCompiler::compile` gets: `is_from_schema` holds the text to the trust of a view, and without
  `allows_virtual_tables` a virtual table is `no such table`, also where a view or a foreign key names it. It counts for
  the text and for the views and triggers that the text uses, and not for a text that SQLite reads for itself: one that
  ALTER TABLE rewrites, the rows of a schema, and a view whose columns `table_list` counts.
- `is_within_statement` says that the statement runs within another one, as the SQL of a virtual table does. "Protection"
  says what that changes. A schema that is read while a statement runs takes `true` too: at the end of the
  CREATE or the ALTER TABLE that changed it, and for ATTACH.

Every public type has the lawful `Eq`, `Ord`, and `Hash`, but for these. A type has no comparison where it holds, at any
depth, a function, a collation, or an `f64`: so no bound expression and no query has one, and nothing that holds one of
them, up to `BoundTable`, the bound statements, `PreparedStatement`, and `SchemaPlan`. `ModuleTable`, `DeclaredTable`,
and `ModuleCall` hold the handle of a virtual table, and so a module. `CheckedRelations`, `CheckedRelation`,
`CheckedChild`, and `CheckedKey` hold a `BoundTable`, a `DeclaredTable`, or a `ParentKey`, whose index has collations.
`TreePart`, `TreePartMut`, and `Descent` hold parts of a tree. `Environment` holds traits.

## What the packages above can rest on

- **When a schema is old.** A program names the cookie of each database in `PreparedStatement::databases`; where the
  machine finds another one, the caller reads the schema again, puts it into the catalog with `replace`, and prepares
  the statement anew. `DatabaseSchema::is_current` compares. The same cookie is no proof, since a change that is undone
  takes it back: which schemas to read again behind a statement says `Machine::take_changed_schemas` of
  [`rattlebell__sqlite_vm`](../sqlite_vm/README.md).
- **No name is left to look up.** A column is a `SourceId` with a place in the table, a star is written out, a view and
  a common table are queries, and an operator that is a function, such as LIKE or `->`, is a call. `likeness` takes
  `x LIKE y` and `like(y, x)` for the same, as SQLite does. `CommonTableId` and `RowProgramId` are places in the lists
  of the statement.
- **No source stands twice.** Each source and each query of a statement has a number of its own, also where a view is
  read twice, the alias of a result stands for its expression, or several calls name one window. Whoever copies a part
  of a statement keeps it so with `Numbering::renew`.
- **Conversions and collations are settled.** Each comparison has its `ComparisonRule`, which says what both sides are
  converted by and what they compare by. A collation the connection lacks is an error only once it compares:
  `BoundCollation::require` gives it.
- **What a definition gets wrong counts late.** SQLite takes a table whose CHECK calls a function that is not there, and
  refuses the INSERT. So such an expression is `BoundExpressionKind::MissingFunction` or `Refused`, and the planner
  raises the fault once it writes instructions for it. A table with either can still be read. The first keeps its name
  and its arguments, the second is a `BoundRefusal` with its fault and the `fields` of the row that it names. Only the
  DEFAULTs that an INSERT or an UPDATE takes are judged here.
- **Generated columns can loop.** SQLite looks for a loop only when it makes a table, so a stored schema can hold one.
  Whoever computes generated columns asks `ComputedColumns` first, which gives `DefinitionFault::GeneratedColumnLoop`.
- **A change says what each row sets off.** `RowEffects` names the triggers and the foreign keys in the order of SQLite,
  apart for a new or changed row, for the row an upsert updates, and in `replaced` for a row that a constraint of
  REPLACE removes. The triggers are one list whatever the time of each, since SQLite asks all those of an UPDATE and a
  DELETE for the columns they read before it runs one. A foreign key without a parent to look in is there with `None`,
  and so is one whose columns the authorizer hides: it finds no row, but it counts for what the statement can do, and
  its action is asked for. One that the change does not touch is not there. `BoundForeignKey::holds_for_sure` is said of
  one that is touched and stays whole all the same, by its action or because that action fills it with NULL.
- **The programs of rows stand in the order SQLite writes them**, which decides whose fault is reported. An UPDATE and a
  DELETE write those of all triggers first, the newest trigger first whether it is BEFORE or AFTER, then those of a
  replaced row, then the actions of the foreign keys. An INSERT writes each where it runs. So of two programs with a
  fault the first one counts, behind every fault of the statement itself. Only a fault in RETURNING or in the update of
  an upsert waits for the programs that are written before it.
- **An INSERT can be nothing.** `BoundStatement::Nothing` and, for the step of a trigger, `BoundStep::Nothing` stand for
  one that the authorizer ignores, or whose query it ignores. It writes no row. Behind the step `changes()` is 0, as
  behind any other statement of a trigger that changes nothing. Behind the statement it is 0 where SQLite had begun to
  write, which is so for the ignored query and shows in `PreparedStatement::databases`: one of them is written then. An
  INSERT that is ignored itself writes none and leaves the count as it was.
- **Programs of rows can repeat.** A trigger that sets itself off is one entry of `PreparedStatement::row_programs`. The
  depth is counted when it runs, against `SchemaSettings::trigger_depth`. Only a chain of triggers that is too deep
  without any repeating is refused here.
- **A virtual table can use every database.** Where a statement reads one whose declaration says `uses_every_database`,
  `PreparedStatement::databases` has every database of the catalog, and has each as written where the statement writes
  one, also those that can only be read, so that it fails once it runs, as in SQLite.
- **Statistics.** This package reads none. ANALYZE writes them, so they have to be read again behind it.

What a connection has to bring:

- **`SchemaSettings::defers_foreign_keys`** follows `PRAGMA defer_foreign_keys`, and each COMMIT and ROLLBACK turns it
  off.
- **The encoding of an attached database** has to be that of the main one; `sqlite_vm` refuses the others.

## Changes of the schema

A `DatabaseChange` lists what has to happen in one database, in the order of its fields:

1. the table that no other running statement may write to;
2. the DELETE that DROP TABLE begins with under foreign keys, and whether it waits for an open violation, as it does
   where no key names the table, not even one that cannot be bound;
3. the changes of `sqlite_sequence` and `sqlite_stat1` to `sqlite_stat4`, with the foreign keys that name these tables as
   for any other DELETE or UPDATE, so that `PreparedStatement::row_programs` can hold their actions;
4. the format of a new database, its encoding, which a first temporary trigger settles without a format, and the trees
   to make;
5. the rows of the schema table that come, change, and go;
6. the checks that every present row has to pass, each with the `RefusedRows`, which say how the statement fails, with a
   message or with the bare `constraint failed`, and whether SQLite judges one row after the other or looks for one with
   a query, and the message for a foreign key that goes while a deferred violation is open;
7. whether no other statement of the connection may run, which DROP COLUMN needs for a VIRTUAL column too, and the work
   on the data: an index to fill, a table to fill from a query, a column to take out of each record;
8. the trees to drop, the largest root first;
9. what a module of a virtual table has to be told; for a rename it renames its own tables too;
10. the next cookie.

The plan is the only home of these facts, and one executor above carries them out, simple ones too: with a second one
here, the order of the writes and the roots that move under auto-vacuum would have two homes. Once a plan is carried
out, the schema is read again from its rows. SQLite does so while the statement still runs, so this read takes
`is_within_statement: true`, else defensive mode refuses a trigger of a shadow table that was there before the mode.
After a change of another connection, and after a ROLLBACK, it is read before the next statement, with `false`. Where
SQLite writes in another order, the comment of the field says so.

IF EXISTS and IF NOT EXISTS with nothing to do give a plan without a database. REINDEX and ANALYZE are statements of
their own, since they change no definition.

`BoundStatement::Vacuum` holds one too, the change of the new database, with a `DataWork::CopyTable` for each table.
Its trees and rows stand in the order in which SQLite makes them, first the tables and then the indexes of CREATE INDEX.

## Protection

- **Names.** A name that begins with `sqlite_` cannot be made, unless `PRAGMA writable_schema` is on. `is_internal_name`
  says of any name whether it is one of these.
- **Defensive mode** takes back what `writable_schema` gives, and refuses a write to a shadow table and the CREATE of a
  name that is one. Within another statement, `Environment::is_within_statement`, it keeps no shadow table, since a
  module has to write its own, and still takes back what `writable_schema` gives. A suffix of a module may hold an
  underscore, such as `node_map`: SQLite finds the table `v_node_map` of a virtual table `v` once it is there, but goes
  by the last underscore for the name of a new object and for the table that a step of a trigger changes, and takes both
  of these. A view with such a name is kept like a shadow table where it was made behind the virtual table.
- **Trust.** Without `PRAGMA trusted_schema`, a view, a trigger, or another text of the schema can call only functions
  and name only virtual tables that are `Trust::Innocuous`; `Trust::DirectOnly` never stands there. A statement under
  `TextSettings::is_from_schema` is held to the same.
- **The authorizer** is asked while a statement is prepared, for the same accesses with the same codes and arguments; the
  end of this README names where it hears more, less, or another order. `Authorization::Ignore` for a part of a CREATE,
  a DROP, or an ALTER TABLE leaves the whole statement undone. SQLite can stop half way there, such as with a table
  whose index has no row.
- **The schema of a file is hostile.** It comes through the same parser and the same bounds as a statement.

## Messages that are due elsewhere

SQLite gives these while it prepares a statement, and `prepare` takes each such statement, because only the plan of the
query decides:

| Message of SQLite                                                                                  | What decides it                                                |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `no query solution`                                                                                | whether the index of INDEXED BY serves the query               |
| `too many RIGHT JOINs`                                                                             | the plan of the query                                          |
| `at most … tables in a join`                                                                       | the tables with those of the subqueries merged into the query  |
| `too many FROM clause terms, max: …`                                                               | the same                                                       |
| `more than … aggregate terms`                                                                      | the aggregates and the columns the planner gathers for a group |

INDEXED BY behind a common table that reads itself is `no query solution` here already, since its rows never have an
index.

The values of a PRAGMA are not judged here either: `BoundStatement::Pragma` hands them to the connection.

## Limits

Hostile input is an error, never a panic. `SchemaSettings` holds the limits of SQLite with its defaults: `limits` those
of the parser, `trigger_depth` 1000, `trigger_steps` 65,000 statements in a trigger, `schema_objects` 10,000,000 in a
database, and `common_table_sources` 50,000 sources before a statement reads one more common table, where 0 sets no
limit. Beside them:

- **The size of a bound statement.** A statement has at most 1,000,000 bound expressions and sources, `MAXIMUM_SIZE`,
  with those of the views, common tables, and triggers it uses, else `TooLarge`. What an alias or the name of a window
  stands for counts at each place. SQLite has no such bound: a dozen views that each read the one before it twice are
  small texts and a tree without end.
- **The depth of a bound statement.** Expressions and queries nest at most 14,000 levels, `MAXIMUM_DEPTH`, with those of
  the views, else `TreeTooDeep`, so that nothing which goes down the tree overflows a stack of 8 MB. An expression
  counts for one to three levels, a query in an expression for 5, one over a window for 5 more, and a query behind FROM,
  a view, or a common table for 9, each as the room it takes on the stack. A caller of `try_map_parts` that goes down
  with calls of its own has to keep to that room; the walks and `try_rewrite` need no stack. All that SQLite takes stays
  below, but for views that nest where it measures only in part, and for those in a common table that reads itself, both
  as said in "What differs from SQLite". Views and queries past its own limits can get this error in place of the one of
  SQLite.
- **The size of a schema.** `SchemaRows` refuses the rows of a schema table that are together longer than its file. The
  copies of keys and names that its indexes make take at most 100 MB, else `IndexesTooLarge`.
- Every map over names is an ordered one, so no choice of names makes a lookup slow.

## What differs from SQLite

- **Of two faults in one statement** the other one can be reported, and so can the other one of two constraints that the
  present rows violate. A syntax error always goes first, since the whole statement is parsed before a name is looked up.
  A fault in what SQLite computes away, such as behind `0 AND`, can count here and not there, or the other way round.
  A statement that changes rows ends with a fault in its names or against its rules first, then with a foreign key that
  cannot be bound, then with what SQLite finds only as it writes the statement, and last with a fault of the programs that
  its rows set off. Any fault in an ON CONFLICT clause gives way to a foreign key that cannot be bound, as in SQLite. In
  an UPDATE with a FROM clause, three things go before a fault in FROM, in a value, or in WHERE, as in SQLite: `table.*`
  in RETURNING, a foreign key that cannot be bound, also one of a row that REPLACE removes, and a DEFAULT that REPLACE
  needs and that cannot be computed. SQLite decides by the order in which it writes code, so it can report the other
  one: it writes a constant row value last, as in `WHERE (1, 2)`, and of two faults that it finds as it writes the query
  of an UPDATE with a FROM clause it reports the last one. Behind a fault in that query it also reports what a CHECK, an
  index, or a generated column of the target gets wrong, which is left to the planner here. In constant rows of VALUES
  the first wrong row goes before any other fault here, and in SQLite too where a value or a call in it is wrong. A
  constant operand SQLite writes last there as well: `INSERT INTO absent VALUES (1), (1 + (1, 2))` is
  `row value misused` here and `no such table: absent` there. In a statement of tens of thousands of sources with another
  fault, either side can say `too many CTEs` where the other one names that fault, since SQLite counts the sources, with
  those of the views, before it looks at any name. Behind a fault in the recursive part of a common table SQLite looks
  up no further common table, so for the next one in the same FROM clause it says `no such table`, though that one is
  there. Here the message names the fault itself.
- **The order of ANALYZE and REINDEX.** Both go through a database table by table in the order that the hash table of
  SQLite has once it has read the schema. The rowids in `sqlite_stat1`, the questions to the authorizer, and the first
  of several unique indexes that fail follow it. A connection of SQLite that dropped a table since can have another order
  until it reads the schema again.
- **The place of an error** is there for every fault that can have one. SQLite forgets it once it writes the program of a
  trigger or of a foreign key behind the fault. For an ALTER TABLE that adds a CHECK, it can give a place within a query
  of its own, which nobody wrote.
- **A fault in a value nobody needs**: a row value or a query of several columns out of place, a hexadecimal number that
  is too big, or an aggregate without groups is refused here even where SQLite writes no program for the value, such as
  in `EXISTS (SELECT (1, 2))`, in the ORDER BY of a query behind EXISTS, in `WHERE ((1, 2), 3) = ((1, 2), 3)`, for a
  column that an INSERT names twice, or in the ON of a LEFT JOIN that the planner leaves out, as in
  `SELECT t.a FROM t LEFT JOIN u ON u.rowid = (1 OR (t.a, 1))`. So is a comparison by a collation that is not there, even
  where the planner finds the rows by their INTEGER PRIMARY KEY, and a RAISE outside a trigger in a column of a view that
  the query does not read. Beside a constant that decides an AND or an OR they are taken as in SQLite, but for an
  aggregate over the rows of an INSERT, an UPDATE, a DELETE, or a RETURNING, as in
  `UPDATE t SET b = 1 WHERE (SELECT 0 AND count(t.a) FROM u)`, for one within an argument of another aggregate, and for
  any of these faults in the ON of an outer join that is an inner one because of WHERE, or in the arguments of a function
  behind such a join, as in `SELECT max(b) FROM t LEFT JOIN u ON 1 + (0 AND count(*)) WHERE x = 1` and in
  `SELECT 1 FROM t RIGHT JOIN json_each(1 OR (1, 2)) WHERE t.a = 1`. The other way round, four faults are taken here
  where SQLite computes both sides and refuses them: one that an alias brings along with such a constant into an argument
  of a function behind a LEFT, RIGHT, or FULL JOIN, as in `SELECT 1 OR (1, 2) AS n FROM t LEFT JOIN json_each(n)`, one
  beside an alias of 0 where the whole of a WHERE or of an ON is an AND, as in
  `SELECT 0 AS n FROM t WHERE n AND (1, 2)`, one within a window that an ORDER BY names by its column, as in
  `SELECT b FROM t ORDER BY (SELECT min(0 AND count(t.a)) OVER () ORDER BY 1)`, and an aggregate over the rows of a query
  further out, which has no groups there, in the results or the ORDER BY of a query with windows, as in
  `SELECT 1 FROM t WHERE (SELECT count(*) OVER () + (0 AND avg(t.a)) FROM u)`.
- **A foreign key that names `sqlite_master`** hinders no change of the schema here. With `PRAGMA foreign_keys` on, SQLite
  refuses with `foreign key mismatch` each one that removes a row there or writes a column of the key.
- **A fault that ADD COLUMN raises while it judges a row** keeps its message in a program that computes the check itself.
  SQLite computes it in a `PRAGMA quick_check` within the statement and loses the message, so
  `ALTER TABLE t ADD n AS (abs(a)) NOT NULL` over -9223372036854775808 ends there with `SQL logic error` in place of
  `integer overflow`. The code is the same.
- **A WITH on the left of `IN ()`** is in the way of no ALTER TABLE. The value of `x IN ()` is a 0 whatever x is, and the
  parser of SQLite drops x at once. Where it reads a text of the schema for a rename or a DROP COLUMN, it looks into the
  common tables of a query in x once more on the way, and finds faults there that nothing else reports. So
  `CREATE INDEX k ON t((WITH c AS (SELECT *) VALUES (2)) IN ())` is taken by both, and behind it every rename and every
  DROP COLUMN ends there with `error in index k: no tables specified`, or with
  `error in index k after rename: no tables specified` where another table gets a new name. Here it goes on, since the
  index has no fault.
- **ADD COLUMN in a text that was written by hand** keeps every byte of it. SQLite counts the place of the column
  in the text of the row that defines the table, and takes for granted that it begins as CREATE TABLE stores it. Where
  that place falls within a character of the text that gets the column, SQLite loses the rest of the character.
- **An ALTER TABLE under `TextSettings`** is taken where SQLite refuses the statements that it makes for it. Under
  `is_from_schema` a rename is `unsafe use of sqlite_rename_table()` there, and so on for each other form that calls a
  function of SQLite itself. Without `allows_virtual_tables`, ADD COLUMN with a CHECK is
  `no such table: pragma_quick_check`.
- **A view with a column whose collation is not there** is refused by every statement and pragma that asks for its
  columns, but for `table_list`, which counts none. SQLite remembers the columns, so it refuses only the first one and
  takes those behind it, and `table_list` counts them. Where the collation is in a later query of a UNION ALL behind
  FROM, nothing compares by it, and it is taken here. SQLite refuses it where its planner makes one query of that and the
  one around it. It remembers the columns of any other view too. So where the view `v` has a compound that a COLLATE
  orders, with a LIMIT that reads a common table of its own,
  `INSERT INTO v SELECT 1 UNION SELECT 2` is refused there as here, but no more once another statement found the columns.
- **Two queries that SQLite refuses once it rewrites their windows** are taken. In
  `SELECT 2, row_number() OVER () FROM t GROUP BY 1` it reads the constant 2 as the number of a result, which is not
  there. In `SELECT sum(count(*)) OVER () FROM t HAVING 1` it finds no aggregate for the HAVING.
- **The types below a window that SQLite drops.** SQLite finds the types of the queries behind the FROM of a query with
  windows twice. The second time it knows those of a query around it, so `s.b = '1'` compares numbers in
  `SELECT max(s.b = '1') OVER () FROM (SELECT o.y AS b) AS s` over a column `y` of numbers in a query `o` around it, and
  a number with a text without the window. So it is here. But a window that stands in an ORDER BY alone goes with it
  where SQLite sees that nobody needs the order, and then the first types count. Here that is so behind EXISTS, and in a
  query behind FROM the second ones count all the same. Such a query in front of another source, as in
  `SELECT q.n FROM (SELECT s.b = '1' AS n FROM (SELECT o.y AS b) AS s ORDER BY row_number() OVER ()) AS q, t`, gives 1
  here and 0 there. And where the first types lack the collation of a column, SQLite can give NULL for a row in front of
  an IN over windows, as for `('A', 1) IN (SELECT s.b, row_number() OVER () FROM (SELECT o.y AS b) AS s)` with an `y` of
  'a' that compares by `NOCASE`. Here it is 0, as without the window.
- **What the authorizer hears.** A query inside another one is asked for before its columns are read, and SQLite asks for
  it behind the names. Only the planner knows which columns of an inner query nobody needs, so the `Read` without a
  column that SQLite asks for a table read no more can be missing here, or there. SQLite also asks so for a view or a
  common table of which nothing is read, where it computes the rows apart; here only its query is asked for. Nor does
  SQLite ask for the query of `a IN (SELECT …)` where the planner looks into the table itself, for one that never runs,
  as in `1 OR (SELECT …)` and in the ORDER BY of a single row, nor for the functions in a constant row of VALUES behind
  the first one. It also asks for the functions in the DEFAULT of a column that a statement reads, which reading never
  calls; here they are asked for where a statement computes the DEFAULT. ADD COLUMN asks for its `PRAGMA quick_check`
  with the rest, and SQLite only as the statement runs. Once an INSERT has a fault, nobody is asked here for what the
  programs do that SQLite writes behind it. SQLite asks, but no answer changes the refusal or its message. For a column
  that the USING of a FULL JOIN shares, each table is asked for in its own database, where SQLite names the database of
  the last one for all of them, and asks for none where that is a query. An alias in WHERE asks once more for the column
  of a table that it stands for, as in SQLite, but not for that of a query beside a table, as in
  `SELECT s.x AS z FROM (SELECT …) AS s, t WHERE z`.
- **A column that RETURNING may not read** is NULL where the authorizer answers `Ignore`, as in any other query. SQLite
  asks as well, and gives the value all the same.
- **A query behind FROM that the authorizer ignores** gives no row. SQLite makes many of these one with the query around
  them and forgets the answer then, so `SELECT a FROM v` gives every row there where the query of the view `v` is
  ignored.
- **Several constant rows of an INSERT whose query the authorizer ignores** all stay out, like those of any other query
  that is ignored. In SQLite only the first one does where it has a routine give the rows, so
  `INSERT INTO t VALUES (1), (2)` inserts the 2 there.
- **A name that is not there, in a query that the authorizer ignores**, refuses the statement, and the columns of the
  query are asked for all the same. SQLite looks at nothing of a whole SELECT that is ignored, nor of the query that an
  UPDATE with a FROM clause has, so it takes `SELECT nosuch FROM t` and `UPDATE t SET b = nosuch FROM u`. Neither has a
  row here or there.
- **The rowid of a virtual table whose UPDATE the authorizer ignores** stays as it is, like that of any other table.
  SQLite changes it all the same.
- **A compound that a COLLATE orders, in a trigger, within ON, and behind WINDOW**, is ordered outside as anywhere else,
  as in `SELECT 'a' UNION SELECT 'A' ORDER BY 1 COLLATE nocase`. SQLite writes no query around it there, merges its
  queries by that collation, and loses one of these two rows. What stands in LIMIT reads the common tables of the
  compound in a trigger and within ON, as in SQLite, and nowhere else.
- **The depth of nested queries.** SQLite measures only in part how high the expressions are in a row value, in a FILTER,
  in a window, and in the ORDER BY of the arguments of an aggregate. Where a few hundred views or aliases nest there with
  more around them, some are `TreeTooDeep` that it takes. Its measure itself is matched for row values alone, so in the
  other places some are taken that it refuses. What SQLite computes while it parses, such as `x NOT IN ()`, counts as
  written, as in `sqlite_syntax`, and so do several constant rows of VALUES in a query, which SQLite writes the program
  for while it parses. So it can take such expressions where the limit on their depth refuses them here. The other way
  round, the copies that SQLite makes behind the names count to no limit here: a COLLATE around each result of a
  compound that it merges, and the longer condition of a chain of USING with a RIGHT JOIN, each one level at most.
- **Recursions inside of each other.** Where the queries that read their own common table give a column another affinity
  than the first ones do, they are bound a second time, with all that stands in them. So each such recursion within the
  last one doubles the work, and of views that each read the one before in such a query, as in
  `SELECT 1 UNION ALL SELECT x.a FROM c, v1 AS x`, the 14th is refused with `too many CTEs`. With the same affinity 777
  of them nest, and the next one is `TreeTooDeep`. SQLite takes 998 either way.
- **A subquery in the target of ON CONFLICT** has the authorizer asked for a SELECT. SQLite only compares the target.
- **Damaged roots.** A table or an index with the root 0, or an index with the root 1, is `invalid rootpage`. SQLite
  takes it, and fails later or reads the wrong tree. Under `writable_schema` the object is there without a root.
- **A result column whose name is there three times already** gets the next number that is free. SQLite takes a random
  one.
- **A shadow table whose suffix holds an underscore** is one from the start. SQLite takes it for any other table until
  something connects its virtual table, unless the row of that one stands behind its own.
- **A temporary trigger on a bare name of a table in another database** follows that name whenever a schema is read.
  SQLite keeps the table it had until it reads the temporary schema again. One whose table was gone at such a read, which
  SQLite forgets, is there again as soon as a database with the table is attached, and in SQLite with the next read.
- **Five or more temporary triggers on tables of other databases** run in the order they were made. SQLite takes the
  order of its hash table.
- **`PRAGMA table_list`** has its rows in the order of the catalog, where SQLite has that of its hash table.
- **A virtual table named `sqlite_sequence` or `sqlite_stat1` to `sqlite_stat4`**, which only `writable_schema` can make,
  keeps its rows where DROP TABLE, DROP INDEX, a rename of a table, or ANALYZE of one table or index changes them in
  SQLite.
- **The CREATE TABLE by which a module declares its table** can have any name for the table. SQLite refuses one in a
  database that is not there and one that begins with `sqlite_`.
- **The index of the key that a module declares** has the name of the table in its own, as in `sqlite_butoindex_t_1`.
  SQLite puts the name there that the module gives the table in its declaration.
- **A limit on columns that is lowered later** counts for every virtual table. SQLite goes on with one that it connected
  before.
- **VACUUM** runs no text of the schema anew. So it goes on where SQLite fails at a function or at the collation of a
  column that is gone, and keeps each text as it is. It asks the authorizer for nothing: the ATTACH that SQLite asks for
  is the affair of the connection that runs the VACUUM. It refuses a schema that somebody wrote to where a row does not
  stand for the table or the index of its name, and SQLite can lose such a table.
- **`regexp` and the functions SQLite has for itself alone** are the affair of the registry, which knows the names of the
  latter.

## License

Apache License 2.0, see [LICENSE](LICENSE).
