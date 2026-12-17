import {
  ACTIVITY_MODES,
  computeRunWalkProgression,
  type ActivityMode,
  type RunWalkConfig,
} from '@/engines/interval-presets';
import type { ExperienceLevel, SavedActivityRecord } from '@/engines/workout-types';
import { computeRecoveryInsight } from './activity-analytics';

export type TrainingPlanId = 'none' | 'beginner_5k' | 'build_5k' | 'build_10k' | 'build_21k';

export interface UserTrainingPlanConfig {
  planId: TrainingPlanId;
  daysPerWeek: 3 | 4;
  startedAtMs: number;
}

export interface TrainingPlanTemplate {
  id: Exclude<TrainingPlanId, 'none'>;
  nameEn: string;
  nameId: string;
  descEn: string;
  descId: string;
  levelHintEn: string;
  levelHintId: string;
  defaultDays: 3 | 4;
}

export interface NextRunApplyAction {
  activityMode: ActivityMode;
  runWalkConfig?: Partial<RunWalkConfig>;
  intervalPresetId?: string;
  goalConfig?: {
    type: 'none' | 'distance' | 'time';
    targetDistanceMeters?: number;
    targetDurationSec?: number;
  };
}

export interface NextRunRecommendation {
  tone: 'ready' | 'caution' | 'rest';
  badgeEn: string;
  badgeId: string;
  titleEn: string;
  titleId: string;
  detailEn: string;
  detailId: string;
  weekProgressEn?: string;
  weekProgressId?: string;
  applyAction: NextRunApplyAction | null;
  applyLabelEn?: string;
  applyLabelId?: string;
}

const PLAN_STORAGE_KEY = 'paceline_training_plan_v1';
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

export const TRAINING_PLAN_TEMPLATES: ReadonlyArray<TrainingPlanTemplate> = [
  {
    id: 'beginner_5k',
    nameEn: 'Beginner 0 → 5K',
    nameId: 'Pemula 0 → 5K',
    descEn: 'Gradual Run-Walk ladder (3x/week) with automatic safety hold if sore or after breaks.',
    descId: 'Tahapan Run-Walk bertahap (3x/minggu) dengan rem pengaman otomatis bila pegal/jeda.',
    levelHintEn: 'Beginner',
    levelHintId: 'Pemula',
    defaultDays: 3,
  },
  {
    id: 'build_5k',
    nameEn: 'Steady 5K Builder',
    nameId: 'Bangun 5K Stabil',
    descEn: 'Balanced weekly mix: Easy Run, light Intervals/Tempo, and a comfortable Long Easy run.',
    descId: 'Kombinasi seimbang: Easy Run, Interval/Tempo ringan, dan Long Run santai.',
    levelHintEn: 'Intermediate',
    levelHintId: 'Menengah',
    defaultDays: 3,
  },
  {
    id: 'build_10k',
    nameEn: '10K Endurance Plan',
    nameId: 'Target 10K Bertahap',
    descEn: '3–4 runs/week building endurance safely with Easy runs, structured work, and progressive Long Run.',
    descId: '3–4 sesi/minggu membangun daya tahan aman dengan Easy Run, sesi terstruktur, & Long Run.',
    levelHintEn: 'Intermediate · Pro',
    levelHintId: 'Menengah · Mahir',
    defaultDays: 4,
  },
  {
    id: 'build_21k',
    nameEn: 'Half Marathon 21K (12-Week)',
    nameId: 'Half Marathon 21K (12 Minggu)',
    descEn: '3–4 runs/week with progressive Long Runs (10→18 km), every-4th-week Deload, and 2-week Taper.',
    descId: '3–4 sesi/minggu dengan Long Run bertahap (10→18 km), Deload tiap minggu ke-4, & Taper 2 minggu.',
    levelHintEn: 'Pro · Race Prep',
    levelHintId: 'Mahir · Persiapan Lomba',
    defaultDays: 4,
  },
];

