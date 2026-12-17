'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { calculateHaversineMeters } from '@/engines/gps-math';
import { parseGpxRouteXml, type GuideRoutePoint, type ImportedGpxRoute } from '@/engines/gpx-importer';
import type { UserPosition } from '@/engines/workout-manager';
import { RouteBuilderCanvas } from '@/lib/route-builder-canvas';
import {
  buildOutAndBackPoints,
  computeRouteDistanceMeters,
  deleteCustomRoute,
  downloadRouteGpxFile,
  encodeSharedRouteUrl,
  loadSavedCustomRoutes,
  renderRouteSharePngCanvas,
  saveCustomRoute,
  toGuideRoute,
  type SavedCustomRoute,
} from '@/lib/route-builder-codec';
import {
  fetchSnappedRoadLeg,
  flattenRouteLegs,
  snapPointToNearestRoad,
  type SnapFailureReason,
} from '@/lib/route-snap';
import { exportStoryCanvasBlob, shareOrDownloadStoryBlob } from '@/lib/story-card';
import {
  createShortRouteLink,
  fetchNearbyPublicRoutes,
  fetchShortRoute,
  type NearbyRouteSummary,
} from '@/lib/route-shortlink-client';
import { formatDistanceKm } from '@/lib/formatters';
import { useI18n } from '@/lib/i18n';

interface RouteBuilderModalProps {
  open: boolean;
  isOnline: boolean;
  isDaylight: boolean;
  userPosition: UserPosition | null;
  initialRoute?: ImportedGpxRoute | null;
  isSharedPreview?: boolean;
  onClose: () => void;
  onUseRouteForWorkout: (route: ImportedGpxRoute) => void;
}

