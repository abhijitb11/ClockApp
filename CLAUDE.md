# CLAUDE.md

This file provides guidance for working with this repository.

## Project Overview

Zero-build vanilla HTML/CSS/JavaScript web clock application in `html/` (pnpm is used only for Vitest tests and `pnpm serve`):

- `html/index.html` — 3-row CSS Grid app shell (`toolbar` / `clock-container` / `app-footer`) with a synchronous pre-paint inline script that applies saved theme, `<meta name="theme-color">`, and `data-size` before CSS renders, plus `<link rel="modulepreload" href="clock-core.js">`.
- `html/script.js` — ES module entry point: minute/day-gated drift-free tick loop using direct `Text.data` updates and `try/finally` resilience, `visibilitychange` background pause, validated saved timezone restoration, lazy dynamic `import('./timezones.js')` with error recovery, searchable keyboard-accessible timezone picker, in-place switching, 0.3s compositor-only FLIP zoom on size changes (skipped on load and under reduced motion), 12h/24h toggle, Zen mode, and `Shift+` keyboard shortcuts.
- `html/clock-core.js` — Pure, DOM-free helpers (`PAD2`, `isValidTimeZone`, `getTimeZoneOffsetMinutes`, `formatClockParts`, `formatDateString`, `getOffsetLabel`, `getRelativeTimeDelta`) using direct `Date` math for local/UTC time and a 15-minute UTC bucketed offset cache for IANA timezones.
- `html/timezones.js` — 57 IANA timezone entries (lazily loaded on demand; UTC offsets computed dynamically at runtime).
- `html/styles.css` — Native system UI font stack (zero external font requests), responsive CSS Grid layout, viewport-clamped fluid `clamp()`/`min()` typography, `tabular-nums`, `contain: layout style`, WCAG AA light/dark color palettes, and `.ready`-gated transitions.

## Commands

- `pnpm install` — Install dev dependencies (`vitest`, `jsdom`)
- `pnpm test` — Run unit tests (`tests/clock-core.test.js`) and DOM smoke tests (`tests/app-smoke.test.js`)
- `pnpm serve` — Serve `html/` on `http://localhost:8000` (ES modules require HTTP, not `file://`)
