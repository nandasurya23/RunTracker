/**
 * Application Controller & Canvas Route Visualizer (Vanilla JS ES Module)
 * Connects WorkoutManager to the single-screen DOM and renders live/summary GPS routes.
 */

import { ACCURACY_LEVELS, GPS_ERROR_CODES } from './gps-engine.js';
import { WORKOUT_STATES, WorkoutManager, formatPaceShort } from './workout-manager.js';
import { buildGpxXml } from './storage-manager.js';
import { STEP_SENSOR_STATUS } from './step-counter.js';
import {
  ACTIVITY_MODES,
  INTERVAL_PHASES,
  RUN_WALK_PRESETS,
  formatDurationCompact,
} from './interval-guide.js';

const TILE_SIZE = 256;
const MAX_CACHED_TILES = 120;
const HOLD_FINISH_MS = 1500;
const HOLD_UNLOCK_MS = 1000;

function isDevelopmentMode() {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  const params = new URLSearchParams(window.location.search);
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    params.get('debug') === '1'
  );
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '00:00';
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatDistanceKm(meters) {
  if (!Number.isFinite(meters) || meters < 0) return '0.00';
  return (meters / 1000).toFixed(2);
}

function formatDateTime(ms) {
  if (!Number.isFinite(ms)) return '-';
  try {
    return new Intl.DateTimeFormat('en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

function formatTimeOnly(ms) {
  if (!Number.isFinite(ms)) return '-';
  try {
    return new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleTimeString();
  }
}

/**
 * Web Mercator projection helpers for Canvas route visualization + optional OSM tile underlay.
 */
function projectToWorldPx(lat, lng, zoom) {
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const y =
    (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function metersPerPixel(lat, zoom) {
  return (
    (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom)
  );
}

/**
 * Display-only Ramer-Douglas-Peucker simplification on projected screen pixels
 * to strip sub-pixel handheld vibration without altering stored GPS distance/GPX.
 */
function simplifyScreenPointsRDP(pts, epsilonPx = 1.8) {
  if (!Array.isArray(pts) || pts.length <= 2) return pts || [];

  const perpDistSq = (p, a, b) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return (p.x - a.x) ** 2 + (p.y - a.y) ** 2;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
    const projX = a.x + t * dx;
    const projY = a.y + t * dy;
    return (p.x - projX) ** 2 + (p.y - projY) ** 2;
  };

  const epsSq = epsilonPx * epsilonPx;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];

  while (stack.length > 0) {
    const [start, end] = stack.pop();
    if (end - start <= 1) continue;
    let maxDistSq = -1;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i += 1) {
      const d = perpDistSq(pts[i], pts[start], pts[end]);
      if (d > maxDistSq) {
        maxDistSq = d;
        maxIdx = i;
      }
    }
    if (maxDistSq > epsSq && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out = [];
  for (let i = 0; i < pts.length; i += 1) {
    if (keep[i]) out.push(pts[i]);
  }
  return out;
}

/**
 * Traces a smooth Quadratic Bezier midpoint curve across simplified screen coordinates.
 */
function traceSmoothPath(ctx, pts) {
  if (!pts || pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 2) {
    ctx.lineTo(pts[1].x, pts[1].y);
    return;
  }
  for (let i = 1; i < pts.length - 1; i += 1) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}

class RouteCanvasRenderer {
  constructor(canvas, attributionEl = null) {
    this.canvas = canvas;
    this.attributionEl = attributionEl;
    this.ctx = canvas.getContext('2d');
    this.tileCache = new Map();
    this.followUser = true;
    this.zoom = 16;
    this.center = null;
    this.lastRenderArgs = null;
    this.tileRedrawScheduled = false;
  }

  #scheduleTileRedraw() {
    if (this.tileRedrawScheduled || !this.lastRenderArgs) return;
    this.tileRedrawScheduled = true;
    requestAnimationFrame(() => {
      this.tileRedrawScheduled = false;
      if (this.lastRenderArgs) {
        this.render(this.lastRenderArgs);
      }
    });
  }

  zoomIn() {
    this.zoom = Math.min(18, this.zoom + 1);
    if (this.lastRenderArgs) {
      this.render(this.lastRenderArgs);
    }
  }

  zoomOut() {
    this.zoom = Math.max(13, this.zoom - 1);
    if (this.lastRenderArgs) {
      this.render(this.lastRenderArgs);
    }
  }

  recenter(userPos) {
    this.followUser = true;
    if (userPos) {
      this.center = { lat: userPos.lat, lng: userPos.lng };
    }
    if (this.lastRenderArgs) {
      this.render(this.lastRenderArgs);
    }
  }

  #getTile(z, x, y, isOnline) {
    const maxTile = Math.pow(2, z);
    const wrappedX = ((x % maxTile) + maxTile) % maxTile;
    if (y < 0 || y >= maxTile) return null;

    const key = `${z}/${wrappedX}/${y}`;
    if (this.tileCache.has(key)) {
      return this.tileCache.get(key);
    }
    if (!isOnline) return null;

    const entry = { status: 'loading', img: null };
    if (this.tileCache.size >= MAX_CACHED_TILES) {
      const oldestKey = this.tileCache.keys().next().value;
      this.tileCache.delete(oldestKey);
    }
    this.tileCache.set(key, entry);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      entry.status = 'loaded';
      entry.img = img;
      this.#scheduleTileRedraw();
    };
    img.onerror = () => {
      // Fail quietly when offline or rate-limited; dark grid & route stay intact
      entry.status = 'error';
    };
    img.src = `https://tile.openstreetmap.org/${z}/${wrappedX}/${y}.png`;
    return entry;
  }

  #computeFitBounds(segments, width, height) {
    const allPts = [];
    for (const seg of segments) {
      for (const pt of seg.points || []) {
        allPts.push(pt);
      }
    }
    if (allPts.length === 0) return null;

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

    const centerLat = (minLat + maxLat) / 2;
    const centerLng = (minLng + maxLng) / 2;
    if (allPts.length === 1 || (maxLat - minLat < 1e-6 && maxLng - minLng < 1e-6)) {
      return { lat: centerLat, lng: centerLng, zoom: 16 };
    }

    for (let z = 18; z >= 10; z -= 1) {
      const nw = projectToWorldPx(maxLat, minLng, z);
      const se = projectToWorldPx(minLat, maxLng, z);
      const spanX = Math.abs(se.x - nw.x);
      const spanY = Math.abs(se.y - nw.y);
      if (spanX <= width * 0.78 && spanY <= height * 0.78) {
        return { lat: centerLat, lng: centerLng, zoom: z };
      }
    }
    return { lat: centerLat, lng: centerLng, zoom: 12 };
  }

  render(args) {
    this.lastRenderArgs = args;
    const {
      segments = [],
      userPosition = null,
      isOnline = true,
      fitBounds = false,
      isDaylight = false,
    } = args;

    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const ctx = this.ctx;
    const w = rect.width;
    const h = rect.height;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Base canvas & subtle offline grid adapted to Daylight or Dark Mode
    ctx.fillStyle = isDaylight ? '#e8edf3' : '#10141a';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = isDaylight ? '#d4dde8' : '#1b212b';
    ctx.lineWidth = 1;
    for (let gx = 0; gx < w; gx += 32) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    for (let gy = 0; gy < h; gy += 32) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    let activeCenter = this.center;
    let activeZoom = this.zoom;

    if (fitBounds) {
      const fitted = this.#computeFitBounds(segments, w, h);
      if (fitted) {
        activeCenter = { lat: fitted.lat, lng: fitted.lng };
        activeZoom = fitted.zoom;
      }
    } else if (this.followUser && userPosition) {
      activeCenter = { lat: userPosition.lat, lng: userPosition.lng };
      this.center = activeCenter;
    }

    if (!activeCenter) {
      ctx.fillStyle = '#64748b';
      ctx.font = '600 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        fitBounds ? 'No GPS route recorded' : 'Waiting for GPS signal...',
        w / 2,
        h / 2
      );
      ctx.restore();
      return;
    }

    const centerWorld = projectToWorldPx(activeCenter.lat, activeCenter.lng, activeZoom);
    const offsetX = w / 2 - centerWorld.x;
    const offsetY = h / 2 - centerWorld.y;

    // Best-effort OSM raster tiles with subtle dark veil so #00DC82 polyline stays legible
    const minTileX = Math.floor((centerWorld.x - w / 2) / TILE_SIZE);
    const maxTileX = Math.floor((centerWorld.x + w / 2) / TILE_SIZE);
    const minTileY = Math.floor((centerWorld.y - h / 2) / TILE_SIZE);
    const maxTileY = Math.floor((centerWorld.y + h / 2) / TILE_SIZE);

    let drewAnyTile = false;
    for (let tx = minTileX; tx <= maxTileX; tx += 1) {
      for (let ty = minTileY; ty <= maxTileY; ty += 1) {
        const tile = this.#getTile(activeZoom, tx, ty, isOnline);
        if (tile && tile.status === 'loaded' && tile.img) {
          const drawX = tx * TILE_SIZE + offsetX;
          const drawY = ty * TILE_SIZE + offsetY;
          ctx.drawImage(tile.img, drawX, drawY, TILE_SIZE, TILE_SIZE);
          drewAnyTile = true;
        }
      }
    }

    if (drewAnyTile && !isDaylight) {
      ctx.fillStyle = 'rgba(11, 13, 16, 0.42)';
      ctx.fillRect(0, 0, w, h);
    }

    if (this.attributionEl) {
      this.attributionEl.textContent = drewAnyTile
        ? '© OSM'
        : 'Offline Grid';
    }

    // Draw GPS route segments (separated on Pause/Resume, color-coded per activity phase)
    const getPhaseStroke = (phaseType) => {
      if (phaseType === INTERVAL_PHASES.WALK) {
        return isDaylight ? '#0284c7' : '#38bdf8';
      }
      if (phaseType === INTERVAL_PHASES.COOLDOWN) {
        return isDaylight ? '#7c3aed' : '#a78bfa';
      }
      return isDaylight ? '#059669' : '#00dc82';
    };

    let firstPt = null;
    let lastPt = null;
    let totalPts = 0;

    for (const seg of segments) {
      const pts = seg.points || [];
      if (pts.length === 0) continue;
      if (!firstPt) firstPt = pts[0];
      lastPt = pts[pts.length - 1];
      totalPts += pts.length;

      if (pts.length >= 2) {
        const toScreen = (pt) => {
          const wPt = projectToWorldPx(pt.lat, pt.lng, activeZoom);
          return { x: wPt.x + offsetX, y: wPt.y + offsetY };
        };

        // Partition segment into phase-contiguous screen runs (sharing 1 boundary point)
        const runs = [];
        let activePhase = pts[1].phaseType || pts[0].phaseType || INTERVAL_PHASES.RUN;
        let runPts = [toScreen(pts[0])];

        for (let i = 1; i < pts.length; i += 1) {
          const ptPhase = pts[i].phaseType || INTERVAL_PHASES.RUN;
          const sp = toScreen(pts[i]);
          runPts.push(sp);
          if (ptPhase !== activePhase) {
            runs.push({
              phase: activePhase,
              simplified: simplifyScreenPointsRDP(runPts, 1.8),
            });
            activePhase = ptPhase;
            runPts = [sp];
          }
        }
        if (runPts.length >= 2) {
          runs.push({
            phase: activePhase,
            simplified: simplifyScreenPointsRDP(runPts, 1.8),
          });
        }

        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Pass 1: Smooth outer casing matching simplified geometry
        ctx.strokeStyle = isDaylight ? '#ffffff' : '#07130e';
        ctx.lineWidth = 7;
        for (const run of runs) {
          traceSmoothPath(ctx, run.simplified);
          ctx.stroke();
        }

        // Pass 2: Smooth phase-colored inner route line
        ctx.lineWidth = 4;
        for (const run of runs) {
          traceSmoothPath(ctx, run.simplified);
          ctx.strokeStyle = getPhaseStroke(run.phase);
          ctx.stroke();
        }
      }
    }

    // Start marker (white dot)
    if (firstPt) {
      const sw = projectToWorldPx(firstPt.lat, firstPt.lng, activeZoom);
      ctx.beginPath();
      ctx.arc(sw.x + offsetX, sw.y + offsetY, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#07130e';
      ctx.stroke();
    }

    // Finish marker on summary/detail fitBounds map (red dot)
    if (fitBounds && lastPt && totalPts >= 2) {
      const fw = projectToWorldPx(lastPt.lat, lastPt.lng, activeZoom);
      ctx.beginPath();
      ctx.arc(fw.x + offsetX, fw.y + offsetY, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#ef4444';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }

    // Metric scale bar (helpful when offline grid is active)
    const mpp = metersPerPixel(activeCenter.lat, activeZoom);
    const niceSteps = [20, 50, 100, 200, 500, 1000];
    let scaleMeters = 100;
    for (const candidate of niceSteps) {
      const px = candidate / mpp;
      if (px >= 40 && px <= 95) {
        scaleMeters = candidate;
        break;
      }
    }
    const scalePx = Math.max(24, Math.min(100, scaleMeters / mpp));
    const scaleLabel = scaleMeters >= 1000 ? `${scaleMeters / 1000} km` : `${scaleMeters} m`;
    const sbX = 10;
    const sbY = h - 26;
    ctx.strokeStyle = isDaylight ? '#475569' : '#94a3b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sbX, sbY - 4);
    ctx.lineTo(sbX, sbY);
    ctx.lineTo(sbX + scalePx, sbY);
    ctx.lineTo(sbX + scalePx, sbY - 4);
    ctx.stroke();
    ctx.fillStyle = isDaylight ? '#475569' : '#94a3b8';
    ctx.font = '600 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(scaleLabel, sbX + 4, sbY - 5);

    // Live user marker + GPS accuracy radius circle
    if (userPosition && !fitBounds) {
      const uw = projectToWorldPx(userPosition.lat, userPosition.lng, activeZoom);
      const ux = uw.x + offsetX;
      const uy = uw.y + offsetY;

      const accMpp = metersPerPixel(userPosition.lat, activeZoom);
      const radiusPx = Math.min(80, Math.max(10, userPosition.accuracy / accMpp));

      ctx.beginPath();
      ctx.arc(ux, uy, radiusPx, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 220, 130, 0.14)';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0, 220, 130, 0.45)';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(ux, uy, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#00dc82';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }

    ctx.restore();
  }
}

// === DOM References ===
const el = {
  metaThemeColor: document.getElementById('meta-theme-color'),
  appShell: document.getElementById('app-shell'),
  statePill: document.getElementById('state-pill'),
  modePill: document.getElementById('mode-pill'),
  gpsBadge: document.getElementById('gps-badge'),
  gpsBadgeText: document.getElementById('gps-badge-text'),
  offlinePill: document.getElementById('offline-pill'),
  wakelockPill: document.getElementById('wakelock-pill'),
  btnLaps: document.getElementById('btn-laps'),
  lapCountBadge: document.getElementById('lap-count-badge'),
  btnLockScreen: document.getElementById('btn-lock-screen'),
  btnDebugToggle: document.getElementById('btn-debug-toggle'),
  btnHistory: document.getElementById('btn-history'),
  btnSettings: document.getElementById('btn-settings'),

  pausedBanner: document.getElementById('paused-banner'),
  feedbackBanner: document.getElementById('feedback-banner'),
  feedbackBannerTitle: document.getElementById('feedback-banner-title'),
  feedbackBannerDetail: document.getElementById('feedback-banner-detail'),
  btnDismissBanner: document.getElementById('btn-dismiss-banner'),
  systemWarningStrip: document.getElementById('system-warning-strip'),
  systemWarningText: document.getElementById('system-warning-text'),

  modeSelectorStrip: document.getElementById('mode-selector-strip'),
  btnModeRun: document.getElementById('btn-mode-run'),
  btnModeWalk: document.getElementById('btn-mode-walk'),
  btnModeRunwalk: document.getElementById('btn-mode-runwalk'),

  runwalkSetupStrip: document.getElementById('runwalk-setup-strip'),
  btnPreset11: document.getElementById('btn-preset-1-1'),
  btnPreset21: document.getElementById('btn-preset-2-1'),
  btnPreset31: document.getElementById('btn-preset-3-1'),
  btnPreset51: document.getElementById('btn-preset-5-1'),
  btnOpenRunwalkSheet: document.getElementById('btn-open-runwalk-sheet'),
  runwalkSetupSummary: document.getElementById('runwalk-setup-summary'),

  intervalGuideCard: document.getElementById('interval-guide-card'),
  intervalPhaseBadge: document.getElementById('interval-phase-badge'),
  intervalRoundLabel: document.getElementById('interval-round-label'),
  intervalNextLabel: document.getElementById('interval-next-label'),
  btnTriggerCooldown: document.getElementById('btn-trigger-cooldown'),
  intervalCountdown: document.getElementById('interval-countdown'),
  intervalPhaseCue: document.getElementById('interval-phase-cue'),
  intervalProgressFill: document.getElementById('interval-progress-fill'),

  routeCanvas: document.getElementById('route-canvas'),
  mapAttribution: document.getElementById('map-attribution'),
  gpsPromptOverlay: document.getElementById('gps-prompt-overlay'),
  gpsOverlayTitle: document.getElementById('gps-overlay-title'),
  gpsOverlayDesc: document.getElementById('gps-overlay-desc'),
  btnRequestGps: document.getElementById('btn-request-gps'),
  btnZoomIn: document.getElementById('btn-zoom-in'),
  btnZoomOut: document.getElementById('btn-zoom-out'),
  btnToggleMapSize: document.getElementById('btn-toggle-map-size'),
  iconMapSize: document.getElementById('icon-map-size'),
  btnRecenterMap: document.getElementById('btn-recenter-map'),

  metricDistance: document.getElementById('metric-distance'),
  btnAnnounceStatus: document.getElementById('btn-announce-status'),
  btnToggleFocusMode: document.getElementById('btn-toggle-focus-mode'),
  iconFocusMode: document.getElementById('icon-focus-mode'),
  kmProgressWrap: document.getElementById('km-progress-wrap'),
  kmProgressFill: document.getElementById('km-progress-fill'),
  kmProgressText: document.getElementById('km-progress-text'),
  metricCurrentPace: document.getElementById('metric-current-pace'),
  metricAvgPace: document.getElementById('metric-avg-pace'),
  metricMovingTime: document.getElementById('metric-moving-time'),
  metricElapsedTime: document.getElementById('metric-elapsed-time'),
  movingStateHint: document.getElementById('moving-state-hint'),
  elapsedStateHint: document.getElementById('elapsed-state-hint'),
  walkStepsCard: document.getElementById('walk-steps-card'),
  walkStepsStatus: document.getElementById('walk-steps-status'),
  metricSteps: document.getElementById('metric-steps'),
  btnEnableMotion: document.getElementById('btn-enable-motion'),

  quickFeedbackStrip: document.getElementById('quick-feedback-strip'),
  quickToggleAudio: document.getElementById('quick-toggle-audio'),
  quickAudioIcon: document.getElementById('quick-audio-icon'),
  quickAudioState: document.getElementById('quick-audio-state'),
  quickToggleVoice: document.getElementById('quick-toggle-voice'),
  quickVoiceIcon: document.getElementById('quick-voice-icon'),
  quickVoiceState: document.getElementById('quick-voice-state'),
  quickToggleHaptic: document.getElementById('quick-toggle-haptic'),
  quickHapticState: document.getElementById('quick-haptic-state'),

  holdHintToast: document.getElementById('hold-hint-toast'),
  controlsPrerun: document.getElementById('controls-prerun'),
  controlsRecording: document.getElementById('controls-recording'),
  controlsPaused: document.getElementById('controls-paused'),
  controlsLocked: document.getElementById('controls-locked'),
  btnStart: document.getElementById('btn-start'),
  btnStartLabel: document.getElementById('btn-start-label'),
  btnPause: document.getElementById('btn-pause'),
  btnHoldFinish: document.getElementById('btn-hold-finish'),
  holdProgressFill: document.getElementById('hold-progress-fill'),
  btnResume: document.getElementById('btn-resume'),
  btnPausedFinish: document.getElementById('btn-paused-finish'),
  btnHoldUnlock: document.getElementById('btn-hold-unlock'),
  unlockProgressFill: document.getElementById('unlock-progress-fill'),

  countdownOverlay: document.getElementById('countdown-overlay'),
  countdownNumber: document.getElementById('countdown-number'),
  btnCancelCountdown: document.getElementById('btn-cancel-countdown'),

  debugPanel: document.getElementById('debug-panel'),
  btnDebugClose: document.getElementById('btn-debug-close'),
  dbgState: document.getElementById('dbg-state'),
  dbgPoints: document.getElementById('dbg-points'),
  dbgFiltered: document.getElementById('dbg-filtered'),
  dbgAccuracy: document.getElementById('dbg-accuracy'),
  dbgLastUpdate: document.getElementById('dbg-last-update'),
  dbgDistance: document.getElementById('dbg-distance'),
  dbgIdb: document.getElementById('dbg-idb'),

  summaryModal: document.getElementById('summary-modal'),
  summaryTitle: document.getElementById('summary-title'),
  summaryModeBadge: document.getElementById('summary-mode-badge'),
  summaryTimestamp: document.getElementById('summary-timestamp'),
  btnExportGpx: document.getElementById('btn-export-gpx'),
  summaryCanvas: document.getElementById('summary-canvas'),
  summaryPhaseLegend: document.getElementById('summary-phase-legend'),
  summaryMapAttribution: document.getElementById('summary-map-attribution'),
  summaryDistance: document.getElementById('summary-distance'),
  summaryAvgPace: document.getElementById('summary-avg-pace'),
  summaryMovingTime: document.getElementById('summary-moving-time'),
  summaryElapsedTime: document.getElementById('summary-elapsed-time'),
  summaryStepsCard: document.getElementById('summary-steps-card'),
  summaryStepsNote: document.getElementById('summary-steps-note'),
  summaryStepsValue: document.getElementById('summary-steps-value'),
  summaryEffortSection: document.getElementById('summary-effort-section'),
  btnEffortEasy: document.getElementById('btn-effort-easy'),
  btnEffortModerate: document.getElementById('btn-effort-moderate'),
  btnEffortHard: document.getElementById('btn-effort-hard'),
  summaryEffortReadonly: document.getElementById('summary-effort-readonly'),
  summaryEffortBadge: document.getElementById('summary-effort-badge'),
  summaryPhaseBreakdown: document.getElementById('summary-phase-breakdown'),
  summaryRunStats: document.getElementById('summary-run-stats'),
  summaryRunPace: document.getElementById('summary-run-pace'),
  summaryWalkStats: document.getElementById('summary-walk-stats'),
  summaryWalkPace: document.getElementById('summary-walk-pace'),
  summaryCooldownStats: document.getElementById('summary-cooldown-stats'),
  summaryCooldownPace: document.getElementById('summary-cooldown-pace'),
  summarySplitsHeading: document.getElementById('summary-splits-heading'),
  summarySplitsTabs: document.getElementById('summary-splits-tabs'),
  tabSummaryIntervals: document.getElementById('tab-summary-intervals'),
  tabSummaryLaps: document.getElementById('tab-summary-laps'),
  summarySplitsHeader: document.getElementById('summary-splits-header'),
  summarySplitsContainer: document.getElementById('summary-splits-container'),
  summaryErrorBanner: document.getElementById('summary-error-banner'),
  summaryFooterFinish: document.getElementById('summary-footer-finish'),
  summaryFooterHistory: document.getElementById('summary-footer-history'),
  btnSaveActivity: document.getElementById('btn-save-activity'),
  btnSaveLabel: document.getElementById('btn-save-label'),
  btnDiscardActivity: document.getElementById('btn-discard-activity'),
  btnCloseSummaryDetail: document.getElementById('btn-close-summary-detail'),
  btnDeleteHistoryDetail: document.getElementById('btn-delete-history-detail'),

  recoveryDialog: document.getElementById('recovery-dialog'),
  recoveryStats: document.getElementById('recovery-stats'),
  btnRecoverResume: document.getElementById('btn-recover-resume'),
  btnRecoverSave: document.getElementById('btn-recover-save'),
  btnRecoverDiscard: document.getElementById('btn-recover-discard'),

  confirmDialog: document.getElementById('confirm-dialog'),
  confirmTitle: document.getElementById('confirm-title'),
  confirmDesc: document.getElementById('confirm-desc'),
  btnConfirmCancel: document.getElementById('btn-confirm-cancel'),
  btnConfirmAccept: document.getElementById('btn-confirm-accept'),

  settingsSheet: document.getElementById('settings-sheet'),
  btnCloseSettings: document.getElementById('btn-close-settings'),
  toggleAudio: document.getElementById('toggle-audio'),
  toggleVoice: document.getElementById('toggle-voice'),
  toggleTalkTest: document.getElementById('toggle-talk-test'),
  toggleHaptic: document.getElementById('toggle-haptic'),
  toggleCountdown: document.getElementById('toggle-countdown'),
  toggleDaylight: document.getElementById('toggle-daylight'),
  toggleFocusMetrics: document.getElementById('toggle-focus-metrics'),
  audioCapNote: document.getElementById('audio-cap-note'),
  voiceCapNote: document.getElementById('voice-cap-note'),
  hapticCapNote: document.getElementById('haptic-cap-note'),
  btnTestFeedback: document.getElementById('btn-test-feedback'),

  lapsDrawer: document.getElementById('laps-drawer'),
  btnCloseLaps: document.getElementById('btn-close-laps'),
  drawerSplitsTabs: document.getElementById('drawer-splits-tabs'),
  tabDrawerIntervals: document.getElementById('tab-drawer-intervals'),
  tabDrawerLaps: document.getElementById('tab-drawer-laps'),
  drawerSplitsHeader: document.getElementById('drawer-splits-header'),
  lapsDrawerList: document.getElementById('laps-drawer-list'),

  runwalkSheet: document.getElementById('runwalk-sheet'),
  btnCloseRunwalk: document.getElementById('btn-close-runwalk'),
  rwRunMin: document.getElementById('rw-run-min'),
  rwRunSec: document.getElementById('rw-run-sec'),
  rwWalkMin: document.getElementById('rw-walk-min'),
  rwWalkSec: document.getElementById('rw-walk-sec'),
  rwCoolMin: document.getElementById('rw-cool-min'),
  rwCoolSec: document.getElementById('rw-cool-sec'),
  rwRoundsSelect: document.getElementById('rw-rounds-select'),
  rwStartWith: document.getElementById('rw-start-with'),
  btnApplyRunwalk: document.getElementById('btn-apply-runwalk'),

  historySheet: document.getElementById('history-sheet'),
  btnCloseHistory: document.getElementById('btn-close-history'),
  historyList: document.getElementById('history-list'),
};

const manager = new WorkoutManager();
const mainMap = new RouteCanvasRenderer(el.routeCanvas, el.mapAttribution);
const summaryMap = new RouteCanvasRenderer(el.summaryCanvas, el.summaryMapAttribution);
const devMode = isDevelopmentMode();

let bannerDismissedForKey = null;
let confirmActionHandler = null;
let latestSnapshot = null;
let lastMainMapKey = null;
let lastHistoryVersion = -1;
let lastSummaryRenderKey = null;
let selectedHistoryActivityId = null;
let activeSummaryExportData = null;
let isScreenLocked = false;
let countdownTimerId = null;
let summarySplitsTab = 'intervals';
let drawerSplitsTab = 'intervals';
let lastOpenedSummaryId = null;

if (devMode) {
  el.btnDebugToggle.hidden = false;
}

function openConfirmation({ title, desc, acceptLabel, onAccept }) {
  el.confirmTitle.textContent = title;
  el.confirmDesc.textContent = desc;
  el.btnConfirmAccept.textContent = acceptLabel;
  confirmActionHandler = onAccept;
  el.confirmDialog.hidden = false;
}

function closeConfirmation() {
  confirmActionHandler = null;
  el.confirmDialog.hidden = true;
}

function renderSplitsHtml(laps, totalDistanceMeters = 0, movingTimeMs = 0) {
  const safeLaps = Array.isArray(laps) ? laps : [];
  const lastLap = safeLaps[safeLaps.length - 1];
  const coveredMeters = lastLap ? lastLap.targetDistanceMeters : 0;
  const coveredMovingMs = lastLap ? lastLap.cumulativeMovingTimeMs : 0;
  const remMeters = Math.max(0, totalDistanceMeters - coveredMeters);
  const remMovingMs = Math.max(0, movingTimeMs - coveredMovingMs);

  const hasPartial = remMeters >= 30 && remMovingMs > 0;
  if (safeLaps.length === 0 && !hasPartial) {
    return '<div class="empty-state">No full 1 KM auto laps yet.</div>';
  }

  const paces = safeLaps
    .map((l) => l.splitPaceSecPerKm)
    .filter((p) => Number.isFinite(p) && p > 0);
  const partialPaceSecPerKm = hasPartial ? (remMovingMs / 1000) / (remMeters / 1000) : null;
  if (partialPaceSecPerKm) paces.push(partialPaceSecPerKm);

  const fastest = paces.length > 0 ? Math.min(...paces) : 0;
  const slowest = paces.length > 0 ? Math.max(...paces) : 0;
  const span = Math.max(1, slowest - fastest);

  const rowsHtml = safeLaps
    .map((lap) => {
      const paceRatio =
        paces.length > 1
          ? 100 - ((lap.splitPaceSecPerKm - fastest) / span) * 55
          : 100;
      const barWidth = Math.max(30, Math.min(100, Math.round(paceRatio)));
      return `
        <div class="split-row">
          <div class="split-row-main">
            <strong>KM ${lap.lapNumber}</strong>
            <span>${formatPaceShort(lap.splitPaceSecPerKm)} /km</span>
            <span>${formatDuration(lap.splitDurationMs)}</span>
            <span>${formatDuration(lap.cumulativeMovingTimeMs)}</span>
          </div>
          <div class="split-bar-track">
            <div class="split-bar-fill" style="width: ${barWidth}%"></div>
          </div>
        </div>
      `;
    })
    .join('');

  if (!hasPartial) return rowsHtml;

  const partialRatio =
    paces.length > 1
      ? 100 - ((partialPaceSecPerKm - fastest) / span) * 55
      : 100;
  const partialBarWidth = Math.max(30, Math.min(100, Math.round(partialRatio)));
  const partialKmLabel = (remMeters / 1000).toFixed(2);
  const partialHtml = `
    <div class="split-row split-row-partial">
      <div class="split-row-main">
        <strong>KM ${safeLaps.length + 1}<span class="split-partial-tag">${partialKmLabel}</span></strong>
        <span>${formatPaceShort(partialPaceSecPerKm)} /km</span>
        <span>${formatDuration(remMovingMs)}</span>
        <span>${formatDuration(movingTimeMs)}</span>
      </div>
      <div class="split-bar-track">
        <div class="split-bar-fill" style="width: ${partialBarWidth}%"></div>
      </div>
    </div>
  `;

  return rowsHtml + partialHtml;
}

function getModeLabel(mode) {
  if (mode === ACTIVITY_MODES.WALK) return 'WALK';
  if (mode === ACTIVITY_MODES.RUN_WALK) return 'RUN-WALK';
  return 'RUN';
}

function renderIntervalSplitsHtml(splits = []) {
  const safeSplits = Array.isArray(splits) ? splits : [];
  if (safeSplits.length === 0) {
    return '<div class="empty-state">No completed interval phases yet.</div>';
  }

  return safeSplits
    .map((split) => {
      const phase = split.phase || INTERVAL_PHASES.RUN;
      const badgeClass =
        phase === INTERVAL_PHASES.COOLDOWN
          ? 'phase-badge-cooldown'
          : phase === INTERVAL_PHASES.WALK
            ? 'phase-badge-walk'
            : 'phase-badge-run';
      const label =
        phase === INTERVAL_PHASES.COOLDOWN
          ? 'COOL'
          : `#${split.index} ${phase.toUpperCase()}`;
      const distText = `${(Math.max(0, split.distanceMeters || 0) / 1000).toFixed(2)} km`;
      const paceText =
        split.paceSecPerKm !== null ? `${formatPaceShort(split.paceSecPerKm)}` : '--:--';
      return `
        <div class="split-row">
          <div class="split-row-main">
            <span class="phase-badge ${badgeClass}">${label}</span>
            <span>${formatDuration(split.durationMs)}</span>
            <span>${distText}</span>
            <span>${paceText}</span>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderSplitsHeaderColumns(mode) {
  if (mode === 'intervals') {
    return '<span>PHASE</span><span>TIME</span><span>DIST</span><span>PACE</span>';
  }
  return '<span>LAP</span><span>PACE</span><span>SPLIT</span><span>TOTAL</span>';
}

function getEffortLabel(rating) {
  if (rating === 'easy') return 'Easy';
  if (rating === 'moderate') return 'Moderate';
  if (rating === 'hard') return 'Hard';
  return '';
}

function renderHistoryList(activities) {
  if (!activities || activities.length === 0) {
    el.historyList.innerHTML =
      '<div class="empty-state">No saved activities on this device yet.</div>';
    return;
  }

  el.historyList.innerHTML = activities
    .map((act) => {
      const actMode = act.activityMode || ACTIVITY_MODES.RUN;
      const modeBadge = `<span class="pill pill-mode pill-compact" data-mode="${actMode}">${getModeLabel(actMode)}</span>`;
      const effortTag = getEffortLabel(act.effortRating);
      const effortBadge = effortTag
        ? `<span class="pill pill-compact">${effortTag}</span>`
        : '';
      const distKm = formatDistanceKm(act.distanceMeters);
      const pace = formatPaceShort(act.averagePaceSecPerKm);
      const moving = formatDuration(act.movingTimeMs);
      const elapsed = formatDuration(act.elapsedTimeMs);
      const lapsCount = Array.isArray(act.laps) ? act.laps.length : 0;
      const lapWord = lapsCount === 1 ? 'lap' : 'laps';
      const extraMeta =
        actMode === ACTIVITY_MODES.WALK && Number.isFinite(act.steps)
          ? ` • ${act.steps.toLocaleString('en-US')} steps`
          : actMode === ACTIVITY_MODES.RUN_WALK && Array.isArray(act.intervalSplits)
            ? ` • ${act.intervalSplits.length} intervals`
            : ` • ${lapsCount} ${lapWord}`;

      return `
        <div class="history-card">
          <div class="history-card-top">
            <div>
              <div class="summary-title-row">
                <strong>${distKm} KM</strong>
                ${modeBadge}
                ${effortBadge}
              </div>
              <div class="setting-desc">${formatDateTime(act.startedAtMs)}${extraMeta}</div>
            </div>
            <div class="history-card-actions">
              <button type="button" class="history-view-btn" data-view-id="${act.id}">
                <i class="ri-eye-line" aria-hidden="true"></i>
                <span>Details</span>
              </button>
              <button type="button" class="history-delete-btn" data-delete-id="${act.id}">
                <i class="ri-delete-bin-line" aria-hidden="true"></i>
                <span>Delete</span>
              </button>
            </div>
          </div>
          <div class="history-card-metrics">
            <div><span class="metric-label">AVG PACE</span><strong>${pace} /km</strong></div>
            <div><span class="metric-label">MOVING</span><strong>${moving}</strong></div>
            <div><span class="metric-label">ELAPSED</span><strong>${elapsed}</strong></div>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderGpsStatus(snap) {
  const badge = el.gpsBadge;
  badge.className = 'pill tabular-nums';

  if (!snap.gpsSupported || snap.gpsPermissionStatus === 'denied') {
    badge.classList.add('pill-gps-unavailable');
    el.gpsBadgeText.textContent =
      snap.gpsPermissionStatus === 'denied' ? 'GPS Denied' : 'GPS N/A';
    return;
  }

  if (snap.gpsStale) {
    badge.classList.add('pill-gps-poor');
    el.gpsBadgeText.textContent = 'GPS Stale';
    return;
  }

  if (snap.gpsError && snap.accuracyMeters === null) {
    badge.classList.add('pill-gps-unavailable');
    el.gpsBadgeText.textContent = 'Searching...';
    return;
  }

  const accText =
    Number.isFinite(snap.accuracyMeters) ? ` ±${Math.round(snap.accuracyMeters)}m` : '';

  switch (snap.accuracyLevel) {
    case ACCURACY_LEVELS.GOOD:
      badge.classList.add('pill-gps-good');
      el.gpsBadgeText.textContent = `GPS${accText}`;
      break;
    case ACCURACY_LEVELS.FAIR:
      badge.classList.add('pill-gps-fair');
      el.gpsBadgeText.textContent = `GPS${accText}`;
      break;
    case ACCURACY_LEVELS.POOR:
      badge.classList.add('pill-gps-poor');
      el.gpsBadgeText.textContent = `GPS${accText}`;
      break;
    default:
      badge.classList.add('pill-gps-unavailable');
      el.gpsBadgeText.textContent = accText ? `GPS${accText}` : 'Searching...';
      break;
  }
}

function renderStatePill(state) {
  el.statePill.className = 'pill';
  el.statePill.textContent = state;
  el.appShell.dataset.state = state;

  switch (state) {
    case WORKOUT_STATES.READY:
      el.statePill.classList.add('pill-ready');
      break;
    case WORKOUT_STATES.RECORDING:
      el.statePill.classList.add('pill-recording');
      el.statePill.textContent = '● REC';
      break;
    case WORKOUT_STATES.PAUSED:
      el.statePill.classList.add('pill-paused');
      el.statePill.textContent = '⏸ PAUSED';
      break;
    case WORKOUT_STATES.FINISHED:
      el.statePill.classList.add('pill-finished');
      break;
    default:
      el.statePill.classList.add('pill-idle');
      break;
  }
}

function render(snap) {
  latestSnapshot = snap;

  const uiPrefs = snap.uiPreferences || {
    countdownEnabled: false,
    daylightMode: false,
    focusMetricsMode: false,
  };
  const isDaylight = Boolean(uiPrefs.daylightMode);
  const isFocusMetrics = Boolean(uiPrefs.focusMetricsMode);

  // Sync Daylight & Focus Metrics modes
  document.documentElement.dataset.theme = isDaylight ? 'light' : 'dark';
  if (el.metaThemeColor) {
    el.metaThemeColor.setAttribute('content', isDaylight ? '#f3f5f8' : '#0b0d10');
  }
  el.appShell.classList.toggle('focus-metrics', isFocusMetrics);
  el.iconFocusMode.className = isFocusMetrics ? 'ri-map-2-line' : 'ri-eye-off-line';

  // Auto-release Touch Lock if no longer RECORDING
  if (snap.state !== WORKOUT_STATES.RECORDING && isScreenLocked) {
    isScreenLocked = false;
  }
  el.appShell.classList.toggle('screen-locked', isScreenLocked);

  // Cancel any active 3-2-1 countdown if state left READY (e.g. permission revoked mid-countdown)
  if (countdownTimerId !== null && snap.state !== WORKOUT_STATES.READY) {
    cancelCountdown();
  }

  renderStatePill(snap.state);
  renderGpsStatus(snap);

  const isPreRun =
    snap.state === WORKOUT_STATES.IDLE || snap.state === WORKOUT_STATES.READY;
  const hasSession =
    snap.state === WORKOUT_STATES.RECORDING || snap.state === WORKOUT_STATES.PAUSED;

  // Mode Pill in top bar during active/paused sessions
  el.modePill.hidden = !hasSession;
  if (hasSession) {
    el.modePill.textContent = getModeLabel(snap.activityMode);
    el.modePill.dataset.mode = snap.activityMode;
  }

  // Pre-Run Mode Selector & Run-Walk Setup Strip
  el.modeSelectorStrip.hidden = !isPreRun;
  if (isPreRun) {
    el.btnModeRun.setAttribute(
      'aria-pressed',
      String(snap.activityMode === ACTIVITY_MODES.RUN)
    );
    el.btnModeWalk.setAttribute(
      'aria-pressed',
      String(snap.activityMode === ACTIVITY_MODES.WALK)
    );
    el.btnModeRunwalk.setAttribute(
      'aria-pressed',
      String(snap.activityMode === ACTIVITY_MODES.RUN_WALK)
    );
  }

  const rwCfg = snap.runWalkConfig || {};
  el.runwalkSetupStrip.hidden = !(isPreRun && snap.activityMode === ACTIVITY_MODES.RUN_WALK);
  if (!el.runwalkSetupStrip.hidden) {
    el.btnPreset11.setAttribute('aria-pressed', String(rwCfg.presetId === '1_1'));
    el.btnPreset21.setAttribute('aria-pressed', String(rwCfg.presetId === '2_1'));
    el.btnPreset31.setAttribute('aria-pressed', String(rwCfg.presetId === '3_1'));
    el.btnPreset51.setAttribute('aria-pressed', String(rwCfg.presetId === '5_1'));
    el.btnOpenRunwalkSheet.setAttribute(
      'aria-pressed',
      String(rwCfg.presetId === 'custom')
    );

    const roundsText =
      rwCfg.targetRounds > 0 ? `${rwCfg.targetRounds} Rounds` : 'Open Rounds';
    const startTag = rwCfg.startWith === 'walk' ? 'Walk first • ' : '';
    el.runwalkSetupSummary.textContent = `${startTag}Run ${formatDurationCompact(rwCfg.runDurationSec)} • Walk ${formatDurationCompact(rwCfg.walkDurationSec)} • Cool Down ${formatDurationCompact(rwCfg.cooldownDurationSec)} • ${roundsText}`;
  }

  // Live Run-Walk Interval Guide Card (RECORDING / PAUSED)
  const guide = snap.intervalGuide;
  const showGuideCard =
    hasSession && snap.activityMode === ACTIVITY_MODES.RUN_WALK && Boolean(guide);
  el.intervalGuideCard.hidden = !showGuideCard;
  if (showGuideCard) {
    const phase = guide.phase || INTERVAL_PHASES.RUN;
    el.intervalGuideCard.dataset.phase = phase;
    el.intervalPhaseBadge.className = 'phase-badge';
    if (phase === INTERVAL_PHASES.COOLDOWN) {
      el.intervalPhaseBadge.classList.add('phase-badge-cooldown');
      el.intervalPhaseBadge.textContent = 'COOL DOWN';
    } else if (phase === INTERVAL_PHASES.WALK) {
      el.intervalPhaseBadge.classList.add('phase-badge-walk');
      el.intervalPhaseBadge.textContent = 'WALK';
    } else if (phase === INTERVAL_PHASES.COMPLETE) {
      el.intervalPhaseBadge.classList.add('phase-badge-cooldown');
      el.intervalPhaseBadge.textContent = 'COMPLETE';
    } else {
      el.intervalPhaseBadge.classList.add('phase-badge-run');
      el.intervalPhaseBadge.textContent = 'RUN';
    }

    el.intervalRoundLabel.textContent =
      guide.targetRounds > 0
        ? `Round ${guide.round} / ${guide.targetRounds}`
        : `Round ${guide.round}`;

    if (guide.nextPhase === INTERVAL_PHASES.COMPLETE) {
      el.intervalNextLabel.textContent =
        phase === INTERVAL_PHASES.COMPLETE ? 'Ready to finish' : 'Final stretch';
    } else if (guide.nextPhase === INTERVAL_PHASES.COOLDOWN) {
      el.intervalNextLabel.textContent = `Next: COOL ${formatDurationCompact(guide.nextPhaseDurationSec)}`;
    } else {
      el.intervalNextLabel.textContent = `Next: ${String(guide.nextPhase).toUpperCase()} ${formatDurationCompact(guide.nextPhaseDurationSec)}`;
    }

    el.btnTriggerCooldown.hidden = !(
      snap.state === WORKOUT_STATES.RECORDING && guide.canTriggerCooldown
    );

    if (phase === INTERVAL_PHASES.COMPLETE) {
      el.intervalCountdown.textContent = '00:00';
      el.intervalPhaseCue.textContent = 'All done! Hold finish to save.';
    } else {
      const remSec = Math.ceil((guide.remainingMs || 0) / 1000);
      el.intervalCountdown.textContent = formatDuration(remSec * 1000);
      el.intervalPhaseCue.textContent =
        phase === INTERVAL_PHASES.COOLDOWN
          ? 'Walk slowly and let your breathing settle'
          : phase === INTERVAL_PHASES.WALK
            ? 'Catch your breath and recover'
            : 'Keep a steady, comfortable pace';
    }

    el.intervalProgressFill.style.width = `${Math.min(100, Math.max(0, guide.progressPct || 0)).toFixed(1)}%`;
  }

  el.offlinePill.hidden = snap.isOnline;
  el.wakelockPill.hidden = !(
    snap.state === WORKOUT_STATES.RECORDING && snap.wakeLockActive
  );
  el.pausedBanner.hidden = snap.state !== WORKOUT_STATES.PAUSED;

  // Lap, History & Lock button visibility during active or paused runs
  el.btnLaps.hidden = !hasSession;
  el.btnHistory.hidden = hasSession;
  el.lapCountBadge.textContent =
    snap.activityMode === ACTIVITY_MODES.RUN_WALK
      ? String((snap.intervalSplits || []).length)
      : String(snap.laps.length);
  el.btnLockScreen.hidden = snap.state !== WORKOUT_STATES.RECORDING || isScreenLocked;
  el.btnAnnounceStatus.hidden = !hasSession;

  // Contextual FeedbackBanner (Kilometer Completed & event fallback)
  if (snap.bannerNotice) {
    const key = `${snap.bannerNotice.eventType}:${snap.bannerNotice.title}:${snap.bannerNotice.detail}`;
    if (bannerDismissedForKey !== key) {
      el.feedbackBanner.hidden = false;
      el.feedbackBanner.className = 'feedback-banner';
      if (snap.bannerNotice.tone === 'warning') el.feedbackBanner.classList.add('tone-warning');
      if (snap.bannerNotice.tone === 'danger') el.feedbackBanner.classList.add('tone-danger');
      el.feedbackBannerTitle.textContent = snap.bannerNotice.title;
      el.feedbackBannerDetail.textContent = snap.bannerNotice.detail;
    }
  } else {
    bannerDismissedForKey = null;
    el.feedbackBanner.hidden = true;
  }

  // Non-blocking warning strip (IndexedDB failure, Wake Lock unsupported, or Poor GPS before start)
  const warnings = [];
  if (!snap.storageStatus.available && snap.storageStatus.lastError) {
    warnings.push(snap.storageStatus.lastError.message);
  } else if (snap.storageStatus.status === 'error' && snap.storageStatus.lastError) {
    warnings.push(snap.storageStatus.lastError.message);
  }
  if (snap.state === WORKOUT_STATES.RECORDING && snap.wakeLockNotice) {
    warnings.push(snap.wakeLockNotice);
  }
  if (
    snap.gpsError &&
    (snap.gpsError.code === GPS_ERROR_CODES.POSITION_UNAVAILABLE ||
      snap.gpsError.code === GPS_ERROR_CODES.TIMEOUT) &&
    snap.state !== WORKOUT_STATES.IDLE
  ) {
    warnings.push(snap.gpsError.message);
  } else if (
    snap.gpsStale &&
    (snap.state === WORKOUT_STATES.RECORDING || snap.state === WORKOUT_STATES.READY)
  ) {
    warnings.push(
      'GPS signal stalled (15s+). Reconnecting... Ensure open sky & Precise Location ON.'
    );
  } else if (
    snap.state === WORKOUT_STATES.IDLE &&
    snap.gpsPermissionStatus === 'acquiring' &&
    Number.isFinite(snap.accuracyMeters)
  ) {
    warnings.push(
      `GPS accuracy is still coarse (±${Math.round(snap.accuracyMeters)}m). Move to an open area until accuracy is ≤ 35m.`
    );
  } else if (
    snap.state === WORKOUT_STATES.READY &&
    snap.accuracyLevel === ACCURACY_LEVELS.POOR
  ) {
    warnings.push(
      `GPS accuracy is weak (±${Math.round(snap.accuracyMeters)}m). Moving to an open area improves accuracy.`
    );
  }

  if (warnings.length > 0) {
    el.systemWarningStrip.hidden = false;
    el.systemWarningText.textContent = warnings[0];
  } else {
    el.systemWarningStrip.hidden = true;
  }

  // GPS Permission / Error overlay on map area when IDLE (keep hidden while 'acquiring' so user sees live map & accuracy)
  const showGpsOverlay =
    snap.state === WORKOUT_STATES.IDLE &&
    snap.gpsPermissionStatus !== 'acquiring' &&
    (!snap.gpsSupported ||
      snap.gpsPermissionStatus === 'denied' ||
      snap.gpsPermissionStatus === 'prompt' ||
      Boolean(snap.gpsError));

  el.gpsPromptOverlay.hidden = !showGpsOverlay;
  if (showGpsOverlay) {
    const reqGpsLabel = el.btnRequestGps.querySelector('span');
    if (!snap.gpsSupported) {
      el.gpsOverlayTitle.textContent = 'GPS Unsupported';
      el.gpsOverlayDesc.textContent =
        snap.gpsError?.message || 'This browser does not support location tracking.';
      el.btnRequestGps.hidden = true;
    } else if (snap.gpsPermissionStatus === 'denied') {
      el.gpsOverlayTitle.textContent = 'Location Permission Denied';
      el.gpsOverlayDesc.textContent =
        snap.gpsError?.message ||
        'Open your browser site settings to allow location access, then tap below.';
      el.btnRequestGps.hidden = false;
      if (reqGpsLabel) reqGpsLabel.textContent = 'Check Permission Again';
    } else if (snap.gpsPermissionStatus === 'checking') {
      el.gpsOverlayTitle.textContent = 'Checking GPS Signal...';
      el.gpsOverlayDesc.textContent =
        'Allow location access in the browser prompt if requested.';
      el.btnRequestGps.hidden = true;
    } else if (snap.gpsError) {
      el.gpsOverlayTitle.textContent = 'Waiting for GPS Signal';
      el.gpsOverlayDesc.textContent = snap.gpsError.message;
      el.btnRequestGps.hidden = false;
      if (reqGpsLabel) reqGpsLabel.textContent = 'Try Again';
    } else {
      el.gpsOverlayTitle.textContent = 'Location Permission Required';
      el.gpsOverlayDesc.textContent =
        'Enable device GPS so the app can record your route, distance, and pace accurately.';
      el.btnRequestGps.hidden = false;
      if (reqGpsLabel) reqGpsLabel.textContent = 'Enable GPS';
    }
  }

  // Metrics + 1 KM Progress Bar
  el.metricDistance.textContent = formatDistanceKm(snap.movingDistanceMeters);
  el.metricCurrentPace.textContent = formatPaceShort(snap.currentPaceSecPerKm);
  el.metricAvgPace.textContent = formatPaceShort(snap.averagePaceSecPerKm);
  el.metricMovingTime.textContent = formatDuration(snap.movingTimeMs);
  el.metricElapsedTime.textContent = formatDuration(snap.elapsedTimeMs);

  el.kmProgressWrap.hidden = !hasSession;
  if (hasSession) {
    const remMeters = snap.movingDistanceMeters % 1000;
    const pct = Math.min(100, Math.max(0, (remMeters / 1000) * 100));
    el.kmProgressFill.style.width = `${pct.toFixed(1)}%`;
    el.kmProgressText.textContent = `${(remMeters / 1000).toFixed(2)} / 1.00 km`;
  }

  const isPaused = snap.state === WORKOUT_STATES.PAUSED;
  el.movingStateHint.hidden = !isPaused;
  el.elapsedStateHint.hidden = !isPaused;

  // Walk Mode Real-Sensor Steps Card
  const isWalkMode = snap.activityMode === ACTIVITY_MODES.WALK;
  el.walkStepsCard.hidden = !isWalkMode;
  if (isWalkMode) {
    const sensor = snap.stepSensor || {};
    if (sensor.sensorConfirmed && Number.isFinite(snap.steps)) {
      el.metricSteps.textContent = snap.steps.toLocaleString('en-US');
      el.walkStepsStatus.textContent = isPaused
        ? 'Paused • Motion sensor active'
        : 'Real motion sensor';
      el.btnEnableMotion.hidden = true;
    } else if (sensor.insecureContext) {
      el.metricSteps.textContent = '--';
      el.walkStepsStatus.textContent = 'HTTPS required for motion sensor';
      el.btnEnableMotion.hidden = true;
    } else if (sensor.status === STEP_SENSOR_STATUS.PROMPT) {
      el.metricSteps.textContent = '--';
      el.walkStepsStatus.textContent = 'Motion permission needed';
      el.btnEnableMotion.hidden = false;
    } else if (sensor.status === STEP_SENSOR_STATUS.DENIED) {
      el.metricSteps.textContent = '--';
      el.walkStepsStatus.textContent = 'Motion permission denied';
      el.btnEnableMotion.hidden = true;
    } else if (sensor.status === STEP_SENSOR_STATUS.UNSUPPORTED) {
      el.metricSteps.textContent = '--';
      el.walkStepsStatus.textContent = 'Sensor N/A on this device';
      el.btnEnableMotion.hidden = true;
    } else {
      el.metricSteps.textContent = '--';
      el.walkStepsStatus.textContent =
        snap.state === WORKOUT_STATES.RECORDING
          ? 'Waiting for motion sensor...'
          : 'Counts during Walk (if sensor supported)';
      el.btnEnableMotion.hidden = true;
    }
  }

  // Quick pre-run feedback strip
  const showQuickStrip =
    snap.state === WORKOUT_STATES.IDLE || snap.state === WORKOUT_STATES.READY;
  el.quickFeedbackStrip.hidden = !showQuickStrip;

  const { audioEnabled, voiceEnabled, hapticEnabled } = snap.feedbackPreferences;
  const caps = snap.feedbackCapabilities;

  el.quickToggleAudio.setAttribute('aria-pressed', String(audioEnabled && caps.audioSupported));
  el.quickAudioState.textContent = !caps.audioSupported ? 'N/A' : audioEnabled ? 'ON' : 'OFF';
  el.quickToggleAudio.classList.toggle('unsupported', !caps.audioSupported);
  el.quickAudioIcon.className =
    audioEnabled && caps.audioSupported ? 'ri-volume-up-line' : 'ri-volume-mute-line';

  el.quickToggleVoice.setAttribute('aria-pressed', String(voiceEnabled && caps.speechSupported));
  el.quickVoiceState.textContent = !caps.speechSupported ? 'N/A' : voiceEnabled ? 'ON' : 'OFF';
  el.quickToggleVoice.classList.toggle('unsupported', !caps.speechSupported);
  el.quickVoiceIcon.className =
    voiceEnabled && caps.speechSupported ? 'ri-mic-line' : 'ri-mic-off-line';

  el.quickToggleHaptic.setAttribute(
    'aria-pressed',
    String(hapticEnabled && caps.vibrationSupported)
  );
  el.quickHapticState.textContent = !caps.vibrationSupported
    ? 'N/A'
    : hapticEnabled
      ? 'ON'
      : 'OFF';
  el.quickToggleHaptic.classList.toggle('unsupported', !caps.vibrationSupported);

  // Settings Sheet Controls
  el.toggleAudio.checked = audioEnabled;
  el.toggleAudio.disabled = !caps.audioSupported;
  el.audioCapNote.textContent = caps.audioSupported
    ? 'Sound cues for start, every 1 KM, pause, resume, and finish.'
    : 'Web Audio API is not supported by this browser.';

  el.toggleVoice.checked = voiceEnabled;
  el.toggleVoice.disabled = !caps.speechSupported;
  el.voiceCapNote.textContent = caps.speechSupported
    ? 'Voice alerts for 1 KM splits, Run-Walk guide, and Talk Test.'
    : 'SpeechSynthesis API is not supported by this browser.';

  el.toggleTalkTest.checked = uiPrefs.talkTestEnabled !== false;

  el.toggleHaptic.checked = caps.vibrationSupported ? hapticEnabled : false;
  el.toggleHaptic.disabled = !caps.vibrationSupported;
  el.hapticCapNote.textContent = caps.vibrationSupported
    ? 'Device vibration feedback on workout events.'
    : 'Not supported on this browser/device (e.g. iOS Safari).';

  el.toggleCountdown.checked = Boolean(uiPrefs.countdownEnabled);
  el.toggleDaylight.checked = isDaylight;
  el.toggleFocusMetrics.checked = isFocusMetrics;

  // Bottom Controls
  el.controlsPrerun.hidden = !(
    snap.state === WORKOUT_STATES.IDLE || snap.state === WORKOUT_STATES.READY
  );
  el.btnStart.disabled = snap.state !== WORKOUT_STATES.READY;
  if (snap.state === WORKOUT_STATES.READY) {
    el.btnStartLabel.textContent = uiPrefs.countdownEnabled ? 'START (3s)' : 'START';
  } else if (
    snap.gpsPermissionStatus === 'acquiring' &&
    Number.isFinite(snap.accuracyMeters)
  ) {
    el.btnStartLabel.textContent = `Waiting for GPS Lock (±${Math.round(snap.accuracyMeters)}m)`;
  } else {
    el.btnStartLabel.textContent = 'START (Waiting for GPS)';
  }

  el.controlsRecording.hidden =
    snap.state !== WORKOUT_STATES.RECORDING || isScreenLocked;
  el.controlsLocked.hidden = !(
    snap.state === WORKOUT_STATES.RECORDING && isScreenLocked
  );
  el.controlsPaused.hidden = snap.state !== WORKOUT_STATES.PAUSED;

  // Main Canvas Map (re-render ONLY when route, user position, zoom, online status, theme, focus, or expand changes)
  const mainMapKey = `${snap.routeVersion}:${snap.positionVersion}:${snap.isOnline}:${mainMap.zoom}:${isDaylight}:${isFocusMetrics}:${el.appShell.classList.contains('map-expanded')}`;
  if (!isFocusMetrics && mainMapKey !== lastMainMapKey) {
    lastMainMapKey = mainMapKey;
    requestAnimationFrame(() => {
      mainMap.render({
        segments: snap.segments,
        userPosition: snap.userPosition,
        isOnline: snap.isOnline,
        fitBounds: false,
        isDaylight,
      });
    });
  } else if (isFocusMetrics) {
    lastMainMapKey = mainMapKey;
  }

  // Summary Modal (supports both FINISHED save mode and Saved History Detail mode)
  const isFinished = snap.state === WORKOUT_STATES.FINISHED;
  const detailActivity =
    !isFinished && selectedHistoryActivityId
      ? snap.savedActivities.find((a) => a.id === selectedHistoryActivityId) || null
      : null;

  if (!isFinished && selectedHistoryActivityId && !detailActivity) {
    selectedHistoryActivityId = null;
  }

  const showSummary = isFinished || Boolean(detailActivity);
  el.summaryModal.hidden = !showSummary;

  if (showSummary) {
    const mode = isFinished ? 'finish' : 'history';
    const data = isFinished
      ? {
          id: snap.sessionId || 'current',
          activityMode: snap.activityMode,
          startedAtMs: snap.startedAtMs,
          distanceMeters: snap.movingDistanceMeters,
          averagePaceSecPerKm: snap.averagePaceSecPerKm,
          movingTimeMs: snap.movingTimeMs,
          elapsedTimeMs: snap.elapsedTimeMs,
          steps:
            snap.activityMode === ACTIVITY_MODES.WALK && snap.stepSensor?.sensorConfirmed
              ? snap.steps
              : null,
          stepSource:
            snap.activityMode === ACTIVITY_MODES.WALK && snap.stepSensor?.sensorConfirmed
              ? 'device_motion'
              : 'unavailable',
          laps: snap.laps,
          intervalSplits: snap.intervalSplits || [],
          phaseSummary: snap.phaseSummary || null,
          effortRating: snap.effortRating || null,
          segments: snap.segments,
          routeVer: snap.routeVersion,
        }
      : {
          ...detailActivity,
          activityMode: detailActivity.activityMode || ACTIVITY_MODES.RUN,
          routeVer: detailActivity.savedAtMs || detailActivity.finishedAtMs || 0,
        };

    const dataMode = data.activityMode || ACTIVITY_MODES.RUN;
    if (lastOpenedSummaryId !== data.id) {
      lastOpenedSummaryId = data.id;
      summarySplitsTab = dataMode === ACTIVITY_MODES.RUN_WALK ? 'intervals' : 'laps';
    }

    const summaryKey = `${mode}:${data.id}:${data.routeVer}:${summarySplitsTab}:${data.effortRating || ''}:${snap.isOnline}:${isDaylight}`;
    if (summaryKey !== lastSummaryRenderKey) {
      lastSummaryRenderKey = summaryKey;
      activeSummaryExportData = data;
      el.summaryTitle.textContent = isFinished ? 'Activity Summary' : 'Activity Details';
      el.summaryModeBadge.textContent = getModeLabel(dataMode);
      el.summaryModeBadge.dataset.mode = dataMode;
      el.summaryPhaseLegend.hidden = dataMode !== ACTIVITY_MODES.RUN_WALK;
      el.summaryTimestamp.textContent = formatDateTime(data.startedAtMs);
      el.summaryDistance.textContent = formatDistanceKm(data.distanceMeters);
      el.summaryAvgPace.textContent = formatPaceShort(data.averagePaceSecPerKm);
      el.summaryMovingTime.textContent = formatDuration(data.movingTimeMs);
      el.summaryElapsedTime.textContent = formatDuration(data.elapsedTimeMs);

      // Walk steps summary
      el.summaryStepsCard.hidden = dataMode !== ACTIVITY_MODES.WALK;
      if (dataMode === ACTIVITY_MODES.WALK) {
        if (Number.isFinite(data.steps)) {
          el.summaryStepsValue.textContent = data.steps.toLocaleString('en-US');
          el.summaryStepsNote.textContent = 'Recorded via device motion sensor';
        } else {
          el.summaryStepsValue.textContent = '--';
          el.summaryStepsNote.textContent = 'Motion sensor unavailable / not permitted';
        }
      }

      // Effort Rating (Talk Test)
      el.summaryEffortSection.hidden = !isFinished;
      if (isFinished) {
        el.btnEffortEasy.setAttribute(
          'aria-pressed',
          String(data.effortRating === 'easy')
        );
        el.btnEffortModerate.setAttribute(
          'aria-pressed',
          String(data.effortRating === 'moderate')
        );
        el.btnEffortHard.setAttribute(
          'aria-pressed',
          String(data.effortRating === 'hard')
        );
      }
      const readonlyEffortLabel = getEffortLabel(data.effortRating);
      el.summaryEffortReadonly.hidden = isFinished || !readonlyEffortLabel;
      if (!isFinished && readonlyEffortLabel) {
        el.summaryEffortBadge.textContent = readonlyEffortLabel;
      }

      // Run-Walk Phase Breakdown & Dual-Tab Splits
      const isRunWalkSummary = dataMode === ACTIVITY_MODES.RUN_WALK;
      el.summaryPhaseBreakdown.hidden = !isRunWalkSummary;
      el.summarySplitsTabs.hidden = !isRunWalkSummary;

      if (isRunWalkSummary) {
        const ps = data.phaseSummary || {};
        const fmtPhaseDur = (b) => formatDuration(b?.durationMs || 0);
        const fmtPhaseSub = (b) => {
          const dist = `${((b?.distanceMeters || 0) / 1000).toFixed(2)} km`;
          const pace =
            b && Number.isFinite(b.paceSecPerKm)
              ? `${formatPaceShort(b.paceSecPerKm)}/km`
              : '--:--';
          return `${dist} • ${pace}`;
        };
        el.summaryRunStats.textContent = fmtPhaseDur(ps.run);
        el.summaryRunPace.textContent = fmtPhaseSub(ps.run);
        el.summaryWalkStats.textContent = fmtPhaseDur(ps.walk);
        el.summaryWalkPace.textContent = fmtPhaseSub(ps.walk);
        el.summaryCooldownStats.textContent = fmtPhaseDur(ps.cooldown);
        el.summaryCooldownPace.textContent = fmtPhaseSub(ps.cooldown);

        el.tabSummaryIntervals.setAttribute(
          'aria-pressed',
          String(summarySplitsTab === 'intervals')
        );
        el.tabSummaryLaps.setAttribute('aria-pressed', String(summarySplitsTab === 'laps'));
      }

      const activeTab = isRunWalkSummary ? summarySplitsTab : 'laps';
      el.summarySplitsHeading.textContent =
        activeTab === 'intervals' ? 'INTERVAL SPLITS' : 'SPLIT SUMMARY (AUTO LAP 1 KM)';
      el.summarySplitsHeader.innerHTML = renderSplitsHeaderColumns(activeTab);
      el.summarySplitsContainer.innerHTML =
        activeTab === 'intervals'
          ? renderIntervalSplitsHtml(data.intervalSplits || [])
          : renderSplitsHtml(data.laps, data.distanceMeters, data.movingTimeMs);
      el.summaryErrorBanner.hidden = true;
      el.summaryErrorBanner.textContent = '';

      el.summaryFooterFinish.hidden = !isFinished;
      el.summaryFooterHistory.hidden = isFinished;
      el.btnSaveActivity.disabled = false;
      el.btnSaveLabel.textContent = 'SAVE ACTIVITY';

      const totalRoutePoints = (data.segments || []).reduce(
        (acc, seg) => acc + (seg.points ? seg.points.length : 0),
        0
      );
      el.btnExportGpx.disabled = totalRoutePoints === 0;
      el.btnExportGpx.title =
        totalRoutePoints === 0 ? 'No GPS points to export' : 'Export GPX';

      requestAnimationFrame(() => {
        summaryMap.render({
          segments: data.segments || [],
          userPosition: null,
          isOnline: snap.isOnline,
          fitBounds: true,
          isDaylight,
        });
      });
    }
  } else {
    lastSummaryRenderKey = null;
    lastOpenedSummaryId = null;
    activeSummaryExportData = null;
  }

  // Recovery Dialog
  if (snap.pendingRecovery) {
    el.recoveryDialog.hidden = false;
    if (snap.pendingRecovery.corrupted) {
      el.recoveryStats.innerHTML =
        '<span>Previous session data is corrupted and cannot be read.</span>';
      el.btnRecoverResume.hidden = true;
      el.btnRecoverSave.hidden = true;
    } else {
      const s = snap.pendingRecovery.session;
      el.btnRecoverResume.hidden = false;
      el.btnRecoverSave.hidden = false;
      el.recoveryStats.innerHTML = `
        <div><span class="metric-label">DISTANCE</span><strong>${formatDistanceKm(s.movingDistanceMeters)} km</strong></div>
        <div><span class="metric-label">1 KM LAPS</span><strong>${(s.laps || []).length}</strong></div>
        <div><span class="metric-label">LAST SAVED</span><strong>${formatTimeOnly(s.updatedAtMs)}</strong></div>
        <div><span class="metric-label">GPS POINTS</span><strong>${s.pointCount || 0} pts</strong></div>
      `;
    }
  } else {
    el.recoveryDialog.hidden = true;
  }

  // Laps Drawer live update when open
  if (!el.lapsDrawer.hidden) {
    const isRwDrawer = snap.activityMode === ACTIVITY_MODES.RUN_WALK;
    el.drawerSplitsTabs.hidden = !isRwDrawer;
    const effectiveDrawerTab = isRwDrawer ? drawerSplitsTab : 'laps';
    if (isRwDrawer) {
      el.tabDrawerIntervals.setAttribute(
        'aria-pressed',
        String(effectiveDrawerTab === 'intervals')
      );
      el.tabDrawerLaps.setAttribute('aria-pressed', String(effectiveDrawerTab === 'laps'));
    }
    el.drawerSplitsHeader.innerHTML = renderSplitsHeaderColumns(effectiveDrawerTab);
    el.lapsDrawerList.innerHTML =
      effectiveDrawerTab === 'intervals'
        ? renderIntervalSplitsHtml(snap.intervalSplits || [])
        : renderSplitsHtml(snap.laps, snap.movingDistanceMeters, snap.movingTimeMs);
  }

  // Saved History list update (only re-render DOM when historyVersion changes)
  if (snap.historyVersion !== lastHistoryVersion) {
    lastHistoryVersion = snap.historyVersion;
    renderHistoryList(snap.savedActivities);
  }

  // Dev Debug Panel
  if (devMode && !el.debugPanel.hidden) {
    const dbg = snap.debugStats;
    el.dbgState.textContent = dbg.recordingState;
    el.dbgPoints.textContent = `${dbg.rawGpsPoints} / ${dbg.acceptedGpsPoints}`;
    el.dbgFiltered.textContent = `${dbg.filteredGpsPoints} (acc:${dbg.filterReasons.accuracy} dup:${dbg.filterReasons.duplicate} out:${dbg.filterReasons.outlier} drift:${dbg.filterReasons.drift})`;
    el.dbgAccuracy.textContent = Number.isFinite(dbg.gpsAccuracyMeters)
      ? `±${dbg.gpsAccuracyMeters.toFixed(1)} m (${snap.accuracyLevel})`
      : '-';
    el.dbgLastUpdate.textContent = dbg.lastGpsUpdateMs
      ? formatTimeOnly(dbg.lastGpsUpdateMs)
      : '-';
    el.dbgDistance.textContent = `${dbg.totalDistanceMeters.toFixed(2)} m`;
    el.dbgIdb.textContent = dbg.lastSavedAtMs
      ? `${dbg.storageStatus} (${formatTimeOnly(dbg.lastSavedAtMs)})`
      : dbg.storageStatus;
  }
}

// === Event Bindings (Every control bound to real functionality) ===

function cancelCountdown() {
  if (countdownTimerId !== null) {
    clearInterval(countdownTimerId);
    countdownTimerId = null;
  }
  el.countdownOverlay.hidden = true;
}

el.btnRequestGps.addEventListener('click', () => {
  manager.requestGpsAccess();
});

// Pre-Run Activity Mode Selector
el.btnModeRun.addEventListener('click', () => {
  manager.setActivityMode(ACTIVITY_MODES.RUN);
});
el.btnModeWalk.addEventListener('click', () => {
  manager.setActivityMode(ACTIVITY_MODES.WALK);
});
el.btnModeRunwalk.addEventListener('click', () => {
  manager.setActivityMode(ACTIVITY_MODES.RUN_WALK);
});

// Walk Motion Sensor Permission Button (iOS explicit user gesture)
el.btnEnableMotion.addEventListener('click', () => {
  manager.requestMotionPermission();
});

// Run-Walk Quick Presets & Custom Sheet
el.btnPreset11.addEventListener('click', () => {
  manager.updateRunWalkConfig(RUN_WALK_PRESETS['1_1']);
});
el.btnPreset21.addEventListener('click', () => {
  manager.updateRunWalkConfig(RUN_WALK_PRESETS['2_1']);
});
el.btnPreset31.addEventListener('click', () => {
  manager.updateRunWalkConfig(RUN_WALK_PRESETS['3_1']);
});
el.btnPreset51.addEventListener('click', () => {
  manager.updateRunWalkConfig(RUN_WALK_PRESETS['5_1']);
});

function syncRunWalkSheetInputs(cfg) {
  const safe = cfg || {};
  const runSec = safe.runDurationSec ?? 60;
  const walkSec = safe.walkDurationSec ?? 60;
  const coolSec = safe.cooldownDurationSec ?? 120;
  el.rwRunMin.value = String(Math.floor(runSec / 60));
  el.rwRunSec.value = String(runSec % 60);
  el.rwWalkMin.value = String(Math.floor(walkSec / 60));
  el.rwWalkSec.value = String(walkSec % 60);
  el.rwCoolMin.value = String(Math.floor(coolSec / 60));
  el.rwCoolSec.value = String(coolSec % 60);
  el.rwRoundsSelect.value = String(safe.targetRounds ?? 0);
  el.rwStartWith.value = safe.startWith === 'walk' ? 'walk' : 'run';
}

function clampFieldValue(input, min, max) {
  const parsed = Number.parseInt(input.value, 10);
  const clamped = Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : min;
  input.value = String(clamped);
  return clamped;
}

el.rwRunMin.addEventListener('change', () => clampFieldValue(el.rwRunMin, 0, 60));
el.rwRunSec.addEventListener('change', () => clampFieldValue(el.rwRunSec, 0, 59));
el.rwWalkMin.addEventListener('change', () => clampFieldValue(el.rwWalkMin, 0, 60));
el.rwWalkSec.addEventListener('change', () => clampFieldValue(el.rwWalkSec, 0, 59));
el.rwCoolMin.addEventListener('change', () => clampFieldValue(el.rwCoolMin, 0, 30));
el.rwCoolSec.addEventListener('change', () => clampFieldValue(el.rwCoolSec, 0, 59));
el.rwRoundsSelect.addEventListener('change', () => {});
el.rwStartWith.addEventListener('change', () => {});

el.btnOpenRunwalkSheet.addEventListener('click', () => {
  syncRunWalkSheetInputs(latestSnapshot?.runWalkConfig);
  el.runwalkSheet.hidden = false;
});
el.btnCloseRunwalk.addEventListener('click', () => {
  el.runwalkSheet.hidden = true;
});
el.runwalkSheet.addEventListener('click', (e) => {
  if (e.target === el.runwalkSheet) el.runwalkSheet.hidden = true;
});
el.btnApplyRunwalk.addEventListener('click', async () => {
  const runTotal =
    clampFieldValue(el.rwRunMin, 0, 60) * 60 + clampFieldValue(el.rwRunSec, 0, 59);
  const walkTotal =
    clampFieldValue(el.rwWalkMin, 0, 60) * 60 + clampFieldValue(el.rwWalkSec, 0, 59);
  const coolTotal =
    clampFieldValue(el.rwCoolMin, 0, 30) * 60 + clampFieldValue(el.rwCoolSec, 0, 59);

  await manager.updateRunWalkConfig({
    runDurationSec: Math.max(15, runTotal),
    walkDurationSec: Math.max(15, walkTotal),
    cooldownDurationSec: Math.max(0, coolTotal),
    targetRounds: Number.parseInt(el.rwRoundsSelect.value, 10) || 0,
    startWith: el.rwStartWith.value === 'walk' ? 'walk' : 'run',
  });
  el.runwalkSheet.hidden = true;
});

el.btnTriggerCooldown.addEventListener('click', () => {
  manager.triggerCooldownNow();
});

// Summary & Drawer Splits Tabs (Run-Walk)
el.tabSummaryIntervals.addEventListener('click', () => {
  summarySplitsTab = 'intervals';
  lastSummaryRenderKey = null;
  if (latestSnapshot) render(latestSnapshot);
});
el.tabSummaryLaps.addEventListener('click', () => {
  summarySplitsTab = 'laps';
  lastSummaryRenderKey = null;
  if (latestSnapshot) render(latestSnapshot);
});
el.tabDrawerIntervals.addEventListener('click', () => {
  drawerSplitsTab = 'intervals';
  if (latestSnapshot) render(latestSnapshot);
});
el.tabDrawerLaps.addEventListener('click', () => {
  drawerSplitsTab = 'laps';
  if (latestSnapshot) render(latestSnapshot);
});

el.btnStart.addEventListener('click', () => {
  if (
    latestSnapshot?.activityMode === ACTIVITY_MODES.WALK &&
    latestSnapshot?.stepSensor?.status === STEP_SENSOR_STATUS.PROMPT
  ) {
    manager.requestMotionPermission();
  }
  if (!latestSnapshot?.uiPreferences?.countdownEnabled) {
    manager.startWorkout();
    return;
  }

  cancelCountdown();
  let remaining = 3;
  el.countdownNumber.textContent = String(remaining);
  el.countdownOverlay.hidden = false;
  manager.playCountdownTick(remaining);

  countdownTimerId = setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      cancelCountdown();
      manager.startWorkout();
      return;
    }
    el.countdownNumber.textContent = String(remaining);
    manager.playCountdownTick(remaining);
  }, 1000);
});

el.btnCancelCountdown.addEventListener('click', cancelCountdown);

// Touch Lock & Hold-to-Unlock (1000ms)
el.btnLockScreen.addEventListener('click', () => {
  if (latestSnapshot?.state !== WORKOUT_STATES.RECORDING) return;
  el.settingsSheet.hidden = true;
  el.lapsDrawer.hidden = true;
  el.historySheet.hidden = true;
  el.runwalkSheet.hidden = true;
  isScreenLocked = true;
  manager.triggerMicroHaptic(25);
  render(latestSnapshot);
});

let unlockIntervalId = null;
let unlockStartMs = 0;

function resetUnlockProgress() {
  if (unlockIntervalId !== null) {
    clearInterval(unlockIntervalId);
    unlockIntervalId = null;
  }
  el.unlockProgressFill.style.width = '0%';
}

el.btnHoldUnlock.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  try {
    el.btnHoldUnlock.setPointerCapture(e.pointerId);
  } catch {
    // Ignore when unsupported
  }
  manager.triggerMicroHaptic(20);
  unlockStartMs = performance.now();
  resetUnlockProgress();

  unlockIntervalId = setInterval(() => {
    const elapsed = performance.now() - unlockStartMs;
    const pct = Math.min(100, (elapsed / HOLD_UNLOCK_MS) * 100);
    el.unlockProgressFill.style.width = `${pct}%`;
    if (elapsed >= HOLD_UNLOCK_MS) {
      resetUnlockProgress();
      isScreenLocked = false;
      manager.triggerMicroHaptic(50);
      if (latestSnapshot) render(latestSnapshot);
    }
  }, 30);
});

el.btnHoldUnlock.addEventListener('pointerup', resetUnlockProgress);
el.btnHoldUnlock.addEventListener('pointercancel', resetUnlockProgress);
el.btnHoldUnlock.addEventListener('lostpointercapture', resetUnlockProgress);
el.btnHoldUnlock.addEventListener('contextmenu', (e) => e.preventDefault());

el.btnHoldUnlock.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    isScreenLocked = false;
    if (latestSnapshot) render(latestSnapshot);
  }
});

