# PACELINE — Phone-Only Running Audio Coach & Pacing Companion (V4.2)

**PACELINE** is a mobile-first, offline-resilient **Running Audio Coach & Pacing Companion** PWA built with **Next.js 16 App Router + React 19 + TypeScript (Strict)**.

Zero account, zero ads, zero paywall — all workouts stay private on your device.

## What PACELINE Is (and Is Not)

- **It IS** an active **in-ear audio coach & pacing companion** that gives phone-only runners structured workouts, neural ID/EN voice guidance, Run-Walk 0→5K progression (8 stages to 25-min continuous), 5K/10K/21K Half Marathon plans, Race Day pacing (5K–42.2K), custom saved interval workouts, pace guardrails, and a cadence metronome — right in the browser.
- **It IS** a **Co-Pilot** for runners who already record on Strava, Garmin/COROS, or run on a treadmill: use **Co-Pilot Mode (Indoor / No GPS)** purely for audio coaching, interval timers, and metronome (with optional **Manual / Treadmill distance** logging that counts toward weekly volume & shoe mileage while honestly excluded from GPS PRs), or record in PACELINE and auto-sync to **Strava (optional)** / export **GPX 1.1 & TCX v2 (with 200 m home privacy trim)**.
- **It IS NOT** a social network (no feed, followers, kudos, or leaderboards), **not** a sportwatch sensor replacement (no fake BPM or VO2max guesses without a sensor), and **not** a 24/7 background tracker (honest about mobile browser OS limits when the screen is locked).

## Key Features (V4.2)

- **PACELINE GPS Engine 3.0 + Co-Pilot Mode**:
  - Browser Geolocation (`watchPosition`), raw telemetry preservation, accuracy-aware filtering & adaptive 2D ENU Kalman smoothing, transparent signal state machine (`SEARCHING` / `LOCKED` / `DEGRADED` / `SIGNAL_LOST` / `RECOVERING`), monotonic timestamps, stationary drift gating, micro-backtrack rejection, 2-point post-pause resume confirmation, Auto-Pause, and filtered Elevation Gain.
  - **Co-Pilot Mode (Indoor / No GPS)**: Run structured timers, audio cues, and metronome without GPS lock (treadmill or alongside Strava/watch); supports optional **Manual / Treadmill distance** entry on summary (honestly tagged `manual`, included in weekly mileage & shoe rotation, excluded from GPS PRs).
- **5 Activity Modes + Race Day Pacing + Experience-Level UI (`Beginner` / `Standard` / `Pro`)**:
  - **Run & Race Day Pacing Mode (5K / 10K / 21.1K / 42.2K)**: Distance (KM), hybrid smoothed Current Pace, Moving-only Average Pace, Moving vs Elapsed Time, 1 KM Auto Lap (linear interpolation), Manual Lap, **Pace Guardrail** (`Relaxed 7:00–8:30` to `Fast`), **Persistent 5K Fitness Profile** (`reference5kSec`), **1-Tap Race Day Presets** with Riegel finish-time estimator, collapsible per-KM **Pace Band Split Table** (`Even` / `Negative Split`), **1-Tap Apply Race Day Mode**, **Live Race Day HUD Strip** (`KM Target`, `VS Target` ahead/behind seconds, `ETA`), Virtual Pacer, and **Interactive Pace Curve chart**.
  - **Walk**: Calibrated walking GPS thresholds + real `DeviceMotionEvent` 60Hz `dt`-adaptive **Step Counter** (`--` honestly when unavailable/unpermitted). Walk sessions are cleanly separated from running mileage, running PRs, and weekly run plan slots.
  - **Run-Walk + 0→5K Progression (8 Stages)**: 8 beginner stages (`1min/1min ×10` → `15min/1min ×2` → `25min Continuous` graduation bridge), starting with a walk warm-up, automatic progression after 3 comfortable sessions within a 70-day window, safety hold after >14-day breaks or pain flags, custom min:sec intervals, `Start With`, `Rounds`, 1-tap `Cool Down`, and dual-tab `Intervals` / `1 KM Laps` splits.
  - **Interval (Time, Distance & My Workouts)**: Configurable Warm-Up, Work, Recovery, Rounds, and Cool-Down in **Time**, **Distance** (`400m/200m`, `800m/400m`, `1K/400m` with live meter countdown & **50 m approaching cue**), or **Custom Multi-Step** with local **My Saved Workouts** library (save/load/delete + URL share).
  - **Tempo**: Target pace zone guidance (`15min @ 6:30` to `25min @ 5:00`, default `15min @ 6:00`, `±15 s/km`, automatically relaxed when `Hot` / `Tired` pre-run context is active) with live `On Pace` / `Too Fast` / `Too Slow` alerts.
  - **Contextual Micro-Glossary (`?`)**: 1-tap bilingual explanations for key running terms (`Pace`, `Talk Test`, `Negative Split`, `SPM`), auto-hidden in `Pro` mode.
- **Audio Coach V4 & Sportwatch Tools**:
  - **Offline Neural Voice Packs (`ID` & `EN`) & Coach Volume Boost**: Pre-recorded concatenative Web Audio clips cached offline via Service Worker with sample-accurate silence trimming, optional **Boosted volume (`1.5x` with anti-clipping limiter)**, priority queue (no overlapping cues), `Chime Only` / `Effort-Only` / `Coach` / `Race+ETA` styles, `500m / 1 KM / 2 KM` split frequencies, and bilingual visual banners (`ID` & `EN`).
  - **Dual-Mode TWS / Earbuds Support**: **With Music (Default)** plays cues cleanly alongside Spotify/Apple Music; **Earbuds Control (Hands-Free)** binds Bluetooth AVRCP buttons via `MediaSession API` (**Play/Pause** = Pause/Resume, **Next** = Live Status, **Prev** = Manual Lap).
  - **Cadence Metronome**: Web Audio lookahead woodblock tick (`140–210 SPM`) in `20s / KM` or `Always On` mode — automatically pauses during Walk / Recovery / Cool-Down phases.
