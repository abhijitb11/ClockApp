// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

const indexHtml = fs.readFileSync(path.resolve('html/index.html'), 'utf8');
const bodyMatch = indexHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
const APP_MARKUP = bodyMatch[1].replace(/<script[\s\S]*?<\/script>/gi, '');
const headInlineScriptMatch = indexHtml.match(/<head[^>]*>[\s\S]*?<script>([\s\S]*?)<\/script>[\s\S]*?<\/head>/i);
const HEAD_INLINE_SCRIPT = headInlineScriptMatch[1];

function setupDomAndStorage(initialStorage = {}, systemDark = false) {
    const backing = new Map(Object.entries(initialStorage));
    vi.stubGlobal('localStorage', {
        getItem: key => (backing.has(key) ? backing.get(key) : null),
        setItem: (key, value) => backing.set(key, String(value)),
        removeItem: key => backing.delete(key),
        clear: () => backing.clear()
    });

    window.matchMedia = vi.fn().mockReturnValue({
        matches: systemDark,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn()
    });

    document.documentElement.className = '';
    document.documentElement.dataset.size = 'small';
    document.head.innerHTML = '<meta name="theme-color" id="theme-color-meta" content="#ffffff" />';
    document.body.className = '';
    document.body.innerHTML = APP_MARKUP;

    return backing;
}

// jsdom has no layout engine or Web Animations API: fake a clock whose rendered height
// tracks data-size, and record Element.animate calls. With inFlightHeight set, an element
// whose zoom is still running reports that height (its on-screen, transformed size) until
// the animation is cancelled, after which it reports its underlying data-size height.
const ZOOM_HEIGHTS = { small: 100, medium: 150, large: 200 };
function stubZoomEnvironment({ inFlightHeight = null } = {}) {
    const running = new Set();
    const rectSpy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
        const h = inFlightHeight !== null && running.has(this)
            ? inFlightHeight
            : ZOOM_HEIGHTS[document.documentElement.dataset.size];
        return { width: h * 3, height: h, left: 0, top: 0, right: h * 3, bottom: h, x: 0, y: 0 };
    });
    const animations = [];
    const animate = vi.fn(function () {
        const el = this;
        const animation = { cancel: vi.fn(() => running.delete(el)) };
        running.add(el);
        animations.push(animation);
        return animation;
    });
    Element.prototype.animate = animate;
    return {
        animate,
        animations,
        restore() {
            rectSpy.mockRestore();
            delete Element.prototype.animate;
        }
    };
}

async function waitForOptions() {
    await vi.waitFor(() => {
        expect(document.querySelectorAll('#timezone-listbox .timezone-option').length).toBeGreaterThan(0);
    });
}

