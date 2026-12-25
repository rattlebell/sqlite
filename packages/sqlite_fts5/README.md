# @rattlebell/sqlite_fts5

[FTS5](https://sqlite.org/fts5.html), the full text search of SQLite 3, for Rattle. The package grows part by part: so
far it has the tokenizers, the options of a table, and the query language, which the index and the virtual table build
on.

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

## License

Apache License 2.0, see [LICENSE](LICENSE).