- **Smart Next Run, Periodized Plans (Up to 42K & Custom), Analytics & Safety**:
  - Pre-run **Smart Next Run Card** (1-tap apply) + local weekly plans (**0→5K 8-Stage**, **5K Builder**, **10K Endurance**, **Half Marathon 21K 12-Week**, **Full Marathon 42K 16-Week**, and **Custom Plan** — customizable target distance, weeks, peak long run, quality session, and `3–5x/week` frequency with **4th-week Deload** & **Taper**).
  - 36h hard-session protection, Pre-run context (`Normal` / `Hot` / `Tired`), Talk Test Check-In, Hydration Alerts, Post-Run Effort & Body Feel with honest Coach Verdict, **30-Day Run Comparison**, **Monthly Recap & 90-day Aerobic Efficiency Trend**, **Personal Milestones**, Auto PRs, **History Filters**, and **Shoe Rotation Tracker**.
- **Route Builder, Online Shortlinks (`/r/[code]`), Nearby Routes (10 km), Strava & Story Studio**:
  - Zero-dependency HTML5 Canvas 2D Web Mercator map (OpenStreetMap tiles online, clean grid + scale bar offline), interactive **Route Builder** (tap-to-draw, optional OSRM road snap, loop / out-and-back, GPX import/export).
  - **Online Route Shortlinks (`/r/[code]`) & Nearby Public Routes (10 km Radius)**: Backed by PostgreSQL/Supabase (`public.shared_routes`) using ultra-compact binary coordinate storage (`BYTEA` delta + zigzag varint, ~1.0–1.8 KB per route), geometry-only GPX deduplication, **Dynamic OpenGraph Map Preview** (`/r/[code]/opengraph-image`), privacy-safe **opt-in Public toggle** (default Unlisted/Private), GPS radius-filtered **Nearby (10 km)** tab (lazy metadata only), and **read-only locked view** when opening shared routes (with offline URL fallback).
  - **Optional Strava Auto-Sync**: Minimal OAuth 2.0 backend (`/api/strava/*`) with AES-256-GCM HttpOnly cookies, TCX v2 upload (splits + elevation), CSRF/same-origin checks, bounded payloads, and rate limiting.
  - **8-Template Bilingual Story Studio (`ID` / `EN`)**: Custom background photo + adaptive contrast, automatic **`NEW PR`** & **`RACE FINISHER`** badges, pre-cached JPEG/PNG Web Share (`{ files }` payload for iOS Safari & Android Chrome Instagram Stories).
- **Zero-CDN Offline Resilience, Unified Splash Screen & Battery**:
  - Native IndexedDB (`runners_db`) with periodic auto-save, crash recovery, cursor-streamed history (`openCursor`), **Complete 1-Tap JSON Backup/Restore**, **Unified Logo Splash Screen** (`AppSplashScreen`), **Local Remixicon Bundle** (`public/fonts/remixicon/`, zero CDN dependency), Screen Wake Lock, **OLED Touch Lock**, Daylight Mode, and PWA Service Worker (`public/sw.js` `paceline-v14`).

## Commands & Database Setup

```bash
npm install
npm run dev          # Development server (http://localhost:3000)
npm run typecheck    # TypeScript strict check (tsc --noEmit)
npm test             # Vitest unit & regression test suite (25 files, 185 tests)
npm run build        # Production build
npm start            # Serve production build
```

### Optional Environment Variables (`.env`)

See [.env.example](./.env.example). Core offline recording works with **zero** env vars:
- `DATABASE_URL`: PostgreSQL (local or Supabase Transaction Pooler port `6543`) for `/api/routes/*` shortlinks & nearby public routes. Apply migrations in `db/migrations/` (`001_shared_routes.sql`, `002_nearby_public_routes.sql`).
- `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`, `STRAVA_REDIRECT_URI`, `STRAVA_COOKIE_SECRET`: Optional Strava OAuth 2.0 & activity auto-sync.

## Documentation

- [docs/PRD.md](./docs/PRD.md) — **PRD V4.2**: Product positioning, value proposition, positioning defense FAQ, verified feature scope, and honest platform limits.
- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — **Architecture V4.2**: Headless engines, GPS Engine 3.0, Audio Coach V4, IndexedDB schema, and optional Route Shortlink / Strava backend architecture.
- [docs/UI-UX.md](./docs/UI-UX.md) — **UI/UX V4.2**: Design system, WCAG AA contrast, Daylight Mode, OLED Touch Lock, Unified Splash Screen, Safari safe-area ergonomics, and interaction specs.

## Real-Device Smartphone Testing Notes

- **Use Safari (iOS) or Chrome (Android)**: Avoid in-app browsers (Instagram, Threads, WhatsApp) so GPS, audio downloads, and Story sharing work reliably.
- **HTTPS Required**: Mobile browsers require a Secure Context (**HTTPS**) for `Geolocation`, `DeviceMotionEvent` (Steps), and `navigator.share()`.
- **Foreground GPS vs Co-Pilot**: Web PWAs cannot guarantee continuous background GPS when the power button locks the screen (especially on iOS Safari). Keep the screen open with **Screen Wake Lock + OLED Touch Lock**, or use **Co-Pilot Mode** alongside a watch/Strava.
- **iOS Safari**: Vibration API is unsupported by WebKit; tap **Enable Steps** in Walk mode to grant Motion sensor access, and add to Home Screen + export periodic JSON backups to protect local history.
