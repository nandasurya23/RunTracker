# PACELINE — Phone-Only Running Audio Coach & Pacing Companion (V4.1)

**PACELINE** is a mobile-first, offline-resilient **Running Audio Coach & Pacing Companion** PWA built with **Next.js 16 App Router + React 19 + TypeScript (Strict)**.

Zero account, zero ads, zero paywall — all workouts stay private on your device.

## What PACELINE Is (and Is Not)

- **It IS** an active **in-ear audio coach & pacing companion** that gives phone-only runners structured workouts, neural ID/EN voice guidance, Run-Walk 0→5K progression (8 stages to 25-min continuous), custom saved interval workouts, pace guardrails, and a cadence metronome — right in the browser.
- **It IS** a **Co-Pilot** for runners who already record on Strava, Garmin/COROS, or run on a treadmill: use **Co-Pilot Mode (Indoor / No GPS)** purely for audio coaching, interval timers, and metronome (with optional **Manual / Treadmill distance** logging that counts toward weekly volume & shoe mileage while honestly excluded from GPS PRs), or record in PACELINE and export **GPX 1.1 / TCX v2 (with 200 m home privacy trim)** / 1-tap summary copy to Strava.
- **It IS NOT** a social network (no feed, followers, kudos, or leaderboards), **not** a sportwatch sensor replacement (no fake BPM or VO2max guesses without a sensor), and **not** a 24/7 background tracker (honest about mobile browser OS limits when the screen is locked).

## Key Features (V4.1)

- **PACELINE GPS Engine 3.0 + Co-Pilot Mode**:
  - Browser Geolocation (`watchPosition`), raw telemetry preservation, accuracy-aware filtering & adaptive 2D ENU Kalman smoothing, transparent signal state machine (`SEARCHING` / `LOCKED` / `DEGRADED` / `SIGNAL_LOST` / `RECOVERING`), monotonic timestamps, stationary drift gating, micro-backtrack rejection, 2-point post-pause resume confirmation, Auto-Pause, and filtered Elevation Gain.
  - **Co-Pilot Mode (Indoor / No GPS)**: Run structured timers, audio cues, and metronome without GPS lock (treadmill or alongside Strava/watch); supports optional **Manual / Treadmill distance** entry on summary (honestly tagged `manual`, included in weekly mileage & shoe rotation, excluded from GPS PRs).
- **5 Activity Modes + Experience-Level UI (`Beginner` / `Standard` / `Pro`) + Micro-Glossary**:
  - **Run**: Distance (KM), hybrid smoothed Current Pace, Moving-only Average Pace, Moving vs Elapsed Time, 1 KM Auto Lap (linear interpolation), Manual Lap, **Pace Guardrail** (including beginner-friendly `Relaxed 7:00–8:30`), **Persistent 5K Fitness Profile** (`reference5kSec` synced across Pace Zone & Tempo), **Even / Negative Split**, Workout Goal + Live Finish ETA, Virtual Pacer, and **Interactive Pace Curve chart** (tap KM points + dashed Target Pace reference line).
  - **Walk**: Calibrated walking GPS thresholds + real `DeviceMotionEvent` 60Hz `dt`-adaptive **Step Counter** (`--` honestly when unavailable/unpermitted). Walk sessions are cleanly separated from running mileage, running PRs, and weekly run plan slots.
  - **Run-Walk + 0→5K Progression (8 Stages)**: 8 beginner stages (`1min/1min ×10` → `15min/1min ×2` → `25min Continuous` graduation bridge), starting with a walk warm-up, automatic progression after 3 comfortable sessions within a 70-day window, safety hold after >14-day breaks or pain flags, custom min:sec intervals, `Start With`, `Rounds`, 1-tap `Cool Down`, and dual-tab `Intervals` / `1 KM Laps` splits.
  - **Interval (Time, Distance & My Workouts)**: Configurable Warm-Up, Work, Recovery, Rounds, and Cool-Down in **Time**, **Distance** (`400m/200m`, `800m/400m`, `1K/400m` with live meter countdown & **50 m approaching cue**), or **Custom Multi-Step** with local **My Saved Workouts** library (save/load/delete + URL share).
  - **Tempo**: Target pace zone guidance (`15min @ 6:30` to `25min @ 5:00`, default `15min @ 6:00`, `±15 s/km`, automatically relaxed when `Hot` / `Tired` pre-run context is active) with live `On Pace` / `Too Fast` / `Too Slow` alerts.
  - **Contextual Micro-Glossary (`?`)**: 1-tap bilingual explanations for key running terms (`Pace`, `Talk Test`, `Negative Split`, `SPM`), auto-hidden in `Pro` mode.
