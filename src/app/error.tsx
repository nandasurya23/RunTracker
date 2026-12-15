'use client';

import { useEffect, useState } from 'react';
import { BrandLogo } from '@/components/BrandLogo';

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function AppErrorBoundary({ error, reset }: ErrorPageProps) {
  const [isId, setIsId] = useState(true);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('paceline_ui_lang');
      if (saved === 'en') setIsId(false);
      else if (saved === 'id') setIsId(true);
      else {
        const nav = (navigator.language || '').toLowerCase();
        setIsId(nav.startsWith('id') || nav.startsWith('ms'));
      }
    } catch {
      // ignore storage access errors
    }
    // Keep console diagnostic minimal in production without leaking sensitive data
    if (process.env.NODE_ENV !== 'production') {
      console.error('PACELINE boundary caught:', error);
    }
  }, [error]);

  return (
    <main className="app-shell error-fallback-shell">
      <div className="error-fallback-content">
        <BrandLogo size={40} showWordmark />
        <h1 className="sheet-title">{isId ? 'Terjadi kesalahan' : 'Something went wrong'}</h1>
        <p className="sheet-subtitle">
          {isId
            ? 'Data latihanmu tetap tersimpan aman di perangkat ini. Ketuk di bawah untuk memulihkan tampilan.'
            : 'Your recorded workouts are safely stored locally on this device. Tap below to recover the tracker.'}
        </p>
        <div className="dialog-actions">
          <button type="button" className="btn btn-primary btn-compact" onClick={reset}>
            {isId ? 'Coba Pulihkan' : 'Try Again'}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-compact"
            onClick={() => window.location.reload()}
          >
            {isId ? 'Muat Ulang Halaman' : 'Full Page Reload'}
          </button>
        </div>
      </div>
    </main>
  );
}
