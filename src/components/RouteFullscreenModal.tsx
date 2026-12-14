'use client';

import { useEffect, useRef, useState } from 'react';
import { RouteCanvasRenderer } from '@/lib/route-canvas';
import type { RouteSegment } from '@/engines/workout-manager';
import { formatDistanceKm, formatDuration, formatPaceShort } from '@/lib/formatters';
import { useI18n } from '@/lib/i18n';

interface RouteFullscreenModalProps {
  open: boolean;
  onClose: () => void;
  segments: ReadonlyArray<RouteSegment>;
  isOnline: boolean;
  isDaylight: boolean;
  distanceMeters: number;
  averagePaceSecPerKm: number | null | undefined;
  movingTimeMs: number;
}

export function RouteFullscreenModal({
  open,
  onClose,
  segments,
  isOnline,
  isDaylight,
  distanceMeters,
  averagePaceSecPerKm,
  movingTimeMs,
}: RouteFullscreenModalProps) {
  const { tr } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const attributionRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<RouteCanvasRenderer | null>(null);
  const dragRef = useRef<{ active: boolean; pointerId: number; x: number; y: number }>({
    active: false,
    pointerId: -1,
    x: 0,
    y: 0,
  });
  const [showKmPins, setShowKmPins] = useState(true);

  const didFitRef = useRef(false);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    const renderer = new RouteCanvasRenderer(canvasRef.current, attributionRef.current);
    rendererRef.current = renderer;
    didFitRef.current = false;

    const onResize = () => renderer.redraw();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      renderer.destroy();
      rendererRef.current = null;
    };
  }, [open]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!open || !renderer) return;
    const shouldFit = !didFitRef.current;
    didFitRef.current = true;
    const rafId = requestAnimationFrame(() => {
      renderer.render({
        segments,
        userPosition: null,
        isOnline,
        fitBounds: shouldFit,
        isDaylight,
        showKmMarkers: showKmPins,
        showFinishMarker: true,
      });
    });
    return () => cancelAnimationFrame(rafId);
  }, [open, segments, isOnline, isDaylight, showKmPins]);

  if (!open) return null;

  return (
    <div className="route-fullscreen-modal" role="dialog" aria-modal="true" aria-label="Interactive route map">
      <div className="route-fs-topbar">
        <button type="button" className="icon-btn icon-btn-sm" aria-label="Close fullscreen map" onClick={onClose}>
          <i className="ri-arrow-left-line" aria-hidden="true" />
        </button>
        <span className="route-fs-title">{tr('Route Evaluation', 'Evaluasi Rute')}</span>
        <button
          type="button"
          className="chip-btn"
          aria-pressed={showKmPins}
          onClick={() => setShowKmPins((prev) => !prev)}
        >
          <i className="ri-map-pin-line" aria-hidden="true" />
          <span>{tr('KM Pins', 'Pin KM')}</span>
        </button>
      </div>

      <div className="route-fs-canvas-wrap">
        <canvas
          ref={canvasRef}
          className="route-canvas route-fs-canvas"
          onPointerDown={(e) => {
            if (dragRef.current.active) return;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            dragRef.current = { active: true, pointerId: e.pointerId, x: e.clientX, y: e.clientY };
          }}
          onPointerMove={(e) => {
            if (!dragRef.current.active || e.pointerId !== dragRef.current.pointerId) return;
            const dx = e.clientX - dragRef.current.x;
            const dy = e.clientY - dragRef.current.y;
            dragRef.current.x = e.clientX;
            dragRef.current.y = e.clientY;
            rendererRef.current?.panByPixels(dx, dy);
          }}
          onPointerUp={(e) => {
            if (e.pointerId !== dragRef.current.pointerId) return;
            dragRef.current.active = false;
            dragRef.current.pointerId = -1;
            try {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            } catch {
              // ignore
            }
          }}
          onPointerCancel={(e) => {
            if (e.pointerId === dragRef.current.pointerId) {
              dragRef.current.active = false;
              dragRef.current.pointerId = -1;
            }
          }}
          onContextMenu={(e) => e.preventDefault()}
        />
        <div ref={attributionRef} className="map-attribution" aria-hidden="true">
          © OpenStreetMap
        </div>

        <div className="route-fs-controls">
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label="Zoom in route"
            onClick={() => rendererRef.current?.zoomIn()}
          >
            <i className="ri-add-line" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label="Zoom out route"
            onClick={() => rendererRef.current?.zoomOut()}
          >
            <i className="ri-subtract-line" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label="Reset route view"
            onClick={() => rendererRef.current?.fitRoute()}
          >
            <i className="ri-focus-3-line" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="route-fs-footer tabular-nums">
        <div>
          <span className="metric-label">{tr('DISTANCE', 'JARAK')}</span>
          <strong>{formatDistanceKm(distanceMeters)} km</strong>
        </div>
        <div>
          <span className="metric-label">{tr('AVG PACE', 'PACE RATA-RATA')}</span>
          <strong>{formatPaceShort(averagePaceSecPerKm)} /km</strong>
        </div>
        <div>
          <span className="metric-label">{tr('MOVING', 'WAKTU GERAK')}</span>
          <strong>{formatDuration(movingTimeMs)}</strong>
        </div>
      </div>
    </div>
  );
}
