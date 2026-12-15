import {
  ACTIVITY_MODES,
  INTERVAL_PHASES,
  type ActivityMode,
  type IntervalPhase,
  type IntervalSplit,
} from './interval-presets';
import {
  evaluateTempoPaceZone,
  normalizeIntervalConfig,
  normalizeTempoConfig,
  sanitizeCustomSteps,
  type IntervalWorkoutConfig,
  type TempoPaceZone,
  type TempoWorkoutConfig,
} from './structured-presets';

export * from './structured-presets';

interface PlanStep {
  phase: IntervalPhase;
  round: number;
  durationSec: number;
  distanceTargetMeters?: number;
}

export interface StructuredGuideSnapshot {
  active: boolean;
  mode: ActivityMode;
  phase: IntervalPhase;
  round: number;
  targetRounds: number;
  nextPhase: IntervalPhase;
  nextPhaseDurationSec: number;
  nextPhaseDistanceMeters?: number | null;
  phaseDurationMs: number;
  phaseElapsedMs: number;
  remainingMs: number;
  isDistanceBased?: boolean;
  targetDistanceMeters?: number | null;
  remainingDistanceMeters?: number | null;
  progressPct: number;
  targetPaceSecPerKm: number | null;
  tempoZone: TempoPaceZone;
  splits: IntervalSplit[];
}

export type StructuredCue =
  | { type: 'COUNTDOWN_TICK'; step: 1 | 2 | 3 }
  | { type: 'DISTANCE_APPROACHING'; remainingMeters: number }
  | {
      type: 'PHASE_SWITCH';
      phase: IntervalPhase;
      round: number;
      durationSec: number;
      distanceTargetMeters?: number;
      isFinalRound?: boolean;
    }
  | { type: 'TEMPO_PACE_CHECK'; zone: Exclude<TempoPaceZone, null>; targetPaceSecPerKm: number }
  | { type: 'GUIDE_COMPLETE' };

export interface SerializedStructuredGuide {
  mode: ActivityMode;
  steps: PlanStep[];
  stepIndex: number;
  active: boolean;
  targetRounds: number;
  targetPaceSecPerKm: number | null;
  toleranceSecPerKm: number;
  stepStartMovingMs: number;
  stepStartDistMeters: number;
  announcedTicks: number[];
  lastTempoCheckMs: number;
  splits: IntervalSplit[];
}

export class StructuredWorkoutEngine {
  mode: ActivityMode = ACTIVITY_MODES.INTERVAL;
  steps: PlanStep[] = [];
  stepIndex = 0;
  active = false;
  targetRounds = 0;
  targetPaceSecPerKm: number | null = null;
  toleranceSecPerKm = 15;
  stepStartMovingMs = 0;
  stepStartDistMeters = 0;
  announcedTicks = new Set<number>();
  lastTempoCheckMs = 0;
  private lastTempoUpdateMs: number | null = null;
  private tempoOutOfZoneSinceMs: number | null = null;
  private tempoOutOfZoneType: 'too_fast' | 'too_slow' | null = null;
  private tempoConsecutiveSlow = 0;
  splits: IntervalSplit[] = [];

  reset(): void {
    this.active = false;
    this.stepIndex = 0;
    this.stepStartMovingMs = 0;
    this.stepStartDistMeters = 0;
    this.announcedTicks.clear();
    this.lastTempoCheckMs = 0;
    this.lastTempoUpdateMs = null;
    this.tempoOutOfZoneSinceMs = null;
    this.tempoOutOfZoneType = null;
    this.tempoConsecutiveSlow = 0;
    this.splits = [];
  }

