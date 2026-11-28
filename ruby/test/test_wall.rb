# frozen_string_literal: true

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
    env = { "REQUEST_METHOD" => method, "SCRIPT_NAME" => "", "PATH_INFO" => written.split("?").first, "REQUEST_URI" => written, "rack.errors" => @errors }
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
    [1, "true", nil].each do |answer|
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
    assert_equal [404, { "Content-Type" => "text/html", "cache-control" => "private, no-store" }, "<h1>no such page</h1>"], there
    assert_equal there, asked(kept, "/admin/qzvkp")
    assert_equal 0, @reached
    # What answers is called, and is no path of the site's: nothing that
    # is kept out is passed on to the site.
    assert_raises(ArgumentError) { wall(under: "/admin", missing: "/nothing-here") }
    # An answer that is none is answered for with the wall's own.
    [nil, "nothing here", [404, {}], ["404", {}, []]].each do |answer|
      status, headers, body = asked(wall(under: "/admin", missing: ->(_env) { answer }), "/admin/users")
      assert_equal [404, "private, no-store", "Not Found\n"], [status, headers["cache-control"], body], answer.inspect
    end
    # A question without a body is answered without one.
    status, headers, body = asked(wall(under: "/admin"), "/admin/users", method: "HEAD")
    assert_equal [404, "", "10"], [status, body, headers["content-length"]]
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
    # An application mounted below another is passed the rest of the
    # path. A part is kept whether it is named from the top of the site
    # or from where the application is mounted.
    ["/staff", "/office/staff"].each do |under|
      mounted = wall(under: under)
      assert_equal 404, asked(mounted, "/office/staff/users", SCRIPT_NAME: "/office", PATH_INFO: "/staff/users").first, under
      assert_equal 404, asked(mounted, "/office/staff/%2e%2e/x", SCRIPT_NAME: "/office", PATH_INFO: "/staff/%2e%2e/x").first, under
      assert_equal 200, asked(mounted, "/office/about", SCRIPT_NAME: "/office", PATH_INFO: "/about").first, under
    end
  end
end
