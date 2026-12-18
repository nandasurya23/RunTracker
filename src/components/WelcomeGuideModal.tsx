'use client';

import { useState } from 'react';
import { BrandLogo } from '@/components/BrandLogo';
import { useI18n, type AppLang } from '@/lib/i18n';

type GuideLang = AppLang;
type GuideTab = 'start' | 'setup' | 'features' | 'tips';

interface WelcomeGuideModalProps {
  open: boolean;
  isFirstRun?: boolean;
  experienceLevel?: 'beginner' | 'standard' | 'pro';
  onSelectExperienceLevel?: (level: 'beginner' | 'standard' | 'pro') => void;
  onClose: () => void;
}

interface GuideCardItem {
  icon: string;
  title: string;
  desc: string;
  reason?: string;
}

interface GuideFeatureGroup {
  title: string;
  items: ReadonlyArray<GuideCardItem>;
}

interface GuideCopy {
  tagline: string;
  closeLabel: string;
  tabStart: string;
  tabSetup: string;
  tabFeatures: string;
  tabTips: string;
  reasonLabel: string;
  intro: string;
  steps: ReadonlyArray<GuideCardItem>;
  setupIntro: string;
  setupGroups: ReadonlyArray<GuideFeatureGroup>;
  featureGroups: ReadonlyArray<GuideFeatureGroup>;
  tipsIntro: string;
  tips: ReadonlyArray<GuideCardItem>;
  cta: string;
}

