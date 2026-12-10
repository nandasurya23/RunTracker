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
  return String(rounded);
}

/**
 * Parses an edited input string on commit (blur / Enter), clamping safely to [min, max].
 * Falls back to safeMin when empty or invalid.
 */
export function commitNumericText(
  raw: string,
  min: number,
  max: number,
  allowDecimal: boolean
): number {
  const safeMin = Math.max(0, min);
  const clean = sanitizeNumericText(raw, allowDecimal);
  if (clean === '' || clean === '.') return safeMin;
  const parsed = allowDecimal ? parseFloat(clean) : parseInt(clean, 10);
  return clampNumber(Number.isFinite(parsed) ? parsed : safeMin, safeMin, max);
}

/**
 * Evaluates an in-progress keystroke without forcing mid-typing values up to min.
 * Returns a number only when the sanitized text is already within [safeMin, max];
 * returns null while the user is still typing a prefix (e.g. "1" toward "15" when min=5).
 */
export function parseLiveNumericText(
  clean: string,
  min: number,
  max: number,
  allowDecimal: boolean
): number | null {
  if (clean === '' || clean === '.') return null;
  const safeMin = Math.max(0, min);
  const parsed = allowDecimal ? parseFloat(clean) : parseInt(clean, 10);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < safeMin || parsed > max) return null;
  return parsed;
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
