# UI/UX Design Specification
## PACELINE — Phone-Only Running Audio Coach & Pacing Companion (V4.2)

| Atribut | Detail |
| :--- | :--- |
| **Versi Dokumen** | 4.2 (Synced with Production Codebase — Unified Logo Splash, Race Day HUD, Safari Safe-Area Route Builder, Nearby 10K, Story PR Badges, Local Remixicon) |
| **Acuan Utama** | [docs/PRD.md](./PRD.md) & [docs/ARCHITECTURE.md](./ARCHITECTURE.md) |
| **Status** | Active Production Reference |
| **Tanggal** | 18 Desember 2026 |
| **Prioritas Perangkat** | 1. iPhone (Safari / PWA) · 2. Android (Chrome / PWA) · 3. Tablet · 4. Desktop |
| **Fokus Fase** | Sistem Desain Visual, Ergonomi Satu Tangan, Adaptasi Level Pelari, Race Day Pacing UI & Spesifikasi Interaksi |

---

## 1. Design Principles

Sistem antarmuka dibangun untuk satu skenario kritis: **pelari melihat dan mengoperasikan layar smartphone dengan satu tangan saat bergerak di luar ruangan**. Prinsip desain berikut mengikat seluruh keputusan visual dan interaksi:

1. **Glanceability at Speed (Terbaca dalam Sekilas)**
   - Saat berlari, pengguna hanya punya waktu < 1 detik untuk melirik layar.
   - Angka **Distance (KM)** menjadi jangkar visual paling dominan; *pace* dan *duration* menjadi informasi sekunder yang tersusun dalam grid simetris; seluruh metrik angka wajib memakai `tabular-nums` agar lebar karakter tidak bergeser tiap detik.
2. **Recording-First Zero-Friction Flow (Unified Splash + Fokus Layar Lari + Navigasi Bawah Ringkas)**
   - Saat pertama membuka aplikasi maupun saat membuka link rute (`/r/[code]` → `/?r=[code]`), **Unified Logo Splash Screen** (`AppSplashScreen.tsx`) tampil penuh layar dengan animasi loading halus sehingga layar utama tidak pernah berkedip sebelum rute terbuka.
   - Seluruh siklus lari aktif (`RECORDING` → `PAUSED` → `FINISHED`) terkunci fokus pada layar `RecordingShell` agar bebas distraksi (dilengkapi **Live Race Day HUD Strip** saat strategi lomba aktif). Saat pra-lari (`IDLE` / `READY`), `BottomNavBar` menyediakan akses 1-ketuk ke panel pendukung (*Record*, *History & Dashboard*, *Route Builder*, *Settings*, dan *Panduan*).
   - Pada **Route Builder**, rute yang dibuka dari link `/r/[code]` atau tab **Sekitar (10 km)** otomatis berada dalam mode **Terkunci (*read-only*)** (alat gambar disembunyikan), memakai tinggi dinamis `100dvh` + padding `safe-area-inset-bottom`, dan tombol **Pakai Latihan** tampil *full-width* pada layar `<= 480px` agar tidak pernah tertutupi toolbar Safari iOS.
3. **One-Handed Ergonomics, Clarity & Accidental-Touch Safety**
   - Kontrol utama (*Start*, *Pause*, *Resume*, *Hold End* / *Tahan Selesai*) selalu berada di zona ibu jari bawah (*bottom thumb zone*). Aksi destruktif/pengakhiran sesi (*Hold End*, *Buang*, *Ganti Program Latihan*, *Clear/Hapus Rute*, *Restore Backup*) dilindungi mekanisme tahan (*Hold-to-Finish*) atau konfirmasi dua langkah agar tidak terpicu karena layar basah keringat atau salah sentuh.
   - Satuan waktu (`min`/`mnt`) dan jarak (`m`) dipisahkan secara tegas tanpa kolisi, chip suara menggunakan ikon bicara (`ri-chat-voice-line`) dan label jelas (`Chime`/`Bunyi` vs `Voice`/`Suara`), serta istilah teknis dilengkapi **Contextual Micro-Glossary (`?`)** 1-ketuk yang ramah layar sentuh (otomatis tersembunyi di level `Pro`).
4. **Data Honesty & Signal Transparency (Kejujuran Data)**
   - UI tidak pernah menampilkan angka palsu atau menyembunyikan keterbatasan perangkat. Status GPS lemah ditampilkan jujur pada `GpsAccuracyBadge`, *current pace* saat diam menampilkan `--:--`, fitur yang tidak didukung browser diberi status `disabled` dan label jujur *"Tidak didukung oleh browser/perangkat ini"*, jarak manual treadmill Co-Pilot ditandai eksplisit & dikecualikan dari PR GPS, dan *Moving Time* selalu dipisah tegas dari *Elapsed Time* (dengan sublabel `Termasuk jeda` saat sesi dijeda).
5. **Functional Minimalism (Bebas Ornamen Dekoratif)**
   - Seluruh permukaan menggunakan warna solid yang tegas dan pemisah garis tipis (`1px`). **Dilarang keras** menggunakan *gradient* dekoratif, *glassmorphism* (`backdrop-filter: blur`), bayangan neon (*glow*), atau elemen non-fungsional.
6. **Battery-Conscious Outdoor Contrast**
   - Mengadopsi **Sport Dark Mode** berlatar gelap pekat (`#0B0D10`) dengan teks putih sangat kontras (`#F8FAFC`) agar tetap tajam di luar ruangan, tidak menyilaukan saat lari subuh/malam, dan lebih hemat daya pada layar OLED smartphone ketika *Screen Wake Lock* aktif terus-menerus.

---

## 2. Color Palette

### 2.1 Justifikasi Arah Visual (`Sport Dark Mode` + Satu Aksen Utama)

- **Latar Dasar OLED Dark (`#0B0D10`)**: Mengurangi konsumsi piksel OLED selama layar menyala penuh, meminimalkan silau di pagi/malam hari, dan menciptakan pemisahan kontras tinggi (~`18.8:1` dengan teks utama `#F8FAFC`) agar angka metrik langsung menonjol di luar ruangan.
- **Satu Warna Aksen Utama — `Kinetic Emerald` (`#00DC82`)**: Dipilih sebagai satu-satunya warna aksen merek dan aksi utama (*Start*, *Save Activity*, garis rute GPS aktif, indikator *Recording*, dan sinyal GPS *Baik*). Tidak digunakan untuk dekorasi pasif.

### 2.2 Tabel Palet Warna & Kontras

