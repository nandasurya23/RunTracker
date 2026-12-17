# Product Requirements Document (PRD)
## PACELINE — Phone-Only Running Audio Coach & Pacing Companion (V4.2)

| Atribut | Detail |
| :--- | :--- |
| **Versi Dokumen** | 4.2 (Synced with Production Codebase — GPS Engine 3.0 + Audio Coach V4 + Race Day Pacing + 21K Plan + Route Shortlink & Nearby 10K) |
| **Status** | Active Production Reference |
| **Tanggal Pembaruan** | 18 Desember 2026 |
| **Platform Target** | Mobile Web Browser & Installable PWA (iOS Safari & Android Chrome) |
| **Arsitektur Teknis** | Next.js 16 App Router + React 19 + TypeScript Strict + IndexedDB + Web Audio + Canvas 2D + Optional Postgres/Supabase (Route Shortlinks) |
| **Prinsip Inti** | *Coach-First, Data Honesty, Offline-First, Zero-Account Privacy, Anti-Bloat* |

---

## 1. Product Positioning & Identity (Apa Itu PACELINE — dan Bukan Apa)

### 1.1 One-Line Positioning
> **PACELINE adalah *Running Audio Coach & Pacing Companion* berbasis web (PWA) yang bekerja cukup bermodal smartphone — dirancang untuk memandu latihan lari lewat suara secara jujur, terstruktur, privat, dan gratis tanpa akun maupun iklan.**

### 1.2 Peran Utama PACELINE di Ekosistem Lari
PACELINE **bukan** pengganti Strava, **bukan** pengganti sportwatch (Garmin / COROS / Apple Watch), dan **bukan** jejaring sosial olahraga.

PACELINE mengisi celah spesifik yang justru sering diabaikan aplikasi lari besar:
1. **Pendamping Latihan (*Active In-Ear Coach*) bagi Pelari Smartphone**: Banyak aplikasi lari menuntut langganan berbayar atau jam tangan jutaan rupiah hanya untuk fitur dasar *coaching* seperti **Run-Walk bertahap, Interval jarak/waktu, Tempo pace band, Metronom langkah, dan panduan suara Bahasa Indonesia**. PACELINE memberikannya langsung di browser.
2. **Mode Co-Pilot (Tanpa GPS) untuk Pengguna Strava / Jam Tangan / Treadmill**: Pelari yang tetap ingin merekam rute di Strava/Garmin atau berlari di treadmill tetap bisa menggunakan PACELINE semata-mata sebagai **audio coach, timer interval, dan metronom langkah** tanpa konflik GPS.
3. **Ekspor Bersih ke Ekosistem Lain**: Hasil rekaman di PACELINE dapat diekspor ke **GPX 1.1** (dengan fitur potong privasi **200 m awal & akhir** agar lokasi rumah aman) atau disalin ringkasannya dalam 1 ketukan untuk ditempel ke catatan Strava.

### 1.3 Apa yang PACELINE **ADALAH** vs **BUKAN**

| PACELINE **ADALAH** | PACELINE **BUKAN** |
| :--- | :--- |
| **Audio Coach & Pacing Companion** (*in-ear guidance* selama berlari) | **Jejaring Sosial Olahraga** (tanpa feed, followers, kudos, leaderboard) |
| **Pendamping Aman untuk Pemula → Mahir** (progresi 0→5K, Talk Test, Body Feel, beban mingguan) | **Pengganti Sportwatch Multi-Band GPS / HR Sensor** (tidak mengarang BPM atau VO2max) |
| **Privacy-First & Zero-Account** (100% data tersimpan di HP sendiri via IndexedDB) | **Aplikasi Cloud Berlangganan** (tanpa login wajib, tanpa iklan, tanpa paywall) |
| **PWA Ringan & Tahan Offline** (jalan saat sinyal seluler hilang selama halaman aktif) | **Native Background Tracker 24/7** (jujur mengakui batas OS/Safari jika layar dimatikan) |

### 1.4 Positioning Defense (Jawaban Tegas untuk Pertanyaan Kritis / Skeptis)

Bagian ini menjadi pegangan komunikasi produk agar pengguna dan publik memahami *mengapa* keputusan desain PACELINE dibuat seperti ini:

