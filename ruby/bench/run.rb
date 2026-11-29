# frozen_string_literal: true

# Measures what the package takes of a request, so that a site is not
# made slower by it and a version is not slower than the one before.
#
#     ruby -Ilib bench/run.rb
#
# It measures the package that Ruby finds, by what the package gives a
# site and by nothing inside it, so that a copy of this folder beside an
# earlier version measures that one (`../../bench/compare.js`).
#
# The site behind the wall does nothing here: the time is the package's
# own. Each case is run in batches of about ten milliseconds, and the
# quickest batch is the time: whatever else the machine does makes a
# batch slower and none quicker. It writes nanoseconds for one request.

require "json"
require "site_paths"

BATCH = 10_000_000
BATCHES = 20

# The requests a wall under /admin is asked. Two are written to cost a
# wall the most that an address can: escapes from end to end, and as
# many segments as a path is read to, each a long one.
ASKED = {
  "outside the part" => "/products/42",
  "let in" => "/admin/reports",
  "kept out" => "/admin/reports",
  "outside, 8 KB of escapes" => "/#{"%41" * 2700}",
  "outside, 64 long segments" => "/abcdefghijklmnopqrstuvwxyz012345" * 64
}.freeze
QUERY = "page=2"

def batch(times)
  start = Process.clock_gettime(Process::CLOCK_MONOTONIC, :nanosecond)
  times.times { yield }
  Process.clock_gettime(Process::CLOCK_MONOTONIC, :nanosecond) - start
end

# Nanoseconds for one call, by the quickest of the batches.
def measured(&once)
  times = 1
  times *= 2 while batch(times, &once) < BATCH
  (Array.new(BATCHES) { batch(times, &once) }.min.to_f / times).round
end

# How often a request came to the site, which says that a case asked
# what its name says: only whoever is kept out does not come there.
reached = 0
the_site = lambda do |_env|
  reached += 1
  [200, {}, []]
end
took = ASKED.to_h do |name, path|
  kept = SitePaths::Wall.new(the_site, under: "/admin", allow: ->(_env) { name == "let in" })
  # A request as Puma passes it on.
  env = {
    "REQUEST_METHOD" => "GET",
    "SCRIPT_NAME" => "",
    "PATH_INFO" => path,
    "REQUEST_PATH" => path,
    "REQUEST_URI" => "#{path}?#{QUERY}",
    "QUERY_STRING" => QUERY,
    "SERVER_NAME" => "127.0.0.1",
    "SERVER_PORT" => "9292",
    "SERVER_PROTOCOL" => "HTTP/1.1",
    "HTTP_HOST" => "shop.example",
    "HTTP_COOKIE" => "session=4f1c0f0e2b7a4d6c9a1e5b3d8c7f6a50",
    "rack.url_scheme" => "http",
    "rack.errors" => $stderr
  }.freeze
  reached = 0
  lasted = measured { kept.call(env) }
  raise "#{name}: the request #{reached.zero? ? "did not come" : "came"} to the site" if reached.zero? != (name == "kept out")

  ["rack: #{name}", lasted]
end
puts JSON.generate("runtime" => RUBY_DESCRIPTION.split(" (").first, "cases" => took)
