# Running Tracker Prototype (MVP V1 — Vanilla HTML/CSS/JS)

Prototype awal **Mobile-First Web Running Tracker** yang dibangun menggunakan HTML, CSS, dan Vanilla JavaScript (ES Modules) tanpa framework frontend, mengacu pada [docs/PRD.md](../docs/PRD.md), [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md), dan [docs/UI-UX.md](../docs/UI-UX.md).

Prototype ini menggunakan **Geolocation API perangkat nyata** (tanpa simulasi atau GPS palsu) dan **IndexedDB** untuk penyimpanan lokal serta pemulihan sesi.

---

## 1. Struktur File

```text
prototype/
├── index.html           # Single-screen English UI (Run/Walk/Run-Walk, Touch Lock, Countdown, Daylight/Focus)
├── styles.css           # Sport Dark & Daylight Light themes, phase colors, responsive mobile layout
├── app.js               # DOM controller, phase-colored RouteCanvasRenderer, GPX download, SW registration
├── gps-engine.js        # Real GpsWatcher, mode-calibrated filtering, Haversine, smoothed pace, auto lap
├── step-counter.js      # Real DeviceMotionEvent accelerometer step detector with honest '--' fallback
├── interval-guide.js    # Moving-time Run-Walk + Cool Down guide engine & separated interval splits
├── workout-manager.js   # State machine (IDLE/READY/RECORDING/PAUSED/FINISHED), Wake Lock, timers
├── audio-manager.js     # Web Audio cues, simple English SpeechSynthesis + queue, Vibration API
├── storage-manager.js   # Native IndexedDB (runners_db), auto-save, recovery, GPX 1.1 builder
├── manifest.webmanifest # PWA standalone manifest (Add to Home Screen)
├── sw.js                # App-shell Service Worker (v3) for offline cold-start (no bulk OSM tile cache)
├── icon.svg             # Vector app icon
└── README.md            # Setup, HTTPS smartphone testing, checklist & known issues
```

### Mode Aktivitas yang Tersedia
- **`Run`**: Fokus lari standar (`Distance`, `Current Pace`, `Avg Pace`, `Moving/Elapsed Time`, `1 KM Auto Lap`, `Route Map`).
- **`Walk`**: Tetap menampilkan pace, jarak, dan rute dengan kalibrasi GPS untuk jalan kaki, ditambah penghitungan **`Steps`** berbasis sensor akselerometer nyata (`DeviceMotionEvent`). Di iOS 13+, tekan **`Enable Steps`** (atau izinkan saat start) untuk mengaktifkan akses Motion Sensor; pada perangkat/browser tanpa akselerometer atau bila ditolak, aplikasi menampilkan `--` secara jujur tanpa angka karangan.
- **`Run-Walk`**: Ramah pemula dengan preset cepat (`1m/1m`, `2m/1m`, `3m/1m`, `5m/1m`) maupun **Custom** (durasi Run, Walk, & **Cool Down** dalam menit:detik, Rounds `Open` atau target putaran, dan pilihan `Start With`). Memandu tiap pergantian fase lewat suara bahasa Inggris yang simpel (`en-US`), audio beep, dan haptic; menyertakan tombol **`Cool Down`** 1-ketuk saat merekam; mewarnai segmen rute per fase; serta memisahkan daftar **Interval Splits** dari **1 KM Laps**.

---

## 2. Cara Menjalankan Secara Lokal (Desktop / Emulator)

Karena prototype menggunakan ES Modules (`type="module"`), file harus dijalankan melalui HTTP/HTTPS server (bukan dibuka langsung dengan `file://`).

```bash
cd /Users/nandasuryamac/Desktop/Runners/prototype
python3 -m http.server 8080
```

Buka di browser:
- `http://localhost:8080`

> **Catatan**: `http://localhost` dianggap *Secure Context* oleh browser sehingga Geolocation API dapat diuji di mesin lokal. Namun, **mengakses `http://<IP-LAN>:8080` dari smartphone akan memblokir Geolocation dan Screen Wake Lock** karena tidak memakai HTTPS.

---