// Tap-to-Announce & Focus Metrics toggles on Hero Distance card
el.btnAnnounceStatus.addEventListener('click', () => {
  manager.announceLiveStatus();
});

el.btnToggleFocusMode.addEventListener('click', () => {
  if (!latestSnapshot) return;
  manager.updatePreferences({
    focusMetricsMode: !latestSnapshot.uiPreferences?.focusMetricsMode,
  });
});

// GPX Export
el.btnExportGpx.addEventListener('click', () => {
  if (!activeSummaryExportData) return;
  const totalRoutePoints = (activeSummaryExportData.segments || []).reduce(
    (acc, seg) => acc + (seg.points ? seg.points.length : 0),
    0
  );
  if (totalRoutePoints === 0) return;

  const xml = buildGpxXml(activeSummaryExportData);
  const blob = new Blob([xml], { type: 'application/gpx+xml' });
  const url = URL.createObjectURL(blob);
  const datePart = Number.isFinite(activeSummaryExportData.startedAtMs)
    ? new Date(activeSummaryExportData.startedAtMs).toISOString().slice(0, 10)
    : 'run';
  const filename = `runtracker-${datePart}.gpx`;
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  manager.showNotice('GPX Exported', filename, 'good', 2800);
});

el.btnPause.addEventListener('click', () => {
  manager.pauseWorkout();
});

