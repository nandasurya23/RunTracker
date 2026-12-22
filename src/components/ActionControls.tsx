'use client';

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ACTIVITY_MODES } from '@/engines/interval-guide';
import { STEP_SENSOR_STATUS } from '@/engines/step-counter';
import {
  WORKOUT_STATES,
  type WorkoutManager,
  type WorkoutSnapshot,
} from '@/engines/workout-manager';
import { useI18n } from '@/lib/i18n';

const HOLD_FINISH_MS = 1500;
const HOLD_UNLOCK_MS = 1000;
const PWA_TIP_DISMISSED_KEY = 'paceline_pwa_screen_tip_v1';

interface HoldButtonProps {
  durationMs: number;
  className: string;
  fillClassName?: string;
  onComplete: () => void;
  onShortTap?: () => void;
  onKeyboardActivate?: () => void;
  children: React.ReactNode;
}

function HoldButton({
  durationMs,
  className,
  fillClassName = 'hold-progress-fill',
  onComplete,
  onShortTap,
  onKeyboardActivate,
  children,
}: HoldButtonProps) {
  const fillRef = useRef<HTMLSpanElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);
  const activePointerRef = useRef<number | null>(null);
  const completedRef = useRef(false);

  const setFillWidth = useCallback((pct: number) => {
    if (fillRef.current) {
      fillRef.current.style.width = `${pct.toFixed(1)}%`;
    }
  }, []);

  const stopHold = useCallback(
    (pointerId: number, triggerShortTap: boolean) => {
      if (activePointerRef.current === null || pointerId !== activePointerRef.current) {
        return;
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      activePointerRef.current = null;
      setFillWidth(0);
      if (triggerShortTap && !completedRef.current) {
        onShortTap?.();
      }
      completedRef.current = false;
    },
    [onShortTap, setFillWidth]
  );

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (activePointerRef.current !== null) return;
    e.preventDefault();
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    activePointerRef.current = e.pointerId;
    completedRef.current = false;
    startRef.current = performance.now();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }

    const tick = (now: number) => {
      if (activePointerRef.current === null) return;
      const elapsed = now - startRef.current;
      const pct = Math.min(100, (elapsed / durationMs) * 100);
      setFillWidth(pct);
      if (elapsed >= durationMs) {
        completedRef.current = true;
        activePointerRef.current = null;
        rafRef.current = null;
        setFillWidth(0);
        onComplete();
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (onKeyboardActivate) {
        onKeyboardActivate();
      } else {
        onComplete();
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerRef.current === null || e.pointerId !== activePointerRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pad = 16;
    if (
      e.clientX < rect.left - pad ||
      e.clientX > rect.right + pad ||
      e.clientY < rect.top - pad ||
      e.clientY > rect.bottom + pad
    ) {
      stopHold(e.pointerId, false);
    }
  };

  return (
    <button
      type="button"
      className={className}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => stopHold(e.pointerId, true)}
      onPointerCancel={(e) => stopHold(e.pointerId, false)}
      onLostPointerCapture={(e) => stopHold(e.pointerId, false)}
      onKeyDown={handleKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span ref={fillRef} className={fillClassName} style={{ width: '0%' }} aria-hidden="true" />
      <span className="hold-btn-label">{children}</span>
    </button>
  );
}

interface ActionControlsProps {
  snap: WorkoutSnapshot;
  manager: WorkoutManager;
  isScreenLocked: boolean;
  onUnlockScreen: () => void;
  onRequestPausedFinish: () => void;
}

function ActionControlsBase({
  snap,
  manager,
  isScreenLocked,
  onUnlockScreen,
  onRequestPausedFinish,
}: ActionControlsProps) {
  const { tr } = useI18n();
  const [holdHintVisible, setHoldHintVisible] = useState(false);
  const [pwaTipVisible, setPwaTipVisible] = useState(false);
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (window.localStorage.getItem(PWA_TIP_DISMISSED_KEY) !== '1') {
        setPwaTipVisible(true);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const dismissPwaTip = useCallback(() => {
    setPwaTipVisible(false);
    try {
      window.localStorage.setItem(PWA_TIP_DISMISSED_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const [countdownVal, setCountdownVal] = useState<number | null>(null);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const cancelCountdown = useCallback(
    (releaseLock = false) => {
      if (countdownTimerRef.current !== null) {
        clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      setCountdownVal(null);
      if (releaseLock) {
        void manager.releaseWakeLock();
      }
    },
    [manager]
  );

  useEffect(() => {
    if (
      countdownVal !== null &&
      snap.state !== WORKOUT_STATES.READY &&
      snap.state !== WORKOUT_STATES.IDLE
    ) {
      cancelCountdown(snap.state !== WORKOUT_STATES.RECORDING);
    }
  }, [snap.state, countdownVal, cancelCountdown]);

  useEffect(() => {
    return () => {
      if (hintTimerRef.current !== null) clearTimeout(hintTimerRef.current);
      if (countdownTimerRef.current !== null) clearInterval(countdownTimerRef.current);
    };
  }, []);

  const showHoldHint = useCallback(() => {
    setHoldHintVisible(true);
    if (hintTimerRef.current !== null) clearTimeout(hintTimerRef.current);
    hintTimerRef.current = setTimeout(() => {
      setHoldHintVisible(false);
    }, 2400);
  }, []);

  const handleStartClick = (timerOnly = false) => {
    if (
      snap.activityMode === ACTIVITY_MODES.WALK &&
      snap.stepSensor?.status === STEP_SENSOR_STATUS.PROMPT
    ) {
      void manager.requestMotionPermission();
    }
    if (!snap.uiPreferences?.countdownEnabled) {
      manager.startWorkout({ timerOnly });
      return;
    }

    cancelCountdown();
    void manager.acquireWakeLock();
    manager.primeMediaSessionForGesture();
    let remaining = 3;
    setCountdownVal(remaining);
    manager.playCountdownTick(remaining);

    countdownTimerRef.current = setInterval(() => {
      remaining -= 1;
      if (remaining > 0) {
        setCountdownVal(remaining);
        manager.playCountdownTick(remaining);
      } else {
        cancelCountdown();
        manager.startWorkout({ timerOnly });
      }
    }, 1000);
  };

  const showQuickStrip =
    snap.state === WORKOUT_STATES.IDLE || snap.state === WORKOUT_STATES.READY;
  const { audioEnabled, voiceEnabled, hapticEnabled, coachStyle = 'standard' } = snap.feedbackPreferences;
  const caps = snap.feedbackCapabilities;
  const voiceActuallyOn =
    voiceEnabled && coachStyle !== 'chime_only' && (caps.audioSupported || caps.speechSupported);

  const isPreRun = showQuickStrip;
  const isRecording = snap.state === WORKOUT_STATES.RECORDING;
  const isPaused = snap.state === WORKOUT_STATES.PAUSED;
  const canStart = snap.state === WORKOUT_STATES.READY && countdownVal === null;
  const isDistanceInterval =
    snap.activityMode === ACTIVITY_MODES.INTERVAL && snap.intervalConfig.unit === 'distance';
  // P1-6: Keep Co-Pilot / Indoor Timer-Only accessible even after GPS locks (READY)
  const showCoPilotBtn =
    (snap.state === WORKOUT_STATES.IDLE || snap.state === WORKOUT_STATES.READY) &&
    countdownVal === null &&
    !isDistanceInterval;
  const startLabel =
    snap.state === WORKOUT_STATES.IDLE
      ? snap.gpsPermissionStatus === 'acquiring'
        ? tr('ACQUIRING GPS...', 'MENCARI GPS...')
        : tr('WAITING FOR GPS', 'MENUNGGU GPS')
      : tr('START RUN', 'MULAI');

  return (
    <>
      <section
        className="quick-feedback-strip"
        aria-label={tr('Quick Notification Settings', 'Pengaturan Notifikasi Cepat')}
        hidden={!showQuickStrip}
      >
        <button
          type="button"
          className={`quick-chip${!caps.audioSupported ? ' unsupported' : ''}`}
          disabled={!caps.audioSupported}
          aria-pressed={audioEnabled && caps.audioSupported}
          onClick={() =>
            void manager.updateFeedbackPreferences({ audioEnabled: !audioEnabled })
          }
        >
          <i
            className={
              audioEnabled && caps.audioSupported ? 'ri-volume-up-line' : 'ri-volume-mute-line'
            }
            aria-hidden="true"
          />
          <span>{!caps.audioSupported ? tr('No Chime', 'Tanpa Bunyi') : tr('Chime', 'Bunyi')}</span>
        </button>

        <button
          type="button"
          className={`quick-chip${!(caps.audioSupported || caps.speechSupported) ? ' unsupported' : ''}`}
          disabled={!(caps.audioSupported || caps.speechSupported)}
          aria-pressed={voiceActuallyOn}
          onClick={() =>
            void manager.updateFeedbackPreferences(
              voiceActuallyOn
                ? { voiceEnabled: false }
                : {
                    voiceEnabled: true,
                    ...(coachStyle === 'chime_only' ? { coachStyle: 'standard' } : {}),
                  }
            )
          }
        >
          <i
            className={voiceActuallyOn ? 'ri-chat-voice-line' : 'ri-volume-mute-line'}
            aria-hidden="true"
          />
          <span>
            {!(caps.audioSupported || caps.speechSupported) ? tr('No Voice', 'Tanpa Suara') : tr('Voice', 'Suara')}
          </span>
        </button>

        <button
          type="button"
          className={`quick-chip${!caps.vibrationSupported ? ' unsupported' : ''}`}
          disabled={!caps.vibrationSupported}
          aria-pressed={hapticEnabled && caps.vibrationSupported}
          onClick={() =>
            void manager.updateFeedbackPreferences({ hapticEnabled: !hapticEnabled })
          }
        >
          <i className="ri-smartphone-line" aria-hidden="true" />
          <span>
            {!caps.vibrationSupported ? tr('No Vibrate', 'Tanpa Getar') : tr('Vibrate', 'Getar')}
          </span>
        </button>

        <button
          type="button"
          className="quick-chip"
          aria-pressed={Boolean(snap.uiPreferences?.autoPauseEnabled)}
          onClick={() =>
            void manager.updatePreferences({
              autoPauseEnabled: !snap.uiPreferences?.autoPauseEnabled,
            })
          }
        >
          <i className="ri-pause-circle-line" aria-hidden="true" />
          <span>{tr('Auto-Pause', 'Auto-Jeda')}</span>
        </button>
      </section>

      <footer className="action-controls">
        {isPreRun && pwaTipVisible && (
          <div className="pwa-tip-row">
            <span>
              <i className="ri-information-line" aria-hidden="true" />{' '}
              {tr(
                'Tip: Keep the screen open (use Screen Lock) so GPS stays active.',
                'Tips: Biarkan layar terbuka (pakai Kunci Layar di aplikasi) agar GPS tetap aktif.'
              )}
            </span>
            <button
              type="button"
              className="pwa-tip-close"
              aria-label={tr('Dismiss tip', 'Tutup tips')}
              onClick={dismissPwaTip}
            >
              ×
            </button>
          </div>
        )}
        <div className="hold-hint-toast" hidden={!holdHintVisible}>
          {tr('Hold finish button for 1.5 seconds to end workout.', 'Tahan tombol selesai 1,5 detik untuk mengakhiri latihan.')}
        </div>

        <div className="controls-row controls-prerun-stack" hidden={!isPreRun}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canStart}
            onClick={() => handleStartClick(false)}
          >
            <i className="ri-play-fill" aria-hidden="true" />
            <span>{startLabel}</span>
          </button>
          {showCoPilotBtn && (
            <button
              type="button"
              className="btn btn-secondary btn-compact copilot-start-btn"
              onClick={() => handleStartClick(true)}
            >
              <i className="ri-headphone-line" aria-hidden="true" />
              <span>{tr('Co-Pilot · Indoor / No GPS', 'Co-Pilot · Indoor / Tanpa GPS')}</span>
            </button>
          )}
        </div>

        <div
          className="controls-row controls-triple"
          hidden={!(isRecording && !isScreenLocked)}
        >
          <button
            type="button"
            className="btn btn-lap-subtle btn-lap"
            aria-label={tr('Mark manual lap', 'Tandai lap manual')}
            onClick={() => manager.recordManualLap()}
          >
            <i className="ri-flag-2-line" aria-hidden="true" />
            <span>LAP</span>
          </button>
          <button
            type="button"
            className="btn btn-pause-primary btn-major"
            onClick={() => manager.pauseWorkout()}
          >
            <i className="ri-pause-fill" aria-hidden="true" />
            <span>{tr('PAUSE', 'JEDA')}</span>
          </button>
          <HoldButton
            durationMs={HOLD_FINISH_MS}
            className="btn btn-danger-outline btn-minor hold-btn"
            onComplete={() => manager.finishWorkout()}
            onShortTap={showHoldHint}
            onKeyboardActivate={onRequestPausedFinish}
          >
            <i className="ri-stop-circle-line" aria-hidden="true" />
            <span>{tr('HOLD END', 'TAHAN SELESAI')}</span>
          </HoldButton>
        </div>

        <div className="controls-row controls-split" hidden={!isPaused}>
          <button
            type="button"
            className="btn btn-primary btn-major"
            onClick={() => manager.resumeWorkout()}
          >
            <i className="ri-play-fill" aria-hidden="true" />
            <span>{tr('RESUME', 'LANJUT')}</span>
          </button>
          <button
            type="button"
            className="btn btn-danger-outline btn-minor"
            onClick={onRequestPausedFinish}
          >
            <i className="ri-stop-circle-line" aria-hidden="true" />
            <span>{tr('FINISH', 'SELESAI')}</span>
          </button>
        </div>

        <div
          className="controls-row controls-locked-stack"
          hidden={!(isRecording && isScreenLocked)}
        >
          <div className="lock-awake-hint">
            <i className="ri-lock-2-line" aria-hidden="true" />
            <span>
              {tr(
                'Touch locked · Double-tap screen for audio status',
                'Layar terkunci · Ketuk 2x layar untuk info suara'
              )}
            </span>
          </div>
          <HoldButton
            durationMs={HOLD_UNLOCK_MS}
            className="btn btn-secondary hold-btn"
            fillClassName="hold-progress-fill unlock-progress-fill"
            onComplete={onUnlockScreen}
          >
            <i className="ri-lock-unlock-line" aria-hidden="true" />
            <span>{tr('HOLD TO UNLOCK (1s)', 'TAHAN UNTUK BUKA (1d)')}</span>
          </HoldButton>
        </div>
      </footer>

      <div
        className="countdown-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="Start Countdown"
        hidden={countdownVal === null}
      >
        <div className="countdown-card">
          <span className="metric-label">{tr('GET READY', 'BERSIAP')}</span>
          <div key={countdownVal ?? 3} className="countdown-digit tabular-nums">
            {countdownVal ?? 3}
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-compact"
            onClick={() => cancelCountdown(true)}
          >
            {tr('Cancel', 'Batal')}
          </button>
        </div>
      </div>
    </>
  );
}

export const ActionControls = memo(ActionControlsBase, (prev, next) => {
  const a = prev.snap;
  const b = next.snap;
  const isPreRun = a.state === WORKOUT_STATES.IDLE || a.state === WORKOUT_STATES.READY;
  return (
    prev.isScreenLocked === next.isScreenLocked &&
    prev.onUnlockScreen === next.onUnlockScreen &&
    prev.onRequestPausedFinish === next.onRequestPausedFinish &&
    a.state === b.state &&
    a.isTimerOnly === b.isTimerOnly &&
    a.activityMode === b.activityMode &&
    a.intervalConfig.unit === b.intervalConfig.unit &&
    a.gpsPermissionStatus === b.gpsPermissionStatus &&
    (!isPreRun || Math.round(a.accuracyMeters ?? -1) === Math.round(b.accuracyMeters ?? -1)) &&
    a.stepSensor?.status === b.stepSensor?.status &&
    Boolean(a.uiPreferences?.countdownEnabled) === Boolean(b.uiPreferences?.countdownEnabled) &&
    Boolean(a.uiPreferences?.autoPauseEnabled) === Boolean(b.uiPreferences?.autoPauseEnabled) &&
    a.feedbackPreferences.audioEnabled === b.feedbackPreferences.audioEnabled &&
    a.feedbackPreferences.voiceEnabled === b.feedbackPreferences.voiceEnabled &&
    a.feedbackPreferences.coachStyle === b.feedbackPreferences.coachStyle &&
    a.feedbackPreferences.hapticEnabled === b.feedbackPreferences.hapticEnabled &&
    a.feedbackCapabilities.audioSupported === b.feedbackCapabilities.audioSupported &&
    a.feedbackCapabilities.speechSupported === b.feedbackCapabilities.speechSupported &&
    a.feedbackCapabilities.vibrationSupported === b.feedbackCapabilities.vibrationSupported
  );
});
