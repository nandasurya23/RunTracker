'use client';

export const BRAND_NAME = 'PACELINE';

interface BrandLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

export function BrandLogo({
  size = 24,
  showWordmark = false,
  className = '',
}: BrandLogoProps) {
  return (
    <span className={`brand-logo${className ? ` ${className}` : ''}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 512 512"
        className="brand-logo-mark"
        aria-hidden="true"
      >
        <rect width="512" height="512" rx="116" fill="#0b0d10" />
        <rect
          x="20"
          y="20"
          width="472"
          height="472"
          rx="98"
          fill="none"
          stroke="#1f2937"
          strokeWidth="12"
        />
        <path
          d="M84 368 L428 368"
          fill="none"
          stroke="#1e293b"
          strokeWidth="16"
          strokeLinecap="round"
        />
        <path
          d="M112 368 L178 268 L244 312 L340 156 L396 196"
          fill="none"
          stroke="#00dc82"
          strokeWidth="44"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="112" cy="368" r="26" fill="#f8fafc" />
        <circle cx="396" cy="196" r="46" fill="#00dc82" fillOpacity="0.24" />
        <circle cx="396" cy="196" r="28" fill="#00dc82" stroke="#f8fafc" strokeWidth="10" />
      </svg>
      {showWordmark && <span className="brand-wordmark">{BRAND_NAME}</span>}
    </span>
  );
}
