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
  let totalRuns = 0;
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
    const isWalk = act.activityMode === 'walk';
    if (isWalk) continue;

    totalRuns += 1;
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

    // Honest PR rule: manual treadmill distance counts toward weekly volume & shoes, not GPS PRs
    if (act.distanceSource === 'manual') continue;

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
        if (typeof p === 'number' && Number.isFinite(p) && p > 145 && p < best1kSec) {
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
    totalRuns,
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
  const last4dCutoff = nowMs - 4 * DAY_MS;
  const last7dCutoff = nowMs - 7 * DAY_MS;
  const prev7dCutoff = nowMs - 14 * DAY_MS;

  let runDistLast7d = 0;
  let runDistPrev7d = 0;
  let runCountLast14d = 0;
  let hardLast3d = 0;
  let painLast3d = 0;
  let soreLast4d = 0;
  let unratedQualityLast3d = 0;
  let hardLast7d = 0;
  let easyLast14d = 0;
  let moderateLast14d = 0;
  let ratedRunLast14d = 0;

  for (const act of activities) {
    const ts = act.startedAtMs || act.finishedAtMs || act.savedAtMs || 0;
    const dist = Math.max(0, act.distanceMeters || 0);
    const isWalk = act.activityMode === 'walk';
    const isQualityMode = act.activityMode === 'interval' || act.activityMode === 'tempo';

    if (!isWalk) {
      if (ts >= last7dCutoff) {
        runDistLast7d += dist;
      } else if (ts >= prev7dCutoff) {
        runDistPrev7d += dist;
      }
      if (ts >= prev7dCutoff) {
        runCountLast14d += 1;
      }
    }

    if (ts >= last3dCutoff && act.bodyFeel === 'pain') {
      painLast3d += 1;
    }
    if (ts >= last4dCutoff && act.bodyFeel === 'sore') {
      soreLast4d += 1;
    }

    if (ts >= prev7dCutoff && !isWalk) {
      if (act.effortRating) {
        ratedRunLast14d += 1;
        if (act.effortRating === 'hard') {
          if (ts >= last7dCutoff) hardLast7d += 1;
          if (ts >= last3dCutoff) hardLast3d += 1;
        } else if (act.effortRating === 'easy') {
          easyLast14d += 1;
        } else if (act.effortRating === 'moderate') {
          moderateLast14d += 1;
        }
      } else if (isQualityMode) {
        // Unrated Interval/Tempo sessions still carry meaningful quality load
        if (ts >= last7dCutoff) hardLast7d += 1;
        if (ts >= last3dCutoff) {
          hardLast3d += 1;
          unratedQualityLast3d += 1;
        }
      }
    }
  }

  const easyPct =
    ratedRunLast14d > 0 ? Math.round((easyLast14d / ratedRunLast14d) * 100) : null;

  if (painLast3d > 0) {
    return {
      tone: 'rest',
      titleEn: 'Body Discomfort Flagged',
      titleId: 'Ada Tanda Nyeri / Tidak Nyaman',
      detailEn:
        'You logged pain or discomfort in a recent session. Take a rest day or gentle walk, and consult a healthcare professional if pain persists.',
      detailId:
        'Kamu mencatat rasa nyeri pada sesi terakhir. Ambil hari istirahat atau jalan ringan, dan konsultasikan ke tenaga medis jika nyeri menetap.',
      easyPct,
      hardCountLast7d: hardLast7d,
    };
  }

  if (hardLast3d >= 2) {
    const inferredNoteEn =
      unratedQualityLast3d > 0
        ? ' (includes unrated Interval/Tempo sessions)'
        : '';
    const inferredNoteId =
      unratedQualityLast3d > 0
        ? ' (termasuk sesi Interval/Tempo tanpa rating)'
        : '';
    return {
      tone: 'rest',
      titleEn: 'Recovery Recommended',
      titleId: 'Disarankan Pemulihan',
      detailEn: `${hardLast3d} hard/quality sessions in the last 3 days${inferredNoteEn}. Consider a rest day, Walk, or very Easy conversational jog next.`,
      detailId: `${hardLast3d} sesi berat/kualitas dalam 3 hari terakhir${inferredNoteId}. Pertimbangkan 1 hari istirahat, Walk, atau lari sangat santai berikutnya.`,
      easyPct,
      hardCountLast7d: hardLast7d,
    };
  }

  if (soreLast4d >= 2) {
    return {
      tone: 'caution',
      titleEn: 'Recurring Muscle Soreness',
      titleId: 'Otot Terasa Pegal Beruntun',
      detailEn:
        'You logged tightness or soreness in multiple recent sessions. Favor an Easy conversational jog, gentle walk, or extra rest day to let your legs bounce back.',
      detailId:
        'Kamu mencatat otot pegal/kaku dalam beberapa sesi terakhir. Pilih lari sangat santai, jalan ringan, atau hari istirahat tambahan agar kaki pulih optimal.',
      easyPct,
      hardCountLast7d: hardLast7d,
    };
  }

  const isStandardSpike =
    runDistPrev7d >= 5000 && runDistLast7d >= 10000 && runDistLast7d > runDistPrev7d * 1.25;
  const isBeginnerSpike =
    runDistPrev7d >= 2000 && runDistPrev7d < 5000 && runDistLast7d >= 5000 && runDistLast7d > runDistPrev7d * 1.5;
  if (isStandardSpike || isBeginnerSpike) {
    const jumpPct = Math.round(((runDistLast7d - runDistPrev7d) / runDistPrev7d) * 100);
    return {
      tone: 'caution',
      titleEn: `Weekly Volume Up +${jumpPct}%`,
      titleId: `Volume Mingguan Naik +${jumpPct}%`,
      detailEn: 'Your 7-day running mileage jumped quickly. Keep your next run Easy (Talk Test) so your body has time to adapt.',
      detailId: 'Jarak lari 7 hari terakhir naik cukup cepat. Jaga sesi berikutnya tetap Santai (Talk Test) agar tubuh punya waktu beradaptasi.',
      easyPct,
      hardCountLast7d: hardLast7d,
    };
  }

  if (ratedRunLast14d >= 3 && easyPct !== null && easyPct < 60) {
    const mostlyModerate = moderateLast14d >= Math.ceil(ratedRunLast14d / 2);
    if (mostlyModerate) {
      return {
        tone: 'caution',
        titleEn: 'Grey Zone Mix (Mostly Moderate)',
        titleId: 'Terlalu Banyak Sesi Sedang (Grey Zone)',
        detailEn: `Only ${easyPct}% of recent rated runs felt truly Easy. Slow down your easy days to a comfortable Talk Test pace for steadier endurance progress.`,
        detailId: `Baru ${easyPct}% sesi terakhir terasa benar-benar Santai. Pelankan hari santaimu ke pace ngobrol (Talk Test) agar daya tahan berkembang lebih nyaman.`,
        easyPct,
        hardCountLast7d: hardLast7d,
      };
    }
    return {
      tone: 'caution',
      titleEn: 'High Intensity Mix',
      titleId: 'Proporsi Latihan Berat Tinggi',
      detailEn: `Only ${easyPct}% of recent rated runs felt truly Easy. Aim for ~80% easy sessions to build endurance steadily.`,
      detailId: `Baru ${easyPct}% sesi terakhir terasa benar-benar Santai. Usahakan ~80% lari santai agar daya tahan berkembang bertahap.`,
      easyPct,
      hardCountLast7d: hardLast7d,
    };
  }

  if (runCountLast14d === 0) {
    return {
      tone: 'good',
      titleEn: 'Ready to Ease Back In',
      titleId: 'Siap Mulai Kembali Pelan',
      detailEn:
        'No runs logged in the last 14 days. Start back with a short Easy run or Run-Walk session to rebuild rhythm safely.',
      detailId:
        'Belum ada sesi lari dalam 14 hari terakhir. Mulai kembali dengan lari Santai singkat atau Run-Walk agar tubuh beradaptasi aman.',
      easyPct,
      hardCountLast7d: hardLast7d,
    };
  }

  return {
    tone: 'good',
    titleEn: 'Training Load Balanced',
    titleId: 'Beban Latihan Seimbang',
    detailEn:
      ratedRunLast14d > 0
        ? `${easyPct}% Easy mix over 14 days. You look ready for your next Easy or Quality session.`
        : 'Tag your post-run Effort (Talk Test) after workouts to unlock personalized recovery cues.',
    detailId:
      ratedRunLast14d > 0
        ? `${easyPct}% sesi Santai dalam 14 hari terakhir. Ritme latihanmu terjaga dengan baik.`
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
 * activity mode, recorded distance, splits/phases, elevation gain, duration, and user effort rating.
 */
export function computeActivityCoachingTakeaway(input: {
  activityMode?: string | null;
  distanceMeters: number;
  movingTimeMs: number;
  laps?: ReadonlyArray<{ isManual?: boolean; splitPaceSecPerKm?: number }>;
  intervalSplits?: ReadonlyArray<{
    phase?: string;
    durationMs?: number;
    distanceMeters?: number;
    paceSecPerKm?: number | null;
  }>;
  phaseSummary?: Record<
    string,
    { durationMs?: number; distanceMeters?: number; count?: number }
  > | null;
  elevationGainMeters?: number | null;
  effortRating?: string | null;
  bodyFeel?: string | null;
  runContext?: string | null;
  runIntent?: string | null;
}): ActivityCoachingTakeaway | null {
  const distKm = Math.max(0, input.distanceMeters || 0) / 1000;
  const movingMin = Math.max(0, input.movingTimeMs || 0) / 60_000;
  if (distKm < 0.3 && movingMin < 3) return null;

  if (input.bodyFeel === 'pain') {
    return {
      tone: 'caution',
      en: 'You flagged discomfort today — prioritize rest and recovery over pace, and seek professional advice if pain persists.',
      id: 'Kamu menandai rasa nyeri hari ini — utamakan istirahat dan pemulihan dibanding pace, dan periksakan bila nyeri menetap.',
    };
  }

  const mode = input.activityMode || 'run';

  if (mode === 'walk') {
    return {
      tone: 'good',
      en: 'Steady aerobic walk logged — great low-impact habit for recovery and base endurance.',
      id: 'Jalan aerobik stabil tercatat — kebiasaan low-impact yang sangat baik untuk pemulihan dan daya tahan dasar.',
    };
  }

  if (mode === 'run_walk') {
    const hasCooldown =
      Boolean(input.phaseSummary?.cooldown && (input.phaseSummary.cooldown.durationMs || 0) > 0) ||
      Boolean(input.intervalSplits?.some((s) => s.phase === 'cooldown'));
    if (input.effortRating === 'hard') {
      return {
        tone: 'caution',
        en: 'Run-Walk felt hard — try slowing the Run intervals to a conversational pace before adding rounds.',
        id: 'Sesi Run-Walk terasa berat — coba pelankan fase Lari ke pace santai (bisa ngobrol) sebelum menambah ronde.',
      };
    }
    return {
      tone: 'good',
      en: hasCooldown
        ? 'Solid Run-Walk with a proper cool-down — a steady way to build endurance gradually.'
        : 'Consistent Run-Walk logged — adding a 2–3 min cool-down walk next time helps your breathing settle.',
      id: hasCooldown
        ? 'Sesi Run-Walk solid lengkap dengan pendinginan — kebiasaan baik untuk membangun daya tahan secara bertahap.'
        : 'Sesi Run-Walk konsisten tercatat — tambahkan 2–3 menit jalan pendinginan berikutnya agar napas lebih tenang.',
    };
  }

  if (mode === 'interval') {
    const workPaces = (input.intervalSplits || [])
      .filter(
        (s) =>
          s.phase === 'work' &&
          typeof s.paceSecPerKm === 'number' &&
          Number.isFinite(s.paceSecPerKm) &&
          s.paceSecPerKm > 0
      )
      .map((s) => s.paceSecPerKm as number);
    if (workPaces.length >= 2) {
      const mid = Math.floor(workPaces.length / 2);
      const firstAvg = workPaces.slice(0, mid).reduce((a, b) => a + b, 0) / mid;
      const secondAvg = workPaces.slice(mid).reduce((a, b) => a + b, 0) / (workPaces.length - mid);
      const spread = Math.max(...workPaces) - Math.min(...workPaces);
      if (spread <= 15) {
        return {
          tone: 'good',
          en: `Sharp interval execution — ${workPaces.length} work reps stayed within ${Math.round(spread)}s/km.`,
          id: `Eksekusi interval rapi — ${workPaces.length} repetisi kerja terjaga dalam rentang ${Math.round(spread)}d/km.`,
        };
      }
      if (secondAvg >= firstAvg + 15) {
        return {
          tone: 'caution',
          en: 'Late work reps slowed down — start the first 1–2 reps slightly more controlled next session.',
          id: 'Repetisi kerja akhir melambat — mulai 1–2 repetisi awal sedikit lebih terkendali di sesi berikutnya.',
        };
      }
    }
    return {
      tone: input.effortRating === 'hard' ? 'caution' : 'good',
      en: 'Quality interval session complete — follow up with an Easy day or rest tomorrow.',
      id: 'Sesi interval kualitas selesai — lanjutkan dengan hari santai (Easy) atau istirahat besok.',
    };
  }

  if (mode === 'tempo') {
    return {
      tone: input.effortRating === 'hard' ? 'caution' : 'good',
      en:
        input.effortRating === 'hard'
          ? 'Demanding tempo session — give your legs an Easy run or rest day tomorrow to absorb the work.'
          : 'Controlled tempo block logged — steady threshold effort builds sustainable speed.',
      id:
        input.effortRating === 'hard'
          ? 'Sesi tempo cukup berat — beri kaki hari lari Santai atau istirahat besok agar pemulihan tetap terjaga.'
          : 'Blok tempo terkendali tercatat — usaha stabil di ambang tempo membantu membangun kecepatan tahan lama.',
    };
  }

  const autoPaces = (input.laps || [])
    .filter(
      (l) =>
        !l.isManual &&
        typeof l.splitPaceSecPerKm === 'number' &&
        Number.isFinite(l.splitPaceSecPerKm) &&
        l.splitPaceSecPerKm > 0
    )
    .map((l) => l.splitPaceSecPerKm as number);

  const isHilly =
    distKm >= 1 &&
    typeof input.elevationGainMeters === 'number' &&
    Number.isFinite(input.elevationGainMeters) &&
    input.elevationGainMeters >= Math.max(25, distKm * 15);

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
        en: `Very steady pacing across ${autoPaces.length} km (split spread ≤ ${Math.round(spread)}s/km).`,
        id: `Pace sangat stabil sepanjang ${autoPaces.length} km (selisih split ≤ ${Math.round(spread)} dtk/km).`,
      };
    }
    if (secondAvg >= firstAvg + 15) {
      if (input.runContext === 'hot') {
        return {
          tone: 'good',
          en: 'Smart adjustment in hot/humid conditions — slowing down is the right response to heat. Rehydrate well.',
          id: 'Penyesuaian cerdas di cuaca panas/lembap — melambat adalah respons wajar saat cuaca terik. Jangan lupa minum yang cukup.',
        };
      }
      if (input.runContext === 'tired') {
        return {
          tone: 'good',
          en: 'You got it done on heavy legs — easing off late was the right call; prioritize sleep and recovery.',
          id: 'Tetap tuntas saat kondisi lelah — melambat di akhir adalah keputusan tepat; utamakan tidur dan pemulihan.',
        };
      }
      if (isHilly) {
        return {
          tone: 'good',
          en: `Solid hilly run (+${Math.round(input.elevationGainMeters!)}m gain) — slowing on climbs is smart effort control.`,
          id: `Lari rute menanjak solid (+${Math.round(input.elevationGainMeters!)}m elevasi) — melambat saat tanjakan adalah kontrol usaha yang cerdas.`,
        };
      }
      if (
        (input.runIntent === 'easy' || input.runIntent === 'long') &&
        input.effortRating === 'easy'
      ) {
        return {
          tone: 'good',
          en: 'Comfortable easy/long effort — slowing down or taking walk breaks keeps aerobic endurance building sustainable.',
          id: 'Usaha santai/long run yang nyaman — melambat atau mengambil jeda jalan membantu membangun daya tahan secara berkelanjutan.',
        };
      }
      return {
        tone: 'caution',
        en: 'Fast start with late fade — try starting 10–15s/km easier next time.',
        id: 'Awal cukup cepat lalu melambat — coba mulai 10–15d/km lebih santai di sesi berikutnya.',
      };
    }
  }

  if (input.effortRating === 'hard' || distKm >= 10 || movingMin >= 50) {
    const needsRehydrate = distKm >= 10 || movingMin >= 50 || input.runContext === 'hot';
    return {
      tone: 'caution',
      en: needsRehydrate
        ? 'Solid long/hard effort — rehydrate well and consider an easy walk or rest day tomorrow.'
        : 'Solid hard effort — consider an easy walk or rest day tomorrow.',
      id: needsRehydrate
        ? 'Usaha panjang/berat yang solid — pastikan rehidrasi cukup dan pertimbangkan jalan santai atau istirahat besok.'
        : 'Usaha berat yang solid — pertimbangkan jalan santai atau istirahat besok.',
    };
  }

  return {
    tone: 'good',
    en: 'Controlled session logged — consistency builds endurance step by step.',
    id: 'Sesi terkendali tercatat — konsistensi membangun daya tahan secara bertahap.',
  };
}

