import {
    PAD2,
    formatClockParts,
    formatDateString,
    getOffsetLabel,
    getRelativeTimeDelta,
    getTimeZoneOffsetMinutes,
    isValidTimeZone
} from './clock-core.js';

const THEME_COLOR_LIGHT = '#ffffff';
const THEME_COLOR_DARK = '#111317';

// Defensive localStorage wrapper so private-browsing or quota errors never break the clock.
const storage = {
    get(key) {
        try { return localStorage.getItem(key); } catch { return null; }
    },
    set(key, value) {
        try { localStorage.setItem(key, String(value)); } catch {}
    },
    remove(key) {
        try { localStorage.removeItem(key); } catch {}
    }
};

// Cached DOM references
const html = document.documentElement;
const body = document.body;
const themeColorMeta = document.getElementById('theme-color-meta');
const toggleButton = document.getElementById('toggle');
const systemThemeToggle = document.getElementById('systemThemeToggle');
const formatToggle = document.getElementById('format-toggle');
const zenToggle = document.getElementById('zen-toggle');
const zenExitButton = document.getElementById('zen-exit');
const sizeButtons = [...document.querySelectorAll('.seg-btn[data-size]')];

const addTimezoneButton = document.getElementById('add-timezone');
const removeTimezoneButton = document.getElementById('remove-timezone');
const timezonePicker = document.getElementById('timezone-picker');
const timezoneSearch = document.getElementById('timezone-search');
const timezoneListbox = document.getElementById('timezone-listbox');
const timezoneEmpty = document.getElementById('timezone-empty');

const clockContainer = document.getElementById('clock-container');
const localClockHeader = document.getElementById('local-clock-header');
const timezoneClockContainer = document.getElementById('timezone-clock');
const timezoneLabel = document.getElementById('timezone-label');
const timezoneDeltaEl = document.getElementById('timezone-delta');
const localAmpmEl = document.getElementById('local-ampm');
const timezoneAmpmEl = document.getElementById('timezone-ampm');

// Pre-create dedicated Text nodes so tick updates mutate Text.data in place
// instead of tearing down and replacing child nodes via element.textContent.
function createTextTarget(el) {
    const node = document.createTextNode('');
    el.replaceChildren(node);
    return node;
}

function buildClockBinding(timeEl, dateEl, ampmEl, deltaEl = null) {
    const wrapper = document.createElement('span');
    wrapper.className = 'time-numbers';

    const hourMinute = document.createElement('span');
    hourMinute.className = 'hour-minute';
    const hmText = document.createTextNode('');
    hourMinute.appendChild(hmText);

    const seconds = document.createElement('span');
    seconds.className = 'seconds';
    const secText = document.createTextNode('');
    seconds.appendChild(secText);

    wrapper.append(hourMinute, seconds);
    timeEl.replaceChildren(wrapper);

    return {
        hmText,
        secText,
        dateText: createTextTarget(dateEl),
        ampmEl,
        ampmText: createTextTarget(ampmEl),
        deltaText: deltaEl ? createTextTarget(deltaEl) : null,
        lastMinute: -1,
        lastSec: -1,
        lastDateBucket: -1,
        lastAmpm: null,
        lastUse24: null,
        lastTz: null
    };
}

const localClock = buildClockBinding(
    document.getElementById('time'),
    document.getElementById('date'),
    localAmpmEl
);

const tzClock = buildClockBinding(
    document.getElementById('timezone-time'),
    document.getElementById('timezone-date'),
    timezoneAmpmEl,
    timezoneDeltaEl
);

// Application state
let activeTimezone = null;
let use24Hour = storage.get('use24Hour') === 'true';
let zenMode = false;
let tickTimerId = null;

// Lazily loaded timezone catalog (keeps initial boot free of 57 Intl setups and DOM options).
let timezoneEntries = null;
let timezoneIndexByValue = null;
let timezoneOffsetsBucket = -1;
let timezoneLoadPromise = null;
let filteredEntries = [];
let activeOptionIndex = -1;
let pickerTriggerEl = addTimezoneButton;

