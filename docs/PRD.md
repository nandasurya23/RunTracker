# Product Requirements Document (PRD)
## Mobile-First Web Running Tracker — MVP V1.1

> **Catatan Status Dokumen**: Dokumen ini merupakan **baseline historis MVP V1.1** yang mengunci prinsip inti produk (data honesty, offline-first, anti-bloat). Untuk arsitektur produksi terbaru (**PACELINE V3** termasuk GPS Engine 3.0, 5 mode latihan, Route Builder, Story Studio, dan Dashboard), rujuk [docs/ARCHITECTURE.md](./ARCHITECTURE.md).

| Atribut | Detail |
| :--- | :--- |
| **Versi Dokumen** | 1.1 (MVP V1.1 — Multi-Mode Beginner-Friendly Upgrade) |
| **Status** | Approved untuk Implementasi & Pembaruan Prototype |
| **Tanggal** | 9 Desember 2026 |
| **Platform Target** | Mobile Web Browser (Android & iOS) |
| **Fokus Fase** | Definisi Produk & Persyaratan (termasuk 3 Mode: Run, Walk, Run-Walk + Cooldown) |

---

## 1. Product Overview

**Mobile-First Web Running Tracker** adalah aplikasi web berbasis browser smartphone yang dirancang khusus bagi pelari dan pengguna pemula untuk merekam aktivitas **Run**, **Walk**, maupun **Run-Walk** secara mandiri tanpa harus memiliki perangkat sportwatch (seperti Garmin, COROS, atau Apple Watch).

Aplikasi ini menempatkan **kualitas perekaman GPS** dan **pengalaman penggunaan saat berlari** sebagai prioritas utama. Seluruh pengalaman inti difokuskan pada satu layar utama yang ringkas, mudah dibaca saat bergerak, tahan terhadap gangguan koneksi internet selama halaman aktif, serta dilengkapi notifikasi audio, pengumuman suara (*voice announcement*), dan umpan balik haptik (*haptic feedback*).

Aplikasi ini secara tegas diposisikan sebagai **alat perekam aktivitas lari personal**, bukan jejaring sosial olahraga dan bukan pengganti Strava.

---

## 2. Problem Statement

Pelari pemula, kasual, hingga menengah yang belum memiliki sportwatch sering menghadapi kendala berikut saat merekam lari menggunakan smartphone:

1. **Antarmuka terlalu kompleks dan penuh distraksi**: Banyak aplikasi lari menonjolkan feed sosial, tantangan komunitas, iklan, atau langganan berbayar yang membuat alur memulai dan memantau lari menjadi lambat dan rumit.
2. **Keterbacaan rendah saat berlari**: Informasi penting seperti jarak, *pace*, dan durasi sering kali terlalu kecil, tidak kontras, atau tersebar di banyak layar sehingga sulit dibaca sambil bergerak di luar ruangan.
3. **Kualitas perekaman dan angka *pace* tidak stabil**: Tanpa penyaringan *GPS drift/noise* dan *smoothing* pada *current pace*, angka *pace* melompat ekstrem setiap detik dan jarak tempuh menyimpang saat pelari berhenti atau melewati area sinyal lemah.
4. **Risiko kehilangan data saat berlari**: Koneksi seluler yang terputus di tengah rute, layar mati otomatis, atau *refresh* halaman browser yang tidak disengaja sering menyebabkan sesi lari hilang seluruhnya.
5. **Klaim data yang tidak jujur**: Sebagian aplikasi menampilkan metrik estimasi yang tidak benar-benar diukur dari sensor perangkat, sehingga menurunkan kepercayaan pelari terhadap akurasi data.

---

## 3. Product Vision

> Menjadi aplikasi web *running tracker* *mobile-first* yang sederhana, tepercaya, dan mudah digunakan bagi pelari untuk merekam aktivitas lari secara mandiri menggunakan smartphone dengan mengutamakan akurasi GPS, keterbacaan saat berlari, dan ketahanan data lokal.

### Prinsip Produk Inti (Core Product Principles)

1. **Satu Layar Utama**: Seluruh aktivitas perekaman (persiapan GPS, mulai, pantau metrik & peta, jeda/lanjut, hingga selesai) berpusat pada satu layar utama tanpa struktur navigasi yang rumit.
2. **Mudah Dibaca Saat Berlari (*Glanceable*)**: Hierarki visual yang jelas, ukuran angka besar, dan kontras tinggi agar metrik inti dapat dibaca sekilas saat berlari di luar ruangan.
3. **Akurasi GPS sebagai Prioritas**: Mengutamakan validasi kesiapan GPS, tampilan akurasi sinyal secara transparan, pengurangan *GPS drift/noise*, dan perhitungan metrik yang konsisten.
4. **Tahan Offline Selama Halaman Aktif**: Perekaman aktivitas, kalkulasi metrik, notifikasi lokal, dan penyimpanan hasil tetap berjalan normal saat koneksi internet terputus.
5. **Kejujuran Data (*Data Honesty*)**: Sistem tidak pernah mengklaim, mengarang, atau memalsukan metrik yang tidak benar-benar diukur oleh perangkat/GPS.
6. **Mobile-First**: Seluruh tata letak, ukuran tombol, dan interaksi dirancang utama untuk penggunaan satu tangan pada smartphone (Android dan iPhone), bukan adaptasi dari tampilan desktop.

---

## 4. Target User

### Segmen Pengguna Utama

| Segmen | Karakteristik | Kebutuhan Utama |
| :--- | :--- | :--- |
| **Beginner Runner** | Baru mulai membangun kebiasaan lari rutin atau metode lari–jalan (*Run-Walk*); belum memiliki sportwatch. | Cara termudah menekan *Start*, memilih mode *Run*, *Walk* (+ *Steps*), atau *Run-Walk* dengan panduan suara bahasa Inggris sederhana dan *Cool Down* terukur tanpa kebingungan menu. |
| **Casual Runner** | Berlari untuk kebugaran/rekreasi 1–3 kali per minggu. | Perekaman yang andal di smartphone serta notifikasi suara/audio tiap 1 KM agar tidak perlu terus melihat layar. |
| **Intermediate Runner** | Mulai memantau konsistensi *pace* dan evaluasi *split* per kilometer, namun belum membeli sportwatch. | *Current pace* yang stabil (*smoothed*), *average pace* akurat berbasis *moving time*, *auto lap* 1 KM berbasis jarak kumulatif, serta fitur *pause/resume* yang bersih. |

### Profil Perangkat & Konteks Penggunaan

- **Perangkat**: Smartphone Android (mis. Chrome) dan iPhone (Safari / iOS WebKit).
- **Konteks fisik**: Digunakan di luar ruangan, kondisi cahaya matahari langsung, tangan berkeringat, saat tubuh bergerak, dan pada area dengan sinyal seluler yang mungkin tidak stabil atau terputus.

