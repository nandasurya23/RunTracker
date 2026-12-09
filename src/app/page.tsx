import { RecordingShell } from '@/components/RecordingShell';
import { ServiceWorkerRegister } from '@/components/DialogsAndOverlays';
import { LanguageProvider } from '@/lib/i18n';

/**
 * Rendering boundary:
 * - SSG (Static Site Generation): This page shell is statically prerendered at build time
 *   so the app loads instantly and works offline via the Service Worker cache.
 * - CSR (Client-Side Rendering): All interactive GPS, IndexedDB, Canvas, Audio, and
 *   Wake Lock runtime logic lives strictly inside 'use client' components below.
 * - SSR / SSE: Intentionally unused on this offline-first route (no backend server).
 */
export const dynamic = 'force-static';

export default function HomePage() {
  return (
    <LanguageProvider>
      <ServiceWorkerRegister />
      <RecordingShell />
    </LanguageProvider>
  );
}