1. **"Kenapa tidak pakai Strava / Nike Run Club saja?"**
   - Strava unggul sebagai *buku catatan sosial & arsip GPS*, tetapi fitur audio pacing, interval kustom, metronom langkah, dan coaching terstruktur tidak menjadi fokus gratisnya. PACELINE justru **melengkapi Strava**: pakai PACELINE saat berlari untuk dipandu lewat telinga, lalu ekspor GPX (dengan potong privasi 200 m) atau salin ringkasan jika ingin diarsipkan ke Strava — atau gunakan **Mode Co-Pilot** berdampingan dengan Strava.
2. **"Aplikasi web kan GPS-nya mati kalau layar dikunci, percuma dong?"**
   - Benar bahwa browser mobile (terutama iOS Safari) menjeda GPS bila tombol power ditekan. PACELINE tidak menyembunyikan fakta itu. Solusinya berlapis: **Screen Wake Lock** otomatis + **OLED Pocket/Touch Lock** (layar meredup hitam dan menolak sentuhan keringat/saku setelah 15 detik sehingga baterai jauh lebih hemat tanpa mematikan browser) + **Mode Co-Pilot** bagi yang ingin layar mati sambil merekam di jam tangan.
3. **"Kenapa tidak ada Heart Rate (BPM), VO2max, atau Kalori yang canggih?"**
   - Smartphone di tangan atau saku **tidak memiliki sensor optik detak jantung**. Aplikasi HP yang menampilkan BPM atau VO2max tanpa sensor eksternal hanya menebak angka. PACELINE menerapkan prinsip **Data Honesty**: mengganti tebakan palsu dengan alat yang tervalidasi secara ilmiah untuk pelari tanpa jam, yaitu **Talk Test (Cek Napas)**, **RPE (Effort Rating)**, dan **Body Feel Check (Segar / Pegal / Nyeri)**.
4. **"Kenapa tidak pakai akun cloud supaya data otomatis pindah HP?"**
   - Tanpa akun berarti **zero friction** (buka link langsung lari), **nol biaya server/langganan**, dan **privasi mutlak** (koordinat rumah dan rutinitas lari Anda tidak pernah keluar dari HP Anda). Untuk pindah perangkat atau arsip, tersedia **1-Tap JSON Backup & Restore** serta **GPX Export/Import**.
5. **"Kenapa tampilannya sederhana dan tidak ada fitur sosial/tantangan?"**
   - Saat berlari di bawah terik matahari dengan napas terengah-engah, pelari tidak butuh feed, pop-up promo, atau tombol kecil. PACELINE didesain **glanceable** (kontras tinggi WCAG AA, mode Daylight, angka besar) dan **bebas distraksi**.

---

## 2. Target Users & Level-Adaptive Experience

PACELINE menyesuaikan kompleksitas UI secara otomatis melalui **Experience Level** (`Beginner` / `Standard` / `Pro`) yang dipilih saat pertama kali membuka aplikasi atau diubah kapan saja:

| Level | Profil Pelari | Kebutuhan Inti | Dukungan PACELINE |
| :--- | :--- | :--- | :--- |
| **Beginner** | Baru mulai lari, belum kuat lari nonstop, belum paham pace/zona. | Konsistensi aman, panduan run-walk, tidak terintimidasi angka teknis. | Default **Run-Walk** dengan **Program 0→5K (8 tahap hingga 25 mnt nonstop)** diawali jalan pemanasan, progresi otomatis setelah 3 sesi nyaman (jendela 70 hari), rem pengaman bila istirahat >14 hari atau menandai **Nyeri**, **Talk Test**, **Micro-Glossary `?`**, **Personal Milestones**, dan **Cool Down** terpandu. |
| **Standard (Intermediate)** | Sudah bisa lari nonstop 3–10K, ingin variasi latihan & jaga konsistensi. | Struktur latihan (Easy, Tempo, Interval), kontrol pace agar tidak terlalu ngebut di Easy Run, evaluasi progres mingguan & bulanan. | **Pace Guardrail** (termasuk `Relaxed 7:00–8:30`), **Persistent 5K Fitness Profile**, **Even / Negative Split**, **Virtual Pacer**, **Hydration Alert**, **Deload Week tiap minggu ke-4**, **Monthly Recap & Efisiensi Aerobik 90h**, **Rotasi Sepatu**, **Auto PR**. |
| **Pro (Advanced)** | Punya target waktu/race, latihan terstruktur (track/tempo), mungkin sudah pakai sportwatch. | Interval jarak presisi (400m/800m/1K), pustaka latihan kustom, metronom irama langkah, evaluasi split vs target, atau audio co-pilot. | **Distance, Time & My Workouts (Saved Custom Steps)** + **cue peringatan 50 m terakhir**, **Tempo Mode (±15 dtk/km)**, **Interactive Pace Curve + Garis Target**, **Cadence Metronome (140–210 SPM)**, **Mode Co-Pilot (dengan jarak manual treadmill opsional)**, **Route Builder (OSRM snap)**, **GPX 1.1 & TCX v2**. |

