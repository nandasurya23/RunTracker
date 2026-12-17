'use client';

import { useEffect } from 'react';

export function ShortRouteRedirect({ targetHref }: { targetHref: string }) {
  useEffect(() => {
    // Only allow safe same-origin relative redirect paths
    if (targetHref.startsWith('/?r=')) {
      window.location.replace(targetHref);
    }
  }, [targetHref]);

  return null;
}
