// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

const indexHtml = fs.readFileSync(path.resolve('html/index.html'), 'utf8');
const bodyMatch = indexHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
const APP_MARKUP = bodyMatch[1].replace(/<script[\s\S]*?<\/script>/gi, '');

async function waitForOptions() {
    await vi.waitFor(() => {
        expect(document.querySelectorAll('#timezone-listbox .timezone-option').length).toBeGreaterThan(0);
    });
}

beforeAll(async () => {
    const backing = new Map();
    vi.stubGlobal('localStorage', {
        getItem: key => (backing.has(key) ? backing.get(key) : null),
        setItem: (key, value) => backing.set(key, String(value)),
        removeItem: key => backing.delete(key),
        clear: () => backing.clear()
    });

    window.matchMedia = vi.fn().mockReturnValue({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn()
    });

    document.documentElement.dataset.size = 'small';
    document.body.innerHTML = APP_MARKUP;

    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 6, 15, 10, 30, 45, 0));

    await import('../html/script.js');
});

afterAll(() => {
    vi.useRealTimers();
});

describe('initial render & lazy boot', () => {
    it('renders local time as static H:MM: + SS spans without eager timezone population', () => {
        const hourMinute = document.querySelector('#time .time-numbers .hour-minute');
        const seconds = document.querySelector('#time .time-numbers .seconds');
        expect(hourMinute.textContent).toMatch(/^\d{1,2}:\d{2}:$/);
        expect(seconds.textContent).toBe('45');
        // Lazy boot: listbox is empty until user opens the timezone picker.
        expect(document.querySelectorAll('#timezone-listbox li').length).toBe(0);
    });

    it('renders full local date and inline AM/PM indicator', () => {
        expect(document.getElementById('date').textContent).toMatch(/\w+, \w+ \d{1,2}, \d{4}/);
        expect(document.getElementById('local-ampm').textContent).toMatch(/^(AM|PM)$/);
    });

    it('starts in single-clock mode with the second clock hidden', () => {
        expect(document.getElementById('clock-container').classList.contains('single-clock')).toBe(true);
        expect(document.getElementById('timezone-clock').classList.contains('hidden')).toBe(true);
    });
});

describe('ticking & background tab pause', () => {
    it('advances seconds on the next aligned tick', () => {
        vi.advanceTimersByTime(1000);
        expect(document.querySelector('#time .seconds').textContent).toBe('46');
    });

    it('pauses ticking when tab is hidden and re-syncs immediately when visible', () => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true });
        document.dispatchEvent(new Event('visibilitychange'));

        vi.advanceTimersByTime(5000);
        // Should stay frozen at 46 while hidden
        expect(document.querySelector('#time .seconds').textContent).toBe('46');

        Object.defineProperty(document, 'hidden', { configurable: true, value: false });
        document.dispatchEvent(new Event('visibilitychange'));
        // Immediately catches up to 51
        expect(document.querySelector('#time .seconds').textContent).toBe('51');
    });
});

