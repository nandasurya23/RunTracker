import {
  formatDateTime,
  formatDistanceKm,
  formatDuration,
  formatPaceShort,
  getModeLabel,
} from '@/lib/formatters';
import type { AdaptiveStoryPalette } from '@/lib/photo-tone';
import type { StoryCardData, StoryCardTheme } from '@/lib/story-card';

export interface StoryTemplateHelpers {
  traceRoundedRect: (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ) => void;
  drawBrandLogoCanvas: (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    isLight: boolean
  ) => void;
  drawRouteInBox: (
    ctx: CanvasRenderingContext2D,
    segments: StoryCardData['segments'],
    box: { x: number; y: number; w: number; h: number },
    theme: StoryCardTheme
  ) => void;
  drawCoverImage: (
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    w: number,
    h: number,
    rect?: { x: number; y: number; w: number; h: number; scrim?: boolean; scrimRgb?: string }
  ) => void;
}

const W = 1080;
const H = 1920;
const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif';

export function buildThirdMetric(data: StoryCardData): { label: string; val: string } {
  if (data.activityMode === 'walk' && typeof data.steps === 'number' && Number.isFinite(data.steps)) {
    return { label: 'STEPS', val: data.steps.toLocaleString('en-US') };
  }
  if (typeof data.bestLapPaceSecPerKm === 'number' && Number.isFinite(data.bestLapPaceSecPerKm)) {
    return { label: 'BEST KM', val: `${formatPaceShort(data.bestLapPaceSecPerKm)}/km` };
  }
  if (
    typeof data.elevationGainMeters === 'number' &&
    Number.isFinite(data.elevationGainMeters) &&
    data.elevationGainMeters > 0
  ) {
    return { label: 'ELEV GAIN', val: `+${Math.round(data.elevationGainMeters)} m` };
  }
  return { label: 'MODE', val: getModeLabel(data.activityMode) };
}

