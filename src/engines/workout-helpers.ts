import { calculateAveragePaceSecPerKm } from './gps-math';
import { WORKOUT_EVENTS } from './audio-patterns';
import { ACTIVITY_MODES, INTERVAL_PHASES, computePhaseSummaryFromSplits } from './interval-presets';
import { computeStrategyTargetPaceForKm } from './sportwatch-coach';
import {
  applyContextToGuardrail,
  type AudioCoachSessionTracker,
} from './audio-coach-intelligence';
import { computeVirtualPacerSnapshot } from './virtual-pacer';
import type { StructuredCue } from './structured-guide';
import { seedSegmentAnchor, type GpsSessionHost } from './workout-gps-handler';
import type { SessionOpsHost } from './workout-session-ops';
import {
  WORKOUT_STATES,
  canTransition,
  generateSessionId,
  type AudioManagerLike,
  type BannerNotice,
  type IntervalCue,
  type RouteSegment,
  type TrackPoint,
} from './workout-types';

export function appendPointToSegments(
  segments: RouteSegment[],
  pt: TrackPoint
): void {
  let targetSeg = segments[segments.length - 1];
  if (!targetSeg || targetSeg.segmentIndex !== pt.segmentIndex) {
    targetSeg = { segmentIndex: pt.segmentIndex, points: [] };
    segments.push(targetSeg);
  }
  targetSeg.points.push({
    lat: pt.lat,
    lng: pt.lng,
    ...(typeof pt.rawLat === 'number' && Number.isFinite(pt.rawLat) ? { rawLat: pt.rawLat } : {}),
    ...(typeof pt.rawLng === 'number' && Number.isFinite(pt.rawLng) ? { rawLng: pt.rawLng } : {}),
    accuracy: pt.accuracy,
    timestampMs: pt.timestampMs,
    cumulativeDistanceMeters: pt.cumulativeDistanceMeters,
    ...(typeof pt.speedMps === 'number' && Number.isFinite(pt.speedMps) ? { speedMps: pt.speedMps } : {}),
    phaseType: pt.phaseType || INTERVAL_PHASES.RUN,
    altitudeMeters: pt.altitudeMeters ?? null,
  });
}

export function buildSegmentsFromPoints(points: TrackPoint[]): RouteSegment[] {
  const segMap = new Map<number, RouteSegment['points']>();
  for (const pt of points) {
    let segPts = segMap.get(pt.segmentIndex);
    if (!segPts) {
      segPts = [];
      segMap.set(pt.segmentIndex, segPts);
    }
    segPts.push({
      lat: pt.lat,
      lng: pt.lng,
      ...(typeof pt.rawLat === 'number' && Number.isFinite(pt.rawLat) ? { rawLat: pt.rawLat } : {}),
      ...(typeof pt.rawLng === 'number' && Number.isFinite(pt.rawLng) ? { rawLng: pt.rawLng } : {}),
      accuracy: pt.accuracy,
      timestampMs: pt.timestampMs,
      cumulativeDistanceMeters: pt.cumulativeDistanceMeters,
      ...(typeof pt.speedMps === 'number' && Number.isFinite(pt.speedMps) ? { speedMps: pt.speedMps } : {}),
      phaseType: pt.phaseType || INTERVAL_PHASES.RUN,
      altitudeMeters: pt.altitudeMeters ?? null,
    });
  }
  return Array.from(segMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([segmentIndex, segPoints]) => ({ segmentIndex, points: segPoints }));
}

export function dispatchIntervalCues(
  cues: IntervalCue[],
  audioManager: AudioManagerLike,
  talkTestEnabled: boolean,
  showBanner: (notice: BannerNotice | null | undefined, durationMs?: number) => void
): void {
  for (const cue of cues) {
    if (cue.type === 'COUNTDOWN_TICK' && typeof cue.step === 'number') {
      audioManager.playCountdownTick(cue.step);
    } else if (cue.type === 'PHASE_SWITCH') {
      const eventName =
        cue.phase === INTERVAL_PHASES.COOLDOWN
          ? WORKOUT_EVENTS.PHASE_COOLDOWN
          : cue.phase === INTERVAL_PHASES.WALK
            ? WORKOUT_EVENTS.PHASE_WALK
            : WORKOUT_EVENTS.PHASE_RUN;
      const feedback = audioManager.dispatch(eventName, {
        round: cue.round,
        durationSec: cue.durationSec,
      });
      if (feedback.visualNotice) {
        showBanner(feedback.visualNotice, 4000);
      }
    } else if (cue.type === 'COOLDOWN_HALFWAY') {
      const feedback = audioManager.dispatch(WORKOUT_EVENTS.COOLDOWN_HALFWAY, {
        remainingSec: cue.remainingSec,
      });
      if (feedback.visualNotice) {
        showBanner(feedback.visualNotice, 3500);
      }
    } else if (cue.type === 'COOLDOWN_COMPLETE') {
      const feedback = audioManager.dispatch(WORKOUT_EVENTS.COOLDOWN_COMPLETE);
      if (feedback.visualNotice) {
        showBanner(feedback.visualNotice, 5000);
      }
    } else if (cue.type === 'GUIDE_COMPLETE') {
      const feedback = audioManager.dispatch(WORKOUT_EVENTS.GUIDE_COMPLETE);
      if (feedback.visualNotice) {
        showBanner(feedback.visualNotice, 5000);
      }
    }
  }
}

