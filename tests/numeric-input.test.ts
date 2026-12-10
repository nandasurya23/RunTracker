import { describe, expect, it } from 'vitest';
import {
  clampNumber,
  commitNumericText,
  formatNumericValue,
  parseLiveNumericText,
  sanitizeNumericText,
  stepNumericValue,
} from '@/lib/numeric-input';

describe('numeric-input strict sanitization & stepper math', () => {
  it('strips negative signs, letters, symbols, and emoji in integer mode', () => {
    expect(sanitizeNumericText('-12', false)).toBe('12');
    expect(sanitizeNumericText('+5e3abc🏃‍♂️🔥!', false)).toBe('53');
    expect(sanitizeNumericText('12.5', false)).toBe('125');
    expect(sanitizeNumericText('hello 😀', false)).toBe('');
  });

  it('allows only digits and at most one decimal point in decimal mode', () => {
    expect(sanitizeNumericText('-5.5km🏃', true)).toBe('5.5');
    expect(sanitizeNumericText('2,5', true)).toBe('2.5');
    expect(sanitizeNumericText('1.2.3.4', true)).toBe('1.23');
    expect(sanitizeNumericText('abc-+=🔥', true)).toBe('');
  });

  it('steps cleanly within bounds and never goes negative', () => {
    expect(stepNumericValue(0, -1, 0, 60, false)).toBe(0);
    expect(stepNumericValue(0, -5, -10, 60, false)).toBe(0);
    expect(stepNumericValue(59, 5, 0, 59, false)).toBe(59);
    expect(stepNumericValue(0.5, -0.5, 0.5, 100, true)).toBe(0.5);
    expect(stepNumericValue(1.5, 0.5, 0.5, 100, true)).toBe(2);
    expect(clampNumber(-50, 0, 100)).toBe(0);
    expect(formatNumericValue(2.5, true)).toBe('2.5');
    expect(formatNumericValue(2.0, true)).toBe('2');
  });

  it('allows typing multi-digit prefixes without mid-typing clamping and clamps on commit', () => {
    // e.g. Tempo block min=5, max=90: typing "1" toward "15" must NOT clamp to 5 live
    expect(parseLiveNumericText('1', 5, 90, false)).toBeNull();
    expect(parseLiveNumericText('15', 5, 90, false)).toBe(15);
    expect(parseLiveNumericText('120', 5, 90, false)).toBeNull();
    expect(parseLiveNumericText('', 5, 90, false)).toBeNull();

    // On blur/Enter commit, out-of-range or empty inputs clamp safely
    expect(commitNumericText('1', 5, 90, false)).toBe(5);
    expect(commitNumericText('15', 5, 90, false)).toBe(15);
    expect(commitNumericText('120', 5, 90, false)).toBe(90);
    expect(commitNumericText('', 5, 90, false)).toBe(5);
    expect(commitNumericText('0.2', 0.5, 100, true)).toBe(0.5);
    expect(commitNumericText('2.5', 0.5, 100, true)).toBe(2.5);
  });
});
