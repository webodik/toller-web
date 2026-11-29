#!/usr/bin/env bash
# Holds postgres.sql to a PostgreSQL. It makes a small shop's tables and
# roles in a database of its own, asks as each role what the file
# prints, and compares that with what the role was given.
#
# Usage: reader/test.sh
#
# PSQL says how psql is run as a superuser, and is `psql` when it is not
# set, with whatever the environment says of the server:
#
#   PSQL="docker exec -i some-postgres psql -U postgres" reader/test.sh
#
# It removes what it made and nothing else. Its database and its roles
# have names made for this run, and where one of those names is taken
# already it stops before it has made or removed anything.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
read -r -a psql <<< "${PSQL:-psql}"
run() { "${psql[@]}" --no-psqlrc --quiet --tuples-only --no-align --set ON_ERROR_STOP=1 "$@"; }

mark="t$$x$RANDOM"
database="reader_$mark"
names=(owner team reader app columns member apart past heir large timed)
roles=()
for name in "${names[@]}"; do roles+=("shop_${name}_$mark"); done
role() { echo "shop_$1_$mark"; }
# A word for the one role that signs in with one, made for this run.
word="w$RANDOM$RANDOM"

taken="$(run --dbname postgres --command "SELECT string_agg(rolname, ', ') FROM pg_roles WHERE rolname = ANY (string_to_array('$(IFS=,; echo "${roles[*]}")', ','))" \
    --command "SELECT datname FROM pg_database WHERE datname = '$database'" | tr -d '\n')"
if [ -n "$taken" ]; then
    echo "there already: $taken. Nothing was made or removed" >&2
    exit 2
fi
made=()
gone() {
    run --dbname postgres --command "SET client_min_messages = warning" --command "DROP DATABASE IF EXISTS $database WITH (FORCE)"
    # (Written so for a bash that takes a list of nothing for a name
    # that was never set.)
    for one in ${made[@]+"${made[@]}"}; do run --dbname postgres --command "DROP ROLE IF EXISTS $one"; done
}
trap gone EXIT
run --dbname postgres --command "CREATE DATABASE $database"
# Each role is noted as it is made, so that what is removed at the end
# is what this run made.
for name in owner team; do run --dbname "$database" --command "CREATE ROLE $(role "$name")"; made+=("$(role "$name")"); done
for name in reader app columns large; do run --dbname "$database" --command "CREATE ROLE $(role "$name") LOGIN"; made+=("$(role "$name")"); done
run --dbname "$database" --command "CREATE ROLE $(role member) LOGIN IN ROLE $(role team)"; made+=("$(role member)")
run --dbname "$database" --command "CREATE ROLE $(role apart) LOGIN NOINHERIT IN ROLE $(role team)"; made+=("$(role apart)")
run --dbname "$database" --command "CREATE ROLE $(role past) LOGIN BYPASSRLS CREATEROLE IN ROLE pg_read_server_files"; made+=("$(role past)")
run --dbname "$database" --command "CREATE ROLE $(role heir) LOGIN IN ROLE $(role owner)"; made+=("$(role heir)")
run --dbname "$database" --command "CREATE ROLE $(role timed) LOGIN PASSWORD '$word'"; made+=("$(role timed)")

named=()
for name in "${names[@]}"; do named+=(--set "$name=$(role "$name")"); done
run --dbname "$database" "${named[@]}" <<'SQL'
-- As PostgreSQL has it from version 15 on: every role may enter the
-- schema `public`, and none may make things in it.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO PUBLIC;
CREATE SCHEMA kept AUTHORIZATION :"owner";

CREATE TABLE public.products (id serial PRIMARY KEY, name text, price integer);
CREATE TABLE public.users (id serial PRIMARY KEY, email text, name text, password text);
CREATE TABLE public.orders (id serial PRIMARY KEY, user_id integer, reference text);
CREATE TABLE kept.ledger (entry text);
CREATE VIEW public.for_sale AS SELECT name, price FROM public.products;
-- An order is its customer's: the store itself gives no other.
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY of_its_customer ON public.orders USING (user_id = current_setting('shop.customer', true)::integer);
-- A function that runs as its owner, and one that runs as its caller.
CREATE FUNCTION public.refund(integer) RETURNS void LANGUAGE sql SECURITY DEFINER AS 'DELETE FROM public.orders WHERE id = $1';
CREATE FUNCTION public.price_of(integer) RETURNS integer LANGUAGE sql AS 'SELECT price FROM public.products WHERE id = $1';
ALTER TABLE public.products OWNER TO :"owner";
ALTER TABLE public.users OWNER TO :"owner";
ALTER TABLE public.orders OWNER TO :"owner";
ALTER TABLE kept.ledger OWNER TO :"owner";
ALTER VIEW public.for_sale OWNER TO :"owner";
ALTER FUNCTION public.refund(integer) OWNER TO :"owner";
ALTER FUNCTION public.price_of(integer) OWNER TO :"owner";

