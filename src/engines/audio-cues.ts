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

function formatDurationSpeechLocalized(
  totalSecRaw: number | null | undefined,
  lang: 'id' | 'en' = 'en'
): string {
  if (lang !== 'id') return formatDurationSpeech(totalSecRaw || 0);
  const totalSec = Math.max(0, Math.round(Number(totalSecRaw) || 0));
  if (totalSec === 0) return '';
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins > 0 && secs > 0) return `${mins} menit ${secs} detik`;
  if (mins > 0) return `${mins} menit`;
  return `${secs} detik`;
}

function formatPaceSpeech(
  secPerKm: number | null | undefined,
  lang: 'id' | 'en' = 'en'
): string {
  if (typeof secPerKm !== 'number' || !Number.isFinite(secPerKm) || secPerKm <= 0) {
    return '';
  }
  const totalSec = Math.round(secPerKm);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (lang === 'id') {
    return secs === 0
      ? `${mins} menit per kilometer`
      : `${mins} menit ${secs} detik per kilometer`;
  }
  const minLabel = mins === 1 ? 'minute' : 'minutes';
  if (secs === 0) {
    return `${mins} ${minLabel} per kilometer`;
  }
  const secLabel = secs === 1 ? 'second' : 'seconds';
  return `${mins} ${minLabel} ${secs} ${secLabel} per kilometer`;
}

