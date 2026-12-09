/**
 * Interval Guide Engine (Run-Walk + Cool Down)
 * Pure moving-time state machine for beginner-friendly Run/Walk guidance and separated phase splits.
 * Pause-safe: countdowns & splits advance strictly on movingTimeMs, never wall clock during Pause.
 */

export const ACTIVITY_MODES = Object.freeze({
  RUN: 'run',
  WALK: 'walk',
  RUN_WALK: 'run_walk',
});

export const INTERVAL_PHASES = Object.freeze({
  RUN: 'run',
  WALK: 'walk',
  COOLDOWN: 'cooldown',
  COMPLETE: 'complete',
});

export const RUN_WALK_PRESETS = Object.freeze({
  '1_1': { id: '1_1', label: '1m / 1m', runDurationSec: 60, walkDurationSec: 60 },
  '2_1': { id: '2_1', label: '2m / 1m', runDurationSec: 120, walkDurationSec: 60 },
  '3_1': { id: '3_1', label: '3m / 1m', runDurationSec: 180, walkDurationSec: 60 },
  '5_1': { id: '5_1', label: '5m / 1m', runDurationSec: 300, walkDurationSec: 60 },
});

export const DEFAULT_RUN_WALK_CONFIG = Object.freeze({
  presetId: '1_1',
  runDurationSec: 60,
  walkDurationSec: 60,
  cooldownDurationSec: 120,
  targetRounds: 0, // 0 = Open rounds until manual Cool Down or Finish
  startWith: 'run',
});

function clampInt(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function normalizeRunWalkConfig(partial = {}, base = DEFAULT_RUN_WALK_CONFIG) {
  const runDurationSec = clampInt(partial.runDurationSec, 15, 3600, base.runDurationSec);
  const walkDurationSec = clampInt(partial.walkDurationSec, 15, 3600, base.walkDurationSec);
  const cooldownDurationSec = clampInt(
    partial.cooldownDurationSec,
    0,
    1800,
    base.cooldownDurationSec
  );
  const targetRounds = clampInt(partial.targetRounds, 0, 50, base.targetRounds);
  const startWith =
    partial.startWith === 'walk' || partial.startWith === 'run'
      ? partial.startWith
      : base.startWith;

  let presetId = 'custom';
  for (const preset of Object.values(RUN_WALK_PRESETS)) {
    if (
      preset.runDurationSec === runDurationSec &&
      preset.walkDurationSec === walkDurationSec
    ) {
      presetId = preset.id;
      break;
    }
  }

  return {
    presetId,
    runDurationSec,
    walkDurationSec,
    cooldownDurationSec,
    targetRounds,
    startWith,
  };
}

export function formatDurationSpeech(totalSec) {
  const safe = Math.max(0, Math.round(totalSec || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) {
    return `${secs} ${secs === 1 ? 'second' : 'seconds'}`;
  }
  const minText = `${mins} ${mins === 1 ? 'minute' : 'minutes'}`;
  if (secs === 0) return minText;
  return `${minText} and ${secs} ${secs === 1 ? 'second' : 'seconds'}`;
}

export function formatDurationCompact(totalSec) {
  const safe = Math.max(0, Math.round(totalSec || 0));
  if (safe === 0) return 'Off';
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs}s`;
  if (secs === 0) return `${mins}m`;
  return `${mins}m ${secs}s`;
}

export function computePhaseSummaryFromSplits(splits = []) {
  const summary = {
    run: { durationMs: 0, distanceMeters: 0, paceSecPerKm: null, count: 0 },
    walk: { durationMs: 0, distanceMeters: 0, paceSecPerKm: null, count: 0 },
    cooldown: { durationMs: 0, distanceMeters: 0, paceSecPerKm: null, count: 0 },
  };

  for (const s of Array.isArray(splits) ? splits : []) {
    const bucket = summary[s?.phase];
    if (!bucket) continue;
    bucket.durationMs += Math.max(0, s.durationMs || 0);
    bucket.distanceMeters += Math.max(0, s.distanceMeters || 0);
    bucket.count += 1;
  }

  for (const key of Object.keys(summary)) {
    const b = summary[key];
    if (b.durationMs > 0 && b.distanceMeters >= 10) {
      b.paceSecPerKm = b.durationMs / 1000 / (b.distanceMeters / 1000);
    }
  }
  return summary;
}

export class IntervalGuideEngine {
  constructor(initialConfig = DEFAULT_RUN_WALK_CONFIG) {
    this.config = normalizeRunWalkConfig(initialConfig, DEFAULT_RUN_WALK_CONFIG);
    this.reset();
  }

  reset() {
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

  configure(partial = {}) {
    this.config = normalizeRunWalkConfig(partial, this.config);
    if (!this.active) {
      this.phase = this.config.startWith;
    }
    return { ...this.config };
  }

  getConfig() {
    return { ...this.config };
  }

  #getPhaseDurationSec(phase) {
    if (phase === INTERVAL_PHASES.RUN) return this.config.runDurationSec;
    if (phase === INTERVAL_PHASES.WALK) return this.config.walkDurationSec;
    if (phase === INTERVAL_PHASES.COOLDOWN) return this.config.cooldownDurationSec;
    return 0;
  }

  #getNextPhaseInfo() {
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

  #pushSplit(phase, round, durationMs, distanceMeters, cumulativeMovingTimeMs) {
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

  start(movingTimeMs = 0, distanceMeters = 0) {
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
  update(movingTimeMs = 0, distanceMeters = 0) {
    const cues = [];
    if (!this.active || this.phase === INTERVAL_PHASES.COMPLETE) {
      return { cues, phaseChanged: false };
    }

    let phaseChanged = false;
    let safety = 0;

    while (this.active && this.phase !== INTERVAL_PHASES.COMPLETE && safety < 24) {
      safety += 1;
      const durMs = this.#getPhaseDurationSec(this.phase) * 1000;
      if (durMs <= 0) break;

      const elapsedMs = movingTimeMs - this.phaseStartMovingMs;
      if (elapsedMs < durMs) {
        const remainingMs = durMs - elapsedMs;

        // 3-2-1 countdown ticks in the last ~3 seconds of a phase
        if (remainingMs <= 3200 && remainingMs > 2050 && !this.announcedTicks.has(3)) {
          this.announcedTicks.add(3);
          cues.push({ type: 'COUNTDOWN_TICK', step: 3 });
        } else if (remainingMs <= 2050 && remainingMs > 1050 && !this.announcedTicks.has(2)) {
          this.announcedTicks.add(2);
          cues.push({ type: 'COUNTDOWN_TICK', step: 2 });
        } else if (remainingMs <= 1050 && remainingMs > 150 && !this.announcedTicks.has(1)) {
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
  triggerCooldownNow(movingTimeMs = 0, distanceMeters = 0) {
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

  finalize(movingTimeMs = 0, distanceMeters = 0) {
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

  getSnapshot(movingTimeMs = 0, _distanceMeters = 0) {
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

  serialize() {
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

  restore(saved) {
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