## 3. Cara Menjalankan Melalui HTTPS untuk Pengujian Smartphone

Browser Android Chrome dan iOS Safari **mewajibkan HTTPS** untuk `navigator.geolocation.watchPosition()` dan `navigator.wakeLock.request()` pada alamat selain `localhost`. Pilih salah satu dari dua metode berikut:

### Opsi A — HTTPS Lokal di Jaringan Wi-Fi Sama (Menggunakan `mkcert` + Node/Python)

1. Pasang `mkcert` di komputer (macOS via Homebrew):
   ```bash
   brew install mkcert
   mkcert -install
   ```
2. Cari IP LAN komputer (mis. `192.168.1.25`), lalu buat sertifikat untuk IP tersebut:
   ```bash
   cd /Users/nandasuryamac/Desktop/Runners/prototype
   mkcert 192.168.1.25 localhost 127.0.0.1
   ```
   Ini akan menghasilkan file sertifikat (mis. `192.168.1.25+2.pem` dan `192.168.1.25+2-key.pem`). *(Jangan commit file `.pem` ke repositori).*
3. Jalankan server HTTPS sederhana dengan Python di folder `prototype/` (gunakan script satu baris atau `http-server -S -C ... -K ...`):
   ```bash
   npx http-server . -p 8443 -S -C 192.168.1.25+2.pem -K 192.168.1.25+2-key.pem
   ```
4. Pada smartphone (Android/iPhone) yang terhubung ke Wi-Fi yang sama:
   - Untuk sertifikat lokal `mkcert`, ekspor root CA (`mkcert -CAROOT`) dan instal/percayai di perangkat uji, **atau** gunakan **Opsi B** di bawah jika ingin instan tanpa instal sertifikat di iPhone.
5. Buka `https://192.168.1.25:8443` di Chrome Android atau Safari iPhone.

### Opsi B — HTTPS Instan via Tunnel (Paling Praktis untuk iPhone & Android)

1. Jalankan server HTTP lokal di port `8080`:
   ```bash
   cd /Users/nandasuryamac/Desktop/Runners/prototype
   python3 -m http.server 8080
   ```
2. Di terminal lain, ekspos port `8080` menggunakan **Cloudflare Tunnel** (`cloudflared`) atau **ngrok** untuk mendapatkan URL `https://...` valid otomatis:
   ```bash
   cloudflared tunnel --url http://localhost:8080
   ```
   *(atau `ngrok http 8080`)*
3. Buka URL `https://...` yang diberikan langsung di **Safari (iPhone)** atau **Chrome (Android)** dan uji di luar ruangan.

---

## 4. Mode Debug (Development Only)

Panel debug tersembunyi secara default bagi pengguna biasa dan **hanya muncul** ketika:
- Aplikasi dibuka di `localhost`, `127.0.0.1`, atau `[::1]`, **atau**
- URL menyertakan parameter `?debug=1` (mis. `https://example.trycloudflare.com/?debug=1`).

Tekan tombol **`Debug`** di bar atas untuk memantau:
- State perekaman (`IDLE` / `READY` / `RECORDING` / `PAUSED` / `FINISHED`)
- Jumlah titik GPS (*Raw* vs *Accepted*) dan titik yang disaring (*Filtered* beserta alasannya: `acc`, `dup`, `out`, `drift`)
- Akurasi GPS (`±meter` dan level)
- Waktu pembaruan GPS terakhir
- Total jarak bergerak (meter)
- Status penyimpanan IndexedDB (`idle` / `saving` / `saved` / `error` / `unavailable`)

---

## 5. Daftar Keterbatasan Browser

1. **Background Execution (iOS Safari & Android Chrome)**:
   - Browser mobile akan menghentikan/membatasi JavaScript dan `watchPosition` ketika layar dikunci atau aplikasi dipindah ke latar belakang. **Prototype ini tidak mengklaim perekaman GPS latar belakang yang andal** — halaman harus tetap aktif di layar depan (*foreground-active*).
2. **Screen Wake Lock**:
   - Didukung Chrome Android (84+) dan iOS Safari (16.4+), namun dapat ditolak sistem saat mode hemat baterai aktif dan otomatis dilepas jika user berpindah tab/aplikasi. Prototype melakukan *re-acquire* otomatis saat tab kembali terlihat (`visibilitychange`).