| Peran Token | Nama Warna | Nilai Hex / RGBA | Penggunaan Spesifik | Catatan Kontras |
| :--- | :--- | :--- | :--- | :--- |
| **Background Canvas** | Obsidian Track | `#0B0D10` | Latar belakang utama layar `RecordingShell` & outer shell | Dasar paling gelap |
| **Surface Primary** | Carbon Card | `#14181F` | Kartu `MetricsGrid`, `TopStatusBar`, `ActionControls` dock, *sheet* | Kontras jelas di atas `#0B0D10` |
| **Surface Elevated** | Slate Panel | `#1B212B` | Tombol sekunder, kartu lap terpilih, hover/active state | Pembeda elevasi tanpa *drop shadow* berat |
| **Border Subtle** | Hairline Slate | `#262E3B` | Garis pemisah `1px` antar kartu metrik dan baris tabel *split* | Struktural, non-distraktif |
| **Border Strong** | Steel Line | `#374254` | Outline tombol sekunder & pemisah fokus kontrol | Aksesibilitas batas kontrol |
| **Text Primary** | Chalk White | `#F8FAFC` | Angka **Distance**, **Pace**, **Duration**, dan judul utama | ~`18.8:1` di atas `#0B0D10` (WCAG AAA) |
| **Text Secondary** | Cool Silver | `#94A3B8` | Label metrik (`CURRENT PACE`, `AVG PACE`, `MOVING TIME`), satuan (`KM`, `/km`) | ~`7.1:1` di atas `#14181F` (WCAG AAA) |
| **Text Muted** | Ash Grey | `#64748B` | Timestamp sekunder, placeholder `--:--`, keterangan fitur nonaktif | ~`4.5:1` di atas `#0B0D10` (WCAG AA teks normal) |
| **Accent Primary** | **Kinetic Emerald** | `#00DC82` | Tombol `START`, `RESUME`, `SAVE ACTIVITY`, garis rute Canvas 2D, status `RECORDING`, GPS `Baik` | Warna aksen tunggal |
| **Accent Pressed** | Deep Emerald | `#00C070` | Keadaan ditekan (*active/pressed*) tombol utama | Umpan balik taktil visual |
| **Accent Tint** | Emerald Tint | `rgba(0, 220, 130, 0.14)` | Latar badge `REC`, *highlight* banner `Kilometer Completed` (permukaan solid semi-transparan tanpa blur) | Pemisahan semantik |
| **Text On-Accent** | Midnight Ink | `#07130E` | Teks & ikon di atas tombol berlatar `#00DC82` | ~`10.9:1` di atas `#00DC82` (WCAG AAA) |
| **Semantic Warning** | Signal Amber | `#F5A623` | Status `PAUSED`, indikator GPS `Sedang`, peringatan *Wake Lock* tidak didukung / *Offline* | ~`9.6:1` teks hitam `#0B0D10` di atas `#F5A623` |
| **Semantic Danger** | Track Red | `#EF4444` | Tombol *Hold-to-Finish*, aksi `Buang Aktivitas`, GPS `Lemah / Ditolak / Error` | Hanya untuk bahaya/error |
| **Phase Run** | Kinetic Emerald | `#00DC82` (Dark) / `#059669` (Daylight) | Badge fase `RUN`, garis rute & split fase lari pada mode `Run-Walk` | Konsisten dengan warna utama |
| **Phase Walk** | Sky Stride | `#38BDF8` (Dark) / `#0284C7` (Daylight) | Badge fase `WALK`, garis rute & split fase jalan pada mode `Run-Walk` | Terpisah tegas dari `PAUSED` Amber |
| **Phase Cool Down** | Recovery Lavender | `#A78BFA` (Dark) / `#7C3AED` (Daylight) | Badge fase `COOL DOWN`, progress bar & garis rute fase pendinginan | Kontras tinggi & menenangkan |
| **Warning/Danger Tint** | Functional Tints | `rgba(245, 166, 35, 0.16)` / `rgba(239, 68, 68, 0.16)` | Latar badge `PAUSED` dan banner error GPS | Non-dekoratif |

### 2.3 Aturan Larangan Visual

- **Dilarang**: *Linear/radial gradient* pada tombol, kartu metrik, maupun latar layar.
- **Dilarang**: `backdrop-filter: blur(...)` (*glassmorphism*) di atas peta atau *sheet*; seluruh kartu di atas peta menggunakan latar solid (`#14181F`) atau *tint* solid bertepi `1px` agar teks terbaca bersih pada gerak cepat dan GPU mobile tetap ringan.
- **Dilarang**: Elemen grafis hiasan (*confetti*, ilustrasi besar, *badge* sosial, atau ikon berwarna-warni di luar semantik GPS/aksi).

---

## 3. Typography

### 3.1 Font Family & Kestabilan Numerik

