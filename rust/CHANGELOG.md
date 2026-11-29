# Changes

**0.1.4.** The README is rewritten: why the package exists, what our
lab measured, and a shorter way from install to a working wall. It now
says that a wall behind the router's lookup panics at the first
request, and that a decision that waits takes none of the site's
capacity on axum only. No code changed.

**0.1.3.** A decision may answer a `Result`, and a wall with a test
may be given an answer for a decision that could not be had
(`.undecided`): where `allow` gives an error, it is given in place of
the answer that nothing is there, so that the owner of a record is not
told that it is gone while the store is down. It is kept by no cache.
A decision that answers `bool` does as it did. The README says how a
rule for a record asks its store, and where to read what else a route
for everybody gives away.

**0.1.2.** The documents say more, and nothing in the wall is changed.
The README says how a wall stands before single records, such as an
order by its number, with your application's own rule for who may read
one. And it says that the test given to `Wall::matching` sees a path in
small letters: one that names a capital letter fits nothing, and its
wall keeps nothing.

**0.1.1.** A wall takes a little less of a request: a path that is
written as it reads is read where it is, with no copy made of it.
Nothing that a wall keeps or answers has changed.
