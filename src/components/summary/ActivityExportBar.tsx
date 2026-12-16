'use client';

import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import type { StravaSyncMeta } from '@/engines/workout-types';
import { getStravaActivityUrl } from '@/lib/strava-sync';

interface ActivityExportBarProps {
  captionCopied: boolean;
  gpxPrivacyTrim: boolean;
  totalRoutePoints: number;
  distanceMeters: number;
  movingTimeMs: number;
  showStravaSync?: boolean;
  stravaSync?: StravaSyncMeta | null;
  stravaSyncing?: boolean;
  onSyncStrava?: () => void;
  onCopyCaption: () => void;
  onOpenShare: () => void;
  onExportGpx: () => void;
  onExportTcx: () => void;
  onTogglePrivacyTrim: () => void;
}

export function ActivityExportBar({
  captionCopied,
  gpxPrivacyTrim,
  totalRoutePoints,
  distanceMeters,
  movingTimeMs,
  showStravaSync,
  stravaSync,
  stravaSyncing,
  onSyncStrava,
  onCopyCaption,
  onOpenShare,
  onExportGpx,
  onExportTcx,
  onTogglePrivacyTrim,
}: ActivityExportBarProps) {
  const { tr } = useI18n();
  const [exportOpen, setExportOpen] = useState(false);
  const isSyncedWithLink = stravaSync?.status === 'synced' && typeof stravaSync.activityId === 'number';
  const isSyncedNoLink = stravaSync?.status === 'synced' && !stravaSync.activityId;
  const isFailed = stravaSync?.status === 'failed';
  const isPendingCheck = stravaSync?.status === 'uploading' && !stravaSyncing;
  const isBusyUploading = Boolean(stravaSyncing);
  const canExportFiles = totalRoutePoints > 0 || movingTimeMs > 0;

  return (
    <div className="summary-actions-stack">
      <div className="summary-header-actions">
        <button
          type="button"
          className="chip-btn chip-btn-sm"
          aria-label="Share activity as Story card image"
          title="Share Story Card / Sticker"
          onClick={onOpenShare}
        >
          <i className="ri-share-forward-line" aria-hidden="true" />
          <span>Story</span>
        </button>
        {showStravaSync && totalRoutePoints >= 2 && (
          isSyncedWithLink ? (
            <a
              href={getStravaActivityUrl(stravaSync.activityId!)}
              target="_blank"
              rel="noopener noreferrer"
              className="chip-btn chip-btn-sm"
              aria-label={tr('Open synced activity on Strava', 'Buka aktivitas di Strava')}
              title={tr('Synced to Strava — open activity', 'Tersinkron ke Strava — buka aktivitas')}
            >
              <i className="ri-check-double-line" aria-hidden="true" />
              <span>Strava</span>
            </a>
          ) : (
            <button
              type="button"
              className="chip-btn chip-btn-sm"
              disabled={isBusyUploading || isSyncedNoLink}
              aria-label={
                isPendingCheck
                  ? tr('Check pending Strava upload status', 'Cek status upload Strava yang tertunda')
                  : isFailed
                    ? tr('Retry upload to Strava', 'Coba unggah ulang ke Strava')
                    : tr('Upload activity to Strava', 'Unggah aktivitas ke Strava')
              }
              title={
                stravaSync?.lastError ||
                (isPendingCheck
                  ? tr('Strava is still processing — tap to refresh status', 'Strava masih memproses — ketuk untuk cek status')
                  : isSyncedNoLink
                    ? tr('Synced to Strava', 'Tersinkron ke Strava')
                    : tr('Sync activity to Strava', 'Sinkronkan ke Strava'))
              }
              onClick={onSyncStrava}
            >
              <i
                className={
                  isBusyUploading
                    ? 'ri-loader-4-line'
                    : isSyncedNoLink
                      ? 'ri-check-double-line'
                      : isPendingCheck || isFailed
                        ? 'ri-refresh-line'
                        : 'ri-upload-cloud-2-line'
                }
                aria-hidden="true"
              />
              <span>
                {isBusyUploading
                  ? tr('Syncing...', 'Sync...')
                  : isSyncedNoLink
                    ? 'Strava ✓'
                    : isPendingCheck
                      ? tr('Check Strava', 'Cek Strava')
                      : isFailed
                        ? tr('Retry Strava', 'Ulang Strava')
                        : 'Strava'}
              </span>
            </button>
          )
        )}
        <button
          type="button"
          className="chip-btn chip-btn-sm"
          aria-label={tr('Copy Strava summary caption', 'Salin ringkasan untuk Strava')}
          title={tr('Copy Strava Caption', 'Salin Teks Strava')}
          onClick={onCopyCaption}
        >
          <i className={captionCopied ? 'ri-check-line' : 'ri-file-copy-line'} aria-hidden="true" />
          <span>{captionCopied ? tr('Copied', 'Disalin') : tr('Copy', 'Salin')}</span>
        </button>
        {canExportFiles && (
          <button
            type="button"
            className="chip-btn chip-btn-sm"
            aria-expanded={exportOpen}
            aria-label={tr('Toggle GPX and TCX file export options', 'Buka opsi ekspor file GPX dan TCX')}
            onClick={() => setExportOpen((prev) => !prev)}
          >
            <i className="ri-download-2-line" aria-hidden="true" />
            <span>{tr('Export', 'Ekspor')}</span>
            <i className={exportOpen ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'} aria-hidden="true" />
          </button>
        )}
      </div>
      {exportOpen && canExportFiles && (
        <div className="summary-export-tray">
          <button
            type="button"
            className="chip-btn chip-btn-sm"
            aria-label={tr('Export route as GPX file', 'Ekspor rute sebagai file GPX')}
            disabled={totalRoutePoints === 0}
            title={
              totalRoutePoints === 0
                ? tr('No GPS points to export', 'Tidak ada titik GPS untuk diekspor')
                : gpxPrivacyTrim
                  ? tr('Export GPX (first & last 200m hidden)', 'Ekspor GPX (200m awal & akhir disembunyikan)')
                  : tr('Export GPX', 'Ekspor GPX')
            }
            onClick={onExportGpx}
          >
            <i className="ri-download-2-line" aria-hidden="true" />
            <span>{gpxPrivacyTrim ? 'GPX*' : 'GPX'}</span>
          </button>
          <button
            type="button"
            className="chip-btn chip-btn-sm"
            aria-label={tr('Export workout with splits as TCX file', 'Ekspor latihan beserta split sebagai file TCX')}
            disabled={movingTimeMs <= 0 && totalRoutePoints === 0}
            title={
              gpxPrivacyTrim
                ? tr('Export TCX with Splits (200m privacy trim)', 'Ekspor TCX + Splits (privasi 200m)')
                : tr('Export TCX with Lap & Interval Splits (Strava/Garmin)', 'Ekspor TCX dengan Lap & Interval Splits (Strava/Garmin)')
            }
            onClick={onExportTcx}
          >
            <i className="ri-file-list-3-line" aria-hidden="true" />
            <span>{gpxPrivacyTrim ? 'TCX*' : 'TCX'}</span>
          </button>
          {totalRoutePoints > 0 && distanceMeters >= 600 && (
            <button
              type="button"
              className="chip-btn chip-btn-sm"
              aria-pressed={gpxPrivacyTrim}
              aria-label={tr('Hide first and last 200m in GPX & TCX export', 'Samarkan 200m awal & akhir saat ekspor GPX & TCX')}
              title={tr('Privacy Zone: hide first & last 200m in GPX & TCX export', 'Zona Privasi: samarkan 200m awal & akhir di file GPX & TCX')}
              onClick={onTogglePrivacyTrim}
            >
              <i
                className={gpxPrivacyTrim ? 'ri-shield-check-fill' : 'ri-shield-line'}
                aria-hidden="true"
              />
              <span>{tr('200m Privacy', 'Privasi 200m')}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface ActivitySummaryFooterProps {
  isFinished: boolean;
  saving: boolean;
  saveError: string | null;
  detailActivityId: string | null;
  onSave: () => void;
  onRequestDiscard: () => void;
  onCloseDetail: () => void;
  onRequestDeleteHistory: (activityId: string) => void;
}

export function ActivitySummaryFooter({
  isFinished,
  saving,
  saveError,
  detailActivityId,
  onSave,
  onRequestDiscard,
  onCloseDetail,
  onRequestDeleteHistory,
}: ActivitySummaryFooterProps) {
  const { tr } = useI18n();

  return (
    <div className="sticky-modal-footer">
      <div className="warning-strip" hidden={!saveError}>
        {saveError}
      </div>
      <div className="modal-stack-actions" hidden={!isFinished}>
        <button type="button" className="btn btn-primary" disabled={saving} onClick={onSave}>
          <i className="ri-check-line" aria-hidden="true" />
          <span>
            {saving ? tr('SAVING...', 'MENYIMPAN...') : tr('SAVE ACTIVITY', 'SIMPAN AKTIVITAS')}
          </span>
        </button>
        <button
          type="button"
          className="btn btn-ghost-danger"
          disabled={saving}
          onClick={onRequestDiscard}
        >
          <i className="ri-delete-bin-line" aria-hidden="true" />
          <span>{tr('Discard Activity', 'Buang Aktivitas')}</span>
        </button>
      </div>
      <div className="modal-stack-actions" hidden={isFinished}>
        <button type="button" className="btn btn-secondary" onClick={onCloseDetail}>
          {tr('Close', 'Tutup')}
        </button>
        <button
          type="button"
          className="btn btn-ghost-danger"
          onClick={() => detailActivityId && onRequestDeleteHistory(detailActivityId)}
        >
          <i className="ri-delete-bin-line" aria-hidden="true" />
          <span>{tr('Delete Activity', 'Hapus Aktivitas')}</span>
        </button>
      </div>
    </div>
  );
}
