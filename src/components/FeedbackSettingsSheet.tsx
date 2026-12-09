'use client';

import type { WorkoutManager, WorkoutSnapshot } from '@/engines/workout-manager';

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
  if (!open) return null;
  const { audioEnabled, voiceEnabled, hapticEnabled } = snap.feedbackPreferences;
  const caps = snap.feedbackCapabilities;
  const uiPrefs = snap.uiPreferences;

  return (
    <div
      className="bottom-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      hidden={!open}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bottom-sheet-card">
        <div className="sheet-header">
          <h2 id="settings-title" className="sheet-title">
            Notification Settings
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close settings"
            onClick={onClose}
          >
            <i className="ri-close-line" aria-hidden="true" />
          </button>
        </div>

        <div className="settings-list">
          <label className="setting-row" htmlFor="toggle-audio">
            <div className="setting-row-left">
              <span className="setting-icon" aria-hidden="true">
                <i className="ri-volume-up-line" />
              </span>
              <div>
                <div className="setting-title">Audio Notification</div>
                <div className="setting-desc">
                  {caps.audioSupported
                    ? 'Sound cues for start, every 1 KM, pause, resume, and finish.'
                    : 'Web Audio API is not supported by this browser.'}
                </div>
              </div>
            </div>
            <input
              id="toggle-audio"
              type="checkbox"
              className="switch-input"
              checked={audioEnabled}
              disabled={!caps.audioSupported}
              onChange={(e) =>
                void manager.updateFeedbackPreferences({ audioEnabled: e.target.checked })
              }
            />
          </label>

          <label className="setting-row" htmlFor="toggle-voice">
            <div className="setting-row-left">
              <span className="setting-icon" aria-hidden="true">
                <i className="ri-mic-line" />
              </span>
              <div>
                <div className="setting-title">Voice Announcement</div>
                <div className="setting-desc">
                  {caps.speechSupported
                    ? 'Voice alerts for 1 KM splits, Run-Walk guide, and Talk Test.'
                    : 'SpeechSynthesis API is not supported by this browser.'}
                </div>
              </div>
            </div>
            <input
              id="toggle-voice"
              type="checkbox"
              className="switch-input"
              checked={voiceEnabled}
              disabled={!caps.speechSupported}
              onChange={(e) =>
                void manager.updateFeedbackPreferences({ voiceEnabled: e.target.checked })
              }
            />
          </label>

          <label className="setting-row" htmlFor="toggle-talk-test">
            <div className="setting-row-left">
              <span className="setting-icon" aria-hidden="true">
                <i className="ri-heart-pulse-line" />
              </span>
              <div>
                <div className="setting-title">Talk Test Check-In</div>
                <div className="setting-desc">
                  Periodic breath check-in to gauge effort without a heart rate monitor.
                </div>
              </div>
            </div>
            <input
              id="toggle-talk-test"
              type="checkbox"
              className="switch-input"
              checked={uiPrefs.talkTestEnabled !== false}
              onChange={(e) =>
                void manager.updatePreferences({ talkTestEnabled: e.target.checked })
              }
            />
          </label>

          <label className="setting-row" htmlFor="toggle-haptic">
            <div className="setting-row-left">
              <span className="setting-icon" aria-hidden="true">
                <i className="ri-smartphone-line" />
              </span>
              <div>
                <div className="setting-title">Vibration / Haptic</div>
                <div className="setting-desc">
                  {caps.vibrationSupported
                    ? 'Device vibration feedback on workout events.'
                    : 'Not supported on this browser/device (e.g. iOS Safari).'}
                </div>
              </div>
            </div>
            <input
              id="toggle-haptic"
              type="checkbox"
              className="switch-input"
              checked={caps.vibrationSupported ? hapticEnabled : false}
              disabled={!caps.vibrationSupported}
              onChange={(e) =>
                void manager.updatePreferences({ hapticEnabled: e.target.checked })
              }
            />
          </label>

          <label className="setting-row" htmlFor="toggle-auto-lock">
            <div className="setting-row-left">
              <span className="setting-icon" aria-hidden="true">
                <i className="ri-lock-line" />
              </span>
              <div>
                <div className="setting-title">Auto Touch Lock</div>
                <div className="setting-desc">
                  Automatically locks controls 15s after starting or unlocking to prevent accidental taps.
                </div>
              </div>
            </div>
            <input
              id="toggle-auto-lock"
              type="checkbox"
              className="switch-input"
              checked={uiPrefs.autoLockEnabled !== false}
              onChange={(e) =>
                void manager.updatePreferences({ autoLockEnabled: e.target.checked })
              }
            />
          </label>

          <label className="setting-row" htmlFor="toggle-auto-pause">
            <div className="setting-row-left">
              <span className="setting-icon" aria-hidden="true">
                <i className="ri-pause-circle-line" />
              </span>
              <div>
                <div className="setting-title">Auto-Pause</div>
                <div className="setting-desc">
                  Automatically pause when stopped (7s+) and resume when moving.
                </div>
              </div>
            </div>
            <input
              id="toggle-auto-pause"
              type="checkbox"
              className="switch-input"
              checked={Boolean(uiPrefs.autoPauseEnabled)}
              onChange={(e) =>
                void manager.updatePreferences({ autoPauseEnabled: e.target.checked })
              }
            />
          </label>

          <label className="setting-row" htmlFor="toggle-countdown">
            <div className="setting-row-left">
              <span className="setting-icon" aria-hidden="true">
                <i className="ri-timer-flash-line" />
              </span>
              <div>
                <div className="setting-title">3-Second Countdown</div>
                <div className="setting-desc">
                  3-2-1 audio countdown before starting GPS recording.
                </div>
              </div>
            </div>
            <input
              id="toggle-countdown"
              type="checkbox"
              className="switch-input"
              checked={Boolean(uiPrefs.countdownEnabled)}
              onChange={(e) =>
                void manager.updatePreferences({ countdownEnabled: e.target.checked })
              }
            />
          </label>

          <label className="setting-row" htmlFor="toggle-daylight">
            <div className="setting-row-left">
              <span className="setting-icon" aria-hidden="true">
                <i className="ri-sun-line" />
              </span>
              <div>
                <div className="setting-title">Daylight Mode</div>
                <div className="setting-desc">
                  High-contrast light theme for bright outdoor sunlight.
                </div>
              </div>
            </div>
            <input
              id="toggle-daylight"
              type="checkbox"
              className="switch-input"
              checked={Boolean(uiPrefs.daylightMode)}
              onChange={(e) =>
                void manager.updatePreferences({ daylightMode: e.target.checked })
              }
            />
          </label>

          <label className="setting-row" htmlFor="toggle-focus-metrics">
            <div className="setting-row-left">
              <span className="setting-icon" aria-hidden="true">
                <i className="ri-layout-grid-line" />
              </span>
              <div>
                <div className="setting-title">Focus Metrics (Hide Map)</div>
                <div className="setting-desc">
                  Hide live map and enlarge distance, pace, and duration numbers.
                </div>
              </div>
            </div>
            <input
              id="toggle-focus-metrics"
              type="checkbox"
              className="switch-input"
              checked={Boolean(uiPrefs.focusMetricsMode)}
              onChange={(e) =>
                void manager.updatePreferences({ focusMetricsMode: e.target.checked })
              }
            />
          </label>
        </div>

        <button
          type="button"
          className="btn btn-secondary btn-compact"
          onClick={() => manager.testFeedback()}
        >
          <i className="ri-volume-up-line" aria-hidden="true" />
          <span>Test Audio &amp; Voice</span>
        </button>
      </div>
    </div>
  );
}
