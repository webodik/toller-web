# frozen_string_literal: true

require_relative "lib/site_paths/version"

Gem::Specification.new do |spec|
  spec.name = "site_paths"
  spec.version = SitePaths::VERSION
  spec.summary = "Stop your site from telling attackers which private routes and records exist: a wall for Rack (Rails, Sinatra). No dependencies."
  spec.authors = ["Bodik"]
  spec.homepage = "https://github.com/webodik/toller-web"
  spec.license = "Apache-2.0"
  spec.required_ruby_version = ">= 3.3"
  spec.files = Dir["lib/**/*.rb", "README.md", "LICENSE"]
  spec.metadata = {
    "source_code_uri" => "https://github.com/webodik/toller-web/tree/main/ruby",
    "bug_tracker_uri" => "https://github.com/webodik/toller-web/issues",
    "rubygems_mfa_required" => "true"
  }
end
