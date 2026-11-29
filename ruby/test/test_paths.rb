# frozen_string_literal: true

require "json"
require "minitest/autorun"
require "site_paths"

# The lists every implementation is held to.
VECTORS = File.expand_path("../../vectors", __dir__)

class TestPaths < Minitest::Test
  def test_every_spelling_in_the_list_every_implementation_is_held_to_reads_as_the_list_says
    held = 0
    JSON.parse(File.read("#{VECTORS}/plain.json"))["groups"].each do |group|
      group["cases"].each do |spelled, read|
        assert_equal read, SitePaths.plain(spelled), "#{spelled}: #{group["why"]}"
        held += 1
      end
    end
    assert_operator held, :>=, 51
  end

  def test_a_wall_keeps_every_path_in_the_list_and_leaves_the_rest
    listed = JSON.parse(File.read("#{VECTORS}/wall.json"))
    listed["parts"].each do |one|
      kept = SitePaths::Part.new(under: one["under"])
      one["kept"].each { |path| assert kept.covers?([path]), "#{one["under"]} does not keep #{path}" }
      one["left"].each { |path| refute kept.covers?([path]), "#{one["under"]} keeps #{path}" }
    end
    # A path with more segments than a path is read to is kept by every
    # wall, wherever it leads.
    staff = SitePaths::Part.new(under: "/admin")
    refute staff.covers?(["/x" * listed["deepest"]])
    assert staff.covers?(["/x" * (listed["deepest"] + 1)])
    assert_equal listed["deepest"], SitePaths::Paths::DEEPEST
  end

  def test_a_pattern_is_tried_on_every_place_a_path_stands_at_and_keeps_a_path_it_cannot_be_tried_on
    maps = SitePaths::Part.new(match: /\.js\.map\z/)
    assert maps.covers?(["/assets/app.js.map"])
    assert maps.covers?(["/assets/app.js.map/../x"])
    refute maps.covers?(["/assets/app.js"])
    # A pattern that is given no more time says neither that a path
    # fits nor that it does not.
    slow = Regexp.new("\\A/(?=(a+)+\\z)", timeout: 0.01)
    path = "/#{"a" * 40}!"
    assert_raises(Regexp::TimeoutError) { slow.match?(path) }
    assert SitePaths::Part.new(match: slow).covers?([path])
  end

  def test_a_pattern_is_given_a_second_where_it_is_given_no_time_of_its_own
    path = "/#{"a" * 40}!"
    ["\\A/(?=(a+)+\\z)", /\A\/(?=(a+)+\z)/].each do |slow|
      began = Process.clock_gettime(Process::CLOCK_MONOTONIC)
      assert SitePaths::Part.new(match: slow).covers?([path]), slow.inspect
      assert_in_delta 1.0, Process.clock_gettime(Process::CLOCK_MONOTONIC) - began, 0.5
    end
  end

  def test_the_start_of_a_part_with_the_name_of_a_format_after_it_is_kept
    # Rails takes /admin.json for the route at /admin.
    staff = SitePaths::Part.new(under: "/admin")
    ["/admin.json", "/admin.html", "/admin.json/", "/Admin.JSON", "/admin%2Ejson", "/x/../admin.json"].each { |path| assert staff.covers?([path]), path }
    # A name beside the part, and what is no name of a format, are left.
    ["/admins.json", "/admin-help.json", "/admin.tar.gz", "/admin.", "/administrator"].each { |path| refute staff.covers?([path]), path }
  end

  def test_a_pattern_with_a_capital_letter_keeps_what_it_names
    # A path is read in small letters, so a pattern is tried in either
    # case: one with a capital would fit nothing as it is written, and
    # its wall would keep nothing.
    [[%r{\A/Orders/[^/]+\z}, "/Orders/17"], [%r{\A/Orders/[^/]+\z}, "/orders/17"], ['\A/invoices/INV-[A-Z]{2}\d+\z', "/invoices/INV-AB12"],
     [Regexp.new('\A/Orders/[^/]+\z', timeout: 0.5), "/Orders/17"]].each do |pattern, path|
      part = SitePaths::Part.new(match: pattern)
      assert part.covers?([path]), "#{pattern.inspect} at #{path}"
      refute part.covers?(["/about"])
    end
  end

  def test_a_part_is_under_a_path_or_fits_a_pattern
    # No part, two, a start or a pattern that names nothing, and a
    # pattern that is none: a setting that was not made keeps no site
    # by itself.
    [{}, { under: "/admin", match: /x/ }, { under: "" }, { under: " " }, { match: "" }, { match: // }, { match: 123 }].each do |told|
      assert_raises(ArgumentError, told.inspect) { SitePaths::Part.new(**told) }
    end
    assert SitePaths::Part.new(under: "/Admin/").covers?(["/admin/users"])
    # The whole of a site is kept by naming its top.
    assert SitePaths::Part.new(under: "/").covers?(["/about"])
  end

  def test_the_path_of_an_address_as_it_was_sent
    assert_equal "/admin/users", SitePaths::Paths.sent("/admin/users?page=2")
    # A proxy is asked with the whole address.
    assert_equal "/admin/users", SitePaths::Paths.sent("http://shop.internal/admin/users?x=1")
    assert_equal "/", SitePaths::Paths.sent("http://shop.internal")
    # An address inside a path is a part of that path.
    assert_equal "/go/http://elsewhere.internal/admin", SitePaths::Paths.sent("/go/http://elsewhere.internal/admin")
    # What is no address has no path to read.
    assert_nil SitePaths::Paths.sent("*")
    assert_nil SitePaths::Paths.sent(nil)
    # Bytes that are no letter, in what a server says is letters.
    assert_equal "/\xFF/admin".b, SitePaths::Paths.sent("/\xFF/admin?a=1".dup.force_encoding(Encoding::UTF_8))
  end
end
