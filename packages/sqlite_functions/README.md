# @rattlebell/sqlite_functions

The built-in functions of [SQLite 3](https://sqlite.org/lang_corefunc.html), for Rattle: scalar, mathematical,
aggregate, and window functions and the dates, over the function traits of `sqlite_vm`, with a registry that an
application adds its own to.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

## License

Apache License 2.0, see [LICENSE](LICENSE).
