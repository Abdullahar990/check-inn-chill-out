-- Holds, payments and refunds. Additive: the page that is live while this is applied keeps working.
-- The next migration takes away what only that old page needs.

alter table checkinn.hotels add column bookable boolean not null default true;
grant update (bookable) on checkinn.hotels to authenticated;
-- The names go to Stripe. The older check does not count spaces at the ends.
alter table checkinn.hotels add constraint short_name check (char_length(name) <= 80 and char_length(location) <= 80);
-- Counted here, because deleted hotels take their bookings along.
alter table checkinn.profiles add column holds_started integer not null default 0;

create function checkinn.new_ref() returns text
language sql volatile set search_path = '' as $$
  select upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
$$;

alter table checkinn.bookings
  add column ref text not null unique default checkinn.new_ref(),
  add column payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'paid', 'simulated', 'refund_pending', 'refunded', 'refund_failed')),
  add column amount_cents integer not null generated always as (total_usd * 100) stored,
  add column currency text not null default 'usd' check (currency = 'usd'),
  add column hold_expires_at timestamptz,
  add column idempotency_key uuid,
  add column stripe_session_id text unique,
  add column stripe_url text,
  add column stripe_payment_intent text,
  add column stripe_refund_id text,
  add column refund_attempt integer not null default 0,
  add column stripe_asked_at timestamptz,
  add column stripe_asks integer not null default 0,
  drop constraint bookings_status_check,
  add constraint bookings_status_check check (status in ('held', 'confirmed', 'expired', 'cancelled')),
  add constraint held_until check (status <> 'held' or hold_expires_at is not null),
  add constraint one_booking_per_key unique (guest_id, idempotency_key),
  drop constraint no_double_booking,
  -- The database itself refuses two stays that overlap in one room, paid for or still being paid.
  add constraint no_double_booking exclude using gist
    (room_id with =, daterange(check_in, check_out) with &&) where (status in ('held', 'confirmed'));
update checkinn.bookings set payment_status = 'simulated';
create unique index one_hold_per_guest on checkinn.bookings (guest_id) where status = 'held';
create index on checkinn.bookings (hold_expires_at) where status = 'held';

-- The browser reads bookings, but never Stripe's ids, the payment link or the key.
revoke select on checkinn.bookings from authenticated;
grant select (id, ref, room_id, guest_id, guest_name, check_in, check_out, total_usd, currency, status,
  payment_status, hold_expires_at, created_at) on checkinn.bookings to authenticated;

-- Until the next migration the old page may still cancel, but never a stay with real test money in it.
drop policy "guests cancel own bookings" on checkinn.bookings;
create policy "guests cancel own bookings" on checkinn.bookings for update to authenticated
  using (guest_id = (select auth.uid()) and payment_status = 'simulated')
  with check (guest_id = (select auth.uid()) and status = 'cancelled');

create table checkinn.stripe_events (
  id text primary key,
  created_at timestamptz not null default now()
);
-- One row: until when Stripe is left alone after it failed, and how many payment pages were made in these three days.
-- A sandbox allows 1,000 requests in three days, and one booking takes about four.
create table checkinn.payment_state (
  only_row boolean primary key default true check (only_row),
  stripe_down_until timestamptz not null default '-infinity',
  pages_since timestamptz not null default now(),
  pages integer not null default 0
);
insert into checkinn.payment_state default values;
alter table checkinn.stripe_events enable row level security;
alter table checkinn.payment_state enable row level security;

create function checkinn.utc_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'UTC')::date $$;

-- ---------- What everybody may ask ----------

create or replace function checkinn.rooms_free(p_hotel bigint, p_in date, p_out date) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from checkinn.rooms r join checkinn.hotels h on h.id = r.hotel_id
  where h.id = p_hotel and h.bookable and (h.listed or h.owner_id = auth.uid()) and p_out > p_in
    and not exists (select 1 from checkinn.bookings b where b.room_id = r.id
      and (b.status = 'confirmed' or (b.status = 'held' and b.hold_expires_at > now()))
      and daterange(b.check_in, b.check_out) && daterange(p_in, p_out));
$$;

create function checkinn.availability(p_in date, p_out date) returns table (hotel_id bigint, free integer)
language sql stable security definer set search_path = '' as $$
  select h.id, checkinn.rooms_free(h.id, p_in, p_out) from checkinn.hotels h
  where h.listed or h.owner_id = auth.uid();