---

## 5. User Stories

### A. Persiapan & Kesiapan GPS (Pre-Run)
- **US-01**: Sebagai pelari, saya ingin aplikasi memeriksa ketersediaan GPS, meminta izin lokasi sebelum lari dimulai, dan menampilkan indikator akurasi GPS, sehingga saya yakin lokasi saya terdeteksi dengan baik sebelum mulai berlari.
- **US-02**: Sebagai pelari, saya ingin dapat mengaktifkan atau menonaktifkan *Audio Notification*, *Voice Announcement*, dan *Vibration* (jika perangkat mendukung), sehingga saya bisa menyesuaikan umpan balik sesuai kenyamanan berlari saya.

### B. Perekaman Aktivitas (Active Run)
- **US-03**: Sebagai pelari, saya ingin memulai perekaman dari satu layar utama dengan cepat serta menerima konfirmasi audio/suara/getaran, sehingga saya tahu rekaman benar-benar sudah berjalan.
- **US-04**: Sebagai pelari, saya ingin melihat peta rute, jarak (KM), *current pace* yang stabil, *average pace*, *moving time*, dan *elapsed time* secara jelas di satu layar, sehingga saya bisa memantau performa tanpa berpindah halaman.
- **US-05**: Sebagai pelari, saya ingin sistem mencatat *auto lap* secara otomatis setiap 1 KM dan memberi tahu saya lewat audio, pengumuman suara, dan getaran (jika didukung), sehingga saya mengetahui *split pace* tanpa harus sering menatap layar.
- **US-06**: Sebagai pelari, saya ingin menjeda (*Pause*) saat berhenti sementara dan melanjutkan (*Resume*) saat berlari kembali tanpa pergerakan selama jeda menambah jarak atau merusak *average pace*.
- **US-07**: Sebagai pelari, saya ingin layar smartphone tetap menyala selama perekaman (jika browser mendukung *Screen Wake Lock*), sehingga perekaman GPS tidak terhenti akibat layar terkunci otomatis.

### C. Ketahanan Offline & Keamanan Data
- **US-08**: Sebagai pelari, saya ingin aktivitas tetap terekam dan dapat disimpan meskipun koneksi internet terputus di tengah rute, sehingga saya tidak kehilangan data saat berlari di area tanpa sinyal seluler.
- **US-09**: Sebagai pelari, saya ingin sesi yang sedang berjalan tersimpan otomatis secara berkala di penyimpanan lokal, sehingga jika halaman tidak sengaja ter-*refresh* atau mengalami gangguan yang dapat dipulihkan, rekaman lari saya tidak hilang.

### D. Penyelesaian & Penyimpanan (Post-Run)
- **US-10**: Sebagai pelari, saya ingin menyelesaikan aktivitas dengan aman (tidak mudah terhenti karena salah sentuh) dan menyimpannya secara lokal, sehingga saya dapat meninjau ringkasan hasil lari (jarak, *pace*, durasi, rute, dan daftar *split* 1 KM).

### E. Multi-Mode untuk Pemula (Run, Walk & Run-Walk)
- **US-11**: Sebagai pengguna pemula yang berjalan sehat (*Walk*), saya ingin tetap memantau *pace* sambil melihat jumlah langkah nyata (*Steps*) dari sensor gerak perangkat tanpa angka karangan.
- **US-12**: Sebagai pelari pemula dengan metode *Run-Walk* (mis. 1 menit lari, 1 menit jalan), saya ingin aplikasi memandu pergantian fase lewat suara bahasa Inggris yang simpel, nada audio, dan getaran—serta menyediakan sesi *Cool Down* di akhir agar napas dan detak jantung kembali tenang secara alami.
- **US-13**: Sebagai pengguna mode *Run-Walk*, saya ingin melihat daftar *split* fase (`RUN`, `WALK`, `COOL DOWN`) secara terpisah dan jelas dari *Auto Lap* 1 KM, serta melihat segmen warna fase pada peta.

---

## 6. Functional Requirements

### 6.1 Manajemen Izin & Kesiapan GPS

| ID | Persyaratan | Detail Perilaku |
| :--- | :--- | :--- |
| **FR-01** | **Pemeriksaan Ketersediaan GPS** | Sebelum aktivitas dapat dimulai, sistem wajib memeriksa apakah browser/perangkat mendukung Geolocation API. Jika tidak didukung, tampilkan pesan yang jelas bahwa perangkat/browser tidak mendukung pelacakan GPS dan nonaktifkan tombol *Start*. |
| **FR-02** | **Permintaan Izin GPS Sebelum Mulai** | Sistem wajib meminta izin akses lokasi sebelum perekaman dimulai. Jika izin ditolak (`denied`) atau gagal diperoleh, tampilkan pesan instruktif cara mengaktifkan izin lokasi dan cegah aktivitas dimulai tanpa sinyal lokasi. |
| **FR-03** | **GPS Accuracy Indicator** | Sistem wajib menampilkan status akurasi lokasi secara *real-time* berdasarkan nilai akurasi horizontal GPS (dalam meter) baik sebelum maupun selama berlari. Status direpresentasikan secara jujur dan mudah dipahami (contoh kategori visual: **Baik**, **Sedang**, **Lemah**, **Mencari Sinyal / Tidak Tersedia** beserta nilai `±Xm` bila tersedia). *(Catatan: ambang batas angka meter per kategori akan dikalibrasi pada tahap desain teknis).* |

### 6.2 GPS Tracking, Filtering & Route Map

| ID | Persyaratan | Detail Perilaku |
| :--- | :--- | :--- |
| **FR-04** | **Perekaman Koordinat & Timestamp** | Selama status `RECORDING`, sistem wajib merekam titik koordinat GPS (`latitude`, `longitude`, `accuracy`, `timestamp`) secara berurutan. Setiap sesi jeda-lanjut membentuk segmen trek terpisah (*track segment*) agar tidak menarik garis lurus palsu atas perpindahan saat jeda. |
| **FR-05** | **Pengurangan GPS Drift & Noise** | Sistem wajib menerapkan penyaringan titik GPS untuk mengurangi *drift* dan *noise*, meliputi: (a) mengabaikan titik dengan akurasi horizontal terlalu buruk, (b) menolak lonjakan titik yang menghasilkan kecepatan tidak realistis untuk manusia berlari (*teleportation/spike filter*), dan (c) meredam *drift* mikro ketika pengguna dalam keadaan diam. Sistem tidak boleh memalsukan titik atau mengklaim metrik di luar data GPS yang diukur. |
| **FR-06** | **Perhitungan Jarak & Route Map** | Jarak dihitung dari koordinat GPS valid menggunakan perhitungan jarak geodesik (mis. formula Haversine) secara kumulatif. Peta rute (*Route Map*) tampil pada layar utama, menggambar jalur rute secara *real-time*, memperbarui posisi pelari, memisahkan segmen saat jeda, serta tetap menampilkan garis rute dan seluruh metrik secara utuh meski *tile* peta gagal dimuat saat offline. |

