/**
 * Strict numeric sanitization & custom stepper math.
 * Never allows negative signs, letters, symbols, or emoji.
 */

export function sanitizeNumericText(raw: string, allowDecimal: boolean): string {
  if (!raw) return '';
  if (!allowDecimal) {
    return raw.replace(/[^0-9]/g, '');
  }
  // Keep only ASCII digits and at most one decimal point (normalize comma to dot)
  const cleaned = raw.replace(/,/g, '.').replace(/[^0-9.]/g, '');
  const dotIdx = cleaned.indexOf('.');
  if (dotIdx === -1) return cleaned;
  const intPart = cleaned.slice(0, dotIdx);
  const fracPart = cleaned.slice(dotIdx + 1).replace(/\./g, '').slice(0, 2);
  return `${intPart}.${fracPart}`;
}

export function clampNumber(value: number, min: number, max: number): number {
  const safeMin = Math.max(0, min);
  if (!Number.isFinite(value)) return safeMin;
  return Math.min(max, Math.max(safeMin, value));
}

export function formatNumericValue(value: number, allowDecimal: boolean): string {
  if (!Number.isFinite(value)) return '0';
  if (!allowDecimal) return String(Math.round(value));
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function stepNumericValue(
  current: number,
  delta: number,
  min: number,
  max: number,
  allowDecimal: boolean
): number {
  const safeMin = Math.max(0, min);
  const base = Number.isFinite(current) ? current : safeMin;
  const next = allowDecimal
    ? Math.round((base + delta) * 100) / 100
    : Math.round(base + delta);
  return clampNumber(next, safeMin, max);
}