---

## 3. Core Product Principles

1. **Coach-First, Bukan Sekadar Recorder**: Setiap angka harus membantu keputusan latihan (kapan pelankan, kapan naik tahap, kapan istirahat), bukan sekadar tabel statistik.
2. **Data Honesty (*Kejujuran Data*)**: Tidak pernah memalsukan metrik yang tidak diukur sensor (tanpa BPM palsu, tanpa estimasi langkah dari GPS di mode Walk jika sensor gerak tidak tersedia).
3. **Safety-First Coaching**:
   - Progresi 0→5K otomatis tertahan jika pelari menandai **Nyeri** atau jeda latihan >14 hari.
   - Konteks pra-lari (**Panas / Lelah**) melonggarkan toleransi batas pace agar pelari tidak dipaksa mengejar angka saat kondisi tubuh/cuaca berat.
   - Evaluasi pasca-lari membedakan data aktual vs estimasi dan tidak mendiagnosis cedera dari GPS.
4. **Offline-First & Zero-Account Privacy**: Seluruh perekaman, audio neural yang sudah diunduh, analitik, dan penyimpanan berjalan 100% lokal di IndexedDB tanpa server backend.
5. **Glanceable Mobile-First Ergonomics**: Kontras tinggi, mode Daylight, target sentuh ≥44×44 px, anti salah sentuh (tahan tombol Finish 1,5 detik; OLED Touch Lock), dan bilingual penuh (**Bahasa Indonesia & English**).

---

## 4. Verified Feature Scope (Synced with Codebase V4.2)

Seluruh fitur berikut **telah diimplementasikan dan terverifikasi** di codebase saat ini (25 test suites, 185 unit & regression tests lulus):

### 4.1 GPS Engine 3.0 & Tracking Reliability
- **Pipeline Sinyal & Filtering** (`src/engines/gps-engine.ts`, `gps-kalman.ts`, `gps-math.ts`, `gps-state.ts`):
  - State machine sinyal transparan: `SEARCHING` / `LOCKED` / `DEGRADED` / `SIGNAL_LOST` / `RECOVERING` + indikator akurasi horizontal (`±Xm`).
  - Preservasi sampel mentah (*raw telemetry*), filter akurasi & *outlier/teleportation*, **2D ENU Kalman Filter** adaptif berbasis `accuracyMeters`, *stationary drift gating*, *micro-backtrack rejection*, dan konfirmasi 2 titik pasca-resume agar tidak menarik garis lurus palsu.
  - Watchdog kehilangan sinyal & timer berbasis *monotonic clock* agar aman dari browser *throttling*.
- **Metrik Inti & Elevasi** (`gps-pace.ts`, `gps-elevation.ts`):
  - **Distance (KM)** hanya bertambah saat `RECORDING`.
  - **Moving Time** vs **Elapsed Time** terpisah dan konsisten (`Average Pace = Moving Time / Moving Distance`).
  - **Smoothed Current Pace** hibrida (anti lompatan ekstrem per detik).
  - **Auto Lap 1 KM** dengan interpolasi linier + tombol **Manual Lap**.
  - **Elevation Gain** tersaring (hanya bila GPS menyediakan ketinggian valid).
- **Auto-Pause**: Jeda otomatis saat berhenti bergerak dan lanjut otomatis saat mulai bergerak kembali (opsional).
- **Mode Co-Pilot (Indoor / Tanpa GPS)**: Memungkinkan sesi timer, audio coach, interval, dan metronom berjalan tanpa menunggu/memakai GPS (ideal untuk treadmill atau dipakai paralel dengan Strava/jam tangan). Ringkasan menyediakan **input jarak manual opsional (`Manual / Treadmill`)** yang masuk ke volume mingguan & rotasi sepatu namun **dikecualikan secara jujur dari Auto PR GPS**; kartu Story otomatis menonjolkan **Moving Time** tanpa kotak peta kosong.