async function ensureTimezonesLoaded() {
    const currentBucket = Math.floor(Date.now() / 900_000);
    if (timezoneEntries && timezoneOffsetsBucket === currentBucket) {
        return timezoneEntries;
    }

    if (!timezoneLoadPromise) {
        timezoneLoadPromise = import('./timezones.js')
            .then((mod) => mod.timeZones)
            .catch((err) => {
                // Clear cached rejection so subsequent attempts can retry once connectivity returns.
                timezoneLoadPromise = null;
                throw err;
            });
    }

    const rawZones = await timezoneLoadPromise;
    const nowMs = Date.now();
    const map = new Map();

    const entries = rawZones.map((tz) => {
        const offsetMin = getTimeZoneOffsetMinutes(tz.value, nowMs);
        const offsetLabel = getOffsetLabel(tz.value, nowMs);
        const entry = {
            value: tz.value,
            city: tz.city,
            offsetMin,
            offsetLabel,
            searchKey: `${tz.city} ${tz.value} ${offsetLabel}`.toLowerCase()
        };
        map.set(tz.value, entry);
        return entry;
    });

    entries.sort((a, b) => a.offsetMin - b.offsetMin || a.city.localeCompare(b.city));

    timezoneEntries = entries;
    timezoneIndexByValue = map;
    timezoneOffsetsBucket = currentBucket;
    return entries;
}

/**
 * Render one clock binding.
 *
 * Fast path: because every modern IANA UTC offset is a whole number of minutes,
 * hours/minutes/AM-PM/date cannot change within a minute bucket. For 59 of 60
 * ticks we only write PAD2[sec] to secText.data (zero Intl calls or allocations).
 * Date and relative-delta strings refresh at most once per 15-minute UTC bucket,
 * which aligns with every modern timezone's local midnight and DST transitions.
 */
function renderClock(binding, nowMs, timeZone, force = false) {
    const sec = Math.floor(nowMs / 1000) % 60;
    const minuteBucket = Math.floor(nowMs / 60_000);

    if (
        !force &&
        minuteBucket === binding.lastMinute &&
        use24Hour === binding.lastUse24 &&
        timeZone === binding.lastTz
    ) {
        if (sec !== binding.lastSec) {
            binding.secText.data = PAD2[sec];
            binding.lastSec = sec;
        }
        return;
    }

    const now = new Date(nowMs);
    const { hours, minutes, seconds, ampm } = formatClockParts(now, timeZone, use24Hour);

    binding.hmText.data = `${hours}:${minutes}:`;
    binding.secText.data = seconds;

    if (binding.lastUse24 !== use24Hour) {
        binding.ampmEl.classList.toggle('hidden', use24Hour);
    }
    if (!use24Hour && binding.lastAmpm !== ampm) {
        binding.ampmText.data = ampm;
        binding.lastAmpm = ampm;
    }

    const dateBucket = Math.floor(nowMs / 900_000);
    if (force || dateBucket !== binding.lastDateBucket || timeZone !== binding.lastTz) {
        binding.dateText.data = formatDateString(now, timeZone);
        if (binding.deltaText && timeZone) {
            binding.deltaText.data = getRelativeTimeDelta(now, timeZone).label;
        }
        binding.lastDateBucket = dateBucket;
    }

    binding.lastMinute = minuteBucket;
    binding.lastSec = sec;
    binding.lastUse24 = use24Hour;
    binding.lastTz = timeZone;
}

function updateTime(force = false) {
    const nowMs = Date.now();
    renderClock(localClock, nowMs, undefined, force);
    if (activeTimezone) {
        renderClock(tzClock, nowMs, activeTimezone, force);
    }
}

function stopTicking() {
    if (tickTimerId !== null) {
        clearTimeout(tickTimerId);
        tickTimerId = null;
    }
}

