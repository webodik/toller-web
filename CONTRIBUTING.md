# Contributing

We are glad of help, above all from people who try to get past a wall.
This page says how to report something and how a change gets in.

## Report a bug or ask a question

[Open an issue](https://github.com/webodik/toller-web/issues/new/choose).
Tell us the package and its version, what you expected, what happened,
and the smallest example that shows it.

Issues are public. Before you paste a request, a log or the check's
output, take out cookies, tokens, `Authorization` headers, real host
names and personal data.

## Report a security problem

Not in an issue and not in a pull request: both are public. If a
request gets past a wall, or an answer tells a real route from a
made-up name, [report it privately](SECURITY.md).

## Send a change

Pull requests are welcome. A small one that does one thing is read
soonest.

- **Add a test that fails without your change.**
- **A change to how a wall reads a path starts in [`vectors`](vectors).**
  Every wall here is tested against those two lists, so a case you add
  is tried in all four languages. The walls for Go and PHP keep copies,
  and we carry a new case over to them.
- **Say why,** if your change adds a dependency or touches a workflow.
  Those are read more closely.

### Run the tests

| Package | Folder | Command |
|---|---|---|
| JavaScript wall and the check | `js` | `npm test` |
| Python wall | `python` | `PYTHONPATH=src python -m unittest discover -s tests -t .` |
| Ruby wall | `ruby` | `bundle exec rake test` |
| Rust wall | `rust` | `cargo test --all-features -- --include-ignored` |

The tests that put a wall in front of a real framework also run the
check when `SITE_PATHS_CHECK` names it:
`SITE_PATHS_CHECK="node ../js/bin/check.js"`. Each package's workflow in
[`.github/workflows`](.github/workflows) shows what to install first,
and [`reader.yml`](.github/workflows/reader.yml) how the SQL in
[`reader`](reader) is tested.

### How a pull request gets in

- **The tests run once we approve the run.** A workflow does not start
  by itself for a pull request from outside.
- **We do not merge with the button.** The code here is published from
  the repository we work in, one signed commit at a time. When we take
  your change, we apply it there with you as co-author
  (`Co-authored-by`), it arrives here in the next commit, and we close
  your pull request with a link to that commit. GitHub shows it as
  closed, not merged; your name is on the commit.
