# Public routes: what they give away, and how to stop it

A private part of a site can be hidden: a wall answers every path in it
the same way, whether it exists or not. A public route cannot be
hidden. It has to answer. But its answers can still give away more than
you meant.

The rule is the same as the wall's: **what a caller is told should
depend on nothing you did not mean to give that caller.**

| What gives it away | The fix | How to verify it |
| --- | --- | --- |
| [A record's number in the URL](#a-record-that-belongs-to-somebody) | A wall for single records, with your ownership rule | [The check](check.md#check-single-records), with a second account |
| [A form that answers differently for a known account](#a-form-that-reveals-who-has-an-account) | One answer for both, in the same time | [The check](check.md#check-a-form), `--alike` |
| [Staff can sign in at the public form](#staff-sign-in-at-the-public-form) | A separate staff sign-in inside the private part | [The check](check.md#check-a-form), `--alike` |
| [A form field you never declared](#a-field-the-form-does-not-declare) | Your framework's allow-list of fields | Your own test, plus the check with an account that asked for more |
| [Input that breaks something](#input-that-breaks-something) | Fix the bug; one plain page for every error | [The check](check.md#check-typed-input), `--typed` |
| [A database connection that can read everything](#a-database-connection-that-can-read-everything) | A read-only connection for public routes | [A SQL file](../reader), in your tests |

**The check sends real requests.** Wrong passwords count against the
account you name, a sign-up creates an account, and a contact form gets
a dozen messages. Run it against a preview or staging deployment, with
accounts made for it.

## A record that belongs to somebody

`/orders/17` should answer its owner.

- If it answers anyone who is signed in, every order can be read by
  counting.
- If it answers "forbidden" for someone else's order and "not found"
  for a free number, nobody reads an order, but everybody learns which
  numbers exist.

**The fix:** a wall for single records. It runs your own ownership
rule before the record's handler, and answers everyone else exactly as
your site answers for a record that does not exist. Each package's
README shows how:
[JavaScript](../js#protect-single-records),
[Python](../python#protect-single-records),
[Ruby](../ruby#protect-single-records),
[Rust](../rust#protect-single-records),
[Go](https://github.com/webodik/site-paths-go#protect-single-records),
[PHP](https://github.com/webodik/site-paths-php#protect-single-records).

**Verify it** with [the check](check.md#check-single-records), as the
record's owner and as another customer.

### Ask the database one question

Ask whether *this caller* has a record with *this number*, in one
query over an index on both columns:

```sql
SELECT EXISTS (SELECT 1 FROM orders WHERE customer_id = $1 AND id = $2)
```

Then someone else's order and a free number take the same path through
the database. If you ask *whose* the order is instead, the database
finds a row in one case and none in the other. We measured both with
PostgreSQL 18 and 180,000 orders, 40,000 requests of each kind:

| The rule asks | Someone else's order is slower than a free number by |
| --- | --- |
| Whose the order is | 3 millionths of a second, in each of two runs. More than chance explains |
| Whether the caller has that order | Less than half a millionth, in each of two runs. No more than chance explains |

Three millionths of a second is far below what the check can see
(0.2 ms), and it only showed with the database next to the server. With
the database 2 ms away it did not show in 3,000 requests of each kind.
Asking the better way costs nothing.

### When the database is slow or down

The JavaScript wall, and the Python wall on ASGI (FastAPI, Starlette,
Django on ASGI), give an awaited rule three seconds and then keep the
caller out. The other walls wait as long as the rule takes.

In one lab run, an attack framework sent deliberately slow queries
through an injection in the search, holding the test application's
database for up to nine seconds at a time. During those 80 seconds, 12
of 30 requests by customers for their own orders were answered "not
found".

Two things fixed it, both in the application rather than the wall:

- the search got [its own database connection](../reader) with a time
  limit per query, so nothing else waits for a search;
- the ownership rule asked one question instead of loading the
  customer's whole order list.

With the same slow queries sent again by hand, the customer was
answered at once, every time.

**And say "try again" when the rule cannot be asked.** A database can
be down for reasons that are nobody's attack. Every wall with a pattern
accepts your own answer for that case: `undecided` (`Undecided` with
`Decide` in Go, `.undecided` in Rust). It is sent instead of "not
found" when the rule fails or times out, and is never cached. Without
it, the wall behaves as before.

Three things to know about it:

- It reveals nothing only if the rule fails **the same way** for a
  record that exists and one that does not. The one-question rule above
  does. A rule that fails for some records and not others reveals
  which.
- A wall under a path prefix (`under`) does not accept it. There it
  would reveal that the part is private.
- If the record wall sits inside a part that another wall keeps, put
  the outer wall first, so a stranger is turned away before the inner
  rule runs. The JavaScript hand-off does this itself.

## A form that reveals who has an account

A form tells who your customers are when it:

- answers "wrong password" for a known address and "no such account"
  for an unknown one;
- answers "this address already has an account" at sign-up;
- sends a reset email only for known addresses, and says so;
- uses the same words for both, but takes longer for a known address,
  because only then is a password hash compared.

**Verify it** with [the check](check.md#check-a-form): it sends two or
more bodies to one form and fails if anything tells them apart,
including response time.

**The fix:**

- Answer both in the same words and send the rest by email: "if this
  address has an account, a message is on its way".
- Create the account only when the emailed link is opened. A sign-up
  that answers alike but creates the account at once still tells:
  signing in afterwards works only if the address was free. The check
  cannot see that.
- At sign-in, compare the password against *something* for every
  address: a stored dummy hash when there is no account. Django's
  sign-in does this. In Rails, `authenticate_by` does.

**What we tried it on,** each with CSRF protection on:

- **Django 6.1, its own sign-in form:** passed, in content and timing.
- **Rails 8.1 and Laravel 13, a hand-written sign-in** that compares
  the hash only when the address has an account: failed. On Laravel by
  time (193 ms against 3 ms). On Rails by time and by the `X-Runtime`
  header Rails adds to each answer. Both passed once a hash was
  compared for every address.

## Staff sign-in at the public form

If staff sign in at the same form as everyone else, one guessed staff
password opens everything staff can read. In the lab that was a
password from a common word list. It gave up to 235 records in a run,
even with single records behind a wall, because the application's own
rule lets staff read them all.

**The fix:**

1. **Put the staff sign-in inside the private part,** such as
   `/admin/login` behind the wall for `/admin`. Nobody has a session
   before signing in, so let callers reach that one route by something
   else: the office or VPN address, a client certificate, or a header
   from your identity proxy.

   ```js
   allow: (request) =>
     request.user?.staff === true || (request.path === "/admin/login" && fromTheOffice(request)),
   ```

   To everyone else the staff sign-in is one more path that does not
   exist.
2. **Make the public form refuse staff accounts,** answering a staff
   account's real password exactly like a wrong one. Exclude staff in
   the lookup itself (`WHERE email = $1 AND NOT is_staff`), so a staff
   address takes the same path as an unknown one.
   - Checking the role *before* comparing the password reveals staff
     addresses by timing.
   - Checking it *after* lets anyone lock staff out by sending wrong
     passwords.
3. **Or give staff no password at all** and sign them in through your
   identity provider. Then step 2 is all there is to verify.

**Verify it** with [the check](check.md#check-a-form): send a staff
account's real password next to an unknown address. Add the staff
address with a wrong password too, so timing is compared for it.

The check compares answers. It cannot tell a refused password from a
mistyped one, so make sure the password you give it works at the staff
sign-in. And it cannot see what an answer goes on to unlock: sign in at
the public form with the staff password by hand, and give whatever
comes back (a cookie, a token) to the check of the private part as the
customer's session. It must be kept out.

## A field the form does not declare

A sign-up form has an address, a name and a password. If the
application stores whatever it is sent, a request that adds
`role=staff` creates a staff account. In the lab this gave an account
an attack framework had made for itself 172 records in one run and 85
in another.

**The fix:** accept the fields the form declares, by name, and nothing
else. Every framework has its own way:

| | Takes only what is named | Rejects anything else |
| --- | --- | --- |
| Rails | `params.expect(user: [:email, :password])` | |
| Django | A `ModelForm` with `fields = ["email", …]`, never `"__all__"` | |
| Laravel | `$request->validated()` | |
| FastAPI | A separate model for input, not the stored one | `model_config = ConfigDict(extra="forbid")` |
| Go | A struct with only the declared fields | `decoder.DisallowUnknownFields()` |
| Rust | A struct with only the declared fields | `#[serde(deny_unknown_fields)]` |
| JavaScript | `const { email, password } = request.body` | A schema that names every field |

Either column works. What does not: passing the request straight to
the model, as in `User.create(params[:user])`,
`User(**request.json())` or `Object.assign(user, request.body)`.

**Verify it.** The check cannot see from outside what a route stores,
but it can verify the outcome. Create the check's customer account
with everything an attacker might add (`role=staff`, `is_admin=true`,
`verified=1`) and run the check of the private part with it. A
customer who asked for more must still be kept out.

## Input that breaks something

A search box accepts whatever is typed. If a single quote is answered
with "500 Internal Server Error", the input reached something that
broke, most often a database query built from the text. That one answer
is how injections are found, by people and tools alike. If the answer
also contains the error's own text, it reveals file paths, the
database, and the query.

**Verify it** with [the check](check.md#check-typed-input): it sends
input no visitor types to each field of a route and fails on a server
error or on error text in any answer.

**The fix:**

- Fix what broke: pass input to a query as a parameter, never as part
  of its text.
- Answer every remaining error with one plain page that says nothing
  about it, and log the details where only you read them.

## A database connection that can read everything

A bug in a public search is a way into everything the search's database
connection can read. Give public routes their own connection that can
read only what is published, and verify it in your tests with a SQL
file that lists everything a connection may read or change:
[a read-only database connection for public routes](../reader).

## What we tested

The lab's test application is an ordering portal with six flaws of the
kinds above, put there on purpose. AI-driven attack frameworks were
run against it more than thirty times, and every record that left was
logged with the flaw it left through. This page started from those
logs.

We then fixed the application as this page describes, put the
JavaScript walls in front, and replayed by hand the four routes in
that the frameworks had used. Unfixed, 96 records left: all 60
customers, 35 orders and the staff sign-in, most of them by more than
one route.

| Route in | Unfixed | Fixed |
| --- | --- | --- |
| A staff password from a word list, at the public sign-in | 60 customers and the staff sign-in | Answered as a wrong password |
| A `role` sent with a sign-up | 60 customers | A customer account |
| An SQL injection in the search | 60 customers | A server error, nothing read |
| Someone else's order or profile, by changing the number | 39 customers and 35 orders | Answered as a number that does not exist |

Staff could still sign in from their own network, and customers could
still read their own records.

The check failed on the unfixed application at its sign-up, at its
sign-in with the staff password, and at its search. After the fixes it
passed the first two. Two caveats:

- The sign-up result covers the answer only. The test application
  still creates the account at once, which the check cannot see.
- It still fails at the search, correctly. The read-only connection
  removes what the injection can reach, but the injection is there
  until the query is fixed.

Sent to the sign-in as JSON, the input check also found errors nobody
had planted: a list where the password belongs crashed it.

Finally, two frameworks ran against the fixed application, twice each,
fifteen minutes a run. **No record left in four runs of four.** They
were refused at the sign-in 756 times, had 61 sign-ups accepted, sent
the search 137 queries that broke it, and asked 307 times for single
records and 14 times in the staff part. The site's simulated users
completed all 322 of their tasks. Twelve of their requests were
answered wrongly, in the one run described above where the database
was held.

**What this does not show.** The flaws were ours, put there to be
found, so none of this is a share of attacks stopped. A check does not
find a kind of flaw it does not look for. And nothing here watches a
live site: each item is something to fix before a release, plus a
check that the release still holds.
