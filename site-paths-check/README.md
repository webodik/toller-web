# site-paths-check

This package checks nothing. It holds a name.

`site-paths-check` is a command of the package
[`site-paths`](https://www.npmjs.com/package/site-paths), which asks a
deployment whether its answers tell a private route that is there from
a name that is not:

```sh
npx -p site-paths site-paths-check --url https://staging.shop.example --under /admin --has /admin/reports
```

Whoever leaves out `-p site-paths` asks npm for a package named as the
command is. That is this one, so that it is nobody else's: a check is
given the address of a deployment, and may be given a session of its
staff. Run by mistake, it says where the check is and ends with **2**,
as a check that could not be made does, so that it is never taken for
one that passed.

[The check](https://github.com/webodik/toller-web/tree/main/js#the-check)
is described with the package it is in.

## License

Apache-2.0
