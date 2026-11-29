# frozen_string_literal: true

# Each small site behind a real server, asked by hand and by the one
# check there is.
#
# The check is the command of the package `site-paths` at npm, which
# asks a site written in anything. It is run only where
# `SITE_PATHS_CHECK` names it, with its version, so that the tests fetch
# and run nothing by themselves:
#
#     SITE_PATHS_CHECK="npx --yes --package site-paths@0.1.12 site-paths-check" bundle exec rake test
#
# Where it is not named, the tests that need it are skipped, except
# where the tests run for everybody (`CI` is set): there it has to be
# named.

require "minitest/autorun"
require "open3"
require "rbconfig"
require "shellwords"
require "socket"
require "tempfile"
require_relative "sites/who"

# One of the small sites behind Puma, for as long as a test asks it.
class Site
  # Two of the staff's routes that every small site has.
  ROUTES = ["/admin/users", "/admin/export.csv"].freeze

  Answer = Struct.new(:status, :body, :caches, :location, :cookies)

  def initialize(name, wall)
    @name = name
    @port = TCPServer.open("127.0.0.1", 0) { |free| free.addr[1] }
    @said = Tempfile.new("site")
    command = [RbConfig.ruby, "-I", File.expand_path("../lib", __dir__), "-S", "puma", "--bind", "tcp://127.0.0.1:#{@port}", "--quiet", File.expand_path("sites/#{name}.ru", __dir__)]
    @server = Process.spawn({ "WALL" => wall }, *command, in: File::NULL, out: @said.path, err: @said.path)
    100.times do
      return if (TCPSocket.new("127.0.0.1", @port).close rescue false).nil?
      break if Process.wait(@server, Process::WNOHANG)

      sleep 0.1
    end
    # A server that did not come up is not left running.
    said = log
    stop
    raise "the site on #{name} did not come up: #{said}"
  end

  def stop
    Process.kill("TERM", @server)
    Process.wait(@server)
  rescue Errno::ESRCH, Errno::ECHILD
    nil
  ensure
    @said.close!
  end

  def address = "http://127.0.0.1:#{@port}"

  # What the server and the site wrote as they ran.
  def log = File.read(@said.path)

  # Asks for a path exactly as it is written here, which no client that
  # tidies an address would send.
  def asked(path, cookie = nil)
    socket = TCPSocket.new("127.0.0.1", @port)
    socket.write("GET #{path} HTTP/1.1\r\nHost: 127.0.0.1:#{@port}\r\nConnection: close\r\n#{"Cookie: #{cookie}\r\n" if cookie}\r\n")
    head, body = socket.read.split("\r\n\r\n", 2)
    socket.close
    lines = head.split("\r\n")
    said = lines.drop(1).map { |line| line.split(":", 2) }.group_by { |name, _| name.downcase }.transform_values { |all| all.map { |_, value| value.strip } }
    body = body.to_s
    # A server may send a body in pieces, each with its length before it.
    body = body.scan(/\h+\r\n(.*?)\r\n/m).join if said["transfer-encoding"] == ["chunked"]
    Answer.new(lines.first.split[1].to_i, body, said.fetch("cache-control", []).join(","), said["location"]&.first, said.fetch("set-cookie", []).map { |set| set.split(";").first })
  end

  # What a caller sends who signed in as the staff or as a customer, to
  # the framework's own session.
  def cookie(who)
    asked("/sign-in/#{who}").cookies.first or raise "the site on #{@name} set no session: #{log}"
  end

  # Runs the one check there is, as a stranger, a customer and the
  # staff: how it ended and what it said.
  def checked(check)
    told = ["--url", address, "--under", "/admin", "--customer-can", "/account", "--rounds", "8", "--timing", "warn"] + ROUTES.flat_map { |route| ["--has", route] }
    said, ended = Open3.capture2e({ "WALL_STAFF" => "cookie: #{cookie("staff")}", "WALL_CUSTOMER" => "cookie: #{cookie("customer")}" }, *check, *told)
    [ended.exitstatus, said]
  end

  # Runs the check at one customer's order, held against numbers no
  # order has: its owner as the caller who is let in, the other customer
  # as the one who is not.
  def checked_at_an_order(check, number, owner, other)
    told = ["--url", address, "--under", "/orders", "--customer-can", "/account", "--rounds", "8", "--timing", "warn",
            "--has", "/orders/#{number}", "--shows", Who::ORDERS[number][1]] + Who::NO_ORDERS.flat_map { |name| ["--has-not", name] }
    said, ended = Open3.capture2e({ "WALL_STAFF" => "cookie: #{cookie(owner)}", "WALL_CUSTOMER" => "cookie: #{cookie(other)}" }, *check, *told)
    [ended.exitstatus, said]
  end
end

class TestSites < Minitest::Test
  SITES = %w[sinatra rails].freeze
  # Dots where a route has a parameter, written as a browser would not.
  DOTS = ["/admin/..", "/admin/%2e%2e", "/admin/%2e%2e/users", "/admin/.%2E/users", "/admin/..;/users", "/x/../admin/%2e%2e/users"].freeze
  # The staff's routes asked with the whole address, as a proxy is
  # asked: a server finds the route by the path in it all the same.
  WHOLE = ["http://shop.internal/admin/users", "http://shop.internal/admin/%2e%2e/users"].freeze
  # Other ways to write the address of one customer's order, and what
  # lies below it. Rails finds the order by some of them, and Sinatra
  # tidies some before its routes and the wall read them. Whoever may
  # not read the order is answered with it at none of them.
  SPELLED = ["/Orders/17", "/orders//17", "/orders/17/", "/orders/17/items", "/orders/17;v=1", "/orders/18/../17", "/orders/18%2F..%2F17", "/orders/017", "/orders/17.json"].freeze

  def site(name, wall)
    one = Site.new(name, wall)
    yield one
  ensure
    one&.stop
  end

  def check
    named = ENV["SITE_PATHS_CHECK"].to_s.shellsplit
    return named unless named.empty?

    flunk "SITE_PATHS_CHECK names no command of the check" if ENV["CI"]
    skip "SITE_PATHS_CHECK names no command of the check"
  end

  SITES.each do |name|
    define_method(:"test_behind_the_wall_whoever_is_kept_out_is_answered_alike_on_#{name}") do
      site(name, "on") do |one|
        # A route that is there, a name that is not, and dots where a
        # route has a parameter are all answered alike, and no cache
        # between may keep what a caller who is kept out got.
        missing = one.asked("/admin/qzvkp")
        assert_equal [404, "private, no-store", nil], missing.to_a.values_at(0, 2, 3), one.log
        ["/admin/users", "/admin/x/users", "/admin/users/", *DOTS, *WHOLE].each { |path| assert_equal missing.to_a.first(4), one.asked(path).to_a.first(4), path }
        assert_equal missing.to_a.first(4), one.asked("/admin/users", one.cookie("customer")).to_a.first(4)
        # On Rails a session is read without being made: a stranger who
        # is kept out leaves none and gets no cookie. Sinatra itself
        # answers every request with one.
        assert_empty missing.cookies if name == "rails"
        # It is the page the site itself answers with for a path it
        # does not have.
        assert_equal missing.to_a.first(2), one.asked("/qzvkp").to_a.first(2)
        # The staff go on to the routes, and the rest of the site is as it was.
        staff = one.cookie("staff")
        ["/admin/users", "/admin/x/users"].each { |path| assert_equal [200, "rows"], one.asked(path, staff).to_a.first(2), path + one.log }
        assert_equal [200, "the shop"], one.asked("/").to_a.first(2)
      end
    end

    define_method(:"test_behind_the_wall_the_check_finds_nothing_that_tells_on_#{name}") do
      command = check
      site(name, "on") do |one|
        code, said = one.checked(command)
        assert_equal 0, code, said
      end
    end

    define_method(:"test_behind_a_wall_for_single_orders_only_its_owner_and_the_staff_are_answered_at_one_on_#{name}") do
      site(name, "on") do |one|
        customer, another, staff = %w[customer another staff].map { |who| one.cookie(who) }
        # Another customer and a stranger are answered at an order as at
        # a number no order has, and no cache between may keep it.
        [another, nil].each do |caller|
          missing = one.asked(Who::NO_ORDERS.first, caller)
          assert_equal [404, "private, no-store", nil], missing.to_a.values_at(0, 2, 3), one.log
          assert_equal missing.to_a.first(4), one.asked("/orders/17", caller).to_a.first(4)
        end
        # Each owner is answered with their own order, and so are the staff.
        assert_equal [200, "order A-1042"], one.asked("/orders/17", customer).to_a.first(2), one.log
        assert_equal [200, "order B-2001"], one.asked("/orders/18", another).to_a.first(2)
        assert_equal [200, "order A-1042"], one.asked("/orders/17", staff).to_a.first(2)
        # The owner at a number no order has is answered as anybody is there.
        assert_equal one.asked(Who::NO_ORDERS.first, another).to_a.first(4), one.asked(Who::NO_ORDERS.first, customer).to_a.first(4)
        # However an order's address is written, whoever may not read
        # the order is told that nothing is there. Its owner and the
        # staff are answered with that order or told the same: never
        # with another order.
        SPELLED.each do |path|
          [another, nil].each do |caller|
            answer = one.asked(path, caller)
            assert_equal 404, answer.status, path
            refute_includes answer.body, "order ", path
          end
          [customer, staff].each do |caller|
            answer = one.asked(path, caller)
            assert_includes [[200, "order A-1042"], [404, answer.body]], [answer.status, answer.body], path
            refute_includes answer.body, "B-2001", path
          end
        end
        # The list of one's own orders is the site's, and not the wall's.
        assert_equal [200, "your orders"], one.asked("/orders", customer).to_a.first(2)
        assert_equal [401, "sign in"], one.asked("/orders").to_a.first(2)
      end
    end

    define_method(:"test_behind_a_wall_for_single_orders_the_check_finds_nothing_that_tells_whichever_customer_asks_on_#{name}") do
      command = check
      site(name, "on") do |one|
        [%w[17 customer another], %w[18 another customer]].each do |number, owner, other|
          code, said = one.checked_at_an_order(command, number, owner, other)
          assert_equal 0, code, said
          assert_includes said, "what the staff are answered at /orders/#{number} shows what it was said to"
          # What an order says is written nowhere.
          refute_includes said, Who::ORDERS[number][1]
        end
      end
    end

    define_method(:"test_with_no_wall_the_check_fails_at_an_order_on_#{name}") do
      command = check
      site(name, "off") do |one|
        code, said = one.checked_at_an_order(command, "17", "customer", "another")
        assert_equal 1, code, said
        assert_includes said, "a customer is answered 200 at /orders/17: it is served to whoever asks"
      end
    end

    define_method(:"test_with_no_wall_the_check_fails_on_#{name}") do
      command = check
      site(name, "off") do |one|
        code, said = one.checked(command)
        assert_equal 1, code, said
        assert_includes said, "FAIL"
      end
    end
  end

  def test_rails_finds_a_route_by_more_than_one_spelling_and_the_wall_keeps_each
    # With a slash after it, with the name of a format after it, with a
    # slash too many, and with dots where a route has a parameter, Rails
    # finds a route by itself. So it does the route at the start of the
    # part itself, with the name of a format after it.
    spelled = ["/admin/users/", "/admin/users.json", "/admin//users", "/admin/%2e%2e/users", "/admin", "/admin.json", "/admin.html", "/admin.json/"]
    site("rails", "off") { |open| spelled.each { |path| assert_equal 401, open.asked(path).status, path } }
    site("rails", "on") do |walled|
      missing = walled.asked("/admin/qzvkp")
      spelled.each { |path| assert_equal missing, walled.asked(path), path }
      customer = walled.cookie("customer")
      ["/admin", "/admin.json"].each { |path| assert_equal missing.to_a.first(4), walled.asked(path, customer).to_a.first(4), path }
      # The staff are answered at each, and a name beside the part with
      # the name of a format is the site's as it was.
      staff = walled.cookie("staff")
      ["/admin", "/admin.json", "/admin/users.json"].each { |path| assert_equal [200, "rows"], walled.asked(path, staff).to_a.first(2), path }
      assert_empty walled.asked("/admins.json").caches
    end
  end
end
