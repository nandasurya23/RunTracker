import {
  formatDateTime,
  formatDistanceKm,
  formatDuration,
  formatPaceShort,
  getEffortLabel,
  getModeLabel,
} from '@/lib/formatters';
import type { AdaptiveStoryPalette } from '@/lib/photo-tone';
import type { StoryCardData } from '@/lib/story-card';
import type { StoryTemplateHelpers } from '@/lib/story-templates';

const W = 1080;
const H = 1920;
const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif';

/**
 * Template 7: KM Splits Breakdown (No Route Map)
 * Displays horizontal pace bars per KM with Best KM highlight.
 */
export function renderSplitsTemplate(
  ctx: CanvasRenderingContext2D,
  data: StoryCardData,
  bgImg: HTMLImageElement | null | undefined,
  p: AdaptiveStoryPalette,
  h: StoryTemplateHelpers
): void {
  if (bgImg) {
    h.drawCoverImage(ctx, bgImg, W, H, { x: 0, y: 0, w: W, h: H, scrim: true, scrimRgb: p.scrimRgb });
  } else {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, p.isLight ? '#f4f6f9' : '#080b10');
    grad.addColorStop(1, p.isLight ? '#e6edf5' : '#111822');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  // Top Header
  h.drawBrandLogoCanvas(ctx, 80, 100, 56, p.isLight);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = p.primaryText;
  ctx.font = `800 32px ${FONT}`;
  ctx.fillText('PACELINE', 152, 128);

  ctx.textAlign = 'right';
  ctx.fillStyle = p.secondaryText;
  ctx.font = `600 26px ${FONT}`;
  ctx.fillText(formatDateTime(data.startedAtMs), W - 80, 128, 520);

  // Clean Symmetrical Hero Summary Card
  const topY = 206;
  const topH = 388;
  ctx.fillStyle = p.surfaceGlass;
  ctx.strokeStyle = p.hairline;
  ctx.lineWidth = 2;
  h.traceRoundedRect(ctx, 72, topY, W - 144, topH, 38);
  ctx.fill();
  ctx.stroke();

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  ctx.fillStyle = p.accent;
  ctx.font = `800 26px ${FONT}`;
  ctx.fillText(`${getModeLabel(data.activityMode).toUpperCase()}  •  PACING SPLITS`, W / 2, topY + 66);

  const distStr = formatDistanceKm(data.distanceMeters);
  ctx.fillStyle = p.primaryText;
  ctx.font = `900 144px ${FONT}`;
  const dW = ctx.measureText(distStr).width;
  const distCenterX = W / 2 - 38;
  ctx.fillText(distStr, distCenterX, topY + 210);

  ctx.textAlign = 'left';
  ctx.fillStyle = p.accent;
  ctx.font = `800 44px ${FONT}`;
  ctx.fillText('KM', distCenterX + dW / 2 + 14, topY + 204);

  // Hairline divider inside hero card
  ctx.strokeStyle = p.hairline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(124, topY + 256);
  ctx.lineTo(W - 124, topY + 256);
  ctx.stroke();

  // Balanced 2-column footer inside hero card
  const heroCols = [
    { label: 'AVG PACE', val: `${formatPaceShort(data.averagePaceSecPerKm)} /km` },
    { label: 'MOVING TIME', val: formatDuration(data.movingTimeMs) },
  ];
  heroCols.forEach((c, idx) => {
    const cx = idx === 0 ? 72 + (W - 144) * 0.27 : 72 + (W - 144) * 0.73;
    ctx.textAlign = 'center';
    ctx.fillStyle = p.mutedText;
    ctx.font = `700 22px ${FONT}`;
    ctx.fillText(c.label, cx, topY + 302);
    ctx.fillStyle = p.primaryText;
    ctx.font = `800 44px ${FONT}`;
    ctx.fillText(c.val, cx, topY + 356);
  });

  // Main KM Splits Table (strictly full 1 KM auto laps; exclude short manual laps)
  const validLaps = (data.laps || []).filter(
    (l) =>
      !l.isManual &&
      (typeof l.lapDistanceMeters !== 'number' || l.lapDistanceMeters >= 995) &&
      typeof l.splitPaceSecPerKm === 'number' &&
      Number.isFinite(l.splitPaceSecPerKm) &&
      l.splitPaceSecPerKm > 0
  );

  const panelY = topY + topH + 34;

  if (validLaps.length > 0) {
    const useTwoCols = validLaps.length > 8;
    const shown = validLaps.slice(0, useTwoCols ? 16 : 8);
    const fastest = Math.min(...shown.map((l) => l.splitPaceSecPerKm));
    const rowsPerCol = useTwoCols ? Math.ceil(shown.length / 2) : shown.length;
    const rowH = useTwoCols ? 96 : 104;
    const extraFoot = validLaps.length > shown.length ? 56 : 26;
    const panelH = 122 + rowsPerCol * rowH + extraFoot;

    ctx.fillStyle = p.surfaceGlass;
    ctx.strokeStyle = p.hairline;
    ctx.lineWidth = 2;
    h.traceRoundedRect(ctx, 72, panelY, W - 144, panelH, 38);
    ctx.fill();
    ctx.stroke();

    // Table Header
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = p.mutedText;
    ctx.font = `800 22px ${FONT}`;
    if (!useTwoCols) {
      ctx.textAlign = 'left';
      ctx.fillText('KILOMETER', 120, panelY + 64);
      ctx.textAlign = 'right';
      ctx.fillText('PACE', W - 120, panelY + 64);
    } else {
      const midX = W / 2;
      ctx.textAlign = 'left';
      ctx.fillText('KM', 114, panelY + 64);
      ctx.fillText('KM', midX + 34, panelY + 64);
      ctx.textAlign = 'right';
      ctx.fillText('PACE', midX - 34, panelY + 64);
      ctx.fillText('PACE', W - 114, panelY + 64);
    }

    ctx.strokeStyle = p.hairline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(114, panelY + 86);
    ctx.lineTo(W - 114, panelY + 86);
    ctx.stroke();

    shown.forEach((lap, idx) => {
      const isFastest = lap.splitPaceSecPerKm === fastest;
      const kmNum = lap.lapNumber ?? lap.lapIndex ?? idx + 1;
      const paceText = `${isFastest ? '★ ' : ''}${formatPaceShort(lap.splitPaceSecPerKm)} /km`;

      if (!useTwoCols) {
        const cy = panelY + 106 + idx * rowH + rowH / 2;
        if (idx > 0) {
          ctx.strokeStyle = p.hairline;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(120, cy - rowH / 2);
          ctx.lineTo(W - 120, cy - rowH / 2);
          ctx.stroke();
        }
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillStyle = isFastest ? p.accent : p.secondaryText;
        ctx.font = `800 34px ${FONT}`;
        ctx.fillText(`KM ${kmNum}`, 120, cy);

        ctx.textAlign = 'right';
        ctx.fillStyle = isFastest ? p.accent : p.primaryText;
        ctx.font = `800 38px ${FONT}`;
        ctx.fillText(paceText, W - 120, cy);
      } else {
        const col = idx < rowsPerCol ? 0 : 1;
        const row = col === 0 ? idx : idx - rowsPerCol;
        const cy = panelY + 104 + row * rowH + rowH / 2;
        const leftX = col === 0 ? 114 : W / 2 + 34;
        const rightX = col === 0 ? W / 2 - 34 : W - 114;

        if (row > 0) {
          ctx.strokeStyle = p.hairline;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(leftX, cy - rowH / 2);
          ctx.lineTo(rightX, cy - rowH / 2);
          ctx.stroke();
        }
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillStyle = isFastest ? p.accent : p.secondaryText;
        ctx.font = `800 30px ${FONT}`;
        ctx.fillText(`KM ${kmNum}`, leftX, cy);

        ctx.textAlign = 'right';
        ctx.fillStyle = isFastest ? p.accent : p.primaryText;
        ctx.font = `800 32px ${FONT}`;
        ctx.fillText(paceText, rightX, cy);
      }
    });

    if (validLaps.length > shown.length) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = p.mutedText;
      ctx.font = `600 24px ${FONT}`;
      ctx.fillText(`+ ${validLaps.length - shown.length} more KM splits`, W / 2, panelY + panelH - 26);
    }
  } else {
    // Clean compact card when run is < 1 KM
    const emptyH = 220;
    ctx.fillStyle = p.surfaceGlass;
    ctx.strokeStyle = p.hairline;
    ctx.lineWidth = 2;
    h.traceRoundedRect(ctx, 72, panelY, W - 144, emptyH, 38);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = p.primaryText;
    ctx.font = `800 34px ${FONT}`;
    ctx.fillText('No 1 KM splits yet', W / 2, panelY + 98);
    ctx.fillStyle = p.secondaryText;
    ctx.font = `600 26px ${FONT}`;
    ctx.fillText('Complete at least 1.00 KM to list KM 1, KM 2, ... splits', W / 2, panelY + 148, W - 220);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = p.mutedText;
  ctx.font = `600 24px ${FONT}`;
  ctx.fillText('PACELINE  •  PACING SPLITS', W / 2, H - 72);
  ctx.textAlign = 'left';
}