// Drift-free second-boundary scheduling. Uses try/finally so an isolated render
// error never halts subsequent ticks.
function scheduleTick() {
    stopTicking();
    if (document.hidden) return;
    const delay = 1000 - (Date.now() % 1000);
    tickTimerId = setTimeout(() => {
        try {
            updateTime(false);
        } finally {
            scheduleTick();
        }
    }, delay);
}

// Theme management
const colorSchemeQuery = window.matchMedia('(prefers-color-scheme: dark)');

function syncThemeUI(isDark) {
    html.classList.toggle('dark-mode', isDark);
    if (themeColorMeta) {
        themeColorMeta.content = isDark ? THEME_COLOR_DARK : THEME_COLOR_LIGHT;
    }
    toggleButton.textContent = isDark ? '☀️ Light' : '🌙 Dark';
    toggleButton.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
}

function applyTheme() {
    const isDark = systemThemeToggle.checked
        ? colorSchemeQuery.matches
        : storage.get('darkMode') === 'true';
    syncThemeUI(isDark);
}

function updateSystemThemeUI() {
    const followSystem = systemThemeToggle.checked;
    storage.set('systemThemeEnabled', followSystem);
    toggleButton.disabled = followSystem;
    applyTheme();
}

function toggleManualTheme() {
    if (systemThemeToggle.checked) return;
    const isDark = !html.classList.contains('dark-mode');
    storage.set('darkMode', isDark);
    syncThemeUI(isDark);
}

// Size controls
// Size changes zoom with a FLIP transform animation: measure each visible line of each
// clock (header, time row, date), swap data-size, measure again, then animate a
// compositor-only translate+scale from the old box back to identity. Lines are animated
// individually because each uses its own clamp(), so one uniform scale on the whole
// clock block can't match the old layout and the width would jump on the first frame.
// No per-frame layout, and no permanent will-change, so text re-rasterizes crisply at the
// new size once the 0.3s animation ends.
const SIZE_ZOOM_DURATION_MS = 300;
const SIZE_ZOOM_EASING = 'cubic-bezier(0.2, 0, 0, 1)';
const zoomLines = [...clockContainer.querySelectorAll('.clock > *')];
const sizeZoomAnimations = new WeakMap();
const reducedMotionQuery = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

function canAnimateSizeZoom() {
    return typeof Element.prototype.animate === 'function'
        && !document.hidden
        && !(reducedMotionQuery && reducedMotionQuery.matches);
}