$$;

-- When the first room could come free again: every stay in its way is only a hold. Null when none could.
create function checkinn.next_release(p_hotel bigint, p_in date, p_out date) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select min(x.free_at) from (
    select max(b.hold_expires_at) free_at from checkinn.rooms r join checkinn.bookings b on b.room_id = r.id
    where r.hotel_id = p_hotel and b.status in ('held', 'confirmed')
      and daterange(b.check_in, b.check_out) && daterange(p_in, p_out)
    group by r.id having bool_and(b.status = 'held')) x;
$$;
create function checkinn.held_until(p_hotel bigint, p_in date, p_out date) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select checkinn.next_release(h.id, p_in, p_out) from checkinn.hotels h
  where h.id = p_hotel and p_out > p_in and (h.listed or h.owner_id = auth.uid());
$$;

-- The nights without a free room, for the calendar. At most 100 nights a call.
create function checkinn.sold_out_nights(p_hotel bigint, p_from date, p_to date) returns setof date
language sql stable security definer set search_path = '' as $$
  select d::date from generate_series(case when isfinite(p_from) then p_from end, case when isfinite(p_to) then least(p_to, p_from + 100) end, interval '1 day') d
  where isfinite(p_from) and isfinite(p_to) and checkinn.rooms_free(p_hotel, d::date, d::date + 1) = 0;
$$;

-- Up to three stays of the same length that are free, nearest first.
create function checkinn.free_near(p_hotel bigint, p_in date, p_out date) returns setof date
language sql stable security definer set search_path = '' as $$
  select p_in + k from generate_series(-30, 30) k
  where k <> 0 and p_out - p_in between 1 and 14
    and p_in + k between checkinn.utc_today() and checkinn.utc_today() + 365
    and checkinn.rooms_free(p_hotel, p_in + k, p_out + k) > 0
  order by abs(k), k limit 3;
$$;

-- ---------- What only the server may do ----------

-- What the server needs to know about a booking. `action` is the work that is still open at Stripe.
create function checkinn.booking_json(b checkinn.bookings) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(b) - 'idempotency_key' || jsonb_build_object(
    'hotel_id', h.id, 'hotel_name', h.name, 'room_number', r.number,
    'action', case when b.payment_status = 'refund_pending' and b.stripe_refund_id is null then 'refund' else 'none' end)
  from checkinn.rooms r join checkinn.hotels h on h.id = r.hotel_id where r.id = b.room_id;
$$;

