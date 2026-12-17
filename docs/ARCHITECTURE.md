# Technical Architecture Document
## PACELINE — Phone-Only Running Audio Coach & Pacing Companion (V4.2)

| Atribut | Detail |
| :--- | :--- |
| **Versi Dokumen** | 4.2 (GPS Engine 3.0 + Audio Coach V4 + Race Day Pacing + 21K Plan + Compact Route Shortlink & Nearby 10K Backend) |
| **Sumber Kebenaran Utama** | [docs/PRD.md](./PRD.md) |
| **Status** | Production Implementation Reference (Synced with Codebase) |
| **Tanggal** | 18 Desember 2026 |
| **Platform Target** | Mobile Web Browser & Installable PWA (Android Chrome & iOS Safari) |
| **Fokus Fase** | GPS Engine 3.0, Audio Coach V4, Race Day Pacing, 21K Plan, Online Route Shortlinks (`/r/[code]` + Postgres/Supabase `BYTEA`), Optional Strava Sync, & Zero-CDN Offline |

---

## 1. System Architecture

### 1.1 Prinsip Arsitektur

Berdasarkan [docs/PRD.md](./PRD.md), arsitektur sistem dirancang dengan prinsip utama berikut:

1. **Headless Core Engines Terpisah dari React UI**: Seluruh logika bisnis (*GPS filtering*, kalkulasi jarak/pace/lap, state machine sesi lari, manajemen audio/voice pack/metronom/haptik, persistensi IndexedDB, dan rendering peta Canvas 2D) berada di modul TypeScript murni yang independen dari siklus *render* React.
2. **Offline-First Core & Minimal Optional Backend**: Seluruh perekaman, kalkulasi metrik, coaching audio, dan penyimpanan riwayat aktivitas berjalan 100% lokal di IndexedDB tanpa akun maupun server. Layer server Next.js Node.js (`src/app/api/*`, `src/lib/server/*`) bersifat **opsional murni** untuk dua kapabilitas online:
   - **Route Shortlinks & Nearby Public Routes** (`POST /api/routes`, `GET /api/routes/[code]`, `GET /api/routes/nearby`, `/r/[code]` + `/r/[code]/opengraph-image`): PostgreSQL/Supabase (`public.shared_routes`) dengan penyimpanan koordinat biner `points_bin BYTEA` (~1,0–1,8 KB/rute via delta+zigzag varint), deduplikasi geometri murni (`content_hash` SHA-256), partial spatial index `(start_lat, start_lng) WHERE is_public = TRUE`, dan RLS aktif.
   - **Optional Strava OAuth & TCX Upload** (`src/app/api/strava/*`): Cookie `HttpOnly` terenkripsi AES-256-GCM (`strava-crypto.ts`), timeout outbound `AbortSignal.timeout`, dan validasi payload ketat.
   - Seluruh endpoint backend dilindungi `request-security.ts` (CSRF/Same-Origin guard, bounded JSON body parser, trusted proxy IP extraction) dan `rate-limit.ts` (sliding-window per IP + cooldown `view_count` 5 menit).
3. **Minimal Dependency Budget**: Memakai API standar browser (*Geolocation*, *IndexedDB*, *Web Audio*, *SpeechSynthesis*, *Vibration*, *Screen Wake Lock*) dengan *wrapper* TypeScript tipis tanpa menambahkan pustaka berat (tanpa Redux/Zustand, tanpa Dexie/ORM, tanpa Turf.js, tanpa Axios).
4. **Foreground-Active Priority & Crash Resilience**: Fokus pada keandalan perekaman selama halaman aktif di layar, disertai *Screen Wake Lock* (bila didukung) dan penyimpanan *append-only* berkala ke IndexedDB untuk pemulihan setelah *refresh* atau gangguan yang dapat dipulihkan.
5. **Single-Screen Mobile-First Performance**: UI berpusat pada satu layar utama dengan pembaruan *timer* berbasis selisih *timestamp* sistem dan pembaruan peta secara imperatif (*zero React re-render* untuk *track polyline*).

### 1.2 Justifikasi Technology Stack

| Teknologi | Peran dalam Sistem | Justifikasi Teknis & Batasan |
| :--- | :--- | :--- |
| **Next.js (App Router)** | *Application shell*, *routing* minimal satu layar utama, *static asset bundling*, dan konfigurasi header keamanan (*CSP*). | Diperlukan oleh spesifikasi stack. Komponen utama perekaman berjalan di sisi klien (`'use client'`) tanpa memerlukan API Routes atau SSR dinamis per permintaan. |
| **React** | Lapisan presentasi deklaratif dan manajemen *modal/sheet* ringan. | Menggunakan `useSyncExternalStore` untuk berlangganan *state snapshot* dari *coordinator* tanpa *boilerplate* pustaka *state management* eksternal. |
| **TypeScript (Strict)** | Bahasa utama untuk seluruh modul *engine*, kontrak data IndexedDB, dan komponen UI. | Menjamin keamanan tipe untuk struktur titik GPS, *state transition*, dan integritas skema penyimpanan lokal. |
| **Tailwind CSS** | *Utility-first styling* untuk tata letak *mobile-first*, kontras tinggi luar ruangan, dan ukuran target sentuh minimal 44×44 px. | Ukuran CSS akhir kecil melalui *purging* otomatis tanpa *runtime CSS-in-JS overhead* saat *timer* berdetak tiap detik. |
| **Browser Geolocation API** | Sumber koordinat (`latitude`, `longitude`, `accuracy`, `timestamp`) via `watchPosition` dengan `enableHighAccuracy: true`. | Satu-satunya API standar browser mobile untuk mengakses GPS perangkat secara langsung tanpa aplikasi native. |
| **IndexedDB (Native)** | Penyimpanan lokal persisten untuk *auto-save* sesi aktif, titik GPS (*append-only*), riwayat aktivitas selesai, dan preferensi. | Kapasitas jauh lebih besar dan asinkron dibanding `localStorage` (tidak memblokir *main thread*). Menggunakan *typed Promise wrapper* internal (~100–150 baris) alih-alih ORM/Dexie untuk menjaga ukuran bundle minimal. |
| **HTML5 Canvas 2D (`RouteCanvasRenderer`)** | *Rendering* peta interaktif Web Mercator, garis rute multi-segmen/multi-fase, dan *Route Builder* secara imperatif di luar React dengan zero dependency eksternal. | Menggunakan cache proyeksi & *Ramer-Douglas-Peucker* (*world-pixel*) per segmen/zoom serta jeda redraw otomatis saat Pocket Lock aktif agar hemat CPU/GPU/baterai dan tetap menampilkan rute bersih saat offline. |
| **OpenStreetMap (OSM)** | Sumber *map tiles* latar belakang saat perangkat memiliki koneksi internet. | Sumber data peta terbuka tanpa kunci API berbayar untuk tahap prototipe/MVP awal, dengan URL *tile server* yang dapat dikonfigurasi dan atribusi wajib sesuai kebijakan OSM. |
| **Web Audio API** | Sintesis *tone/chime* lokal secara programatik (*oscillator/gain*) untuk 5 event workout. | Bekerja 100% offline tanpa mengunduh file audio `.mp3/.wav` eksternal dan latensi sangat rendah setelah di-`unlock` pada ketukan tombol *Start*. |
| **SpeechSynthesis API** | Pengumuman suara (*voice announcement*) untuk event sesi dan *split* tiap 1 KM. | API bawaan browser tanpa beban aset atau panggilan jaringan *TTS cloud*; ditangani dengan antrean (*queue*) dan deteksi *localService*. |
| **Vibration API** | Umpan balik haptik untuk 5 event workout jika perangkat/browser mendukung. | Diakses melalui *feature detection* ketat (`'vibrate' in navigator`); gagal dengan aman (*no-op*) pada iOS Safari dengan *fallback* visual. |
| **Screen Wake Lock API** | Menjaga layar smartphone tetap menyala selama status `RECORDING` (`navigator.wakeLock.request('screen')`). | Krusial untuk mencegah OS menghentikan eksekusi JS/GPS akibat layar mati otomatis, dengan *re-acquisition* saat `visibilitychange` dan pesan panduan *fallback* jika tidak didukung. |

### 1.3 Diagram Arsitektur Sistem

```mermaid
flowchart TD
    subgraph UI["Presentation Layer (Next.js App Router + React + Tailwind)"]
        Screen["Single Main Recording Screen"]
        Dialogs["Modals and Sheets (Recovery, Settings, Summary, History)"]
    end

    subgraph Coord["Application Coordinator Layer"]
        Coordinator["WorkoutSessionCoordinator (External Store via useSyncExternalStore)"]
    end

    subgraph Engines["Core Headless TypeScript Modules"]
        StateMgr["B. Workout State Manager"]
        GpsEngine["A. GPS Recording Engine"]
        FeedbackMgr["C. Audio and Haptic Manager"]
        StorageMgr["D. Local Storage Manager"]
        MapMgr["E. Map Manager"]
        StepMgr["F. Step Counter Engine (Walk)"]
        IntervalMgr["G. Interval Guide Engine (Run-Walk)"]
    end

    subgraph Platform["Browser APIs and Storage"]
        GeoAPI["Geolocation API (watchPosition)"]
        MotionAPI["DeviceMotionEvent API (Accelerometer)"]
        WakeAPI["Screen Wake Lock API"]
        AudioAPI["Web Audio and SpeechSynthesis API"]
        VibAPI["Vibration API"]
        IDB["IndexedDB (runners_db)"]
        Canvas2D["HTML5 Canvas 2D (RouteCanvasRenderer)"]
    end

    subgraph External["Optional Online Resource"]
        OSM["OpenStreetMap Tile Server (Optional when Online)"]
    end

    Screen --> Coordinator
    Dialogs --> Coordinator
    Coordinator --> StateMgr
    Coordinator --> GpsEngine
    Coordinator --> FeedbackMgr
    Coordinator --> StorageMgr
    Coordinator --> MapMgr
    Coordinator --> StepMgr
    Coordinator --> IntervalMgr

    GpsEngine --> GeoAPI
    StepMgr --> MotionAPI
    StateMgr --> WakeAPI
    FeedbackMgr --> AudioAPI
    FeedbackMgr --> VibAPI
    StorageMgr --> IDB
    MapMgr --> Canvas2D
    Canvas2D -. "Best-effort tiles (non-blocking)" .-> OSM
```

