# frozen_string_literal: true

module SitePaths
  # A wall for Rack: Rails, Sinatra and whatever else speaks it.
  #
  #     use SitePaths::Wall, under: "/admin", allow: ->(env) { env["rack.session"]["role"] == "staff" }
  #
  # Put it where it runs after whatever says who is signed in and before
  # the routes are looked up. In Rails that is the end of the middleware:
  # `config.middleware.use SitePaths::Wall, ...`.
  #
  # `under`, or `match` in its place, says which part.
  #
  # `allow` is the site's own decision: called with the request's
  # environment, it answers `true` for a caller who is let in. Anything
  # else, and whatever goes wrong in it, mean that the caller is not;
  # what went wrong is written to the request's error stream. It is not
  # cut short: give what it asks a time of its own to answer in.
  #
  # `missing` answers a caller who is kept out, in place of the wall's
  # own bare 404: a Rack application that answers with the site's page
  # for a path it does not have. It is called with the request's
  # environment as it came, and is not the site: nothing that is kept out
  # is passed on to the site. Where it fails or answers with no response,
  # the bare 404 is answered, and what went wrong is written as for
  # `allow`.
  #
  # `undecided` is for a wall with a pattern: a Rack application that
  # answers where the decision could not be had, since `allow` failed,
  # as a page that says to try again. Left out, such a caller is kept
  # out as one who was not let in, and the owner of a record is answered
  # that it is not there. It tells nothing of what is there only where
  # `allow` fails alike for what is there and what is not. Under a part
  # it would say that the part is kept, and is not taken. Where it fails
  # or answers with no response, the caller is kept out.
  #
  # Whatever answers, the answer says that no cache may keep it.
  class Wall
    # What every answer to a caller who is kept out says of caches,
    # whoever made the answer: no cache between may keep it. It would be
    # given to whoever asks next, the staff among them.
    KEPT_BY_NO_CACHE = "private, no-store"

    # The wall's own answer for a caller who is kept out.
    NOTHING_THERE = "Not Found\n"

    # What a decision is where it could not be had.
    UNDECIDED = Object.new.freeze
    private_constant :UNDECIDED

    def initialize(app, allow:, under: nil, match: nil, missing: nil, undecided: nil)
      raise ArgumentError, "a wall needs the site's own decision of who is let in" unless allow.respond_to?(:call)
      unless missing.nil? || missing.respond_to?(:call)
        raise ArgumentError, "what answers a caller who is kept out is called, and is no path: a wall passes nothing that is kept out on to the site"
      end

      unless undecided.nil? || undecided.respond_to?(:call)
        raise ArgumentError, "what answers where a wall's decision could not be had is called, and is no path"
      end
      if undecided && match.nil?
        raise ArgumentError, "an answer for a decision that could not be had is for a wall with a pattern: under a part it would say that the part is kept"
      end

      @app = app
      @part = Part.new(under: under, match: match)
      @allow = allow
      @missing = missing
      @undecided = undecided
    end

    def call(env)
      return @app.call(env) unless @part.covers?(spellings(env))

      let_in = allows(env)
      return @app.call(env) if true.equal?(let_in)

      # A decision that could not be had is answered by the owner's own
      # answer for that, where there is one and it answers.
      answer = own_answer(env, @undecided, "what answers where a decision could not be had") if UNDECIDED.equal?(let_in)
      status, headers, body = answer || own_answer(env, @missing, "what answers a caller who is kept out") || bare(env)
      # Whoever made the answer, no cache between may keep it.
      [status, headers.merge("cache-control" => KEPT_BY_NO_CACHE), body]
    end

    private

    # A request's path as it was sent, and as the server passes it on. A
    # server passes it on as it was written or decoded once: which,
    # depends on the server. An application that is mounted below another
    # is passed the rest of the path, and its owner may name a part from
    # the top of the site or from where the application is mounted. Each
    # is a reading. They are read as bytes: a server may say of one that
    # it is letters and of another that it is not.
    def spellings(env)
      script = env["SCRIPT_NAME"].to_s.b
      info = env["PATH_INFO"].to_s.b
      passed = script + info
      sent = [env["REQUEST_URI"], env["REQUEST_PATH"]].filter_map { |target| Paths.sent(target) }
      spelled = [passed, Paths.decoded_once(passed), *sent]
      unless script.empty?
        spelled.push(info, Paths.decoded_once(info))
        sent.each { |one| spelled << (one.delete_prefix(script).then { |rest| rest.empty? ? "/" : rest }) if one.start_with?(script) }
      end
      spelled
    end

    # Asks the site's own decision. Only true itself lets a caller in,
    # and nothing that says it is equal to true.
    # Whether the caller is let in: true, false, or that it could not
    # be had.
    def allows(env)
      true.equal?(@allow.call(env))
    rescue StandardError => failed
      report(env, failed)
      UNDECIDED
    end

    # What an application of the owner's answers with, where one is
    # given and it answers as Rack asks: a status, the headers, and a
    # body that is read piece by piece or called. The names of the
    # headers are made small, as Rack asks them to be.
    def own_answer(env, own, what)
      return unless own

      status, headers, body = answer = own.call(env)
      if answer.is_a?(Array) && answer.size == 3 && status.is_a?(Integer) && status >= 100 && (body.respond_to?(:each) || body.respond_to?(:call))
        return [status, headers.to_h.transform_keys { |name| name.to_s.downcase }.except("cache-control"), body]
      end

      body.close if answer.is_a?(Array) && body.respond_to?(:close)
      raise TypeError, "#{what} answered with no response: #{answer.inspect[0, 80]}"
    rescue StandardError => failed
      report(env, failed)
      nil
    end

    def bare(env)
      headers = { "content-type" => "text/plain; charset=utf-8", "content-length" => NOTHING_THERE.bytesize.to_s }
      [404, headers, env["REQUEST_METHOD"] == "HEAD" ? [] : [NOTHING_THERE]]
    end

    # Writes what went wrong in the owner's code where the server writes
    # what goes wrong, so that a mistake there does not keep the staff
    # out unseen. Whatever goes wrong in writing it changes nothing.
    def report(env, failed)
      (env["rack.errors"] || $stderr).puts("A wall went on without its owner's code, which failed: #{failed.class}: #{failed.message} (#{failed.backtrace&.first})")
    rescue StandardError
      nil
    end
  end
end