export function dispatchStructuredCues(
  cues: StructuredCue[],
  audioManager: AudioManagerLike,
  showBanner: (notice: BannerNotice | null | undefined, durationMs?: number) => void,
  experienceLevel?: string,
  isWalkBreak = false
): void {
  for (const cue of cues) {
    if (cue.type === 'COUNTDOWN_TICK') {
      audioManager.playCountdownTick(cue.step);
    } else if (cue.type === 'DISTANCE_APPROACHING') {
      const fb = audioManager.dispatch(WORKOUT_EVENTS.PHASE_PRE_SWITCH);
      if (fb.visualNotice) {
        showBanner(fb.visualNotice, 2500);
      } else {
        showBanner(
          {
            eventType: 'DISTANCE_APPROACHING',
            tone: 'info',
            title: `${cue.remainingMeters}m Left`,
            detail: 'Prepare for the next phase.',
          },
          2500
        );
      }
    } else if (cue.type === 'PHASE_SWITCH') {
      const ev =
        cue.phase === INTERVAL_PHASES.WARMUP
          ? WORKOUT_EVENTS.PHASE_WARMUP
          : cue.phase === INTERVAL_PHASES.WORK
            ? WORKOUT_EVENTS.PHASE_WORK
            : cue.phase === INTERVAL_PHASES.RECOVERY
              ? WORKOUT_EVENTS.PHASE_RECOVERY
              : cue.phase === INTERVAL_PHASES.TEMPO
                ? WORKOUT_EVENTS.PHASE_TEMPO
                : WORKOUT_EVENTS.PHASE_COOLDOWN;
      const fb = audioManager.dispatch(ev, {
        round: cue.round,
        durationSec: cue.durationSec,
        distanceTargetMeters: cue.distanceTargetMeters,
        isFinalRound: cue.isFinalRound,
      });
      if (fb.visualNotice) showBanner(fb.visualNotice, 4000);
    } else if (cue.type === 'TEMPO_PACE_CHECK') {
      if (cue.zone === 'too_slow' && (experienceLevel === 'beginner' || isWalkBreak)) {
        continue;
      }
      const ev =
        cue.zone === 'on_pace'
          ? WORKOUT_EVENTS.TEMPO_PACE_ON
          : cue.zone === 'too_fast'
            ? WORKOUT_EVENTS.TEMPO_PACE_FAST
            : WORKOUT_EVENTS.TEMPO_PACE_SLOW;
      const fb = audioManager.dispatch(ev);
      if (fb.visualNotice) showBanner(fb.visualNotice, 3500);
    } else if (cue.type === 'GUIDE_COMPLETE') {
      const fb = audioManager.dispatch(WORKOUT_EVENTS.GUIDE_COMPLETE);
      if (fb.visualNotice) showBanner(fb.visualNotice, 5000);
    }
  }
}

export function isActiveRunningPhase(host: {
  activityMode: string;
  intervalGuide?: { phase: string };
  structuredGuide?: { getCurrentPhase(): string | null };
}): boolean {
  if (host.activityMode === ACTIVITY_MODES.WALK) return false;
  if (host.activityMode === ACTIVITY_MODES.RUN_WALK) {
    return host.intervalGuide?.phase === INTERVAL_PHASES.RUN;
  }
  if (
    host.activityMode === ACTIVITY_MODES.INTERVAL ||
    host.activityMode === ACTIVITY_MODES.TEMPO
  ) {
    const p = host.structuredGuide?.getCurrentPhase();
    return p !== INTERVAL_PHASES.RECOVERY && p !== INTERVAL_PHASES.COOLDOWN && p !== INTERVAL_PHASES.COMPLETE;
  }
  return true;
}

