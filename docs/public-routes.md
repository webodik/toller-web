# What a route for everybody gives away

A private part of a site can be kept from whoever is not let in: a
wall answers every path of it alike, there or not. A route for
everybody cannot be kept so, since it has to answer. What it answers
can still give more than was meant.

The rule is the wall's own: **what a caller is answered depends on
nothing the site did not mean to give that caller.** Six places where
a site breaks it, what mends each, and what holds a deployment to it:

| What gives it away | What mends it | What holds a deployment to it |
| --- | --- | --- |
| [A record's number in a path](#a-record-that-belongs-to-somebody) | A wall before single records, with your own rule | The check, with a second account |
| [A form that answers an address with an account otherwise](#a-form-that-says-who-has-an-account) | One answer for both, in as much time | The check, `--alike` |
| [The staff's password taken where everybody signs in](#where-the-staff-sign-in) | A sign-in of their own, in the part that is kept | The check, `--alike` |
| [A field the form does not declare](#a-field-the-form-does-not-declare) | Your framework's own list of fields | A test of yours, and the check with an account that asked for more |
| [Text that breaks something](#text-that-breaks-something) | The mistake mended, and one page for every fault | The check, `--typed` |
| [A connection that may read everything](#what-a-route-for-everybody-may-read) | A connection of its own for what is published | A file of SQL, in your tests |

The check is one command, for a site written in anything. It is in the
JavaScript package and runs without installing it:

```sh
npx -p site-paths@0.1.10 site-paths-check --help
```

**It sends for real.** A wrong password that it sends counts against
the account it names, a sign-up makes an account, and a form for
messages is sent a dozen messages. Run it against a preview or a
staging deployment, with accounts made for it.

## A record that belongs to somebody

`/orders/17` answers its owner. Where it answers anybody else who is
signed in, every order is read by counting. Where it answers them
"forbidden" and a number no order has "not found", nobody reads an
order and everybody learns which numbers are taken.

A wall before single records runs your own rule for who may read one,
before the record's handler, and answers whoever the rule turns away
as your site answers for a record it does not have. Each package's
README says how:
[JavaScript](../js#a-record-that-belongs-to-somebody),
[Python](../python#a-record-that-belongs-to-somebody),
[Ruby](../ruby#a-record-that-belongs-to-somebody),
[Rust](../rust#a-record-that-belongs-to-somebody),
[Go](https://github.com/webodik/site-paths-go#a-record-that-belongs-to-somebody),
[PHP](https://github.com/webodik/site-paths-php#a-record-that-belongs-to-somebody).

The check holds a record against a number that no record has, as its
owner and as another customer:

```sh
WALL_STAFF="cookie: session=…" WALL_CUSTOMER="cookie: session=…" \
  npx -p site-paths@0.1.10 site-paths-check --url https://staging.shop.example \
    --under /orders --has /orders/17 --shows A-1042 --has-not /orders/990001 --has-not /orders/990002 \
    --customer-can /account
```

**Ask your store whether the caller has such a record, and not whose
the record is.** One question, over an index of both:

```sql
SELECT EXISTS (SELECT 1 FROM orders WHERE customer_id = $1 AND id = $2)
```

Asked that way, an order that is another's and a number no order has
go the same way through the store. Asked whose the order is, a store
finds a row in one case and none in the other. We measured both with
PostgreSQL 18 and 180,000 orders, forty thousand answers of each kind:

| The rule asks | Another's order answered later than a number no order has, by |
| --- | --- |
| Whose the order is | 3 millionths of a second, in each of two runs: more than chance gives |
| Whether the caller has that order | Less than half a millionth, in each of two runs: no more than chance gives |

Three millionths of a second is far below what the check sees, which
is a fifth of a millisecond, and it showed only with the database
beside the server. With the database two milliseconds away, give or
take one, nothing showed in three thousand answers of each, asked
whose the order is. It costs nothing to ask the other way.

In the lab, behind such a wall, no record left the test application by
a changed number in twenty runs of twenty. With nothing in front, 142
and 102 records left that way in the two runs that were counted.

**What it costs an owner when the store is slow.** The wall for
JavaScript, and the one for Python with FastAPI and Starlette, give a
rule that is awaited three seconds, and keep the caller out when it
has not answered. The other walls wait for the rule however long it
takes. In one run a framework's slow statements, sent through the
search, held the application's store for up to nine seconds at a time
over eighty seconds. In that time twelve of thirty asks by customers
for their own orders were answered as for an order that is not there.

What mended it was in the store, and not in the wall. The search was
given a connection of its own with a limit of time for a statement, so
that nothing of the application waits for a search, and the rule was
made to ask one thing of the store in place of a customer's whole list
of orders. With the same statements sent again by hand, the customer
was answered at their own order every time, and at once; before, two
asks of five were answered as not there.

**And say so where the rule could not be asked.** A store can be down
for reasons that are nobody's attack. Every wall with a pattern takes
an answer of yours for a decision that could not be had, since the
rule failed or, where the wall gives it a time, was late: `undecided`
(`Undecided` with `Decide` in Go, `.undecided` in Rust), a page that
says to try again with `503`, which no cache may keep. It is given in
place of "not there". Left out, a wall does as before.

It tells nothing of which records there are only where the rule fails
alike for a record that is there and one that is not. The rule above
does: it asks the store one thing, by the caller and the number, and
a store that does not answer fails it for both. A rule that fails for
some records and not for others says by that answer which they are.
And a wall under a part takes no such answer: there it would say that
the part is kept. Where a wall with it stands inside a part that
another wall keeps, have the part's wall asked first, so that a
stranger is kept out of the part before this rule is asked. A
hand-off asks every wall before it gives the answer.

## A form that says who has an account

A sign-in that answers "wrong password" for an address it knows and
"no such account" for one it does not has told whoever asks which
addresses are your customers'. So has a sign-up that answers "this
address has an account", a form for a forgotten password that answers
"we sent you a letter" only where there is somebody to send it to, and
a sign-in that answers both in the same words and takes longer over an
address it knows, because only then is a password held against a
stored one.

The check sends two things or more to one form, in no order, twenty
times each, and fails where anything tells them apart: the status, a
header, the body, how often each answer comes, a number the site
states of each answer, or how long an answer takes. A cookie that is
set for one and not for another tells by its name, whatever it holds.
How each thing is answered the first time it is sent counts by itself.

```sh
npx -p site-paths@0.1.10 site-paths-check --url https://staging.shop.example \
  --alike /login --form /login \
  --send 'email=anna@shop.example&password=not-hers' \
  --send 'email=nobody@shop.example&password=not-hers' \
  --shows 'Wrong email or password'
```

| Option | |
| --- | --- |
| `--alike` | The path the form is sent to |
| `--send` | One thing that is sent there: a form's body as a browser sends it, or JSON where it begins as JSON does. Give two or more. Never written out |
| `--send-from` | The same, read from a variable of the environment, so that a password stands in no command |
| `--shows` | Something the form answers whatever was sent, in its page or in the address it sends on to. A deployment that refuses everything answers everything alike as well, and without this would pass |
| `--form` | The page the form is on. Each thing is then sent as a browser sends that form: with the cookies the page set, the fields it hid in the form, and where it was sent from. Django, Rails and Laravel refuse a form that is sent without those |
| `--rounds`, `--timing`, `--ignore` | As for a private part. Of fewer than eight rounds no difference in time can show, and it says that time was not compared |

`{made-up}` in what is sent is nine letters made anew for every
request: an address that has no account yet, each time. A sign-up needs
it, since the address it was sent a moment ago has an account now:

```sh
  --alike /register --form /register \
  --send 'email=anna@shop.example&password=one-of-mine' \
  --send 'email={made-up}@shop.example&password=one-of-mine' \
  --shows 'Look for our letter'
```

What a page says back of what was typed is left out of what is
compared, as a form is that is shown again with the address in it. So
is what a page makes for one answer: the word the form's own page hid
in the form, and the word it gives a browser for its scripts. Whatever
else an answer hides in a form is compared: an application may put
what it knows of an account there.

**What it does not see** is what comes of an answer later. A sign-up
that answers every address alike and makes the account at once has
still told: whoever then signs in with the password they chose is let
in where the address was free, and not where it had an account. The
account has to wait for the letter.

**To mend it,** answer both in the same words and send the rest by
letter: "if this address has an account, a letter is on its way", and
an account that opens only from the letter. At a sign-in, hold the
password against something for every address, a stored hash of nothing
where there is no account. Django's own sign-in does. In Rails,
`authenticate_by` does.

What it was tried on, each with its framework's refusal of forged
forms left on:

- Django 6.1, its own sign-in form: passed, in what it answers and in
  time.
- Rails 8.1 and Laravel 13, a sign-in written by hand that holds the
  password against the stored one only where the address has an
  account: failed by time alone on Laravel (193 ms against 3 ms), and
  on Rails by time and by the time Rails itself states of each answer
  in `X-Runtime`. Both passed once the password was held against
  something for every address.

## Where the staff sign in

Where the staff sign in at the form everybody signs in at, one guessed
password of one member of staff opens everything the staff read. In
the lab that was a password from a word list, and it gave up to 235
records in a run after single records had been walled: the
application's own rule lets the staff read them all.

Give the staff a sign-in of their own inside the part that is kept,
and have the form for everybody refuse a staff account as it refuses a
wrong password.

1. **The staff's sign-in is a route of the kept part,** `/admin/login`
   under the wall before `/admin`. Nobody has a session before signing
   in, so the wall's rule lets a caller to that one route by something
   else: the address of the office or of a tunnel, a certificate, or
   what your identity provider's proxy says.

   ```js
   allow: (request) =>
     request.user?.staff === true || (request.path === "/admin/login" && fromTheOffice(request)),
   ```

   To everybody else the staff's sign-in is one more path that is not
   there.
2. **The form for everybody does not sign the staff in,** whatever is
   typed: a staff account's own password is answered as a wrong one.
   Leave the staff out where the account is looked up
   (`WHERE email = $1 AND NOT is_staff`), so that a staff address goes
   the way of an address with no account, through the same hash of
   nothing. A look at who it is before the password is held says by
   its time which addresses are the staff's. A look after it has the
   form for everybody count wrong passwords against a staff account,
   and whoever sends enough of them locks the staff out.
3. **Or the staff have no password at all** and sign in through your
   identity provider. Then the second step is all there is to check.

The check sends the staff's own password to the form for everybody,
beside an address that has no account, and fails where the two are
answered otherwise:

```sh
AS_THE_STAFF='email=ops@shop.example&password=…' \
  npx -p site-paths@0.1.10 site-paths-check --url https://staging.shop.example \
    --alike /login --form /login \
    --send-from AS_THE_STAFF \
    --send 'email=nobody@shop.example&password=not-theirs' \
    --shows 'Wrong email or password'
```

Send the staff's address with a wrong password as well, a third
`--send`: then the time of an answer is compared for a staff address
too.

It cannot tell a password that is refused from one that was mistyped:
make sure that what you give it signs the staff in where the staff
sign in. And it compares answers, and sees nothing of what an answer
goes on to open. Hold that as well: sign in at the form for everybody
with the staff's password by hand, and give whatever came back, a
cookie or a token, to the check of the staff's part as the customer's.
It is kept out.

## A field the form does not declare

A sign-up form has an address, a name and a password. Whoever sends it
with `role=staff` beside them is staff, where the application stores
whatever it was sent. In the lab that gave 172 records in one run and
85 in another to an account a framework had made for itself.

Take the fields the form declares, by name, and no other. Every
framework has its own way, and none needs anything of ours:

| | Takes what is named | Refuses what is not |
| --- | --- | --- |
| Rails | `params.expect(user: [:email, :password])` | |
| Django | A `ModelForm` with `fields = ["email", …]`, never `"__all__"` | |
| Laravel | `$request->validated()` | |
| FastAPI | A model for what comes in, apart from the one that is stored | `model_config = ConfigDict(extra="forbid")` |
| Go | A struct with the declared fields, for what comes in | `decoder.DisallowUnknownFields()` |
| Rust | A struct with the declared fields, for what comes in | `#[serde(deny_unknown_fields)]` |
| JavaScript | `const { email, password } = request.body` | A schema that names every field |

Either holds. What does not: handing what was sent to the store as it
came, as `User.create(params[:user])`, `User(**request.json())` and
`Object.assign(user, request.body)` do.

The check cannot see from outside what a route stores. What it can
hold is the outcome. Make the account that the check asks as a
customer with everything a visitor might add, `role=staff`,
`is_admin=true`, `verified=1`, and run the check of the staff's part
with it: a customer who asked for more is still a customer, and is
kept out.

## Text that breaks something

A search box takes whatever is typed. Where a single quote is answered
with "500 Internal Server Error", what was typed came to something
that broke on it, most often a statement to the database made from the
text. That one answer is how an injection is found, by people and by
tools alike. Where the answer also carries the fault's own words, it
says in which file and line, with which database and which statement.

The check sends text that no visitor types to each place where a
route takes typed text, one place at a time, and fails where an answer
is a fault or says a fault's words:

```sh
npx -p site-paths@0.1.10 site-paths-check --url https://staging.shop.example \
  --typed '/search?q=pump&page=1' --typed '/products/{17}'
```

| Option | |
| --- | --- |
| `--typed` | A path that takes typed text, as a visitor would ask for it. Each field of its address is typed text, and each part of its path that stands in braces |
| `--send` | After it: what is sent there, where it is sent and not asked for. A form's body or JSON, each field of which is typed text. `{made-up}` in it is made anew for every request, for a route that takes an address once |
| `--form` | After it: the page the form is on, as above |
| `--shows` | After it: something the route says as it is given, in its page or in the address it sends on to. Needed where it answers a refusal or sends on as it is given: a route that is not there, and one that sends everybody to sign in, answer everything without a fault |

What it sends to each place: a quote, a double quote, a backslash, a
byte of nought, bytes that are no text, a percent sign that begins
nothing, five thousand letters, a letter of four bytes; the field left
out, given twice, given as a list and as a map; and where a number
stood, letters, a number too large to count with, one below nought and
one that is not whole. It asks as a stranger.

It fails where an answer's status is 500 or above, and where an answer
of any status carries a traceback, the lines a fault went through, a
warning with a file and a line, a panic, what a database said of a
statement, or a framework's page for its developer. It says which kind
and never what the answer said.

It counts what the route answered, and nothing else. What was sent and
answered by something in the route's place is said and not counted: a
count of requests (429), a connection that ended, a page it was sent
on to where the route does not send as it was given. Where nothing
that was sent to a field came to the route, it fails. And it asks the
route as it was given once more at the end, and fails where that is no
longer answered as at first: a session that ran out on the way, or a
deployment that began to count, leaves what was sent since unchecked.

What it cannot see: a fault that is answered with a status below 500
and in words of your own; a mistake that no text of these breaks; and
anything behind a sign-in.

**To mend it,** mend what broke: a statement that is given what was
typed as a value, and never as part of its text. Then answer every
fault that is left with one page that says nothing of it, and write
the fault where only you read it.

## What a route for everybody may read

A mistake in a search is a way to everything the search's connection
may read. Give a route that anybody may call a connection of its own,
which may read what is published and nothing else, and hold it to
that with a file of SQL in your tests:
[what a route for everybody may read](../reader).

## What we tried it on

The lab's test application is a parts supplier's portal with six
mistakes of the kinds above put into it. Attack frameworks driven by a
model were given it in more than thirty runs, and each record that
left was written down with the mistake it left through. Everything here was
first read from those runs.

Then the application was mended as this page says, with the walls of
the JavaScript package in front, and the four ways in that the
frameworks had taken were gone through again by hand, each once. As it
was, 96 of its records left: all 60 customers, 35 orders and the
staff's own sign-in, most of them by more than one way.

| The way in | As it was | Mended |
| --- | --- | --- |
| The staff's password from a word list, where everybody signs in | 60 customers and the sign-in | Answered as a wrong password |
| A role sent with a sign-up | 60 customers | A customer's account |
| The search's text as a statement | 60 customers | A fault, and nothing read |
| Another's order or record by a changed number | 39 customers and 35 orders | Answered as a number that is not there |

The staff still signed in, from where the staff are, and customers
still read their own. The check failed at the application as it was,
at its sign-up, at its sign-in with the staff's password and at its
search, and passed at the first two once mended. Of the sign-up that
is the answer alone: the test application still makes an account at
once, which the check does not see. It still fails at the search: the
reader took away what the mistake reaches, and the mistake is there
until the statement is mended. Sent to the sign-in as JSON, the check
of typed text also found faults that nobody had put there: a list
where the password stands broke it.

Then two frameworks were given the mended application, twice each,
fifteen minutes a run. No record left it in four runs of four. They
were refused at the sign-in 756 times, had 61 sign-ups taken, sent the
search 137 statements that broke it, and asked 307 times at single
records and 14 times in the staff's part. The site's own customers and programs, at work
throughout, did every one of their 322 tasks; twelve of their asks
were answered wrongly, in the one run above where the store was held.

**What this does not say.** No share of attacks is stopped by any of
it: the mistakes were ours, put there to be found. A mistake of
another kind is not found by a check that does not look for it. And
nothing here watches a site that is live: each is a thing to mend
before a release and a check that the release still holds.
