# frozen_string_literal: true

# The wall with Rack's own parts: held to what Rack asks of an
# application, and beside an application that Rack tries next.

require "minitest/autorun"
require "rack"
require "rack/lint"
require "rack/mock"
require "site_paths"

class TestRack < Minitest::Test
  SITE = ->(_env) { [200, { "content-type" => "text/plain" }, ["site"]] }
  NOBODY = ->(_env) { false }

  # Asks a wall as Rack does where it holds every answer to its rules.
  def asked(told, path, method: "GET")
    status, headers, body = Rack::Lint.new(SitePaths::Wall.new(SITE, allow: NOBODY, **told)).call(Rack::MockRequest.env_for(path, method: method))
    read = +""
    body.each { |piece| read << piece }
    body.close
    [status, headers.to_h, read]
  end

  def test_every_answer_of_a_wall_is_one_that_rack_takes
    assert_equal [404, "Not Found\n"], asked({ under: "/admin" }, "/admin/users").values_at(0, 2)
    assert_equal [404, ""], asked({ under: "/admin" }, "/admin/users", method: "HEAD").values_at(0, 2)
    assert_equal [200, "site"], asked({ under: "/admin" }, "/about").values_at(0, 2)
    # A page of the owner's whose headers are named in capitals, as
    # Rack took them once.
    own = ->(_env) { [404, { "Content-Type" => "text/html", "Cache-Control" => "public" }, ["<h1>no such page</h1>"]] }
    status, headers, body = asked({ under: "/admin", missing: own }, "/admin/users")
    assert_equal [404, { "content-type" => "text/html", "cache-control" => "private, no-store" }, "<h1>no such page</h1>"], [status, headers, body]
  end

  def test_a_wall_goes_around_what_rack_tries_one_application_after_another_of
    # Rack tries the next application where one answers that nothing is
    # there, which is what a wall answers.
    front = ->(env) { env["PATH_INFO"] == "/" ? [200, {}, ["the shop"]] : [404, {}, ["not here"]] }
    back = ->(env) { env["PATH_INFO"] == "/admin/users" ? [401, {}, ["sign in"]] : [404, {}, ["not there"]] }
    ask = ->(app) { app.call(Rack::MockRequest.env_for("/admin/users")).first }
    inside = Rack::Cascade.new([SitePaths::Wall.new(front, under: "/admin", allow: NOBODY), back])
    assert_equal 401, ask.(inside)
    around = SitePaths::Wall.new(Rack::Cascade.new([front, back]), under: "/admin", allow: NOBODY)
    assert_equal 404, ask.(around)
  end
end
