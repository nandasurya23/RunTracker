import { INTERVAL_PHASES } from '@/engines/interval-guide';
import type { EffortRating, RoutePoint, RouteSegment } from '@/engines/workout-manager';
import {
  formatDateTime,
  formatDistanceKm,
  formatDuration,
  formatPaceShort,
  getEffortLabel,
  getModeLabel,
} from '@/lib/formatters';
import {
  metersPerPixel,
  projectToWorldPx,
  simplifyScreenPointsRDP,
  traceSmoothPath,
  type ScreenPoint,
} from '@/lib/route-geometry';

export type StoryCardTheme = 'dark' | 'light' | 'transparent';

export interface StoryCardData {
  activityMode: string;
  startedAtMs: number | null;
  distanceMeters: number;
  averagePaceSecPerKm: number | null;
  movingTimeMs: number;
  steps?: number | null;
  effortRating?: EffortRating;
  elevationGainMeters?: number | null;
  bestLapPaceSecPerKm?: number | null;
  segments: ReadonlyArray<RouteSegment>;
}

const STORY_W = 1080;
const STORY_H = 1920;

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawBrandLogoCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  isLight: boolean
): void {
  const s = size / 512;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);

  // Squircle badge
  ctx.fillStyle = isLight ? '#0f172a' : '#0b0d10';
  traceRoundedRect(ctx, 0, 0, 512, 512, 116);
  ctx.fill();

  ctx.strokeStyle = isLight ? '#334155' : '#1f2937';
  ctx.lineWidth = 14;
  traceRoundedRect(ctx, 20, 20, 472, 472, 98);
  ctx.stroke();

  // Baseline track
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 16;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(84, 368);
  ctx.lineTo(428, 368);
  ctx.stroke();

  // Kinetic pace-line route
  ctx.strokeStyle = '#00dc82';
  ctx.lineWidth = 44;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(112, 368);
  ctx.lineTo(178, 268);
  ctx.lineTo(244, 312);
  ctx.lineTo(340, 156);
  ctx.lineTo(396, 196);
  ctx.stroke();

  // Start anchor
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(112, 368, 26, 0, Math.PI * 2);
  ctx.fill();

  // Live GPS finish beacon
  ctx.fillStyle = 'rgba(0, 220, 130, 0.24)';
  ctx.beginPath();
  ctx.arc(396, 196, 46, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#00dc82';
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(396, 196, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawRouteInBox(
  ctx: CanvasRenderingContext2D,
  segments: ReadonlyArray<RouteSegment>,
  box: { x: number; y: number; w: number; h: number },
  theme: StoryCardTheme
): void {
  const allPts: RoutePoint[] = [];
  for (const seg of segments) {
    for (const pt of seg.points || []) allPts.push(pt);
  }
  if (allPts.length < 2) {
    ctx.fillStyle = theme === 'light' ? '#64748b' : 'rgba(248, 250, 252, 0.5)';
    ctx.font = '600 32px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('No GPS route recorded', box.x + box.w / 2, box.y + box.h / 2);
    return;
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const pt of allPts) {
    if (pt.lat < minLat) minLat = pt.lat;
    if (pt.lat > maxLat) maxLat = pt.lat;
    if (pt.lng < minLng) minLng = pt.lng;
    if (pt.lng > maxLng) maxLng = pt.lng;
  }

  const nw = projectToWorldPx(maxLat, minLng, 16);
  const se = projectToWorldPx(minLat, maxLng, 16);
  const midLat = (minLat + maxLat) / 2;
  // Clamp minimum bounding span to ~60m so short routes stay proportional (no extreme GPS jitter zoom)
  const minSpanWorldPx = 60 / Math.max(0.1, metersPerPixel(midLat, 16));
  const spanX = Math.max(minSpanWorldPx, Math.abs(se.x - nw.x));
  const spanY = Math.max(minSpanWorldPx, Math.abs(se.y - nw.y));
  const pad = 76;
  const scale = Math.min((box.w - pad * 2) / spanX, (box.h - pad * 2) / spanY);
  const midWorldX = (nw.x + se.x) / 2;
  const midWorldY = (nw.y + se.y) / 2;
  const centerX = box.x + box.w / 2;
  const centerY = box.y + box.h / 2;

  const toScreen = (pt: RoutePoint): ScreenPoint => {
    const wp = projectToWorldPx(pt.lat, pt.lng, 16);
    return {
      x: centerX + (wp.x - midWorldX) * scale,
      y: centerY + (wp.y - midWorldY) * scale,
    };
  };

  const getStroke = (phase: string | undefined): string => {
    if (phase === INTERVAL_PHASES.WALK) return theme === 'light' ? '#0284c7' : '#38bdf8';
    if (phase === INTERVAL_PHASES.COOLDOWN) return theme === 'light' ? '#7c3aed' : '#a78bfa';
    return theme === 'light' ? '#059669' : '#00dc82';
  };

  let firstPt: ScreenPoint | null = null;
  let lastPt: ScreenPoint | null = null;

  ctx.save();
  traceRoundedRect(ctx, box.x, box.y, box.w, box.h, 36);
  ctx.clip();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const seg of segments) {
    const pts = seg.points || [];
    if (pts.length < 2) continue;
    const screenPts = pts.map(toScreen);
    if (!firstPt) firstPt = screenPts[0];
    lastPt = screenPts[screenPts.length - 1];

    const runs: Array<{ phase: string; pts: ScreenPoint[] }> = [];
    let activePhase = pts[1].phaseType || pts[0].phaseType || INTERVAL_PHASES.RUN;
    let cur: ScreenPoint[] = [screenPts[0]];
    for (let i = 1; i < pts.length; i += 1) {
      const p = pts[i].phaseType || INTERVAL_PHASES.RUN;
      cur.push(screenPts[i]);
      if (p !== activePhase) {
        runs.push({ phase: activePhase, pts: simplifyScreenPointsRDP(cur, 4.0) });
        activePhase = p;
        cur = [screenPts[i]];
      }
    }
    if (cur.length >= 2) {
      runs.push({ phase: activePhase, pts: simplifyScreenPointsRDP(cur, 4.0) });
    }

    ctx.strokeStyle = theme === 'light' ? '#ffffff' : 'rgba(7, 19, 14, 0.85)';
    ctx.lineWidth = 18;
    for (const r of runs) {
      traceSmoothPath(ctx, r.pts);
      ctx.stroke();
    }

    ctx.lineWidth = 11;
    for (const r of runs) {
      traceSmoothPath(ctx, r.pts);
      ctx.strokeStyle = getStroke(r.phase);
      ctx.stroke();
    }
  }

  if (firstPt) {
    ctx.beginPath();
    ctx.arc(firstPt.x, firstPt.y, 13, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#07130e';
    ctx.stroke();
  }
  if (lastPt) {
    ctx.beginPath();
    ctx.arc(lastPt.x, lastPt.y, 14, 0, Math.PI * 2);
    ctx.fillStyle = '#ef4444';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }
  ctx.restore();
}

export function renderStoryCardCanvas(
  canvas: HTMLCanvasElement,
  data: StoryCardData,
  theme: StoryCardTheme
): void {
  canvas.width = STORY_W;
  canvas.height = STORY_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, STORY_W, STORY_H);

  const isLight = theme === 'light';
  const isTransparent = theme === 'transparent';

  if (!isTransparent) {
    ctx.fillStyle = isLight ? '#f3f5f8' : '#0b0d10';
    ctx.fillRect(0, 0, STORY_W, STORY_H);
  }

  const primaryText = isLight ? '#0b0d10' : '#f8fafc';
  const secondaryText = isLight ? '#475569' : '#94a3b8';
  const accentText = isLight ? '#059669' : '#00dc82';
  const cardBg = isTransparent
    ? 'rgba(11, 13, 16, 0.56)'
    : isLight
      ? '#ffffff'
      : '#14181f';
  const borderStroke = isTransparent
    ? 'rgba(248, 250, 252, 0.16)'
    : isLight
      ? '#cbd5e1'
      : '#262e3b';

  // Top Header (PACELINE Logo + Wordmark + Mode + Date)
  drawBrandLogoCanvas(ctx, 84, 100, 68, isLight);
  ctx.textAlign = 'left';
  ctx.fillStyle = isLight ? '#0f172a' : '#f8fafc';
  ctx.font = '800 44px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('PACELINE', 170, 149);

  const modeLabel = getModeLabel(data.activityMode);
  const effortLabel = getEffortLabel(data.effortRating);
  const subMeta = [modeLabel, effortLabel, formatDateTime(data.startedAtMs)]
    .filter(Boolean)
    .join('  •  ');
  ctx.fillStyle = isTransparent ? 'rgba(248, 250, 252, 0.85)' : secondaryText;
  ctx.font = '600 30px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(subMeta, 84, 214);

  // Route Visual Container
  const mapBox = { x: 84, y: 268, w: STORY_W - 168, h: 860 };
  if (!isTransparent) {
    ctx.fillStyle = isLight ? '#e8edf3' : '#10141a';
    ctx.strokeStyle = borderStroke;
    ctx.lineWidth = 3;
    traceRoundedRect(ctx, mapBox.x, mapBox.y, mapBox.w, mapBox.h, 36);
    ctx.fill();
    ctx.stroke();
  }
  drawRouteInBox(ctx, data.segments, mapBox, theme);

  // Hero Distance Block
  const metricsY = 1210;
  ctx.fillStyle = cardBg;
  ctx.strokeStyle = borderStroke;
  ctx.lineWidth = 3;
  traceRoundedRect(ctx, 84, metricsY, STORY_W - 168, 540, 36);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = isTransparent ? 'rgba(248, 250, 252, 0.78)' : secondaryText;
  ctx.font = '700 28px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('TOTAL DISTANCE', STORY_W / 2, metricsY + 86);

  const distStr = formatDistanceKm(data.distanceMeters);
  ctx.fillStyle = primaryText;
  ctx.font = '800 184px -apple-system, BlinkMacSystemFont, sans-serif';
  const distWidth = ctx.measureText(distStr).width;
  ctx.fillText(distStr, STORY_W / 2 - 42, metricsY + 258);

  ctx.fillStyle = accentText;
  ctx.font = '800 52px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('KM', STORY_W / 2 - 42 + distWidth / 2 + 16, metricsY + 254);

  // Divider line
  ctx.strokeStyle = borderStroke;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(140, metricsY + 320);
  ctx.lineTo(STORY_W - 140, metricsY + 320);
  ctx.stroke();

  // Secondary 2 or 3 columns (Avg Pace, Moving Time, optional Steps / Best KM / Elev Gain)
  const hasSteps =
    data.activityMode === 'walk' &&
    typeof data.steps === 'number' &&
    Number.isFinite(data.steps);
  const hasBestKm =
    typeof data.bestLapPaceSecPerKm === 'number' && Number.isFinite(data.bestLapPaceSecPerKm);
  const hasElev =
    typeof data.elevationGainMeters === 'number' && Number.isFinite(data.elevationGainMeters);
  const cols = hasSteps
    ? [
        { label: 'AVG PACE', value: `${formatPaceShort(data.averagePaceSecPerKm)} /km` },
        { label: 'MOVING TIME', value: formatDuration(data.movingTimeMs) },
        { label: 'STEPS', value: data.steps!.toLocaleString('en-US') },
      ]
    : hasBestKm
      ? [
          { label: 'AVG PACE', value: `${formatPaceShort(data.averagePaceSecPerKm)} /km` },
          { label: 'MOVING TIME', value: formatDuration(data.movingTimeMs) },
          { label: 'BEST KM', value: `${formatPaceShort(data.bestLapPaceSecPerKm)} /km` },
        ]
      : hasElev
        ? [
            { label: 'AVG PACE', value: `${formatPaceShort(data.averagePaceSecPerKm)} /km` },
            { label: 'MOVING TIME', value: formatDuration(data.movingTimeMs) },
            { label: 'ELEV GAIN', value: `+${data.elevationGainMeters} m` },
          ]
        : [
            { label: 'AVG PACE', value: `${formatPaceShort(data.averagePaceSecPerKm)} /km` },
            { label: 'MOVING TIME', value: formatDuration(data.movingTimeMs) },
          ];

  const innerW = STORY_W - 168;
  const colW = innerW / cols.length;
  ctx.textAlign = 'center';
  cols.forEach((c, idx) => {
    const cx = 84 + colW * idx + colW / 2;
    ctx.fillStyle = isTransparent ? 'rgba(248, 250, 252, 0.72)' : secondaryText;
    ctx.font = '700 26px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(c.label, cx, metricsY + 392);

    ctx.fillStyle = primaryText;
    ctx.font = '800 56px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(c.value, cx, metricsY + 468);
  });

  // Subtle footer watermark
  ctx.textAlign = 'center';
  ctx.fillStyle = isTransparent ? 'rgba(248, 250, 252, 0.65)' : secondaryText;
  ctx.font = '600 26px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('Recorded with PACELINE • GPS Running Tracker', STORY_W / 2, STORY_H - 76);
}

export async function exportStoryCanvasBlob(
  canvas: HTMLCanvasElement
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

export async function shareOrDownloadStoryBlob(
  blob: Blob,
  filename: string,
  preferNativeShare: boolean
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (
    preferNativeShare &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File !== 'undefined'
  ) {
    const file = new File([blob], filename, { type: 'image/png' });
    const shareData: ShareData = {
      title: 'My PACELINE Activity',
      files: [file],
    };
    if (!navigator.canShare || navigator.canShare(shareData)) {
      try {
        await navigator.share(shareData);
        return 'shared';
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          return 'cancelled';
        }
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}