function syncContinuousMetronomeForPhase(host: TransitionHost): void {
  if (isActiveRunningPhase(host)) {
    host.audioManager.startMetronomeContinuous?.();
  } else {
    host.audioManager.stopMetronome?.();
  }
}

export type TransitionHost = SessionOpsHost & GpsSessionHost;

export function runWorkoutTick(host: TransitionHost, nowMs: number): void {
  if (host.state !== WORKOUT_STATES.RECORDING) {
    if (host.state === WORKOUT_STATES.PAUSED) {
      host.emit();
    }
    return;
  }
  const movingMs = host.computeMovingTimeMs(nowMs);
  if (host.uiPreferences?.autoPauseEnabled && !host.isTimerOnly) {
    const tickPause = host.autoPause.evaluateTick({
      enabled: true,
      isRecording: true,
      movingTimeMs: movingMs,
      nowMs,
      lastConfirmedMoveMs: host.trackProcessor.lastAcceptedWallClockMs ?? host.lastActiveSegmentStartMs,
      lastRawGpsCallbackMs: host.lastRawGpsCallbackMs,
      gpsSignalState: host.trackProcessor.signalState,
      motionState: host.trackProcessor.motionState,
      lastKnownLat: host.userPosition?.lat ?? null,
      lastKnownLng: host.userPosition?.lng ?? null,
    });
    if (tickPause === 'auto_pause') {
      host.pauseWorkout(true);
      return;
    }
  }
  if (host.activityMode === ACTIVITY_MODES.RUN_WALK) {
    const { cues, phaseChanged } = host.intervalGuide.update(movingMs, host.movingDistanceMeters);
    if (cues.length > 0 || phaseChanged) {
      dispatchIntervalCues(cues, host.audioManager, host.uiPreferences.talkTestEnabled, (n, d) =>
        host.showBanner(n, d)
      );
      if (phaseChanged) {
        host.intervalSplits = [...host.intervalGuide.intervalSplits];
        host.phaseSummary = computePhaseSummaryFromSplits(host.intervalGuide.intervalSplits);
        syncContinuousMetronomeForPhase(host);
        host.dirtySnapshot = true;
        void host.flushActiveSnapshot('phase_switch');
      }
    }
    // Mid-run Talk Test check-in (~65% through RUN phase on rounds 4, 7, 10...) so breath check happens while running, not right after walking
    if (host.uiPreferences.talkTestEnabled) {
      const igSnap = host.intervalGuide.getSnapshot(movingMs);
      if (
        igSnap &&
        igSnap.phase === INTERVAL_PHASES.RUN &&
        igSnap.round > 1 &&
        (igSnap.round - 1) % 3 === 0 &&
        igSnap.progressPct >= 65 &&
        igSnap.round > host.lastBreathCheckIndex
      ) {
        host.lastBreathCheckIndex = igSnap.round;
        const fb = host.audioManager.dispatch(WORKOUT_EVENTS.BREATH_CHECK);
        if (fb.visualNotice) host.showBanner(fb.visualNotice, 4500);
        host.dirtySnapshot = true;
      }
    }
  } else if (
    host.activityMode === ACTIVITY_MODES.INTERVAL ||
    host.activityMode === ACTIVITY_MODES.TEMPO
  ) {
    // Gate live tempo pace coaching when GPS signal is degraded/lost/recovering
    const gpsReliable =
      !host.isTimerOnly && host.trackProcessor.signalState === 'LOCKED';
    const curPace = gpsReliable
      ? host.trackProcessor.getCurrentPaceSecPerKm(nowMs, true)
      : null;
    const { cues, phaseChanged } = host.structuredGuide.update(
      movingMs,
      host.movingDistanceMeters,
      curPace
    );
    if (cues.length > 0) {
      dispatchStructuredCues(
        cues,
        host.audioManager,
        (n, d) => host.showBanner(n, d),
        host.uiPreferences.experienceLevel,
        host.trackProcessor.locomotionState === 'WALKING'
      );
    }
    if (phaseChanged) {
      host.intervalSplits = [...host.structuredGuide.splits];
      syncContinuousMetronomeForPhase(host);
      host.dirtySnapshot = true;
      void host.flushActiveSnapshot('phase_switch');
    }
  } else if (host.uiPreferences.talkTestEnabled) {
    // Avoid overlapping 10m Talk Test with 12m Form Cues (which already include coach_talk_test)
    const prefs = host.audioManager.getPreferences();
    const formCuesCoverTalkTest =
      !host.isTimerOnly &&
      host.activityMode === ACTIVITY_MODES.RUN &&
      prefs.coachStyle !== 'chime_only' &&
      prefs.formCuesEnabled !== false;
    if (!formCuesCoverTalkTest) {
      const idx = Math.floor(movingMs / 600000);
      if (idx > host.lastBreathCheckIndex) {
        host.lastBreathCheckIndex = idx;
        const fb = host.audioManager.dispatch(WORKOUT_EVENTS.BREATH_CHECK);
        if (fb.visualNotice) host.showBanner(fb.visualNotice, 4500);
        host.dirtySnapshot = true;
      }
    }
  }
  // Virtual Pacer is contextually meaningful only in continuous RUN mode with locked GPS
  if (
    host.activityMode === ACTIVITY_MODES.RUN &&
    !host.isTimerOnly &&
    host.trackProcessor.signalState === 'LOCKED' &&
    host.virtualPacer.enabled &&
    movingMs >= 120000
  ) {
    const pIdx = Math.floor(movingMs / 120000);
    if (pIdx > host.lastPacerCheckIndex) {
      host.lastPacerCheckIndex = pIdx;
      const pSnap = computeVirtualPacerSnapshot(
        host.virtualPacer,
        movingMs,
        host.movingDistanceMeters
      );
      if (pSnap) {
        const fb = host.audioManager.dispatch(WORKOUT_EVENTS.PACER_UPDATE, {
          pacerDeltaMeters: pSnap.deltaMeters,
          pacerStatus: pSnap.status,
        });
        if (fb.visualNotice) host.showBanner(fb.visualNotice, 3800);
      }
    }
  }
  if (host.hydrationAlert.enabled) {
    const intervalMs = Math.max(5, host.hydrationAlert.intervalMinutes) * 60000;
    const hIdx = Math.floor(movingMs / intervalMs);
    if (hIdx > host.lastHydrationCheckIndex) {
      host.lastHydrationCheckIndex = hIdx;
      const fb = host.audioManager.dispatch(WORKOUT_EVENTS.HYDRATION_REMINDER);
      if (fb.visualNotice) host.showBanner(fb.visualNotice, 4500);
    }
  }
  // Co-Pilot Time Check-In (every 5/10/15m) & Full-Tracking Periodic Form Coaching (every 12m)
  const audioPrefs = host.audioManager.getPreferences();
  const coachSession = (host as unknown as { coachSessionTracker?: AudioCoachSessionTracker })
    .coachSessionTracker;
  if (
    coachSession &&
    audioPrefs.coachStyle !== 'chime_only' &&
    isActiveRunningPhase(host)
  ) {
    const checkIn = coachSession.evaluateTick({
      movingTimeMs: movingMs,
      isTimerOnly: Boolean(host.isTimerOnly),
      checkInIntervalMinutes: audioPrefs.coPilotCheckInMinutes ?? 10,
      formCuesEnabled: audioPrefs.formCuesEnabled !== false,
    });
    if (checkIn) {
      const fb = host.audioManager.dispatch(
        checkIn.type === 'TIME_CHECKIN'
          ? WORKOUT_EVENTS.TIME_CHECKIN
          : WORKOUT_EVENTS.COACH_FORM_CUE,
        {
          elapsedSec: checkIn.elapsedSec,
          formCueId: checkIn.formCueId,
        }
      );
      if (fb.visualNotice) host.showBanner(fb.visualNotice, 4500);
    }
  }
  // In Co-Pilot mode (no GPS distance), trigger periodic 20s metronome rhythm check every 5 minutes
  if (
    host.isTimerOnly &&
    host.metronome.enabled &&
    host.metronome.mode === 'km_check' &&
    isActiveRunningPhase(host)
  ) {
    const checkIdx = Math.floor(movingMs / (5 * 60 * 1000));
    if (checkIdx > host.lastSplitCueIndex && checkIdx >= 1) {
      host.lastSplitCueIndex = checkIdx;
      host.audioManager.triggerMetronomeKmCheck?.();
    }
  }
  // Sportwatch V4: Pace Guardrail (manual Easy/Race Pace Band, or active Race Pacing Strategy band in Run mode)
  if (host.activityMode === ACTIVITY_MODES.RUN && !host.isTimerOnly) {
    let activeGuardCfg = host.paceGuardrail.enabled ? host.paceGuardrail : null;
    if (
      !activeGuardCfg &&
      host.workoutGoal.type === 'distance' &&
      host.workoutGoal.pacingStrategy &&
      host.workoutGoal.pacingStrategy !== 'none'
    ) {
      const curKm = Math.floor(host.movingDistanceMeters / 1000) + 1;
      const kmTarget = computeStrategyTargetPaceForKm(
        host.workoutGoal.targetDistanceKm,
        host.workoutGoal.targetFinishMin ?? 30,
        curKm,
        host.workoutGoal.pacingStrategy
      );
      if (kmTarget) {
        activeGuardCfg = {
          enabled: true,
          minPaceSecPerKm: Math.max(180, kmTarget - 12),
          maxPaceSecPerKm: Math.min(900, kmTarget + 12),
        };
      }
    }
    if (activeGuardCfg) {
      const isUphillActive = host.elevationTracker?.isRecentUphillActive?.(nowMs) ?? false;
      const contextRelaxedCfg = applyContextToGuardrail(activeGuardCfg, {
        runContext: host.runContext,
        isUphillActive,
      });
      if (isUphillActive && coachSession?.canEmitHillCue(nowMs)) {
        const fbHill = host.audioManager.dispatch(WORKOUT_EVENTS.HILL_EFFORT_CUE);
        if (fbHill.visualNotice) host.showBanner(fbHill.visualNotice, 4000);
      }
      const gpsLocked = host.trackProcessor.signalState === 'LOCKED';
      const curPace = gpsLocked
        ? host.trackProcessor.getCurrentPaceSecPerKm(nowMs, true)
        : null;
      const isEasyOrLong = host.runIntent === 'easy' || host.runIntent === 'long';
      const isWalkBreak = host.trackProcessor.locomotionState === 'WALKING';
      const guardRes = host.paceGuardrailTracker.evaluate(contextRelaxedCfg, movingMs, curPace, {
        suppressSlow:
          host.uiPreferences.experienceLevel === 'beginner' || isEasyOrLong || isWalkBreak,
      });
      if (guardRes.alert === 'too_fast') {
        const fb = host.audioManager.dispatch(WORKOUT_EVENTS.PACE_GUARDRAIL_FAST);
        if (fb.visualNotice) host.showBanner(fb.visualNotice, 4000);
      } else if (guardRes.alert === 'too_slow') {
        const fb = host.audioManager.dispatch(WORKOUT_EVENTS.PACE_GUARDRAIL_SLOW);
        if (fb.visualNotice) host.showBanner(fb.visualNotice, 4000);
      } else if (guardRes.alert === 'on_pace') {
        const fb = host.audioManager.dispatch(WORKOUT_EVENTS.PACE_GUARDRAIL_ON);
        if (fb.visualNotice) host.showBanner(fb.visualNotice, 3500);
      }
    }
  }
  // Sportwatch V4: Goal Coach (Halfway Turnaround, Final 200m Kick, Goal Reached)
  if (host.workoutGoal.type !== 'none') {
    const curPace = host.trackProcessor.getCurrentPaceSecPerKm(nowMs, true);
    const avgPace = calculateAveragePaceSecPerKm(
      host.computePaceTimeMs(nowMs),
      host.movingDistanceMeters,
      host.config
    );
    const goalRes = host.goalCoachTracker.evaluate(
      host.workoutGoal,
      movingMs,
      host.movingDistanceMeters,
      curPace,
      avgPace
    );
    const isEasyOrLongGoal = host.runIntent === 'easy' || host.runIntent === 'long';
    for (const cue of goalRes.cues) {
      if (cue === 'FINAL_KICK' && isEasyOrLongGoal) {
        continue;
      }
      const ev =
        cue === 'HALFWAY_TURNAROUND'
          ? WORKOUT_EVENTS.HALFWAY_TURNAROUND
          : cue === 'MILESTONE_75'
            ? WORKOUT_EVENTS.MILESTONE_75
            : cue === 'FINAL_KICK'
              ? WORKOUT_EVENTS.FINAL_KICK
              : WORKOUT_EVENTS.GOAL_COMPLETED;
      const fb = host.audioManager.dispatch(ev, { goalLabel: goalRes.snapshot?.label ?? null });
      if (fb.visualNotice) host.showBanner(fb.visualNotice, 5000);
    }
  }
  // Audio Coach V4: 500m half-kilometer check-ins when splitCueMeters === 500 (suppressed in Interval mode so rep cues lead)
  const splitCueMeters = host.audioManager.getPreferences().splitCueMeters ?? 1000;
  if (
    splitCueMeters === 500 &&
    host.activityMode !== ACTIVITY_MODES.INTERVAL &&
    host.movingDistanceMeters >= 500
  ) {
    const halfIdx = Math.floor(host.movingDistanceMeters / 500);
    if (halfIdx > host.lastSplitCueIndex) {
      host.lastSplitCueIndex = halfIdx;
      // Odd half-km indices (500m, 1500m, 2500m...) trigger queued live status audio; even ones are covered by 1 KM Auto Lap
      if (halfIdx % 2 === 1) {
        runAnnounceLiveStatus(host, { interrupt: false });
        return;
      }
    }
  }
  host.emit();
}