function setClockSize(size, { animate = true } = {}) {
    const valid = size === 'small' || size === 'large' ? size : 'medium';
    const shouldAnimate = animate && html.dataset.size !== valid && canAnimateSizeZoom();

    // FIRST (read): current on-screen boxes. getBoundingClientRect includes any in-flight
    // transform, so changing size mid-animation retargets from where the clock visually is.
    const zoomTargets = [];
    if (shouldAnimate) {
        for (const el of zoomLines) {
            if (el.classList.contains('hidden') || el.parentElement.classList.contains('hidden')) continue;
            const first = el.getBoundingClientRect();
            if (first.width && first.height) zoomTargets.push({ el, first });
        }
    }

    // Writes: drop in-flight zooms so the LAST measurement is untransformed, then resize.
    for (const { el } of zoomTargets) {
        const running = sizeZoomAnimations.get(el);
        if (running) running.cancel();
    }
    html.dataset.size = valid;
    storage.set('clockSize', valid);

    // LAST (read, one forced layout) then INVERT + PLAY (writes).
    const frames = [];
    for (const { el, first } of zoomTargets) {
        const last = el.getBoundingClientRect();
        if (!last.width || !last.height) continue;
        // Per-axis scale so frame 0 matches the old box exactly; each line is a single run
        // of text whose aspect ratio barely changes, so sx and sy stay nearly equal.
        const sx = first.width / last.width;
        const sy = first.height / last.height;
        const dx = (first.left + first.width / 2) - (last.left + last.width / 2);
        const dy = (first.top + first.height / 2) - (last.top + last.height / 2);
        if (Math.abs(sx - 1) < 0.001 && Math.abs(sy - 1) < 0.001 && Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
        frames.push({ el, from: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` });
    }
    for (const { el, from } of frames) {
        const animation = el.animate(
            [{ transform: from }, { transform: 'none' }],
            { duration: SIZE_ZOOM_DURATION_MS, easing: SIZE_ZOOM_EASING }
        );
        sizeZoomAnimations.set(el, animation);
    }

    for (const btn of sizeButtons) {
        const active = btn.dataset.size === valid;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
    }
}

// 12h / 24h toggle
function applyTimeFormat(next24h) {
    use24Hour = Boolean(next24h);
    storage.set('use24Hour', use24Hour);
    formatToggle.textContent = use24Hour ? '24h' : '12h';
    formatToggle.setAttribute('aria-pressed', String(use24Hour));
    updateTime(true);
}

// Zen mode
function setZenMode(enabled) {
    zenMode = Boolean(enabled);
    if (zenMode) closeTimezonePicker(false);
    body.classList.toggle('zen-mode', zenMode);
    zenToggle.setAttribute('aria-pressed', String(zenMode));
    zenExitButton.classList.toggle('hidden', !zenMode);
}

// Searchable timezone picker
function isPickerOpen() {
    return !timezonePicker.classList.contains('hidden');
}

function setActiveOption(index) {
    const items = timezoneListbox.children;
    if (!items.length) {
        activeOptionIndex = -1;
        timezoneSearch.removeAttribute('aria-activedescendant');
        return;
    }

    if (activeOptionIndex >= 0 && items[activeOptionIndex]) {
        items[activeOptionIndex].classList.remove('active');
    }

    activeOptionIndex = ((index % items.length) + items.length) % items.length;
    const activeEl = items[activeOptionIndex];
    activeEl.classList.add('active');
    timezoneSearch.setAttribute('aria-activedescendant', activeEl.id);
    if (typeof activeEl.scrollIntoView === 'function') {
        activeEl.scrollIntoView({ block: 'nearest' });
    }
}

function renderTimezoneOptions(query = '') {
    if (!timezoneEntries) return;
    const q = query.trim().toLowerCase();
    filteredEntries = q
        ? timezoneEntries.filter((e) => e.searchKey.includes(q))
        : timezoneEntries;

    const frag = document.createDocumentFragment();
    let selectedIdx = -1;

    for (let i = 0; i < filteredEntries.length; i++) {
        const entry = filteredEntries[i];
        const li = document.createElement('li');
        li.id = `tz-opt-${i}`;
        li.className = 'timezone-option';
        li.setAttribute('role', 'option');
        li.dataset.value = entry.value;

        const isSelected = entry.value === activeTimezone;
        li.setAttribute('aria-selected', String(isSelected));
        if (isSelected) selectedIdx = i;

        const citySpan = document.createElement('span');
        citySpan.textContent = entry.city;

        const offsetSpan = document.createElement('span');
        offsetSpan.className = 'timezone-option-offset';
        offsetSpan.textContent = entry.offsetLabel;

        li.append(citySpan, offsetSpan);
        frag.appendChild(li);
    }

    timezoneListbox.replaceChildren(frag);
    timezoneEmpty.textContent = 'No matching time zones';
    timezoneEmpty.classList.toggle('hidden', filteredEntries.length > 0);
    activeOptionIndex = -1;

    if (filteredEntries.length > 0) {
        setActiveOption(selectedIdx >= 0 ? selectedIdx : 0);
    } else {
        timezoneSearch.removeAttribute('aria-activedescendant');
    }
}

async function openTimezonePicker(triggerEl = addTimezoneButton) {
    // Exit Zen mode first so the toolbar-hosted picker is visible and focusable
    // regardless of which trigger opened it (city label click, toolbar button, or Shift+Z).
    if (zenMode) setZenMode(false);
    pickerTriggerEl = triggerEl;
    timezonePicker.classList.remove('hidden');
    addTimezoneButton.setAttribute('aria-expanded', 'true');
    timezoneSearch.value = '';
    timezoneSearch.focus();

    try {
        await ensureTimezonesLoaded();
        if (!isPickerOpen()) return;
        renderTimezoneOptions(timezoneSearch.value);
    } catch {
        if (!isPickerOpen()) return;
        filteredEntries = [];
        activeOptionIndex = -1;
        timezoneListbox.replaceChildren();
        timezoneSearch.removeAttribute('aria-activedescendant');
        timezoneEmpty.textContent = 'Unable to load time zones. Please try again.';
        timezoneEmpty.classList.remove('hidden');
    }
}

function closeTimezonePicker(restoreFocus = true) {
    if (!isPickerOpen()) return;
    timezonePicker.classList.add('hidden');
    addTimezoneButton.setAttribute('aria-expanded', 'false');
    if (restoreFocus && pickerTriggerEl) {
        pickerTriggerEl.focus();
    }
}

async function showTimezoneMode(timezone, cityOverride = null) {
    // Always validate before rendering so a corrupted localStorage value cannot throw at startup.
    if (!isValidTimeZone(timezone)) {
        storage.remove('selectedTimezone');
        storage.remove('selectedTimezoneCity');
        clockContainer.classList.add('single-clock');
        return false;
    }

    let city = cityOverride;
    if (!city) {
        try {
            await ensureTimezonesLoaded();
            const found = timezoneIndexByValue?.get(timezone);
            city = found ? found.city : timezone.split('/').pop().replace(/_/g, ' ');
        } catch {
            city = timezone.split('/').pop().replace(/_/g, ' ');
        }
    }

    activeTimezone = timezone;
    timezoneLabel.textContent = city;

    clockContainer.classList.remove('single-clock');
    clockContainer.classList.add('dual-clock');
    localClockHeader.classList.remove('hidden');
    localClockHeader.setAttribute('aria-hidden', 'false');
    timezoneClockContainer.classList.remove('hidden');
    timezoneClockContainer.setAttribute('aria-hidden', 'false');

    addTimezoneButton.textContent = 'Switch Zone';
    removeTimezoneButton.classList.remove('hidden');

    storage.set('selectedTimezone', timezone);
    storage.set('selectedTimezoneCity', city);

    renderClock(tzClock, Date.now(), timezone, true);
    return true;
}

function hideTimezoneMode() {
    activeTimezone = null;
    closeTimezonePicker(false);

    clockContainer.classList.remove('dual-clock');
    clockContainer.classList.add('single-clock');
    localClockHeader.classList.add('hidden');
    localClockHeader.setAttribute('aria-hidden', 'true');
    timezoneClockContainer.classList.add('hidden');
    timezoneClockContainer.setAttribute('aria-hidden', 'true');

    addTimezoneButton.textContent = 'Add Time Zone';
    removeTimezoneButton.classList.add('hidden');

    storage.remove('selectedTimezone');
    storage.remove('selectedTimezoneCity');
    addTimezoneButton.focus();
}

// Initial boot: render local clock synchronously; load timezone catalog only on demand.
systemThemeToggle.checked = storage.get('systemThemeEnabled') === 'true';
setClockSize(storage.get('clockSize') || 'medium', { animate: false });
updateSystemThemeUI();

formatToggle.textContent = use24Hour ? '24h' : '12h';
formatToggle.setAttribute('aria-pressed', String(use24Hour));

const savedTimezone = storage.get('selectedTimezone');
const savedTimezoneCity = storage.get('selectedTimezoneCity');

if (savedTimezone) {
    showTimezoneMode(savedTimezone, savedTimezoneCity || null);
} else {
    clockContainer.classList.add('single-clock');
}

updateTime(true);
scheduleTick();

// Gate CSS transitions behind .ready after first paint so initial load never animates
// theme colors or layout from default styles.
if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => html.classList.add('ready'));
} else {
    html.classList.add('ready');
}

// Event listeners
systemThemeToggle.addEventListener('change', updateSystemThemeUI);
toggleButton.addEventListener('click', toggleManualTheme);
colorSchemeQuery.addEventListener('change', () => {
    if (systemThemeToggle.checked) applyTheme();
});

for (const button of sizeButtons) {
    button.addEventListener('click', () => setClockSize(button.dataset.size));
}

formatToggle.addEventListener('click', () => applyTimeFormat(!use24Hour));
zenToggle.addEventListener('click', () => setZenMode(!zenMode));
zenExitButton.addEventListener('click', () => {
    setZenMode(false);
    zenToggle.focus();
});

addTimezoneButton.addEventListener('click', () => {
    if (isPickerOpen()) closeTimezonePicker(true);
    else openTimezonePicker(addTimezoneButton);
});

timezoneLabel.addEventListener('click', () => {
    if (isPickerOpen()) closeTimezonePicker(true);
    else openTimezonePicker(timezoneLabel);
});

removeTimezoneButton.addEventListener('click', hideTimezoneMode);

timezoneSearch.addEventListener('input', (e) => {
    renderTimezoneOptions(e.target.value);
});

timezoneSearch.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveOption(activeOptionIndex + 1);
    } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveOption(activeOptionIndex - 1);
    } else if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = filteredEntries[activeOptionIndex];
        if (chosen) {
            showTimezoneMode(chosen.value, chosen.city);
            closeTimezonePicker(true);
        }
    } else if (e.key === 'Escape') {
        e.preventDefault();
        closeTimezonePicker(true);
    }
});

timezoneListbox.addEventListener('click', (e) => {
    const optionEl = e.target.closest('.timezone-option');
    if (!optionEl) return;
    const value = optionEl.dataset.value;
    const entry = timezoneIndexByValue?.get(value);
    if (entry) {
        showTimezoneMode(entry.value, entry.city);
        closeTimezonePicker(true);
    }
});

document.addEventListener('click', (e) => {
    if (!isPickerOpen()) return;
    if (
        !timezonePicker.contains(e.target) &&
        e.target !== addTimezoneButton &&
        e.target !== timezoneLabel
    ) {
        closeTimezonePicker(false);
    }
});

// Pause ticking completely while the tab is hidden to eliminate background wakeups,
// then re-render and realign immediately when the tab returns to the foreground.
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        stopTicking();
    } else {
        updateTime(true);
        scheduleTick();
    }
});

// Keyboard shortcuts require Shift (WCAG 2.1.4 Character Key Shortcuts Level A)
// while Escape stays unmodified for dismissing dialogs and exiting Zen mode.
document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === 'Escape') {
        if (isPickerOpen()) {
            e.preventDefault();
            closeTimezonePicker(true);
        } else if (zenMode) {
            e.preventDefault();
            setZenMode(false);
            zenToggle.focus();
        }
        return;
    }

    if (!e.shiftKey) return;

    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) {
        return;
    }

    const code = e.code;
    const key = e.key.toLowerCase();

    if (code === 'KeyD' || key === 'd') {
        e.preventDefault();
        toggleManualTheme();
    } else if (code === 'KeyT' || key === 't') {
        e.preventDefault();
        applyTimeFormat(!use24Hour);
    } else if (code === 'Digit1' || key === '1' || key === '!') {
        e.preventDefault();
        setClockSize('small');
    } else if (code === 'Digit2' || key === '2' || key === '@') {
        e.preventDefault();
        setClockSize('medium');
    } else if (code === 'Digit3' || key === '3' || key === '#') {
        e.preventDefault();
        setClockSize('large');
    } else if (code === 'KeyZ' || key === 'z') {
        e.preventDefault();
        if (isPickerOpen()) closeTimezonePicker(true);
        else openTimezonePicker(addTimezoneButton);
    } else if (code === 'KeyF' || key === 'f') {
        e.preventDefault();
        setZenMode(!zenMode);
    }
});
