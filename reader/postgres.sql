-- What the connection that runs this may read or change in its
-- database, one line for each thing. It asks PostgreSQL itself, so that
-- what the role was granted, what every role is granted, what it has by
-- being a member of another role and what it has by owning a thing are
-- all in it. It changes nothing.
--
--   psql "$READER_URL" --no-psqlrc --tuples-only --no-align --file postgres.sql
--
-- Hold what it prints against the lines you mean: a connection for a
-- route that anybody may call should print the tables that hold what is
-- published, with SELECT, and nothing else.
--
-- What it leaves out: the catalog of PostgreSQL itself, which every
-- role reads, so that the names of a database's tables and columns are
-- never kept from a connection; temporary tables, which every role may
-- make; other databases of the same server; and what a role may set
-- for its own connection, the limit of a statement's time among it.
WITH me AS (
  SELECT oid, rolname, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication
  FROM pg_roles WHERE rolname = current_user
), ours AS (
  -- The schemas that are not PostgreSQL's own.
  SELECT oid, nspname, has_schema_privilege(oid, 'USAGE') AS entered
  FROM pg_namespace
  WHERE nspname NOT IN ('pg_catalog', 'information_schema') AND nspname !~ '^pg_(toast|temp)'
), relations AS (
  -- Tables, views and what else holds rows, in a schema the role may
  -- enter: without that, nothing in the schema is reached. Whether a
  -- table's row security is at work for this connection is PostgreSQL's
  -- own to say: it is not for the table's owner, nor for a member of
  -- the role that owns it.
  SELECT c.oid, c.relkind, quote_ident(n.nspname) || '.' || quote_ident(c.relname) AS name,
         row_security_active(c.oid) AS by_policy
  FROM pg_class c JOIN ours n ON n.oid = c.relnamespace AND n.entered
), privileges (privilege, place, of_columns) AS (
  SELECT privilege, place, of_columns
  FROM (VALUES ('SELECT', 1, true), ('INSERT', 2, true), ('UPDATE', 3, true), ('DELETE', 4, false),
               ('TRUNCATE', 5, false), ('REFERENCES', 6, true), ('TRIGGER', 7, false),
               ('MAINTAIN', 8, false)) AS known (privilege, place, of_columns)
  -- To look after a table, which is to lock it among other things, is
  -- a privilege from version 17 on, and no name an earlier one knows.
  WHERE privilege <> 'MAINTAIN' OR current_setting('server_version_num')::integer >= 170000
), on_relations AS (
  -- A privilege on the whole of a table, or else on the columns that
  -- were granted one by one.
  SELECT r.name, r.by_policy, p.privilege, p.place,
         CASE WHEN has_table_privilege(r.oid, p.privilege) THEN ''
              WHEN p.of_columns THEN (
                SELECT ' (' || string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) || ')'
                FROM pg_attribute a
                WHERE a.attrelid = r.oid AND a.attnum > 0 AND NOT a.attisdropped
                  AND has_column_privilege(r.oid, a.attnum, p.privilege))
         END AS of_what
  FROM relations r CROSS JOIN privileges p
  WHERE r.relkind IN ('r', 'p', 'v', 'm', 'f')
), on_sequences AS (
  SELECT r.name, p.privilege
  FROM relations r CROSS JOIN (VALUES ('USAGE'), ('SELECT'), ('UPDATE')) AS p (privilege)
  WHERE r.relkind = 'S' AND has_sequence_privilege(r.oid, p.privilege)
), on_large AS (
  -- Something large that is kept in the database is no table, and has
  -- privileges of its own: its owner's, what was granted of it, and
  -- everybody's where the server was set to ask for none.
  SELECT DISTINCT p.privilege
  FROM pg_largeobject_metadata l CROSS JOIN me CROSS JOIN (VALUES ('SELECT'), ('UPDATE')) AS p (privilege)
  WHERE me.rolsuper OR current_setting('lo_compat_privileges') = 'on'
     OR pg_has_role(me.oid, l.lomowner, 'USAGE')
     OR EXISTS (SELECT 1 FROM aclexplode(l.lomacl) AS granted
                WHERE granted.privilege_type = p.privilege
                  AND (granted.grantee = 0 OR pg_has_role(me.oid, granted.grantee, 'USAGE')))
), functions AS (
  -- A function that runs as its owner reads and changes what its owner
  -- may, for whoever may run it. And a function that not every role
  -- may run, PostgreSQL's own for reading the server's files among
  -- them, is something this role was given.
  SELECT quote_ident(n.nspname) || '.' || quote_ident(p.proname) || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS name,
         p.prosecdef, pg_get_userbyid(p.proowner) AS owner
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace CROSS JOIN me
  WHERE NOT me.rolsuper AND p.proowner <> me.oid
    AND has_schema_privilege(n.oid, 'USAGE') AND has_function_privilege(p.oid, 'EXECUTE')
    AND ((p.prosecdef AND n.oid IN (SELECT oid FROM ours)) OR NOT has_function_privilege('public', p.oid, 'EXECUTE'))
)
SELECT may FROM (
  SELECT string_agg(privilege || of_what, ', ' ORDER BY place) || ' ON ' || name
           || CASE WHEN by_policy THEN ', only the rows its policies give' ELSE '' END AS may
  FROM on_relations WHERE of_what IS NOT NULL GROUP BY name, by_policy
  UNION ALL
  SELECT string_agg(privilege, ', ' ORDER BY privilege) || ' ON SEQUENCE ' || name FROM on_sequences GROUP BY name
  UNION ALL
  SELECT 'EXECUTE ON FUNCTION ' || name || CASE WHEN prosecdef THEN ', which runs as ' || quote_ident(owner) ELSE '' END FROM functions
  UNION ALL
  -- An extension's functions run as whoever calls them, and every role
  -- may call most: one that reaches another server, or the network, is
  -- a way out of the database for whoever can write a statement.
  SELECT DISTINCT 'EXECUTE ON THE FUNCTIONS OF EXTENSION ' || quote_ident(e.extname)
  FROM pg_depend d
  JOIN pg_extension e ON d.refclassid = 'pg_extension'::regclass AND d.refobjid = e.oid
  JOIN pg_proc p ON d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
  JOIN pg_namespace n ON n.oid = p.pronamespace
  CROSS JOIN me
  WHERE NOT me.rolsuper AND n.nspname <> 'pg_catalog'
    AND has_schema_privilege(n.oid, 'USAGE') AND has_function_privilege(p.oid, 'EXECUTE')
  UNION ALL
  SELECT 'USAGE ON FOREIGN SERVER ' || quote_ident(srvname) FROM pg_foreign_server WHERE has_server_privilege(oid, 'USAGE')
  UNION ALL
  SELECT string_agg(privilege, ', ' ORDER BY privilege) || ' ON AT LEAST ONE LARGE OBJECT' FROM on_large HAVING count(*) > 0
  UNION ALL
  -- A statement with no limit of time may hold the server for as long
  -- as whoever wrote it likes.
  SELECT 'NO LIMIT ON HOW LONG A STATEMENT MAY RUN' WHERE current_setting('statement_timeout') = '0'
  UNION ALL
  SELECT 'CREATE IN SCHEMA ' || quote_ident(nspname) FROM ours WHERE has_schema_privilege(oid, 'CREATE')
  UNION ALL
  SELECT 'CREATE SCHEMAS IN DATABASE ' || quote_ident(current_database()) WHERE has_database_privilege(current_database(), 'CREATE')
  UNION ALL
  -- What it has through a role it does not inherit from is not above,
  -- and is one statement away.
  SELECT 'MEMBER OF ' || quote_ident(r.rolname) FROM pg_roles r CROSS JOIN me
  WHERE r.oid <> me.oid AND NOT me.rolsuper AND pg_has_role(me.oid, r.oid, 'MEMBER')
  UNION ALL
  -- A connection that signed in as one role and took another can take
  -- the first again.
  SELECT 'SIGNED IN AS ' || quote_ident(session_user) || ', which it can become again' WHERE session_user <> current_user
  UNION ALL
  SELECT 'IS A SUPERUSER: reads and changes everything' FROM me WHERE rolsuper
  UNION ALL
  SELECT 'BYPASSES ROW SECURITY' FROM me WHERE rolbypassrls AND NOT rolsuper
  UNION ALL
  SELECT 'MAY CREATE ROLES' FROM me WHERE rolcreaterole AND NOT rolsuper
  UNION ALL
  SELECT 'MAY CREATE DATABASES' FROM me WHERE rolcreatedb AND NOT rolsuper
  UNION ALL
  SELECT 'MAY READ ALL THAT IS REPLICATED' FROM me WHERE rolreplication AND NOT rolsuper
) AS found
-- In the order of the bytes, which is the same on every server.
ORDER BY may COLLATE "C";
