'use client';

import { useState } from 'react';
import { BrandLogo } from '@/components/BrandLogo';
import { useI18n, type AppLang } from '@/lib/i18n';

type GuideLang = AppLang;
type GuideTab = 'start' | 'features' | 'tips';

interface WelcomeGuideModalProps {
  open: boolean;
  onClose: () => void;
}

interface GuideCardItem {
  icon: string;
  title: string;
  desc: string;
}

interface GuideCopy {
  tagline: string;
  closeLabel: string;
  tabStart: string;
  tabFeatures: string;
  tabTips: string;
  intro: string;
  steps: ReadonlyArray<GuideCardItem>;
  coachSectionTitle: string;
  coachFeatures: ReadonlyArray<GuideCardItem>;
  modesSectionTitle: string;
  modesFeatures: ReadonlyArray<GuideCardItem>;
  tipsIntro: string;
  tips: ReadonlyArray<GuideCardItem>;
  cta: string;
}

const COPY: Record<GuideLang, GuideCopy> = {
  id: {
    tagline: 'Teman lari & audio coach simpel cukup pakai HP',
    closeLabel: 'Tutup panduan',
    tabStart: 'Mulai',
    tabFeatures: 'Fitur',
    tabTips: 'Penting',
    intro:
      'Semua data lari tersimpan pribadi di HP kamu — tanpa akun, tanpa iklan. Ikuti 5 langkah ini supaya perekaman GPS & Audio Coach akurat:',
    steps: [
      {
        icon: 'ri-safari-line',
        title: 'Buka di Safari (iPhone) atau Chrome (Android)',
        desc: 'Jika membuka dari link IG/Threads/WA, ketuk menu titik tiga lalu pilih "Open in Safari / Chrome" agar izin GPS, audio, dan simpan Story berjalan normal.',
      },
      {
        icon: 'ri-map-pin-2-line',
        title: 'Tunggu Sinyal GPS di Ruang Terbuka',
        desc: 'Izinkan Lokasi Akurat (Precise Location) dan tunggu di luar ruangan sampai ikon sinyal kanan atas berwarna hijau atau kuning sebelum menekan MULAI.',
      },
      {
        icon: 'ri-sound-module-line',
        title: 'Pilih Mode & Atur Audio Coach Sebelum Start',
        desc: 'Pilih mode (Run, Walk, Run-Walk, Interval, atau Tempo) di layar utama. Untuk mengatur Voice Coach ID/EN, Target/Halfway, Zona Pace, atau Metronom, buka tab Pengaturan.',
      },
      {
        icon: 'ri-lock-2-line',
        title: 'Biarkan Layar Terbuka — Pakai OLED Touch Lock',
        desc: 'Jangan matikan layar pakai tombol power saat berlari. Setelah 15 detik tidak disentuh, layar otomatis meredup hitam & terkunci sentuhannya (tahan 1 detik untuk buka; tahan tombol TAHAN 1,5 detik untuk selesai).',
      },
      {
        icon: 'ri-headphone-line',
        title: 'Nyalakan Volume / Pakai Earbuds',
        desc: 'Suara panduan wanita ID/EN, nada peringatan pace, dan metronom akan terdengar otomatis tanpa perlu melihat layar. Ketuk ikon speaker di kartu Jarak kapan saja untuk dengar status live.',
      },
    ],
    coachSectionTitle: 'Audio Coach & Fitur Sportwatch',
    coachFeatures: [
      {
        icon: 'ri-mic-line',
        title: 'Voice Coach Neural Offline (ID & EN)',
        desc: 'Buka Pengaturan → Audio untuk pilih bahasa suara (Otomatis / ID / EN), gaya (Nada saja ramah musik, Coach, atau Race+ETA), serta frekuensi laporan tiap 500m, 1 KM, atau 2 KM.',
      },
      {
        icon: 'ri-pulse-line',
        title: 'Metronom Kadensi (165–180 SPM)',
        desc: 'Aktifkan di Pengaturan → Audio untuk ketukan ritme langkah lembut (mode 20 detik tiap 1 KM atau menyala terus) guna menjaga postur lari dan mencegah langkah kepanjangan.',
      },
      {
        icon: 'ri-flag-2-line',
        title: 'Target Lari, Halfway 50% & Live ETA',
        desc: 'Atur target Jarak atau Waktu di Pengaturan → Latihan. Dapatkan alarm putar balik di 50% (Halfway), aba-aba 200m terakhir, serta estimasi waktu finish live di layar & suara.',
      },
      {
        icon: 'ri-shield-check-line',
        title: 'Zona Pace (Run), Virtual Pacer & Minum',
        desc: 'Di Pengaturan → Latihan, aktifkan Zona Pace (Easy/Steady/Fast) agar suara mengingatkan bila lari terlalu cepat atau pelan di mode Run. Tersedia juga Virtual Pacer & pengingat minum/gel berkala.',
      },
    ],
    modesSectionTitle: 'Mode Latihan, Rute & Riwayat',
    modesFeatures: [
      {
        icon: 'ri-run-line',
        title: '5 Mode Latihan (Termasuk Interval Jarak)',
        desc: 'Run, Walk (sensor langkah nyata), Run-Walk + Cool Down, Interval berbasis Waktu (1m/1m–3m/2m) atau Jarak (400m/200m, 800m/400m, 1K/400m), serta Tempo Run dengan zona pace ±15 detik/km.',
      },
      {
        icon: 'ri-line-chart-line',
        title: 'Split 1 KM, Tombol LAP & Grafik Pace',
        desc: 'Auto split 1 KM, tombol LAP manual saat merekam untuk latihan track, grafik Pace Curve, badge Negative Split, dan sorotan Best KM.',
      },
      {
        icon: 'ri-route-line',
        title: 'Gambar Rute, Import/Export GPX & Story Studio',
        desc: 'Buat jalur lari sendiri di tab Rute (dengan pin KM, opsi snap jalan & bagikan link), export/import file GPX 1.1, serta buat Story dari foto galerimu dengan 8 gaya kartu & stiker transparan.',
      },
      {
        icon: 'ri-trophy-line',
        title: 'Dashboard Mingguan, PR Otomatis & Backup JSON',
        desc: 'Pantau jarak mingguan, streak, dan rekor PR (1K/5K/10K/Terjauh) di tab Aktivitas. Lakukan Backup/Restore file JSON di Pengaturan → Tampilan kapan saja.',
      },
    ],
    tipsIntro:
      'Agar tidak salah ekspektasi, berikut perilaku dan batasan jujur aplikasi web (PWA) di smartphone:',
    tips: [
      {
        icon: 'ri-battery-2-charge-line',
        title: 'Browser Tidak Menjamin GPS Saat Layar Mati',
        desc: 'Khususnya di iPhone Safari, mengunci HP dengan tombol power akan menjeda GPS. Biarkan halaman tetap terbuka — Screen Wake Lock dan OLED Touch Lock otomatis membantu menjaga layar tetap hidup & hemat daya.',
      },
      {
        icon: 'ri-heart-pulse-line',
        title: 'Tanpa Klaim Detak Jantung (BPM) Palsu',
        desc: 'HP di tangan/saku tidak bisa mengukur detak jantung secara nyata. Gunakan Cek Napas (Talk Test) dan penanda rasa usaha (Santai / Sedang / Berat) setelah lari untuk memantau intensitas dengan jujur.',
      },
      {
        icon: 'ri-footprint-line',
        title: 'Sensor Langkah Walk & Getaran di iPhone',
        desc: 'Mode Walk menghitung langkah dari sensor gerak HP (ketuk "Aktifkan Langkah" di iPhone bila diminta; tampil "--" jika sensor tidak tersedia). Safari iPhone tidak mendukung getaran (Vibration API).',
      },
      {
        icon: 'ri-wifi-off-line',
        title: 'Tahan Offline & Penyimpanan Lokal Perangkat',
        desc: 'Saat sinyal internet putus, GPS, metrik, garis rute, dan Audio Coach tetap bekerja offline (hanya latar tile peta baru yang butuh internet). Data tersimpan di browser HP — backup JSON secara berkala agar aman bila cache browser dihapus.',
      },
    ],
    cta: 'Oke, Siap Lari!',
  },
  en: {
    tagline: 'Simple phone-only running tracker & audio coach',
    closeLabel: 'Close guide',
    tabStart: 'Start',
    tabFeatures: 'Features',
    tabTips: 'Good to Know',
    intro:
      'All workout data stays private on your phone — no account, no ads. Follow these 5 steps for accurate GPS & Audio Coaching:',
    steps: [
      {
        icon: 'ri-safari-line',
        title: 'Open in Safari (iPhone) or Chrome (Android)',
        desc: 'If opened from IG/Threads/WhatsApp, tap ⋯ and choose "Open in Safari / Chrome" so GPS, audio, and Story downloads work reliably.',
      },
      {
        icon: 'ri-map-pin-2-line',
        title: 'Wait for GPS Lock Outdoors',
        desc: 'Allow Precise Location and wait outside until the top-right signal icon turns green or amber before tapping START.',
      },
      {
        icon: 'ri-sound-module-line',
        title: 'Pick Your Mode & Audio Coach Setup First',
        desc: 'Choose Run, Walk, Run-Walk, Interval, or Tempo on the main screen. Configure ID/EN Voice Coach, Goals/Halfway, Pace Guardrail, or Metronome in the Settings tab.',
      },
      {
        icon: 'ri-lock-2-line',
        title: 'Keep the Screen Open — Use OLED Touch Lock',
        desc: 'Avoid locking your phone with the power button. After 15s of inactivity while recording, the screen dims black & locks touch automatically (hold 1s to unlock; hold HOLD for 1.5s to finish).',
      },
      {
        icon: 'ri-headphone-line',
        title: 'Turn Up Volume or Wear Earbuds',
        desc: 'Female neural voice cues, pace alerts, and cadence ticks play hands-free. Tap the speaker icon on the Distance card anytime for an instant live readout.',
      },
    ],
    coachSectionTitle: 'Audio Coach & Sportwatch Tools',
    coachFeatures: [
      {
        icon: 'ri-mic-line',
        title: 'Offline Neural Voice Coach (ID & EN)',
        desc: 'Go to Settings → Audio to pick voice language (Auto / ID / EN), style (Chime-only for music, Coach, or Race+ETA), and split frequency (500m, 1 KM, or 2 KM).',
      },
      {
        icon: 'ri-pulse-line',
        title: 'Cadence Metronome (165–180 SPM)',
        desc: 'Enable in Settings → Audio for a soft woodblock rhythm tick (20s every 1 KM or Always On) to prevent overstriding and hold running form without extra sensors.',
      },
      {
        icon: 'ri-flag-2-line',
        title: 'Workout Goals, Halfway 50% & Live ETA',
        desc: 'Set a Distance or Time goal in Settings → Workout for a 50% turnaround cue, final 200m kick alert, and live predicted finish time on screen & audio.',
      },
      {
        icon: 'ri-shield-check-line',
        title: 'Pace Guardrail (Run), Virtual Pacer & Hydration',
        desc: 'In Settings → Workout, set a target pace band (Easy/Steady/Fast) for too-fast/too-slow alerts during Run mode, plus Virtual Pacer and drink/gel reminders.',
      },
    ],
    modesSectionTitle: 'Modes, Routes & History',
    modesFeatures: [
      {
        icon: 'ri-run-line',
        title: '5 Workout Modes (Including Distance Intervals)',
        desc: 'Run, Walk (real motion steps), Run-Walk + Cool Down, Time or Distance Intervals (400m/200m, 800m/400m, 1K/400m), and Tempo Run with ±15s/km pace zone alerts.',
      },
      {
        icon: 'ri-line-chart-line',
        title: '1 KM Splits, Manual LAP & Pace Curve',
        desc: 'Automatic 1 KM splits, manual LAP button while recording for track reps, Pace Curve chart, Negative Split verdict, and Best KM highlight.',
      },
      {
        icon: 'ri-route-line',
        title: 'Custom Route Builder, GPX & Story Studio',
        desc: 'Draw routes in the Route tab (with KM pins, optional road snap & link sharing), import/export GPX 1.1, and create photo Stories with 8 card styles & transparent stickers.',
      },
      {
        icon: 'ri-trophy-line',
        title: 'Weekly Dashboard, Auto PRs & JSON Backup',
        desc: 'View weekly mileage, streaks, and auto PRs (1K/5K/10K/Longest) in Activity. Export or restore a JSON backup anytime in Settings → Display.',
      },
    ],
    tipsIntro:
      'To keep expectations clear, here are the real-world behaviors and platform limits of a mobile web app (PWA):',
    tips: [
      {
        icon: 'ri-battery-2-charge-line',
        title: 'Browsers Pause GPS When Screen Is Locked',
        desc: 'Especially on iPhone Safari, pressing the power button suspends GPS tracking. Keep PACELINE open — Screen Wake Lock and OLED Touch Lock keep GPS alive while saving battery.',
      },
      {
        icon: 'ri-heart-pulse-line',
        title: '100% Honest Data (No Fake BPM)',
        desc: 'A phone cannot measure your wrist heart rate. Use Talk Test breathing check-ins and the post-run Effort tag (Easy / Moderate / Hard) to track intensity honestly.',
      },
      {
        icon: 'ri-footprint-line',
        title: 'Walk Step Sensor & iPhone Vibration Limits',
        desc: 'Walk mode counts real steps from your motion sensor (tap "Enable Steps" on iPhone; shows "--" if unavailable). iOS Safari does not support Vibration API haptics.',
      },
      {
        icon: 'ri-wifi-off-line',
        title: 'Offline-Ready & Device-Local Storage',
        desc: 'If mobile data drops mid-run, GPS, metrics, route line, and Audio Coach keep working offline (only new map tiles need internet). Data lives in your browser — save a JSON backup periodically.',
      },
    ],
    cta: "Got It, Let's Run!",
  },
};

export function WelcomeGuideModal({ open, onClose }: WelcomeGuideModalProps) {
  const { lang } = useI18n();
  const [tab, setTab] = useState<GuideTab>('start');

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
              <h3 className="guide-section-title">{t.coachSectionTitle}</h3>
              <div className="guide-list">
                {t.coachFeatures.map((feat) => (
                  <div key={feat.title} className="guide-feature-card">
                    <div className="guide-item-title">
                      <i className={feat.icon} aria-hidden="true" />
                      <span>{feat.title}</span>
                    </div>
                    <p className="guide-item-desc">{feat.desc}</p>
                  </div>
                ))}
              </div>

              <h3 className="guide-section-title">{t.modesSectionTitle}</h3>
              <div className="guide-list">
                {t.modesFeatures.map((feat) => (
                  <div key={feat.title} className="guide-feature-card">
                    <div className="guide-item-title">
                      <i className={feat.icon} aria-hidden="true" />
                      <span>{feat.title}</span>
                    </div>
                    <p className="guide-item-desc">{feat.desc}</p>
                  </div>
                ))}
              </div>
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