export function RouteBuilderModal({
  open,
  isOnline,
  isDaylight,
  userPosition,
  initialRoute,
  isSharedPreview = false,
  onClose,
  onUseRouteForWorkout,
}: RouteBuilderModalProps) {
  const { tr } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gpxInputRef = useRef<HTMLInputElement | null>(null);
  const rendererRef = useRef<RouteBuilderCanvas | null>(null);

  // Multi-touch & single-pointer gesture tracking (prevents pinch-zoom from placing stray points)
  const gestureRef = useRef({
    pointers: new Map<number, { x: number; y: number }>(),
    primaryId: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    moved: false,
    wasPinch: false,
    pinchBaseDist: 0,
  });
  const lastWheelZoomMsRef = useRef(0);
  const userInteractedMapRef = useRef(false);
  const centeredOnGpsRef = useRef(false);

  // Strava-style separated waypoints[] + routed legs[]
  const [waypoints, setWaypoints] = useState<GuideRoutePoint[]>([]);
  const [legs, setLegs] = useState<GuideRoutePoint[][]>([]);
  const [pendingPoint, setPendingPoint] = useState<GuideRoutePoint | null>(null);
  const waypointsRef = useRef<GuideRoutePoint[]>([]);
  const legsRef = useRef<GuideRoutePoint[][]>([]);

  const [viewingNearbyCode, setViewingNearbyCode] = useState<string | null>(null);
  const isReadOnly = Boolean(isSharedPreview || viewingNearbyCode);
  const [routeName, setRouteName] = useState('');
  const [toolMode, setToolMode] = useState<'draw' | 'pan'>(isReadOnly ? 'pan' : 'draw');
  const [sharingLink, setSharingLink] = useState(false);
  const [shareAsPublic, setShareAsPublic] = useState(false);
  const [snapToRoad, setSnapToRoad] = useState(true);
  const [snappingCount, setSnappingCount] = useState(0);
  const snapping = snappingCount > 0;
  const [savedListOpen, setSavedListOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'saved' | 'nearby'>('saved');
  const [savedRoutes, setSavedRoutes] = useState<SavedCustomRoute[]>([]);
  const [nearbyRoutes, setNearbyRoutes] = useState<NearbyRouteSummary[]>([]);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyLoadedOnce, setNearbyLoadedOnce] = useState(false);
  const [loadingNearbyCode, setLoadingNearbyCode] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Sequential snap queue & cancellation refs
  const routeGenRef = useRef(0);
  const snapQueueRef = useRef<Promise<void>>(Promise.resolve());
  const activeSnapCtrlRef = useRef<AbortController | null>(null);

  const commitRouteState = (nextWaypoints: GuideRoutePoint[], nextLegs: GuideRoutePoint[][]) => {
    waypointsRef.current = nextWaypoints;
    legsRef.current = nextLegs;
    setWaypoints(nextWaypoints);
    setLegs(nextLegs);
  };

  const abortInFlightSnap = () => {
    routeGenRef.current += 1;
    if (activeSnapCtrlRef.current) {
      activeSnapCtrlRef.current.abort();
      activeSnapCtrlRef.current = null;
    }
    setPendingPoint(null);
    setSnappingCount(0);
  };

  const anchor = waypoints.length > 0 ? waypoints[0] : null;
  const points = useMemo(() => flattenRouteLegs(anchor, legs), [anchor, legs]);
  const distanceMeters = useMemo(() => computeRouteDistanceMeters(points), [points]);
  const latestRenderStateRef = useRef({
    points,
    waypoints,
    pendingPoint,
    isOnline,
    isDaylight,
    showWaypoints: !isReadOnly && toolMode === 'draw',
  });
  latestRenderStateRef.current = {
    points,
    waypoints,
    pendingPoint,
    isOnline,
    isDaylight,
    showWaypoints: !isReadOnly && toolMode === 'draw',
  };

  const flashMsg = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg((prev) => (prev === msg ? null : prev)), 3000);
  };

  const explainSnapFailure = (reason?: SnapFailureReason) => {
    switch (reason) {
      case 'too_close':
        flashMsg(tr('Tap further along the road to add a point.', 'Ketuk lebih jauh di sepanjang jalan untuk menambah titik.'));
        break;
      case 'detour_too_long':
        flashMsg(tr('Road detour too long — tap an intermediate turn first.', 'Jalur jalan terlalu jauh memutar — ketuk titik di tikungan dulu.'));
        break;
      case 'network':
        flashMsg(tr('Road server busy — tap again or switch to Direct mode.', 'Server peta sibuk — ketuk lagi atau ganti ke mode Lurus.'));
        break;
      case 'no_route':
        flashMsg(tr('No connected road path to this point.', 'Tidak ada jalan terhubung ke titik ini.'));
        break;
      case 'off_road':
      default:
        flashMsg(tr('No road here — tap on a road or switch to Direct mode.', 'Tidak ada jalan di sini — ketuk di atas jalan atau ganti ke mode Lurus.'));
        break;
    }
  };

  const loadPointsIntoState = (pts: ReadonlyArray<GuideRoutePoint>) => {
    abortInFlightSnap();
    if (pts.length === 0) {
      commitRouteState([], []);
    } else if (pts.length === 1) {
      commitRouteState([{ lat: pts[0].lat, lng: pts[0].lng }], []);
    } else {
      const clean = pts.map((p) => ({ lat: p.lat, lng: p.lng }));
      commitRouteState([clean[0], clean[clean.length - 1]], [clean]);
    }
  };

  const appendPoint = (rawPt: GuideRoutePoint) => {
    if (isReadOnly) return;
    setConfirmClear(false);

    // Manual / Direct mode or offline: commit straight segment immediately
    if (!snapToRoad || !isOnline) {
      const curWps = waypointsRef.current;
      const curLegs = legsRef.current;
      if (curWps.length === 0) {
        commitRouteState([rawPt], []);
        return;
      }
      const lastLeg = curLegs[curLegs.length - 1];
      const from = lastLeg ? lastLeg[lastLeg.length - 1] : curWps[curWps.length - 1];
      commitRouteState([...curWps, rawPt], [...curLegs, [from, rawPt]]);
      return;
    }

    // Strict Strava-style Road mode: enqueue sequential snap so rapid taps never race
    const gen = routeGenRef.current;
    setSnappingCount((c) => c + 1);
    setPendingPoint(rawPt);

    snapQueueRef.current = snapQueueRef.current.then(async () => {
      if (routeGenRef.current !== gen) {
        setSnappingCount((c) => Math.max(0, c - 1));
        return;
      }

      const ctrl = new AbortController();
      activeSnapCtrlRef.current = ctrl;
      setPendingPoint(rawPt);

      try {
        const curWps = waypointsRef.current;
        const curLegs = legsRef.current;

        if (curWps.length === 0) {
          // Snap Start (S) point onto the nearest road
          const snappedStart = await snapPointToNearestRoad(rawPt, ctrl.signal);
          if (ctrl.signal.aborted || routeGenRef.current !== gen) return;
          if (!snappedStart.snapped) {
            explainSnapFailure(snappedStart.reason);
            return;
          }
          commitRouteState([snappedStart.point], []);
          return;
        }

        // Always route from the exact snapped endpoint of the previous leg
        const lastLeg = curLegs[curLegs.length - 1];
        const from = lastLeg ? lastLeg[lastLeg.length - 1] : curWps[curWps.length - 1];
        const res = await fetchSnappedRoadLeg(from, rawPt, ctrl.signal);
        if (ctrl.signal.aborted || routeGenRef.current !== gen) return;

        if (!res.snapped) {
          // Reject off-road / failed snap instead of silently drawing a straight line
          explainSnapFailure(res.reason);
          return;
        }

        const snappedEnd = res.points[res.points.length - 1];
        commitRouteState([...waypointsRef.current, snappedEnd], [...legsRef.current, res.points]);
      } finally {
        if (activeSnapCtrlRef.current === ctrl) {
          activeSnapCtrlRef.current = null;
        }
        setPendingPoint((cur) => (cur === rawPt ? null : cur));
        setSnappingCount((c) => Math.max(0, c - 1));
      }
    });
  };

  useEffect(() => {
    if (!open) return;
    setSavedRoutes(loadSavedCustomRoutes());
    setStatusMsg(null);
    setSavedListOpen(false);
    setDrawerTab('saved');
    setViewingNearbyCode(null);
    setNearbyLoadedOnce(false);
    setConfirmClear(false);
    userInteractedMapRef.current = false;
    centeredOnGpsRef.current = Boolean(userPosition);
    if (initialRoute && initialRoute.points.length >= 2) {
      loadPointsIntoState(initialRoute.points);
      setRouteName(initialRoute.name || '');
      setToolMode(isReadOnly ? 'pan' : 'draw');
    } else {
      setToolMode(isReadOnly ? 'pan' : 'draw');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialRoute, isReadOnly]);

  // If GPS locks shortly after opening the modal (before user pans/draws), center onto user
  useEffect(() => {
    if (
      !open ||
      !userPosition ||
      centeredOnGpsRef.current ||
      userInteractedMapRef.current ||
      waypointsRef.current.length > 0 ||
      initialRoute
    ) {
      return;
    }
    centeredOnGpsRef.current = true;
    rendererRef.current?.setCenter(userPosition.lat, userPosition.lng, 16);
  }, [open, userPosition, initialRoute]);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    const initCenter = userPosition ? { lat: userPosition.lat, lng: userPosition.lng } : null;
    const renderer = new RouteBuilderCanvas(canvasRef.current, initCenter);
    rendererRef.current = renderer;

    const raf = requestAnimationFrame(() => {
      const current = latestRenderStateRef.current;
      renderer.render(current);
      if (current.points.length >= 2) {
        renderer.fitPoints(current.points);
      } else if (initialRoute && initialRoute.points.length >= 2) {
        renderer.fitPoints(initialRoute.points);
      }
    });

    const onResize = () => renderer.redraw();
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      abortInFlightSnap();
      renderer.destroy();
      rendererRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || !initialRoute || initialRoute.points.length < 2) return;
    const raf = requestAnimationFrame(() => {
      const r = rendererRef.current;
      if (!r) return;
      r.render(latestRenderStateRef.current);
      r.fitPoints(initialRoute.points);
    });
    return () => cancelAnimationFrame(raf);
  }, [open, initialRoute]);

  useEffect(() => {
    if (!open || !rendererRef.current) return;
    rendererRef.current.render({
      points,
      waypoints,
      pendingPoint,
      isOnline,
      isDaylight,
      showWaypoints: !isReadOnly && toolMode === 'draw',
    });
  }, [open, points, waypoints, pendingPoint, isOnline, isDaylight, toolMode, isReadOnly]);

  // Lazy-load nearby public routes ONLY when user opens the Nearby tab AND has active GPS
  useEffect(() => {
    if (!open || !savedListOpen || drawerTab !== 'nearby' || !userPosition || !isOnline || nearbyLoadedOnce) {
      return;
    }
    let cancelled = false;
    setNearbyLoading(true);
    void fetchNearbyPublicRoutes(userPosition.lat, userPosition.lng, 10).then((list) => {
      if (cancelled) return;
      setNearbyLoading(false);
      setNearbyLoadedOnce(true);
      if (list) setNearbyRoutes(list);
    });
    return () => {
      cancelled = true;
    };
  }, [open, savedListOpen, drawerTab, userPosition, isOnline, nearbyLoadedOnce]);

  if (!open) return null;

  const handleOpenNearbyRoute = async (item: NearbyRouteSummary) => {
    if (loadingNearbyCode) return;
    setLoadingNearbyCode(item.code);
    try {
      const route = await fetchShortRoute(item.code);
      if (!route) {
        flashMsg(tr('Could not load this nearby route.', 'Gagal memuat rute sekitar ini.'));
        return;
      }
      loadPointsIntoState(route.points);
      setRouteName(route.name);
      setViewingNearbyCode(item.code);
      setToolMode('pan');
      setSavedListOpen(false);
      requestAnimationFrame(() => {
        rendererRef.current?.render(latestRenderStateRef.current);
        rendererRef.current?.fitPoints(route.points);
      });
    } finally {
      setLoadingNearbyCode(null);
    }
  };

  const handleShareLink = async () => {
    if (sharingLink || points.length < 2) return;
    setSharingLink(true);
    try {
      const origin = new URL(window.location.href).origin;
      const shortRes = viewingNearbyCode
        ? { code: viewingNearbyCode, shortUrl: `${origin}/r/${viewingNearbyCode}`, deduplicated: true }
        : await createShortRouteLink(routeName, points, window.location.href, {
            isPublic: shareAsPublic,
          });
      const url = shortRes?.shortUrl ?? encodeSharedRouteUrl(routeName, points, window.location.href);
      if (!url) return;
      const title = routeName.trim() || `${formatDistanceKm(distanceMeters)} KM PACELINE Route`;
      const text = tr(
        `Run this ${formatDistanceKm(distanceMeters)} km route on PACELINE:`,
        `Yuk coba rute lari ${formatDistanceKm(distanceMeters)} km ini di PACELINE:`
      );
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          await navigator.share({ title, text, url });
          flashMsg(
            shortRes
              ? tr('Short route link shared!', 'Shortlink rute berhasil dibagikan!')
              : tr('Route link shared!', 'Link rute berhasil dibagikan!')
          );
          return;
        } catch (err) {
          if ((err as { name?: string })?.name === 'AbortError') return;
        }
      }
      try {
        await navigator.clipboard.writeText(url);
        flashMsg(
          shortRes
            ? tr('Short route link copied! Paste to Threads / WA.', 'Shortlink rute disalin! Tempel ke Threads / WA.')
            : tr('Route link copied! Paste to Threads / WA.', 'Link rute disalin! Tempel ke Threads / WA.')
        );
      } catch {
        flashMsg(tr('Could not copy link on this browser.', 'Gagal menyalin link di browser ini.'));
      }
    } finally {
      setSharingLink(false);
    }
  };

  const handleSharePng = async () => {
    if (points.length < 2) return;
    const off = document.createElement('canvas');
    renderRouteSharePngCanvas(off, routeName || 'PACELINE Route', points, distanceMeters);
    const blob = await exportStoryCanvasBlob(off);
    if (!blob) return;
    const outcome = await shareOrDownloadStoryBlob(blob, `paceline-route-${Date.now()}.png`, true);
    if (outcome === 'shared') flashMsg(tr('Route image shared!', 'Gambar rute dibagikan!'));
    else if (outcome === 'downloaded') flashMsg(tr('Route image saved!', 'Gambar rute tersimpan!'));
  };

  const handleExportGpx = () => {
    if (points.length < 2) return;
    if (downloadRouteGpxFile(routeName, points)) {
      flashMsg(tr('GPX exported! Ready for Strava, Garmin, or COROS.', 'File GPX diunduh! Siap diimpor ke Strava, Garmin, atau COROS.'));
    }
  };

  const handleImportGpxFile = (file: File) => {
    if (file.size > 5 * 1024 * 1024) {
      flashMsg(tr('GPX file is too large (max 5 MB).', 'File GPX terlalu besar (maks 5 MB).'));
      return;
    }
    file
      .text()
      .then((xml) => {
        const res = parseGpxRouteXml(xml, file.name);
        if (res.ok && res.route && res.route.points.length >= 2) {
          loadPointsIntoState(res.route.points);
          setRouteName(res.route.name.slice(0, 40));
          setSavedListOpen(false);
          userInteractedMapRef.current = true;
          rendererRef.current?.fitPoints(res.route.points);
          flashMsg(
            tr(
              `Imported "${res.route.name}" (${formatDistanceKm(res.route.distanceMeters)} km)`,
              `Berhasil impor "${res.route.name}" (${formatDistanceKm(res.route.distanceMeters)} km)`
            )
          );
        } else {
          flashMsg(res.error || tr('Could not read GPX file.', 'File GPX tidak dapat dibaca.'));
        }
      })
      .catch(() => {
        flashMsg(tr('Failed to read selected GPX file.', 'Gagal membaca file GPX yang dipilih.'));
      });
  };

  const handleSaveLocal = () => {
    if (points.length < 2) return;
    const updated = saveCustomRoute(routeName, points);
    setSavedRoutes(updated);
    flashMsg(tr('Route saved to this phone.', 'Rute tersimpan di HP ini.'));
  };

  const handleUndo = () => {
    setConfirmClear(false);
    // If a snap is currently in flight, cancel just the pending tap first
    if (activeSnapCtrlRef.current || snappingCount > 0) {
      abortInFlightSnap();
      return;
    }
    const curWps = waypointsRef.current;
    const curLegs = legsRef.current;
    if (curLegs.length > 0) {
      commitRouteState(curWps.slice(0, -1), curLegs.slice(0, -1));
    } else if (curWps.length > 0) {
      commitRouteState([], []);
    }
  };

  const handleLoopAction = () => {
    if (points.length < 2) return;
    const startPt = points[0];
    const lastPt = points[points.length - 1];
    if (calculateHaversineMeters(startPt.lat, startPt.lng, lastPt.lat, lastPt.lng) >= 15) {
      appendPoint({ lat: startPt.lat, lng: startPt.lng });
      flashMsg(tr('Closing loop back to Start…', 'Menutup loop kembali ke titik Start…'));
    } else {
      abortInFlightSnap();
      const extraLap = points.map((p) => ({ lat: p.lat, lng: p.lng }));
      commitRouteState(
        [...waypointsRef.current, extraLap[extraLap.length - 1]],
        [...legsRef.current, extraLap]
      );
      flashMsg(tr('Added +1 extra loop lap!', 'Ditambah +1 putaran loop!'));
    }
  };

  const handleUseNow = () => {
    if (points.length >= 2) onUseRouteForWorkout(toGuideRoute(routeName, points));
  };

  const hasValidRoute = points.length >= 2;

  return (
    <div className="route-fullscreen-modal route-builder-modal" role="dialog" aria-modal="true" aria-label="Route Builder">
      <div className="route-fs-topbar">
        <button type="button" className="icon-btn icon-btn-sm" aria-label={tr('Close', 'Tutup')} onClick={onClose}>
          <i className="ri-arrow-left-line" aria-hidden="true" />
        </button>
        <input
          type="text"
          className="route-name-input"
          value={routeName}
          maxLength={40}
          readOnly={isReadOnly}
          aria-readonly={isReadOnly}
          placeholder={tr('Route name (optional)', 'Nama rute (opsional)')}
          onChange={(e) => {
            if (!isReadOnly) setRouteName(e.target.value);
          }}
        />
        {!isReadOnly && (
          <>
            <button
              type="button"
              className="chip-btn"
              aria-label={tr('Import GPX route', 'Impor rute GPX')}
              title={tr('Import GPX (Paceline, Strava, Garmin, COROS)', 'Impor GPX (Paceline, Strava, Garmin, COROS)')}
              onClick={() => gpxInputRef.current?.click()}
            >
              <i className="ri-upload-2-line" aria-hidden="true" />
              <span>GPX</span>
            </button>
            <input
              ref={gpxInputRef}
              type="file"
              accept=".gpx,.xml,application/gpx+xml,application/xml,text/xml,application/octet-stream"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleImportGpxFile(file);
                e.target.value = '';
              }}
            />
          </>
        )}
        <button
          type="button"
          className="icon-btn icon-btn-sm"
          disabled={!hasValidRoute}
          aria-label={tr('Save route', 'Simpan rute')}
          title={tr('Save route', 'Simpan rute')}
          onClick={handleSaveLocal}
        >
          <i className="ri-save-3-line" aria-hidden="true" />
        </button>
        {!isSharedPreview && (
          <button
            type="button"
            className="chip-btn"
            aria-pressed={savedListOpen}
            onClick={() => setSavedListOpen((v) => !v)}
          >
            <i className="ri-compass-3-line" aria-hidden="true" />
            <span>{tr('Routes', 'Rute')}</span>
          </button>
        )}
      </div>

      <div className="route-fs-canvas-wrap">
        <canvas
          ref={canvasRef}
          className={`route-canvas route-fs-canvas ${!isReadOnly && toolMode === 'draw' ? 'rb-canvas-draw' : 'rb-canvas-pan'}`}
          onPointerDown={(e) => {
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
            const g = gestureRef.current;
            g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

            if (g.pointers.size === 1) {
              g.primaryId = e.pointerId;
              g.startX = e.clientX;
              g.startY = e.clientY;
              g.lastX = e.clientX;
              g.lastY = e.clientY;
              g.moved = false;
              g.wasPinch = false;
              g.pinchBaseDist = 0;
            } else if (g.pointers.size >= 2) {
              // Entering multi-touch pinch-to-zoom: never treat release as a tap
              g.wasPinch = true;
              g.moved = true;
              const pts = Array.from(g.pointers.values());
              g.pinchBaseDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            }
          }}
          onPointerMove={(e) => {
            const g = gestureRef.current;
            if (!g.pointers.has(e.pointerId)) return;
            g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

            if (g.pointers.size >= 2) {
              g.wasPinch = true;
              g.moved = true;
              const pts = Array.from(g.pointers.values());
              const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
              if (g.pinchBaseDist > 12) {
                const ratio = dist / g.pinchBaseDist;
                const midX = (pts[0].x + pts[1].x) / 2;
                const midY = (pts[0].y + pts[1].y) / 2;
                if (ratio >= 1.32) {
                  userInteractedMapRef.current = true;
                  rendererRef.current?.zoomAtScreenPoint(1, midX, midY);
                  g.pinchBaseDist = dist;
                } else if (ratio <= 0.76) {
                  userInteractedMapRef.current = true;
                  rendererRef.current?.zoomAtScreenPoint(-1, midX, midY);
                  g.pinchBaseDist = dist;
                }
              } else {
                g.pinchBaseDist = dist;
              }
              return;
            }

            if (e.pointerId !== g.primaryId || g.wasPinch) return;
            const dx = e.clientX - g.lastX;
            const dy = e.clientY - g.lastY;
            const threshold = toolMode === 'draw' ? 10 : 4;
            if (!g.moved && Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > threshold) {
              g.moved = true;
              userInteractedMapRef.current = true;
            }
            g.lastX = e.clientX;
            g.lastY = e.clientY;
            if (g.moved) rendererRef.current?.panByPixels(dx, dy);
          }}
          onPointerUp={(e) => {
            const g = gestureRef.current;
            if (!g.pointers.has(e.pointerId)) return;
            g.pointers.delete(e.pointerId);
            try {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            } catch {
              // ignore
            }

            const wasPrimaryTap =
              e.pointerId === g.primaryId &&
              !g.moved &&
              !g.wasPinch &&
              g.pointers.size === 0;

            if (g.pointers.size === 0) {
              g.primaryId = -1;
              g.pinchBaseDist = 0;
            }

            if (wasPrimaryTap && !isReadOnly && toolMode === 'draw' && rendererRef.current) {
              userInteractedMapRef.current = true;
              const pt = rendererRef.current.screenToLatLng(e.clientX, e.clientY);
              appendPoint(pt);
            }
          }}
          onPointerCancel={(e) => {
            const g = gestureRef.current;
            g.pointers.delete(e.pointerId);
            if (g.pointers.size === 0) {
              g.primaryId = -1;
              g.wasPinch = false;
              g.pinchBaseDist = 0;
            }
          }}
          onWheel={(e) => {
            if (!rendererRef.current) return;
            const now = Date.now();
            if (now - lastWheelZoomMsRef.current < 110) return;
            lastWheelZoomMsRef.current = now;
            userInteractedMapRef.current = true;
            rendererRef.current.zoomAtScreenPoint(e.deltaY < 0 ? 1 : -1, e.clientX, e.clientY);
          }}
          onContextMenu={(e) => e.preventDefault()}
        />

        {/* Floating Distance + Mode Toggle + S/F/KM Legend */}
        <div className="rb-floating-hud">
          <div className="rb-distance-pill tabular-nums">
            <strong>{formatDistanceKm(distanceMeters)}</strong>
            <span>KM{snapping ? ' · …' : ''}</span>
          </div>
          {isReadOnly ? (
            <div className="rb-mode-toggle" role="status" aria-label={tr('Shared route locked', 'Rute dibagikan terkunci')}>
              <span className="rb-mode-btn" aria-pressed="true">
                <i className="ri-lock-line" aria-hidden="true" />
                <span>{tr('Locked', 'Terkunci')}</span>
              </span>
              {viewingNearbyCode && (
                <button
                  type="button"
                  className="rb-mode-btn"
                  onClick={() => {
                    setViewingNearbyCode(null);
                    loadPointsIntoState([]);
                    setRouteName('');
                    setToolMode('draw');
                  }}
                >
                  <i className="ri-pencil-line" aria-hidden="true" />
                  <span>{tr('New', 'Buat')}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="rb-mode-toggle" role="group" aria-label={tr('Map tool', 'Alat peta')}>
              <button
                type="button"
                className="rb-mode-btn"
                aria-pressed={toolMode === 'draw'}
                onClick={() => setToolMode('draw')}
              >
                <i className="ri-pencil-line" aria-hidden="true" />
                <span>{tr('Draw', 'Gambar')}</span>
              </button>
              <button
                type="button"
                className="rb-mode-btn"
                aria-pressed={toolMode === 'pan'}
                onClick={() => setToolMode('pan')}
              >
                <i className="ri-drag-move-2-line" aria-hidden="true" />
                <span>{tr('Pan', 'Geser')}</span>
              </button>
            </div>
          )}
          <div className="rb-legend-pill">
            <span><b className="rb-dot-start">S</b> {tr('Start', 'Mulai')}</span>
            <span><b className="rb-dot-finish">F</b> {tr('Finish', 'Akhir')}</span>
            <span><b className="rb-dot-km">1K</b> {tr('Split', 'KM')}</span>
          </div>
        </div>

        {/* Floating Hint when empty */}
        {points.length === 0 && !pendingPoint && (
          <div className="rb-empty-hint">
            <i className="ri-hand-coin-line" aria-hidden="true" />
            <span>
              {snapToRoad && isOnline
                ? tr(
                    'Tap along roads to build a route · Pinch or drag to navigate',
                    'Ketuk di atas jalan untuk buat rute · Cubit atau geser untuk navigasi'
                  )
                : tr(
                    'Manual mode: tap anywhere to draw direct lines · Drag to move map',
                    'Mode manual: ketuk di mana saja untuk garis lurus · Geser untuk pindah area'
                  )}
            </span>
          </div>
        )}

        {/* Right Floating Map Controls */}
        <div className="route-fs-controls">
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label={tr('Zoom in', 'Perbesar peta')}
            onClick={() => {
              userInteractedMapRef.current = true;
              rendererRef.current?.zoomIn();
            }}
          >
            <i className="ri-add-line" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label={tr('Zoom out', 'Perkecil peta')}
            onClick={() => {
              userInteractedMapRef.current = true;
              rendererRef.current?.zoomOut();
            }}
          >
            <i className="ri-subtract-line" aria-hidden="true" />
          </button>
          {hasValidRoute && (
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              aria-label={tr('Fit route', 'Sesuaikan tampilan rute')}
              onClick={() => rendererRef.current?.fitPoints(points)}
            >
              <i className="ri-focus-3-line" aria-hidden="true" />
            </button>
          )}
          {userPosition && (
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              aria-label={tr('My location', 'Lokasiku')}
              onClick={() => rendererRef.current?.setCenter(userPosition.lat, userPosition.lng, 16)}
            >
              <i className="ri-crosshair-2-line" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Saved & Nearby Routes Drawer Overlay */}
        {savedListOpen && (
          <div className="rb-saved-drawer">
            <div className="rb-saved-header">
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="chip-btn chip-btn-xs"
                  aria-pressed={drawerTab === 'saved'}
                  onClick={() => setDrawerTab('saved')}
                >
                  {tr(`Saved (${savedRoutes.length})`, `Tersimpan (${savedRoutes.length})`)}
                </button>
                <button
                  type="button"
                  className="chip-btn chip-btn-xs"
                  aria-pressed={drawerTab === 'nearby'}
                  onClick={() => setDrawerTab('nearby')}
                >
                  <i className="ri-map-pin-range-line" aria-hidden="true" />{' '}
                  {tr('Nearby (10km)', 'Sekitar (10km)')}
                </button>
              </div>
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                aria-label={tr('Close routes drawer', 'Tutup daftar rute')}
                onClick={() => setSavedListOpen(false)}
              >
                <i className="ri-close-line" aria-hidden="true" />
              </button>
            </div>
            {drawerTab === 'saved' ? (
              savedRoutes.length === 0 ? (
                <p className="setting-desc">{tr('No saved routes yet. Draw a route and tap Save.', 'Belum ada rute tersimpan. Gambar rute lalu ketuk Simpan.')}</p>
              ) : (
                <div className="rb-saved-list">
                  {savedRoutes.map((rt) => (
                    <div key={rt.id} className="rb-saved-item">
                      <button
                        type="button"
                        className="rb-saved-select"
                        onClick={() => {
                          setViewingNearbyCode(null);
                          loadPointsIntoState(rt.points);
                          setRouteName(rt.name);
                          setSavedListOpen(false);
                          rendererRef.current?.fitPoints(rt.points);
                        }}
                      >
                        <strong>{rt.name}</strong>
                        <span className="tabular-nums">{formatDistanceKm(rt.distanceMeters)} km</span>
                      </button>
                      {confirmDeleteId === rt.id ? (
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button
                            type="button"
                            className="chip-btn chip-btn-xs"
                            onClick={() => {
                              setSavedRoutes(deleteCustomRoute(rt.id));
                              setConfirmDeleteId(null);
                            }}
                          >
                            {tr('Delete', 'Hapus')}
                          </button>
                          <button
                            type="button"
                            className="chip-btn chip-btn-xs"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            {tr('Cancel', 'Batal')}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="icon-btn icon-btn-sm"
                          aria-label={tr('Delete route', 'Hapus rute')}
                          onClick={() => setConfirmDeleteId(rt.id)}
                        >
                          <i className="ri-delete-bin-line" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )
            ) : !userPosition ? (
              <p className="setting-desc">
                {tr(
                  'Enable GPS location to discover public running routes within 10 km of you.',
                  'Aktifkan izin lokasi GPS untuk melihat rute lari publik dalam radius 10 km darimu.'
                )}
              </p>
            ) : !isOnline ? (
              <p className="setting-desc">
                {tr('Connect to the internet to load nearby routes.', 'Hubungkan internet untuk memuat rute di sekitarmu.')}
              </p>
            ) : nearbyLoading ? (
              <p className="setting-desc">{tr('Finding routes within 10 km…', 'Mencari rute dalam radius 10 km…')}</p>
            ) : nearbyRoutes.length === 0 ? (
              <p className="setting-desc">
                {tr(
                  'No public routes within 10 km yet. Enable "Public" before tapping Link to share a community route.',
                  'Belum ada rute publik dalam radius 10 km. Aktifkan "Publik" sebelum ketuk Link untuk berbagi rute komunitas.'
                )}
              </p>
            ) : (
              <div className="rb-saved-list">
                {nearbyRoutes.map((rt) => (
                  <div key={rt.code} className="rb-saved-item">
                    <button
                      type="button"
                      className="rb-saved-select"
                      disabled={loadingNearbyCode !== null}
                      onClick={() => void handleOpenNearbyRoute(rt)}
                    >
                      <strong>{rt.name}</strong>
                      <span className="tabular-nums">
                        {formatDistanceKm(rt.distanceMeters)} km · {(rt.distanceFromUserMeters / 1000).toFixed(1)} km {tr('away', 'darimu')}
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Dock: 1-Tap Tools + Share & Use for Workout */}
      <div className="rb-bottom-dock">
        {statusMsg && <p className="rb-status-msg">{statusMsg}</p>}

        {!isReadOnly && <div className="rb-tools-row">
          <button
            type="button"
            className="rb-tool-chip"
            disabled={!anchor && !snapping}
            onClick={handleUndo}
          >
            <i className="ri-arrow-go-back-line" aria-hidden="true" />
            <span>{tr('Undo', 'Urung')}</span>
          </button>
          <button
            type="button"
            className="rb-tool-chip"
            aria-pressed={snapToRoad && isOnline}
            onClick={() => {
              if (!isOnline) {
                flashMsg(tr('Offline: drawing direct lines.', 'Offline: menggambar garis lurus.'));
                return;
              }
              setSnapToRoad((v) => !v);
            }}
          >
            <i className={snapToRoad && isOnline ? 'ri-road-map-line' : 'ri-git-commit-line'} aria-hidden="true" />
            <span>
              {!isOnline
                ? tr('Direct (Offline)', 'Lurus (Offline)')
                : snapToRoad
                  ? tr('Road', 'Jalan')
                  : tr('Direct', 'Lurus')}
            </span>
          </button>
          <button
            type="button"
            className="rb-tool-chip"
            disabled={!hasValidRoute || !anchor}
            onClick={handleLoopAction}
          >
            <i className="ri-loop-left-line" aria-hidden="true" />
            <span>Loop</span>
          </button>
          <button
            type="button"
            className="rb-tool-chip"
            disabled={!hasValidRoute}
            onClick={() => {
              const returnLeg = buildOutAndBackPoints(points).slice(points.length - 1);
              if (returnLeg.length >= 2) {
                abortInFlightSnap();
                commitRouteState(
                  [...waypointsRef.current, returnLeg[returnLeg.length - 1]],
                  [...legsRef.current, returnLeg]
                );
                flashMsg(tr('Added return leg (2× Out & Back)!', 'Ditambah rute balik (PP 2×)!'));
              }
            }}
          >
            <i className="ri-arrow-left-right-line" aria-hidden="true" />
            <span>{tr('2× Back', 'PP 2×')}</span>
          </button>
          <button
            type="button"
            className="rb-tool-chip"
            disabled={!anchor && !snapping}
            onClick={() => {
              if (points.length >= 2 && !confirmClear) {
                setConfirmClear(true);
                flashMsg(tr('Tap Clear again to erase route.', 'Ketuk Hapus sekali lagi untuk menghapus rute.'));
                return;
              }
              setConfirmClear(false);
              loadPointsIntoState([]);
            }}
          >
            <i className="ri-delete-bin-6-line" aria-hidden="true" />
            <span>{confirmClear ? tr('Confirm?', 'Yakin?') : tr('Clear', 'Hapus')}</span>
          </button>
        </div>}

        {!isReadOnly && hasValidRoute && (
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <button
              type="button"
              className="chip-btn chip-btn-xs"
              aria-pressed={shareAsPublic}
              onClick={() => setShareAsPublic((v) => !v)}
            >
              <i className={shareAsPublic ? 'ri-earth-fill' : 'ri-lock-2-line'} aria-hidden="true" />
              <span>
                {shareAsPublic
                  ? tr('Public in Nearby (10km)', 'Publik di Sekitar (10km)')
                  : tr('Unlisted Link (Private)', 'Link Privat (Tidak Publik)')}
              </span>
            </button>
          </div>
        )}

        <div className="rb-cta-row">
          <button type="button" className="btn btn-secondary btn-compact" disabled={!hasValidRoute || sharingLink} onClick={() => void handleShareLink()}>
            <i className="ri-share-line" aria-hidden="true" />
            <span>{sharingLink ? '…' : 'Link'}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-compact"
            disabled={!hasValidRoute}
            title={tr('Export GPX for Strava, Garmin, or COROS', 'Ekspor GPX untuk Strava, Garmin, atau COROS')}
            onClick={handleExportGpx}
          >
            <i className="ri-download-2-line" aria-hidden="true" />
            <span>GPX</span>
          </button>
          <button type="button" className="btn btn-secondary btn-compact" disabled={!hasValidRoute} onClick={() => void handleSharePng()}>
            <i className="ri-image-line" aria-hidden="true" />
            <span>{tr('Image', 'Gambar')}</span>
          </button>
          <button type="button" className="btn btn-primary btn-compact rb-cta-primary" disabled={!hasValidRoute} onClick={handleUseNow}>
            <i className="ri-run-line" aria-hidden="true" />
            <span>{tr('Use for Run', 'Pakai Latihan')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
