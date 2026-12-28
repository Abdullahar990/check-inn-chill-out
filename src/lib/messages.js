// What the visitor reads for every code the server can answer with. Each says what happened and what to do next.
import { plainDate, plainTime } from './view.js';

export const MESSAGES = {
  bad_request: () => 'That request was not complete. Reload the page and try again.',
  signed_out: () => 'Your demo account has ended. Start a new one, and your dates are kept.',
  not_found: () => 'There is no booking with this reference in your account.',
  bad_dates: ({ first }) => `Choose a stay of 1 to 14 nights${first ? `, starting ${plainDate(first)} or later` : ''}.`,
  no_hotel: () => 'This hotel is no longer here. Choose another one.',
  not_bookable: () => 'This hotel is not taking bookings right now. Choose another one.',
  price_changed: () => 'The price has changed since you opened this page. Check the new total before you pay.',
  limit: () => 'You have 5 bookings, the most a demo account can hold. Cancel one first.',
  too_many: () => 'This demo account has started 15 bookings, which is the limit. Start a new demo account to go on.',
  already_booked: () => 'You have already booked this stay. It is in your trips.',
  last_room_held: ({ free_at }) => `Someone is paying for the last room. It may be free again at ${plainTime(free_at)}.`,
  sold_out: () => 'These dates have just sold out.',
  hold_over: () => 'Your hold on the room has ended and nothing was charged. Try again with the same dates.',
  demo_offered: () => 'Test payments are not available right now, so this is a demo payment. No card is needed.',
  card_needed: () => 'Test payments work again, so this booking is paid on the test page of Stripe. Check it and press Pay.',
  try_later: () => 'This is taking longer than it should. Wait a moment and try again. You will not be charged twice.',
  started: () => 'The check-in day has come, so this stay can no longer be cancelled or refunded.',
  asleep: () => 'The database is not answering, so nothing was changed. Try again in a moment.',
  offline: () => 'The connection broke, so we do not know if this worked. Try again: you will not get a second booking or be charged twice.',
  unknown: () => 'Something went wrong on our side. Try again: you will not be charged twice.',
};

export const messageFor = (answer) => {
  const text = (MESSAGES[answer.code] ?? MESSAGES.unknown)(answer);
  return answer.id && (!MESSAGES[answer.code] || answer.code === 'unknown') ? `${text} If it happens again, note this number: ${answer.id}.` : text;
};