---

## 2. Component Architecture

Arsitektur komponen memisahkan **UI tipis (stateless/presentational + subscriber)** dari **5 modul engine inti** melalui satu `WorkoutSessionCoordinator` yang hidup di level modul (*singleton* klien di luar siklus mount/unmount komponen React). Desain ini mencegah masalah *React StrictMode double-mount* memicu duplikasi `watchPosition` atau *timer*.

### 2.1 Tanggung Jawab 5 Modul Inti (Headless Modules)

1. **`A. GPS Recording Engine` (`src/engines/gps/`)**
   - Mengelola siklus izin GPS dan `navigator.geolocation.watchPosition` (pemilik tunggal `watchId`).
   - Menjalankan pipeline pemfilteran murni (*pure functions*): validasi akurasi horizontal, penolakan *outlier* kecepatan/lonjakan, peredaman *drift* saat diam, dan pengelompokan segmen trek (*track segment*).
   - Menghitung jarak geodesik dengan **Haversine formula**, *smoothed current pace*, *average pace* (`Moving Time / Moving Distance`), pemisahan *moving time* & *elapsed time* berbasis *timestamp*, serta *auto lap* 1 KM berbasis jarak kumulatif dengan interpolasi linier.
2. **`B. Workout State Manager` (`src/engines/workout/`)**
   - Mengelola *finite state machine* (`IDLE`, `READY`, `RECORDING`, `PAUSED`, `FINISHED`) beserta *transition guard* ketat.
   - Mengoordinasikan siklus hidup *Screen Wake Lock* (`request`, `release`, dan *re-acquire* pada `visibilitychange`) serta *UI display tick timer* berbasis *timestamp* tanpa duplikasi interval.
   - Menghasilkan event domain deterministik (`WorkoutStarted`, `KilometerCompleted`, `WorkoutPaused`, `WorkoutResumed`, `WorkoutFinished`) untuk dikonsumsi *Audio & Haptic Manager* dan *Local Storage Manager*.
3. **`C. Audio & Haptic Manager` (`src/engines/feedback/`)**
   - Melakukan *capability detection* untuk `AudioContext`, `speechSynthesis`, dan `navigator.vibrate`.
   - Menginisialisasi/me-`resume` `AudioContext` pada gestur pengguna (*tap Start*) untuk mematuhi kebijakan *autoplay* mobile.
   - Mengelola preferensi pengguna (`audioEnabled`, `voiceEnabled`, `hapticEnabled`), antrean pengumuman suara agar tidak bertumpuk, serta mengembalikan status *visual fallback event* apabila API tidak didukung atau dinonaktifkan.
4. **`D. Local Storage Manager` (`src/engines/storage/`)**
   - Mengelola koneksi tunggal IndexedDB (`runners_db`) dengan *serialized transaction queue*.
   - Menangani *periodic auto-save* berbasis *dirty flag* & *buffer* titik GPS baru (*append-only*), penulisan segera pada transisi penting, pemulihan sesi tertunda (*pending recovery*) saat startup, penyimpanan transaksi atomik untuk *Save Activity*, dan verifikasi integritas data.
5. **`E. Route Canvas Renderer` (`src/lib/route-canvas.ts`, `route-geometry.ts`)**
   - Merender peta Web Mercator secara imperatif di HTML5 Canvas 2D di luar siklus React (*zero external map SDK dependency*).
   - Mengelola garis rute multi-segmen (terpisah per sesi jeda-lanjut dan berwarna per fase `Run` / `Walk` / `Cool Down`), *world-pixel Ramer-Douglas-Peucker cache*, titik posisi pelari + lingkaran radius akurasi GPS, serta *grid + scale bar* bersih saat offline.
   - Otomatis menjeda redraw saat OLED Touch Lock aktif untuk menghemat CPU/GPU/baterai.
6. **`F. Step Counter Engine` (`src/engines/step-counter.ts`)**
   - Membaca `DeviceMotionEvent` (`accelerationIncludingGravity` 3-sumbu) pada mode `Walk`.
   - Menghitung magnitudo $\sqrt{a_x^2 + a_y^2 + a_z^2}$, menerapkan *dt-adaptive low-pass baseline filter* (60Hz) untuk membuang komponen gravitasi statis, serta deteksi puncak dinamis dengan ambang batas dan *refractory window* agar goyangan acak tidak terhitung ganda.
   - Hanya menghitung saat state `RECORDING`, menangani izin eksplisit iOS (`DeviceMotionEvent.requestPermission()`), dan menandai `sensorConfirmed = false` hingga sampel akselerometer nyata diterima (mengembalikan status jujur `--` / `Sensor N/A` pada desktop/browser tanpa sensor gerak).
7. **`G. Interval, Structured, Sportwatch Coach & Analytics Engines` (`src/engines/interval-guide.ts`, `structured-guide.ts`, `sportwatch-coach.ts`, `cadence-metronome.ts`, `virtual-pacer.ts`, `src/lib/training-plan.ts`, `src/lib/activity-analytics.ts`, `src/lib/custom-workouts.ts`)**
   - Mengelola siklus fase `RUN` ↔ `WALK` → `COOLDOWN` → `COMPLETE` berbasis **`movingTimeMs`** (termasuk **8 tahap progresi 0→5K** hingga `25min Continuous` diawali jalan pemanasan dengan jendela 70 hari & rem pengaman cedera/jeda >14 hari), interval waktu/jarak (`400m`/`800m`/`1K` + cue peringatan **50 m terakhir**) & pustaka lokal **My Saved Workouts** (`custom-workouts.ts`), Tempo (`±15 dtk/km`, adaptif terhadap `Panas`/`Lelah`), **Persistent 5K Fitness Profile** (`reference5kSec`), **Deload Week tiap minggu ke-4** pada rencana 5K/10K, **Co-Pilot manual distance (`distanceSource: 'manual'`)**, analitik **Monthly Recap, Efisiensi Aerobik 90 Hari, & Personal Milestones**, serta **Cadence Metronome** yang otomatis jeda saat fase Jalan/Istirahat/Pendinginan.
   - Mendukung `serialize()` / `restore()` penuh untuk pemulihan setelah *refresh*, serta **Complete JSON Backup** (`backup-manager.ts`) yang mencakup aktivitas, sepatu, rute kustom, `savedWorkouts`, `trainingPlan`, dan `preferences`.

### 2.2 Hirarki Komponen UI (Single-Screen Mobile-First)

