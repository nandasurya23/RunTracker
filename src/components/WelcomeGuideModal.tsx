'use client';

import { useEffect, useState } from 'react';
import { BrandLogo } from '@/components/BrandLogo';

type GuideLang = 'id' | 'en';

interface WelcomeGuideModalProps {
  open: boolean;
  onClose: () => void;
}

interface GuideCopy {
  tagline: string;
  intro: string;
  setupTitle: string;
  steps: ReadonlyArray<{ icon: string; title: string; desc: string }>;
  featuresTitle: string;
  features: ReadonlyArray<{ icon: string; title: string; desc: string }>;
  footerNote: string;
  cta: string;
}

const COPY: Record<GuideLang, GuideCopy> = {
  id: {
    tagline: 'GPS Running Tracker tanpa sportwatch',
    intro:
      'Halo! PACELINE dibuat agar kamu bisa merekam lari atau jalan cukup pakai HP saja — simpel, akurat, dan 100% tersimpan aman di perangkatmu.',
    setupTitle: '4 Tips Singkat Biar Lancar (iPhone & Android)',
    steps: [
      {
        icon: 'ri-safari-line',
        title: 'Buka di Safari (iPhone) atau Chrome (Android)',
        desc: 'Jika membuka dari Threads/IG, ketuk ⋯ lalu pilih "Open in Safari / Chrome" supaya GPS & download Story berjalan penuh.',
      },
      {
        icon: 'ri-map-pin-2-line',
        title: 'Izinkan Lokasi & Mulai di Ruang Terbuka',
        desc: 'Aktifkan Location + Precise Location. Tunggu sebentar di luar ruangan hingga akurasi GPS hijau/kuning (≤ 35m) lalu tekan START.',
      },
      {
        icon: 'ri-smartphone-line',
        title: 'Biarkan Layar Terbuka (Jangan Tekan Power)',
        desc: 'Layar otomatis dijaga tetap menyala. Setelah 15 detik lari, OLED Pocket Mode akan menggelapkan layar & mengunci sentuhan agar hemat baterai dan aman di tangan/saku.',
      },
      {
        icon: 'ri-headphone-line',
        title: 'Suara Panduan & Sensor Langkah',
        desc: 'Pakai TWS atau nyalakan volume untuk panduan suara. Di iPhone mode Walk, izin sensor langkah muncul otomatis saat kamu tekan START.',
      },
    ],
    featuresTitle: 'Semua Fitur yang Bisa Kamu Coba',
    features: [
      {
        icon: 'ri-run-line',
        title: '3 Mode: Run, Walk & Run-Walk',
        desc: 'Lari biasa, jalan kaki dengan penghitung langkah asli (accelerometer), atau interval Run-Walk dengan panduan suara & cool down.',
      },
      {
        icon: 'ri-route-line',
        title: 'GPS Presisi + Import GPX Guide',
        desc: 'Smoothing Kalman agar garis rute rapi tidak keriting, peta rute langsung, dan bisa import file .gpx sebagai jalur panduan.',
      },
      {
        icon: 'ri-flag-line',
        title: '1 KM Auto Lap & Pacing Splits',
        desc: 'Otomatis mencatat split setiap 1 KM lengkap dengan pengumuman suara pace dan tabel perbandingan split setelah selesai.',
      },
      {
        icon: 'ri-focus-3-line',
        title: 'Run Goal & Halfway Alert',
        desc: 'Pasang target jarak (3K, 5K, 10K, Custom) atau waktu — dapat pengingat suara saat 50% (waktunya putar balik!) dan saat target tercapai.',
      },
      {
        icon: 'ri-heart-pulse-line',
        title: 'Talk Test Check-In & Effort',
        desc: 'Pengingat cek napas tiap 10 menit untuk menjaga intensitas lari tanpa heart rate monitor, plus catatan rasa capek (Easy/Moderate/Hard).',
      },
      {
        icon: 'ri-lock-2-line',
        title: 'Auto Touch Lock + OLED Pocket Mode',
        desc: 'Otomatis meredup ke hitam pekat & mengunci layar setelah 15 detik lari agar tidak kepencet. Tahan 1 detik untuk membuka.',
      },
      {
        icon: 'ri-wifi-off-line',
        title: 'Offline-First & Auto-Save Aman',
        desc: 'Tetap merekam saat sinyal internet hilang dan otomatis memulihkan sesi jika halaman ke-refresh. Semua data privat di HP kamu.',
      },
      {
        icon: 'ri-share-forward-line',
        title: 'Share Story 9:16, Sticker PNG & Export GPX',
        desc: 'Simpan kartu Story siap upload ke IG/Threads, stiker transparan untuk ditempel di foto, atau export .gpx ke aplikasi lain.',
      },
    ],
    footerNote: 'Kamu bisa membuka panduan ini lagi kapan saja lewat ikon (?) di kanan atas.',
    cta: 'Siap, Mulai Coba!',
  },
  en: {
    tagline: 'GPS Running Tracker — no sportwatch needed',
    intro:
      'Welcome! PACELINE helps you track runs and walks straight from your phone — simple, accurate, and 100% private on your device.',
    setupTitle: '4 Quick Tips for iPhone & Android',
    steps: [
      {
        icon: 'ri-safari-line',
        title: 'Open in Safari (iPhone) or Chrome (Android)',
        desc: 'If opened inside Threads/IG, tap ⋯ and choose "Open in Safari / Chrome" for full GPS, Wake Lock, and Story downloads.',
      },
      {
        icon: 'ri-map-pin-2-line',
        title: 'Allow Location & Start Outdoors',
        desc: 'Enable Location with Precise Location ON. Wait outdoors until GPS accuracy reaches ≤ 35m, then tap START.',
      },
      {
        icon: 'ri-smartphone-line',
        title: 'Keep Screen Open (Avoid Power Button)',
        desc: 'Screen Wake Lock keeps the page awake. After 15s of running, OLED Pocket Mode dims the screen & locks touches to save battery and prevent accidental taps.',
      },
      {
        icon: 'ri-headphone-line',
        title: 'Voice Cues & Step Sensor',
        desc: 'Turn up media volume or use earbuds for audio cues. On iPhone Walk mode, Motion permission prompts automatically when you tap START.',
      },
    ],
    featuresTitle: 'Everything Included in PACELINE',
    features: [
      {
        icon: 'ri-run-line',
        title: '3 Modes: Run, Walk & Run-Walk',
        desc: 'Standard run, walk with real accelerometer steps, or guided Run-Walk intervals with voice coach and cool-down phase.',
      },
      {
        icon: 'ri-route-line',
        title: 'Smooth GPS + Import GPX Guide',
        desc: 'Kalman-filtered route smoothing to prevent jagged lines, live route map, and .gpx route guide overlay.',
      },
      {
        icon: 'ri-flag-line',
        title: '1 KM Auto Laps & Pacing Splits',
        desc: 'Automatic 1 KM split announcements with clear English voice cues and a full split breakdown after your run.',
      },
      {
        icon: 'ri-focus-3-line',
        title: 'Run Goal & Halfway Alert',
        desc: 'Set a distance (3K, 5K, 10K, Custom) or time goal with automatic voice cues at 50% (turnaround point) and 100%.',
      },
      {
        icon: 'ri-heart-pulse-line',
        title: 'Talk Test Check-In & Effort Rating',
        desc: 'Periodic breath check-in every 10 minutes to gauge effort without a heart rate strap, plus post-run effort tagging.',
      },
      {
        icon: 'ri-lock-2-line',
        title: 'Auto Touch Lock + OLED Pocket Mode',
        desc: 'Automatically dims to pure OLED black and locks touches after 15s while recording. Hold 1 second to unlock.',
      },
      {
        icon: 'ri-wifi-off-line',
        title: 'Offline-First & Crash Recovery',
        desc: 'Keeps recording if cellular signal drops and recovers your session after accidental refreshes. Stored locally in IndexedDB.',
      },
      {
        icon: 'ri-share-forward-line',
        title: '9:16 Story Card, PNG Sticker & GPX Export',
        desc: 'Export ready-to-post Story cards, transparent route stickers for photos, or standard .gpx files.',
      },
    ],
    footerNote: 'You can reopen this guide anytime via the (?) icon in the top bar.',
    cta: "Got It, Let's Go!",
  },
};