export interface AerobicEfficiencyTrend {
  sampleCount: number;
  earlierAvgPaceSec: number;
  recentAvgPaceSec: number;
  deltaSecPerKm: number; // negative = faster at the same Easy effort
}

export interface MonthlyProgressRecap {
  thisMonthRuns: number;
  thisMonthDistanceMeters: number;
  prevMonthRuns: number;
  prevMonthDistanceMeters: number;
  monthDeltaPct: number | null;
  easyCount: number;
  moderateCount: number;
  hardCount: number;
  aerobicEfficiency: AerobicEfficiencyTrend | null;
}

/**
 * Computes Monthly Recap (this month vs previous month) and 90-day Aerobic Efficiency
 * (Easy Pace at Easy Effort, excluding hot/tired/manual/walk sessions) without fake HR/VO2.
 */
export function computeProgressRecap(
  activities: ReadonlyArray<SavedActivityRecord>,
  nowMs = Date.now()
): MonthlyProgressRecap {
  const nowDate = new Date(nowMs);
  const thisMonthStart = new Date(nowDate.getFullYear(), nowDate.getMonth(), 1).getTime();
  const prevMonthStart = new Date(nowDate.getFullYear(), nowDate.getMonth() - 1, 1).getTime();
  const cutoff90d = nowMs - 90 * 24 * 60 * 60 * 1000;

  let thisMonthRuns = 0;
  let thisMonthDistanceMeters = 0;
  let prevMonthRuns = 0;
  let prevMonthDistanceMeters = 0;
  let easyCount = 0;
  let moderateCount = 0;
  let hardCount = 0;

  const easySamples: Array<{ ts: number; paceSec: number }> = [];

  for (const act of activities) {
    if (act.activityMode === 'walk') continue;
    const ts = act.startedAtMs || act.finishedAtMs || act.savedAtMs || 0;
    const dist = Math.max(0, act.distanceMeters || 0);

    if (ts >= thisMonthStart) {
      thisMonthRuns += 1;
      thisMonthDistanceMeters += dist;
      if (act.effortRating === 'easy') easyCount += 1;
      else if (act.effortRating === 'moderate') moderateCount += 1;
      else if (act.effortRating === 'hard') hardCount += 1;
    } else if (ts >= prevMonthStart && ts < thisMonthStart) {
      prevMonthRuns += 1;
      prevMonthDistanceMeters += dist;
    }

    if (
      ts >= cutoff90d &&
      act.effortRating === 'easy' &&
      act.distanceSource !== 'manual' &&
      act.runContext !== 'hot' &&
      act.runContext !== 'tired' &&
      dist >= 1500 &&
      typeof act.averagePaceSecPerKm === 'number' &&
      Number.isFinite(act.averagePaceSecPerKm) &&
      act.averagePaceSecPerKm >= 180 &&
      act.averagePaceSecPerKm <= 900
    ) {
      easySamples.push({ ts, paceSec: act.averagePaceSecPerKm });
    }
  }

  const monthDeltaPct =
    prevMonthDistanceMeters >= 1000
      ? Math.round(((thisMonthDistanceMeters - prevMonthDistanceMeters) / prevMonthDistanceMeters) * 100)
      : null;

  let aerobicEfficiency: AerobicEfficiencyTrend | null = null;
  if (easySamples.length >= 4) {
    easySamples.sort((a, b) => a.ts - b.ts);
    const mid = Math.floor(easySamples.length / 2);
    const earlier = easySamples.slice(0, mid);
    const recent = easySamples.slice(easySamples.length - mid);
    const earlierAvg = earlier.reduce((s, x) => s + x.paceSec, 0) / earlier.length;
    const recentAvg = recent.reduce((s, x) => s + x.paceSec, 0) / recent.length;
    aerobicEfficiency = {
      sampleCount: easySamples.length,
      earlierAvgPaceSec: Math.round(earlierAvg),
      recentAvgPaceSec: Math.round(recentAvg),
      deltaSecPerKm: Math.round(recentAvg - earlierAvg),
    };
  }

  return {
    thisMonthRuns,
    thisMonthDistanceMeters,
    prevMonthRuns,
    prevMonthDistanceMeters,
    monthDeltaPct,
    easyCount,
    moderateCount,
    hardCount,
    aerobicEfficiency,
  };
}

