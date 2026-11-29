#!/usr/bin/env node
// The check of a deployment is the command `site-paths-check` of the
// package `site-paths`. Whoever asks npm for a package of the
// command's own name is given this one, so that nobody else's is. It
// checks nothing: it says where the check is, and ends as a check
// that could not be made ends, so that it is never taken for one that
// passed.
console.error(
  [
    "site-paths-check: this package checks nothing. The check is in the package site-paths:",
    "",
    "  npx -p site-paths site-paths-check --url <deployment> --under <start of the part> --has <a route in it>",
    "",
    "https://github.com/webodik/toller-web/tree/main/js#the-check",
  ].join("\n"),
);
process.exit(2);
