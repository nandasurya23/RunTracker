'use client';

import { memo } from 'react';

export type NavTabId = 'record' | 'activity' | 'guide' | 'settings';

interface BottomNavBarProps {
  visible: boolean;
  activeTab: NavTabId;
  activityCount: number;
  onSelectRecord: () => void;
  onSelectActivity: () => void;
  onSelectGuide: () => void;
  onSelectSettings: () => void;
}

function BottomNavBarBase({
  visible,
  activeTab,
  activityCount,
  onSelectRecord,
  onSelectActivity,
  onSelectGuide,
  onSelectSettings,
}: BottomNavBarProps) {
  if (!visible) return null;

  return (
    <nav className="bottom-navbar" aria-label="Main Navigation">
      <button
        type="button"
        className="bottom-nav-item"
        aria-current={activeTab === 'record' ? 'page' : undefined}
        onClick={onSelectRecord}
      >
        <i className="ri-run-line" aria-hidden="true" />
        <span>Record</span>
      </button>

      <button
        type="button"
        className="bottom-nav-item"
        aria-current={activeTab === 'activity' ? 'page' : undefined}
        onClick={onSelectActivity}
      >
        <span className="bottom-nav-icon-wrap">
          <i className="ri-history-line" aria-hidden="true" />
          {activityCount > 0 && (
            <span className="bottom-nav-badge tabular-nums">
              {activityCount > 99 ? '99+' : activityCount}
            </span>
          )}
        </span>
        <span>Activity</span>
      </button>

      <button
        type="button"
        className="bottom-nav-item"
        aria-current={activeTab === 'guide' ? 'page' : undefined}
        onClick={onSelectGuide}
      >
        <i className="ri-book-open-line" aria-hidden="true" />
        <span>Guide</span>
      </button>

      <button
        type="button"
        className="bottom-nav-item"
        aria-current={activeTab === 'settings' ? 'page' : undefined}
        onClick={onSelectSettings}
      >
        <i className="ri-settings-3-line" aria-hidden="true" />
        <span>Settings</span>
      </button>
    </nav>
  );
}

export const BottomNavBar = memo(BottomNavBarBase);
