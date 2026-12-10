/**
 * Run-Walk Interval Guide Engine
 * Driven strictly by movingTimeMs so pausing freezes interval countdowns accurately.
 */

import {
  ACTIVITY_MODES,
  DEFAULT_RUN_WALK_CONFIG,
  INTERVAL_PHASES,
  RUN_WALK_PRESETS,
  computePhaseSummaryFromSplits,
  formatDurationCompact,
  formatDurationSpeech,
  normalizeRunWalkConfig,
  type ActivityMode,
  type IntervalCue,
  type IntervalGuideSnapshot,
  type IntervalPhase,
  type IntervalSplit,
  type PhaseSummary,
  type PhaseSummaryBucket,
  type RunWalkConfig,
  type RunWalkPreset,
  type SerializedIntervalGuide,
} from './interval-presets';

export * from './interval-presets';


export class IntervalGuideEngine {
  config: RunWalkConfig;
  active: boolean = false;
  phase: IntervalPhase = INTERVAL_PHASES.RUN;
  currentRound: number = 1;
  phaseInRound: 1 | 2 = 1;
  phaseStartMovingMs: number = 0;
  phaseStartDistanceMeters: number = 0;
  announcedTicks: Set<number> = new Set();
  halfwayAnnounced: boolean = false;
  intervalSplits: IntervalSplit[] = [];

  constructor(initialConfig: Partial<RunWalkConfig> = DEFAULT_RUN_WALK_CONFIG) {
    this.config = normalizeRunWalkConfig(initialConfig, DEFAULT_RUN_WALK_CONFIG);
    this.reset();
  }

  reset(): void {
    this.active = false;
    this.phase = this.config.startWith;
    this.currentRound = 1;
    this.phaseInRound = 1;
    this.phaseStartMovingMs = 0;
    this.phaseStartDistanceMeters = 0;
    this.announcedTicks = new Set();
    this.halfwayAnnounced = false;
    this.intervalSplits = [];
  }

  configure(partial: Partial<RunWalkConfig> = {}): RunWalkConfig {
    this.config = normalizeRunWalkConfig(partial, this.config);
    if (!this.active) {
      this.phase = this.config.startWith;
    }
    return { ...this.config };
  }

  getConfig(): RunWalkConfig {
    return { ...this.config };
  }

