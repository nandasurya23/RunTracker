import { calculateAveragePaceSecPerKm } from './gps-math';
import { WORKOUT_EVENTS } from './audio-patterns';
import { ACTIVITY_MODES, INTERVAL_PHASES } from './interval-presets';
import { evaluateGoalMilestones } from './workout-goals';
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
    accuracy: pt.accuracy,
    timestampMs: pt.timestampMs,
    cumulativeDistanceMeters: pt.cumulativeDistanceMeters,
    phaseType: pt.phaseType || INTERVAL_PHASES.RUN,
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
      accuracy: pt.accuracy,
      timestampMs: pt.timestampMs,
      cumulativeDistanceMeters: pt.cumulativeDistanceMeters,
      phaseType: pt.phaseType || INTERVAL_PHASES.RUN,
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
      if (
        talkTestEnabled &&
        cue.phase === INTERVAL_PHASES.RUN &&
        typeof cue.round === 'number' &&
        cue.round > 1 &&
        (cue.round - 1) % 3 === 0
      ) {
        audioManager.dispatch(WORKOUT_EVENTS.BREATH_CHECK);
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

export type TransitionHost = SessionOpsHost & GpsSessionHost;

export function runStartWorkout(host: TransitionHost): boolean {
  if (!canTransition(host.state, WORKOUT_STATES.RECORDING)) return false;
  host.audioManager.unlockAudio();
  const nowMs = Date.now();
  host.resetSessionFields();
  host.sessionId = generateSessionId();
  host.startedAtMs = nowMs;
  host.lastActiveSegmentStartMs = nowMs;
  host.state = WORKOUT_STATES.RECORDING;
  host.dirtySnapshot = true;
  if (host.activityMode === ACTIVITY_MODES.WALK) host.stepCounter.startCounting(0);
  const initial =
    host.activityMode === ACTIVITY_MODES.RUN_WALK
      ? (host.intervalGuide.configure(host.runWalkConfig), host.intervalGuide.start(0, 0))
      : null;
  seedSegmentAnchor(host, 0, nowMs);
  host.startGpsWatcher();
  host.startTimers();
  void host.wakeLock.acquire();
  const fb = host.audioManager.dispatch(WORKOUT_EVENTS.WORKOUT_STARTED, {
    activityMode: host.activityMode,
    initialPhase: initial?.phase,
    durationSec: initial?.durationSec,
  });
  if (fb.visualNotice) host.showBanner(fb.visualNotice, 3500);
  void host.flushActiveSnapshot('start');
  host.emit();
  return true;
}

export function checkAndDispatchGoalMilestones(
  host: GpsSessionHost,
  movingTimeMs: number
): void {
  const { halfwayTriggered, reachedTriggered } = evaluateGoalMilestones(
    host.workoutGoal,
    host.movingDistanceMeters,
    movingTimeMs,
    host.goalMilestones
  );
  if (reachedTriggered) {
    const fb = host.audioManager.dispatch(WORKOUT_EVENTS.GOAL_REACHED);
    if (fb.visualNotice) host.showBanner(fb.visualNotice, 5000);
  } else if (halfwayTriggered) {
    const fb = host.audioManager.dispatch(WORKOUT_EVENTS.GOAL_HALFWAY);
    if (fb.visualNotice) host.showBanner(fb.visualNotice, 4500);
  }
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
  host.state = WORKOUT_STATES.PAUSED;
  host.dirtySnapshot = true;
  if (host.activityMode === ACTIVITY_MODES.WALK) host.stepCounter.pauseCounting();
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
  host.state = WORKOUT_STATES.RECORDING;
  host.dirtySnapshot = true;
  if (host.activityMode === ACTIVITY_MODES.WALK) host.stepCounter.resumeCounting();
  seedSegmentAnchor(host, host.computeMovingTimeMs(nowMs), nowMs);
  if (host.gpsSupported) host.startGpsWatcher();
  void host.wakeLock.acquire();
  const fb = host.audioManager.dispatch(
    isAuto ? WORKOUT_EVENTS.AUTO_RESUMED : WORKOUT_EVENTS.WORKOUT_RESUMED
  );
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
  host.finishedAtMs = nowMs;
  host.state = WORKOUT_STATES.FINISHED;
  host.dirtySnapshot = true;
  host.stopTimers();
  void host.wakeLock.release();
  const finalMovingMs = host.computeMovingTimeMs(nowMs);
  if (host.activityMode === ACTIVITY_MODES.RUN_WALK) {
    const fin = host.intervalGuide.finalize(finalMovingMs, host.movingDistanceMeters);
    host.intervalSplits = fin.intervalSplits;
    host.phaseSummary = fin.phaseSummary;
  }
  const avgPace = calculateAveragePaceSecPerKm(finalMovingMs, host.movingDistanceMeters, host.config);
  const fb = host.audioManager.dispatch(WORKOUT_EVENTS.WORKOUT_FINISHED, {
    distanceMeters: host.movingDistanceMeters,
    averagePaceSecPerKm: avgPace,
  });
  if (fb.visualNotice) host.showBanner(fb.visualNotice, 4500);
  void host.flushActiveSnapshot('finish');
  host.emit();
  return true;
}

export function runAnnounceLiveStatus(host: TransitionHost) {
  const nowMs = Date.now();
  const movingTimeMs = host.computeMovingTimeMs(nowMs);
  const intervalSnap =
    host.activityMode === ACTIVITY_MODES.RUN_WALK
      ? host.intervalGuide.getSnapshot(movingTimeMs, host.movingDistanceMeters)
      : null;
  const stepSnap = host.stepCounter.getSnapshot();
  const res = host.audioManager.announceLiveStatus({
    distanceMeters: host.movingDistanceMeters,
    currentPaceSecPerKm: host.trackProcessor.getCurrentPaceSecPerKm(
      nowMs,
      host.state === WORKOUT_STATES.RECORDING
    ),
    averagePaceSecPerKm: calculateAveragePaceSecPerKm(
      movingTimeMs,
      host.movingDistanceMeters,
      host.config
    ),
    isPaused: host.state === WORKOUT_STATES.PAUSED,
    activityMode: host.activityMode,
    intervalPhase: intervalSnap?.phase || null,
    phaseRemainingSec: intervalSnap ? Math.ceil((intervalSnap.remainingMs || 0) / 1000) : null,
    steps: stepSnap.sensorConfirmed ? stepSnap.steps : null,
  });
  if (res.visualNotice) host.showBanner(res.visualNotice, 3500);
  host.emit();
  return res;
}
