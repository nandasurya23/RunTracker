'use client';

import { useEffect } from 'react';
import { BrandLogo } from '@/components/BrandLogo';

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function AppErrorBoundary({ error, reset }: ErrorPageProps) {
  useEffect(() => {
    // Keep console diagnostic minimal in production without leaking sensitive data
    if (process.env.NODE_ENV !== 'production') {
      console.error('PACELINE boundary caught:', error);
    }
  }, [error]);

  return (
    <main className="app-shell error-fallback-shell">
      <div className="error-fallback-content">
        <BrandLogo size={40} showWordmark />
        <h1 className="sheet-title">Something went wrong</h1>
        <p className="sheet-subtitle">
          Your recorded workouts are safely stored locally on this device. Tap below to reload the
          tracker.
        </p>
        <div className="dialog-actions">
          <button type="button" className="btn btn-primary btn-compact" onClick={reset}>
            Try Again
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-compact"
            onClick={() => window.location.reload()}
          >
            Reload App
          </button>
        </div>
      </div>
    </main>
  );
}