- **`RecordingShell` (`src/components/RecordingShell.tsx`)**: Orkestrator tampilan satu layar utama yang mengikat `WorkoutSessionCoordinator` via `useSyncExternalStore` dan menampilkan dialog/sheet sesuai status.
- **`TopStatusBar` (`src/components/TopStatusBar.tsx`)**: Menampilkan `GpsAccuracyBadge` (`Baik / Sedang / Lemah / Mencari` + `±Xm`), status offline/wake-lock ringan, dan tombol akses cepat ke `FeedbackSettingsSheet` serta `SavedHistorySheet`.
- **`RouteMapView` (`src/components/RouteMapView.tsx`)**: Container DOM kosong (`ref`) yang diserahkan ke `MapManager`; tetap menampilkan garis rute di atas latar polos jika *tile* offline gagal dimuat, serta tombol *re-center* kamera.
- **`MetricsGrid` (`src/components/MetricsGrid.tsx`)**: Menampilkan metrik *glanceable* berkontras tinggi: **Distance (KM)**, **Current Pace (min/km)**, **Average Pace (min/km)**, **Moving Time**, **Elapsed Time**, serta banner/indikator *Auto Lap* terbaru.
- **`ActionControls` (`src/components/ActionControls.tsx`)**: Tombol ergonomis satu ibu jari (≥ 44×44 px) sesuai state: `Start` (saat `READY`), `Pause` + tombol tahan/*hold* `Finish` (saat `RECORDING`), `Resume` + tombol tahan/*hold* `Finish` (saat `PAUSED`).
- **`LapListDrawer` (`src/components/LapListDrawer.tsx`)**: Panel ringkas yang dapat digeser/dibuka untuk melihat daftar *Auto Lap* per 1 KM selama atau setelah lari.
- **`FeedbackSettingsSheet` (`src/components/FeedbackSettingsSheet.tsx`)**: Toggle independen untuk *Audio Notification*, *Voice Announcement*, dan *Vibration* beserta label jujur jika API tidak didukung perangkat.
- **`RecoveryDialog` (`src/components/RecoveryDialog.tsx`)**: Muncul otomatis saat startup bila ada *snapshot* sesi belum selesai (`Lanjutkan Sesi`, `Simpan Hingga Titik Terakhir`, atau `Buang Sesi`).
- **`ActivitySummaryModal` (`src/components/ActivitySummaryModal.tsx`)**: Tampil saat state `FINISHED` atau detail riwayat berisi ringkasan akhir, input jarak manual opsional untuk sesi Co-Pilot/Treadmill, **Interactive `PaceCurveChart`** (ketuk KM + garis target pace), daftar *split* 1 KM & fase, pratinjau rute, editor Effort/Body Feel/Sepatu/Catatan, ekspor GPX/TCX/Story, dan tombol **Save Activity** atau **Buang**.
- **`GlossaryHint` (`src/components/GlossaryHint.tsx`)**: Komponen `?` mikro bilingual 1-ketuk untuk menjelaskan istilah running (`Pace`, `Talk Test`, `Negative Split`, `SPM`) secara kontekstual bagi level `Beginner`/`Standard` dan otomatis tersembunyi di level `Pro`.
- **`SavedHistorySheet` & `TrainingStatsTab` (`src/components/SavedHistorySheet.tsx`, `src/components/history/TrainingStatsTab.tsx`)**: Daftar aktivitas tersimpan berfilter, statistik mingguan khusus lari, **Monthly Recap & Efisiensi Aerobik 90 Hari**, **Personal Milestones**, **Auto PR**, dan **Shoe Rotation Tracker**.

### 2.3 Diagram Komponen

```mermaid
flowchart TD
    subgraph ReactUI["React Presentation Components"]
        Shell["RecordingShell"]
        TopBar["TopStatusBar and GpsAccuracyBadge"]
        MapView["RouteMapView (DOM Container Ref)"]
        Metrics["MetricsGrid (Distance, Pace, Times)"]
        Controls["ActionControls (Start, Pause, Resume, Hold-Finish)"]
        Sheets["Sheets and Modals (Recovery, Settings, Laps, Summary, History)"]
    end

    Coord["WorkoutSessionCoordinator (useSyncExternalStore)"]

    subgraph Core["Headless Core Modules"]
        WSM["Workout State Manager"]
        GPS["GPS Recording Engine"]
        AHM["Audio and Haptic Manager"]
        LSM["Local Storage Manager"]
        MAP["Map Manager"]
    end

    Shell --> Coord
    TopBar --> Coord
    Metrics --> Coord
    Controls --> Coord
    Sheets --> Coord
    MapView -- "Mount / Unmount DOM Ref" --> MAP

    Coord --> WSM
    Coord --> GPS
    Coord --> AHM
    Coord --> LSM
    Coord --> MAP

    WSM -- "State & Lifecycle Events" --> AHM
    WSM -- "Immediate Flush Triggers" --> LSM
    GPS -- "Filtered Point & Split Events" --> WSM
    GPS -- "Route GeoJSON Delta" --> MAP
```

---

## 3. Data Flow Diagram

Aliran data bersifat satu arah (*unidirectional*): sinyal GPS masuk melalui *GPS Recording Engine*, disaring secara deterministik, mengubah metrik di *State Manager*, lalu didistribusikan secara terpisah ke UI (hanya saat nilai tampilan berubah), ke *Map Manager* secara imperatif, ke *Audio & Haptic Manager* saat event terjadi, dan ke *Local Storage Manager* melalui buffer *append-only*.

Pembaruan angka waktu berjalan (**Moving Time** dan **Elapsed Time**) berjalan pada *display tick* terpisah berbasis selisih `Date.now()` terhadap `startedAtMs` dan akumulasi jeda, bukan dengan menambah `+1` per *tick* `setInterval`, sehingga durasi tetap akurat meskipun browser melakukan *timer throttling*.

```mermaid
sequenceDiagram
    participant Geo as "Geolocation API"
    participant GPS as "GPS Recording Engine"
    participant WSM as "Workout State Manager"
    participant MAP as "Route Canvas Renderer (Canvas 2D)"
    participant AHM as "Audio and Haptic Manager"
    participant LSM as "Local Storage Manager (IDB)"
    participant UI as "React UI (useSyncExternalStore)"

    Geo->>GPS: "onPosition(lat, lng, accuracy, timestamp)"
    GPS->>GPS: "Accuracy Gate -> Outlier Filter -> Drift Filter"
    alt "Koordinat Valid & State == RECORDING"
        GPS->>GPS: "Haversine Delta + Moving Time + Smoothed Pace + Auto Lap Check"
        GPS-->>WSM: "Emit AcceptedPoint + Metrics + LapCrossing?"
        WSM->>UI: "Notify Sliced Snapshot Update"
        WSM->>MAP: "appendTrackPoint(segmentIndex, lng, lat) [No React Re-render]"
        WSM->>LSM: "bufferTrackPoint(point) [In-Memory Delta Queue]"
        opt "Auto Lap 1 KM Tercapai"
            WSM->>AHM: "dispatch('KilometerCompleted', lapPayload)"
            AHM-->>UI: "Fallback Visual Banner (if needed)"
            WSM->>LSM: "flushImmediate('AUTO_LAP')"
        end
    else "Koordinat Ditolak atau State == PAUSED"
        GPS-->>WSM: "Update Accuracy Indicator & User Marker Only"
        WSM->>MAP: "updateUserLocation(lng, lat, accuracy)"
        WSM->>UI: "Update GpsAccuracyBadge Only"
    end

    Note over LSM: "Setiap 5000ms (atau saat Pause/Resume/Hide)"
    LSM->>LSM: "Write active_session + append buffered active_track_points"
```

---

## 4. Workout State Diagram

### 4.1 Definisi 5 State Utama

| State | Makna Operasional | Perilaku GPS, Timer, & Wake Lock |
| :--- | :--- | :--- |
| **`IDLE`** | Kondisi awal sebelum izin/kesiapan GPS diperoleh atau setelah izin ditolak/GPS tidak tersedia. | `watchPosition` belum aktif atau gagal; tombol *Start* nonaktif; UI menampilkan permintaan izin atau panduan perbaikan GPS. |
| **`READY`** | Izin GPS diberikan dan *watcher* aktif memantau sinyal lokasi sebelum lari dimulai. | `watchPosition` aktif memperbarui *GPS Accuracy Indicator* dan posisi awal di peta; tidak ada koordinat yang direkam ke trek, *timer* nol. |
| **`RECORDING`** | Aktivitas lari sedang berjalan aktif. | Koordinat disaring dan disimpan ke segmen aktif, jarak & *auto lap* dihitung, *Moving Time* dan *Elapsed Time* berjalan, *Wake Lock* aktif, *periodic auto-save* aktif. |
| **`PAUSED`** | Aktivitas dijeda sementara oleh pengguna (atau dipulihkan dalam kondisi aman setelah *refresh*). | **Jarak tidak bertambah** dan titik baru tidak dimasukkan ke trek; *Moving Time* berhenti; *Elapsed Time* tetap berjalan berbasis *timestamp*; `watchPosition` tetap dipertahankan dalam mode *warm standby* (hanya memperbarui posisi titik biru & indikator akurasi) agar *Resume* instan tanpa *GPS cold start*. |
| **`FINISHED`** | Pengguna telah mengonfirmasi penyelesaian sesi lari. | Perekaman trek dan *timer* berhenti, *Wake Lock* dilepas, `watchPosition` dapat dikembalikan ke mode pratinjau/dihentikan, ringkasan akhir dan tombol **Save Activity** ditampilkan. |

> **Catatan Pasca-`FINISHED`**: Ketika pengguna menekan **Save Activity** (menyimpan ke `completed_activities`) atau memilih **Buang Sesi** dengan konfirmasi, sistem membersihkan sesi aktif dari IndexedDB lalu kembali ke `READY` (jika GPS masih tersedia) atau `IDLE`.

### 4.2 Diagram Transisi State

```mermaid
stateDiagram-v2
    [*] --> IDLE : "App Init"

    IDLE --> READY : "GPS Supported & Permission Granted"
    IDLE --> IDLE : "Permission Denied / Unavailable"

    READY --> IDLE : "Permission Revoked / GPS Lost"
    READY --> RECORDING : "User Tap Start [Guard: GPS Supported & Permitted]"

    RECORDING --> PAUSED : "User Tap Pause"
    RECORDING --> FINISHED : "User Hold/Confirm Finish"

    PAUSED --> RECORDING : "User Tap Resume [Start New Track Segment]"
    PAUSED --> FINISHED : "User Hold/Confirm Finish"

    FINISHED --> READY : "Save Activity or Confirmed Discard [GPS Ready]"
    FINISHED --> IDLE : "Save Activity or Confirmed Discard [No GPS]"

    state "Startup Recovery Flow" as Recovery {
        [*] --> CheckSnapshot
        CheckSnapshot --> PAUSED : "User Choose Resume [Recover Snapshot]"
        CheckSnapshot --> FINISHED : "User Choose Save Up To Last Point"
        CheckSnapshot --> IDLE : "User Choose Discard Snapshot"
    }
```

### 4.3 Matriks Transisi Valid & Pencegahan Duplikasi

| Dari State | Trigger / Aksi | Guard Validasi | Ke State | Efek Samping Terjamin |
| :--- | :--- | :--- | :--- | :--- |
| `IDLE` | `INIT_GPS_SUCCESS` | `navigator.geolocation` tersedia & izin diberikan | `READY` | Mulai `watchPosition` tunggal jika `watchId === null`. |
| `READY` | `START_WORKOUT` | `state === 'READY'` & izin valid | `RECORDING` | Unlock `AudioContext`, minta *Wake Lock*, buat `sessionId`, mulai segmen `0`, catat `startedAtMs`, aktifkan *UI tick* & *auto-save timer*, picu `WorkoutStarted`, *flush* IDB. |
| `RECORDING` | `PAUSE_WORKOUT` | `state === 'RECORDING'` | `PAUSED` | Kunci `lastPausedAtMs = now`, akumulasi `movingTimeMs`, hentikan penambahan jarak/titik trek, picu `WorkoutPaused`, *flush* IDB. |
| `PAUSED` | `RESUME_WORKOUT` | `state === 'PAUSED'` | `RECORDING` | Hitung `totalPausedMs += now - lastPausedAtMs`, naikkan `segmentIndex += 1`, reset acuan *last accepted point* agar tidak ada garis lurus antar jeda, picu `WorkoutResumed`, *flush* IDB. |
| `RECORDING` / `PAUSED` | `FINISH_WORKOUT` | Konfirmasi eksplisit (*hold/2-step*) | `FINISHED` | Finalisasi `movingTimeMs` & `elapsedTimeMs`, lepaskan *Wake Lock*, hentikan *UI tick* & *auto-save interval*, picu `WorkoutFinished`, *flush* akhir IDB. |
| `FINISHED` | `SAVE_ACTIVITY` | `state === 'FINISHED'` | `READY` / `IDLE` | Transaksi atomik IDB (`completed_activities.put` + hapus `active_session` & `active_track_points`), reset state in-memory. |
| `FINISHED` | `DISCARD_ACTIVITY` | Konfirmasi eksplisit | `READY` / `IDLE` | Hapus `active_session` & `active_track_points`, reset state in-memory. |
| *Startup* | `RECOVER_RESUME` | Snapshot valid di `active_session` | `PAUSED` | Muat titik dari `active_track_points`; masuk ke `PAUSED` (bukan langsung `RECORDING`) agar pergerakan saat aplikasi mati tidak dipalsukan menjadi lari; pengguna menekan *Resume* secara sadar. |

**Pencegahan Duplikasi Timer & GPS Watcher**:
- `GpsRecordingEngine` menyimpan `private watchId: number | null = null`. Pemanggilan `startWatching()` bersifat idempoten: jika `watchId !== null`, pemanggilan diabaikan.
- `WorkoutStateManager` menyimpan `private tickTimerId: number | null = null` dan `LocalStorageManager` menyimpan `private autoSaveTimerId: number | null = null`. Setiap start selalu memanggil `stopTimer()` terlebih dahulu (*clear-before-create*).
- Transisi yang tidak ada dalam matriks (mis. `START_WORKOUT` saat sudah `RECORDING`) ditolak secara deterministik dan dicatat sebagai *no-op warning*.

---

## 5. Database / IndexedDB Schema

Seluruh persistensi lokal menggunakan satu database IndexedDB bernama **`runners_db`** (`version: 1`). Desain memisahkan metadata sesi aktif (`active_session`) dari titik GPS (`active_track_points`) agar proses *periodic auto-save* hanya melakukan penulisan *append* untuk titik baru ($O(\Delta)$), bukan menulis ulang seluruh array ribuan koordinat setiap beberapa detik.

### 5.1 Entity-Relationship Diagram

```mermaid
erDiagram
    ACTIVE_SESSION ||--o{ ACTIVE_TRACK_POINTS : "has append-only points (sessionId)"
    ACTIVE_SESSION {
        string id PK "Singleton: 'current'"
        string sessionId "UUID v4"
        string status "RECORDING | PAUSED | FINISHED"
        number startedAtMs
        number updatedAtMs
        number movingTimeMs
        number totalPausedMs
        number movingDistanceMeters
        number segmentIndex
        number pointCount
        number revision
    }
    ACTIVE_TRACK_POINTS {
        number id PK "autoIncrement"
        string sessionId FK
        number seq "Monotonic sequence per session"
        number segmentIndex
        number lat
        number lng
        number accuracy
        number timestampMs
        number cumulativeDistanceMeters
    }
    COMPLETED_ACTIVITIES {
        string id PK "UUID v4"
        number startedAtMs
        number finishedAtMs
        number movingTimeMs
        number elapsedTimeMs
        number distanceMeters
        number averagePaceSecPerKm
        number pointCount
        number schemaVersion
    }
    PREFERENCES {
        string key PK "'feedback_prefs'"
        boolean audioEnabled
        boolean voiceEnabled
        boolean hapticEnabled
        string voiceLocale
    }
```

### 5.2 Definisi Object Stores & Tipe TypeScript

1. **Object Store `active_session`** (`keyPath: 'id'`, kunci tunggal `'current'`)
   - Menyimpan ringkasan status terakhir sesi yang belum disimpan ke riwayat final.
2. **Object Store `active_track_points`** (`keyPath: 'id'`, `autoIncrement: true`)
   - Index `by_session`: `sessionId` (non-unique) — untuk mengambil seluruh titik sesi saat pemulihan atau *Save Activity*, dan menghapus titik saat selesai.
   - Index `by_session_seq`: `['sessionId', 'seq']` (`unique: true`) — menjamin tidak ada duplikasi urutan titik saat *flush* ulang.
3. **Object Store `completed_activities`** (`keyPath: 'id'`)
   - Index `by_startedAt`: `startedAtMs` (non-unique) — untuk mengurutkan riwayat aktivitas lokal dari yang terbaru.
4. **Object Store `preferences`** (`keyPath: 'key'`)
   - Menyimpan preferensi pengguna secara lokal antar sesi.

```typescript
export type PersistedWorkoutStatus = 'RECORDING' | 'PAUSED' | 'FINISHED';

export interface LapSplitRecord {
  lapNumber: number;              // 1, 2, 3, ...
  targetDistanceMeters: number;   // 1000, 2000, 3000, ...
  lapDistanceMeters: number;      // 1000 (atau sisa saat evaluasi ringkasan bila relevan)
  splitDurationMs: number;        // Moving time khusus lap ke-N (hasil interpolasi)
  splitPaceSecPerKm: number;      // splitDurationMs / 1000
  cumulativeMovingTimeMs: number; // Moving time kumulatif pada batas kilometer
  completedAtMs: number;          // Wall-clock timestamp terinterpolasi
}

export type ActivityMode = 'run' | 'walk' | 'run_walk';
export type IntervalPhase = 'run' | 'walk' | 'cooldown' | 'complete';

export interface RunWalkConfig {
  presetId: '1_1' | '2_1' | '3_1' | '5_1' | 'custom';
  runDurationSec: number;
  walkDurationSec: number;
  cooldownDurationSec: number;   // 0 = Off
  targetRounds: number;          // 0 = Open (ulangi sampai Finish / Cool Down manual)
  startWith: 'run' | 'walk';
}

export interface IntervalSplitRecord {
  index: number;
  phase: 'run' | 'walk' | 'cooldown';
  round: number;
  durationMs: number;
  distanceMeters: number;
  paceSecPerKm: number | null;
  cumulativeMovingTimeMs: number;
}

export interface TrackPointRecord {
  id?: number;                    // Auto-increment key di IndexedDB
  sessionId: string;
  seq: number;                    // 0, 1, 2, ...
  segmentIndex: number;           // Bertambah setiap Resume agar segmen terpisah
  phaseType?: 'run' | 'walk' | 'cooldown'; // Label fase untuk pewarnaan rute
  lat: number;
  lng: number;
  accuracy: number;
  timestampMs: number;
  cumulativeDistanceMeters: number;
}

export interface ActiveSessionRecord {
  id: 'current';
  schemaVersion: 2;               // Backward-compatible pembacaan v1 & v2
  activityMode: ActivityMode;
  sessionId: string;
  status: PersistedWorkoutStatus;
  startedAtMs: number;
  updatedAtMs: number;
  lastActiveSegmentStartMs: number | null;
  lastPausedAtMs: number | null;
  accumulatedMovingTimeMs: number;
  accumulatedPausedTimeMs: number;
  movingDistanceMeters: number;
  steps: number;
  stepSensorConfirmed: boolean;
  segmentIndex: number;
  pointCount: number;
  laps: LapSplitRecord[];
  lastCompletedLapBoundaryMs: number;
  runWalkConfig?: RunWalkConfig;
  intervalState?: Record<string, unknown> | null;
  revision: number;
}

export interface CompletedActivityRecord {
  id: string;                     // sama dengan sessionId
  schemaVersion: 2;               // Record v1 tetap dinormalisasi ke mode 'run'
  activityMode: ActivityMode;
  startedAtMs: number;
  finishedAtMs: number;
  savedAtMs: number;
  movingTimeMs: number;
  elapsedTimeMs: number;
  distanceMeters: number;
  averagePaceSecPerKm: number | null;
  steps?: number | null;          // Hanya terisi di mode Walk bila sensor aktif
  stepSource?: 'device_motion' | 'unavailable';
  laps: LapSplitRecord[];
  effortRating?: 'easy' | 'moderate' | 'hard' | null;
  runWalkConfig?: RunWalkConfig | null;
  intervalSplits?: IntervalSplitRecord[];
  phaseSummary?: Record<'run' | 'walk' | 'cooldown', { durationMs: number; distanceMeters: number; paceSecPerKm: number | null; count: number }> | null;
  segments: Array<{
    segmentIndex: number;
    points: Array<{
      lat: number;
      lng: number;
      accuracy: number;
      timestampMs: number;
      cumulativeDistanceMeters: number;
      phaseType?: 'run' | 'walk' | 'cooldown';
    }>;
  }>;
}

export interface FeedbackPreferencesRecord {
  key: 'feedback_prefs';
  audioEnabled: boolean;
  voiceEnabled: boolean;
  hapticEnabled: boolean;
  countdownEnabled: boolean;
  daylightMode: boolean;
  focusMetricsMode: boolean;
  talkTestEnabled: boolean;
  activityMode: ActivityMode;
  runWalkConfig: RunWalkConfig;
  updatedAtMs: number;
}
```

### 5.3 Strategi Auto-Save, Transaksi Atomik & Integritas Data

- **Periodic Auto-Save**: Timer berjalan setiap `5000 ms` (dapat dikonfigurasi) selama state `RECORDING` atau `PAUSED`. Penulisan hanya terjadi jika ada titik baru di *in-memory buffer* atau perubahan metadata (*dirty flag*), sehingga baterai tidak boros saat sesi diam.
- **Immediate Event Flush**: Penulisan paksa segera dijalankan pada kejadian: `START`, `AUTO_LAP`, `PAUSE`, `RESUME`, `FINISH`, serta event browser `visibilitychange` (saat `document.visibilityState === 'hidden'`) dan `pagehide`.
- **Single-Queue Transaction Serializer**: Semua operasi tulis ke IndexedDB melewati antrean Promise berurutan agar *flush* berkala tidak pernah bertabrakan (*race condition*) dengan *flush* instan atau *Save Activity*.
- **Atomic Save Activity**: Saat pengguna menyimpan aktivitas, satu transaksi `readwrite` mencakup `completed_activities`, `active_session`, dan `active_track_points`:
  1. Baca & rakit segmen dari `active_track_points` untuk `sessionId`.
  2. Tulis objek final ke `completed_activities`.
  3. Hapus `active_session['current']` dan seluruh entri `active_track_points` milik `sessionId`.
  4. Jika transaksi gagal di tengah jalan, seluruh operasi di-*rollback* otomatis oleh IndexedDB sehingga data sesi aktif tidak pernah terhapus sebelum data final aman.
- **Recovery & Replay Integrity Check**: Saat startup, jika `active_session` ditemukan, sistem memverifikasi apakah `pointCount` cocok dengan jumlah titik di `active_track_points`. Jika terjadi selisih akibat halaman tertutup tepat di antara dua penulisan, sistem menghitung ulang `movingDistanceMeters` dan `laps` dari titik valid di `active_track_points` (*deterministic replay*) dan menyambungkan `movingTimeMs` secara aman tanpa mengarang pergerakan selama jeda aplikasi tertutup.
- **Persistent Storage**: Saat sesi pertama disimpan, aplikasi memanggil `navigator.storage?.persist?.()` secara *best-effort* untuk mengurangi risiko *eviction* oleh browser.

---

## 6. GPS Recording Algorithm

Seluruh algoritma dijalankan pada koordinat GPS mentah secara *real-time* menggunakan *timestamp* perangkat/GPS. Tidak ada algoritma yang memanipulasi data untuk memperbesar jarak atau mengklaim metrik yang tidak terukur.

### 6.1 Diagram Pipeline Pemrosesan Titik GPS

```mermaid
flowchart TD
    Raw["Raw GeolocationPosition (lat, lng, accuracy, timestamp)"] --> AccCheck{"accuracy <= maxAcceptedAccuracyMeters?"}
    AccCheck -- "Tidak" --> RejectAcc["Tolak Titik; Update Accuracy Indicator Saja"]
    AccCheck -- "Ya" --> StateCheck{"State == RECORDING?"}
    StateCheck -- "Tidak (READY / PAUSED)" --> MarkerOnly["Update User Marker & Accuracy Badge; Jangan Hitung Jarak"]
    StateCheck -- "Ya" --> FirstPt{"Titik Pertama di Segmen Aktif?"}
    FirstPt -- "Ya" --> AcceptAnchor["Terima Sebagai Anchor Segmen (delta = 0)"]
    FirstPt -- "Tidak" --> TimeGate{"deltaTimeMs >= minDeltaTimeMs?"}
    TimeGate -- "Tidak" --> IgnoreDup["Abaikan Titik Duplikat / Timestamp Mundur"]
    TimeGate -- "Ya" --> Haversine["Hitung Jarak Geodesik Haversine (deltaMeters) & speedMps"]
    Haversine --> SpeedGate{"speedMps <= maxHumanSpeedMps?"}
    SpeedGate -- "Tidak" --> RejectSpike["Tolak GPS Outlier / Teleportasi"]
    SpeedGate -- "Ya" --> DriftGate{"deltaMeters >= adaptiveMinDisp & speedMps >= minMovingSpeed?"}
    DriftGate -- "Tidak (Drift Saat Diam)" --> SuppressDrift["Tahan sebagai Diam; Jangan Tambah Jarak; Evaluasi Pace Stale"]
    DriftGate -- "Ya" --> AcceptMove["Terima Titik: Tambah Moving Distance & Moving Window"]
    AcceptMove --> LapCheck{"newCumDist >= nextLapKm * 1000?"}
    LapCheck -- "Ya" --> InterpLap["Hitung Split Pace via Interpolasi Linier & Catat Auto Lap"]
    LapCheck -- "Tidak" --> UpdatePace["Update Smoothed Current Pace & Average Pace"]
    InterpLap --> UpdatePace
```

### 6.2 Perhitungan Jarak (Haversine Formula)

Jarak permukaan bola antar dua koordinat $(\phi_1, \lambda_1)$ dan $(\phi_2, \lambda_2)$ dalam radian menggunakan jari-jari rata-rata bumi $R = 6.371.000\text{ m}$:

$$\Delta\phi = \phi_2 - \phi_1, \quad \Delta\lambda = \lambda_2 - \lambda_1$$

$$a = \sin^2\left(\frac{\Delta\phi}{2}\right) + \cos(\phi_1)\cos(\phi_2)\sin^2\left(\frac{\Delta\lambda}{2}\right)$$

$$d = 2 R \cdot \operatorname{atan2}\left(\sqrt{a}, \sqrt{1 - a}\right)$$

### 6.3 Mekanisme Filtering GPS (GPS Engine 3.0)

1. **Coordinate Validity, Clock Normalization & iOS Precise Location Check** (`src/engines/gps-math.ts`, `src/engines/gps-state.ts`):
   - Menolak koordinat keluar batas, *Null Island* `(0, 0)`, `accuracy <= 0`, dan `timestamp <= 0`.
   - `TimestampNormalizer` menolak timestamp duplikat/mundur serta fix cache OS usang (`> 15 s` sebelum `receivedAtMs` pada fix pertama) dan melacak *clock skew*.
   - `GpsSignalStateMachine` (`NO_SIGNAL`, `ACQUIRING`, `LOCKED`, `DEGRADED`, `LOST`, `RECOVERING`) mendeteksi kondisi **iOS Precise Location OFF** (`>= 3` fix beruntun dengan `accuracy >= 500 m`).
2. **Accuracy-Aware 2D Local-ENU Constant-Velocity Kalman Filter** (`src/engines/gps-kalman.ts`):
   - Memproyeksikan `(lat, lng)` ke koordinat kartesius meter lokal (*East-North-Up*) terhadap origin segmen.
   - Menggunakan matriks kovarians 2×2 terpisah per sumbu dengan variansi pengukuran sejati $R = \max(\sigma_{\min}, \text{accuracy})^2$ (tanpa potongan `effAcc` maupun *gain floor*). Titik buruk (`35–48 m`) secara otomatis diredam kuat ($K \approx 0.05\text{–}0.15$) sementara titik rapat (`5–10 m`) tetap presisi di tikungan.
   - Menghitung jarak inovasi **Mahalanobis** untuk menolak lonjakan multipath secara statistik (`mahalanobis > 4.5`).
3. **Outlier, Acceleration Plausibility & Anti-Teleport Gap Recovery** (`src/engines/gps-engine.ts`):
   - Kecepatan segmen dibatasi per mode (`9.5 m/s` pada `run`, `4.5 m/s` pada `walk`) ditambah gerbang akselerasi fisik (`5.0 m/s²` / `3.5 m/s²`).
   - **Anti-Teleportasi**: Jika 3 outlier beruntun konsisten satu sama lain (mis. keluar terowongan atau pindah cluster multipath) atau terjadi *blind signal gap* (`rawGapMs > 15 s` dengan jarak `> 25 m` / `> 20 s`), sistem membuat **segmen baru (`segmentBreak: true`, `deltaMeters = 0`)** alih-alih menambahkan jarak lonjakan teleportasi.
4. **Hysteresis Stationary Drift Suppression (`MotionStateMachine`)**:
   - Memisahkan state `STATIONARY`, `STARTING`, `MOVING`, dan `STOPPING`.
   - Saat `STATIONARY`, berlaku ambang drift ketat hingga `8.0 m` (`run`) / `6.0 m` (`walk`); saat sudah `MOVING`, berlaku ambang lanjutan lebih rapat (`1.6 m` / `1.3 m`) agar jogging pelan dan tikungan lintasan tetap akurat.
   - Titik drift yang ditolak **tidak pernah** memperbarui wall-clock pace atau mempertahankan *phantom pace*.
5. **Dual-Stream Raw Telemetry Preservation**:
   - Setiap `TrackPoint` menyimpan koordinat terfilter + `rawLat`/`rawLng` + `altitudeMeters`, dan `RawTelemetryBuffer` menyimpan hingga 20.000 fix mentah lengkap beserta alasan terima/tolak untuk diagnostik & ekspor JSON (`exportRawGpsTelemetryJson()`).
6. **Current Pace 3.0 & Pemisahan Auto Lap vs Manual Lap** (`src/engines/gps-pace.ts`, `src/engines/gps-math.ts`):
   - `RollingPaceEstimator` menggunakan sub-span preferensi `>= 3.0 s` (fallback `>= 2.0 s` saat awal), **3-sample median filter** anti-spike, *adaptive EMA* (`0.30` stabil → `0.42–0.56` saat akselerasi/deselerasi terkonfirmasi), dan *confidence-gated Doppler fusion* (`accuracy <= 20 m`).
   - Auto Lap 1 KM menghitung target & batas waktu secara terpisah dari Manual Lap (`isManual: true`), dan *Best KM / Best 1K PR* hanya mengevaluasi lap 1 KM penuh non-manual.
   - `AutoPauseDetector` 3.0 terintegrasi dengan `MotionStateMachine`, kalibrasi mode `walk`/`run`, evaluasi berbasis timer tick saat GPS silent, dan konfirmasi 2-titik untuk *auto-resume*.

### 6.7 Tabel Parameter Terkonfigurasi (`DEFAULT_GPS_CONFIG` — Engine 3.0)

Seluruh nilai default di bawah ini disinkronkan dengan `src/engines/gps-math.ts`:

| Parameter | Nilai Default (`run` / `walk`) | Alasan Teknis & Fisik |
| :--- | :--- | :--- |
| `maxAcceptedAccuracyMeters` / `softAccuracyMaxMeters` | `35 m` / `48 m` | Lock awal mensyaratkan `<= 35 m`; saat `RECORDING`, fix `35–48 m` masuk tier `DEGRADED` dan diredam secara kuadratik oleh ENU Kalman ($R = \text{acc}^2$). |
| `goodAccuracyMaxMeters` / `fairAccuracyMaxMeters` | `12 m` / `25 m` | Indikator jujur kualitas sinyal sebelum dan selama sesi lari. |
| `minDeltaTimeMs` | `800 ms` | Mencegah burst duplikat browser memicu pembagian kecepatan tidak stabil. |
| `maxHumanSpeedMps` | `9.5 m/s` (`run`), `4.5 m/s` (`walk`) | Mencakup sprint interval manusia sambil menolak lonjakan cell-tower/multipath. |
| `maxAccelerationMps2` | `5.0 m/s²` (`run`), `3.5 m/s²` (`walk`) | Menyaring akselerasi non-fisik pada kecepatan tinggi. |
| `minDisplacementMeters` / `movingMinDisplacementMeters` | `2.0 m` / `1.6 m` (`run`); `1.8 m` / `1.3 m` (`walk`) | Hysteresis antara kondisi diam dan kondisi bergerak aktif. |
| `stationaryAccuracyMultiplier` / `maxAdaptiveDriftMeters` | `0.18` / `8.0 m` (`run`), `6.0 m` (`walk`) | Menahan *random walk* diam saat akurasi memburuk (25–48 m). |
| `stationarySpeedThresholdMps` | `0.45 m/s` (`run`), `0.35 m/s` (`walk`) | Ambang kecepatan gerak minimum terkalibrasi per mode. |
| `kalmanProcessNoiseMps` / `kalmanMinAccuracyMeters` | `1.4` (`run`) / `1.1` (`walk`), min acc `3.5 m` | Deviasi standar akselerasi model *constant-velocity* 2D ENU. |
| `mahalanobisOutlierThreshold` | `4.5` | Batas inovasi statistik 2D untuk menolak multipath mendadak saat akurasi `> 12 m`. |
| `maxSignalGapMs` | `15000 ms` | Celah raw fix `> 15 s` (dengan perpindahan `> 25 m` atau `> 20 s`) memicu *segment break* bersih. |
| `currentPaceWindowSeconds` / `minPaceWindowDistanceMeters` | `10 s` / `5 m` (`run`), `4 m` (`walk`) | Jendela bergulir untuk sub-span `>= 3 s` + median 3 sampel. |
| `currentPaceEmaAlpha` / `currentPaceStaleTimeoutMs` | `0.30` (adaptive up to `0.56`) / `8000 ms` | Stabil saat *cruising*, responsif saat perubahan pace nyata, jujur `--:--` saat stale. |
| `minDistanceForAvgPaceMeters` / `autoLapDistanceMeters` | `15 m` / `1000 m` | Mencegah pace rata-rata ekstrem di meter pertama; auto lap tepat tiap 1 KM. |
| `uiTickIntervalMs` / `autoSaveIntervalMs` | `1000 ms` / `5000 ms` | Efisiensi CPU/baterai 1 Hz display tick dengan *auto-save* IndexedDB berkala + *lifecycle flush*. |

---

## 7. Error Handling Strategy

Prinsip utama penanganan galat: **kegagalan fitur sekunder tidak boleh menghentikan perekaman inti**, **tidak ada error yang ditelan diam-diam**, dan **setiap pesan kepada pengguna harus jujur dan dapat ditindaklanjuti**.

| Modul | Skenario Error | Kode / Deteksi | Strategi Pemulihan & Dampak ke User |
| :--- | :--- | :--- | :--- |
| **GPS Engine** | Browser tidak mendukung Geolocation | `!('geolocation' in navigator)` | Tetap di `IDLE`, nonaktifkan tombol *Start*, tampilkan pesan bahwa browser tidak mendukung pelacakan GPS. |
| **GPS Engine** | Izin lokasi ditolak (`PERMISSION_DENIED`) | `error.code === 1` | Transisi ke `IDLE` (atau jika terjadi saat sesi aktif, pindah aman ke `PAUSED` + *flush* IDB agar data selamat), tampilkan panduan mengaktifkan izin lokasi di pengaturan browser/OS. |
| **GPS Engine** | Sinyal tidak tersedia (`POSITION_UNAVAILABLE`) atau `TIMEOUT` | `error.code === 2` / `3` | **Jangan hentikan sesi aktif**. Ubah `GpsAccuracyBadge` ke `Mencari Sinyal`, biarkan `watchPosition` terus mencoba menerima pembaruan berikutnya, dan set *current pace* ke `--:--` setelah *stale timeout*. |
| **Local Storage** | IndexedDB tidak tersedia (mis. mode privat ketat) | `indexedDB.open` melempar error / `null` | Tetap izinkan perekaman di memori (*in-memory fallback*), tampilkan peringatan persisten bahwa *auto-save* & penyimpanan riwayat lokal tidak aktif pada mode browser ini. |
| **Local Storage** | Kuota penyimpanan penuh (`QuotaExceededError`) | `err.name === 'QuotaExceededError'` | Hentikan penulisan tambahan tanpa menghentikan timer/GPS aktif, beri peringatan jelas kepada pengguna agar mengekspor/menghapus riwayat lama atau mengosongkan ruang penyimpanan perangkat. |
| **Local Storage** | Snapshot aktif rusak / tidak konsisten | Validasi skema gagal saat startup | Jalankan *deterministic replay* dari `active_track_points` bila tersedia; jika tetap rusak tak terbaca, tawarkan pembuangan snapshot rusak secara aman agar aplikasi tidak terkunci (*crash loop*). |
| **Audio & Haptic** | `AudioContext` diblokir kebijakan *autoplay* | `ctx.state === 'suspended'` | Panggil `ctx.resume()` secara eksplisit di dalam handler klik *Start*; jika tetap gagal, lanjutkan tanpa suara dan andalkan fallback visual. |
| **Audio & Haptic** | `SpeechSynthesis` kosong / suara offline tidak tersedia | `getVoices().length === 0` atau event `onerror` | Catat status degradasi, tetap jalankan nada *Web Audio* (jika aktif) + *fallback* visual banner; jangan pernah melempar *unhandled exception*. |
| **Audio & Haptic** | `Vibration API` tidak didukung (mis. iOS Safari) | `!('vibrate' in navigator)` | Tandai toggle *Vibration* sebagai *Tidak didukung di perangkat ini* di UI pengaturan dan gunakan *fallback* visual singkat. |
| **Wake Lock** | Permintaan ditolak (baterai lemah/hemat daya OS) atau dilepas otomatis saat pindah tab | `wakeLock.request` *reject* / event `release` | Tidak menghentikan perekaman; tampilkan catatan informatif non-intrusif agar layar tetap dijaga menyala, dan otomatis coba akuisisi ulang saat `visibilitychange` kembali `visible`. |
| **Route Canvas** | Gagal memuat *map tiles* (offline) | Event `onerror` pada pemuatan tile OSM | Tangani error tile secara tenang (*suppress fatal crash*), biarkan kanvas menampilkan *grid* bersih + *scale bar* beserta garis rute (*polyline*) dan posisi pelari secara penuh. |
| **Route Canvas** | Mode Co-Pilot (tanpa GPS) atau 0 titik rute | `coPilotMode === true` atau `totalRoutePoints === 0` | Tidak menunggu sinyal GPS; ringkasan & Story card menyembunyikan kotak peta kosong dan menonjolkan **Moving Time** sebagai angka utama. |

---

## 8. Browser Compatibility Matrix & Platform Limitations

### 8.1 Matriks Kompatibilitas Web API

| Kemampuan / Web API | Android Chrome | iOS Safari (Tab Browser) | iOS PWA (Home Screen) | Desktop Modern (Dev/QA) | Strategi MVP V1 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Geolocation (`watchPosition`)** | Didukung penuh | Didukung (butuh HTTPS + izin per sesi/situs) | Didukung (terkadang sensitif terhadap *suspend* OS) | Didukung (sering memakai IP/Wi-Fi, bukan GPS sejati) | Wajib dengan *feature detection* & *accuracy indicator*. |
| **IndexedDB** | Didukung penuh | Didukung (tunduk pada kebijakan kuota/eviction WebKit) | Didukung | Didukung penuh | Penyimpanan lokal utama + `navigator.storage.persist()` *best-effort*. |
| **Web Audio API** | Didukung penuh | Didukung (wajib di-`unlock` dari gestur sentuh) | Didukung (wajib *unlock*) | Didukung penuh | Inisialisasi saat ketukan *Start*. |
| **SpeechSynthesis API** | Didukung (termasuk suara lokal & jaringan) | Didukung (sering terikat *mute/silent switch* fisik iPhone) | Didukung | Didukung | Prioritaskan suara lokal (`localService: true`) + antrean + fallback. |
| **Vibration API** | Didukung penuh | **Tidak didukung** (`navigator.vibrate` tidak ada) | **Tidak didukung** | Bervariasi (umumnya *no-op* di desktop) | Deteksi kapabilitas; nonaktifkan/tandai jujur di UI + fallback visual. |
| **Screen Wake Lock API** | Didukung penuh (Chrome 84+) | Didukung (mulai iOS 16.4+) | Didukung sebagian (ada catatan *bug* historis di mode standalone versi iOS tertentu) | Didukung | *Feature detection*, *re-acquire* saat `visibilitychange`, + fallback pesan. |
| **HTML5 Canvas 2D (Route Map)** | Didukung penuh | Didukung penuh | Didukung penuh | Didukung penuh | Rendering Web Mercator tanpa dependensi WebGL eksternal; fallback *grid + scale bar* otomatis saat offline. |
| **DeviceMotionEvent (Steps di Walk)** | Didukung (butuh HTTPS, halaman aktif) | Didukung (wajib `requestPermission()` via klik tombol) | Didukung (wajib `requestPermission()`) | Umumnya **tidak ada** akselerometer | Hanya hitung saat `RECORDING`; tunggu konfirmasi sampel nyata sebelum menampilkan angka, atau tampilkan `--` (`Sensor N/A`) secara jujur. |

### 8.1b Strategi Antrean Suara (*Audio Coach V4* — Neural Voice Pack, Priority Queue & Bilingual)
- **Offline Neural Voice Packs (`ID` & `EN`)** (`src/engines/audio-voice-pack.ts`, `public/audio/`): Memutar klip suara neural (Bahasa Indonesia & Inggris) berbasis Web Audio *buffer concatenation* dengan *sample-accurate silence trimming* dan caching offline via Service Worker.
- **Priority Queue**: Event berurutan (`Kilometer Completed`, transisi fase, `DISTANCE_APPROACHING`, `BREATH_CHECK`, `PACER_UPDATE`) masuk antrean terurut prioritas sehingga tidak saling memotong; event kontrol (`WORKOUT_PAUSED`, `WORKOUT_RESUMED`, `WORKOUT_FINISHED`, countdown `3-2-1`) memotong segera agar respons instan.
- **Fallback Berlapis**: Jika Voice Pack belum diunduh/gagal, sistem fallback ke `SpeechSynthesis` (dengan filter suara robotik + *watchdog timer*) → nada Web Audio → **visual banner lokal (ID & EN)**.

### 8.2 Dokumentasi Keterbatasan Platform (Wajib Diketahui Tim & Pengguna)

1. **iOS Safari**:
   - Sangat agresif menghentikan eksekusi JavaScript dan aliran `watchPosition` dalam hitungan detik ketika layar dikunci atau pengguna berpindah ke aplikasi lain.
   - Tidak mendukung **Vibration API** sama sekali.
   - Suara dari `Web Audio` dan `SpeechSynthesis` dapat terdengar pelan atau terhenti bila tombol *Silent/Ring* fisik iPhone dalam posisi bisu atau saat berpindah fokus audio dengan aplikasi pemutar musik.
2. **Android Chrome**:
   - Umumnya lebih toleran terhadap *Wake Lock* dan mendukung *Vibration API* serta *SpeechSynthesis* dengan baik.
   - Namun, sistem operasi Android dari beberapa vendor (*aggressive battery saver / OEM background killer*) tetap dapat menidurkan tab Chrome apabila layar dimatikan atau aplikasi diminimalkan.
3. **Background Execution (Batasan Kritis)**:
   - **Aplikasi web / PWA tidak dapat menjanjikan perekaman GPS di latar belakang (*background*) yang andal seperti aplikasi native atau sportwatch.** Tidak ada Web API standar lintas platform pada iOS dan Android yang mengizinkan perekaman GPS kontinu saat layar terkunci atau tab berada di latar belakang tanpa dihentikan oleh OS.
   - Oleh karena itu, **MVP V1 mengutamakan perekaman selama halaman aktif di layar depan (*foreground-active*)**, mengandalkan *Screen Wake Lock*, penghitungan waktu berbasis *timestamp*, dan *periodic auto-save* untuk pemulihan bila terjadi gangguan yang dapat dipulihkan.
4. **Screen Wake Lock**:
   - Wajib diminta saat tab aktif dan terlihat; otomatis dilepas oleh browser ketika pengguna berpindah tab/aplikasi atau mengunci layar, serta dapat ditolak ketika mode hemat baterai ekstrem aktif. Sistem wajib mengakuisisi ulang pada event `visibilitychange` saat status masih `RECORDING`.
5. **Web Bluetooth**:
   - **Tidak didukung di iOS Safari/WebKit** dan **secara eksplisit berada di luar cakupan MVP V1** (tidak ada integrasi sensor detak jantung, *cadence*, Garmin, atau COROS).
6. **Speech Synthesis**:
   - Daftar suara (`speechSynthesis.getVoices()`) sering kali dimuat secara asinkron (memerlukan listener `voiceschanged`). Pada kondisi offline, suara berbasis *cloud* akan gagal; oleh karena itu *Audio & Haptic Manager* memprioritaskan *voice* dengan `localService === true` dan selalu menyediakan isyarat nada *Web Audio* serta banner visual sebagai cadangan.
7. **Vibration API**:
   - Tidak tersedia pada iOS Safari dan beberapa browser desktop. Antarmuka pengaturan wajib menampilkan status jujur ("Tidak didukung di browser/perangkat ini") alih-alih membiarkan pengguna menyangka fitur getar rusak.

---

## 9. Security Considerations

Meskipun MVP V1 tidak memiliki backend maupun akun pengguna, data lokasi (*GPS track*) bersifat sensitif secara privasi sehingga aspek keamanan sisi klien tetap wajib ditegakkan:

1. **Secure Context Wajib (HTTPS)**:
   - Geolocation API dan Screen Wake Lock API diblokir oleh browser modern pada konteks non-HTTPS (kecuali `localhost` untuk pengembangan). Deployment produksi wajib menggunakan **HTTPS** penuh dengan header `Strict-Transport-Security` (HSTS).
2. **Content Security Policy (CSP) & Header Keamanan**:
   - Terapkan `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, dan `Permissions-Policy` yang hanya mengizinkan `geolocation=(self)` serta `screen-wake-lock=(self)`.
   - Untuk mendukung *tile* peta dan *snap-to-road* opsional secara aman tanpa melonggarkan eksekusi skrip:
     - `img-src 'self' data: blob: <origin-tile-OSM>` dan `connect-src 'self' <origin-tile-OSM> <origin-OSRM>`.
     - Hindari `unsafe-eval` dan batasi `script-src` seminimal mungkin sesuai build Next.js.
3. **Privasi Data Lokasi (Local-Only Guarantee)**:
   - Koordinat GPS pengguna tidak pernah dikirim ke server aplikasi maupun layanan analitik pihak ketiga.
   - Aksi **Buang Sesi** maupun penghapusan aktivitas tersimpan menghapus catatan koordinat terkait secara permanen dari IndexedDB.
4. **Validasi Skema Data Lokal (Defense-in-Depth)**:
   - Seluruh objek yang dibaca kembali dari IndexedDB (`active_session`, `active_track_points`, `completed_activities`, `preferences`) divalidasi tipe, rentang angka (`lat` $\in [-90, 90]$, `lng` $\in [-180, 180]$, angka non-`NaN`, `schemaVersion`), sebelum dirender atau dipulihkan ke state aplikasi.
5. **Kepatuhan Kebijakan Penggunaan OpenStreetMap**:
   - Menampilkan atribusi wajib (`© OpenStreetMap contributors`) pada komponen peta.
   - Menggunakan URL penyedia *tile* yang dapat dikonfigurasi via variabel lingkungan (`NEXT_PUBLIC_MAP_STYLE_URL` / `NEXT_PUBLIC_OSM_TILE_URL`) agar tidak melanggar *Tile Usage Policy* OSM bila trafik produksi meningkat (memungkinkan migrasi cepat ke penyedia *tile* komersial/self-hosted tanpa mengubah kode aplikasi).

---

## 10. Testing Strategy

Strategi pengujian dirancang berjenjang dari fungsi matematika murni hingga uji lapangan perangkat nyata:

### 10.1 Unit Testing (Logika Murni & Deterministik)
- **Target**: `Haversine`, filter akurasi, filter *spike/teleportation*, peredam *stationary drift*, pemisahan segmen *Pause/Resume*, perhitungan *Moving Time vs Elapsed Time*, *Smoothed Current Pace* (*rolling window* + *EMA* + *stale timeout*), *Average Pace*, serta *Auto Lap* 1 KM berbasis jarak kumulatif dengan interpolasi linier.
- **Fixture Sintetis & Rekaman GPS**:
  - *Trace Diam* (koordinat bergetar acak 3–6 m selama 2 menit → jarak tambahan harus mendekati 0 m dan *Current Pace* menjadi `null`).
  - *Trace Outlier* (1 titik melompat 500 m dalam 1 detik → harus ditolak tanpa memutus segmen yang benar).
  - *Trace Pause & Move* (berlari 400 m → Pause → berpindah 300 m → Resume → berlari 600 m → total jarak harus tepat ~1000 m, *Elapsed Time > Moving Time*, dan *Auto Lap* 1 KM terpicu di akhir segmen kedua).
  - *Trace Multi-Kilometer* (3.2 km → memverifikasi 3 entri *Auto Lap* dengan jumlah $\sum \Delta T_{\text{lap}}$ konsisten dengan waktu interpolasi pada 3.00 km).

### 10.2 Integration Testing (Mocked Browser APIs)
- **State Machine & Anti-Duplikasi**: Pengujian transisi `IDLE -> READY -> RECORDING -> PAUSED -> RECORDING -> FINISHED`, validasi penolakan transisi ilegal, serta simulasi *React StrictMode double-mount* untuk memastikan hanya ada tepat 1 `watchPosition` dan 1 *timer* aktif.
- **IndexedDB & Recovery (`fake-indexeddb`)**:
  - Menguji *buffered append-only auto-save* (`active_session` + `active_track_points`).
  - Menguji simulasi *hard refresh* di tengah sesi (`RECORDING` → re-inisialisasi *coordinator* → memverifikasi dialog pemulihan memulihkan titik, jarak, *laps*, dan masuk ke state `PAUSED`).
  - Menguji transaksi atomik *Save Activity* (data masuk `completed_activities` dan store sesi aktif bersih, serta *rollback* bila terjadi error).
- **Audio, Voice, Haptic & Wake Lock Fallbacks**: Menguji kombinasi perangkat mendukung penuh vs iOS Safari (tanpa `navigator.vibrate`, tanpa `WakeLock`, atau `speechSynthesis` kosong) untuk memastikan tidak ada *unhandled rejection* dan *fallback* visual terpancar benar.

### 10.3 E2E & Offline Resilience Testing
- Mensimulasikan sesi lari lengkap di browser *headless* mobile viewport (`390×844`): izin GPS diberikan → *Start* → injeksi *mock geolocation stream* melintasi >1.0 km → *offline network mode* diaktifkan → *Pause* & *Resume* → *Finish* → *Save Activity*.
- Memverifikasi bahwa saat jaringan diputus di tengah lari: tidak ada error fatal dari pemuatan tile OSM, garis rute tetap tergambar di atas grid bersih, notifikasi event lokal terpanggil, *auto-save* berjalan, dan setelah *reload* halaman sesi terpulihkan dengan utuh.

### 10.4 Real-Device Field Testing Protocol
- Pengujian lapangan wajib pada minimal **1 perangkat Android (Chrome)** dan **1 perangkat iPhone (iOS Safari)** di luar ruangan (langit terbuka & area urban ringan):
  - Membandingkan total jarak dan *split* 1 KM dengan perangkat referensi (sportwatch atau lintasan terukur) untuk memvalidasi deviasi dan mengkalibrasi `DEFAULT_GPS_CONFIG`.
  - Memverifikasi perilaku *Screen Wake Lock*, keterbacaan di bawah sinar matahari, kejelasan pengumuman suara tiap 1 KM saat berjalan/berlari, serta memantau konsumsi memori selama sesi ≥ 60 menit.

---

## 11. Folder Structure (Actual Codebase — V4.0)

Struktur direktori aktual berbasis **Next.js 16 App Router + React 19** dengan pemisahan tegas antara lapisan UI (`app/`, `components/`, `hooks/`) dan modul *headless* (`engines/`, `lib/`):

```text
RunTracker/
├── docs/
│   ├── PRD.md                                  # PRD V4.0 (Positioning, Fitur & Batasan)
│   ├── ARCHITECTURE.md                         # Dokumen arsitektur teknis V4.0
│   └── UI-UX.md                                # Spesifikasi UI/UX V4.0
├── public/
│   ├── audio/                                  # Offline Neural Voice Packs (ID & EN) + manifest.json
│   ├── manifest.webmanifest                    # PWA manifest
│   └── sw.js                                   # Service Worker (offline app shell & audio cache)
├── src/
│   ├── app/
│   │   ├── layout.tsx, page.tsx, error.tsx     # Static shell, viewport, error boundary
│   ├── engines/
│   │   ├── gps-engine.ts                       # GpsTrackProcessor 3.0 (pipeline utama)
│   │   ├── gps-state.ts                        # Signal/Motion FSM, TimestampNormalizer, RawTelemetryBuffer
│   │   ├── gps-kalman.ts                       # 2D Local-ENU Constant-Velocity Kalman Filter
│   │   ├── gps-math.ts                         # Haversine, config per mode, Auto Lap 1 KM, validasi
│   │   ├── gps-pace.ts                         # Pace Engine 3.0 (rolling window + median3 + adaptive EMA)
│   │   ├── gps-watcher.ts                      # Single-owner Geolocation watcher (lat/lng/speed/heading/alt)
│   │   ├── gps-elevation.ts                    # ElevationGainTracker (EMA + deadband hysteresis)
│   │   ├── workout-manager.ts                  # WorkoutManager singleton (GPS + Mode Co-Pilot) + destroy()
│   │   ├── workout-gps-handler.ts              # Smart watchdog (backoff), visibilitychange, anchor seeding
│   │   ├── workout-helpers.ts                  # Transisi FSM, dispatch cue (termasuk 50m), manual lap, 1 Hz tick
│   │   ├── workout-session-ops.ts              # Init, flush (sessionId guard), save, discard, recovery
│   │   ├── workout-persistence.ts              # Serialisasi active/completed + recovery hydration
│   │   ├── workout-goals.ts                    # AutoPauseDetector 3.0 (mode-calibrated + tick silence)
│   │   ├── workout-types.ts                    # Kontrak state, ExperienceLevel, BodyFeel, RunContextTag
│   │   ├── storage-manager.ts, storage-types.ts# IndexedDB (runners_db), openCursor streaming & lap replay
│   │   ├── interval-guide.ts, interval-presets.ts # Run-Walk Guide & 6 tahap 0→5K (rem cedera/jeda >14 hari)
│   │   ├── structured-guide.ts                 # Interval (Waktu/Jarak + cue 50m) & Tempo Coach
│   │   ├── sportwatch-coach.ts                 # Pace Guardrail, Kalibrasi 5K, Even/Negative Split, Goal & ETA
│   │   ├── cadence-metronome.ts                # Web Audio lookahead metronome (auto-pause saat jalan/istirahat)
│   │   ├── virtual-pacer.ts                    # Virtual Pacer, split pacing verdict & hydration alerts
│   │   ├── step-counter.ts                     # DeviceMotion accelerometer step detector (60Hz dt-adaptive)
│   │   ├── audio-manager.ts, audio-cues.ts, audio-patterns.ts, audio-voice-pack.ts # Audio Coach V4 (ID/EN + Boost)
│   │   ├── media-session-controller.ts         # Hands-free TWS MediaSession (Play/Pause, Next=Status, Prev=Lap)
│   │   ├── wake-lock.ts                        # Screen Wake Lock controller
│   │   └── gpx-exporter.ts, tcx-exporter.ts, gpx-importer.ts # GPX 1.1 & TCX v2 (Lap/Interval Splits + privasi 200m)
│   ├── hooks/
│   │   ├── useWorkout.ts                       # External store hook (useSyncExternalStore)
│   │   └── useSmoothNumber.ts                  # 60fps ease-out interpolator angka live
│   ├── lib/
│   │   ├── route-canvas.ts, route-geometry.ts  # HTML5 Canvas 2D renderer + world-pixel RDP cache
│   │   ├── route-builder-canvas.ts, route-builder-codec.ts, route-snap.ts # Route Builder & OSRM snap
│   │   ├── story-card.ts, story-templates.ts, story-templates-extra.ts, photo-tone.ts # Story PNG (ID/EN + Co-Pilot)
│   │   ├── activity-analytics.ts, training-plan.ts # Beban mingguan, Auto PR, Coach Verdict & Program Mingguan Adaptif
│   │   ├── shoe-tracker.ts                     # Pelacak rotasi & jarak tempuh sepatu lokal
│   │   ├── backup-manager.ts                   # Validated JSON backup & restore
│   │   └── formatters.ts, i18n.tsx, numeric-input.ts
│   └── components/                             # RecordingShell, WelcomeGuideModal, BottomNavBar, dll.
├── tests/                                      # Vitest unit & regression test suites (22 files, 125 tests)
├── next.config.ts                              # CSP & security headers
└── package.json
```

---

## Lampiran: Status Verifikasi Arsitektur (V4.0)

1. **Terverifikasi di Produksi (`VERIFIED`)**:
   - *Tech stack*: Next.js 16 App Router, React 19, TypeScript Strict, Tailwind CSS v4, Geolocation API, Native IndexedDB (`openCursor` streaming), HTML5 Canvas 2D (`RouteCanvasRenderer`), OpenStreetMap tiles (opsional), Web Audio API + Neural Voice Packs (ID/EN), SpeechSynthesis fallback, Vibration API (Android), Screen Wake Lock, dan PWA Service Worker (`public/sw.js`).
   - 5 state sesi (`IDLE`, `READY`, `RECORDING`, `PAUSED`, `FINISHED`), 5 mode aktivitas + Mode Co-Pilot, Haversine + ENU Kalman, *average pace* berbasis `Moving Time / Moving Distance`, *auto lap* 1 KM interpolasi linier, dan *crash/refresh recovery*.
   - Teruji otomatis via **Vitest** (`npm run typecheck && npm test` — 22 file test, 125 test lulus).
2. **Keputusan Desain Kunci**:
   - *Zero heavy runtime dependencies* (tanpa Redux/Zustand, tanpa Dexie, tanpa MapLibre/Leaflet, tanpa backend) demi ukuran bundle ringan dan privasi 100% lokal.
   - Pemisahan `active_session` + *append-only* `active_track_points` serta `openCursor` pada riwayat selesai agar konsumsi RAM dan I/O tetap rendah hingga ratusan sesi.
