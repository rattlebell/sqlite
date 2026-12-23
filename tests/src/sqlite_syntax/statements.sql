-- The statements the parser and the printer of sqlite_syntax are held to, by the test program and against sqlite3.
--
-- A blank line ends a block. A block that begins with `--` is a heading. Any other is one statement, which may take several
-- lines, and at its end, on a line of its own, stands
--   `=> ` with the text the printer gives, where that is another one, or
--   `!! ` with the message the statement is refused with.

-- select

SELECT a, b FROM t

select a b, "c d" from main.t where a<5
=> SELECT a AS b, "c d" FROM main.t WHERE a < 5

SELECT a FROM t WHERE
!! incomplete input

SELECT a FROM FROM t
!! near "FROM": syntax error