export function runRecordManualLap(host: TransitionHost): boolean {
  if (host.state !== WORKOUT_STATES.RECORDING) return false;
  const nowMs = Date.now();
  const movingMs = host.computeMovingTimeMs(nowMs);
  const manualLaps = host.laps.filter((l) => l.isManual);
  const prevManual = manualLaps[manualLaps.length - 1];
  // P3-3: Debounce accidental double-taps (< 1.5s since previous manual lap)
  if (prevManual && nowMs - prevManual.completedAtMs < 1500) {
    return false;
  }
  const prevBoundaryMs = prevManual ? prevManual.cumulativeMovingTimeMs : 0;
  const prevDist = prevManual ? prevManual.targetDistanceMeters : 0;
  const splitDurationMs = Math.max(1000, movingMs - prevBoundaryMs);
  const lapDistanceMeters = Math.max(0, host.movingDistanceMeters - prevDist);
  const splitPaceSecPerKm =
    lapDistanceMeters >= 15 ? splitDurationMs / 1000 / (lapDistanceMeters / 1000) : 0;

  const lapNumber = manualLaps.length + 1;
  host.laps = [
    ...host.laps,
    {
      lapNumber,
      targetDistanceMeters: host.movingDistanceMeters,
      lapDistanceMeters,
      splitDurationMs,
      splitPaceSecPerKm,
      cumulativeMovingTimeMs: movingMs,
      completedAtMs: nowMs,
      isManual: true,
    },
  ];
  host.dirtySnapshot = true;

  const totalSec = Math.round(splitPaceSecPerKm);
  const paceLabel =
    splitPaceSecPerKm > 0 && splitPaceSecPerKm <= 3600
      ? `${String(Math.floor(totalSec / 60)).padStart(2, '0')}:${String(totalSec % 60).padStart(2, '0')}`
      : '--:--';
  const fb = host.audioManager.dispatch(WORKOUT_EVENTS.MANUAL_LAP, {
    lapNumber,
    durationSec: Math.round(splitDurationMs / 1000),
    distanceMeters: lapDistanceMeters,
    splitPaceLabel: paceLabel,
  });
  if (fb.visualNotice) host.showBanner(fb.visualNotice, 4000);
  void host.flushActiveSnapshot('manual_lap');
  host.emit();
  return true;
}

