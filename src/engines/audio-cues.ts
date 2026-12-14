import { ACTIVITY_MODES, formatDurationSpeech } from './interval-guide';
import {
  AUDIO_PATTERNS,
  NOVELTY_VOICE_NAMES,
  PREFERRED_ENGLISH_VOICE_PATTERNS,
  WORKOUT_EVENTS,
  type AudioNote,
  type LiveStatusInput,
  type SpeechPayload,
  type VisualNotice,
  type VoiceLike,
  type WorkoutEvent,
} from './audio-patterns';

function isNoveltyVoice(name = ''): boolean {
  const lower = String(name).toLowerCase();
  for (const novelty of NOVELTY_VOICE_NAMES) {
    if (lower === novelty || lower.startsWith(`${novelty} (`) || lower.includes(novelty)) {
      return true;
    }
  }
  return false;
}

/**
 * Selects the clearest English voice available, filtering out novelty/robotic OS voices.
 */
export function selectBestEnglishVoice<T extends VoiceLike>(voices: readonly T[] = []): T | null {
  if (!Array.isArray(voices) || voices.length === 0) return null;

  const englishVoices = voices.filter(
    (v): v is T => Boolean(v) && typeof v.lang === 'string' && /^en([-_]|$)/i.test(v.lang)
  );
  if (englishVoices.length === 0) return null;

  const clearVoices = englishVoices.filter((v) => !isNoveltyVoice(v.name));
  const candidates = clearVoices.length > 0 ? clearVoices : englishVoices;

  let bestVoice: T | null = null;
  let bestScore = -Infinity;

  for (const voice of candidates) {
    let score = 0;
    const nameLower = String(voice.name || '').toLowerCase();
    const langLower = String(voice.lang || '').toLowerCase();

    if (langLower === 'en-us' || langLower === 'en_us') score += 20;
    else if (langLower === 'en-gb' || langLower === 'en_gb') score += 12;

    if (voice.localService) score += 15;
    if (voice.default) score += 5;

    for (let i = 0; i < PREFERRED_ENGLISH_VOICE_PATTERNS.length; i += 1) {
      if (nameLower.includes(PREFERRED_ENGLISH_VOICE_PATTERNS[i])) {
        score += 40 - i;
        break;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestVoice = voice;
    }
  }

  return bestVoice;
}

/**
 * Selects the clearest Indonesian voice available for Web Speech TTS fallback.
 */
export function selectBestIndonesianVoice<T extends VoiceLike>(voices: readonly T[] = []): T | null {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const idVoices = voices.filter(
    (v): v is T => Boolean(v) && typeof v.lang === 'string' && /^id([-_]|$)/i.test(v.lang)
  );
  if (idVoices.length === 0) return null;
  let best: T | null = null;
  let bestScore = -Infinity;
  for (const v of idVoices) {
    let score = 0;
    const langLower = String(v.lang || '').toLowerCase();
    if (langLower === 'id-id' || langLower === 'id_id') score += 20;
    if (v.localService) score += 15;
    if (v.default) score += 5;
    if (score > bestScore) {
      bestScore = score;
      best = v;
    }
  }
  return best;
}

export function getAudioCueDurationMs(eventType: WorkoutEvent | string): number {
  const notes = (AUDIO_PATTERNS as Record<string, readonly AudioNote[] | undefined>)[eventType];
  if (!Array.isArray(notes) || notes.length === 0) return 0;
  let maxEndSec = 0;
  for (const note of notes) {
    const endSec = (note.delaySec || 0) + (note.durationSec || 0);
    if (endSec > maxEndSec) maxEndSec = endSec;
  }
  return Math.ceil(maxEndSec * 1000);
}

function formatPaceSpeech(secPerKm: number | null | undefined): string {
  if (typeof secPerKm !== 'number' || !Number.isFinite(secPerKm) || secPerKm <= 0) {
    return '';
  }
  const totalSec = Math.round(secPerKm);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const minLabel = mins === 1 ? 'minute' : 'minutes';
  if (secs === 0) {
    return `${mins} ${minLabel} per kilometer`;
  }
  const secLabel = secs === 1 ? 'second' : 'seconds';
  return `${mins} ${minLabel} ${secs} ${secLabel} per kilometer`;
}

export function buildSpeechText(
  eventType: WorkoutEvent | string,
  payload: SpeechPayload = {}
): string {
  switch (eventType) {
    case WORKOUT_EVENTS.WORKOUT_STARTED: {
      if (payload.activityMode === ACTIVITY_MODES.RUN_WALK && payload.initialPhase) {
        const durText = formatDurationSpeech(payload.durationSec || 60);
        return payload.initialPhase === 'walk'
          ? `Workout started. Walk, ${durText}.`
          : `Workout started. Run, ${durText}.`;
      }
      if (
        (payload.activityMode === ACTIVITY_MODES.INTERVAL ||
          payload.activityMode === ACTIVITY_MODES.TEMPO) &&
        payload.initialPhase
      ) {
        const durText = formatDurationSpeech(payload.durationSec || 180);
        const phaseLabel =
          payload.initialPhase === 'warmup'
            ? 'Warm up'
            : payload.initialPhase === 'tempo'
              ? 'Tempo block'
              : payload.initialPhase === 'work'
                ? 'Interval 1, push hard'
                : payload.initialPhase;
        return `Workout started. ${phaseLabel}, ${durText}.`;
      }
      if (payload.activityMode === ACTIVITY_MODES.WALK) {
        return 'Walk started.';
      }
      return 'Workout started.';
    }
    case WORKOUT_EVENTS.PHASE_RUN: {
      const durText = formatDurationSpeech(payload.durationSec || 60);
      return `Round ${payload.round ?? 1}. Run, ${durText}.`;
    }
    case WORKOUT_EVENTS.PHASE_WALK: {
      const durText = formatDurationSpeech(payload.durationSec || 60);
      return `Time to walk, ${durText}. Relax.`;
    }
    case WORKOUT_EVENTS.PHASE_COOLDOWN: {
      const durText = formatDurationSpeech(payload.durationSec || 120);
      return `Cool down, ${durText}. Walk slow and relax.`;
    }
    case WORKOUT_EVENTS.COOLDOWN_HALFWAY: {
      const remText = formatDurationSpeech(payload.remainingSec || 60);
      return `${remText} left. Keep walking slow.`;
    }
    case WORKOUT_EVENTS.COOLDOWN_COMPLETE:
      return 'Cool down complete. Great work! Hold finish to save.';
    case WORKOUT_EVENTS.GUIDE_COMPLETE:
      return 'All rounds complete. Great work! Hold finish to save.';
    case WORKOUT_EVENTS.BREATH_CHECK:
      return 'Breath check. Can you talk easy? Slow down if it feels hard.';
    case WORKOUT_EVENTS.AUTO_PAUSED:
      return 'Auto paused.';
    case WORKOUT_EVENTS.AUTO_RESUMED:
      return 'Resumed.';
    case WORKOUT_EVENTS.PHASE_WARMUP:
      return `Warm up, ${formatDurationSpeech(payload.durationSec || 180)}. Easy pace.`;
    case WORKOUT_EVENTS.PHASE_WORK: {
      if (payload.distanceTargetMeters && payload.distanceTargetMeters > 0) {
        const distStr =
          payload.distanceTargetMeters >= 1000 && payload.distanceTargetMeters % 1000 === 0
            ? `${payload.distanceTargetMeters / 1000} kilometer${payload.distanceTargetMeters === 1000 ? '' : 's'}`
            : `${Math.round(payload.distanceTargetMeters)} meters`;
        return `Interval ${payload.round ?? 1}. Push hard for ${distStr}!`;
      }
      return `Interval ${payload.round ?? 1}. Push hard for ${formatDurationSpeech(payload.durationSec || 60)}!`;
    }
    case WORKOUT_EVENTS.PHASE_RECOVERY: {
      if (payload.distanceTargetMeters && payload.distanceTargetMeters > 0) {
        return `Recovery, ${Math.round(payload.distanceTargetMeters)} meters. Jog easy.`;
      }
      return `Recovery, ${formatDurationSpeech(payload.durationSec || 60)}. Jog easy.`;
    }
    case WORKOUT_EVENTS.PHASE_TEMPO:
      return `Tempo block, ${formatDurationSpeech(payload.durationSec || 900)}. Hold your target pace.`;
    case WORKOUT_EVENTS.TEMPO_PACE_ON:
      return 'On target tempo pace. Keep it steady.';
    case WORKOUT_EVENTS.TEMPO_PACE_FAST:
      return 'Slightly too fast. Ease back to target pace.';
    case WORKOUT_EVENTS.TEMPO_PACE_SLOW:
      return 'Slightly behind target pace. Pick it up gently.';
    case WORKOUT_EVENTS.MANUAL_LAP: {
      const lapNo = payload.lapNumber ?? 1;
      const durText = formatDurationSpeech(payload.durationSec || 0);
      return durText ? `Lap ${lapNo}. ${durText}.` : `Lap ${lapNo} marked.`;
    }
    case WORKOUT_EVENTS.PACER_UPDATE: {
      const absM = Math.round(Math.abs(payload.pacerDeltaMeters || 0));
      if (payload.pacerStatus === 'ahead') return `Pacer update. ${absM} meters ahead of target.`;
      if (payload.pacerStatus === 'behind') return `Pacer update. ${absM} meters behind target.`;
      return 'Pacer update. Right on target pace.';
    }
    case WORKOUT_EVENTS.HYDRATION_REMINDER:
      return 'Hydration reminder. Take a sip of water.';
    case WORKOUT_EVENTS.PACE_GUARDRAIL_ON:
      return 'Right on target pace. Keep it steady.';
    case WORKOUT_EVENTS.PACE_GUARDRAIL_FAST:
      return 'Too fast. Ease back slightly to stay in your pace zone.';
    case WORKOUT_EVENTS.PACE_GUARDRAIL_SLOW:
      return 'Too slow. Pick up your pace slightly.';
    case WORKOUT_EVENTS.HALFWAY_TURNAROUND:
      return 'Halfway there. Time to turn around.';
    case WORKOUT_EVENTS.FINAL_KICK:
      return 'Two hundred meters left. Strong finish!';
    case WORKOUT_EVENTS.GOAL_COMPLETED:
      return payload.goalLabel
        ? `Goal reached! ${payload.goalLabel} completed. Great work!`
        : 'Goal reached! Great work!';
    case WORKOUT_EVENTS.KILOMETER_COMPLETED: {
      const km = payload.lapNumber ?? 1;
      const paceText = formatPaceSpeech(payload.splitPaceSecPerKm);
      let base = paceText
        ? `Kilometer ${km} completed. Pace, ${paceText}.`
        : `Kilometer ${km} completed.`;
      if (typeof payload.splitDeltaSec === 'number' && Number.isFinite(payload.splitDeltaSec)) {
        if (payload.splitDeltaSec <= -4) {
          base += ` ${Math.abs(Math.round(payload.splitDeltaSec))} seconds faster than last kilometer.`;
        } else if (payload.splitDeltaSec >= 4) {
          base += ` ${Math.round(payload.splitDeltaSec)} seconds slower than last kilometer.`;
        }
      }
      if (
        typeof payload.etaFinishSec === 'number' &&
        Number.isFinite(payload.etaFinishSec) &&
        payload.etaFinishSec >= 60
      ) {
        const etaMins = Math.floor(payload.etaFinishSec / 60);
        const etaSecs = Math.round(payload.etaFinishSec % 60);
        base += ` Estimated finish, ${formatDurationSpeech(etaMins * 60 + etaSecs)}.`;
      }
      return base;
    }
    case WORKOUT_EVENTS.WORKOUT_PAUSED:
      return 'Workout paused.';
    case WORKOUT_EVENTS.WORKOUT_RESUMED:
      return 'Workout resumed.';
    case WORKOUT_EVENTS.WORKOUT_FINISHED: {
      const distKm = ((payload.distanceMeters || 0) / 1000).toFixed(2);
      const unit = distKm === '1.00' ? 'kilometer' : 'kilometers';
      const avgPaceText = formatPaceSpeech(payload.averagePaceSecPerKm);
      return avgPaceText
        ? `Workout finished. Total distance, ${distKm} ${unit}. Average pace, ${avgPaceText}.`
        : `Workout finished. Total distance, ${distKm} ${unit}.`;
    }
    default:
      return '';
  }
}

export function buildVisualNotice(
  eventType: WorkoutEvent | string,
  payload: SpeechPayload = {}
): VisualNotice | null {
  switch (eventType) {
    case WORKOUT_EVENTS.WORKOUT_STARTED:
      return {
        eventType,
        tone: 'good',
        title:
          payload.activityMode === ACTIVITY_MODES.WALK
            ? 'Walk Started'
            : payload.activityMode === ACTIVITY_MODES.RUN_WALK
              ? 'Run-Walk Started'
              : 'Workout Started',
        detail:
          payload.activityMode === ACTIVITY_MODES.RUN_WALK && payload.initialPhase
            ? `Starting with ${payload.initialPhase.toUpperCase()} (${formatDurationSpeech(payload.durationSec || 60)}).`
            : 'GPS recording is active.',
      };
    case WORKOUT_EVENTS.PHASE_RUN:
      return {
        eventType,
        tone: 'good',
        title: `Round ${payload.round ?? 1} — RUN`,
        detail: `Time to run for ${formatDurationSpeech(payload.durationSec || 60)}.`,
      };
    case WORKOUT_EVENTS.PHASE_WALK:
      return {
        eventType,
        tone: 'good',
        title: `Round ${payload.round ?? 1} — WALK`,
        detail: `Walk for ${formatDurationSpeech(payload.durationSec || 60)} and catch your breath.`,
      };
    case WORKOUT_EVENTS.PHASE_COOLDOWN:
      return {
        eventType,
        tone: 'good',
        title: 'Cool Down Started',
        detail: `Walk slowly for ${formatDurationSpeech(payload.durationSec || 120)} to relax.`,
      };
    case WORKOUT_EVENTS.COOLDOWN_HALFWAY:
      return {
        eventType,
        tone: 'good',
        title: 'Cool Down Halfway',
        detail: `${formatDurationSpeech(payload.remainingSec || 60)} left. Keep walking easy.`,
      };
    case WORKOUT_EVENTS.COOLDOWN_COMPLETE:
      return {
        eventType,
        tone: 'good',
        title: 'Cool Down Complete',
        detail: 'Great work! Hold finish when ready to save.',
      };
    case WORKOUT_EVENTS.GUIDE_COMPLETE:
      return {
        eventType,
        tone: 'good',
        title: 'All Rounds Complete',
        detail: 'Great work! Hold finish when ready to save.',
      };
    case WORKOUT_EVENTS.BREATH_CHECK:
      return {
        eventType,
        tone: 'good',
        title: 'Talk Test Check-In',
        detail: 'Try speaking one full sentence. Slow down if gasping.',
      };
    case WORKOUT_EVENTS.AUTO_PAUSED:
      return {
        eventType,
        tone: 'warning',
        title: 'Auto Paused',
        detail: 'Stopped moving. Start moving again to auto-resume.',
      };
    case WORKOUT_EVENTS.AUTO_RESUMED:
      return {
        eventType,
        tone: 'good',
        title: 'Auto Resumed',
        detail: 'Movement detected. Recording resumed.',
      };
    case WORKOUT_EVENTS.PHASE_WARMUP:
      return {
        eventType,
        tone: 'good',
        title: 'Warm-Up',
        detail: `Easy pace for ${formatDurationSpeech(payload.durationSec || 180)}.`,
      };
    case WORKOUT_EVENTS.PHASE_WORK:
      return {
        eventType,
        tone: 'good',
        title: `Interval ${payload.round ?? 1} — FAST`,
        detail:
          payload.distanceTargetMeters && payload.distanceTargetMeters > 0
            ? `Push hard for ${Math.round(payload.distanceTargetMeters)} m.`
            : `Push hard for ${formatDurationSpeech(payload.durationSec || 60)}.`,
      };
    case WORKOUT_EVENTS.PHASE_RECOVERY:
      return {
        eventType,
        tone: 'good',
        title: `Recovery ${payload.round ?? 1}`,
        detail:
          payload.distanceTargetMeters && payload.distanceTargetMeters > 0
            ? `Easy jog for ${Math.round(payload.distanceTargetMeters)} m.`
            : `Easy jog for ${formatDurationSpeech(payload.durationSec || 60)}.`,
      };
    case WORKOUT_EVENTS.PHASE_TEMPO:
      return {
        eventType,
        tone: 'good',
        title: 'Tempo Block Started',
        detail: `Hold steady target pace for ${formatDurationSpeech(payload.durationSec || 900)}.`,
      };
    case WORKOUT_EVENTS.TEMPO_PACE_ON:
      return { eventType, tone: 'good', title: 'Tempo: On Pace', detail: 'Right in your target zone.' };
    case WORKOUT_EVENTS.TEMPO_PACE_FAST:
      return { eventType, tone: 'warning', title: 'Tempo: Too Fast', detail: 'Ease back slightly to stay steady.' };
    case WORKOUT_EVENTS.TEMPO_PACE_SLOW:
      return { eventType, tone: 'warning', title: 'Tempo: Too Slow', detail: 'Pick up your pace slightly.' };
    case WORKOUT_EVENTS.MANUAL_LAP:
      return {
        eventType,
        tone: 'good',
        title: `Manual Lap ${payload.lapNumber ?? 1}`,
        detail: `${((payload.distanceMeters || 0) / 1000).toFixed(2)} km • ${payload.splitPaceLabel || '--:--'} /km`,
      };
    case WORKOUT_EVENTS.PACER_UPDATE: {
      const absM = Math.round(Math.abs(payload.pacerDeltaMeters || 0));
      return {
        eventType,
        tone: payload.pacerStatus === 'behind' ? 'warning' : 'good',
        title:
          payload.pacerStatus === 'ahead'
            ? `Pacer: +${absM}m Ahead`
            : payload.pacerStatus === 'behind'
              ? `Pacer: -${absM}m Behind`
              : 'Pacer: On Target',
        detail: 'Virtual pacer check-in.',
      };
    }
    case WORKOUT_EVENTS.HYDRATION_REMINDER:
      return {
        eventType,
        tone: 'good',
        title: 'Hydration & Fuel Check',
        detail: 'Take a sip of water or fuel up to stay strong.',
      };
    case WORKOUT_EVENTS.PACE_GUARDRAIL_ON:
      return {
        eventType,
        tone: 'good',
        title: 'Pace Zone: On Target',
        detail: 'Steady effort inside your target pace band.',
      };
    case WORKOUT_EVENTS.PACE_GUARDRAIL_FAST:
      return {
        eventType,
        tone: 'warning',
        title: 'Pace Alert: Too Fast',
        detail: 'Ease back slightly to stay inside your pace zone.',
      };
    case WORKOUT_EVENTS.PACE_GUARDRAIL_SLOW:
      return {
        eventType,
        tone: 'warning',
        title: 'Pace Alert: Too Slow',
        detail: 'Pick up your pace gently toward your target band.',
      };
    case WORKOUT_EVENTS.HALFWAY_TURNAROUND:
      return {
        eventType,
        tone: 'good',
        title: 'Halfway Reached',
        detail: '50% of your goal complete — time to turn around if out-and-back.',
      };
    case WORKOUT_EVENTS.FINAL_KICK:
      return {
        eventType,
        tone: 'good',
        title: 'Final 200m Kick!',
        detail: 'Almost at your goal — finish strong!',
      };
    case WORKOUT_EVENTS.GOAL_COMPLETED:
      return {
        eventType,
        tone: 'good',
        title: 'Goal Reached!',
        detail: payload.goalLabel
          ? `${payload.goalLabel} completed. Great work!`
          : 'Target workout goal completed!',
      };
    case WORKOUT_EVENTS.KILOMETER_COMPLETED: {
      const km = payload.lapNumber ?? 1;
      const paceLabel = payload.splitPaceLabel || '--:--';
      return {
        eventType,
        tone: 'good',
        title: `KM ${km} Completed`,
        detail: `Split pace ${paceLabel} /km`,
      };
    }
    case WORKOUT_EVENTS.WORKOUT_PAUSED:
      return {
        eventType,
        tone: 'warning',
        title: 'Workout Paused',
        detail: 'Movement is not counted while paused.',
      };
    case WORKOUT_EVENTS.WORKOUT_RESUMED:
      return {
        eventType,
        tone: 'good',
        title: 'Workout Resumed',
        detail: 'Recording resumed.',
      };
    case WORKOUT_EVENTS.WORKOUT_FINISHED: {
      const distKm = ((payload.distanceMeters || 0) / 1000).toFixed(2);
      return {
        eventType,
        tone: 'good',
        title: 'Workout Finished',
        detail: `Total distance ${distKm} km.`,
      };
    }
    default:
      return null;
  }
}


export function buildLiveStatusSpeech(input: LiveStatusInput = {}): { speech: string; detail: string } {
  const {
    distanceMeters = 0,
    currentPaceSecPerKm = null,
    averagePaceSecPerKm = null,
    isPaused = false,
    activityMode = ACTIVITY_MODES.RUN,
    intervalPhase = null,
    phaseRemainingSec = null,
    steps = null,
  } = input;
  const distKm = (Math.max(0, distanceMeters) / 1000).toFixed(2);
  const unit = distKm === '1.00' ? 'kilometer' : 'kilometers';
  let speech = `Distance, ${distKm} ${unit}.`;
  if (isPaused) {
    speech = `Workout paused. Distance, ${distKm} ${unit}.`;
  } else if (
    activityMode === ACTIVITY_MODES.RUN_WALK &&
    intervalPhase &&
    intervalPhase !== 'complete' &&
    typeof phaseRemainingSec === 'number' &&
    Number.isFinite(phaseRemainingSec)
  ) {
    const phaseWord = intervalPhase === 'cooldown' ? 'Cooling down' : intervalPhase === 'walk' ? 'Walking' : 'Running';
    const remSpeech = formatDurationSpeech(phaseRemainingSec);
    const currentText = formatPaceSpeech(currentPaceSecPerKm);
    speech = currentText
      ? `${phaseWord}, ${remSpeech} left. Distance, ${distKm} ${unit}. Current pace, ${currentText}.`
      : `${phaseWord}, ${remSpeech} left. Distance, ${distKm} ${unit}.`;
  } else {
    const currentText = formatPaceSpeech(currentPaceSecPerKm);
    const avgText = formatPaceSpeech(averagePaceSecPerKm);
    const stepsText =
      activityMode === ACTIVITY_MODES.WALK &&
      typeof steps === 'number' &&
      Number.isFinite(steps)
        ? ` ${steps} steps.`
        : '';
    if (currentText) {
      speech = `Distance, ${distKm} ${unit}. Current pace, ${currentText}.${stepsText}`;
    } else if (avgText) {
      speech = `Distance, ${distKm} ${unit}. Average pace, ${avgText}.${stepsText}`;
    } else if (stepsText) {
      speech = `Distance, ${distKm} ${unit}.${stepsText}`;
    }
  }
  const paceDisplaySec = isPaused ? averagePaceSecPerKm : currentPaceSecPerKm || averagePaceSecPerKm;
  let paceShort: string | null = null;
  if (typeof paceDisplaySec === 'number' && Number.isFinite(paceDisplaySec) && paceDisplaySec > 0 && paceDisplaySec <= 3600) {
    const totalSec = Math.round(paceDisplaySec);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    paceShort = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return { speech, detail: paceShort ? `${distKm} km • ${paceShort} /km` : `${distKm} km` };
}

export function playOscillatorNotes(
  audioCtx: AudioContext,
  notes: readonly AudioNote[]
): void {
  const now = audioCtx.currentTime;
  for (const note of notes) {
    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();
    const startAt = now + note.delaySec;
    const stopAt = startAt + note.durationSec;

    osc.type = 'sine';
    osc.frequency.setValueAtTime(note.freq, startAt);

    gainNode.gain.setValueAtTime(0.0001, startAt);
    gainNode.gain.exponentialRampToValueAtTime(note.gain, startAt + 0.015);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    osc.connect(gainNode);
    gainNode.connect(audioCtx.destination);

    osc.start(startAt);
    osc.stop(stopAt + 0.02);
  }
}
