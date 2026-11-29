# frozen_string_literal: true

# What the small sites answer each kind of caller with: at a route of
# the staff's, and at an order, of which each of two customers has one.
module Who
  # An order of each customer's: whose it is, and what its page says.
  ORDERS = { "17" => ["customer", "A-1042"], "18" => ["another", "B-2001"] }.freeze
  # Numbers that no order has.
  NO_ORDERS = ["/orders/990001", "/orders/990002"].freeze
  # Single orders, and not the list at /orders.
  SINGLE_ORDERS = %r{\A/orders/[^/]+\z}

  # The status of the answer: rows for the staff, and no for anybody
  # else, signed in or not.
  def self.status_for(who)
    { "staff" => 200, "customer" => 403, "another" => 403 }.fetch(who, 401)
  end

  # What an order's page answers, or nothing where no order has the
  # number. The weak spot of the small sites: it asks whether somebody
  # is signed in, and not whose the order is.
  def self.order_for(who, number)
    return nil unless ORDERS.key?(number)

    who ? [200, "order #{ORDERS[number][1]}"] : [401, "sign in"]
  end

  # The site's rule for a single order: its owner reads it, and the
  # staff. It says yes only to a path as the order's route reads it, so
  # that any other spelling of one is kept from everybody.
  def self.may_read?(who, path)
    number = path[%r{\A/orders/(\d+)\z}, 1]
    !number.nil? && ORDERS.key?(number) && ["staff", ORDERS[number][0]].include?(who)
  end
end