const COPY: Record<GuideLang, GuideCopy> = {
  id: {
    tagline: 'Pendamping lari & panduan suara cukup pakai HP',
    closeLabel: 'Tutup panduan',
    tabStart: 'Mulai',
    tabSetup: 'Android & iOS',
    tabFeatures: 'Fitur',
    tabTips: 'Penting',
    reasonLabel: 'Kenapa?',
    intro:
      'Data latihan tersimpan pribadi di HP kamu — tanpa akun, tanpa iklan. Ikuti 4 langkah singkat ini sebelum berlari:',
    steps: [
      {
        icon: 'ri-safari-line',
        title: 'Buka di Safari (iPhone) atau Chrome (Android) + Tambah ke Layar Utama',
        desc: 'Jangan buka dari Instagram, Threads, atau WhatsApp. Buka di Safari/Chrome lalu pasang ke Layar Utama (Add to Home Screen) agar tampilan penuh, GPS stabil, dan data lokal awet.',
      },
      {
        icon: 'ri-volume-up-line',
        title: 'Matikan Mode Silent & Naikkan Volume Media',
        desc: 'Di iPhone, pastikan saklar fisik Silent tidak aktif (kecuali memakai AirPods/TWS). Di Android, naikkan Volume Media agar suara coach, chime, dan metronom terdengar jelas.',
      },
      {
        icon: 'ri-map-pin-2-line',
        title: 'GPS di Luar (Lokasi Akurat ON) — atau Mode Co-Pilot',
        desc: 'Aktifkan Lokasi Akurat (Precise Location) dan tunggu sinyal GPS hijau/kuning di ruang terbuka sebelum tekan Start. Untuk treadmill atau jika rute direkam jam/aplikasi lain, pakai Mode Co-Pilot.',
      },
      {
        icon: 'ri-lock-2-line',
        title: 'Jangan Tekan Tombol Power — Pakai Kunci Layar Gelap',
        desc: 'Biarkan layar PACELINE tetap terbuka selama lari. Setelah 15 detik, layar otomatis redup hitam dan mengunci sentuhan agar hemat baterai & aman di saku (tahan 1 detik untuk buka; tahan 1,5 detik untuk selesai).',
      },
    ],
    setupIntro:
      'Supaya jarak tidak berhenti di tengah jalan dan suara panduan selalu terdengar jelas di Android maupun iPhone, ikuti aturan singkat ini:',
    setupGroups: [
      {
        title: '4 Aturan Wajib Saat Lari (Semua HP)',
        items: [
          {
            icon: 'ri-forbid-2-line',
            title: '1. Jangan Matikan Layar Pakai Tombol Power',
            desc: 'Biarkan tampilan PACELINE tetap terbuka saat berlari. Setelah 15 detik, layar otomatis menjadi hitam gelap dan terkunci sentuhannya — jadi tetap hemat baterai dan aman dimasukkan ke saku.',
            reason:
              'Karena PACELINE dibuka lewat browser (bukan aplikasi dari Play Store/App Store), menekan tombol Power atau pindah ke aplikasi lain membuat HP langsung menidurkan GPS dan mematikan suara panduan. Akibatnya jarak berhenti bertambah dan suara coach hilang.',
          },
          {
            icon: 'ri-volume-up-line',
            title: '2. Jangan Mode Silent & Besarkan Volume Media',
            desc: 'Di iPhone, pastikan tombol kecil Silent di samping HP dalam posisi bunyi (tidak terlihat warna oranye), atau pakai earbuds/TWS. Di Android, besarkan Volume Media sebelum mulai lari.',
            reason:
              'Di iPhone, mode Silent otomatis membisukan suara panduan dari browser meskipun volume HP sudah penuh (kecuali kamu memakai earbuds/Bluetooth). Di Android, suara panduan mengikuti Volume Media (seperti volume YouTube/Spotify), bukan volume dering telepon.',
          },
          {
            icon: 'ri-compass-3-line',
            title: '3. Jangan Buka dari Instagram, WhatsApp, atau Threads',
            desc: 'Selalu buka PACELINE di Safari (iPhone) atau Chrome (Android). Kalau kamu klik link dari IG, WA, atau Threads, ketuk ikon titik tiga lalu pilih "Buka di Safari / Chrome".',
            reason:
              'Tampilan browser mini di dalam Instagram, WhatsApp, atau Threads sering membatasi GPS, membuat riwayat lari tidak tersimpan permanen, dan membuat tombol simpan gambar Story gagal bekerja.',
          },
          {
            icon: 'ri-gps-line',
            title: '4. Aktifkan Lokasi Akurat & Tunggu Sinyal GPS Hijau/Kuning',
            desc: 'Saat diminta izin lokasi, pastikan opsi "Lokasi Akurat / Tepat" menyala. Berdirilah di luar ruangan (ruang terbuka) sampai tanda GPS berwarna hijau atau kuning sebelum menekan Start.',
            reason:
              'Jika Lokasi Akurat mati, HP hanya menebak posisimu secara kasar (bisa meleset ratusan meter), sehingga jarak dan kecepatan lari tidak bisa dihitung dengan benar.',
          },
        ],
      },
      {
        title: 'Panduan Khusus iPhone (iOS)',
        items: [
          {
            icon: 'ri-add-box-line',
            title: 'Cara Pasang ke Layar Utama (Sangat Disarankan)',
            desc: 'Buka PACELINE di Safari → ketuk tombol Share (ikon kotak dengan panah ke atas) di bagian bawah → geser ke bawah lalu pilih "Tambah ke Layar Utama" (Add to Home Screen) → ketuk Tambah. Selanjutnya, buka PACELINE dari ikon itu setiap kali mau lari.',
            reason:
              'Tampilan jadi layar penuh seperti aplikasi biasa tanpa gangguan bar Safari, lebih stabil saat lari, dan riwayat larimu lebih aman dari penghapusan otomatis Safari.',
          },
          {
            icon: 'ri-battery-2-charge-line',
            title: 'Matikan Tombol Silent & Mode Daya Rendah (Baterai Kuning)',
            desc: 'Pastikan tombol Silent di samping iPhone tidak aktif (atau pakai AirPods/TWS) dan matikan Mode Daya Rendah (Low Power Mode) selama berlari.',
            reason:
              'Mode Daya Rendah membuat iPhone mematikan layar dengan cepat dan mengurangi ketepatan GPS saat kamu berlari.',
          },
          {
            icon: 'ri-map-pin-user-line',
            title: 'Cek Izin Lokasi Akurat di iPhone',
            desc: 'Buka Pengaturan iPhone → Privasi & Keamanan → Layanan Lokasi → Situs Web Safari → pilih "Saat Digunakan" dan pastikan tombol "Lokasi Tepat" (Precise Location) aktif.',
            reason:
              'Tanpa Lokasi Tepat, iPhone tidak memberikan titik rute lari yang akurat ke Safari.',
          },
          {
            icon: 'ri-footprint-line',
            title: 'Info Mode Jalan & Getaran di iPhone',
            desc: 'Saat pertama kali memakai Mode Walk, pilih "Izinkan" (Allow) jika iPhone meminta izin penghitung langkah. Di iPhone, getaran dari browser belum didukung, jadi andalkan suara panduan atau earbuds.',
          },
        ],
      },
      {
        title: 'Panduan Khusus Android',
        items: [
          {
            icon: 'ri-smartphone-line',
            title: 'Cara Pasang ke Layar Utama lewat Chrome (Sangat Disarankan)',
            desc: 'Buka PACELINE di Google Chrome → ketuk menu titik tiga (⋮) di pojok kanan atas → pilih "Instal aplikasi" atau "Tambahkan ke Layar utama" → ketuk Instal.',
            reason:
              'PACELINE akan muncul dengan ikon rapi di layar depan HP seperti aplikasi biasa, tampil layar penuh, dan lebih stabil saat dipakai berlari.',
          },
          {
            icon: 'ri-shield-flash-line',
            title: 'Matikan Penghemat Baterai Saat Lari',
            desc: 'Matikan Penghemat Baterai (Battery Saver) sebelum lari. Di HP Xiaomi, Samsung, Oppo, Vivo, atau Realme: buka Pengaturan → Aplikasi → Chrome → Baterai → pilih "Tidak Dibatasi".',
            reason:
              'Penghemat baterai Android sering mematikan GPS Chrome secara otomatis di tengah lari agar hemat daya, yang membuat jarak tiba-tiba berhenti atau garis rute melompat lurus.',
          },
          {
            icon: 'ri-headphone-line',
            title: 'Lokasi Akurat & Mode Earbuds / Musik',
            desc: 'Pastikan izin lokasi Chrome memakai "Lokasi Akurat". Di Pengaturan Audio PACELINE, pilih "Bareng Musik" kalau kamu lari sambil dengar Spotify/YouTube Music, atau pilih "Kontrol TWS" kalau lari tanpa musik agar bisa jeda/cek jarak langsung dari tombol earbuds.',
            reason:
              'Jika "Kontrol TWS" dinyalakan bersamaan dengan Spotify, musik bisa terjeda otomatis karena tombol earbuds dialihkan ke PACELINE.',
          },
        ],
      },
    ],
    featureGroups: [
      {
        title: 'Panduan Suara & Pace',
        items: [
          {
            icon: 'ri-mic-line',
            title: 'Panduan Suara Offline (ID & EN)',
            desc: 'Suara panduan berbahasa Indonesia & Inggris yang bisa diunduh untuk lari tanpa internet, pengumuman rapi bergantian, serta laporan tiap 500 m, 1 KM, atau 2 KM.',
          },
          {
            icon: 'ri-headphone-line',
            title: 'Mode TWS & Volume Suara Lantang',
            desc: 'Pilih "Bareng Musik" agar suara coach jalan mulus di atas Spotify (aktifkan Volume Lantang bila perlu), atau "Kontrol TWS" untuk jeda/lanjut, cek status (Next), & lap manual (Prev) langsung dari earbuds saat lari tanpa musik.',
          },
          {
            icon: 'ri-flag-2-line',
            title: 'Zona Pace 5K & Mode Race Day (5K / 10K / 21.1K / 42.2K)',
            desc: 'Hitung zona Santai, Stabil, dan Tempo dari waktu 5K-mu, pilih preset lomba + Tabel Split KM (Even atau Negative Split), aktifkan Race Day dalam 1 ketuk, dan pantau selisih detik & ETA langsung di layar utama.',
          },
          {
            icon: 'ri-pulse-line',
            title: 'Metronom Langkah, Pacer & Pengingat Minum',
            desc: 'Ketukan irama langkah (140–210 langkah/menit, jeda otomatis saat jalan/istirahat), pemantau selisih Pacer di mode Run, dan pengingat minum berkala.',
          },
        ],
      },
      {
        title: 'Mode Latihan & Pemula',
        items: [
          {
            icon: 'ri-timer-2-line',
            title: 'Saran Lari Berikutnya & Program Mingguan (0→5K s/d 42K & Kustom)',
            desc: 'Kartu saran latihan adaptif di layar utama (1 ketuk langsung terapkan), pilihan program mingguan lokal 3–5x/minggu hingga Full Marathon 42K (16 minggu) & Program Kustom (atur target km, minggu, puncak long run, & sesi kualitas) lengkap dengan Deload & Taper.',
          },
          {
            icon: 'ri-flashlight-line',
            title: 'Interval, Tempo & Jalan Sehat',
            desc: 'Preset interval waktu/jarak (400m/800m/1K) & susun latihan sendiri, mode Tempo (±15 dtk/km), serta mode Walk yang menghitung langkah dari sensor gerak HP.',
          },
        ],
      },
      {
        title: 'Keselamatan, Rute & Riwayat',
        items: [
          {
            icon: 'ri-heart-pulse-line',
            title: 'Cek Napas, Perbandingan 30 Hari & Saran Pemulihan',
            desc: 'Catat rasa usaha (Talk Test) dan kondisi tubuh (Segar / Pegal / Nyeri) setelah lari untuk memantau perbandingan vs rata-rata 30 hari, beban mingguan, rotasi sepatu, dan rekor pribadi.',
          },
          {
            icon: 'ri-map-pin-range-line',
            title: 'Route Builder, Shortlink & Rute Sekitar (10 km)',
            desc: 'Gambar rute atau impor GPX, bagikan lewat shortlink pendek (Privat secara default, atau aktifkan Publik agar muncul di tab Sekitar radius 10 km). Rute yang dibuka dari link otomatis terkunci agar tidak berubah.',
          },
          {
            icon: 'ri-upload-cloud-2-line',
            title: 'Sinkronisasi Strava (Opsional)',
            desc: 'Hubungkan Strava di Pengaturan → Perangkat. Lari GPS yang disimpan otomatis terunggah penuh ke Strava lengkap dengan split & elevasi (jeda 4 detik, bisa dibatalkan), atau sync kapan saja dari Riwayat. Mode Co-Pilot tetap lokal.',
          },
          {
            icon: 'ri-share-forward-line',
            title: 'Ekspor GPX & TCX, Story Badge PR & Cadangan Data',
            desc: 'Ekspor GPX/TCX lengkap dengan split (opsi potong privasi 200m), bagikan kartu Story dengan badge otomatis NEW PR / RACE FINISHER, salin ringkasan 1 ketuk, dan cadangkan data JSON kapan saja.',
          },
        ],
      },
    ],
    tipsIntro:
      'Keterbatasan alami aplikasi web di smartphone dan solusi cepat jika menemui kendala saat berlari:',
    tips: [
      {
        icon: 'ri-volume-mute-line',
        title: 'Suara Coach Tidak Keluar?',
        desc: '1) Di iPhone, cek saklar fisik Silent di sisi HP (matikan Silent atau sambungkan AirPods/TWS). 2) Naikkan Volume Media. 3) Unduh Paket Suara Offline di Pengaturan → Audio agar tidak bergantung suara bawaan browser.',
      },
      {
        icon: 'ri-battery-2-charge-line',
        title: 'Jarak / GPS Berhenti di Tengah Lari?',
        desc: 'Biasanya karena tombol Power tertekan, berpindah ke aplikasi lain, atau Penghemat Baterai / Low Power Mode aktif. Biarkan layar tetap di PACELINE (pakai Kunci Layar Gelap 15 detik) dan matikan hemat baterai.',
      },
      {
        icon: 'ri-heart-pulse-line',
        title: 'Data Jujur (Tanpa Angka Detak Jantung Palsu)',
        desc: 'HP tidak mengukur detak jantung saat berlari. Gunakan cek napas (Talk Test) dan catatan Kondisi Tubuh pasca-lari untuk memantau intensitas dan keselamatan.',
      },
      {
        icon: 'ri-wifi-off-line',
        title: 'Tetap Jalan Tanpa Internet & Cadangkan Data Berkala',
        desc: 'GPS, timer, dan panduan suara yang sudah diunduh tetap berjalan tanpa sinyal seluler. Pasang ke Layar Utama dan simpan cadangan JSON berkala di Pengaturan → Perangkat agar riwayat tetap aman.',
      },
    ],
    cta: 'Oke, Siap Lari!',
  },
  en: {
    tagline: 'Phone-only running audio coach & pacing companion',
    closeLabel: 'Close guide',
    tabStart: 'Start',
    tabSetup: 'Android & iOS',
    tabFeatures: 'Features',
    tabTips: 'Good to Know',
    reasonLabel: 'Why?',
    intro:
      'Your workouts stay private on your phone — no account, no ads. Follow these 4 quick steps before you run:',
    steps: [
      {
        icon: 'ri-safari-line',
        title: 'Open in Safari (iPhone) or Chrome (Android) + Add to Home Screen',
        desc: 'Avoid opening inside Instagram, Threads, or WhatsApp. Open in Safari/Chrome and Add to Home Screen for full-screen stability, reliable GPS, and safer local storage.',
      },
      {
        icon: 'ri-volume-up-line',
        title: 'Turn Off Silent Mode & Raise Media Volume',
        desc: 'On iPhone, switch the physical Ring/Silent switch OFF (unless wearing AirPods/earbuds). On Android, turn up Media Volume so voice cues, chimes, and metronome play clearly.',
      },
      {
        icon: 'ri-map-pin-2-line',
        title: 'GPS Outdoors (Precise Location ON) — or Co-Pilot Mode',
        desc: 'Enable Precise Location and wait for a green or amber GPS signal outdoors before tapping Start. For treadmills or when a watch/another app records GPS, use Co-Pilot Mode.',
      },
      {
        icon: 'ri-lock-2-line',
        title: 'Do Not Press Power Button — Use Dark Touch Lock',
        desc: 'Keep PACELINE open while recording. After 15s, the screen dims pure black and locks touch to save battery and prevent pocket taps (hold 1s to unlock; hold 1.5s to finish).',
      },
    ],
    setupIntro:
      'To keep your GPS tracking smoothly and your voice coach loud and clear on both Android and iPhone, follow these simple rules:',
    setupGroups: [
      {
        title: '4 Must-Know Rules (All Phones)',
        items: [
          {
            icon: 'ri-forbid-2-line',
            title: '1. Do Not Lock Your Phone With the Power Button',
            desc: 'Keep PACELINE open on screen while you run. After 15 seconds, the screen automatically turns dark black and locks touch — saving battery and preventing accidental pocket taps.',
            reason:
              'Because PACELINE runs in your phone browser (not from the App Store or Play Store), pressing the Power button or switching apps makes your phone pause GPS and silence voice guidance.',
          },
          {
            icon: 'ri-volume-up-line',
            title: '2. Turn Off Silent Mode & Turn Up Media Volume',
            desc: 'On iPhone, make sure the physical Silent switch on the side is OFF (not showing orange), or wear earbuds. On Android, turn up your Media Volume before starting.',
            reason:
              'On iPhone, Silent Mode mutes browser voice guidance even when your volume is all the way up (unless you use earbuds). On Android, voice guidance uses Media Volume (like YouTube/Spotify), not ringtone volume.',
          },
          {
            icon: 'ri-compass-3-line',
            title: '3. Do Not Open Inside Instagram, WhatsApp, or Threads',
            desc: 'Always open PACELINE in Safari (iPhone) or Chrome (Android). If you tapped a link from social media, tap the menu button and choose "Open in Safari / Chrome".',
            reason:
              'Mini browsers inside Instagram, WhatsApp, or Threads often block accurate GPS, lose your saved run history, and fail when saving Story images.',
          },
          {
            icon: 'ri-gps-line',
            title: '4. Turn On Precise Location & Wait for Green/Yellow GPS',
            desc: 'Allow Precise Location when asked, then stand outdoors under open sky until the GPS badge turns green or yellow before tapping Start.',
            reason:
              'With Precise Location off, your phone only guesses your general neighborhood (off by hundreds of meters), so distance and pace cannot be measured accurately.',
          },
        ],
      },
      {
        title: 'iPhone (iOS) Quick Guide',
        items: [
          {
            icon: 'ri-add-box-line',
            title: 'How to Add to Home Screen (Recommended)',
            desc: 'Open PACELINE in Safari → tap the Share button (square with upward arrow) at the bottom → scroll down and tap "Add to Home Screen" → tap Add. Open PACELINE from that icon before every run.',
            reason:
              'It opens full-screen like a regular app with no Safari bars in the way, runs more reliably, and keeps your saved run history safer on your phone.',
          },
          {
            icon: 'ri-battery-2-charge-line',
            title: 'Turn Off Silent Mode & Low Power Mode (Yellow Battery)',
            desc: 'Keep the side Silent switch OFF (or use AirPods/earbuds) and turn off Low Power Mode while running.',
            reason:
              'Low Power Mode makes iPhone turn off your screen quickly and reduces GPS accuracy during your run.',
          },
          {
            icon: 'ri-map-pin-user-line',
            title: 'Check Precise Location on iPhone',
            desc: 'Open iPhone Settings → Privacy & Security → Location Services → Safari Websites → select "While Using the App" and make sure "Precise Location" is ON.',
            reason:
              'Without Precise Location, iPhone will not share your exact running route with Safari.',
          },
          {
            icon: 'ri-footprint-line',
            title: 'Walk Mode Steps & iPhone Vibration',
            desc: 'When using Walk mode for the first time, tap "Allow" if iPhone asks for motion access. iPhone browsers do not support vibration, so rely on voice cues or earbuds.',
          },
        ],
      },
      {
        title: 'Android Quick Guide',
        items: [
          {
            icon: 'ri-smartphone-line',
            title: 'How to Add to Home Screen in Chrome (Recommended)',
            desc: 'Open PACELINE in Google Chrome → tap the three-dot menu (⋮) in the top right → tap "Install app" or "Add to Home screen" → tap Install.',
            reason:
              'PACELINE appears with a clean icon on your Home Screen, opens full-screen like a regular app, and is less likely to be closed in the background.',
          },
          {
            icon: 'ri-shield-flash-line',
            title: 'Turn Off Battery Saver While Running',
            desc: 'Turn off Battery Saver before your run. On Xiaomi, Samsung, Oppo, Vivo, or Realme phones: open Settings → Apps → Chrome → Battery → choose "Unrestricted".',
            reason:
              'Android battery savers often pause Chrome GPS mid-run to save power, which can freeze your distance or draw straight lines on your map.',
          },
          {
            icon: 'ri-headphone-line',
            title: 'Precise Location & Music / Earbuds Mode',
            desc: 'Allow "Use precise location" for Chrome. In PACELINE Audio Settings, choose "With Music" if you listen to Spotify/YouTube Music, or "Earbuds Control" if running without music so earbud buttons can pause or check pace.',
            reason:
              'Turning on "Earbuds Control" while playing Spotify can pause your music because earbud buttons are routed to PACELINE instead.',
          },
        ],
      },
    ],
    featureGroups: [
      {
        title: 'Audio Coach & Pacing',
        items: [
          {
            icon: 'ri-mic-line',
            title: 'Offline Voice Coach (ID & EN)',
            desc: 'Downloadable Indonesian & English voice cues, clear turn-by-turn announcements, and 500m, 1 KM, or 2 KM split updates.',
          },
          {
            icon: 'ri-headphone-line',
            title: 'Earbuds Mode & Boosted Coach Voice',
            desc: 'Use "With Music" so cues play cleanly over Spotify (with optional Boosted volume), or "Earbuds Control" for hands-free Pause/Resume, Live Status (Next), and Manual Lap (Prev) when running without music.',
          },
          {
            icon: 'ri-flag-2-line',
            title: '5K Pace Zones & Race Day Mode (5K / 10K / 21.1K / 42.2K)',
            desc: 'Estimate Easy, Steady, and Tempo zones from your 5K time, pick race presets + per-KM Split Table (Even or Negative Split), apply Race Day in 1 tap, and track live ahead/behind seconds & finish ETA on screen.',
          },
          {
            icon: 'ri-pulse-line',
            title: 'Step Metronome, Virtual Pacer & Drink Cues',
            desc: 'Rhythm ticks (140–210 steps/min, auto-paused during walk/recovery), live Virtual Pacer in Run mode, and periodic hydration reminders.',
          },
        ],
      },
      {
        title: 'Workout Modes & Beginners',
        items: [
          {
            icon: 'ri-timer-2-line',
            title: 'Smart Next Run & Weekly Plans (0→5K to 42K & Custom)',
            desc: 'Adaptive next-run suggestion on the home screen (1-tap apply), local 3–5x/week plans up to Full Marathon 42K (16 weeks) & Custom Plan (configure target km, duration, peak long run, and quality day) with Deload & Taper.',
          },
          {
            icon: 'ri-flashlight-line',
            title: 'Intervals, Tempo & Walk Mode',
            desc: 'Time or distance interval presets (400m/800m/1K) & custom workouts, Tempo mode (±15s/km), and Walk mode with device step counting.',
          },
        ],
      },
      {
        title: 'Safety, Routes & History',
        items: [
          {
            icon: 'ri-heart-pulse-line',
            title: 'Talk Test, 30-Day Comparison & Recovery Cues',
            desc: 'Log post-run effort (Talk Test) and Body Feel (Fresh / Sore / Pain) to view your 30-day average comparison, weekly load, shoe mileage, and personal bests honestly.',
          },
          {
            icon: 'ri-map-pin-range-line',
            title: 'Route Builder, Shortlinks & Nearby Routes (10 km)',
            desc: 'Draw routes or import GPX and share via compact shortlinks (Private by default, or toggle Public to appear in Nearby within 10 km). Shared routes open locked read-only so geometry stays intact.',
          },
          {
            icon: 'ri-upload-cloud-2-line',
            title: 'Optional Strava Auto-Sync',
            desc: 'Connect Strava in Settings → Device. Saved GPS runs auto-upload in full to Strava with splits & elevation (4s cancelable delay), or sync anytime from History. Co-Pilot sessions stay local.',
          },
          {
            icon: 'ri-share-forward-line',
            title: 'GPX & TCX Export, Story PR Badges & JSON Backup',
            desc: 'Export GPX/TCX with full splits (optional 200m privacy trim), share Story cards with automatic NEW PR / RACE FINISHER badges, 1-tap summary copy, and JSON backups anytime.',
          },
        ],
      },
    ],
    tipsIntro:
      'Honest limits of a mobile web app and quick fixes if something stops working mid-run:',
    tips: [
      {
        icon: 'ri-volume-mute-line',
        title: 'No Voice Coach Audio?',
        desc: '1) On iPhone, flip the side Silent switch OFF (or wear AirPods/earbuds). 2) Turn up Media Volume. 3) Download the Offline Voice Pack in Settings → Audio for reliable voice guidance.',
      },
      {
        icon: 'ri-battery-2-charge-line',
        title: 'GPS or Distance Stopped Mid-Run?',
        desc: 'Usually caused by pressing the Power button, switching apps, or Battery Saver / Low Power Mode. Keep PACELINE open (rely on Dark Touch Lock after 15s) and disable battery saver while running.',
      },
      {
        icon: 'ri-heart-pulse-line',
        title: 'Honest Data (No Fake Heart Rate)',
        desc: 'A phone cannot measure wrist heart rate. Use Talk Test check-ins and post-run Body Feel tags to track effort and safety honestly.',
      },
      {
        icon: 'ri-wifi-off-line',
        title: 'Works Offline & Back Up Data Periodically',
        desc: 'GPS, timer, and downloaded voice cues keep working without cellular data. Add PACELINE to your Home Screen and save a JSON backup periodically in Settings → Device.',
      },
    ],
    cta: "Got It, Let's Run!",
  },
};

