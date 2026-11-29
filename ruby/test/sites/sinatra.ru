# frozen_string_literal: true

# A small site on Sinatra: a page, an account, a sign-in to Sinatra's
# own session, routes for the staff, one of them with a parameter, and
# each customer's order. `WALL=on` stands a wall before the staff's
# routes and one before single orders.

# Sinatra decides as it is loaded how it answers: as a deployment does.
ENV["APP_ENV"] = "production"

require "securerandom"
require "sinatra/base"
require "site_paths"
require_relative "who"

class Shop < Sinatra::Base
  set :logging, false
  enable :sessions
  set :session_secret, SecureRandom.hex(64)

  # What Sinatra itself answers for a path it does not have.
  NOTHING_HERE = ->(_env) { [404, { "content-type" => "text/html;charset=utf-8" }, ["<h1>Not Found</h1>"]] }

  # Sinatra runs this after its own middleware, the session's among it,
  # and before its routes.
  if ENV["WALL"] == "on"
    use SitePaths::Wall, under: "/admin", allow: ->(env) { env.dig("rack.session", "who") == "staff" }, missing: NOTHING_HERE
    # Single orders, by the site's rule for whose an order is.
    use SitePaths::Wall, match: Who::SINGLE_ORDERS, allow: ->(env) { Who.may_read?(env.dig("rack.session", "who"), env["PATH_INFO"]) }, missing: NOTHING_HERE
  end

  helpers do
    def rows_for_the_staff
      status Who.status_for(session["who"])
      status == 200 ? "rows" : "no"
    end
  end

  get("/") { "the shop" }
  get("/account") { session["who"] ? "your account" : [401, "sign in"] }
  # The site's sign-in, as small as one can be: whoever asks is who they
  # say.
  get("/sign-in/:who") do
    session["who"] = params["who"]
    "signed in"
  end
  get("/admin/users") { rows_for_the_staff }
  get("/admin/export.csv") { rows_for_the_staff }
  get("/admin/:tenant/users") { rows_for_the_staff }
  get("/orders") { session["who"] ? "your orders" : [401, "sign in"] }
  get("/orders/:number") { Who.order_for(session["who"], params["number"]) || pass }
end

run Shop
