import { describe, it, expect } from 'vitest';
import {
    formatClockParts,
    formatDateString,
    getOffsetLabel,
    getRelativeTimeDelta,
    getTimeZoneOffsetMinutes,
    isValidTimeZone
} from '../html/clock-core.js';
import { timeZones } from '../html/timezones.js';

describe('isValidTimeZone', () => {
    it('accepts valid IANA identifiers and rejects invalid values', () => {
        expect(isValidTimeZone('UTC')).toBe(true);
        expect(isValidTimeZone('America/New_York')).toBe(true);
        expect(isValidTimeZone('Asia/Kolkata')).toBe(true);
        expect(isValidTimeZone('Not/AZone')).toBe(false);
        expect(isValidTimeZone('')).toBe(false);
        expect(isValidTimeZone(null)).toBe(false);
        expect(isValidTimeZone(undefined)).toBe(false);
    });
});

describe('formatClockParts (12-hour)', () => {
    it('formats midnight as 12 AM', () => {
        const date = new Date(Date.UTC(2026, 6, 15, 0, 0, 0));
        const parts = formatClockParts(date, 'UTC');
        expect(parts).toEqual({ hours: '12', minutes: '00', seconds: '00', ampm: 'AM' });
    });

    it('formats noon as 12 PM', () => {
        const date = new Date(Date.UTC(2026, 6, 15, 12, 0, 0));
        const parts = formatClockParts(date, 'UTC');
        expect(parts.hours).toBe('12');
        expect(parts.ampm).toBe('PM');
    });

    it('formats 23:05:07 as 11 PM with zero-padded minutes/seconds', () => {
        const date = new Date(Date.UTC(2026, 6, 15, 23, 5, 7));
        const parts = formatClockParts(date, 'UTC');
        expect(parts).toEqual({ hours: '11', minutes: '05', seconds: '07', ampm: 'PM' });
    });

    it('handles US spring-forward DST boundary accurately', () => {
        // 2026-03-08 06:59:59Z -> 01:59:59 AM EST (UTC-5)
        const before = new Date(Date.UTC(2026, 2, 8, 6, 59, 59));
        // 2026-03-08 07:00:00Z -> 03:00:00 AM EDT (UTC-4)
        const after = new Date(Date.UTC(2026, 2, 8, 7, 0, 0));

        expect(formatClockParts(before, 'America/New_York')).toEqual({
            hours: '1', minutes: '59', seconds: '59', ampm: 'AM'
        });
        expect(formatClockParts(after, 'America/New_York')).toEqual({
            hours: '3', minutes: '00', seconds: '00', ampm: 'AM'
        });
    });
});

describe('formatClockParts (24-hour)', () => {
    it('formats midnight, noon, and evening with zero-padded 24h hours and empty ampm', () => {
        expect(formatClockParts(new Date(Date.UTC(2026, 6, 15, 0, 5, 9)), 'UTC', true)).toEqual({
            hours: '00', minutes: '05', seconds: '09', ampm: ''
        });
        expect(formatClockParts(new Date(Date.UTC(2026, 6, 15, 12, 0, 0)), 'UTC', true)).toEqual({
            hours: '12', minutes: '00', seconds: '00', ampm: ''
        });
        expect(formatClockParts(new Date(Date.UTC(2026, 6, 15, 23, 5, 7)), 'UTC', true)).toEqual({
            hours: '23', minutes: '05', seconds: '07', ampm: ''
        });
    });
});

describe('formatDateString', () => {
    it('formats a full weekday/month/day/year string', () => {
        const date = new Date(Date.UTC(2026, 6, 15, 12, 0, 0));
        expect(formatDateString(date, 'UTC')).toBe('Wednesday, July 15, 2026');
    });

    it('reflects calendar date rollovers across timezones', () => {
        const date = new Date(Date.UTC(2026, 6, 15, 22, 0, 0));
        expect(formatDateString(date, 'Asia/Tokyo')).toBe('Thursday, July 16, 2026');
        expect(formatDateString(date, 'Pacific/Honolulu')).toBe('Wednesday, July 15, 2026');
    });
});

