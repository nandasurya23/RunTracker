'use client';

import { useState } from 'react';
import { useI18n } from '@/lib/i18n';

export type GlossaryTermKey =
  | 'pace'
  | 'talk_test'
  | 'negative_split'
  | 'spm'
  | 'pace_zone'
  | 'copilot';

const GLOSSARY_ENTRIES: Record<GlossaryTermKey, { en: string; id: string }> = {
  pace: {
    en: 'Pace is minutes per kilometer (min/km). Smaller number = faster (e.g. 6:00/km is faster than 7:30/km).',
    id: 'Pace adalah waktu per kilometer (mnt/km). Angka lebih kecil = lebih cepat (mis. 6:00/km lebih cepat dari 7:30/km).',
  },
  talk_test: {
    en: 'Talk Test gauges effort without a heart rate watch: Easy = full sentences, Moderate = short phrases, Hard = few words.',
    id: 'Talk Test mengukur intensitas tanpa sensor detak jantung: Santai = bisa kalimat penuh, Sedang = frase pendek, Berat = terputus-putus.',
  },
  negative_split: {
    en: 'Negative Split means running the second half faster than the first half — a sign of smart energy pacing.',
    id: 'Negative Split berarti paruh kedua larimu lebih cepat dari paruh pertama — tanda pengaturan tenaga yang matang.',
  },
  spm: {
    en: 'SPM (Steps Per Minute) is your step rhythm. Light, quick steps help reduce heavy impact; no single number fits everyone.',
    id: 'SPM (Langkah Per Menit) adalah irama langkah. Langkah ringan & teratur membantu mengurangi benturan; angka ideal tiap pelari berbeda.',
  },
  pace_zone: {
    en: 'Pace Zone alerts you by voice if you drift too fast or too slow outside your chosen pace range.',
    id: 'Zona Pace memberi panduan suara jika larimu terlalu cepat atau terlalu pelan di luar rentang pace pilihanmu.',
  },
  copilot: {
    en: 'Co-Pilot runs audio coaching & interval timers without GPS — ideal for treadmills or alongside a sportwatch/Strava.',
    id: 'Co-Pilot menjalankan pelatih suara & timer interval tanpa GPS — ideal untuk treadmill atau mendampingi jam olahraga/Strava.',
  },
};

interface GlossaryHintProps {
  term: GlossaryTermKey;
  hidden?: boolean;
}

export function GlossaryHint({ term, hidden }: GlossaryHintProps) {
  const { tr } = useI18n();
  const [open, setOpen] = useState(false);

  if (hidden) return null;
  const entry = GLOSSARY_ENTRIES[term];

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={tr('What does this mean?', 'Apa artinya ini?')}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        style={{
          border: '1px solid currentColor',
          background: 'transparent',
          color: 'var(--color-text-muted)',
          borderRadius: '999px',
          width: 18,
          height: 18,
          fontSize: 11,
          lineHeight: 1,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          padding: 0,
          opacity: open ? 1 : 0.72,
        }}
      >
        ?
      </button>
      {open && (
        <span
          role="note"
          style={{
            display: 'block',
            fontSize: 12,
            lineHeight: 1.4,
            color: 'var(--color-text-secondary)',
            fontWeight: 400,
            textTransform: 'none',
            letterSpacing: 'normal',
            marginTop: 4,
          }}
        >
          {tr(entry.en, entry.id)}
        </span>
      )}
    </span>
  );
}