- **Primary Font**: `Inter` (dimuat lokal/optimal melalui `next/font/google`, bobot `400`, `500`, `600`, `700`, `800`).
- **Fallback Stack**: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`.
- **Aturan Wajib `tabular-nums`**: Seluruh angka metrik (*Distance*, *Current Pace*, *Average Pace*, *Moving Time*, *Elapsed Time*, nilai akurasi `±Xm`, dan kolom tabel *Split*) wajib memakai `font-variant-numeric: tabular-nums` agar lebar digit seragam (`0`–`9` sama lebar) dan tidak bergetar ke kiri-kanan saat diperbarui tiap detik.

### 3.2 Type Scale

| Token Skala | Ukuran (`font-size`) | Bobot (`weight`) | `line-height` | `letter-spacing` | Kegunaan UI |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`metric-hero`** | `clamp(3.25rem, 15vw, 4.25rem)` (`52px–68px`) | `800` (ExtraBold) | `1.0` | `-0.03em` | **Distance** utama (`0.00`, `4.28`) di layar `IDLE/READY/RECORDING/PAUSED/FINISHED` |
| **`metric-primary`** | `clamp(1.75rem, 7vw, 2rem)` (`28px–32px`) | `700` (Bold) | `1.1` | `-0.02em` | **Current Pace** (`05:18`) dan **Moving Time** (`24:12`) |
| **`metric-secondary`** | `clamp(1.375rem, 5.5vw, 1.5rem)` (`22px–24px`) | `600` (SemiBold) | `1.15` | `-0.015em` | **Average Pace** (`05:24`) dan **Elapsed Time** (`25:01`) |
| **`metric-unit`** | `0.9375rem` (`15px`) | `600` (SemiBold) | `1.2` | `+0.04em` | Satuan `KM`, `/km` di samping angka metrik |
| **`label-metric`** | `0.6875rem` (`11px`) | `600` (SemiBold) | `1.2` | `+0.08em` | Label uppercase kartu metrik (`DISTANCE`, `CURRENT PACE`, `AVG PACE`, `MOVING TIME`, `ELAPSED`) |
| **`heading-sheet`** | `1.25rem` (`20px`) | `700` (Bold) | `1.25` | `-0.015em` | Judul `ActivitySummaryModal`, `RecoveryDialog`, `FeedbackSettingsSheet` |
| **`button-primary`** | `1rem` (`16px`) | `700` (Bold) | `1.2` | `+0.03em` | Label tombol aksi utama (`START`, `PAUSE`, `RESUME`, `SAVE ACTIVITY`) |
| **`body-base`** | `0.9375rem` (`15px`) | `400` / `500` | `1.45` | `0` | Pesan panduan izin GPS, deskripsi dialog pemulihan, daftar riwayat |
| **`caption-badge`** | `0.75rem` (`12px`) | `600` (SemiBold) | `1.3` | `+0.01em` | `GpsAccuracyBadge` (`GPS Baik ±6m`), chip `Lap 2`, status `Offline` |

---

## 4. Spacing System

Menggunakan skala dasar kelipatan **`4px`** agar proporsi antar komponen konsisten pada layar `360px` hingga `430px`.

### 4.1 Skala Spasi & Penerapan

| Token Spasi | Nilai | Penerapan Utama |
| :--- | :--- | :--- |
| **`space-1`** | `4px` | Jarak antara angka metrik dan label kecilnya; jarak teks ikon di dalam *badge*. |
| **`space-2`** | `8px` | Padding internal *pill/badge*; jarak antar baris padat pada `LapListDrawer`. |
| **`space-3`** | `12px` | *Gap* grid antar kartu `MetricsGrid` (2×2); jarak antar tombol `PAUSE` dan `FINISH`. |
| **`space-4`** | `16px` | Padding horizontal standar layar (`px-4`), jarak antar blok vertikal utama (*TopBar*, *Map*, *Metrics*, *Controls*). |
| **`space-5`** | `20px` | Padding internal `ActivitySummaryModal`, `RecoveryDialog`, dan *bottom sheet*. |
| **`space-6`** | `24px` | Jarak pemisah antar bagian pada ringkasan aktivitas (*Post-Run*) dan modal konfirmasi. |
| **`space-8`** | `32px` | Jarak aman ekstra di area header modal penuh atau ruang kosong riwayat (*empty state*). |

### 4.2 Radius, Target Sentuh & Safe Area

- **Border Radius**:
  - `radius-sm` (`8px`): *Input/row* daftar lap, kotak *banner* peringatan.
  - `radius-md` (`12px`): Kartu `MetricsGrid`, container `RouteMapView`, item `SavedHistorySheet`.
  - `radius-lg` (`16px`): Tombol aksi utama (`Start`, `Pause`, `Resume`, `Finish`, `Save`), dialog & modal.
  - `radius-pill` (`9999px`): `GpsAccuracyBadge`, status `REC` / `PAUSED`, chip `Lap`.
- **Target Sentuh Minimum**:
  - Kontrol sekunder (ikon Settings, History, Re-center Map, Toggle Lap): minimal **`44 × 44 px`**.
  - Tombol kontrol lari utama (`Start`, `Pause`, `Resume`, `Hold-to-Finish`, `Save Activity`): tinggi **`56 px – 60 px`**, dengan jarak antar tombol minimal **`12 px`** untuk mencegah salah tekan saat berkeringat.
- **Safe Area iPhone**:
  - Top padding shell: `max(12px, env(safe-area-inset-top))`.
  - Bottom padding area tombol: `max(16px, env(safe-area-inset-bottom))`.

---

## 5. Design Tokens

Token berikut menjadi kontrak langsung antara desain UI/UX dan implementasi `src/app/globals.css` + konfigurasi Tailwind CSS pada Fase 4.

```css
:root {
  /* === Colors: Neutral Surfaces & Borders === */
  --color-bg-canvas: #0b0d10;
  --color-bg-outer-backdrop: #050608;
  --color-bg-surface: #14181f;
  --color-bg-elevated: #1b212b;
  --color-border-subtle: #262e3b;
  --color-border-strong: #374254;

  /* === Colors: Typography === */
  --color-text-primary: #f8fafc;
  --color-text-secondary: #94a3b8;
  --color-text-muted: #64748b;

  /* === Colors: Single Primary Accent === */
  --color-accent-primary: #00dc82;
  --color-accent-pressed: #00c070;
  --color-accent-tint: rgba(0, 220, 130, 0.14);
  --color-text-on-accent: #07130e;

  /* === Colors: Semantic States & Activity Phases === */
  --color-semantic-good: #00dc82;
  --color-semantic-warning: #f5a623;
  --color-semantic-warning-tint: rgba(245, 166, 35, 0.16);
  --color-semantic-danger: #ef4444;
  --color-semantic-danger-tint: rgba(239, 68, 68, 0.16);
  --color-phase-run: #00dc82;
  --color-phase-run-tint: rgba(0, 220, 130, 0.14);
  --color-phase-walk: #38bdf8;
  --color-phase-walk-tint: rgba(56, 189, 248, 0.15);
  --color-phase-cooldown: #a78bfa;
  --color-phase-cooldown-tint: rgba(167, 139, 250, 0.16);

  /* === Typography === */
  --font-sans: var(--font-inter), -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  --text-metric-hero: clamp(3.25rem, 15vw, 4.25rem);
  --text-metric-primary: clamp(1.75rem, 7vw, 2rem);
  --text-metric-secondary: clamp(1.375rem, 5.5vw, 1.5rem);
  --text-metric-unit: 0.9375rem;
  --text-label-metric: 0.6875rem;
  --text-heading-sheet: 1.25rem;
  --text-body: 0.9375rem;
  --text-caption: 0.75rem;

  /* === Spacing & Radii === */
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 20px;
  --space-6: 24px;
  --radius-sm: 8px;
  --radius-md: 12px;
  --radius-lg: 16px;
  --radius-pill: 9999px;

  /* === Touch Targets & Z-Index Layers === */
  --touch-min: 44px;
  --touch-primary-btn: 60px;
  --touch-compact-btn: 52px;
  --z-map: 0;
  --z-map-controls: 10;
  --z-hud: 20;
  --z-banner: 30;
  --z-sheet: 40;
  --z-modal: 50;
}
```

### Pemetaan Cepat ke Kelas Tailwind CSS

| Kebutuhan | Kelas / Pola Tailwind CSS |
| :--- | :--- |
| Angka bebas *jitter* | `tabular-nums font-extrabold tracking-tight` |
| Kartu metrik standar | `rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-3` |
| Tombol utama penuh | `min-h-[60px] w-full rounded-2xl bg-[var(--color-accent-primary)] font-bold text-[var(--color-text-on-accent)] active:bg-[var(--color-accent-pressed)]` |
| Shell satu layar anti-scroll | `mx-auto flex h-dvh w-full max-w-[480px] flex-col overflow-hidden bg-[var(--color-bg-canvas)] overscroll-none` |

---

## 6. Main Screen Wireframe (Pre-Run: `IDLE` & `READY`)

Pada layar utama sebelum aktivitas dimulai (`RecordingShell`), seluruh elemen wajib terlihat lengkap tanpa menggulir layar (*no-scroll viewport*):

1. **`TopStatusBar`**:
   - Kiri: `GpsAccuracyBadge` menampilkan status & akurasi horizontal (`GPS Baik • ±6m` dalam `#00DC82`, `GPS Sedang • ±18m` dalam `#F5A623`, `Mencari GPS...`, atau `GPS Tidak Diizinkan` dalam `#EF4444`).
   - Kanan: Tombol ikon **Riwayat (`SavedHistorySheet`)** (`44×44 px`) dan tombol ikon **Pengaturan Audio/Haptik (`FeedbackSettingsSheet`)** (`44×44 px`).
