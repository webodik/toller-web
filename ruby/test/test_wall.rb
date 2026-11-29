# frozen_string_literal: true

require "delegate"
require "json"
require "minitest/autorun"
require "stringio"
require "site_paths"

class TestWall < Minitest::Test
  # A small site: it says which path it was asked for, and counts how
  # often it was asked.
  def site
    @reached = 0
    lambda do |env|
      @reached += 1
      [200, {}, ["site #{env["PATH_INFO"]}"]]
    end
  end

  NOBODY = ->(_env) { false }

  def wall(**told)
    SitePaths::Wall.new(site, allow: NOBODY, **told)
  end

  # Asks an application as a server would, for a path as it is written:
  # the status, the headers and the body.
  def asked(app, written, method: "GET", **more)
    @errors = StringIO.new
    env = { "REQUEST_METHOD" => method, "SCRIPT_NAME" => "", "PATH_INFO" => written.b.split("?").first, "REQUEST_URI" => written, "rack.errors" => @errors }
    status, headers, body = app.call(env.merge(more.transform_keys(&:to_s)).compact)
    [status, headers, body.each.to_a.join]
  end

  def test_whoever_is_not_let_in_is_answered_alike_for_every_path_of_the_part
    JSON.parse(File.read(File.expand_path("../../vectors/wall.json", __dir__)))["parts"].each do |one|
      kept = wall(under: one["under"])
      one["kept"].each do |path|
        status, headers, body = asked(kept, path)
        assert_equal [404, "Not Found\n", "private, no-store"], [status, body, headers["cache-control"]], "#{one["under"]} does not keep #{path}"
      end
      one["left"].each { |path| assert_equal 200, asked(kept, path).first, "#{one["under"]} keeps #{path}" }
    end
  end

  def test_only_true_lets_a_caller_in_and_the_decision_is_given_the_request
    staff = SitePaths::Wall.new(site, under: "/admin", allow: ->(env) { env["HTTP_X_SIGNED_IN_AS"] == "staff" })
    assert_equal "site /admin/users", asked(staff, "/admin/users", HTTP_X_SIGNED_IN_AS: "staff").last
    assert_equal 404, asked(staff, "/admin/users", HTTP_X_SIGNED_IN_AS: "customer").first
    # Nor does what says of itself that it is equal to true.
    [1, "true", nil, SimpleDelegator.new(true)].each do |answer|
      assert_equal 404, asked(SitePaths::Wall.new(site, under: "/admin", allow: ->(_env) { answer }), "/admin/users").first, answer.inspect
    end
    assert_raises(ArgumentError) { SitePaths::Wall.new(site, under: "/admin", allow: nil) }
  end

  def test_what_goes_wrong_in_the_owners_code_keeps_the_caller_out_and_is_written_where_the_server_writes
    failing = SitePaths::Wall.new(site, under: "/admin", allow: ->(_env) { raise "the list of the staff could not be read" }, missing: ->(env) { env.fetch("no such key") })
    assert_equal [404, "Not Found\n"], asked(failing, "/admin/users").values_at(0, 2)
    assert_includes @errors.string, "the list of the staff could not be read"
    assert_includes @errors.string, "KeyError"
    assert_equal 0, @reached
  end

  def test_a_caller_who_is_kept_out_is_answered_by_the_sites_own_application_and_the_site_is_not_asked
    own = ->(_env) { [404, { "Content-Type" => "text/html", "Cache-Control" => "public, max-age=60" }, ["<h1>no such page</h1>"]] }
    kept = wall(under: "/admin", missing: own)
    there = asked(kept, "/admin/users?page=2")
    # The names of its headers are made small, as Rack asks.
    assert_equal [404, { "content-type" => "text/html", "cache-control" => "private, no-store" }, "<h1>no such page</h1>"], there
    assert_equal there, asked(kept, "/admin/qzvkp")
    assert_equal 0, @reached
    # What answers is called, and is no path of the site's: nothing that
    # is kept out is passed on to the site.
    assert_raises(ArgumentError) { wall(under: "/admin", missing: "/nothing-here") }
    # An answer that is none is answered for with the wall's own, and
    # said to be none: no answer at all, one whose body cannot be read,
    # one whose headers are none. A body that asks to be closed is.
    closed = []
    unread = Object.new.tap { |body| body.define_singleton_method(:close) { closed << true } }
    no_headers = Object.new.tap { |headers| headers.define_singleton_method(:to_h) { raise TypeError, "no headers" } }
    [nil, "nothing here", [404, {}], ["404", {}, []], [404, {}, "Not Found"], [404, {}, unread], [404, no_headers, ["x"]]].each do |answer|
      status, headers, body = asked(wall(under: "/admin", missing: ->(_env) { answer }), "/admin/users")
      assert_equal [404, "private, no-store", "Not Found\n"], [status, headers["cache-control"], body], answer.inspect
      refute_empty @errors.string, answer.inspect
    end
    assert_equal [true], closed
    # A question without a body is answered without one.
    status, headers, body = asked(wall(under: "/admin"), "/admin/users", method: "HEAD")
    assert_equal [404, "", "10"], [status, body, headers["content-length"]]
  end

  def test_where_the_decision_could_not_be_had_a_wall_with_a_pattern_gives_its_owners_own_answer_for_that
    single = %r{\A/orders/[^/]+\z}
    try_again = ->(_env) { [503, { "Cache-Control" => "public, max-age=60", "retry-after" => "5" }, ["try again in a moment"]] }
    down = ->(_env) { raise "the store is down" }
    kept = SitePaths::Wall.new(site, match: single, allow: down, undecided: try_again)
    status, headers, body = asked(kept, "/orders/17")
    assert_equal [503, "try again in a moment", "private, no-store", "5"], [status, body, headers["cache-control"], headers["retry-after"]]
    assert_includes @errors.string, "the store is down"
    assert_equal 0, @reached
    # A decision that was made, and was no: as for an order that is not
    # there.
    assert_equal 404, asked(SitePaths::Wall.new(site, match: single, allow: NOBODY, undecided: try_again), "/orders/17").first
    # Where that answer fails or is none, the caller is kept out.
    [->(_env) { raise "no page for it" }, ->(_env) { "try again" }].each do |broken|
      status, headers, = asked(SitePaths::Wall.new(site, match: single, allow: down, undecided: broken), "/orders/17")
      assert_equal [404, "private, no-store"], [status, headers["cache-control"]]
    end
    # It is for a wall with a pattern: under a part it would say that
    # the part is kept. And it is something to call.
    assert_raises(ArgumentError) { SitePaths::Wall.new(site, under: "/admin", allow: NOBODY, undecided: try_again) }
    assert_raises(ArgumentError) { SitePaths::Wall.new(site, match: single, allow: NOBODY, undecided: "/try-again") }
  end

  def test_a_path_is_read_as_it_was_sent_and_as_the_server_passes_it_on
    kept = wall(under: "/admin")
    # A server that says nothing of how the path was written, and one
    # that passes it on decoded.
    assert_equal 404, asked(kept, "/admin/../users", REQUEST_URI: nil).first
    assert_equal 404, asked(kept, "/about", PATH_INFO: "/admin/users").first
    assert_equal 404, asked(kept, "/%61dmin/users", PATH_INFO: "/%61dmin/users", REQUEST_URI: nil).first
    # Something above the wall wrote the path anew.
    assert_equal 404, asked(kept, "/admin/../about", PATH_INFO: "/about").first
    # A proxy is asked with the whole address.
    assert_equal 404, asked(kept, "http://shop.internal/admin/users", PATH_INFO: "/").first
    # What follows the question mark is no path.
    assert_equal 200, asked(kept, "/about?next=/admin/users").first
    # A server that says how the path was written by another name.
    assert_equal 404, asked(kept, "/about", REQUEST_URI: nil, REQUEST_PATH: "/admin/../about").first
    # Bytes that are no letter, in what a server says is letters, fail
    # no request and lead past no wall.
    letters = ->(bytes) { bytes.dup.force_encoding(Encoding::UTF_8) }
    assert_equal 200, asked(kept, letters.("/\xFF/about?a=1"), PATH_INFO: "/\xFF/about".b).first
    assert_equal 404, asked(kept, letters.("/admin/\xFF"), PATH_INFO: "/admin/\xFF".b).first
    # An application mounted below another is passed the rest of the
    # path. A part is kept whether it is named from the top of the site
    # or from where the application is mounted.
    ["/staff", "/office/staff"].each do |under|
      mounted = wall(under: under)
      assert_equal 404, asked(mounted, "/office/staff/users", SCRIPT_NAME: "/office", PATH_INFO: "/staff/users").first, under
      assert_equal 404, asked(mounted, "/office/staff/%2e%2e/x", SCRIPT_NAME: "/office", PATH_INFO: "/staff/%2e%2e/x").first, under
      assert_equal 200, asked(mounted, "/office/about", SCRIPT_NAME: "/office", PATH_INFO: "/about").first, under
    end
    # A mount named with a letter beyond ASCII, and a rest in bytes.
    office = wall(under: "/büro/akten")
    assert_equal 404, asked(office, "/b%C3%BCro/akten/\xFF".b, SCRIPT_NAME: "/büro", PATH_INFO: "/akten/\xFF".b).first
    assert_equal 200, asked(office, "/b%C3%BCro/\xFF".b, SCRIPT_NAME: "/büro", PATH_INFO: "/\xFF".b).first
  end
end