describe('getOffsetLabel & getTimeZoneOffsetMinutes', () => {
    const winter = new Date(Date.UTC(2026, 0, 15, 12, 0, 0));
    const summer = new Date(Date.UTC(2026, 6, 15, 12, 0, 0));

    it('returns UTC+0 for London in winter (no DST)', () => {
        expect(getOffsetLabel('Europe/London', winter)).toBe('UTC+0');
        expect(getTimeZoneOffsetMinutes('Europe/London', winter)).toBe(0);
    });

    it('returns UTC+1 for London in summer (BST/DST)', () => {
        expect(getOffsetLabel('Europe/London', summer)).toBe('UTC+1');
        expect(getTimeZoneOffsetMinutes('Europe/London', summer)).toBe(60);
    });

    it('returns UTC-7 for Phoenix in both winter and summer (no DST)', () => {
        expect(getOffsetLabel('America/Phoenix', winter)).toBe('UTC-7');
        expect(getOffsetLabel('America/Phoenix', summer)).toBe('UTC-7');
    });

    it('handles half-hour and 45-minute offsets', () => {
        expect(getOffsetLabel('Asia/Kolkata', winter)).toBe('UTC+5:30');
        expect(getOffsetLabel('Asia/Kolkata', summer)).toBe('UTC+5:30');
        expect(getOffsetLabel('Asia/Kathmandu', summer)).toBe('UTC+5:45');
    });
});

describe('getRelativeTimeDelta', () => {
    it('computes offset difference and label consistently against local timezone', () => {
        const date = new Date(Date.UTC(2026, 6, 15, 12, 0, 0));
        const delta = getRelativeTimeDelta(date, 'Asia/Kolkata');
        const expectedDiff = 330 - (-date.getTimezoneOffset());
        expect(delta.offsetDiffMinutes).toBe(expectedDiff);
        expect(typeof delta.label).toBe('string');
        expect(delta.label.length).toBeGreaterThan(0);
    });

    it('labels ±1 day rollovers as Tomorrow / Yesterday and 0 diff as Same time', () => {
        // 2026-07-15T20:00Z -> UTC is Jul 15, Tokyo (+9) is Jul 16 (+1), Honolulu (-10) is Jul 15 (0)
        const evening = new Date(Date.UTC(2026, 6, 15, 20, 0, 0));
        expect(getRelativeTimeDelta(evening, 'Asia/Tokyo', 'UTC')).toEqual({
            offsetDiffMinutes: 540,
            dayDiff: 1,
            label: '+9h · Tomorrow'
        });
        // 2026-07-15T04:00Z -> UTC is Jul 15, Honolulu (-10) is Jul 14 (-1)
        const earlyMorning = new Date(Date.UTC(2026, 6, 15, 4, 0, 0));
        expect(getRelativeTimeDelta(earlyMorning, 'Pacific/Honolulu', 'UTC')).toEqual({
            offsetDiffMinutes: -600,
            dayDiff: -1,
            label: '-10h · Yesterday'
        });
        expect(getRelativeTimeDelta(evening, 'UTC', 'UTC')).toEqual({
            offsetDiffMinutes: 0,
            dayDiff: 0,
            label: 'Same time'
        });
    });

    it('labels ±2 day dateline spans as "2 days ahead" and "2 days behind"', () => {
        // 2026-12-16T10:30Z -> Pago Pago (UTC-11) is Dec 15 23:30, Kiritimati (UTC+14) is Dec 17 00:30
        const dateline = new Date(Date.UTC(2026, 11, 16, 10, 30, 0));
        expect(getRelativeTimeDelta(dateline, 'Pacific/Kiritimati', 'Pacific/Pago_Pago')).toEqual({
            offsetDiffMinutes: 1500,
            dayDiff: 2,
            label: '+25h · 2 days ahead'
        });
        expect(getRelativeTimeDelta(dateline, 'Pacific/Pago_Pago', 'Pacific/Kiritimati')).toEqual({
            offsetDiffMinutes: -1500,
            dayDiff: -2,
            label: '-25h · 2 days behind'
        });
    });
});

describe('timeZones data', () => {
    it('has entries with valid IANA ids and non-empty city names', () => {
        expect(timeZones.length).toBeGreaterThanOrEqual(55);
        for (const { value, city } of timeZones) {
            expect(typeof city).toBe('string');
            expect(city.length).toBeGreaterThan(0);
            expect(() => new Intl.DateTimeFormat('en-US', { timeZone: value })).not.toThrow();
        }
    });

    it('does not contain the deprecated Asia/Rangoon id', () => {
        expect(timeZones.some(tz => tz.value === 'Asia/Rangoon')).toBe(false);
        expect(timeZones.some(tz => tz.value === 'Asia/Yangon')).toBe(true);
    });
});
