# frozen_string_literal: true

# A small site on Rails: a page, an account, a sign-in to Rails' own
# session, and routes for the staff, one of them with a parameter.
# `WALL=on` stands the wall before them.

require "action_controller/railtie"
require "securerandom"
require "site_paths"
require_relative "who"

class Shop < Rails::Application
  config.root = __dir__
  config.load_defaults Rails::VERSION::STRING.to_f
  config.eager_load = false
  config.secret_key_base = SecureRandom.hex(64)
  config.hosts.clear
  # As a deployment answers: the site's own page for what goes wrong.
  config.consider_all_requests_local = false
  config.logger = Logger.new($stderr, level: Logger::WARN)

  # As a file in config/initializers does: after whatever a gem has
  # added to the middleware, the session's among it, and before the
  # routes are looked up.
  initializer "wall" do |app|
    next unless ENV["WALL"] == "on"

    # The page Rails itself answers with for a path it does not have.
    nothing_here = ActionDispatch::PublicExceptions.new(Rails.public_path)
    app.config.middleware.use SitePaths::Wall,
      under: "/admin",
      allow: ->(env) { env.dig("rack.session", "who") == "staff" },
      missing: ->(env) { nothing_here.call(env.merge("PATH_INFO" => "/404")) }
  end
end

class PagesController < ActionController::Base
  def index = render(plain: "the shop")

  def account = session[:who] ? render(plain: "your account") : render(plain: "sign in", status: :unauthorized)

  # The site's sign-in, as small as one can be: whoever asks is who
  # they say.
  def sign_in
    session[:who] = params[:who]
    render plain: "signed in"
  end

  def staff
    status = Who.status_for(session[:who])
    render plain: (status == 200 ? "rows" : "no"), status: status
  end
end

Shop.initialize!
Shop.routes.draw do
  root to: "pages#index"
  get "/account", to: "pages#account"
  get "/sign-in/:who", to: "pages#sign_in"
  # A route at the start of the part itself. Rails takes the name of a
  # format after any route: /admin.json is this one.
  get "/admin", to: "pages#staff"
  get "/admin/users", to: "pages#staff"
  get "/admin/export.csv", to: "pages#staff", format: false
  get "/admin/:tenant/users", to: "pages#staff"
end

run Shop