2. **`RouteMapView` (Pratinjau ~26%–30% tinggi layar)**:
   - Menampilkan titik lokasi pelari dan lingkaran akurasi GPS, tombol *re-center* (`44×44 px`) di pojok kanan bawah peta, dan teks atribusi `© OpenStreetMap` di pojok kiri bawah.
   - Jika `IDLE` (izin GPS belum diberikan), area peta menampilkan kartu instruksi bersih di tengah untuk menekan **"Izinkan Akses Lokasi"**.
3. **`MetricsGrid` (Kesiapan Nol)**:
   - Kartu utama penuh atas: Label `DISTANCE`, angka hero **`0.00`** disertai satuan **`KM`**.
   - Grid 2×2 di bawahnya:
     - `CURRENT PACE`: **`--:--`** `/km`
     - `AVG PACE`: **`--:--`** `/km`
     - `MOVING TIME`: **`00:00`**
     - `ELAPSED TIME`: **`00:00`**
4. **Strip Preferensi Cepat Audio/Voice/Vibration**:
   - Tiga *chip toggle* ringkas tepat di atas tombol `START` agar pelari dapat memastikan preferensi sekali sentuh sebelum berlari: `[Audio: ON]`, `[Suara: ON]`, `[Getar: ON / N/A]`. (Pada iOS Safari, chip `Getar` bertanda redup `N/A` dan membuka penjelasan jujur bila diketuk).
5. **`ActionControls` (Bottom Thumb Zone)**:
   - State `READY`: Tombol tunggal **`START`** lebar penuh (`height: 60px`, warna `#00DC82`).
   - State `IDLE`: Tombol **`START`** dalam kondisi nonaktif (`#1B212B`, teks `#64748B`), disertai tombol sekunder/aksi cepat **"Izinkan GPS untuk Mulai"** atau panduan singkat bila izin ditolak.

### Wireframe Layar Utama — State `READY` (390 × 844 px)

```text
+------------------------------------------+
| (safe-area-top)                          |
| [● GPS Baik  ±6m]           [Hist] [Set] |  <- TopStatusBar (44px targets)
+------------------------------------------+
|                                          |
|           [  RouteMapView  ]             |
|                (  ●  )                   |  <- Marker + Radius Akurasi
|                                          |
|  © OpenStreetMap                [ ◎ ]    |  <- Re-center Button (44x44)
+------------------------------------------+
|  DISTANCE                                |
|          0.00  KM                        |  <- Hero Metric (56-68px, #F8FAFC)
+--------------------+---------------------+
| CURRENT PACE       | AVG PACE            |
|   --:-- /km        |   --:-- /km         |  <- Metric Grid 2x2 (Tabular)
+--------------------+---------------------+
| MOVING TIME        | ELAPSED TIME        |
|   00:00            |   00:00             |
+--------------------+---------------------+
| [🔊 Audio ON]  [🗣 Suara ON]  [📳 Getar] |  <- Quick Feedback Strip
+------------------------------------------+
|                                          |
|   [             START              ]     |  <- Primary CTA (60px, #00DC82)
|                                          |
| (safe-area-bottom)                       |
+------------------------------------------+
```

### Variasi Kondisi `IDLE` (Izin GPS Ditolak / Menunggu Izin)

```text
+------------------------------------------+
| [! GPS Ditolak / Tidak Aktif] [Hist][Set]|
+------------------------------------------+
|   +----------------------------------+   |
|   |  Izin Lokasi Diperlukan          |   |
|   |  Aktifkan akses GPS di browser   |   |
|   |  untuk merekam rute dan pace.    |   |
|   |  [   Minta Izin GPS Ulang   ]    |   |
|   +----------------------------------+   |
+------------------------------------------+
|  DISTANCE                                |
|          0.00  KM                        |
|  ... (Grid metrik tetap 00:00 / --:--)   |
+------------------------------------------+
|   [  START (Menunggu Sinyal GPS)  ]      |  <- Disabled (#1B212B)
+------------------------------------------+
```

---

## 7. Recording State (`RECORDING`)

Ketika pengguna menekan `START`, tata letak tetap berada pada satu layar yang sama agar posisi mata pelari tidak bingung, namun fokus beralih ke **visibilitas status aktif**, **garis rute real-time**, dan **pencegahan salah henti**:

1. **`TopStatusBar` Saat Merekam**:
   - Kiri: Pill **`● REC`** (`#00DC82` di atas tinta `#07130E` atau `Accent Tint`) + `GpsAccuracyBadge` (`±7m`) yang terus diperbarui.
   - Kanan: Chip **`Lap N`** (menampilkan jumlah kilometer selesai saat ini; mengetuknya membuka `LapListDrawer` tanpa menghentikan perekaman) + ikon **Pengaturan Cepat** (untuk mematikan/menyalakan audio di tengah jalan).
   - Jika jaringan internet terputus (*offline*), muncul *pill* ringan `Offline • Lokal` (`#F5A623` tint) yang memberi rasa aman bahwa rekaman tetap berjalan lokal.
2. **`FeedbackBanner` (Kontekstual & Sementara)**:
   - Muncul sementara (4 detik lalu hilang otomatis) tepat di bawah `TopStatusBar` saat event terjadi, misalnya `KM 2 SELESAI • Split 05:19 /km` atau pengingat jujur saat *Wake Lock* tidak didukung.