### 4.2 5 Mode Aktivitas Terstruktur
1. **Run & Race Day Pacing Mode (5K / 10K / 21.1K / 42.2K)**: Lari bebas dengan **Pace Guardrail** (termasuk `Relaxed 7:00–8:30`, Easy, Steady, Fast, atau kalibrasi 5K), **Race Day Pacing Planner** (preset 1-ketuk 5K/10K/21.1K/42.2K, estimator waktu finis Riegel, tabel split per-KM *Even / Negative Split*, tombol 1-ketuk *Aktifkan Race Day*, dan **Live Race HUD Strip** `KM`, `VS Target` detik depan/belakang, `ETA`), **Workout Goal** (jarak/waktu + halfway + final 200 m), **Virtual Pacer**, dan **Interactive Pace Curve**.
2. **Walk**: Ambang GPS khusus jalan kaki + penghitung **Steps** nyata dari akselerometer (`DeviceMotionEvent`, `dt`-adaptif 60Hz). Menampilkan `--` secara jujur jika izin ditolak atau sensor tidak ada. Sesi `Walk` dipisahkan dari total lari, volume lari mingguan, Auto PR lari, dan slot jadwal lari mingguan.
3. **Run-Walk + Cool Down** (`interval-guide.ts`, `interval-presets.ts`):
   - **8 Tahap Pemula 0 → 5K** (`1min/1min ×10` hingga `15min/1min ×2` dan tahap kelulusan **`25min Continuous`**), diawali jalan pemanasan (`startWith: 'walk'`), dengan rekomendasi otomatis naik tahap setelah 3 sesi nyaman (jendela 70 hari / 10 minggu) dan rem pengaman bila jeda >14 hari atau ada catatan nyeri.
   - Konfigurasi kustom menit:detik, pilih fase awal (`Run`/`Walk`), jumlah ronde, hitung mundur `3-2-1`, 1-ketuk **Cool Down**, dan split terpisah (`Intervals` vs `1 KM Laps`) serta warna rute per fase.
4. **Interval (Waktu, Jarak & My Workouts)** (`structured-guide.ts`, `custom-workouts.ts`):
   - Warm-Up, Work, Recovery, Rounds, dan Cool-Down dalam satuan **Waktu**, **Jarak** (`400m/200m`, `800m/400m`, `1K/400m` dengan **cue peringatan 50 m terakhir**), maupun **Custom Multi-Step** yang dapat disimpan ke pustaka lokal **My Saved Workouts** (maks 20 template, 1-ketuk muat, & share via URL).
5. **Tempo**: Panduan zona pace target (`15min @ 6:30` hingga `25min @ 5:00`, default `15min @ 6:00`, `±15 dtk/km`, melonggar otomatis jika kondisi **Panas/Lelah** aktif) dengan peringatan real-time `Pas` / `Terlalu Cepat` / `Terlalu Pelan`.

### 4.3 Audio Coach V4, Metronom & Umpan Balik
- **Offline Neural Voice Packs (`ID` & `EN`)** (`audio-voice-pack.ts`, `public/audio/`): Klip suara neural natural (Bahasa Indonesia & Inggris) yang dapat diunduh ke cache offline Service Worker dengan *silence trimming* presisi; fallback otomatis ke `SpeechSynthesis` (dengan filter suara robotik & watchdog) dan nada Web Audio.
- **Priority Audio Queue** (`audio-manager.ts`, `audio-cues.ts`): Mencegah suara bertumpuk (antrean terurut prioritas: kontrol sesi > transisi fase > lap 1 KM > status > pacer), gaya audio (`Nada` / **`Santai (Effort-Only — tanpa angka pace)`** / `Coach` / `Race+ETA`), frekuensi laporan (`500 m` / `1 KM` / `2 KM`), serta **visual banner lokal (ID & EN)** sebagai fallback.
- **Mode TWS & Volume Suara Coach** (`media-session-controller.ts`, `audio-voice-pack.ts`):
  - **Bareng Musik (Default)**: Suara coach berjalan mulus di atas Spotify/Apple Music/podcast tanpa mematikan lagu, sementara tombol TWS tetap mengontrol musik.
  - **Kontrol TWS (Tanpa Musik)**: Mengaktifkan `MediaSession API` saat sesi berjalan sehingga tombol TWS langsung mengontrol lari (**Play/Pause** = Jeda/Lanjut, **Next** = Cek Status Suara, **Prev** = Lap Manual), dan melepas fokus media otomatis saat selesai.
  - **Volume Suara Coach (`Normal` / `Lantang`)**: Penguatan volume `1.5x` dengan *dynamics limiter* anti-clipping agar suara panduan tetap jelas di atas musik nge-beat atau bising jalanan.