export interface PersonalMilestones {
  totalRunSessions: number;
  longestContinuousRunMin: number;
  monthlyActiveDays: number;
  badges: Array<{ id: string; labelEn: string; labelId: string }>;
}

/**
 * Computes beginner-friendly, healthy consistency milestones (continuous duration,
 * monthly active days, and unlocked personal milestones) without toxic streak pressure.
 */
export function computePersonalMilestones(
  activities: ReadonlyArray<SavedActivityRecord>,
  nowMs = Date.now()
): PersonalMilestones {
  const nowDate = new Date(nowMs);
  const thisMonthStart = new Date(nowDate.getFullYear(), nowDate.getMonth(), 1).getTime();
  const activeDayKeys = new Set<string>();
  let totalRunSessions = 0;
  let longestContinuousMs = 0;
  let has5kRun = false;

  for (const act of activities) {
    const ts = act.startedAtMs || act.finishedAtMs || act.savedAtMs || 0;
    if (ts >= thisMonthStart && (act.movingTimeMs || 0) >= 60_000) {
      const d = new Date(ts);
      activeDayKeys.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
    }
    if (act.activityMode === 'walk') continue;
    totalRunSessions += 1;
    if ((act.distanceMeters || 0) >= 5000) has5kRun = true;

    if (act.activityMode === 'run_walk' && Array.isArray(act.intervalSplits) && act.intervalSplits.length > 0) {
      for (const sp of act.intervalSplits) {
        if (sp.phase === 'run' && (sp.durationMs || 0) > longestContinuousMs) {
          longestContinuousMs = sp.durationMs || 0;
        }
      }
    } else if ((act.movingTimeMs || 0) > longestContinuousMs) {
      longestContinuousMs = act.movingTimeMs || 0;
    }
  }

  const longestContinuousRunMin = Math.floor(longestContinuousMs / 60_000);
  const badges: Array<{ id: string; labelEn: string; labelId: string }> = [];
  if (totalRunSessions >= 1) badges.push({ id: 'first_run', labelEn: 'First Run', labelId: 'Lari Pertama' });
  if (totalRunSessions >= 5) badges.push({ id: 'runs_5', labelEn: '5 Runs', labelId: '5 Sesi Lari' });
  if (totalRunSessions >= 10) badges.push({ id: 'runs_10', labelEn: '10 Runs', labelId: '10 Sesi Lari' });
  if (totalRunSessions >= 25) badges.push({ id: 'runs_25', labelEn: '25 Runs', labelId: '25 Sesi Lari' });
  if (longestContinuousRunMin >= 15) {
    badges.push({ id: 'cont_15', labelEn: '15m Continuous', labelId: '15 mnt Nonstop' });
  }
  if (longestContinuousRunMin >= 30) {
    badges.push({ id: 'cont_30', labelEn: '30m Continuous', labelId: '30 mnt Nonstop' });
  }
  if (has5kRun) badges.push({ id: 'dist_5k', labelEn: '5K Finisher', labelId: 'Finisher 5K' });

  return {
    totalRunSessions,
    longestContinuousRunMin,
    monthlyActiveDays: activeDayKeys.size,
    badges,
  };
}

