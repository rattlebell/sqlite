# @rattlebell/sqlite_rtree

The [R-tree of SQLite 3](https://sqlite.org/rtree.html), for Rattle: tables of boxes in 1 to 5 dimensions that find what
overlaps a box without a look at every row. The tables are modules of `sqlite_vm`, and their trees have the format of
SQLite byte for byte, so each of the two reads and changes what the other wrote.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.