-- Skips rows that another request is working on: that request decides about them.
create function checkinn.expire_holds(p_hotel bigint default null, p_guest uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  update checkinn.bookings set status = 'expired' where id in (
    select b.id from checkinn.bookings b join checkinn.rooms r on r.id = b.room_id
    where b.status = 'held' and b.hold_expires_at <= clock_timestamp()
      and ((p_hotel is null and p_guest is null) or r.hotel_id = p_hotel or b.guest_id = p_guest)
    for update of b skip locked);
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Every answer has a `code`; 'held' and 'confirmed' come with the booking.
-- Locks go guest, hotel, booking, in every function, so two requests cannot wait for each other.
create function checkinn.hold_room(p_guest uuid, p_hotel bigint, p_in date, p_out date, p_expected integer, p_key uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_name text; h checkinn.hotels; b checkinn.bookings; v_hotel bigint; v_room bigint; v_total integer; v_free timestamptz;
  v_today date := checkinn.utc_today();
begin
  -- Parallel requests of one guest wait here, so the key and the limits hold.
  select username into v_name from checkinn.profiles where id = p_guest for no key update;
  if v_name is null then return jsonb_build_object('code', 'signed_out'); end if;

  select * into b from checkinn.bookings where guest_id = p_guest and idempotency_key = p_key;
  if found then
    select hotel_id into v_hotel from checkinn.rooms where id = b.room_id;
    if v_hotel = p_hotel and b.check_in = p_in and b.check_out = p_out and (b.status = 'confirmed'
       or (b.status = 'held' and b.hold_expires_at > clock_timestamp() and b.total_usd = p_expected)) then
      return jsonb_build_object('code', b.status, 'booking', checkinn.booking_json(b));
    end if;
    return jsonb_build_object('code', 'key_used');
  end if;

  if p_in is null or p_out is null or p_in < v_today or p_out <= p_in or p_out - p_in > 14 or p_in > v_today + 365 then
    return jsonb_build_object('code', 'bad_dates', 'first', v_today);
  end if;
  -- Requests for one hotel take turns, and its price cannot change in between.
  select * into h from checkinn.hotels
    where id = p_hotel and (listed or owner_id = p_guest) for no key update;
  if h.id is null then return jsonb_build_object('code', 'no_hotel'); end if;
  if not h.bookable then return jsonb_build_object('code', 'not_bookable'); end if;

  perform checkinn.expire_holds(p_hotel, p_guest);

  select x.* into b from checkinn.bookings x join checkinn.rooms r on r.id = x.room_id
    where x.guest_id = p_guest and x.status = 'confirmed' and r.hotel_id = p_hotel and x.check_in = p_in and x.check_out = p_out limit 1;
  if found then return jsonb_build_object('code', 'already_booked', 'ref', b.ref); end if;

  v_total := h.price_usd * (p_out - p_in);
  select * into b from checkinn.bookings where guest_id = p_guest and status = 'held';
  if found then
    select hotel_id into v_hotel from checkinn.rooms where id = b.room_id;
    -- The same stay from a second tab is the same booking.
    if v_hotel = p_hotel and b.check_in = p_in and b.check_out = p_out and b.total_usd = p_expected then
      return jsonb_build_object('code', 'held', 'booking', checkinn.booking_json(b));
    end if;
    return jsonb_build_object('code', 'other_hold', 'booking', checkinn.booking_json(b));
  end if;

  if v_total is distinct from p_expected then
    return jsonb_build_object('code', 'price_changed', 'total', v_total);
  end if;
  if (select count(*) from checkinn.bookings where guest_id = p_guest and status = 'confirmed') >= 5 then
    return jsonb_build_object('code', 'limit');
  end if;
  -- Every try can cost requests at Stripe, which are counted.
  if (select holds_started from checkinn.profiles where id = p_guest) >= 15 then
    return jsonb_build_object('code', 'too_many');
  end if;

  for v_room in select id from checkinn.rooms where hotel_id = p_hotel order by number loop
    begin
      insert into checkinn.bookings (room_id, guest_id, guest_name, check_in, check_out, total_usd, status, hold_expires_at, idempotency_key)
        values (v_room, p_guest, v_name, p_in, p_out, v_total, 'held', clock_timestamp() + interval '35 minutes', p_key)
        returning * into b;
      update checkinn.profiles set holds_started = holds_started + 1 where id = p_guest;
      return jsonb_build_object('code', 'held', 'booking', checkinn.booking_json(b));
    exception when exclusion_violation then
      null; -- taken for these dates, try the next room
    end;
  end loop;

  v_free := checkinn.next_release(p_hotel, p_in, p_out);
  return case when v_free is null then jsonb_build_object('code', 'sold_out')
    else jsonb_build_object('code', 'last_room_held', 'free_at', v_free) end;
end $$;

create function checkinn.get_booking(p_guest uuid, p_ref text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select checkinn.booking_json(b) from checkinn.bookings b where b.ref = p_ref and b.guest_id = p_guest;
$$;

-- False when the hold is over: the server then closes the session it has just made.
create function checkinn.attach_session(p_ref text, p_session text, p_url text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update checkinn.bookings set stripe_session_id = p_session, stripe_url = p_url
    where ref = p_ref and status = 'held' and (stripe_session_id is null or stripe_session_id = p_session);
  if not found then return false; end if;
  update checkinn.payment_state set pages = case when pages_since < now() - interval '3 days' then 1 else pages + 1 end,
    pages_since = case when pages_since < now() - interval '3 days' then now() else pages_since end
    where only_row;
  return true;
end $$;

-- May the server ask Stripe about this booking? Not more often than every three seconds, and 40 times in all.
create function checkinn.ask_stripe(p_ref text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update checkinn.bookings set stripe_asked_at = clock_timestamp(), stripe_asks = stripe_asks + 1
    where ref = p_ref and stripe_asks < 40 and (stripe_asked_at is null or stripe_asked_at < clock_timestamp() - interval '3 seconds');
  return found;
end $$;

-- One refund that is still open and was not looked at for five minutes, so refunds do not depend on their guest coming back.
create function checkinn.next_refund() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b checkinn.bookings;
begin
  update checkinn.bookings set stripe_asked_at = clock_timestamp(), stripe_asks = stripe_asks + 1 where id = (
    select id from checkinn.bookings where stripe_asks < 40 and stripe_asked_at < clock_timestamp() - interval '5 minutes'
      and (payment_status = 'refund_pending' or (payment_status = 'refund_failed' and refund_attempt < 5))
    order by stripe_asked_at limit 1 for update skip locked)
    returning * into b;
  return case when b.id is not null then checkinn.booking_json(b) end;
end $$;

-- Frees the room at once. A hold that never got a payment page leaves no trace, so its key can be used again.
create function checkinn.release_hold(p_guest uuid, p_ref text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  delete from checkinn.bookings where ref = p_ref and guest_id = p_guest and status = 'held' and stripe_session_id is null;
  update checkinn.bookings set status = 'cancelled' where ref = p_ref and guest_id = p_guest and status = 'held';
  return checkinn.get_booking(p_guest, p_ref);
end $$;

create function checkinn.confirm_demo(p_guest uuid, p_ref text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  update checkinn.bookings set status = 'confirmed', payment_status = 'simulated'
    where ref = p_ref and guest_id = p_guest and status = 'held' and stripe_session_id is null
      and hold_expires_at > clock_timestamp();
  return checkinn.get_booking(p_guest, p_ref);
end $$;

-- Money has arrived. The webhook (with an event id) and the return page both come here, in any order and any number of times.
create function checkinn.settle_payment(p_event text, p_ref text, p_session text, p_intent text, p_amount integer, p_currency text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_hotel bigint; b checkinn.bookings; v_room bigint; v_new boolean := true;
begin
  select r.hotel_id into v_hotel from checkinn.bookings x join checkinn.rooms r on r.id = x.room_id where x.ref = p_ref;
  perform 1 from checkinn.hotels where id = v_hotel for no key update;
  select * into b from checkinn.bookings where ref = p_ref for update;
  if p_event is not null then
    insert into checkinn.stripe_events (id) values (p_event) on conflict do nothing;
    v_new := found;
  end if;
  -- The account was deleted, or this is not the payment that was asked for. The money goes back.
  if b.id is null then return jsonb_build_object('code', 'no_booking', 'action', 'refund_intent'); end if;
  if b.stripe_session_id is distinct from p_session or b.amount_cents is distinct from p_amount or b.currency is distinct from p_currency then
    return jsonb_build_object('code', 'mismatch', 'action', 'refund_intent');
  end if;

  if v_new and b.payment_status = 'unpaid' then
    if b.status = 'held' then
      update checkinn.bookings set status = 'confirmed', payment_status = 'paid', stripe_payment_intent = p_intent
        where id = b.id returning * into b;
    else
      -- Too late, or already given up. A stay whose hold ran out gets a free room if there is one.
      if b.status = 'expired' then
        perform checkinn.expire_holds(v_hotel);
        for v_room in select id from checkinn.rooms where hotel_id = v_hotel order by (id = b.room_id) desc, number loop
          begin
            update checkinn.bookings set room_id = v_room, status = 'confirmed', payment_status = 'paid', stripe_payment_intent = p_intent
              where id = b.id returning * into b;
            exit;
          exception when exclusion_violation then
            null;
          end;
        end loop;
      end if;
      if b.status <> 'confirmed' then
        update checkinn.bookings set payment_status = 'refund_pending', stripe_payment_intent = p_intent, refund_attempt = 1, stripe_asked_at = clock_timestamp()
          where id = b.id returning * into b;
      end if;
    end if;
  end if;
  return jsonb_build_object('code', b.status, 'booking', checkinn.booking_json(b), 'action', checkinn.booking_json(b) ->> 'action');
end $$;

-- Stripe closed the payment page without a payment. Without its address nobody asks Stripe about it again.
create function checkinn.session_expired(p_event text, p_ref text, p_session text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_event is not null then
    insert into checkinn.stripe_events (id) values (p_event) on conflict do nothing;
    if not found then return; end if;
  end if;
  update checkinn.bookings set status = case when status = 'held' then 'expired' else status end, stripe_url = null
    where ref = p_ref and stripe_session_id = p_session and payment_status = 'unpaid';
end $$;

-- Full refund until the day before check-in; from the check-in day on a stay cannot be cancelled. Days are UTC.
-- Asked again, it only repeats a refund that has not worked yet.
create function checkinn.cancel_booking(p_guest uuid, p_ref text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b checkinn.bookings;
begin
  select * into b from checkinn.bookings where ref = p_ref and guest_id = p_guest for update;
  if not found then return jsonb_build_object('code', 'not_found'); end if;
  if b.status = 'confirmed' then
    if checkinn.utc_today() >= b.check_in then return jsonb_build_object('code', 'started'); end if;
    update checkinn.bookings set status = 'cancelled',
        payment_status = case when payment_status = 'paid' then 'refund_pending' else payment_status end,
        refund_attempt = case when payment_status = 'paid' then 1 else 0 end, stripe_asked_at = clock_timestamp()
      where id = b.id returning * into b;
  elsif b.payment_status = 'refund_failed' and b.refund_attempt < 5 then
    update checkinn.bookings set payment_status = 'refund_pending', stripe_refund_id = null, refund_attempt = refund_attempt + 1
      where id = b.id returning * into b;
  end if;
  return jsonb_build_object('code', b.status, 'booking', checkinn.booking_json(b));
end $$;

-- News about a refund. An answer about an earlier try, or one that goes back from final to pending, changes nothing.
create function checkinn.refund_result(p_event text, p_ref text, p_attempt integer, p_refund text, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_event is not null then
    insert into checkinn.stripe_events (id) values (p_event) on conflict do nothing;
    if not found then return; end if;
  end if;
  update checkinn.bookings set stripe_refund_id = p_refund, payment_status = case
      when p_status = 'succeeded' then 'refunded' when p_status in ('failed', 'canceled') then 'refund_failed' else 'refund_pending' end
    where ref = p_ref and refund_attempt = p_attempt and (payment_status = 'refund_pending'
      or (payment_status = 'refunded' and p_status in ('failed', 'canceled')));
end $$;

create function checkinn.stripe_down() returns boolean
language sql stable security definer set search_path = '' as $$
  select stripe_down_until > now() or (pages >= 200 and pages_since > now() - interval '3 days') from checkinn.payment_state;
$$;
create function checkinn.report_stripe_down() returns void
language sql security definer set search_path = '' as $$
  update checkinn.payment_state set stripe_down_until = now() + interval '10 minutes' where only_row; -- Supabase wants a WHERE
$$;

-- The one door for the app's server. It opens with a random key of its own, of which only the hash is kept here, so the
-- server needs no key that could read the other demos in this project. Everything behind it is closed to the browser.
-- The key is set by hand, never in a file:  npm run server-key
create table checkinn.server_key (
  only_row boolean primary key default true check (only_row),
  hash bytea not null
);
alter table checkinn.server_key enable row level security;

create function checkinn.server(p_key text, p_call text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from checkinn.server_key where hash = sha256(convert_to(p_key, 'UTF8'))) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  case p_call
    when 'hold_room' then return checkinn.hold_room((p ->> 'guest')::uuid, (p ->> 'hotel')::bigint, (p ->> 'in')::date,
      (p ->> 'out')::date, (p ->> 'total')::integer, (p ->> 'key')::uuid);
    when 'get_booking' then return checkinn.get_booking((p ->> 'guest')::uuid, p ->> 'ref');
    when 'attach_session' then return to_jsonb(checkinn.attach_session(p ->> 'ref', p ->> 'session', p ->> 'url'));
    when 'ask_stripe' then return to_jsonb(checkinn.ask_stripe(p ->> 'ref'));
    when 'next_refund' then return checkinn.next_refund();
    when 'release_hold' then return checkinn.release_hold((p ->> 'guest')::uuid, p ->> 'ref');
    when 'confirm_demo' then return checkinn.confirm_demo((p ->> 'guest')::uuid, p ->> 'ref');
    when 'settle_payment' then return checkinn.settle_payment(p ->> 'event', p ->> 'ref', p ->> 'session', p ->> 'intent',
      (p ->> 'amount')::integer, p ->> 'currency');
    when 'session_expired' then perform checkinn.session_expired(p ->> 'event', p ->> 'ref', p ->> 'session');
    when 'cancel_booking' then return checkinn.cancel_booking((p ->> 'guest')::uuid, p ->> 'ref');
    when 'refund_result' then perform checkinn.refund_result(p ->> 'event', p ->> 'ref', (p ->> 'attempt')::integer, p ->> 'refund', p ->> 'status');
    when 'stripe_down' then return to_jsonb(checkinn.stripe_down());
    when 'report_stripe_down' then perform checkinn.report_stripe_down();
    else raise exception 'No such call.' using errcode = '42883';
  end case;
  return null;
end $$;

-- ---------- Owners ----------

-- A stay with money in it, being paid, or still to come is not deleted with its hotel.
-- When the whole account is deleted its profile is already gone, and the hotel goes too.
create function checkinn.guard_hotel_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from checkinn.profiles where id = old.owner_id) then return old; end if;
  perform 1 from checkinn.hotels where id = old.id for update;
  if exists (select 1 from checkinn.bookings b join checkinn.rooms r on r.id = b.room_id where r.hotel_id = old.id
      and (b.payment_status in ('paid', 'refund_pending', 'refund_failed')
        or (b.status = 'held' and b.hold_expires_at > now())
        or (b.status = 'confirmed' and b.guest_id is not null and b.check_out > checkinn.utc_today()))) then
    raise exception 'This hotel has stays that are paid or still to come, so it cannot be deleted. Stop taking bookings instead.'
      using errcode = 'P0001', detail = 'has_stays';
  end if;
  return old;
end $$;
create trigger guard_hotel_delete before delete on checkinn.hotels
  for each row execute function checkinn.guard_hotel_delete();

-- As before; the sample stay is marked as a simulated payment.
create or replace function checkinn.create_profile(p_username text, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_hotel bigint;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  insert into checkinn.profiles (id, username, role)
    values (auth.uid(), btrim(p_username), p_role) on conflict (id) do nothing;
  if not found or p_role <> 'owner' then return; end if;
  insert into checkinn.hotels (owner_id, name, location, category, price_usd, room_count, facilities, image)
    values (auth.uid(), 'Sample Garden Inn', 'Lahore, Pakistan', 'pool', 65, 3,
            array['wifi', 'food'], '/pool-night.png') returning id into v_hotel;
  insert into checkinn.bookings (room_id, guest_name, check_in, check_out, total_usd, payment_status)
    select id, 'Sample guest', current_date + 3, current_date + 5, 130, 'simulated'
    from checkinn.rooms where hotel_id = v_hotel and number = 1;
end $$;

-- For the old page only, until the next migration. Unchanged but for the payment state.
create or replace function checkinn.book_hotel(p_hotel bigint, p_in date, p_out date) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_name text; v_price integer; v_room bigint; v_id bigint;
begin
  select username into v_name from checkinn.profiles where id = auth.uid() for no key update;
  if v_name is null then raise exception 'Sign in to book.' using errcode = '42501'; end if;
  select price_usd into v_price from checkinn.hotels
    where id = p_hotel and (listed or owner_id = auth.uid());
  if v_price is null then raise exception 'This hotel is not available.' using errcode = 'P0001'; end if;
  if p_in is null or p_out is null or p_in < current_date or p_out <= p_in
     or p_out - p_in > 14 or p_in > current_date + 365 then
    raise exception 'Choose a stay of 1 to 14 nights, starting today or later.' using errcode = 'P0001';
  end if;
  if (select count(*) from checkinn.bookings where guest_id = auth.uid() and status = 'confirmed') >= 5 then
    raise exception 'You can hold up to 5 bookings in this demo. Cancel one first.' using errcode = 'P0001';
  end if;
  for v_room in select id from checkinn.rooms where hotel_id = p_hotel order by number loop
    begin
      insert into checkinn.bookings (room_id, guest_id, guest_name, check_in, check_out, total_usd, payment_status)
        values (v_room, auth.uid(), v_name, p_in, p_out, v_price * (p_out - p_in), 'simulated') returning id into v_id;
      return v_id;
    exception when exclusion_violation then
      null; -- taken for these dates, try the next room
    end;
  end loop;
  raise exception 'No rooms left for these dates.' using errcode = 'P0001';
end $$;

revoke execute on all functions in schema checkinn from public, anon, authenticated;
grant execute on function checkinn.rooms_free(bigint, date, date), checkinn.availability(date, date),
  checkinn.sold_out_nights(bigint, date, date), checkinn.free_near(bigint, date, date),
  checkinn.held_until(bigint, date, date) to anon, authenticated;
grant execute on function checkinn.create_profile(text, text), checkinn.book_hotel(bigint, date, date) to authenticated;
grant execute on function checkinn.server(text, text, jsonb) to anon, authenticated;

-- The backup for holds nobody comes back to. A new hold also clears the old ones of its hotel first.
select cron.schedule('checkinn-expire-holds', '*/5 * * * *', 'select checkinn.expire_holds()');
