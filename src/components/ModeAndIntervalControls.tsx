'use client';

import {
  ACTIVITY_MODES,
  INTERVAL_PHASES,
  RUN_WALK_PRESETS,
  formatDurationCompact,
} from '@/engines/interval-guide';
import {
  WORKOUT_STATES,
  type ActivityMode,
  type WorkoutManager,
  type WorkoutSnapshot,
} from '@/engines/workout-manager';
import { buildRunWalkSummaryText, formatDuration } from '@/lib/formatters';

interface ModeAndIntervalControlsProps {
  snap: WorkoutSnapshot;
  manager: WorkoutManager;
  onOpenRunWalkSheet: () => void;
}

export function ModeAndIntervalControls({
  snap,
  manager,
  onOpenRunWalkSheet,
}: ModeAndIntervalControlsProps) {
  const isPreRun =
    snap.state === WORKOUT_STATES.IDLE || snap.state === WORKOUT_STATES.READY;
  const hasSession =
    snap.state === WORKOUT_STATES.RECORDING || snap.state === WORKOUT_STATES.PAUSED;

  const rwCfg = snap.runWalkConfig;
  const showRunWalkSetup = isPreRun && snap.activityMode === ACTIVITY_MODES.RUN_WALK;
  const guide = snap.intervalGuide;
  const showGuideCard =
    hasSession && snap.activityMode === ACTIVITY_MODES.RUN_WALK && Boolean(guide);

  const selectMode = (mode: ActivityMode) => {
    void manager.setActivityMode(mode);
  };

  let phaseBadgeClass = 'phase-badge phase-badge-run';
  let phaseBadgeText = 'RUN';
  let nextLabelText = '';
  let countdownText = '00:00';
  let phaseCueText = 'Keep a steady, comfortable pace';
  let progressPct = 0;
  let roundLabel = 'Round 1';
  let phaseAttr = 'run';

  if (guide) {
    const phase = guide.phase || INTERVAL_PHASES.RUN;
    phaseAttr = phase;
    if (phase === INTERVAL_PHASES.COOLDOWN) {
      phaseBadgeClass = 'phase-badge phase-badge-cooldown';
      phaseBadgeText = 'COOL DOWN';
    } else if (phase === INTERVAL_PHASES.WALK) {
      phaseBadgeClass = 'phase-badge phase-badge-walk';
      phaseBadgeText = 'WALK';
    } else if (phase === INTERVAL_PHASES.COMPLETE) {
      phaseBadgeClass = 'phase-badge phase-badge-cooldown';
      phaseBadgeText = 'COMPLETE';
    }

    roundLabel =
      guide.targetRounds > 0
        ? `Round ${guide.round} / ${guide.targetRounds}`
        : `Round ${guide.round}`;

    if (guide.nextPhase === INTERVAL_PHASES.COMPLETE) {
      nextLabelText =
        phase === INTERVAL_PHASES.COMPLETE ? 'Ready to finish' : 'Final stretch';
    } else if (guide.nextPhase === INTERVAL_PHASES.COOLDOWN) {
      nextLabelText = `Next: COOL ${formatDurationCompact(guide.nextPhaseDurationSec)}`;
    } else {
      nextLabelText = `Next: ${String(guide.nextPhase).toUpperCase()} ${formatDurationCompact(guide.nextPhaseDurationSec)}`;
    }

    if (phase === INTERVAL_PHASES.COMPLETE) {
      countdownText = '00:00';
      phaseCueText = 'All done! Hold finish to save.';
    } else {
      const remSec = Math.ceil((guide.remainingMs || 0) / 1000);
      countdownText = formatDuration(remSec * 1000);
      phaseCueText =
        phase === INTERVAL_PHASES.COOLDOWN
          ? 'Walk slowly and let your breathing settle'
          : phase === INTERVAL_PHASES.WALK
            ? 'Catch your breath and recover'
            : 'Keep a steady, comfortable pace';
    }

    progressPct = Math.min(100, Math.max(0, guide.progressPct || 0));
  }

  return (
    <>
      <section className="mode-selector-strip" aria-label="Activity Mode" hidden={!isPreRun}>
        <button
          type="button"
          className="mode-tab"
          aria-pressed={snap.activityMode === ACTIVITY_MODES.RUN}
          onClick={() => selectMode(ACTIVITY_MODES.RUN)}
        >
          <i className="ri-run-line" aria-hidden="true" />
          <span>Run</span>
        </button>
        <button
          type="button"
          className="mode-tab"
          aria-pressed={snap.activityMode === ACTIVITY_MODES.WALK}
          onClick={() => selectMode(ACTIVITY_MODES.WALK)}
        >
          <i className="ri-walk-line" aria-hidden="true" />
          <span>Walk</span>
        </button>
        <button
          type="button"
          className="mode-tab"
          aria-pressed={snap.activityMode === ACTIVITY_MODES.RUN_WALK}
          onClick={() => selectMode(ACTIVITY_MODES.RUN_WALK)}
        >
          <i className="ri-timer-2-line" aria-hidden="true" />
          <span>Run-Walk</span>
        </button>
      </section>

      <section
        className="runwalk-setup-strip"
        aria-label="Run-Walk Guide Setup"
        hidden={!showRunWalkSetup}
      >
        <div className="runwalk-preset-row">
          <button
            type="button"
            className="preset-pill"
            aria-pressed={rwCfg.presetId === '1_1'}
            onClick={() => void manager.updateRunWalkConfig(RUN_WALK_PRESETS['1_1'])}
          >
            1m/1m
          </button>
          <button
            type="button"
            className="preset-pill"
            aria-pressed={rwCfg.presetId === '2_1'}
            onClick={() => void manager.updateRunWalkConfig(RUN_WALK_PRESETS['2_1'])}
          >
            2m/1m
          </button>
          <button
            type="button"
            className="preset-pill"
            aria-pressed={rwCfg.presetId === '3_1'}
            onClick={() => void manager.updateRunWalkConfig(RUN_WALK_PRESETS['3_1'])}
          >
            3m/1m
          </button>
          <button
            type="button"
            className="preset-pill"
            aria-pressed={rwCfg.presetId === '5_1'}
            onClick={() => void manager.updateRunWalkConfig(RUN_WALK_PRESETS['5_1'])}
          >
            5m/1m
          </button>
          <button
            type="button"
            className="preset-pill preset-pill-custom"
            aria-pressed={rwCfg.presetId === 'custom'}
            onClick={onOpenRunWalkSheet}
          >
            <i className="ri-sliders-horizontal-line" aria-hidden="true" />
            <span>Custom</span>
          </button>
        </div>
        <div className="runwalk-setup-summary tabular-nums">
          {buildRunWalkSummaryText(rwCfg)}
        </div>
      </section>

      <section
        className="interval-guide-card"
        data-phase={phaseAttr}
        aria-label="Run-Walk Guide"
        hidden={!showGuideCard}
      >
        <div className="interval-guide-top">
          <div className="interval-guide-badges">
            <span className={phaseBadgeClass}>{phaseBadgeText}</span>
            <span className="interval-round-label tabular-nums">{roundLabel}</span>
          </div>
          <button
            type="button"
            className="cooldown-mini-btn"
            hidden={!(snap.state === WORKOUT_STATES.RECORDING && guide?.canTriggerCooldown)}
            onClick={() => manager.triggerCooldownNow()}
          >
            <i className="ri-windy-line" aria-hidden="true" />
            <span>Cool Down</span>
          </button>
        </div>
        <div className="interval-guide-middle">
          <span className="interval-countdown tabular-nums">{countdownText}</span>
          <div className="interval-meta-right">
            <span className="interval-next-label tabular-nums">{nextLabelText}</span>
            <span className="interval-phase-cue">{phaseCueText}</span>
          </div>
        </div>
        <div className="interval-progress-bar">
          <div
            className="interval-progress-fill"
            style={{ width: `${progressPct.toFixed(1)}%` }}
          />
        </div>
      </section>
    </>
  );
}