/**
 * Template 8: Pure Bold Typography (No Route, No Boxes — Photo-First Flex)
 * Leaves upper 55% open for the runner's photo; sculptural stacked numbers at bottom-left.
 */
export function renderKineticTypeTemplate(
  ctx: CanvasRenderingContext2D,
  data: StoryCardData,
  bgImg: HTMLImageElement | null | undefined,
  p: AdaptiveStoryPalette,
  h: StoryTemplateHelpers
): void {
  if (bgImg) {
    h.drawCoverImage(ctx, bgImg, W, H, { x: 0, y: 0, w: W, h: H, scrim: true, scrimRgb: p.scrimRgb });
  } else {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    if (p.isLight) {
      grad.addColorStop(0, '#f8fafc');
      grad.addColorStop(1, '#dce6f2');
    } else {
      grad.addColorStop(0, '#07090d');
      grad.addColorStop(0.6, '#0d141c');
      grad.addColorStop(1, '#061914');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  // Minimal floating top signature (leaves center/top photo completely unobstructed)
  h.drawBrandLogoCanvas(ctx, 80, 108, 52, p.isLight);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = p.primaryText;
  ctx.font = `800 30px ${FONT}`;
  ctx.fillText('PACELINE', 148, 134);

  ctx.textAlign = 'right';
  ctx.fillStyle = p.secondaryText;
  ctx.font = `600 26px ${FONT}`;
  ctx.fillText(
    `${getModeLabel(data.activityMode).toUpperCase()}  •  ${formatDateTime(data.startedAtMs)}`,
    W - 80,
    134,
    600
  );

  // Sculptural stacked typography anchored cleanly at bottom-left (no boxes, no route)
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  const distStr = formatDistanceKm(data.distanceMeters);
  ctx.fillStyle = p.primaryText;
  ctx.font = `900 244px ${FONT}`;
  ctx.fillText(distStr, 72, 1320, W - 260);
  const dW = Math.min(ctx.measureText(distStr).width, W - 260);
  ctx.fillStyle = p.accent;
  ctx.font = `800 68px ${FONT}`;
  ctx.fillText('KM', 72 + dW + 20, 1312);

  // Stacked clean Pace + Time right beneath
  ctx.fillStyle = p.primaryText;
  ctx.font = `800 108px ${FONT}`;
  ctx.fillText(formatPaceShort(data.averagePaceSecPerKm), 78, 1486);
  ctx.fillStyle = p.mutedText;
  ctx.font = `700 30px ${FONT}`;
  ctx.fillText('AVG PACE / KM', 80, 1532);

  ctx.fillStyle = p.primaryText;
  ctx.font = `800 108px ${FONT}`;
  ctx.fillText(formatDuration(data.movingTimeMs), 78, 1692);
  ctx.fillStyle = p.mutedText;
  ctx.font = `700 30px ${FONT}`;
  ctx.fillText('MOVING TIME', 80, 1738);

  // Optional right-aligned badge (Best KM or Elevation or Effort)
  const badgeVal = data.bestLapPaceSecPerKm
    ? formatPaceShort(data.bestLapPaceSecPerKm)
    : data.elevationGainMeters
      ? `+${data.elevationGainMeters}m`
      : getEffortLabel(data.effortRating);
  const badgeLbl = data.bestLapPaceSecPerKm
    ? 'BEST KM'
    : data.elevationGainMeters
      ? 'ELEV GAIN'
      : 'EFFORT';

  if (badgeVal) {
    ctx.textAlign = 'right';
    ctx.fillStyle = p.accent;
    ctx.font = `800 64px ${FONT}`;
    ctx.fillText(badgeVal, W - 80, 1692, 360);
    ctx.fillStyle = p.mutedText;
    ctx.font = `700 28px ${FONT}`;
    ctx.fillText(badgeLbl, W - 80, 1738);
    ctx.textAlign = 'left';
  }
}