export function runStartWorkout(
  host: TransitionHost,
  options?: { timerOnly?: boolean }
): boolean {
  const timerOnly = Boolean(options?.timerOnly);
  if (timerOnly) {
    if (host.state !== WORKOUT_STATES.IDLE && host.state !== WORKOUT_STATES.READY) {
      return false;
    }
    if (
      host.activityMode === ACTIVITY_MODES.INTERVAL &&
      host.intervalConfig.unit === 'distance'
    ) {
      const isId = host.audioManager.resolveVoicePackLang?.() === 'id';
      host.showBanner(
        {
          eventType: 'TIMER_ONLY_BLOCKED',
          tone: 'warning',
          title: isId ? 'Butuh GPS untuk Interval Jarak' : 'GPS Required for Distance Intervals',
          detail: isId
            ? 'Ganti ke preset interval berbasis waktu untuk memulai mode Co-Pilot tanpa GPS.'
            : 'Switch to a time-based interval preset to start in Timer-Only Co-Pilot mode.',
        },
        4500
      );
      host.emit();
      return false;
    }
  } else if (!canTransition(host.state, WORKOUT_STATES.RECORDING)) {
    return false;
  }

  host.audioManager.unlockAudio();
  const nowMs = Date.now();
  const selectedIntent = host.runIntent ?? 'general';
  const selectedContext = host.runContext ?? 'normal';
  host.resetSessionFields();
  host.runIntent = selectedIntent;
  host.runContext = selectedContext;
  host.isTimerOnly = timerOnly;
  host.sessionId = generateSessionId();
  host.startedAtMs = nowMs;
  host.lastActiveSegmentStartMs = nowMs;
  host.state = WORKOUT_STATES.RECORDING;
  host.dirtySnapshot = true;
  if (host.activityMode === ACTIVITY_MODES.WALK) host.stepCounter.startCounting(0);
  let structuredInitial: { phase: string; durationSec: number; distanceTargetMeters?: number } | null = null;
  if (host.activityMode === ACTIVITY_MODES.INTERVAL) {
    host.structuredGuide.configureInterval(host.intervalConfig);
    structuredInitial = host.structuredGuide.start(0, 0);
  } else if (host.activityMode === ACTIVITY_MODES.TEMPO) {
    host.structuredGuide.configureTempo(host.tempoConfig);
    structuredInitial = host.structuredGuide.start(0, 0);
  }
  const initial =
    host.activityMode === ACTIVITY_MODES.RUN_WALK
      ? (host.intervalGuide.configure(host.runWalkConfig), host.intervalGuide.start(0, 0))
      : structuredInitial;
  if (timerOnly) {
    host.stopGpsWatchdog();
    host.gpsWatcher.stop();
  } else {
    seedSegmentAnchor(host, 0, nowMs);
    host.startGpsWatcher();
  }
  host.startTimers();
  void host.wakeLock.acquire();
  void host.storageManager.requestPersistentStorage?.();
  const fb = host.audioManager.dispatch(WORKOUT_EVENTS.WORKOUT_STARTED, {
    activityMode: host.activityMode,
    initialPhase: initial?.phase,
    durationSec: initial?.durationSec,
    distanceTargetMeters: structuredInitial?.distanceTargetMeters,
  });
  syncContinuousMetronomeForPhase(host);
  if (fb.visualNotice) {
    host.showBanner(
      timerOnly
        ? {
            ...fb.visualNotice,
            detail: 'Co-Pilot mode active (Timer & Audio only — no GPS).',
          }
        : fb.visualNotice,
      3500
    );
  }
  void host.flushActiveSnapshot('start');
  host.emit();
  return true;
}