3. **`RouteMapView` Aktif**:
   - Menggambar rute *polyline* aktif berwarna `#00DC82` (lebar `4px` dengan *outer casing* gelap `2px` agar kontras di atas peta OSM terang maupun latar offline gelap).
   - Tombol kecil di sudut peta (`Perluas / Perkecil Peta`) memungkinkan pelari menukar proporsi peta (`~30%` standar vs `~50%` fokus rute), namun **angka hero `Distance` selalu tetap terlihat di layar**.
4. **`MetricsGrid` Saat Merekam**:
   - **Distance (`4.28 KM`)** mendominasi bagian tengah atas.
   - Grid 2×2 menampilkan **Current Pace** (*smoothed*), **Average Pace** (`Moving Time / Moving Distance`), **Moving Time**, dan **Elapsed Time** secara sejajar dengan `tabular-nums`.
5. **`ActionControls` Saat Merekam**:
   - Dua tombol asimetris dalam zona ibu jari (`height: 60px`, gap `12px`):
     - Kiri (~`62%` lebar): **`PAUSE`** (latar `#1B212B`, border `#374254`, teks `#F8FAFC`).
     - Kanan (~`38%` lebar): **`TAHAN SELESAI`** (*Hold-to-Finish*, latar `Danger Tint`, border `#EF4444`, teks `#EF4444`). Menahan tombol selama `1.5 detik` mengisi *progress bar* horizontal di dalam tombol hingga penuh sebelum masuk ke `FINISHED`.

### Wireframe Layar Utama — State `RECORDING`

```text
+------------------------------------------+
| (safe-area-top)                          |
| [● REC] [GPS ±7m]   [Lap 4] [Set]        |  <- Status REC + Accuracy + Laps
+------------------------------------------+
| [ ★ KM 4 SELESAI  •  Split 05:18 /km   ] |  <- Transient FeedbackBanner (4s)
+------------------------------------------+
|                /\                        |
|               /  \___                    |  <- RouteMapView (Polyline #00DC82)
|              /       ●  (User)           |
|  © OpenStreetMap           [⤢]   [ ◎ ]   |  <- Expand Toggle & Re-center
+------------------------------------------+
|  DISTANCE                                |
|          4.28  KM                        |  <- Dominan & High-Contrast
+--------------------+---------------------+
| CURRENT PACE       | AVG PACE            |
|   05:12 /km        |   05:24 /km         |  <- Smoothed vs Moving Avg
+--------------------+---------------------+
| MOVING TIME        | ELAPSED TIME        |
|   23:07            |   23:07             |  <- Terpisah & Tabular
+--------------------+---------------------+
|                                          |
| [     PAUSE     ]  [  TAHAN SELESAI  ]   |  <- 62% Pause | 38% Hold (1.5s)
|                    [██████░░░░░░░░░░░]   |  <- Visual Progress saat ditekan
| (safe-area-bottom)                       |
+------------------------------------------+
```

---

## 8. Paused State (`PAUSED`)

Saat pelari menekan `PAUSE` (atau saat sesi dipulihkan dari *auto-save* setelah *refresh* halaman), antarmuka harus memberi sinyal visual yang **tidak mungkin disalahartikan** sebagai sedang merekam, agar pelari tidak lupa menekan `RESUME` saat berlari kembali.

### Perubahan Visual & Perilaku

1. **Banner Status Permanen `PAUSED`**:
   - Di bawah `TopStatusBar`, tampil bilah penuh berwarna **`#F5A623` (Signal Amber)** dengan teks gelap tegas: **`PAUSED — PEREKAMAN DIJEDA`**.
2. **Perilaku Metrik**:
   - **Distance (`4.28 KM`)** dan **Moving Time (`23:07`)** berhenti bertambah dan diberi indikator redup/terkunci halus (`#94A3B8` pada ikon jeda kecil), menandakan angka sedang membeku.
   - **Current Pace** langsung menampilkan **`--:--`** `/km` secara jujur.
   - **Elapsed Time (`23:44`)** tetap berdetak tiap detik dengan label kecil `Terus berjalan` agar selisih waktu total transparan.
3. **`RouteMapView`**:
   - Tetap memusatkan penanda lokasi pelari (*warm standby*) tanpa menarik garis lurus rute selama posisi berpindah saat dijeda.
4. **`ActionControls` Saat Dijeda**:
   - Kiri (~`62%` lebar, `height: 60px`): **`RESUME`** (warna penuh `#00DC82` dengan teks `#07130E`, paling mencolok untuk segera melanjutkan lari).
   - Kanan (~`38%` lebar, `height: 60px`): **`FINISH`** (warna `Danger Tint` + border `#EF4444`). Mengetuk `FINISH` saat jeda membuka **modal konfirmasi eksplisit** (*"Akhiri Aktivitas Lari?"* dengan tombol `Lanjutkan Lari` vs `Ya, Selesai`) untuk mencegah penghentian tanpa sengaja.

### Wireframe Layar Utama — State `PAUSED`

```text
+------------------------------------------+
| (safe-area-top)                          |
| [⏸ PAUSED] [GPS ±8m]  [Lap 4] [Set]      |
+------------------------------------------+
| [ ⏸  PAUSED — PEREKAMAN DIJEDA          ] |  <- Signal Amber (#F5A623) Banner
+------------------------------------------+
|                                          |
|            RouteMapView                  |
|         (Tidak menggambar rute baru)     |
|                                          |
|  © OpenStreetMap                 [ ◎ ]   |
+------------------------------------------+
|  DISTANCE (Terkunci)                     |
|          4.28  KM                        |  <- Tetap terbaca jelas, tidak naik
+--------------------+---------------------+
| CURRENT PACE       | AVG PACE            |
|   --:-- /km        |   05:24 /km         |  <- Current Pace jujur '--:--'
+--------------------+---------------------+
| MOVING TIME        | ELAPSED TIME        |
|   23:07  (Jeda)    |   23:44 (Berjalan)  |  <- Moving beku, Elapsed berjalan
+--------------------+---------------------+
|                                          |
| [     RESUME     ]  [     FINISH     ]   |  <- 62% Primary #00DC82 | 38% Confirm
|                                          |
| (safe-area-bottom)                       |
+------------------------------------------+
```

---

## 9. Finished State (`FINISHED` — Activity Summary & Save)

Setelah `Finish` dikonfirmasi (melalui *Hold-to-Finish* `1.5 detik` atau modal konfirmasi dari `PAUSED`), `ActivitySummaryModal` tampil penuh (*full-screen overlay*) dengan area konten yang dapat digulir untuk melihat seluruh *split* lap serta bilah aksi bawah yang tetap menempel (*sticky footer*).

