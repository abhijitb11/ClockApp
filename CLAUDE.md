# CLAUDE.md

This file provides guidance for working with this repository.

## Project Overview

Zero-build vanilla HTML/CSS/JavaScript web clock application in `html/` (pnpm is used only for Vitest tests and `pnpm serve`):

- `html/index.html` — 3-row CSS Grid app shell (`toolbar` / `clock-container` / `app-footer`) with a synchronous pre-paint inline script that applies saved theme and size before CSS renders, plus `<link rel="modulepreload" href="clock-core.js">`.
- `html/script.js` — ES module entry point: minute/day-gated drift-free tick loop using direct `Text.data` updates, `visibilitychange` background pause, lazy dynamic `import('./timezones.js')`, searchable keyboard-accessible timezone picker, in-place switching, 12h/24h toggle, Zen mode, keyboard shortcuts, and Service Worker registration.
- `html/clock-core.js` — Pure, DOM-free helpers (`PAD2`, `getTimeZoneOffsetMinutes`, `formatClockParts`, `formatDateString`, `getOffsetLabel`, `getRelativeTimeDelta`) using direct `Date` math for local/UTC time and a 15-minute bucketed UTC offset cache for IANA timezones.
- `html/timezones.js` — 57 IANA timezone entries (lazily loaded on demand).
- `html/styles.css` — Native system UI font stack (zero external font requests), responsive CSS Grid layout, viewport-clamped fluid `clamp()`/`min()` typography, `tabular-nums`, `contain: layout style`, WCAG AA+ light/dark color palettes, and `.ready`-gated transitions.
- `html/sw.js` — Cache-first / stale-while-revalidate Service Worker for offline PWA support.

## Commands

- `pnpm install` — Install dev dependencies (`vitest`, `jsdom`)
- `pnpm test` — Run unit tests (`tests/clock-core.test.js`) and DOM smoke tests (`tests/app-smoke.test.js`)
- `pnpm serve` — Serve `html/` on `http://localhost:8000` (ES modules require HTTP, not `file://`)