export function runPauseWorkout(host: TransitionHost, isAuto = false): boolean {
  if (!canTransition(host.state, WORKOUT_STATES.PAUSED)) return false;
  const nowMs = Date.now();
  if (!isAuto) host.autoPause.onManualPause();
  if (host.lastActiveSegmentStartMs !== null) {
    host.accumulatedMovingTimeMs += Math.max(0, nowMs - host.lastActiveSegmentStartMs);
    host.lastActiveSegmentStartMs = null;
  }
  host.lastPausedAtMs = nowMs;
  host.closeStationary(nowMs);
  host.paceGuardrailTracker.reset();
  host.state = WORKOUT_STATES.PAUSED;
  host.dirtySnapshot = true;
  if (host.activityMode === ACTIVITY_MODES.WALK) host.stepCounter.pauseCounting();
  host.audioManager.stopMetronome?.();
  void host.wakeLock.release();
  const fb = host.audioManager.dispatch(
    isAuto ? WORKOUT_EVENTS.AUTO_PAUSED : WORKOUT_EVENTS.WORKOUT_PAUSED
  );
  if (fb.visualNotice) host.showBanner(fb.visualNotice, 3500);
  void host.flushActiveSnapshot(isAuto ? 'auto_pause' : 'pause');
  host.emit();
  return true;
}