### Elemen Wajib Ringkasan Aktivitas

1. **Header**: Judul `Ringkasan Aktivitas`, tanggal & jam mulai sesi (mis. `9 Des 2026 • 06:15`).
2. **Route Map Ringkasan**: `RouteMapView` otomatis menyesuaikan batas zoom (`fitBounds`) agar seluruh segmen rute terlihat utuh (memisahkan titik jeda tanpa garis palsu). Jika offline dan tile tidak tersedia, rute tetap tampil jelas di atas kanvas gelap bersih.
3. **Hero Total Distance**: Angka besar **`5.12 KM`**.
4. **Grid Metrik Ringkasan (3 Metrik Kunci)**:
   - **Average Pace**: `05:24 /km` (berbasis `Moving Time / Moving Distance`).
   - **Moving Time**: `27:39`.
   - **Total Duration (Elapsed Time)**: `28:15`.
5. **Split Summary (Auto Lap 1 KM)**:
   - Tabel ringkas dan bersih dengan angka `tabular-nums`: Kolom `KM`, `Split Pace`, `Durasi Lap`, `Kumulatif`, ditambah batang proporsi horizontal tipis berwarna `#00DC82` untuk membantu melihat perbandingan *pace* antar kilometer secara fungsional.
   - Jika total jarak `< 1.00 KM`, tampilkan pesan jujur: *"Belum ada Auto Lap 1 KM penuh pada aktivitas ini."*
6. **Sticky Footer Actions**:
   - Tombol Utama (`56px`, `#00DC82`): **`SAVE ACTIVITY`** (menyimpan ke IndexedDB secara atomik, menampilkan umpan balik singkat *"Aktivitas tersimpan di perangkat"*, lalu kembali ke layar siap lari).
   - Tombol Sekunder (`48px`, *ghost/outline danger*): **`Buang Aktivitas`** (memicu dialog konfirmasi destruktif *"Buang rekaman ini? Data rute tidak dapat dikembalikan."* sebelum menghapus *snapshot* aktif).

### Wireframe Layar Ringkasan — State `FINISHED`

```text
+------------------------------------------+
| (safe-area-top)                          |
|  Ringkasan Aktivitas                     |
|  9 Des 2026 • 06:15                      |
+------------------------------------------+
| +--------------------------------------+ |
| |        RouteMapView (fitBounds)      | |  <- Seluruh rute terlihat utuh
| |          ___/---●                    | |
| |   © OpenStreetMap                    | |
| +--------------------------------------+ |
|  TOTAL DISTANCE                          |
|          5.12  KM                        |  <- Hero Distance
+------------+--------------+--------------+
| AVG PACE   | MOVING TIME  | ELAPSED TIME |
|  05:24 /km |    27:39     |    28:15     |  <- 3 Metrik Ringkasan Sejajar
+------------+--------------+--------------+
|  SPLIT SUMMARY (AUTO LAP 1 KM)           |
|  KM   SPLIT PACE   DURASI     KUMULATIF  |
|  1    05:30 /km    05:30      05:30      |
|       [████████████░░]                   |
|  2    05:22 /km    05:22      10:52      |
|       [█████████████░]                   |
|  3    05:18 /km    05:18      16:10      |
|       [██████████████]                   |
|  4    05:25 /km    05:25      21:35      |
|       [████████████░░]                   |
|  5    05:24 /km    05:24      26:59      |
|       [████████████░░]                   |
+------------------------------------------+
| (Sticky Footer)                          |
|  [          SAVE ACTIVITY           ]    |  <- Primary CTA (56px, #00DC82)
|           [ Buang Aktivitas ]            |  <- Ghost Danger + Konfirmasi
| (safe-area-bottom)                       |
+------------------------------------------+
```

---

## 10. Responsive Layout Specification

### 10.1 Urutan Prioritas & Breakpoint Target

| Prioritas | Kategori Perangkat | Dimensi Viewport Referensi | Strategi Tata Letak & Penyesuaian |
| :-: | :--- | :--- | :--- |
| **1** | **iPhone (Compact & Standard / Pro Max)** | `375×667` (SE) · `390×844` / `393×852` (Standard/Pro) · `430×932` (Pro Max) | Prioritas utama. `h-dvh` tanpa scroll vertikal pada `IDLE`, `READY`, `RECORDING`, `PAUSED`. Pada tinggi layar `< 700px` (iPhone SE), tinggi `RouteMapView` otomatis menyusut ke `20%–22%` dan `metric-hero` memakai `52px` agar seluruh metrik dan tombol tetap muat 100%. |
| **2** | **Android Smartphone** | `360×800` · `412×915` | Pada lebar sempit `360px`, `padding` horizontal tetap `16px` (`328px` konten bersih) dan kartu metrik 2×2 memakai padding `10px` serta `metric-primary` `28px` agar teks `/km` dan `HH:MM:SS` tidak pernah terpotong atau *wrap* ke dua baris. |
| **3** | **Tablet** | `768×1024` – `1023px` | Shell aplikasi dibatasi `max-width: 480px` terpusat secara horizontal (`mx-auto`) dengan tinggi penuh `100dvh` dan garis batas `1px solid #262E3B` di kiri/kanan di atas latar `#050608`. Menghindari tombol merentang selebar 800px yang sulit dijangkau ibu jari. |
| **4** | **Desktop (QA / Review)** | `>= 1024px` | Mengikuti pola bingkai terpusat `max-width: 480px` (`h-dvh` atau max `920px` berpusat rapi), menjaga proporsi autentik pengalaman *mobile-first* tanpa menambah panel samping atau *dashboard* desktop. |

### 10.2 Aturan Viewport, Safe Area & Stabilitas Safari/Chrome Mobile

1. **Dynamic Viewport Height (`100dvh`)**: Menggunakan `h-dvh` alih-alih `100vh` agar tombol bawah tidak pernah tertutup oleh *address bar* dinamis iOS Safari dan Android Chrome.
2. **Konfigurasi Metadata Viewport**: Menggunakan `viewport-fit=cover` pada `app/layout.tsx` agar latar `#0B0D10` menyatu penuh dengan *Dynamic Island / Notch* dan *Home Indicator* iPhone.
3. **Safe Area Inset**:
   - Header `TopStatusBar` memakai `pt-[max(12px,env(safe-area-inset-top))]`.
   - Footer `ActionControls` & sticky footer `ActivitySummaryModal` memakai `pb-[max(16px,env(safe-area-inset-bottom))]`.
