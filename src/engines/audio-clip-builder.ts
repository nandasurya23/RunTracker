import { ACTIVITY_MODES } from './interval-presets';
import {
  WORKOUT_EVENTS,
  type LiveStatusInput,
  type SpeechPayload,
  type WorkoutEvent,
} from './audio-patterns';

const EXACT_HUNDRED_CLIPS = new Set<number>([100, 200, 400, 500, 800]);
const AVAILABLE_PACER_BUCKETS = [50, 100, 200, 400, 500, 800] as const;

function nearestPacerBucket(meters: number): number {
  let best: number = AVAILABLE_PACER_BUCKETS[0];
  let bestDiff = Math.abs(meters - best);
  for (let i = 1; i < AVAILABLE_PACER_BUCKETS.length; i += 1) {
    const candidate = AVAILABLE_PACER_BUCKETS[i];
    const diff = Math.abs(meters - candidate);
    if (diff < bestDiff) {
      best = candidate;
      bestDiff = diff;
    }
  }
  return best;
}

/**
 * Converts a non-negative integer into natural concatenative clip IDs (0..99 + exact hundreds).
 * Both Indonesian ("enam puluh" + "empat") and English ("sixty" + "four") share identical structure.
 */
export function buildNumberClipIds(raw: number): string[] {
  if (!Number.isFinite(raw)) return ['num_0'];
  const n = Math.max(0, Math.round(raw));
  if (EXACT_HUNDRED_CLIPS.has(n)) return [`num_${n}`];
  if (n <= 20) return [`num_${n}`];
  if (n < 100) {
    const tens = Math.floor(n / 10) * 10;
    const ones = n % 10;
    return ones === 0 ? [`num_${tens}`] : [`num_${tens}`, `num_${ones}`];
  }
  // Cap smoothly at 99 for safety on single-component numbers
  return ['num_90', 'num_9'];
}

export function buildDurationClipIds(totalSecRaw: number): string[] {
  const totalSec = Math.max(0, Math.round(totalSecRaw));
  if (totalSec === 0) return [];
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const out: string[] = [];
  if (hours > 0) {
    out.push(...buildNumberClipIds(Math.min(99, hours)));
    out.push(hours === 1 ? 'u_hour' : 'u_hour_pl');
  }
  if (mins > 0) {
    out.push(...buildNumberClipIds(mins));
    out.push(mins === 1 ? 'u_min' : 'u_min_pl');
  }
  if (secs > 0 && hours === 0) {
    out.push(...buildNumberClipIds(secs));
    out.push(secs === 1 ? 'u_sec' : 'u_sec_pl');
  }
  return out;
}

export function buildPaceClipIds(secPerKm: number | null | undefined): string[] {
  if (typeof secPerKm !== 'number' || !Number.isFinite(secPerKm) || secPerKm <= 0) {
    return [];
  }
  const total = Math.round(secPerKm);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  const out: string[] = [];
  out.push(...buildNumberClipIds(Math.min(59, mins)));
  out.push(mins === 1 ? 'u_min' : 'u_min_pl');
  if (secs > 0) {
    out.push(...buildNumberClipIds(secs));
    out.push(secs === 1 ? 'u_sec' : 'u_sec_pl');
  }
  out.push('u_per_km');
  return out;
}

export function buildDistanceMetersClipIds(metersRaw: number): string[] {
  const meters = Math.max(0, Math.round(metersRaw));
  if (meters >= 1000 && meters % 1000 === 0) {
    const km = meters / 1000;
    return [...buildNumberClipIds(km), km === 1 ? 'u_km' : 'u_km_pl'];
  }
  if (EXACT_HUNDRED_CLIPS.has(meters)) {
    return [`num_${meters}`, 'u_m'];
  }
  if (meters >= 1000) {
    const tenths = Math.round(meters / 100);
    const whole = Math.floor(tenths / 10);
    const frac = tenths % 10;
    if (frac === 0) {
      return [...buildNumberClipIds(whole), whole === 1 ? 'u_km' : 'u_km_pl'];
    }
    return [...buildNumberClipIds(whole), 'u_point', `num_${frac}`, 'u_km_pl'];
  }
  if (meters <= 99) {
    return [...buildNumberClipIds(meters), 'u_m'];
  }
  // For 100..999m not in exact hundred clips, announce accurately as 0.x km (e.g. 300m -> 0.3 km)
  const tenthsKm = Math.max(1, Math.min(9, Math.round(meters / 100)));
  return ['num_0', 'u_point', `num_${tenthsKm}`, 'u_km_pl'];
}

