import { describe, expect, it } from 'vitest';
import {
  computeVirtualPacerSnapshot,
  evaluateSplitPacingVerdict,
  normalizeVirtualPacerConfig,
} from '@/engines/virtual-pacer';

describe('Virtual Pacer & Split Pacing Verdict', () => {
  it('computes ahead, on_target, and behind deltas accurately', () => {
    const cfg = normalizeVirtualPacerConfig({ enabled: true, targetPaceSecPerKm: 300 }); // 5:00/km = 3.333 m/s
    // At 60s, expected distance = 200m
    const ahead = computeVirtualPacerSnapshot(cfg, 60000, 225);
    expect(ahead?.status).toBe('ahead');
    expect(ahead?.label).toBe('+25m Ahead');

    const onTarget = computeVirtualPacerSnapshot(cfg, 60000, 202);
    expect(onTarget?.status).toBe('on_target');
    expect(onTarget?.label).toBe('On Target');

    const behind = computeVirtualPacerSnapshot(cfg, 60000, 180);
    expect(behind?.status).toBe('behind');
    expect(behind?.label).toBe('-20m Behind');

    expect(computeVirtualPacerSnapshot({ enabled: false, targetPaceSecPerKm: 300 }, 60000, 200)).toBeNull();
  });

  it('detects Negative Split, Even Pacing, and Positive Split cleanly', () => {
    expect(
      evaluateSplitPacingVerdict([
        { splitPaceSecPerKm: 340 },
        { splitPaceSecPerKm: 335 },
        { splitPaceSecPerKm: 320 },
        { splitPaceSecPerKm: 310 },
      ])
    ).toBe('negative_split');

    expect(
      evaluateSplitPacingVerdict([
        { splitPaceSecPerKm: 330 },
        { splitPaceSecPerKm: 332 },
        { splitPaceSecPerKm: 331 },
        { splitPaceSecPerKm: 333 },
      ])
    ).toBe('even_pacing');

    expect(
      evaluateSplitPacingVerdict([
        { splitPaceSecPerKm: 310 },
        { splitPaceSecPerKm: 340 },
      ])
    ).toBe('positive_split');

    // Manual laps should not skew 1 KM pacing verdict
    expect(evaluateSplitPacingVerdict([{ splitPaceSecPerKm: 300, isManual: true }])).toBeNull();
  });
});