describe('searchable timezone picker & in-place switching', () => {
    it('lazily loads DST-sorted timezones, filters by query, and selects via Enter', async () => {
        const addBtn = document.getElementById('add-timezone');
        addBtn.click();
        await waitForOptions();

        const picker = document.getElementById('timezone-picker');
        const search = document.getElementById('timezone-search');
        expect(picker.classList.contains('hidden')).toBe(false);
        expect(addBtn.getAttribute('aria-expanded')).toBe('true');
        expect(document.activeElement).toBe(search);

        const allOptions = [...document.querySelectorAll('#timezone-listbox .timezone-option')];
        expect(allOptions.length).toBeGreaterThanOrEqual(55);
        const london = allOptions.find(o => o.dataset.value === 'Europe/London');
        expect(london.textContent).toContain('UTC+1');

        // Filter to Mumbai
        search.value = 'mumbai';
        search.dispatchEvent(new Event('input', { bubbles: true }));
        const filtered = document.querySelectorAll('#timezone-listbox .timezone-option');
        expect(filtered.length).toBe(1);
        expect(filtered[0].dataset.value).toBe('Asia/Kolkata');

        // Press Enter to select
        search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await Promise.resolve();

        expect(document.getElementById('clock-container').classList.contains('dual-clock')).toBe(true);
        expect(document.getElementById('timezone-clock').classList.contains('hidden')).toBe(false);
        expect(document.getElementById('timezone-label').textContent).toBe('Mumbai');
        expect(document.getElementById('timezone-delta').textContent.length).toBeGreaterThan(0);
        expect(localStorage.getItem('selectedTimezone')).toBe('Asia/Kolkata');
        expect(localStorage.getItem('selectedTimezoneCity')).toBe('Mumbai');
        expect(picker.classList.contains('hidden')).toBe(true);
        expect(document.activeElement).toBe(addBtn);
    });

    it('switches the second timezone directly in-place by clicking the city label', async () => {
        const cityBtn = document.getElementById('timezone-label');
        cityBtn.click();
        await waitForOptions();

        const search = document.getElementById('timezone-search');
        search.value = 'tokyo';
        search.dispatchEvent(new Event('input', { bubbles: true }));
        const tokyoOption = document.querySelector('#timezone-listbox .timezone-option[data-value="Asia/Tokyo"]');
        expect(tokyoOption).not.toBeNull();

        tokyoOption.click();
        await Promise.resolve();

        expect(document.getElementById('timezone-label').textContent).toBe('Tokyo');
        expect(localStorage.getItem('selectedTimezone')).toBe('Asia/Tokyo');
    });

    it('closes the picker on Escape and removes the second clock cleanly', async () => {
        document.getElementById('add-timezone').click();
        await waitForOptions();
        expect(document.getElementById('timezone-picker').classList.contains('hidden')).toBe(false);

        document.getElementById('timezone-search').dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
        );
        expect(document.getElementById('timezone-picker').classList.contains('hidden')).toBe(true);

        document.getElementById('remove-timezone').click();
        expect(document.getElementById('clock-container').classList.contains('single-clock')).toBe(true);
        expect(document.getElementById('timezone-clock').classList.contains('hidden')).toBe(true);
        expect(localStorage.getItem('selectedTimezone')).toBeNull();
    });
});

describe('format, theme, size, and Zen mode controls', () => {
    it('toggles 24-hour mode and hides AM/PM indicator', () => {
        const formatBtn = document.getElementById('format-toggle');
        formatBtn.click();
        expect(formatBtn.textContent).toBe('24h');
        expect(formatBtn.getAttribute('aria-pressed')).toBe('true');
        expect(document.getElementById('local-ampm').classList.contains('hidden')).toBe(true);
        expect(localStorage.getItem('use24Hour')).toBe('true');

        // Toggle back via T keyboard shortcut
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true }));
        expect(formatBtn.textContent).toBe('12h');
        expect(document.getElementById('local-ampm').classList.contains('hidden')).toBe(false);
    });

    it('toggles dark mode and persists the choice', () => {
        document.getElementById('toggle').click();
        expect(document.documentElement.classList.contains('dark-mode')).toBe(true);
        expect(localStorage.getItem('darkMode')).toBe('true');
        expect(document.getElementById('toggle').textContent).toContain('Light');
    });

    it('updates data-size and aria-pressed on size buttons and shortcuts', () => {
        document.getElementById('size-medium').click();
        expect(document.documentElement.dataset.size).toBe('medium');
        expect(document.getElementById('size-medium').getAttribute('aria-pressed')).toBe('true');
        expect(document.getElementById('size-small').getAttribute('aria-pressed')).toBe('false');
        expect(localStorage.getItem('clockSize')).toBe('medium');

        document.dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true }));
        expect(document.documentElement.dataset.size).toBe('large');
    });

    it('enters Zen mode via button/shortcut and exits via Escape', () => {
        document.getElementById('zen-toggle').click();
        expect(document.body.classList.contains('zen-mode')).toBe(true);
        expect(document.getElementById('zen-exit').classList.contains('hidden')).toBe(false);

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(document.body.classList.contains('zen-mode')).toBe(false);
        expect(document.getElementById('zen-exit').classList.contains('hidden')).toBe(true);
    });
});
