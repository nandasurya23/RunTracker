'use client';

import { memo } from 'react';
import { useI18n } from '@/lib/i18n';

export type NavTabId = 'record' | 'route' | 'activity' | 'guide' | 'settings';

interface BottomNavBarProps {
  visible: boolean;
  activeTab: NavTabId;
  activityCount: number;
  onSelectRecord: () => void;
  onSelectRoute: () => void;
  onSelectActivity: () => void;
  onSelectGuide: () => void;
  onSelectSettings: () => void;
}

function BottomNavBarBase({
  visible,
  activeTab,
  activityCount,
  onSelectRecord,
  onSelectRoute,
  onSelectActivity,
  onSelectGuide,
  onSelectSettings,
}: BottomNavBarProps) {
  const { tr } = useI18n();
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
        <span>{tr('Record', 'Rekam')}</span>
      </button>

      <button
        type="button"
        className="bottom-nav-item"
        aria-current={activeTab === 'route' ? 'page' : undefined}
        onClick={onSelectRoute}
      >
        <i className="ri-route-line" aria-hidden="true" />
        <span>{tr('Route', 'Rute')}</span>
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
        <span>{tr('Activity', 'Aktivitas')}</span>
      </button>

      <button
        type="button"
        className="bottom-nav-item"
        aria-current={activeTab === 'guide' ? 'page' : undefined}
        onClick={onSelectGuide}
      >
        <i className="ri-book-open-line" aria-hidden="true" />
        <span>{tr('Guide', 'Panduan')}</span>
      </button>

      <button
        type="button"
        className="bottom-nav-item"
        aria-current={activeTab === 'settings' ? 'page' : undefined}
        onClick={onSelectSettings}
      >
        <i className="ri-settings-3-line" aria-hidden="true" />
        <span>{tr('Settings', 'Pengaturan')}</span>
      </button>
    </nav>
  );
}

export const BottomNavBar = memo(BottomNavBarBase);
