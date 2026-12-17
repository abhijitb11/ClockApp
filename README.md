# Clock App

![Clock App in day and night mode](docs/preview.png)

A fast, zero-build web clock with dual timezone support, light/dark themes, animated responsive sizing, and Zen mode.

## Features

- **Time & Date** — 12-hour and 24-hour formats (persisted across reloads), jitter-free tabular numerals, and full date display.
- **Dual Timezones** — View local time alongside 57 major world cities using a searchable in-place picker (filter by city, IANA zone, or UTC offset) with relative time-delta and day-rollover badges (e.g., `+13h 30m · Tomorrow`).
- **Themes & Zen Mode** — Light, dark, and system-synced (`Auto`) themes applied before first paint, plus a distraction-free Zen mode.
- **Animated Sizing** — Fluid `Small`, `Medium`, and `Large` layouts with a smooth 0.3s zoom transition on size changes (respects `prefers-reduced-motion`).
- **Lightweight** — Pure HTML/CSS/JS with system fonts, zero external requests, lazy-loaded timezone data, and automatic pausing in hidden tabs.

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Shift+D` | Toggle dark / light theme |
| `Shift+T` | Toggle 12h / 24h format |
| `Shift+1` / `2` / `3` | Small / Medium / Large size |
| `Shift+Z` | Open or close timezone switcher |
| `Shift+F` | Toggle Zen mode |
| `Esc` | Close timezone switcher or exit Zen mode |

## Usage

```bash
pnpm serve
```

Then open `http://localhost:8000` in your browser.

## Testing

```bash
pnpm install
pnpm test
```

## Project Structure

```text
html/
├── index.html        # App shell and pre-paint theme/size bootstrap
├── script.js         # Tick loop, timezone picker, zoom animation, and shortcuts
├── clock-core.js     # Pure formatting, validation, and offset/delta helpers
├── timezones.js      # Lazy-loaded catalog of 57 IANA cities
└── styles.css        # Responsive Grid layout, fluid sizing, and themes
tests/
├── clock-core.test.js
└── app-smoke.test.js
```
