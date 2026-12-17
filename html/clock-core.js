export const PAD2 = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

const WEEKDAYS = [
    'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'
];
const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
];

// 15-minute UTC bucket cache: every current IANA UTC offset is a multiple of
// 15 minutes and DST transitions occur on a local hour or quarter-hour, so each
// transition falls exactly on a 15-minute UTC boundary (the start of a bucket).
const BUCKET_MS = 900_000;
const offsetFormatters = new Map();
const offsetCache = new Map();

function getPartsFormatter(timeZone) {
    let formatter = offsetFormatters.get(timeZone);
    if (!formatter) {
        formatter = new Intl.DateTimeFormat('en-US', {
            timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hourCycle: 'h23'
        });
        offsetFormatters.set(timeZone, formatter);
    }
    return formatter;
}

/**
 * Return true if the given string is a valid IANA timezone identifier supported by Intl.
 * Also warms the cached parts formatter for valid zones.
 * @param {unknown} timeZone
 * @returns {boolean}
 */
export function isValidTimeZone(timeZone) {
    if (typeof timeZone !== 'string' || !timeZone) return false;
    if (timeZone === 'UTC' || timeZone === 'Etc/UTC') return true;
    try {
        getPartsFormatter(timeZone);
        return true;
    } catch {
        return false;
    }
}

/**
 * Return a timezone's UTC offset in minutes at the given instant (positive east of UTC).
 * @param {string} timeZone - IANA identifier
 * @param {Date|number} [date=Date.now()]
 * @returns {number}
 */
export function getTimeZoneOffsetMinutes(timeZone, date = Date.now()) {
    if (timeZone === 'UTC' || timeZone === 'Etc/UTC') return 0;

    const ms = typeof date === 'number' ? date : date.getTime();
    const bucket = Math.floor(ms / BUCKET_MS);
    const cached = offsetCache.get(timeZone);
    if (cached && cached.bucket === bucket) {
        return cached.offsetMin;
    }

    const parts = getPartsFormatter(timeZone).formatToParts(ms);
    let year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0;

    for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        switch (p.type) {
            case 'year': year = +p.value; break;
            case 'month': month = +p.value; break;
            case 'day': day = +p.value; break;
            case 'hour': hour = +p.value; break;
            case 'minute': minute = +p.value; break;
            case 'second': second = +p.value; break;
        }
    }

    const tzAsUtc = Date.UTC(year, month - 1, day, hour === 24 ? 0 : hour, minute, second);
    const secEpoch = Math.floor(ms / 1000) * 1000;
    const offsetMin = Math.round((tzAsUtc - secEpoch) / 60_000);

    offsetCache.set(timeZone, { bucket, offsetMin });
    return offsetMin;
}

/**
 * Format a Date into clock parts for local time or an IANA timezone.
 * @param {Date} date
 * @param {string} [timeZone]
 * @param {boolean} [use24Hour=false]
 * @returns {{hours: string, minutes: string, seconds: string, ampm: string}}
 */
export function formatClockParts(date, timeZone, use24Hour = false) {
    let h24, min, sec;

    if (!timeZone) {
        h24 = date.getHours();
        min = date.getMinutes();
        sec = date.getSeconds();
    } else {
        const ms = date.getTime();
        const shifted = new Date(ms + getTimeZoneOffsetMinutes(timeZone, ms) * 60_000);
        h24 = shifted.getUTCHours();
        min = shifted.getUTCMinutes();
        sec = shifted.getUTCSeconds();
    }

    return {
        hours: use24Hour ? PAD2[h24] : String((h24 % 12) || 12),
        minutes: PAD2[min],
        seconds: PAD2[sec],
        ampm: use24Hour ? '' : (h24 >= 12 ? 'PM' : 'AM')
    };
}

/**
 * Format a Date into "Weekday, Month Day, Year" for local time or an IANA timezone.
 * @param {Date} date
 * @param {string} [timeZone]
 * @returns {string}
 */
export function formatDateString(date, timeZone) {
    if (!timeZone) {
        return `${WEEKDAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
    }
    const ms = date.getTime();
    const shifted = new Date(ms + getTimeZoneOffsetMinutes(timeZone, ms) * 60_000);
    return `${WEEKDAYS[shifted.getUTCDay()]}, ${MONTHS[shifted.getUTCMonth()]} ${shifted.getUTCDate()}, ${shifted.getUTCFullYear()}`;
}

/**
 * Compute a DST-correct UTC offset label (e.g. "UTC+0", "UTC+1", "UTC-7", "UTC+5:30").
 * @param {string} timeZone
 * @param {Date|number} [date=Date.now()]
 * @returns {string}
 */
export function getOffsetLabel(timeZone, date = Date.now()) {
    const offsetMin = getTimeZoneOffsetMinutes(timeZone, date);
    if (offsetMin === 0) return 'UTC+0';

    const sign = offsetMin > 0 ? '+' : '-';
    const abs = Math.abs(offsetMin);
    const hours = Math.floor(abs / 60);
    const mins = abs % 60;
    return mins ? `UTC${sign}${hours}:${PAD2[mins]}` : `UTC${sign}${hours}`;
}

/**
 * Compute relative time difference and calendar day badge between a target timezone
 * and a base timezone (defaults to the machine's local timezone).
 * @param {Date} date
 * @param {string} timeZone
 * @param {string} [baseTimeZone] - Optional IANA id for the reference clock
 * @returns {{offsetDiffMinutes: number, dayDiff: number, label: string}}
 */
export function getRelativeTimeDelta(date, timeZone, baseTimeZone) {
    const ms = date.getTime();
    let baseOffsetMin, baseDay;

    if (baseTimeZone) {
        baseOffsetMin = getTimeZoneOffsetMinutes(baseTimeZone, ms);
        const baseShifted = new Date(ms + baseOffsetMin * 60_000);
        baseDay = Math.floor(Date.UTC(baseShifted.getUTCFullYear(), baseShifted.getUTCMonth(), baseShifted.getUTCDate()) / 86_400_000);
    } else {
        baseOffsetMin = -date.getTimezoneOffset();
        baseDay = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
    }

    const tzOffsetMin = getTimeZoneOffsetMinutes(timeZone, ms);
    const diffMin = tzOffsetMin - baseOffsetMin;

    const shifted = new Date(ms + tzOffsetMin * 60_000);
    const tzDay = Math.floor(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) / 86_400_000);
    const dayDiff = tzDay - baseDay;

    let deltaText;
    if (diffMin === 0) {
        deltaText = 'Same time';
    } else {
        const sign = diffMin > 0 ? '+' : '-';
        const abs = Math.abs(diffMin);
        const hours = Math.floor(abs / 60);
        const mins = abs % 60;
        if (hours && mins) deltaText = `${sign}${hours}h ${mins}m`;
        else if (hours) deltaText = `${sign}${hours}h`;
        else deltaText = `${sign}${mins}m`;
    }

    let dayLabel = '';
    if (dayDiff === 1) dayLabel = 'Tomorrow';
    else if (dayDiff === -1) dayLabel = 'Yesterday';
    else if (dayDiff > 1) dayLabel = `${dayDiff} days ahead`;
    else if (dayDiff < -1) dayLabel = `${Math.abs(dayDiff)} days behind`;

    const label = dayLabel ? `${deltaText} · ${dayLabel}` : deltaText;

    return { offsetDiffMinutes: diffMin, dayDiff, label };
}
