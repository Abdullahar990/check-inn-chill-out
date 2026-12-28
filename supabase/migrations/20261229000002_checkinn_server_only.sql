-- Apply after the page that pays through the server is live: the browser can no longer book or cancel by itself.
drop function checkinn.book_hotel(bigint, date, date);
drop policy "guests cancel own bookings" on checkinn.bookings;
revoke update on checkinn.bookings from authenticated;