export function WelcomeGuideModal({ open, onClose }: WelcomeGuideModalProps) {
  const [lang, setLang] = useState<GuideLang>('id');

  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    const browserLang = (navigator.language || '').toLowerCase();
    setLang(browserLang.startsWith('id') || browserLang.startsWith('ms') ? 'id' : 'en');
  }, []);

  if (!open) return null;
  const t = COPY[lang];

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
        <div className="guide-header">
          <div className="guide-brand-block">
            <BrandLogo size={32} showWordmark />
            <p id="welcome-guide-title" className="guide-tagline">
              {t.tagline}
            </p>
          </div>
          <div className="guide-header-right">
            <div className="guide-lang-switch" role="group" aria-label="Guide language">
              <button
                type="button"
                className="guide-lang-btn"
                aria-pressed={lang === 'id'}
                onClick={() => setLang('id')}
              >
                ID
              </button>
              <button
                type="button"
                className="guide-lang-btn"
                aria-pressed={lang === 'en'}
                onClick={() => setLang('en')}
              >
                EN
              </button>
            </div>
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              aria-label="Close guide"
              onClick={onClose}
            >
              <i className="ri-close-line" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="guide-scroll">
          <p className="guide-intro">{t.intro}</p>

          <h3 className="guide-section-title">{t.setupTitle}</h3>
          <div className="guide-list">
            {t.steps.map((step, idx) => (
              <div key={step.title} className="guide-item-card">
                <span className="guide-step-badge" aria-hidden="true">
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

          <h3 className="guide-section-title">{t.featuresTitle}</h3>
          <div className="guide-feature-grid">
            {t.features.map((feat) => (
              <div key={feat.title} className="guide-feature-card">
                <div className="guide-item-title">
                  <i className={feat.icon} aria-hidden="true" />
                  <span>{feat.title}</span>
                </div>
                <p className="guide-item-desc">{feat.desc}</p>
              </div>
            ))}
          </div>

          <p className="guide-footer-note">{t.footerNote}</p>
        </div>

        <button type="button" className="btn btn-primary btn-compact" onClick={onClose}>
          <span>{t.cta}</span>
        </button>
      </div>
    </div>
  );
}