### 6.3 Metrik Inti: Distance, Duration, Current Pace & Average Pace

| ID | Persyaratan | Detail Perilaku |
| :--- | :--- | :--- |
| **FR-07** | **Distance (KM)** | Menampilkan jarak bergerak kumulatif (*moving distance*) dalam satuan kilometer (`KM`) dengan 2 angka desimal (mis. `4.25 km`). Jarak **tidak boleh bertambah** ketika aktivitas berada pada status `PAUSED`. |
| **FR-08** | **Pemisahan Moving Time & Elapsed Time** | Sistem wajib menghitung dan menampilkan **Moving Time** dan **Elapsed Time** secara terpisah:<br>• **Moving Time**: Akumulasi durasi hanya saat status `RECORDING` (berhenti ketika `PAUSED`).<br>• **Elapsed Time**: Total durasi sejak `Workout Started` hingga `Workout Finished`, tetap berjalan selama status `PAUSED`.<br>Keduanya harus dihitung berbasis selisih *timestamp* sistem (bukan semata inkremen *interval tick*) agar tidak meleset saat browser mengalami *throttling*. Format tampilan `MM:SS` (dan `HH:MM:SS` jika ≥ 1 jam). |
| **FR-09** | **Current Pace (min/km) dengan Smoothing** | Menampilkan *pace* saat ini dalam format `MM:SS /km`. Perhitungan wajib menggunakan mekanisme ***smoothing*** (mis. *rolling window* atau *exponential moving average* atas sampel jarak/waktu valid terbaru) agar angka tidak berubah secara ekstrem tiap detik. Ketika pengguna diam, baru mulai dengan jarak terlalu kecil, atau sedang `PAUSED`, tampilkan status jujur (`--:--`). |
| **FR-10** | **Average Pace (min/km)** | Menampilkan *pace* rata-rata dalam format `MM:SS /km` yang dihitung **secara konsisten** menggunakan rumus:<br>`Average Pace = Moving Time / Moving Distance`.<br>Elapsed time tidak boleh digunakan untuk menghitung *average pace*, melainkan tetap ditampilkan secara terpisah. Tampilkan `--:--` jika *moving distance* masih nol atau di bawah ambang awal perhitungan. |

### 6.4 Auto Lap per 1 KM

| ID | Persyaratan | Detail Perilaku |
| :--- | :--- | :--- |
| **FR-11** | **Auto Lap Berbasis Jarak Kumulatif** | Setiap kali jarak bergerak kumulatif melewati kelipatan integer `1.00 km` (`1.00 km`, `2.00 km`, `3.00 km`, dst.), sistem wajib mencatat entri *Auto Lap* secara otomatis. Perhitungan *split* harus didasarkan pada **jarak kumulatif** (termasuk penanganan titik potong batas kilometer secara akurat agar galat pembulatan tidak terakumulasi antar lap). Data tiap lap mencakup: nomor lap, jarak lap (`1.00 km`), durasi *split* (*moving time* lap), *split pace* (`min/km`), jarak kumulatif, *moving time* kumulatif, dan *timestamp*. Setiap penyelesaian lap memicu event `Kilometer Completed`. |

### 6.5 Kontrol Aktivitas (Start, Pause, Resume, Finish & Save)