export function loadTrainingPlan(): UserTrainingPlanConfig {
  if (typeof window === 'undefined') {
    return { planId: 'none', daysPerWeek: 3, startedAtMs: Date.now() };
  }
  try {
    const raw = window.localStorage.getItem(PLAN_STORAGE_KEY);
    if (!raw) return { planId: 'none', daysPerWeek: 3, startedAtMs: Date.now() };
    const parsed = JSON.parse(raw) as Partial<UserTrainingPlanConfig>;
    const planId: TrainingPlanId =
      parsed.planId === 'beginner_5k' ||
      parsed.planId === 'build_5k' ||
      parsed.planId === 'build_10k' ||
      parsed.planId === 'build_21k'
        ? parsed.planId
        : 'none';
    const daysPerWeek: 3 | 4 = parsed.daysPerWeek === 4 ? 4 : 3;
    const startedAtMs =
      typeof parsed.startedAtMs === 'number' && Number.isFinite(parsed.startedAtMs)
        ? parsed.startedAtMs
        : Date.now();
    return { planId, daysPerWeek, startedAtMs };
  } catch {
    return { planId: 'none', daysPerWeek: 3, startedAtMs: Date.now() };
  }
}

export function saveTrainingPlan(config: UserTrainingPlanConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore restricted storage errors
  }
}

function getMondayStartMs(tsMs: number): number {
  const d = new Date(tsMs);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + diff);
  return d.getTime();
}

/**
 * Computes an honest, safety-first next workout recommendation strictly from local
 * IndexedDB activity history + optional local weekly plan.
 */