export function runResumeWorkout(host: TransitionHost, isAuto = false): boolean {
  if (!canTransition(host.state, WORKOUT_STATES.RECORDING)) return false;
  host.audioManager.unlockAudio();
  const nowMs = Date.now();
  if (!isAuto) host.autoPause.onManualResume();
  if (host.lastPausedAtMs !== null) {
    host.accumulatedPausedTimeMs += Math.max(0, nowMs - host.lastPausedAtMs);
    host.lastPausedAtMs = null;
  }
  host.lastActiveSegmentStartMs = nowMs;
  host.segmentIndex += 1;
  host.trackProcessor.startNewSegment();
  host.paceGuardrailTracker.reset();
  host.paceGuardrailTracker.onResume(host.computeMovingTimeMs(nowMs));
  host.state = WORKOUT_STATES.RECORDING;
  host.dirtySnapshot = true;
  if (host.activityMode === ACTIVITY_MODES.WALK) host.stepCounter.resumeCounting();
  if (!host.isTimerOnly) {
    seedSegmentAnchor(host, host.computeMovingTimeMs(nowMs), nowMs);
    if (host.gpsSupported) host.startGpsWatcher();
  }
  void host.wakeLock.acquire();
  const fb = host.audioManager.dispatch(
    isAuto ? WORKOUT_EVENTS.AUTO_RESUMED : WORKOUT_EVENTS.WORKOUT_RESUMED
  );
  syncContinuousMetronomeForPhase(host);
  if (fb.visualNotice) host.showBanner(fb.visualNotice, 3000);
  void host.flushActiveSnapshot(isAuto ? 'auto_resume' : 'resume');
  host.emit();
  return true;
}

