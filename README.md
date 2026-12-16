# Clock App

A fast, offline-ready, zero-build web clock with dual timezone support, searchable in-place city switching, 12/24-hour display, light/dark themes, fluid responsive sizing, and Zen mode.

## Features

### 🕐 Time Display
- **12-hour and 24-hour formats** with inline AM/PM indicators (persisted across reloads)
- **Tabular numerals (`tabular-nums`)** for rock-steady, zero-jitter ticking every second
- **Date display** in `"Weekday, Month Day, Year"` format
- **De-emphasized seconds** with WCAG AA+ contrast in both light and dark modes

### 🌍 Timezone Support
- **Dual timezone display** — view local time alongside any of 57 major world cities (UTC-11 to UTC+14)
- **Searchable in-place switcher** — filter by city name, IANA zone, or live DST-aware UTC offset with full keyboard navigation (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`), and switch cities directly without removing the clock first
- **Relative time-delta badge** — displays offset difference and calendar day rollovers (e.g., `+13h 30m · Tomorrow`)

### 🎨 Theme, Sizing & Zen Mode
- **Zero-flash Dark/Light themes** — pre-paint inline theme & size bootstrap avoids white reloads
- **Auto (Follow System)** mode synced to OS `prefers-color-scheme`
- **Fluid responsive sizes** (`Small`, `Medium`, `Large`) clamped to viewport width and height inside a non-overlapping 3-row CSS Grid shell
- **Zen mode** — hides toolbar and footer chrome for distraction-free desk/wall-clock display

### ⌨️ Keyboard Shortcuts
- `D` — Toggle dark / light theme
- `T` — Toggle 12h / 24h format
- `1` / `2` / `3` — Small / Medium / Large size
- `Z` — Open or close the timezone switcher
- `F` — Toggle Zen mode
- `Esc` — Close timezone switcher or exit Zen mode

### ⚡ Performance & Offline Support
- **Zero external requests** — native system UI font stack eliminates render-blocking font stylesheets and third-party network round-trips
- **Lazy timezone catalog** — `timezones.js` is dynamically imported only when needed
- **Minute/day-gated tick loop** — 59 of 60 ticks update a single `Text.data` node with zero `Intl` calls; ticks pause automatically when the tab is hidden (`visibilitychange`)
- **Offline PWA Service Worker** (`html/sw.js`) — caches core static assets for instant repeat & offline loads

## Usage

1. Run `pnpm serve` to start a local static server (`html/` on port 8000)
2. Open `http://localhost:8000` in your browser

## Testing

- Run `pnpm install` once to install dev dependencies
- Run `pnpm test` to execute the Vitest unit + jsdom smoke test suite

## File Structure
```
clockapp/
├── html/
│   ├── index.html          # 3-row Grid shell + pre-paint theme/size bootstrap
│   ├── script.js           # Fast tick loop, searchable picker, shortcuts & SW registration
│   ├── clock-core.js       # Offset-cached pure formatting & delta helpers
│   ├── timezones.js        # Lazily loaded IANA timezone catalog (57 cities)
│   ├── styles.css          # Responsive CSS Grid, fluid clamp() sizing & WCAG AA+ themes
│   ├── sw.js               # Offline cache-first Service Worker
│   ├── favicon.ico         # Favicon & PWA icons
│   └── site.webmanifest    # Web app manifest
├── tests/
│   ├── clock-core.test.js  # Unit tests for formatting, DST, offsets & relative delta
│   └── app-smoke.test.js   # jsdom end-to-end tests for rendering, ticking, picker & shortcuts
├── package.json
├── README.md
└── CLAUDE.md
```
