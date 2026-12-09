'use client';

import { useRef, useState } from 'react';
import { NumericStepperInput } from '@/components/NumericStepperInput';
import { downloadBackupJson, parseAndValidateBackupJson } from '@/lib/backup-manager';
import { useI18n } from '@/lib/i18n';
import type { WorkoutManager, WorkoutSnapshot } from '@/engines/workout-manager';

type SettingsTab = 'audio' | 'workout' | 'display';

interface FeedbackSettingsSheetProps {
  open: boolean;
  onClose: () => void;
  snap: WorkoutSnapshot;
  manager: WorkoutManager;
}

export function FeedbackSettingsSheet({
  open,
  onClose,
  snap,
  manager,
}: FeedbackSettingsSheetProps) {
  const { tr } = useI18n();
  const [tab, setTab] = useState<SettingsTab>('audio');
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);

  if (!open) return null;
  const { audioEnabled, voiceEnabled, hapticEnabled } = snap.feedbackPreferences;
  const caps = snap.feedbackCapabilities;
  const uiPrefs = snap.uiPreferences;
  const pacer = snap.virtualPacer;
  const hydration = snap.hydrationAlert;
  const pacerMin = Math.floor(pacer.targetPaceSecPerKm / 60);
  const pacerSec = pacer.targetPaceSecPerKm % 60;

  const handleRestoreFile = (file: File) => {
    setBackupMsg(null);
    file
      .text()
      .then(async (raw) => {
        const res = parseAndValidateBackupJson(raw);
        if (!res.ok || !res.activities) {
          setBackupMsg(res.error || 'Invalid backup file.');
          return;
        }
        const restored = await manager.restoreActivitiesFromBackup(res.activities);
        setBackupMsg(`Restored ${restored} ${restored === 1 ? 'activity' : 'activities'}.`);
      })
      .catch(() => setBackupMsg('Could not read backup file.'));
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
                <div className="settings-card-group">
                  <label className="setting-item" htmlFor="toggle-audio">
                    <div className="setting-row-left">
                      <span className="setting-icon-badge" aria-hidden="true">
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

                  <label className="setting-item" htmlFor="toggle-voice">
                    <div className="setting-row-left">
                      <span className="setting-icon-badge" aria-hidden="true">
                        <i className="ri-mic-line" />
                      </span>
                      <div className="setting-copy">
                        <div className="setting-title">{tr('Voice Coach', 'Panduan Suara (English)')}</div>
                        <div className="setting-desc">
                          {caps.speechSupported
                            ? tr('Spoken pace splits, intervals, and pacer.', 'Suara bahasa Inggris untuk split 1 KM, interval & pacer.')
                            : tr('Unsupported in this browser.', 'Tidak didukung browser ini.')}
                        </div>
                      </div>
                    </div>
                    <input
                      id="toggle-voice"
                      type="checkbox"
                      className="switch-input"
                      checked={voiceEnabled}
                      disabled={!caps.speechSupported}
                      onChange={(e) => void manager.updateFeedbackPreferences({ voiceEnabled: e.target.checked })}
                    />
                  </label>

                  <label className="setting-item" htmlFor="toggle-talk-test">
                    <div className="setting-row-left">
                      <span className="setting-icon-badge" aria-hidden="true">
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
                      <span className="setting-icon-badge" aria-hidden="true">
                        <i className="ri-smartphone-line" />
                      </span>
                      <div className="setting-copy">
                        <div className="setting-title">{tr('Vibration', 'Getaran / Haptic')}</div>
                        <div className="setting-desc">
                          {caps.vibrationSupported
                            ? tr('Haptic buzz on key workout events.', 'Getaran HP saat mulai, split, dan selesai.')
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
                <p className="settings-group-label">{tr('Pacing & Fuel', 'Pacing & Nutrisi')}</p>
                <div className="settings-card-group">
                  <div className="setting-item-block">
                    <label className="setting-item" htmlFor="toggle-virtual-pacer">
                      <div className="setting-row-left">
                        <span className="setting-icon-badge" aria-hidden="true">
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
                        <span className="setting-icon-badge" aria-hidden="true">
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
                <div className="settings-card-group">
                  <label className="setting-item" htmlFor="toggle-countdown">
                    <div className="setting-row-left">
                      <span className="setting-icon-badge" aria-hidden="true">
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
                      <span className="setting-icon-badge" aria-hidden="true">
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
                      <span className="setting-icon-badge" aria-hidden="true">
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
                <p className="settings-group-label">{tr('Screen & Theme', 'Layar & Tema')}</p>
                <div className="settings-card-group">
                  <label className="setting-item" htmlFor="toggle-daylight">
                    <div className="setting-row-left">
                      <span className="setting-icon-badge" aria-hidden="true">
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
                      <span className="setting-icon-badge" aria-hidden="true">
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
                <div className="settings-card-group">
                  <div className="setting-item-block">
                    <div className="setting-copy">
                      <div className="setting-title">{tr('Export or Restore (.json)', 'Ekspor atau Pulihkan (.json)')}</div>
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
                          downloadBackupJson(snap.savedActivities);
                          setBackupMsg(
                            tr(
                              `Exported ${snap.savedActivities.length} activities.`,
                              `${snap.savedActivities.length} aktivitas berhasil diekspor.`
                            )
                          );
                        }}
                      >
                        <i className="ri-download-2-line" aria-hidden="true" />
                        <span>{tr('Export JSON', 'Ekspor JSON')}</span>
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
                        accept=".json,application/json"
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
            </>
          )}
        </div>
      </div>
    </div>
  );
}