3. **Vibration API**:
   - **Tidak didukung di iOS Safari/WebKit**. UI secara jujur menandai opsi Getar sebagai `N/A` / *"Tidak didukung oleh browser/perangkat ini"* dan tetap menampilkan fallback visual.
4. **SpeechSynthesis API**:
   - Daftar suara bisa dimuat asinkron; pada kondisi offline, suara berbasis *cloud* tidak berjalan. Prototype memprioritaskan suara lokal (`localService === true`) dan tetap memutar nada Web Audio + banner visual. Pada iPhone, pastikan sakelar fisik *Silent Mode* tidak aktif jika ingin mendengar suara.
5. **Map Tiles Saat Offline**:
   - Prototype menggunakan *canvas renderer* ringan dengan ubin OpenStreetMap *best-effort* saat online. Ketika internet terputus, ubin peta baru tidak dapat diunduh, namun kanvas tetap menggambar garis rute `#00DC82` dan seluruh metrik berjalan normal.
6. **Penyimpanan Lokal IndexedDB**:
   - Data tersimpan di browser perangkat (`runners_db`). Menghapus data situs atau memakai mode penyamaran (*Incognito/Private*) dapat membatasi atau menghapus riwayat.
7. **Sensor Langkah (`DeviceMotionEvent`) di Mode `Walk`**:
   - Browser web tidak memiliki akses ke *hardware pedometer background* (Apple HealthKit / Google Fit). Langkah hanya dihitung saat halaman aktif di depan selama `RECORDING`; di iOS Safari memerlukan izin eksplisit via gestur tombol (`Enable Steps`), sedangkan di desktop tanpa akselerometer tampil `--` (`Sensor N/A`) secara jujur.

---

## 6. Testing Checklist (Uji Lapangan Smartphone)

- [ ] **Izin & Kesiapan GPS**: Tolak izin GPS → pastikan muncul pesan error jelas dan `START` terkunci; aktifkan kembali izin → status berubah ke `READY` dengan indikator akurasi (`±Xm`).
- [ ] **Start, Countdown & Audio Unlock**: Buka Settings → tekan **`Test Audio & Voice`**, coba toggle **`3-Second Countdown`**, **`Daylight Mode`**, dan **`Focus Metrics`**; ketuk `START` → verifikasi suara Inggris *"Workout started."*, progress bar 1 KM di kartu Distance, dan badge `Screen Awake` tampil jika Wake Lock didukung.
- [ ] **Touch Lock & Tap-to-Announce**: Saat `RECORDING`, tekan ikon gembok di kanan atas untuk mengunci tombol/peta dari sentuhan keringat/saku, tahan **`HOLD TO UNLOCK (1s)`** untuk membuka; tekan ikon speaker di kartu Distance untuk mendengar status jarak & pace saat berlari.
- [ ] **Stationary Drift**: Berdiri diam di luar ruangan selama 1–2 menit saat `RECORDING` → jarak tidak melonjak palsu dan `CURRENT PACE` kembali ke `--:--` setelah jeda diam.
- [ ] **Berlari & Current Pace Smoothing**: Berlari pada kecepatan stabil → angka `DISTANCE` naik halus, garis rute hijau tergambar di kanvas, `CURRENT PACE` tidak melompat ekstrem per detik.
- [ ] **Auto Lap 1 KM**: Lewati jarak kumulatif `1.00 km` → chip `Lap 1` bertambah, banner `KM 1 Selesai` muncul, nada/suara/getar (jika didukung) terpicu, dan `AVG PACE` tetap konsisten dengan `Moving Time / Moving Distance`.
- [ ] **Pause & Resume**: Tekan `PAUSE` → banner kuning `PAUSED` tampil, `MOVING TIME` berhenti, `ELAPSED TIME` terus berjalan; berjalan/berpindah 50 m saat `PAUSED` lalu tekan `RESUME` → jarak tidak bertambah dan tidak ada garis lurus memotong lokasi jeda.
- [ ] **Accidental Finish Prevention**: Ketuk singkat `TAHAN SELESAI` saat `RECORDING` → sesi tidak berhenti dan petunjuk *"Tahan 1,5 detik"* muncul; tahan penuh 1,5 detik → masuk ke ringkasan `FINISHED`.
- [ ] **Offline Cold-Start (PWA) & Recording**: Setelah membuka halaman sekali (atau *Add to Home Screen*), matikan data seluler & Wi-Fi lalu buka ulang aplikasi → app shell tetap terbuka via `sw.js`, perekaman berjalan lokal, dan aktivitas tersimpan (`SAVE ACTIVITY`).
- [ ] **Saved History, Detail & Export GPX**: Buka ikon History → tekan **`Details`** untuk memeriksa peta rute (marker Start & Finish), tabel split termasuk *partial split* terakhir, dan tekan **`GPX`** untuk mengunduh file `.gpx`.

