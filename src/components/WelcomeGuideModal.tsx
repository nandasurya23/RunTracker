'use client';

import { useState } from 'react';
import { BrandLogo } from '@/components/BrandLogo';
import { useI18n, type AppLang } from '@/lib/i18n';

type GuideLang = AppLang;
type GuideTab = 'start' | 'features' | 'tips';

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
    tagline: 'Pendamping lari & panduan suara cukup pakai HP',
    closeLabel: 'Tutup panduan',
    tabStart: 'Mulai',
    tabFeatures: 'Fitur',
    tabTips: 'Penting',
    intro:
      'Data latihan tersimpan pribadi di HP kamu — tanpa akun, tanpa iklan. Ikuti 4 langkah singkat ini sebelum berlari:',
    steps: [
      {
        icon: 'ri-safari-line',
        title: 'Buka di Safari (iPhone) atau Chrome (Android)',
        desc: 'Jika membuka dari Instagram, Threads, atau WhatsApp, pilih "Buka di Safari / Chrome" agar GPS, panduan suara, dan simpan gambar berjalan lancar.',
      },
      {
        icon: 'ri-map-pin-2-line',
        title: 'GPS di Luar — atau Mode Co-Pilot (Tanpa GPS)',
        desc: 'Tunggu sinyal GPS hijau atau kuning di ruang terbuka untuk merekam rute. Untuk treadmill atau jika rute direkam aplikasi lain, pilih Mode Co-Pilot.',
      },
      {
        icon: 'ri-sound-module-line',
        title: 'Atur Mode & Kondisi Sebelum Mulai',
        desc: 'Pilih Run, Walk, Run-Walk, Interval, atau Tempo. Kamu juga bisa menandai kondisi Panas atau Lelah agar batas pace lebih longgar.',
      },
      {
        icon: 'ri-lock-2-line',
        title: 'Pakai Earbuds & Biarkan Layar Terbuka',
        desc: 'Hindari tombol power saat merekam GPS. Layar otomatis redup gelap dan terkunci sentuhannya setelah 15 detik (tahan 1 detik untuk buka; tahan 1,5 detik untuk selesai).',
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
      'Agar ekspektasi tetap realistis, berikut beberapa keterbatasan alami aplikasi web di smartphone:',
    tips: [
      {
        icon: 'ri-battery-2-charge-line',
        title: 'GPS Browser Berhenti Jika Layar Dimatikan',
        desc: 'Menekan tombol power (terutama di Safari iPhone) akan menjeda GPS. Biarkan layar tetap terbuka — fitur Kunci Layar gelap membantu mengurangi konsumsi layar.',
      },
      {
        icon: 'ri-heart-pulse-line',
        title: 'Data Jujur (Tanpa Angka Detak Jantung Palsu)',
        desc: 'HP tidak mengukur detak jantung saat berlari. Gunakan cek napas (Talk Test) dan catatan Kondisi Tubuh pasca-lari untuk memantau intensitas dan keselamatan.',
      },
      {
        icon: 'ri-footprint-line',
        title: 'Sensor Langkah & Getaran iPhone',
        desc: 'Mode Walk membaca sensor gerak HP (izinkan di iPhone bila diminta; tampil "--" jika tidak tersedia). Safari iPhone belum mendukung getaran web.',
      },
      {
        icon: 'ri-wifi-off-line',
        title: 'Tetap Jalan Tanpa Internet & Simpan ke Layar Utama',
        desc: 'GPS, timer, dan panduan suara yang sudah diunduh tetap berjalan tanpa sinyal seluler. Tambahkan ke Layar Utama dan cadangkan data berkala agar riwayat tetap aman.',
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
      'Your workouts stay private on your phone — no account, no ads. Follow these 4 quick steps before you run:',
    steps: [
      {
        icon: 'ri-safari-line',
        title: 'Open in Safari (iPhone) or Chrome (Android)',
        desc: 'If opened from Instagram, Threads, or WhatsApp, choose "Open in Safari / Chrome" so GPS, offline audio, and image saving work smoothly.',
      },
      {
        icon: 'ri-map-pin-2-line',
        title: 'GPS Outdoors — or Co-Pilot Mode (No GPS)',
        desc: 'Wait for a green or amber GPS signal outdoors to record your route. For treadmills or when another app records GPS, use Co-Pilot Mode.',
      },
      {
        icon: 'ri-sound-module-line',
        title: 'Set Mode & Conditions Before Starting',
        desc: 'Pick Run, Walk, Run-Walk, Interval, or Tempo. You can also tag Hot or Tired before starting to give your pace zone extra breathing room.',
      },
      {
        icon: 'ri-lock-2-line',
        title: 'Wear Earbuds & Keep Screen Open',
        desc: 'Avoid the power button while recording GPS. The screen dims black and locks touch after 15s (hold 1s to unlock; hold 1.5s to finish).',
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
      'To keep expectations clear, here are the honest limits of a mobile web app:',
    tips: [
      {
        icon: 'ri-battery-2-charge-line',
        title: 'Browsers Pause GPS When Screen Is Locked',
        desc: 'Pressing the power button (especially on iPhone Safari) pauses GPS. Keep the page open — the dark Screen Lock helps reduce screen power use.',
      },
      {
        icon: 'ri-heart-pulse-line',
        title: 'Honest Data (No Fake Heart Rate)',
        desc: 'A phone cannot measure wrist heart rate. Use Talk Test check-ins and post-run Body Feel tags to track effort and safety honestly.',
      },
      {
        icon: 'ri-footprint-line',
        title: 'Walk Step Sensor & iPhone Vibration',
        desc: 'Walk mode reads your phone motion sensor (allow on iPhone when prompted; shows "--" if unavailable). iOS Safari does not support web vibration.',
      },
      {
        icon: 'ri-wifi-off-line',
        title: 'Works Offline & Add to Home Screen',
        desc: 'GPS, timer, and downloaded voice cues keep working without cellular data. Add PACELINE to your Home Screen and back up your data periodically.',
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
        icon: 'ri-map-pin-2-line',
        title: tr('GPS Outdoors — or Co-Pilot Indoors', 'GPS di Luar — atau Mode Co-Pilot'),
        desc: tr(
          'Wait for a GPS signal outdoors, or tap Co-Pilot Mode to run guided intervals indoors without GPS.',
          'Tunggu sinyal GPS di ruang terbuka, atau pakai Mode Co-Pilot untuk lari terpandu di dalam ruangan tanpa GPS.'
        ),
      },
      {
        icon: 'ri-headphone-line',
        title: tr('Wear Earbuds for Voice Guidance', 'Pakai Earbuds untuk Panduan Suara'),
        desc: tr(
          'Calm Indonesian & English voice cues for distance splits, run-walk phases, and pace checks.',
          'Panduan suara bahasa Indonesia & Inggris untuk jarak, pergantian lari-jalan, dan cek pace.'
        ),
      },
      {
        icon: 'ri-lock-2-line',
        title: tr('Keep Screen Open (Dark Screen Lock)', 'Biarkan Layar Terbuka (Kunci Layar)'),
        desc: tr(
          'Avoid the power button while recording GPS. The screen dims dark and locks touch after 15s.',
          'Hindari tombol power saat merekam GPS. Layar otomatis redup gelap dan terkunci sentuhannya setelah 15 detik.'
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
