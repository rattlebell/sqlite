# @rattlebell/sqlite_fts5

[FTS5](https://sqlite.org/fts5.html), the full text search of SQLite 3, for Rattle: the module `fts5` for the virtual
tables of `sqlite_vm`, with the tokenizers and the auxiliary functions of SQLite, `bm25`, `highlight`, `snippet`, and
`fts5_get_locale`, and with those that a program adds. Its tables have the shadow tables of SQLite, so each of the two
reads and writes what the other wrote. It parses no SQL of its own: what it does to its shadow tables runs as statements
of the connection. Beside it stands the module `fts5vocab`, whose tables show the terms of a table of FTS5, by column,
by term, or by instance.

The section below says what its proofs cover. The functions of the API are partial, so a `#[total]` caller cannot call
them yet.

## What is proven

`bell check` proves these claims in the words of `specs/`, which follow the functions of `fts5_index.c`,
`fts5_storage.c`, `fts5_varint.c`, `fts5_buffer.c`, `fts5_config.c`, `fts5_expr.c`, and `fts5parse.y` of SQLite that
they name, since no document says how FTS5 keeps its values, reads a query, or looks for a phrase. The contracts in
`src/` state what one function does, and the lemmas in `lemmas/` what follows.

Of a number in a block (`core/numbers.rt`), for any bytes that a file holds:

- It is read exactly as the varint that stands there, and where the block ends before it does, as if zeros stood behind
  the end. In a position list and in the sizes of a row such a number is none instead. Of the numbers that SQLite reads
  into 32 bits the lowest 31 bits count.

Of a position list and of a set of columns (`core/position.rt`):

- Any bytes read as exactly the places that their numbers lead to. The list ends where the bytes break off, and where
  the number behind a column is no step.
- Each place takes at least one byte, so a list never has more places than bytes, and a reader of it ends. A reader that
  begins behind a place goes on as one that read up to there.
- A place that is written adds exactly its bytes, and one before the last one adds none and changes nothing.
- Places in ascending order, of which each column and each offset plus 2 is below 2^31, read back as they were. Equal
  ones count as ascending.
- A set has exactly the columns that it is given, its complement exactly the others below a bound, and what two sets
  share is exactly what both have. Each is made without a panic.

Of the record of the structure (`core/index/structure.rt`, `core/store.rt`), for any bytes that a file holds:

- It is a structure exactly where its bytes state one, or it is refused, and the reader ends and never panics. It
  refuses what SQLite does, and also a segment without a valid id, one with a last leaf and no first one, and one whose
  last origin is the highest that 64 bits hold, so that the next write could get none.
- What is read has at most 2,000 levels and at most 2,000 segments. No level merges more segments than it has, the one
  behind a level that merges has a segment, and the top one merges none.
- A segment has an id from 1 to 65,535. Its leaves have numbers from 1 to 2,147,483,392, and the first one is never
  behind the last. The types have no other value.
- Every structure is written as the format states it, with a 0 for a cookie of more than 31 bits. One that is as sound
  as what is read, whose tombstone pages fit 31 bits, and whose segments have origins only where the next write gets
  one reads back as it was, but for such a cookie and for the origin of the next write. That one is the highest of the
  last origins plus 1, and the record does not hold it.

Of the totals and the sizes of a row (`core/sizes.rt`):

- Any bytes read as totals for any number of columns, and what a short record lacks is 0. Totals read back for the same
  number of columns.
- A count that would grow past 64 bits is an error and stays as it was, and so does the count of the rows where a row is
  taken out and it would fall below 0. That of a column which falls below 0 is an error too, but stays there, as in
  SQLite. A column that the totals lack is an error that changes nothing.
- A row that broke off, and one of a table with `contentless_delete=1`, is taken out without a look at any count, as in
  SQLite. A count can then fall below 0, or begin again at the other end of 64 bits.
- The sizes of a row are read where the record has one for each column and nothing behind them, and any other record is
  refused as damage. Sizes below 2^31 read back.

Of a key of the index (`core/index/keys.rt`):

- It is the byte of its index and the bytes of the term. How many bytes two terms share at their start, and how many the
  first characters of a term take, are exactly what SQLite counts.

Of a leaf (`core/index/leaf.rt`), for any bytes that a file holds:

- It is a leaf exactly where its header is sound: the content ends behind the four bytes of the header and not behind
  the block. Every question to one ends without a panic, at any offset.
- The offsets of its terms end, and each takes at least one byte of the footer.
- What it has of a list that goes on from the leaf before is the start of its content, at most as long as the rest of
  the list. There is none where a row or a term begins before the list is over.
- A leaf is written only where each term stands in the content and behind the one in front of it, and where the first
  rowid and the end of the content fit two bytes. It reads back with its content, its first rowid, and its terms.

Of the entries of a doclist (`core/index/entry.rt`), for any bytes that a file holds:

- They are read as exactly the rows that their bytes lead to, with zeros behind the end. Each takes at least one byte,
  so a reader of them ends.
- Rows that are written one behind the other read back, where each has another rowid than the one before it and a list
  of fewer than 2^30 bytes. With `detail=none`, where a row has no list, its entry has to say that the row has the term
  or is deleted.

Of the filter of columns (`core/index/column_filter.rt`), for any bytes that a file holds:

- It ends without a panic. It cuts a list at each byte 1 where a number could begin, and appends exactly the parts of
  the columns asked for. With `detail=column` it appends those of the columns in the list that are asked for.
- It refuses a list exactly where a number is cut off, and with `detail=column` also where a step is below 2 or leads to
  a column that the table does not have. What stands in front of the damage was appended then.
- Of a list that was written for places that read back, as said above, it keeps the list that is written for those in
  the columns asked for, and so those places.
- On a damaged list it can keep other places than a reader finds, as in SQLite. Of the bytes `80 01 05 02` a reader
  gives a place in column 5, and the filter takes them all for column 0. Of `01 03 01 05 02` the filter keeps a place in
  column 5, and a reader gives none.

Of a page of tombstones (`core/index/tombstones.rt`), for any bytes that a file holds:

- Its header and the rowid in any slot are read as if zeros stood behind the end.
- Whether it holds row 0 is answered by its header, and any other row by the slots from the one of its rowid on, up to
  the first free one. Each slot is looked at once at most, also where none is free.

Of a page of a doclist index (`core/index/doclist/index.rt`), for any bytes that a file holds:

- It is read as exactly the entries that its bytes name, with zeros behind the end, and always as at least one. Behind
  the first one, a zero is a leaf without a rowid, and no entry names a page past the lowest number that no leaf can
  have.
- A reader stands on an entry at any time. A step goes to the next one in its direction, or stays and is at the end.

Of the merge of the doclists of many terms (`core/index/doclist/merge.rt`), for any rows and any bytes as their lists:

- It ends without a panic, and damage is its only error.
- A row stands with exactly its bytes at the end of the doclist that grows, or begins another one where its rowid is not
  behind the last one. Only there can it fail.
- The lists of one row merge exactly where at least two of them begin with a place. Any others are refused as damage.
- With `detail=none`, two doclists become the one with the rowids of both, always the lower one of the two that come
  next, and a rowid that both have next once.

Of the lexemes of a query (`core/query/lexer.rt`, `core/quoting.rt`), for any bytes:

- What stands at the start of a text is exactly the lexeme that SQLite takes there, the end, or one of two faults: a
  quote that nothing closes, or a byte that begins no lexeme. Looking for it ends without a panic.
- Each lexeme but the end takes at least one byte, and none takes more than there are. So whoever takes one behind the
  other comes to the end, and a text has never more lexemes than bytes. At the end and at a fault nothing is taken.
- How many bytes a bareword has, and a quoted text, in which a double quote stands for itself, is exact too.

Of the tree of a query (`core/query/tree.rt`, `core/query.rt`):

- Every query that is read from a text or a pattern, made of one phrase, or joined of two others is at most 256 levels
  deep. Each number in its tree is one of its phrases, and each group names at least one. Two queries join only where
  both are like that, also where a caller made them by hand, and any other is refused.
- Two parts of a query join to exactly the node of the operator over both. An AND takes the parts of an AND in its place,
  and an OR those of an OR, and the phrases of one side count behind those of the other. A join is refused exactly where
  that node is more than 256 levels deep.
- A filter of columns takes exactly the groups out whose phrases had columns and share none with it. Of each phrase with
  a token it leaves the columns that both have, or its own where the phrase had none.

Of the grammar of a query (`core/query/grammar.rt`, `core/query/parser.rt`), for any bytes:

- It ends without a panic, however deeply a text is nested. Each level takes room on a stack of 99 symbols, as in
  SQLite, and a query that needs more is refused. Each round of a loop takes a lexeme.
- It gives the steps that build the query, and each one finds the parts that it joins. Where there is no fault, it came
  to the end of the text, and one part is left, the query. What a step does ends without a panic too.
- Between the steps the tokenizer is asked for the tokens of each text. It can be code of a program, so whether the
  whole reader ends rests on it.

Of the places of a phrase (`core/evaluation/places.rt`), for any bytes as the lists of its tokens:

- Each place that the search finds begins the phrase: every token stands in the same column at its distance from it, in
  a phrase of at most 2^31 tokens. Where the phrase has to begin its column, the place has the offset 0. The search ends
  without a panic.
- Where no list goes back to an earlier place, the search finds each place that begins the phrase, in their order, also
  where a list has a place twice, as for a token that a text has twice there. The list it writes reads back as the
  places found where each offset plus 2 is below 2^31. Where no list has a place twice, each is found once.
- On a damaged list, whose places go back, it can pass a place where the phrase stands.

Of a text with its locale (`locale.rt`):

- Any bytes behind the mark are read as the locale up to the first NUL and the text behind it, or refused without one. A
  locale that holds no NUL reads back with its text.

Not proven, only tested:

- That `<` on places answers as their order does.
- That the numbers of the record fit into memory: a segment is kept only once it was read, and never more than the
  record said, which is at most 2,000.
- That no two segments have the same id, which a structure that is read does not promise: a change of the index looks
  for it first. Which id is free, which levels a merge reads, and how a segment moves up to another level.
- Which rowid a block has, and that no two blocks have the same one.
- Which prefix indexes a token goes into, and with which start of it.
- That the mark of a locale belongs to its connection.
- That a walk over the terms and the rows of a segment, of many segments at once, or under a filter of columns ends and
  never panics on damaged leaves, and which rows it gives.
- Which pages of the index a reader loads, and that its walk over the levels of a doclist index ends. How a write
  spreads terms and rows over leaves, and which slot of the tombstones a deleted row gets.
- Which rows and places the merge of doclists with position lists gives, and that equal ones come in the order of
  SQLite.
- Which tree the reader of a query gives for a text, and that it tells the first fault in the words of SQLite.
- Which rows a query finds. That the search for `NEAR` ends without a panic, and which places of its phrases it leaves.
  The tokenizers, the auxiliary functions, and everything that reads or writes a table.

That the files of `specs/` say what SQLite does is for a reader to compare.

## Example

The modules for one connection:

```rust
use rattlebell__sqlite_fts5::Fts5;

let fts5 = Fts5::new();
let names: Vec<String> = fts5.modules().iter().map(|module| module.name().to_string()).collect();
assert_eq!(names, ["fts5", "fts5vocab"]);
```

## API

- `Fts5` is FTS5 for one connection. `modules` gives what the connection registers, `add_tokenizer` adds a tokenizer
  that the option `tokenize` can name, and `add_function` an `AuxiliaryFunction`, which gets a `MatchContext`. Both also
  reach the modules that were given out before. A name replaces the same one, whatever the case of A to Z, also one of
  SQLite: a `bm25` of the program is then the default of the column `rank` too. `add_function` refuses a name that no
  function of SQL can have, with the `DefinitionError` of `sqlite_functions`, and keeps nothing of it.
- `Fts5::register_functions` registers the functions of SQL in a `FunctionRegistry`: `fts5_locale`, `fts5_insttoken`,
  `fts5_source_id`, and each auxiliary function by its name, so that a statement which names one compiles. Without a
  table of FTS5 as its first argument such a one fails with `unable to use function … in the requested context`. A
  function that the program registered under the name of an auxiliary one stays.
- `Tokenizer` is the trait of what makes tokens of a text: `tokenize` hands each `Token` to a `TokenSink`, which can
  break off, and `serves` says whether an index over its tokens answers `LIKE` or `GLOB`, a `PatternOperator`. A token
  with `is_colocated` stands at the place of the one before it, as a synonym. `TokenizeReason` says what the tokens are
  for, so that a tokenizer can give synonyms for a row alone or for a query alone.
- `Tokenizers` holds the tokenizers of a connection by their names. `new` has the four of SQLite, `unicode61`, `ascii`,
  `porter`, and `trigram`, with their options, and `default` has none. `register` adds a `TokenizerFactory`, which makes
  a tokenizer from the arguments behind its name in the option `tokenize`, and `create` makes one from the words of
  that option. A `TokenizerCreationError` is a name that nothing has or arguments that the tokenizer refuses, in the
  words of SQLite, and a `TokenizerError` what a tokenizer says that cannot be made or cannot go on.

`Fts5` and `Tokenizers` hold functions, so they have no comparison and no hash. `MatchContext` has none of the usual
derives, since it holds the statement of the machine that calls the function, borrowed for that call.

## What a connection has to give

- **Its machine needs an `SqlCompiler` before a table can be made or read**, by `Machine::set_sql_compiler`. What that
  has to hold stands in the README of `sqlite_vm`, under "What the compiler of a connection has to hold".
- **The statements of a table run without the defensive setting**, whatever the connection has, since they write the
  shadow tables that this setting keeps from every other statement.
- **One `Fts5` for each connection**, whose `modules` and functions it registers. A blob of `fts5_locale()` is known by
  random bytes that belong to one `Fts5`.
- **`register_functions` again after each `add_function`**, since the name of a new function is known to the registry
  only then. A second call changes nothing else.

## What a caller can rest on

- **A table answers as that of SQLite 3.55.0**, with the same messages, and its shadow tables get the same bytes, but
  for what the next point and the section "Where it differs" name.
- **What a statement adds waits in memory** until a savepoint, a read, or the end of the transaction writes it out, and
  a rollback drops it. A read in the middle of a transaction writes it out, so the file can then hold a segment more
  than one of `sqlite3`. It can hold one less where an integrity check or a prefix is asked between a DELETE and an
  INSERT of one rowid, behind which SQLite does not let the terms of the row grow. The answers are the same.
- **The kind of the content decides which changes a table takes.** One without content takes no DELETE and no UPDATE of
  what it indexes, and with `contentless_delete=1` an UPDATE of every indexed column alone. One with external content
  reads the old texts from there, so the content table has to change after the index.
- **A failed change can leave the terms of its row and the totals behind** as they were when it met the fault, where it
  has no savepoint of its own, as in SQLite, down to totals below 0. After a tokenizer that failed in the middle of a
  row every change is `fts5 tokenizer error`, and so is the COMMIT, until a rollback.
- **A tokenizer that the connection lacks** fails a CREATE. A table that is there already connects all the same: it can
  be dropped, renamed, and read without a query, and the tokenizer is made as soon as a statement needs it. Only
  `trigram` with arguments that it refuses fails at the connect, as in SQLite, so such a table cannot be dropped either.
- **Damage in the shadow tables** is an error of the statement that meets it, in the words of SQLite, or a line of
  `PRAGMA integrity_check`. A message can hold the name of the table, but no text of a row.

## Where it differs

- `last_insert_rowid()` after a DELETE in a table with `contentless_delete=1` can be the id of another block of the
  index than in SQLite, as this package saves the structure of the index at once.
- `total_changes()` can be higher than in SQLite: by 1 after each change of a setting, whose number a statement writes
  here into the structure of the index, and by the rows that a read in the middle of a transaction writes out.
- **`changes()` behind a read in the middle of a transaction** stays that of the last change, also once the next
  statement ends. SQLite writes the rows that wait out later, at a COMMIT, a SAVEPOINT, or a change of the schema, or as
  the read begins, for a scan of `fts5vocab` and for a MATCH on a table with `tokendata=1`, and `changes()` counts the
  last of these writes there. Behind that MATCH its `last_insert_rowid()` is the id of a block of the index too, where
  it stays that of the last INSERT here.
- A blob of `fts5_locale()` that a table without `locale=1` meets while it takes a row out is read as its text. SQLite
  takes the random bytes of the blob for text there, and leaves the terms of the row in the index.
- A table without a column whose shadow tables exist already is told that it has no column, and not that they exist.
- **A virtual table in the place of a shadow table**, which a file that somebody wrote to can have, is read, renamed,
  emptied, and dropped with the table where SQLite does so. Where it is a table of FTS5 with another one in such a
  place, and so on, a statement goes down only as far as statements nest, at most 16 deep, and is `statements nested too
  deep` behind that. SQLite has no such bound: a file with 900 of these tables ended it by an overflow of a stack of
  512 kB. A rename can also give a shadow table of such a virtual one the name that the outer table had, as that of
  `a_data_data` to `a` does where `a_data_data_data` is a table of FTS5. It is taken here, since all names differ behind
  it. SQLite refuses it, because it reads the schema anew only behind the first table that gets its new name.
- **Damage in the index** is an error in a few places where SQLite reads on behind it: a column that the table does not
  have where a query over some columns reads it with `detail=column`, a segment that is named twice, one without a valid
  id or with a last leaf and no first one, pages of a doclist index out of order, a leaf that names a place in its
  header or behind its content for its first term, a term that ends behind the content of its leaf, one without a row
  before the next term of its leaf, a next term on an earlier leaf, and a position list that goes on over the next term
  of its leaf, or over a row or a term which begins on a later leaf. A step to a later row does not read the lists
  between, so it can pass damage that the integrity check finds, and it ends behind the last leaf that the structure
  names, where SQLite can go on to the leaf that such a list made it read.
- **A position list that ends within a number** ends before it, or is an error where a query over some columns, or one
  for a prefix, reads it. SQLite takes the bytes behind the list for the rest of the number, which gives a place that
  the row does not have, or an error.
- **A column that the table does not have**, which only damage can name, is the last column of the table in
  `phrase_columns`, where SQLite gives the number from the index. With `detail=column` both give that number.
- **Damage in the tombstones** of a table with `contentless_delete` is an error of a delete that reads it: a page
  shorter than its header and 32 slots, and a rowid that stands there twice. More pages than memory has room for are
  damage too, where SQLite is `out of memory`.
- **The tombstones of a segment** grow to 256 MiB, or to 8 times what they took before where that is more. A delete that
  needs more is refused as full, where SQLite tries more pages without an end.
- **The tokens that one query matches** take up to 256 MiB of memory where it holds them: in a table with `tokendata`,
  and for a prefix when the caller asks which token stands where. A query that needs more is refused as full, where
  SQLite has no limit.
- **`instance_token` gives tokens that SQLite misses**: in a table with `tokendata` where the reader of one token is
  ahead of the row, and for a prefix in descending order with `detail=none`.
- **`ORDER BY rank` with a function of SQL alone**, such as `abs()`, fails with `no such function`, where SQLite sorts
  by it. Such a function sees only the number of the cursor, so it ranks nothing.
- **The last bits of `bm25`** can be others, since it takes the real nearest to each logarithm, and SQLite the one that
  the C library gives. With glibc 2.39 about one weight of a phrase in 1600 differs.
- `snippet` without a query is `out of memory` as in SQLite, but with the result code 1 and not 7.
- **A scan of `fts5vocab` that the index changes under** ends with `query aborted`, as in SQLite, but with the extended
  code 516 in place of 4. It also ends so where another read of the transaction writes out rows that waited.
- **An empty term**, which a tokenizer can give, is always NULL in `fts5vocab`. SQLite has an empty text for it once a
  join begins the scan again.
- **A term outside the main index**, which only damage puts among its terms, ends a scan of `fts5vocab`. SQLite goes on
  behind some of them.
- **A page size above 65516** counts as 65516. SQLite writes leaves there whose size does not go into their header, and
  cannot read them again.

## What is left out

- FTS3 and FTS4, which have shadow tables of another kind.
- The function `fts5`, which hands the C interface to an extension. `Fts5` takes the tokenizers and functions of a
  program itself.
- `fts5_decode`, `fts5_expr`, and the other functions for debugging, which only a test build of SQLite has.

## License

Apache License 2.0, see [LICENSE](LICENSE).
