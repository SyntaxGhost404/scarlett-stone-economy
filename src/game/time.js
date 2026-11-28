// Calendar math in an IANA time zone. Uses Intl so daylight-saving transitions are handled correctly.

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const formatters = new Map();

function formatter(tz) {
    let f = formatters.get(tz);
    if (!f) {
        f = new Intl.DateTimeFormat('en-US', {
            timeZone: tz,
            hourCycle: 'h23',
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: 'numeric',
            second: 'numeric',
        });
        formatters.set(tz, f);
    }
    return f;
}

/** Local wall-clock parts of `ts` in `tz`. */
export function localParts(ts, tz) {
    const out = {};
    for (const p of formatter(tz).formatToParts(ts)) if (p.type !== 'literal') out[p.type] = Number(p.value);
    return out;
}

/** Offset (ms) of `tz` from UTC at instant `ts`. */
export function offsetAt(ts, tz) {
    const p = localParts(ts, tz);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    return asUtc - (ts - (ts % 1000));
}

/** Days since 1970-01-01 of the *local* calendar date of `ts`. */
export function dayNumber(ts, tz) {
    const p = localParts(ts, tz);
    return Math.floor(Date.UTC(p.year, p.month - 1, p.day) / DAY);
}

/** UTC instant of local midnight at the start of local day `day`. */
export function startOfDay(day, tz) {
    const utcMidnight = day * DAY;
    let guess = utcMidnight - offsetAt(utcMidnight, tz);
    guess = utcMidnight - offsetAt(guess, tz);
    return guess;
}

export const nextDayStart = (ts, tz) => startOfDay(dayNumber(ts, tz) + 1, tz);

/** Monday-based week index (week 0 contains 1970-01-01). */
export const weekNumber = (ts, tz) => Math.floor((dayNumber(ts, tz) + 3) / 7);
export const nextWeekStart = (ts, tz) => startOfDay((weekNumber(ts, tz) + 1) * 7 - 3, tz);

export function monthNumber(ts, tz) {
    const p = localParts(ts, tz);
    return p.year * 12 + (p.month - 1);
}

export function nextMonthStart(ts, tz) {
    const month = monthNumber(ts, tz) + 1;
    const year = Math.floor(month / 12);
    return startOfDay(Math.floor(Date.UTC(year, month % 12, 1) / DAY), tz);
}

/** "YYYY-MM-DD" of the local date of `ts`. */
export function localDateString(ts, tz) {
    const p = localParts(ts, tz);
    return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}
