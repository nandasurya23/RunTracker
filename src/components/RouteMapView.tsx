'use client';

import { memo, useEffect, useRef, useState } from 'react';
import { GPS_ERROR_CODES } from '@/engines/gps-engine';
import type { ImportedGpxRoute } from '@/engines/gpx-importer';
import {
  WORKOUT_STATES,
  type RouteSegment,
  type WorkoutManager,
  type WorkoutSnapshot,
} from '@/engines/workout-manager';
import { formatDistanceKm } from '@/lib/formatters';
import { useI18n } from '@/lib/i18n';
import { RouteCanvasRenderer } from '@/lib/route-canvas';

interface RouteMapViewProps {
  snap: WorkoutSnapshot;
  manager: WorkoutManager;
  guideRoute: ImportedGpxRoute | null;
  isScreenLocked?: boolean;
  onImportGpxFile: (file: File) => void;
  onClearGuideRoute: () => void;
}

function RouteMapViewBase({
  snap,
  manager,
  guideRoute,
  isScreenLocked = false,
  onImportGpxFile,
  onClearGuideRoute,
}: RouteMapViewProps) {
  const { tr } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const attrRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rendererRef = useRef<RouteCanvasRenderer | null>(null);
  const dragRef = useRef<{ active: boolean; pointerId: number | null; lastX: number; lastY: number }>({
    active: false,
    pointerId: null,
    lastX: 0,
    lastY: 0,
  });
  const [expanded, setExpanded] = useState(false);

  const isDaylight = Boolean(snap.uiPreferences?.daylightMode);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new RouteCanvasRenderer(canvas, attrRef.current);
    rendererRef.current = renderer;

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            rendererRef.current?.redraw();
          })
        : null;
    ro?.observe(canvas);

    return () => {
      ro?.disconnect();
      renderer.destroy();
      rendererRef.current = null;
    };
  }, []);

  const isMapHidden =
    isScreenLocked ||
    Boolean(snap.uiPreferences?.focusMetricsMode) ||
    (Boolean(snap.isTimerOnly) &&
      (snap.state === WORKOUT_STATES.RECORDING || snap.state === WORKOUT_STATES.PAUSED));

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || isMapHidden) return;
    const isPreRun = snap.state === WORKOUT_STATES.IDLE || snap.state === WORKOUT_STATES.READY;
    const rafId = requestAnimationFrame(() => {
      renderer.render({
        segments: snap.segments,
        guideRoute: guideRoute?.points ?? null,
        guideSegments: guideRoute?.segments ?? null,
        userPosition: snap.userPosition,
        isOnline: snap.isOnline,
        fitBounds: isPreRun && Boolean(guideRoute && guideRoute.points.length > 1),
        isDaylight,
      });
    });
    return () => cancelAnimationFrame(rafId);
  }, [
    snap.routeVersion,
    snap.positionVersion,
    snap.isOnline,
    snap.state,
    isDaylight,
    isMapHidden,
    expanded,
    snap.segments,
    snap.userPosition,
    guideRoute,
  ]);

  // Auto-fit map onto newly imported GPX guide route when idle/ready so it is immediately visible
  useEffect(() => {
    if (
      guideRoute &&
      guideRoute.points.length >= 2 &&
      (snap.state === WORKOUT_STATES.IDLE || snap.state === WORKOUT_STATES.READY)
    ) {
      const rafId = requestAnimationFrame(() => {
        rendererRef.current?.fitRoute();
      });
      return () => cancelAnimationFrame(rafId);
    }
    return undefined;
  }, [guideRoute, snap.state]);

  const showGpsOverlay =
    snap.state === WORKOUT_STATES.IDLE &&
    snap.gpsPermissionStatus !== 'acquiring' &&
    (!snap.gpsSupported ||
      snap.gpsPermissionStatus === 'denied' ||
      snap.gpsPermissionStatus === 'prompt' ||
      Boolean(snap.gpsError));

  let overlayTitle = tr('Location Permission Required', 'Izin Lokasi Diperlukan');
  let overlayDesc = tr(
    'Enable phone GPS so the app can record your route, distance, and pace.',
    'Aktifkan GPS HP agar aplikasi dapat merekam rute, jarak, dan pace.'
  );
  let showReqBtn = true;
  let reqBtnLabel = tr('Enable GPS', 'Aktifkan GPS');

  if (!snap.gpsSupported) {
    overlayTitle = tr('GPS Unsupported', 'GPS Tidak Didukung');
    overlayDesc =
      snap.gpsError?.message ||
      tr('This browser does not support location tracking.', 'Browser ini tidak mendukung pelacakan lokasi.');
    showReqBtn = false;
  } else if (snap.gpsPermissionStatus === 'denied') {
    overlayTitle = tr('Location Permission Denied', 'Izin Lokasi Ditolak');
    overlayDesc =
      snap.gpsError?.message ||
      tr(
        'Open your browser site settings to allow location access, then tap below.',
        'Buka pengaturan situs browser untuk mengizinkan lokasi, lalu ketuk tombol di bawah.'
      );
    reqBtnLabel = tr('Check Permission Again', 'Cek Izin Lagi');
  } else if (
    snap.gpsError &&
    (snap.gpsError.code === GPS_ERROR_CODES.POSITION_UNAVAILABLE ||
      snap.gpsError.code === GPS_ERROR_CODES.TIMEOUT ||
      Boolean(snap.gpsError.message))
  ) {
    overlayTitle = tr('Waiting for GPS Signal', 'Menunggu Sinyal GPS');
    overlayDesc = snap.gpsError.message;
    reqBtnLabel = tr('Try Again', 'Coba Lagi');
  } else if (snap.gpsPermissionStatus === 'checking') {
    overlayTitle = tr('Checking GPS Signal...', 'Mencari Sinyal GPS...');
    overlayDesc = tr(
      'Allow location access in the browser prompt if requested.',
      'Izinkan akses lokasi pada popup browser jika diminta.'
    );
    showReqBtn = false;
  }

  return (
    <section
      className={`map-section${expanded ? ' expanded' : ''}`}
      aria-label="GPS Route Map"
    >
      <canvas
        ref={canvasRef}
        className="route-canvas"
        style={{ touchAction: 'none' }}
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          dragRef.current = { active: true, pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY };
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore capture failures on synthetic events
          }
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
          const dx = e.clientX - dragRef.current.lastX;
          const dy = e.clientY - dragRef.current.lastY;
          dragRef.current.lastX = e.clientX;
          dragRef.current.lastY = e.clientY;
          if (Math.abs(dx) > 0 || Math.abs(dy) > 0) {
            rendererRef.current?.panByPixels(dx, dy);
          }
        }}
        onPointerUp={(e) => {
          if (dragRef.current.pointerId === e.pointerId) {
            dragRef.current.active = false;
            dragRef.current.pointerId = null;
          }
        }}
        onPointerCancel={() => {
          dragRef.current.active = false;
          dragRef.current.pointerId = null;
        }}
      />

      <div className="map-hud-pills">
        <span className="pill pill-warning pill-compact" hidden={snap.isOnline}>
          <i className="ri-wifi-off-line" aria-hidden="true" />
          <span>Offline</span>
        </span>
        <span
          className="pill pill-wakelock pill-compact"
          hidden={!(snap.state === WORKOUT_STATES.RECORDING && snap.wakeLockActive)}
        >
          <i className="ri-sun-line" aria-hidden="true" />
          <span>{tr('Screen Awake', 'Layar Aktif')}</span>
        </span>
        {guideRoute ? (
          <button
            type="button"
            className="pill pill-compact gpx-guide-pill"
            title={tr('Tap to clear GPX route guide', 'Ketuk untuk hapus panduan rute GPX')}
            onClick={onClearGuideRoute}
          >
            <i className="ri-route-line" aria-hidden="true" />
            <span>
              {guideRoute.name} ({formatDistanceKm(guideRoute.distanceMeters)} km)
            </span>
            <i className="ri-close-line" aria-hidden="true" />
          </button>
        ) : (
          (snap.state === WORKOUT_STATES.IDLE || snap.state === WORKOUT_STATES.READY) && (
            <button
              type="button"
              className="pill pill-compact gpx-guide-pill"
              title={tr('Import a GPX file as route guide on map', 'Impor file GPX sebagai panduan rute di peta')}
              onClick={() => fileInputRef.current?.click()}
            >
              <i className="ri-upload-2-line" aria-hidden="true" />
              <span>{tr('GPX Guide', 'Panduan GPX')}</span>
            </button>
          )
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept=".gpx,.xml,application/gpx+xml,application/xml,text/xml,application/octet-stream"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImportGpxFile(file);
            e.target.value = '';
          }}
        />
      </div>

      <div className="map-zoom-controls">
        <button
          type="button"
          className="map-ctrl-btn map-ctrl-sm"
          aria-label="Zoom in map"
          title="Zoom In"
          onClick={() => rendererRef.current?.zoomIn()}
        >
          <i className="ri-add-line" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="map-ctrl-btn map-ctrl-sm"
          aria-label="Zoom out map"
          title="Zoom Out"
          onClick={() => rendererRef.current?.zoomOut()}
        >
          <i className="ri-subtract-line" aria-hidden="true" />
        </button>
      </div>

      <div className="gps-overlay" hidden={!showGpsOverlay}>
        <div className="gps-overlay-content">
          <div className="gps-overlay-icon" aria-hidden="true">
            {snap.gpsPermissionStatus === 'checking' ? (
              <span className="ui-spinner ui-spinner-lg" />
            ) : (
              <i className="ri-map-pin-line" />
            )}
          </div>
          <h2 className="gps-overlay-title">{overlayTitle}</h2>
          <p className="gps-overlay-desc">{overlayDesc}</p>
          <button
            type="button"
            className="btn btn-primary btn-compact"
            hidden={!showReqBtn}
            onClick={() => manager.requestGpsAccess()}
          >
            <i className="ri-crosshair-2-line" aria-hidden="true" />
            <span>{reqBtnLabel}</span>
          </button>
        </div>
      </div>

      <div ref={attrRef} className="map-attribution">
        © OSM
      </div>

      <div className="map-controls">
        <button
          type="button"
          className="map-ctrl-btn"
          aria-label="Toggle map size"
          title="Expand / Collapse Map"
          onClick={() => setExpanded((prev) => !prev)}
        >
          <i
            className={expanded ? 'ri-fullscreen-exit-line' : 'ri-fullscreen-line'}
            aria-hidden="true"
          />
        </button>
        <button
          type="button"
          className="map-ctrl-btn"
          aria-label="Recenter map to current position"
          title="Recenter Map"
          onClick={() => rendererRef.current?.recenter(snap.userPosition)}
        >
          <i className="ri-focus-3-line" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}

