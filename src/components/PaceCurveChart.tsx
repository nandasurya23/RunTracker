'use client';

import type { LapRecord } from '@/engines/workout-manager';
import { evaluateSplitPacingVerdict } from '@/engines/virtual-pacer';
import { useI18n } from '@/lib/i18n';
import { formatPaceShort } from '@/lib/formatters';

interface PaceCurveChartProps {
  laps: ReadonlyArray<LapRecord>;
}

/**
 * Pure SVG responsive Pace Curve Chart (zero external chart libraries).
 * Higher point = faster pace (sportwatch convention), with automatic
 * Negative Split / Even Pacing verdict badge.
 */
export function PaceCurveChart({ laps }: PaceCurveChartProps) {
  const { tr } = useI18n();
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
  const minPace = Math.min(...paces); // fastest
  const maxPace = Math.max(...paces); // slowest
  const span = Math.max(15, maxPace - minPace);
  const padMin = Math.max(60, minPace - span * 0.15);
  const padMax = maxPace + span * 0.15;

  const W = 320;
  const H = 104;
  const padX = 24;
  const padTop = 14;
  const padBot = 22;
  const plotW = W - padX * 2;
  const plotH = H - padTop - padBot;

  const points = validLaps.map((lap, idx) => {
    const x =
      validLaps.length === 1
        ? W / 2
        : padX + (idx / (validLaps.length - 1)) * plotW;
    // Invert Y: faster pace (smaller sec/km) sits HIGHER on the chart
    const norm = (lap.splitPaceSecPerKm - padMin) / Math.max(1, padMax - padMin);
    const y = padTop + norm * plotH;
    return { x, y, lap };
  });

  const linePath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  return (
    <div className="pace-chart-card">
      <div className="pace-chart-header">
        <span className="metric-label">{tr('PACE CURVE', 'KURVA PACE')}</span>
        {verdict === 'negative_split' && (
          <span className="verdict-pill verdict-good">Negative Split</span>
        )}
        {verdict === 'even_pacing' && (
          <span className="verdict-pill verdict-neutral">{tr('Even Pacing', 'Pace Stabil')}</span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="pace-chart-svg"
        role="img"
        aria-label="Lap pace progression chart"
      >
        <defs>
          <linearGradient id="paceAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#00dc82" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#00dc82" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        <line
          x1={padX}
          y1={padTop}
          x2={W - padX}
          y2={padTop}
          stroke="rgba(148,163,184,0.16)"
          strokeDasharray="3 3"
        />
        <line
          x1={padX}
          y1={padTop + plotH}
          x2={W - padX}
          y2={padTop + plotH}
          stroke="rgba(148,163,184,0.16)"
        />

        <path d={areaPath} fill="url(#paceAreaGrad)" />
        <path
          d={linePath}
          fill="none"
          stroke="#00dc82"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {points.map((p) => {
          const isBest = p.lap.splitPaceSecPerKm === minPace;
          return (
            <g key={`${p.lap.isManual ? 'm' : 'a'}-${p.lap.lapNumber}`}>
              <circle
                cx={p.x}
                cy={p.y}
                r={isBest ? 4.5 : 3}
                fill={isBest ? '#f8fafc' : '#00dc82'}
                stroke="#0b0d10"
                strokeWidth="1.5"
              />
              <text
                x={p.x}
                y={H - 5}
                textAnchor="middle"
                fontSize="9"
                fill="#94a3b8"
              >
                {p.lap.isManual ? `L${p.lap.lapNumber}` : `${p.lap.lapNumber}K`}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="pace-chart-footer tabular-nums">
        <span>Fastest: {formatPaceShort(minPace)} /km</span>
        <span>Slowest: {formatPaceShort(maxPace)} /km</span>
      </div>
    </div>
  );
}
