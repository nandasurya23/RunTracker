import { describe, expect, it } from 'vitest';
import {
  clampNumber,
  formatNumericValue,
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
});
