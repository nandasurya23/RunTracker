import type { GuideRoutePoint } from '@/engines/gpx-importer';
import {
  TILE_SIZE,
  drawRouteDirectionChevrons,
  extractKmMarkers,
  projectToWorldPx,
  simplifyScreenPointsRDP,
  tracePolylinePath,
  unprojectWorldPxToLatLng,
} from '@/lib/route-geometry';
import { buildPointsWithCumulative } from '@/lib/route-builder-codec';

interface TileEntry {
  status: 'loading' | 'loaded' | 'error';
  img: HTMLImageElement | null;
}

export interface RouteBuilderRenderState {
  points: ReadonlyArray<GuideRoutePoint>;
  waypoints?: ReadonlyArray<GuideRoutePoint>;
  pendingPoint?: GuideRoutePoint | null;
  isOnline: boolean;
  isDaylight: boolean;
  showWaypoints: boolean;
}

export class RouteBuilderCanvas {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private tiles = new Map<string, TileEntry>();
  private center = { lat: -6.2185, lng: 106.8025 }; // Default GBK Jakarta fallback if GPS unavailable
  private zoom = 15;
  private lastState: RouteBuilderRenderState | null = null;
  private rafId: number | null = null;
  private destroyed = false;

  constructor(canvas: HTMLCanvasElement, initialCenter?: { lat: number; lng: number } | null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    if (initialCenter) {
      this.center = { lat: initialCenter.lat, lng: initialCenter.lng };
    }
  }

  destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.tiles.clear();
  }

  setCenter(lat: number, lng: number, zoom?: number): void {
    this.center = { lat, lng };
    if (typeof zoom === 'number') this.zoom = Math.max(11, Math.min(19, Math.round(zoom)));
    this.redraw();
  }

  zoomIn(): void {
    this.zoom = Math.min(19, this.zoom + 1);
    this.redraw();
  }

  zoomOut(): void {
    this.zoom = Math.max(11, this.zoom - 1);
    this.redraw();
  }

  zoomAtScreenPoint(deltaSteps: number, clientX: number, clientY: number): void {
    const nextZoom = Math.max(11, Math.min(19, this.zoom + deltaSteps));
    if (nextZoom === this.zoom) return;

    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      this.zoom = nextZoom;
      this.redraw();
      return;
    }

    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const anchorGeo = this.screenToLatLng(clientX, clientY);
    this.zoom = nextZoom;
    const anchorWorld = projectToWorldPx(anchorGeo.lat, anchorGeo.lng, this.zoom);
    const newCenterWorldX = anchorWorld.x - (localX - rect.width / 2);
    const newCenterWorldY = anchorWorld.y - (localY - rect.height / 2);
    this.center = unprojectWorldPxToLatLng(newCenterWorldX, newCenterWorldY, this.zoom);
    this.redraw();
  }

  panByPixels(dx: number, dy: number): void {
    const world = projectToWorldPx(this.center.lat, this.center.lng, this.zoom);
    this.center = unprojectWorldPxToLatLng(world.x - dx, world.y - dy, this.zoom);
    this.redraw();
  }

  screenToLatLng(clientX: number, clientY: number): GuideRoutePoint {
    const rect = this.canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const cw = projectToWorldPx(this.center.lat, this.center.lng, this.zoom);
    const worldX = cw.x + (localX - rect.width / 2);
    const worldY = cw.y + (localY - rect.height / 2);
    return unprojectWorldPxToLatLng(worldX, worldY, this.zoom);
  }

  fitPoints(points: ReadonlyArray<GuideRoutePoint>): void {
    if (points.length === 0) return;
    if (points.length === 1) {
      this.center = { lat: points[0].lat, lng: points[0].lng };
      this.zoom = 16;
      this.redraw();
      return;
    }
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (const p of points) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    }
    const rect = this.canvas.getBoundingClientRect();
    const w = rect.width || 360;
    const h = rect.height || 520;
    this.center = { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 };
    for (let z = 18; z >= 11; z -= 1) {
      const nw = projectToWorldPx(maxLat, minLng, z);
      const se = projectToWorldPx(minLat, maxLng, z);
      if (Math.abs(se.x - nw.x) <= w * 0.74 && Math.abs(se.y - nw.y) <= h * 0.74) {
        this.zoom = z;
        this.redraw();
        return;
      }
    }
    this.zoom = 11;
    this.redraw();
  }

  redraw(): void {
    if (!this.destroyed && this.lastState) this.render(this.lastState);
  }

  #scheduleRedraw(): void {
    if (this.destroyed || this.rafId !== null || !this.lastState) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      if (!this.destroyed && this.lastState) this.render(this.lastState);
    });
  }

  #getTile(z: number, x: number, y: number, isOnline: boolean): TileEntry | null {
    const maxTile = Math.pow(2, z);
    const wx = ((x % maxTile) + maxTile) % maxTile;
    if (y < 0 || y >= maxTile) return null;
    const key = `${z}/${wx}/${y}`;
    const cached = this.tiles.get(key);
    if (cached) return cached;
    if (!isOnline) return null;

    const entry: TileEntry = { status: 'loading', img: null };
    if (this.tiles.size >= 110) {
      const firstKey = this.tiles.keys().next().value;
      if (firstKey !== undefined) this.tiles.delete(firstKey);
    }
    this.tiles.set(key, entry);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      entry.status = 'loaded';
      entry.img = img;
      this.#scheduleRedraw();
    };
    img.onerror = () => {
      entry.status = 'error';
    };
    img.src = `https://tile.openstreetmap.org/${z}/${wx}/${y}.png`;
    return entry;
  }

  render(state: RouteBuilderRenderState): void {
    if (this.destroyed || !this.ctx) return;
    this.lastState = state;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const tw = Math.round(rect.width * dpr);
    const th = Math.round(rect.height * dpr);
    if (this.canvas.width !== tw || this.canvas.height !== th) {
      this.canvas.width = tw;
      this.canvas.height = th;
    }

    const ctx = this.ctx;
    const w = rect.width;
    const h = rect.height;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Base canvas
    ctx.fillStyle = state.isDaylight ? '#e8edf3' : '#0f131a';
    ctx.fillRect(0, 0, w, h);

    const cw = projectToWorldPx(this.center.lat, this.center.lng, this.zoom);
    const offsetX = w / 2 - cw.x;
    const offsetY = h / 2 - cw.y;

    // Street map tiles
    if (state.isOnline) {
      const minTX = Math.floor((cw.x - w / 2) / TILE_SIZE);
      const maxTX = Math.floor((cw.x + w / 2) / TILE_SIZE);
      const minTY = Math.floor((cw.y - h / 2) / TILE_SIZE);
      const maxTY = Math.floor((cw.y + h / 2) / TILE_SIZE);
      ctx.save();
      const supportsFilter = typeof ctx.filter === 'string';
      if (!state.isDaylight && supportsFilter) {
        ctx.filter = 'invert(92%) hue-rotate(180deg) brightness(88%) contrast(92%) saturate(70%)';
      }
      let drewTile = false;
      for (let tx = minTX; tx <= maxTX; tx += 1) {
        for (let ty = minTY; ty <= maxTY; ty += 1) {
          const tile = this.#getTile(this.zoom, tx, ty, true);
          if (tile?.status === 'loaded' && tile.img) {
            ctx.drawImage(tile.img, tx * TILE_SIZE + offsetX, ty * TILE_SIZE + offsetY, TILE_SIZE, TILE_SIZE);
            drewTile = true;
          }
        }
      }
      ctx.restore();
      if (drewTile && !state.isDaylight && !supportsFilter) {
        ctx.fillStyle = 'rgba(11, 13, 16, 0.45)';
        ctx.fillRect(0, 0, w, h);
      }
    }

    const toScreen = (p: GuideRoutePoint) => {
      const wp = projectToWorldPx(p.lat, p.lng, this.zoom);
      return { x: wp.x + offsetX, y: wp.y + offsetY };
    };

    const pts = state.points;
    if (pts.length > 0) {
      const screenPts = pts.map(toScreen);

      // Strava-style Precision Road Polyline (2-layer casing + crisp core + directional chevrons)
      if (screenPts.length >= 2) {
        const precisePts = simplifyScreenPointsRDP(screenPts, 0.85);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        tracePolylinePath(ctx, precisePts);
        ctx.strokeStyle = state.isDaylight ? 'rgba(15, 23, 42, 0.82)' : 'rgba(5, 10, 14, 0.88)';
        ctx.lineWidth = 9.5;
        ctx.stroke();

        ctx.strokeStyle = state.isDaylight ? '#059669' : '#00dc82';
        ctx.lineWidth = 5.5;
        ctx.stroke();

        drawRouteDirectionChevrons(ctx, precisePts, {
          spacingPx: 74,
          sizePx: 3.8,
          strokeStyle: '#ffffff',
          lineWidth: 1.8,
        });
      }

      // Strava-style user control waypoints (visible in both Road and Direct modes)
      if (state.showWaypoints) {
        const controlPts =
          state.waypoints && state.waypoints.length > 0
            ? state.waypoints.slice(1, -1).map(toScreen)
            : screenPts.slice(1, -1);
        for (const wp of controlPts) {
          ctx.beginPath();
          ctx.arc(wp.x, wp.y, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#0b0d10';
          ctx.stroke();
        }
      }

      // Clear KM Pins (1K, 2K, 3K...)
      const withCum = buildPointsWithCumulative(pts);
      const kmPins = extractKmMarkers([{ points: withCum }]);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 10px -apple-system, BlinkMacSystemFont, sans-serif';
      for (const pin of kmPins) {
        const s = toScreen(pin);
        ctx.beginPath();
        ctx.arc(s.x, s.y, 12, 0, Math.PI * 2);
        ctx.fillStyle = '#0b0d10';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#00dc82';
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(`${pin.km}K`, s.x, s.y + 0.5);
      }

      // Unmistakable START (S) & FINISH (F) badges
      const drawBadge = (x: number, y: number, label: string, bg: string, fg: string) => {
        ctx.beginPath();
        ctx.arc(x, y, 13, 0, Math.PI * 2);
        ctx.fillStyle = bg;
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#0b0d10';
        ctx.stroke();
        ctx.fillStyle = fg;
        ctx.font = '900 12px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(label, x, y + 0.5);
      };

      const startPt = screenPts[0];
      drawBadge(startPt.x, startPt.y, 'S', '#00dc82', '#05120c');
      if (screenPts.length >= 2) {
        const endPt = screenPts[screenPts.length - 1];
        const distPx = Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y);
        if (distPx > 14) {
          drawBadge(endPt.x, endPt.y, 'F', '#ef4444', '#ffffff');
        } else {
          drawBadge(endPt.x, endPt.y, 'S/F', '#00dc82', '#05120c');
        }
      }
    }

    // Pending snap indicator (dashed guide + target ring while OSRM snaps)
    if (state.pendingPoint) {
      const pendScr = toScreen(state.pendingPoint);
      if (pts.length > 0) {
        const lastScr = toScreen(pts[pts.length - 1]);
        ctx.save();
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = state.isDaylight ? 'rgba(5, 150, 105, 0.75)' : 'rgba(0, 220, 130, 0.85)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(lastScr.x, lastScr.y);
        ctx.lineTo(pendScr.x, pendScr.y);
        ctx.stroke();
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(pendScr.x, pendScr.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 220, 130, 0.25)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#00dc82';
      ctx.stroke();
    }

    ctx.restore();
  }
}