export function WelcomeGuideModal({
  open,
  isFirstRun = false,
  experienceLevel = 'standard',
  onSelectExperienceLevel,
  onClose,
}: WelcomeGuideModalProps) {
  const { lang, tr } = useI18n();
  const [tab, setTab] = useState<GuideTab>('start');
  const [expandedFull, setExpandedFull] = useState(false);

  if (!open) return null;
  const t = COPY[lang];
  const showCompactFirstRun = isFirstRun && !expandedFull;

  if (showCompactFirstRun) {
    const quickSteps = [
      {
        icon: 'ri-volume-up-line',
        title: tr('Turn Off Silent Mode & Raise Media Volume', 'Matikan Mode Silent & Besarkan Volume Media'),
        desc: tr(
          'On iPhone, the side Silent switch mutes browser voice guidance (unless using earbuds). On Android, turn up Media Volume.',
          'Di iPhone, tombol Silent membisukan suara panduan (kecuali pakai earbuds/TWS). Di Android, besarkan Volume Media.'
        ),
      },
      {
        icon: 'ri-lock-2-line',
        title: tr('Do Not Lock Phone (Use Dark Touch Lock)', 'Jangan Tekan Tombol Power (Pakai Kunci Layar Gelap)'),
        desc: tr(
          'Pressing Power pauses browser GPS & audio. Keep PACELINE open — screen dims black and locks touch after 15s.',
          'Menekan tombol Power menjeda GPS & suara browser. Biarkan layar terbuka — otomatis redup gelap & terkunci setelah 15 detik.'
        ),
      },
      {
        icon: 'ri-add-box-line',
        title: tr('Add to Home Screen (Safari / Chrome)', 'Tambah ke Layar Utama (Safari / Chrome)'),
        desc: tr(
          'Open in Safari (iOS) or Chrome (Android) — not IG/WA — and Add to Home Screen for full-screen GPS stability.',
          'Buka di Safari (iPhone) atau Chrome (Android) — bukan IG/WA — lalu Tambah ke Layar Utama agar layar penuh & GPS stabil.'
        ),
      },
    ];

    return (
      <div
        className="bottom-sheet-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-guide-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="bottom-sheet-card guide-sheet-card">
          <div className="sheet-grabber" aria-hidden="true" />
          <div className="guide-header">
            <div className="guide-brand-block">
              <BrandLogo size={30} showWordmark />
              <p id="welcome-guide-title" className="guide-tagline">
                {t.tagline}
              </p>
            </div>
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              aria-label={t.closeLabel}
              onClick={onClose}
            >
              <i className="ri-close-line" aria-hidden="true" />
            </button>
          </div>
          <div className="guide-scroll">
            {onSelectExperienceLevel && (
              <div style={{ marginBottom: 12 }}>
                <div className="metric-label" style={{ marginBottom: 6 }}>
                  {tr('CHOOSE YOUR RUNNING LEVEL', 'PILIH LEVEL LARIMU')}
                </div>
                <div className="setting-pill-row">
                  {(
                    [
                      ['beginner', tr('Beginner (Calm)', 'Pemula (Tenang)')],
                      ['standard', tr('Standard', 'Standar')],
                      ['pro', tr('Pro', 'Pro')],
                    ] as const
                  ).map(([lvl, label]) => (
                    <button
                      key={lvl}
                      type="button"
                      className="setting-pill-btn"
                      aria-pressed={experienceLevel === lvl}
                      onClick={() => onSelectExperienceLevel(lvl)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="setting-desc" style={{ marginTop: 6 }}>
                  {experienceLevel === 'beginner'
                    ? tr(
                        'Simplified interface (Run, Walk, Run-Walk) with calm audio cues. Change anytime in Settings.',
                        'Tampilan ringkas (Lari, Jalan, Run-Walk) dengan panduan suara tenang. Bisa diubah kapan saja di Pengaturan.'
                      )
                    : experienceLevel === 'pro'
                      ? tr(
                          'All 5 modes unlocked with Pace Zone, Virtual Pacer, and Metronome visible up front.',
                          'Semua 5 mode aktif dengan Zona Pace, Virtual Pacer, dan Metronom langsung terlihat.'
                        )
                      : tr(
                          'All 5 modes (including Interval & Tempo) with balanced pacing tools. Change anytime in Settings.',
                          'Semua 5 mode (termasuk Interval & Tempo) dengan alat pacing seimbang. Bisa diubah kapan saja di Pengaturan.'
                        )}
                </div>
              </div>
            )}
            <div className="guide-list">
              {quickSteps.map((step, idx) => (
                <div key={step.title} className="guide-item-row">
                  <span className="guide-step-num" aria-hidden="true">
                    {idx + 1}
                  </span>
                  <div className="guide-item-body">
                    <div className="guide-item-title">
                      <i className={step.icon} aria-hidden="true" />
                      <span>{step.title}</span>
                    </div>
                    <p className="guide-item-desc">{step.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="modal-stack-actions">
            <button type="button" className="btn btn-primary btn-compact" onClick={onClose}>
              <span>{t.cta}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-compact"
              onClick={() => {
                setTab('setup');
                setExpandedFull(true);
              }}
            >
              <span>{tr('Android & iOS Setup Guide', 'Panduan Lengkap Android & iOS')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="bottom-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-guide-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bottom-sheet-card bottom-sheet-tall guide-sheet-card">
        <div className="sheet-grabber" aria-hidden="true" />

        <div className="guide-header">
          <div className="guide-brand-block">
            <BrandLogo size={30} showWordmark />
            <p id="welcome-guide-title" className="guide-tagline">
              {t.tagline}
            </p>
          </div>
          <div className="guide-header-right">
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              aria-label={t.closeLabel}
              onClick={onClose}
            >
              <i className="ri-close-line" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="segmented-tabs" role="tablist" aria-label="Guide sections">
          <button
            type="button"
            role="tab"
            className="segmented-tab"
            aria-selected={tab === 'start'}
            onClick={() => setTab('start')}
          >
            <i className="ri-compass-3-line" aria-hidden="true" />
            <span>{t.tabStart}</span>
          </button>
          <button
            type="button"
            role="tab"
            className="segmented-tab"
            aria-selected={tab === 'setup'}
            onClick={() => setTab('setup')}
          >
            <i className="ri-smartphone-line" aria-hidden="true" />
            <span>{t.tabSetup}</span>
          </button>
          <button
            type="button"
            role="tab"
            className="segmented-tab"
            aria-selected={tab === 'features'}
            onClick={() => setTab('features')}
          >
            <i className="ri-apps-2-line" aria-hidden="true" />
            <span>{t.tabFeatures}</span>
          </button>
          <button
            type="button"
            role="tab"
            className="segmented-tab"
            aria-selected={tab === 'tips'}
            onClick={() => setTab('tips')}
          >
            <i className="ri-information-line" aria-hidden="true" />
            <span>{t.tabTips}</span>
          </button>
        </div>

        <div className="guide-scroll" role="tabpanel">
          {tab === 'start' && (
            <>
              <p className="guide-intro">{t.intro}</p>
              <div className="guide-list">
                {t.steps.map((step, idx) => (
                  <div key={step.title} className="guide-item-row">
                    <span className="guide-step-num" aria-hidden="true">
                      {idx + 1}
                    </span>
                    <div className="guide-item-body">
                      <div className="guide-item-title">
                        <i className={step.icon} aria-hidden="true" />
                        <span>{step.title}</span>
                      </div>
                      <p className="guide-item-desc">{step.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'setup' && (
            <>
              <p className="guide-intro">{t.setupIntro}</p>
              {t.setupGroups.map((group) => (
                <div key={group.title} className="guide-list" style={{ marginTop: 10 }}>
                  <h3 className="guide-section-title">{group.title}</h3>
                  {group.items.map((item) => (
                    <div key={item.title} className="guide-item-row">
                      <div className="guide-item-body">
                        <div className="guide-item-title">
                          <i className={item.icon} aria-hidden="true" />
                          <span>{item.title}</span>
                        </div>
                        <p className="guide-item-desc">{item.desc}</p>
                        {item.reason && (
                          <p className="guide-item-reason">
                            <strong>{t.reasonLabel}</strong> {item.reason}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </>
          )}

          {tab === 'features' && (
            <>
              {t.featureGroups.map((group) => (
                <div key={group.title} className="guide-list">
                  <h3 className="guide-section-title">{group.title}</h3>
                  {group.items.map((feat) => (
                    <div key={feat.title} className="guide-item-row">
                      <div className="guide-item-body">
                        <div className="guide-item-title">
                          <i className={feat.icon} aria-hidden="true" />
                          <span>{feat.title}</span>
                        </div>
                        <p className="guide-item-desc">{feat.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </>
          )}

          {tab === 'tips' && (
            <>
              <p className="guide-intro">{t.tipsIntro}</p>
              <div className="guide-list">
                {t.tips.map((tip) => (
                  <div key={tip.title} className="guide-item-row">
                    <div className="guide-item-body">
                      <div className="guide-item-title">
                        <i className={tip.icon} aria-hidden="true" />
                        <span>{tip.title}</span>
                      </div>
                      <p className="guide-item-desc">{tip.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <button type="button" className="btn btn-primary btn-compact" onClick={onClose}>
          <span>{t.cta}</span>
        </button>
      </div>
    </div>
  );
}
