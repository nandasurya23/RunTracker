import {
  ACTIVITY_MODES,
  computeRunWalkProgression,
  type ActivityMode,
  type RunWalkConfig,
} from '@/engines/interval-presets';
import type { ExperienceLevel, SavedActivityRecord } from '@/engines/workout-types';
import { computeRecoveryInsight } from './activity-analytics';

export type TrainingPlanId = 'none' | 'beginner_5k' | 'build_5k' | 'build_10k';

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
      parsed.planId === 'build_10k'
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
    const ts = a.startedAtMs || a.finishedAtMs || a.savedAtMs || 0;
    return ts >= weekStartMs && (a.movingTimeMs || 0) >= 60_000;
  });
  const thisWeekCount = thisWeekRuns.length;

  const sorted = [...activities].sort(
    (a, b) =>
      (b.startedAtMs || b.finishedAtMs || b.savedAtMs || 0) -
      (a.startedAtMs || a.finishedAtMs || a.savedAtMs || 0)
  );
  const latest = sorted[0] ?? null;
  const latestTs = latest ? latest.startedAtMs || latest.finishedAtMs || latest.savedAtMs || 0 : 0;
  const hoursSinceLatest = latestTs > 0 ? (nowMs - latestTs) / (60 * 60 * 1000) : Infinity;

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
  const latestWasHard =
    latest &&
    hoursSinceLatest < 36 &&
    (latest.effortRating === 'hard' ||
      latest.activityMode === ACTIVITY_MODES.INTERVAL ||
      latest.activityMode === ACTIVITY_MODES.TEMPO);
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
    return {
      tone: 'ready',
      badgeEn: `Stage ${st.stage} of 6`,
      badgeId: `Tahap ${st.stage} dari 6`,
      titleEn: `Run-Walk: ${st.label} (${st.targetRounds} rounds)`,
      titleId: `Run-Walk: ${st.label} (${st.targetRounds} ronde)`,
      detailEn:
        prog.completedSessions === 0
          ? 'Start easy at conversational effort — consistency beats speed.'
          : `${prog.sessionsInCurrentStage}/3 comfortable runs at this stage. Keep breathing relaxed.`,
      detailId:
        prog.completedSessions === 0
          ? 'Mulai santai dengan napas teratur — konsistensi jauh lebih penting dari kecepatan.'
          : `${prog.sessionsInCurrentStage}/3 sesi nyaman di tahap ini. Jaga napas tetap santai.`,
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
          startWith: 'run',
        },
        goalConfig: { type: 'none' },
      },
      applyLabelEn: 'Load Stage',
      applyLabelId: 'Terapkan Tahap Ini',
    };
  }

  if (plan.planId === 'build_5k') {
    const slot = thisWeekCount % 3;
    if (slot === 0) {
      return {
        tone: 'ready',
        badgeEn: 'Session 1 · Easy',
        badgeId: 'Sesi 1 · Easy',
        titleEn: 'Easy Aerobic Run (30 min)',
        titleId: 'Easy Run Santai (30 menit)',
        detailEn: 'Relaxed conversational pace to build your aerobic base.',
        detailId: 'Pace santai (bisa sambil mengobrol) untuk membangun fondasi daya tahan.',
        weekProgressEn,
        weekProgressId,
        applyAction: {
          activityMode: ACTIVITY_MODES.RUN,
          goalConfig: { type: 'time', targetDurationSec: 30 * 60 },
        },
        applyLabelEn: 'Apply Easy 30m',
        applyLabelId: 'Terapkan Easy 30m',
      };
    }
    if (slot === 1) {
      return {
        tone: 'ready',
        badgeEn: 'Session 2 · Quality',
        badgeId: 'Sesi 2 · Kualitas',
        titleEn: 'Light Intervals (2m Work / 1m Recovery)',
        titleId: 'Interval Ringan (2m Cepat / 1m Santai)',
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
    const longKm = Math.min(7, 4 + Math.floor((weekNum - 1) / 2));
    return {
      tone: 'ready',
      badgeEn: 'Session 3 · Long Easy',
      badgeId: 'Sesi 3 · Long Easy',
      titleEn: `Long Easy Run (${longKm} km)`,
      titleId: `Long Run Santai (${longKm} km)`,
      detailEn: 'Steady, unhurried effort from start to finish.',
      detailId: 'Usaha stabil dan tidak terburu-buru dari awal sampai akhir.',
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
        badgeEn: 'Session 1 · Easy',
        badgeId: 'Sesi 1 · Easy',
        titleEn: 'Easy Base Run (5 km)',
        titleId: 'Easy Run Dasar (5 km)',
        detailEn: 'Keep effort light and cadence smooth.',
        detailId: 'Jaga usaha tetap ringan dan irama langkah halus.',
        weekProgressEn,
        weekProgressId,
        applyAction: {
          activityMode: ACTIVITY_MODES.RUN,
          goalConfig: { type: 'distance', targetDistanceMeters: 5000 },
        },
        applyLabelEn: 'Apply 5K Easy',
        applyLabelId: 'Terapkan Easy 5K',
      };
    }
    if (slot === 1) {
      return {
        tone: 'ready',
        badgeEn: 'Session 2 · Tempo',
        badgeId: 'Sesi 2 · Tempo',
        titleEn: 'Steady Tempo Session',
        titleId: 'Sesi Tempo Stabil',
        detailEn: 'Comfortably hard steady rhythm — stay inside your target zone.',
        detailId: 'Irama stabil cukup menantang — jaga tetap di dalam zona targetmu.',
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
        applyLabelEn: 'Apply 35m Easy',
        applyLabelId: 'Terapkan Easy 35m',
      };
    }
    const longKm = Math.min(12, 7 + Math.floor((weekNum - 1) / 2));
    return {
      tone: 'ready',
      badgeEn: 'Long Run',
      badgeId: 'Long Run',
      titleEn: `Progressive Long Run (${longKm} km)`,
      titleId: `Long Run Bertahap (${longKm} km)`,
      detailEn: 'Start easy and stay patient; hydrate every 15–20 minutes.',
      detailId: 'Mulai santai dan sabar; ingat minum tiap 15–20 menit.',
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
