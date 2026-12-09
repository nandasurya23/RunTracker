export type PhotoToneMode = 'auto' | 'dark' | 'light';

export interface PhotoToneSample {
  /** Perceptual luminance 0..255 */
  luminance: number;
  /** Average RGB 0..255 */
  r: number;
  g: number;
  b: number;
}

export interface AdaptiveStoryPalette {
  isLight: boolean;
  detectedTone: 'bright' | 'dark' | null;
  primaryText: string;
  secondaryText: string;
  mutedText: string;
  accent: string;
  surfaceGlass: string;
  surfaceBadge: string;
  hairline: string;
  scrimRgb: string;
  polaroidBackdrop: string;
  polaroidPaper: string;
  polaroidInk: string;
  polaroidSub: string;
  routeTheme: 'light' | 'dark';
}

export function analyzePhotoTone(img: HTMLImageElement): PhotoToneSample | null {
  if (typeof document === 'undefined' || !img.naturalWidth || !img.naturalHeight) return null;
  try {
    const size = 32;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let lumSum = 0;
    const pixels = size * size;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      rSum += r;
      gSum += g;
      bSum += b;
      lumSum += 0.299 * r + 0.587 * g + 0.114 * b;
    }
    return {
      luminance: Math.round(lumSum / pixels),
      r: Math.round(rSum / pixels),
      g: Math.round(gSum / pixels),
      b: Math.round(bSum / pixels),
    };
  } catch {
    return null;
  }
}

export function resolveStoryPalette(
  sample: PhotoToneSample | null,
  toneMode: PhotoToneMode = 'auto',
  defaultLight = false
): AdaptiveStoryPalette {
  const detectedTone: 'bright' | 'dark' | null = sample
    ? sample.luminance >= 142
      ? 'bright'
      : 'dark'
    : null;

  const isLight =
    toneMode === 'light'
      ? true
      : toneMode === 'dark'
        ? false
        : detectedTone !== null
          ? detectedTone === 'bright'
          : defaultLight;

  // Blend photo's ambient RGB gently into surfaces for organic cohesion
  const tr = sample ? Math.round(sample.r * 0.22) : 12;
  const tg = sample ? Math.round(sample.g * 0.22) : 16;
  const tb = sample ? Math.round(sample.b * 0.22) : 24;

  const lightR = sample ? Math.min(255, Math.round(236 + sample.r * 0.07)) : 246;
  const lightG = sample ? Math.min(255, Math.round(238 + sample.g * 0.07)) : 248;
  const lightB = sample ? Math.min(255, Math.round(242 + sample.b * 0.07)) : 251;

  if (isLight) {
    return {
      isLight: true,
      detectedTone,
      primaryText: '#0b0d10',
      secondaryText: 'rgba(15, 23, 42, 0.76)',
      mutedText: 'rgba(15, 23, 42, 0.56)',
      accent: '#047857',
      surfaceGlass: `rgba(${lightR}, ${lightG}, ${lightB}, 0.84)`,
      surfaceBadge: `rgba(${lightR}, ${lightG}, ${lightB}, 0.82)`,
      hairline: 'rgba(15, 23, 42, 0.14)',
      scrimRgb: `${lightR}, ${lightG}, ${lightB}`,
      polaroidBackdrop: sample
        ? `rgb(${Math.min(242, 200 + Math.round(sample.r * 0.16))}, ${Math.min(244, 204 + Math.round(sample.g * 0.16))}, ${Math.min(248, 210 + Math.round(sample.b * 0.16))})`
        : '#e8edf3',
      polaroidPaper: '#ffffff',
      polaroidInk: '#0b0d10',
      polaroidSub: '#475569',
      routeTheme: 'light',
    };
  }

  return {
    isLight: false,
    detectedTone,
    primaryText: '#f8fafc',
    secondaryText: 'rgba(248, 250, 252, 0.78)',
    mutedText: 'rgba(248, 250, 252, 0.56)',
    accent: '#00dc82',
    surfaceGlass: `rgba(${Math.min(36, 10 + tr)}, ${Math.min(42, 14 + tg)}, ${Math.min(50, 20 + tb)}, 0.78)`,
    surfaceBadge: `rgba(${Math.min(34, 8 + tr)}, ${Math.min(40, 12 + tg)}, ${Math.min(48, 18 + tb)}, 0.68)`,
    hairline: 'rgba(255, 255, 255, 0.16)',
    scrimRgb: '8, 11, 16',
    polaroidBackdrop: sample
      ? `rgb(${Math.min(46, 12 + Math.round(sample.r * 0.14))}, ${Math.min(52, 14 + Math.round(sample.g * 0.14))}, ${Math.min(60, 18 + Math.round(sample.b * 0.14))})`
      : '#14171c',
    polaroidPaper: '#f7f5f0',
    polaroidInk: '#0b0d10',
    polaroidSub: '#475569',
    routeTheme: 'dark',
  };
}
