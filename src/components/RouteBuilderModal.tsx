'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { calculateHaversineMeters } from '@/engines/gps-math';
import type { GuideRoutePoint, ImportedGpxRoute } from '@/engines/gpx-importer';
import type { UserPosition } from '@/engines/workout-manager';
import { RouteBuilderCanvas } from '@/lib/route-builder-canvas';
import {
  buildOutAndBackPoints,
  computeRouteDistanceMeters,
  deleteCustomRoute,
  encodeSharedRouteUrl,
  loadSavedCustomRoutes,
  renderRouteSharePngCanvas,
  saveCustomRoute,
  toGuideRoute,
  type SavedCustomRoute,
} from '@/lib/route-builder-codec';
import { fetchSnappedRoadLeg, flattenRouteLegs } from '@/lib/route-snap';
import { exportStoryCanvasBlob, shareOrDownloadStoryBlob } from '@/lib/story-card';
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
  const rendererRef = useRef<RouteBuilderCanvas | null>(null);
  const pointerRef = useRef({
    active: false,
    pointerId: -1,
    x: 0,
    y: 0,
    startX: 0,
    startY: 0,
    moved: false,
  });

  const [anchor, setAnchor] = useState<GuideRoutePoint | null>(null);
  const [legs, setLegs] = useState<GuideRoutePoint[][]>([]);
  const [routeName, setRouteName] = useState('');
  const [toolMode, setToolMode] = useState<'draw' | 'pan'>(isSharedPreview ? 'pan' : 'draw');
  const [snapToRoad, setSnapToRoad] = useState(true);
  const [snappingCount, setSnappingCount] = useState(0);
  const snapping = snappingCount > 0;
  const [savedListOpen, setSavedListOpen] = useState(false);
  const [savedRoutes, setSavedRoutes] = useState<SavedCustomRoute[]>([]);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const routeGenRef = useRef(0);
  const activeSnapAbortRef = useRef<Set<AbortController>>(new Set());

  const abortAllSnaps = () => {
    for (const ctrl of activeSnapAbortRef.current) {
      ctrl.abort();
    }
    activeSnapAbortRef.current.clear();
    setSnappingCount(0);
  };

  const points = useMemo(() => flattenRouteLegs(anchor, legs), [anchor, legs]);
  const distanceMeters = useMemo(() => computeRouteDistanceMeters(points), [points]);

  const loadPointsIntoState = (pts: ReadonlyArray<GuideRoutePoint>) => {
    routeGenRef.current += 1;
    abortAllSnaps();
    if (pts.length === 0) {
      setAnchor(null);
      setLegs([]);
    } else if (pts.length === 1) {
      setAnchor(pts[0]);
      setLegs([]);
    } else {
      setAnchor(pts[0]);
      setLegs([pts.map((p) => ({ lat: p.lat, lng: p.lng }))]);
    }
  };

  const appendPoint = (pt: GuideRoutePoint) => {
    if (!anchor) {
      setAnchor(pt);
      setLegs([]);
      return;
    }
    const lastLeg = legs[legs.length - 1];
    const from = lastLeg ? lastLeg[lastLeg.length - 1] : anchor;
    const legIdx = legs.length;
    const gen = routeGenRef.current;
    setLegs((prev) => [...prev, [from, pt]]);

    if (snapToRoad && isOnline) {
      const ctrl = new AbortController();
      activeSnapAbortRef.current.add(ctrl);
      setSnappingCount((c) => c + 1);
      void fetchSnappedRoadLeg(from, pt, ctrl.signal).then((res) => {
        activeSnapAbortRef.current.delete(ctrl);
        setSnappingCount((c) => Math.max(0, c - 1));
        if (ctrl.signal.aborted || routeGenRef.current !== gen) return;
        if (!res.snapped) {
          flashMsg(tr('Direct line used (no road match here)', 'Pakai garis langsung (jalan tidak terdeteksi di titik ini)'));
          return;
        }
        setLegs((prev) => (legIdx < prev.length ? prev.map((l, i) => (i === legIdx ? res.points : l)) : prev));
      });
    }
  };

  useEffect(() => {
    if (!open) return;
    setSavedRoutes(loadSavedCustomRoutes());
    setStatusMsg(null);
    setSavedListOpen(false);
    if (initialRoute && initialRoute.points.length >= 2) {
      loadPointsIntoState(initialRoute.points);
      setRouteName(initialRoute.name || '');
      setToolMode(isSharedPreview ? 'pan' : 'draw');
    } else {
      setToolMode('draw');
    }
  }, [open, initialRoute, isSharedPreview]);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    const initCenter = userPosition ? { lat: userPosition.lat, lng: userPosition.lng } : null;
    const renderer = new RouteBuilderCanvas(canvasRef.current, initCenter);
    rendererRef.current = renderer;

    const raf = requestAnimationFrame(() => {
      if (initialRoute && initialRoute.points.length >= 2) {
        renderer.fitPoints(initialRoute.points);
      }
      renderer.render({
        points,
        isOnline,
        isDaylight,
        showWaypoints: toolMode === 'draw' && !snapToRoad,
      });
    });

    const onResize = () => renderer.redraw();
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      abortAllSnaps();
      renderer.destroy();
      rendererRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || !rendererRef.current) return;
    rendererRef.current.render({
      points,
      isOnline,
      isDaylight,
      showWaypoints: toolMode === 'draw' && !snapToRoad,
    });
  }, [open, points, isOnline, isDaylight, toolMode, snapToRoad]);

  if (!open) return null;

  const flashMsg = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg((prev) => (prev === msg ? null : prev)), 2800);
  };

  const handleShareLink = async () => {
    const url = encodeSharedRouteUrl(routeName, points, window.location.href);
    if (!url) return;
    const title = routeName.trim() || `${formatDistanceKm(distanceMeters)} KM PACELINE Route`;
    const text = tr(
      `Run this ${formatDistanceKm(distanceMeters)} km route on PACELINE:`,
      `Yuk coba rute lari ${formatDistanceKm(distanceMeters)} km ini di PACELINE:`
    );
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text, url });
        flashMsg(tr('Route link shared!', 'Link rute berhasil dibagikan!'));
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      flashMsg(tr('Route link copied! Paste to Threads / WA.', 'Link rute disalin! Tempel ke Threads / WA.'));
    } catch {
      flashMsg(tr('Could not copy link on this browser.', 'Gagal menyalin link di browser ini.'));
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

  const handleSaveLocal = () => {
    if (points.length < 2) return;
    const updated = saveCustomRoute(routeName, points);
    setSavedRoutes(updated);
    flashMsg(tr('Route saved to this phone.', 'Rute tersimpan di HP ini.'));
  };

  const handleLoopAction = () => {
    if (!anchor || points.length < 2) return;
    const lastPt = points[points.length - 1];
    if (calculateHaversineMeters(anchor.lat, anchor.lng, lastPt.lat, lastPt.lng) >= 15) {
      appendPoint({ lat: anchor.lat, lng: anchor.lng });
      flashMsg(tr('Loop closed back to Start!', 'Loop ditutup kembali ke titik Start!'));
    } else {
      setLegs((prev) => [...prev, points.map((p) => ({ lat: p.lat, lng: p.lng }))]);
      flashMsg(tr('Added +1 extra loop lap!', 'Ditambah +1 putaran loop!'));
    }
  };
  const handleUseNow = () => { if (points.length >= 2) onUseRouteForWorkout(toGuideRoute(routeName, points)); };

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
          placeholder={tr('Route name (optional)', 'Nama rute (opsional)')}
          onChange={(e) => setRouteName(e.target.value)}
        />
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
        <button
          type="button"
          className="chip-btn"
          aria-pressed={savedListOpen}
          onClick={() => setSavedListOpen((v) => !v)}
        >
          <i className="ri-bookmark-line" aria-hidden="true" />
          <span>{savedRoutes.length}</span>
        </button>
      </div>

      <div className="route-fs-canvas-wrap">
        <canvas
          ref={canvasRef}
          className={`route-canvas route-fs-canvas ${toolMode === 'draw' ? 'rb-canvas-draw' : 'rb-canvas-pan'}`}
          onPointerDown={(e) => {
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            if (pointerRef.current.active) return;
            try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
            pointerRef.current = {
              active: true,
              pointerId: e.pointerId,
              x: e.clientX,
              y: e.clientY,
              startX: e.clientX,
              startY: e.clientY,
              moved: false,
            };
          }}
          onPointerMove={(e) => {
            const p = pointerRef.current;
            if (!p.active || e.pointerId !== p.pointerId) return;
            const dx = e.clientX - p.x;
            const dy = e.clientY - p.y;
            const threshold = toolMode === 'draw' ? 14 : 4;
            if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > threshold) {
              p.moved = true;
            }
            p.x = e.clientX;
            p.y = e.clientY;
            if (p.moved) rendererRef.current?.panByPixels(dx, dy);
          }}
          onPointerUp={(e) => {
            const p = pointerRef.current;
            if (!p.active || e.pointerId !== p.pointerId) return;
            p.active = false;
            p.pointerId = -1;
            try {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            } catch {
              // ignore
            }
            if (!p.moved && toolMode === 'draw' && rendererRef.current) {
              const pt = rendererRef.current.screenToLatLng(e.clientX, e.clientY);
              appendPoint(pt);
            }
          }}
          onPointerCancel={(e) => {
            if (e.pointerId === pointerRef.current.pointerId) {
              pointerRef.current.active = false;
              pointerRef.current.pointerId = -1;
            }
          }}
          onContextMenu={(e) => e.preventDefault()}
        />

        {/* Floating Distance + Mode Toggle + S/F/KM Legend */}
        <div className="rb-floating-hud">
          <div className="rb-distance-pill tabular-nums">
            <strong>{formatDistanceKm(distanceMeters)}</strong>
            <span>KM{snapping ? ' · …' : ''}</span>
          </div>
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
          <div className="rb-legend-pill">
            <span><b className="rb-dot-start">S</b> {tr('Start', 'Mulai')}</span>
            <span><b className="rb-dot-finish">F</b> {tr('Finish', 'Akhir')}</span>
            <span><b className="rb-dot-km">1K</b> {tr('Split', 'KM')}</span>
          </div>
        </div>

        {/* Floating Hint when empty */}
        {points.length === 0 && (
          <div className="rb-empty-hint">
            <i className="ri-hand-coin-line" aria-hidden="true" />
            <span>
              {tr(
                'Tap on the map to draw your route · Drag to move map',
                'Ketuk peta untuk menggambar rute · Geser untuk pindah area'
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
            onClick={() => rendererRef.current?.zoomIn()}
          >
            <i className="ri-add-line" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label={tr('Zoom out', 'Perkecil peta')}
            onClick={() => rendererRef.current?.zoomOut()}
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

        {/* Saved Routes Drawer Overlay */}
        {savedListOpen && (
          <div className="rb-saved-drawer">
            <div className="rb-saved-header">
              <strong>{tr('Saved Routes', 'Rute Tersimpan')}</strong>
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                aria-label={tr('Close saved routes', 'Tutup daftar rute tersimpan')}
                onClick={() => setSavedListOpen(false)}
              >
                <i className="ri-close-line" aria-hidden="true" />
              </button>
            </div>
            {savedRoutes.length === 0 ? (
              <p className="setting-desc">{tr('No saved routes yet. Draw a route and tap Save.', 'Belum ada rute tersimpan. Gambar rute lalu ketuk Simpan.')}</p>
            ) : (
              <div className="rb-saved-list">
                {savedRoutes.map((rt) => (
                  <div key={rt.id} className="rb-saved-item">
                    <button
                      type="button"
                      className="rb-saved-select"
                      onClick={() => {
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
            )}
          </div>
        )}
      </div>

      {/* Bottom Dock: 1-Tap Tools + Share & Use for Workout */}
      <div className="rb-bottom-dock">
        {statusMsg && <p className="rb-status-msg">{statusMsg}</p>}

        <div className="rb-tools-row">
          <button
            type="button"
            className="rb-tool-chip"
            disabled={!anchor}
            onClick={() => {
              routeGenRef.current += 1;
              abortAllSnaps();
              if (legs.length > 0) setLegs((prev) => prev.slice(0, -1));
              else setAnchor(null);
            }}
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
                routeGenRef.current += 1;
                abortAllSnaps();
                setLegs((prev) => [...prev, returnLeg]);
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
            disabled={!anchor}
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
        </div>

        <div className="rb-cta-row">
          <button type="button" className="btn btn-secondary btn-compact" disabled={!hasValidRoute} onClick={() => void handleShareLink()}>
            <i className="ri-share-line" aria-hidden="true" />
            <span>Link</span>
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
