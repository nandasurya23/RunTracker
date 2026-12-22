import { ACTIVITY_MODES, formatDurationSpeech } from './interval-guide';
import {
  WORKOUT_EVENTS,
  type SpeechPayload,
  type VisualNotice,
  type WorkoutEvent,
} from './audio-patterns';

export function buildVisualNotice(
  eventType: WorkoutEvent | string,
  payload: SpeechPayload = {},
  lang: 'id' | 'en' = 'en'
): VisualNotice | null {
  const isId = lang === 'id';
  const t = (en: string, id: string) => (isId ? id : en);
  const fmtDur = (secRaw: number | null | undefined): string => {
    if (!isId) return formatDurationSpeech(secRaw || 0);
    const total = Math.max(0, Math.round(Number(secRaw) || 0));
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    if (mins > 0 && secs > 0) return `${mins} menit ${secs} detik`;
    if (mins > 0) return `${mins} menit`;
    return `${secs} detik`;
  };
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
                `Starting with ${payload.initialPhase.toUpperCase()} (${fmtDur(payload.durationSec || 60)}).`,
                `Mulai dengan ${payload.initialPhase === 'walk' ? 'JALAN' : 'LARI'} (${fmtDur(payload.durationSec || 60)}).`
              )
            : t('GPS recording is active.', 'Perekaman GPS aktif.'),
      };
    case WORKOUT_EVENTS.PHASE_RUN:
      return {
        eventType,
        tone: 'good',
        title: t(`Round ${payload.round ?? 1} — RUN`, `Ronde ${payload.round ?? 1} — LARI`),
        detail: t(
          `Time to run for ${fmtDur(payload.durationSec || 60)}.`,
          `Waktunya berlari ${fmtDur(payload.durationSec || 60)}.`
        ),
      };
    case WORKOUT_EVENTS.PHASE_WALK:
      return {
        eventType,
        tone: 'good',
        title: t(`Round ${payload.round ?? 1} — WALK`, `Ronde ${payload.round ?? 1} — JALAN`),
        detail: t(
          `Walk for ${fmtDur(payload.durationSec || 60)} and catch your breath.`,
          `Jalan santai ${fmtDur(payload.durationSec || 60)} dan atur napas.`
        ),
      };
    case WORKOUT_EVENTS.PHASE_COOLDOWN:
      return {
        eventType,
        tone: 'good',
        title: t('Cool Down Started', 'Pendinginan Dimulai'),
        detail: t(
          `Walk slowly for ${fmtDur(payload.durationSec || 120)} to relax.`,
          `Jalan pelan ${fmtDur(payload.durationSec || 120)} agar tubuh rileks.`
        ),
      };
    case WORKOUT_EVENTS.COOLDOWN_HALFWAY:
      return {
        eventType,
        tone: 'good',
        title: t('Cool Down Halfway', 'Setengah Pendinginan'),
        detail: t(
          `${fmtDur(payload.remainingSec || 60)} left. Keep walking easy.`,
          `Tersisa ${fmtDur(payload.remainingSec || 60)}. Tetap jalan santai.`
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
          `Easy pace for ${fmtDur(payload.durationSec || 180)}.`,
          `Pace santai selama ${fmtDur(payload.durationSec || 180)}.`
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
                `Push hard for ${fmtDur(payload.durationSec || 60)}.`,
                `Lari cepat selama ${fmtDur(payload.durationSec || 60)}.`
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
                `Easy jog for ${fmtDur(payload.durationSec || 60)}.`,
                `Joging santai selama ${fmtDur(payload.durationSec || 60)}.`
              ),
      };
    case WORKOUT_EVENTS.PHASE_TEMPO:
      return {
        eventType,
        tone: 'good',
        title: t('Tempo Block Started', 'Blok Tempo Dimulai'),
        detail: t(
          `Hold steady target pace for ${fmtDur(payload.durationSec || 900)}.`,
          `Jaga pace target stabil selama ${fmtDur(payload.durationSec || 900)}.`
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
        detail: payload.splitPaceLabel
          ? `${((payload.distanceMeters || 0) / 1000).toFixed(2)} km • ${payload.splitPaceLabel} /km`
          : `${((payload.distanceMeters || 0) / 1000).toFixed(2)} km`,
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
      const paceLabel = payload.splitPaceLabel;
      return {
        eventType,
        tone: 'good',
        title: t(`KM ${km} Completed`, `KM ${km} Selesai`),
        detail: paceLabel
          ? t(`Split pace ${paceLabel} /km`, `Pace split ${paceLabel} /km`)
          : t('Keep your breathing steady.', 'Jaga napas tetap santai.'),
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
    case WORKOUT_EVENTS.TIME_CHECKIN: {
      const mins = Math.max(1, Math.round((payload.elapsedSec || 600) / 60));
      return {
        eventType,
        tone: 'good',
        title: t(`${mins} Min Check-In`, `Check-In ${mins} Menit`),
        detail: t(
          'Stay relaxed and check your breathing.',
          'Tetap rileks dan cek napasmu.'
        ),
      };
    }
    case WORKOUT_EVENTS.COACH_FORM_CUE:
      return {
        eventType,
        tone: 'good',
        title: t('Form Check', 'Cek Postur'),
        detail: t(
          'Relax shoulders, light quick steps, steady rhythm.',
          'Bahu rileks, langkah ringan, jaga ritme.'
        ),
      };
    case WORKOUT_EVENTS.PHASE_PRE_SWITCH:
      return {
        eventType,
        tone: 'warning',
        title: t('Get Ready', 'Bersiap'),
        detail: t('Phase change in 5 seconds.', 'Pergantian fase dalam 5 detik.'),
      };
    case WORKOUT_EVENTS.HILL_EFFORT_CUE:
      return {
        eventType,
        tone: 'good',
        title: t('Uphill Effort', 'Fokus Usaha Tanjakan'),
        detail: t(
          'Uphill detected — pace guardrail relaxed so you can focus on effort.',
          'Tanjakan terdeteksi — batas pace dilonggarkan agar fokus pada usaha.'
        ),
      };
    case WORKOUT_EVENTS.MILESTONE_75:
      return {
        eventType,
        tone: 'good',
        title: t('75% Complete', '75% Tercapai'),
        detail: t(
          'Three quarters done — hold your form and posture.',
          'Tiga perempat selesai — jaga postur dan langkahmu.'
        ),
      };
    case WORKOUT_EVENTS.GPS_SIGNAL_LOST:
      return {
        eventType,
        tone: 'warning',
        title: t('GPS Signal Weak', 'Sinyal GPS Lemah'),
        detail: t(
          'Reacquiring GPS signal. Pace alerts paused until signal stabilizes.',
          'Mencari sinyal GPS kembali. Peringatan pace ditahan hingga sinyal stabil.'
        ),
      };
    case WORKOUT_EVENTS.GPS_SIGNAL_RECOVERED:
      return {
        eventType,
        tone: 'good',
        title: t('GPS Reconnected', 'GPS Tersambung Kembali'),
        detail: t(
          'New route segment started cleanly without gap distance.',
          'Segmen rute baru dimulai tanpa jarak lompatan.'
        ),
      };
    default:
      return null;
  }
}


