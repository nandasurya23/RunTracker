'use client';

import { useState } from 'react';
import type { LapRecord } from '@/engines/workout-manager';
import { evaluateSplitPacingVerdict } from '@/engines/virtual-pacer';
import { GlossaryHint } from '@/components/GlossaryHint';
import { useI18n } from '@/lib/i18n';
import { formatPaceShort } from '@/lib/formatters';

interface PaceCurveChartProps {
  laps: ReadonlyArray<LapRecord>;
  targetPaceSecPerKm?: number | null;
}

/**
 * Pure SVG responsive Pace Curve Chart (zero external chart libraries).
 * Higher point = faster pace (sportwatch convention), with interactive KM inspection,
 * optional target pace line, and automatic Negative Split / Even Pacing verdict badge.
 */
export function PaceCurveChart({ laps, targetPaceSecPerKm }: PaceCurveChartProps) {
  const { tr } = useI18n();
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const validLaps = laps.filter(
    (l) =>
      !l.isManual &&
      typeof l.splitPaceSecPerKm === 'number' &&
      Number.isFinite(l.splitPaceSecPerKm) &&
      l.splitPaceSecPerKm > 0
  );
  if (validLaps.length < 2) return null;

  const verdict = evaluateSplitPacingVerdict(validLaps);
  const paces = validLaps.map((l) => l.splitPaceSecPerKm);
  const hasTarget =
    typeof targetPaceSecPerKm === 'number' &&
    Number.isFinite(targetPaceSecPerKm) &&
    targetPaceSecPerKm > 0;
  const allVals = hasTarget ? [...paces, targetPaceSecPerKm] : paces;
  const minPace = Math.min(...paces); // fastest lap
  const maxPace = Math.max(...paces); // slowest lap
  const scaleMin = Math.min(...allVals);
  const scaleMax = Math.max(...allVals);
  const span = Math.max(15, scaleMax - scaleMin);
  const padMin = Math.max(60, scaleMin - span * 0.15);
  const padMax = scaleMax + span * 0.15;

  const W = 320;
  const H = 104;
  const padX = 24;
  const padTop = 14;
  const padBot = 22;
  const plotW = W - padX * 2;
  const plotH = H - padTop - padBot;

  const yForPace = (paceSec: number) => {
    const norm = (paceSec - padMin) / Math.max(1, padMax - padMin);
    return padTop + norm * plotH;
  };

  const targetY = hasTarget ? yForPace(targetPaceSecPerKm) : null;

  const points = validLaps.map((lap, idx) => {
    const x =
      validLaps.length === 1
        ? W / 2
        : padX + (idx / (validLaps.length - 1)) * plotW;
    // Invert Y: faster pace (smaller sec/km) sits HIGHER on the chart
    const y = yForPace(lap.splitPaceSecPerKm);
    return { x, y, lap };
  });

  const linePath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const selectedPoint =
    selectedIdx !== null && selectedIdx >= 0 && selectedIdx < points.length
      ? points[selectedIdx]
      : null;

  return (
    <div className="pace-chart-section">
      <div className="pace-chart-header">
        <span className="metric-label">
          {tr('PACE CURVE (↑ FASTER)', 'KURVA PACE (↑ LEBIH CEPAT)')}
        </span>
        {verdict === 'negative_split' && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span className="verdict-pill verdict-good">
              {tr('Negative Split', 'Negative Split (Akhir Lebih Cepat)')}
            </span>
            <GlossaryHint term="negative_split" />
          </span>
        )}
        {verdict === 'even_pacing' && (
          <span className="verdict-pill verdict-neutral">{tr('Even Pacing', 'Pace Stabil')}</span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="pace-chart-svg"
        role="img"
        aria-label={tr('Lap pace progression chart', 'Grafik progresi pace per lap')}
      >
        <line
          x1={padX}
          y1={padTop}
          x2={W - padX}
          y2={padTop}
          stroke="currentColor"
          strokeOpacity="0.12"
          strokeDasharray="3 3"
        />
        <line
          x1={padX}
          y1={padTop + plotH}
          x2={W - padX}
          y2={padTop + plotH}
          stroke="currentColor"
          strokeOpacity="0.14"
        />

        {targetY !== null && hasTarget && (
          <g>
            <line
              x1={padX}
              y1={targetY}
              x2={W - padX}
              y2={targetY}
              stroke="var(--color-accent-warning, #f59e0b)"
              strokeWidth="1.25"
              strokeDasharray="4 3"
              strokeOpacity="0.85"
            />
            <text
              x={W - padX}
              y={Math.max(padTop + 9, targetY - 4)}
              textAnchor="end"
              fontSize="9.5"
              fill="var(--color-text-muted)"
            >
              Target {formatPaceShort(targetPaceSecPerKm)}/km
            </text>
          </g>
        )}

        <path
          d={linePath}
          fill="none"
          stroke="var(--color-accent-primary)"
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {points.map((p, idx) => {
          const isBest = p.lap.splitPaceSecPerKm === minPace;
          const isSelected = selectedIdx === idx;
          const labelStep = points.length <= 10 ? 1 : Math.ceil(points.length / 8);
          const showLabel = idx === 0 || idx === points.length - 1 || idx % labelStep === 0;
          return (
            <g
              key={`${p.lap.isManual ? 'm' : 'a'}-${p.lap.lapNumber}`}
              style={{ cursor: 'pointer' }}
              onClick={() => setSelectedIdx((cur) => (cur === idx ? null : idx))}
            >
              <circle cx={p.x} cy={p.y} r={12} fill="transparent" />
              <circle
                cx={p.x}
                cy={p.y}
                r={isSelected ? 5.5 : isBest ? 4.5 : 3}
                fill={
                  isSelected || isBest
                    ? 'var(--color-text-primary)'
                    : 'var(--color-accent-primary)'
                }
                stroke="var(--color-bg-canvas)"
                strokeWidth="1.5"
              />
              {showLabel && (
                <text
                  x={p.x}
                  y={H - 5}
                  textAnchor="middle"
                  fontSize="10.5"
                  fill="var(--color-text-muted)"
                >
                  {p.lap.isManual ? `L${p.lap.lapNumber}` : `${p.lap.lapNumber}K`}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {selectedPoint && (
        <div className="setting-desc tabular-nums" style={{ textAlign: 'center', marginBottom: 4 }}>
          <strong>KM {selectedPoint.lap.lapNumber}</strong> ·{' '}
          {formatPaceShort(selectedPoint.lap.splitPaceSecPerKm)} /km
          {hasTarget
            ? (() => {
                const diff = Math.round(selectedPoint.lap.splitPaceSecPerKm - targetPaceSecPerKm);
                const sign = diff > 0 ? '+' : '';
                return ` (${sign}${diff}${tr('s vs target', ' dtk vs target')})`;
              })()
            : ''}
        </div>
      )}

      <div className="pace-chart-footer tabular-nums">
        <span>
          {tr('Fastest', 'Tercepat')}: {formatPaceShort(minPace)} /km
        </span>
        <span>
          {tr('Slowest', 'Terpelan')}: {formatPaceShort(maxPace)} /km
        </span>
      </div>
    </div>
  );
}