| ID | Persyaratan | Detail Perilaku |
| :--- | :--- | :--- |
| **FR-12** | **State Machine Aktivitas** | Sistem mengelola status sesi secara deterministik: `IDLE` → `RECORDING` ↔ `PAUSED` → `FINISHED` → `SAVED` (atau dibuang melalui konfirmasi eksplisit). |
| **FR-13** | **Pause & Resume** | Pengguna dapat menjeda sesi aktif kapan saja. Saat `PAUSED`: (a) koordinat GPS tidak dihitung sebagai penambahan jarak, (b) *moving time* berhenti, (c) *elapsed time* tetap berjalan, (d) event `Workout Paused` dipicu. Saat `Resume`: sesi kembali ke `RECORDING`, *track segment* baru dimulai agar perpindahan selama jeda tidak menambah jarak, dan event `Workout Resumed` dipicu. |
| **FR-14** | **Finish & Save Activity** | Aksi mengakhiri sesi (`Finish`) wajib dilengkapi pengaman anti salah sentuh (mis. konfirmasi dua langkah atau tombol tahan/*hold*) agar sesi tidak berhenti tanpa sengaja saat berlari. Setelah dikonfirmasi selesai, event `Workout Finished` dipicu dan pengguna melihat ringkasan aktivitas lengkap (jarak, *average pace*, *moving time*, *elapsed time*, daftar *auto lap* 1 KM, dan peta rute) untuk disimpan ke penyimpanan lokal (**Save Activity**). Aktivitas yang disimpan tetap dapat diakses kembali secara lokal tanpa navigasi yang rumit. |

### 6.6 Sistem Notifikasi: Audio, Voice Announcement & Haptic Feedback

| ID | Persyaratan | Detail Perilaku |
| :--- | :--- | :--- |
| **FR-15** | **Cakupan Event Notifikasi** | Sistem wajib menangani tepat 5 event berikut: (1) `Workout Started`, (2) `Kilometer Completed`, (3) `Workout Paused`, (4) `Workout Resumed`, dan (5) `Workout Finished`. |
| **FR-16** | **Pengaturan Toggle Pengguna** | Pengguna dapat mengaktifkan atau menonaktifkan secara terpisah: (a) **Audio Notification**, (b) **Voice Announcement**, dan (c) **Vibration / Haptic Feedback** (jika perangkat mendukung). Preferensi disimpan secara lokal dan bertahan antar sesi. |
| **FR-17** | **Perilaku Audio, Voice & Haptic** | • **Audio**: Isyarat bunyi lokal yang berbeda antar event (bekerja offline, diinisialisasi saat gestur pengguna untuk mematuhi aturan *autoplay* browser mobile).<br>• **Voice Announcement**: Pengumuman suara ringkas untuk tiap event (khusus `Kilometer Completed`, membacakan nomor kilometer dan *split pace* secara jelas), dengan mekanisme antrean agar pengumuman tidak saling bertumpuk.<br>• **Haptic Feedback**: Pola getaran berbeda per event menggunakan API getaran perangkat bila tersedia. |
| **FR-18** | **Fallback Saat API Tidak Didukung** | Apabila browser/perangkat tidak mendukung Web Audio, Speech Synthesis, atau Vibration API (mis. iOS Safari tidak mendukung Vibration API), sistem wajib melakukan *graceful degradation*: tidak menghasilkan *error*, tidak menghentikan perekaman, menandai opsi yang tidak tersedia secara jujur di UI, serta memberikan umpan balik visual di layar (mis. banner/status singkat). Jika *Voice Announcement* gagal/tidak tersedia sementara *Audio* aktif, isyarat audio tetap berjalan. |

#### Ringkasan Matriks Event Notifikasi

| Event | Audio Cue | Voice Announcement (Contoh Ringkas) | Haptic Pattern (Jika Didukung) | Fallback Visual |
| :--- | :--- | :--- | :--- | :--- |
| **Workout Started** | Nada mulai (*upbeat beep*) | "Aktivitas dimulai" | 1 getaran pendek | Status berubah ke *Recording* + toast singkat |
| **Kilometer Completed** | Nada lap (*double chime*) | "Kilometer [N] selesai, pace [M] menit [S] detik per kilometer" | 2 getaran pendek | Banner/highlight *Auto Lap* KM ke-N |
| **Workout Paused** | Nada jeda (*descending tone*) | "Aktivitas dijeda" | 1 getaran sedang | Indikator visual *Paused* jelas |
| **Workout Resumed** | Nada lanjut (*ascending tone*) | "Aktivitas dilanjutkan" | 1 getaran pendek | Indikator kembali ke *Recording* |
| **Workout Finished** | Nada selesai (*completion chime*) | "Aktivitas selesai, jarak [X] kilometer" | Pola getaran selesai (panjang/ganda) | Transisi ke layar ringkasan aktivitas |

### 6.7 Screen Wake Lock

| ID | Persyaratan | Detail Perilaku |
| :--- | :--- | :--- |
| **FR-19** | **Manajemen Screen Wake Lock & Fallback** | Saat status menjadi `RECORDING`, sistem meminta *Screen Wake Lock* jika browser mendukung agar layar tetap menyala dan GPS tidak terhenti. Jika halaman kembali aktif setelah sempat tidak fokus (`visibilitychange`) sementara sesi masih `RECORDING`, sistem mengakuisisi ulang *Wake Lock*. *Wake Lock* dilepaskan saat aktivitas selesai/dibuang. Jika browser tidak mendukung API ini, tampilkan pemberitahuan singkat yang jujur agar pengguna menjaga layar tetap menyala selama berlari. |

### 6.8 Offline Recording & Periodic Auto-Save Lokal

| ID | Persyaratan | Detail Perilaku |
| :--- | :--- | :--- |
| **FR-20** | **Offline Recording** | Selama halaman tetap aktif di browser, seluruh fitur perekaman GPS, perhitungan jarak/pace/durasi/*auto lap*, notifikasi audio/suara/haptik lokal, dan penyimpanan aktivitas wajib berjalan tanpa memerlukan koneksi internet. Tidak boleh ada panggilan jaringan yang memblokir perekaman atau penyimpanan. |
| **FR-21** | **Periodic Auto-Save Lokal** | Selama aktivitas berlangsung (`RECORDING` maupun `PAUSED`), sistem wajib menyimpan *snapshot* sesi aktif (metadata, status, *timestamp*, koordinat, dan *splits*) ke penyimpanan lokal persisten secara berkala (interval singkat) serta segera pada setiap perubahan status penting (`Start`, `Auto Lap`, `Pause`, `Resume`). |
| **FR-22** | **Pemulihan Sesi (Crash / Refresh Recovery)** | Ketika halaman dibuka kembali setelah *refresh* tak disengaja atau gangguan halaman yang dapat dipulihkan, sistem wajib mendeteksi *snapshot* sesi aktif yang belum tersimpan dan menawarkan pilihan yang jelas kepada pengguna: **Lanjutkan Sesi**, **Simpan Hingga Titik Terakhir**, atau **Buang Sesi**, sehingga data hingga *auto-save* terakhir tidak hilang. |

### 6.9 Multi-Mode Aktivitas (Run, Walk, Run-Walk & Cool Down)

| ID | Persyaratan | Detail Perilaku |
| :--- | :--- | :--- |
| **FR-23** | **Pemilihan 3 Mode Aktivitas** | Pada layar utama pra-aktivitas (`IDLE` / `READY`), pengguna dapat memilih satu dari 3 mode: **Run**, **Walk**, atau **Run-Walk**. Mode otomatis terkunci saat sesi `RECORDING` berjalan agar perhitungan dan *split* konsisten. Preferensi mode terakhir disimpan secara lokal. |
| **FR-24** | **Mode Walk & Steps Sensor Nyata** | Mode `Walk` tetap menampilkan `Distance`, `Current Pace`, `Average Pace`, `Moving/Elapsed Time`, `Route Map`, dan `1 KM Auto Lap` dengan ambang batas GPS yang dikalibrasi untuk kecepatan berjalan, ditambah metrik **Steps** dari sensor akselerometer perangkat (`DeviceMotionEvent`). *Steps* hanya dihitung saat status `RECORDING` (berhenti saat `PAUSED`). Jika izin motion ditolak, belum diizinkan (iOS), atau perangkat tidak memiliki sensor gerak, tampilkan `--` / status `Sensor N/A` secara jujur tanpa mengarang langkah dari jarak GPS. |
| **FR-25** | **Mode Run-Walk & Sesi Cool Down** | Mode `Run-Walk` menyediakan preset cepat (`1m Run / 1m Walk` sebagai default pemula, `2m/1m`, `3m/1m`, `5m/1m`) dan konfigurasi **Custom** (durasi Run, Walk, dan Cool Down dalam **menit & detik**), pilihan fase awal (`Start With: Run / Walk`), serta `Rounds` (`Open` atau target jumlah putaran). Sesi **Cool Down** bertujuan memberi waktu jalan santai terukur agar pernapasan dan detak jantung kembali tenang secara alami (tanpa mengklaim pengukuran BPM). `Cool Down` terpicu otomatis setelah target putaran selesai, atau manual melalui tombol **`Cool Down`** 1-ketuk saat `RECORDING`. |
| **FR-26** | **Panduan Suara Bahasa Inggris Simpel & Antrean** | Selama `Run-Walk`, sistem memandu transisi fase menggunakan audio beep, haptic (jika didukung), dan suara bahasa Inggris (`en-US`) yang pendek, pelan, dan mudah dipahami (contoh: *"Round 2. Run, 1 minute."*, *"Time to walk, 1 minute. Relax."*, *"Cool down, 2 minutes. Walk slow and relax."*), lengkap dengan hitungan mundur `3-2-1` sebelum fase berganti, pengingat tengah waktu *cool down* (jika ≥ 2 menit), dan pengingat selesai *cool down*. Timer fase berbasis `movingTimeMs` (aman saat `PAUSED`) dan memakai antrean suara agar tidak bertumpuk dengan `Kilometer Completed`. |
| **FR-27** | **Pemisahan Interval Splits, Phase Breakdown & Warna Peta** | Mode `Run-Walk` mencatat daftar **Interval Splits** (`#1 RUN`, `#2 WALK`, ..., `COOL DOWN` lengkap dengan durasi, jarak, dan *pace*) secara terpisah dari **Auto Lap 1 KM**. Ringkasan menampilkan breakdown total **Run**, **Walk**, dan **Cool Down**, serta mewarnai segmen rute peta berdasarkan fase (`Run` hijau, `Walk` biru langit, `Cool Down` ungu lembut). |
| **FR-28** | **Talk Test Check-In & Post-Run Effort Tag (Tanpa Sensor HR)** | Untuk membantu pelari tanpa sportwatch memantau intensitas napas/jantung secara jujur tanpa mengarang angka BPM: (a) opsi **Talk Test Check-In** memutar pengingat audio/suara bahasa Inggris singkat berkala saat sesi aktif (*"Breath check. Can you talk easy? Slow down if it feels hard."*, tiap 10 menit pada `Run`/`Walk`, atau tiap 3 ronde pada `Run-Walk`), (b) pada layar selesai (`FINISHED`), pelari dapat menandai rasa usaha pasca-sesi (**`Easy` / `Moderate` / `Hard`**) secara opsional dan menyimpannya ke riwayat lokal. |

---

## 7. Non-Functional Requirements

### 7.1 Usability & Mobile-First Ergonomics
- **Desain Mobile-First**: Dioptimalkan untuk lebar layar smartphone (360px–430px) dalam orientasi potret, dapat dioperasikan dengan satu ibu jari.
- **Ukuran Target Sentuh**: Seluruh tombol aksi utama (*Start*, *Pause*, *Resume*, *Finish*, *Save*) memiliki area sentuh minimal 44×44 px dengan jarak antar tombol yang cukup untuk mencegah salah tekan saat berkeringat.
- **Keterbacaan Luar Ruangan**: Kontras warna tinggi dan ukuran tipografi dominan untuk metrik utama (*Distance*, *Current Pace*, *Average Pace*, *Moving Time*) agar terbaca di bawah cahaya matahari.
- **Navigasi Minimal**: Pengguna tidak perlu berpindah halaman rumit selama persiapan hingga penyelesaian lari.

### 7.2 Performance & Efisiensi Sumber Daya
- **Responsivitas UI**: Pembaruan *timer* dan metrik berjalan mulus tanpa *freeze* bahkan saat sesi berlangsung lama (mis. 60–180 menit dengan ribuan titik GPS).
- **Efisiensi Baterai**: Pembaruan peta dan penyimpanan *auto-save* dilakukan secara efisien untuk meminimalkan beban CPU/GPU saat GPS dan layar aktif bersamaan.

### 7.3 Reliability & Integritas Data
- **Konsistensi Matematis**:
  - `Elapsed Time >= Moving Time` pada setiap kondisi.
  - `Average Pace` selalu selaras dengan `Moving Time / Moving Distance`.
  - Akumulasi jarak *auto lap* selaras dengan jarak kumulatif.
- **Toleransi Gangguan**: Putusnya koneksi internet tidak boleh menimbulkan *unhandled error* maupun kehilangan data. Kehilangan data akibat *refresh* tak terduga maksimal terbatas pada selisih sejak siklus *auto-save* terakhir.

### 7.4 Compatibility & Graceful Degradation
- Kompatibel dengan browser mobile modern pada **Android (Chrome)** dan **iOS (Safari / WebKit)**.
- Fitur berbasis Web API opsional (*Wake Lock*, *Vibration*, *Speech Synthesis*) wajib menggunakan *feature detection* dan *fallback* aman tanpa memengaruhi fungsi inti perekaman.

### 7.5 Privasi & Penyimpanan Lokal
- Pada MVP V1, seluruh data lokasi, koordinat rute, dan riwayat aktivitas disimpan secara lokal di perangkat pengguna.
- Aplikasi tidak mengumpulkan atau mengirim data pelacakan pengguna ke layanan sosial atau pihak ketiga di luar kebutuhan pemuatan *tile* peta (jika online).

---

## 8. User Flow

### Diagram Alur Pengguna Utama

```mermaid
flowchart TD
    A["Buka Aplikasi di Browser Mobile"] --> B{"Ada Snapshot Auto-Save Belum Selesai?"}
    B -- "Ya" --> C["Tampilkan Dialog Pemulihan Sesi"]
    C -- "Lanjutkan Sesi" --> H["Status: RECORDING / PAUSED (Layar Utama)"]
    C -- "Simpan Hingga Titik Terakhir" --> M["Ringkasan Aktivitas & Save Lokal"]
    C -- "Buang Sesi" --> D["Layar Utama (Status: IDLE)"]
    B -- "Tidak" --> D

    D --> E["Cek Dukungan & Minta Izin GPS"]
    E --> F{"Izin GPS Diberikan & Tersedia?"}
    F -- "Tidak" --> G["Tampilkan Pesan Error / Panduan Izin GPS"]
    G --> E
    F -- "Ya" --> I["Tampilkan GPS Accuracy Indicator + Peta + Toggle Audio/Voice/Vibration"]
    I --> J["Pengguna Tap Start"]

    J --> K["Aktifkan Wake Lock (jika didukung) + Trigger Event: Workout Started"]
    K --> H

    H --> L["Rekam GPS + Filter Drift/Noise + Update Map, Distance, Smoothed Current Pace, Avg Pace, Moving & Elapsed Time + Periodic Auto-Save"]
    L --> N{"Jarak Kumulatif Melewati Kelipatan 1 KM?"}
    N -- "Ya" --> O["Catat Auto Lap 1 KM + Trigger Event: Kilometer Completed + Auto-Save"]
    O --> L
    N -- "Tidak" --> P{"Aksi Pengguna?"}

    P -- "Pause" --> Q["Status: PAUSED + Trigger Event: Workout Paused + Hentikan Moving Time & Hitung Jarak (Elapsed Time Lanjut)"]
    Q --> R{"Aksi Saat Paused?"}
    R -- "Resume" --> S["Mulai Segmen Rute Baru + Trigger Event: Workout Resumed"]
    S --> H
    R -- "Finish (Konfirmasi)" --> T["Status: FINISHED + Lepaskan Wake Lock + Trigger Event: Workout Finished"]

    P -- "Finish (Konfirmasi)" --> T
    T --> M
    M --> U["Pengguna Tap Save Activity"]
    U --> V["Simpan ke Penyimpanan Lokal + Hapus Snapshot Aktif"]
    V --> D
```

### Ringkasan Skenario Gangguan (Edge Flows)

1. **Koneksi Internet Terputus Saat Berlari**: Perekaman GPS, kalkulasi jarak/pace/lap, notifikasi audio/suara/getar lokal, dan *auto-save* tetap berjalan normal. Jika *tile* peta tidak tersedia untuk area baru, garis rute dan panel metrik tetap tampil tanpa error.
2. **Halaman Ter-*refresh* atau Crash yang Dapat Dipulihkan**: Saat halaman dibuka kembali, aplikasi membaca *snapshot* lokal terakhir dan meminta keputusan pengguna untuk melanjutkan sesi, menyimpan hasil hingga titik terakhir, atau membuangnya.

---

## 9. MVP Scope (V1 — Locked Scope)

Seluruh 15 fitur di bawah ini bersifat **wajib (`P0 — Must Have`)** dan membentuk ruang lingkup terkunci MVP V1:

| No | Fitur Wajib MVP V1 | Ringkasan Cakupan | Referensi FR |
| :-: | :--- | :--- | :--- |
| 1 | **GPS Tracking & Route Map** | Pelacakan koordinat GPS dengan *timestamp*, filter *drift/noise*, dan visualisasi rute pada peta di layar utama. | FR-04, FR-05, FR-06 |
| 2 | **Distance (KM)** | Jarak bergerak kumulatif dalam kilometer; berhenti bertambah saat *pause*. | FR-07 |
| 3 | **Current Pace (min/km)** | *Pace* saat ini dengan *smoothing* agar tidak berfluktuasi ekstrem tiap detik. | FR-09 |
| 4 | **Average Pace (min/km)** | *Pace* rata-rata konsisten berbasis `Moving Time / Moving Distance`. | FR-10 |
| 5 | **Duration** | Tampilan terpisah antara *Moving Time* dan *Elapsed Time*. | FR-08 |
| 6 | **Auto Lap setiap 1 KM** | Pencatatan *split* otomatis tiap 1 KM berbasis jarak kumulatif. | FR-11 |
| 7 | **Pause / Resume** | Jeda dan lanjut aktivitas tanpa menghitung pergerakan selama jeda. | FR-12, FR-13 |
| 8 | **Save Activity** | Penyelesaian aman, ringkasan aktivitas, dan penyimpanan hasil secara lokal. | FR-14 |
| 9 | **GPS Accuracy Indicator** | Indikator kualitas akurasi GPS sebelum dan selama aktivitas. | FR-01, FR-02, FR-03 |
| 10 | **Audio Notification** | Isyarat bunyi lokal untuk 5 event utama dengan tombol *toggle* dan *fallback*. | FR-15, FR-16, FR-17, FR-18 |
| 11 | **Voice Announcement** | Pengumuman suara untuk 5 event utama (termasuk info tiap 1 KM) dengan *toggle* dan *fallback*. | FR-15, FR-16, FR-17, FR-18 |
| 12 | **Haptic Feedback** | Getaran untuk 5 event utama jika perangkat mendukung, dengan *toggle* dan *fallback*. | FR-15, FR-16, FR-17, FR-18 |
| 13 | **Screen Wake Lock** | Menjaga layar tetap menyala saat merekam jika browser mendukung, disertai *fallback* pesan jujur. | FR-19 |
| 14 | **Offline Recording** | Perekaman dan penyimpanan lokal tetap berjalan saat koneksi internet putus selama halaman aktif. | FR-20 |
| 15 | **Periodic Auto-Save Lokal** | Penyimpanan berkala sesi aktif di penyimpanan lokal dan pemulihan sesi setelah *refresh*/gangguan. | FR-21, FR-22 |
| 16 | **Activity Modes (`Run`, `Walk`, `Run-Walk`)** | Dukungan 3 mode ramah pemula: `Run`, `Walk` (+ *Steps* sensor nyata), dan `Run-Walk` berpandu audio bahasa Inggris sederhana serta sesi `Cool Down` dengan *split* terpisah. | FR-23 – FR-27 |

---

## 10. Out of Scope

Fitur-fitur berikut **dilarang keras** untuk dimasukkan ke dalam pengembangan MVP V1/V1.1:

1. Social feed.
2. Followers.
3. Following.
4. Leaderboard.
5. Community.
6. AI Running Coach.
7. Training Plan (program latihan multi-hari/minggu). *(Catatan: mode `Run-Walk` hanya panduan interval langsung per sesi dan timer `Cool Down` santai).*
8. Heart Rate Monitoring (tidak menampilkan atau mengestimasi angka BPM).
9. Cadence (tidak mengklaim metrik *SPM / steps-per-minute* lari).
10. Garmin Integration.
11. COROS Integration.
12. Subscription.
13. Premium features.
14. E-commerce.
15. Challenges sosial.

> **Catatan Batas MVP**: Selain daftar eksplisit di atas, fitur infrastruktur di luar kebutuhan perekaman lokal—seperti registrasi akun/login, sinkronisasi *cloud* ke server backend, dan integrasi pihak ketiga—tidak termasuk dalam MVP V1 kecuali disetujui secara eksplisit pada fase berikutnya.

---

## 11. Acceptance Criteria

MVP V1 dinyatakan memenuhi persyaratan apabila seluruh kriteria penerimaan berikut terverifikasi:

- **AC-01 (Izin & Akurasi GPS)**:
  - *Given* pengguna membuka aplikasi pada smartphone, *when* sebelum memulai aktivitas, *then* sistem memeriksa ketersediaan GPS, meminta izin lokasi, dan menampilkan status *GPS Accuracy Indicator* secara jujur; pengguna tidak dapat memulai perekaman jika GPS ditolak atau tidak tersedia.
- **AC-02 (Start & Perekaman Rute GPS)**:
  - *Given* GPS aktif dan izin diberikan, *when* pengguna menekan *Start* dan berlari di luar ruangan, *then* koordinat beserta *timestamp* terekam berurutan, garis rute tergambar di peta secara *real-time*, dan *GPS drift/noise* saat diam tidak menghasilkan lonjakan jarak yang tidak wajar.
- **AC-03 (Jarak, Durasi & Pace Konsisten)**:
  - *Given* sesi dalam status `RECORDING`, *when* pengguna berlari, *then* `Distance (KM)` bertambah sesuai jarak koordinat valid, `Current Pace` tampil stabil (*smoothed*) tanpa lompatan ekstrem per detik, `Moving Time` dan `Elapsed Time` tampil terpisah, dan `Average Pace` selalu konsisten dengan `Moving Time / Moving Distance`.
- **AC-04 (Auto Lap 1 KM)**:
  - *Given* jarak bergerak kumulatif melewati 1.00 km, 2.00 km, dst., *when* batas kilometer tercapai, *then* sistem otomatis membuat entri *Auto Lap* berbasis jarak kumulatif dengan *split pace* dan durasi yang akurat serta memicu event `Kilometer Completed`.
- **AC-05 (Pause & Resume)**:
  - *Given* sesi sedang `RECORDING`, *when* pengguna menekan *Pause*, berpindah lokasi selama jeda, lalu menekan *Resume*, *then* pergerakan selama jeda tidak menambah jarak dan tidak merusak garis rute/average pace; selama jeda *Moving Time* berhenti sementara *Elapsed Time* tetap berjalan.
- **AC-06 (Audio, Voice Announcement, Haptic & Fallback)**:
  - *Given* preferensi notifikasi diatur oleh pengguna, *when* salah satu dari 5 event (`Workout Started`, `Kilometer Completed`, `Workout Paused`, `Workout Resumed`, `Workout Finished`) terjadi, *then* hanya kanal yang aktif dan didukung perangkat yang berjalan; ketika suatu API tidak didukung (mis. Vibration di iOS Safari), sistem tidak *error* dan tetap memberikan umpan balik visual.
- **AC-07 (Screen Wake Lock & Fallback)**:
  - *Given* sesi dimulai pada browser yang mendukung *Screen Wake Lock*, *when* status `RECORDING`, *then* layar tetap terjaga dan *Wake Lock* dilepas saat selesai; pada browser yang tidak mendukung, tampil pesan panduan jujur tanpa mengganggu perekaman.
- **AC-08 (Offline Recording)**:
  - *Given* halaman aplikasi sudah terbuka dan sesi berjalan, *when* koneksi internet dimatikan (*Airplane Mode* data seluler/Wi-Fi off, GPS tetap aktif), *then* perekaman GPS, perhitungan jarak/pace/lap, notifikasi lokal, dan aksi *Save Activity* tetap berjalan tanpa gagal.
- **AC-09 (Periodic Auto-Save & Pemulihan)**:
  - *Given* sesi sedang berjalan dan telah melewati siklus *auto-save*, *when* halaman di-*refresh* atau dibuka kembali setelah gangguan yang dapat dipulihkan, *then* sistem mendeteksi sesi belum selesai dan memulihkan data koordinat, jarak, durasi, serta *lap* hingga *snapshot* terakhir tanpa kehilangan riwayat sebelumnya.
- **AC-10 (Save Activity & Kepatuhan Scope)**:
  - *Given* pengguna mengonfirmasi *Finish* lalu menekan *Save*, *then* aktivitas tersimpan secara lokal lengkap dengan ringkasan metrik, *splits*, dan rute; aplikasi tidak mengandung satu pun fitur dari daftar *Out of Scope*.
- **AC-11 (Mode Walk & Kejujuran Steps)**:
  - *Given* pengguna memilih mode `Walk`, *when* sesi `RECORDING` di perangkat yang mengizinkan sensor gerak (`DeviceMotionEvent`), *then* angka `STEPS` bertambah hanya saat berjalan dan membeku saat `PAUSED`; bila sensor tidak tersedia atau izin ditolak, UI jujur menampilkan `--` (`Sensor N/A`) tanpa angka karangan.
- **AC-12 (Mode Run-Walk, Panduan Suara Simpel, Cool Down & Split Jelas)**:
  - *Given* pengguna memilih `Run-Walk` (mis. `1m Run / 1m Walk` + `2m Cool Down`), *when* sesi berjalan, *then* hitung mundur interval berjalan berbasis *Moving Time*, sistem membacakan panduan suara bahasa Inggris sederhana saat pergantian fase dan saat masuk/selesai *Cool Down*, peta membedakan warna segmen fase, dan daftar *Interval Splits* terpisah jelas dari *1 KM Laps*.

---

## 12. Risks and Limitations

| No | Risiko / Keterbatasan | Dampak | Penyebab Teknis / Platform | Mitigasi Produk & Desain |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **Pembatasan Background GPS di Browser Mobile** | Perekaman GPS berhenti atau melambat drastis jika layar terkunci atau browser dipindah ke latar belakang (*background*), terutama pada iOS Safari dan penghemat baterai Android. | Kebijakan OS & browser mobile yang membatasi eksekusi JavaScript dan Geolocation di latar belakang. | Aktifkan *Screen Wake Lock* (jika didukung), tampilkan panduan jujur agar layar tetap aktif, gunakan kalkulasi waktu berbasis *timestamp*, dan sediakan pemulihan *auto-save*. |
| 2 | **Perbedaan Dukungan Web API (Android vs iOS)** | *Vibration API* tidak didukung di iOS Safari; perilaku *Wake Lock* dan *Speech Synthesis* bervariasi antar versi OS/browser. | Perbedaan implementasi standar W3C antara WebKit (iOS) dan Chromium (Android). | Terapkan *feature detection* ketat, *fallback* visual & audio yang konsisten, serta sembunyikan/tandai secara jujur fitur yang tidak tersedia di perangkat pengguna. |
| 3 | **Ketidakakuratan Sinyal GPS Lingkungan** | Jarak menyimpang atau rute zig-zag saat berlari di antara gedung tinggi (*urban canyon*), bawah pohon lebat, terowongan, atau saat *cold start* GPS. | Keterbatasan fisik sinyal satelit & variasi chipset GPS smartphone. | Tampilkan *GPS Accuracy Indicator* secara transparan sebelum dan selama lari, serta terapkan filter akurasi, anti-lonjakan, dan peredam *drift* saat diam. |
| 4 | **Map Tiles Tidak Tersedia Saat Offline** | Latar belakang gambar peta tidak muncul saat pelari masuk area tanpa internet dan *tile* belum ter-*cache*. | Pemuatan *tile* peta membutuhkan akses jaringan kecuali sudah ada di *cache* browser. | Pisahkan sepenuhnya mesin perekaman dari lapisan peta; tetap tampilkan garis rute (*polyline*) pada kanvas bersih dan seluruh metrik angka tanpa error. |
| 5 | **Konsumsi Baterai Tinggi** | Baterai smartphone lebih cepat berkurang dibanding sportwatch khusus. | GPS akurasi tinggi + layar menyala terus-menerus selama sesi lari. | Desain UI minimalis berkinerja ringan, minim animasi berat, efisiensi frekuensi *render* peta, dan pelepasan *Wake Lock* segera setelah selesai. |
| 6 | **Batas & Penghapusan Penyimpanan Lokal Browser** | Riwayat aktivitas lokal dapat terhapus jika pengguna membersihkan data browser atau sistem operasi melakukan *storage eviction* (mis. kebijakan penyimpanan Safari). | Penyimpanan lokal browser (IndexedDB/LocalStorage) bersifat terikat perangkat dan tunduk pada kuota browser. | Gunakan penyimpanan terstruktur berkapasitas memadai (mis. IndexedDB), ajukan *persistent storage* bila didukung, dan komunikasikan secara jelas bahwa penyimpanan MVP bersifat lokal di perangkat. |
| 7 | **Kebijakan Autoplay & Benturan Audio Musik** | Audio/suara notifikasi gagal berbunyi jika tidak diinisialisasi dari interaksi pengguna, atau perilaku *ducking* berbeda saat pengguna memutar musik latar. | Aturan *autoplay* browser mobile dan manajemen fokus audio tingkat OS. | Inisialisasi konteks audio pada ketukan tombol *Start* dan sediakan *toggle* independen antara Audio dan Voice serta *fallback* visual. |
| 8 | **Salah Sentuh Saat Berlari** | Sesi terhenti atau terbuang tanpa sengaja akibat layar basah keringat atau tersentuh di saku/tangan. | Layar sentuh kapasitif sensitif saat bergerak/berkeringat. | Pisahkan tombol *Pause* dan *Finish* secara jelas serta wajibkan konfirmasi/tahan (*hold*) untuk aksi *Finish* dan *Discard*. |
| 9 | **Keterbatasan Sensor Langkah Web (`DeviceMotionEvent`)** | Jumlah langkah tidak terhitung saat layar mati, di desktop, atau jika pengguna iOS menolak izin *Motion & Fitness*. | Browser web tidak memiliki akses ke *hardware pedometer background* (HealthKit/Google Fit). | Batasi penghitungan *Steps* saat halaman aktif di mode `Walk`, sediakan tombol izin eksplisit di iOS, dan tampilkan `--` secara jujur saat sensor tidak aktif. |

---

## 13. Success Metrics

### 13.1 Kriteria Keberhasilan MVP (MVP Launch Gate — Wajib Terpenuhi)

MVP V1 dinilai berhasil apabila seluruh poin berikut tercapai pada pengujian nyata di perangkat Android dan iOS:

1. Pengguna dapat memulai aktivitas setelah pemeriksaan dan izin GPS berhasil.
2. GPS berhasil merekam rute secara berkelanjutan dengan visualisasi pada peta.
3. Jarak (KM), *smoothed current pace*, *average pace* (berbasis *moving time*), *moving time*, dan *elapsed time* dapat dihitung dan ditampilkan dengan konsisten.
4. *Auto lap* per 1 KM bekerja secara otomatis berdasarkan jarak kumulatif.
5. *Pause* dan *Resume* bekerja tanpa menghitung pergerakan saat jeda.
6. *Audio notification* (serta *voice announcement* & *haptic feedback* sesuai dukungan perangkat) berjalan untuk seluruh 5 event.
7. Aktivitas tetap berjalan dan tersimpan ketika koneksi internet terputus selama halaman aktif.
8. Pengguna dapat menyelesaikan dan menyimpan hasil aktivitas ke penyimpanan lokal.
9. Tidak terjadi kehilangan data akibat *refresh* atau gangguan halaman yang dapat dipulihkan (terlindungi *periodic auto-save*).

### 13.2 Metrik Kualitas & Produk (Usulan Baseline Evaluasi Uji Coba)

> **Catatan (`INFERENCE`)**: Target kuantitatif di bawah ini merupakan usulan awal untuk pengujian internal/beta dan dapat disesuaikan bersama Product Owner sebelum rilis.

| Kategori | Metrik | Definisi | Usulan Target Awal |
| :--- | :--- | :--- | :--- |
| **Keandalan Perekaman** | *Recording Completion Rate* | Persentase sesi yang dimulai hingga berhasil disimpan tanpa *crash* aplikasi. | ≥ 98% |
| **Keamanan Data** | *Auto-Save Recovery Success Rate* | Persentase simulasi *refresh* halaman / putus jaringan yang berhasil memulihkan sesi hingga *snapshot* terakhir. | 100% pada skenario uji |
| **Akurasi Data** | *Distance Deviation vs Reference* | Selisih jarak terhadap rute terukur / sportwatch referensi di area langit terbuka. | ≤ 3% – 5% |
| **Kinerja Notifikasi** | *Event Notification Reliability* | Persentase 5 event notifikasi yang terpicu tepat waktu pada perangkat yang mendukung API terkait. | ≥ 95% |
| **Pengalaman Pengguna** | *Time-to-Start* | Waktu dari halaman terbuka hingga pengguna dapat menekan *Start* (saat izin GPS sudah diberikan). | ≤ 10 detik (bergantung *GPS lock*) |

---

## Lampiran: Poin Konfirmasi Sebelum Fase Desain Teknis (Fase 2)

Bagian berikut merangkum detail teknis/produk yang sengaja belum dikunci di PRD ini (`UNKNOWN` / perlu keputusan Product Owner) agar tidak menimbulkan asumsi saat masuk ke fase arsitektur dan implementasi:

1. **Tampilan Riwayat Aktivitas Lokal**: Setelah *Save Activity*, apakah MVP V1 cukup menampilkan ringkasan sesi yang baru selesai + daftar ringkas riwayat tersimpan lokal (mis. melalui *bottom sheet*/modal ringan pada satu layar utama), atau ada kebutuhan detail tampilan riwayat tertentu?
2. **Bahasa Default *Voice Announcement***: Apakah pengumuman suara pada MVP V1 menggunakan Bahasa Indonesia, Bahasa Inggris, atau mengikuti bahasa sistem perangkat?
3. **Kalibrasi Parameter GPS & Smoothing**: Nilai ambang batas teknis (ambang meter akurasi GPS "Baik/Sedang/Lemah", durasi *window smoothing* untuk *current pace*, kecepatan maksimum filter lonjakan, dan interval detik *periodic auto-save*) akan ditentukan dan divalidasi pada dokumen spesifikasi teknis Fase 2.
4. **Dukungan Offline Cold-Start (PWA / Service Worker)**: Persyaratan wajib MVP adalah *offline recording* **selama halaman tetap aktif**. Perlu konfirmasi apakah *caching* aset aplikasi via Service Worker (agar aplikasi tetap bisa dibuka ulang meski tanpa internet) akan disertakan sejak V1 atau menjadi peningkatan berikutnya.
5. **Penyedia Peta (*Map Tiles*)**: Pilihan penyedia peta ringan untuk mobile web (mis. OpenStreetMap dengan pustaka peta yang sesuai) dan kebutuhan *rate limit* / lisensi akan diputuskan pada Fase 2.
