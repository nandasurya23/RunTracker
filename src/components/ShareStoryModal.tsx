'use client';

import { useEffect, useRef, useState } from 'react';
import {
  analyzePhotoTone,
  exportStoryCanvasBlob,
  getStoryExportFormat,
  renderStoryCardCanvas,
  shareOrDownloadStoryBlob,
  type PhotoToneMode,
  type PhotoToneSample,
  type StoryCardData,
  type StoryCardTheme,
} from '@/lib/story-card';
import { useI18n } from '@/lib/i18n';

interface ShareStoryModalProps {
  open: boolean;
  defaultTheme?: StoryCardTheme;
  data: StoryCardData;
  onClose: () => void;
}

const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

const THEME_OPTIONS: ReadonlyArray<{ id: StoryCardTheme; label: string; icon: string }> = [
  { id: 'poster', label: 'Poster', icon: 'ri-layout-top-2-line' },
  { id: 'splits', label: 'Splits', icon: 'ri-bar-chart-horizontal-line' },
  { id: 'kinetic', label: 'Bold Type', icon: 'ri-font-size-2' },
  { id: 'glass', label: 'Glass', icon: 'ri-contrast-drop-2-line' },
  { id: 'polaroid', label: 'Polaroid', icon: 'ri-polaroid-line' },
  { id: 'dark', label: 'Classic', icon: 'ri-moon-clear-line' },
  { id: 'minimal', label: 'Minimal', icon: 'ri-layout-line' },
  { id: 'transparent', label: 'Sticker', icon: 'ri-sticky-note-line' },
];

