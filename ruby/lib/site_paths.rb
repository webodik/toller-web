# frozen_string_literal: true

# Keeps a part of a site from whoever the site does not let in.
#
# Most sites answer one way for a private route that exists and another
# for one that does not, so anybody can list what a site has by asking.
# A wall asks the site's own decision before a route is looked up, and
# answers every path of the part alike, there or not, for whoever is not
# let in.
#
#     use SitePaths::Wall, under: "/admin", allow: ->(env) { staff?(env) }
#
# Whether a deployment keeps its part is asked from outside by the one
# check there is, `site-paths-check` of the package `site-paths` at npm,
# which asks a site written in anything.
module SitePaths
end

require_relative "site_paths/version"
require_relative "site_paths/paths"
require_relative "site_paths/part"
require_relative "site_paths/wall"