el.btnResume.addEventListener('click', () => {
  manager.resumeWorkout();
});

el.btnPausedFinish.addEventListener('click', () => {
  openConfirmation({
    title: 'Finish Workout?',
    desc: 'Your workout will end and open the final summary for saving.',
    acceptLabel: 'Yes, Finish',
    onAccept: () => manager.finishWorkout(),
  });
});

// Hold-to-Finish (1500ms) during RECORDING to prevent accidental stops
let holdIntervalId = null;
let holdStartMs = 0;
let holdCompleted = false;
let holdHintTimerId = null;

function resetHoldProgress() {
  if (holdIntervalId !== null) {
    clearInterval(holdIntervalId);
    holdIntervalId = null;
  }
  el.holdProgressFill.style.width = '0%';
}

function showHoldHintToast() {
  if (holdHintTimerId !== null) {
    clearTimeout(holdHintTimerId);
    holdHintTimerId = null;
  }
  el.holdHintToast.hidden = false;
  holdHintTimerId = setTimeout(() => {
    el.holdHintToast.hidden = true;
    holdHintTimerId = null;
  }, 2200);
}

el.btnHoldFinish.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  try {
    el.btnHoldFinish.setPointerCapture(e.pointerId);
  } catch {
    // Ignore when unsupported
  }
  manager.triggerMicroHaptic(25);
  holdCompleted = false;
  holdStartMs = performance.now();
  resetHoldProgress();

  holdIntervalId = setInterval(() => {
    const elapsed = performance.now() - holdStartMs;
    const pct = Math.min(100, (elapsed / HOLD_FINISH_MS) * 100);
    el.holdProgressFill.style.width = `${pct}%`;
    if (elapsed >= HOLD_FINISH_MS) {
      holdCompleted = true;
      resetHoldProgress();
      manager.finishWorkout();
    }
  }, 30);
});