  #getPhaseDurationSec(phase: IntervalPhase): number {
    if (phase === INTERVAL_PHASES.RUN) return this.config.runDurationSec;
    if (phase === INTERVAL_PHASES.WALK) return this.config.walkDurationSec;
    if (phase === INTERVAL_PHASES.COOLDOWN) return this.config.cooldownDurationSec;
    return 0;
  }

  #getNextPhaseInfo(): { phase: IntervalPhase; durationSec: number } {
    if (this.phase === INTERVAL_PHASES.COOLDOWN) {
      return { phase: INTERVAL_PHASES.COMPLETE, durationSec: 0 };
    }
    if (this.phase === INTERVAL_PHASES.COMPLETE) {
      return { phase: INTERVAL_PHASES.COMPLETE, durationSec: 0 };
    }
    if (this.phaseInRound === 2) {
      if (this.config.targetRounds > 0 && this.currentRound >= this.config.targetRounds) {
        return this.config.cooldownDurationSec > 0
          ? { phase: INTERVAL_PHASES.COOLDOWN, durationSec: this.config.cooldownDurationSec }
          : { phase: INTERVAL_PHASES.COMPLETE, durationSec: 0 };
      }
      const nextP = this.config.startWith;
      return { phase: nextP, durationSec: this.#getPhaseDurationSec(nextP) };
    }
    const secondP =
      this.config.startWith === INTERVAL_PHASES.RUN
        ? INTERVAL_PHASES.WALK
        : INTERVAL_PHASES.RUN;
    return { phase: secondP, durationSec: this.#getPhaseDurationSec(secondP) };
  }

  #pushSplit(
    phase: IntervalPhase,
    round: number,
    durationMs: number,
    distanceMeters: number,
    cumulativeMovingTimeMs: number
  ): void {
    const safeDur = Math.max(0, durationMs);
    const safeDist = Math.max(0, distanceMeters);
    const paceSecPerKm =
      safeDur > 0 && safeDist >= 10 ? safeDur / 1000 / (safeDist / 1000) : null;
    this.intervalSplits.push({
      index: this.intervalSplits.length + 1,
      phase,
      round,
      durationMs: safeDur,
      distanceMeters: safeDist,
      paceSecPerKm,
      cumulativeMovingTimeMs: Math.max(0, cumulativeMovingTimeMs),
    });
  }

  start(
    movingTimeMs: number = 0,
    distanceMeters: number = 0
  ): { phase: IntervalPhase; round: number; durationSec: number } {
    this.reset();
    this.active = true;
    this.phase = this.config.startWith;
    this.currentRound = 1;
    this.phaseInRound = 1;
    this.phaseStartMovingMs = Math.max(0, movingTimeMs);
    this.phaseStartDistanceMeters = Math.max(0, distanceMeters);
    return {
      phase: this.phase,
      round: this.currentRound,
      durationSec: this.#getPhaseDurationSec(this.phase),
    };
  }

  /**
   * Advances interval state using current movingTimeMs & movingDistanceMeters.
   * Emits cue objects for countdown ticks (3-2-1), halfway cooldown, phase transitions, and completion.
   */
  update(
    movingTimeMs: number = 0,
    distanceMeters: number = 0
  ): { cues: IntervalCue[]; phaseChanged: boolean } {
    const cues: IntervalCue[] = [];
    if (!this.active || this.phase === INTERVAL_PHASES.COMPLETE) {
      return { cues, phaseChanged: false };
    }

    let phaseChanged = false;
    let safety = 0;

    while (this.active && (this.phase as IntervalPhase) !== INTERVAL_PHASES.COMPLETE && safety < 24) {
      safety += 1;
      const durMs = this.#getPhaseDurationSec(this.phase) * 1000;
      if (durMs <= 0) break;

      const elapsedMs = movingTimeMs - this.phaseStartMovingMs;
      if (elapsedMs < durMs) {
        const remainingMs = durMs - elapsedMs;

        // 3-2-1 countdown ticks in the last ~3 seconds of a phase (resilient to 1000ms UI ticks)
        const remSec = Math.ceil(remainingMs / 1000);
        if (remSec === 3 && remainingMs <= 3400 && !this.announcedTicks.has(3)) {
          this.announcedTicks.add(3);
          cues.push({ type: 'COUNTDOWN_TICK', step: 3 });
        } else if (remSec === 2 && remainingMs <= 2400 && !this.announcedTicks.has(2)) {
          this.announcedTicks.add(2);
          cues.push({ type: 'COUNTDOWN_TICK', step: 2 });
        } else if (remSec === 1 && remainingMs <= 1400 && remainingMs > 100 && !this.announcedTicks.has(1)) {
          this.announcedTicks.add(1);
          cues.push({ type: 'COUNTDOWN_TICK', step: 1 });
        }

        // Halfway reminder during Cool Down if >= 2 minutes
        if (
          this.phase === INTERVAL_PHASES.COOLDOWN &&
          !this.halfwayAnnounced &&
          durMs >= 120000 &&
          remainingMs <= durMs / 2 &&
          remainingMs > 10000
        ) {
          this.halfwayAnnounced = true;
          cues.push({
            type: 'COOLDOWN_HALFWAY',
            remainingSec: Math.round(remainingMs / 1000),
          });
        }
        break;
      }

      // Close finished phase split cleanly at phase boundary
      const boundaryMovingMs = this.phaseStartMovingMs + durMs;
      const ratio = elapsedMs > 0 ? Math.min(1, durMs / elapsedMs) : 1;
      const totalDeltaDist = Math.max(0, distanceMeters - this.phaseStartDistanceMeters);
      const splitDist = totalDeltaDist * ratio;

      this.#pushSplit(this.phase, this.currentRound, durMs, splitDist, boundaryMovingMs);

      const nextInfo = this.#getNextPhaseInfo();
      const prevPhase = this.phase;
      this.phaseStartMovingMs = boundaryMovingMs;
      this.phaseStartDistanceMeters += splitDist;
      this.announcedTicks = new Set();
      this.halfwayAnnounced = false;
      phaseChanged = true;

      if (nextInfo.phase === INTERVAL_PHASES.COMPLETE) {
        this.phase = INTERVAL_PHASES.COMPLETE;
        this.active = false;
        cues.push({
          type:
            prevPhase === INTERVAL_PHASES.COOLDOWN
              ? 'COOLDOWN_COMPLETE'
              : 'GUIDE_COMPLETE',
        });
        break;
      }

      if (nextInfo.phase === INTERVAL_PHASES.COOLDOWN) {
        this.phase = INTERVAL_PHASES.COOLDOWN;
        cues.push({
          type: 'PHASE_SWITCH',
          phase: INTERVAL_PHASES.COOLDOWN,
          round: this.currentRound,
          durationSec: this.config.cooldownDurationSec,
        });
      } else {
        if (this.phaseInRound === 2) {
          this.currentRound += 1;
          this.phaseInRound = 1;
        } else {
          this.phaseInRound = 2;
        }
        this.phase = nextInfo.phase;
        cues.push({
          type: 'PHASE_SWITCH',
          phase: this.phase,
          round: this.currentRound,
          durationSec: this.#getPhaseDurationSec(this.phase),
        });
      }
    }

    return { cues, phaseChanged };
  }

  /**
   * Manually enters Cool Down from active RUN or WALK phase (especially useful in Open rounds).
   */
  triggerCooldownNow(
    movingTimeMs: number = 0,
    distanceMeters: number = 0
  ): { ok: boolean; cue: IntervalCue | null } {
    if (
      !this.active ||
      (this.phase !== INTERVAL_PHASES.RUN && this.phase !== INTERVAL_PHASES.WALK) ||
      this.config.cooldownDurationSec <= 0
    ) {
      return { ok: false, cue: null };
    }

    const elapsedMs = Math.max(0, movingTimeMs - this.phaseStartMovingMs);
    const deltaDist = Math.max(0, distanceMeters - this.phaseStartDistanceMeters);
    if (elapsedMs >= 1000) {
      this.#pushSplit(this.phase, this.currentRound, elapsedMs, deltaDist, movingTimeMs);
    }

    this.phase = INTERVAL_PHASES.COOLDOWN;
    this.phaseStartMovingMs = Math.max(0, movingTimeMs);
    this.phaseStartDistanceMeters = Math.max(0, distanceMeters);
    this.announcedTicks = new Set();
    this.halfwayAnnounced = false;

    return {
      ok: true,
      cue: {
        type: 'PHASE_SWITCH',
        phase: INTERVAL_PHASES.COOLDOWN,
        round: this.currentRound,
        durationSec: this.config.cooldownDurationSec,
      },
    };
  }

  finalize(
    movingTimeMs: number = 0,
    distanceMeters: number = 0
  ): { intervalSplits: IntervalSplit[]; phaseSummary: PhaseSummary } {
    if (this.active && this.phase !== INTERVAL_PHASES.COMPLETE) {
      const elapsedMs = Math.max(0, movingTimeMs - this.phaseStartMovingMs);
      const deltaDist = Math.max(0, distanceMeters - this.phaseStartDistanceMeters);
      if (elapsedMs >= 1000) {
        this.#pushSplit(this.phase, this.currentRound, elapsedMs, deltaDist, movingTimeMs);
      }
    }
    this.active = false;
    return {
      intervalSplits: [...this.intervalSplits],
      phaseSummary: computePhaseSummaryFromSplits(this.intervalSplits),
    };
  }

  getSnapshot(movingTimeMs: number = 0, _distanceMeters: number = 0): IntervalGuideSnapshot {
    const durMs = this.#getPhaseDurationSec(this.phase) * 1000;
    const elapsedMs =
      this.active && this.phase !== INTERVAL_PHASES.COMPLETE
        ? Math.max(0, movingTimeMs - this.phaseStartMovingMs)
        : 0;
    const remainingMs = durMs > 0 ? Math.max(0, durMs - elapsedMs) : 0;
    const progressPct = durMs > 0 ? Math.min(100, Math.max(0, (elapsedMs / durMs) * 100)) : 100;
    const nextInfo = this.#getNextPhaseInfo();

    return {
      active: this.active,
      phase: this.phase,
      round: this.currentRound,
      targetRounds: this.config.targetRounds,
      nextPhase: nextInfo.phase,
      nextPhaseDurationSec: nextInfo.durationSec,
      phaseDurationMs: durMs,
      phaseElapsedMs: elapsedMs,
      remainingMs,
      progressPct,
      canTriggerCooldown:
        this.active &&
        (this.phase === INTERVAL_PHASES.RUN || this.phase === INTERVAL_PHASES.WALK) &&
        this.config.cooldownDurationSec > 0,
      intervalSplits: [...this.intervalSplits],
      phaseSummary: computePhaseSummaryFromSplits(this.intervalSplits),
      config: { ...this.config },
    };
  }

  serialize(): SerializedIntervalGuide {
    return {
      config: { ...this.config },
      active: this.active,
      phase: this.phase,
      currentRound: this.currentRound,
      phaseInRound: this.phaseInRound,
      phaseStartMovingMs: this.phaseStartMovingMs,
      phaseStartDistanceMeters: this.phaseStartDistanceMeters,
      announcedTicks: Array.from(this.announcedTicks),
      halfwayAnnounced: this.halfwayAnnounced,
      intervalSplits: [...this.intervalSplits],
    };
  }

  restore(saved: Partial<SerializedIntervalGuide> | null | undefined): void {
    this.reset();
    if (!saved || typeof saved !== 'object') return;
    if (saved.config) {
      this.config = normalizeRunWalkConfig(saved.config, DEFAULT_RUN_WALK_CONFIG);
    }
    this.active = Boolean(saved.active);
    this.phase = saved.phase || this.config.startWith;
    this.currentRound = Math.max(1, saved.currentRound || 1);
    this.phaseInRound = saved.phaseInRound === 2 ? 2 : 1;
    this.phaseStartMovingMs = Math.max(0, saved.phaseStartMovingMs || 0);
    this.phaseStartDistanceMeters = Math.max(0, saved.phaseStartDistanceMeters || 0);
    this.announcedTicks = new Set(Array.isArray(saved.announcedTicks) ? saved.announcedTicks : []);
    this.halfwayAnnounced = Boolean(saved.halfwayAnnounced);
    this.intervalSplits = Array.isArray(saved.intervalSplits) ? [...saved.intervalSplits] : [];
  }
}
