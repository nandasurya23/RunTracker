'use client';

import { useRef, useState } from 'react';
import { NumericStepperInput } from '@/components/NumericStepperInput';
import { downloadBackupJson, parseAndValidateBackupJson } from '@/lib/backup-manager';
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
            Settings
          </h2>
          <button type="button" className="icon-btn icon-btn-sm" aria-label="Close settings" onClick={onClose}>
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
            <span>Audio</span>
          </button>
          <button
            type="button"
            role="tab"
            className="segmented-tab"
            aria-selected={tab === 'workout'}
            onClick={() => setTab('workout')}
          >
            <i className="ri-run-line" aria-hidden="true" />
            <span>Workout</span>
          </button>
          <button
            type="button"
            role="tab"
            className="segmented-tab"
            aria-selected={tab === 'display'}
            onClick={() => setTab('display')}
          >
            <i className="ri-sliders-line" aria-hidden="true" />
            <span>Display</span>
          </button>
        </div>

        <div className="settings-panel" role="tabpanel">
          {tab === 'audio' && (
            <>
              <div className="settings-group">
                <p className="settings-group-label">Coach &amp; Cues</p>
                <div className="settings-card-group">
                  <label className="setting-item" htmlFor="toggle-audio">
                    <div className="setting-row-left">
                      <span className="setting-icon-badge" aria-hidden="true">
                        <i className="ri-volume-up-line" />
                      </span>
                      <div className="setting-copy">
                        <div className="setting-title">Sound Cues</div>
                        <div className="setting-desc">
                          {caps.audioSupported ? 'Beeps on start, 1 KM split, and finish.' : 'Unsupported in this browser.'}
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
                        <div className="setting-title">Voice Coach</div>
                        <div className="setting-desc">
                          {caps.speechSupported ? 'Spoken pace splits, intervals, and pacer.' : 'Unsupported in this browser.'}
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
                        <div className="setting-title">Talk Test Check-In</div>
                        <div className="setting-desc">Periodic breathing check to gauge effort.</div>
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
                        <div className="setting-title">Vibration</div>
                        <div className="setting-desc">
                          {caps.vibrationSupported ? 'Haptic buzz on key workout events.' : 'Not supported on iOS Safari.'}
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
                <span>Test Audio &amp; Voice</span>
              </button>
            </>
          )}

          {tab === 'workout' && (
            <>
              <div className="settings-group">
                <p className="settings-group-label">Pacing &amp; Fuel</p>
                <div className="settings-card-group">
                  <div className="setting-item-block">
                    <label className="setting-item" htmlFor="toggle-virtual-pacer">
                      <div className="setting-row-left">
                        <span className="setting-icon-badge" aria-hidden="true">
                          <i className="ri-ghost-line" />
                        </span>
                        <div className="setting-copy">
                          <div className="setting-title">Virtual Pacer</div>
                          <div className="setting-desc">Live ahead/behind gap vs target pace.</div>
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
                          <span>Min</span>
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
                          <span>Sec</span>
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
                          <div className="setting-title">Hydration &amp; Fuel</div>
                          <div className="setting-desc">Voice reminder to drink or take gel.</div>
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
                        <span>Every (Min)</span>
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
                <p className="settings-group-label">Recording Controls</p>
                <div className="settings-card-group">
                  <label className="setting-item" htmlFor="toggle-countdown">
                    <div className="setting-row-left">
                      <span className="setting-icon-badge" aria-hidden="true">
                        <i className="ri-timer-flash-line" />
                      </span>
                      <div className="setting-copy">
                        <div className="setting-title">3-Second Countdown</div>
                        <div className="setting-desc">3-2-1 lead-in before GPS recording starts.</div>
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
                        <div className="setting-title">Auto-Pause</div>
                        <div className="setting-desc">Pause after 7s stopped; resume when moving.</div>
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
                        <div className="setting-title">Auto Pocket Lock</div>
                        <div className="setting-desc">Dims &amp; locks screen 15s into your run.</div>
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
                <p className="settings-group-label">Screen &amp; Theme</p>
                <div className="settings-card-group">
                  <label className="setting-item" htmlFor="toggle-daylight">
                    <div className="setting-row-left">
                      <span className="setting-icon-badge" aria-hidden="true">
                        <i className="ri-sun-line" />
                      </span>
                      <div className="setting-copy">
                        <div className="setting-title">Daylight Mode</div>
                        <div className="setting-desc">Bright high-contrast theme for midday sun.</div>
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
                        <div className="setting-title">Focus Metrics</div>
                        <div className="setting-desc">Hide live map and enlarge pace &amp; distance.</div>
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
                <p className="settings-group-label">Local Data Backup</p>
                <div className="settings-card-group">
                  <div className="setting-item-block">
                    <div className="setting-copy">
                      <div className="setting-title">Export or Restore (.json)</div>
                      <div className="setting-desc">
                        Keep a private copy of your runs &amp; PRs when switching browsers or phones.
                      </div>
                    </div>
                    <div className="dialog-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-compact"
                        onClick={() => {
                          downloadBackupJson(snap.savedActivities);
                          setBackupMsg(`Exported ${snap.savedActivities.length} activities.`);
                        }}
                      >
                        <i className="ri-download-2-line" aria-hidden="true" />
                        <span>Export JSON</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-compact"
                        onClick={() => backupInputRef.current?.click()}
                      >
                        <i className="ri-upload-2-line" aria-hidden="true" />
                        <span>Restore</span>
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