export function runFinishWorkout(host: TransitionHost): boolean {
  if (!canTransition(host.state, WORKOUT_STATES.FINISHED)) return false;
  host.autoPause.reset();
  const nowMs = Date.now();
  if (host.state === WORKOUT_STATES.RECORDING && host.lastActiveSegmentStartMs !== null) {
    host.accumulatedMovingTimeMs += Math.max(0, nowMs - host.lastActiveSegmentStartMs);
    host.lastActiveSegmentStartMs = null;
  } else if (host.state === WORKOUT_STATES.PAUSED && host.lastPausedAtMs !== null) {
    host.accumulatedPausedTimeMs += Math.max(0, nowMs - host.lastPausedAtMs);
    host.lastPausedAtMs = null;
  }
  if (host.activityMode === ACTIVITY_MODES.WALK) host.stepCounter.pauseCounting();
  host.closeStationary(nowMs);
  host.audioManager.stopMetronome?.();
  host.finishedAtMs = nowMs;
  host.state = WORKOUT_STATES.FINISHED;
  host.dirtySnapshot = true;
  host.stopTimers();
  host.stopGpsWatchdog();
  host.gpsWatcher.stop();
  void host.wakeLock.release();
  const finalMovingMs = host.computeMovingTimeMs(nowMs);
  if (host.activityMode === ACTIVITY_MODES.RUN_WALK) {
    const fin = host.intervalGuide.finalize(finalMovingMs, host.movingDistanceMeters);
    host.intervalSplits = fin.intervalSplits;
    host.phaseSummary = fin.phaseSummary;
  } else if (
    host.activityMode === ACTIVITY_MODES.INTERVAL ||
    host.activityMode === ACTIVITY_MODES.TEMPO
  ) {
    host.intervalSplits = host.structuredGuide.finalize(finalMovingMs, host.movingDistanceMeters);
  }
  const avgPace = calculateAveragePaceSecPerKm(
    host.computePaceTimeMs(nowMs),
    host.movingDistanceMeters,
    host.config
  );
  const fb = host.audioManager.dispatch(WORKOUT_EVENTS.WORKOUT_FINISHED, {
    distanceMeters: host.movingDistanceMeters,
    averagePaceSecPerKm: avgPace,
  });
  if (fb.visualNotice) host.showBanner(fb.visualNotice, 4500);
  void host.flushActiveSnapshot('finish');
  host.emit();
  return true;
}

export function runAnnounceLiveStatus(
  host: TransitionHost,
  options: { interrupt?: boolean } = {}
) {
  const nowMs = Date.now();
  const movingTimeMs = host.computeMovingTimeMs(nowMs);
  const intervalSnap =
    host.activityMode === ACTIVITY_MODES.RUN_WALK
      ? host.intervalGuide.getSnapshot(movingTimeMs, host.movingDistanceMeters)
      : null;
  const stepSnap = host.stepCounter.getSnapshot();
  const res = host.audioManager.announceLiveStatus(
    {
      distanceMeters: host.movingDistanceMeters,
      currentPaceSecPerKm: host.trackProcessor.getCurrentPaceSecPerKm(
        nowMs,
        host.state === WORKOUT_STATES.RECORDING
      ),
      averagePaceSecPerKm: calculateAveragePaceSecPerKm(
        host.computePaceTimeMs(nowMs),
        host.movingDistanceMeters,
        host.config
      ),
      isPaused: host.state === WORKOUT_STATES.PAUSED,
      activityMode: host.activityMode,
      intervalPhase: intervalSnap?.phase || null,
      phaseRemainingSec: intervalSnap ? Math.ceil((intervalSnap.remainingMs || 0) / 1000) : null,
      steps: stepSnap.sensorConfirmed ? stepSnap.steps : null,
    },
    options
  );
  if (res.visualNotice) host.showBanner(res.visualNotice, 3500);
  host.emit();
  return res;
}
