-- Check INN demo backend. Everything lives in its own schema because the
-- Supabase project is shared with other portfolio demos.
create extension if not exists btree_gist with schema extensions;
create extension if not exists pg_cron;

create schema if not exists checkinn;
revoke all on schema checkinn from public;
grant usage on schema checkinn to anon, authenticated;

create table checkinn.profiles (
  id uuid primary key references auth.users on delete cascade,
  username text not null check (char_length(btrim(username)) between 3 and 40),
  role text not null check (role in ('guest', 'owner')),
  created_at timestamptz not null default now()
);

create table checkinn.hotels (
  id bigint generated always as identity primary key,
  owner_id uuid default auth.uid() references checkinn.profiles on delete cascade,
  -- Only seeded hotels are listed. Hotels added by visitors stay private to them,
  -- so nobody can publish content on a public demo.
  listed boolean not null default false,
  name text not null check (char_length(btrim(name)) between 3 and 80),
  location text not null check (char_length(btrim(location)) between 3 and 80),
  category text not null default 'house'
    check (category in ('house', 'beach', 'pool', 'hiking', 'landmark', 'deals', 'food', 'bed')),
  price_usd integer not null check (price_usd between 1 and 10000),
  room_count integer not null check (room_count between 1 and 50),
  facilities text[] not null default '{}'
    check (facilities <@ array['wifi', 'spa', 'food', 'telephone', 'gym', 'kitchen']),
  image text not null default '/Capetown.png'
    check (image in ('/Capetown.png', '/Saopaulo.png', '/Paris.png', '/pool-night.png')),
  created_at timestamptz not null default now()
);
create index on checkinn.hotels (owner_id);

create table checkinn.rooms (
  id bigint generated always as identity primary key,
  hotel_id bigint not null references checkinn.hotels on delete cascade,
  number integer not null,
  unique (hotel_id, number)
);

create table checkinn.bookings (
  id bigint generated always as identity primary key,
  room_id bigint not null references checkinn.rooms on delete cascade,
  guest_id uuid references checkinn.profiles on delete cascade,
  guest_name text not null,
  check_in date not null,
  check_out date not null,
  total_usd integer not null check (total_usd > 0),
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  created_at timestamptz not null default now(),
  check (check_out > check_in),
  -- The database itself refuses two confirmed stays that overlap in one room.
  constraint no_double_booking exclude using gist
    (room_id with =, daterange(check_in, check_out) with &&) where (status = 'confirmed')
);
create index on checkinn.bookings (guest_id);

alter table checkinn.profiles enable row level security;
alter table checkinn.hotels enable row level security;
alter table checkinn.rooms enable row level security;
alter table checkinn.bookings enable row level security;

create policy "read own profile" on checkinn.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy "rename self" on checkinn.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "read listed hotels" on checkinn.hotels for select to anon, authenticated
  using (listed);
create policy "read own hotels" on checkinn.hotels for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "owners add hotels" on checkinn.hotels for insert to authenticated
  with check (owner_id = (select auth.uid()) and not listed and exists (
    select 1 from checkinn.profiles p where p.id = (select auth.uid()) and p.role = 'owner'));
create policy "owners edit own hotels" on checkinn.hotels for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()) and not listed);
create policy "owners delete own hotels" on checkinn.hotels for delete to authenticated
  using (owner_id = (select auth.uid()));

create policy "read rooms of visible hotels" on checkinn.rooms for select to anon, authenticated
  using (exists (select 1 from checkinn.hotels h where h.id = hotel_id));

create policy "guests read own bookings" on checkinn.bookings for select to authenticated
  using (guest_id = (select auth.uid()));
create policy "owners read bookings of own hotels" on checkinn.bookings for select to authenticated
  using (exists (select 1 from checkinn.rooms r join checkinn.hotels h on h.id = r.hotel_id
                 where r.id = room_id and h.owner_id = (select auth.uid())));
create policy "guests cancel own bookings" on checkinn.bookings for update to authenticated
  using (guest_id = (select auth.uid()))
  with check (guest_id = (select auth.uid()) and status = 'cancelled');

