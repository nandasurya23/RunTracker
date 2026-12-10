'use client';

import { useState } from 'react';
import { BrandLogo } from '@/components/BrandLogo';
import { useI18n, type AppLang } from '@/lib/i18n';

type GuideLang = AppLang;
type GuideTab = 'start' | 'features' | 'tips';

interface WelcomeGuideModalProps {
  open: boolean;
  isFirstRun?: boolean;
  onClose: () => void;
}

interface GuideCardItem {
  icon: string;
  title: string;
  desc: string;
}

interface GuideFeatureGroup {
  title: string;
  items: ReadonlyArray<GuideCardItem>;
}

interface GuideCopy {
  tagline: string;
  closeLabel: string;
  tabStart: string;
  tabFeatures: string;
  tabTips: string;
  intro: string;
  steps: ReadonlyArray<GuideCardItem>;
  featureGroups: ReadonlyArray<GuideFeatureGroup>;
  tipsIntro: string;
  tips: ReadonlyArray<GuideCardItem>;
  cta: string;
}

const COPY: Record<GuideLang, GuideCopy> = {
  id: {
    tagline: 'Audio running coach & teman pacing cukup pakai HP',
    closeLabel: 'Tutup panduan',
    tabStart: 'Mulai',
    tabFeatures: 'Fitur',
    tabTips: 'Penting',
    intro:
      '100% lokal & pribadi di HP kamu — tanpa akun, tanpa iklan. Ikuti 4 langkah singkat ini sebelum berlari:',
    steps: [
      {
        icon: 'ri-safari-line',
        title: 'Buka di Safari (iPhone) atau Chrome (Android)',
        desc: 'Jika dibuka dari IG/Threads/WA, pilih "Open in Safari / Chrome" agar GPS, audio offline, dan simpan Story bekerja normal.',
      },
      {
        icon: 'ri-map-pin-2-line',
        title: 'GPS di Luar — atau Mode Co-Pilot (Tanpa GPS)',
        desc: 'Tunggu sinyal GPS hijau/kuning di ruang terbuka untuk merekam rute. Untuk treadmill atau saat Strava merekam GPS, pakai tombol Co-Pilot Mode.',
      },
      {
        icon: 'ri-sound-module-line',
        title: 'Atur Mode & Coach Bar di Layar Utama',
        desc: 'Pilih Run, Walk, Run-Walk, Interval, atau Tempo. Ketuk chip Target, Zona Pace, Pacer, atau Metronom tepat di bawah mode sebelum start.',
      },
      {
        icon: 'ri-lock-2-line',
        title: 'Pakai Earbuds & Biarkan Layar Terbuka (OLED Lock)',
        desc: 'Hindari tombol power saat rekam GPS. Layar otomatis redup hitam & terkunci sentuhannya setelah 15 detik (tahan 1d buka; tahan 1,5d selesai).',
      },
    ],
    featureGroups: [
      {
        title: 'Audio Coach & Pacing',
        items: [
          {
            icon: 'ri-mic-line',
            title: 'Voice Coach Neural Offline (ID & EN)',
            desc: 'Suara wanita offline (otomatis ter-cache), antrean anti-tabrakan, gaya Nada/Coach/Race+ETA, serta laporan split 500m, 1 KM, atau 2 KM.',
          },
          {
            icon: 'ri-shield-check-line',
            title: 'Kalibrasi Zona Pace 5K & Negative Split',
            desc: 'Hitung zona Easy/Steady/Tempo dari waktu 5K-mu, aktifkan strategi Even / Negative Split (anti-overpace di KM awal), Halfway 50%, 200m terakhir & Live ETA.',
          },
          {
            icon: 'ri-pulse-line',
            title: 'Metronom Kadensi, Virtual Pacer & Minum',
            desc: 'Ketukan ritme 165–180 SPM (20d/KM atau menyala terus), pemantau selisih Virtual Pacer, serta pengingat minum/gel berkala.',
          },
        ],
      },
      {
        title: 'Mode Latihan & Pemula',
        items: [
          {
            icon: 'ri-timer-2-line',
            title: 'Run-Walk + Tangga Pemula 0 → 5K',
            desc: '6 tahap progresi bertahap (1m/1m hingga 10m/1m) yang naik otomatis tiap 3 sesi nyaman, dilengkapi Cool Down & cek napas Talk Test.',
          },
          {
            icon: 'ri-flashlight-line',
            title: 'Interval (Waktu, Jarak & Multi-Step) + Tempo',
            desc: 'Preset 400m/800m/1K, susun latihan Piramida/Fartlek kustom + bagikan link latihan, mode Tempo (±15d/km), dan Walk (sensor langkah nyata).',
          },
        ],
      },
      {
        title: 'Pendamping Strava & Riwayat',
        items: [
          {
            icon: 'ri-share-forward-line',
            title: 'Export GPX (Privasi 200m), Salin Strava & Story',
            desc: 'Samarkan 200m awal/akhir saat ekspor GPX, salin ringkasan siap tempel ke Strava dalam 1 ketukan, gambar rute + Road Snap, dan Story Studio.',
          },
          {
            icon: 'ri-heart-pulse-line',
            title: 'Recovery Insight, Rotasi Sepatu & PR Otomatis',
            desc: 'Saran pemulihan jujur dari Talk Test & volume 7 hari, pantau jarak sepatu (600 km), PR 1K/5K/10K otomatis, serta Backup/Restore JSON.',
          },
        ],
      },
    ],
    tipsIntro:
      'Agar ekspektasi tetap realistis, berikut batasan jujur aplikasi web (PWA) di smartphone:',
    tips: [
      {
        icon: 'ri-battery-2-charge-line',
        title: 'GPS Browser Berhenti Jika Layar Dimatikan',
        desc: 'Menekan tombol power (terutama di Safari iPhone) akan menjeda GPS. Biarkan layar terbuka — Wake Lock & OLED Touch Lock membantu menghemat baterai.',
      },
      {
        icon: 'ri-heart-pulse-line',
        title: '100% Data Jujur (Tanpa BPM Palsu)',
        desc: 'HP tidak bisa mengukur detak jantung saat berlari. Gunakan Talk Test dan tag rasa usaha (Santai / Sedang / Berat) untuk memantau intensitas & pemulihan.',
      },
      {
        icon: 'ri-footprint-line',
        title: 'Sensor Langkah Walk & Getaran iPhone',
        desc: 'Mode Walk membaca sensor gerak HP (izinkan di iPhone bila diminta; tampil "--" jika tidak tersedia). Safari iPhone tidak mendukung getaran web.',
      },
      {
        icon: 'ri-wifi-off-line',
        title: 'Tahan Offline & Simpan ke Home Screen',
        desc: 'GPS, metrik, dan Voice Coach tetap jalan tanpa internet. Tambahkan ke Home Screen & lakukan Backup JSON berkala agar riwayat lokal selalu aman.',
      },
    ],
    cta: 'Oke, Siap Lari!',
  },
  en: {
    tagline: 'Phone-only running audio coach & pacing companion',
    closeLabel: 'Close guide',
    tabStart: 'Start',
    tabFeatures: 'Features',
    tabTips: 'Good to Know',
    intro:
      '100% private & local on your phone — no account, no ads. Follow these 4 quick steps before you run:',
    steps: [
      {
        icon: 'ri-safari-line',
        title: 'Open in Safari (iPhone) or Chrome (Android)',
        desc: 'If opened from IG/Threads/WhatsApp, choose "Open in Safari / Chrome" so GPS, offline audio, and Story downloads work smoothly.',
      },
      {
        icon: 'ri-map-pin-2-line',
        title: 'GPS Outdoors — or Co-Pilot Mode (No GPS)',
        desc: 'Wait for a green/amber GPS lock outdoors to record your route. For treadmills or when Strava handles GPS, use Co-Pilot Mode.',
      },
      {
        icon: 'ri-sound-module-line',
        title: 'Set Mode & Coach Bar on the Home Screen',
        desc: 'Pick Run, Walk, Run-Walk, Interval, or Tempo. Tap Goal, Pace Zone, Pacer, or Metronome chips right below the mode bar before starting.',
      },
      {
        icon: 'ri-lock-2-line',
        title: 'Wear Earbuds & Keep Screen Open (OLED Lock)',
        desc: 'Avoid the power button while recording GPS. Screen auto-dims black & locks touch after 15s (hold 1s to unlock; hold 1.5s to finish).',
      },
    ],
    featureGroups: [
      {
        title: 'Audio Coach & Pacing',
        items: [
          {
            icon: 'ri-mic-line',
            title: 'Offline Neural Voice Coach (ID & EN)',
            desc: 'Auto-cached female neural voice, collision-free audio queue, Chime/Coach/Race+ETA styles, and 500m, 1 KM, or 2 KM split readouts.',
          },
          {
            icon: 'ri-shield-check-line',
            title: '5K Pace Zone Calibration & Negative Split',
            desc: 'Calibrate Easy/Steady/Tempo zones from your 5K time, run Even or Negative Split pacing (anti-overpace), plus Halfway 50%, Final 200m & Live ETA.',
          },
          {
            icon: 'ri-pulse-line',
            title: 'Cadence Metronome, Virtual Pacer & Hydration',
            desc: 'Soft 165–180 SPM rhythm ticks (20s/KM or Always On), live Virtual Pacer gap updates, and periodic drink/gel reminders.',
          },
        ],
      },
      {
        title: 'Workout Modes & Beginners',
        items: [
          {
            icon: 'ri-timer-2-line',
            title: 'Run-Walk + 0 → 5K Beginner Ladder',
            desc: '6 progressive stages (1m/1m up to 10m/1m) advancing automatically every 3 comfortable runs, with Cool Down & Talk Test check-ins.',
          },
          {
            icon: 'ri-flashlight-line',
            title: 'Intervals (Time, Distance & Multi-Step) + Tempo',
            desc: '400m/800m/1K presets, custom Pyramid/Fartlek builder with shareable links, Tempo mode (±15s/km), and Walk mode (real motion steps).',
          },
        ],
      },
      {
        title: 'Strava Companion & History',
        items: [
          {
            icon: 'ri-share-forward-line',
            title: 'GPX Export (200m Privacy), Strava Caption & Story',
            desc: 'Trim first/last 200m on GPX export, 1-tap copy workout summary for Strava, Route Builder + Road Snap, and Story Studio.',
          },
          {
            icon: 'ri-heart-pulse-line',
            title: 'Recovery Insight, Shoe Rotation & Auto PRs',
            desc: 'Honest recovery cues from Talk Test & 7-day mileage, local shoe mileage tracker (600 km), auto 1K/5K/10K PRs, and JSON Backup/Restore.',
          },
        ],
      },
    ],
    tipsIntro:
      'To keep expectations clear, here are the honest limits of a mobile web app (PWA):',
    tips: [
      {
        icon: 'ri-battery-2-charge-line',
        title: 'Browsers Pause GPS When Screen Is Locked',
        desc: 'Pressing the power button (especially on iPhone Safari) suspends GPS. Keep the page open — Wake Lock & OLED Touch Lock help save battery.',
      },
      {
        icon: 'ri-heart-pulse-line',
        title: '100% Honest Data (No Fake BPM)',
        desc: 'A phone cannot measure wrist heart rate. Use Talk Test check-ins and post-run Effort tags (Easy / Moderate / Hard) to track intensity honestly.',
      },
      {
        icon: 'ri-footprint-line',
        title: 'Walk Step Sensor & iPhone Vibration',
        desc: 'Walk mode reads your motion sensor (allow on iPhone when prompted; shows "--" if unavailable). iOS Safari does not support web vibration.',
      },
      {
        icon: 'ri-wifi-off-line',
        title: 'Offline-Ready & Add to Home Screen',
        desc: 'GPS, metrics, and Voice Coach keep working offline. Add PACELINE to your Home Screen and export a JSON backup periodically to keep history safe.',
      },
    ],
    cta: "Got It, Let's Run!",
  },
};

