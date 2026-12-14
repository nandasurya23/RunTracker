import type { SavedActivityRecord } from '@/engines/workout-manager';

export interface WeeklyMileageBucket {
  weekStartMs: number;
  label: string;
  distanceMeters: number;
  count: number;
  isCurrentWeek: boolean;
}

export interface PersonalRecordEntry {
  valueLabel: string;
  subLabel: string;
  activityId: string;
}

export interface TrainingDashboardStats {
  totalRuns: number;
  totalDistanceMeters: number;
  thisWeekDistanceMeters: number;
  thisWeekCount: number;
  thisMonthDistanceMeters: number;
  weeklyStreak: number;
  weeklyBuckets: WeeklyMileageBucket[];
  prs: {
    fastest1k: PersonalRecordEntry | null;
    fastest5k: PersonalRecordEntry | null;
    fastest10k: PersonalRecordEntry | null;
    longestRun: PersonalRecordEntry | null;
  };
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function getMondayStartMs(tsMs: number): number {
  const d = new Date(tsMs);
  const day = d.getDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + diffToMonday);
  return d.getTime();
}

function formatShortPace(secPerKm: number): string {
  const total = Math.round(secPerKm);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')} /km`;
}

function formatShortDur(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatWeekLabel(weekStartMs: number, isCurrent: boolean): string {
  if (isCurrent) return 'Now';
  const d = new Date(weekStartMs);
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

/**
 * Computes weekly mileage buckets, running streak, and automatic Personal Records
 * strictly from local IndexedDB saved activities.
 */
export function computeTrainingStats(
  activities: ReadonlyArray<SavedActivityRecord>,
  nowMs = Date.now()
): TrainingDashboardStats {
  const currentWeekStart = getMondayStartMs(nowMs);
  const nowDate = new Date(nowMs);
  const monthStartMs = new Date(nowDate.getFullYear(), nowDate.getMonth(), 1).getTime();

  const weekMap = new Map<number, { distanceMeters: number; count: number }>();
  let totalDistanceMeters = 0;
  let thisMonthDistanceMeters = 0;

  let best1kSec = Infinity;
  let best1kId = '';
  let best5kTimeMs = Infinity;
  let best5kPace = Infinity;
  let best5kId = '';
  let best10kTimeMs = Infinity;
  let best10kPace = Infinity;
  let best10kId = '';
  let longestDist = 0;
  let longestId = '';

  for (const act of activities) {
    const dist = Math.max(0, act.distanceMeters || 0);
    const movingMs = Math.max(0, act.movingTimeMs || 0);
    const ts = act.startedAtMs || act.finishedAtMs || act.savedAtMs || nowMs;
    totalDistanceMeters += dist;
    if (ts >= monthStartMs) thisMonthDistanceMeters += dist;

    const wk = getMondayStartMs(ts);
    const curWk = weekMap.get(wk) || { distanceMeters: 0, count: 0 };
    curWk.distanceMeters += dist;
    curWk.count += 1;
    weekMap.set(wk, curWk);

    const isWalk = act.activityMode === 'walk';
    if (isWalk) continue;

    if (dist > longestDist) {
      longestDist = dist;
      longestId = act.id;
    }

    // Best 1K from recorded full 1 KM auto laps (exclude short manual laps), fallback to whole run if >= 1000m
    const fullAutoLaps = Array.isArray(act.laps)
      ? act.laps.filter(
          (lap) =>
            !lap.isManual &&
            (typeof lap.lapDistanceMeters !== 'number' || lap.lapDistanceMeters >= 995)
        )
      : [];
    if (fullAutoLaps.length > 0) {
      for (const lap of fullAutoLaps) {
        const p = lap.splitPaceSecPerKm;
        if (typeof p === 'number' && Number.isFinite(p) && p > 120 && p < best1kSec) {
          best1kSec = p;
          best1kId = act.id;
        }
      }
    } else if (dist >= 1000 && movingMs > 0) {
      const p = movingMs / 1000 / (dist / 1000);
      if (Number.isFinite(p) && p > 120 && p < best1kSec) {
        best1kSec = p;
        best1kId = act.id;
      }
    }

    // Best 5K & 10K: prefer fastest consecutive 5/10 auto-lap sliding window when available,
    // falling back to whole-run pace only for legacy/imported runs without full 1 KM laps.
    const findFastestLapWindowMs = (windowKm: number): number | null => {
      if (fullAutoLaps.length < windowKm) return null;
      let bestWin = Infinity;
      for (let i = 0; i <= fullAutoLaps.length - windowKm; i += 1) {
        let sumMs = 0;
        let valid = true;
        for (let j = i; j < i + windowKm; j += 1) {
          const dMs = fullAutoLaps[j].splitDurationMs;
          if (typeof dMs !== 'number' || !Number.isFinite(dMs) || dMs <= 0) {
            valid = false;
            break;
          }
          sumMs += dMs;
        }
        if (valid && sumMs < bestWin) bestWin = sumMs;
      }
      return bestWin < Infinity ? bestWin : null;
    };

    if (dist >= 5000 && movingMs > 0) {
      const win5kMs = findFastestLapWindowMs(5);
      const est5kMs = win5kMs ?? (movingMs / dist) * 5000;
      const pace = est5kMs / 1000 / 5;
      if (pace > 140 && est5kMs < best5kTimeMs) {
        best5kTimeMs = est5kMs;
        best5kPace = pace;
        best5kId = act.id;
      }
    }
    if (dist >= 10000 && movingMs > 0) {
      const win10kMs = findFastestLapWindowMs(10);
      const est10kMs = win10kMs ?? (movingMs / dist) * 10000;
      const pace = est10kMs / 1000 / 10;
      if (pace > 150 && est10kMs < best10kTimeMs) {
        best10kTimeMs = est10kMs;
        best10kPace = pace;
        best10kId = act.id;
      }
    }
  }

  // Helper to shift a local Monday 00:00:00 timestamp by N calendar weeks safely across DST (P2-14)
  const shiftCalendarWeeks = (baseMondayMs: number, deltaWeeks: number): number => {
    const d = new Date(baseMondayMs);
    d.setDate(d.getDate() + deltaWeeks * 7);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };

  // Build 6-week bar chart buckets (oldest -> newest)
  const weeklyBuckets: WeeklyMileageBucket[] = [];
  for (let i = 5; i >= 0; i -= 1) {
    const wkStart = shiftCalendarWeeks(currentWeekStart, -i);
    const rec = weekMap.get(wkStart);
    weeklyBuckets.push({
      weekStartMs: wkStart,
      label: formatWeekLabel(wkStart, i === 0),
      distanceMeters: rec?.distanceMeters || 0,
      count: rec?.count || 0,
      isCurrentWeek: i === 0,
    });
  }

  // Calculate consecutive active weeks streak (starting from current week, or previous week if current is 0)
  let weeklyStreak = 0;
  let probeWk = weekMap.has(currentWeekStart)
    ? currentWeekStart
    : shiftCalendarWeeks(currentWeekStart, -1);
  while (weekMap.has(probeWk)) {
    weeklyStreak += 1;
    probeWk = shiftCalendarWeeks(probeWk, -1);
  }

  const thisWeek = weekMap.get(currentWeekStart);

  return {
    totalRuns: activities.length,
    totalDistanceMeters,
    thisWeekDistanceMeters: thisWeek?.distanceMeters || 0,
    thisWeekCount: thisWeek?.count || 0,
    thisMonthDistanceMeters,
    weeklyStreak,
    weeklyBuckets,
    prs: {
      fastest1k:
        best1kSec < Infinity
          ? { valueLabel: formatShortPace(best1kSec), subLabel: 'Best 1K Split', activityId: best1kId }
          : null,
      fastest5k:
        best5kTimeMs < Infinity
          ? { valueLabel: formatShortDur(best5kTimeMs), subLabel: formatShortPace(best5kPace), activityId: best5kId }
          : null,
      fastest10k:
        best10kTimeMs < Infinity
          ? { valueLabel: formatShortDur(best10kTimeMs), subLabel: formatShortPace(best10kPace), activityId: best10kId }
          : null,
      longestRun:
        longestDist > 0
          ? { valueLabel: `${(longestDist / 1000).toFixed(2)} km`, subLabel: 'Longest Session', activityId: longestId }
          : null,
    },
  };
}

export type RecoveryInsightTone = 'good' | 'caution' | 'rest';

export interface RecoveryInsight {
  tone: RecoveryInsightTone;
  titleEn: string;
  titleId: string;
  detailEn: string;
  detailId: string;
  easyPct: number | null;
  hardCountLast7d: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Honest RPE & mileage-based Recovery Awareness (no fake HR/readiness claims).
 * Evaluates recent Talk Test effort ratings and 7-day volume jumps to help prevent overtraining.
 */
export function computeRecoveryInsight(
  activities: ReadonlyArray<SavedActivityRecord>,
  nowMs = Date.now()
): RecoveryInsight | null {
  if (!Array.isArray(activities) || activities.length === 0) return null;

  const last3dCutoff = nowMs - 3 * DAY_MS;
  const last7dCutoff = nowMs - 7 * DAY_MS;
  const prev7dCutoff = nowMs - 14 * DAY_MS;

  let distLast7d = 0;
  let distPrev7d = 0;
  let hardLast3d = 0;
  let hardLast7d = 0;
  let easyOrModLast14d = 0;
  let ratedLast14d = 0;

  for (const act of activities) {
    const ts = act.startedAtMs || act.finishedAtMs || act.savedAtMs || 0;
    const dist = Math.max(0, act.distanceMeters || 0);
    if (ts >= last7dCutoff) {
      distLast7d += dist;
    } else if (ts >= prev7dCutoff) {
      distPrev7d += dist;
    }

    if (ts >= prev7dCutoff && act.effortRating) {
      ratedLast14d += 1;
      if (act.effortRating === 'hard') {
        if (ts >= last7dCutoff) hardLast7d += 1;
        if (ts >= last3dCutoff) hardLast3d += 1;
      } else {
        easyOrModLast14d += 1;
      }
    }
  }

  const easyPct = ratedLast14d > 0 ? Math.round((easyOrModLast14d / ratedLast14d) * 100) : null;

  if (hardLast3d >= 2) {
    return {
      tone: 'rest',
      titleEn: 'Recovery Recommended',
      titleId: 'Disarankan Pemulihan',
      detailEn: `${hardLast3d} Hard sessions in the last 3 days. Consider a rest day, Walk, or very Easy conversational jog next.`,
      detailId: `${hardLast3d} sesi Berat dalam 3 hari terakhir. Pertimbangkan 1 hari istirahat, Walk, atau lari sangat santai berikutnya.`,
      easyPct,
      hardCountLast7d: hardLast7d,
    };
  }

  if (distPrev7d >= 5000 && distLast7d >= 10000 && distLast7d > distPrev7d * 1.25) {
    const jumpPct = Math.round(((distLast7d - distPrev7d) / distPrev7d) * 100);
    return {
      tone: 'caution',
      titleEn: `Weekly Volume Up +${jumpPct}%`,
      titleId: `Volume Mingguan Naik +${jumpPct}%`,
      detailEn: 'Your 7-day mileage jumped quickly. Keep your next run Easy (Talk Test) to protect joints and tendons.',
      detailId: 'Jarak 7 hari terakhir naik cukup cepat. Jaga sesi berikutnya tetap Santai (Talk Test) agar aman dari cedera.',
      easyPct,
      hardCountLast7d: hardLast7d,
    };
  }

  if (ratedLast14d >= 3 && easyPct !== null && easyPct < 60) {
    return {
      tone: 'caution',
      titleEn: 'High Intensity Mix',
      titleId: 'Proporsi Latihan Berat Tinggi',
      detailEn: `Only ${easyPct}% of recent rated runs felt Easy/Moderate. Aim for ~80% easy mileage to build aerobic endurance safely.`,
      detailId: `Baru ${easyPct}% sesi terakhir terasa Santai/Sedang. Usahakan ~80% lari santai agar daya tahan aerobik berkembang aman.`,
      easyPct,
      hardCountLast7d: hardLast7d,
    };
  }

  return {
    tone: 'good',
    titleEn: 'Training Load Balanced',
    titleId: 'Beban Latihan Seimbang',
    detailEn:
      ratedLast14d > 0
        ? `${easyPct}% Easy/Moderate mix over 14 days. You look ready for your next Easy or Quality session.`
        : 'Tag your post-run Effort (Talk Test) after workouts to unlock personalized recovery cues.',
    detailId:
      ratedLast14d > 0
        ? `${easyPct}% sesi Santai/Sedang dalam 14 hari terakhir. Ritme latihanmu terjaga dengan baik.`
        : 'Pilih rasa usaha (Talk Test) setelah lari untuk memantau keseimbangan pemulihanmu.',
    easyPct,
    hardCountLast7d: hardLast7d,
  };
}

export interface ActivityCoachingTakeaway {
  tone: 'good' | 'caution';
  en: string;
  id: string;
}

/**
 * Deterministic, data-honest post-run coaching takeaway derived strictly from
 * recorded distance, auto-lap split pacing, duration, and user effort rating.
 */
export function computeActivityCoachingTakeaway(input: {
  distanceMeters: number;
  movingTimeMs: number;
  laps?: ReadonlyArray<{ isManual?: boolean; splitPaceSecPerKm?: number }>;
  effortRating?: string | null;
}): ActivityCoachingTakeaway | null {
  const distKm = Math.max(0, input.distanceMeters || 0) / 1000;
  const movingMin = Math.max(0, input.movingTimeMs || 0) / 60_000;
  if (distKm < 0.3 && movingMin < 3) return null;

  const autoPaces = (input.laps || [])
    .filter(
      (l) =>
        !l.isManual &&
        typeof l.splitPaceSecPerKm === 'number' &&
        Number.isFinite(l.splitPaceSecPerKm) &&
        l.splitPaceSecPerKm > 0
    )
    .map((l) => l.splitPaceSecPerKm as number);

  if (autoPaces.length >= 3) {
    const mid = Math.floor(autoPaces.length / 2);
    const firstAvg = autoPaces.slice(0, mid).reduce((a, b) => a + b, 0) / mid;
    const secondAvg = autoPaces.slice(mid).reduce((a, b) => a + b, 0) / (autoPaces.length - mid);
    const spread = Math.max(...autoPaces) - Math.min(...autoPaces);

    if (secondAvg <= firstAvg - 4) {
      return {
        tone: 'good',
        en: 'Strong negative split — you finished faster than you started.',
        id: 'Negative split mantap — kamu finis lebih cepat daripada saat mulai.',
      };
    }
    if (spread <= 12) {
      return {
        tone: 'good',
        en: `Rock-steady pacing across ${autoPaces.length} km (split spread ≤ ${Math.round(spread)}s/km).`,
        id: `Pace sangat stabil sepanjang ${autoPaces.length} km (selisih split ≤ ${Math.round(spread)}d/km).`,
      };
    }
    if (secondAvg >= firstAvg + 15) {
      return {
        tone: 'caution',
        en: 'Fast start with late fade — try starting 10–15s/km easier next time.',
        id: 'Awal cukup cepat lalu melambat — coba mulai 10–15d/km lebih santai di sesi berikutnya.',
      };
    }
  }

  if (input.effortRating === 'hard' || distKm >= 10) {
    return {
      tone: 'caution',
      en: 'Solid hard/long effort — consider an easy walk or rest day tomorrow.',
      id: 'Usaha keras/jarak jauh yang solid — pertimbangkan jalan santai atau istirahat besok.',
    };
  }

  return {
    tone: 'good',
    en: 'Controlled session logged — consistency builds endurance safely.',
    id: 'Sesi terkendali tercatat — konsistensi membangun daya tahan secara aman.',
  };
}
