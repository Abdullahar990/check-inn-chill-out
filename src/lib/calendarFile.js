// An .ics file for a stay, as whole days.
import { addDays } from './dates.js';

const escape = (text) => text.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
const compact = (iso) => iso.replaceAll('-', '');

// Lines are at most 75 bytes. A longer one goes on in the next line, after a space.
function fold(line) {
  let out = '', size = 0;
  for (const char of line) {
    const bytes = new TextEncoder().encode(char).length;
    if (size + bytes > 75) { out += '\r\n '; size = 1; }
    out += char;
    size += bytes;
  }
  return out;
}

export const stayFile = ({ ref, name, in: from, out: to }, now = new Date()) => [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Check INN demo//EN', 'BEGIN:VEVENT',
  `UID:${ref}@check-inn-demo`, `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, '')}`,
  `DTSTART;VALUE=DATE:${compact(from)}`, `DTEND;VALUE=DATE:${compact(addDays(to, 1))}`,
  `SUMMARY:${escape(`Stay at ${name}`)}`, `DESCRIPTION:${escape(`Booking ${ref}. Portfolio demo: the hotel is made up.`)}`,
  'END:VEVENT', 'END:VCALENDAR', '',
].map(fold).join('\r\n');