export const RouteMapView = memo(RouteMapViewBase, (prev, next) => {
  const a = prev.snap;
  const b = next.snap;
  return (
    prev.manager === next.manager &&
    prev.guideRoute === next.guideRoute &&
    Boolean(prev.isScreenLocked) === Boolean(next.isScreenLocked) &&
    a.routeVersion === b.routeVersion &&
    a.positionVersion === b.positionVersion &&
    a.isOnline === b.isOnline &&
    a.state === b.state &&
    a.wakeLockActive === b.wakeLockActive &&
    a.gpsSupported === b.gpsSupported &&
    a.gpsPermissionStatus === b.gpsPermissionStatus &&
    a.gpsError === b.gpsError &&
    Boolean(a.uiPreferences?.daylightMode) === Boolean(b.uiPreferences?.daylightMode) &&
    Boolean(a.uiPreferences?.focusMetricsMode) === Boolean(b.uiPreferences?.focusMetricsMode) &&
    Boolean(a.isTimerOnly) === Boolean(b.isTimerOnly)
  );
});

interface StaticRouteCanvasProps {
  segments: ReadonlyArray<RouteSegment>;
  isOnline: boolean;
  isDaylight: boolean;
  renderKey: string;
}

export function StaticRouteCanvas({
  segments,
  isOnline,
  isDaylight,
  renderKey,
}: StaticRouteCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const attrRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<RouteCanvasRenderer | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new RouteCanvasRenderer(canvas, attrRef.current);
    rendererRef.current = renderer;

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            rendererRef.current?.redraw();
          })
        : null;
    ro?.observe(canvas);

    return () => {
      ro?.disconnect();
      renderer.destroy();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const rafId = requestAnimationFrame(() => {
      renderer.render({
        segments,
        userPosition: null,
        isOnline,
        fitBounds: true,
        isDaylight,
      });
    });
    return () => cancelAnimationFrame(rafId);
  }, [renderKey, segments, isOnline, isDaylight]);

  return (
    <>
      <canvas ref={canvasRef} className="route-canvas" />
      <div ref={attrRef} className="map-attribution">
        © OSM
      </div>
    </>
  );
}