export function buildSpeechText(
  eventType: WorkoutEvent | string,
  payload: SpeechPayload = {},
  lang: 'id' | 'en' = 'en'
): string {
  const isId = lang === 'id';
  const dur = (sec: number) => formatDurationSpeechLocalized(sec, lang);
  switch (eventType) {
    case WORKOUT_EVENTS.WORKOUT_STARTED: {
      if (payload.activityMode === ACTIVITY_MODES.RUN_WALK && payload.initialPhase) {
        const durText = dur(payload.durationSec || 60);
        if (isId) {
          return payload.initialPhase === 'walk'
            ? `Sesi dimulai. Jalan, ${durText}.`
            : `Sesi dimulai. Lari, ${durText}.`;
        }
        return payload.initialPhase === 'walk'
          ? `Workout started. Walk, ${durText}.`
          : `Workout started. Run, ${durText}.`;
      }
      if (
        (payload.activityMode === ACTIVITY_MODES.INTERVAL ||
          payload.activityMode === ACTIVITY_MODES.TEMPO) &&
        payload.initialPhase
      ) {
        const durText = dur(payload.durationSec || 180);
        const phaseLabel = isId
          ? payload.initialPhase === 'warmup'
            ? 'Pemanasan'
            : payload.initialPhase === 'tempo'
              ? 'Blok tempo'
              : payload.initialPhase === 'work'
                ? 'Interval 1, lari cepat'
                : payload.initialPhase
          : payload.initialPhase === 'warmup'
            ? 'Warm up'
            : payload.initialPhase === 'tempo'
              ? 'Tempo block'
              : payload.initialPhase === 'work'
                ? 'Interval 1, push hard'
                : payload.initialPhase;
        return isId ? `Sesi dimulai. ${phaseLabel}, ${durText}.` : `Workout started. ${phaseLabel}, ${durText}.`;
      }
      if (payload.activityMode === ACTIVITY_MODES.WALK) {
        return isId ? 'Jalan dimulai.' : 'Walk started.';
      }
      return isId ? 'Sesi dimulai.' : 'Workout started.';
    }
    case WORKOUT_EVENTS.PHASE_RUN: {
      const durText = dur(payload.durationSec || 60);
      return isId
        ? `Ronde ${payload.round ?? 1}. Lari, ${durText}.`
        : `Round ${payload.round ?? 1}. Run, ${durText}.`;
    }
    case WORKOUT_EVENTS.PHASE_WALK: {
      const durText = dur(payload.durationSec || 60);
      return isId ? `Waktunya jalan, ${durText}. Santai.` : `Time to walk, ${durText}. Relax.`;
    }
    case WORKOUT_EVENTS.PHASE_COOLDOWN: {
      const durText = dur(payload.durationSec || 120);
      return isId
        ? `Pendinginan, ${durText}. Jalan santai dan atur napas.`
        : `Cool down, ${durText}. Walk slow and relax.`;
    }
    case WORKOUT_EVENTS.COOLDOWN_HALFWAY: {
      const remText = dur(payload.remainingSec || 60);
      return isId ? `Tersisa ${remText}. Tetap jalan santai.` : `${remText} left. Keep walking slow.`;
    }
    case WORKOUT_EVENTS.COOLDOWN_COMPLETE:
      return isId
        ? 'Pendinginan selesai. Kerja bagus! Tahan tombol selesai untuk menyimpan.'
        : 'Cool down complete. Great work! Hold finish to save.';
    case WORKOUT_EVENTS.GUIDE_COMPLETE:
      return isId
        ? 'Semua ronde selesai. Kerja bagus! Tahan tombol selesai untuk menyimpan.'
        : 'All rounds complete. Great work! Hold finish to save.';
    case WORKOUT_EVENTS.BREATH_CHECK:
      return isId
        ? 'Cek napas. Masih bisa bicara santai? Pelankan bila terasa berat.'
        : 'Breath check. Can you talk easy? Slow down if it feels hard.';
    case WORKOUT_EVENTS.AUTO_PAUSED:
      return isId ? 'Jeda otomatis.' : 'Auto paused.';
    case WORKOUT_EVENTS.AUTO_RESUMED:
      return isId ? 'Dilanjutkan.' : 'Resumed.';
    case WORKOUT_EVENTS.PHASE_WARMUP:
      return isId
        ? `Pemanasan, ${dur(payload.durationSec || 180)}. Pace santai.`
        : `Warm up, ${dur(payload.durationSec || 180)}. Easy pace.`;
    case WORKOUT_EVENTS.PHASE_WORK: {
      if (payload.distanceTargetMeters && payload.distanceTargetMeters > 0) {
        const distStr =
          payload.distanceTargetMeters >= 1000 && payload.distanceTargetMeters % 1000 === 0
            ? `${payload.distanceTargetMeters / 1000} ${isId ? 'kilometer' : `kilometer${payload.distanceTargetMeters === 1000 ? '' : 's'}`}`
            : `${Math.round(payload.distanceTargetMeters)} ${isId ? 'meter' : 'meters'}`;
        return isId
          ? `Interval ${payload.round ?? 1}. Pace cepat terkontrol ${distStr}!`
          : `Interval ${payload.round ?? 1}. Controlled fast pace for ${distStr}!`;
      }
      return isId
        ? `Interval ${payload.round ?? 1}. Pace cepat terkontrol ${dur(payload.durationSec || 60)}!`
        : `Interval ${payload.round ?? 1}. Controlled fast pace for ${dur(payload.durationSec || 60)}!`;
    }
    case WORKOUT_EVENTS.PHASE_RECOVERY: {
      if (payload.distanceTargetMeters && payload.distanceTargetMeters > 0) {
        return isId
          ? `Pemulihan, ${Math.round(payload.distanceTargetMeters)} meter. Joging santai.`
          : `Recovery, ${Math.round(payload.distanceTargetMeters)} meters. Jog easy.`;
      }
      return isId
        ? `Pemulihan, ${dur(payload.durationSec || 60)}. Joging santai.`
        : `Recovery, ${dur(payload.durationSec || 60)}. Jog easy.`;
    }
    case WORKOUT_EVENTS.PHASE_TEMPO:
      return isId
        ? `Blok tempo, ${dur(payload.durationSec || 900)}. Jaga pace targetmu.`
        : `Tempo block, ${dur(payload.durationSec || 900)}. Hold your target pace.`;
    case WORKOUT_EVENTS.TEMPO_PACE_ON:
      return isId ? 'Pace tempo sudah pas. Pertahankan.' : 'On target tempo pace. Keep it steady.';
    case WORKOUT_EVENTS.TEMPO_PACE_FAST:
      return isId ? 'Sedikit terlalu cepat. Pelankan ke pace target.' : 'Slightly too fast. Ease back to target pace.';
    case WORKOUT_EVENTS.TEMPO_PACE_SLOW:
      return isId ? 'Sedikit di bawah pace target. Percepat perlahan.' : 'Slightly behind target pace. Pick it up gently.';
    case WORKOUT_EVENTS.MANUAL_LAP: {
      const lapNo = payload.lapNumber ?? 1;
      const durText = dur(payload.durationSec || 0);
      return durText
        ? `Lap ${lapNo}. ${durText}.`
        : isId
          ? `Lap ${lapNo} dicatat.`
          : `Lap ${lapNo} marked.`;
    }
    case WORKOUT_EVENTS.PACER_UPDATE: {
      const absM = Math.round(Math.abs(payload.pacerDeltaMeters || 0));
      if (payload.pacerStatus === 'ahead') {
        return isId
          ? `Info pacer. ${absM} meter di depan target.`
          : `Pacer update. ${absM} meters ahead of target.`;
      }
      if (payload.pacerStatus === 'behind') {
        return isId
          ? `Info pacer. ${absM} meter di belakang target.`
          : `Pacer update. ${absM} meters behind target.`;
      }
      return isId ? 'Info pacer. Tepat di pace target.' : 'Pacer update. Right on target pace.';
    }
    case WORKOUT_EVENTS.HYDRATION_REMINDER:
      return isId ? 'Pengingat minum. Minum sedikit air.' : 'Hydration reminder. Take a sip of water.';
    case WORKOUT_EVENTS.PACE_GUARDRAIL_ON:
      return isId ? 'Pace sudah pas di zona target. Pertahankan.' : 'Right on target pace. Keep it steady.';
    case WORKOUT_EVENTS.PACE_GUARDRAIL_FAST:
      return isId ? 'Terlalu cepat. Sedikit pelankan agar tetap di zonamu.' : 'Too fast. Ease back slightly to stay in your pace zone.';
    case WORKOUT_EVENTS.PACE_GUARDRAIL_SLOW:
      return isId ? 'Terlalu pelan. Sedikit percepat langkahmu.' : 'Too slow. Pick up your pace slightly.';
    case WORKOUT_EVENTS.HALFWAY_TURNAROUND:
      return isId
        ? 'Setengah perjalanan tercapai. Putar balik jika rute pulang-pergi.'
        : 'Halfway there. Turn around if on an out-and-back route.';
    case WORKOUT_EVENTS.FINAL_KICK:
      return isId
        ? 'Tersisa dua ratus meter. Tuntaskan dengan mulus!'
        : 'Two hundred meters left. Finish smoothly!';
    case WORKOUT_EVENTS.GOAL_COMPLETED:
      return payload.goalLabel
        ? isId
          ? `Target tercapai! ${payload.goalLabel} selesai. Kerja bagus!`
          : `Goal reached! ${payload.goalLabel} completed. Great work!`
        : isId
          ? 'Target tercapai! Kerja bagus!'
          : 'Goal reached! Great work!';
    case WORKOUT_EVENTS.KILOMETER_COMPLETED: {
      const km = payload.lapNumber ?? 1;
      const paceText = formatPaceSpeech(payload.splitPaceSecPerKm, lang);
      let base = paceText
        ? isId
          ? `Kilometer ${km} selesai. Pace, ${paceText}.`
          : `Kilometer ${km} completed. Pace, ${paceText}.`
        : isId
          ? `Kilometer ${km} selesai.`
          : `Kilometer ${km} completed.`;
      if (payload.raceStrategyCue === 'coach_start_easy') {
        base += isId
          ? ' Awal santai dulu, jangan terpancing ngebut.'
          : " Start easy, don't go out too fast.";
      } else if (payload.raceStrategyCue === 'coach_push_phase') {
        base += isId
          ? ' Waktunya naikkan pace secara bertahap.'
          : ' Time to gradually pick up the pace.';
      } else if (payload.raceStrategyCue === 'coach_strong_finish') {
        base += isId
          ? ' Sedikit lagi, tuntaskan dengan kuat.'
          : ' Almost there, finish strong.';
      } else if (payload.splitTrend === 'negative') {
        base += isId
          ? ' Lebih cepat dari kilometer sebelumnya, mantap.'
          : ' Negative split, nicely done.';
      } else if (payload.splitTrend === 'steady') {
        base += isId
          ? ' Pace sangat stabil, pertahankan.'
          : ' Very steady pace, hold it.';
      } else if (payload.splitTrend === 'drift') {
        base += isId
          ? ' Pace mulai melambat, fokus jaga irama.'
          : ' Pace is drifting, focus on your rhythm.';
      } else if (typeof payload.splitDeltaSec === 'number' && Number.isFinite(payload.splitDeltaSec)) {
        if (payload.splitDeltaSec <= -4) {
          base += isId
            ? ` ${Math.abs(Math.round(payload.splitDeltaSec))} detik lebih cepat dari kilometer sebelumnya.`
            : ` ${Math.abs(Math.round(payload.splitDeltaSec))} seconds faster than last kilometer.`;
        } else if (payload.splitDeltaSec >= 4) {
          base += isId
            ? ` ${Math.round(payload.splitDeltaSec)} detik lebih pelan dari kilometer sebelumnya.`
            : ` ${Math.round(payload.splitDeltaSec)} seconds slower than last kilometer.`;
        }
      }
      if (
        typeof payload.etaFinishSec === 'number' &&
        Number.isFinite(payload.etaFinishSec) &&
        payload.etaFinishSec >= 60
      ) {
        const etaMins = Math.floor(payload.etaFinishSec / 60);
        const etaSecs = Math.round(payload.etaFinishSec % 60);
        base += isId
          ? ` Perkiraan finis, ${dur(etaMins * 60 + etaSecs)}.`
          : ` Estimated finish, ${dur(etaMins * 60 + etaSecs)}.`;
      }
      return base;
    }
    case WORKOUT_EVENTS.WORKOUT_PAUSED:
      return isId ? 'Sesi dijeda.' : 'Workout paused.';
    case WORKOUT_EVENTS.WORKOUT_RESUMED:
      return isId ? 'Sesi dilanjutkan.' : 'Workout resumed.';
    case WORKOUT_EVENTS.WORKOUT_FINISHED: {
      const distKm = ((payload.distanceMeters || 0) / 1000).toFixed(2);
      const unit = isId ? 'kilometer' : distKm === '1.00' ? 'kilometer' : 'kilometers';
      const avgPaceText = formatPaceSpeech(payload.averagePaceSecPerKm, lang);
      return avgPaceText
        ? isId
          ? `Sesi selesai. Total jarak, ${distKm} ${unit}. Pace rata-rata, ${avgPaceText}.`
          : `Workout finished. Total distance, ${distKm} ${unit}. Average pace, ${avgPaceText}.`
        : isId
          ? `Sesi selesai. Total jarak, ${distKm} ${unit}.`
          : `Workout finished. Total distance, ${distKm} ${unit}.`;
    }
    case WORKOUT_EVENTS.TIME_CHECKIN: {
      const formMap: Record<string, [string, string]> = {
        coach_relax_shoulders: ['Relax your shoulders and hands.', 'Rilekskan bahu dan tanganmu.'],
        coach_cadence_light: ['Keep your steps light and quick.', 'Jaga langkah tetap ringan dan cepat.'],
        coach_posture_tall: ['Run tall, eyes forward.', 'Tegakkan badan, pandangan lurus ke depan.'],
        coach_talk_test: ['Check your breathing, keep it conversational.', 'Cek napasmu, pastikan masih bisa bicara santai.'],
        coach_steady_rhythm: ['Great rhythm, keep it steady.', 'Ritme bagus, jaga tetap konsisten.'],
      };
      const pair = formMap[payload.formCueId || 'coach_talk_test'] || formMap.coach_talk_test;
      const elapsedText = dur(payload.elapsedSec || 600);
      return isId ? `Waktu berjalan ${elapsedText}. ${pair[1]}` : `Time elapsed, ${elapsedText}. ${pair[0]}`;
    }
    case WORKOUT_EVENTS.COACH_FORM_CUE: {
      const formMap: Record<string, [string, string]> = {
        coach_relax_shoulders: ['Relax your shoulders and hands.', 'Rilekskan bahu dan tanganmu.'],
        coach_cadence_light: ['Keep your steps light and quick.', 'Jaga langkah tetap ringan dan cepat.'],
        coach_posture_tall: ['Run tall, eyes forward.', 'Tegakkan badan, pandangan lurus ke depan.'],
        coach_talk_test: ['Check your breathing, keep it conversational.', 'Cek napasmu, pastikan masih bisa bicara santai.'],
        coach_steady_rhythm: ['Great rhythm, keep it steady.', 'Ritme bagus, jaga tetap konsisten.'],
      };
      const pair = formMap[payload.formCueId || 'coach_relax_shoulders'] || formMap.coach_relax_shoulders;
      return isId ? pair[1] : pair[0];
    }
    case WORKOUT_EVENTS.PHASE_PRE_SWITCH:
      return isId ? 'Bersiap.' : 'Get ready.';
    case WORKOUT_EVENTS.HILL_EFFORT_CUE:
      return isId
        ? 'Tanjakan terdeteksi, fokus pada usaha bukan pace.'
        : 'Uphill detected, focus on effort not pace.';
    case WORKOUT_EVENTS.MILESTONE_75:
      return isId
        ? 'Tiga perempat selesai, jaga postur dan langkahmu.'
        : 'Three quarters done, hold your form and posture.';
    case WORKOUT_EVENTS.GPS_SIGNAL_LOST:
      return isId
        ? 'Sinyal GPS melemah. Mencari sinyal kembali.'
        : 'GPS signal weak. Reacquiring signal.';
    case WORKOUT_EVENTS.GPS_SIGNAL_RECOVERED:
      return isId
        ? 'Sinyal GPS tersambung kembali.'
        : 'GPS signal reconnected.';
    default:
      return '';
  }
}