-- The reader of what is for sale, and nothing else.
GRANT SELECT ON public.products TO :"reader";
-- The application, which reads and writes every table.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO :"app";
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO :"app";
REVOKE EXECUTE ON FUNCTION public.refund(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.refund(integer) TO :"app";
-- Columns, one by one.
GRANT SELECT (email, name), UPDATE (name) ON public.users TO :"columns";
-- What a role has by being a member of another.
GRANT SELECT ON public.users TO :"team";
GRANT USAGE ON SCHEMA kept TO :"team";
GRANT SELECT ON kept.ledger TO :"team";
-- One of PostgreSQL's own functions that not every role may run.
GRANT EXECUTE ON FUNCTION pg_catalog.pg_read_file(text) TO :"past";
-- A reader that was also given something large to read, which is no
-- table: a large object.
GRANT SELECT ON public.products TO :"large";
SELECT lo_create(0) AS held \gset
GRANT SELECT ON LARGE OBJECT :held TO :"large";
-- A reader whose statements are given a second, and no longer.
GRANT SELECT ON public.products TO :"timed";
ALTER ROLE :"timed" SET statement_timeout = '1s';
SQL

failed=0
# What the file prints is held against what follows on standard input.
held() {
    local name="$1" found="$2" expected
    expected="$(cat)"
    if [ "$found" = "$expected" ]; then
        echo "ok    $name"
    else
        echo "FAIL  $name"
        diff <(echo "$expected") <(echo "$found") | sed 's/^/      /' || true
        failed=1
    fi
}
# For a connection that became a role in the way that is named. A role
# that is taken so is given none of what was set for the role, a limit
# of time among it: only signing in gives that.
prints() {
    local name="$1" how="$2"
    held "$name" "$(run --dbname "$database" --command "$how $(role "$name")" --file - < "$here/postgres.sql")"
}

prints reader "SET SESSION AUTHORIZATION" <<LINES
NO LIMIT ON HOW LONG A STATEMENT MAY RUN
SELECT ON public.products
LINES
prints app "SET SESSION AUTHORIZATION" <<LINES
EXECUTE ON FUNCTION public.refund(integer), which runs as $(role owner)
NO LIMIT ON HOW LONG A STATEMENT MAY RUN
SELECT, INSERT, UPDATE, DELETE ON public.for_sale
SELECT, INSERT, UPDATE, DELETE ON public.orders, only the rows its policies give
SELECT, INSERT, UPDATE, DELETE ON public.products
SELECT, INSERT, UPDATE, DELETE ON public.users
USAGE ON SEQUENCE public.orders_id_seq
USAGE ON SEQUENCE public.products_id_seq
USAGE ON SEQUENCE public.users_id_seq
LINES
prints columns "SET SESSION AUTHORIZATION" <<LINES
NO LIMIT ON HOW LONG A STATEMENT MAY RUN
SELECT (email, name), UPDATE (name) ON public.users
LINES
# What it has from the role it is a member of is its own.
prints member "SET SESSION AUTHORIZATION" <<LINES
MEMBER OF $(role team)
NO LIMIT ON HOW LONG A STATEMENT MAY RUN
SELECT ON kept.ledger
SELECT ON public.users
LINES
# A member that does not inherit has nothing until it takes the role,
# which it may.
prints apart "SET SESSION AUTHORIZATION" <<LINES
MEMBER OF $(role team)
NO LIMIT ON HOW LONG A STATEMENT MAY RUN
LINES
prints past "SET SESSION AUTHORIZATION" <<LINES
BYPASSES ROW SECURITY
EXECUTE ON FUNCTION pg_catalog.pg_read_file(text)
MAY CREATE ROLES
MEMBER OF pg_read_server_files
NO LIMIT ON HOW LONG A STATEMENT MAY RUN
LINES
# Whoever owns a thing was granted nothing, and may do everything with
# it: row security does not hold its owner. From version 17 on there is
# one privilege more, to look after a table.
version="$(run --dbname "$database" --command "SELECT current_setting('server_version_num')::integer / 10000")"
all="SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER$([ "$version" -ge 17 ] && echo ", MAINTAIN" || true)"
owned="CREATE IN SCHEMA kept
NO LIMIT ON HOW LONG A STATEMENT MAY RUN
$all ON kept.ledger
$all ON public.for_sale
$all ON public.orders
$all ON public.products
$all ON public.users
SELECT, UPDATE, USAGE ON SEQUENCE public.orders_id_seq
SELECT, UPDATE, USAGE ON SEQUENCE public.products_id_seq
SELECT, UPDATE, USAGE ON SEQUENCE public.users_id_seq"
prints owner "SET SESSION AUTHORIZATION" <<LINES
$owned
LINES
# And none of a member of the role that owns it, for whom PostgreSQL
# says that row security is not at work either.
prints heir "SET SESSION AUTHORIZATION" <<LINES
CREATE IN SCHEMA kept
EXECUTE ON FUNCTION public.refund(integer), which runs as $(role owner)
MEMBER OF $(role owner)
${owned#CREATE IN SCHEMA kept
}
LINES
# Something large that a role may read is no table, and is its own
# line.
prints large "SET SESSION AUTHORIZATION" <<LINES
NO LIMIT ON HOW LONG A STATEMENT MAY RUN
SELECT ON AT LEAST ONE LARGE OBJECT
SELECT ON public.products
LINES
# A connection that signed in as another role and then took the
# reader's can take the first again.
superuser="$(run --dbname "$database" --command "SELECT session_user")"
prints reader "SET ROLE" <<LINES
NO LIMIT ON HOW LONG A STATEMENT MAY RUN
SELECT ON public.products
SIGNED IN AS $superuser, which it can become again
LINES
# A role whose statements were given a limit of time, signed in as
# itself: the limit is its own, and no line says that it has none.
held "timed, signed in" "$(PGUSER="$(role timed)" PGPASSWORD="$word" "${psql[@]}" --username "$(role timed)" --dbname "$database" --no-psqlrc --quiet --tuples-only --no-align --set ON_ERROR_STOP=1 --file - < "$here/postgres.sql")" <<LINES
SELECT ON public.products
LINES
# A function that runs as its owner may be run by every role unless
# that is taken back: as PostgreSQL makes one, the reader may run it.
# So may every role run the functions an extension brings, one that
# reaches another server among them, and use a server it was given.
run --dbname "$database" "${named[@]}" <<'SQL'
CREATE FUNCTION public.restock(integer) RETURNS void LANGUAGE sql SECURITY DEFINER AS 'UPDATE public.products SET price = price WHERE id = $1';
CREATE EXTENSION dblink;
CREATE EXTENSION postgres_fdw;
CREATE SERVER elsewhere FOREIGN DATA WRAPPER postgres_fdw;
GRANT USAGE ON FOREIGN SERVER elsewhere TO :"reader";
SQL
if [ "$version" -ge 17 ]; then run --dbname "$database" --command "GRANT MAINTAIN ON public.products TO $(role reader)"; fi
prints reader "SET SESSION AUTHORIZATION" <<LINES
EXECUTE ON FUNCTION public.restock(integer), which runs as $superuser
EXECUTE ON THE FUNCTIONS OF EXTENSION dblink
EXECUTE ON THE FUNCTIONS OF EXTENSION postgres_fdw
NO LIMIT ON HOW LONG A STATEMENT MAY RUN
SELECT$([ "$version" -ge 17 ] && echo ", MAINTAIN" || true) ON public.products
USAGE ON FOREIGN SERVER elsewhere
LINES
# And the superuser is said to be one.
if run --dbname "$database" --file - < "$here/postgres.sql" | grep --quiet --line-regexp "IS A SUPERUSER: reads and changes everything"; then
    echo "ok    $superuser"
else
    echo "FAIL  $superuser is not said to be a superuser"
    failed=1
fi
exit "$failed"
