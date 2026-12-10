# PACELINE — Mobile-First GPS Running Tracker (V3)

Mobile-first, offline-resilient GPS running tracker PWA built with **Next.js 16 App Router + React 19 + TypeScript (TSX)**. Zero account, zero ads — all workouts stay private on your device.

## Key Features

- **PACELINE GPS Engine 3.0**: Browser Geolocation API (`watchPosition`), raw GPS sample preservation + diagnostics, accuracy-aware filtering & adaptive 2D Kalman smoothing (`accuracyMeters`-driven measurement noise), GPS signal state machine (`SEARCHING` / `LOCKED` / `DEGRADED` / `SIGNAL_LOST` / `RECOVERING`), monotonic clock-safe timestamps, stationary drift gating, micro-backtrack rejection, and 2-point post-pause resume confirmation.
- **5 Activity Modes**:
  - **Run**: Distance (KM), hybrid smoothed Current Pace, Moving-only Average Pace, Moving vs Elapsed Time, 1 KM Auto Lap with linear interpolation, Manual LAP button, **Pace Guardrail (Easy / Race Pace Band)**, and Pace Curve chart.
  - **Walk**: Calibrated walking GPS thresholds + real `DeviceMotionEvent` 60Hz `dt`-adaptive Step Counter (`--` honestly when unavailable/unpermitted).
  - **Run-Walk + Cool Down**: Presets (`1m/1m`, `2m/1m`, `3m/1m`, `5m/1m`) + Custom min:sec intervals, `Start With`, `Rounds`, live countdown guide card, 1-tap `Cool Down`, dual-tab `Intervals` / `1 KM Laps` splits, and phase breakdown.
  - **Interval (Time & Distance)**: Configurable Warm-Up, Work, Recovery, Rounds, and Cool-Down phases in **Time** (`1m/1m`, `2m/1m`, `3m/2m`) or **Distance** (`400m/200m`, `800m/400m`, `1K/400m`) with live meter countdown & voice cues.
  - **Tempo**: Target pace zone guidance (`±15s/km` tolerance) with live `On Pace` / `Too Fast` / `Too Slow` alerts.
- **Audio Coach V4 & Sportwatch Tools**:
  - **Offline Female Neural Voice Packs (`ID` `id-ID-GadisNeural` & `EN` `en-US-AvaNeural`)**: Pre-recorded concatenative Web Audio clips cached offline in Service Worker with sample-accurate silence trimming + `Chime Only` / `Coach` / `Race+ETA` styles & `500m / 1 KM / 2 KM` split frequencies.
  - **Cadence Metronome**: Web Audio lookahead woodblock tick (`165 / 170 / 175 / 180 SPM`) in `20s / KM` (music-friendly) or `Always On` mode.
  - **Workout Goal, Halfway Turnaround & Live Finish ETA**: Distance/Time goals with 50% turnaround cue, 200m final kick alert, and live predicted finish time.
- **Route Map, Route Builder & GPX**: Canvas 2D Web Mercator map with OpenStreetMap tiles (offline grid + scale bar fallback), fullscreen zoom/pan route inspection, interactive **Route Builder** (tap-to-draw, optional OSRM road snap, loop / out-and-back, URL route sharing), and GPX 1.1 import/export.
- **Training Tools & Story Studio**: Virtual Pacer, Hydration Alerts, Talk Test Check-In, Post-Run Effort Rating (`Easy` / `Moderate` / `Hard`), Weekly Mileage & Auto PR Dashboard, and **8-template Story Studio** with custom photo & adaptive light/dark palette.
- **Audio, Voice, Offline & Recovery**: Web Audio cues, queued `en-US` SpeechSynthesis with novelty-voice filtering & watchdog recovery, Vibration API (where supported), IndexedDB (`runners_db`) periodic auto-save & crash recovery, 1-tap JSON Backup/Restore, Screen Wake Lock, OLED Touch Lock, Daylight Mode, Bilingual UI (`ID` / `EN`), and PWA Service Worker (`public/sw.js`).

## Commands

```bash
npm install
npm run dev          # Development server (http://localhost:3000)
npm run typecheck    # TypeScript strict check (tsc --noEmit)
npm test             # Vitest unit & calibration test suite
npm run build        # Production build
npm start            # Serve production build
```

## Documentation

- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — Current V3 technical architecture, GPS Engine 3.0 pipeline, state machines, and storage schema.
- [docs/PRD.md](./docs/PRD.md) — Original MVP v1.1 product requirements baseline.
- [docs/UI-UX.md](./docs/UI-UX.md) — Original MVP v1.1 UI/UX design specification baseline.

## Real-Device Smartphone Testing Notes

- **HTTPS Required**: Mobile browsers (`iOS Safari` & `Android Chrome`) require a Secure Context (**HTTPS**) for `Geolocation` and `DeviceMotionEvent` (Steps). Use a local HTTPS tunnel (e.g. Cloudflare Tunnel, ngrok, or `next dev --experimental-https`) when testing on a phone.
- **Foreground Recording**: Web PWAs cannot guarantee continuous background GPS when the screen is locked, especially on iOS Safari; keep the page active (Screen Wake Lock & OLED Touch Lock help reduce battery usage while keeping GPS active).
- **iOS Safari**: Vibration API is unsupported by iOS; tap **Enable Steps** in Walk mode to grant Motion sensor access.
