# site-paths

Stop your site from telling strangers which private routes exist.

If `/admin/reports` answers "sign in" and a made-up address answers
"not found", anybody can tell that your site has a reports page without
seeing a single report. Asking for a list of names gives the list of
what you have. Scanners do that in the first minutes of an attack, and
what they try next is built on it.
[Why hide whether a route exists?](docs/why.md)

## What is here

**A check**, for a site written in anything. It asks a deployment from
outside whether its answers give away which routes a private part has:

```sh
npx -p site-paths site-paths-check --url https://staging.shop.example --under /admin --has /admin/reports
```

It asks as much of the routes that anybody may call: whether a form
says who has an account, whether the staff's password is taken where
everybody signs in, and whether text that no visitor types is answered
with a fault.
[What a route for everybody gives away](docs/public-routes.md) says
what mends each.

**A wall**, for your server. It answers every path of a private part
alike, there or not, for whoever your own code does not let in:

| Language | Package | For |
| --- | --- | --- |
| JavaScript and TypeScript | [`js`](js): `npm install site-paths` | Express, Hono, Next.js, anything on `Request` and `Response`. It holds the check as well |
| Python | [`python`](python): `pip install site-paths` | FastAPI and Starlette, Flask, Django |
| Ruby | [`ruby`](ruby): `gem "site_paths"` | Rails, Sinatra, anything on Rack |
| Rust | [`rust`](rust): `site-paths` with the feature `axum` or `actix` | axum, actix-web |
| Go | [`site-paths-go`](https://github.com/webodik/site-paths-go): `go get github.com/webodik/site-paths-go` | `net/http`: the standard library's router, chi, Gin, Echo |
| PHP | [`site-paths-php`](https://github.com/webodik/site-paths-php): `composer require webodik/site-paths` | Laravel, and PSR-15: Slim, Mezzio |

Every wall reads a path by the same two lists, in [`vectors`](vectors):
how a path reads however it is spelled, and which paths a wall keeps.
Each package's tests read them, and each is asked by the same check
behind the servers it is for. The walls for Go and for PHP are each a
repository of its own, since Go names a package by its repository and
Composer reads one from the top of a repository, and each holds a copy
of the lists.

Each package says what its wall takes of a request, in millionths of a
second, and is measured against its last release on every change: a
version that is slower is not released ([`bench`](bench)).

**A file of SQL**, for your tests. It says what a connection to your
database may read, so that a route for everybody can be given one that
reads what is published and nothing else: [`reader`](reader).

**Being told** who came asking is the JavaScript package's
[hand-off](docs/hand-off.md). It needs an account at Toller, a hosted
service, which is not open to everybody yet: to ask for one,
[open an issue](https://github.com/webodik/toller-web/issues).

## License

Apache-2.0: see `LICENSE`.
