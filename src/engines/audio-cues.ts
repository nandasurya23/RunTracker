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
  payload: SpeechPayload = {},
  lang: 'id' | 'en' = 'en'
): VisualNotice | null {
  const isId = lang === 'id';
  const t = (en: string, id: string) => (isId ? id : en);
  switch (eventType) {
    case WORKOUT_EVENTS.WORKOUT_STARTED:
      return {
        eventType,
        tone: 'good',
        title:
          payload.activityMode === ACTIVITY_MODES.WALK
            ? t('Walk Started', 'Jalan Dimulai')
            : payload.activityMode === ACTIVITY_MODES.RUN_WALK
              ? t('Run-Walk Started', 'Run-Walk Dimulai')
              : t('Workout Started', 'Sesi Dimulai'),
        detail:
          payload.activityMode === ACTIVITY_MODES.RUN_WALK && payload.initialPhase
            ? t(
                `Starting with ${payload.initialPhase.toUpperCase()} (${formatDurationSpeech(payload.durationSec || 60)}).`,
                `Mulai dengan ${payload.initialPhase === 'walk' ? 'JALAN' : 'LARI'} (${formatDurationSpeech(payload.durationSec || 60)}).`
              )
            : t('GPS recording is active.', 'Perekaman GPS aktif.'),
      };
    case WORKOUT_EVENTS.PHASE_RUN:
      return {
        eventType,
        tone: 'good',
        title: t(`Round ${payload.round ?? 1} — RUN`, `Ronde ${payload.round ?? 1} — LARI`),
        detail: t(
          `Time to run for ${formatDurationSpeech(payload.durationSec || 60)}.`,
          `Waktunya berlari ${formatDurationSpeech(payload.durationSec || 60)}.`
        ),
      };
    case WORKOUT_EVENTS.PHASE_WALK:
      return {
        eventType,
        tone: 'good',
        title: t(`Round ${payload.round ?? 1} — WALK`, `Ronde ${payload.round ?? 1} — JALAN`),
        detail: t(
          `Walk for ${formatDurationSpeech(payload.durationSec || 60)} and catch your breath.`,
          `Jalan santai ${formatDurationSpeech(payload.durationSec || 60)} dan atur napas.`
        ),
      };
    case WORKOUT_EVENTS.PHASE_COOLDOWN:
      return {
        eventType,
        tone: 'good',
        title: t('Cool Down Started', 'Pendinginan Dimulai'),
        detail: t(
          `Walk slowly for ${formatDurationSpeech(payload.durationSec || 120)} to relax.`,
          `Jalan pelan ${formatDurationSpeech(payload.durationSec || 120)} agar tubuh rileks.`
        ),
      };
    case WORKOUT_EVENTS.COOLDOWN_HALFWAY:
      return {
        eventType,
        tone: 'good',
        title: t('Cool Down Halfway', 'Setengah Pendinginan'),
        detail: t(
          `${formatDurationSpeech(payload.remainingSec || 60)} left. Keep walking easy.`,
          `Tersisa ${formatDurationSpeech(payload.remainingSec || 60)}. Tetap jalan santai.`
        ),
      };
    case WORKOUT_EVENTS.COOLDOWN_COMPLETE:
      return {
        eventType,
        tone: 'good',
        title: t('Cool Down Complete', 'Pendinginan Selesai'),
        detail: t(
          'Great work! Hold finish when ready to save.',
          'Bagus! Tahan tombol Selesai bila siap menyimpan.'
        ),
      };
    case WORKOUT_EVENTS.GUIDE_COMPLETE:
      return {
        eventType,
        tone: 'good',
        title: t('All Rounds Complete', 'Semua Ronde Selesai'),
        detail: t(
          'Great work! Hold finish when ready to save.',
          'Bagus! Tahan tombol Selesai bila siap menyimpan.'
        ),
      };
    case WORKOUT_EVENTS.BREATH_CHECK:
      return {
        eventType,
        tone: 'good',
        title: t('Talk Test Check-In', 'Cek Napas (Talk Test)'),
        detail: t(
          'Try speaking one full sentence. Slow down if gasping.',
          'Coba ucapkan satu kalimat penuh. Pelankan bila terengah-engah.'
        ),
      };
    case WORKOUT_EVENTS.AUTO_PAUSED:
      return {
        eventType,
        tone: 'warning',
        title: t('Auto Paused', 'Jeda Otomatis'),
        detail: t(
          'Stopped moving. Start moving again to auto-resume.',
          'Berhenti bergerak. Mulai bergerak lagi untuk melanjutkan otomatis.'
        ),
      };
    case WORKOUT_EVENTS.AUTO_RESUMED:
      return {
        eventType,
        tone: 'good',
        title: t('Auto Resumed', 'Lanjut Otomatis'),
        detail: t('Movement detected. Recording resumed.', 'Gerakan terdeteksi. Perekaman dilanjutkan.'),
      };
    case WORKOUT_EVENTS.PHASE_WARMUP:
      return {
        eventType,
        tone: 'good',
        title: t('Warm-Up', 'Pemanasan'),
        detail: t(
          `Easy pace for ${formatDurationSpeech(payload.durationSec || 180)}.`,
          `Pace santai selama ${formatDurationSpeech(payload.durationSec || 180)}.`
        ),
      };
    case WORKOUT_EVENTS.PHASE_WORK:
      return {
        eventType,
        tone: 'good',
        title: t(`Interval ${payload.round ?? 1} — FAST`, `Interval ${payload.round ?? 1} — CEPAT`),
        detail:
          payload.distanceTargetMeters && payload.distanceTargetMeters > 0
            ? t(
                `Push hard for ${Math.round(payload.distanceTargetMeters)} m.`,
                `Lari cepat sejauh ${Math.round(payload.distanceTargetMeters)} m.`
              )
            : t(
                `Push hard for ${formatDurationSpeech(payload.durationSec || 60)}.`,
                `Lari cepat selama ${formatDurationSpeech(payload.durationSec || 60)}.`
              ),
      };
    case WORKOUT_EVENTS.PHASE_RECOVERY:
      return {
        eventType,
        tone: 'good',
        title: t(`Recovery ${payload.round ?? 1}`, `Pemulihan ${payload.round ?? 1}`),
        detail:
          payload.distanceTargetMeters && payload.distanceTargetMeters > 0
            ? t(
                `Easy jog for ${Math.round(payload.distanceTargetMeters)} m.`,
                `Joging santai sejauh ${Math.round(payload.distanceTargetMeters)} m.`
              )
            : t(
                `Easy jog for ${formatDurationSpeech(payload.durationSec || 60)}.`,
                `Joging santai selama ${formatDurationSpeech(payload.durationSec || 60)}.`
              ),
      };
    case WORKOUT_EVENTS.PHASE_TEMPO:
      return {
        eventType,
        tone: 'good',
        title: t('Tempo Block Started', 'Blok Tempo Dimulai'),
        detail: t(
          `Hold steady target pace for ${formatDurationSpeech(payload.durationSec || 900)}.`,
          `Jaga pace target stabil selama ${formatDurationSpeech(payload.durationSec || 900)}.`
        ),
      };
    case WORKOUT_EVENTS.TEMPO_PACE_ON:
      return {
        eventType,
        tone: 'good',
        title: t('Tempo: On Pace', 'Tempo: Pas'),
        detail: t('Right in your target zone.', 'Tepat di dalam zona targetmu.'),
      };
    case WORKOUT_EVENTS.TEMPO_PACE_FAST:
      return {
        eventType,
        tone: 'warning',
        title: t('Tempo: Too Fast', 'Tempo: Terlalu Cepat'),
        detail: t('Ease back slightly to stay steady.', 'Sedikit pelankan agar tetap stabil.'),
      };
    case WORKOUT_EVENTS.TEMPO_PACE_SLOW:
      return {
        eventType,
        tone: 'warning',
        title: t('Tempo: Too Slow', 'Tempo: Terlalu Pelan'),
        detail: t('Pick up your pace slightly.', 'Sedikit percepat langkahmu.'),
      };
    case WORKOUT_EVENTS.MANUAL_LAP:
      return {
        eventType,
        tone: 'good',
        title: t(`Manual Lap ${payload.lapNumber ?? 1}`, `Lap Manual ${payload.lapNumber ?? 1}`),
        detail: `${((payload.distanceMeters || 0) / 1000).toFixed(2)} km • ${payload.splitPaceLabel || '--:--'} /km`,
      };
    case WORKOUT_EVENTS.PACER_UPDATE: {
      const absM = Math.round(Math.abs(payload.pacerDeltaMeters || 0));
      return {
        eventType,
        tone: payload.pacerStatus === 'behind' ? 'warning' : 'good',
        title:
          payload.pacerStatus === 'ahead'
            ? t(`Pacer: +${absM}m Ahead`, `Pacer: +${absM}m di Depan`)
            : payload.pacerStatus === 'behind'
              ? t(`Pacer: -${absM}m Behind`, `Pacer: -${absM}m di Belakang`)
              : t('Pacer: On Target', 'Pacer: Sesuai Target'),
        detail: t('Virtual pacer check-in.', 'Pembaruan Virtual Pacer.'),
      };
    }
    case WORKOUT_EVENTS.HYDRATION_REMINDER:
      return {
        eventType,
        tone: 'good',
        title: t('Hydration & Fuel Check', 'Waktunya Minum'),
        detail: t(
          'Take a sip of water or fuel up to stay strong.',
          'Minum sedikit air atau asupan energi agar tetap segar.'
        ),
      };
    case WORKOUT_EVENTS.PACE_GUARDRAIL_ON:
      return {
        eventType,
        tone: 'good',
        title: t('Pace Zone: On Target', 'Zona Pace: Pas'),
        detail: t('Steady effort inside your target pace band.', 'Usaha stabil di dalam zona pacemu.'),
      };
    case WORKOUT_EVENTS.PACE_GUARDRAIL_FAST:
      return {
        eventType,
        tone: 'warning',
        title: t('Pace Alert: Too Fast', 'Peringatan Pace: Terlalu Cepat'),
        detail: t(
          'Ease back slightly to stay inside your pace zone.',
          'Sedikit pelankan agar tetap di dalam zona pacemu.'
        ),
      };
    case WORKOUT_EVENTS.PACE_GUARDRAIL_SLOW:
      return {
        eventType,
        tone: 'warning',
        title: t('Pace Alert: Too Slow', 'Peringatan Pace: Terlalu Pelan'),
        detail: t(
          'Pick up your pace gently toward your target band.',
          'Sedikit percepat menuju zona targetmu.'
        ),
      };
    case WORKOUT_EVENTS.HALFWAY_TURNAROUND:
      return {
        eventType,
        tone: 'good',
        title: t('Halfway Reached', 'Setengah Jalan Tercapai'),
        detail: t(
          '50% of your goal complete — time to turn around if out-and-back.',
          '50% target tercapai — waktunya putar balik jika rute pulang-pergi.'
        ),
      };
    case WORKOUT_EVENTS.FINAL_KICK:
      return {
        eventType,
        tone: 'good',
        title: t('Final 200m Kick!', '200 m Terakhir!'),
        detail: t('Almost at your goal — finish strong!', 'Hampir sampai target — tuntaskan dengan mantap!'),
      };
    case WORKOUT_EVENTS.GOAL_COMPLETED:
      return {
        eventType,
        tone: 'good',
        title: t('Goal Reached!', 'Target Tercapai!'),
        detail: payload.goalLabel
          ? t(`${payload.goalLabel} completed. Great work!`, `${payload.goalLabel} tercapai. Kerja bagus!`)
          : t('Target workout goal completed!', 'Target sesi lari tercapai!'),
      };
    case WORKOUT_EVENTS.KILOMETER_COMPLETED: {
      const km = payload.lapNumber ?? 1;
      const paceLabel = payload.splitPaceLabel || '--:--';
      return {
        eventType,
        tone: 'good',
        title: t(`KM ${km} Completed`, `KM ${km} Selesai`),
        detail: t(`Split pace ${paceLabel} /km`, `Pace split ${paceLabel} /km`),
      };
    }
    case WORKOUT_EVENTS.WORKOUT_PAUSED:
      return {
        eventType,
        tone: 'warning',
        title: t('Workout Paused', 'Sesi Dijeda'),
        detail: t('Movement is not counted while paused.', 'Gerakan tidak dihitung selama jeda.'),
      };
    case WORKOUT_EVENTS.WORKOUT_RESUMED:
      return {
        eventType,
        tone: 'good',
        title: t('Workout Resumed', 'Sesi Dilanjutkan'),
        detail: t('Recording resumed.', 'Perekaman dilanjutkan.'),
      };
    case WORKOUT_EVENTS.WORKOUT_FINISHED: {
      const distKm = ((payload.distanceMeters || 0) / 1000).toFixed(2);
      return {
        eventType,
        tone: 'good',
        title: t('Workout Finished', 'Sesi Selesai'),
        detail: t(`Total distance ${distKm} km.`, `Total jarak ${distKm} km.`),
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
  notes: readonly AudioNote[],
  gainMultiplier = 1
): void {
  const now = audioCtx.currentTime;
  const safeMult = Number.isFinite(gainMultiplier) && gainMultiplier > 0 ? gainMultiplier : 1;
  for (const note of notes) {
    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();
    const startAt = now + note.delaySec;
    const stopAt = startAt + note.durationSec;
    const targetGain = Math.max(0.001, Math.min(0.65, note.gain * safeMult));

    osc.type = 'sine';
    osc.frequency.setValueAtTime(note.freq, startAt);

    gainNode.gain.setValueAtTime(0.0001, startAt);
    gainNode.gain.exponentialRampToValueAtTime(targetGain, startAt + 0.015);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    osc.connect(gainNode);
    gainNode.connect(audioCtx.destination);

    osc.start(startAt);
    osc.stop(stopAt + 0.02);
  }
}
