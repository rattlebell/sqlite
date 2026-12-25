# @rattlebell/sqlite_fts5

[FTS5](https://sqlite.org/fts5.html), the full text search of SQLite 3, for Rattle. The package grows part by part: so
far it has the tokenizers, the options of a table, the query language, and the index, on the same bytes as SQLite, which
the virtual table builds on.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

## API

- `Tokenizer` is the trait of what makes tokens of a text: `tokenize` hands each `Token` to a `TokenSink`, which can
  break off, and `serves` says whether an index over its tokens answers `LIKE` or `GLOB`, a `PatternOperator`. A token
  with `is_colocated` stands at the place of the one before it, as a synonym. `TokenizeReason` says what the tokens are
  for, so that a tokenizer can give synonyms for a row alone or for a query alone.
- `Tokenizers` holds the tokenizers of a connection by their names. `new` has the four of SQLite, `unicode61`, `ascii`,
  `porter`, and `trigram`, with their options, and `default` has none. `register` adds a `TokenizerFactory`, which makes
  a tokenizer from the arguments behind its name in the option `tokenize`, and `create` makes one from the words of
  that option. A `TokenizerCreationError` is a name that nothing has or arguments that the tokenizer refuses, in the
  words of SQLite, and a `TokenizerError` what a tokenizer says that cannot be made or cannot go on.

`Tokenizers` holds functions, so it has no comparison and no hash.

## What differs from SQLite

- **Damage in the index** is an error in a few places where SQLite reads on behind it: a position list that ends within
  a number, a column that the table does not have, a segment that is named twice, one without a valid id or with a last
  leaf and no first one, pages of a doclist index out of order, a leaf that names a place in its header or behind its
  content for its first term, a term that ends behind the content of its leaf, one without a row before the next term
  of its leaf, a next term on an earlier leaf, and a position list that goes on over the next term of its leaf, or over
  a row or a term which begins on a later leaf. A step to a later row does not read the lists between, so it can pass
  damage that the integrity check finds.
- **Damage in the tombstones** of a table with `contentless_delete` is an error of a delete that reads it: a page
  shorter than its header and 32 slots, and a rowid that stands there twice.
- **The tombstones of a segment** grow to 256 MiB, or to 8 times what they took before where that is more. A delete that
  needs more is refused as full, where SQLite tries more pages without an end.
- **The tokens that one query matches** take up to 256 MiB of memory where it holds them: in a table with `tokendata`,
  and for a prefix when the caller asks which token stands where. A query that needs more is refused as full, where
  SQLite has no limit.
- **A page size above 65516** counts as 65516. SQLite writes leaves there whose size does not go into their header, and
  cannot read them again.

## License

Apache License 2.0, see [LICENSE](LICENSE).