describe('main app flows', () => {
    beforeAll(async () => {
        setupDomAndStorage();
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 6, 15, 10, 30, 45, 0));
        vi.resetModules();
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
            expect(document.querySelector('#time .seconds').textContent).toBe('46');

            Object.defineProperty(document, 'hidden', { configurable: true, value: false });
            document.dispatchEvent(new Event('visibilitychange'));
            expect(document.querySelector('#time .seconds').textContent).toBe('51');
        });

        it('continues ticking even if a single render throws', () => {
            const origDateNow = Date.now;
            let failedOnce = false;
            const spy = vi.spyOn(Date, 'now').mockImplementation(() => {
                if (!failedOnce) {
                    failedOnce = true;
                    throw new Error('simulated transient tick error');
                }
                return origDateNow();
            });

            // First tick throws inside updateTime(), finally still schedules the next tick.
            expect(() => vi.advanceTimersByTime(1000)).toThrow('simulated transient tick error');
            spy.mockRestore();

            vi.advanceTimersByTime(1000);
            expect(document.querySelector('#time .seconds').textContent).toBe('53');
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

            search.value = 'mumbai';
            search.dispatchEvent(new Event('input', { bubbles: true }));
            const filtered = document.querySelectorAll('#timezone-listbox .timezone-option');
            expect(filtered.length).toBe(1);
            expect(filtered[0].dataset.value).toBe('Asia/Kolkata');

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

        it('exits Zen mode and focuses the visible search input when clicking the city label in Zen', async () => {
            document.getElementById('zen-toggle').click();
            expect(document.body.classList.contains('zen-mode')).toBe(true);

            const cityBtn = document.getElementById('timezone-label');
            cityBtn.click();
            await waitForOptions();

            const picker = document.getElementById('timezone-picker');
            const search = document.getElementById('timezone-search');
            expect(document.body.classList.contains('zen-mode')).toBe(false);
            expect(picker.classList.contains('hidden')).toBe(false);
            expect(document.activeElement).toBe(search);

            // First Escape closes the visible picker and restores focus to the city trigger.
            search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            expect(picker.classList.contains('hidden')).toBe(true);
            expect(document.activeElement).toBe(cityBtn);
        });

        it('updates dates across a midnight rollover', () => {
            vi.setSystemTime(new Date(2026, 6, 15, 23, 59, 59, 0));
            // Trigger visibility resync to render 23:59:59 immediately
            document.dispatchEvent(new Event('visibilitychange'));
            expect(document.getElementById('date').textContent).toBe('Wednesday, July 15, 2026');

            vi.advanceTimersByTime(1000);
            expect(document.getElementById('date').textContent).toBe('Thursday, July 16, 2026');
            expect(document.querySelector('#time .hour-minute').textContent).toBe('12:00:');
            expect(document.querySelector('#time .seconds').textContent).toBe('00');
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

    describe('format, theme, size, Zen mode & WCAG 2.1.4 Shift+ shortcuts', () => {
        it('ignores bare single-character keys without Shift', () => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 't', code: 'KeyT', bubbles: true }));
            expect(document.getElementById('format-toggle').textContent).toBe('12h');
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', bubbles: true }));
            expect(document.body.classList.contains('zen-mode')).toBe(false);
        });

        it('toggles 24-hour mode via click and Shift+T', () => {
            const formatBtn = document.getElementById('format-toggle');
            formatBtn.click();
            expect(formatBtn.textContent).toBe('24h');
            expect(formatBtn.getAttribute('aria-pressed')).toBe('true');
            expect(document.getElementById('local-ampm').classList.contains('hidden')).toBe(true);
            expect(localStorage.getItem('use24Hour')).toBe('true');

            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'T', code: 'KeyT', shiftKey: true, bubbles: true }));
            expect(formatBtn.textContent).toBe('12h');
            expect(document.getElementById('local-ampm').classList.contains('hidden')).toBe(false);
        });

        it('toggles dark mode, persists choice, and syncs theme-color meta', () => {
            const meta = document.getElementById('theme-color-meta');
            expect(meta.content).toBe('#ffffff');

            document.getElementById('toggle').click();
            expect(document.documentElement.classList.contains('dark-mode')).toBe(true);
            expect(localStorage.getItem('darkMode')).toBe('true');
            expect(meta.content).toBe('#111317');
            expect(document.getElementById('toggle').textContent).toContain('Light');
        });

        it('updates data-size and aria-pressed on size buttons and Shift+3 shortcut', () => {
            document.getElementById('size-medium').click();
            expect(document.documentElement.dataset.size).toBe('medium');
            expect(document.getElementById('size-medium').getAttribute('aria-pressed')).toBe('true');
            expect(document.getElementById('size-small').getAttribute('aria-pressed')).toBe('false');
            expect(localStorage.getItem('clockSize')).toBe('medium');

            document.dispatchEvent(new KeyboardEvent('keydown', { key: '#', code: 'Digit3', shiftKey: true, bubbles: true }));
            expect(document.documentElement.dataset.size).toBe('large');
        });

        it('zooms the visible clock with a 0.3s FLIP transform when the size changes', () => {
            // Establish the starting size explicitly so this test also passes when run alone.
            document.getElementById('size-large').click();
            const zoom = stubZoomEnvironment({ inFlightHeight: 180 });
            try {
                // Large renders at h=200; small renders at h=100.
                document.getElementById('size-small').click();
                expect(document.documentElement.dataset.size).toBe('small');
                // Local clock's visible lines: time row + date (its header is hidden).
                expect(zoom.animate).toHaveBeenCalledTimes(2);
                expect(zoom.animate.mock.contexts).toEqual([
                    document.querySelector('.local-clock .time-row'),
                    document.getElementById('date')
                ]);
                const [keyframes, options] = zoom.animate.mock.calls[0];
                expect(keyframes).toEqual([
                    { transform: 'translate(150px, 50px) scale(2, 2)' },
                    { transform: 'none' }
                ]);
                expect(options).toEqual({ duration: 300, easing: 'cubic-bezier(0.2, 0, 0, 1)' });

                // Changing again mid-animation cancels the in-flight zoom and retargets from the
                // on-screen size (h=180), not the underlying small size (h=100) that cancelling
                // reveals. This catches a regression where cancel runs before the FIRST read.
                document.dispatchEvent(new KeyboardEvent('keydown', { key: '@', code: 'Digit2', shiftKey: true, bubbles: true }));
                expect(document.documentElement.dataset.size).toBe('medium');
                expect(zoom.animations[0].cancel).toHaveBeenCalledTimes(1);
                expect(zoom.animations[1].cancel).toHaveBeenCalledTimes(1);
                expect(zoom.animate).toHaveBeenCalledTimes(4);
                expect(zoom.animate.mock.calls[2][0]).toEqual([
                    { transform: 'translate(45px, 15px) scale(1.2, 1.2)' },
                    { transform: 'none' }
                ]);

                // Re-selecting the current size does not animate.
                document.getElementById('size-medium').click();
                expect(zoom.animate).toHaveBeenCalledTimes(4);
            } finally {
                zoom.restore();
            }
        });

        it('snaps size changes without animating when reduced motion is preferred', () => {
            const zoom = stubZoomEnvironment();
            // matchMedia is mocked to return one shared MediaQueryList-like object.
            const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
            mql.matches = true;
            try {
                document.getElementById('size-large').click();
                expect(document.documentElement.dataset.size).toBe('large');
                expect(zoom.animate).not.toHaveBeenCalled();
            } finally {
                mql.matches = false;
                zoom.restore();
            }
        });

        it('enters Zen mode via button/Shift+F and exits via Escape', () => {
            document.getElementById('zen-toggle').click();
            expect(document.body.classList.contains('zen-mode')).toBe(true);
            expect(document.getElementById('zen-exit').classList.contains('hidden')).toBe(false);

            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            expect(document.body.classList.contains('zen-mode')).toBe(false);
            expect(document.getElementById('zen-exit').classList.contains('hidden')).toBe(true);

            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', code: 'KeyF', shiftKey: true, bubbles: true }));
            expect(document.body.classList.contains('zen-mode')).toBe(true);
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            expect(document.body.classList.contains('zen-mode')).toBe(false);
        });
    });
});

