import { INTERVAL_PHASES } from '@/engines/interval-guide';
import type { GuideRoutePoint } from '@/engines/gpx-importer';
import type { RoutePoint, RouteSegment, UserPosition } from '@/engines/workout-manager';
import {
  TILE_SIZE,
  drawRouteDirectionChevrons,
  extractKmMarkers,
  metersPerPixel,
  projectToWorldPx,
  simplifyScreenPointsRDP,
  tracePolylinePath,
  unprojectWorldPxToLatLng,
  type ScreenPoint,
} from '@/lib/route-geometry';
import { buildPointsWithCumulative } from '@/lib/route-builder-codec';

const MAX_CACHED_TILES = 120;

interface TileCacheEntry {
  status: 'loading' | 'loaded' | 'error';
  img: HTMLImageElement | null;
}

export interface RouteRenderArgs {
  segments: ReadonlyArray<RouteSegment>;
  guideRoute?: ReadonlyArray<GuideRoutePoint> | null;
  guideSegments?: ReadonlyArray<ReadonlyArray<GuideRoutePoint>> | null;
  userPosition: UserPosition | null;
  isOnline: boolean;
  fitBounds: boolean;
  isDaylight: boolean;
  showKmMarkers?: boolean;
  showFinishMarker?: boolean;
}

export class RouteCanvasRenderer {
  private canvas: HTMLCanvasElement;
  private attributionEl: HTMLElement | null;
  private ctx: CanvasRenderingContext2D | null;
  private tileCache = new Map<string, TileCacheEntry>();
  private segmentPathCache = new Map<
    number,
    {
      pointsRef: ReadonlyArray<RoutePoint>;
      zoom: number;
      pointCount: number;
      runs: Array<{ phase: string; worldPts: ScreenPoint[] }>;
    }
  >();
  private guidePathCache: {
    ref: unknown;
    zoom: number;
    paths: ScreenPoint[][];
  } | null = null;
  private followUser = true;
  private zoom = 16;
  private center: { lat: number; lng: number } | null = null;
  private lastRenderArgs: RouteRenderArgs | null = null;
  private tileRedrawRafId: number | null = null;
  private destroyed = false;

  constructor(canvas: HTMLCanvasElement, attributionEl: HTMLElement | null = null) {
    this.canvas = canvas;
    this.attributionEl = attributionEl;
    this.ctx = canvas.getContext('2d');
  }

  destroy(): void {
    this.destroyed = true;
    if (this.tileRedrawRafId !== null) {
      cancelAnimationFrame(this.tileRedrawRafId);
      this.tileRedrawRafId = null;
    }
    this.lastRenderArgs = null;
    this.tileCache.clear();
    this.segmentPathCache.clear();
    this.guidePathCache = null;
  }

  redraw(): void {
    if (!this.destroyed && this.lastRenderArgs) {
      this.render(this.lastRenderArgs);
    }
  }

