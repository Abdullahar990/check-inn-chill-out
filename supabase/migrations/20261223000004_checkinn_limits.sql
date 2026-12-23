-- Make the per-visitor limits hold under parallel requests.
create or replace function checkinn.book_hotel(p_hotel bigint, p_in date, p_out date) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_name text; v_price integer; v_room bigint; v_id bigint;
begin
  -- The row lock makes parallel requests of one guest wait, so the limit below holds.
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
      insert into checkinn.bookings (room_id, guest_id, guest_name, check_in, check_out, total_usd)
        values (v_room, auth.uid(), v_name, p_in, p_out, v_price * (p_out - p_in)) returning id into v_id;
      return v_id;
    exception when exclusion_violation then
      null; -- taken for these dates, try the next room
    end;
  end loop;
  raise exception 'No rooms left for these dates.' using errcode = 'P0001';
end $$;

create or replace function checkinn.add_rooms() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from checkinn.profiles where id = new.owner_id for no key update;
  if new.owner_id is not null
     and (select count(*) from checkinn.hotels where owner_id = new.owner_id) > 10 then
    raise exception 'You can add up to 10 hotels in this demo.' using errcode = 'P0001';
  end if;
  insert into checkinn.rooms (hotel_id, number)
    select new.id, n from generate_series(1, new.room_count) n;
  return null;
end $$;

-- Demo visitors are deleted after a day, with their data. Only anonymous accounts, never real ones.
-- The project is shared by several demos, so each repo schedules the same job under the same name.
create extension if not exists pg_cron;
select cron.schedule('delete-demo-visitors', '17 * * * *',
  $$delete from auth.users where is_anonymous and created_at < now() - interval '24 hours'$$);
