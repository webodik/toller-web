# frozen_string_literal: true

module SitePaths
  # The part of a site that a wall keeps.
  class Part
    # Seconds a pattern is given for a path where it is given none of its
    # own: a path it runs out of time on is kept.
    PATIENCE = 1.0

    # `under` is the start of the part: the path itself and everything
    # below it, however a request spells it; `/` is the whole of a site.
    # `match` is a pattern for the paths that are kept, in its place,
    # tried on every place a path stands at, in its plain form and in
    # either case.
    def initialize(under: nil, match: nil)
      raise ArgumentError, "a wall keeps what is under a path, or what fits a pattern" if under.nil? == match.nil?
      # A setting that was read from nowhere is an empty one, and would
      # keep the whole of a site.
      raise ArgumentError, "the start of a wall's part names nothing: the whole of a site is `/`" if under && under.to_s.strip.empty?

      @base = under && Paths.read(under.to_s).plain.chomp("/")
      @below = "#{@base}/"
      @with_a_format = "#{@base}."
      @pattern = match && pattern_of(match)
    end

    # Whether a request is in the part: its path stands there at some
    # point, in some spelling of it, or is deeper than a path is read.
    # Mostly the spellings are one, and it is read once.
    def covers?(spellings)
      spellings.uniq.any? do |spelled|
        read = Paths.read(spelled, whole: false)
        read.deep || read.stood.any? { |place| holds?(place) }
      end
    end

    private

    # A pattern of the owner's, with a time it may take.
    def pattern_of(match)
      raise ArgumentError, "the pattern of a wall is a Regexp, or the text of one" unless match.is_a?(Regexp) || match.is_a?(String)

      source = match.is_a?(Regexp) ? match.source : match
      # An empty pattern fits every path, and is what a setting that was
      # read from nowhere gives.
      raise ArgumentError, "the pattern of a wall names nothing: the whole of a site is `under: \"/\"`" if source.strip.empty?
      # A path is read in small letters, so a pattern is tried in
      # either case: one with a capital would fit nothing as it is
      # written, and its wall would keep nothing.
      options = (match.is_a?(Regexp) ? match.options : 0) | Regexp::IGNORECASE
      # A pattern's own time stands, and so does every pattern's where
      # the site has set one: a pattern with neither is given a second.
      own = match.timeout if match.is_a?(Regexp)
      Regexp.new(source, options, timeout: own || (Regexp.timeout ? nil : PATIENCE))
    end

    def holds?(place)
      return @pattern.match?(place) if @pattern
      return true if place == @base || place.start_with?(@below)
      return false unless place.start_with?(@with_a_format)

      # The start of the part with the name of a format after it is the
      # route at the start of the part to a framework that takes such a
      # name after any route, as Rails takes /admin.json for /admin.
      format = place[@with_a_format.length..]
      !format.empty? && !format.match?(%r{[./]})
    rescue Regexp::TimeoutError
      # A pattern that was given no more time says neither that the
      # place fits nor that it does not, and the place is kept.
      true
    end
  end
end
