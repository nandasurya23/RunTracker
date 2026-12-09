'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { WorkoutManager, type WorkoutSnapshot } from '@/engines/workout-manager';

export type { WorkoutSnapshot };

let singletonManager: WorkoutManager | null = null;
let initialized = false;
let cachedSnapshot: WorkoutSnapshot | null = null;
const storeListeners = new Set<() => void>();

function ensureSingleton(): WorkoutManager | null {
  if (typeof window === 'undefined') return null;
  if (!singletonManager) {
    singletonManager = new WorkoutManager();
    singletonManager.subscribe((nextSnap) => {
      cachedSnapshot = nextSnap;
      storeListeners.forEach((listener) => listener());
    });
  }
  return singletonManager;
}

export function getWorkoutManager(): WorkoutManager | null {
  return ensureSingleton();
}

function subscribeStore(onStoreChange: () => void): () => void {
  ensureSingleton();
  storeListeners.add(onStoreChange);
  return () => {
    storeListeners.delete(onStoreChange);
  };
}

function getClientSnapshot(): WorkoutSnapshot | null {
  if (!cachedSnapshot && typeof window !== 'undefined') {
    const mgr = ensureSingleton();
    if (mgr && !cachedSnapshot) {
      cachedSnapshot = mgr.getSnapshot();
    }
  }
  return cachedSnapshot;
}

function getServerSnapshot(): WorkoutSnapshot | null {
  return null;
}

export function useWorkout(): {
  snap: WorkoutSnapshot | null;
  manager: WorkoutManager | null;
} {
  const snap = useSyncExternalStore(subscribeStore, getClientSnapshot, getServerSnapshot);
  const manager = typeof window !== 'undefined' ? ensureSingleton() : null;

  useEffect(() => {
    const mgr = ensureSingleton();
    if (!mgr || initialized) return;
    initialized = true;
    void mgr.init();
  }, []);

  return { snap, manager };
}
