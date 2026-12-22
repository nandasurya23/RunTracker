'use client';

import { memo } from 'react';
import {
  ACTIVITY_MODES,
  INTERVAL_PHASES,
  RUN_WALK_PRESETS,
  computeRunWalkProgression,
  formatDurationCompact,
} from '@/engines/interval-guide';
import {
  INTERVAL_WORKOUT_PRESETS,
  TEMPO_WORKOUT_PRESETS,
} from '@/engines/structured-guide';
import {
  WORKOUT_STATES,
  type ActivityMode,
  type WorkoutManager,
  type WorkoutSnapshot,
} from '@/engines/workout-manager';
import { buildRunWalkSummaryText, formatDuration, formatPaceShort } from '@/lib/formatters';
import { useI18n } from '@/lib/i18n';

interface ModeAndIntervalControlsProps {
  snap: WorkoutSnapshot;
  manager: WorkoutManager;
  onOpenRunWalkSheet: () => void;
  onOpenStructuredSheet: () => void;
  onOpenCoachSettings: (tab: 'audio' | 'workout') => void;
}

function ModeAndIntervalControlsBase({
  snap,
  manager,
  onOpenRunWalkSheet,
  onOpenStructuredSheet,
  onOpenCoachSettings,
}: ModeAndIntervalControlsProps) {
  const { tr } = useI18n();
  const isPreRun =
    snap.state === WORKOUT_STATES.IDLE || snap.state === WORKOUT_STATES.READY;
  const hasSession =
    snap.state === WORKOUT_STATES.RECORDING || snap.state === WORKOUT_STATES.PAUSED;
  const expLevel = snap.uiPreferences?.experienceLevel ?? 'standard';
  const isBeginnerLevel = expLevel === 'beginner';
  const showPacerChip = expLevel === 'pro' || snap.virtualPacer.enabled;

  const rwCfg = snap.runWalkConfig;
  const ivCfg = snap.intervalConfig;
  const tpCfg = snap.tempoConfig;
  const showRunWalkSetup = isPreRun && snap.activityMode === ACTIVITY_MODES.RUN_WALK;
  const rwProgression = showRunWalkSetup
    ? computeRunWalkProgression(snap.savedActivities)
    : null;
  const showIntervalSetup = isPreRun && snap.activityMode === ACTIVITY_MODES.INTERVAL;
  const showTempoSetup = isPreRun && snap.activityMode === ACTIVITY_MODES.TEMPO;
  const guide = snap.intervalGuide;
  const structured = snap.structuredGuide;
  const showGuideCard =
    hasSession && snap.activityMode === ACTIVITY_MODES.RUN_WALK && Boolean(guide);
  const showStructuredCard =
    hasSession &&
    (snap.activityMode === ACTIVITY_MODES.INTERVAL ||
      snap.activityMode === ACTIVITY_MODES.TEMPO) &&
    Boolean(structured);

  const selectMode = (mode: ActivityMode) => {
    void manager.setActivityMode(mode);
  };

  let phaseBadgeClass = 'phase-badge phase-badge-run';
  let phaseBadgeText = tr('RUN', 'LARI');
  let nextLabelText = '';
  let countdownText = '00:00';
  let phaseCueText = tr('Keep a steady, comfortable pace', 'Jaga ritme stabil dan nyaman');
  let progressPct = 0;
  let roundLabel = tr('Round 1', 'Ronde 1');
  let phaseAttr = 'run';

  if (guide) {
    const phase = guide.phase || INTERVAL_PHASES.RUN;
    phaseAttr = phase;
    if (phase === INTERVAL_PHASES.COOLDOWN) {
      phaseBadgeClass = 'phase-badge phase-badge-cooldown';
      phaseBadgeText = tr('COOL DOWN', 'PENDINGINAN');
    } else if (phase === INTERVAL_PHASES.WALK) {
      phaseBadgeClass = 'phase-badge phase-badge-walk';
      phaseBadgeText = tr('WALK', 'JALAN');
    } else if (phase === INTERVAL_PHASES.COMPLETE) {
      phaseBadgeClass = 'phase-badge phase-badge-cooldown';
      phaseBadgeText = tr('COMPLETE', 'SELESAI');
    }

    roundLabel =
      guide.targetRounds > 0
        ? `${tr('Round', 'Ronde')} ${guide.round} / ${guide.targetRounds}`
        : `${tr('Round', 'Ronde')} ${guide.round}`;

    const locPhase = (p: string) => {
      switch (p) {
        case INTERVAL_PHASES.RUN:
          return tr('RUN', 'LARI');
        case INTERVAL_PHASES.WALK:
          return tr('WALK', 'JALAN');
        case INTERVAL_PHASES.COOLDOWN:
          return tr('COOL DOWN', 'PENDINGINAN');
        case INTERVAL_PHASES.WARMUP:
          return tr('WARM UP', 'PEMANASAN');
        case INTERVAL_PHASES.WORK:
          return tr('WORK', 'KERJA');
        case INTERVAL_PHASES.RECOVERY:
          return tr('RECOVERY', 'PEMULIHAN');
        case INTERVAL_PHASES.TEMPO:
          return 'TEMPO';
        default:
          return String(p).toUpperCase();
      }
    };

    if (guide.nextPhase === INTERVAL_PHASES.COMPLETE) {
      nextLabelText =
        phase === INTERVAL_PHASES.COMPLETE
          ? tr('Ready to finish', 'Siap selesai')
          : tr('Final stretch', 'Tahap akhir');
    } else {
      nextLabelText = `${tr('Next:', 'Lanjut:')} ${locPhase(String(guide.nextPhase))} ${formatDurationCompact(guide.nextPhaseDurationSec)}`;
    }

    if (phase === INTERVAL_PHASES.COMPLETE) {
      countdownText = '00:00';
      phaseCueText = tr('All done! Hold finish to save.', 'Selesai! Tahan selesai untuk simpan.');
    } else {
      const remSec = Math.ceil((guide.remainingMs || 0) / 1000);
      countdownText = formatDuration(remSec * 1000);
      phaseCueText =
        phase === INTERVAL_PHASES.COOLDOWN
          ? tr('Walk slowly and let your breathing settle', 'Jalan santai dan atur napas')
          : phase === INTERVAL_PHASES.WALK
            ? tr('Catch your breath and recover', 'Atur napas dan pulihkan tenaga')
            : tr('Keep a steady, comfortable pace', 'Jaga ritme stabil dan nyaman');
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
          <span>{tr('Run', 'Lari')}</span>
        </button>
        <button
          type="button"
          className="mode-tab"
          aria-pressed={snap.activityMode === ACTIVITY_MODES.WALK}
          onClick={() => selectMode(ACTIVITY_MODES.WALK)}
        >
          <i className="ri-walk-line" aria-hidden="true" />
          <span>{tr('Walk', 'Jalan')}</span>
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
        {(!isBeginnerLevel || snap.activityMode === ACTIVITY_MODES.INTERVAL) && (
          <button
            type="button"
            className="mode-tab"
            aria-pressed={snap.activityMode === ACTIVITY_MODES.INTERVAL}
            onClick={() => selectMode(ACTIVITY_MODES.INTERVAL)}
          >
            <i className="ri-flashlight-line" aria-hidden="true" />
            <span>Interval</span>
          </button>
        )}
        {(!isBeginnerLevel || snap.activityMode === ACTIVITY_MODES.TEMPO) && (
          <button
            type="button"
            className="mode-tab"
            aria-pressed={snap.activityMode === ACTIVITY_MODES.TEMPO}
            onClick={() => selectMode(ACTIVITY_MODES.TEMPO)}
          >
            <i className="ri-speed-up-line" aria-hidden="true" />
            <span>Tempo</span>
          </button>
        )}
      </section>

      <section
        className="coach-quick-bar"
        aria-label={tr('Quick Coach Setup', 'Pengaturan Cepat Coach')}
        hidden={!isPreRun}
      >
        {snap.activityMode === ACTIVITY_MODES.RUN && (
          <button
            type="button"
            className={`coach-chip${snap.runIntent && snap.runIntent !== 'general' ? ' active' : ''}`}
            aria-pressed={Boolean(snap.runIntent && snap.runIntent !== 'general')}
            title={tr(
              'Cycle session type (General → Easy → Long → Race) to tailor coach cues',
              'Ubah jenis sesi (Umum → Santai → Long Run → Lomba) agar arahan coach sesuai tujuan'
            )}
            onClick={() => {
              const cur = snap.runIntent ?? 'general';
              const next =
                cur === 'general'
                  ? 'easy'
                  : cur === 'easy'
                    ? 'long'
                    : cur === 'long'
                      ? 'race'
                      : 'general';
              manager.setRunIntent(next);
            }}
          >
            <i
              className={
                snap.runIntent === 'easy'
                  ? 'ri-leaf-line'
                  : snap.runIntent === 'long'
                    ? 'ri-road-map-line'
                    : snap.runIntent === 'race'
                      ? 'ri-trophy-line'
                      : 'ri-compass-3-line'
              }
              aria-hidden="true"
            />
            <span>
              {snap.runIntent === 'easy'
                ? tr('Easy', 'Santai')
                : snap.runIntent === 'long'
                  ? 'Long Run'
                  : snap.runIntent === 'race'
                    ? tr('Race', 'Lomba')
                    : tr('Type', 'Jenis')}
            </span>
          </button>
        )}

        <button
          type="button"
          className={`coach-chip${snap.workoutGoal.type !== 'none' ? ' active' : ''}`}
          onClick={() => onOpenCoachSettings('workout')}
        >
          <i className="ri-flag-2-line" aria-hidden="true" />
          <span className="tabular-nums">
            {snap.workoutGoal.type === 'distance'
              ? `${snap.workoutGoal.targetDistanceKm} km`
              : snap.workoutGoal.type === 'time'
                ? `${snap.workoutGoal.targetDurationMin} ${tr('min', 'mnt')}`
                : tr('Goal', 'Target')}
          </span>
        </button>

        {!isBeginnerLevel && snap.activityMode === ACTIVITY_MODES.RUN && (
          <button
            type="button"
            className={`coach-chip${snap.paceGuardrail.enabled ? ' active' : ''}`}
            onClick={() => onOpenCoachSettings('workout')}
          >
            <i className="ri-shield-check-line" aria-hidden="true" />
            <span className="tabular-nums">
              {snap.paceGuardrail.enabled
                ? `${formatPaceShort(snap.paceGuardrail.minPaceSecPerKm)}–${formatPaceShort(snap.paceGuardrail.maxPaceSecPerKm)}`
                : tr('Pace Zone', 'Zona Pace')}
            </span>
          </button>
        )}

        {!isBeginnerLevel && showPacerChip && (
          <button
            type="button"
            className={`coach-chip${snap.virtualPacer.enabled ? ' active' : ''}`}
            onClick={() => onOpenCoachSettings('workout')}
          >
            <i className="ri-ghost-line" aria-hidden="true" />
            <span className="tabular-nums">
              {snap.virtualPacer.enabled
                ? `Pacer ${formatPaceShort(snap.virtualPacer.targetPaceSecPerKm)}`
                : 'Pacer'}
            </span>
          </button>
        )}

        {(!isBeginnerLevel || snap.metronome.enabled) && (
          <button
            type="button"
            className={`coach-chip${snap.metronome.enabled ? ' active' : ''}`}
            onClick={() => onOpenCoachSettings('audio')}
          >
            <i className="ri-pulse-line" aria-hidden="true" />
            <span className="tabular-nums">
              {snap.metronome.enabled ? `${snap.metronome.spm} SPM` : tr('Metronome', 'Metronom')}
            </span>
          </button>
        )}

        <button
          type="button"
          className={`coach-chip${snap.runContext === 'hot' || snap.runContext === 'tired' ? ' active' : ''}`}
          aria-pressed={snap.runContext === 'hot' || snap.runContext === 'tired'}
          title={tr(
            'Cycle run condition (Normal → Hot → Tired) to relax pace zone (+15s/km)',
            'Ubah kondisi lari (Normal → Panas → Lelah) untuk melonggarkan zona pace (+15 dtk/km)'
          )}
          onClick={() => {
            if (snap.runContext === 'hot') {
              manager.setRunContext('tired');
            } else if (snap.runContext === 'tired') {
              manager.setRunContext('normal');
            } else {
              manager.setRunContext('hot');
            }
          }}
        >
          <i
            className={
              snap.runContext === 'hot'
                ? 'ri-sun-line'
                : snap.runContext === 'tired'
                  ? 'ri-battery-low-line'
                  : 'ri-temp-hot-line'
            }
            aria-hidden="true"
          />
          <span>
            {snap.runContext === 'hot'
              ? tr('Hot', 'Panas')
              : snap.runContext === 'tired'
                ? tr('Tired', 'Lelah')
                : tr('Condition', 'Kondisi')}
          </span>
        </button>

        {!snap.hydrationAlert.enabled &&
          (snap.runContext === 'hot' ||
            (snap.workoutGoal.type === 'distance' && snap.workoutGoal.targetDistanceKm >= 10) ||
            (snap.workoutGoal.type === 'time' && snap.workoutGoal.targetDurationMin >= 60)) && (
            <button
              type="button"
              className="coach-chip"
              onClick={() =>
                void manager.updateHydrationAlert({ enabled: true, intervalMinutes: 15 })
              }
            >
              <i className="ri-drop-line" aria-hidden="true" />
              <span>{tr('+ Drink 15min', '+ Minum 15mnt')}</span>
            </button>
          )}
      </section>
      {isPreRun && (snap.runContext === 'hot' || snap.runContext === 'tired') && (
        <div className="mode-setup-summary" style={{ marginTop: -2, marginBottom: 4 }}>
          {snap.runContext === 'hot'
            ? tr(
                'Hot mode active: pace zone relaxed +15s/km & heat-adjusted feedback.',
                'Mode Panas aktif: zona pace dilonggarkan +15 dtk/km & catatan disesuaikan.'
              )
            : tr(
                'Tired mode active: pace zone relaxed +15s/km & gentler feedback.',
                'Mode Lelah aktif: zona pace dilonggarkan +15 dtk/km & catatan lebih ringan.'
              )}
        </div>
      )}

      <section
        className="mode-setup-strip"
        aria-label="Run-Walk Guide Setup"
        hidden={!showRunWalkSetup}
      >
        <div className="preset-row">
          <button
            type="button"
            className="preset-pill"
            aria-pressed={rwCfg.presetId === '1_1'}
            onClick={() => void manager.updateRunWalkConfig(RUN_WALK_PRESETS['1_1'])}
          >
            1/1 {tr('min', 'mnt')}
          </button>
          <button
            type="button"
            className="preset-pill"
            aria-pressed={rwCfg.presetId === '2_1'}
            onClick={() => void manager.updateRunWalkConfig(RUN_WALK_PRESETS['2_1'])}
          >
            2/1 {tr('min', 'mnt')}
          </button>
          <button
            type="button"
            className="preset-pill"
            aria-pressed={rwCfg.presetId === '3_1'}
            onClick={() => void manager.updateRunWalkConfig(RUN_WALK_PRESETS['3_1'])}
          >
            3/1 {tr('min', 'mnt')}
          </button>
          <button
            type="button"
            className="preset-pill"
            aria-pressed={rwCfg.presetId === '5_1'}
            onClick={() => void manager.updateRunWalkConfig(RUN_WALK_PRESETS['5_1'])}
          >
            5/1 {tr('min', 'mnt')}
          </button>
          <button
            type="button"
            className="preset-pill preset-pill-custom"
            aria-pressed={rwCfg.presetId === 'custom'}
            onClick={onOpenRunWalkSheet}
          >
            <i className="ri-sliders-horizontal-line" aria-hidden="true" />
            <span>{tr('Custom', 'Kustom')}</span>
          </button>
        </div>
        <div className="mode-setup-summary tabular-nums">
          {buildRunWalkSummaryText(rwCfg)}
        </div>
        {rwProgression && (
          <div className="setting-pill-row" style={{ marginTop: 6 }}>
            <button
              type="button"
              className="setting-pill-btn tabular-nums"
              aria-pressed={
                rwCfg.runDurationSec === rwProgression.recommendedStage.runDurationSec &&
                rwCfg.walkDurationSec === rwProgression.recommendedStage.walkDurationSec &&
                rwCfg.targetRounds === rwProgression.recommendedStage.targetRounds
              }
              onClick={() =>
                void manager.updateRunWalkConfig({
                  presetId: 'custom',
                  runDurationSec: rwProgression.recommendedStage.runDurationSec,
                  walkDurationSec: rwProgression.recommendedStage.walkDurationSec,
                  targetRounds: rwProgression.recommendedStage.targetRounds,
                  cooldownDurationSec: rwProgression.recommendedStage.cooldownDurationSec,
                  startWith: 'walk',
                })
              }
            >
              <i className="ri-road-map-line" aria-hidden="true" />{' '}
              {tr(
                `Next 0→5K: ${rwProgression.recommendedStage.label} (${rwProgression.sessionsInCurrentStage + 1}/3 sessions)`,
                `Lanjut 0→5K: ${rwProgression.recommendedStage.label} (${rwProgression.sessionsInCurrentStage + 1}/3 sesi)`
              )}
            </button>
          </div>
        )}
      </section>

      <section
        className="mode-setup-strip"
        aria-label="Interval Setup"
        hidden={!showIntervalSetup}
      >
        <div className="preset-row-scroll">
          {Object.values(INTERVAL_WORKOUT_PRESETS).map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="preset-pill"
              aria-pressed={ivCfg.presetId === preset.id}
              onClick={() => void manager.updateIntervalConfig({ ...preset, customSteps: [] })}
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            className="preset-pill preset-pill-custom"
            aria-pressed={ivCfg.presetId === 'custom' || ivCfg.presetId === 'custom_steps'}
            onClick={onOpenStructuredSheet}
          >
            <i className="ri-sliders-horizontal-line" aria-hidden="true" />
            <span>Custom</span>
          </button>
        </div>
        <div className="mode-setup-summary tabular-nums">
          {ivCfg.customSteps && ivCfg.customSteps.length > 0 ? (
            <>
              {tr('Custom Multi-Step', 'Multi-Step Kustom')} • {ivCfg.customSteps.length}{' '}
              {tr('steps', 'step')}
            </>
          ) : (
            <>
              {tr('Warm', 'Pemanasan')} {formatDurationCompact(ivCfg.warmupDurationSec)} •{' '}
              {ivCfg.unit === 'distance'
                ? `${tr('Work', 'Kerja')} ${ivCfg.workDistanceMeters ?? 400}m / ${tr('Rec', 'Pulih')} ${ivCfg.recoveryDistanceMeters ?? 200}m`
                : `${tr('Work', 'Kerja')} ${formatDurationCompact(ivCfg.workDurationSec)} / ${tr('Rec', 'Pulih')} ${formatDurationCompact(ivCfg.recoveryDurationSec)}`}{' '}
              × {ivCfg.targetRounds} • {tr('Cool', 'Pendinginan')} {formatDurationCompact(ivCfg.cooldownDurationSec)}
            </>
          )}
        </div>
      </section>

      <section
        className="mode-setup-strip"
        aria-label="Tempo Run Setup"
        hidden={!showTempoSetup}
      >
        <div className="preset-row">
          {Object.values(TEMPO_WORKOUT_PRESETS).map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="preset-pill"
              aria-pressed={tpCfg.presetId === preset.id}
              onClick={() => void manager.updateTempoConfig(preset)}
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            className="preset-pill preset-pill-custom"
            aria-pressed={tpCfg.presetId === 'custom'}
            onClick={onOpenStructuredSheet}
          >
            <i className="ri-sliders-horizontal-line" aria-hidden="true" />
            <span>Custom</span>
          </button>
        </div>
        <div className="mode-setup-summary tabular-nums">
          {tr('Warm', 'Pemanasan')} {formatDurationCompact(tpCfg.warmupDurationSec)} • Tempo{' '}
          {formatDurationCompact(tpCfg.tempoDurationSec)} @{' '}
          {formatPaceShort(tpCfg.targetPaceSecPerKm)}/km • {tr('Cool', 'Pendinginan')}{' '}
          {formatDurationCompact(tpCfg.cooldownDurationSec)}
        </div>
      </section>

      <section
        className="interval-guide-block"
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
            <span>{tr('Cool Down', 'Pendinginan')}</span>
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

      {showStructuredCard && structured && (
        <section
          className="interval-guide-block"
          data-phase={
            structured.phase === INTERVAL_PHASES.RECOVERY
              ? 'walk'
              : structured.phase === INTERVAL_PHASES.WARMUP ||
                  structured.phase === INTERVAL_PHASES.COOLDOWN
                ? 'cooldown'
                : 'run'
          }
          aria-label="Structured Workout Guide"
        >
          <div className="interval-guide-top">
            <div className="interval-guide-badges">
              <span
                className={`phase-badge ${
                  structured.phase === INTERVAL_PHASES.RECOVERY
                    ? 'phase-badge-walk'
                    : structured.phase === INTERVAL_PHASES.WARMUP ||
                        structured.phase === INTERVAL_PHASES.COOLDOWN
                      ? 'phase-badge-cooldown'
                      : 'phase-badge-run'
                }`}
              >
                {structured.phase === INTERVAL_PHASES.WARMUP
                  ? tr('WARM UP', 'PEMANASAN')
                  : structured.phase === INTERVAL_PHASES.WORK
                    ? tr('WORK', 'KERJA')
                    : structured.phase === INTERVAL_PHASES.RECOVERY
                      ? tr('RECOVERY', 'PEMULIHAN')
                      : structured.phase === INTERVAL_PHASES.COOLDOWN
                        ? tr('COOL DOWN', 'PENDINGINAN')
                        : structured.phase === INTERVAL_PHASES.COMPLETE
                          ? tr('COMPLETE', 'SELESAI')
                          : 'TEMPO'}
              </span>
              <span className="interval-round-label tabular-nums">
                {structured.mode === ACTIVITY_MODES.TEMPO && structured.targetPaceSecPerKm
                  ? `Target ${formatPaceShort(structured.targetPaceSecPerKm)} /km`
                  : structured.round > 0
                    ? `${tr('Round', 'Ronde')} ${structured.round} / ${structured.targetRounds}`
                    : tr('Warm-Up', 'Pemanasan')}
              </span>
            </div>
            {structured.tempoZone && (
              <span className={`tempo-zone-pill zone-${structured.tempoZone}`}>
                {structured.tempoZone === 'on_pace'
                  ? tr('ON PACE', 'PACE PAS')
                  : structured.tempoZone === 'too_fast'
                    ? tr('TOO FAST', 'TERLALU CEPAT')
                    : tr('TOO SLOW', 'TERLALU PELAN')}
              </span>
            )}
          </div>
          <div className="interval-guide-middle">
            <span className="interval-countdown tabular-nums">
              {structured.isDistanceBased
                ? `${Math.round(structured.remainingDistanceMeters ?? 0)} m`
                : formatDuration(Math.ceil((structured.remainingMs || 0) / 1000) * 1000)}
            </span>
            <div className="interval-meta-right">
              <span className="interval-next-label tabular-nums">
                {structured.phase === INTERVAL_PHASES.COMPLETE
                  ? tr('Ready to finish', 'Siap selesai')
                  : structured.nextPhase === INTERVAL_PHASES.COMPLETE
                    ? tr('Final stretch', 'Tahap akhir')
                    : structured.nextPhaseDistanceMeters && structured.nextPhaseDistanceMeters > 0
                      ? `${tr('Next:', 'Lanjut:')} ${
                          structured.nextPhase === INTERVAL_PHASES.WORK
                            ? tr('WORK', 'KERJA')
                            : structured.nextPhase === INTERVAL_PHASES.RECOVERY
                              ? tr('RECOVERY', 'PEMULIHAN')
                              : structured.nextPhase === INTERVAL_PHASES.COOLDOWN
                                ? tr('COOL DOWN', 'PENDINGINAN')
                                : structured.nextPhase.toUpperCase()
                        } ${structured.nextPhaseDistanceMeters}m`
                      : `${tr('Next:', 'Lanjut:')} ${
                          structured.nextPhase === INTERVAL_PHASES.WORK
                            ? tr('WORK', 'KERJA')
                            : structured.nextPhase === INTERVAL_PHASES.RECOVERY
                              ? tr('RECOVERY', 'PEMULIHAN')
                              : structured.nextPhase === INTERVAL_PHASES.COOLDOWN
                                ? tr('COOL DOWN', 'PENDINGINAN')
                                : structured.nextPhase.toUpperCase()
                        } ${formatDurationCompact(structured.nextPhaseDurationSec)}`}
              </span>
              <span className="interval-phase-cue">
                {structured.phase === INTERVAL_PHASES.COMPLETE
                  ? tr('All done! Hold finish to save.', 'Selesai! Tahan selesai untuk simpan.')
                  : structured.phase === INTERVAL_PHASES.WORK
                    ? tr('Controlled fast pace — stay strong!', 'Pace cepat terkontrol — tetap fokus!')
                    : structured.phase === INTERVAL_PHASES.RECOVERY
                      ? tr('Easy jog to recover', 'Jogging santai untuk pulih')
                      : structured.phase === INTERVAL_PHASES.TEMPO
                        ? tr('Hold steady tempo pace', 'Jaga pace tempo tetap stabil')
                        : structured.phase === INTERVAL_PHASES.WARMUP
                          ? tr('Easy warm-up pace', 'Pemanasan dengan pace santai')
                          : tr('Walk/jog easy to cool down', 'Jalan/jogging santai pendinginan')}
              </span>
            </div>
          </div>
          <div className="interval-progress-bar">
            <div
              className="interval-progress-fill"
              style={{ width: `${Math.min(100, Math.max(0, structured.progressPct)).toFixed(1)}%` }}
            />
          </div>
        </section>
      )}
    </>
  );
}

export const ModeAndIntervalControls = memo(ModeAndIntervalControlsBase, (prev, next) => {
  const a = prev.snap;
  const b = next.snap;
  if (
    prev.onOpenRunWalkSheet !== next.onOpenRunWalkSheet ||
    prev.onOpenStructuredSheet !== next.onOpenStructuredSheet ||
    prev.onOpenCoachSettings !== next.onOpenCoachSettings ||
    a.state !== b.state ||
    a.activityMode !== b.activityMode
  ) {
    return false;
  }
  const hasSession = a.state === WORKOUT_STATES.RECORDING || a.state === WORKOUT_STATES.PAUSED;
  // In standard Run or Walk during active session, this component is completely hidden -> 0 re-renders
  if (hasSession && (a.activityMode === ACTIVITY_MODES.RUN || a.activityMode === ACTIVITY_MODES.WALK)) {
    return true;
  }
  if (!hasSession) {
    return (
      a.runWalkConfig === b.runWalkConfig &&
      a.intervalConfig === b.intervalConfig &&
      a.tempoConfig === b.tempoConfig &&
      a.workoutGoal === b.workoutGoal &&
      a.paceGuardrail === b.paceGuardrail &&
      a.virtualPacer === b.virtualPacer &&
      a.metronome === b.metronome &&
      a.runContext === b.runContext &&
      a.runIntent === b.runIntent &&
      a.hydrationAlert === b.hydrationAlert &&
      a.uiPreferences?.experienceLevel === b.uiPreferences?.experienceLevel &&
      a.historyVersion === b.historyVersion
    );
  }
  return false;
});
