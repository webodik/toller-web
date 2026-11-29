# Changes

**0.2.5.** The README is rewritten: why the package exists, what our
lab measured, and a shorter way from install to a working wall. It now
lists the option `patience` and says which walls limit how long
`allow` may take: on Django under ASGI, every `allow` is limited. No
code changed.

**0.2.4.** A wall with a pattern may be given an answer for a decision
that could not be had (`undecided`): where `allow` fails or is late,
it is given in place of the answer that nothing is there, so that the
owner of a record is not told that it is gone while the store is down.
It is kept by no cache. Left out, a wall does as it did. The README
says how a rule for a record asks its store, and where to read what
else a route for everybody gives away.

**0.2.3.** A wall's pattern is tried in either case. A path is read in
small letters, so a pattern with a capital letter in it fitted nothing,
and its wall kept nothing: if a pattern of yours has one, update. A
wall that names its part with `under` was never so. The README says
how a wall stands before single records, such as an order by its
number, with your application's own rule for who may read one.

**0.2.2.** A wall takes less of a request: 1.3 µs where it took 2.5 µs
for a path outside its part, and 0.2 ms where it took 0.5 ms for an
address of 8 KB of escapes, in no more memory than before. Nothing
that a wall keeps or answers has changed.

**0.2.1.** A wall whose start or pattern names nothing is refused when
it is made: `under=""` kept the whole site. What goes wrong in `allow`
or `missing` is written to the logger `site_paths`.

**0.2.0.** `missing` is an application, and no longer a path. In 0.1.0
a path given as `missing` had the site itself asked for that path. A
wall that stood behind a router's lookup, as the middleware of a single
Starlette route does, then had the route answer whoever was kept out.
Where this README puts a wall that did not happen, but a wall now
passes nothing that is kept out on to the site, wherever it stands. A
path given as `missing` is refused when the wall is made: give the
response your site answers a missing path with in its place. An
application given as `missing` that fails or sends nothing is answered
for with the plain `404`.