- **Cadence Metronome** (`cadence-metronome.ts`): Ketukan woodblock Web Audio presisi (140–210 SPM) dengan mode `20 dtk / KM` (ramah musik) atau `Selalu Aktif`, dan **otomatis jeda saat fase Jalan / Istirahat / Pendinginan**.
- **Pengingat Keselamatan & Kebiasaan**: **Talk Test Check-In** (cek napas berkala) dan **Hydration Alert** (pengingat minum berkala).
- **Haptic Feedback**: Getaran via Vibration API di perangkat yang mendukung (Android Chrome), dengan *graceful degradation* jujur di iOS Safari.

### 4.4 Coaching Intelligence, Analitik & Riwayat Lokal
- **Pre-Run Context Tag** (`Normal` / `Panas` / `Lelah`): Menyesuaikan kelonggaran batas pace dan pesan evaluasi pasca-lari.
- **Persistent 5K Fitness Profile & Strategi Pacing** (`sportwatch-coach.ts`, `SettingsWorkoutTab.tsx`): Menyimpan referensi waktu 5K (`reference5kSec`) secara permanen di IndexedDB, menghitung estimasi zona Santai, Stabil, dan Tempo (otomatis menyinkronkan target Tempo), plus target per KM untuk strategi **Even** atau **Negative Split** (ambang selaras `<= -4 dtk/km`).
- **Post-Run Reflection, 30-Day Comparison, PR/Race Badges & Honest Coach Verdict** (`ActivitySummaryModal.tsx`, `PaceCurveChart.tsx`, `activity-analytics.ts`):
  - Pencatatan **Effort Rating** (`Easy` / `Moderate` / `Hard`) dan **Body Feel** (`Segar` / `Pegal` / `Nyeri`) dengan **Contextual Micro-Glossary (`?`)** 1-ketuk (otomatis tersembunyi di level `Pro`).
  - **Perbandingan Singkat vs Rata-Rata 30 Hari** (*pace delta* & jarak terjauh 30 hari) serta deteksi otomatis badge **`NEW PR`** (`1K` / `5K` / `10K` / `LONGEST`) dan **`RACE FINISHER`**.
  - Evaluasi jujur berbasis data aktual (konsistensi split, kesesuaian intensitas, saran pemulihan) tanpa klaim medis, ditambah grafik kurva pace interaktif dengan garis target pace.
- **Smart "Next Run" Card & Program Mingguan Periodisasi (Hingga 42K Marathon & Custom)** (`src/lib/training-plan.ts`, `TrainingPlanSheet.tsx`): Kartu saran sesi berikutnya di layar utama pra-lari berbasis riwayat & kondisi pemulihan (`Pain` → istirahat/jalan santai; `Hard` dalam 36 jam → Easy Day tanpa bisa di-bypass oleh sesi Walk) dengan **1-ketuk terapkan preset** + pilihan **6 program mingguan lokal** (**Pemula 0→5K 8-Tahap**, **Bangun 5K Stabil**, **Target 10K**, **Half Marathon 21K 12-Minggu**, **Full Marathon 42K 16-Minggu**, dan **Program Kustom** — dengan opsi kustomisasi jarak target, durasi minggu, puncak Long Run, sesi kualitas `Tempo/Interval/Easy`, frekuensi `3–5x/minggu`, **Deload Week tiap minggu ke-4**, serta **Taper** menuju Hari Lomba).
- **Training Dashboard, Monthly Recap, Efisiensi Aerobik, Milestones & Shoe Tracker** (`SavedHistorySheet.tsx`, `TrainingStatsTab.tsx`, `shoe-tracker.ts`):
  - Grafik volume mingguan khusus lari, peringatan lonjakan volume mendadak (termasuk ambang khusus pemula), konsistensi mingguan, **Rekap Bulanan** (bulan ini vs bulan lalu + distribusi intensitas), **Tren Efisiensi Aerobik 90 Hari** (tren *Easy Pace* pada usaha *Easy* tanpa HR), **Personal Milestones & Hari Aktif Bulanan**, **Auto PR** (1K, 5K, 10K, Lari Terjauh — mengecualikan Walk & jarak manual), serta **Filter Riwayat Lengkap** (mode termasuk Co-Pilot, sepatu, kondisi `Nyeri`/`Berat`, dan pencarian catatan sesi).
  - **Pelacak Rotasi Sepatu**: Mencatat jarak tempuh per pasang sepatu (termasuk jarak awal & sesi treadmill manual) dengan indikator status (`OK` / `Perhatikan` / `Waktunya Ganti`).

