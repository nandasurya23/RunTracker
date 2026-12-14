'use client';

import { useEffect, useRef, useState } from 'react';
import { NumericStepperInput } from '@/components/NumericStepperInput';
import {
  MAX_BACKUP_BYTES,
  downloadBackupJson,
  parseAndValidateBackupJson,
} from '@/lib/backup-manager';
import { loadShoes, saveShoes } from '@/lib/shoe-tracker';
import { loadSavedCustomRoutes, saveCustomRoute } from '@/lib/route-builder-codec';
import { useI18n } from '@/lib/i18n';
import {
  METRONOME_PACE_PRESETS,
  suggestCadenceSpmForPace,
} from '@/engines/cadence-metronome';
import {
  PACE_GUARDRAIL_PRESETS,
  calibratePaceZonesFrom5k,
  computeStrategyTargetPaceForKm,
} from '@/engines/sportwatch-coach';
import { formatPaceShort } from '@/lib/formatters';
import type { WorkoutManager, WorkoutSnapshot } from '@/engines/workout-manager';

export type SettingsTab = 'audio' | 'workout' | 'display';

interface FeedbackSettingsSheetProps {
  open: boolean;
  initialTab?: SettingsTab;
  onClose: () => void;
  snap: WorkoutSnapshot;
  manager: WorkoutManager;
}

