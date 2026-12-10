'use client';

import { useEffect, useRef, useState } from 'react';
import {
  commitNumericText,
  formatNumericValue,
  parseLiveNumericText,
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
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) {
      setText(formatNumericValue(value, allowDecimal));
    }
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
    const liveVal = parseLiveNumericText(clean, safeMin, max, allowDecimal);
    if (liveVal !== null) {
      onChange(liveVal);
    }
  };

  const commitCurrentText = () => {
    const clamped = commitNumericText(text, safeMin, max, allowDecimal);
    onChange(clamped);
    setText(formatNumericValue(clamped, allowDecimal));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Enter') {
      commitCurrentText();
      return;
    }
    const allowedNav = [
      'Backspace',
      'Delete',
      'Tab',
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

  const handleFocus = () => {
    focusedRef.current = true;
  };

  const handleBlur = () => {
    focusedRef.current = false;
    commitCurrentText();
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
        onFocus={handleFocus}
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
