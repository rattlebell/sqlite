-- The statements the parser and the printer of sqlite_syntax are held to, by the test program and against sqlite3.
--
-- A blank line ends a block. A block that begins with `--` is a heading. Any other is one statement, which may take
-- several lines, and at its end, on a line of its own, stands
--   `=> ` with the text the printer gives, where that is another one, or
--   `!! ` with the message the statement is refused with.
--
-- The groups follow the grammar of SQLite, parse.y, from its top to its end. The statements name the tables t(a, b, c),
-- u(x, y), and "order"("group", "a b"), the view w(a, b), the index i on t(a), and the trigger r on t. What they create
-- is called n. A statement that is taken need not run: it may name a column or a function that does not exist.

-- one statement and the semicolons around it

SELECT 1

SELECT 1;
=> SELECT 1

; ;; SELECT 1;
=> SELECT 1

  select
	1  ;
=> SELECT 1

SELECT 1 SELECT 2
!! near "SELECT": syntax error

FOO
!! near "FOO": syntax error

1
!! near "1": syntax error

(SELECT 1)
!! near "(": syntax error

, SELECT 1
!! near ",": syntax error

-- EXPLAIN

EXPLAIN SELECT a FROM t

explain query plan select a from t
=> EXPLAIN QUERY PLAN SELECT a FROM t

EXPLAIN QUERY PLAN DELETE FROM t WHERE a = 1

EXPLAIN CREATE TABLE n(a)

EXPLAIN
!! incomplete input

EXPLAIN;
!! near ";": syntax error

EXPLAIN EXPLAIN SELECT 1
!! near "EXPLAIN": syntax error

EXPLAIN QUERY SELECT 1
!! near "SELECT": syntax error

EXPLAIN QUERY PLAN
!! incomplete input

EXPLAIN PLAN SELECT 1
!! near "PLAN": syntax error

-- transactions and savepoints

BEGIN

begin transaction
=> BEGIN

BEGIN TRANSACTION first
=> BEGIN

BEGIN DEFERRED
=> BEGIN

BEGIN DEFERRED TRANSACTION
=> BEGIN

BEGIN IMMEDIATE

BEGIN IMMEDIATE TRANSACTION "a name"
=> BEGIN IMMEDIATE

BEGIN EXCLUSIVE

begin exclusive transaction 'x'
=> BEGIN EXCLUSIVE

BEGIN WORK
!! near "WORK": syntax error

BEGIN DEFERRED IMMEDIATE
!! near "IMMEDIATE": syntax error

BEGIN TRANSACTION first second
!! near "second": syntax error

COMMIT

COMMIT TRANSACTION
=> COMMIT

COMMIT TRANSACTION first
=> COMMIT

END
=> COMMIT

END TRANSACTION first
=> COMMIT

COMMIT AND CHAIN
!! near "AND": syntax error

ROLLBACK

ROLLBACK TRANSACTION
=> ROLLBACK

ROLLBACK TRANSACTION first
=> ROLLBACK

SAVEPOINT first

SAVEPOINT 'a name'

SAVEPOINT savepoint

SAVEPOINT
!! incomplete input

SAVEPOINT 1
!! near "1": syntax error

RELEASE first
=> RELEASE SAVEPOINT first

RELEASE SAVEPOINT [a name]

RELEASE SAVEPOINT savepoint

RELEASE SAVEPOINT
!! incomplete input

RELEASE main.first
!! near ".": syntax error

ROLLBACK TO first
=> ROLLBACK TO SAVEPOINT first

ROLLBACK TO SAVEPOINT first

ROLLBACK TRANSACTION TO first
=> ROLLBACK TO SAVEPOINT first

ROLLBACK TRANSACTION second TO SAVEPOINT savepoint
=> ROLLBACK TO SAVEPOINT savepoint

ROLLBACK TO
!! incomplete input

ROLLBACK FROM first
!! near "FROM": syntax error

-- CREATE TABLE: its head and its options

CREATE TABLE n(a)

create table if not exists n (a, b)
=> CREATE TABLE IF NOT EXISTS n(a, b)

CREATE TABLE main.n(a)

CREATE TEMP TABLE n(a)

CREATE TEMPORARY TABLE IF NOT EXISTS n(a)
=> CREATE TEMP TABLE IF NOT EXISTS n(a)

CREATE TABLE temp.n(a)

CREATE TABLE 'a name'("b c", [d e], `f g`, 'h i')

CREATE TABLE n AS SELECT a, b FROM t

CREATE TEMP TABLE IF NOT EXISTS n AS WITH x AS (SELECT 1) SELECT * FROM x ORDER BY 1 LIMIT 2

CREATE TABLE n AS VALUES (1, 2), (3, 4)

CREATE TABLE n(a) WITHOUT ROWID

CREATE TABLE n(a) without rowid
=> CREATE TABLE n(a) WITHOUT ROWID

CREATE TABLE n(a INT) STRICT

CREATE TABLE n(a INT PRIMARY KEY) strict, without rowid
=> CREATE TABLE n(a INT PRIMARY KEY) WITHOUT ROWID, STRICT

CREATE TABLE n(a INT PRIMARY KEY) WITHOUT ROWID, STRICT, STRICT
=> CREATE TABLE n(a INT PRIMARY KEY) WITHOUT ROWID, STRICT

CREATE TABLE n(a INT), STRICT
=> CREATE TABLE n(a INT) STRICT

CREATE TABLE n(a) fast
!! unknown table option: fast

CREATE TABLE n(a) WITHOUT oid
!! unknown table option: oid

CREATE TABLE n(a) "strict"
!! unknown table option: "strict"

CREATE TABLE n(a) WITHOUT 'rowid'
!! unknown table option: 'rowid'

CREATE TABLE n(a INT) STRICT, ROWID
!! unknown table option: ROWID

CREATE TABLE n(a) STRICT WITHOUT ROWID
!! near "WITHOUT": syntax error

CREATE TABLE n(a) STRICT,
!! incomplete input

CREATE TABLE n(a) WITHOUT
!! incomplete input

CREATE TABLE n
!! incomplete input

CREATE TABLE
!! incomplete input

CREATE
!! incomplete input

CREATE t
!! near "t": syntax error

CREATE TEMP n(a)
!! near "n": syntax error

CREATE UNIQUE TABLE n(a)
!! near "TABLE": syntax error

CREATE TABLE IF EXISTS n(a)
!! near "EXISTS": syntax error

CREATE TABLE a.b.c(d)
!! near ".": syntax error

CREATE TABLE n()
!! near ")": syntax error

