'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { WorkoutManager, WorkoutSnapshot } from '@/engines/workout-manager';
import {
  MAX_BACKUP_BYTES,
  downloadBackupJson,
  parseAndValidateBackupJson,
} from '@/lib/backup-manager';
import { loadShoes, saveShoes } from '@/lib/shoe-tracker';
import { loadSavedCustomRoutes, saveCustomRoute } from '@/lib/route-builder-codec';
import { loadSavedCustomWorkouts, saveCustomWorkoutsList } from '@/lib/custom-workouts';
import { loadTrainingPlan, saveTrainingPlan } from '@/lib/training-plan';
import {
  disconnectStrava,
  fetchStravaStatus,
  getStravaConnectUrl,
  type StravaConnectionStatus,
} from '@/lib/strava-sync';
import { useI18n } from '@/lib/i18n';

interface SettingsDisplayTabProps {
  snap: WorkoutSnapshot;
  manager: WorkoutManager;
}

export function SettingsDisplayTab({ snap, manager }: SettingsDisplayTabProps) {
  const { lang, setLang, tr } = useI18n();
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [pendingRestoreFile, setPendingRestoreFile] = useState<File | null>(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [diagTapCount, setDiagTapCount] = useState(0);
  const [stravaStatus, setStravaStatus] = useState<StravaConnectionStatus | null>(null);
  const [stravaBusy, setStravaBusy] = useState(false);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const uiPrefs = snap.uiPreferences;

  useEffect(() => {
    let cancelled = false;
    void fetchStravaStatus().then((status) => {
      if (!cancelled) setStravaStatus(status);
    });
    return () => {
      cancelled = true;
    };
  }, [snap.isOnline]);

  const handleRestoreFile = (file: File) => {
    setBackupMsg(null);
    if (file.size > MAX_BACKUP_BYTES) {
      setBackupMsg(tr('Backup file too large (max 15 MB).', 'File cadangan terlalu besar (maks 15 MB).'));
      return;
    }
    file
      .text()
      .then(async (text) => {
        const res = parseAndValidateBackupJson(text);
        if (!res.ok || !res.activities) {
          setBackupMsg(res.error || tr('Invalid backup file.', 'File cadangan tidak valid.'));
          return;
        }
        const restored = await manager.restoreActivitiesFromBackup(res.activities);
        if (restored === 0 && res.activities.length > 0) {
          setBackupMsg(
            tr(
              'Could not save restored activities (local storage unavailable or full).',
              'Gagal menyimpan aktivitas (penyimpanan lokal penuh atau tidak tersedia).'
            )
          );
          return;
        }
        if (Array.isArray(res.shoes) && res.shoes.length > 0) {
          const existing = loadShoes();
          const byId = new Map(existing.map((s) => [s.id, s]));
          for (const sh of res.shoes) byId.set(sh.id, sh);
          saveShoes(Array.from(byId.values()));
        }
        if (Array.isArray(res.customRoutes) && res.customRoutes.length > 0) {
          const existingRoutes = loadSavedCustomRoutes();
          const existingIds = new Set(existingRoutes.map((r) => r.id));
          for (const rt of res.customRoutes) {
            if (!existingIds.has(rt.id) && Array.isArray(rt.points) && rt.points.length >= 2) {
              saveCustomRoute(rt.name, rt.points);
            }
          }
        }
        if (Array.isArray(res.savedWorkouts) && res.savedWorkouts.length > 0) {
          const existingWks = loadSavedCustomWorkouts();
          const byId = new Map(existingWks.map((w) => [w.id, w]));
          for (const wk of res.savedWorkouts) byId.set(wk.id, wk);
          saveCustomWorkoutsList(Array.from(byId.values()));
        }
        if (res.trainingPlan) {
          saveTrainingPlan(res.trainingPlan);
        }
        if (res.preferences) {
          await manager.updatePreferences(res.preferences);
        }
        const skippedNote =
          res.skippedCount && res.skippedCount > 0
            ? ` (${res.skippedCount} ${tr('invalid skipped', 'tidak valid dilewati')})`
            : '';
        setBackupMsg(
          tr(
            `Restored ${restored} ${restored === 1 ? 'activity' : 'activities'}${skippedNote}.`,
            `${restored} aktivitas berhasil dipulihkan${skippedNote}.`
          )
        );
      })
      .catch(() => setBackupMsg(tr('Could not read backup file.', 'Gagal membaca file cadangan.')));
  };

  return (
    <>
      <div className="settings-group">
        <p className="settings-group-label">{tr('Language', 'Bahasa')}</p>
        <div className="settings-list-group">
          <div className="setting-item-block">
            <div className="setting-copy">
              <div className="setting-title">{tr('App Language', 'Bahasa Aplikasi')}</div>
              <div className="setting-desc">
                {tr(
                  'Switch interface labels between Bahasa Indonesia and English.',
                  'Ubah bahasa tampilan antara Bahasa Indonesia dan Inggris.'
                )}
              </div>
            </div>
            <div className="setting-pill-row" role="group" aria-label={tr('App language', 'Bahasa aplikasi')}>
              <button
                type="button"
                className="setting-pill-btn"
                aria-pressed={lang === 'id'}
                onClick={() => setLang('id')}
              >
                Indonesia
              </button>
              <button
                type="button"
                className="setting-pill-btn"
                aria-pressed={lang === 'en'}
                onClick={() => setLang('en')}
              >
                English
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="settings-group">
        <p className="settings-group-label">{tr('Runner Experience Level', 'Level Pengalaman Pelari')}</p>
        <div className="settings-list-group">
          <div className="setting-item-block">
            <div className="setting-copy">
              <div className="setting-title">{tr('Interface & Coaching Depth', 'Tampilan & Kedalaman Coach')}</div>
              <div className="setting-desc">
                {(uiPrefs.experienceLevel ?? 'standard') === 'beginner'
                  ? tr(
                      'Calm layout: Run, Walk & 0→5K Run-Walk only. Gentle audio cues without slow-pace nagging.',
                      'Tampilan tenang: hanya Lari, Jalan & Run-Walk 0→5K. Suara ramah tanpa teguran terlalu pelan.'
                    )
                  : (uiPrefs.experienceLevel ?? 'standard') === 'pro'
                    ? tr(
                        'Full controls: all 5 modes, Virtual Pacer, Pace Zone, Metronome & structured workouts.',
                        'Kontrol penuh: semua 5 mode, Virtual Pacer, Zona Pace, Metronom & latihan terstruktur.'
                      )
                    : tr(
                        'Balanced setup: all workout modes with clean essential pacing shortcuts.',
                        'Seimbang: semua mode latihan dengan pintasan pacing inti yang rapi.'
                      )}
              </div>
            </div>
            <div className="setting-pill-row" role="group" aria-label="Runner experience level">
              {(
                [
                  ['beginner', tr('Beginner', 'Pemula')],
                  ['standard', tr('Standard', 'Menengah')],
                  ['pro', tr('Pro', 'Pro')],
                ] as const
              ).map(([lvl, label]) => (
                <button
                  key={lvl}
                  type="button"
                  className="setting-pill-btn"
                  aria-pressed={(uiPrefs.experienceLevel ?? 'standard') === lvl}
                  onClick={() => {
                    void manager.updatePreferences({ experienceLevel: lvl });
                    if (
                      lvl === 'beginner' &&
                      (snap.activityMode === 'interval' || snap.activityMode === 'tempo')
                    ) {
                      void manager.setActivityMode('run');
                    }
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="settings-group">
        <p className="settings-group-label">{tr('Screen & Theme', 'Layar & Tema')}</p>
        <div className="settings-list-group">
          <label className="setting-item" htmlFor="toggle-daylight">
            <div className="setting-row-left">
              <span className="setting-icon-inline" aria-hidden="true">
                <i className="ri-sun-line" />
              </span>
              <div className="setting-copy">
                <div className="setting-title">{tr('Daylight Mode', 'Mode Siang (Terang)')}</div>
                <div className="setting-desc">{tr('Bright high-contrast theme for midday sun.', 'Tema terang kontras tinggi untuk lari di bawah matahari.')}</div>
              </div>
            </div>
            <input
              id="toggle-daylight"
              type="checkbox"
              className="switch-input"
              checked={Boolean(uiPrefs.daylightMode)}
              onChange={(e) => void manager.updatePreferences({ daylightMode: e.target.checked })}
            />
          </label>

          <label className="setting-item" htmlFor="toggle-focus-metrics">
            <div className="setting-row-left">
              <span className="setting-icon-inline" aria-hidden="true">
                <i className="ri-layout-grid-line" />
              </span>
              <div className="setting-copy">
                <div className="setting-title">{tr('Focus Metrics', 'Mode Fokus Angka')}</div>
                <div className="setting-desc">{tr('Hide live map and enlarge pace & distance.', 'Sembunyikan peta agar angka jarak & pace lebih besar.')}</div>
              </div>
            </div>
            <input
              id="toggle-focus-metrics"
              type="checkbox"
              className="switch-input"
              checked={Boolean(uiPrefs.focusMetricsMode)}
              onChange={(e) => void manager.updatePreferences({ focusMetricsMode: e.target.checked })}
            />
          </label>
        </div>
      </div>

      <div className="settings-group">
        <p className="settings-group-label">{tr('Strava Companion Sync', 'Sinkronisasi Strava')}</p>
        <div className="settings-list-group">
          <div className="setting-item-block">
            <div className="setting-copy">
              <div className="setting-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {stravaStatus?.connected && (
                  <span className="gps-status-dot" style={{ color: 'var(--color-semantic-good)' }} aria-hidden="true" />
                )}
                <span>
                  {stravaStatus?.connected
                    ? tr(
                        `Connected${stravaStatus.athleteName ? ` · ${stravaStatus.athleteName}` : ''}`,
                        `Terhubung${stravaStatus.athleteName ? ` · ${stravaStatus.athleteName}` : ''}`
                      )
                    : tr('Auto-Sync Runs to Strava', 'Auto-Sync Lari ke Strava')}
                </span>
              </div>
              <div className="setting-desc">
                {!snap.isOnline
                  ? tr(
                      'Connect to the internet to manage Strava sync. Offline recording stays 100% available.',
                      'Hubungkan ke internet untuk mengatur Strava. Perekaman offline tetap 100% berjalan.'
                    )
                  : stravaStatus && !stravaStatus.configured
                    ? tr(
                        'Strava integration is not configured on this server yet.',
                        'Integrasi Strava belum dikonfigurasi di server ini.'
                      )
                    : stravaStatus?.connected
                      ? tr(
                          'Saved GPS runs auto-sync to Strava after a 4s cancelable delay (Co-Pilot sessions stay local).',
                          'Lari GPS yang disimpan otomatis masuk Strava setelah jeda 4 detik (bisa dibatalkan). Mode Co-Pilot tetap lokal.'
                        )
                      : stravaStatus?.capacityFull
                        ? tr(
                            stravaStatus.capacityNoticeEn ||
                              'New Strava connections are temporarily paused while Strava reviews our athlete capacity increase. You can still export TCX/GPX files and upload manually to Strava.',
                            stravaStatus.capacityNoticeId ||
                              'Kuota koneksi Strava baru sementara penuh (sedang menunggu persetujuan penambahan kapasitas dari Strava). Kamu tetap bisa ekspor file TCX/GPX untuk unggah manual ke Strava.'
                          )
                        : tr(
                            'Optional: auto-upload your saved GPS runs (full route with splits & elevation) directly to Strava.',
                            'Opsional: unggah otomatis lari GPS tersimpan (rute penuh lengkap dengan split & elevasi) langsung ke Strava.'
                          )}
              </div>
            </div>
            <div className="dialog-actions" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              {stravaStatus?.connected ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-compact"
                  disabled={stravaBusy || !snap.isOnline}
                  onClick={() => {
                    setStravaBusy(true);
                    void disconnectStrava().then((ok) => {
                      setStravaBusy(false);
                      if (ok) {
                        setStravaStatus({ configured: true, connected: false });
                      }
                    });
                  }}
                >
                  <i className="ri-link-unlink-m" aria-hidden="true" />
                  <span>{stravaBusy ? tr('Disconnecting...', 'Memutuskan...') : tr('Disconnect Strava', 'Putuskan Strava')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-strava-official"
                  aria-label="Connect with Strava"
                  disabled={
                    !snap.isOnline ||
                    Boolean(stravaStatus?.capacityFull) ||
                    (stravaStatus !== null && !stravaStatus.configured)
                  }
                  onClick={() => {
                    window.location.assign(getStravaConnectUrl());
                  }}
                >
                  {/* Official 48px Connect with Strava button asset (Strava Brand Guidelines) */}
                  <img
                    src="/strava/btn_strava_connect_with_orange.svg"
                    alt="Connect with Strava"
                    width={237}
                    height={48}
                    className="strava-connect-img"
                  />
                </button>
              )}
            </div>
            <div className="strava-attribution-row">
              <img
                src={
                  uiPrefs.daylightMode
                    ? '/strava/api_logo_cptblWith_strava_horiz_orange.svg'
                    : '/strava/api_logo_cptblWith_strava_horiz_white.svg'
                }
                alt="Compatible with Strava"
                width={213}
                height={18}
                className="strava-compat-logo"
              />
              <Link href="/privacy" className="strava-privacy-link">
                {tr('Privacy Policy', 'Kebijakan Privasi')}
              </Link>
            </div>
          </div>
        </div>
      </div>

      <div className="settings-group">
        <p className="settings-group-label">{tr('Local Data Backup', 'Cadangan Data Lokal')}</p>
        <div className="settings-list-group">
          <div className="setting-item-block">
            <div className="setting-copy">
              <div className="setting-title">{tr('Back Up or Restore Data', 'Cadangkan atau Pulihkan Data')}</div>
              <div className="setting-desc">
                {tr(
                  'Keep a private copy of your runs, shoes, routes, plan & settings when switching browsers or phones.',
                  'Simpan salinan pribadi riwayat lari, sepatu, rute, program & pengaturan untuk pindah HP/browser.'
                )}
              </div>
            </div>
            <div className="dialog-actions">
              <button
                type="button"
                className="btn btn-secondary btn-compact"
                onClick={() => {
                  void manager.exportFullActivitiesForBackup().then((fullList) => {
                    downloadBackupJson(fullList, {
                      shoes: loadShoes(),
                      customRoutes: loadSavedCustomRoutes(),
                      savedWorkouts: loadSavedCustomWorkouts(),
                      trainingPlan: loadTrainingPlan(),
                      preferences: {
                        ...snap.feedbackPreferences,
                        ...snap.uiPreferences,
                        paceGuardrail: snap.paceGuardrail,
                        virtualPacer: snap.virtualPacer,
                        hydrationAlert: snap.hydrationAlert,
                        metronome: snap.metronome,
                        tempoConfig: snap.tempoConfig,
                      },
                    });
                    setBackupMsg(
                      tr(
                        `Exported ${fullList.length} activities.`,
                        `${fullList.length} aktivitas berhasil diekspor.`
                      )
                    );
                  });
                }}
              >
                <i className="ri-download-2-line" aria-hidden="true" />
                <span>{tr('Save Backup', 'Simpan Cadangan')}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-compact"
                onClick={() => backupInputRef.current?.click()}
              >
                <i className="ri-upload-2-line" aria-hidden="true" />
                <span>{tr('Restore', 'Pulihkan')}</span>
              </button>
              <input
                ref={backupInputRef}
                type="file"
                accept=".json,application/json"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    setBackupMsg(null);
                    setPendingRestoreFile(f);
                  }
                  e.target.value = '';
                }}
              />
            </div>
            {pendingRestoreFile && (
              <div className="warning-strip" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 8, marginTop: 8 }}>
                <span>
                  {tr(
                    `Restore "${pendingRestoreFile.name}"? Runs, shoes & routes will be merged and your active training plan will be replaced.`,
                    `Pulihkan "${pendingRestoreFile.name}"? Riwayat lari, sepatu & rute akan digabungkan dan program latihan aktif akan diganti.`
                  )}
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-compact"
                    onClick={() => {
                      const f = pendingRestoreFile;
                      setPendingRestoreFile(null);
                      handleRestoreFile(f);
                    }}
                  >
                    {tr('Confirm Restore', 'Konfirmasi Pulihkan')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-compact"
                    onClick={() => setPendingRestoreFile(null)}
                  >
                    {tr('Cancel', 'Batal')}
                  </button>
                </div>
              </div>
            )}
            {backupMsg && <div className="setting-desc">{backupMsg}</div>}
          </div>
        </div>
      </div>

      {showDiagnostics ? (
        <div className="settings-group">
          <p className="settings-group-label">{tr('GPS Engine 3.0 Diagnostics', 'Diagnostik GPS Engine 3.0')}</p>
          <div className="settings-list-group">
            <div className="setting-item-block">
              <div className="setting-copy">
                <div className="setting-title">
                  {snap.debugStats.signalState || 'NO_SIGNAL'} · {snap.debugStats.motionState || 'STATIONARY'}
                </div>
                <div className="setting-desc tabular-nums">
                  Raw: {snap.debugStats.rawGpsPoints} · Accepted: {snap.debugStats.acceptedGpsPoints} · Filtered: {snap.debugStats.filteredGpsPoints} (acc {snap.debugStats.filterReasons.accuracy}, out {snap.debugStats.filterReasons.outlier}, drift {snap.debugStats.filterReasons.drift})
                </div>
              </div>
              <div className="dialog-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-compact"
                  disabled={(snap.debugStats.telemetryCount || 0) === 0}
                  onClick={() => {
                    const json = manager.exportRawGpsTelemetryJson();
                    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `paceline-gps-trace-${Date.now()}.json`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    setTimeout(() => URL.revokeObjectURL(url), 60000);
                  }}
                >
                  <i className="ri-bug-line" aria-hidden="true" />
                  <span>{tr('Export GPS Trace', 'Ekspor Log GPS')}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div style={{ textAlign: 'center', paddingTop: 4 }}>
          <button
            type="button"
            className="setting-desc setting-item-btn"
            style={{ width: 'auto', display: 'inline-block' }}
            onClick={() => {
              const next = diagTapCount + 1;
              if (next >= 5) {
                setShowDiagnostics(true);
                setDiagTapCount(0);
              } else {
                setDiagTapCount(next);
              }
            }}
          >
            PACELINE v4.0 · {tr('Local & Offline Ready', 'Lokal & Siap Offline')}
          </button>
        </div>
      )}
    </>
  );
}
