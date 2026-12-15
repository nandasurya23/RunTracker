'use client';

import { useEffect, useState } from 'react';
import {
  METRONOME_PACE_PRESETS,
  suggestCadenceSpmForPace,
} from '@/engines/cadence-metronome';
import type { WorkoutManager, WorkoutSnapshot } from '@/engines/workout-manager';
import { NumericStepperInput } from '@/components/NumericStepperInput';
import { formatPaceShort } from '@/lib/formatters';
import { useI18n } from '@/lib/i18n';
import { GlossaryHint } from '@/components/GlossaryHint';

interface SettingsAudioTabProps {
  snap: WorkoutSnapshot;
  manager: WorkoutManager;
}

export function SettingsAudioTab({ snap, manager }: SettingsAudioTabProps) {
  const { lang, tr } = useI18n();
  const [offlinePack, setOfflinePack] = useState<{
    lang: 'id' | 'en';
    cachedCount: number;
    totalCount: number;
    ready: boolean;
    supported: boolean;
  } | null>(null);
  const [downloadingPack, setDownloadingPack] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<{ done: number; total: number } | null>(null);
  const [packError, setPackError] = useState<string | null>(null);

  const {
    audioEnabled,
    voiceEnabled,
    hapticEnabled,
    voiceLanguage = 'auto',
    coachStyle = 'standard',
    splitCueMeters = 1000,
    twsMode = 'with_music',
    coachVolume = 'normal',
  } = snap.feedbackPreferences;

  const resolvedVoiceLang: 'id' | 'en' =
    voiceLanguage === 'id' || voiceLanguage === 'en' ? voiceLanguage : lang;

  useEffect(() => {
    let cancelled = false;
    void manager.getOfflineVoicePackStatus(resolvedVoiceLang).then((status) => {
      if (!cancelled) {
        setOfflinePack(status);
        setPackError(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [resolvedVoiceLang, manager]);

  const caps = snap.feedbackCapabilities;
  const uiPrefs = snap.uiPreferences;
  const pacer = snap.virtualPacer;
  const guardrail = snap.paceGuardrail;
  const metronome = snap.metronome;
  const voiceAvailable = caps.speechSupported || caps.audioSupported;

  return (
    <>
      <div className="settings-group">
        <p className="settings-group-label">{tr('Coach & Cues', 'Panduan & Suara')}</p>
        <div className="settings-list-group">
          <label className="setting-item" htmlFor="toggle-audio">
            <div className="setting-row-left">
              <span className="setting-icon-inline" aria-hidden="true">
                <i className="ri-volume-up-line" />
              </span>
              <div className="setting-copy">
                <div className="setting-title">{tr('Sound Cues', 'Bunyi Notifikasi')}</div>
                <div className="setting-desc">
                  {caps.audioSupported
                    ? tr('Beeps on start, 1 KM split, and finish.', 'Bunyi beep saat mulai, tiap 1 KM, dan selesai.')
                    : tr('Unsupported in this browser.', 'Tidak didukung browser ini.')}
                </div>
              </div>
            </div>
            <input
              id="toggle-audio"
              type="checkbox"
              className="switch-input"
              checked={audioEnabled}
              disabled={!caps.audioSupported}
              onChange={(e) => void manager.updateFeedbackPreferences({ audioEnabled: e.target.checked })}
            />
          </label>

          <div className="setting-item-block">
            <label className="setting-item" htmlFor="toggle-voice">
              <div className="setting-row-left">
                <span className="setting-icon-inline" aria-hidden="true">
                  <i className="ri-mic-line" />
                </span>
                <div className="setting-copy">
                  <div className="setting-title">{tr('Voice Coach (ID/EN)', 'Panduan Suara (ID/EN)')}</div>
                  <div className="setting-desc">
                    {!voiceAvailable
                      ? tr('Unsupported in this browser.', 'Tidak didukung browser ini.')
                      : voiceEnabled && coachStyle === 'chime_only'
                        ? tr('Chime-only style is active — spoken voice is muted.', 'Gaya Nada aktif — suara ucapan dibisukan.')
                        : tr('Offline spoken guidance for splits, intervals, finish ETA & alerts.', 'Panduan suara offline untuk jarak, interval, estimasi finis & pengingat.')}
                  </div>
                </div>
              </div>
              <input
                id="toggle-voice"
                type="checkbox"
                className="switch-input"
                checked={voiceEnabled}
                disabled={!voiceAvailable}
                onChange={(e) => void manager.updateFeedbackPreferences({ voiceEnabled: e.target.checked })}
              />
            </label>
            {voiceEnabled && voiceAvailable && (
              <div className="setting-inline-stack">
                <div className="setting-control-row" role="group" aria-label="Voice Coach language">
                  <span className="setting-inline-label">{tr('Voice Language', 'Bahasa Suara')}</span>
                  <div className="setting-segment-grid">
                    {(['auto', 'id', 'en'] as const).map((vl) => (
                      <button
                        key={vl}
                        type="button"
                        className="setting-pill-btn"
                        aria-pressed={voiceLanguage === vl}
                        onClick={() => void manager.updateFeedbackPreferences({ voiceLanguage: vl })}
                      >
                        {vl === 'auto' ? tr('Auto', 'Otomatis') : vl.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="setting-control-row" role="group" aria-label="Audio Coach style">
                  <span className="setting-inline-label">{tr('Coach Style', 'Gaya Panduan')}</span>
                  <div className="setting-segment-grid">
                    {(
                      [
                        ['chime_only', tr('Chime', 'Nada')],
                        ['effort_only', tr('Effort', 'Santai')],
                        ['standard', tr('Coach', 'Coach')],
                        ['race', tr('Race+ETA', 'Race+ETA')],
                      ] as const
                    ).map(([st, label]) => (
                      <button
                        key={st}
                        type="button"
                        className="setting-pill-btn"
                        aria-pressed={coachStyle === st}
                        onClick={() => void manager.updateFeedbackPreferences({ coachStyle: st })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {coachStyle === 'effort_only' && (
                    <span className="setting-desc">
                      {tr(
                        'No pace numbers spoken — only distance, phase transitions & breath checks.',
                        'Tanpa angka pace di suara — hanya jarak, pergantian fase & cek napas.'
                      )}
                    </span>
                  )}
                </div>
                <div className="setting-control-row" role="group" aria-label="Split announcement interval">
                  <span className="setting-inline-label">{tr('Split Interval', 'Frekuensi Laporan')}</span>
                  <div className="setting-segment-grid">
                    {([500, 1000, 2000] as const).map((dist) => (
                      <button
                        key={dist}
                        type="button"
                        className="setting-pill-btn"
                        aria-pressed={splitCueMeters === dist}
                        onClick={() => void manager.updateFeedbackPreferences({ splitCueMeters: dist })}
                      >
                        {dist === 500 ? '500m' : dist === 1000 ? '1 KM' : '2 KM'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="setting-control-row" role="group" aria-label="Co-Pilot time check-in">
                  <span className="setting-inline-label">{tr('Co-Pilot Check-In', 'Check-In Co-Pilot')}</span>
                  <div className="setting-segment-grid setting-segment-grid-4">
                    {([0, 5, 10, 15] as const).map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        className="setting-pill-btn"
                        aria-pressed={(snap.feedbackPreferences.coPilotCheckInMinutes ?? 10) === mins}
                        onClick={() => void manager.updateFeedbackPreferences({ coPilotCheckInMinutes: mins })}
                      >
                        {mins === 0 ? tr('Off', 'Mati') : `${mins} ${tr('min', 'mnt')}`}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="setting-control-row" role="group" aria-label="Periodic form cues">
                  <span className="setting-inline-label">{tr('Form & Posture Cues', 'Panduan Postur & Napas')}</span>
                  <div className="setting-segment-grid">
                    <button
                      type="button"
                      className="setting-pill-btn"
                      aria-pressed={snap.feedbackPreferences.formCuesEnabled !== false}
                      onClick={() => void manager.updateFeedbackPreferences({ formCuesEnabled: true })}
                    >
                      {tr('On (12 min)', 'Aktif (12 mnt)')}
                    </button>
                    <button
                      type="button"
                      className="setting-pill-btn"
                      aria-pressed={snap.feedbackPreferences.formCuesEnabled === false}
                      onClick={() => void manager.updateFeedbackPreferences({ formCuesEnabled: false })}
                    >
                      {tr('Off', 'Mati')}
                    </button>
                  </div>
                </div>
                {offlinePack?.supported && (
                  <div className="setting-control-row">
                    <span className="setting-inline-label">{tr('Offline Voice Pack', 'Paket Suara Offline')}</span>
                    {offlinePack.ready ? (
                      <span className="setting-desc tabular-nums">
                        <i className="ri-checkbox-circle-line" aria-hidden="true" />{' '}
                        {tr(
                          `Voice ${resolvedVoiceLang.toUpperCase()} ready (${offlinePack.cachedCount}/${offlinePack.totalCount})`,
                          `Suara ${resolvedVoiceLang.toUpperCase()} siap offline (${offlinePack.cachedCount}/${offlinePack.totalCount})`
                        )}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="setting-pill-btn tabular-nums"
                        disabled={downloadingPack}
                        onClick={() => {
                          setDownloadingPack(true);
                          setPackError(null);
                          setDownloadProgress({ done: 0, total: offlinePack.totalCount || 100 });
                          void manager
                            .downloadOfflineVoicePack(resolvedVoiceLang, (done, total) => {
                              setDownloadProgress({ done, total });
                            })
                            .then((res) => {
                              setOfflinePack(res);
                              if (!res.ready) {
                                setPackError(
                                  tr(
                                    `Cached ${res.cachedCount}/${res.totalCount} clips. Connect to internet to finish.`,
                                    `Tersimpan ${res.cachedCount}/${res.totalCount} klip. Sambungkan internet untuk melengkapi.`
                                  )
                                );
                              }
                            })
                            .finally(() => {
                              setDownloadingPack(false);
                              setDownloadProgress(null);
                            });
                        }}
                      >
                        <i className="ri-download-cloud-2-line" aria-hidden="true" />{' '}
                        {downloadingPack && downloadProgress
                          ? tr(
                              `Downloading ${downloadProgress.done}/${downloadProgress.total}...`,
                              `Mengunduh ${downloadProgress.done}/${downloadProgress.total}...`
                            )
                          : tr(
                              `Download ${resolvedVoiceLang.toUpperCase()} Voice (~1.3 MB)`,
                              `Unduh Suara ${resolvedVoiceLang.toUpperCase()} (~1.3 MB)`
                            )}
                      </button>
                    )}
                  </div>
                )}
                {packError && <div className="setting-desc">{packError}</div>}
              </div>
            )}
          </div>

          <div className="setting-item-block">
            <div className="setting-row-left">
              <span className="setting-icon-inline" aria-hidden="true">
                <i className="ri-headphone-line" />
              </span>
              <div className="setting-copy">
                <div className="setting-title">{tr('Earbuds & TWS Mode', 'Mode TWS & Earbuds')}</div>
                <div className="setting-desc">
                  {twsMode === 'hands_free'
                    ? tr(
                        'Play/Pause = Pause/Resume · Next = Live Status · Prev = Manual Lap. Pauses other music apps while active.',
                        'Play/Pause = Jeda/Lanjut · Next = Cek Status · Prev = Lap Manual. Akan menjeda musik lain selama aktif.'
                      )
                    : tr(
                        'Coach cues play alongside Spotify/music; earbud buttons keep controlling your music.',
                        'Suara coach jalan bareng Spotify/musik; tombol TWS tetap mengontrol lagu.'
                      )}
                </div>
              </div>
            </div>
            <div className="setting-segment-grid-2" role="group" aria-label={tr('Earbuds mode', 'Mode TWS')}>
              <button
                type="button"
                className="setting-pill-btn"
                aria-pressed={twsMode === 'with_music'}
                onClick={() => void manager.updateFeedbackPreferences({ twsMode: 'with_music' })}
              >
                {tr('With Music', 'Bareng Musik')}
              </button>
              <button
                type="button"
                className="setting-pill-btn"
                aria-pressed={twsMode === 'hands_free'}
                onClick={() => void manager.updateFeedbackPreferences({ twsMode: 'hands_free' })}
              >
                {tr('Earbuds Control', 'Kontrol TWS')}
              </button>
            </div>
          </div>

          <div className="setting-item-block">
            <div className="setting-row-left">
              <span className="setting-icon-inline" aria-hidden="true">
                <i className="ri-volume-vibrate-line" />
              </span>
              <div className="setting-copy">
                <div className="setting-title">{tr('Coach Voice Volume', 'Volume Suara Coach')}</div>
                <div className="setting-desc">
                  {tr(
                    'Use Boosted so spoken cues & metronome stay clear over upbeat music or street noise.',
                    'Pilih Lantang agar suara panduan & metronom tetap jelas di atas musik atau bising jalanan.'
                  )}
                </div>
              </div>
            </div>
            <div className="setting-segment-grid-2" role="group" aria-label={tr('Coach voice volume', 'Volume suara coach')}>
              <button
                type="button"
                className="setting-pill-btn"
                aria-pressed={coachVolume === 'normal'}
                onClick={() => void manager.updateFeedbackPreferences({ coachVolume: 'normal' })}
              >
                {tr('Normal', 'Normal')}
              </button>
              <button
                type="button"
                className="setting-pill-btn"
                aria-pressed={coachVolume === 'boost'}
                onClick={() => void manager.updateFeedbackPreferences({ coachVolume: 'boost' })}
              >
                {tr('Boosted', 'Lantang')}
              </button>
            </div>
          </div>

          <div className="setting-item-block">
            <label className="setting-item" htmlFor="toggle-metronome">
              <div className="setting-row-left">
                <span className="setting-icon-inline" aria-hidden="true">
                  <i className="ri-pulse-line" />
                </span>
                <div className="setting-copy">
                  <div className="setting-title" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span>{tr('Step Metronome', 'Metronom Langkah')}</span>
                    <GlossaryHint term="spm" hidden={snap.uiPreferences?.experienceLevel === 'pro'} />
                  </div>
                  <div className="setting-desc">
                    {tr('Gentle rhythm tick to help keep a steady running cadence.', 'Ketukan irama lembut untuk membantu menjaga ritme langkahmu.')}
                  </div>
                </div>
              </div>
              <input
                id="toggle-metronome"
                type="checkbox"
                className="switch-input"
                checked={metronome.enabled}
                disabled={!caps.audioSupported}
                onChange={(e) => void manager.updateMetronome({ enabled: e.target.checked })}
              />
            </label>
            {metronome.enabled && caps.audioSupported && (
              <div className="setting-inline-stack">
                <div className="rw-input-pair setting-inline-controls">
                  <span>{tr('Target Steps/Min (SPM)', 'Target Langkah/Menit')}</span>
                  <NumericStepperInput
                    value={metronome.spm}
                    min={140}
                    max={210}
                    step={1}
                    ariaLabel="Target cadence steps per minute"
                    compact
                    onChange={(spm) => void manager.updateMetronome({ spm })}
                  />
                </div>
                <div className="setting-pill-row" role="group" aria-label="Pace-matched cadence presets">
                  <span className="setting-inline-label">{tr('Pace', 'Pace')}</span>
                  {METRONOME_PACE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className="setting-pill-btn tabular-nums"
                      aria-pressed={metronome.spm === preset.spm}
                      onClick={() => void manager.updateMetronome({ spm: preset.spm })}
                    >
                      {tr(preset.labelEn, preset.labelId)} · {preset.spm}
                    </button>
                  ))}
                </div>
                {(() => {
                  const refPace = pacer.enabled
                    ? pacer.targetPaceSecPerKm
                    : guardrail.enabled
                      ? Math.round((guardrail.minPaceSecPerKm + guardrail.maxPaceSecPerKm) / 2)
                      : snap.activityMode === 'tempo'
                        ? snap.tempoConfig.targetPaceSecPerKm
                        : null;
                  if (!refPace) return null;
                  const suggestedSpm = suggestCadenceSpmForPace(refPace);
                  return (
                    <div className="setting-pill-row">
                      <button
                        type="button"
                        className="setting-pill-btn tabular-nums"
                        aria-pressed={metronome.spm === suggestedSpm}
                        onClick={() => void manager.updateMetronome({ spm: suggestedSpm })}
                      >
                        <i className="ri-equalizer-line" aria-hidden="true" />{' '}
                        {tr(
                          `Match pace ${formatPaceShort(refPace)}/km → ${suggestedSpm} SPM`,
                          `Sesuaikan pace ${formatPaceShort(refPace)}/km → ${suggestedSpm} SPM`
                        )}
                      </button>
                    </div>
                  );
                })()}
                <div className="setting-pill-row" role="group" aria-label="Metronome mode">
                  <span className="setting-inline-label">{tr('Mode', 'Mode')}</span>
                  <button
                    type="button"
                    className="setting-pill-btn tabular-nums"
                    aria-pressed={metronome.mode === 'km_check'}
                    onClick={() => void manager.updateMetronome({ mode: 'km_check' })}
                  >
                    {tr(`${metronome.checkDurationSec}s / KM`, `${metronome.checkDurationSec}d / KM`)}
                  </button>
                  <button
                    type="button"
                    className="setting-pill-btn"
                    aria-pressed={metronome.mode === 'continuous'}
                    onClick={() => void manager.updateMetronome({ mode: 'continuous' })}
                  >
                    {tr('Always On', 'Terus')}
                  </button>
                  <button
                    type="button"
                    className="setting-pill-btn"
                    aria-label={tr('Preview cadence metronome', 'Pratinjau metronom kadensi')}
                    onClick={() => manager.previewMetronome()}
                  >
                    <i className="ri-play-fill" aria-hidden="true" />
                  </button>
                </div>
                {metronome.mode === 'km_check' && (
                  <div className="rw-input-pair setting-inline-controls">
                    <span>{tr('Check Duration (Sec)', 'Durasi Cek (Dtk)')}</span>
                    <NumericStepperInput
                      value={metronome.checkDurationSec}
                      min={10}
                      max={60}
                      step={5}
                      ariaLabel="Metronome check duration seconds"
                      compact
                      onChange={(checkDurationSec) => void manager.updateMetronome({ checkDurationSec })}
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          <label className="setting-item" htmlFor="toggle-talk-test">
            <div className="setting-row-left">
              <span className="setting-icon-inline" aria-hidden="true">
                <i className="ri-heart-pulse-line" />
              </span>
              <div className="setting-copy">
                <div className="setting-title">{tr('Talk Test Check-In', 'Cek Napas (Talk Test)')}</div>
                <div className="setting-desc">{tr('Periodic breathing check to gauge effort.', 'Pengingat berkala untuk cek intensitas napas.')}</div>
              </div>
            </div>
            <input
              id="toggle-talk-test"
              type="checkbox"
              className="switch-input"
              checked={uiPrefs.talkTestEnabled !== false}
              onChange={(e) => void manager.updatePreferences({ talkTestEnabled: e.target.checked })}
            />
          </label>

          <label className="setting-item" htmlFor="toggle-haptic">
            <div className="setting-row-left">
              <span className="setting-icon-inline" aria-hidden="true">
                <i className="ri-smartphone-line" />
              </span>
              <div className="setting-copy">
                <div className="setting-title">{tr('Vibration', 'Getaran')}</div>
                <div className="setting-desc">
                  {caps.vibrationSupported
                    ? tr('Gentle phone buzz on key workout events.', 'Getaran HP saat mulai, split, dan selesai.')
                    : tr('Not supported by this browser/device.', 'Tidak didukung oleh browser/perangkat ini.')}
                </div>
              </div>
            </div>
            <input
              id="toggle-haptic"
              type="checkbox"
              className="switch-input"
              checked={caps.vibrationSupported ? hapticEnabled : false}
              disabled={!caps.vibrationSupported}
              onChange={(e) => void manager.updatePreferences({ hapticEnabled: e.target.checked })}
            />
          </label>
        </div>
      </div>

      <button type="button" className="btn btn-secondary btn-compact" onClick={() => manager.testFeedback()}>
        <i className="ri-volume-up-line" aria-hidden="true" />
        <span>{tr('Test Audio & Voice', 'Tes Audio & Suara')}</span>
      </button>
    </>
  );
}
