# Technical Architecture Document
## Mobile-First Web Running Tracker — MVP V1.1

| Atribut | Detail |
| :--- | :--- |
| **Versi Dokumen** | 1.1 (MVP V1.1 — Multi-Mode: Run, Walk & Run-Walk + Cooldown) |
| **Sumber Kebenaran Utama** | [docs/PRD.md](./PRD.md) |
| **Status** | Approved untuk Implementasi Prototype & Produksi |
| **Tanggal** | 9 Desember 2026 |
| **Platform Target** | Mobile Web Browser (Android Chrome & iOS Safari / WebKit) |
| **Fokus Fase** | Desain Arsitektur Teknis, Algoritma Multi-Mode & Ketahanan Offline |

---

## 1. System Architecture

### 1.1 Prinsip Arsitektur

Berdasarkan [docs/PRD.md](./PRD.md), arsitektur sistem dirancang dengan prinsip utama berikut:

1. **Headless Core Engines Terpisah dari React UI**: Seluruh logika bisnis (*GPS filtering*, kalkulasi jarak/pace/lap, state machine sesi lari, manajemen audio/haptik, persistensi IndexedDB, dan kontrol MapLibre) berada di modul TypeScript murni yang independen dari siklus *render* React.
2. **Offline-First & Zero Backend Dependency**: Tidak ada ketergantungan pada server backend, autentikasi, atau API eksternal untuk merekam, menghitung, maupun menyimpan aktivitas. Ketergantungan jaringan hanya bersifat opsional untuk pemuatan *raster/vector map tiles* OpenStreetMap.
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
| **MapLibre GL JS** | *Rendering* peta interaktif berbasis WebGL dan garis rute (*GeoJSON line source*) secara imperatif. | Mendukung pembaruan sumber GeoJSON (`source.setData()`) langsung di luar siklus *render* React serta dapat menggambar *polyline* rute pada kanvas bersih meskipun *tile* jaringan gagal dimuat saat offline. |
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
        MapLibre["MapLibre GL JS WebGL Canvas"]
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
    MapMgr --> MapLibre
    MapLibre -. "Best-effort tiles (non-blocking)" .-> OSM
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
5. **`E. Map Manager` (`src/engines/map/`)**
   - Membungkus instance `maplibregl.Map` secara imperatif di luar React.
   - Mengelola GeoJSON `Source` untuk garis rute multi-segmen (`MultiLineString` / segmen terpisah per sesi jeda-lanjut dan per fase `Run` / `Walk` / `Cool Down`) serta titik posisi pelari + lingkaran radius akurasi GPS.
   - Menerapkan *throttling* pembaruan kamera/sumber agar *frame rate* tetap stabil tanpa memicu *re-render* React atau mengulang pemuatan gaya peta.
6. **`F. Step Counter Engine` (`prototype/step-counter.js`)**
   - Membaca `DeviceMotionEvent` (`accelerationIncludingGravity` 3-sumbu) pada mode `Walk`.
   - Menghitung magnitudo $\sqrt{a_x^2 + a_y^2 + a_z^2}$, menerapkan *low-pass baseline filter* untuk membuang komponen gravitasi statis, serta deteksi puncak dinamis dengan ambang batas (`>= 1.15 m/s^2`) dan *refractory window* (`>= 280 ms`) agar goyangan acak tidak terhitung ganda.
   - Hanya menghitung saat state `RECORDING`, menangani izin eksplisit iOS (`DeviceMotionEvent.requestPermission()`), dan menandai `sensorConfirmed = false` hingga sampel akselerometer nyata diterima (mengembalikan status jujur `--` / `Sensor N/A` pada desktop/browser tanpa sensor gerak).
7. **`G. Interval Guide Engine` (`prototype/interval-guide.js`)**
   - Mengelola siklus fase `RUN` ↔ `WALK` → `COOLDOWN` → `COMPLETE` berbasis **`movingTimeMs`** (otomatis membeku saat `PAUSED` dan lanjut presisi saat `RESUME`).
   - Memicu *cue* hitungan mundur `3-2-1` menjelang pergantian fase, transisi fase otomatis, *halfway cool down cue* (jika durasi cool down $\ge 2$ menit), pemicu manual `triggerCooldownNow()`, serta pencatatan **Interval Splits** (durasi, jarak, pace per fase) yang terpisah dari *Auto Lap 1 KM*.
   - Mendukung `serialize()` / `restore()` penuh untuk pemulihan setelah *refresh*.

