'use client';

import { useEffect, useState } from 'react';
import type {
  PendingRecovery,
  RecoveryAction,
} from '@/engines/workout-manager';
import { formatDistanceKm, formatTimeOnly } from '@/lib/formatters';
import { useI18n } from '@/lib/i18n';

interface RecoveryDialogProps {
  recovery: PendingRecovery | null;
  onResolve: (action: RecoveryAction) => void;
}

export function RecoveryDialog({ recovery, onResolve }: RecoveryDialogProps) {
  const { tr } = useI18n();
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
          {tr('Unsaved Workout Found', 'Latihan Belum Tersimpan')}
        </h2>
        <p className="sheet-body">
          {tr(
            'Your previous run stopped before saving. Data up to the last auto-save has been preserved.',
            'Sesi lari sebelumnya terhenti sebelum disimpan. Data terakhir sudah diamankan otomatis.'
          )}
        </p>

        <div className="recovery-stats tabular-nums">
          {recovery.corrupted || !session ? (
            <span>{tr('Previous session data is corrupted and cannot be read.', 'Data sesi sebelumnya rusak dan tidak bisa dibaca.')}</span>
          ) : (
            <>
              <div>
                <span className="metric-label">{tr('DISTANCE', 'JARAK')}</span>
                <strong>{formatDistanceKm(session.movingDistanceMeters)} km</strong>
              </div>
              <div>
                <span className="metric-label">{tr('1 KM LAPS', 'LAP 1 KM')}</span>
                <strong>{(session.laps || []).length}</strong>
              </div>
              <div>
                <span className="metric-label">{tr('LAST SAVED', 'TERAKHIR SIMPAN')}</span>
                <strong>{formatTimeOnly(session.updatedAtMs)}</strong>
              </div>
              <div>
                <span className="metric-label">{tr('GPS POINTS', 'TITIK GPS')}</span>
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
                <span>{tr('Resume Workout (Paused)', 'Lanjutkan Latihan (Jeda)')}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => handleAction('save_last')}
              >
                {tr('Save Up To Last Point', 'Simpan Sampai Titik Terakhir')}
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn-ghost-danger"
            disabled={busy}
            onClick={() => handleAction('discard')}
          >
            {tr('Discard Workout', 'Buang Latihan')}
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
  const { tr } = useI18n();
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
            {tr('Cancel', 'Batal')}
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