const cancelHold = () => {
  if (!holdCompleted && holdIntervalId !== null) {
    const elapsed = performance.now() - holdStartMs;
    resetHoldProgress();
    if (elapsed > 30 && elapsed < HOLD_FINISH_MS) {
      showHoldHintToast();
    }
  }
};

el.btnHoldFinish.addEventListener('pointerup', cancelHold);
el.btnHoldFinish.addEventListener('pointercancel', cancelHold);
el.btnHoldFinish.addEventListener('lostpointercapture', cancelHold);
el.btnHoldFinish.addEventListener('contextmenu', (e) => e.preventDefault());

// Keyboard accessibility fallback for Hold-to-Finish
el.btnHoldFinish.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    openConfirmation({
      title: 'Finish Workout?',
      desc: 'Confirm to stop recording and open the activity summary.',
      acceptLabel: 'Yes, Finish',
      onAccept: () => manager.finishWorkout(),
    });
  }
});

// Summary Actions
el.btnSaveActivity.addEventListener('click', async () => {
  el.btnSaveActivity.disabled = true;
  el.btnSaveLabel.textContent = 'Saving...';
  el.summaryErrorBanner.hidden = true;
  const res = await manager.saveActivity();
  if (!res.ok) {
    el.btnSaveActivity.disabled = false;
    el.btnSaveLabel.textContent = 'SAVE ACTIVITY';
    el.summaryErrorBanner.hidden = false;
    el.summaryErrorBanner.textContent =
      res.error?.message ||
      'Failed to save activity to local device storage.';
  }
});

