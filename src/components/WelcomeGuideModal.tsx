'use client';

import { useEffect, useState } from 'react';
import { BrandLogo } from '@/components/BrandLogo';

type GuideLang = 'id' | 'en';
type GuideTab = 'start' | 'features';

interface WelcomeGuideModalProps {
  open: boolean;
  onClose: () => void;
}

interface GuideCopy {
  tagline: string;
  tabStart: string;
  tabFeatures: string;
  intro: string;
  steps: ReadonlyArray<{ icon: string; title: string; desc: string }>;
  features: ReadonlyArray<{ icon: string; title: string; desc: string }>;
  cta: string;
}

const COPY: Record<GuideLang, GuideCopy> = {
  id: {
    tagline: 'Teman lari simpel cukup pakai HP',
    tabStart: 'Cara Mulai',
    tabFeatures: 'Fitur Utama',
    intro:
      'Semua data lari tersimpan pribadi di HP kamu — tanpa akun, tanpa iklan. Ikuti 4 langkah singkat ini sebelum start:',
    steps: [
      {
        icon: 'ri-safari-line',
        title: 'Buka di Safari (iPhone) atau Chrome (Android)',
        desc: 'Kalau link dibuka dari Threads/IG, ketuk titik tiga lalu pilih "Open in Safari / Chrome" biar GPS dan simpan Story lancar.',
      },
      {
        icon: 'ri-map-pin-2-line',
        title: 'Aktifkan GPS di Ruang Terbuka',
        desc: 'Izinkan lokasi akurat, lalu tunggu sebentar di luar ruangan sampai ikon sinyal di kanan atas berwarna hijau atau kuning.',
      },
      {
        icon: 'ri-smartphone-line',
        title: 'Jangan Kunci HP Pakai Tombol Power',
        desc: 'Biarkan layar tetap terbuka saat lari. Setelah 15 detik, layar otomatis meredup & terkunci sentuhannya supaya hemat baterai dan aman di saku.',
      },
      {
        icon: 'ri-headphone-line',
        title: 'Nyalakan Volume atau Pakai TWS',
        desc: 'Suara panduan pace tiap 1 KM, pergantian Run-Walk, sampai pengingat minum bakal terdengar otomatis tanpa perlu lihat layar.',
      },
    ],
    features: [
      {
        icon: 'ri-run-line',
        title: '5 Mode Latihan Lengkap',
        desc: 'Pilih Run, Walk (hitung langkah), Run-Walk pemula, Interval (lari cepat-recovery), hingga Tempo Run dengan target pace.',
      },
      {
        icon: 'ri-flag-line',
        title: 'Split 1 KM, Tombol LAP & Grafik Pace',
        desc: 'Auto split tiap 1 KM, tombol LAP manual buat latihan track, grafik naik-turun pace, serta badge Negative Split & Best KM.',
      },
      {
        icon: 'ri-ghost-line',
        title: 'Virtual Pacer & Pengingat Minum',
        desc: 'Kejar target pace (+Xm di depan / -Xm di belakang) dan aktifkan alarm minum/gel berkala di menu Settings buat long run.',
      },
      {
        icon: 'ri-trophy-line',
        title: 'Statistik Mingguan, Rekor PR & Backup',
        desc: 'Pantau total KM mingguan, streak, dan rekor tercepat (1K/5K/10K/Terjauh) di tab Activity. Bisa backup/restore file kapan saja.',
      },
      {
        icon: 'ri-share-forward-line',
        title: 'Share Story Pakai Foto Sendiri',
        desc: 'Tempel data lari & rute langsung di atas foto galerimu, pilih 4 gaya kartu atau stiker transparan, plus export/import GPX.',
      },
    ],
    cta: 'Oke, Siap Lari!',
  },
  en: {
    tagline: 'Simple phone-only running companion',
    tabStart: 'Quick Start',
    tabFeatures: 'Features',
    intro:
      'Everything stays private on your phone — no account, no ads. Follow these 4 quick steps before you hit START:',
    steps: [
      {
        icon: 'ri-safari-line',
        title: 'Open in Safari (iPhone) or Chrome (Android)',
        desc: 'If opened inside Threads/IG, tap ⋯ and choose "Open in Safari / Chrome" so GPS and Story downloads work smoothly.',
      },
      {
        icon: 'ri-map-pin-2-line',
        title: 'Wait for GPS Outdoors',
        desc: 'Allow Precise Location and wait outside until the signal icon at the top right turns green or amber.',
      },
      {
        icon: 'ri-smartphone-line',
        title: 'Keep the Screen Open',
        desc: 'Avoid pressing the power button while running. After 15s, the screen automatically dims & locks touch to save battery in your hand or pocket.',
      },
      {
        icon: 'ri-headphone-line',
        title: 'Turn Up Volume or Use Earbuds',
        desc: 'Voice splits every 1 KM, Run-Walk cues, and hydration alerts play automatically so you can keep your eyes on the road.',
      },
    ],
    features: [
      {
        icon: 'ri-run-line',
        title: '5 Workout Modes',
        desc: 'Run, Walk (with step counter), beginner Run-Walk, Work/Recovery Intervals, and Tempo Run with target pace alerts.',
      },
      {
        icon: 'ri-flag-line',
        title: '1 KM Splits, Manual LAP & Pace Curve',
        desc: 'Automatic 1 KM splits, manual LAP button for track sessions, Pace Curve chart, Negative Split badge, and Best KM.',
      },
      {
        icon: 'ri-ghost-line',
        title: 'Virtual Pacer & Hydration Alert',
        desc: 'See how far ahead or behind your target pace you are, plus scheduled drink/gel reminders in Settings for long runs.',
      },
      {
        icon: 'ri-trophy-line',
        title: 'Weekly Stats, Auto PRs & Backup',
        desc: 'Track weekly mileage, streaks, and automatic PRs (1K/5K/10K/Longest) in Activity, with 1-tap JSON backup & restore.',
      },
      {
        icon: 'ri-share-forward-line',
        title: 'Share Story with Your Own Photo',
        desc: 'Overlay your stats & route on any gallery photo, pick from 4 card styles or transparent stickers, plus GPX import/export.',
      },
    ],
    cta: "Got It, Let's Run!",
  },
};

export function WelcomeGuideModal({ open, onClose }: WelcomeGuideModalProps) {
  const [lang, setLang] = useState<GuideLang>('id');
  const [tab, setTab] = useState<GuideTab>('start');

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
        <div className="sheet-grabber" aria-hidden="true" />

        <div className="guide-header">
          <div className="guide-brand-block">
            <BrandLogo size={30} showWordmark />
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
            <button type="button" className="icon-btn icon-btn-sm" aria-label="Close guide" onClick={onClose}>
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
            aria-selected={tab === 'features'}
            onClick={() => setTab('features')}
          >
            <i className="ri-sparkling-line" aria-hidden="true" />
            <span>{t.tabFeatures}</span>
          </button>
        </div>

        <div className="guide-scroll" role="tabpanel">
          {tab === 'start' ? (
            <>
              <p className="guide-intro">{t.intro}</p>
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
            </>
          ) : (
            <div className="guide-list">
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
          )}
        </div>

        <button type="button" className="btn btn-primary btn-compact" onClick={onClose}>
          <span>{t.cta}</span>
        </button>
      </div>
    </div>
  );
}