/**
 * Builds pre-recorded MP3 clip sequence for Live Status / 500m check-in announcements
 * so bilingual voice output matches Auto-Lap 1 KM quality across iOS & Android.
 */
export function buildLiveStatusClipIds(input: LiveStatusInput = {}): string[] {
  const out: string[] = [];
  if (input.isPaused) {
    out.push('ev_paused');
  } else if (
    input.activityMode === ACTIVITY_MODES.RUN_WALK &&
    input.intervalPhase &&
    input.intervalPhase !== 'complete' &&
    typeof input.phaseRemainingSec === 'number' &&
    Number.isFinite(input.phaseRemainingSec) &&
    input.phaseRemainingSec > 0
  ) {
    const phaseClip =
      input.intervalPhase === 'cooldown'
        ? 'ev_cooldown'
        : input.intervalPhase === 'walk'
          ? 'ev_walk'
          : 'ev_run';
    out.push(phaseClip, ...buildDurationClipIds(input.phaseRemainingSec));
  }
  const distM = typeof input.distanceMeters === 'number' && Number.isFinite(input.distanceMeters)
    ? Math.max(0, input.distanceMeters)
    : 0;
  if (distM >= 100) {
    out.push('ev_total_dist', ...buildDistanceMetersClipIds(distM));
  }
  const curPaceClips = buildPaceClipIds(input.currentPaceSecPerKm);
  if (curPaceClips.length > 0) {
    out.push('ev_pace', ...curPaceClips);
  } else {
    const avgPaceClips = buildPaceClipIds(input.averagePaceSecPerKm);
    if (avgPaceClips.length > 0) {
      out.push('ev_avg_pace', ...avgPaceClips);
    }
  }
  if (out.length === 0) {
    out.push('ev_total_dist', 'num_0', 'u_km');
  }
  return out;
}

/**
 * Builds the exact ordered sequence of pre-recorded clip IDs for any PACELINE workout event.
 * Works identically for both `id` (id-ID-GadisNeural) and `en` (en-US-AvaNeural).
 */