### 4.5 Peta, Route Builder, Ekspor & Story Studio
- **Route Map Canvas 2D** (`route-canvas.ts`, `RouteMapView.tsx`, `RouteFullscreenModal.tsx`): Peta Web Mercator ringan tanpa library eksternal berat, mendukung OpenStreetMap tiles saat online dan grid + skala bersih saat offline, plus inspeksi layar penuh (zoom/pan) dan pewarnaan segmen per fase.
- **Route Builder, Shortlink Online (`/r/[code]`) & Rute Sekitar (Radius GPS 10 km)** (`RouteBuilderModal.tsx`, `route-snap.ts`, `route-builder-codec.ts`, `src/app/api/routes/*`, `src/app/r/[code]/*`):
  - Gambar rute langsung di peta, opsional *snap-to-road* via OSRM saat online, dukungan loop / pulang-pergi, dan impor/ekspor GPX.
  - **Shortlink Online (`/r/[code]`)** berbasis PostgreSQL/Supabase (`points_bin BYTEA` ultra-kompak ~1,0–1,8 KB/rute, deduplikasi geometri GPX murni, **Dynamic OpenGraph Map Preview** `/r/[code]/opengraph-image`, fallback otomatis ke URL offline bila tanpa koneksi).
  - **Mode Terkunci (*Read-Only*)** saat membuka link rute atau rute sekitar agar jalur tidak berubah tak sengaja, ditambah tab **Sekitar (10 km)** yang hanya memuat metadata ringan berdasarkan radius GPS pengguna dan toggle **Publik (Opt-In)** (default Privat/Unlisted demi keamanan alamat rumah).
- **Optional Strava Auto-Sync & Interoperabilitas GPX 1.1 / TCX v2** (`src/app/api/strava/*`, `gpx-exporter.ts`, `tcx-exporter.ts`, `gpx-importer.ts`):
  - OAuth 2.0 Strava opsional (cookie `HttpOnly` AES-256-GCM, CSRF/same-origin & rate-limit terlindungi) untuk auto-upload TCX v2 lengkap dengan *splits* & elevasi; mode Co-Pilot tetap lokal.
  - Ekspor **GPX 1.1** & **TCX v2** (opsi **Privasi 200 m**), impor GPX, dan **1-Tap Copy Summary**.
- **Story Studio** (`ShareStoryModal.tsx`, `story-card.ts`, `story-templates.ts`, `story-templates-extra.ts`): 8 template kartu ringkasan lari (bilingual ID/EN, foto kustom + deteksi kontras otomatis, badge otomatis **`NEW PR`** & **`RACE FINISHER`**, pre-cached JPEG/PNG Web Share ramah iOS Safari & Android Chrome Instagram Stories).

### 4.6 Ketahanan Data, Performa & Baterai
- **IndexedDB (`runners_db`) & Crash Recovery** (`storage-manager.ts`, `workout-persistence.ts`):
  - Auto-save berkala + simpan instan pada transisi penting (`Start`, `Auto Lap`, `Pause`, `Resume`).
  - Dialog pemulihan otomatis saat halaman ter-refresh (`Lanjutkan Sesi` / `Simpan Hingga Titik Terakhir` / `Buang Sesi`).
  - Listing riwayat menggunakan **IndexedDB cursor streaming** (`openCursor`) tanpa memuat seluruh titik GPS historis ke RAM sekaligus.
  - **Complete 1-Tap JSON Backup & Restore** (mencakup aktivitas, sepatu, rute kustom, **My Saved Workouts**, program latihan, dan **preferensi aplikasi** lengkap dengan konfirmasi sebelum memulihkan) agar pengguna tetap memegang kendali penuh atas arsip datanya.
