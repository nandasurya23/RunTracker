'use client';

import { useEffect, useState } from 'react';
import {
  clampNumber,
  formatNumericValue,
  sanitizeNumericText,
  stepNumericValue,
} from '@/lib/numeric-input';

export interface NumericStepperInputProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  allowDecimal?: boolean;
  ariaLabel: string;
  compact?: boolean;
  onChange: (nextValue: number) => void;
}

/**
 * Custom digit-only numeric input with explicit - / + buttons.
 * Uses type="text" (never HTML type="number" or native stepUp/stepDown) so
 * negative signs, letters, symbols, and emoji can never be entered.
 */
export function NumericStepperInput({
  value,
  min,
  max,
  step = 1,
  allowDecimal = false,
  ariaLabel,
  compact = false,
  onChange,
}: NumericStepperInputProps) {
  const safeMin = Math.max(0, min);
  const [text, setText] = useState(() => formatNumericValue(value, allowDecimal));

  useEffect(() => {
    setText(formatNumericValue(value, allowDecimal));
  }, [value, allowDecimal]);

  const handleDecrement = () => {
    const next = stepNumericValue(value, -step, safeMin, max, allowDecimal);
    onChange(next);
    setText(formatNumericValue(next, allowDecimal));
  };

  const handleIncrement = () => {
    const next = stepNumericValue(value, step, safeMin, max, allowDecimal);
    onChange(next);
    setText(formatNumericValue(next, allowDecimal));
  };

  const handleTextChange = (raw: string) => {
    const clean = sanitizeNumericText(raw, allowDecimal);
    setText(clean);
    if (clean === '' || clean === '.') return;
    const parsed = allowDecimal ? parseFloat(clean) : parseInt(clean, 10);
    if (!Number.isFinite(parsed)) return;
    const clamped = clampNumber(parsed, safeMin, max);
    onChange(clamped);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const allowedNav = [
      'Backspace',
      'Delete',
      'Tab',
      'Enter',
      'Escape',
      'ArrowLeft',
      'ArrowRight',
      'Home',
      'End',
    ];
    if (allowedNav.includes(e.key)) return;
    if (allowDecimal && (e.key === '.' || e.key === ',')) {
      if (text.includes('.')) e.preventDefault();
      return;
    }
    if (!/^[0-9]$/.test(e.key)) {
      e.preventDefault();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text');
    handleTextChange(pasted);
  };

  const handleBlur = () => {
    const parsed = allowDecimal ? parseFloat(text) : parseInt(text, 10);
    const clamped = clampNumber(Number.isFinite(parsed) ? parsed : safeMin, safeMin, max);
    onChange(clamped);
    setText(formatNumericValue(clamped, allowDecimal));
  };

  return (
    <div className={`num-stepper${compact ? ' num-stepper-compact' : ''}`}>
      <button
        type="button"
        className="num-stepper-btn"
        aria-label={`Decrease ${ariaLabel}`}
        disabled={value <= safeMin}
        onClick={handleDecrement}
      >
        <i className="ri-subtract-line" aria-hidden="true" />
      </button>
      <input
        type="text"
        inputMode={allowDecimal ? 'decimal' : 'numeric'}
        autoComplete="off"
        spellCheck={false}
        className="num-stepper-field tabular-nums"
        aria-label={ariaLabel}
        value={text}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onChange={(e) => handleTextChange(e.target.value)}
        onBlur={handleBlur}
      />
      <button
        type="button"
        className="num-stepper-btn"
        aria-label={`Increase ${ariaLabel}`}
        disabled={value >= max}
        onClick={handleIncrement}
      >
        <i className="ri-add-line" aria-hidden="true" />
      </button>
    </div>
  );
}