grant select on checkinn.hotels, checkinn.rooms to anon, authenticated;
grant select on checkinn.profiles, checkinn.bookings to authenticated;
grant update (username) on checkinn.profiles to authenticated;
grant insert (name, location, category, price_usd, room_count, facilities, image),
      update (name, location, category, price_usd, facilities, image),
      delete on checkinn.hotels to authenticated;
grant update (status) on checkinn.bookings to authenticated;

create function checkinn.add_rooms() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.owner_id is not null
     and (select count(*) from checkinn.hotels where owner_id = new.owner_id) > 10 then
    raise exception 'You can add up to 10 hotels in this demo.' using errcode = 'P0001';
  end if;
  insert into checkinn.rooms (hotel_id, number)
    select new.id, n from generate_series(1, new.room_count) n;
  return null;
end $$;
create trigger add_rooms after insert on checkinn.hotels
  for each row execute function checkinn.add_rooms();

-- Called once after sign-up. An owner also gets a sample hotel with one stay to look at.
create function checkinn.create_profile(p_username text, p_role text) returns void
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
  insert into checkinn.bookings (room_id, guest_name, check_in, check_out, total_usd)
    select id, 'Sample guest', current_date + 3, current_date + 5, 130
    from checkinn.rooms where hotel_id = v_hotel and number = 1;
end $$;

create function checkinn.rooms_free(p_hotel bigint, p_in date, p_out date) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from checkinn.rooms r join checkinn.hotels h on h.id = r.hotel_id
  where h.id = p_hotel and (h.listed or h.owner_id = auth.uid()) and p_out > p_in
    and not exists (select 1 from checkinn.bookings b where b.room_id = r.id
      and b.status = 'confirmed' and daterange(b.check_in, b.check_out) && daterange(p_in, p_out));
$$;

create function checkinn.book_hotel(p_hotel bigint, p_in date, p_out date) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_name text; v_price integer; v_room bigint; v_id bigint;
begin
  select username into v_name from checkinn.profiles where id = auth.uid();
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
      insert into checkinn.bookings (room_id, guest_id, guest_name, check_in, check_out, total_usd)
        values (v_room, auth.uid(), v_name, p_in, p_out, v_price * (p_out - p_in)) returning id into v_id;
      return v_id;
    exception when exclusion_violation then
      null; -- taken for these dates, try the next room
    end;
  end loop;
  raise exception 'No rooms left for these dates.' using errcode = 'P0001';
end $$;

revoke execute on all functions in schema checkinn from public, anon, authenticated;
grant execute on function checkinn.rooms_free(bigint, date, date) to anon, authenticated;
grant execute on function checkinn.create_profile(text, text),
  checkinn.book_hotel(bigint, date, date) to authenticated;

insert into checkinn.hotels (owner_id, listed, name, location, category, price_usd, room_count, facilities, image) values
  (null, true, 'Table View House', 'Cape Town, South Africa', 'house', 113, 4, '{food,wifi,telephone}', '/Capetown.png'),
  (null, true, 'Paulista Rooms', 'Sao Paulo, Brazil', 'landmark', 80, 5, '{wifi,gym}', '/Saopaulo.png'),
  (null, true, 'Rive Studio', 'Paris, France', 'deals', 52, 2, '{wifi,kitchen}', '/Paris.png'),
  (null, true, 'Atlantic Shore Inn', 'Cape Town, South Africa', 'beach', 140, 6, '{food,wifi,spa}', '/Capetown.png'),
  (null, true, 'Night Pool Hotel', 'Sao Paulo, Brazil', 'pool', 95, 3, '{wifi,spa,gym}', '/pool-night.png'),
  (null, true, 'Trailhead Lodge', 'Cape Town, South Africa', 'hiking', 74, 3, '{food,kitchen}', '/Capetown.png'),
  (null, true, 'Canal Kitchen Stay', 'Paris, France', 'food', 88, 3, '{food,kitchen,wifi}', '/Paris.png'),
  (null, true, 'Quiet Corner Hotel', 'Sao Paulo, Brazil', 'bed', 60, 4, '{wifi,telephone}', '/Saopaulo.png');

-- Visitor accounts of every demo in this project are deleted after a day, with their data.
select cron.schedule('delete-demo-visitors', '17 * * * *',
  $$delete from auth.users where created_at < now() - interval '24 hours'$$);