export interface ActivityComparison30d {
  sampleCount: number;
  avg30dPaceSecPerKm: number;
  /** Negative = faster than 30d avg, Positive = slower than 30d avg */
  paceDeltaSec: number;
  isLongestIn30d: boolean;
  summaryEn: string;
  summaryId: string;
}

/**
 * Compares a GPS run against the user's other GPS runs from the past 30 days.
 * Returns null if fewer than 2 prior runs exist or if the session is Walk / Manual.
 */
export function computeActivityComparison30d(
  current: {
    id?: string | null;
    activityMode?: string | null;
    distanceSource?: 'gps' | 'manual';
    distanceMeters: number;
    averagePaceSecPerKm: number | null;
    startedAtMs: number | null;
  },
  allActivities: ReadonlyArray<SavedActivityRecord>,
  nowMs: number = Date.now()
): ActivityComparison30d | null {
  if (
    current.activityMode === 'walk' ||
    current.distanceSource === 'manual' ||
    current.distanceMeters < 1000 ||
    typeof current.averagePaceSecPerKm !== 'number' ||
    !Number.isFinite(current.averagePaceSecPerKm) ||
    current.averagePaceSecPerKm <= 0
  ) {
    return null;
  }

  const refTs = current.startedAtMs ?? nowMs;
  const cutoffMs = refTs - 30 * 24 * 60 * 60 * 1000;
  const priorRuns = allActivities.filter(
    (a) =>
      a.id !== current.id &&
      a.activityMode !== 'walk' &&
      a.distanceSource !== 'manual' &&
      (a.distanceMeters || 0) >= 1000 &&
      typeof a.averagePaceSecPerKm === 'number' &&
      Number.isFinite(a.averagePaceSecPerKm) &&
      a.averagePaceSecPerKm > 0 &&
      (a.startedAtMs ?? a.finishedAtMs ?? 0) >= cutoffMs &&
      (a.startedAtMs ?? a.finishedAtMs ?? 0) <= refTs
  );

  if (priorRuns.length < 2) return null;

  const avg30d = Math.round(
    priorRuns.reduce((sum, a) => sum + (a.averagePaceSecPerKm as number), 0) / priorRuns.length
  );
  const paceDeltaSec = Math.round(current.averagePaceSecPerKm - avg30d);
  const maxPriorDist = priorRuns.reduce((mx, a) => Math.max(mx, a.distanceMeters || 0), 0);
  const isLongestIn30d = current.distanceMeters > maxPriorDist && current.distanceMeters >= 2000;

  let summaryEn: string;
  let summaryId: string;
  if (paceDeltaSec <= -4) {
    const diff = Math.abs(paceDeltaSec);
    summaryEn = `${diff}s/km faster than your 30-day average (${priorRuns.length} runs)`;
    summaryId = `${diff} dtk/km lebih cepat dari rata-rata 30 hari (${priorRuns.length} sesi)`;
  } else if (paceDeltaSec >= 4) {
    summaryEn = `${paceDeltaSec}s/km easier than your 30-day average (${priorRuns.length} runs)`;
    summaryId = `${paceDeltaSec} dtk/km lebih santai dari rata-rata 30 hari (${priorRuns.length} sesi)`;
  } else {
    summaryEn = `Right on your 30-day average pace (${priorRuns.length} runs)`;
    summaryId = `Tepat di pace rata-rata 30 harimu (${priorRuns.length} sesi)`;
  }

  if (isLongestIn30d) {
    summaryEn += ' · Longest run in 30 days';
    summaryId += ' · Lari terjauh dalam 30 hari';
  }

  return {
    sampleCount: priorRuns.length,
    avg30dPaceSecPerKm: avg30d,
    paceDeltaSec,
    isLongestIn30d,
    summaryEn,
    summaryId,
  };
}