4. **Pencegahan Tarik-Segarkan Tidak Disengaja (`Pull-to-Refresh`)**: Menerapkan `overscroll-behavior-y: none` pada `RecordingShell` agar gestur usap ke bawah saat layar basah tidak memicu *reload* browser di tengah lari.
5. **Orientasi Layar**: Tata letak dioptimalkan untuk **Portrait**. Jika smartphone berputar ke *Landscape*, `RecordingShell` beralih ke layout 2 kolom ringkas (kiri: peta, kanan: metrik + tombol *scrollable* aman) agar tombol kontrol tidak terpotong.

---

## 11. Interaction Specification

### 11.1 Ergonomi Tombol & Umpan Balik Sentuhan

- **Zero 300ms Tap Delay**: Seluruh kontrol interaktif memakai `touch-action: manipulation` dan `user-select: none` pada tombol aksi agar ketukan terasa instan dan teks tombol tidak tersorot saat ditahan.
- **Active State Jelas**: Setiap tombol memberi umpan balik visual dalam `< 50ms` (`scale-[0.98]` ringan + perubahan warna `#00C070` / `#1B212B`).
- **Jarak Aman Kontrol**: Jarak horizontal antara `PAUSE`/`RESUME` dan `FINISH` minimal `12px`, dengan lebar tombol utama (`PAUSE` / `RESUME`) lebih besar (`62%` vs `38%`) sesuai hierarki frekuensi penggunaan.

### 11.2 Pencegahan Salah Henti (*Accidental Finish Prevention*)

1. **Saat `RECORDING` — Mekanisme `Hold-to-Finish` (`1.5 detik`)**:
   - Mengetuk singkat tombol `TAHAN SELESAI` **tidak** menghentikan aktivitas; sistem menampilkan petunjuk singkat (*toast* ringan di atas tombol: *"Tahan 1.5 detik untuk mengakhiri"*).
   - Menekan dan menahan pointer (`onPointerDown`) selama `1500 ms` mengisi indikator visual di dalam tombol secara progresif. Jika jari terlepas sebelum `1500 ms` (atau `onPointerCancel` karena layar tersentuh saku), progres batal seketika ke `0%`.
   - *Aksesibilitas Keyboard / Screen Reader*: Jika pengguna menekan tombol melalui fokus keyboard (`Enter`/`Space`), munculkan dialog konfirmasi eksplisit sebagai alternatif dari gestur tahan.
2. **Saat `PAUSED` — Konfirmasi Dua Langkah**:
   - Karena pengguna sudah berhenti secara sadar, tombol `FINISH` dapat diketuk langsung, namun tetap membuka modal konfirmasi *"Akhiri Aktivitas Lari?"* (`Kembali Dijeda` vs `Ya, Akhiri`) sebelum masuk ke `FINISHED`.
3. **Saat `FINISHED` — Konfirmasi Buang Aktivitas**:
   - Mengetuk `Buang Aktivitas` wajib menampilkan dialog konfirmasi destruktif sebelum menghapus rekaman dari memori dan IndexedDB.

### 11.3 Pengaturan Audio, Voice Announcement & Vibration (`FeedbackSettingsSheet`)

- Dapat diakses dari ikon roda gigi di `TopStatusBar` (kapan saja: `IDLE`, `READY`, `RECORDING`, maupun `PAUSED`) serta ringkasannya tampil di pra-lari.
- Memuat tepat 3 *switch* independen (`44×44 px` touch area):
  1. **Audio Notification (Nada Isyarat)**: On/Off untuk 5 event (*Start, 1 KM, Pause, Resume, Finish*).
  2. **Voice Announcement (Pengumuman Suara)**: On/Off + indikator bahasa suara lokal (`Local Voice`).
  3. **Haptic Vibration (Getaran)**: On/Off. Jika `navigator.vibrate` tidak didukung (mis. iOS Safari), *switch* dalam kondisi nonaktif terkunci dengan label jujur: **`Tidak didukung oleh browser/perangkat ini`**.
- Mengubah preferensi langsung tersimpan ke `preferences` di IndexedDB dan berlaku seketika tanpa me-reset sesi lari.

### 11.4 Matriks Status Sistem, Loading, Offline & Error State

| Kondisi / State | Pemicu UI | Tampilan & Pesan Jujur kepada Pengguna | Aksi Pemulihan |
| :--- | :--- | :--- | :--- |
| **Initial Hydration / Booting** | Saat aplikasi membaca IndexedDB awal (< 300ms) | *Skeleton* minimal pada `TopStatusBar` & `ActionControls` (latar `#0B0D10`, tanpa *splash screen* animasi berat). | Otomatis masuk ke `RecoveryDialog`, `IDLE`, atau `READY`. |
| **Pending Recovery (`RecoveryDialog`)** | Ada `active_session` belum selesai di IndexedDB saat startup | Modal terpusat menampilkan ringkasan sesi terakhir (Jarak tersimpan, Durasi, Waktu terakhir diperbarui) dan peringatan jujur bahwa sesi dijeda aman. | 3 pilihan jelas: **`Lanjutkan Sesi (PAUSED)`**, **`Simpan Hingga Titik Terakhir`**, **`Buang Sesi`**. |
| **GPS Permission Denied / Unavailable** | `GeolocationPositionError` code 1 atau `!('geolocation' in navigator)` | Kartu instruksi jelas pada area peta + status merah pada `GpsAccuracyBadge`; tombol `START` terkunci nonaktif. | Tombol **`Coba Cek Izin Lagi`** + langkah singkat mengaktifkan lokasi di pengaturan browser. |
| **GPS Sinyal Lemah (`POOR`) Pra-Lari** | Akurasi `25m < acc <= 35m` | `GpsAccuracyBadge` berwarna `#EF4444` / `#F5A623` dengan pesan ringan: *"Akurasi GPS masih lemah (±28m), tunggu di area terbuka untuk hasil terbaik."* | Pengguna tetap dapat melihat indikasi jujur sebelum menekan `START`. |
| **GPS Hilang Tengah Lari (`SIGNAL LOST`)** | `POSITION_UNAVAILABLE` / `TIMEOUT` saat `RECORDING` | Badge atas berubah menjadi `Mencari Sinyal GPS...`, *Current Pace* menjadi `--:--`. **Timer dan sesi tidak berhenti.** | Otomatis pulih begitu `watchPosition` mengirim titik valid baru. |
| **Offline Mode Saat Lari** | `navigator.onLine === false` atau *tile* OSM gagal dimuat | Pill ringan `Offline • Tersimpan Lokal` (`#F5A623` tint). Area `RouteMapView` tetap menggambar garis rute `#00DC82` di atas latar polos `#0B0D10` tanpa pesan error mengganggu. | Tidak perlu aksi pengguna; data tetap tersimpan ke IndexedDB. |
| **Wake Lock Tidak Didukung / Ditolak** | Browser tidak mendukung `WakeLock` atau OS menolak permintaan | Banner info sekali tampil yang dapat ditutup: *"Layar tidak dapat dikunci tetap menyala otomatis oleh browser ini. Jaga layar tetap aktif selama berlari."* | Perekaman tetap berjalan normal. |
| **IndexedDB Error / Kuota Penuh** | Mode privat memblokir IDB atau `QuotaExceededError` | Banner peringatan `#F5A623` di atas kontrol: *"Penyimpanan lokal penuh/terbatas. Aktivitas masih direkam di memori."* | Arahkan pengguna mengosongkan riwayat lama setelah sesi selesai. |
| **Riwayat Kosong (`SavedHistorySheet`)** | Pengguna membuka Riwayat sebelum ada sesi tersimpan | Ikon minimalis + teks: *"Belum ada aktivitas tersimpan di perangkat ini."* | Tombol **`Mulai Lari Pertama`** menutup *sheet* ke layar utama. |