- [ ] **Periodic Auto-Save & Refresh Recovery**: Saat `RECORDING` (> 5 detik), muat ulang (*refresh*) halaman → `Unsaved Workout Found` muncul dengan opsi *Resume Workout (Paused)*, *Save Up To Last Point*, dan *Discard Workout*.
- [ ] **Mode `Walk` + Steps**: Pilih mode `Walk` → cek apakah pace tetap tampil dan `STEPS` bertambah saat berjalan (di iPhone, uji tombol `Enable Steps`); jeda sesi → langkah berhenti bertambah; di desktop tanpa sensor gerak → pastikan tampil `--` (`Sensor N/A`).
- [ ] **Mode `Run-Walk` + Panduan Suara + Cool Down + Dual Splits**: Pilih mode `Run-Walk` (coba `1m/1m` dan `Custom` Cool Down `2m`) → cek suara panduan bahasa Inggris simpel + countdown `3-2-1` saat fase berganti; tekan tombol **`Cool Down`** atau biarkan target round masuk `COOL DOWN`; cek peta rute berwarna per fase (`Run`/`Walk`/`Cool`) serta tab **`Intervals`** vs **`1 KM Laps`** di Laps Drawer dan Activity Summary.
- [ ] **Talk Test Check-In & Post-Run Effort Tag**: Di Settings, aktifkan toggle **`Talk Test Check-In`** dan tekan **`Test Audio & Voice`** untuk memverifikasi suara bahasa Inggris singkat yang jelas; saat `FINISHED`, pilih **`Easy` / `Moderate` / `Hard`** dan cek tag tersimpan di History.

---

## 7. Known Issues

1. **Map Pan Bebas Terbatas pada Prototype**: Kanvas peta pada prototype ini mendukung kontrol zoom (`+` / `−`), *scale bar* metrik (berguna saat *Offline Grid*), *auto-follow* posisi pelari (`◎`), dan `fitBounds` otomatis pada layar ringkasan/detail (`FINISHED`), namun belum menyertakan gestur *pinch-to-zoom* atau *pan* bebas (pada arsitektur produksi Fase berikutnya akan memakai MapLibre GL JS penuh).
2. **Tile Server Publik OpenStreetMap**: Kanvas mengambil ubin dari `tile.openstreetmap.org` secara langsung saat online; untuk trafik tinggi atau produksi wajib memakai penyedia ubin dengan batas pemakaian yang sesuai (*OSM Tile Usage Policy*).
3. **Variasi Suara `en-US` di Perangkat Tertentu**: Pengumuman suara menggunakan Bahasa Inggris (`en-US`) dengan prioritas suara natural/lokal agar artikulasi lebih jelas. Pada perangkat tanpa paket suara lokal `en-US`, browser akan memakai suara sistem default atau fallback nada Web Audio + banner visual.
4. **PWA Offline Cold-Start Tetap Membutuhkan Layar Aktif Saat Berlari**: `sw.js` hanya melakukan *caching* app shell agar aplikasi bisa dibuka ulang saat offline dan dipasang ke Home Screen, tetapi **tidak** membuat GPS dapat merekam di latar belakang ketika layar HP dikunci atau aplikasi dipindah ke background.