/**
 * Detects whether a completed run earned a New PR or Race Finisher badge for Summary & Story Studio.
 */
export function detectActivityAchievementBadge(
  current: {
    id?: string | null;
    activityMode?: string | null;
    distanceSource?: 'gps' | 'manual';
    distanceMeters: number;
    averagePaceSecPerKm: number | null;
    bestLapPaceSecPerKm?: number | null;
  },
  allActivities: ReadonlyArray<SavedActivityRecord>,
  raceGoalCompleted = false
): string | null {
  if (current.activityMode === 'walk' || current.distanceSource === 'manual') {
    return null;
  }

  const priorGpsRuns = allActivities.filter(
    (a) => a.id !== current.id && a.activityMode !== 'walk' && a.distanceSource !== 'manual'
  );

  if (priorGpsRuns.length > 0 && current.distanceMeters >= 1000) {
    const curPace = current.averagePaceSecPerKm;

    if (current.distanceMeters >= 10_000 && typeof curPace === 'number' && curPace > 0) {
      const prior10k = priorGpsRuns.filter(
        (a) => (a.distanceMeters || 0) >= 10_000 && typeof a.averagePaceSecPerKm === 'number'
      );
      if (prior10k.length > 0 && prior10k.every((a) => curPace < (a.averagePaceSecPerKm as number))) {
        return 'NEW PR · 10K';
      }
    }

    if (current.distanceMeters >= 5_000 && typeof curPace === 'number' && curPace > 0) {
      const prior5k = priorGpsRuns.filter(
        (a) => (a.distanceMeters || 0) >= 5_000 && typeof a.averagePaceSecPerKm === 'number'
      );
      if (prior5k.length > 0 && prior5k.every((a) => curPace < (a.averagePaceSecPerKm as number))) {
        return 'NEW PR · 5K';
      }
    }

    const maxPriorDist = priorGpsRuns.reduce((mx, a) => Math.max(mx, a.distanceMeters || 0), 0);
    if (current.distanceMeters >= 2_000 && current.distanceMeters > maxPriorDist) {
      return 'NEW PR · LONGEST';
    }

    if (typeof current.bestLapPaceSecPerKm === 'number' && current.bestLapPaceSecPerKm > 0) {
      let bestPrior1k = Infinity;
      for (const act of priorGpsRuns) {
        for (const lap of act.laps || []) {
          if (
            !lap.isManual &&
            (lap.lapDistanceMeters ?? 1000) >= 950 &&
            typeof lap.splitPaceSecPerKm === 'number' &&
            lap.splitPaceSecPerKm > 0 &&
            lap.splitPaceSecPerKm < bestPrior1k
          ) {
            bestPrior1k = lap.splitPaceSecPerKm;
          }
        }
      }
      if (Number.isFinite(bestPrior1k) && current.bestLapPaceSecPerKm < bestPrior1k) {
        return 'NEW PR · 1K';
      }
    }
  }

  if (raceGoalCompleted) {
    return 'RACE FINISHER';
  }

  return null;
}