el.btnDiscardActivity.addEventListener('click', () => {
  openConfirmation({
    title: 'Discard Activity?',
    desc: 'Route, distance, and split data for this session will be permanently deleted.',
    acceptLabel: 'Discard',
    onAccept: () => manager.discardActivity(),
  });
});

el.btnEffortEasy.addEventListener('click', () => {
  manager.setEffortRating('easy');
});
el.btnEffortModerate.addEventListener('click', () => {
  manager.setEffortRating('moderate');
});
el.btnEffortHard.addEventListener('click', () => {
  manager.setEffortRating('hard');
});

el.btnCloseSummaryDetail.addEventListener('click', () => {
  selectedHistoryActivityId = null;
  lastSummaryRenderKey = null;
  if (latestSnapshot) render(latestSnapshot);
});

el.btnDeleteHistoryDetail.addEventListener('click', () => {
  if (!selectedHistoryActivityId) return;
  const targetId = selectedHistoryActivityId;
  openConfirmation({
    title: 'Delete Saved Activity?',
    desc: 'This activity will be removed from local device storage.',
    acceptLabel: 'Delete',
    onAccept: async () => {
      selectedHistoryActivityId = null;
      lastSummaryRenderKey = null;
      await manager.deleteSavedActivity(targetId);
    },
  });
});