export { buildVisualNotice } from './audio-visual-notices';

export function buildLiveStatusSpeech(
  input: LiveStatusInput = {},
  lang: 'id' | 'en' = 'en'
): { speech: string; detail: string } {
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
  const isId = lang === 'id';
  const distKm = (Math.max(0, distanceMeters) / 1000).toFixed(2);
  const unit = isId ? 'kilometer' : distKm === '1.00' ? 'kilometer' : 'kilometers';
  let speech = isId ? `Jarak, ${distKm} ${unit}.` : `Distance, ${distKm} ${unit}.`;
  if (isPaused) {
    speech = isId ? `Sesi dijeda. Jarak, ${distKm} ${unit}.` : `Workout paused. Distance, ${distKm} ${unit}.`;
  } else if (
    activityMode === ACTIVITY_MODES.RUN_WALK &&
    intervalPhase &&
    intervalPhase !== 'complete' &&
    typeof phaseRemainingSec === 'number' &&
    Number.isFinite(phaseRemainingSec)
  ) {
    const phaseWord = isId
      ? intervalPhase === 'cooldown'
        ? 'Pendinginan'
        : intervalPhase === 'walk'
          ? 'Jalan'
          : 'Lari'
      : intervalPhase === 'cooldown'
        ? 'Cooling down'
        : intervalPhase === 'walk'
          ? 'Walking'
          : 'Running';
    const remSpeech = formatDurationSpeechLocalized(phaseRemainingSec, lang);
    const currentText = formatPaceSpeech(currentPaceSecPerKm, lang);
    speech = currentText
      ? isId
        ? `${phaseWord}, tersisa ${remSpeech}. Jarak, ${distKm} ${unit}. Pace saat ini, ${currentText}.`
        : `${phaseWord}, ${remSpeech} left. Distance, ${distKm} ${unit}. Current pace, ${currentText}.`
      : isId
        ? `${phaseWord}, tersisa ${remSpeech}. Jarak, ${distKm} ${unit}.`
        : `${phaseWord}, ${remSpeech} left. Distance, ${distKm} ${unit}.`;
  } else {
    const currentText = formatPaceSpeech(currentPaceSecPerKm, lang);
    const avgText = formatPaceSpeech(averagePaceSecPerKm, lang);
    const stepsText =
      activityMode === ACTIVITY_MODES.WALK &&
      typeof steps === 'number' &&
      Number.isFinite(steps)
        ? isId
          ? ` ${steps} langkah.`
          : ` ${steps} steps.`
        : '';
    if (currentText) {
      speech = isId
        ? `Jarak, ${distKm} ${unit}. Pace saat ini, ${currentText}.${stepsText}`
        : `Distance, ${distKm} ${unit}. Current pace, ${currentText}.${stepsText}`;
    } else if (avgText) {
      speech = isId
        ? `Jarak, ${distKm} ${unit}. Pace rata-rata, ${avgText}.${stepsText}`
        : `Distance, ${distKm} ${unit}. Average pace, ${avgText}.${stepsText}`;
    } else if (stepsText) {
      speech = isId ? `Jarak, ${distKm} ${unit}.${stepsText}` : `Distance, ${distKm} ${unit}.${stepsText}`;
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

/**
 * Synthesizes a warm harmonic bell/marimba chime (fundamental sine + soft 2nd-harmonic
 * triangle overtone with faster natural decay) so cues feel crisp and premium on TWS earbuds.
 */
export function playOscillatorNotes(
  audioCtx: AudioContext,
  notes: readonly AudioNote[],
  gainMultiplier = 1
): void {
  const now = audioCtx.currentTime;
  const safeMult = Number.isFinite(gainMultiplier) && gainMultiplier > 0 ? gainMultiplier : 1;
  for (const note of notes) {
    const startAt = now + note.delaySec;
    const stopAt = startAt + note.durationSec;
    const targetGain = Math.max(0.001, Math.min(0.65, note.gain * safeMult));

    // Fundamental warm sine body
    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(note.freq, startAt);
    gainNode.gain.setValueAtTime(0.0001, startAt);
    gainNode.gain.exponentialRampToValueAtTime(targetGain, startAt + 0.012);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, stopAt + 0.03);
    osc.connect(gainNode);
    gainNode.connect(audioCtx.destination);
    osc.onended = () => {
      try {
        osc.disconnect();
        gainNode.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    };
    osc.start(startAt);
    osc.stop(stopAt + 0.04);

    // Subtle 2nd harmonic overtone (shimmering bell/marimba attack, decays faster)
    const harmonicFreq = note.freq * 2;
    if (harmonicFreq <= 4200) {
      const overtone = audioCtx.createOscillator();
      const overtoneGain = audioCtx.createGain();
      const overtoneStop = startAt + Math.max(0.035, note.durationSec * 0.58);
      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(harmonicFreq, startAt);
      overtoneGain.gain.setValueAtTime(0.0001, startAt);
      overtoneGain.gain.exponentialRampToValueAtTime(
        Math.max(0.0008, targetGain * 0.16),
        startAt + 0.008
      );
      overtoneGain.gain.exponentialRampToValueAtTime(0.0001, overtoneStop);
      overtone.connect(overtoneGain);
      overtoneGain.connect(audioCtx.destination);
      overtone.onended = () => {
        try {
          overtone.disconnect();
          overtoneGain.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      };
      overtone.start(startAt);
      overtone.stop(overtoneStop + 0.015);
    }
  }
}
