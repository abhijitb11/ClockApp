# Clock App

A fast, zero-build web clock with dual timezone support, searchable in-place city switching, 12/24-hour display, light/dark themes, fluid responsive sizing, and Zen mode.

## Features

### 🕐 Time Display
- **12-hour and 24-hour formats** with inline AM/PM indicators (persisted across reloads)
- **Tabular numerals (`tabular-nums`)** for rock-steady, zero-jitter ticking every second
- **Date display** in `"Weekday, Month Day, Year"` format
- **De-emphasized seconds** meeting WCAG AA color contrast (5.59:1–17.74:1 across all light and dark UI pairs)

### 🌍 Timezone Support
- **Dual timezone display** — view local time alongside any of 57 major world cities (UTC-11 to UTC+14)
- **Searchable in-place switcher** — filter by city name, IANA zone, or live DST-aware UTC offset with full keyboard navigation (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`), and switch cities directly without removing the clock first
- **Relative time-delta badge** — displays offset difference and calendar day rollovers (e.g., `+13h 30m · Tomorrow`)

### 🎨 Theme, Sizing & Zen Mode
- **Zero-flash Dark/Light themes** — pre-paint inline bootstrap applies theme, `<meta name="theme-color">`, and clock size before first paint
- **Auto (Follow System)** mode synced to OS `prefers-color-scheme`
- **Fluid responsive sizes** (`Small`, `Medium`, `Large`) clamped to viewport width and height inside a non-overlapping 3-row CSS Grid shell
- **Zen mode** — hides toolbar and footer chrome for distraction-free desk/wall-clock display

### ⌨️ Keyboard Shortcuts
All character shortcuts require `Shift` (WCAG 2.1.4 Level A compliant):
- `Shift+D` — Toggle dark / light theme
- `Shift+T` — Toggle 12h / 24h format
- `Shift+1` / `Shift+2` / `Shift+3` — Small / Medium / Large size
- `Shift+Z` — Open or close the timezone switcher
- `Shift+F` — Toggle Zen mode
- `Esc` — Close timezone switcher or exit Zen mode

### ⚡ Performance
- **Zero external requests** — native system UI font stack eliminates render-blocking font stylesheets and third-party network round-trips
- **Lazy timezone catalog** — `timezones.js` is dynamically imported only when needed
- **Minute/day-gated tick loop** — 59 of 60 ticks update a single `Text.data` node with zero `Intl` calls; ticks pause automatically when the tab is hidden (`visibilitychange`)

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
│   ├── script.js           # Fast tick loop, searchable picker, and keyboard shortcuts
│   ├── clock-core.js       # Offset-cached pure formatting, validation & delta helpers
│   ├── timezones.js        # Lazily loaded IANA timezone catalog (57 cities)
│   ├── styles.css          # Responsive CSS Grid, fluid clamp() sizing & WCAG AA themes
│   ├── favicon.ico         # Favicon & PWA icons
│   └── site.webmanifest    # Web app manifest
├── tests/
│   ├── clock-core.test.js  # Unit tests for formatting, DST, validation, offsets & deltas
│   └── app-smoke.test.js   # jsdom end-to-end tests for rendering, resilience, picker & shortcuts
├── package.json
├── README.md
└── CLAUDE.md
```