// Confirmation Dialog Actions
el.btnConfirmCancel.addEventListener('click', closeConfirmation);
el.btnConfirmAccept.addEventListener('click', async () => {
  const fn = confirmActionHandler;
  closeConfirmation();
  if (fn) await fn();
});

// Recovery Dialog Actions
el.btnRecoverResume.addEventListener('click', () => {
  manager.recoverSession('resume');
});
el.btnRecoverSave.addEventListener('click', () => {
  manager.recoverSession('save_last');
});
el.btnRecoverDiscard.addEventListener('click', () => {
  manager.recoverSession('discard');
});

// Quick Toggles & Settings Sheet
el.quickToggleAudio.addEventListener('click', () => {
  if (!latestSnapshot) return;
  manager.updateFeedbackPreferences({
    audioEnabled: !latestSnapshot.feedbackPreferences.audioEnabled,
  });
});

el.quickToggleVoice.addEventListener('click', () => {
  if (!latestSnapshot) return;
  manager.updateFeedbackPreferences({
    voiceEnabled: !latestSnapshot.feedbackPreferences.voiceEnabled,
  });
});

el.quickToggleHaptic.addEventListener('click', () => {
  if (!latestSnapshot) return;
  if (!latestSnapshot.feedbackCapabilities.vibrationSupported) {
    el.settingsSheet.hidden = false;
    return;
  }
  manager.updateFeedbackPreferences({
    hapticEnabled: !latestSnapshot.feedbackPreferences.hapticEnabled,
  });
});