### 2.2 Hirarki Komponen UI (Single-Screen Mobile-First)

- **`RecordingShell` (`src/components/RecordingShell.tsx`)**: Orkestrator tampilan satu layar utama yang mengikat `WorkoutSessionCoordinator` via `useSyncExternalStore` dan menampilkan dialog/sheet sesuai status.
- **`TopStatusBar` (`src/components/TopStatusBar.tsx`)**: Menampilkan `GpsAccuracyBadge` (`Baik / Sedang / Lemah / Mencari` + `±Xm`), status offline/wake-lock ringan, dan tombol akses cepat ke `FeedbackSettingsSheet` serta `SavedHistorySheet`.
- **`RouteMapView` (`src/components/RouteMapView.tsx`)**: Container DOM kosong (`ref`) yang diserahkan ke `MapManager`; tetap menampilkan garis rute di atas latar polos jika *tile* offline gagal dimuat, serta tombol *re-center* kamera.
- **`MetricsGrid` (`src/components/MetricsGrid.tsx`)**: Menampilkan metrik *glanceable* berkontras tinggi: **Distance (KM)**, **Current Pace (min/km)**, **Average Pace (min/km)**, **Moving Time**, **Elapsed Time**, serta banner/indikator *Auto Lap* terbaru.
- **`ActionControls` (`src/components/ActionControls.tsx`)**: Tombol ergonomis satu ibu jari (≥ 44×44 px) sesuai state: `Start` (saat `READY`), `Pause` + tombol tahan/*hold* `Finish` (saat `RECORDING`), `Resume` + tombol tahan/*hold* `Finish` (saat `PAUSED`).
- **`LapListDrawer` (`src/components/LapListDrawer.tsx`)**: Panel ringkas yang dapat digeser/dibuka untuk melihat daftar *Auto Lap* per 1 KM selama atau setelah lari.
- **`FeedbackSettingsSheet` (`src/components/FeedbackSettingsSheet.tsx`)**: Toggle independen untuk *Audio Notification*, *Voice Announcement*, dan *Vibration* beserta label jujur jika API tidak didukung perangkat.
- **`RecoveryDialog` (`src/components/RecoveryDialog.tsx`)**: Muncul otomatis saat startup bila ada *snapshot* sesi belum selesai (`Lanjutkan Sesi`, `Simpan Hingga Titik Terakhir`, atau `Buang Sesi`).
- **`ActivitySummaryModal` (`src/components/ActivitySummaryModal.tsx`)**: Tampil saat state `FINISHED` berisi ringkasan akhir, daftar *split* 1 KM, pratinjau rute, dan tombol **Save Activity** atau **Buang**.
- **`SavedHistorySheet` (`src/components/SavedHistorySheet.tsx`)**: Daftar ringkas aktivitas tersimpan di IndexedDB agar pengguna dapat meninjau kembali hasil lari tanpa berpindah halaman rumit.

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
    participant MAP as "Map Manager (MapLibre)"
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

### 6.3 Mekanisme Filtering GPS

1. **Accuracy Gate & Accuracy Indicator**:
   - Setiap posisi membawa `coords.accuracy` (radius kepercayaan 68% dalam meter).
   - Titik dengan `accuracy > maxAcceptedAccuracyMeters` (default terkonfigurasi: `35 m`) ditolak dari perhitungan jarak dan rute, namun tetap memperbarui indikator visual akurasi agar pengguna tahu sinyal sedang lemah.
   - Kategori indikator akurasi (`GpsAccuracyLevel`):
     - `GOOD`: `accuracy <= 12 m`
     - `FAIR`: `12 m < accuracy <= 25 m`
     - `POOR`: `25 m < accuracy <= 35 m`
     - `UNAVAILABLE`: `accuracy > 35 m` atau sinyal belum diterima / *timeout*.
2. **Timestamp Monotonicity Gate**:
   - Browser mobile terkadang mengirimkan posisi *cached* dengan `timestamp <= lastTimestamp`. Titik dengan `deltaTimeMs = currentTs - prevTs < minDeltaTimeMs` diabaikan agar pembagian kecepatan tidak meledak (`division by zero`).
3. **Outlier & Teleportation Spike Rejection**:
   - Kecepatan segmen dihitung murni berbasis timestamp: $v = \frac{d}{\Delta t_{\text{detik}}}$.
   - Jika $v > \text{maxHumanSpeedMps}$ (default `8.5 m/s` ≈ `30.6 km/h`, kecepatan *sprint* elit yang jauh di atas kecepatan lari normal), titik ditolak sebagai lonjakan GPS (*spike*).
   - Selain itu, apabila satu titik melewati ambang lonjakan tetapi titik berikutnya kembali ke jalur normal, *anchor* tetap berada di titik valid terakhir sehingga lonjakan tidak merusak rute.
4. **Stationary Drift Suppression (Meredam Drift Saat Diam)**:
   - Saat pelari berhenti di lampu merah tanpa menekan *Pause*, koordinat GPS tetap bergeser acak 1–5 meter.
   - Ambang perpindahan minimum adaptif dihitung sebagai:
     $$d_{\min} = \max\left(\text{minDisplacementMeters},\; \min\left(\text{accuracy} \times \text{accuracyMultiplier},\; \text{maxAdaptiveDriftMeters}\right)\right)$$
   - Titik hanya diterima sebagai pergerakan jika $d \ge d_{\min}$ **dan** kecepatan $v \ge \text{stationarySpeedThresholdMps}$ (default `0.65 m/s` pada `run`/`run_walk`, `0.35 m/s` pada `walk`).
   - Selama posisi masih di dalam radius *drift* dari *anchor*, *anchor* tidak digeser sehingga *drift* bolak-balik tidak terakumulasi menjadi ratusan meter palsu.
5. **Anti-Zig-Zag (Accuracy-Weighted 2D Kalman Filter & Micro-Backtrack Gate)**:
   - Setiap koordinat yang lolos validasi akurasi dan batas kecepatan disaring melalui **2D Kalman Filter** (`GpsKalmanFilter`) berbasis `accuracy` horizontal: titik berakurasi rapat (`±5–8 m`) diberi bobot tinggi agar belokan tetap presisi, sedangkan goyangan lateral dengan akurasi lemah (`±18–30 m`) diredam bobotnya. Filter berjalan mode `preview` terlebih dahulu sehingga titik *drift* yang ditolak tidak pernah mengotori state Kalman, dan di-reset bersih pada `Pause`/`Resume`.
   - Ditambah **Micro-Backtrack Gate**: pantulan arah `~180°` jarak pendek (`< 10 m` dalam `≤ 2.5 s`) dengan akurasi lebih buruk dari titik sebelumnya ditolak agar tidak menimbulkan duri zig-zag saat HP terguncang di genggaman/saku.
   - **Display-Only Visual Route Smoothing**: Kanvas peta menerapkan penyederhanaan piksel *Ramer-Douglas-Peucker* (`1.8 px`) dan kurva *Quadratic Bezier Midpoint* untuk tampilan garis mulus tanpa mengubah data jarak Haversine, Auto Lap, maupun koordinat ekspor GPX.

### 6.4 Moving Time, Elapsed Time & Isolasi Pause

- **Elapsed Time**:
  $$\text{elapsedTimeMs}(t) = \max\left(0,\; t - \text{startedAtMs}\right)$$
- **Moving Time**:
  - Ketika `RECORDING`:
    $$\text{movingTimeMs}(t) = \text{accumulatedMovingTimeMs} + \left(t - \text{lastActiveSegmentStartMs}\right)$$
  - Ketika `PAUSED` atau `FINISHED`:
    $$\text{movingTimeMs} = \text{accumulatedMovingTimeMs}$$
- **Invarian**: Karena akumulasi `movingTimeMs` hanya bertambah selama interval `RECORDING` dan dibatasi oleh `startedAtMs`, secara matematis selalu berlaku $\text{elapsedTimeMs} \ge \text{movingTimeMs}$.
- Saat `RESUME`, `segmentIndex` dinaikkan (`+1`) dan *anchor* titik sebelumnya di-`reset`, sehingga perpindahan fisik apa pun selama jeda **tidak pernah** dihitung sebagai jarak atau digambar sebagai garis lurus.

### 6.5 Current Pace (Smoothed) & Average Pace

1. **Smoothed Current Pace (`min/km`)**:
   - **Dilarang** menghitung *current pace* dari satu pasang titik GPS saja karena derau 2–3 meter dalam selang 1 detik dapat membalikkan pace secara ekstrem.
   - **Langkah 1 — Rolling Time/Distance Window**: Simpan antrean titik valid terbaru dalam jendela waktu `currentPaceWindowSeconds` (default `15 detik`). Hitung total jarak jendela $\Delta D_w$ dan selisih waktu $\Delta T_w$.
   - **Langkah 2 — Validitas Minimum**: Jika $\Delta D_w < \text{minPaceWindowDistanceMeters}$ (default `15 m`) atau tidak ada titik bergerak baru melewati `currentPaceStaleTimeoutMs` (default `8000 ms`) atau status `PAUSED`, *current pace* dikembalikan sebagai `null` (ditampilkan jujur `--:--`).
   - **Langkah 3 — Display-Only EMA Smoothing**: Kecepatan jendela $v_{\text{raw}} = \Delta D_w / (\Delta T_w / 1000)$ dihaluskan untuk tampilan saja menggunakan *Exponential Moving Average*:
     $$v_{\text{smooth}} = \alpha \cdot v_{\text{raw}} + (1 - \alpha) \cdot v_{\text{prev}}$$
     dengan $\alpha = \text{currentPaceEmaAlpha}$ (default `0.30`). Pace tampilan adalah $1000 / v_{\text{smooth}}$ detik per km, dibatasi rentang wajar tampilan atau `--:--` bila di luar batas gerak.
2. **Average Pace (`min/km`)**:
   - Dihitung secara **ketat dan konsisten** hanya dari total waktu gerak dan total jarak gerak:
     $$\text{averagePaceSecPerKm} = \frac{\text{movingTimeMs} / 1000}{\text{movingDistanceMeters} / 1000}$$
   - Tampil `--:--` apabila `movingDistanceMeters < minDistanceForAvgPaceMeters` (default `30 m`).
   - *Smoothing* `Current Pace` **tidak pernah** memodifikasi `movingDistanceMeters`, `movingTimeMs`, maupun `averagePaceSecPerKm`.

### 6.6 Auto Lap per 1 KM dengan Interpolasi Linier

Untuk menghindari galat kumulatif saat satu pembaruan GPS melompati batas kilometer (misal dari `994 m` ke `1008 m`), setiap persimpangan kelipatan $K \cdot 1000\text{ m}$ dihitung dengan interpolasi linier antara titik valid ke-$(i-1)$ dengan jarak $D_{i-1}$ dan *moving time* $T_{i-1}$ menuju titik ke-$i$ dengan jarak $D_i$ dan *moving time* $T_i$:

$$\alpha = \frac{K \cdot 1000 - D_{i-1}}{D_i - D_{i-1}}, \quad (0 < \alpha \le 1)$$

$$T_{\text{lapEnd}}(K) = T_{i-1} + \alpha \cdot \left(T_i - T_{i-1}\right)$$

$$\Delta T_{\text{lap}}(K) = T_{\text{lapEnd}}(K) - T_{\text{lapEnd}}(K - 1), \quad \text{dengan } T_{\text{lapEnd}}(0) = 0$$

- **Keunggulan**: $\sum_{k=1}^{N} \Delta T_{\text{lap}}(k) = T_{\text{lapEnd}}(N)$ secara eksak tanpa *drift* pembulatan antar lap, dan perhitungan tetap valid jika satu lonjakan GPS sah melewati lebih dari satu batas (menggunakan `while` loop terhadap `nextTargetKm * 1000`).

### 6.7 Tabel Parameter Terkonfigurasi (`GpsEngineConfig`)

Seluruh nilai default di bawah ini berstatus **`[INFERENCE — Configurable & Testable]`**: disimpan pada satu objek konfigurasi `DEFAULT_GPS_CONFIG` sehingga dapat diuji dengan *unit test* maupun dikalibrasi tanpa mengubah logika inti.

| Parameter | Nilai Default | Alasan Teknis & Fisik |
| :--- | :--- | :--- |
| `maxAcceptedAccuracyMeters` | `35` m | Di ruang terbuka, GPS smartphone umumnya berada di 4–15 m; di area urban 20–30 m. Di atas 35 m risiko deviasi garis rute jauh lebih besar daripada sinyal gerak nyata. |
| `accuracyTierThresholds` | `Good <= 12`, `Fair <= 25`, `Poor <= 35` m | Memberikan umpan balik jujur bagi pelari apakah sinyal sudah cukup rapat untuk lari sebelum menekan *Start*. |
| `minDeltaTimeMs` | `800` ms | Mencegah *cached position* atau burst duplikat browser menyebabkan perhitungan kecepatan $\Delta d / \Delta t$ tidak stabil. |
| `maxHumanSpeedMps` | `8.5` m/s (~`30.6 km/h` / pace `1:58/km`) | Jauh di atas kecepatan lari rekreasi hingga atlet jarak menengah, namun efektif membuang lonjakan *cell-tower/Wi-Fi jump* (yang sering menghasilkan >20–100 m/s). |
| `minDisplacementMeters` | `3.0` m | Memfilter getaran *noise* mikro pada kecepatan GPS normal (~1 Hz) tanpa mengabaikan langkah lari sesungguhnya. |
| `stationaryAccuracyMultiplier` | `0.35` | Saat akurasi buruk (mis. 25 m), *noise* diam lebih besar ($25 \times 0.35 = 8.75\text{ m}$); saat akurasi sangat baik (5 m), lantai `minDisplacementMeters` (`3.0 m`) tetap melindungi. |
| `maxAdaptiveDriftMeters` | `8.0` m | Membatasi agar ambang adaptif tidak terlalu agresif membuang pergerakan pelari lambat ketika akurasi berada di kisaran 25–35 m. |
| `stationarySpeedThresholdMps` | `0.65` m/s (`run`/`run_walk`), `0.35` m/s (`walk`) | Dikalibrasi per mode: mode `walk` memberi ruang untuk kecepatan jalan santai sementara tetap menahan *drift* diam; mode `run` menjaga ketatnya filter berhenti. |
| `kalmanProcessNoiseMps` | `3.0` m/s (`run`/`run_walk`), `2.2` m/s (`walk`) | Menyeimbangkan kelenturan mengikuti tikungan tajam dengan peredaman goyangan tangan saat berlari/berjalan. |
| `backtrackMaxDistanceMeters` / `backtrackMaxDeltaTimeMs` / `backtrackCosThreshold` | `10.0` m / `2500` ms / `-0.7` | Menahan pantulan arah balik tajam singkat berakurasi buruk agar tidak membentuk garis zig-zag/keriting saat HP bergetar. |
| `maxHumanSpeedMps` | `8.5` m/s (`run`/`run_walk`), `4.5` m/s (`walk`) | Menolak lonjakan *spike/teleport* lebih ketat saat pengguna berjalan kaki (`4.5 m/s` ≈ `16.2 km/h`). |
| `currentPaceWindowSeconds` | `15` s | Cukup panjang untuk meredam variasi akurasi antar detik (10–15 sampel), namun cukup responsif saat pelari mempercepat atau melambat. |
| `minPaceWindowDistanceMeters` | `15` m | Mencegah pembagian jarak terlalu kecil pada awal lari atau saat hampir berhenti memunculkan pace ekstrem. |
| `currentPaceEmaAlpha` | `0.30` | Menghaluskan transisi angka tampilan dari jendela 15 detik agar nyaman dibaca sekilas tanpa terasa lamban. |
| `currentPaceStaleTimeoutMs` | `8000` ms | Jika tidak ada titik bergerak valid selama 8 detik, sistem jujur menampilkan `--:--` alih-alih menahan pace lama. |
| `minDistanceForAvgPaceMeters` | `30` m | Menghindari angka *Average Pace* tidak realistis pada 3–5 detik pertama sesi dimulai. |
| `autoSaveIntervalMs` | `5000` ms | Kompromi optimal antara batas kehilangan data maksimal (≤ 5 detik saat *crash* ekstrem) dan efisiensi baterai/I/O IndexedDB. |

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
| **Map Manager** | Gagal memuat *map tiles* (offline) | Event `error` pada MapLibre untuk permintaan tile | Tangani event error tile secara tenang (*suppress fatal crash*), biarkan kanvas menampilkan latar netral bersih beserta garis rute (*polyline*) dan posisi pelari secara penuh. |
| **Map Manager** | WebGL tidak didukung / *WebGL context lost* | `webglcontextlost` atau error inisialisasi MapLibre | Hentikan *map rendering* sementara dan tampilkan pesan ringan pada area peta, sementara seluruh panel metrik dan perekaman GPS terus berjalan normal. |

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
| **WebGL (MapLibre GL JS)** | Didukung penuh | Didukung penuh | Didukung penuh | Didukung penuh | Penanganan *context lost* & fallback tile offline (prototype memakai Canvas 2D Web Mercator ringan). |
| **DeviceMotionEvent (Steps di Walk)** | Didukung (butuh HTTPS, halaman aktif) | Didukung (wajib `requestPermission()` via klik tombol) | Didukung (wajib `requestPermission()`) | Umumnya **tidak ada** akselerometer | Hanya hitung saat `RECORDING`; tunggu konfirmasi sampel nyata sebelum menampilkan angka, atau tampilkan `--` (`Sensor N/A`) secara jujur. |

### 8.1b Strategi Antrean Suara (*Speech Queue* & Talk Test)
- Event berurutan (`Kilometer Completed`, transisi fase `PHASE_RUN` / `PHASE_WALK` / `PHASE_COOLDOWN` / `COOLDOWN_HALFWAY`, dan `BREATH_CHECK`) dimasukkan ke `speechQueue` dengan jeda nada Web Audio + `140ms` sehingga pengumuman tidak saling memotong.
- Event mendesak (`WORKOUT_PAUSED`, `WORKOUT_RESUMED`, `WORKOUT_FINISHED`, countdown ticks `3-2-1`, dan `testFeedback`) mengosongkan antrean dan membatalkan suara yang sedang aktif agar respons instan.
- Dilengkapi *watchdog timer* (`9000 ms`) untuk mencegah antrean macet apabila event `onend` `SpeechSynthesis` gagal terpanggil pada browser tertentu.
- **Kalimat Bahasa Inggris (`en-US`) Ultra-Singkat & Jelas**: Seluruh pengumuman suara menggunakan frasa Bahasa Inggris sehari-hari yang pendek (`selectBestEnglishVoice` memprioritaskan suara natural/lokal dan memfilter suara *novelty* OS) agar artikulasi selalu jelas saat berlari tanpa bergantung pada *TTS pack* Bahasa Indonesia.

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
   - Untuk mendukung **MapLibre GL JS** secara aman tanpa melonggarkan eksekusi skrip sembarangan:
     - `worker-src 'self' blob:` (diperlukan oleh *WebGL worker* MapLibre).
     - `img-src 'self' data: blob: <origin-tile-OSM>` dan `connect-src 'self' <origin-tile-OSM>`.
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
- Memverifikasi bahwa saat jaringan diputus di tengah lari: tidak ada error fatal dari MapLibre tile, garis rute tetap tergambar, notifikasi event lokal terpanggil, *auto-save* berjalan, dan setelah *reload* halaman (dalam skenario uji lokal) sesi terpulihkan dengan utuh.

### 10.4 Real-Device Field Testing Protocol
- Pengujian lapangan wajib pada minimal **1 perangkat Android (Chrome)** dan **1 perangkat iPhone (iOS Safari)** di luar ruangan (langit terbuka & area urban ringan):
  - Membandingkan total jarak dan *split* 1 KM dengan perangkat referensi (sportwatch atau lintasan terukur) untuk memvalidasi deviasi dan mengkalibrasi `DEFAULT_GPS_CONFIG`.
  - Memverifikasi perilaku *Screen Wake Lock*, keterbacaan di bawah sinar matahari, kejelasan pengumuman suara tiap 1 KM saat berjalan/berlari, serta memantau konsumsi memori selama sesi ≥ 60 menit.

---

## 11. Folder Structure

Struktur direktori berbasis **Next.js App Router** dengan pemisahan tegas antara lapisan UI (`app/`, `components/`, `hooks/`) dan modul inti (*headless engines* di `engines/`):

```text
Runners/
├── docs/
│   ├── PRD.md                                  # Sumber kebenaran produk (Phase 1)
│   └── ARCHITECTURE.md                         # Dokumen arsitektur teknis ini (Phase 2)
├── public/
│   └── manifest.webmanifest                    # Metadata mobile web ringan (opsional)
├── src/
│   ├── app/
│   │   ├── layout.tsx                          # Root layout, viewport mobile-first & metadata
│   │   ├── page.tsx                            # Entry point satu layar utama
│   │   └── globals.css                         # Tailwind CSS & utility keterbacaan luar ruangan
│   ├── config/
│   │   ├── gps.config.ts                       # DEFAULT_GPS_CONFIG (parameter terukur & terdokumentasi)
│   │   └── map.config.ts                       # Konfigurasi sumber tile OSM & gaya garis rute
│   ├── types/
│   │   ├── workout.ts                          # State enum, snapshot UI, event domain
│   │   ├── gps.ts                              # Raw/Accepted GPS point, accuracy level, metrics
│   │   ├── storage.ts                          # Kontrak record IndexedDB (schema v1)
│   │   └── feedback.ts                         # Tipe event notifikasi, kapabilitas & preferensi
│   ├── engines/
│   │   ├── WorkoutSessionCoordinator.ts        # Orkestrator tunggal di luar React (useSyncExternalStore)
│   │   ├── gps/
│   │   │   ├── haversine.ts                    # Fungsi murni kalkulasi jarak geodesik
│   │   │   ├── gpsFilter.ts                    # Accuracy gate, outlier filter, adaptive drift filter
│   │   │   ├── paceCalculator.ts               # Rolling window + EMA current pace & average pace
│   │   │   ├── lapCalculator.ts                # Auto lap 1 KM kumulatif + interpolasi linier
│   │   │   └── GpsRecordingEngine.ts           # Pemilik watchPosition & pipeline perekaman GPS
│   │   ├── workout/
│   │   │   ├── stateMachine.ts                 # Validated state transitions (5 states) & time delta math
│   │   │   ├── wakeLockManager.ts              # Wrapper Screen Wake Lock + visibilitychange re-acquire
│   │   │   └── WorkoutStateManager.ts          # Pengelola state, timer tunggal & domain events
│   │   ├── feedback/
│   │   │   ├── capabilityDetector.ts           # Deteksi AudioContext, SpeechSynthesis, Vibration
│   │   │   ├── webAudioCues.ts                 # Generator nada lokal offline untuk 5 event
│   │   │   ├── voiceAnnouncer.ts               # Antrean SpeechSynthesis + preferensi localService
│   │   │   └── AudioHapticManager.ts           # Koordinator 5 event, preferensi & visual fallback
│   │   ├── storage/
│   │   │   ├── idbClient.ts                    # Typed Promise wrapper native IndexedDB + queue
│   │   │   ├── schemaValidator.ts              # Validasi integritas record & deterministic replay
│   │   │   └── LocalStorageManager.ts          # Periodic auto-save, recovery & atomic save
│   │   └── map/
│   │       ├── geoJsonBuilder.ts               # Konversi track segments ke GeoJSON FeatureCollection
│   │       └── MapManager.ts                   # Wrapper imperatif MapLibre GL JS + offline resilience
│   ├── hooks/
│   │   └── useWorkoutSession.ts                # Hook tipis pembungkus useSyncExternalStore
│   ├── components/
│   │   ├── RecordingShell.tsx                  # Layar utama satu tampilan mobile-first
│   │   ├── TopStatusBar.tsx                    # Status bar atas + akses settings & history
│   │   ├── GpsAccuracyBadge.tsx                # Indikator kualitas sinyal GPS real-time
│   │   ├── RouteMapView.tsx                    # Host DOM untuk MapManager + tombol re-center
│   │   ├── MetricsGrid.tsx                     # Distance, Current Pace, Avg Pace, Moving & Elapsed Time
│   │   ├── ActionControls.tsx                  # Tombol Start, Pause, Resume, Hold-to-Finish
│   │   ├── FeedbackBanner.tsx                  # Umpan balik visual fallback & banner auto lap
│   │   ├── LapListDrawer.tsx                   # Daftar split auto lap per 1 KM
│   │   ├── FeedbackSettingsSheet.tsx           # Toggle Audio, Voice, Vibration + status dukungan
│   │   ├── RecoveryDialog.tsx                  # Dialog pemulihan sesi belum selesai saat startup
│   │   ├── ActivitySummaryModal.tsx            # Ringkasan akhir & aksi Save Activity
│   │   └── SavedHistorySheet.tsx               # Daftar & pratinjau aktivitas tersimpan lokal
│   └── utils/
│       └── formatters.ts                       # Format durasi (MM:SS / HH:MM:SS), jarak & pace
├── tests/
│   ├── fixtures/
│   │   └── gpsTraces.ts                        # Trace GPS sintetis & skenario uji deterministik
│   ├── unit/
│   │   ├── haversine.test.ts
│   │   ├── gpsFilter.test.ts
│   │   ├── paceCalculator.test.ts
│   │   ├── lapCalculator.test.ts
│   │   └── stateMachine.test.ts
│   ├── integration/
│   │   ├── storageRecovery.test.ts
│   │   ├── feedbackFallback.test.ts
│   │   └── coordinatorLifecycle.test.ts
│   └── e2e/
│       └── activeRunOffline.spec.ts
├── next.config.ts                              # Konfigurasi CSP & security headers
├── tsconfig.json                               # TypeScript strict mode
└── package.json
```

---

## Lampiran: Asumsi Arsitektural & Poin Konfirmasi Sebelum Fase 3

Berikut klasifikasi status keputusan arsitektur sebelum memulai implementasi kode pada Fase 3:

1. **Terverifikasi dari Persyaratan (`VERIFIED`)**:
   - Seluruh *tech stack* utama (Next.js App Router, React, TypeScript, Tailwind CSS, Geolocation API, IndexedDB, MapLibre GL JS, OpenStreetMap, Web Audio, SpeechSynthesis, Vibration, Screen Wake Lock).
   - 5 state sesi (`IDLE`, `READY`, `RECORDING`, `PAUSED`, `FINISHED`), 5 event notifikasi, perhitungan jarak Haversine, *average pace* berbasis `Moving Time / Moving Distance`, pemisahan *moving* vs *elapsed time*, *auto lap* 1 KM berbasis jarak kumulatif, serta prioritas perekaman saat halaman aktif (bukan background PWA).
2. **Keputusan Desain Rekomendasi (`INFERENCE` — Dapat Disesuaikan Saat Review)**:
   - Penggunaan *typed native IndexedDB wrapper* internal (bukan Dexie) dan `useSyncExternalStore` (bukan Redux/Zustand) untuk mematuhi batas dependensi minimal.
   - Pemisahan `active_session` + *append-only* `active_track_points` agar *auto-save* tidak menulis ulang seluruh titik GPS tiap 5 detik.
   - Nilai default pada `DEFAULT_GPS_CONFIG` (Bagian 6.7) dan pemulihan sesi startup ke state `PAUSED` alih-alih langsung `RECORDING`.
3. **Poin Konfirmasi Terbuka (`UNKNOWN` — Perlu Arahan Owner Sebelum Fase 3)**:
   - **Test Runner Pilihan**: Apakah tim memilih `Vitest` + `Playwright` untuk pengujian unit/integrasi/E2E pada Fase 3?
   - **Dukungan Offline Cold-Start (Service Worker)**: Arsitektur ini menjamin *offline recording* penuh selama halaman aktif; apakah *Service Worker* ringan untuk *app-shell caching* (agar halaman bisa dibuka ulang saat offline) juga diinginkan pada Fase 3?
   - **Endpoint Tile OpenStreetMap**: Untuk pengembangan awal dapat memakai *tile* publik OSM sesuai batas wajar + atribusi, sedangkan untuk rilis produksi disarankan menggunakan URL *tile server* terkonfigurasi agar sesuai dengan *OSM Tile Usage Policy*.