export function computeNextRunRecommendation(
  activities: ReadonlyArray<SavedActivityRecord>,
  plan: UserTrainingPlanConfig,
  experienceLevel: ExperienceLevel = 'standard',
  nowMs = Date.now()
): NextRunRecommendation {
  const recovery = computeRecoveryInsight(activities, nowMs);
  const weekStartMs = getMondayStartMs(nowMs);
  const thisWeekRuns = activities.filter((a) => {
    if (a.activityMode === ACTIVITY_MODES.WALK) return false;
    const ts = a.startedAtMs || a.finishedAtMs || a.savedAtMs || 0;
    return ts >= weekStartMs && (a.movingTimeMs || 0) >= 60_000;
  });
  const thisWeekCount = thisWeekRuns.length;

  const sorted = [...activities].sort(
    (a, b) =>
      (b.startedAtMs || b.finishedAtMs || b.savedAtMs || 0) -
      (a.startedAtMs || a.finishedAtMs || a.savedAtMs || 0)
  );
  const hardCutoffMs = nowMs - 36 * 60 * 60 * 1000;
  const recentHardRun = sorted.find((a) => {
    const ts = a.startedAtMs || a.finishedAtMs || a.savedAtMs || 0;
    if (ts <= 0 || ts < hardCutoffMs) return false;
    return (
      a.effortRating === 'hard' ||
      a.activityMode === ACTIVITY_MODES.INTERVAL ||
      a.activityMode === ACTIVITY_MODES.TEMPO
    );
  });

  const weekNum =
    plan.planId !== 'none'
      ? Math.max(1, Math.floor(Math.max(0, nowMs - plan.startedAtMs) / WEEK_MS) + 1)
      : 1;
  const weekProgressEn =
    plan.planId !== 'none'
      ? `Week ${weekNum} · ${Math.min(thisWeekCount, plan.daysPerWeek)}/${plan.daysPerWeek} done`
      : undefined;
  const weekProgressId =
    plan.planId !== 'none'
      ? `Minggu ${weekNum} · ${Math.min(thisWeekCount, plan.daysPerWeek)}/${plan.daysPerWeek} selesai`
      : undefined;

  // 1. Highest priority: Safety & pain / rest-day guardrails
  if (recovery?.tone === 'rest') {
    return {
      tone: 'rest',
      badgeEn: 'Recovery First',
      badgeId: 'Prioritas Pemulihan',
      titleEn: recovery.titleEn,
      titleId: recovery.titleId,
      detailEn: recovery.detailEn,
      detailId: recovery.detailId,
      weekProgressEn,
      weekProgressId,
      applyAction: {
        activityMode: ACTIVITY_MODES.WALK,
        goalConfig: { type: 'time', targetDurationSec: 20 * 60 },
      },
      applyLabelEn: 'Gentle 20m Walk',
      applyLabelId: 'Jalan Santai 20m',
    };
  }

  // 2. Hard / Interval / Tempo within last 36 hours -> Easy recovery run
  const latestWasHard = Boolean(recentHardRun);
  if (latestWasHard || recovery?.tone === 'caution') {
    const isBeginner = experienceLevel === 'beginner' || plan.planId === 'beginner_5k';
    return {
      tone: 'caution',
      badgeEn: 'Easy Day',
      badgeId: 'Hari Santai',
      titleEn: isBeginner ? 'Easy 20m Walk or Light Run-Walk' : 'Easy Recovery Run (25 min)',
      titleId: isBeginner ? 'Jalan Santai 20m atau Run-Walk Ringan' : 'Easy Run Pemulihan (25 mnt)',
      detailEn:
        recovery?.tone === 'caution'
          ? recovery.detailEn
          : 'Your last session was demanding — keep today conversational (Talk Test) to absorb the training.',
      detailId:
        recovery?.tone === 'caution'
          ? recovery.detailId
          : 'Sesi terakhirmu cukup berat — jaga napas santai (Talk Test) hari ini agar tubuh beradaptasi.',
      weekProgressEn,
      weekProgressId,
      applyAction: isBeginner
        ? {
            activityMode: ACTIVITY_MODES.WALK,
            goalConfig: { type: 'time', targetDurationSec: 20 * 60 },
          }
        : {
            activityMode: ACTIVITY_MODES.RUN,
            goalConfig: { type: 'time', targetDurationSec: 25 * 60 },
          },
      applyLabelEn: 'Apply Easy Session',
      applyLabelId: 'Terapkan Sesi Santai',
    };
  }

  // 3. Weekly plan completed for this week -> Optional bonus or Rest
  if (plan.planId !== 'none' && thisWeekCount >= plan.daysPerWeek) {
    return {
      tone: 'ready',
      badgeEn: 'Weekly Goal Done',
      badgeId: 'Target Minggu Tercapai',
      titleEn: 'Rest Day or Optional Easy Shakeout',
      titleId: 'Istirahat atau Easy Run Ringan Opsional',
      detailEn: `You completed ${thisWeekCount}/${plan.daysPerWeek} planned sessions this week. Rest is where fitness grows.`,
      detailId: `Kamu sudah menyelesaikan ${thisWeekCount}/${plan.daysPerWeek} sesi minggu ini. Istirahat adalah bagian dari latihan.`,
      weekProgressEn,
      weekProgressId,
      applyAction: {
        activityMode: ACTIVITY_MODES.RUN,
        goalConfig: { type: 'time', targetDurationSec: 20 * 60 },
      },
      applyLabelEn: 'Optional 20m Easy',
      applyLabelId: 'Opsional Easy 20m',
    };
  }

  // 4. Plan-specific next session
  if (plan.planId === 'beginner_5k' || (plan.planId === 'none' && experienceLevel === 'beginner')) {
    const prog = computeRunWalkProgression(activities, nowMs);
    const st = prog.recommendedStage;
    const isGraduation = st.stage === 8;
    return {
      tone: 'ready',
      badgeEn: `Stage ${st.stage} of 8`,
      badgeId: `Tahap ${st.stage} dari 8`,
      titleEn: isGraduation
        ? `Graduation: ${st.label}`
        : `Run-Walk: ${st.label} (${st.targetRounds} rounds)`,
      titleId: isGraduation
        ? `Tahap Lulus: ${st.label}`
        : `Run-Walk: ${st.label} (${st.targetRounds} ronde)`,
      detailEn: isGraduation
        ? 'Final bridge to 5K! 3-min walk warm-up into 25 min continuous easy running.'
        : prog.completedSessions === 0
          ? 'Starts with a walk warm-up. Keep effort conversational — consistency beats speed.'
          : `${prog.sessionsInCurrentStage}/3 comfortable runs at this stage. Starts with a walk warm-up.`,
      detailId: isGraduation
        ? 'Jembatan akhir menuju 5K! Jalan pemanasan 3 mnt lalu lari santai 25 mnt nonstop.'
        : prog.completedSessions === 0
          ? 'Diawali jalan pemanasan. Jaga napas santai — konsistensi jauh lebih penting dari kecepatan.'
          : `${prog.sessionsInCurrentStage}/3 sesi nyaman di tahap ini. Diawali jalan pemanasan.`,
      weekProgressEn,
      weekProgressId,
      applyAction: {
        activityMode: ACTIVITY_MODES.RUN_WALK,
        runWalkConfig: {
          presetId: st.stage === 1 ? '1_1' : st.stage === 2 ? '2_1' : st.stage === 3 ? '3_1' : st.stage === 4 ? '5_1' : 'custom',
          runDurationSec: st.runDurationSec,
          walkDurationSec: st.walkDurationSec,
          cooldownDurationSec: st.cooldownDurationSec,
          targetRounds: st.targetRounds,
          startWith: 'walk',
        },
        goalConfig: { type: 'none' },
      },
      applyLabelEn: 'Load Stage',
      applyLabelId: 'Terapkan Tahap Ini',
    };
  }

  const isDeloadWeek = weekNum >= 4 && weekNum % 4 === 0;

  if (plan.planId === 'build_5k') {
    const slot = thisWeekCount % 3;
    if (slot === 0) {
      return {
        tone: 'ready',
        badgeEn: isDeloadWeek ? 'Deload Week · Easy' : 'Session 1 · Easy',
        badgeId: isDeloadWeek ? 'Minggu Pemulihan · Santai' : 'Sesi 1 · Easy',
        titleEn: isDeloadWeek ? 'Easy Cutback Run (25 min)' : 'Easy Aerobic Run (30 min)',
        titleId: isDeloadWeek ? 'Lari Santai Pemulihan (25 menit)' : 'Easy Run Santai (30 menit)',
        detailEn: isDeloadWeek
          ? 'Every 4th week reduces volume ~25% so your body absorbs the last 3 weeks of training.'
          : 'Relaxed conversational pace to build your aerobic base.',
        detailId: isDeloadWeek
          ? 'Setiap minggu ke-4 volume diturunkan ~25% agar tubuh menyerap latihan 3 minggu sebelumnya.'
          : 'Pace santai (bisa sambil mengobrol) untuk membangun fondasi daya tahan.',
        weekProgressEn,
        weekProgressId,
        applyAction: {
          activityMode: ACTIVITY_MODES.RUN,
          goalConfig: { type: 'time', targetDurationSec: (isDeloadWeek ? 25 : 30) * 60 },
        },
        applyLabelEn: isDeloadWeek ? 'Apply Easy 25min' : 'Apply Easy 30min',
        applyLabelId: isDeloadWeek ? 'Terapkan Easy 25mnt' : 'Terapkan Easy 30mnt',
      };
    }
    if (slot === 1) {
      if (isDeloadWeek) {
        return {
          tone: 'ready',
          badgeEn: 'Deload Week · Easy',
          badgeId: 'Minggu Pemulihan · Santai',
          titleEn: 'Relaxed Easy Run (25 min)',
          titleId: 'Lari Santai Ringan (25 menit)',
          detailEn: 'Recovery week: swap hard intervals for an easy jog to come back fresher next week.',
          detailId: 'Minggu pemulihan: ganti interval berat dengan lari santai agar lebih segar minggu depan.',
          weekProgressEn,
          weekProgressId,
          applyAction: {
            activityMode: ACTIVITY_MODES.RUN,
            goalConfig: { type: 'time', targetDurationSec: 25 * 60 },
          },
          applyLabelEn: 'Apply Easy 25min',
          applyLabelId: 'Terapkan Easy 25mnt',
        };
      }
      return {
        tone: 'ready',
        badgeEn: 'Session 2 · Quality',
        badgeId: 'Sesi 2 · Kualitas',
        titleEn: 'Light Intervals (2min Work / 1min Recovery)',
        titleId: 'Interval Ringan (2mnt Cepat / 1mnt Santai)',
        detailEn: 'Controlled faster repeats with full walk/jog recovery between rounds.',
        detailId: 'Repetisi lebih cepat yang terkontrol dengan pemulihan santai antar ronde.',
        weekProgressEn,
        weekProgressId,
        applyAction: {
          activityMode: ACTIVITY_MODES.INTERVAL,
          intervalPresetId: '2m_1m_6',
          goalConfig: { type: 'none' },
        },
        applyLabelEn: 'Apply Interval',
        applyLabelId: 'Terapkan Interval',
      };
    }
    const rawLongKm = Math.min(7, 4 + Math.floor((weekNum - 1) / 2));
    const longKm = isDeloadWeek ? Math.max(3, Math.round(rawLongKm * 0.75)) : rawLongKm;
    return {
      tone: 'ready',
      badgeEn: isDeloadWeek ? 'Deload · Long Easy' : 'Session 3 · Long Easy',
      badgeId: isDeloadWeek ? 'Pemulihan · Long Easy' : 'Sesi 3 · Long Easy',
      titleEn: `Long Easy Run (${longKm} km)`,
      titleId: `Long Run Santai (${longKm} km)`,
      detailEn: isDeloadWeek
        ? 'Cutback long run (~25% shorter) to keep legs fresh and prevent overuse.'
        : 'Steady, unhurried effort from start to finish.',
      detailId: isDeloadWeek
        ? 'Long run lebih ringan (~25% lebih pendek) agar kaki segar dan terhindar dari cedera.'
        : 'Usaha stabil dan tidak terburu-buru dari awal sampai akhir.',
      weekProgressEn,
      weekProgressId,
      applyAction: {
        activityMode: ACTIVITY_MODES.RUN,
        goalConfig: { type: 'distance', targetDistanceMeters: longKm * 1000 },
      },
      applyLabelEn: `Apply ${longKm}K Easy`,
      applyLabelId: `Terapkan Easy ${longKm}K`,
    };
  }

  if (plan.planId === 'build_10k') {
    const slot = thisWeekCount % plan.daysPerWeek;
    if (slot === 0) {
      return {
        tone: 'ready',
        badgeEn: isDeloadWeek ? 'Deload Week · Easy' : 'Session 1 · Easy',
        badgeId: isDeloadWeek ? 'Minggu Pemulihan · Santai' : 'Sesi 1 · Easy',
        titleEn: isDeloadWeek ? 'Easy Cutback Run (4 km)' : 'Easy Base Run (5 km)',
        titleId: isDeloadWeek ? 'Lari Santai Pemulihan (4 km)' : 'Easy Run Dasar (5 km)',
        detailEn: 'Keep effort light and cadence smooth.',
        detailId: 'Jaga usaha tetap ringan dan irama langkah halus.',
        weekProgressEn,
        weekProgressId,
        applyAction: {
          activityMode: ACTIVITY_MODES.RUN,
          goalConfig: { type: 'distance', targetDistanceMeters: (isDeloadWeek ? 4 : 5) * 1000 },
        },
        applyLabelEn: isDeloadWeek ? 'Apply 4K Easy' : 'Apply 5K Easy',
        applyLabelId: isDeloadWeek ? 'Terapkan Easy 4K' : 'Terapkan Easy 5K',
      };
    }
    if (slot === 1) {
      if (isDeloadWeek) {
        return {
          tone: 'ready',
          badgeEn: 'Deload Week · Easy',
          badgeId: 'Minggu Pemulihan · Santai',
          titleEn: 'Easy Aerobic Run (30 min)',
          titleId: 'Lari Santai Pemulihan (30 menit)',
          detailEn: 'Recovery week: skipping Tempo this week so your legs recharge for the next build block.',
          detailId: 'Minggu pemulihan: lewati Tempo minggu ini agar kaki pulih untuk blok latihan berikutnya.',
          weekProgressEn,
          weekProgressId,
          applyAction: {
            activityMode: ACTIVITY_MODES.RUN,
            goalConfig: { type: 'time', targetDurationSec: 30 * 60 },
          },
          applyLabelEn: 'Apply Easy 30min',
          applyLabelId: 'Terapkan Easy 30mnt',
        };
      }
      return {
        tone: 'ready',
        badgeEn: 'Session 2 · Tempo',
        badgeId: 'Sesi 2 · Tempo',
        titleEn: 'Steady Tempo Session',
        titleId: 'Sesi Tempo Stabil',
        detailEn: 'Comfortably hard steady rhythm — adjust target pace in Tempo setup if needed.',
        detailId: 'Irama stabil cukup menantang — sesuaikan target pace di pengaturan Tempo jika perlu.',
        weekProgressEn,
        weekProgressId,
        applyAction: {
          activityMode: ACTIVITY_MODES.TEMPO,
          goalConfig: { type: 'none' },
        },
        applyLabelEn: 'Apply Tempo',
        applyLabelId: 'Terapkan Tempo',
      };
    }
    if (plan.daysPerWeek === 4 && slot === 2) {
      return {
        tone: 'ready',
        badgeEn: 'Session 3 · Easy',
        badgeId: 'Sesi 3 · Easy',
        titleEn: 'Mid-Week Easy Run (35 min)',
        titleId: 'Easy Run Tengah Minggu (35 menit)',
        detailEn: 'Relaxed aerobic miles before your weekend long run.',
        detailId: 'Lari santai untuk menjaga ritme sebelum Long Run akhir pekan.',
        weekProgressEn,
        weekProgressId,
        applyAction: {
          activityMode: ACTIVITY_MODES.RUN,
          goalConfig: { type: 'time', targetDurationSec: 35 * 60 },
        },
        applyLabelEn: 'Apply 35min Easy',
        applyLabelId: 'Terapkan Easy 35mnt',
      };
    }
    const rawLongKm = Math.min(12, 7 + Math.floor((weekNum - 1) / 2));
    const longKm = isDeloadWeek ? Math.max(5, Math.round(rawLongKm * 0.75)) : rawLongKm;
    return {
      tone: 'ready',
      badgeEn: isDeloadWeek ? 'Deload · Long Run' : 'Long Run',
      badgeId: isDeloadWeek ? 'Pemulihan · Long Run' : 'Long Run',
      titleEn: `Progressive Long Run (${longKm} km)`,
      titleId: `Long Run Bertahap (${longKm} km)`,
      detailEn: isDeloadWeek
        ? 'Cutback long run (~25% shorter) to recover and consolidate endurance.'
        : 'Start easy and stay patient; hydrate every 15–20 minutes.',
      detailId: isDeloadWeek
        ? 'Long run pemulihan (~25% lebih pendek) untuk menyegarkan kaki dan menguatkan daya tahan.'
        : 'Mulai santai dan sabar; ingat minum tiap 15–20 menit.',
      weekProgressEn,
      weekProgressId,
      applyAction: {
        activityMode: ACTIVITY_MODES.RUN,
        goalConfig: { type: 'distance', targetDistanceMeters: longKm * 1000 },
      },
      applyLabelEn: `Apply ${longKm}K Long`,
      applyLabelId: `Terapkan Long ${longKm}K`,
    };
  }

  // 4c. Half Marathon 21K (12-Week Periodized Plan: Build -> Deload W4/W8 -> Taper W11-W12)
  if (plan.planId === 'build_21k') {
    const slot = thisWeekCount;
    const isTaperWeek = weekNum >= 11;
    const isRaceWeek = weekNum >= 12;
    const hmWeekEn = isRaceWeek
      ? `Week ${weekNum} (Race Week) · ${thisWeekCount}/${plan.daysPerWeek} runs`
      : isTaperWeek
        ? `Week ${weekNum} (Taper) · ${thisWeekCount}/${plan.daysPerWeek} runs`
        : weekProgressEn;
    const hmWeekId = isRaceWeek
      ? `Minggu ${weekNum} (Minggu Lomba) · ${thisWeekCount}/${plan.daysPerWeek} sesi`
      : isTaperWeek
        ? `Minggu ${weekNum} (Taper) · ${thisWeekCount}/${plan.daysPerWeek} sesi`
        : weekProgressId;

    if (slot === 0) {
      const easyMin = isRaceWeek ? 25 : isTaperWeek || isDeloadWeek ? 30 : 40;
      return {
        tone: 'ready',
        badgeEn: isTaperWeek ? 'Taper · Easy' : isDeloadWeek ? 'Deload · Easy' : 'Session 1 · Easy Base',
        badgeId: isTaperWeek ? 'Taper · Santai' : isDeloadWeek ? 'Pemulihan · Santai' : 'Sesi 1 · Easy Base',
        titleEn: `Aerobic Easy Run (${easyMin} min)`,
        titleId: `Easy Run Aerobik (${easyMin} menit)`,
        detailEn: isTaperWeek
          ? 'Keep legs loose and fresh — save your energy for Half Marathon race day.'
          : 'Conversational Talk Test pace to build durable aerobic endurance.',
        detailId: isTaperWeek
          ? 'Jaga kaki tetap ringan dan segar — simpan energi untuk hari lomba 21K.'
          : 'Lari dengan napas santai (Talk Test) untuk membangun daya tahan aerobik.',
        weekProgressEn: hmWeekEn,
        weekProgressId: hmWeekId,
        applyAction: {
          activityMode: ACTIVITY_MODES.RUN,
          goalConfig: { type: 'time', targetDurationSec: easyMin * 60 },
        },
        applyLabelEn: `Apply Easy ${easyMin}m`,
        applyLabelId: `Terapkan Easy ${easyMin}m`,
      };
    }

    if (slot === 1) {
      if (isDeloadWeek || isTaperWeek) {
        const min = isRaceWeek ? 20 : 30;
        return {
          tone: 'ready',
          badgeEn: isTaperWeek ? 'Taper · Shakeout' : 'Deload · Easy',
          badgeId: isTaperWeek ? 'Taper · Shakeout' : 'Pemulihan · Santai',
          titleEn: isRaceWeek ? 'Pre-Race Shakeout (20 min)' : `Relaxed Mid-Week Run (${min} min)`,
          titleId: isRaceWeek ? 'Shakeout Pra-Lomba (20 mnt)' : `Lari Santai Tengah Minggu (${min} mnt)`,
          detailEn: 'Short, relaxed effort to keep rhythm sharp without adding fatigue.',
          detailId: 'Sesi singkat dan santai untuk menjaga ritme tanpa menambah kelelahan.',
          weekProgressEn: hmWeekEn,
          weekProgressId: hmWeekId,
          applyAction: {
            activityMode: ACTIVITY_MODES.RUN,
            goalConfig: { type: 'time', targetDurationSec: min * 60 },
          },
          applyLabelEn: `Apply ${min}m Easy`,
          applyLabelId: `Terapkan Easy ${min}m`,
        };
      }
      return {
        tone: 'ready',
        badgeEn: 'Session 2 · HM Tempo',
        badgeId: 'Sesi 2 · Tempo 21K',
        titleEn: 'Half Marathon Tempo Session',
        titleId: 'Sesi Tempo Half Marathon',
        detailEn: 'Practice sustained race-effort rhythm; keep breathing controlled.',
        detailId: 'Latih irama konsisten mendekati usaha lomba; jaga napas tetap terkontrol.',
        weekProgressEn: hmWeekEn,
        weekProgressId: hmWeekId,
        applyAction: {
          activityMode: ACTIVITY_MODES.TEMPO,
          goalConfig: { type: 'none' },
        },
        applyLabelEn: 'Apply Tempo',
        applyLabelId: 'Terapkan Tempo',
      };
    }

    if (plan.daysPerWeek === 4 && slot === 2) {
      const midMin = isRaceWeek ? 20 : isTaperWeek || isDeloadWeek ? 30 : 40;
      return {
        tone: 'ready',
        badgeEn: 'Session 3 · Easy',
        badgeId: 'Sesi 3 · Easy',
        titleEn: `Mid-Week Easy Run (${midMin} min)`,
        titleId: `Easy Run Tengah Minggu (${midMin} menit)`,
        detailEn: 'Easy aerobic miles to bridge cleanly into your weekend Long Run.',
        detailId: 'Lari santai untuk menjaga konsistensi sebelum Long Run akhir pekan.',
        weekProgressEn: hmWeekEn,
        weekProgressId: hmWeekId,
        applyAction: {
          activityMode: ACTIVITY_MODES.RUN,
          goalConfig: { type: 'time', targetDurationSec: midMin * 60 },
        },
        applyLabelEn: `Apply ${midMin}m Easy`,
        applyLabelId: `Terapkan Easy ${midMin}m`,
      };
    }

    // Final weekly slot: Progressive Long Run (W1: 10K -> W10: 18K, Deload -25%, W11 Taper 12K, W12 Race 21.1K)
    if (isRaceWeek) {
      return {
        tone: 'ready',
        badgeEn: 'Race Day · 21.1K',
        badgeId: 'Hari Lomba · 21.1K',
        titleEn: 'Half Marathon Race Day (21.1 km)',
        titleId: 'Hari Lomba Half Marathon (21.1 km)',
        detailEn: 'Start patiently in the first 5 km, hydrate early, and enjoy your finish!',
        detailId: 'Mulai sabar di 5 km pertama, minum rutin sejak awal, dan nikmati finisnya!',
        weekProgressEn: hmWeekEn,
        weekProgressId: hmWeekId,
        applyAction: {
          activityMode: ACTIVITY_MODES.RUN,
          goalConfig: { type: 'distance', targetDistanceMeters: 21_100 },
        },
        applyLabelEn: 'Apply 21.1K Race',
        applyLabelId: 'Terapkan Lomba 21.1K',
      };
    }

    const hmLongSchedule = [10, 11, 13, 10, 14, 15, 16, 12, 17, 18, 12];
    const longKm = hmLongSchedule[Math.min(hmLongSchedule.length - 1, Math.max(0, weekNum - 1))];
    return {
      tone: 'ready',
      badgeEn: isTaperWeek ? 'Taper · Long Run' : isDeloadWeek ? 'Deload · Long Run' : 'HM Long Run',
      badgeId: isTaperWeek ? 'Taper · Long Run' : isDeloadWeek ? 'Pemulihan · Long Run' : 'Long Run 21K',
      titleEn: `Half Marathon Long Run (${longKm} km)`,
      titleId: `Long Run 21K (${longKm} km)`,
      detailEn: isTaperWeek
        ? 'Reduced taper long run to sharpen legs before race week.'
        : isDeloadWeek
          ? 'Cutback long run to absorb training load and prevent fatigue.'
          : 'Practice hydration every 15–20 min and keep early kilometers comfortable.',
      detailId: isTaperWeek
        ? 'Long run taper lebih pendek untuk menyegarkan kaki menjelang minggu lomba.'
        : isDeloadWeek
          ? 'Long run pemulihan untuk menyerap beban latihan dan mencegah kelelahan.'
          : 'Latih strategi minum tiap 15–20 menit dan jaga kilometer awal tetap santai.',
      weekProgressEn: hmWeekEn,
      weekProgressId: hmWeekId,
      applyAction: {
        activityMode: ACTIVITY_MODES.RUN,
        goalConfig: { type: 'distance', targetDistanceMeters: longKm * 1000 },
      },
      applyLabelEn: `Apply ${longKm}K Long`,
      applyLabelId: `Terapkan Long ${longKm}K`,
    };
  }

  // 5. No active plan (Standard / Pro default smart suggestion)
  if (activities.length === 0) {
    return {
      tone: 'ready',
      badgeEn: 'Next Run',
      badgeId: 'Saran Lari',
      titleEn: 'First Easy Run (20–25 min)',
      titleId: 'Lari Santai Pertama (20–25 menit)',
      detailEn: 'Start at a comfortable Talk Test effort — or pick a weekly 5K/10K plan anytime.',
      detailId: 'Mulai dengan napas santai (Talk Test) — atau pilih program mingguan 5K/10K kapan saja.',
      applyAction: {
        activityMode: ACTIVITY_MODES.RUN,
        goalConfig: { type: 'time', targetDurationSec: 25 * 60 },
      },
      applyLabelEn: 'Apply 25m Easy',
      applyLabelId: 'Terapkan Easy 25m',
    };
  }

  return {
    tone: 'ready',
    badgeEn: 'Next Run',
    badgeId: 'Saran Lari',
    titleEn: thisWeekCount === 0 ? 'Easy Base Run (30 min)' : 'Steady Run (5 km)',
    titleId: thisWeekCount === 0 ? 'Easy Run Pembuka (30 mnt)' : 'Lari Stabil (5 km)',
    detailEn:
      thisWeekCount === 0
        ? 'Great day to kick off this week with a relaxed, conversational run.'
        : `${thisWeekCount} run${thisWeekCount === 1 ? '' : 's'} logged this week — stay consistent and listen to your body.`,
    detailId:
      thisWeekCount === 0
        ? 'Waktu yang pas membuka minggu ini dengan lari santai.'
        : `${thisWeekCount} sesi tercatat minggu ini — jaga konsistensi dan dengarkan kondisi tubuh.`,
    applyAction:
      thisWeekCount === 0
        ? { activityMode: ACTIVITY_MODES.RUN, goalConfig: { type: 'time', targetDurationSec: 30 * 60 } }
        : { activityMode: ACTIVITY_MODES.RUN, goalConfig: { type: 'distance', targetDistanceMeters: 5000 } },
    applyLabelEn: thisWeekCount === 0 ? 'Apply 30m Easy' : 'Apply 5K',
    applyLabelId: thisWeekCount === 0 ? 'Terapkan Easy 30m' : 'Terapkan 5K',
  };
}