describe('isolated startup & resilience scenarios', () => {
    afterAll(() => {
        vi.useRealTimers();
    });

    it('pre-paint inline head script applies dark mode, theme-color, and clockSize synchronously', () => {
        setupDomAndStorage({ darkMode: 'true', clockSize: 'large' });
        // Execute the exact inline bootstrap script from html/index.html
        new Function(HEAD_INLINE_SCRIPT)();

        expect(document.documentElement.classList.contains('dark-mode')).toBe(true);
        expect(document.getElementById('theme-color-meta').content).toBe('#111317');
        expect(document.documentElement.dataset.size).toBe('large');
    });

    it('restores the saved clock size at startup without a zoom animation', async () => {
        setupDomAndStorage({ clockSize: 'large' });
        const zoom = stubZoomEnvironment();
        try {
            vi.useFakeTimers();
            vi.resetModules();
            await import('../html/script.js');
            expect(document.documentElement.dataset.size).toBe('large');
            expect(zoom.animate).not.toHaveBeenCalled();
        } finally {
            zoom.restore();
            vi.useRealTimers();
        }
    });

    it('recovers cleanly from an invalid saved timezone in localStorage on startup', async () => {
        setupDomAndStorage({ selectedTimezone: 'Not/AZone', selectedTimezoneCity: 'Fake City' });
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 6, 15, 10, 30, 0, 0));
        vi.resetModules();

        await expect(import('../html/script.js')).resolves.toBeDefined();

        expect(localStorage.getItem('selectedTimezone')).toBeNull();
        expect(localStorage.getItem('selectedTimezoneCity')).toBeNull();
        expect(document.getElementById('clock-container').classList.contains('single-clock')).toBe(true);
        expect(document.querySelector('#time .seconds').textContent).toBe('00');

        // Confirm event handlers were wired and work normally.
        document.getElementById('toggle').click();
        expect(document.documentElement.classList.contains('dark-mode')).toBe(true);
        vi.useRealTimers();
    });

    it('restores a saved timezone at startup (with cached city and without cached city)', async () => {
        // Case 1: with cached city (synchronous restore)
        setupDomAndStorage({ selectedTimezone: 'Asia/Tokyo', selectedTimezoneCity: 'Tokyo' });
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 6, 15, 10, 30, 0, 0));
        vi.resetModules();
        await import('../html/script.js');

        expect(document.getElementById('clock-container').classList.contains('dual-clock')).toBe(true);
        expect(document.getElementById('timezone-label').textContent).toBe('Tokyo');
        expect(document.querySelector('#timezone-time .seconds').textContent).toBe('00');

        // Case 2: legacy savedTimezone without selectedTimezoneCity (async lookup)
        setupDomAndStorage({ selectedTimezone: 'Europe/London' });
        vi.resetModules();
        await import('../html/script.js');

        await vi.waitFor(() => {
            expect(document.getElementById('clock-container').classList.contains('dual-clock')).toBe(true);
            expect(document.getElementById('timezone-label').textContent).toBe('London');
        });
        vi.useRealTimers();
    });

    it('shows an error message if timezones.js fails to load and retries cleanly on next open', async () => {
        setupDomAndStorage();
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 6, 15, 10, 30, 0, 0));
        vi.resetModules();

        // Fail the first dynamic import of timezones.js
        vi.doMock('../html/timezones.js', () => {
            throw new Error('offline network error');
        });

        await import('../html/script.js');

        const addBtn = document.getElementById('add-timezone');
        addBtn.click();

        await vi.waitFor(() => {
            const emptyEl = document.getElementById('timezone-empty');
            expect(emptyEl.classList.contains('hidden')).toBe(false);
            expect(emptyEl.textContent).toContain('Unable to load time zones');
        });

        // Close picker, restore real timezones.js, and reopen -> must retry and succeed.
        document.getElementById('timezone-search').dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
        );
        vi.doUnmock('../html/timezones.js');

        addBtn.click();
        await waitForOptions();
        expect(document.querySelectorAll('#timezone-listbox .timezone-option').length).toBeGreaterThanOrEqual(55);
        vi.useRealTimers();
    });
});