el.toggleAudio.addEventListener('change', (e) => {
  manager.updateFeedbackPreferences({ audioEnabled: e.target.checked });
});

el.toggleVoice.addEventListener('change', (e) => {
  manager.updateFeedbackPreferences({ voiceEnabled: e.target.checked });
});

el.toggleTalkTest.addEventListener('change', (e) => {
  manager.updatePreferences({ talkTestEnabled: e.target.checked });
});

el.toggleHaptic.addEventListener('change', (e) => {
  manager.updatePreferences({ hapticEnabled: e.target.checked });
});

el.toggleCountdown.addEventListener('change', (e) => {
  manager.updatePreferences({ countdownEnabled: e.target.checked });
});

el.toggleDaylight.addEventListener('change', (e) => {
  manager.updatePreferences({ daylightMode: e.target.checked });
});

el.toggleFocusMetrics.addEventListener('change', (e) => {
  manager.updatePreferences({ focusMetricsMode: e.target.checked });
});

el.btnSettings.addEventListener('click', () => {
  el.settingsSheet.hidden = false;
});
el.btnTestFeedback.addEventListener('click', () => {
  manager.testFeedback();
});
el.btnCloseSettings.addEventListener('click', () => {
  el.settingsSheet.hidden = true;
});
el.settingsSheet.addEventListener('click', (e) => {
  if (e.target === el.settingsSheet) el.settingsSheet.hidden = true;
});