### 11.5 Motion & Accessibility

- **Gerakan Fungsional**: Transisi pembukaan *sheet/modal* menggunakan `180ms ease-out`; pergantian status *badge* `150ms`. Hormati `@media (prefers-reduced-motion: reduce)` dengan menonaktifkan transisi geser (*slide*) dan menggantinya dengan perubahan tampilan langsung.
- **Screen Reader & Focus**:
  - `FeedbackBanner` (termasuk notifikasi `Kilometer Completed`) memakai `aria-live="polite"` agar pembaca layar mengumumkan *split* tanpa memotong interaksi.
  - Seluruh *modal* (`RecoveryDialog`, `ActivitySummaryModal`, modal konfirmasi *Finish/Discard*) menerapkan *focus trap* dan penutupan aman.

---

## 12. Pembaruan UI/UX Produksi (V4.0 — Synced with Codebase)

1. **Tema & Perlindungan Layar Luar Ruangan**:
   - **Sport Dark Mode (`#0B0D10`)** sebagai default hemat OLED, ditambah **Daylight Mode** (kontras terang WCAG AA) yang dapat diaktifkan 1-ketuk untuk lari di bawah terik matahari langsung.
   - **OLED Touch Lock (Auto-Lock 15 detik)**: Meredupkan layar menjadi gelap pekat dengan tampilan angka minimal dan mengunci sentuhan saku/keringat (tahan 1 detik untuk membuka), sekaligus menjeda redraw kanvas peta agar hemat baterai tanpa mematikan GPS.
   - **Hold-to-Finish `1.5 detik`** saat `RECORDING` dan konfirmasi aman saat `PAUSED`.
2. **Adaptasi Level Pelari (`ExperienceLevel`) & Panduan Jujur**:
   - **WelcomeGuideModal** tampil saat pertama kali membuka aplikasi (dan dapat dibuka ulang kapan saja) dengan 3 tab (`Mulai`, `Fitur`, `Penting`), pemilihan level (**Beginner** / **Standard** / **Pro**) yang menyederhanakan kontrol lanjutan bagi pemula, serta penjelasan jujur mengenai keterbatasan browser mobile (kunci layar, in-app browser, tanpa BPM palsu).
   - Bahasa antarmuka, visual banner, dan Story card tersedia penuh dalam **Bahasa Indonesia (`ID`)** dan **English (`EN`)** tanpa jargon teknis berlebihan.
3. **5 Mode Aktivitas + Mode Co-Pilot (Tanpa GPS)**:
   - Pemilih 5 mode (`Run`, `Walk`, `Run-Walk`, `Interval`, `Tempo`) + opsi **Mode Co-Pilot** (timer + audio coach + metronom tanpa menunggu GPS) serta tag **Kondisi Pra-Lari** (`Normal` / `Panas` / `Lelah`).
   - **Mode `Walk` (`Steps` Strip)**: Menampilkan metrik **`STEPS`** nyata dari `DeviceMotionEvent` (tombol `Enable Steps` di iOS; `--` secara jujur bila tidak tersedia).
   - **Mode `Run-Walk` & 0→5K**: 6 tahap progresi bertahap (`1m/1m` → `10m/1m`), konfigurasi kustom, tombol cepat `Cool Down`, dan dual-tab splits (`Intervals` vs `1 KM Laps`).
   - **Mode `Interval` & `Tempo`**: Setup sheet untuk interval waktu & jarak (`400m`/`800m`/`1K` dengan countdown meter live & cue 50 m terakhir) serta Tempo (`±15 dtk/km`).
4. **Smart "Next Run" Card, Pengaturan Mobile-Friendly & Filter Riwayat**:
   - **Smart "Next Run" Card & TrainingPlanSheet**: Kartu saran latihan adaptif 1-ketuk di layar pra-lari (`IDLE`/`READY`) + *bottom sheet* pilihan program mingguan lokal (`0→5K` / `5K` / `10K` / Fleksibel).
   - **FeedbackSettingsSheet**: Dikelompokkan ke dalam kartu permukaan berjarak lega (*grouped surface cards*), kontrol segmen full-width (`min-height: 36px`, tanpa indent kiri sempit) agar nyaman di layar HP 320px–430px, termasuk **Gaya Panduan `Santai (Effort-Only)`**, **Mode TWS**, dan **Volume Suara Coach**.
   - **SavedHistorySheet**: Filter riwayat per mode (termasuk `Co-Pilot`), sepatu, kondisi (`Berat`/`Nyeri`), dan pencarian catatan sesi.
5. **Ringkasan Pasca-Lari, Analitik & Story Studio**:
   - **ActivitySummaryModal**: Menyembunyikan kotak peta kosong dan menonjolkan **Moving Time** saat sesi Co-Pilot (`0 KM`), menyediakan pencatatan **Effort (`Easy`/`Moderate`/`Hard`)** & **Body Feel (`Segar`/`Pegal`/`Nyeri`)**, pemilihan sepatu (**Shoe Tracker**), **Coach Verdict** yang jujur, **1-Tap Copy Summary**, dan ekspor **GPX (opsi Privasi 200 m)**.
   - **Story Studio (`ShareStoryModal`)**: 8 template kartu ringkasan bilingual (`ID`/`EN`), mendukung foto kustom dengan deteksi kontras terang/gelap otomatis dan layout khusus sesi Co-Pilot.
