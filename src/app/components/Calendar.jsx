'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MAX_NIGHTS, addDays, firstNight, isDate, nights } from '../../lib/dates';
import { plainDate, plainNights } from '../../lib/view';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const NONE = new Set();
const monthOf = (iso) => `${iso.slice(0, 7)}-01`;
const nextMonth = (first, by) => { const [y, m] = first.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 10); };
const weekday = (iso) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday is 0
// Put together here, because browsers place the comma differently.
const monthYear = (iso) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
const fullDay = (iso) => `${DAYS[weekday(iso)]} ${Number(iso.slice(8))} ${monthYear(iso)}`;

// One month at a time. The first press is the check-in day, the second the check-out day.
// `soldOut` holds the nights without a free room; `onMonth` is told which month is shown.
export default function Calendar({ checkIn, checkOut, onChange, soldOut = NONE, onMonth }) {
    const first = firstNight(), last = addDays(first, 365);
    const start = isDate(checkIn) ? checkIn : '';
    const end = start && isDate(checkOut) && checkOut > start ? checkOut : '';
    const [month, setMonth] = useState(() => monthOf(start || first));
    const [at, setAt] = useState(start || first); // the day that Tab reaches
    const grid = useRef(null), move = useRef(false);
    const title = useId();

    const go = (day) => {
        const to = day < first ? first : day > addDays(last, MAX_NIGHTS) ? addDays(last, MAX_NIGHTS) : day;
        setAt(to);
        if (monthOf(to) !== month) { setMonth(monthOf(to)); onMonth?.(monthOf(to)); }
        return to;
    };
    const turn = (by) => go(nextMonth(month, by));
    // The keyboard takes the focus along, also into a month that was not on screen.
    useEffect(() => {
        if (move.current) grid.current.querySelector('[tabindex="0"]')?.focus();
        move.current = false;
    }, [at]);

    const canStart = (day) => day >= first && day <= last && !soldOut.has(day);
    // Every night of the stay must have a room; the day of leaving may be sold out.
    const canEnd = (day) => {
        if (!start || end || day <= start || nights(start, day) > MAX_NIGHTS) return false;
        for (let night = start; night < day; night = addDays(night, 1)) if (soldOut.has(night)) return false;
        return true;
    };
    const pick = (day) => {
        setAt(day);
        if (canEnd(day)) onChange(start, day);
        else if (canStart(day)) onChange(day, '');
    };

    const keys = (e) => {
        const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday(at), End: 6 - weekday(at) };
        const to = e.key in steps ? addDays(at, steps[e.key]) : e.key === 'PageUp' ? nextMonth(month, -1) : e.key === 'PageDown' ? nextMonth(month, 1) : '';
        if (!to) return;
        e.preventDefault();
        move.current = go(to) !== at;
    };

    const days = [];
    for (let day = month; monthOf(day) === month; day = addDays(day, 1)) days.push(day);
    const cells = [...Array(weekday(month)).fill(null), ...days];
    while (cells.length % 7) cells.push(null);
    const tab = days.includes(at) ? at : days.find((d) => d >= first) ?? days[0];

    const label = (day, open) => fullDay(day)
        + (day === start ? ', first day' : day === end ? ', day you leave' : soldOut.has(day) ? ', sold out' : !open ? ', not available' : '');

    return (
        <div className="calendar">
            <div className="calendar-head">
                <button type="button" className="icon-btn" aria-label="Previous month" disabled={month <= monthOf(first)} onClick={() => turn(-1)}><ChevronLeft className="icon" aria-hidden="true" /></button>
                <strong id={title} aria-live="polite">{monthYear(month)}</strong>
                <button type="button" className="icon-btn" aria-label="Next month" disabled={month >= monthOf(last)} onClick={() => turn(1)}><ChevronRight className="icon" aria-hidden="true" /></button>
            </div>
            <table role="grid" aria-labelledby={title} ref={grid} onKeyDown={keys}>
                <thead><tr>{DAYS.map((d) => <th key={d} scope="col" abbr={d}>{d.slice(0, 2)}</th>)}</tr></thead>
                <tbody>
                    {Array.from({ length: cells.length / 7 }, (_, row) => (
                        <tr key={row}>
                            {cells.slice(row * 7, row * 7 + 7).map((day, i) => {
                                if (!day) return <td key={i} />;
                                const open = canEnd(day) || canStart(day);
                                const inside = end && day > start && day < end;
                                return (
                                    <td key={day} aria-selected={day === start || day === end || !!inside}
                                        className={[day === start && 'start', day === end && 'end', inside && 'inside', !end && 'single'].filter(Boolean).join(' ')}>
                                        <button type="button" tabIndex={day === tab ? 0 : -1} aria-label={label(day, open)} aria-disabled={!open}
                                            className={soldOut.has(day) ? 'sold' : undefined} onClick={() => { if (open) pick(day); else setAt(day); }}>{Number(day.slice(8))}</button>
                                    </td>
                                );
                            })}
                        </tr>
                    ))}
                </tbody>
            </table>
            {soldOut.size > 0 && <p className="legend"><span aria-hidden="true">12</span> sold out</p>}
            <p className="chosen" role="status">
                {!start ? 'Choose your check-in day.'
                    : !end ? <>Check-in {plainDate(start)}. Now choose the day you leave.</>
                        : <>{plainDate(start)} to {plainDate(end)}, <strong>{plainNights(nights(start, end))}</strong></>}
            </p>
            <details className="typed">
                <summary>Type the dates instead</summary>
                <div className="fields">
                    <label>Check-in
                        <input type="date" value={checkIn} min={first} max={last} onChange={(e) => { onChange(e.target.value, checkOut); if (isDate(e.target.value) && e.target.value >= first) go(e.target.value); }} />
                    </label>
                    <label>Check-out
                        <input type="date" value={checkOut} min={addDays(start || first, 1)} max={addDays(start || first, MAX_NIGHTS)} onChange={(e) => onChange(checkIn, e.target.value)} />
                    </label>
                </div>
            </details>
        </div>
    );
}
