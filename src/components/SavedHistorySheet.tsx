'use client';

import { ACTIVITY_MODES } from '@/engines/interval-guide';
import type { SavedActivityRecord } from '@/engines/workout-manager';
import {
  formatDateTime,
  formatDistanceKm,
  formatDuration,
  formatPaceShort,
  getEffortLabel,
  getModeLabel,
} from '@/lib/formatters';

interface SavedHistorySheetProps {
  open: boolean;
  onClose: () => void;
  activities: ReadonlyArray<SavedActivityRecord>;
  onSelectActivity: (activity: SavedActivityRecord) => void;
  onRequestDelete: (activityId: string) => void;
}

export function SavedHistorySheet({
  open,
  onClose,
  activities,
  onSelectActivity,
  onRequestDelete,
}: SavedHistorySheetProps) {
  if (!open) return null;
  return (
    <div
      className="bottom-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-title"
      hidden={!open}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bottom-sheet-card bottom-sheet-tall">
        <div className="sheet-header">
          <h2 id="history-title" className="sheet-title">
            Saved Activities (Local)
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close history"
            onClick={onClose}
          >
            <i className="ri-close-line" aria-hidden="true" />
          </button>
        </div>

        <div className="history-list tabular-nums">
          {activities.length === 0 ? (
            <div className="empty-state">No saved activities on this device yet.</div>
          ) : (
            activities.map((act) => {
              const actMode = act.activityMode || ACTIVITY_MODES.RUN;
              const effortTag = getEffortLabel(act.effortRating);
              const lapsCount = Array.isArray(act.laps) ? act.laps.length : 0;
              const lapWord = lapsCount === 1 ? 'lap' : 'laps';
              const extraMeta =
                actMode === ACTIVITY_MODES.WALK &&
                typeof act.steps === 'number' &&
                Number.isFinite(act.steps)
                  ? ` • ${act.steps.toLocaleString('en-US')} steps`
                  : actMode === ACTIVITY_MODES.RUN_WALK && Array.isArray(act.intervalSplits)
                    ? ` • ${act.intervalSplits.length} intervals`
                    : ` • ${lapsCount} ${lapWord}`;

              return (
                <div key={act.id} className="history-card">
                  <div className="history-card-top">
                    <div>
                      <div className="summary-title-row">
                        <strong>{formatDistanceKm(act.distanceMeters)} KM</strong>
                        <span className="pill pill-mode pill-compact" data-mode={actMode}>
                          {getModeLabel(actMode)}
                        </span>
                        {effortTag && <span className="pill pill-compact">{effortTag}</span>}
                      </div>
                      <div className="setting-desc">
                        {formatDateTime(act.startedAtMs)}
                        {extraMeta}
                      </div>
                    </div>
                    <div className="history-card-actions">
                      <button
                        type="button"
                        className="history-view-btn"
                        onClick={() => onSelectActivity(act)}
                      >
                        <i className="ri-eye-line" aria-hidden="true" />
                        <span>Details</span>
                      </button>
                      <button
                        type="button"
                        className="history-delete-btn"
                        onClick={() => onRequestDelete(act.id)}
                      >
                        <i className="ri-delete-bin-line" aria-hidden="true" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                  <div className="history-card-metrics">
                    <div>
                      <span className="metric-label">AVG PACE</span>
                      <strong>{formatPaceShort(act.averagePaceSecPerKm)} /km</strong>
                    </div>
                    <div>
                      <span className="metric-label">MOVING</span>
                      <strong>{formatDuration(act.movingTimeMs)}</strong>
                    </div>
                    <div>
                      <span className="metric-label">ELAPSED</span>
                      <strong>{formatDuration(act.elapsedTimeMs)}</strong>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