export function WelcomeGuideModal({
  open,
  isFirstRun = false,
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
        icon: 'ri-map-pin-2-line',
        title: tr('GPS Outdoors — or Co-Pilot Indoors', 'GPS di Luar — atau Mode Co-Pilot'),
        desc: tr(
          'Wait for GPS lock outdoors, or tap Co-Pilot Mode to use Run-Walk, Intervals & Metronome without GPS.',
          'Tunggu GPS di ruang terbuka, atau pakai Mode Co-Pilot untuk Run-Walk, Interval & Metronom tanpa GPS.'
        ),
      },
      {
        icon: 'ri-headphone-line',
        title: tr('Wear Earbuds for Neural Audio Coach', 'Pakai Earbuds untuk Audio Coach'),
        desc: tr(
          'Offline ID/EN voice cues for splits, pace zones, Negative Split, and cadence metronome.',
          'Panduan suara neural ID/EN offline untuk split, zona pace, Negative Split, dan metronom kadensi.'
        ),
      },
      {
        icon: 'ri-lock-2-line',
        title: tr('Keep Screen Open (OLED Touch Lock)', 'Biarkan Layar Terbuka (OLED Lock)'),
        desc: tr(
          'Avoid the power button while recording GPS. Screen auto-dims black & locks touch after 15s to save battery.',
          'Hindari tombol power saat rekam GPS. Layar otomatis redup hitam & terkunci sentuhannya setelah 15 detik.'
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
          <div className="guide-list">
            {quickSteps.map((step, idx) => (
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
          <div className="modal-stack-actions">
            <button type="button" className="btn btn-primary btn-compact" onClick={onClose}>
              <span>{t.cta}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-compact"
              onClick={() => setExpandedFull(true)}
            >
              <span>{tr('Read Full Guide', 'Lihat Panduan Lengkap')}</span>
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
            aria-selected={tab === 'features'}
            onClick={() => setTab('features')}
          >
            <i className="ri-sparkling-line" aria-hidden="true" />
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
          )}

          {tab === 'features' && (
            <>
              {t.featureGroups.map((group) => (
                <div key={group.title} className="guide-list">
                  <h3 className="guide-section-title">{group.title}</h3>
                  {group.items.map((feat) => (
                    <div key={feat.title} className="guide-feature-card">
                      <div className="guide-item-title">
                        <i className={feat.icon} aria-hidden="true" />
                        <span>{feat.title}</span>
                      </div>
                      <p className="guide-item-desc">{feat.desc}</p>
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
                  <div key={tip.title} className="guide-feature-card">
                    <div className="guide-item-title">
                      <i className={tip.icon} aria-hidden="true" />
                      <span>{tip.title}</span>
                    </div>
                    <p className="guide-item-desc">{tip.desc}</p>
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