// Laps Drawer
el.btnLaps.addEventListener('click', () => {
  if (latestSnapshot) {
    drawerSplitsTab =
      latestSnapshot.activityMode === ACTIVITY_MODES.RUN_WALK ? 'intervals' : 'laps';
  }
  el.lapsDrawer.hidden = false;
  if (latestSnapshot) render(latestSnapshot);
});
el.btnCloseLaps.addEventListener('click', () => {
  el.lapsDrawer.hidden = true;
});
el.lapsDrawer.addEventListener('click', (e) => {
  if (e.target === el.lapsDrawer) el.lapsDrawer.hidden = true;
});

// History Sheet
el.btnHistory.addEventListener('click', () => {
  el.historySheet.hidden = false;
});
el.btnCloseHistory.addEventListener('click', () => {
  el.historySheet.hidden = true;
});
el.historySheet.addEventListener('click', (e) => {
  if (e.target === el.historySheet) el.historySheet.hidden = true;
});
el.historyList.addEventListener('click', (e) => {
  const viewBtn = e.target.closest('[data-view-id]');
  if (viewBtn) {
    selectedHistoryActivityId = viewBtn.getAttribute('data-view-id');
    lastSummaryRenderKey = null;
    el.historySheet.hidden = true;
    if (latestSnapshot) render(latestSnapshot);
    return;
  }

  const delBtn = e.target.closest('[data-delete-id]');
  if (!delBtn) return;
  const activityId = delBtn.getAttribute('data-delete-id');
  openConfirmation({
    title: 'Delete Saved Activity?',
    desc: 'This activity will be removed from local device storage.',
    acceptLabel: 'Delete',
    onAccept: () => manager.deleteSavedActivity(activityId),
  });
});

// Map Controls
el.btnZoomIn.addEventListener('click', () => {
  mainMap.zoomIn();
  lastMainMapKey = null;
  if (latestSnapshot) render(latestSnapshot);
});

el.btnZoomOut.addEventListener('click', () => {
  mainMap.zoomOut();
  lastMainMapKey = null;
  if (latestSnapshot) render(latestSnapshot);
});

el.btnToggleMapSize.addEventListener('click', () => {
  const expanded = el.appShell.classList.toggle('map-expanded');
  el.iconMapSize.className = expanded
    ? 'ri-fullscreen-exit-line'
    : 'ri-fullscreen-line';
  lastMainMapKey = null;
  if (latestSnapshot) {
    requestAnimationFrame(() => render(latestSnapshot));
  }
});

el.btnRecenterMap.addEventListener('click', () => {
  mainMap.recenter(latestSnapshot?.userPosition || null);
});

// Banner Dismiss
el.btnDismissBanner.addEventListener('click', () => {
  if (latestSnapshot?.bannerNotice) {
    bannerDismissedForKey = `${latestSnapshot.bannerNotice.eventType}:${latestSnapshot.bannerNotice.title}:${latestSnapshot.bannerNotice.detail}`;
  }
  el.feedbackBanner.hidden = true;
});

// Debug Panel (Dev mode only)
el.btnDebugToggle.addEventListener('click', () => {
  if (!devMode) return;
  el.debugPanel.hidden = !el.debugPanel.hidden;
  if (latestSnapshot) render(latestSnapshot);
});
el.btnDebugClose.addEventListener('click', () => {
  el.debugPanel.hidden = true;
});

// Escape closes the topmost dismissible overlay or detail view
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!el.confirmDialog.hidden) {
    closeConfirmation();
  } else if (!el.runwalkSheet.hidden) {
    el.runwalkSheet.hidden = true;
  } else if (!el.settingsSheet.hidden) {
    el.settingsSheet.hidden = true;
  } else if (!el.lapsDrawer.hidden) {
    el.lapsDrawer.hidden = true;
  } else if (!el.historySheet.hidden) {
    el.historySheet.hidden = true;
  } else if (!el.summaryModal.hidden && selectedHistoryActivityId) {
    selectedHistoryActivityId = null;
    lastSummaryRenderKey = null;
    if (latestSnapshot) render(latestSnapshot);
  }
});

// Re-render canvases cleanly on resize
window.addEventListener('resize', () => {
  lastMainMapKey = null;
  lastSummaryRenderKey = null;
  if (latestSnapshot) render(latestSnapshot);
});

// Bootstrap + PWA Service Worker Registration (app-shell caching only)
if (
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  (window.location.protocol === 'https:' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1')
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

manager.subscribe(render);
manager.init();
