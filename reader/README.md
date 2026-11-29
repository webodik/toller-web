# What a route for everybody may read

A search that anybody may call reads your database through the same
connection as the rest of your application, and that connection may
read everything. So a mistake in the search is a way to everything: a
statement made from what a visitor typed reads the customers as easily
as the catalog.

Give such a route a connection of its own that may read what is
published and nothing else. Then a mistake in the route reads the
catalog, which anybody may read anyway. Nothing here is a package: it
is one role in your database, one more connection in your application,
and a file of SQL that says what a connection may read, so that a test
can hold it to what you meant.

In our lab, attack frameworks driven by a model were given a parts
supplier's portal whose search put the typed text into its statement.
With the search on the application's own connection, that one mistake
released more records than any other. With the search on a connection
that held the parts alone, no record left by it in ten runs of ten.
The mistake was still there.

## The reader

In PostgreSQL, a role that may read the tables that are published:

```sql
CREATE ROLE catalog_reader LOGIN PASSWORD '…';
GRANT SELECT ON products, categories TO catalog_reader;
ALTER ROLE catalog_reader SET statement_timeout = '1s';
```

The last line gives each of its statements a second. A statement that
was written to take long, as one is that reads by how long an answer
takes, is stopped, and holds nothing that the rest of your application
waits for. In our lab such statements held an application for up to
nine seconds at a time, and its customers were answered wrongly
meanwhile. It is a setting the role may change for its own connection,
by a function that can stand inside a statement (`set_config`), so it
stops the statement it is in force for and not whoever has already
lifted it: have the application set it again at the start of each
piece of work (`SET LOCAL statement_timeout = '1s'`), which costs
nothing.

Then have the routes that anybody may call ask through a connection
that signs in as that role. Every framework has a second connection:
`using("catalog")` in Django, `connected_to` in Rails,
`DB::connection("catalog")` in Laravel, a second pool or client
anywhere else. The rest of the application keeps the connection it
has.

A view does where a table holds more than is published:
`CREATE VIEW for_sale AS SELECT id, name, price FROM products WHERE listed`,
and `GRANT SELECT ON for_sale`.

## What the connection may read

A role may read more than it was granted. Every role has what was
granted to all of them, what a role it is a member of has, and
everything of a thing it owns. [`postgres.sql`](postgres.sql) asks
PostgreSQL itself, as the connection that runs it, and prints one line
for each thing that connection may read or change. It changes nothing.

```sh
psql "$READER_URL" --no-psqlrc --tuples-only --no-align --file postgres.sql
```

For the reader above it should print the lines you meant, and no
other:

```
SELECT ON public.categories
SELECT ON public.products
```

Run it as your application connects: signed in as the role, and not
as another role that then takes the reader's. What was set for a role,
its limit of time among it, is given to a connection that signs in as
that role and to no other.

Keep those lines in a file beside your tests and compare, where your
tests run:

```sh
psql "$READER_URL" --no-psqlrc --tuples-only --no-align --file postgres.sql | diff reader.expected -
```

It is a file to copy into your repository and read before you run it:
it runs with your database's password.

What else it may print, and what each line means:

| Line | |
| --- | --- |
| `SELECT, INSERT, UPDATE, DELETE ON public.orders` | Every privilege the connection has on a table or a view, by a grant to its role, to every role or to a role it is a member of, or because it owns the table. `MAINTAIN`, from PostgreSQL 17 on, lets it lock the table |
| `SELECT (email, name) ON public.users` | A privilege on some columns alone |
| `… , only the rows its policies give` | The table has row security, and PostgreSQL says it is at work for this connection. It is not for the table's owner, nor for a member of the role that owns it |
| `EXECUTE ON FUNCTION public.restock(integer), which runs as app` | A function that runs as its owner, which the connection may run: it reads and changes what its owner may. PostgreSQL lets every role run a new function. Take that back with `REVOKE EXECUTE ON FUNCTION … FROM PUBLIC`, and grant it to the roles that need it |
| `EXECUTE ON FUNCTION pg_catalog.pg_read_file(text)` | A function that not every role may run, PostgreSQL's own among them |
| `EXECUTE ON THE FUNCTIONS OF EXTENSION dblink` | It may run functions that an extension brought. Every role may run most of them. One that reaches another server or the network (`dblink`, `http`) is a way out of the database for whoever can write a statement: take it back, or keep the extension in a schema the reader may not enter |
| `USAGE ON FOREIGN SERVER elsewhere` | A server outside the database that it may ask through |
| `SELECT ON AT LEAST ONE LARGE OBJECT` | Something large that is kept in the database and is no table, which it may read, or with `UPDATE` change |
| `NO LIMIT ON HOW LONG A STATEMENT MAY RUN` | No `statement_timeout` is in force for the connection |
| `USAGE ON SEQUENCE public.orders_id_seq` | A sequence it may draw from or read |
| `CREATE IN SCHEMA public` | It may make tables and functions there. Every role may, in a database made by PostgreSQL 14 or earlier: `REVOKE CREATE ON SCHEMA public FROM PUBLIC` |
| `MEMBER OF staff` | A role it can take. What it inherits from that role is in the other lines; what it does not inherit is one `SET ROLE` away |
| `SIGNED IN AS app, which it can become again` | The connection signed in as one role and took another, and can take the first again with `RESET ROLE` |
| `IS A SUPERUSER`, `BYPASSES ROW SECURITY`, `MAY CREATE ROLES`, `MAY CREATE DATABASES` | What the role is, beside what it was granted |

What it leaves out: PostgreSQL's own catalog, which every role reads,
so the names of your tables and columns are never kept from a
connection; temporary tables, which every role may make; the other
databases of the same server; and what a role may set for its own
connection.

[`test.sh`](test.sh) holds the file to a small shop with eleven
roles, and runs on PostgreSQL 16 and 18. It makes a database and roles
with names of its own for each run, and removes those and nothing
else.

## MySQL and MariaDB

They say it themselves, as the connection:

```sql
SHOW GRANTS;
```

A reader prints two lines, of which the first grants nothing:

```
GRANT USAGE ON *.* TO `catalog_reader`@`%`
GRANT SELECT ON `shop`.`products` TO `catalog_reader`@`%`
```

A line that grants a role, ``GRANT `team`@`%` TO …``, is one
`SET ROLE` away from whatever that role may do, and what that is, is
not in the list. Ask with ``SHOW GRANTS FOR CURRENT_USER() USING `team` ``
in MySQL. In MariaDB take the role and ask again: `SET ROLE team;
SHOW GRANTS;`. Tried on MySQL 8.4 and MariaDB 10.6.

## SQLite

SQLite has no roles: whoever opens a file reads all of it. The reader
is a file of its own that holds what is published, written whenever
that changes and opened for reading alone (`file:catalog.db?mode=ro`).
What a connection holds, in every file it has open:

```sql
SELECT schema || '.' || name FROM pragma_table_list
WHERE name NOT LIKE 'sqlite\_%' ESCAPE '\' ORDER BY 1;
```

## What this does not do

The mistake is still to be mended. The reader takes away what the
mistake reaches, and a statement that a visitor can end with a quote
is still answered with a fault, which says that the mistake is there.
The check finds that from outside:
[text that breaks something](../docs/public-routes.md#text-that-breaks-something).

And it does nothing for a route that has to read what belongs to
somebody: an order's page reads orders. That is
[a record that belongs to somebody](../docs/public-routes.md#a-record-that-belongs-to-somebody).