- **Audio Coach V4 & Sportwatch Tools**:
  - **Offline Neural Voice Packs (`ID` & `EN`) & Coach Volume Boost**: Pre-recorded concatenative Web Audio clips cached offline via Service Worker with sample-accurate silence trimming, optional **Boosted volume (`1.5x` with anti-clipping limiter)** for loud music/street noise, priority queue (no overlapping cues), `Chime Only` / `Effort-Only (no pace numbers)` / `Coach` / `Race+ETA` styles, `500m / 1 KM / 2 KM` split frequencies, and bilingual visual banners (`ID` & `EN`).
  - **Dual-Mode TWS / Earbuds Support**: **With Music (Default)** plays cues cleanly alongside Spotify/Apple Music without hijacking earbud buttons; **Earbuds Control (Hands-Free)** binds Bluetooth AVRCP buttons via `MediaSession API` (**Play/Pause** = Pause/Resume, **Next** = Live Status, **Prev** = Manual Lap) and releases audio focus automatically when finished.
  - **Cadence Metronome**: Web Audio lookahead woodblock tick (`140–210 SPM`) in `20s / KM` (music-friendly) or `Always On` mode — automatically pauses during Walk / Recovery / Cool-Down phases.
- **Smart Next Run, Periodized Plans, Analytics & Safety**:
  - Pre-run **Smart Next Run Card** (1-tap apply) + optional local weekly plans (**0→5K 8-Stage**, **5K Builder**, **10K Endurance**) with automatic **4th-week Deload / Cutback Weeks** (~25% volume reduction & easy swap), 36h hard-session protection, Pre-run context (`Normal` / `Hot` / `Tired`), Talk Test Check-In, Hydration Alerts, Post-Run Effort & Body Feel with honest Coach Verdict, **Monthly Recap & 90-day Aerobic Efficiency Trend (Easy Pace at Easy Effort)**, **Personal Milestones & Monthly Active Days**, Auto PRs, **History Filters** (mode/Co-Pilot, shoe, feel, note search), and **Shoe Rotation Tracker**.
- **Route Map, Route Builder, GPX/TCX & Story Studio**:
  - Zero-dependency HTML5 Canvas 2D Web Mercator map (OpenStreetMap tiles online, clean grid + scale bar offline), fullscreen zoom/pan inspection, interactive **Route Builder** (tap-to-draw, optional OSRM road snap with offline indicator, loop / out-and-back, URL sharing, 2-step delete/clear confirmations), **GPX 1.1 & TCX v2 Export (full Lap/Interval Splits + 200 m privacy trim)**, GPX import, 1-tap Strava summary copy, and **8-template Bilingual Story Studio (`ID` / `EN`)** with custom photo & adaptive light/dark contrast.
- **Offline Resilience, Battery & Storage**:
  - Native IndexedDB (`runners_db`) with periodic auto-save, crash/refresh recovery, **cursor-streamed history listing (`openCursor`)**, **Complete 1-Tap JSON Backup/Restore** (activities, shoes, routes, saved workouts, training plan, & app preferences with confirmation), Screen Wake Lock, **OLED Touch Lock** (auto-dim + touch guard + paused canvas redraws), Daylight Mode, and PWA Service Worker (`public/sw.js` with offline precaching for icons & voice packs).

## Commands

```bash
npm install
npm run dev          # Development server (http://localhost:3000)
npm run typecheck    # TypeScript strict check (tsc --noEmit)
npm test             # Vitest unit & regression test suite (23 files, 135 tests)
npm run build        # Production build
npm start            # Serve production build
```

## Documentation

- [docs/PRD.md](./docs/PRD.md) — **PRD V4.1**: Product positioning, value proposition, positioning defense FAQ, verified feature scope, and honest platform limits.
- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — **Architecture V4.1**: Headless engines, GPS Engine 3.0 pipeline, Audio Coach V4, state machines, IndexedDB schema, and folder structure.
- [docs/UI-UX.md](./docs/UI-UX.md) — **UI/UX V4.1**: Design system, WCAG AA contrast, Daylight Mode, OLED Touch Lock, Experience-Level adaptation, and interaction specs.

## Real-Device Smartphone Testing Notes

- **Use Safari (iOS) or Chrome (Android)**: Avoid in-app browsers (Instagram, Threads, WhatsApp) so GPS, audio downloads, and Story image saves work reliably.
- **HTTPS Required**: Mobile browsers require a Secure Context (**HTTPS**) for `Geolocation` and `DeviceMotionEvent` (Steps).
- **Foreground GPS vs Co-Pilot**: Web PWAs cannot guarantee continuous background GPS when the power button locks the screen (especially on iOS Safari). Keep the screen open with **Screen Wake Lock + OLED Touch Lock**, or use **Co-Pilot Mode** alongside a watch/Strava.
- **iOS Safari**: Vibration API is unsupported by WebKit; tap **Enable Steps** in Walk mode to grant Motion sensor access, and add to Home Screen + export periodic JSON backups to protect local history.
