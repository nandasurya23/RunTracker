import type { SavedActivityRecord } from '@/engines/workout-manager';

export interface ShoeRecord {
  id: string;
  name: string;
  maxKm: number;
  initialKm: number;
  retired?: boolean;
}

export interface ShoeMileageSummary {
  shoe: ShoeRecord;
  loggedKm: number;
  totalKm: number;
  pct: number;
  runCount: number;
  status: 'ok' | 'warn' | 'replace';
}

const SHOES_STORAGE_KEY = 'paceline_shoes_v1';

export function sanitizeShoeName(raw: string): string {
  return String(raw || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

export function loadShoes(): ShoeRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SHOES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s): s is ShoeRecord => Boolean(s && typeof s.id === 'string' && typeof s.name === 'string'))
      .map((s) => ({
        id: s.id,
        name: sanitizeShoeName(s.name),
        maxKm: Number.isFinite(Number(s.maxKm)) ? Math.max(100, Math.min(2000, Math.round(Number(s.maxKm)))) : 600,
        initialKm: Number.isFinite(Number(s.initialKm)) ? Math.max(0, Math.min(2000, Math.round(Number(s.initialKm)))) : 0,
        retired: Boolean(s.retired),
      }))
      .filter((s) => s.name.length > 0);
  } catch {
    return [];
  }
}

export function saveShoes(shoes: ReadonlyArray<ShoeRecord>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SHOES_STORAGE_KEY, JSON.stringify(shoes));
  } catch {
    // Ignore restricted storage errors
  }
}

export function createShoeRecord(name: string, maxKm = 600, initialKm = 0): ShoeRecord | null {
  const clean = sanitizeShoeName(name);
  if (!clean) return null;
  const safeMax = Number.isFinite(maxKm) ? Math.max(100, Math.min(2000, Math.round(maxKm))) : 600;
  const safeInit = Number.isFinite(initialKm) ? Math.max(0, Math.min(2000, Math.round(initialKm))) : 0;
  return {
    id: `shoe_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
    name: clean,
    maxKm: safeMax,
    initialKm: safeInit,
    retired: false,
  };
}

export function computeShoeMileage(
  shoes: ReadonlyArray<ShoeRecord>,
  activities: ReadonlyArray<Pick<SavedActivityRecord, 'shoeId' | 'distanceMeters'>>
): ShoeMileageSummary[] {
  const distByShoe = new Map<string, { meters: number; count: number }>();
  for (const act of activities) {
    if (!act.shoeId) continue;
    const prev = distByShoe.get(act.shoeId) || { meters: 0, count: 0 };
    prev.meters += Math.max(0, act.distanceMeters || 0);
    prev.count += 1;
    distByShoe.set(act.shoeId, prev);
  }

  return shoes.map((shoe) => {
    const rec = distByShoe.get(shoe.id);
    const loggedKm = (rec?.meters || 0) / 1000;
    const totalKm = Math.round((shoe.initialKm + loggedKm) * 10) / 10;
    const pct = shoe.maxKm > 0 ? Math.min(100, Math.round((totalKm / shoe.maxKm) * 100)) : 0;
    const status: ShoeMileageSummary['status'] =
      totalKm >= shoe.maxKm ? 'replace' : pct >= 85 ? 'warn' : 'ok';
    return {
      shoe,
      loggedKm: Math.round(loggedKm * 10) / 10,
      totalKm,
      pct,
      runCount: rec?.count || 0,
      status,
    };
  });
}