export function ShareStoryModal({
  open,
  defaultTheme = 'poster',
  data,
  onClose,
}: ShareStoryModalProps) {
  const { lang, tr } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const cachedExportRef = useRef<{ blob: Blob; file: File | null; filename: string } | null>(null);
  const exportGenRef = useRef(0);
  const [theme, setTheme] = useState<StoryCardTheme>(
    defaultTheme === 'light' ? 'polaroid' : defaultTheme
  );
  const [toneMode, setToneMode] = useState<PhotoToneMode>('auto');
  const [bgImg, setBgImg] = useState<HTMLImageElement | null>(null);
  const [photoSample, setPhotoSample] = useState<PhotoToneSample | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const buildFilename = (ext: 'png' | 'jpg') => {
    const stamp = new Date(data.startedAtMs || Date.now())
      .toISOString()
      .replace(/[:.]/g, '-')
      .slice(0, 19);
    return `paceline-${theme === 'transparent' ? 'sticker' : theme}-${stamp}.${ext}`;
  };

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    const canvas = canvasRef.current;
    renderStoryCardCanvas(canvas, { ...data, lang }, theme, bgImg, toneMode, photoSample);

    // Pre-generate Blob/File after render so tapping Share invokes navigator.share() synchronously
    // within the active iOS Safari user gesture without awaiting canvas.toBlob().
    cachedExportRef.current = null;
    const gen = ++exportGenRef.current;
    const { mimeType, ext, quality } = getStoryExportFormat(theme);
    const filename = buildFilename(ext);
    const timer = window.setTimeout(() => {
      void exportStoryCanvasBlob(canvas, { mimeType, quality }).then((blob) => {
        if (!blob || gen !== exportGenRef.current) return;
        const file =
          typeof File !== 'undefined'
            ? new File([blob], filename, { type: blob.type || mimeType })
            : null;
        cachedExportRef.current = { blob, file, filename };
      });
    }, 120);

    return () => {
      window.clearTimeout(timer);
    };
  }, [open, data, lang, theme, bgImg, toneMode, photoSample]);

  useEffect(() => {
    if (!open) {
      exportGenRef.current += 1;
      cachedExportRef.current = null;
      setBgImg(null);
      setPhotoSample(null);
      setToneMode('auto');
      setStatusMsg(null);
    }
  }, [open]);

  if (!open) return null;

  const handlePhotoSelected = (file: File) => {
    setStatusMsg(null);
    if (file.size > MAX_PHOTO_BYTES) {
      setStatusMsg(tr('Photo is too large (max 15 MB).', 'Ukuran foto terlalu besar (maks 15 MB).'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      setBgImg(img);
      setPhotoSample(analyzePhotoTone(img));
      setToneMode('auto');
      if (theme === 'transparent') setTheme('glass');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setStatusMsg(tr('Could not load selected photo.', 'Gagal memuat foto yang dipilih.'));
    };
    img.src = url;
  };

  const handleExport = async (preferNativeShare: boolean) => {
    if (busy || !canvasRef.current) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const cached = cachedExportRef.current;
      let outcome: 'shared' | 'downloaded' | 'cancelled';
      if (cached) {
        outcome = await shareOrDownloadStoryBlob(
          cached.file ?? cached.blob,
          cached.filename,
          preferNativeShare
        );
      } else {
        const { mimeType, ext, quality } = getStoryExportFormat(theme);
        const filename = buildFilename(ext);
        const blob = await exportStoryCanvasBlob(canvasRef.current, { mimeType, quality });
        if (!blob) {
          setStatusMsg(tr('Could not create image on this browser.', 'Gagal membuat gambar di browser ini.'));
          return;
        }
        const file =
          typeof File !== 'undefined'
            ? new File([blob], filename, { type: blob.type || mimeType })
            : null;
        cachedExportRef.current = { blob, file, filename };
        outcome = await shareOrDownloadStoryBlob(file ?? blob, filename, preferNativeShare);
      }

      if (outcome === 'shared') {
        setStatusMsg(tr('Shared successfully.', 'Berhasil dibagikan.'));
      } else if (outcome === 'downloaded') {
        setStatusMsg(
          preferNativeShare
            ? tr(
                'Direct share is unavailable here — image saved to your phone.',
                'Berbagi langsung tidak didukung di sini — gambar otomatis tersimpan di HP kamu.'
              )
            : tr('Image saved to your phone.', 'Gambar tersimpan di HP kamu.')
        );
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="bottom-sheet-backdrop story-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-story-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bottom-sheet-card bottom-sheet-tall story-sheet-card">
        <div className="sheet-grabber" aria-hidden="true" />

        <div className="sheet-header">
          <h2 id="share-story-title" className="sheet-title">
            {tr('Share Story', 'Bagikan Story')}
          </h2>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label={tr('Close share story', 'Tutup bagikan story')}
            onClick={onClose}
          >
            <i className="ri-close-line" aria-hidden="true" />
          </button>
        </div>

        <div className="story-sheet-body">
          <div
            className={`story-preview-frame${
              theme === 'transparent' ? ' story-preview-checker' : ''
            }`}
          >
            <canvas ref={canvasRef} className="story-preview-canvas" />
          </div>

          <div className="story-photo-bar">
            <button
              type="button"
              className="story-photo-btn"
              onClick={() => photoInputRef.current?.click()}
            >
              <i className="ri-image-add-line" aria-hidden="true" />
              <span>{bgImg ? tr('Change Photo', 'Ganti Foto') : tr('Add Background Photo', 'Tambah Foto')}</span>
            </button>
            {bgImg && (
              <button
                type="button"
                className="story-photo-btn story-photo-remove"
                onClick={() => {
                  setBgImg(null);
                  setPhotoSample(null);
                }}
              >
                <i className="ri-close-line" aria-hidden="true" />
                <span>{tr('Remove', 'Hapus')}</span>
              </button>
            )}
            <div className="lang-switch" role="group" aria-label="Story color tone">
              {(['auto', 'dark', 'light'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  className="lang-btn"
                  aria-pressed={toneMode === m}
                  onClick={() => setToneMode(m)}
                >
                  {m === 'auto'
                    ? photoSample
                      ? `Auto (${photoSample.luminance >= 142 ? tr('Light', 'Terang') : tr('Dark', 'Gelap')})`
                      : 'Auto'
                    : m === 'dark'
                      ? tr('Dark', 'Gelap')
                      : tr('Light', 'Terang')}
                </button>
              ))}
            </div>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handlePhotoSelected(f);
                e.target.value = '';
              }}
            />
          </div>

          <div className="story-template-strip" role="group" aria-label="Story template">
            {THEME_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="story-template-pill"
                aria-pressed={theme === opt.id}
                onClick={() => setTheme(opt.id)}
              >
                <i className={opt.icon} aria-hidden="true" />
                <span>{opt.label}</span>
              </button>
            ))}
          </div>

          {statusMsg && <p className="setting-desc story-status-msg">{statusMsg}</p>}
        </div>

        <div className="dialog-actions">
          <button
            type="button"
            className="btn btn-secondary btn-compact"
            disabled={busy}
            onClick={() => void handleExport(false)}
          >
            <i className="ri-download-2-line" aria-hidden="true" />
            <span>{tr('Save Image', 'Simpan Gambar')}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary btn-compact"
            disabled={busy}
            onClick={() => void handleExport(true)}
          >
            <i className="ri-share-forward-line" aria-hidden="true" />
            <span>{busy ? tr('Preparing...', 'Menyiapkan...') : tr('Share Story', 'Bagikan')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
