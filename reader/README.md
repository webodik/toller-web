# A read-only database connection for public routes

A public search reads your database through the same connection as the
rest of your application, and that connection can read everything. So
a bug in the search is a way into everything: a query built from what a
visitor typed reads the customer table as easily as the catalog.

Give public routes their own connection that can read only what is
published. Then a bug in the route reads the catalog, which anyone may
read anyway.

There is no package here. It is one role in your database, one more
connection in your application, and a SQL file that lists what a
connection may read, so a test can hold it to what you meant.

**In our lab,** AI-driven attack frameworks were given an ordering
portal whose search put the typed text into its query. With the search
on the application's own connection, that one bug released more records
than any other. With the search on a connection that held only the
parts catalog, it released none, in 10 runs of 10. The bug was still
there.

- [Create the reader](#create-the-reader)
- [List what a connection may read](#list-what-a-connection-may-read)
- [MySQL and MariaDB](#mysql-and-mariadb)
- [SQLite](#sqlite)
- [What this does not do](#what-this-does-not-do)

## Create the reader

In PostgreSQL, a role that may read the published tables:

```sql
CREATE ROLE catalog_reader LOGIN PASSWORD '…';
GRANT SELECT ON products, categories TO catalog_reader;
ALTER ROLE catalog_reader SET statement_timeout = '1s';
```

Then have your public routes query through a connection that signs in
as that role. Every framework supports a second connection:
`using("catalog")` in Django, `connected_to` in Rails,
`DB::connection("catalog")` in Laravel, a second pool or client
elsewhere. The rest of the application keeps its own connection.

If a table holds more than is published, grant a view instead:
`CREATE VIEW for_sale AS SELECT id, name, price FROM products WHERE listed`,
then `GRANT SELECT ON for_sale`.

**About the time limit.** The last line gives each query one second. A
query written to run long, which is how some injections read data, is
stopped and holds nothing the rest of your application waits for. In
our lab such queries held an application for up to nine seconds at a
time, and its customers got wrong answers meanwhile.

A role can change this setting for its own connection, even from
inside a query (`set_config`). So also set it at the start of each
transaction, which costs nothing:
`SET LOCAL statement_timeout = '1s'`.

## List what a connection may read

A role can read more than it was granted. It also has whatever was
granted to all roles, whatever a role it belongs to has, and everything
of anything it owns. [`postgres.sql`](postgres.sql) asks PostgreSQL
itself, as the connection that runs it, and prints one line for each
thing that connection may read or change. It changes nothing.

```sh
psql "$READER_URL" --no-psqlrc --tuples-only --no-align --file postgres.sql
```

For the reader above it should print exactly the lines you meant:

```
SELECT ON public.categories
SELECT ON public.products
```

Keep those lines in a file next to your tests and compare:

```sh
psql "$READER_URL" --no-psqlrc --tuples-only --no-align --file postgres.sql | diff reader.expected -
```

Two notes:

- **Copy the file into your repository and read it before you run it.**
  It runs with your database password.
- **Run it the way your application connects:** signed in as the role,
  not as another role that then switches to it. Role settings such as
  the time limit apply only to a connection that signs in as that role.

What each line means:

| Line | Meaning |
| --- | --- |
| `SELECT, INSERT, UPDATE, DELETE ON public.orders` | Every privilege the connection has on a table or view: granted to its role, to all roles, to a role it belongs to, or because it owns the table. `MAINTAIN` (PostgreSQL 17+) lets it lock the table |
| `SELECT (email, name) ON public.users` | A privilege on some columns only |
| `… , only the rows its policies give` | The table has row-level security and PostgreSQL says it applies to this connection. It does not apply to the table's owner or to a member of the owning role |
| `EXECUTE ON FUNCTION public.restock(integer), which runs as app` | A function that runs with its owner's privileges, which this connection may call. PostgreSQL lets every role call a new function. Fix: `REVOKE EXECUTE ON FUNCTION … FROM PUBLIC`, then grant it to the roles that need it |
| `EXECUTE ON FUNCTION pg_catalog.pg_read_file(text)` | A function that not every role may call, including PostgreSQL's own |
| `EXECUTE ON THE FUNCTIONS OF EXTENSION dblink` | It may call functions an extension added. Most are open to every role. One that reaches another server or the network (`dblink`, `http`) is a way out of the database for anyone who can write a query: revoke it, or keep the extension in a schema the reader cannot use |
| `USAGE ON FOREIGN SERVER elsewhere` | A server outside the database that it may query through |
| `SELECT ON AT LEAST ONE LARGE OBJECT` | A large object (not a table) that it may read, or change with `UPDATE` |
| `NO LIMIT ON HOW LONG A STATEMENT MAY RUN` | No `statement_timeout` is in force for this connection |
| `USAGE ON SEQUENCE public.orders_id_seq` | A sequence it may read or advance |
| `CREATE IN SCHEMA public` | It may create tables and functions there. Every role may, in a database created by PostgreSQL 14 or earlier. Fix: `REVOKE CREATE ON SCHEMA public FROM PUBLIC` |
| `MEMBER OF staff` | A role it can switch to. What it inherits from that role is in the other lines. What it does not inherit is one `SET ROLE` away |
| `SIGNED IN AS app, which it can become again` | The connection signed in as one role and switched to another, and can switch back with `RESET ROLE` |
| `IS A SUPERUSER`, `BYPASSES ROW SECURITY`, `MAY CREATE ROLES`, `MAY CREATE DATABASES` | What the role is, beyond what it was granted |

**Not listed:** PostgreSQL's own catalog, which every role can read (so
table and column names are never hidden from a connection); temporary
tables, which every role may create; other databases on the same
server; and settings a role may change for its own connection.

[`test.sh`](test.sh) checks the file against a small shop with eleven
roles, on PostgreSQL 16 and 18. It creates a database and roles with
names unique to each run, and removes only those.

## MySQL and MariaDB

They list it themselves. Run this as the connection:

```sql
SHOW GRANTS;
```

A reader prints two lines. The first grants nothing:

```
GRANT USAGE ON *.* TO `catalog_reader`@`%`
GRANT SELECT ON `shop`.`products` TO `catalog_reader`@`%`
```

A line that grants a role, such as ``GRANT `team`@`%` TO …``, is one
`SET ROLE` away from whatever that role may do, and that is not in the
list.

- **MySQL:** ``SHOW GRANTS FOR CURRENT_USER() USING `team` ``
- **MariaDB:** `SET ROLE team; SHOW GRANTS;`

Tried on MySQL 8.4 and MariaDB 10.6.

## SQLite

SQLite has no roles: whoever opens a file reads all of it. The reader
is a separate file that holds only what is published, rewritten when
that changes, and opened read-only (`file:catalog.db?mode=ro`). To list
what a connection holds, across every file it has open:

```sql
SELECT schema || '.' || name FROM pragma_table_list
WHERE name NOT LIKE 'sqlite\_%' ESCAPE '\' ORDER BY 1;
```

## What this does not do

- **It does not fix the bug.** The reader limits what the bug can
  reach. A query a visitor can break with a quote still answers with an
  error, which says the bug is there. The check finds that from
  outside:
  [input that breaks something](../docs/public-routes.md#input-that-breaks-something).
- **It does nothing for a route that must read private data.** An
  order page reads orders. For that see
  [a record that belongs to somebody](../docs/public-routes.md#a-record-that-belongs-to-somebody).
