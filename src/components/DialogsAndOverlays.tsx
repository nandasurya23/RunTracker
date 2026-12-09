'use client';

import { useEffect, useState } from 'react';
import type {
  PendingRecovery,
  RecoveryAction,
} from '@/engines/workout-manager';
import { formatDistanceKm, formatTimeOnly } from '@/lib/formatters';

interface RecoveryDialogProps {
  recovery: PendingRecovery | null;
  onResolve: (action: RecoveryAction) => void;
}

export function RecoveryDialog({ recovery, onResolve }: RecoveryDialogProps) {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBusy(false);
  }, [recovery]);

  if (!recovery) return null;
  const session = recovery.session;

  const handleAction = (action: RecoveryAction) => {
    if (busy) return;
    setBusy(true);
    onResolve(action);
  };

  return (
    <div
      className="center-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recovery-title"
    >
      <div className="center-modal-card">
        <h2 id="recovery-title" className="sheet-title">
          Unsaved Workout Found
        </h2>
        <p className="sheet-body">
          Your previous run stopped before saving. Data up to the last auto-save has been
          preserved.
        </p>

        <div className="recovery-stats tabular-nums">
          {recovery.corrupted || !session ? (
            <span>Previous session data is corrupted and cannot be read.</span>
          ) : (
            <>
              <div>
                <span className="metric-label">DISTANCE</span>
                <strong>{formatDistanceKm(session.movingDistanceMeters)} km</strong>
              </div>
              <div>
                <span className="metric-label">1 KM LAPS</span>
                <strong>{(session.laps || []).length}</strong>
              </div>
              <div>
                <span className="metric-label">LAST SAVED</span>
                <strong>{formatTimeOnly(session.updatedAtMs)}</strong>
              </div>
              <div>
                <span className="metric-label">GPS POINTS</span>
                <strong>{session.pointCount || 0} pts</strong>
              </div>
            </>
          )}
        </div>

        <div className="modal-stack-actions">
          {!recovery.corrupted && (
            <>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => handleAction('resume')}
              >
                <i className="ri-play-fill" aria-hidden="true" />
                <span>Resume Workout (Paused)</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => handleAction('save_last')}
              >
                Save Up To Last Point
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn-ghost-danger"
            disabled={busy}
            onClick={() => handleAction('discard')}
          >
            Discard Workout
          </button>
        </div>
      </div>
    </div>
  );
}

export interface ConfirmModalConfig {
  title: string;
  desc: string;
  acceptLabel: string;
  onAccept: () => void | Promise<void>;
}

interface ConfirmDialogProps {
  config: ConfirmModalConfig | null;
  onCancel: () => void;
}

export function ConfirmDialog({ config, onCancel }: ConfirmDialogProps) {
  if (!config) return null;

  return (
    <div
      className="center-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="center-modal-card">
        <h2 id="confirm-title" className="sheet-title">
          {config.title}
        </h2>
        <p className="sheet-body">{config.desc}</p>
        <div className="controls-row controls-split">
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              const fn = config.onAccept;
              onCancel();
              void fn();
            }}
          >
            {config.acceptLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

const REMIXICON_CSS_HREF = 'https://cdn.jsdelivr.net/npm/remixicon@4.5.0/fonts/remixicon.css';

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof document !== 'undefined') {
      const existing = document.querySelector(
        `link[rel="stylesheet"][href="${REMIXICON_CSS_HREF}"]`
      );
      if (!existing) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = REMIXICON_CSS_HREF;
        document.head.appendChild(link);
      }
    }
    if (
      process.env.NODE_ENV !== 'production' ||
      typeof window === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !window.isSecureContext
    ) {
      return;
    }
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Non-blocking best-effort PWA registration
    });
  }, []);

  return null;
}