export function renderPosterTemplate(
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
    grad.addColorStop(1, p.isLight ? '#e4ebf3' : '#121a24');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = p.accent;
  ctx.font = `800 30px ${FONT}`;
  ctx.fillText(getModeLabel(data.activityMode).toUpperCase(), 84, 134);

  ctx.textAlign = 'right';
  ctx.fillStyle = p.secondaryText;
  ctx.font = `600 28px ${FONT}`;
  ctx.fillText(formatDateTime(data.startedAtMs), W - 84, 134, 580);

  ctx.textAlign = 'left';
  ctx.fillStyle = p.primaryText;
  ctx.font = `900 228px ${FONT}`;
  ctx.fillText(formatDistanceKm(data.distanceMeters), 78, 412, W - 160);

  ctx.fillStyle = p.accent;
  ctx.font = `800 56px ${FONT}`;
  ctx.fillText('KILOMETERS', 84, 488);

  ctx.strokeStyle = p.hairline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(84, 544);
  ctx.lineTo(W - 84, 544);
  ctx.stroke();

  const stats = [
    { label: 'AVG PACE', val: `${formatPaceShort(data.averagePaceSecPerKm)} /km` },
    { label: 'MOVING TIME', val: formatDuration(data.movingTimeMs) },
    buildThirdMetric(data),
  ];
  const colW = (W - 168) / 3;
  stats.forEach((s, idx) => {
    const x = 84 + idx * colW;
    ctx.textAlign = 'left';
    ctx.fillStyle = p.mutedText;
    ctx.font = `700 24px ${FONT}`;
    ctx.fillText(s.label, x, 608);
    ctx.fillStyle = p.primaryText;
    ctx.font = `800 48px ${FONT}`;
    ctx.fillText(s.val, x, 672, colW - 24);
  });

  const routeBox = { x: 84, y: 744, w: W - 168, h: 920 };
  if (!bgImg) {
    ctx.fillStyle = p.isLight ? 'rgba(15, 23, 42, 0.04)' : 'rgba(255, 255, 255, 0.03)';
    h.traceRoundedRect(ctx, routeBox.x, routeBox.y, routeBox.w, routeBox.h, 36);
    ctx.fill();
  }
  h.drawRouteInBox(ctx, data.segments, routeBox, p.routeTheme);

  ctx.strokeStyle = p.hairline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(84, H - 178);
  ctx.lineTo(W - 84, H - 178);
  ctx.stroke();

  h.drawBrandLogoCanvas(ctx, 84, H - 144, 54, p.isLight);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = p.primaryText;
  ctx.font = `800 30px ${FONT}`;
  ctx.fillText('PACELINE', 154, H - 117);

  ctx.textAlign = 'right';
  ctx.fillStyle = p.mutedText;
  ctx.font = `600 24px ${FONT}`;
  ctx.fillText('GPS RUNNING TRACKER', W - 84, H - 117);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

export function renderGlassTemplate(
  ctx: CanvasRenderingContext2D,
  data: StoryCardData,
  bgImg: HTMLImageElement | null | undefined,
  p: AdaptiveStoryPalette,
  h: StoryTemplateHelpers
): void {
  if (bgImg) {
    h.drawCoverImage(ctx, bgImg, W, H, { x: 0, y: 0, w: W, h: H, scrim: true, scrimRgb: p.scrimRgb });
  } else {
    const bg = ctx.createLinearGradient(0, 0, W, H);
    if (p.isLight) {
      bg.addColorStop(0, '#eef5f3');
      bg.addColorStop(0.55, '#e2edf5');
      bg.addColorStop(1, '#f3f5f8');
    } else {
      bg.addColorStop(0, '#071318');
      bg.addColorStop(0.55, '#0b1e1d');
      bg.addColorStop(1, '#080a0f');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(W * 0.78, H * 0.22, 40, W * 0.78, H * 0.22, 540);
    glow.addColorStop(0, p.isLight ? 'rgba(5, 150, 105, 0.16)' : 'rgba(0, 220, 130, 0.28)');
    glow.addColorStop(1, 'rgba(0, 220, 130, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  }

  ctx.fillStyle = p.surfaceBadge;
  h.traceRoundedRect(ctx, 76, 104, 310, 82, 41);
  ctx.fill();
  h.drawBrandLogoCanvas(ctx, 94, 118, 54, p.isLight);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = p.primaryText;
  ctx.font = `800 32px ${FONT}`;
  ctx.fillText('PACELINE', 166, 145);

  const routeBox = bgImg
    ? { x: W - 376, y: 104, w: 300, h: 300 }
    : { x: 84, y: 240, w: W - 168, h: 900 };
  if (bgImg) {
    ctx.fillStyle = p.surfaceBadge;
    h.traceRoundedRect(ctx, routeBox.x, routeBox.y, routeBox.w, routeBox.h, 30);
    ctx.fill();
  }
  h.drawRouteInBox(ctx, data.segments, routeBox, p.routeTheme);

  const cardX = 68;
  const cardY = 1210;
  const cardW = W - 136;
  const cardH = 560;
  ctx.fillStyle = p.surfaceGlass;
  ctx.strokeStyle = p.hairline;
  ctx.lineWidth = 2.5;
  h.traceRoundedRect(ctx, cardX, cardY, cardW, cardH, 44);
  ctx.fill();
  ctx.stroke();

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = p.accent;
  ctx.font = `800 28px ${FONT}`;
  ctx.fillText(getModeLabel(data.activityMode).toUpperCase(), cardX + 52, cardY + 76);

  ctx.textAlign = 'right';
  ctx.fillStyle = p.secondaryText;
  ctx.font = `600 26px ${FONT}`;
  ctx.fillText(formatDateTime(data.startedAtMs), cardX + cardW - 52, cardY + 76, 540);

  ctx.textAlign = 'center';
  const distStr = formatDistanceKm(data.distanceMeters);
  ctx.fillStyle = p.primaryText;
  ctx.font = `900 176px ${FONT}`;
  const dWidth = ctx.measureText(distStr).width;
  const baseX = W / 2 - 44;
  ctx.fillText(distStr, baseX, cardY + 270);

  ctx.textAlign = 'left';
  ctx.fillStyle = p.accent;
  ctx.font = `800 50px ${FONT}`;
  ctx.fillText('KM', baseX + dWidth / 2 + 16, cardY + 264);

  ctx.strokeStyle = p.hairline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cardX + 52, cardY + 336);
  ctx.lineTo(cardX + cardW - 52, cardY + 336);
  ctx.stroke();

  const cols = [
    { label: 'AVG PACE', val: `${formatPaceShort(data.averagePaceSecPerKm)} /km` },
    { label: 'MOVING', val: formatDuration(data.movingTimeMs) },
    buildThirdMetric(data),
  ];
  const innerW = cardW - 80;
  const colW = innerW / 3;
  ctx.textAlign = 'center';
  cols.forEach((c, idx) => {
    const cx = cardX + 40 + colW * idx + colW / 2;
    ctx.fillStyle = p.mutedText;
    ctx.font = `700 24px ${FONT}`;
    ctx.fillText(c.label, cx, cardY + 406);

    ctx.fillStyle = p.primaryText;
    ctx.font = `800 46px ${FONT}`;
    ctx.fillText(c.val, cx, cardY + 474, colW - 20);
  });

  ctx.textAlign = 'left';
}

export function renderPolaroidTemplate(
  ctx: CanvasRenderingContext2D,
  data: StoryCardData,
  bgImg: HTMLImageElement | null | undefined,
  p: AdaptiveStoryPalette,
  h: StoryTemplateHelpers
): void {
  ctx.fillStyle = p.polaroidBackdrop;
  ctx.fillRect(0, 0, W, H);

  const px = 72;
  const py = 120;
  const pw = W - 144;
  const ph = 1640;
  ctx.fillStyle = p.polaroidPaper;
  h.traceRoundedRect(ctx, px, py, pw, ph, 28);
  ctx.fill();

  const win = { x: px + 44, y: py + 44, w: pw - 88, h: 1080 };
  ctx.save();
  h.traceRoundedRect(ctx, win.x, win.y, win.w, win.h, 18);
  ctx.clip();
  if (bgImg) {
    h.drawCoverImage(ctx, bgImg, win.w, win.h, { ...win, scrim: false });
    const v = ctx.createLinearGradient(0, win.y + win.h - 360, 0, win.y + win.h);
    v.addColorStop(0, `rgba(${p.scrimRgb}, 0)`);
    v.addColorStop(1, `rgba(${p.scrimRgb}, 0.72)`);
    ctx.fillStyle = v;
    ctx.fillRect(win.x, win.y + win.h - 360, win.w, 360);
    h.drawRouteInBox(ctx, data.segments, { x: win.x + win.w - 310, y: win.y + win.h - 310, w: 280, h: 280 }, p.routeTheme);
  } else {
    ctx.fillStyle = p.isLight ? '#eef2f6' : '#0e1218';
    ctx.fillRect(win.x, win.y, win.w, win.h);
    h.drawRouteInBox(ctx, data.segments, { x: win.x + 30, y: win.y + 40, w: win.w - 60, h: win.h - 80 }, p.routeTheme);
  }
  ctx.restore();

  const capY = win.y + win.h + 110;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = p.polaroidInk;
  ctx.font = `900 128px ${FONT}`;
  const numStr = formatDistanceKm(data.distanceMeters);
  ctx.fillText(numStr, win.x, capY + 34, win.w - 150);
  const numW = Math.min(ctx.measureText(numStr).width, win.w - 150);
  ctx.fillStyle = '#059669';
  ctx.font = `800 58px ${FONT}`;
  ctx.fillText('KM', win.x + numW + 20, capY + 30);

  ctx.fillStyle = p.polaroidSub;
  ctx.font = `700 32px ${FONT}`;
  ctx.fillText(
    `${formatPaceShort(data.averagePaceSecPerKm)} /km   •   ${formatDuration(data.movingTimeMs)}   •   ${getModeLabel(data.activityMode)}`,
    win.x,
    capY + 114,
    win.w
  );

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(win.x, capY + 178);
  ctx.lineTo(win.x + win.w, capY + 178);
  ctx.stroke();

  h.drawBrandLogoCanvas(ctx, win.x, capY + 216, 56, true);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = p.polaroidInk;
  ctx.font = `800 32px ${FONT}`;
  ctx.fillText('PACELINE', win.x + 74, capY + 244);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.font = `600 26px ${FONT}`;
  ctx.fillText(formatDateTime(data.startedAtMs), win.x + win.w, capY + 244, win.w - 280);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}
