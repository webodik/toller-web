# site-paths

Stop your site from telling attackers which private routes and records
exist.

`site-paths` is Toller's open-source toolkit for the first step of an
attack: finding out what a site has. It makes that step expensive, or
gives it nothing.

## Why

**Attacks are now run by AI-driven frameworks.** In November 2026
Google's Threat Intelligence Group
[reported](https://cloud.google.com/blog/topics/threat-intelligence/agentic-threat-activity-crosses-a-significant-threshold)
threat actors using such frameworks "to fully automate vulnerability
discovery and exploitation without a human in the loop for the first
time". One campaign ran "systematic reconnaissance and vulnerability
scanning against a wide range of organizations in Asia".

**Every attack starts with reconnaissance, and most sites answer it for
free.** If `/admin/reports` answers "sign in" and a made-up path answers
"not found", anyone can tell that the reports page exists without
seeing a single report. Ask for a list of likely names and you get back
the list of what is there. A framework does this in seconds, and builds
everything else on what it found.

**The fix is to answer both the same way.** If a private route that
exists and one that doesn't are indistinguishable, the scan learns
nothing it can build on. [More on why](docs/why.md).

## What our lab measured

We run AI-driven attack frameworks against test sites in a closed lab
and count what they get.

| What the frameworks tried | Unprotected | Protected |
| --- | --- | --- |
| **Find which of 8 private staff routes exist.** 7 runs each way, 2 frameworks, 2 models | Right about all 8, in every run | Behind the wall: not one route could be told from a made-up name, in any run. The frameworks had the wall's source code |
| **Read other customers' orders by changing the number in the URL** | 142 and 102 records read, in the 2 runs counted | Behind a wall for single records: 0 records, in 20 runs of 20 |
| **Read the customer table through an SQL injection in a public search** | The flaw that released the most records | With the search on its own read-only connection ([guide](reader)): 0 records, in 10 runs of 10 |

These numbers are from one test application with flaws we put there, a
handful of runs, and two frameworks. The application ran the JavaScript
wall. The walls for the other languages read paths by the same test
cases and pass the same check from outside. The numbers show what each
piece closes. They are not a share of attacks stopped.
[How we tested](docs/why.md#what-our-lab-measured).

## What is here

**A wall**, for your server. Middleware that runs before your router
and asks your own function who the caller is. Callers you don't let in
get your normal "not found" answer for every path of the private part,
whether the route exists or not.

| Language | Package | Works with |
| --- | --- | --- |
| JavaScript, TypeScript | [`js`](js): `npm install site-paths` | Express, Hono, Next.js, anything on `Request`/`Response` |
| Python | [`python`](python): `pip install site-paths` | FastAPI, Starlette, Flask, Django |
| Ruby | [`ruby`](ruby): `gem "site_paths"` | Rails, Sinatra, anything on Rack |
| Rust | [`rust`](rust): `cargo add site-paths --features axum` | axum, actix-web |
| Go | [`site-paths-go`](https://github.com/webodik/site-paths-go): `go get github.com/webodik/site-paths-go` | `net/http`, chi, Gin, Echo |
| PHP | [`site-paths-php`](https://github.com/webodik/site-paths-php): `composer require webodik/site-paths` | Laravel, Slim, Mezzio (PSR-15) |

**A check**, for a site written in anything. A command that asks your
deployment from outside, the way a stranger would, and fails if any
answer gives a private route away: by status, headers, body or timing.

```sh
npx -p site-paths site-paths-check --url https://staging.shop.example --under /admin --has /admin/reports
```

It also checks public routes: whether a sign-in form reveals who has an
account, and whether odd input makes a route leak an error.
[The check](docs/check.md).

**Guides** for what a wall cannot do alone:

- [Public routes](docs/public-routes.md): records, sign-in forms, staff
  sign-in, form fields, error pages.
- [A read-only database connection for public routes](reader), with a
  SQL file that lists everything a connection may read.

**Alerts** when someone probes a private part are the JavaScript
package's optional [hand-off](docs/hand-off.md) to Toller's hosted
service. It needs an account, which is not open to everybody yet:
[open an issue](https://github.com/webodik/toller-web/issues) to ask.

## How the packages are kept honest

- Every wall reads paths by the same two lists of test cases in
  [`vectors`](vectors), so `/Admin//reports` and `/%61dmin/reports` are
  the same path in every language.
- Every wall is tested behind the frameworks it supports, with the
  check asking from outside.
- Every release is benchmarked against the last one. A slower version
  is not released ([`bench`](bench)).

Go and PHP live in their own repositories because Go names a package by
its repository and Composer reads one from the top of a repository.

## Help us test it

We would be glad of help from security experts and developers. A
defence is only worth what it has been tested against, and so far that
is our own lab and a few reviews.

- **Try to get past a wall,** or to tell a real route from a made-up
  name behind one. The source, the test cases and the check are all
  here. If you find a way, please [report it privately](SECURITY.md)
  first.
- **Run the check** against a staging deployment and
  [tell us](https://github.com/webodik/toller-web/issues) what it says,
  above all where it is wrong.
- **Try what we have not tested:** a site behind a CDN or nginx, on
  Vercel or Cloudflare, an application that is an API only, a framework
  that is not in the table above.

Issues and pull requests are welcome: [CONTRIBUTING.md](CONTRIBUTING.md)
says how a change gets in.

## License

Apache-2.0. See [`LICENSE`](LICENSE).
