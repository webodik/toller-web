# frozen_string_literal: true

# What a route of the staff's answers each kind of caller with.
module Who
  # The status of the answer: rows for the staff, and no for anybody
  # else, signed in or not.
  def self.status_for(who)
    { "staff" => 200, "customer" => 403 }.fetch(who, 401)
  end
end