export function buildEventClipIds(
  eventType: WorkoutEvent | string,
  payload: SpeechPayload = {}
): string[] {
  switch (eventType) {
    case WORKOUT_EVENTS.WORKOUT_STARTED: {
      if (payload.activityMode === ACTIVITY_MODES.WALK) return ['ev_walk_start'];
      const out = ['ev_start'];
      if (payload.activityMode === ACTIVITY_MODES.RUN_WALK && payload.initialPhase) {
        out.push(payload.initialPhase === 'walk' ? 'ev_walk' : 'ev_run');
        out.push(...buildDurationClipIds(payload.durationSec || 60));
        out.push('arc_start_runwalk');
      } else if (
        (payload.activityMode === ACTIVITY_MODES.INTERVAL ||
          payload.activityMode === ACTIVITY_MODES.TEMPO) &&
        payload.initialPhase
      ) {
        if (payload.initialPhase === 'warmup') out.push('ev_warmup');
        else if (payload.initialPhase === 'tempo') out.push('ev_tempo');
        else if (payload.initialPhase === 'work') out.push('ev_work');
        if (payload.distanceTargetMeters && payload.distanceTargetMeters > 0) {
          out.push(...buildDistanceMetersClipIds(payload.distanceTargetMeters));
        } else if (payload.durationSec && payload.durationSec > 0) {
          out.push(...buildDurationClipIds(payload.durationSec));
        }
        out.push(
          payload.activityMode === ACTIVITY_MODES.TEMPO ? 'arc_start_tempo' : 'arc_start_interval'
        );
      } else {
        out.push('arc_start_easy');
      }
      return out;
    }
    case WORKOUT_EVENTS.KILOMETER_COMPLETED: {
      const km = Math.max(1, Math.round(payload.lapNumber ?? 1));
      const out: string[] = ['u_km', ...buildNumberClipIds(km), 'ev_km_done'];
      const paceClips = buildPaceClipIds(payload.splitPaceSecPerKm);
      if (paceClips.length > 0) {
        out.push('ev_pace', ...paceClips);
      }
      if (payload.raceStrategyCue) {
        out.push(payload.raceStrategyCue);
      } else if (payload.splitTrend === 'negative') {
        out.push('coach_split_negative');
      } else if (payload.splitTrend === 'steady') {
        out.push('coach_split_steady');
      } else if (payload.splitTrend === 'drift') {
        out.push('coach_split_drift');
      } else if (typeof payload.splitDeltaSec === 'number' && Number.isFinite(payload.splitDeltaSec)) {
        if (payload.splitDeltaSec <= -4) out.push('ev_faster');
        else if (payload.splitDeltaSec >= 4) out.push('ev_slower');
      }
      if (
        typeof payload.etaFinishSec === 'number' &&
        Number.isFinite(payload.etaFinishSec) &&
        payload.etaFinishSec >= 60 &&
        payload.etaFinishSec < 36000
      ) {
        out.push('ev_eta', ...buildDurationClipIds(Math.round(payload.etaFinishSec / 10) * 10));
      }
      return out;
    }
    case WORKOUT_EVENTS.WORKOUT_PAUSED:
      return ['ev_paused'];
    case WORKOUT_EVENTS.WORKOUT_RESUMED:
      return ['ev_resumed'];
    case WORKOUT_EVENTS.AUTO_PAUSED:
      return ['ev_auto_paused'];
    case WORKOUT_EVENTS.AUTO_RESUMED:
      return ['ev_auto_resumed'];
    case WORKOUT_EVENTS.WORKOUT_FINISHED: {
      const out = ['ev_finished'];
      const distKm = Math.max(0, (payload.distanceMeters || 0) / 1000);
      if (distKm >= 0.1) {
        const tenths = Math.round(distKm * 10);
        const whole = Math.floor(tenths / 10);
        const frac = tenths % 10;
        out.push('ev_total_dist', ...buildNumberClipIds(whole));
        if (frac > 0) out.push('u_point', `num_${frac}`);
        out.push(whole === 1 && frac === 0 ? 'u_km' : 'u_km_pl');
      }
      const avgClips = buildPaceClipIds(payload.averagePaceSecPerKm);
      if (avgClips.length > 0) {
        out.push('ev_avg_pace', ...avgClips);
      }
      out.push('arc_finish_cooldown');
      return out;
    }
    case WORKOUT_EVENTS.PHASE_RUN:
      return [
        'ev_round',
        ...buildNumberClipIds(payload.round ?? 1),
        'ev_run',
        ...buildDurationClipIds(payload.durationSec || 60),
      ];
    case WORKOUT_EVENTS.PHASE_WALK:
      return ['ev_walk', ...buildDurationClipIds(payload.durationSec || 60)];
    case WORKOUT_EVENTS.PHASE_WARMUP:
      return ['ev_warmup', ...buildDurationClipIds(payload.durationSec || 180)];
    case WORKOUT_EVENTS.PHASE_WORK: {
      const out = payload.isFinalRound
        ? ['ev_last_round', 'ev_work']
        : ['ev_round', ...buildNumberClipIds(payload.round ?? 1), 'ev_work'];
      if (payload.distanceTargetMeters && payload.distanceTargetMeters > 0) {
        out.push(...buildDistanceMetersClipIds(payload.distanceTargetMeters));
      } else {
        out.push(...buildDurationClipIds(payload.durationSec || 60));
      }
      return out;
    }
    case WORKOUT_EVENTS.PHASE_RECOVERY: {
      const out = ['ev_recovery'];
      if (payload.distanceTargetMeters && payload.distanceTargetMeters > 0) {
        out.push(...buildDistanceMetersClipIds(payload.distanceTargetMeters));
      } else {
        out.push(...buildDurationClipIds(payload.durationSec || 60));
      }
      return out;
    }
    case WORKOUT_EVENTS.PHASE_TEMPO:
      return ['ev_tempo', ...buildDurationClipIds(payload.durationSec || 900)];
    case WORKOUT_EVENTS.PHASE_COOLDOWN:
      return ['ev_cooldown', ...buildDurationClipIds(payload.durationSec || 120)];
    case WORKOUT_EVENTS.COOLDOWN_HALFWAY:
      return ['ev_cooldown', ...buildDurationClipIds(payload.remainingSec || 60)];
    case WORKOUT_EVENTS.COOLDOWN_COMPLETE:
    case WORKOUT_EVENTS.GUIDE_COMPLETE:
      return ['ev_complete'];
    case WORKOUT_EVENTS.TEMPO_PACE_ON:
    case WORKOUT_EVENTS.PACE_GUARDRAIL_ON:
      return ['ev_on_pace'];
    case WORKOUT_EVENTS.TEMPO_PACE_FAST:
    case WORKOUT_EVENTS.PACE_GUARDRAIL_FAST:
      return ['ev_too_fast'];
    case WORKOUT_EVENTS.TEMPO_PACE_SLOW:
    case WORKOUT_EVENTS.PACE_GUARDRAIL_SLOW:
      return ['ev_too_slow'];
    case WORKOUT_EVENTS.HALFWAY_TURNAROUND:
      return payload.goalLabel?.toLowerCase().includes('min') || payload.elapsedSec
        ? ['ev_halfway_time']
        : ['ev_halfway'];
    case WORKOUT_EVENTS.TIME_CHECKIN: {
      const out: string[] = ['ev_time_elapsed', ...buildDurationClipIds(payload.elapsedSec || 600)];
      if (payload.formCueId) out.push(payload.formCueId);
      return out;
    }
    case WORKOUT_EVENTS.COACH_FORM_CUE:
      return payload.formCueId ? [payload.formCueId] : ['coach_relax_shoulders'];
    case WORKOUT_EVENTS.PHASE_PRE_SWITCH:
      return ['ev_get_ready'];
    case WORKOUT_EVENTS.HILL_EFFORT_CUE:
      return ['coach_hill_effort'];
    case WORKOUT_EVENTS.MILESTONE_75:
      return ['arc_milestone_75'];
    case WORKOUT_EVENTS.FINAL_KICK:
      return ['ev_final_kick'];
    case WORKOUT_EVENTS.GOAL_COMPLETED:
      return ['ev_goal_done'];
    case WORKOUT_EVENTS.HYDRATION_REMINDER:
      return ['ev_hydration'];
    case WORKOUT_EVENTS.BREATH_CHECK:
      return ['ev_breath'];
    case WORKOUT_EVENTS.MANUAL_LAP:
      return [
        'ev_lap',
        ...buildNumberClipIds(payload.lapNumber ?? 1),
        ...buildDurationClipIds(payload.durationSec || 0),
      ];
    case WORKOUT_EVENTS.PACER_UPDATE: {
      const absM = Math.round(Math.abs(payload.pacerDeltaMeters || 0));
      if (payload.pacerStatus === 'ahead' && absM >= 5) {
        if (absM <= 99) return [...buildNumberClipIds(absM), 'ev_ahead'];
        if (absM < 1000) return [`num_${nearestPacerBucket(absM)}`, 'ev_ahead'];
        return [...buildDistanceMetersClipIds(absM), 'ev_ahead'];
      }
      if (payload.pacerStatus === 'behind' && absM >= 5) {
        if (absM <= 99) return [...buildNumberClipIds(absM), 'ev_behind'];
        if (absM < 1000) return [`num_${nearestPacerBucket(absM)}`, 'ev_behind'];
        return [...buildDistanceMetersClipIds(absM), 'ev_behind'];
      }
      return ['ev_on_pace'];
    }
    default:
      return [];
  }
}

/**
 * Finds exact sample-accurate non-silent bounds in a decoded AudioBuffer so
 * concatenated words flow naturally without awkward dead-air gaps.
 */
