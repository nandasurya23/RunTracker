'use client';

import { BrandLogo } from '@/components/BrandLogo';

interface AppSplashScreenProps {
  label?: string;
}

export function AppSplashScreen({ label = 'Loading PACELINE' }: AppSplashScreenProps) {
  return (
    <div className="app-splash-screen" role="status" aria-live="polite" aria-label={label}>
      <div className="app-splash-logo-wrap">
        <BrandLogo size={76} />
      </div>
      <div className="app-splash-spinner" aria-hidden="true" />
    </div>
  );
}