CREATE TABLE n(a
!! incomplete input

CREATE TABLE n(a,)
!! near ")": syntax error

CREATE TABLE n(a b, , c)
!! near ",": syntax error

CREATE TABLE n(1)
!! near "1": syntax error

CREATE TABLE n(a.b)
!! near ".": syntax error

CREATE TABLE n(a) AS SELECT 1
!! near "AS": syntax error

CREATE TABLE n AS (SELECT 1)
!! near "(": syntax error

CREATE TABLE table(a)
!! near "table": syntax error

-- the types of columns

CREATE TABLE n(a INTEGER, b varchar(255), c DECIMAL(10, 2), d DOUBLE PRECISION, e "long text", f 'x' [y])

CREATE TABLE n(a DECIMAL ( -10 , +2 ), b NATIVE CHARACTER (70), c real(1.5))

CREATE TABLE n(a unsigned /* very */ big int, b any)

CREATE TABLE n(a match, b like key, c no action, d "generated always")

CREATE TABLE n(a INT(1, 2, 3))
!! near ",": syntax error

CREATE TABLE n(a INT(x))
!! near "x": syntax error

CREATE TABLE n(a INT())
!! near ")": syntax error

CREATE TABLE n(a INT(1) UNSIGNED)
!! near "UNSIGNED": syntax error

CREATE TABLE n(a INT(1
!! incomplete input

CREATE TABLE n(a INT 5)
!! near "5": syntax error

-- the constraints of columns

CREATE TABLE n(a DEFAULT NULL, b DEFAULT 1, c DEFAULT -1, d DEFAULT +1.5, e DEFAULT 'x', f DEFAULT x'00ff')

CREATE TABLE n(a DEFAULT CURRENT_TIME, b DEFAULT CURRENT_DATE, c DEFAULT current_timestamp, d DEFAULT 0x1F)
=> CREATE TABLE n(a DEFAULT CURRENT_TIME, b DEFAULT CURRENT_DATE, c DEFAULT CURRENT_TIMESTAMP, d DEFAULT 0x1F)

CREATE TABLE n(a DEFAULT (1 + 2), b DEFAULT (abs(-1)), c DEFAULT (- -1), d DEFAULT (x))

CREATE TABLE n(a DEFAULT (1), b DEFAULT ( - 5 ), c DEFAULT (((NULL))))
=> CREATE TABLE n(a DEFAULT 1, b DEFAULT -5, c DEFAULT NULL)

CREATE TABLE n(a DEFAULT true, b DEFAULT word, c DEFAULT "a word", d DEFAULT [a word], e DEFAULT indexed)

CREATE TABLE n(a DEFAULT 1_000, b DEFAULT - x'0A', c DEFAULT + 'x')
=> CREATE TABLE n(a DEFAULT 1000, b DEFAULT -x'0a', c DEFAULT +'x')

CREATE TABLE n(a DEFAULT 1 DEFAULT 2)

CREATE TABLE n(a NOT NULL, b NULL, c UNIQUE, d PRIMARY KEY)

CREATE TABLE n(a NOT NULL ON CONFLICT ROLLBACK, b NOT NULL ON CONFLICT ABORT, c NOT NULL ON CONFLICT FAIL)

CREATE TABLE n(a NOT NULL ON CONFLICT IGNORE, b NOT NULL ON CONFLICT REPLACE, c NULL ON CONFLICT ABORT)

CREATE TABLE n(a UNIQUE ON CONFLICT REPLACE, b INT unique on conflict ignore)
=> CREATE TABLE n(a UNIQUE ON CONFLICT REPLACE, b INT UNIQUE ON CONFLICT IGNORE)

CREATE TABLE n(a INTEGER PRIMARY KEY ASC)
=> CREATE TABLE n(a INTEGER PRIMARY KEY)

CREATE TABLE n(a INTEGER PRIMARY KEY DESC ON CONFLICT FAIL)

CREATE TABLE n(a INTEGER PRIMARY KEY AUTOINCREMENT, b)

CREATE TABLE n(a INTEGER PRIMARY KEY ASC ON CONFLICT REPLACE AUTOINCREMENT)
=> CREATE TABLE n(a INTEGER PRIMARY KEY ON CONFLICT REPLACE AUTOINCREMENT)

CREATE TABLE n(a CHECK (a > 0), b CHECK (b IN (1, 2)) CHECK (b <> a))

CREATE TABLE n(a CHECK(((a))), b CHECK ((SELECT 1)))
=> CREATE TABLE n(a CHECK (a), b CHECK ((SELECT 1)))

CREATE TABLE n(a COLLATE nocase, b TEXT COLLATE "binary", c COLLATE 'rtrim')

CREATE TABLE n(a REFERENCES t, b REFERENCES t(a), c INT REFERENCES "t"("a"))

CREATE TABLE n(a REFERENCES t ON DELETE SET NULL, b REFERENCES t ON DELETE SET DEFAULT)

CREATE TABLE n(a REFERENCES t ON DELETE CASCADE ON UPDATE RESTRICT, b REFERENCES t ON UPDATE CASCADE)

CREATE TABLE n(a REFERENCES t ON UPDATE SET NULL ON DELETE NO ACTION, b REFERENCES t ON UPDATE NO ACTION)
=> CREATE TABLE n(a REFERENCES t ON UPDATE SET NULL, b REFERENCES t)

CREATE TABLE n(a REFERENCES t ON UPDATE CASCADE ON DELETE RESTRICT)
=> CREATE TABLE n(a REFERENCES t ON DELETE RESTRICT ON UPDATE CASCADE)

CREATE TABLE n(a REFERENCES t(a) MATCH FULL ON INSERT CASCADE MATCH simple)
=> CREATE TABLE n(a REFERENCES t(a))

CREATE TABLE n(a REFERENCES t DEFERRABLE INITIALLY DEFERRED)

CREATE TABLE n(a REFERENCES t DEFERRABLE, b REFERENCES t DEFERRABLE INITIALLY IMMEDIATE)
=> CREATE TABLE n(a REFERENCES t, b REFERENCES t)

CREATE TABLE n(a REFERENCES t NOT DEFERRABLE, b REFERENCES t NOT DEFERRABLE INITIALLY DEFERRED)
=> CREATE TABLE n(a REFERENCES t, b REFERENCES t)

CREATE TABLE n(a REFERENCES t NOT DEFERRABLE INITIALLY IMMEDIATE NOT NULL)
=> CREATE TABLE n(a REFERENCES t NOT NULL)

CREATE TABLE n(a REFERENCES t NOT NULL DEFERRABLE INITIALLY DEFERRED, b DEFERRABLE)
=> CREATE TABLE n(a REFERENCES t NOT NULL, b)

CREATE TABLE n(a DEFERRABLE INITIALLY DEFERRED)
=> CREATE TABLE n(a)

CREATE TABLE n(a, b AS (a + 1), c AS (a) STORED, d INT AS (a) VIRTUAL)
=> CREATE TABLE n(a, b AS (a + 1), c AS (a) STORED, d INT AS (a))

CREATE TABLE n(a, b INT GENERATED ALWAYS AS (a * 2) STORED, c GENERATED ALWAYS AS (a))
=> CREATE TABLE n(a, b INT AS (a * 2) STORED, c AS (a))

CREATE TABLE n(a, b INT(5) GENERATED ALWAYS AS (a) VIRTUAL, c NOT NULL GENERATED ALWAYS AS (a) stored)
=> CREATE TABLE n(a, b INT(5) AS (a), c NOT NULL AS (a) STORED)

CREATE TABLE n(a, b GENERATED AS (a), c generated)

CREATE TABLE n(a CONSTRAINT one NOT NULL, b CONSTRAINT 'number two' CHECK (b), c CONSTRAINT three REFERENCES t(a))

CREATE TABLE n(a CONSTRAINT one CONSTRAINT two UNIQUE, b CONSTRAINT three)
=> CREATE TABLE n(a CONSTRAINT two UNIQUE, b)

CREATE TABLE n(a CONSTRAINT one PRIMARY KEY, b CONSTRAINT two DEFAULT 1, c CONSTRAINT three COLLATE nocase)

CREATE TABLE n(a INT NOT NULL DEFAULT 5 CHECK (a > 1) COLLATE nocase UNIQUE REFERENCES t(a) ON DELETE CASCADE)

CREATE TABLE n(a, b AS (a) foo)
!! error in generated column "b"

CREATE TABLE n(a, "b c" INT GENERATED ALWAYS AS (a) "stored")
!! error in generated column "b c"

CREATE TABLE n(a, b AS (a) persisted)
!! error in generated column "b"

CREATE TABLE n(a REFERENCES t(a, b))
!! foreign key on a should reference only one column of table t

CREATE TABLE n("a b" REFERENCES "order"("group", "a b", c))
!! foreign key on a b should reference only one column of table "order"

CREATE TABLE n(a REFERENCES t(a DESC))
!! syntax error after column name "a"

CREATE TABLE n(a REFERENCES t(a COLLATE nocase))
!! syntax error after column name "a"

CREATE TABLE n(a DEFAULT)
!! near ")": syntax error

CREATE TABLE n(a DEFAULT ?1)
!! near "?1": syntax error

CREATE TABLE n(a DEFAULT -b)
!! near "b": syntax error

CREATE TABLE n(a DEFAULT - -1)
!! near "-": syntax error

CREATE TABLE n(a DEFAULT 1 + 2)
!! near "+": syntax error

CREATE TABLE n(a DEFAULT (1, 2))
!! near ",": syntax error

CREATE TABLE n(a DEFAULT b.c)
!! near ".": syntax error

CREATE TABLE n(a DEFAULT abs(1))
!! near "(": syntax error

CREATE TABLE n(a NOT)
!! near ")": syntax error

CREATE TABLE n(a NOT NULL ON CONFLICT)
!! near ")": syntax error

CREATE TABLE n(a NOT NULL ON CONFLICT UPDATE)
!! near "UPDATE": syntax error

CREATE TABLE n(a PRIMARY)
!! near ")": syntax error

CREATE TABLE n(a PRIMARY KEY AUTOINCREMENT DESC)
!! near "DESC": syntax error

CREATE TABLE n(a CHECK a)
!! near "a": syntax error

CREATE TABLE n(a CHECK ())
!! near ")": syntax error

CREATE TABLE n(a CHECK (a) ON CONFLICT FAIL)
!! near "ON": syntax error

CREATE TABLE n(a REFERENCES t())
!! near ")": syntax error

CREATE TABLE n(a REFERENCES main.t)
!! near ".": syntax error

CREATE TABLE n(a REFERENCES t ON DELETE DELETE)
!! near "DELETE": syntax error

CREATE TABLE n(a REFERENCES t ON DELETE SET 0)
!! near "0": syntax error

CREATE TABLE n(a REFERENCES t ON DELETE NO)
!! near ")": syntax error

CREATE TABLE n(a REFERENCES t DEFERRABLE INITIALLY)
!! near ")": syntax error

CREATE TABLE n(a COLLATE)
!! near ")": syntax error

CREATE TABLE n(a AS a)
!! near "a": syntax error

CREATE TABLE n(a CONSTRAINT)
!! near ")": syntax error

CREATE TABLE n(a CONSTRAINT one
!! incomplete input

-- the constraints of tables

CREATE TABLE n(a, b, PRIMARY KEY (a, b))

CREATE TABLE n(a, b, primary key(a desc, b collate nocase asc) on conflict replace)
=> CREATE TABLE n(a, b, PRIMARY KEY (a DESC, b COLLATE nocase) ON CONFLICT REPLACE)

CREATE TABLE n(a INTEGER, PRIMARY KEY (a AUTOINCREMENT))

CREATE TABLE n(a, UNIQUE (a), UNIQUE (a DESC) ON CONFLICT ABORT)

CREATE TABLE n(a, CHECK (a > 0), CHECK (a < 9) ON CONFLICT ROLLBACK)

CREATE TABLE n(a, FOREIGN KEY (a) REFERENCES t, FOREIGN KEY (a) REFERENCES t(b))

CREATE TABLE n(a, b, FOREIGN KEY (a, b) REFERENCES u(x, y) ON DELETE SET NULL ON UPDATE SET DEFAULT)

CREATE TABLE n(a, FOREIGN KEY (a) REFERENCES t DEFERRABLE INITIALLY DEFERRED)

CREATE TABLE n(a, FOREIGN KEY (a) REFERENCES t MATCH partial NOT DEFERRABLE INITIALLY DEFERRED)
=> CREATE TABLE n(a, FOREIGN KEY (a) REFERENCES t)

CREATE TABLE n(a, CONSTRAINT one UNIQUE (a), CONSTRAINT two CHECK (a), CONSTRAINT "3" FOREIGN KEY (a) REFERENCES t)

CREATE TABLE n(a, CONSTRAINT one PRIMARY KEY (a) UNIQUE (a, a), CONSTRAINT two)
=> CREATE TABLE n(a, CONSTRAINT one PRIMARY KEY (a), CONSTRAINT one UNIQUE (a, a))

CREATE TABLE n(a, CONSTRAINT one, CHECK (a))
=> CREATE TABLE n(a, CHECK (a))

CREATE TABLE n(a, UNIQUE (a) CHECK (a) FOREIGN KEY (a) REFERENCES t)
=> CREATE TABLE n(a, UNIQUE (a), CHECK (a), FOREIGN KEY (a) REFERENCES t)

CREATE TABLE n(a, FOREIGN KEY (a) REFERENCES u(x, y))
!! number of columns in foreign key does not match the number of columns in the referenced table

CREATE TABLE n(a, b, FOREIGN KEY (a, b) REFERENCES u(x))
!! number of columns in foreign key does not match the number of columns in the referenced table

CREATE TABLE n(a, FOREIGN KEY (a ASC) REFERENCES t(a))
!! syntax error after column name "a"

CREATE TABLE n(a, UNIQUE (a NULLS FIRST))
!! unsupported use of NULLS FIRST

CREATE TABLE n(a, b, PRIMARY KEY (a, b DESC NULLS LAST))
!! unsupported use of NULLS LAST

CREATE TABLE n(CHECK (a))
!! near "CHECK": syntax error

CREATE TABLE n(a, PRIMARY KEY (a), b)
!! near "b": syntax error

CREATE TABLE n(a, PRIMARY KEY)
!! near ")": syntax error

CREATE TABLE n(a, UNIQUE a)
!! near "a": syntax error

CREATE TABLE n(a, UNIQUE ())
!! near ")": syntax error

CREATE TABLE n(a, NOT NULL)
!! near "NOT": syntax error

CREATE TABLE n(a, FOREIGN KEY (a))
!! near ")": syntax error

CREATE TABLE n(a, FOREIGN KEY (a + 1) REFERENCES t)
!! near "+": syntax error

CREATE TABLE n(a, PRIMARY KEY (a),)
!! near ")": syntax error

-- keywords that stand as names

CREATE TABLE n(abort, action, after, always, analyze, asc, attach, before, begin, by, cascade, cast, column, conflict)

CREATE TABLE n(current, current_date, current_time, current_timestamp, database, deferred, desc, detach, do, each, end)

CREATE TABLE n(exclude, exclusive, explain, fail, first, following, for, generated, glob, groups, if, ignore, immediate)

CREATE TABLE n(initially, instead, key, last, like, match, materialized, no, nulls, of, offset, others, partition, plan)

CREATE TABLE n(pragma, preceding, query, raise, range, recursive, regexp, reindex, release, rename, replace, restrict)

CREATE TABLE n(rollback, row, rows, savepoint, temp, temporary, ties, trigger, unbounded, vacuum, view, virtual, with)

CREATE TABLE n(without, indexed, cross, full, inner, left, natural, outer, right, window, over, filter)

SELECT abort, action, after, always, analyze, asc, attach, before, begin, by, cascade, column, conflict FROM t

SELECT current, database, deferred, desc, detach, do, each, end, exclude, exclusive, explain, fail, first FROM t

SELECT following, for, generated, glob, groups, if, ignore, immediate, initially, instead, key, last, like FROM t

SELECT match, materialized, no, nulls, of, offset, others, partition, plan, pragma, preceding, query FROM t

SELECT range, recursive, regexp, reindex, release, rename, replace, restrict, rollback, row, rows, savepoint FROM t

SELECT temp, temporary, ties, trigger, unbounded, vacuum, view, virtual, with, without, indexed, cross, full FROM t

SELECT inner, left, natural, outer, right, window, over, filter FROM t

SELECT a desc, a key, a row, a "select", a [from], a end FROM t
=> SELECT a AS desc, a AS key, a AS row, a AS "select", a AS [from], a AS end FROM t

SELECT replace(a, 'x', 'y'), glob('*', a), like('%', a), if(a, b, c), left(a, 1), match(a, b), cross(a) FROM t

SELECT begin.end, explain.plan.query, natural.left FROM t

SELECT select FROM t
!! near "select": syntax error

SELECT a AS where FROM t
!! near "where": syntax error

SELECT a, table FROM t
!! near "table": syntax error

SELECT cast FROM t
!! near "FROM": syntax error

SELECT a, raise FROM t
!! near "FROM": syntax error

SELECT a like FROM t
!! near "FROM": syntax error

SELECT a indexed FROM t
!! near "indexed": syntax error

SELECT a left FROM t
!! near "left": syntax error

-- names in quotes

SELECT "a", [a], `a`, "t"."a", [main].[t].[a], `t`.`a`, 't'.'a', main.'t'.a FROM "t"

SELECT "say ""a""", `back``tick`, [open[bracket], 'it''s' FROM "a.b"."c;d"

SELECT "group", "order"."a b" FROM "order"

SELECT größe, "straße", _x1, a$b, 名 FROM tä

SELECT "" FROM ""

-- DROP

DROP TABLE t

drop table if exists main.t
=> DROP TABLE IF EXISTS main.t

DROP VIEW w

DROP VIEW IF EXISTS "w"

DROP INDEX i

DROP INDEX IF EXISTS main.i

DROP TRIGGER r

DROP TRIGGER IF EXISTS main.r

DROP t
!! near "t": syntax error

DROP TABLE
!! incomplete input

DROP TABLE t, u
!! near ",": syntax error

DROP TABLE IF NOT EXISTS t
!! near "NOT": syntax error

DROP TABLE t CASCADE
!! near "CASCADE": syntax error

DROP COLUMN a
!! near "COLUMN": syntax error

-- CREATE VIEW

CREATE VIEW n AS SELECT a, b FROM t

create temporary view if not exists n(x, "y z") as select a, b from t
=> CREATE TEMP VIEW IF NOT EXISTS n(x, "y z") AS SELECT a, b FROM t

CREATE VIEW main.n AS VALUES (1)

CREATE VIEW n (x) AS WITH q AS (SELECT 1) SELECT * FROM q
=> CREATE VIEW n(x) AS WITH q AS (SELECT 1) SELECT * FROM q

CREATE VIEW n(x DESC) AS SELECT 1
!! syntax error after column name "x"

CREATE VIEW n(x, "y" COLLATE nocase) AS SELECT 1, 2
!! syntax error after column name ""y""

CREATE VIEW n() AS SELECT 1
!! near ")": syntax error

CREATE VIEW n(x INT) AS SELECT 1
!! near "INT": syntax error

CREATE VIEW n SELECT 1
!! near "SELECT": syntax error

CREATE VIEW n AS
!! incomplete input

CREATE VIEW n AS DELETE FROM t
!! near "DELETE": syntax error

-- SELECT and what it compounds

SELECT a, b FROM t

select a b, "c d" from main.t where a<5
=> SELECT a AS b, "c d" FROM main.t WHERE a < 5

SELECT DISTINCT a FROM t

SELECT ALL a FROM t
=> SELECT a FROM t

SELECT a FROM t WHERE b GROUP BY a, b HAVING count(a) > 1 ORDER BY a LIMIT 5

SELECT a FROM t HAVING a

SELECT a FROM t UNION SELECT x FROM u

SELECT a FROM t UNION ALL SELECT x FROM u

SELECT a FROM t EXCEPT SELECT x FROM u

SELECT a FROM t INTERSECT SELECT x FROM u

SELECT 1 UNION SELECT 2 UNION ALL SELECT 3 EXCEPT SELECT 4 INTERSECT SELECT 5 ORDER BY 1 LIMIT 2 OFFSET 3

VALUES (1)

VALUES (1, 2), (3, 4)

VALUES (1), (2), (3), ((4))
=> VALUES (1), (2), (3), (4)

VALUES (1), (2) UNION VALUES (3) UNION ALL SELECT 4 ORDER BY 1

SELECT 1 EXCEPT VALUES (1), (2)

SELECT * FROM (SELECT a FROM t ORDER BY a LIMIT 1) UNION SELECT 1

SELECT a FROM t ORDER BY a UNION SELECT x FROM u
!! ORDER BY clause should come after UNION not before

SELECT a FROM t ORDER BY a UNION ALL SELECT x FROM u
!! ORDER BY clause should come after UNION ALL not before

SELECT a FROM t ORDER BY a LIMIT 1 EXCEPT SELECT x FROM u
!! ORDER BY clause should come after EXCEPT not before

SELECT 1 UNION SELECT a FROM t ORDER BY a INTERSECT SELECT x FROM u
!! ORDER BY clause should come after INTERSECT not before

SELECT a FROM t LIMIT 1 UNION SELECT x FROM u
!! LIMIT clause should come after UNION not before

SELECT a FROM t LIMIT 1 UNION ALL VALUES (1)
!! LIMIT clause should come after UNION ALL not before

SELECT a FROM t LIMIT 1, 2 EXCEPT SELECT x FROM u
!! LIMIT clause should come after EXCEPT not before

SELECT a FROM t LIMIT 1 OFFSET 2 INTERSECT SELECT x FROM u
!! LIMIT clause should come after INTERSECT not before

SELECT * FROM (SELECT a FROM t LIMIT 1 UNION SELECT 1)
!! LIMIT clause should come after UNION not before

SELECT
!! incomplete input

SELECT;
!! near ";": syntax error

SELECT FROM t
!! near "FROM": syntax error

SELECT DISTINCT ALL a FROM t
!! near "ALL": syntax error

SELECT 1 UNION
!! incomplete input

SELECT 1 UNION DISTINCT SELECT 2
!! near "DISTINCT": syntax error

SELECT 1 EXCEPT ALL SELECT 2
!! near "ALL": syntax error

SELECT 1 INTERSECT (SELECT 2)
!! near "(": syntax error

VALUES
!! incomplete input

VALUES ()
!! near ")": syntax error

VALUES 1
!! near "1": syntax error

VALUES (1) (2)
!! near "(": syntax error

VALUES (1),
!! incomplete input

VALUES (1) ORDER BY 1
!! near "ORDER": syntax error

VALUES (1), (2) LIMIT 1
!! near "LIMIT": syntax error

-- the columns of a result

SELECT * FROM t

SELECT t.*, u.*, "t".*, a, * FROM t, u

SELECT a AS x, b AS "y", c AS 'z', a + b AS [sum] FROM t

SELECT a x, b "y", c 'z', a+b `sum` FROM t
=> SELECT a AS x, b AS "y", c AS 'z', a + b AS `sum` FROM t

SELECT 1, 'a' 'b', "c" "d"
=> SELECT 1, 'a' AS 'b', "c" AS "d"

SELECT a, FROM t
!! near "FROM": syntax error

SELECT , a FROM t
!! near ",": syntax error

SELECT a b c FROM t
!! near "c": syntax error

SELECT a AS FROM t
!! near "FROM": syntax error

SELECT a AS 1 FROM t
!! near "1": syntax error

SELECT * a FROM t
!! near "a": syntax error

SELECT t.* AS x FROM t
!! near "AS": syntax error

SELECT main.t.* FROM t
!! near "*": syntax error

SELECT t. FROM t
!! near "FROM": syntax error

SELECT main.t.a.b FROM t
!! near ".": syntax error

SELECT a FROM t 'x' y
!! near "y": syntax error

-- FROM and its joins

SELECT * FROM t, u

SELECT * FROM t x, main.u AS y
=> SELECT * FROM t AS x, main.u AS y

SELECT * FROM t 'x', u "y z"
=> SELECT * FROM t AS 'x', u AS "y z"

SELECT * FROM t JOIN u
=> SELECT * FROM t, u

SELECT * FROM t JOIN u ON a = x

SELECT * FROM t, u ON a = x
=> SELECT * FROM t JOIN u ON a = x

SELECT * FROM t JOIN u USING (a)

SELECT * FROM t JOIN u USING (a, "b c")

SELECT * FROM t INNER JOIN u ON a = x
=> SELECT * FROM t JOIN u ON a = x

SELECT * FROM t CROSS JOIN u

SELECT * FROM t LEFT JOIN u ON a = x

SELECT * FROM t LEFT OUTER JOIN u ON a = x
=> SELECT * FROM t LEFT JOIN u ON a = x

SELECT * FROM t RIGHT JOIN u ON a = x

SELECT * FROM t RIGHT OUTER JOIN u USING (a)
=> SELECT * FROM t RIGHT JOIN u USING (a)

SELECT * FROM t FULL JOIN u ON a = x

SELECT * FROM t FULL OUTER JOIN u ON a = x
=> SELECT * FROM t FULL JOIN u ON a = x

SELECT * FROM t NATURAL JOIN u

SELECT * FROM t NATURAL INNER JOIN u
=> SELECT * FROM t NATURAL JOIN u

SELECT * FROM t NATURAL LEFT JOIN u

SELECT * FROM t natural left outer join u
=> SELECT * FROM t NATURAL LEFT JOIN u

SELECT * FROM t OUTER LEFT NATURAL JOIN u
=> SELECT * FROM t NATURAL LEFT JOIN u

SELECT * FROM t NATURAL RIGHT JOIN u NATURAL FULL JOIN w

SELECT * FROM t NATURAL CROSS JOIN u

SELECT * FROM t LEFT RIGHT JOIN u ON 1
=> SELECT * FROM t FULL JOIN u ON 1

SELECT * FROM t LEFT OUTER RIGHT JOIN u ON 1
=> SELECT * FROM t FULL JOIN u ON 1

SELECT * FROM t INNER CROSS JOIN u
=> SELECT * FROM t CROSS JOIN u

SELECT * FROM t LEFT JOIN u ON a = x JOIN w USING (a), t AS z

SELECT * FROM t INDEXED BY i

SELECT * FROM main.t AS x INDEXED BY i JOIN u NOT INDEXED ON x.a = u.x

SELECT * FROM t x NOT INDEXED, u
=> SELECT * FROM t AS x NOT INDEXED, u

SELECT * FROM indexed AS indexed INDEXED BY indexed

SELECT * FROM (SELECT a FROM t)

SELECT * FROM (SELECT a FROM t) x JOIN (VALUES (1)) AS y ON x.a
=> SELECT * FROM (SELECT a FROM t) AS x JOIN (VALUES (1)) AS y ON x.a

SELECT * FROM (WITH q AS (SELECT 1) SELECT * FROM q)

SELECT * FROM json_each('[1, 2]')

SELECT value FROM t, main.json_each(a, '$.x') AS j LEFT JOIN json_tree(b) ON 1

SELECT * FROM pragma_table_list()

SELECT * FROM (t)
=> SELECT * FROM t

SELECT * FROM (t, u)
=> SELECT * FROM t, u

SELECT * FROM (t) AS x
=> SELECT * FROM t AS x

SELECT * FROM t LEFT JOIN (u JOIN w ON x = w.a) ON t.a = x

SELECT * FROM (t JOIN u ON a = x) AS z, (t, u)

SELECT * FROM t, (((u)))
=> SELECT * FROM t, u

SELECT * FROM (t AS x), (u AS y), (u AS z) AS "a b"
=> SELECT * FROM t AS x, u, u AS "a b"

SELECT * FROM t ON a
!! a JOIN clause is required before ON

SELECT * FROM t USING (a)
!! a JOIN clause is required before USING

SELECT * FROM (SELECT 1) ON 1, u
!! a JOIN clause is required before ON

SELECT * FROM t JOIN (u USING (x)) ON 1
!! a JOIN clause is required before USING

SELECT * FROM (t, u) ON 1
!! a JOIN clause is required before ON

SELECT * FROM t OUTER JOIN u
!! unknown join type: OUTER

SELECT * FROM t NATURAL OUTER JOIN u
!! unknown join type: NATURAL OUTER

SELECT * FROM t LEFT INNER JOIN u
!! unknown join type: LEFT INNER

SELECT * FROM t left cross join u
!! unknown join type: left cross

SELECT * FROM t LEFT SEMI JOIN u
!! unknown join type: LEFT SEMI

SELECT * FROM t NATURAL LEFT "outer" JOIN u
!! unknown join type: NATURAL LEFT "outer"

SELECT * FROM t FULL a b JOIN u
!! unknown join type: FULL a b

SELECT a FROM FROM t
!! near "FROM": syntax error

SELECT a FROM
!! incomplete input

SELECT a FROM t,
!! incomplete input

SELECT a FROM t, WHERE a
!! near "WHERE": syntax error

SELECT a FROM JOIN u
!! near "JOIN": syntax error

SELECT a FROM t JOIN
!! incomplete input

SELECT a FROM t LEFT u
!! incomplete input

SELECT a FROM t LEFT, u
!! near ",": syntax error

SELECT a FROM t LEFT OUTER NATURAL INNER JOIN u
!! near "INNER": syntax error

SELECT a FROM t JOIN u ON
!! incomplete input

SELECT a FROM t JOIN u ON a USING (a)
!! near "USING": syntax error

SELECT a FROM t JOIN u USING a
!! near "a": syntax error

SELECT a FROM t JOIN u USING ()
!! near ")": syntax error

SELECT a FROM t JOIN u USING (t.a)
!! near ".": syntax error

SELECT a FROM t INDEXED
!! incomplete input

SELECT a FROM t INDEXED BY
!! incomplete input

SELECT a FROM t INDEXED BY i AS x
!! near "AS": syntax error

SELECT a FROM t NOT a
!! near "a": syntax error

SELECT a FROM t AS x(y)
!! near "(": syntax error

SELECT a FROM a.b.c
!! near ".": syntax error

SELECT a FROM ()
!! near ")": syntax error

SELECT a FROM (t
!! incomplete input

SELECT a FROM (t, )
!! near ")": syntax error

SELECT a FROM 5
!! near "5": syntax error

-- WHERE, GROUP BY, HAVING, ORDER BY, and LIMIT

SELECT a FROM t ORDER BY a, b ASC, c DESC
=> SELECT a FROM t ORDER BY a, b, c DESC

SELECT a FROM t ORDER BY a NULLS FIRST, b ASC NULLS LAST, c DESC NULLS FIRST
=> SELECT a FROM t ORDER BY a NULLS FIRST, b NULLS LAST, c DESC NULLS FIRST

SELECT a FROM t ORDER BY a COLLATE nocase DESC, a + b, 1

SELECT a FROM t LIMIT 5

SELECT a FROM t LIMIT 5 OFFSET 10

SELECT a FROM t LIMIT 10, 5

SELECT a FROM t LIMIT (SELECT 1) OFFSET 1 + 2 * 3

SELECT a FROM t LIMIT -1

SELECT a WHERE 0

SELECT a FROM t WHERE
!! incomplete input

SELECT a FROM t WHERE WHERE a
!! near "WHERE": syntax error

SELECT a FROM t WHERE a = = 1
!! near "=": syntax error

SELECT a FROM t WHERE a b
!! near "b": syntax error

SELECT a FROM t GROUP a
!! near "a": syntax error

SELECT a FROM t GROUP BY
!! incomplete input

SELECT a FROM t GROUP BY a DESC
!! near "DESC": syntax error

SELECT a FROM t HAVING a GROUP BY a
!! near "GROUP": syntax error

SELECT a FROM t ORDER a
!! near "a": syntax error

SELECT a FROM t ORDER BY
!! incomplete input

SELECT a FROM t ORDER BY a WHERE b
!! near "WHERE": syntax error

SELECT a FROM t ORDER BY a DESC ASC
!! near "ASC": syntax error

SELECT a FROM t ORDER BY a NULLS
!! incomplete input

SELECT a FROM t ORDER BY a NULLS b
!! near "b": syntax error

SELECT a FROM t LIMIT
!! incomplete input

SELECT a FROM t LIMIT 1, 2, 3
!! near ",": syntax error

SELECT a FROM t LIMIT 1 OFFSET 2, 3
!! near ",": syntax error

SELECT a FROM t LIMIT ALL
!! near "ALL": syntax error

SELECT a FROM t OFFSET 1
!! near "1": syntax error

SELECT a FROM t LIMIT 1 ORDER BY a
!! near "ORDER": syntax error

-- DELETE

DELETE FROM t

delete from main.t as x where x.a = 1
=> DELETE FROM main.t AS x WHERE x.a = 1

DELETE FROM t AS x

DELETE FROM t INDEXED BY i WHERE a

DELETE FROM t NOT INDEXED

DELETE FROM t RETURNING a, b AS x, *

DELETE FROM t WHERE a RETURNING *

WITH q AS (SELECT 1) DELETE FROM t WHERE a IN q

DELETE
!! incomplete input

DELETE t
!! near "t": syntax error

DELETE * FROM t
!! near "*": syntax error

DELETE FROM t x
!! near "x": syntax error

DELETE FROM t, u
!! near ",": syntax error

DELETE FROM t WHERE a ORDER BY a
!! near "ORDER": syntax error

DELETE FROM t LIMIT 1
!! near "LIMIT": syntax error

DELETE FROM t RETURNING
!! incomplete input

DELETE FROM t RETURNING a WHERE b
!! near "WHERE": syntax error

-- UPDATE

UPDATE t SET a = 1

UPDATE main.t AS x SET a = 1, b = a + 1 WHERE x.a = 2

UPDATE t AS x INDEXED BY i SET a = 1

UPDATE t NOT INDEXED SET a = 1

UPDATE OR ROLLBACK t SET a = 1

UPDATE OR ABORT t SET a = 1

UPDATE OR FAIL t SET a = 1

UPDATE OR IGNORE t SET a = 1

update or replace t set a=1
=> UPDATE OR REPLACE t SET a = 1

UPDATE t SET (a, b) = (1, 2)

UPDATE t SET (a, b) = (SELECT x, y FROM u), c = 3

UPDATE t SET c = 3, (a, b) = (b, a)

UPDATE t SET (a) = 1, "b" = (2)
=> UPDATE t SET a = 1, "b" = 2

UPDATE t SET a = x FROM u WHERE b = y

UPDATE t SET a = x FROM u JOIN w ON u.x = w.a, (SELECT 1) RETURNING a

UPDATE t SET a = 1 WHERE b RETURNING a AS x, *

WITH q(z) AS (SELECT 1) UPDATE t SET a = z FROM q

UPDATE t SET (a, b) = 1
!! 2 columns assigned 1 values

UPDATE t SET (a, b) = (1, 2, 3)
!! 2 columns assigned 3 values

UPDATE t SET (a) = (1, 2)
!! 1 columns assigned 2 values

UPDATE t SET c = 1, (a, b, c) = (1, 2)
!! 3 columns assigned 2 values

INSERT INTO t VALUES (1, 2, 3) ON CONFLICT DO UPDATE SET (a, b) = (1, 2, 3)
!! 2 columns assigned 3 values

UPDATE
!! incomplete input

UPDATE t
!! incomplete input

UPDATE t SET
!! incomplete input

UPDATE t x SET a = 1
!! near "x": syntax error

UPDATE t SET a
!! incomplete input

UPDATE t SET a == 1, b
!! incomplete input

UPDATE t SET t.a = 1
!! near ".": syntax error

UPDATE t SET a = 1, WHERE b
!! near "WHERE": syntax error

UPDATE t SET a = 1 b = 2
!! near "b": syntax error

UPDATE t SET () = 1
!! near ")": syntax error

UPDATE t SET a = 1 WHERE b FROM u
!! near "FROM": syntax error

UPDATE t SET a = 1 ORDER BY a
!! near "ORDER": syntax error

UPDATE t SET a = 1 LIMIT 1
!! near "LIMIT": syntax error

UPDATE OR UPDATE t SET a = 1
!! near "UPDATE": syntax error

UPDATE t, u SET a = 1
!! near ",": syntax error

-- INSERT

INSERT INTO t VALUES (1, 2, 3)

insert into main.t(a,b) values(1,2),(3,4)
=> INSERT INTO main.t(a, b) VALUES (1, 2), (3, 4)

INSERT INTO t AS x (a) SELECT x FROM u
=> INSERT INTO t AS x(a) SELECT x FROM u

INSERT INTO t DEFAULT VALUES

INSERT INTO t(a) DEFAULT VALUES RETURNING a

INSERT OR ROLLBACK INTO t DEFAULT VALUES

INSERT OR ABORT INTO t DEFAULT VALUES

INSERT OR FAIL INTO t DEFAULT VALUES

INSERT OR IGNORE INTO t DEFAULT VALUES

INSERT OR REPLACE INTO t DEFAULT VALUES

REPLACE INTO t VALUES (1, 2, 3)
=> INSERT OR REPLACE INTO t VALUES (1, 2, 3)

WITH q AS (SELECT 1) INSERT INTO t(a) WITH p AS (SELECT 2) SELECT * FROM p, q

WITH q AS (SELECT 1, 2, 3) REPLACE INTO t SELECT * FROM q
=> WITH q AS (SELECT 1, 2, 3) INSERT OR REPLACE INTO t SELECT * FROM q

INSERT INTO t(a) VALUES (1) RETURNING a, b + 1 AS x, *

INSERT INTO t(a) SELECT x FROM u ORDER BY x LIMIT 1 RETURNING *

INSERT INTO t(a) VALUES (1) ON CONFLICT DO NOTHING

INSERT INTO t(a) VALUES (1) ON CONFLICT DO NOTHING RETURNING a

INSERT INTO t(a) VALUES (1) ON CONFLICT (a) DO NOTHING

INSERT INTO t(a) VALUES (1) ON CONFLICT (a, b COLLATE nocase DESC) WHERE a > 1 DO NOTHING RETURNING *

INSERT INTO t(a) VALUES (1) ON CONFLICT DO UPDATE SET a = 2

INSERT INTO t(a) VALUES (1) ON CONFLICT DO UPDATE SET a = excluded.a, b = 1 WHERE b <> 1 RETURNING a

INSERT INTO t(a) VALUES (1) on conflict(a) do update set (a, b) = (1, 2) where c
=> INSERT INTO t(a) VALUES (1) ON CONFLICT (a) DO UPDATE SET (a, b) = (1, 2) WHERE c

INSERT INTO u VALUES (1, 2) ON CONFLICT (x) DO NOTHING ON CONFLICT (y) DO UPDATE SET y = 1 ON CONFLICT DO NOTHING

INSERT INTO t SELECT * FROM t WHERE true ON CONFLICT DO NOTHING

INSERT INTO t VALUES (1, 2, 3) ON CONFLICT (a NULLS FIRST) DO NOTHING
!! unsupported use of NULLS FIRST

INSERT INTO t VALUES (1, 2, 3) ON CONFLICT (b, a DESC NULLS LAST) DO UPDATE SET a = 1
!! unsupported use of NULLS LAST

INSERT
!! incomplete input

INSERT t VALUES (1)
!! near "t": syntax error

INSERT INTO t
!! incomplete input

INSERT INTO t()
!! near ")": syntax error

INSERT INTO t(a) (b) VALUES (1)
!! near "(": syntax error

INSERT INTO t(a + 1) VALUES (1)
!! near "+": syntax error

INSERT INTO t x VALUES (1)
!! near "x": syntax error

INSERT INTO t SET a = 1
!! near "SET": syntax error

INSERT INTO t DEFAULT
!! incomplete input

INSERT INTO t VALUES (1, DEFAULT)
!! near "DEFAULT": syntax error

INSERT INTO t DEFAULT VALUES ON CONFLICT DO NOTHING
!! near "ON": syntax error

INSERT OR INTO t VALUES (1)
!! near "INTO": syntax error

REPLACE OR IGNORE INTO t VALUES (1)
!! near "OR": syntax error

INSERT INTO t SELECT * FROM t ON CONFLICT DO NOTHING
!! near "DO": syntax error

INSERT INTO t VALUES (1) ON CONFLICT
!! incomplete input

INSERT INTO t VALUES (1) ON CONFLICT IGNORE
!! near "IGNORE": syntax error

INSERT INTO t VALUES (1) ON CONFLICT DO
!! incomplete input

INSERT INTO t VALUES (1) ON CONFLICT DO UPDATE a = 1
!! near "a": syntax error

INSERT INTO t VALUES (1) ON CONFLICT DO NOTHING ON CONFLICT (a) DO NOTHING
!! near "ON": syntax error

INSERT INTO t VALUES (1) ON CONFLICT WHERE a DO NOTHING
!! near "WHERE": syntax error

INSERT INTO t VALUES (1) RETURNING a ON CONFLICT DO NOTHING
!! near "ON": syntax error

-- literals

SELECT NULL, 1, 1.5, 'text', x'0aff'

SELECT null, X'0AFF', x''
=> SELECT NULL, x'0aff', x''

SELECT 0, 007, 9223372036854775807, 9223372036854775808, 123456789012345678901234567890

SELECT 1.0, .5, 5., 1e5, 1E+5, 1.5e-10, .5e1, 5.e3

SELECT 0x1F, 0Xff, 0x7fffffffffffffff, 0x0

SELECT 1_000, 1_000_000.000_1, 1_0e1_0, 0x12_ab, 1_2.5
=> SELECT 1000, 1000000.0001, 10e10, 0x12ab, 12.5

SELECT '', 'it''s', '''', 'a "b" `c` [d]', '-- no comment', '/* nor this */', ';'

SELECT 'two
lines'

SELECT CURRENT_TIME, current_date, Current_Timestamp
=> SELECT CURRENT_TIME, CURRENT_DATE, CURRENT_TIMESTAMP

SELECT true, FALSE, a IS TRUE, a IS NOT false FROM t

SELECT 'grüße', '☃'

SELECT 'abc
!! unrecognized token: "'abc"

SELECT "abc FROM t
!! unrecognized token: ""abc FROM t"

SELECT `abc
!! unrecognized token: "`abc"

SELECT [abc FROM t
!! unrecognized token: "[abc FROM t"

SELECT x'1'
!! unrecognized token: "x'1'"

SELECT x'12
!! unrecognized token: "x'12"

SELECT x'zz', 1
!! unrecognized token: "x'zz'"

SELECT 1a
!! unrecognized token: "1a"

SELECT 12abc34 + 1
!! unrecognized token: "12abc34"

SELECT 1e
!! unrecognized token: "1e"

SELECT 1e+
!! unrecognized token: "1e"

SELECT 1.5x
!! unrecognized token: "1.5x"

SELECT 0x
!! unrecognized token: "0x"

SELECT 0x1g
!! unrecognized token: "0x1g"

SELECT 0x_1
!! unrecognized token: "0x_1"

SELECT 1_
!! unrecognized token: "1_"

SELECT 1__0
!! unrecognized token: "1__0"

SELECT 1_.5
!! unrecognized token: "1_.5"

SELECT 0x1_
!! unrecognized token: "0x1_"

SELECT !a
!! unrecognized token: "!"

SELECT a ^ b
!! unrecognized token: "^"

SELECT \a
!! unrecognized token: "\"

SELECT {a}
!! unrecognized token: "{"

SELECT a] FROM t
!! unrecognized token: "]"

SELECT 1.2.3
!! near ".3": syntax error

SELECT 1 2
!! near "2": syntax error

-- parameters

SELECT ?, ?5, ?, :a, @a, $a, ?, :a, #a, ?1

SELECT :1, $a::b, $a(b), $a::b::c(d,e), @_x, :größe

SELECT a FROM t WHERE a=?1 AND b=:b LIMIT ? OFFSET ?
=> SELECT a FROM t WHERE a = ?1 AND b = :b LIMIT ? OFFSET ?

SELECT ?32766

SELECT ?0
!! variable number must be between ?1 and ?32766

SELECT a FROM t WHERE b = ?32767
!! variable number must be between ?1 and ?32766

SELECT ?99999999999999999999
!! variable number must be between ?1 and ?32766

SELECT ?32766, ?
!! too many SQL variables

SELECT ?32766, :a
!! too many SQL variables

SELECT :
!! unrecognized token: ":"

SELECT @ FROM t
!! unrecognized token: "@"

SELECT $
!! unrecognized token: "$"

SELECT # 1
!! unrecognized token: "#"

SELECT $a(b
!! unrecognized token: "$a(b"

SELECT #1
!! near "#1": syntax error

SELECT ??
!! near "?": syntax error

SELECT :a:b
!! near ":b": syntax error

-- the operators of expressions, from the loosest to the tightest

SELECT a or b, a and b, not a, a==b, a=b, a!=b, a<>b, a<b, a<=b, a>b, a>=b FROM t
=> SELECT a OR b, a AND b, NOT a, a = b, a = b, a <> b, a <> b, a < b, a <= b, a > b, a >= b FROM t

SELECT a&b, a|b, a<<b, a>>b, a+b, a-b, a*b, a/b, a%b, a||b, a->b, a->>b, ~a, -a, +a FROM t
=> SELECT a & b, a | b, a << b, a >> b, a + b, a - b, a * b, a / b, a % b, a || b, a -> b, a ->> b, ~a, -a, +a FROM t

SELECT a OR b AND c, a AND b OR c, (a OR b) AND c, a AND (b OR c) FROM t

SELECT a OR (b AND c), (a AND b) OR c FROM t
=> SELECT a OR b AND c, a AND b OR c FROM t

SELECT NOT a AND b, a AND NOT b, NOT (a AND b), NOT (a OR b) FROM t

SELECT (NOT a) AND b, a AND (NOT b), NOT (NOT a) FROM t
=> SELECT NOT a AND b, a AND NOT b, NOT NOT a FROM t

SELECT NOT a = b, (NOT a) = b, a = (NOT b), NOT a LIKE b, (NOT a) IN (b), NOT a IS NULL FROM t

SELECT NOT (a = b), a = NOT b, NOT (a BETWEEN b AND c), a = NOT b = c FROM t
=> SELECT NOT a = b, a = (NOT b), NOT a BETWEEN b AND c, a = (NOT b = c) FROM t

SELECT a = b < c, a < b = c, (a = b) < c, a < (b = c) FROM t

SELECT a = (b < c), (a < b) = c FROM t
=> SELECT a = b < c, a < b = c FROM t

SELECT a < b & c, a & b < c, (a < b) & c, a & (b < c) FROM t

SELECT a < (b & c), (a & b) < c FROM t
=> SELECT a < b & c, a & b < c FROM t

SELECT a & b + c, a + b & c, (a & b) + c, a + (b & c) FROM t

SELECT a & (b + c), (a + b) & c FROM t
=> SELECT a & b + c, a + b & c FROM t

SELECT a + b * c, a * b + c, (a + b) * c, a * (b + c) FROM t

SELECT a + (b * c), (a * b) + c FROM t
=> SELECT a + b * c, a * b + c FROM t

SELECT a * b || c, a || b * c, (a * b) || c, a || (b * c) FROM t

SELECT a * (b || c), (a || b) * c FROM t
=> SELECT a * b || c, a || b * c FROM t

SELECT a || b COLLATE nocase, a COLLATE nocase || b, (a || b) COLLATE nocase, a || (b COLLATE nocase) FROM t
=> SELECT a || b COLLATE nocase, a COLLATE nocase || b, (a || b) COLLATE nocase, a || b COLLATE nocase FROM t

SELECT -a COLLATE nocase, -(a COLLATE nocase), ~a || b, ~(a || b), -a -> b, a || -b FROM t

SELECT (-a) COLLATE nocase, (~a) || b, a || (-b) FROM t
=> SELECT -a COLLATE nocase, ~a || b, a || -b FROM t

SELECT a = b COLLATE nocase, (a = b) COLLATE nocase, a COLLATE x COLLATE "y" FROM t

-- operators of one level, which group from the left

SELECT a OR b OR c, a OR (b OR c), a AND b AND c, a AND (b AND c) FROM t

SELECT (a OR b) OR c, (a AND b) AND c, (a = b) = c, (a < b) < c, (a - b) - c, (a / b) / c, (a || b) || c FROM t
=> SELECT a OR b OR c, a AND b AND c, a = b = c, a < b < c, a - b - c, a / b / c, a || b || c FROM t

SELECT a = b = c, a = (b = c), a = b <> c, a IS b = c, a = (b IS c), a < b >= c, a < (b >= c) FROM t

SELECT a << b >> c, a << (b >> c), a & b | c, a & (b | c), a | b & c, a | (b & c) FROM t

SELECT a - b - c, a - (b - c), a - b + c, a - (b + c) FROM t

SELECT a * b / c % a, a * (b / c), a / (b * c), a % (b % c) FROM t

SELECT a || b || c, a || (b || c), a -> 'x' ->> 'y', a -> ('x' ->> 'y'), a || b -> c, a || (b -> c) FROM t

SELECT a = b LIKE c, a LIKE b = c, a = (b LIKE c), a LIKE (b = c), a IN (1) = b, a = (b IN (1)) FROM t

-- signs and NOT before their operand

SELECT -1, +1, - 1, -(-1), - -1, ~~1, -~1, ~-1, +-1, -9223372036854775808
=> SELECT -1, +1, -1, - -1, - -1, ~~1, -~1, ~-1, +-1, -9223372036854775808

SELECT -+a, + +a, +(+(+a)), - -+a, a - -b, a - - -b, a+-b, a+(+b) FROM t
=> SELECT -a, +a, +a, - -a, a - -b, a - - -b, a + -b, a + +b FROM t

SELECT -(a + b), ~(a & b), -(a || b), -(NOT a), - NOT a, ~NOT a = b, +(a, b) FROM t
=> SELECT -(a + b), ~(a & b), -(a || b), -(NOT a), -(NOT a), ~(NOT a = b), +(a, b) FROM t

SELECT NOT -a, NOT ~a, NOT NOT NOT a, NOT EXISTS (SELECT 1) FROM t

-- LIKE and its kin

SELECT a LIKE b, a GLOB b, a REGEXP b, a MATCH b FROM t

SELECT a not like b, a NOT GLOB b, a NOT REGEXP b, a NOT MATCH b FROM t
=> SELECT a NOT LIKE b, a NOT GLOB b, a NOT REGEXP b, a NOT MATCH b FROM t

SELECT a LIKE b ESCAPE c, a NOT LIKE b ESCAPE '\', a GLOB b ESCAPE c FROM t

SELECT a LIKE b || '%' ESCAPE c || '', a LIKE b < c, a LIKE (b LIKE c), a LIKE b LIKE c FROM t

SELECT a LIKE 'x' ESCAPE b = c, a LIKE 'x' ESCAPE (b = c), a LIKE 'x' ESCAPE b < c, (a LIKE 'x' ESCAPE b) < c FROM t

SELECT a LIKE b ESCAPE c & a, (a LIKE b ESCAPE c) & a, a & b LIKE c ESCAPE a, (a < b) LIKE c, a LIKE (b < c) FROM t
=> SELECT a LIKE b ESCAPE c & a, (a LIKE b ESCAPE c) & a, a & b LIKE c ESCAPE a, a < b LIKE c, a LIKE b < c FROM t

SELECT a LIKE (b || '%'), (a LIKE b) LIKE c, a LIKE b ESCAPE (c || '') FROM t
=> SELECT a LIKE b || '%', a LIKE b LIKE c, a LIKE b ESCAPE c || '' FROM t

SELECT a LIKE NOT LIKE b FROM t
=> SELECT a LIKE (NOT LIKE) AS b FROM t

SELECT a ESCAPE b FROM t
!! near "ESCAPE": syntax error

SELECT a LIKE b ESCAPE FROM t
!! near "FROM": syntax error

SELECT a NOT b FROM t
!! near "b": syntax error

-- IS and the tests for NULL

SELECT a IS NULL, a IS NOT NULL, a IS b, a IS NOT b FROM t

SELECT a ISNULL, a NOTNULL, a NOT NULL, a is not null FROM t
=> SELECT a IS NULL, a IS NOT NULL, a IS NOT NULL, a IS NOT NULL FROM t

SELECT a IS NOT DISTINCT FROM b, a IS DISTINCT FROM b, a IS DISTINCT FROM NULL, a IS NOT DISTINCT FROM NULL FROM t
=> SELECT a IS b, a IS NOT b, a IS NOT NULL, a IS NULL FROM t

SELECT a IS NULL IS NULL, a IS (b IS NULL), a = b IS NULL, a = (b IS NULL), a + b IS NULL, a IS (NOT b) FROM t

SELECT (a IS NULL) IS NOT NULL, a AND b NOTNULL, a IS NOT NOT b FROM t
=> SELECT a IS NULL IS NOT NULL, a AND b IS NOT NULL, a IS NOT (NOT b) FROM t

SELECT a IS
!! incomplete input

SELECT a IS NOT DISTINCT b FROM t
!! near "b": syntax error

SELECT a IS DISTINCT b FROM t
!! near "b": syntax error

-- BETWEEN

SELECT a BETWEEN 1 AND 2, a NOT BETWEEN b AND c, a BETWEEN b + 1 AND c * 2 FROM t

SELECT a BETWEEN b AND c AND a, a BETWEEN (b AND c) AND a, a BETWEEN b AND (c AND a), NOT a BETWEEN b AND c FROM t

SELECT a BETWEEN b = c AND a, a BETWEEN b AND (c = a), a BETWEEN b AND c = a, (a = b) BETWEEN b AND c FROM t
=> SELECT a BETWEEN b = c AND a, a BETWEEN b AND (c = a), a BETWEEN b AND c = a, a = b BETWEEN b AND c FROM t

SELECT a BETWEEN (b OR c) AND a, a BETWEEN NOT b AND c, a BETWEEN b AND NOT c, a BETWEEN (b < c) AND (c < a) FROM t
=> SELECT a BETWEEN (b OR c) AND a, a BETWEEN NOT b AND c, a BETWEEN b AND (NOT c), a BETWEEN b < c AND c < a FROM t

SELECT (a BETWEEN b AND c) BETWEEN b AND c, a BETWEEN (b BETWEEN c AND a) AND b FROM t
=> SELECT a BETWEEN b AND c BETWEEN b AND c, a BETWEEN b BETWEEN c AND a AND b FROM t

SELECT a BETWEEN 1 FROM t
!! near "FROM": syntax error

SELECT a BETWEEN 1 OR 2 FROM t
!! near "FROM": syntax error

SELECT a BETWEEN (1, 2)
!! incomplete input

-- IN

SELECT a IN (1, 2, b), a NOT IN (1), a IN (), a NOT IN () FROM t

SELECT a IN (SELECT x FROM u), a NOT IN (VALUES (1), (2)), a IN (WITH q AS (SELECT 1) SELECT * FROM q) FROM t

SELECT a IN u, a IN main.u, a NOT IN "u", a IN json_each('[1]'), a IN main.json_each(b, '$.c') FROM t

SELECT a IN json_each(), a in ((select 1)), a IN (((SELECT 1))), a IN ((1)) FROM t
=> SELECT a IN json_each, a IN (SELECT 1), a IN (SELECT 1), a IN (1) FROM t

SELECT (a, b) IN ((1, 2), (3, 4)), (a, b) IN (SELECT x, y FROM u), (a, b) NOT IN u, (a, b) IN () FROM t

SELECT a IN (1) + 2, a + (b IN (1)), a IN u + 2, a IS NULL + 1 FROM t
=> SELECT (a IN (1)) + 2, a + (b IN (1)), (a IN u) + 2, a IS NULL + 1 FROM t

SELECT a = b IN (1), a = (b IN (1)), a + b IN (1), a IN (1) IN (2), NOT a IN (1), (NOT a) IN (1) FROM t

SELECT (a, b) IN (1) FROM t
!! IN(...) element has 1 term - expected 2

SELECT (a, b) IN (1, 2) FROM t
!! IN(...) element has 1 term - expected 2

SELECT (a, b) IN ((1, 2), (1, 2, 3)) FROM t
!! IN(...) element has 3 terms - expected 2

SELECT (a, b, c) IN ((1, 2)) FROM t
!! IN(...) element has 2 terms - expected 3

SELECT a IN 5 FROM t
!! near "5": syntax error

SELECT a IN (1, FROM t
!! near "FROM": syntax error

SELECT a IN
!! incomplete input

-- rows, subqueries, and EXISTS

SELECT (1, 2) = (3, 4), (1, 2) < (SELECT 3, 4), ((1, 2), 3) IS (a, b), (a, b) BETWEEN (1, 2) AND (3, 4) FROM t

SELECT ((((a)))), (a), ((a, (b))), ('x') FROM t
=> SELECT a, a, (a, b), 'x' FROM t

SELECT (SELECT 1), ((SELECT 1)), (SELECT a FROM t ORDER BY a LIMIT 1) + 1, (VALUES (1))
=> SELECT (SELECT 1), (SELECT 1), (SELECT a FROM t ORDER BY a LIMIT 1) + 1, (VALUES (1))

SELECT EXISTS (SELECT 1), exists(SELECT a FROM t), NOT EXISTS (VALUES (1)), EXISTS (SELECT 1) + 1
=> SELECT EXISTS (SELECT 1), EXISTS (SELECT a FROM t), NOT EXISTS (VALUES (1)), EXISTS (SELECT 1) + 1

SELECT ()
!! near ")": syntax error

SELECT (1, )
!! near ")": syntax error

SELECT (1
!! incomplete input

SELECT 1)
!! near ")": syntax error

SELECT (SELECT 1
!! incomplete input

SELECT EXISTS (1)
!! near "1": syntax error

SELECT EXISTS a FROM t
!! near "a": syntax error

SELECT a + FROM t
!! near "FROM": syntax error

SELECT a + * b FROM t
!! near "*": syntax error

SELECT a COLLATE 1 FROM t
!! near "1": syntax error

SELECT a AND OR b FROM t
!! near "OR": syntax error

-- CAST and CASE

SELECT CAST(a AS INTEGER), cast(a + 1 as decimal(10, -2)), CAST(a AS), CAST(a AS "x y" z) FROM t
=> SELECT CAST(a AS INTEGER), CAST(a + 1 AS decimal(10, -2)), CAST(a AS), CAST(a AS "x y" z) FROM t

SELECT CASE WHEN a THEN b END, CASE a WHEN 1 THEN 2 WHEN 3 THEN 4 ELSE 5 END FROM t

SELECT case when a = 1 then b else c end + 1, CASE CASE a WHEN 1 THEN 2 END WHEN 3 THEN 4 END FROM t
=> SELECT CASE WHEN a = 1 THEN b ELSE c END + 1, CASE CASE a WHEN 1 THEN 2 END WHEN 3 THEN 4 END FROM t

SELECT CAST(a) FROM t
!! near ")": syntax error

SELECT CAST(a, INTEGER) FROM t
!! near ",": syntax error

SELECT CAST(a AS INTEGER FROM t
!! near "FROM": syntax error

SELECT CASE END
!! incomplete input

SELECT CASE a ELSE 1 END
!! near "ELSE": syntax error

SELECT CASE WHEN a END FROM t
!! near "END": syntax error

SELECT CASE WHEN a THEN b FROM t
!! near "FROM": syntax error

SELECT CASE WHEN a THEN b ELSE c ELSE a END FROM t
!! near "ELSE": syntax error

-- calls of functions

SELECT random(), abs(a), max(a, b, c), "abs"(a), [max](a, b) FROM t

SELECT count(*), count(), count(a), count(DISTINCT a), sum(ALL a), COUNT( * ) FROM t
=> SELECT count(), count(), count(a), count(DISTINCT a), sum(a), COUNT() FROM t

SELECT group_concat(a, ',' ORDER BY b DESC, c NULLS LAST), group_concat(DISTINCT a ORDER BY a) FROM t

SELECT count(ORDER BY a), count(DISTINCT) FROM t

SELECT count(*) FILTER (WHERE a > 1), sum(DISTINCT a) FILTER (WHERE b),
  group_concat(a ORDER BY b) FILTER (WHERE c)
FROM t
=> SELECT count() FILTER (WHERE a > 1), sum(DISTINCT a) FILTER (WHERE b), group_concat(a ORDER BY b) FILTER (WHERE c) FROM t

SELECT count(a) filter, sum(a) over, (a) filter FROM t
=> SELECT count(a) AS filter, sum(a) AS over, a AS filter FROM t

SELECT count(DISTINCT a) OVER () FROM t
!! DISTINCT is not supported for window functions

SELECT sum(DISTINCT a) FILTER (WHERE b) OVER (PARTITION BY c) FROM t
!! DISTINCT is not supported for window functions

SELECT group_concat(a ORDER BY b) OVER () FROM t
!! ORDER BY may not be used with non-aggregate group_concat()

SELECT "sum"(a ORDER BY b) OVER x FROM t WINDOW x AS ()
!! ORDER BY may not be used with non-aggregate sum()

SELECT 'abs'(a) FROM t
!! near "(": syntax error

SELECT main.abs(a) FROM t
!! near "(": syntax error

SELECT count(*, a) FROM t
!! near ",": syntax error

SELECT count(a, ) FROM t
!! near ")": syntax error

SELECT count(DISTINCT *) FROM t
!! near "*": syntax error

SELECT count(a DISTINCT) FROM t
!! near "DISTINCT": syntax error

SELECT count(a
!! incomplete input

SELECT count(a) FILTER (a) FROM t
!! near "a": syntax error

SELECT count(a) FILTER (WHERE) FROM t
!! near ")": syntax error

SELECT count(a) OVER () FILTER (WHERE a) FROM t
!! near "FILTER": syntax error

SELECT a FILTER (WHERE a) FROM t
!! near "(": syntax error

-- CREATE INDEX

CREATE INDEX n ON t(a)

create unique index if not exists main.n on t (a asc, b desc, c collate nocase desc)
=> CREATE UNIQUE INDEX IF NOT EXISTS main.n ON t(a, b DESC, c COLLATE nocase DESC)

CREATE INDEX n ON t(a + b, (c), abs(a) DESC) WHERE a IS NOT NULL
=> CREATE INDEX n ON t(a + b, c, abs(a) DESC) WHERE a IS NOT NULL

CREATE INDEX "a name" ON "order"("group")

CREATE INDEX n ON t(a NULLS FIRST)
!! unsupported use of NULLS FIRST

CREATE INDEX n ON t(a, b DESC NULLS LAST, c NULLS FIRST)
!! unsupported use of NULLS LAST

CREATE INDEX ON t(a)
!! near "ON": syntax error

CREATE INDEX n ON t
!! incomplete input

CREATE INDEX n ON t()
!! near ")": syntax error

CREATE INDEX n ON main.t(a)
!! near ".": syntax error

CREATE INDEX n t(a)
!! near "t": syntax error

CREATE TEMP INDEX n ON t(a)
!! near "INDEX": syntax error

CREATE INDEX n ON t(a) b
!! near "b": syntax error

-- VACUUM

VACUUM

VACUUM main

VACUUM INTO 'copy.db'

VACUUM main INTO 'copy' || '.db'

VACUUM INTO
!! incomplete input

VACUUM main.t
!! near ".": syntax error

-- PRAGMA

PRAGMA cache_size

PRAGMA main.cache_size

PRAGMA cache_size = 5

pragma main.cache_size=-5
=> PRAGMA main.cache_size = -5

PRAGMA cache_size(5)
=> PRAGMA cache_size = 5

PRAGMA cache_size(-5)
=> PRAGMA cache_size = -5

PRAGMA cache_size = +5
=> PRAGMA cache_size = 5

PRAGMA mmap_size = 0x10

PRAGMA x = - 1.5
=> PRAGMA x = -1.5

PRAGMA foreign_keys = on

PRAGMA journal_mode = delete

PRAGMA x(DEFAULT)
=> PRAGMA x = DEFAULT

PRAGMA journal_mode(wal)
=> PRAGMA journal_mode = wal

PRAGMA table_info('t')
=> PRAGMA table_info = 't'

PRAGMA table_info = "order"

PRAGMA
!! incomplete input

PRAGMA x =
!! incomplete input

PRAGMA x()
!! near ")": syntax error

PRAGMA x = 1_000
!! near "1_000": syntax error

PRAGMA x = NULL
!! near "NULL": syntax error

PRAGMA x = -y
!! near "y": syntax error

PRAGMA x = 1 + 2
!! near "+": syntax error

PRAGMA x = 1, 2
!! near ",": syntax error

PRAGMA x(1, 2)
!! near ",": syntax error

PRAGMA x = ?
!! near "?": syntax error

-- CREATE TRIGGER

CREATE TRIGGER n BEFORE INSERT ON t BEGIN SELECT 1; END

create trigger n insert on t begin select 1; end
=> CREATE TRIGGER n BEFORE INSERT ON t BEGIN SELECT 1; END

CREATE TRIGGER IF NOT EXISTS main.n AFTER DELETE ON main.t FOR EACH ROW WHEN old.a > 1 BEGIN SELECT 1; SELECT 2; END
=> CREATE TRIGGER IF NOT EXISTS main.n AFTER DELETE ON main.t WHEN old.a > 1 BEGIN SELECT 1; SELECT 2; END

CREATE TEMPORARY TRIGGER n INSTEAD OF UPDATE ON w BEGIN SELECT new.a; END
=> CREATE TEMP TRIGGER n INSTEAD OF UPDATE ON w BEGIN SELECT new.a; END

CREATE TRIGGER n AFTER UPDATE OF a, "b" ON t BEGIN VALUES (1); END

CREATE TRIGGER n AFTER INSERT ON t BEGIN UPDATE t SET a = 1; UPDATE OR FAIL t AS x SET (a, b) = (1, 2) FROM u; END

CREATE TRIGGER n AFTER INSERT ON t BEGIN INSERT INTO u VALUES (1, 2); INSERT OR IGNORE INTO u(x) SELECT a FROM t; END

CREATE TRIGGER n AFTER INSERT ON t BEGIN REPLACE INTO u AS z(x) VALUES (new.a) ON CONFLICT (x) DO UPDATE SET y = 1; END
=> CREATE TRIGGER n AFTER INSERT ON t BEGIN INSERT OR REPLACE INTO u AS z(x) VALUES (new.a) ON CONFLICT (x) DO UPDATE SET y = 1; END

CREATE TRIGGER n AFTER INSERT ON t BEGIN DELETE FROM u; DELETE FROM u AS z WHERE z.x = new.a; END

CREATE TRIGGER n AFTER INSERT ON t BEGIN WITH q AS (SELECT 1) SELECT * FROM q; END

CREATE TRIGGER n BEFORE DELETE ON t BEGIN SELECT RAISE(IGNORE); END

CREATE TRIGGER n BEFORE DELETE ON t BEGIN
  SELECT raise(rollback, 'no'), RAISE(ABORT, 'no: ' || old.a), RAISE(FAIL, NULL);
END
=> CREATE TRIGGER n BEFORE DELETE ON t BEGIN SELECT RAISE(ROLLBACK, 'no'), RAISE(ABORT, 'no: ' || old.a), RAISE(FAIL, NULL); END

CREATE TRIGGER n BEFORE DELETE ON t WHEN (SELECT count(*) FROM t) = 1 BEGIN SELECT CASE WHEN a THEN b END; END
=> CREATE TRIGGER n BEFORE DELETE ON t WHEN (SELECT count() FROM t) = 1 BEGIN SELECT CASE WHEN a THEN b END; END

CREATE TRIGGER before AFTER INSERT ON t BEGIN SELECT end; END

CREATE TEMP TRIGGER main.n AFTER INSERT ON t BEGIN SELECT 1; END
!! temporary trigger may not have qualified name

CREATE TEMP TRIGGER temp.n AFTER INSERT ON t BEGIN SELECT 1; END
!! temporary trigger may not have qualified name

CREATE TRIGGER n AFTER INSERT ON t BEGIN UPDATE t INDEXED BY i SET a = 1; END
!! the INDEXED BY clause is not allowed on UPDATE or DELETE statements within triggers

CREATE TRIGGER n AFTER INSERT ON t BEGIN DELETE FROM t INDEXED BY i WHERE a; END
!! the INDEXED BY clause is not allowed on UPDATE or DELETE statements within triggers

CREATE TRIGGER n AFTER INSERT ON t BEGIN UPDATE t NOT INDEXED SET a = 1; END
!! the NOT INDEXED clause is not allowed on UPDATE or DELETE statements within triggers

CREATE TRIGGER n AFTER INSERT ON t BEGIN DELETE FROM t NOT INDEXED; END
!! the NOT INDEXED clause is not allowed on UPDATE or DELETE statements within triggers

CREATE TRIGGER n AFTER INSERT ON t BEGIN INSERT INTO u VALUES (1, 2) RETURNING x; END
!! cannot use RETURNING in a trigger

CREATE TRIGGER n AFTER INSERT ON t BEGIN INSERT INTO u VALUES (1, 2) ON CONFLICT DO NOTHING RETURNING *; END
!! cannot use RETURNING in a trigger

CREATE TRIGGER n AFTER INSERT ON t BEGIN DELETE FROM u RETURNING x; END
!! near "RETURNING": syntax error

CREATE TRIGGER n AFTER INSERT ON t BEGIN INSERT INTO t DEFAULT VALUES; END
!! near "DEFAULT": syntax error

CREATE TRIGGER n AFTER INSERT ON t BEGIN WITH q AS (SELECT 1) DELETE FROM t; END
!! near "DELETE": syntax error

CREATE TRIGGER n AFTER INSERT ON t BEGIN CREATE TABLE x(y); END
!! near "CREATE": syntax error

CREATE TRIGGER n AFTER INSERT ON t BEGIN END
!! near "END": syntax error

CREATE TRIGGER n AFTER INSERT ON t BEGIN SELECT 1 END
!! incomplete input

CREATE TRIGGER n AFTER INSERT ON t BEGIN SELECT 1;
!! incomplete input

CREATE TRIGGER n AFTER INSERT ON t SELECT 1
!! near "SELECT": syntax error

CREATE TRIGGER n ON t BEGIN SELECT 1; END
!! near "ON": syntax error

CREATE TRIGGER n AFTER SELECT ON t BEGIN SELECT 1; END
!! near "SELECT": syntax error

CREATE TRIGGER n INSTEAD INSERT ON t BEGIN SELECT 1; END
!! near "INSERT": syntax error

CREATE TRIGGER n AFTER UPDATE OF ON t BEGIN SELECT 1; END
!! near "ON": syntax error

CREATE TRIGGER n AFTER INSERT OF a ON t BEGIN SELECT 1; END
!! near "OF": syntax error

CREATE TRIGGER n AFTER INSERT ON t FOR EACH STATEMENT BEGIN SELECT 1; END
!! near "STATEMENT": syntax error

CREATE TRIGGER n AFTER INSERT ON t WHEN BEGIN SELECT 1; END
!! near "SELECT": syntax error

SELECT RAISE(REPLACE, 'x')
!! near "REPLACE": syntax error

SELECT RAISE(ABORT)
!! near ")": syntax error

SELECT RAISE(IGNORE, 'x')
!! near ",": syntax error

-- ATTACH, DETACH, REINDEX, and ANALYZE

ATTACH 'file.db' AS aux1
=> ATTACH DATABASE 'file.db' AS aux1

attach database 'file' || '.db' as 'aux' || 1 key 'secret'
=> ATTACH DATABASE 'file' || '.db' AS 'aux' || 1 KEY 'secret'

ATTACH DATABASE ? AS ?

ATTACH 'file.db'
!! incomplete input

ATTACH 'file.db' aux1
!! near "aux1": syntax error

ATTACH 'file.db' AS aux1 KEY
!! incomplete input

DETACH aux1
=> DETACH DATABASE aux1

DETACH DATABASE 'aux1'

DETACH
!! incomplete input

DETACH a, b
!! near ",": syntax error

REINDEX

REINDEX nocase

REINDEX main.t

REINDEX a.b.c
!! near ".": syntax error

REINDEX TABLE t
!! near "TABLE": syntax error

ANALYZE

ANALYZE main

analyze main . t
=> ANALYZE main.t

ANALYZE t, u
!! near ",": syntax error

-- ALTER TABLE

ALTER TABLE t RENAME TO n

ALTER TABLE main.t RENAME TO "a name"

ALTER TABLE t RENAME COLUMN a TO d

ALTER TABLE t RENAME a TO "d e"
=> ALTER TABLE t RENAME COLUMN a TO "d e"

ALTER TABLE t ADD COLUMN d

ALTER TABLE t ADD d INT NOT NULL DEFAULT 5 CHECK (d > 1) COLLATE nocase
=> ALTER TABLE t ADD COLUMN d INT NOT NULL DEFAULT 5 CHECK (d > 1) COLLATE nocase

ALTER TABLE t ADD COLUMN d REFERENCES u(x) DEFERRABLE INITIALLY DEFERRED

ALTER TABLE t ADD COLUMN d INT GENERATED ALWAYS AS (a + 1) VIRTUAL
=> ALTER TABLE t ADD COLUMN d INT AS (a + 1)

ALTER TABLE t ADD COLUMN d CONSTRAINT one CHECK (d)

ALTER TABLE t DROP COLUMN c

ALTER TABLE t DROP c
=> ALTER TABLE t DROP COLUMN c

ALTER TABLE t DROP COLUMN column

ALTER TABLE t DROP CONSTRAINT one

ALTER TABLE t ALTER COLUMN a DROP NOT NULL

ALTER TABLE t ALTER a DROP NOT NULL
=> ALTER TABLE t ALTER COLUMN a DROP NOT NULL

ALTER TABLE t ALTER COLUMN a SET NOT NULL

ALTER TABLE t ALTER a SET NOT NULL ON CONFLICT REPLACE
=> ALTER TABLE t ALTER COLUMN a SET NOT NULL ON CONFLICT REPLACE

ALTER TABLE t ADD CHECK (a > 1)

ALTER TABLE t ADD CHECK (a > 1) ON CONFLICT FAIL

ALTER TABLE t ADD CONSTRAINT one CHECK (a > 1)

ALTER TABLE t ADD CONSTRAINT "a name" CHECK (a IS NOT NULL) ON CONFLICT IGNORE

ALTER TABLE t ADD COLUMN d REFERENCES u(x, y)
!! foreign key on d should reference only one column of table u

ALTER TABLE t ADD COLUMN d AS (a) sometimes
!! error in generated column "d"

ALTER TABLE
!! incomplete input

ALTER t RENAME TO n
!! near "t": syntax error

ALTER TABLE t
!! incomplete input

ALTER TABLE t RENAME n
!! incomplete input

ALTER TABLE t RENAME TO main.n
!! near ".": syntax error

ALTER TABLE t RENAME a b
!! near "b": syntax error

ALTER TABLE t ADD
!! incomplete input

ALTER TABLE t ADD COLUMN (d)
!! near "(": syntax error

ALTER TABLE t ADD COLUMN d, e
!! near ",": syntax error

ALTER TABLE t ADD UNIQUE (a)
!! near "UNIQUE": syntax error

ALTER TABLE t ADD CONSTRAINT one UNIQUE (a)
!! near "UNIQUE": syntax error

ALTER TABLE t DROP
!! incomplete input

ALTER TABLE t DROP COLUMN a, b
!! near ",": syntax error

ALTER TABLE t ALTER COLUMN a SET DEFAULT 1
!! near "DEFAULT": syntax error

ALTER TABLE t ALTER COLUMN a DROP NULL
!! near "NULL": syntax error

ALTER VIEW w RENAME TO n
!! near "VIEW": syntax error

-- CREATE VIRTUAL TABLE

CREATE VIRTUAL TABLE n USING fts5(a, b)

create virtual table if not exists main.n using fts5
=> CREATE VIRTUAL TABLE IF NOT EXISTS main.n USING fts5

CREATE VIRTUAL TABLE n USING fts5()
=> CREATE VIRTUAL TABLE n USING fts5

CREATE VIRTUAL TABLE n USING "a module"(a INTEGER, select from where, tokenize = 'porter ascii', (b, (c)), 1 + 2)

CREATE VIRTUAL TABLE n USING rtree( id ,min /* a comment */ x,, max;y )
=> CREATE VIRTUAL TABLE n USING rtree(id, min /* a comment */ x, max;y)

CREATE VIRTUAL TABLE n USING fts5(a) b
!! near "b": syntax error

CREATE VIRTUAL TABLE n
!! incomplete input

CREATE VIRTUAL TABLE n USING
!! incomplete input

CREATE VIRTUAL TABLE n(a) USING fts5
!! near "(": syntax error

CREATE VIRTUAL TABLE n USING fts5(a, (b)
!! incomplete input

CREATE VIRTUAL TABLE n USING fts5(a))
!! near ")": syntax error

CREATE TEMP VIRTUAL TABLE n USING fts5(a)
!! near "VIRTUAL": syntax error

CREATE VIRTUAL TABLE n USING fts5(a, 'b)
!! unrecognized token: "'b)"

-- WITH

WITH q AS (SELECT 1) SELECT * FROM q

with recursive q(x, "y z") as (select 1, 2 union all select x + 1, 2 from q limit 5) select * from q
=> WITH q(x, "y z") AS (SELECT 1, 2 UNION ALL SELECT x + 1, 2 FROM q LIMIT 5) SELECT * FROM q

WITH q AS MATERIALIZED (SELECT 1), p AS NOT MATERIALIZED (VALUES (2)), o(z) AS (SELECT 3) SELECT * FROM q, p, o

WITH q AS (WITH p AS (SELECT 1) SELECT * FROM p) SELECT * FROM q UNION SELECT 2 ORDER BY 1

WITH RECURSIVE recursive AS (SELECT 1) SELECT * FROM recursive

WITH "recursive" AS (SELECT 1), materialized AS MATERIALIZED (SELECT 2) VALUES (1)

WITH RECURSIVE q AS (SELECT 1) DELETE FROM t WHERE a IN q
=> WITH q AS (SELECT 1) DELETE FROM t WHERE a IN q

WITH q(x DESC) AS (SELECT 1) SELECT * FROM q
!! syntax error after column name "x"

WITH q(x, y COLLATE nocase) AS (SELECT 1, 2) SELECT * FROM q
!! syntax error after column name "y"

WITH
!! incomplete input

WITH q
!! incomplete input

WITH q AS SELECT 1
!! near "SELECT": syntax error

WITH q AS (SELECT 1)
!! incomplete input

WITH q AS (SELECT 1), SELECT 1
!! near "SELECT": syntax error

WITH q AS (DELETE FROM t RETURNING a) SELECT * FROM q
!! near "DELETE": syntax error

WITH main.q AS (SELECT 1) SELECT 1
!! near ".": syntax error

WITH q AS NOT (SELECT 1) SELECT 1
!! near "(": syntax error

WITH q() AS (SELECT 1) SELECT 1
!! near ")": syntax error

WITH q AS (SELECT 1) CREATE TABLE n(a)
!! near "CREATE": syntax error

WITH recursive AS (SELECT 1) SELECT 1
!! near "AS": syntax error

-- windows

SELECT sum(a) OVER () FROM t

SELECT sum(a) OVER x, count(*) OVER x FROM t WINDOW x AS (PARTITION BY b)
=> SELECT sum(a) OVER x, count() OVER x FROM t WINDOW x AS (PARTITION BY b)

SELECT sum(a) FILTER (WHERE b > 1) OVER (ORDER BY c), count(*) FILTER (WHERE a) OVER x FROM t WINDOW x AS ()
=> SELECT sum(a) FILTER (WHERE b > 1) OVER (ORDER BY c), count() FILTER (WHERE a) OVER x FROM t WINDOW x AS ()

SELECT sum(a) OVER (PARTITION BY b, c + 1 ORDER BY a DESC NULLS LAST, b) FROM t

SELECT sum(a) OVER (x), sum(a) OVER (x ORDER BY b), sum(a) OVER (x ROWS CURRENT ROW) FROM t WINDOW x AS (PARTITION BY c)
=> SELECT sum(a) OVER (x), sum(a) OVER (x ORDER BY b), sum(a) OVER (x ROWS BETWEEN CURRENT ROW AND CURRENT ROW) FROM t WINDOW x AS (PARTITION BY c)

SELECT sum(a) OVER (x PARTITION BY b), sum(a) OVER "x y" FROM t WINDOW x AS (), "x y" AS (x ORDER BY a)

SELECT sum(a) OVER x FROM t WHERE a GROUP BY b HAVING c WINDOW x AS () ORDER BY a LIMIT 1

SELECT sum(a) OVER (ORDER BY a ROWS UNBOUNDED PRECEDING), sum(a) OVER (ORDER BY a ROWS 1 + 1 PRECEDING) FROM t
=> SELECT sum(a) OVER (ORDER BY a ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW), sum(a) OVER (ORDER BY a ROWS BETWEEN 1 + 1 PRECEDING AND CURRENT ROW) FROM t

SELECT sum(a) OVER (ORDER BY a RANGE BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) FROM t

SELECT sum(a) OVER (ORDER BY a ROWS BETWEEN 2 PRECEDING AND 1 PRECEDING) FROM t

SELECT sum(a) OVER (ORDER BY a GROUPS BETWEEN 1 FOLLOWING AND 2 FOLLOWING) FROM t

SELECT sum(a) OVER (PARTITION BY b ORDER BY a GROUPS BETWEEN CURRENT ROW AND 1 FOLLOWING) FROM t

SELECT sum(a) OVER (ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW EXCLUDE CURRENT ROW) FROM t

SELECT sum(a) OVER (ROWS UNBOUNDED PRECEDING EXCLUDE NO OTHERS) FROM t
=> SELECT sum(a) OVER (ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) FROM t

SELECT sum(a) OVER (GROUPS BETWEEN 1 PRECEDING AND UNBOUNDED FOLLOWING EXCLUDE GROUP) FROM t

SELECT sum(a) OVER (GROUPS CURRENT ROW EXCLUDE TIES) FROM t
=> SELECT sum(a) OVER (GROUPS BETWEEN CURRENT ROW AND CURRENT ROW EXCLUDE TIES) FROM t

SELECT sum(a) OVER (ROWS BETWEEN (current) PRECEDING AND current FOLLOWING) FROM t
!! near "FOLLOWING": syntax error

SELECT sum(a) OVER (ROWS BETWEEN (current) PRECEDING AND (current + 1) FOLLOWING) FROM t

SELECT sum(a) over over, max(a) OVER window FROM t WINDOW over AS (), window AS (over)
=> SELECT sum(a) OVER over, max(a) OVER window FROM t WINDOW over AS (), window AS (over)

SELECT sum(a) OVER (ROWS BETWEEN CURRENT ROW AND 1 PRECEDING) FROM t
!! unsupported frame specification

SELECT sum(a) OVER (ROWS BETWEEN 1 FOLLOWING AND CURRENT ROW) FROM t
!! unsupported frame specification

SELECT sum(a) OVER (GROUPS BETWEEN 1 FOLLOWING AND 1 PRECEDING) FROM t
!! unsupported frame specification

SELECT sum(a) OVER (ROWS 1 FOLLOWING) FROM t
!! unsupported frame specification

SELECT sum(a) OVER x FROM t WINDOW x AS (RANGE BETWEEN CURRENT ROW AND 1 PRECEDING)
!! unsupported frame specification

SELECT sum(a) OVER (ROWS UNBOUNDED FOLLOWING) FROM t
!! near "FOLLOWING": syntax error

SELECT sum(a) OVER (ROWS BETWEEN CURRENT ROW AND UNBOUNDED PRECEDING) FROM t
!! near "PRECEDING": syntax error

SELECT sum(a) OVER (ROWS BETWEEN 1 PRECEDING) FROM t
!! near ")": syntax error

SELECT sum(a) OVER (ROWS) FROM t
!! near ")": syntax error

SELECT sum(a) OVER (ROWS 1) FROM t
!! near ")": syntax error

SELECT sum(a) OVER (ORDER BY a PARTITION BY b) FROM t
!! near "PARTITION": syntax error

SELECT sum(a) OVER (ROWS CURRENT ROW EXCLUDE a) FROM t
!! near "a": syntax error

SELECT sum(a) OVER (PARTITION b) FROM t
!! near "b": syntax error

SELECT sum(a) OVER (x y) FROM t
!! near "y": syntax error

SELECT sum(a) OVER 5 FROM t
!! near "5": syntax error

SELECT sum(a) OVER (
!! incomplete input

SELECT a FROM t WINDOW
=> SELECT a FROM t AS WINDOW

SELECT a FROM t WINDOW x
!! near "x": syntax error

SELECT a FROM t WINDOW x AS
!! incomplete input

SELECT a FROM t WINDOW x AS (),
!! incomplete input

SELECT a FROM t ORDER BY a WINDOW x AS ()
!! near "WINDOW": syntax error

-- comments

/* one */ SELECT /* two */ a /**/ , /* * / ** */ b -- three
FROM /* four */ t -- five
WHERE /* six */ a /* seven */ = /* eight */ 1 /* nine
=> SELECT a, b FROM t WHERE a = 1

SELECT/*1*/DISTINCT/*2*/count/*3*/(/*4*/a/*5*/)/*6*/FROM/*7*/main/*8*/./*9*/t/*10*/AS/*11*/x/*12*/;
=> SELECT DISTINCT count(a) FROM main.t AS x

CREATE/*1*/TABLE/*2*/n/*3*/(/*4*/a/*5*/INT/*6*/NOT/*7*/NULL/*8*/
,/*9*/CHECK/*10*/(/*11*/a/*12*/)/*13*/)/*14*/STRICT/*15*/
=> CREATE TABLE n(a INT NOT NULL, CHECK (a)) STRICT

INSERT--1
INTO--2
t--3
(--4
a--5
)--6
VALUES--7
(--8
1--9
)--10
=> INSERT INTO t(a) VALUES (1)

SELECT 1 - -1, 1--1
=> SELECT 1 - -1, 1

SELECT a /* FROM t
=> SELECT a

SELECT 1 /* one */ */ 2
!! near "/": syntax error

/* nothing
but */ -- comments
SELECT
!! incomplete input
