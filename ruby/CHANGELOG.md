# Changes

**0.1.4.** The README is rewritten: why the package exists, what our
lab measured, and a shorter way from install to a working wall. It now
says that the pattern's one-second limit is for each match attempt,
and that `match` also takes a pattern's source as a string. No code
changed.

**0.1.3.** A wall with a pattern may be given an answer for a decision
that could not be had (`undecided`): where `allow` fails, it is given
in place of the answer that nothing is there, so that the owner of a
record is not told that it is gone while the store is down. It is kept
by no cache. Left out, a wall does as it did. The README says how a
rule for a record asks its store, and where to read what else a route
for everybody gives away.

**0.1.2.** A wall's pattern is tried in either case. A path is read in
small letters, so a pattern with a capital letter in it fitted nothing,
and its wall kept nothing: if a pattern of yours has one, update. A
wall that names its part with `under` was never so. The README says
how a wall stands before single records, such as an order by its
number, with your application's own rule for who may read one.

**0.1.1.** The wall takes less of a request: 2.6 µs where it took
4.0 µs for a path outside its part, and 0.2 ms where it took 1.8 ms for
an address of 8 KB of escapes, which Ruby's own `cgi/escape` now reads.
Nothing that the wall keeps or answers has changed.