  configureInterval(cfg: IntervalWorkoutConfig): void {
    this.mode = ACTIVITY_MODES.INTERVAL;
    this.targetPaceSecPerKm = null;
    const custom = sanitizeCustomSteps(cfg.customSteps);
    if (custom.length > 0) {
      let workRound = 0;
      const plan: PlanStep[] = custom.map((s) => {
        if (s.phase === 'work' || s.phase === 'tempo') {
          workRound += 1;
        }
        return {
          phase: s.phase as IntervalPhase,
          round: s.phase === 'warmup' ? 0 : Math.max(1, workRound),
          durationSec: s.distanceTargetMeters ? 0 : s.durationSec,
          distanceTargetMeters: s.distanceTargetMeters,
        };
      });
      this.targetRounds = Math.max(1, workRound);
      this.steps = plan;
      return;
    }

    this.targetRounds = cfg.targetRounds;
    const isDist = cfg.unit === 'distance';
    const workDist = Math.max(100, cfg.workDistanceMeters ?? 400);
    const recDist = Math.max(50, cfg.recoveryDistanceMeters ?? 200);
    const plan: PlanStep[] = [];
    if (cfg.warmupDurationSec > 0) {
      plan.push({ phase: INTERVAL_PHASES.WARMUP, round: 0, durationSec: cfg.warmupDurationSec });
    }
    for (let r = 1; r <= cfg.targetRounds; r += 1) {
      plan.push({
        phase: INTERVAL_PHASES.WORK,
        round: r,
        durationSec: isDist ? 0 : cfg.workDurationSec,
        distanceTargetMeters: isDist ? workDist : undefined,
      });
      if (r < cfg.targetRounds || cfg.cooldownDurationSec === 0) {
        plan.push({
          phase: INTERVAL_PHASES.RECOVERY,
          round: r,
          durationSec: isDist ? 0 : cfg.recoveryDurationSec,
          distanceTargetMeters: isDist ? recDist : undefined,
        });
      }
    }
    if (cfg.cooldownDurationSec > 0) {
      plan.push({
        phase: INTERVAL_PHASES.COOLDOWN,
        round: cfg.targetRounds,
        durationSec: cfg.cooldownDurationSec,
      });
    }
    this.steps = plan;
  }

  configureTempo(cfg: TempoWorkoutConfig): void {
    this.mode = ACTIVITY_MODES.TEMPO;
    this.targetRounds = 1;
    this.targetPaceSecPerKm = cfg.targetPaceSecPerKm;
    this.toleranceSecPerKm = cfg.toleranceSecPerKm;
    const plan: PlanStep[] = [];
    if (cfg.warmupDurationSec > 0) {
      plan.push({ phase: INTERVAL_PHASES.WARMUP, round: 0, durationSec: cfg.warmupDurationSec });
    }
    plan.push({ phase: INTERVAL_PHASES.TEMPO, round: 1, durationSec: cfg.tempoDurationSec });
    if (cfg.cooldownDurationSec > 0) {
      plan.push({
        phase: INTERVAL_PHASES.COOLDOWN,
        round: 1,
        durationSec: cfg.cooldownDurationSec,
      });
    }
    this.steps = plan;
  }

  start(movingTimeMs = 0, distMeters = 0): PlanStep | null {
    this.reset();
    if (this.steps.length === 0) return null;
    this.active = true;
    this.stepStartMovingMs = movingTimeMs;
    this.stepStartDistMeters = distMeters;
    this.lastTempoCheckMs = movingTimeMs;
    return this.steps[0];
  }

  getCurrentPhase(): IntervalPhase {
    if (!this.active || this.stepIndex >= this.steps.length) return INTERVAL_PHASES.COMPLETE;
    return this.steps[this.stepIndex].phase;
  }

