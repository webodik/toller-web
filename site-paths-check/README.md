# site-paths-check

This package checks nothing. It only reserves a name.

`site-paths-check` is a command of the package
[`site-paths`](https://www.npmjs.com/package/site-paths). It asks a
deployment from outside whether its answers give private routes away:

```sh
npx -p site-paths site-paths-check --url https://staging.shop.example --under /admin --has /admin/reports
```

If you leave out `-p site-paths`, npm looks for a package with the
command's own name. That is this package. We hold the name so nobody
else can: the check is given a deployment's address, and may be given a
staff session.

Run by mistake, it prints where the real check is and exits with **2**,
the code for "could not check", so it is never mistaken for a check
that passed.

[The check: how to run it and what it tests](https://github.com/webodik/toller-web/blob/main/docs/check.md).

## License

Apache-2.0
