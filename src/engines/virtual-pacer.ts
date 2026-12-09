export interface VirtualPacerConfig {
  enabled: boolean;
  targetPaceSecPerKm: number;
}

export type VirtualPacerZone = 'ahead' | 'on_target' | 'behind';

export interface VirtualPacerSnapshot {
  enabled: boolean;
  targetPaceSecPerKm: number;
  expectedDistanceMeters: number;
  deltaMeters: number;
  deltaSeconds: number;
  status: VirtualPacerZone;
  label: string;
}

export const DEFAULT_VIRTUAL_PACER: Readonly<VirtualPacerConfig> = Object.freeze({
  enabled: false,
  targetPaceSecPerKm: 360, // 6:00 /km
});

export function normalizeVirtualPacerConfig(
  raw?: Partial<VirtualPacerConfig> | null,
  base: Readonly<VirtualPacerConfig> = DEFAULT_VIRTUAL_PACER
): VirtualPacerConfig {
  const enabled = typeof raw?.enabled === 'boolean' ? raw.enabled : base.enabled;
  const rawPace = Number(raw?.targetPaceSecPerKm);
  const targetPaceSecPerKm =
    Number.isFinite(rawPace) && rawPace > 0
      ? Math.max(150, Math.min(720, Math.round(rawPace)))
      : base.targetPaceSecPerKm;
  return { enabled, targetPaceSecPerKm };
}

/**
 * Computes real-time ahead/behind distance & time delta against the virtual pacer.
 */
export function computeVirtualPacerSnapshot(
  cfg: VirtualPacerConfig,
  movingTimeMs: number,
  movingDistanceMeters: number
): VirtualPacerSnapshot | null {
  if (!cfg.enabled) return null;
  const targetSpeedMps = 1000 / Math.max(150, cfg.targetPaceSecPerKm);
  const expectedDistanceMeters = Math.max(0, (movingTimeMs / 1000) * targetSpeedMps);
  const deltaMeters = movingDistanceMeters - expectedDistanceMeters;
  const deltaSeconds = (deltaMeters / 1000) * cfg.targetPaceSecPerKm;

  let status: VirtualPacerZone = 'on_target';
  let label = 'On Target';
  const absMeters = Math.round(Math.abs(deltaMeters));

  if (deltaMeters >= 5) {
    status = 'ahead';
    label = `+${absMeters}m Ahead`;
  } else if (deltaMeters <= -5) {
    status = 'behind';
    label = `-${absMeters}m Behind`;
  }

  return {
    enabled: true,
    targetPaceSecPerKm: cfg.targetPaceSecPerKm,
    expectedDistanceMeters,
    deltaMeters,
    deltaSeconds,
    status,
    label,
  };
}

export type PacingSplitVerdict = 'negative_split' | 'even_pacing' | 'positive_split' | null;

/**
 * Evaluates whether the runner ran a Negative Split (2nd half faster than 1st half)
 * or Even Pacing (within ±5 s/km) across recorded full 1 KM laps.
 */
export function evaluateSplitPacingVerdict(
  laps: ReadonlyArray<{ splitPaceSecPerKm: number; isManual?: boolean }>
): PacingSplitVerdict {
  const valid = laps.filter(
    (l) =>
      !l.isManual &&
      typeof l.splitPaceSecPerKm === 'number' &&
      Number.isFinite(l.splitPaceSecPerKm) &&
      l.splitPaceSecPerKm > 0
  );
  if (valid.length < 2) return null;

  const mid = Math.floor(valid.length / 2);
  const firstHalf = valid.slice(0, mid);
  const secondHalf = valid.slice(valid.length - mid);

  const avgFirst = firstHalf.reduce((s, l) => s + l.splitPaceSecPerKm, 0) / firstHalf.length;
  const avgSecond = secondHalf.reduce((s, l) => s + l.splitPaceSecPerKm, 0) / secondHalf.length;
  const diff = avgSecond - avgFirst; // negative = 2nd half faster

  if (diff <= -2) return 'negative_split';
  if (Math.abs(diff) <= 5) return 'even_pacing';
  return 'positive_split';
}

// === Hydration & Fueling Reminder ===

export interface HydrationAlertConfig {
  enabled: boolean;
  intervalMinutes: number;
}

export const DEFAULT_HYDRATION_ALERT: Readonly<HydrationAlertConfig> = Object.freeze({
  enabled: false,
  intervalMinutes: 15,
});

export function normalizeHydrationConfig(
  raw?: Partial<HydrationAlertConfig> | null,
  base: Readonly<HydrationAlertConfig> = DEFAULT_HYDRATION_ALERT
): HydrationAlertConfig {
  const enabled = typeof raw?.enabled === 'boolean' ? raw.enabled : base.enabled;
  const rawMins = Number(raw?.intervalMinutes);
  const intervalMinutes =
    Number.isFinite(rawMins) && rawMins > 0
      ? Math.max(5, Math.min(60, Math.round(rawMins)))
      : base.intervalMinutes;
  return { enabled, intervalMinutes };
}

