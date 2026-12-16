import {
    PAD2,
    formatClockParts,
    formatDateString,
    getOffsetLabel,
    getRelativeTimeDelta,
    getTimeZoneOffsetMinutes
} from './clock-core.js';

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

// Lazy timezone catalog state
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
        timezoneLoadPromise = import('./timezones.js').then((mod) => mod.timeZones);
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

function renderClock(binding, nowMs, timeZone, force = false) {
    const sec = Math.floor(nowMs / 1000) % 60;
    const minuteBucket = Math.floor(nowMs / 60_000);

    // Fast path: 59 out of 60 ticks only update the 2-char seconds Text node.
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

    // Recompute date/delta at most once per 15-min bucket (or at midnight / forced update).
    const dateBucket = Math.floor(nowMs / 900_000);
    const isMidnightMinute = minutes === '00' && (hours === '12' || hours === '00');
    if (force || dateBucket !== binding.lastDateBucket || isMidnightMinute || timeZone !== binding.lastTz) {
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

function scheduleTick() {
    stopTicking();
    if (document.hidden) return;
    const delay = 1000 - (Date.now() % 1000);
    tickTimerId = setTimeout(() => {
        updateTime(false);
        scheduleTick();
    }, delay);
}

// Theme management
const colorSchemeQuery = window.matchMedia('(prefers-color-scheme: dark)');

function applyTheme() {
    const isDark = systemThemeToggle.checked
        ? colorSchemeQuery.matches
        : storage.get('darkMode') === 'true';

    html.classList.toggle('dark-mode', isDark);
    toggleButton.textContent = isDark ? '☀️ Light' : '🌙 Dark';
    toggleButton.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
}

function updateSystemThemeUI() {
    const followSystem = systemThemeToggle.checked;
    storage.set('systemThemeEnabled', followSystem);
    toggleButton.disabled = followSystem;
    applyTheme();
}

function toggleManualTheme() {
    if (systemThemeToggle.checked) return;
    const isDark = html.classList.toggle('dark-mode');
    storage.set('darkMode', isDark);
    toggleButton.textContent = isDark ? '☀️ Light' : '🌙 Dark';
    toggleButton.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
}

// Size controls
function setClockSize(size) {
    const valid = size === 'medium' || size === 'large' ? size : 'small';
    html.dataset.size = valid;
    storage.set('clockSize', valid);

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
    timezoneEmpty.classList.toggle('hidden', filteredEntries.length > 0);
    activeOptionIndex = -1;

    if (filteredEntries.length > 0) {
        setActiveOption(selectedIdx >= 0 ? selectedIdx : 0);
    } else {
        timezoneSearch.removeAttribute('aria-activedescendant');
    }
}

async function openTimezonePicker(triggerEl = addTimezoneButton) {
    pickerTriggerEl = triggerEl;
    timezonePicker.classList.remove('hidden');
    addTimezoneButton.setAttribute('aria-expanded', 'true');
    timezoneSearch.value = '';
    timezoneSearch.focus();

    await ensureTimezonesLoaded();
    if (!isPickerOpen()) return;
    renderTimezoneOptions(timezoneSearch.value);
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
    let city = cityOverride;
    if (!city) {
        await ensureTimezonesLoaded();
        const found = timezoneIndexByValue?.get(timezone);
        if (!found) return;
        city = found.city;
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

// Initial boot (fast path: render local clock immediately, zero eager timezone loading)
systemThemeToggle.checked = storage.get('systemThemeEnabled') === 'true';
setClockSize(storage.get('clockSize') || 'small');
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

// Enable CSS transitions only after first paint so reloads never flash/animate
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

document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        stopTicking();
    } else {
        updateTime(true);
        scheduleTick();
    }
});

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

    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) {
        return;
    }

    const key = e.key.toLowerCase();
    if (key === 'd') {
        e.preventDefault();
        toggleManualTheme();
    } else if (key === 't') {
        e.preventDefault();
        applyTimeFormat(!use24Hour);
    } else if (key === '1') {
        e.preventDefault();
        setClockSize('small');
    } else if (key === '2') {
        e.preventDefault();
        setClockSize('medium');
    } else if (key === '3') {
        e.preventDefault();
        setClockSize('large');
    } else if (key === 'z') {
        e.preventDefault();
        if (zenMode) setZenMode(false);
        if (isPickerOpen()) closeTimezonePicker(true);
        else openTimezonePicker(addTimezoneButton);
    } else if (key === 'f') {
        e.preventDefault();
        setZenMode(!zenMode);
    }
});

// Register offline Service Worker after page load
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && window.location?.protocol?.startsWith('http')) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
}
