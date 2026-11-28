# frozen_string_literal: true

module SitePaths
  # The part of a site that a wall keeps.
  class Part
    # `under` is the start of the part: the path itself and everything
    # below it, however a request spells it; `/` is the whole of a site.
    # `match` is a pattern for the paths that are kept, in its place,
    # tried on every place a path stands at, in its plain form.
    def initialize(under: nil, match: nil)
      raise ArgumentError, "a wall keeps what is under a path, or what fits a pattern" if under.nil? == match.nil?
      # A setting that was read from nowhere is an empty one, and would
      # keep the whole of a site.
      raise ArgumentError, "the start of a wall's part names nothing: the whole of a site is `/`" if under && under.to_s.strip.empty?

      @base = under && Paths.read(under.to_s).plain.chomp("/")
      # A pattern of the owner's is taken as it is, with the time it is
      # given: a copy of one has no such limit.
      @pattern = match.is_a?(String) ? Regexp.new(match) : match
    end

    # Whether a request is in the part: its path stands there at some
    # point, in some spelling of it, or is deeper than a path is read.
    # Mostly the spellings are one, and it is read once.
    def covers?(spellings)
      spellings.uniq.any? do |spelled|
        read = Paths.read(spelled)
        read.deep || read.stood.any? { |place| holds?(place) }
      end
    end

    private

    def holds?(place)
      return place == @base || place.start_with?("#{@base}/") unless @pattern

      @pattern.match?(place)
    rescue Regexp::TimeoutError
      # A pattern that was given no more time says neither that the
      # place fits nor that it does not, and the place is kept.
      true
    end
  end
end
