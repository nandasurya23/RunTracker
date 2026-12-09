# RunTracker — Next.js (App Router + TypeScript)

Mobile-first, offline-resilient GPS running tracker web app migrated from `prototype/` to **Next.js 16 App Router + React 19 + TypeScript (TSX) + Tailwind CSS**.

> `prototype/` and `docs/` remain untouched as reference specifications.

## Features (Full MVP v1.1 Parity)

- **Real GPS Tracking & Smooth Route Map**: Browser Geolocation API, damped-velocity 2D Kalman filter + micro-backtrack gate, Canvas 2D Web Mercator map with OpenStreetMap tiles (offline grid + scale bar fallback), RDP + Quadratic Bezier smoothing, phase-colored route lines.
- **3 Activity Modes**:
  - **Run**: Distance (KM), smoothed Current Pace, Moving-only Average Pace, Moving vs Elapsed Time, 1 KM Auto Lap with linear interpolation.
  - **Walk**: Calibrated walking GPS thresholds + real `DeviceMotionEvent` 60Hz `dt`-adaptive Step Counter (`--` honestly when unavailable/unpermitted).
  - **Run-Walk + Cool Down**: Presets (`1m/1m`, `2m/1m`, `3m/1m`, `5m/1m`) + Custom min:sec intervals, `Start With`, `Rounds`, live countdown guide card, 1-tap `Cool Down`, dual-tab `Intervals` / `1 KM Laps` splits, and phase breakdown.
- **Audio, Voice & Talk Test**: Web Audio cues, concise `en-US` SpeechSynthesis with novelty-voice filter & speech queue, Vibration API (where supported), periodic **Talk Test Check-In**, and optional post-run Effort Tag (`Easy` / `Moderate` / `Hard`).
- **Offline-First & Crash Recovery**: Native IndexedDB (`runners_db`), periodic auto-save, non-destructive refresh recovery, local Saved History + GPX 1.1 export, Screen Wake Lock, Touch Lock, and PWA Service Worker (`public/sw.js`).

## Commands

```bash
npm install
npm run dev          # Development server (http://localhost:3000)
npm run typecheck    # TypeScript strict check (tsc --noEmit)
npm test             # Vitest unit & calibration test suite
npm run build        # Production build
npm start            # Serve production build
```

## Real-Device Smartphone Testing Notes

- **HTTPS Required**: Mobile browsers (`iOS Safari` & `Android Chrome`) require a Secure Context (**HTTPS**) for `Geolocation` and `DeviceMotionEvent` (Steps). Use a local HTTPS tunnel (e.g. Cloudflare Tunnel, ngrok, or `next dev --experimental-https`) when testing on a phone.
- **Foreground Recording**: Web apps cannot guarantee continuous background GPS when the screen is locked; keep the page active (Screen Wake Lock is requested automatically where supported).
- **iOS Safari**: Vibration API is unsupported by iOS; tap **Enable Steps** in Walk mode to grant Motion sensor access.