  #recordSplit(step: PlanStep, endMovingMs: number, endDistMeters: number): void {
    const durMs = Math.max(0, endMovingMs - this.stepStartMovingMs);
    const dist = Math.max(0, endDistMeters - this.stepStartDistMeters);
    if (durMs < 2000) return;
    this.splits.push({
      index: this.splits.length + 1,
      phase: step.phase,
      round: step.round,
      durationMs: durMs,
      distanceMeters: dist,
      paceSecPerKm: dist >= 10 ? durMs / 1000 / (dist / 1000) : null,
      cumulativeMovingTimeMs: endMovingMs,
    });
  }

  update(
    movingTimeMs: number,
    distMeters: number,
    currentPaceSecPerKm: number | null
  ): { cues: StructuredCue[]; phaseChanged: boolean } {
    const cues: StructuredCue[] = [];
    let phaseChanged = false;
    if (!this.active || this.stepIndex >= this.steps.length) {
      return { cues, phaseChanged };
    }

    let safety = 0;
    while (this.active && this.stepIndex < this.steps.length && safety < 24) {
      safety += 1;
      const cur = this.steps[this.stepIndex];
      const isDistStep =
        typeof cur.distanceTargetMeters === 'number' && cur.distanceTargetMeters > 0;

      if (isDistStep) {
        const targetDist = cur.distanceTargetMeters!;
        const stepDist = Math.max(0, distMeters - this.stepStartDistMeters);
        if (stepDist < targetDist) {
          const remMeters = targetDist - stepDist;
          if (targetDist >= 150 && remMeters <= 50 && remMeters > 0 && !this.announcedTicks.has(50)) {
            this.announcedTicks.add(50);
            cues.push({ type: 'DISTANCE_APPROACHING', remainingMeters: 50 });
          }
          break;
        }
        const totalDeltaMs = Math.max(0, movingTimeMs - this.stepStartMovingMs);
        const ratio = stepDist > 0 ? Math.min(1, targetDist / stepDist) : 1;
        const boundaryMovingMs = this.stepStartMovingMs + totalDeltaMs * ratio;
        const splitEndDist = this.stepStartDistMeters + targetDist;

        this.#recordSplit(cur, boundaryMovingMs, splitEndDist);
        this.stepIndex += 1;
        this.stepStartMovingMs = boundaryMovingMs;
        this.stepStartDistMeters = splitEndDist;
        this.announcedTicks.clear();
        this.lastTempoCheckMs = boundaryMovingMs;
        phaseChanged = true;

        if (this.stepIndex < this.steps.length) {
          const next = this.steps[this.stepIndex];
          const isFinalRound =
            next.phase === INTERVAL_PHASES.WORK &&
            this.targetRounds >= 2 &&
            next.round === this.targetRounds;
          cues.push({
            type: 'PHASE_SWITCH',
            phase: next.phase,
            round: next.round,
            durationSec: next.durationSec,
            distanceTargetMeters: next.distanceTargetMeters,
            ...(isFinalRound ? { isFinalRound: true } : {}),
          });
        } else {
          this.active = false;
          cues.push({ type: 'GUIDE_COMPLETE' });
          break;
        }
        continue;
      }

      const durMs = cur.durationSec * 1000;
      if (durMs <= 0) {
        this.stepIndex += 1;
        continue;
      }

      const elapsed = Math.max(0, movingTimeMs - this.stepStartMovingMs);
      if (elapsed < durMs) {
        const remaining = Math.max(0, durMs - elapsed);
        const remSec = Math.ceil(remaining / 1000);
        if (remSec >= 1 && remSec <= 3 && !this.announcedTicks.has(remSec)) {
          this.announcedTicks.add(remSec);
          cues.push({ type: 'COUNTDOWN_TICK', step: remSec as 1 | 2 | 3 });
        }

        if (cur.phase === INTERVAL_PHASES.TEMPO && this.targetPaceSecPerKm !== null) {
          const dtFromPrevUpdate =
            this.lastTempoUpdateMs !== null ? movingTimeMs - this.lastTempoUpdateMs : Infinity;
          this.lastTempoUpdateMs = movingTimeMs;

          const zone = evaluateTempoPaceZone(
            currentPaceSecPerKm,
            this.targetPaceSecPerKm,
            this.toleranceSecPerKm
          );

          if (zone === 'too_fast' || zone === 'too_slow') {
            if (this.tempoOutOfZoneType !== zone || this.tempoOutOfZoneSinceMs === null) {
              this.tempoOutOfZoneType = zone;
              this.tempoOutOfZoneSinceMs = movingTimeMs;
              if (zone === 'too_fast') this.tempoConsecutiveSlow = 0;
            }
          } else {
            this.tempoOutOfZoneSinceMs = null;
            this.tempoOutOfZoneType = null;
            if (zone === 'on_pace') this.tempoConsecutiveSlow = 0;
          }

          // Anti-nagging fatigue backoff: widen tempo slow checks from 2m to 4m after 2 consecutive slow alerts
          const tempoIntervalMs =
            zone === 'too_slow' && this.tempoConsecutiveSlow >= 2 ? 240000 : 120000;
          // Anti-spike sustain guard: on continuous 1 Hz ticks, require >= 10s sustained out-of-zone
          const isSustainedOrJump =
            zone === 'on_pace' ||
            dtFromPrevUpdate > 10000 ||
            (this.tempoOutOfZoneSinceMs !== null &&
              movingTimeMs - this.tempoOutOfZoneSinceMs >= 10000);

          if (
            zone &&
            elapsed >= 45000 &&
            movingTimeMs - this.lastTempoCheckMs >= tempoIntervalMs &&
            isSustainedOrJump
          ) {
            this.lastTempoCheckMs = movingTimeMs;
            if (zone === 'too_slow') {
              this.tempoConsecutiveSlow += 1;
            } else {
              this.tempoConsecutiveSlow = 0;
            }
            cues.push({
              type: 'TEMPO_PACE_CHECK',
              zone,
              targetPaceSecPerKm: this.targetPaceSecPerKm,
            });
          }
        }
        break;
      }

      // Close finished phase cleanly at exact boundary (no cumulative drift) with interpolated distance
      const boundaryMovingMs = this.stepStartMovingMs + durMs;
      const ratio = elapsed > 0 ? Math.min(1, durMs / elapsed) : 1;
      const totalDeltaDist = Math.max(0, distMeters - this.stepStartDistMeters);
      const splitEndDist = this.stepStartDistMeters + totalDeltaDist * ratio;

      this.#recordSplit(cur, boundaryMovingMs, splitEndDist);
      this.stepIndex += 1;
      this.stepStartMovingMs = boundaryMovingMs;
      this.stepStartDistMeters = splitEndDist;
      this.announcedTicks.clear();
      this.lastTempoCheckMs = boundaryMovingMs;
      phaseChanged = true;

      if (this.stepIndex < this.steps.length) {
        const next = this.steps[this.stepIndex];
        const isFinalRound =
          next.phase === INTERVAL_PHASES.WORK &&
          this.targetRounds >= 2 &&
          next.round === this.targetRounds;
        cues.push({
          type: 'PHASE_SWITCH',
          phase: next.phase,
          round: next.round,
          durationSec: next.durationSec,
          distanceTargetMeters: next.distanceTargetMeters,
          ...(isFinalRound ? { isFinalRound: true } : {}),
        });
      } else {
        this.active = false;
        cues.push({ type: 'GUIDE_COMPLETE' });
        break;
      }
    }

    return { cues, phaseChanged };
  }

  serialize(): SerializedStructuredGuide {
    return {
      mode: this.mode,
      steps: this.steps.map((s) => ({ ...s })),
      stepIndex: this.stepIndex,
      active: this.active,
      targetRounds: this.targetRounds,
      targetPaceSecPerKm: this.targetPaceSecPerKm,
      toleranceSecPerKm: this.toleranceSecPerKm,
      stepStartMovingMs: this.stepStartMovingMs,
      stepStartDistMeters: this.stepStartDistMeters,
      announcedTicks: Array.from(this.announcedTicks),
      lastTempoCheckMs: this.lastTempoCheckMs,
      splits: [...this.splits],
    };
  }

  restore(saved: Partial<SerializedStructuredGuide> | null | undefined): void {
    this.reset();
    if (!saved || typeof saved !== 'object') return;
    if (saved.mode === ACTIVITY_MODES.TEMPO || saved.mode === ACTIVITY_MODES.INTERVAL) {
      this.mode = saved.mode;
    }
    if (Array.isArray(saved.steps) && saved.steps.length > 0) {
      this.steps = saved.steps.map((s) => ({ ...s }));
    }
    this.stepIndex = Math.max(0, Math.min(this.steps.length, saved.stepIndex ?? 0));
    this.active = Boolean(saved.active) && this.stepIndex < this.steps.length;
    this.targetRounds = Math.max(0, saved.targetRounds ?? this.targetRounds);
    this.targetPaceSecPerKm =
      typeof saved.targetPaceSecPerKm === 'number' && Number.isFinite(saved.targetPaceSecPerKm)
        ? saved.targetPaceSecPerKm
        : null;
    this.toleranceSecPerKm =
      typeof saved.toleranceSecPerKm === 'number' && Number.isFinite(saved.toleranceSecPerKm)
        ? saved.toleranceSecPerKm
        : 15;
    this.stepStartMovingMs = Math.max(0, saved.stepStartMovingMs ?? 0);
    this.stepStartDistMeters = Math.max(0, saved.stepStartDistMeters ?? 0);
    this.announcedTicks = new Set(Array.isArray(saved.announcedTicks) ? saved.announcedTicks : []);
    this.lastTempoCheckMs = Math.max(0, saved.lastTempoCheckMs ?? this.stepStartMovingMs);
    this.splits = Array.isArray(saved.splits) ? [...saved.splits] : [];
  }

  finalize(movingTimeMs: number, distMeters: number): IntervalSplit[] {
    if (this.active && this.stepIndex < this.steps.length) {
      this.#recordSplit(this.steps[this.stepIndex], movingTimeMs, distMeters);
    }
    this.active = false;
    return [...this.splits];
  }

  getSnapshot(
    movingTimeMs: number,
    currentPaceSecPerKm: number | null,
    distMeters = 0
  ): StructuredGuideSnapshot | null {
    if (this.steps.length === 0) return null;
    if (this.stepIndex >= this.steps.length) {
      return {
        active: this.active,
        mode: this.mode,
        phase: INTERVAL_PHASES.COMPLETE,
        round: this.targetRounds,
        targetRounds: this.targetRounds,
        nextPhase: INTERVAL_PHASES.COMPLETE,
        nextPhaseDurationSec: 0,
        nextPhaseDistanceMeters: null,
        phaseDurationMs: 0,
        phaseElapsedMs: 0,
        remainingMs: 0,
        isDistanceBased: false,
        targetDistanceMeters: null,
        remainingDistanceMeters: null,
        progressPct: 100,
        targetPaceSecPerKm: this.targetPaceSecPerKm,
        tempoZone: null,
        splits: [...this.splits],
      };
    }
    const cur = this.steps[this.stepIndex];
    const next = this.steps[this.stepIndex + 1];
    const isDistStep =
      typeof cur.distanceTargetMeters === 'number' && cur.distanceTargetMeters > 0;
    const durMs = cur.durationSec * 1000;
    const elapsed = this.active ? Math.max(0, movingTimeMs - this.stepStartMovingMs) : 0;
    const remaining = isDistStep ? 0 : Math.max(0, durMs - elapsed);
    const stepDist = this.active ? Math.max(0, distMeters - this.stepStartDistMeters) : 0;
    const targetDist = isDistStep ? cur.distanceTargetMeters! : null;
    const remainingDist = targetDist !== null ? Math.max(0, targetDist - stepDist) : null;
    const progressPct = isDistStep
      ? targetDist! > 0
        ? Math.min(100, (stepDist / targetDist!) * 100)
        : 0
      : durMs > 0
        ? Math.min(100, (elapsed / durMs) * 100)
        : 0;
    const tempoZone =
      cur.phase === INTERVAL_PHASES.TEMPO && this.targetPaceSecPerKm !== null
        ? evaluateTempoPaceZone(
            currentPaceSecPerKm,
            this.targetPaceSecPerKm,
            this.toleranceSecPerKm
          )
        : null;

    return {
      active: this.active,
      mode: this.mode,
      phase: cur.phase,
      round: cur.round,
      targetRounds: this.targetRounds,
      nextPhase: next ? next.phase : INTERVAL_PHASES.COMPLETE,
      nextPhaseDurationSec: next ? next.durationSec : 0,
      nextPhaseDistanceMeters: next?.distanceTargetMeters ?? null,
      phaseDurationMs: durMs,
      phaseElapsedMs: elapsed,
      remainingMs: remaining,
      isDistanceBased: isDistStep,
      targetDistanceMeters: targetDist,
      remainingDistanceMeters: remainingDist,
      progressPct,
      targetPaceSecPerKm: this.targetPaceSecPerKm,
      tempoZone,
      splits: [...this.splits],
    };
  }
}
