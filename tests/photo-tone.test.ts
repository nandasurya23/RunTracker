import { describe, expect, it } from 'vitest';
import { resolveStoryPalette } from '@/lib/photo-tone';

describe('photo-tone adaptive palette', () => {
  it('switches to light palette automatically for bright photos', () => {
    const bright = resolveStoryPalette({ luminance: 195, r: 210, g: 205, b: 190 }, 'auto');
    expect(bright.isLight).toBe(true);
    expect(bright.detectedTone).toBe('bright');
    expect(bright.primaryText).toBe('#0b0d10');
    expect(bright.routeTheme).toBe('light');
  });

  it('switches to dark palette automatically for dark photos and respects manual override', () => {
    const dark = resolveStoryPalette({ luminance: 54, r: 30, g: 50, b: 80 }, 'auto');
    expect(dark.isLight).toBe(false);
    expect(dark.detectedTone).toBe('dark');
    expect(dark.primaryText).toBe('#f8fafc');
    expect(dark.routeTheme).toBe('dark');

    const forcedLight = resolveStoryPalette({ luminance: 54, r: 30, g: 50, b: 80 }, 'light');
    expect(forcedLight.isLight).toBe(true);

    const forcedDark = resolveStoryPalette({ luminance: 210, r: 220, g: 220, b: 220 }, 'dark');
    expect(forcedDark.isLight).toBe(false);
  });
});