export function FeedbackSettingsSheet({
  open,
  initialTab = 'audio',
  onClose,
  snap,
  manager,
}: FeedbackSettingsSheetProps) {
  const { lang, tr } = useI18n();
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [calib5kMin, setCalib5kMin] = useState<number>(30);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [diagTapCount, setDiagTapCount] = useState<number>(0);
  const [showDiagnostics, setShowDiagnostics] = useState<boolean>(false);
  const [offlinePack, setOfflinePack] = useState<{
    lang: 'id' | 'en';
    cachedCount: number;
    totalCount: number;
    ready: boolean;
    supported: boolean;
  } | null>(null);
  const [downloadingPack, setDownloadingPack] = useState<boolean>(false);
  const [downloadProgress, setDownloadProgress] = useState<{ done: number; total: number } | null>(null);
  const [packError, setPackError] = useState<string | null>(null);

  const voiceLanguagePref = snap.feedbackPreferences.voiceLanguage ?? 'auto';
  const resolvedVoiceLang: 'id' | 'en' =
    voiceLanguagePref === 'id' || voiceLanguagePref === 'en' ? voiceLanguagePref : lang;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setPackError(null);
    void manager.getOfflineVoicePackStatus(resolvedVoiceLang).then((status) => {
      if (!cancelled) setOfflinePack(status);
    });
    return () => {
      cancelled = true;
    };
  }, [open, resolvedVoiceLang, manager]);

  if (!open) return null;
  const {
    audioEnabled,
    voiceEnabled,
    hapticEnabled,
    voiceLanguage = 'auto',
    coachStyle = 'standard',
    splitCueMeters = 1000,
    twsMode = 'with_music',
    coachVolume = 'normal',
  } = snap.feedbackPreferences;
  const caps = snap.feedbackCapabilities;
  const uiPrefs = snap.uiPreferences;
  const pacer = snap.virtualPacer;
  const hydration = snap.hydrationAlert;
  const guardrail = snap.paceGuardrail;
  const goal = snap.workoutGoal;
  const metronome = snap.metronome;
  const pacerMin = Math.floor(pacer.targetPaceSecPerKm / 60);
  const pacerSec = pacer.targetPaceSecPerKm % 60;
  const voiceAvailable = caps.audioSupported || caps.speechSupported;

  const handleRestoreFile = (file: File) => {
    setBackupMsg(null);
    if (file.size > MAX_BACKUP_BYTES) {
      setBackupMsg(tr('Backup file is too large (max 15 MB).', 'File cadangan terlalu besar (maks 15 MB).'));
      return;
    }
    file
      .text()
      .then(async (raw) => {
        const res = parseAndValidateBackupJson(raw);
        if (!res.ok || !res.activities) {
          setBackupMsg(res.error || tr('Invalid backup file.', 'File cadangan tidak valid.'));
          return;
        }
        const restored = await manager.restoreActivitiesFromBackup(res.activities);
        if (restored < 0) {
          setBackupMsg(
            tr(
              'Failed to save restored activities (local storage full or unavailable).',
              'Gagal menyimpan aktivitas (penyimpanan lokal penuh atau tidak tersedia).'
            )
          );
          return;
        }
        if (Array.isArray(res.shoes) && res.shoes.length > 0) {
          const existing = loadShoes();
          const byId = new Map(existing.map((s) => [s.id, s]));
          for (const sh of res.shoes) byId.set(sh.id, sh);
          saveShoes(Array.from(byId.values()));
        }
        if (Array.isArray(res.customRoutes) && res.customRoutes.length > 0) {
          const existingRoutes = loadSavedCustomRoutes();
          const existingIds = new Set(existingRoutes.map((r) => r.id));
          for (const rt of res.customRoutes) {
            if (!existingIds.has(rt.id) && Array.isArray(rt.points) && rt.points.length >= 2) {
              saveCustomRoute(rt.name, rt.points);
            }
          }
        }
        const skippedNote =
          res.skippedCount && res.skippedCount > 0
            ? ` (${res.skippedCount} ${tr('invalid skipped', 'tidak valid dilewati')})`
            : '';
        setBackupMsg(
          tr(
            `Restored ${restored} ${restored === 1 ? 'activity' : 'activities'}${skippedNote}.`,
            `${restored} aktivitas berhasil dipulihkan${skippedNote}.`
          )
        );
      })
      .catch(() =>
        setBackupMsg(tr('Could not read backup file.', 'Gagal membaca file cadangan.'))
      );
  };

  return (
    <div
      className="bottom-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bottom-sheet-card">
        <div className="sheet-grabber" aria-hidden="true" />

        <div className="sheet-header">
          <h2 id="settings-title" className="sheet-title">
            {tr('Settings', 'Pengaturan')}
          </h2>
          <button type="button" className="icon-btn icon-btn-sm" aria-label={tr('Close settings', 'Tutup pengaturan')} onClick={onClose}>
            <i className="ri-close-line" aria-hidden="true" />
          </button>
        </div>

        <div className="segmented-tabs" role="tablist" aria-label="Settings sections">
          <button
            type="button"
            role="tab"
            className="segmented-tab"
            aria-selected={tab === 'audio'}
            onClick={() => setTab('audio')}
          >
            <i className="ri-volume-up-line" aria-hidden="true" />
            <span>{tr('Audio', 'Audio')}</span>
          </button>
          <button
            type="button"
            role="tab"
            className="segmented-tab"
            aria-selected={tab === 'workout'}
            onClick={() => setTab('workout')}
          >
            <i className="ri-run-line" aria-hidden="true" />
            <span>{tr('Workout', 'Latihan')}</span>
          </button>
          <button
            type="button"
            role="tab"
            className="segmented-tab"
            aria-selected={tab === 'display'}
            onClick={() => setTab('display')}
          >
            <i className="ri-sliders-line" aria-hidden="true" />
            <span>{tr('Display', 'Tampilan')}</span>
          </button>
        </div>

        <div className="settings-panel" role="tabpanel">
          {tab === 'audio' && (
            <>
              <div className="settings-group">
                <p className="settings-group-label">{tr('Coach & Cues', 'Panduan & Suara')}</p>
                <div className="settings-list-group">
                  <label className="setting-item" htmlFor="toggle-audio">
                    <div className="setting-row-left">
                      <span className="setting-icon-inline" aria-hidden="true">
                        <i className="ri-volume-up-line" />
                      </span>
                      <div className="setting-copy">
                        <div className="setting-title">{tr('Sound Cues', 'Bunyi Notifikasi')}</div>
                        <div className="setting-desc">
                          {caps.audioSupported
                            ? tr('Beeps on start, 1 KM split, and finish.', 'Bunyi beep saat mulai, tiap 1 KM, dan selesai.')
                            : tr('Unsupported in this browser.', 'Tidak didukung browser ini.')}
                        </div>
                      </div>
                    </div>
                    <input
                      id="toggle-audio"
                      type="checkbox"
                      className="switch-input"
                      checked={audioEnabled}
                      disabled={!caps.audioSupported}
                      onChange={(e) => void manager.updateFeedbackPreferences({ audioEnabled: e.target.checked })}
                    />
                  </label>

                  <div className="setting-item-block">
                    <label className="setting-item" htmlFor="toggle-voice">
                      <div className="setting-row-left">
                        <span className="setting-icon-inline" aria-hidden="true">
                          <i className="ri-mic-line" />
                        </span>
                        <div className="setting-copy">
                          <div className="setting-title">{tr('Voice Coach (ID/EN)', 'Panduan Suara (ID/EN)')}</div>
                          <div className="setting-desc">
                            {!voiceAvailable
                              ? tr('Unsupported in this browser.', 'Tidak didukung browser ini.')
                              : voiceEnabled && coachStyle === 'chime_only'
                                ? tr('Chime-only style is active — spoken voice is muted.', 'Gaya Nada aktif — suara ucapan dibisukan.')
                                : tr('Offline spoken guidance for splits, intervals, finish ETA & alerts.', 'Panduan suara offline untuk jarak, interval, estimasi finis & pengingat.')}
                          </div>
                        </div>
                      </div>
                      <input
                        id="toggle-voice"
                        type="checkbox"
                        className="switch-input"
                        checked={voiceEnabled}
                        disabled={!voiceAvailable}
                        onChange={(e) => void manager.updateFeedbackPreferences({ voiceEnabled: e.target.checked })}
                      />
                    </label>
                    {voiceEnabled && voiceAvailable && (
                      <div className="setting-inline-stack">
                        <div className="setting-control-row" role="group" aria-label="Voice Coach language">
                          <span className="setting-inline-label">{tr('Voice Language', 'Bahasa Suara')}</span>
                          <div className="setting-segment-grid">
                            {(['auto', 'id', 'en'] as const).map((vl) => (
                              <button
                                key={vl}
                                type="button"
                                className="setting-pill-btn"
                                aria-pressed={voiceLanguage === vl}
                                onClick={() => void manager.updateFeedbackPreferences({ voiceLanguage: vl })}
                              >
                                {vl === 'auto' ? tr('Auto', 'Otomatis') : vl.toUpperCase()}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="setting-control-row" role="group" aria-label="Audio Coach style">
                          <span className="setting-inline-label">{tr('Coach Style', 'Gaya Panduan')}</span>
                          <div className="setting-segment-grid">
                            {(
                              [
                                ['chime_only', tr('Chime', 'Nada')],
                                ['effort_only', tr('Effort', 'Santai')],
                                ['standard', tr('Coach', 'Coach')],
                                ['race', tr('Race+ETA', 'Race+ETA')],
                              ] as const
                            ).map(([st, label]) => (
                              <button
                                key={st}
                                type="button"
                                className="setting-pill-btn"
                                aria-pressed={coachStyle === st}
                                onClick={() => void manager.updateFeedbackPreferences({ coachStyle: st })}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                          {coachStyle === 'effort_only' && (
                            <span className="setting-desc">
                              {tr(
                                'No pace numbers spoken — only distance, phase transitions & breath checks.',
                                'Tanpa angka pace di suara — hanya jarak, pergantian fase & cek napas.'
                              )}
                            </span>
                          )}
                        </div>
                        <div className="setting-control-row" role="group" aria-label="Split announcement interval">
                          <span className="setting-inline-label">{tr('Split Interval', 'Frekuensi Laporan')}</span>
                          <div className="setting-segment-grid">
                            {([500, 1000, 2000] as const).map((dist) => (
                              <button
                                key={dist}
                                type="button"
                                className="setting-pill-btn"
                                aria-pressed={splitCueMeters === dist}
                                onClick={() => void manager.updateFeedbackPreferences({ splitCueMeters: dist })}
                              >
                                {dist === 500 ? '500m' : dist === 1000 ? '1 KM' : '2 KM'}
                              </button>
                            ))}
                          </div>
                        </div>
                        {offlinePack?.supported && (
                          <div className="setting-control-row">
                            <span className="setting-inline-label">{tr('Offline Voice Pack', 'Paket Suara Offline')}</span>
                            {offlinePack.ready ? (
                              <span className="setting-desc tabular-nums">
                                <i className="ri-checkbox-circle-line" aria-hidden="true" />{' '}
                                {tr(
                                  `Voice ${resolvedVoiceLang.toUpperCase()} ready (${offlinePack.cachedCount}/${offlinePack.totalCount})`,
                                  `Suara ${resolvedVoiceLang.toUpperCase()} siap offline (${offlinePack.cachedCount}/${offlinePack.totalCount})`
                                )}
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="setting-pill-btn tabular-nums"
                                disabled={downloadingPack}
                                onClick={() => {
                                  setDownloadingPack(true);
                                  setPackError(null);
                                  setDownloadProgress({ done: 0, total: offlinePack.totalCount || 78 });
                                  void manager
                                    .downloadOfflineVoicePack(resolvedVoiceLang, (done, total) => {
                                      setDownloadProgress({ done, total });
                                    })
                                    .then((res) => {
                                      setOfflinePack(res);
                                      if (!res.ready) {
                                        setPackError(
                                          tr(
                                            `Cached ${res.cachedCount}/${res.totalCount} clips. Connect to internet to finish.`,
                                            `Tersimpan ${res.cachedCount}/${res.totalCount} klip. Sambungkan internet untuk melengkapi.`
                                          )
                                        );
                                      }
                                    })
                                    .finally(() => {
                                      setDownloadingPack(false);
                                      setDownloadProgress(null);
                                    });
                                }}
                              >
                                <i className="ri-download-cloud-2-line" aria-hidden="true" />{' '}
                                {downloadingPack && downloadProgress
                                  ? tr(
                                      `Downloading ${downloadProgress.done}/${downloadProgress.total}...`,
                                      `Mengunduh ${downloadProgress.done}/${downloadProgress.total}...`
                                    )
                                  : tr(
                                      `Download ${resolvedVoiceLang.toUpperCase()} Voice (~1 MB)`,
                                      `Unduh Suara ${resolvedVoiceLang.toUpperCase()} (~1 MB)`
                                    )}
                              </button>
                            )}
                          </div>
                        )}
                        {packError && <div className="setting-desc">{packError}</div>}
                      </div>
                    )}
                  </div>

                  <div className="setting-item-block">
                    <div className="setting-row-left">
                      <span className="setting-icon-inline" aria-hidden="true">
                        <i className="ri-headphone-line" />
                      </span>
                      <div className="setting-copy">
                        <div className="setting-title">{tr('Earbuds & TWS Mode', 'Mode TWS & Earbuds')}</div>
                        <div className="setting-desc">
                          {twsMode === 'hands_free'
                            ? tr(
                                'Play/Pause = Pause/Resume · Next = Live Status · Prev = Manual Lap. Pauses other music apps while active.',
                                'Play/Pause = Jeda/Lanjut · Next = Cek Status · Prev = Lap Manual. Akan menjeda musik lain selama aktif.'
                              )
                            : tr(
                                'Coach cues play alongside Spotify/music; earbud buttons keep controlling your music.',
                                'Suara coach jalan bareng Spotify/musik; tombol TWS tetap mengontrol lagu.'
                              )}
                        </div>
                      </div>
                    </div>
                    <div className="setting-segment-grid-2" role="group" aria-label={tr('Earbuds mode', 'Mode TWS')}>
                      <button
                        type="button"
                        className="setting-pill-btn"
                        aria-pressed={twsMode === 'with_music'}
                        onClick={() => void manager.updateFeedbackPreferences({ twsMode: 'with_music' })}
                      >
                        {tr('With Music', 'Bareng Musik')}
                      </button>
                      <button
                        type="button"
                        className="setting-pill-btn"
                        aria-pressed={twsMode === 'hands_free'}
                        onClick={() => void manager.updateFeedbackPreferences({ twsMode: 'hands_free' })}
                      >
                        {tr('Earbuds Control', 'Kontrol TWS')}
                      </button>
                    </div>
                  </div>

                  <div className="setting-item-block">
                    <div className="setting-row-left">
                      <span className="setting-icon-inline" aria-hidden="true">
                        <i className="ri-volume-vibrate-line" />
                      </span>
                      <div className="setting-copy">
                        <div className="setting-title">{tr('Coach Voice Volume', 'Volume Suara Coach')}</div>
                        <div className="setting-desc">
                          {tr(
                            'Use Boosted so spoken cues stay clear over upbeat music or street noise.',
                            'Pilih Lantang agar suara panduan tetap jelas di atas musik atau bising jalanan.'
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="setting-segment-grid-2" role="group" aria-label={tr('Coach voice volume', 'Volume suara coach')}>
                      <button
                        type="button"
                        className="setting-pill-btn"
                        aria-pressed={coachVolume === 'normal'}
                        onClick={() => void manager.updateFeedbackPreferences({ coachVolume: 'normal' })}
                      >
                        {tr('Normal', 'Normal')}
                      </button>
                      <button
                        type="button"
                        className="setting-pill-btn"
                        aria-pressed={coachVolume === 'boost'}
                        onClick={() => void manager.updateFeedbackPreferences({ coachVolume: 'boost' })}
                      >
                        {tr('Boosted', 'Lantang')}
                      </button>
                    </div>
                  </div>

                  <div className="setting-item-block">
                    <label className="setting-item" htmlFor="toggle-metronome">
                      <div className="setting-row-left">
                        <span className="setting-icon-inline" aria-hidden="true">
                          <i className="ri-pulse-line" />
                        </span>
                        <div className="setting-copy">
                          <div className="setting-title">{tr('Step Metronome', 'Metronom Langkah')}</div>
                          <div className="setting-desc">
                            {tr('Gentle rhythm tick to help keep a steady running cadence.', 'Ketukan irama lembut untuk membantu menjaga ritme langkahmu.')}
                          </div>
                        </div>
                      </div>
                      <input
                        id="toggle-metronome"
                        type="checkbox"
                        className="switch-input"
                        checked={metronome.enabled}
                        disabled={!caps.audioSupported}
                        onChange={(e) => void manager.updateMetronome({ enabled: e.target.checked })}
                      />
                    </label>
                    {metronome.enabled && caps.audioSupported && (
                      <div className="setting-inline-stack">
                        <div className="rw-input-pair setting-inline-controls">
                          <span>{tr('Target Steps/Min (SPM)', 'Target Langkah/Menit')}</span>
                          <NumericStepperInput
                            value={metronome.spm}
                            min={140}
                            max={210}
                            step={1}
                            ariaLabel="Target cadence steps per minute"
                            compact
                            onChange={(spm) => void manager.updateMetronome({ spm })}
                          />
                        </div>
                        <div className="setting-pill-row" role="group" aria-label="Pace-matched cadence presets">
                          <span className="setting-inline-label">{tr('Pace', 'Pace')}</span>
                          {METRONOME_PACE_PRESETS.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              className="setting-pill-btn tabular-nums"
                              aria-pressed={metronome.spm === preset.spm}
                              onClick={() => void manager.updateMetronome({ spm: preset.spm })}
                            >
                              {tr(preset.labelEn, preset.labelId)} · {preset.spm}
                            </button>
                          ))}
                        </div>
                        {(() => {
                          const refPace = pacer.enabled
                            ? pacer.targetPaceSecPerKm
                            : guardrail.enabled
                              ? Math.round((guardrail.minPaceSecPerKm + guardrail.maxPaceSecPerKm) / 2)
                              : snap.activityMode === 'tempo'
                                ? snap.tempoConfig.targetPaceSecPerKm
                                : null;
                          if (!refPace) return null;
                          const suggestedSpm = suggestCadenceSpmForPace(refPace);
                          return (
                            <div className="setting-pill-row">
                              <button
                                type="button"
                                className="setting-pill-btn tabular-nums"
                                aria-pressed={metronome.spm === suggestedSpm}
                                onClick={() => void manager.updateMetronome({ spm: suggestedSpm })}
                              >
                                <i className="ri-equalizer-line" aria-hidden="true" />{' '}
                                {tr(
                                  `Match pace ${formatPaceShort(refPace)}/km → ${suggestedSpm} SPM`,
                                  `Sesuaikan pace ${formatPaceShort(refPace)}/km → ${suggestedSpm} SPM`
                                )}
                              </button>
                            </div>
                          );
                        })()}
                        <div className="setting-pill-row" role="group" aria-label="Metronome mode">
                          <span className="setting-inline-label">{tr('Mode', 'Mode')}</span>
                          <button
                            type="button"
                            className="setting-pill-btn tabular-nums"
                            aria-pressed={metronome.mode === 'km_check'}
                            onClick={() => void manager.updateMetronome({ mode: 'km_check' })}
                          >
                            {tr(`${metronome.checkDurationSec}s / KM`, `${metronome.checkDurationSec}d / KM`)}
                          </button>
                          <button
                            type="button"
                            className="setting-pill-btn"
                            aria-pressed={metronome.mode === 'continuous'}
                            onClick={() => void manager.updateMetronome({ mode: 'continuous' })}
                          >
                            {tr('Always On', 'Terus')}
                          </button>
                          <button
                            type="button"
                            className="setting-pill-btn"
                            aria-label={tr('Preview cadence metronome', 'Pratinjau metronom kadensi')}
                            onClick={() => manager.previewMetronome()}
                          >
                            <i className="ri-play-fill" aria-hidden="true" />
                          </button>
                        </div>
                        {metronome.mode === 'km_check' && (
                          <div className="rw-input-pair setting-inline-controls">
                            <span>{tr('Check Duration (Sec)', 'Durasi Cek (Dtk)')}</span>
                            <NumericStepperInput
                              value={metronome.checkDurationSec}
                              min={10}
                              max={60}
                              step={5}
                              ariaLabel="Metronome check duration seconds"
                              compact
                              onChange={(checkDurationSec) =>
                                void manager.updateMetronome({ checkDurationSec })
                              }
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <label className="setting-item" htmlFor="toggle-talk-test">
                    <div className="setting-row-left">
                      <span className="setting-icon-inline" aria-hidden="true">
                        <i className="ri-heart-pulse-line" />
                      </span>
                      <div className="setting-copy">
                        <div className="setting-title">{tr('Talk Test Check-In', 'Cek Napas (Talk Test)')}</div>
                        <div className="setting-desc">{tr('Periodic breathing check to gauge effort.', 'Pengingat berkala untuk cek intensitas napas.')}</div>
                      </div>
                    </div>
                    <input
                      id="toggle-talk-test"
                      type="checkbox"
                      className="switch-input"
                      checked={uiPrefs.talkTestEnabled !== false}
                      onChange={(e) => void manager.updatePreferences({ talkTestEnabled: e.target.checked })}
                    />
                  </label>

                  <label className="setting-item" htmlFor="toggle-haptic">
                    <div className="setting-row-left">
                      <span className="setting-icon-inline" aria-hidden="true">
                        <i className="ri-smartphone-line" />
                      </span>
                      <div className="setting-copy">
                        <div className="setting-title">{tr('Vibration', 'Getaran')}</div>
                        <div className="setting-desc">
                          {caps.vibrationSupported
                            ? tr('Gentle phone buzz on key workout events.', 'Getaran HP saat mulai, split, dan selesai.')
                            : tr('Not supported on iOS Safari.', 'Tidak didukung di Safari iPhone.')}
                        </div>
                      </div>
                    </div>
                    <input
                      id="toggle-haptic"
                      type="checkbox"
                      className="switch-input"
                      checked={caps.vibrationSupported ? hapticEnabled : false}
                      disabled={!caps.vibrationSupported}
                      onChange={(e) => void manager.updatePreferences({ hapticEnabled: e.target.checked })}
                    />
                  </label>
                </div>
              </div>

              <button type="button" className="btn btn-secondary btn-compact" onClick={() => manager.testFeedback()}>
                <i className="ri-volume-up-line" aria-hidden="true" />
                <span>{tr('Test Audio & Voice', 'Tes Audio & Suara')}</span>
              </button>
            </>
          )}

          {tab === 'workout' && (
            <>
              <div className="settings-group">
                <p className="settings-group-label">{tr('Goal, Pace Zone & Pacing', 'Target, Zona Pace & Pacer')}</p>
                <div className="settings-list-group">
                  <div className="setting-item-block">
                    <div className="setting-item">
                      <div className="setting-row-left">
                        <span className="setting-icon-inline" aria-hidden="true">
                          <i className="ri-flag-2-line" />
                        </span>
                        <div className="setting-copy">
                          <div className="setting-title">{tr('Workout Goal & Halfway ETA', 'Target Lari, Halfway & ETA')}</div>
                          <div className="setting-desc">
                            {tr('Live finish predictor, 50% turnaround & final 200m kick.', 'Estimasi waktu finish, alarm putar balik 50% & 200m terakhir.')}
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="setting-inline-stack">
                      <div className="setting-pill-row" role="group" aria-label="Workout goal type">
                        {(
                          [
                            ['none', tr('Off', 'Mati')],
                            ['distance', tr('Distance', 'Jarak')],
                            ['time', tr('Time', 'Waktu')],
                          ] as const
                        ).map(([gType, label]) => (
                          <button
                            key={gType}
                            type="button"
                            className="setting-pill-btn"
                            aria-pressed={goal.type === gType}
                            onClick={() => void manager.updateWorkoutGoal({ type: gType })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      {goal.type === 'distance' && (
                        <>
                          <div className="rw-input-pair setting-inline-controls">
                            <span>{tr('Target (KM)', 'Target (KM)')}</span>
                            <NumericStepperInput
                              value={goal.targetDistanceKm}
                              min={1}
                              max={50}
                              step={0.5}
                              allowDecimal
                              ariaLabel="Target distance km"
                              compact
                              onChange={(km) => void manager.updateWorkoutGoal({ targetDistanceKm: km })}
                            />
                          </div>
                          <div className="setting-pill-row" role="group" aria-label="Race pacing strategy">
                            <span className="setting-inline-label">{tr('Strategy', 'Strategi')}</span>
                            {(
                              [
                                ['none', tr('Off', 'Mati')],
                                ['even', tr('Even', 'Rata')],
                                ['negative_split', 'Neg Split'],
                              ] as const
                            ).map(([strat, label]) => (
                              <button
                                key={strat}
                                type="button"
                                className="setting-pill-btn"
                                aria-pressed={(goal.pacingStrategy ?? 'none') === strat}
                                onClick={() => void manager.updateWorkoutGoal({ pacingStrategy: strat })}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                          {(goal.pacingStrategy ?? 'none') !== 'none' && (
                            <>
                              <div className="rw-input-pair setting-inline-controls">
                                <span>{tr('Finish Time (Min)', 'Target Waktu (Mnt)')}</span>
                                <NumericStepperInput
                                  value={goal.targetFinishMin ?? 30}
                                  min={10}
                                  max={360}
                                  step={1}
                                  ariaLabel="Target finish time minutes"
                                  compact
                                  onChange={(mins) =>
                                    void manager.updateWorkoutGoal({ targetFinishMin: mins })
                                  }
                                />
                              </div>
                              <div className="setting-desc tabular-nums">
                                {(() => {
                                  const strat = goal.pacingStrategy ?? 'even';
                                  const finMin = goal.targetFinishMin ?? 30;
                                  const km1 = computeStrategyTargetPaceForKm(
                                    goal.targetDistanceKm,
                                    finMin,
                                    1,
                                    strat
                                  );
                                  const lastKmNum = Math.max(1, Math.ceil(goal.targetDistanceKm));
                                  const kmLast = computeStrategyTargetPaceForKm(
                                    goal.targetDistanceKm,
                                    finMin,
                                    lastKmNum,
                                    strat
                                  );
                                  return strat === 'negative_split'
                                    ? `KM 1: ${formatPaceShort(km1)}/km → KM ${lastKmNum}: ${formatPaceShort(kmLast)}/km`
                                    : `${tr('Steady target', 'Target rata')}: ${formatPaceShort(km1)}/km`;
                                })()}
                              </div>
                              {guardrail.enabled && (
                                <div className="setting-pill-row">
                                  <span className="setting-desc">
                                    {tr(
                                      'Manual Pace Zone is currently overriding this strategy.',
                                      'Zona Pace manual saat ini menggantikan strategi ini.'
                                    )}
                                  </span>
                                  <button
                                    type="button"
                                    className="setting-pill-btn"
                                    onClick={() => void manager.updatePaceGuardrail({ enabled: false })}
                                  >
                                    {tr('Use Strategy', 'Pakai Strategi')}
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </>
                      )}
                      {goal.type === 'time' && (
                        <div className="rw-input-pair setting-inline-controls">
                          <span>{tr('Target (Min)', 'Target (Mnt)')}</span>
                          <NumericStepperInput
                            value={goal.targetDurationMin}
                            min={5}
                            max={240}
                            step={5}
                            ariaLabel="Target duration minutes"
                            compact
                            onChange={(mins) => void manager.updateWorkoutGoal({ targetDurationMin: mins })}
                          />
                        </div>
                      )}
                      {goal.type !== 'none' && (
                        <label className="setting-subtoggle" htmlFor="toggle-halfway">
                          <span>{tr('Halfway (50%) Turnaround Alert', 'Alarm Putar Balik 50% (Halfway)')}</span>
                          <input
                            id="toggle-halfway"
                            type="checkbox"
                            className="switch-input"
                            checked={goal.halfwayAlert}
                            onChange={(e) => void manager.updateWorkoutGoal({ halfwayAlert: e.target.checked })}
                          />
                        </label>
                      )}
                    </div>
                  </div>

                  <div className="setting-item-block">
                    <label className="setting-item" htmlFor="toggle-pace-guardrail">
                      <div className="setting-row-left">
                        <span className="setting-icon-inline" aria-hidden="true">
                          <i className="ri-shield-check-line" />
                        </span>
                        <div className="setting-copy">
                          <div className="setting-title">{tr('Pace Zone (Run Mode)', 'Zona Pace (Mode Run)')}</div>
                          <div className="setting-desc">
                            {guardrail.enabled
                              ? `${formatPaceShort(guardrail.minPaceSecPerKm)} – ${formatPaceShort(guardrail.maxPaceSecPerKm)} /km`
                              : tr('Voice alert if you run too fast or too slow.', 'Pengingat suara jika lari terlalu cepat atau terlalu pelan.')}
                          </div>
                        </div>
                      </div>
                      <input
                        id="toggle-pace-guardrail"
                        type="checkbox"
                        className="switch-input"
                        checked={guardrail.enabled}
                        onChange={(e) => void manager.updatePaceGuardrail({ enabled: e.target.checked })}
                      />
                    </label>
                    {guardrail.enabled && (
                      <div className="setting-inline-stack">
                        <div className="rw-input-pair setting-inline-controls">
                          <span>{tr('Calibrate 5K (Min)', 'Kalibrasi 5K (Mnt)')}</span>
                          <NumericStepperInput
                            value={calib5kMin}
                            min={15}
                            max={55}
                            step={1}
                            ariaLabel="Recent or target 5K time minutes"
                            compact
                            onChange={setCalib5kMin}
                          />
                        </div>
                        <div className="setting-pill-row" role="group" aria-label="Apply calibrated pace zone">
                          {(() => {
                            const zones = calibratePaceZonesFrom5k(calib5kMin * 60);
                            return (
                              [
                                ['Easy', zones.easy],
                                ['Steady', zones.steady],
                                ['Tempo', zones.tempo],
                              ] as const
                            ).map(([label, band]) => (
                              <button
                                key={label}
                                type="button"
                                className="setting-pill-btn tabular-nums"
                                aria-pressed={
                                  guardrail.minPaceSecPerKm === band.minPaceSecPerKm &&
                                  guardrail.maxPaceSecPerKm === band.maxPaceSecPerKm
                                }
                                onClick={() =>
                                  void manager.updatePaceGuardrail({
                                    minPaceSecPerKm: band.minPaceSecPerKm,
                                    maxPaceSecPerKm: band.maxPaceSecPerKm,
                                  })
                                }
                              >
                                {label} {formatPaceShort(band.minPaceSecPerKm)}
                              </button>
                            ));
                          })()}
                        </div>
                        <div className="setting-pill-row" role="group" aria-label="Pace guardrail presets">
                          {Object.values(PACE_GUARDRAIL_PRESETS).map((pr) => (
                            <button
                              key={pr.id}
                              type="button"
                              className="setting-pill-btn"
                              aria-pressed={
                                guardrail.minPaceSecPerKm === pr.minPaceSecPerKm &&
                                guardrail.maxPaceSecPerKm === pr.maxPaceSecPerKm
                              }
                              onClick={() =>
                                void manager.updatePaceGuardrail({
                                  minPaceSecPerKm: pr.minPaceSecPerKm,
                                  maxPaceSecPerKm: pr.maxPaceSecPerKm,
                                })
                              }
                            >
                              {pr.label}
                            </button>
                          ))}
                        </div>
                        <div className="rw-time-inputs setting-inline-controls">
                          <div className="rw-input-pair">
                            <span>{tr('Fast Min', 'Cepat Mnt')}</span>
                            <NumericStepperInput
                              value={Math.floor(guardrail.minPaceSecPerKm / 60)}
                              min={3}
                              max={12}
                              step={1}
                              ariaLabel="Guardrail fastest pace minutes"
                              compact
                              onChange={(m) =>
                                void manager.updatePaceGuardrail({
                                  minPaceSecPerKm: m * 60 + (guardrail.minPaceSecPerKm % 60),
                                })
                              }
                            />
                          </div>
                          <div className="rw-input-pair">
                            <span>{tr('Fast Sec', 'Cepat Dtk')}</span>
                            <NumericStepperInput
                              value={guardrail.minPaceSecPerKm % 60}
                              min={0}
                              max={55}
                              step={5}
                              ariaLabel="Guardrail fastest pace seconds"
                              compact
                              onChange={(s) =>
                                void manager.updatePaceGuardrail({
                                  minPaceSecPerKm: Math.floor(guardrail.minPaceSecPerKm / 60) * 60 + s,
                                })
                              }
                            />
                          </div>
                        </div>
                        <div className="rw-time-inputs setting-inline-controls">
                          <div className="rw-input-pair">
                            <span>{tr('Slow Min', 'Pelan Mnt')}</span>
                            <NumericStepperInput
                              value={Math.floor(guardrail.maxPaceSecPerKm / 60)}
                              min={4}
                              max={14}
                              step={1}
                              ariaLabel="Guardrail slowest pace minutes"
                              compact
                              onChange={(m) =>
                                void manager.updatePaceGuardrail({
                                  maxPaceSecPerKm: m * 60 + (guardrail.maxPaceSecPerKm % 60),
                                })
                              }
                            />
                          </div>
                          <div className="rw-input-pair">
                            <span>{tr('Slow Sec', 'Pelan Dtk')}</span>
                            <NumericStepperInput
                              value={guardrail.maxPaceSecPerKm % 60}
                              min={0}
                              max={55}
                              step={5}
                              ariaLabel="Guardrail slowest pace seconds"
                              compact
                              onChange={(s) =>
                                void manager.updatePaceGuardrail({
                                  maxPaceSecPerKm: Math.floor(guardrail.maxPaceSecPerKm / 60) * 60 + s,
                                })
                              }
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="setting-item-block">
                    <label className="setting-item" htmlFor="toggle-virtual-pacer">
                      <div className="setting-row-left">
                        <span className="setting-icon-inline" aria-hidden="true">
                          <i className="ri-ghost-line" />
                        </span>
                        <div className="setting-copy">
                          <div className="setting-title">{tr('Virtual Pacer', 'Virtual Pacer')}</div>
                          <div className="setting-desc">{tr('Live ahead/behind gap vs target pace.', 'Selisih jarak di depan/belakang target pace.')}</div>
                        </div>
                      </div>
                      <input
                        id="toggle-virtual-pacer"
                        type="checkbox"
                        className="switch-input"
                        checked={pacer.enabled}
                        onChange={(e) => void manager.updateVirtualPacer({ enabled: e.target.checked })}
                      />
                    </label>
                    {pacer.enabled && (
                      <div className="rw-time-inputs setting-inline-controls">
                        <div className="rw-input-pair">
                          <span>{tr('Min', 'Mnt')}</span>
                          <NumericStepperInput
                            value={pacerMin}
                            min={2}
                            max={11}
                            step={1}
                            ariaLabel="Virtual pacer pace minutes"
                            compact
                            onChange={(m) => void manager.updateVirtualPacer({ targetPaceSecPerKm: m * 60 + pacerSec })}
                          />
                        </div>
                        <div className="rw-input-pair">
                          <span>{tr('Sec', 'Dtk')}</span>
                          <NumericStepperInput
                            value={pacerSec}
                            min={0}
                            max={55}
                            step={5}
                            ariaLabel="Virtual pacer pace seconds"
                            compact
                            onChange={(s) => void manager.updateVirtualPacer({ targetPaceSecPerKm: pacerMin * 60 + s })}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="setting-item-block">
                    <label className="setting-item" htmlFor="toggle-hydration">
                      <div className="setting-row-left">
                        <span className="setting-icon-inline" aria-hidden="true">
                          <i className="ri-drop-line" />
                        </span>
                        <div className="setting-copy">
                          <div className="setting-title">{tr('Hydration & Fuel', 'Pengingat Minum & Gel')}</div>
                          <div className="setting-desc">{tr('Voice reminder to drink or take gel.', 'Alarm suara berkala untuk minum saat long run.')}</div>
                        </div>
                      </div>
                      <input
                        id="toggle-hydration"
                        type="checkbox"
                        className="switch-input"
                        checked={hydration.enabled}
                        onChange={(e) => void manager.updateHydrationAlert({ enabled: e.target.checked })}
                      />
                    </label>
                    {hydration.enabled && (
                      <div className="rw-input-pair setting-inline-controls">
                        <span>{tr('Every (Min)', 'Tiap (Mnt)')}</span>
                        <NumericStepperInput
                          value={hydration.intervalMinutes}
                          min={5}
                          max={60}
                          step={5}
                          ariaLabel="Hydration reminder interval minutes"
                          compact
                          onChange={(mins) => void manager.updateHydrationAlert({ intervalMinutes: mins })}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="settings-group">
                <p className="settings-group-label">{tr('Recording Controls', 'Kontrol Rekam')}</p>
                <div className="settings-list-group">
                  <label className="setting-item" htmlFor="toggle-countdown">
                    <div className="setting-row-left">
                      <span className="setting-icon-inline" aria-hidden="true">
                        <i className="ri-timer-flash-line" />
                      </span>
                      <div className="setting-copy">
                        <div className="setting-title">{tr('3-Second Countdown', 'Hitung Mundur 3 Detik')}</div>
                        <div className="setting-desc">{tr('3-2-1 lead-in before GPS recording starts.', 'Jeda 3-2-1 sebelum perekaman GPS dimulai.')}</div>
                      </div>
                    </div>
                    <input
                      id="toggle-countdown"
                      type="checkbox"
                      className="switch-input"
                      checked={Boolean(uiPrefs.countdownEnabled)}
                      onChange={(e) => void manager.updatePreferences({ countdownEnabled: e.target.checked })}
                    />
                  </label>

                  <label className="setting-item" htmlFor="toggle-auto-pause">
                    <div className="setting-row-left">
                      <span className="setting-icon-inline" aria-hidden="true">
                        <i className="ri-pause-circle-line" />
                      </span>
                      <div className="setting-copy">
                        <div className="setting-title">{tr('Auto-Pause', 'Jeda Otomatis')}</div>
                        <div className="setting-desc">{tr('Pause after 7s stopped; resume when moving.', 'Jeda otomatis saat berhenti 7 detik, lanjut saat bergerak.')}</div>
                      </div>
                    </div>
                    <input
                      id="toggle-auto-pause"
                      type="checkbox"
                      className="switch-input"
                      checked={Boolean(uiPrefs.autoPauseEnabled)}
                      onChange={(e) => void manager.updatePreferences({ autoPauseEnabled: e.target.checked })}
                    />
                  </label>

                  <label className="setting-item" htmlFor="toggle-auto-lock">
                    <div className="setting-row-left">
                      <span className="setting-icon-inline" aria-hidden="true">
                        <i className="ri-lock-line" />
                      </span>
                      <div className="setting-copy">
                        <div className="setting-title">{tr('Auto Pocket Lock', 'Kunci Saku Otomatis')}</div>
                        <div className="setting-desc">{tr('Dims & locks screen 15s into your run.', 'Redupkan & kunci sentuhan layar setelah 15 detik lari.')}</div>
                      </div>
                    </div>
                    <input
                      id="toggle-auto-lock"
                      type="checkbox"
                      className="switch-input"
                      checked={uiPrefs.autoLockEnabled !== false}
                      onChange={(e) => void manager.updatePreferences({ autoLockEnabled: e.target.checked })}
                    />
                  </label>
                </div>
              </div>
            </>
          )}

          {tab === 'display' && (
            <>
              <div className="settings-group">
                <p className="settings-group-label">{tr('Runner Experience Level', 'Level Pengalaman Pelari')}</p>
                <div className="settings-list-group">
                  <div className="setting-item-block">
                    <div className="setting-copy">
                      <div className="setting-title">{tr('Interface & Coaching Depth', 'Tampilan & Kedalaman Coach')}</div>
                      <div className="setting-desc">
                        {(uiPrefs.experienceLevel ?? 'standard') === 'beginner'
                          ? tr(
                              'Calm layout: Run, Walk & 0→5K Run-Walk only. Gentle audio cues without slow-pace nagging.',
                              'Tampilan tenang: hanya Lari, Jalan & Run-Walk 0→5K. Suara ramah tanpa teguran terlalu pelan.'
                            )
                          : (uiPrefs.experienceLevel ?? 'standard') === 'pro'
                            ? tr(
                                'Full controls: all 5 modes, Virtual Pacer, Pace Zone, Metronome & structured workouts.',
                                'Kontrol penuh: semua 5 mode, Virtual Pacer, Zona Pace, Metronom & latihan terstruktur.'
                              )
                            : tr(
                                'Balanced setup: all workout modes with clean essential pacing shortcuts.',
                                'Seimbang: semua mode latihan dengan pintasan pacing inti yang rapi.'
                              )}
                      </div>
                    </div>
                    <div className="setting-pill-row" role="group" aria-label="Runner experience level">
                      {(
                        [
                          ['beginner', tr('Beginner', 'Pemula')],
                          ['standard', tr('Standard', 'Menengah')],
                          ['pro', tr('Pro', 'Pro')],
                        ] as const
                      ).map(([lvl, label]) => (
                        <button
                          key={lvl}
                          type="button"
                          className="setting-pill-btn"
                          aria-pressed={(uiPrefs.experienceLevel ?? 'standard') === lvl}
                          onClick={() => {
                            void manager.updatePreferences({ experienceLevel: lvl });
                            if (
                              lvl === 'beginner' &&
                              (snap.activityMode === 'interval' || snap.activityMode === 'tempo')
                            ) {
                              void manager.setActivityMode('run');
                            }
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="settings-group">
                <p className="settings-group-label">{tr('Screen & Theme', 'Layar & Tema')}</p>
                <div className="settings-list-group">
                  <label className="setting-item" htmlFor="toggle-daylight">
                    <div className="setting-row-left">
                      <span className="setting-icon-inline" aria-hidden="true">
                        <i className="ri-sun-line" />
                      </span>
                      <div className="setting-copy">
                        <div className="setting-title">{tr('Daylight Mode', 'Mode Siang (Terang)')}</div>
                        <div className="setting-desc">{tr('Bright high-contrast theme for midday sun.', 'Tema terang kontras tinggi untuk lari di bawah matahari.')}</div>
                      </div>
                    </div>
                    <input
                      id="toggle-daylight"
                      type="checkbox"
                      className="switch-input"
                      checked={Boolean(uiPrefs.daylightMode)}
                      onChange={(e) => void manager.updatePreferences({ daylightMode: e.target.checked })}
                    />
                  </label>

                  <label className="setting-item" htmlFor="toggle-focus-metrics">
                    <div className="setting-row-left">
                      <span className="setting-icon-inline" aria-hidden="true">
                        <i className="ri-layout-grid-line" />
                      </span>
                      <div className="setting-copy">
                        <div className="setting-title">{tr('Focus Metrics', 'Mode Fokus Angka')}</div>
                        <div className="setting-desc">{tr('Hide live map and enlarge pace & distance.', 'Sembunyikan peta agar angka jarak & pace lebih besar.')}</div>
                      </div>
                    </div>
                    <input
                      id="toggle-focus-metrics"
                      type="checkbox"
                      className="switch-input"
                      checked={Boolean(uiPrefs.focusMetricsMode)}
                      onChange={(e) => void manager.updatePreferences({ focusMetricsMode: e.target.checked })}
                    />
                  </label>
                </div>
              </div>

              <div className="settings-group">
                <p className="settings-group-label">{tr('Local Data Backup', 'Cadangan Data Lokal')}</p>
                <div className="settings-list-group">
                  <div className="setting-item-block">
                    <div className="setting-copy">
                      <div className="setting-title">{tr('Back Up or Restore Data', 'Cadangkan atau Pulihkan Data')}</div>
                      <div className="setting-desc">
                        {tr(
                          'Keep a private copy of your runs & PRs when switching browsers or phones.',
                          'Simpan salinan pribadi riwayat lari & PR untuk pindah HP/browser.'
                        )}
                      </div>
                    </div>
                    <div className="dialog-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-compact"
                        onClick={() => {
                          void manager.exportFullActivitiesForBackup().then((fullList) => {
                            downloadBackupJson(fullList, {
                              shoes: loadShoes(),
                              customRoutes: loadSavedCustomRoutes(),
                            });
                            setBackupMsg(
                              tr(
                                `Exported ${fullList.length} activities.`,
                                `${fullList.length} aktivitas berhasil diekspor.`
                              )
                            );
                          });
                        }}
                      >
                        <i className="ri-download-2-line" aria-hidden="true" />
                        <span>{tr('Save Backup', 'Simpan Cadangan')}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-compact"
                        onClick={() => backupInputRef.current?.click()}
                      >
                        <i className="ri-upload-2-line" aria-hidden="true" />
                        <span>{tr('Restore', 'Pulihkan')}</span>
                      </button>
                      <input
                        ref={backupInputRef}
                        type="file"
                        hidden
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleRestoreFile(f);
                          e.target.value = '';
                        }}
                      />
                    </div>
                    {backupMsg && <div className="setting-desc">{backupMsg}</div>}
                  </div>
                </div>
              </div>

              {showDiagnostics ? (
                <div className="settings-group">
                  <p className="settings-group-label">{tr('GPS Engine 3.0 Diagnostics', 'Diagnostik GPS Engine 3.0')}</p>
                  <div className="settings-list-group">
                    <div className="setting-item-block">
                      <div className="setting-copy">
                        <div className="setting-title">
                          {snap.debugStats.signalState || 'NO_SIGNAL'} · {snap.debugStats.motionState || 'STATIONARY'}
                        </div>
                        <div className="setting-desc tabular-nums">
                          Raw: {snap.debugStats.rawGpsPoints} · Accepted: {snap.debugStats.acceptedGpsPoints} · Filtered: {snap.debugStats.filteredGpsPoints} (acc {snap.debugStats.filterReasons.accuracy}, out {snap.debugStats.filterReasons.outlier}, drift {snap.debugStats.filterReasons.drift})
                        </div>
                      </div>
                      <div className="dialog-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-compact"
                          disabled={(snap.debugStats.telemetryCount || 0) === 0}
                          onClick={() => {
                            const json = manager.exportRawGpsTelemetryJson();
                            const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = `paceline-gps-trace-${Date.now()}.json`;
                            document.body.appendChild(a);
                            a.click();
                            document.body.removeChild(a);
                            setTimeout(() => URL.revokeObjectURL(url), 60000);
                          }}
                        >
                          <i className="ri-bug-line" aria-hidden="true" />
                          <span>{tr('Export GPS Trace', 'Ekspor Log GPS')}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ textAlign: 'center', paddingTop: 4 }}>
                  <button
                    type="button"
                    className="setting-desc"
                    style={{ background: 'none', border: 'none', cursor: 'pointer' }}
                    onClick={() => {
                      const next = diagTapCount + 1;
                      if (next >= 5) {
                        setShowDiagnostics(true);
                        setDiagTapCount(0);
                      } else {
                        setDiagTapCount(next);
                      }
                    }}
                  >
                    PACELINE v1.1 · {tr('Local & Offline Ready', 'Lokal & Siap Offline')}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