  #scheduleTileRedraw(): void {
    if (this.destroyed || this.tileRedrawRafId !== null || !this.lastRenderArgs) return;
    this.tileRedrawRafId = requestAnimationFrame(() => {
      this.tileRedrawRafId = null;
      if (!this.destroyed && this.lastRenderArgs) {
        this.render(this.lastRenderArgs);
      }
    });
  }

  zoomIn(): void {
    this.zoom = Math.min(19, this.zoom + 1);
    if (this.lastRenderArgs) this.render({ ...this.lastRenderArgs, fitBounds: false });
  }

  zoomOut(): void {
    this.zoom = Math.max(11, this.zoom - 1);
    if (this.lastRenderArgs) this.render({ ...this.lastRenderArgs, fitBounds: false });
  }

  panByPixels(dx: number, dy: number): void {
    if (!this.center || !this.lastRenderArgs) return;
    this.followUser = false;
    const world = projectToWorldPx(this.center.lat, this.center.lng, this.zoom);
    this.center = unprojectWorldPxToLatLng(world.x - dx, world.y - dy, this.zoom);
    this.lastRenderArgs = { ...this.lastRenderArgs, fitBounds: false };
    this.#scheduleTileRedraw();
  }

  fitRoute(): void {
    if (!this.lastRenderArgs) return;
    const rect = this.canvas.getBoundingClientRect();
    const hasRec = this.lastRenderArgs.segments.some((s) => (s.points?.length || 0) > 0);
    const fitSegs = hasRec
      ? this.lastRenderArgs.segments
      : this.lastRenderArgs.guideRoute?.length
        ? [{ segmentIndex: 0, points: this.lastRenderArgs.guideRoute as unknown as RoutePoint[] }]
        : [];
    const fitted = this.#computeFitBounds(fitSegs, rect.width || 360, rect.height || 480);
    if (fitted) {
      this.center = { lat: fitted.lat, lng: fitted.lng };
      this.zoom = fitted.zoom;
    }
    this.render({ ...this.lastRenderArgs, fitBounds: false });
  }

  recenter(userPos: UserPosition | null): void {
    this.followUser = true;
    if (userPos) {
      this.center = { lat: userPos.lat, lng: userPos.lng };
    }
    if (this.lastRenderArgs) {
      this.render(this.lastRenderArgs);
    }
  }

  #getTile(z: number, x: number, y: number, isOnline: boolean): TileCacheEntry | null {
    const maxTile = Math.pow(2, z);
    const wrappedX = ((x % maxTile) + maxTile) % maxTile;
    if (y < 0 || y >= maxTile) return null;

    const key = `${z}/${wrappedX}/${y}`;
    const existing = this.tileCache.get(key);
    if (existing) {
      // Refresh LRU recency on hit
      this.tileCache.delete(key);
      this.tileCache.set(key, existing);
      return existing;
    }
    if (!isOnline) return null;

    const entry: TileCacheEntry = { status: 'loading', img: null };
    if (this.tileCache.size >= MAX_CACHED_TILES) {
      const oldestKey = this.tileCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.tileCache.delete(oldestKey);
      }
    }
    this.tileCache.set(key, entry);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (this.destroyed) return;
      entry.status = 'loaded';
      entry.img = img;
      this.#scheduleTileRedraw();
    };
    img.onerror = () => {
      entry.status = 'error';
      // Evict failed tile entry so transient offline errors retry once back online
      if (this.tileCache.get(key) === entry) {
        this.tileCache.delete(key);
      }
    };
    img.src = `https://tile.openstreetmap.org/${z}/${wrappedX}/${y}.png`;
    return entry;
  }

  #computeFitBounds(
    segments: ReadonlyArray<RouteSegment>,
    width: number,
    height: number
  ): { lat: number; lng: number; zoom: number } | null {
    const allPts: RoutePoint[] = [];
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

  render(args: RouteRenderArgs): void {
    if (this.destroyed || !this.ctx) return;
    this.lastRenderArgs = args;
    const {
      segments = [],
      guideRoute = null,
      guideSegments = null,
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
      const hasRec = segments.some((s) => (s.points?.length || 0) > 0);
      const fitSegs = hasRec ? segments : guideRoute?.length ? [{ segmentIndex: 0, points: guideRoute as unknown as RoutePoint[] }] : [];
      const fitted = this.#computeFitBounds(fitSegs, w, h);
      if (fitted) {
        activeCenter = this.center = { lat: fitted.lat, lng: fitted.lng };
        activeZoom = this.zoom = fitted.zoom;
      }
    } else if (this.followUser && userPosition) {
      activeCenter = { lat: userPosition.lat, lng: userPosition.lng };
      this.center = activeCenter;
    } else if (!activeCenter && guideRoute && guideRoute.length > 0) {
      const fittedGuide = this.#computeFitBounds(
        [{ segmentIndex: 0, points: guideRoute as unknown as RoutePoint[] }],
        w,
        h
      );
      if (fittedGuide) {
        activeCenter = { lat: fittedGuide.lat, lng: fittedGuide.lng };
        activeZoom = fittedGuide.zoom;
      }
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
      this.attributionEl.textContent = drewAnyTile ? '© OSM' : 'Offline Grid';
    }

    // Draw imported GPX Route Guide (Strava-style high-contrast polyline + casing + directional chevrons)
    const activeGuideSegs: ReadonlyArray<ReadonlyArray<GuideRoutePoint>> =
      guideSegments && guideSegments.length > 0
        ? guideSegments
        : guideRoute && guideRoute.length >= 2
          ? [guideRoute]
          : [];
    const hasRecordedTrack = segments.some((s) => (s.points?.length || 0) > 0);
    if (activeGuideSegs.length > 0) {
      const guideKeyRef = guideSegments && guideSegments.length > 0 ? guideSegments : guideRoute;
      let cachedGuide = this.guidePathCache;
      if (!cachedGuide || cachedGuide.ref !== guideKeyRef || cachedGuide.zoom !== activeZoom) {
        const paths: ScreenPoint[][] = [];
        for (const gSeg of activeGuideSegs) {
          if (gSeg.length < 2) continue;
          const simplifiedWorld = simplifyScreenPointsRDP(
            gSeg.map((pt) => projectToWorldPx(pt.lat, pt.lng, activeZoom)),
            0.9
          );
          if (simplifiedWorld.length >= 2) paths.push(simplifiedWorld);
        }
        cachedGuide = { ref: guideKeyRef, zoom: activeZoom, paths };
        this.guidePathCache = cachedGuide;
      }
      ctx.save();
      ctx.translate(offsetX, offsetY);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const worldPath of cachedGuide.paths) {
        tracePolylinePath(ctx, worldPath);
        ctx.strokeStyle = isDaylight ? 'rgba(15, 23, 42, 0.78)' : 'rgba(5, 10, 14, 0.86)';
        ctx.lineWidth = hasRecordedTrack ? 7.5 : 8.5;
        ctx.stroke();

        ctx.strokeStyle = isDaylight ? '#059669' : '#00dc82';
        ctx.lineWidth = hasRecordedTrack ? 4.2 : 5;
        ctx.stroke();

        drawRouteDirectionChevrons(ctx, worldPath, {
          spacingPx: 82,
          sizePx: 3.6,
          strokeStyle: 'rgba(255, 255, 255, 0.94)',
          lineWidth: 1.7,
        });
      }
      ctx.restore();

      // Draw Start (S), Finish (F), and optional KM pins for the GPX guide route
      const firstGuideSeg = activeGuideSegs[0];
      const lastGuideSeg = activeGuideSegs[activeGuideSegs.length - 1];
      const gStart = firstGuideSeg[0];
      const gEnd = lastGuideSeg[lastGuideSeg.length - 1];

      if (args.showKmMarkers && !hasRecordedTrack) {
        const flatGuide = guideRoute && guideRoute.length >= 2 ? guideRoute : activeGuideSegs.flat();
        const kmPins = extractKmMarkers([{ points: buildPointsWithCumulative(flatGuide) }]);
        ctx.font = '800 10px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const pin of kmPins) {
          const pw = projectToWorldPx(pin.lat, pin.lng, activeZoom);
          const px = pw.x + offsetX;
          const py = pw.y + offsetY;
          ctx.beginPath();
          ctx.arc(px, py, 11, 0, Math.PI * 2);
          ctx.fillStyle = '#0b0d10';
          ctx.fill();
          ctx.lineWidth = 2.2;
          ctx.strokeStyle = '#00dc82';
          ctx.stroke();
          ctx.fillStyle = '#f8fafc';
          ctx.fillText(`${pin.km}K`, px, py + 0.5);
        }
      }

      if (gStart && gEnd) {
        const drawGuideBadge = (pt: GuideRoutePoint, label: string, bg: string, fg: string) => {
          const wp = projectToWorldPx(pt.lat, pt.lng, activeZoom);
          const bx = wp.x + offsetX;
          const by = wp.y + offsetY;
          ctx.beginPath();
          ctx.arc(bx, by, 10.5, 0, Math.PI * 2);
          ctx.fillStyle = bg;
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#0b0d10';
          ctx.stroke();
          ctx.fillStyle = fg;
          ctx.font = '900 10px -apple-system, BlinkMacSystemFont, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, bx, by + 0.5);
        };
        const sw = projectToWorldPx(gStart.lat, gStart.lng, activeZoom);
        const ew = projectToWorldPx(gEnd.lat, gEnd.lng, activeZoom);
        if (Math.hypot(ew.x - sw.x, ew.y - sw.y) > 14) {
          drawGuideBadge(gStart, 'S', '#00dc82', '#05120c');
          drawGuideBadge(gEnd, 'F', '#ef4444', '#ffffff');
        } else {
          drawGuideBadge(gStart, 'S/F', '#00dc82', '#05120c');
        }
      }
    }

    const getPhaseStroke = (phaseType: string | undefined): string => {
      if (phaseType === INTERVAL_PHASES.WALK) {
        return isDaylight ? '#0284c7' : '#38bdf8';
      }
      if (phaseType === INTERVAL_PHASES.COOLDOWN) {
        return isDaylight ? '#7c3aed' : '#a78bfa';
      }
      return isDaylight ? '#059669' : '#00dc82';
    };

    let firstPt: RoutePoint | null = null;
    let lastPt: RoutePoint | null = null;
    let totalPts = 0;

    if (segments.length === 0 && this.segmentPathCache.size > 0) {
      this.segmentPathCache.clear();
    }

    for (const seg of segments) {
      const pts = seg.points || [];
      if (pts.length === 0) continue;
      if (!firstPt) firstPt = pts[0];
      lastPt = pts[pts.length - 1];
      totalPts += pts.length;

      if (pts.length >= 2) {
        const cached = this.segmentPathCache.get(seg.segmentIndex);
        let worldRuns: Array<{ phase: string; worldPts: ScreenPoint[] }>;

        if (
          cached &&
          cached.pointsRef === pts &&
          cached.zoom === activeZoom &&
          cached.pointCount === pts.length
        ) {
          worldRuns = cached.runs;
        } else {
          worldRuns = [];
          let activePhase: string =
            pts[1].phaseType || pts[0].phaseType || INTERVAL_PHASES.RUN;
          let runPts: ScreenPoint[] = [projectToWorldPx(pts[0].lat, pts[0].lng, activeZoom)];

          for (let i = 1; i < pts.length; i += 1) {
            const ptPhase: string = pts[i].phaseType || INTERVAL_PHASES.RUN;
            const wp = projectToWorldPx(pts[i].lat, pts[i].lng, activeZoom);
            runPts.push(wp);
            if (ptPhase !== activePhase) {
              worldRuns.push({
                phase: activePhase,
                worldPts: simplifyScreenPointsRDP(runPts, 1.8),
              });
              activePhase = ptPhase;
              runPts = [wp];
            }
          }
          if (runPts.length >= 2) {
            worldRuns.push({
              phase: activePhase,
              worldPts: simplifyScreenPointsRDP(runPts, 1.8),
            });
          }
          this.segmentPathCache.set(seg.segmentIndex, {
            pointsRef: pts,
            zoom: activeZoom,
            pointCount: pts.length,
            runs: worldRuns,
          });
        }

        const runs = worldRuns.map((r) => ({
          phase: r.phase,
          simplified: r.worldPts.map((wp) => ({ x: wp.x + offsetX, y: wp.y + offsetY })),
        }));

        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        ctx.strokeStyle = isDaylight ? '#ffffff' : '#07130e';
        ctx.lineWidth = 7;
        for (const run of runs) {
          tracePolylinePath(ctx, run.simplified);
          ctx.stroke();
        }

        ctx.lineWidth = 4;
        for (const run of runs) {
          tracePolylinePath(ctx, run.simplified);
          ctx.strokeStyle = getPhaseStroke(run.phase);
          ctx.stroke();
        }
      }
    }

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

    if ((fitBounds || args.showFinishMarker) && lastPt && totalPts >= 2) {
      const fw = projectToWorldPx(lastPt.lat, lastPt.lng, activeZoom);
      ctx.beginPath();
      ctx.arc(fw.x + offsetX, fw.y + offsetY, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#ef4444';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }

    if (args.showKmMarkers) {
      const kmPins = extractKmMarkers(segments);
      ctx.font = '700 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const pin of kmPins) {
        const pw = projectToWorldPx(pin.lat, pin.lng, activeZoom);
        const px = pw.x + offsetX;
        const py = pw.y + offsetY;
        ctx.beginPath();
        ctx.arc(px, py, 11, 0, Math.PI * 2);
        ctx.fillStyle = isDaylight ? '#0f172a' : '#0b0d10';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#00dc82';
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(`${pin.km}`, px, py + 0.5);
      }
    }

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
