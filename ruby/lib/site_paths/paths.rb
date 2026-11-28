# frozen_string_literal: true

module SitePaths
  # How a path is read.
  #
  # A wall compares a request's path with the part it keeps. Servers read
  # a path in more than one way, so the path is read as the most forgiving
  # of them would: escapes decoded, a backslash or a doubled slash as one
  # slash, what follows a semicolon in a segment left out, dots resolved,
  # the letters A to Z made small. Some servers take what follows a
  # semicolon for parameters of the segment and find the route without
  # them.
  #
  # The reading is held to two lists that every implementation of it
  # shares, in `vectors` at the top of the repository.
  module Paths
    # The most segments a path is read to. No site has a page deeper, and
    # reading on would cost time that whoever writes a long address
    # decides.
    DEEPEST = 64

    # A path as it was read: its plain form; every place it stands at on
    # the way there, each the plain form of a start of it, and its plain
    # form last; and whether it has more segments than are read. A server
    # that does not resolve dots finds a route by the path as it is
    # written, so /admin/../users stands in /admin to that server though
    # its plain form is /users.
    Reading = Struct.new(:plain, :stood, :deep)

    module_function

    # Reads a path as it was asked for, escapes and all. A wall asks only
    # where a path stands and whether it is deeper than paths are read:
    # with `whole` false its segments are read no further than says that.
    def read(path, whole: true)
      # The path's bytes: an escape is the byte it names. Bytes that are
      # no letter read as the mark for one.
      bytes = path.b.gsub(/%(\h\h)/n) { Regexp.last_match(1).hex.chr }
      merged = bytes.force_encoding(Encoding::UTF_8).scrub("�").tr("\\", "/").downcase(:ascii)
      ends_in_slash = merged.end_with?("/")
      slash = ends_in_slash
      # Where the path stands so far. It is added to as it is, and not
      # written anew at each segment, so that a long path costs no more
      # than its length.
      place = +""
      stood = []
      segments = 0
      merged.scan(%r{[^/]+}) do |segment|
        piece = segment.split(";", 2).first.to_s
        next if piece.empty?

        segments += 1
        break if !whole && segments > DEEPEST

        if [".", ".."].include?(piece)
          place.slice!((place.rindex("/") || 0)..) if piece == ".."
          slash = true
          next
        end
        place << "/" << piece
        stood << place.dup if segments <= DEEPEST
        slash = ends_in_slash
      end
      plain = if place.empty? then "/" elsif slash then "#{place}/" else place.dup end
      stood << plain unless stood.last == plain
      Reading.new(plain, stood, segments > DEEPEST)
    end

    # A path that a server has decoded already, as one that is read once.
    # A percent sign in it is a percent sign that was asked for, and not
    # the start of an escape: reading it as one would decode twice.
    def decoded_once(path)
      path.b.gsub("%", "%25")
    end

    # The path of an address as it was sent, where it has one. A proxy is
    # asked with the whole address; what is no address, as the `*` of
    # OPTIONS, has no path to read.
    def sent(target)
      # As bytes: a server may say that an address is letters where it
      # holds bytes that are none.
      path = target.to_s.b.split("?", 2).first.to_s
      return path if path.start_with?("/")

      after = path.split("://", 2)[1]
      "/#{after.split("/", 2)[1]}" if after
    end
  end

  # A path as the most forgiving server would read it.
  def self.plain(path)
    Paths.read(path).plain
  end
end