- **Optimasi Layar, Splash Screen & Zero-CDN Offline**: Screen Wake Lock otomatis, **OLED Touch Lock** (redup gelap + tahan 1 detik untuk buka), jeda render canvas saat layar terkunci, **Unified Logo Splash Screen** (`AppSplashScreen.tsx`) saat boot awal & membuka link `/r/[code]`, **Local Remixicon Bundle** (`public/fonts/remixicon/`, nol ketergantungan CDN), dan PWA Service Worker (`public/sw.js` `paceline-v14`).

---

## 5. Out of Scope (Sengaja Tidak Dibangun)

Daftar berikut **sengaja dikeluarkan** demi menjaga fokus, kecepatan, privasi, dan biaya nol:
1. Social feed, followers, kudos, komentar, dan leaderboard kompetitif.
2. Akun wajib, login, dan sinkronisasi cloud server berbayar.
3. Iklan, langganan (subscription), atau fitur terkunci paywall.
4. Estimasi detak jantung (BPM), VO2max, atau diagnosis cedera/medis tanpa sensor.
5. Integrasi langsung API proprietary (Garmin Connect / COROS / Apple HealthKit) — sebagai gantinya disediakan **GPX 1.1** dan **Mode Co-Pilot**.
6. Klaim *continuous background GPS tracking* saat layar dimatikan paksa (melanggar batasan nyata browser mobile).

---

## 6. Known Platform Limitations (Transparansi Web / PWA)

| Keterbatasan | Penyebab Platform | Mitigasi PACELINE |
| :--- | :--- | :--- |
| **GPS berhenti saat layar dikunci (tombol power)** | Kebijakan OS mobile (terutama iOS Safari) menjeda JS & Geolocation di background. | Screen Wake Lock + **OLED Touch Lock** (redup gelap anti salah sentuh) + **Mode Co-Pilot** + edukasi jujur di `WelcomeGuideModal`. |
| **iOS Safari tidak mendukung Vibration API** | Keterbatasan WebKit di iOS. | Feature detection ketat + fallback suara & visual banner tanpa error. |
| **In-App Browser (IG / TikTok / WA) membatasi GPS & download** | WebView terbatas di aplikasi pihak ketiga. | Panduan eksplisit di awal agar membuka di Safari (iOS) atau Chrome (Android). |
| **Eviction penyimpanan lokal Safari** | Safari dapat membersihkan data situs web yang lama tidak dibuka (7 hari jika bukan Home Screen PWA). | Anjuran *Add to Home Screen* + tombol **Backup JSON** 1-ketuk. |
| **Akurasi GPS di area gedung tinggi / bawah atap** | Fisika sinyal satelit & chipset smartphone. | Indikator akurasi jujur (`±Xm`), Kalman filter adaptif, dan opsi **Mode Co-Pilot** untuk indoor/treadmill. |

---

## 7. Success Metrics & Quality Gates

1. **Reliability & Integrity**:
   - Seluruh invariant matematika terjaga (`Elapsed >= Moving`, `Average Pace = Moving Time / Moving Distance`, `Auto Lap` kumulatif tanpa akumulasi galat).
   - Crash/refresh recovery berhasil memulihkan sesi hingga snapshot auto-save terakhir.
   - Zero TypeScript errors (`npm run typecheck`) dan seluruh test suite regresi (`npm test`) lulus 100%.
2. **Coaching Clarity**:
   - Pengguna pemula dapat memulai sesi pertama (Run-Walk atau Run) dalam <30 detik tanpa kebingungan jargon teknis.
   - Seluruh instruksi audio tidak saling bertumpuk dan tersedia dalam Bahasa Indonesia maupun Inggris secara offline.
3. **Honesty & Trust**:
   - Zero overclaim di seluruh UI, panduan, dan dokumentasi; setiap keterbatasan browser/sensor dijelaskan secara lugas.
