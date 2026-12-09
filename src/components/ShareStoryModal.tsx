'use client';

import { useEffect, useRef, useState } from 'react';
import {
  exportStoryCanvasBlob,
  renderStoryCardCanvas,
  shareOrDownloadStoryBlob,
  type StoryCardData,
  type StoryCardTheme,
} from '@/lib/story-card';

interface ShareStoryModalProps {
  open: boolean;
  data: StoryCardData;
  defaultTheme: 'dark' | 'light';
  onClose: () => void;
}

export function ShareStoryModal({
  open,
  data,
  defaultTheme,
  onClose,
}: ShareStoryModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [theme, setTheme] = useState<StoryCardTheme>(defaultTheme);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTheme(defaultTheme);
    setStatusMsg(null);
  }, [open, defaultTheme]);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    renderStoryCardCanvas(canvasRef.current, data, theme);
  }, [open, data, theme]);

  if (!open) return null;

  const buildFilename = () => {
    const stamp = new Date(data.startedAtMs || Date.now())
      .toISOString()
      .replace(/[:.]/g, '-')
      .slice(0, 19);
    const suffix = theme === 'transparent' ? 'sticker' : 'story';
    return `runtracker-${suffix}-${stamp}.png`;
  };

  const handleExport = async (preferNativeShare: boolean) => {
    if (busy || !canvasRef.current) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const blob = await exportStoryCanvasBlob(canvasRef.current);
      if (!blob) {
        setStatusMsg('Could not generate image on this browser.');
        return;
      }
      const outcome = await shareOrDownloadStoryBlob(
        blob,
        buildFilename(),
        preferNativeShare
      );
      if (outcome === 'shared') {
        setStatusMsg('Shared successfully.');
      } else if (outcome === 'downloaded') {
        setStatusMsg('PNG saved to your device.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="center-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-story-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="center-modal-card story-modal-card">
        <div className="sheet-header">
          <h2 id="share-story-title" className="sheet-title">
            Share Story Card
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close share preview"
            disabled={busy}
            onClick={onClose}
          >
            <i className="ri-close-line" aria-hidden="true" />
          </button>
        </div>

        <div className="segmented-tabs story-theme-tabs">
          <button
            type="button"
            className="tab-chip"
            aria-pressed={theme === 'dark'}
            onClick={() => setTheme('dark')}
          >
            Dark Story
          </button>
          <button
            type="button"
            className="tab-chip"
            aria-pressed={theme === 'light'}
            onClick={() => setTheme('light')}
          >
            Light Story
          </button>
          <button
            type="button"
            className="tab-chip"
            aria-pressed={theme === 'transparent'}
            onClick={() => setTheme('transparent')}
          >
            Transparent PNG
          </button>
        </div>

        <div
          className={`story-preview-frame${theme === 'transparent' ? ' story-preview-checker' : ''}`}
        >
          <canvas ref={canvasRef} className="story-preview-canvas" />
        </div>

        {statusMsg && <p className="setting-desc story-status-msg">{statusMsg}</p>}

        <div className="controls-row controls-split">
          <button
            type="button"
            className="btn btn-primary btn-compact"
            disabled={busy}
            onClick={() => void handleExport(true)}
          >
            <i className="ri-share-forward-line" aria-hidden="true" />
            <span>{busy ? 'Exporting...' : 'Share Story'}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-compact"
            disabled={busy}
            onClick={() => void handleExport(false)}
          >
            <i className="ri-download-2-line" aria-hidden="true" />
            <span>Save PNG</span>
          </button>
        </div>
      </div>
    </div>
  );
}
