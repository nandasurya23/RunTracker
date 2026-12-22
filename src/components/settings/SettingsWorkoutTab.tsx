'use client';

import { useState } from 'react';
import { ACTIVITY_MODES } from '@/engines/interval-guide';
import {
  PACE_GUARDRAIL_PRESETS,
  RACE_DISTANCE_PRESETS,
  buildRacePaceBand,
  calibratePaceZonesFrom5k,
  computeStrategyTargetPaceForKm,
  estimateRaceFinishMinFrom5k,
} from '@/engines/sportwatch-coach';
import type { WorkoutManager, WorkoutSnapshot } from '@/engines/workout-manager';
import { NumericStepperInput } from '@/components/NumericStepperInput';
import { formatDuration, formatPaceShort } from '@/lib/formatters';
import { useI18n } from '@/lib/i18n';

interface SettingsWorkoutTabProps {
  snap: WorkoutSnapshot;
  manager: WorkoutManager;
}

export function SettingsWorkoutTab({ snap, manager }: SettingsWorkoutTabProps) {
  const { tr } = useI18n();
  const [showSplitBand, setShowSplitBand] = useState(false);
  const [raceActivatedHint, setRaceActivatedHint] = useState(false);
  const uiPrefs = snap.uiPreferences;
  const calib5kMin =
    typeof uiPrefs?.reference5kSec === 'number' && uiPrefs.reference5kSec >= 900
      ? Math.round(uiPrefs.reference5kSec / 60)
      : 30;
  const pacer = snap.virtualPacer;
  const hydration = snap.hydrationAlert;
  const guardrail = snap.paceGuardrail;
  const goal = snap.workoutGoal;
  const pacerMin = Math.floor(pacer.targetPaceSecPerKm / 60);
  const pacerSec = pacer.targetPaceSecPerKm % 60;

  return (
    <>
      <div className="settings-group">
        <p className="settings-group-label">{tr('Goal, Pace Zone & Pacing', 'Target, Zona Pace & Pacer')}</p>
        <div className="settings-list-group">
          <div className="setting-item-block">
            <div className="setting-item">
              <div className="setting-row-left">
                <span className="setting-icon-inline" aria-hidden="true">
                  <i className="ri-flag-2-line" />
                </span>
                <div className="setting-copy">
                  <div className="setting-title">{tr('Workout Goal & Halfway ETA', 'Target Lari, Halfway & ETA')}</div>
                  <div className="setting-desc">
                    {tr('Live finish predictor, 50% turnaround & final 200m kick.', 'Estimasi waktu finish, alarm putar balik 50% & 200m terakhir.')}
                  </div>
                </div>
              </div>
            </div>
            <div className="setting-inline-stack">
              <div className="setting-pill-row" role="group" aria-label="Workout goal type">
                {(
                  [
                    ['none', tr('Off', 'Mati')],
                    ['distance', tr('Distance', 'Jarak')],
                    ['time', tr('Time', 'Waktu')],
                  ] as const
                ).map(([gType, label]) => (
                  <button
                    key={gType}
                    type="button"
                    className="setting-pill-btn"
                    aria-pressed={goal.type === gType}
                    onClick={() => void manager.updateWorkoutGoal({ type: gType })}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {goal.type === 'distance' && (
                <>
                  <div className="setting-pill-row" role="group" aria-label="Race distance presets">
                    <span className="setting-inline-label">{tr('Race', 'Lomba')}</span>
                    {RACE_DISTANCE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className="setting-pill-btn tabular-nums"
                        aria-pressed={Math.abs(goal.targetDistanceKm - preset.km) < 0.05}
                        onClick={() => {
                          const suggestedMin = estimateRaceFinishMinFrom5k(
                            calib5kMin * 60,
                            preset.km
                          );
                          void manager.updateWorkoutGoal({
                            targetDistanceKm: preset.km,
                            targetFinishMin: suggestedMin,
                            ...(goal.pacingStrategy === 'none'
                              ? { pacingStrategy: 'negative_split' }
                              : {}),
                          });
                        }}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <div className="rw-input-pair setting-inline-controls">
                    <span>{tr('Target (KM)', 'Target (KM)')}</span>
                    <NumericStepperInput
                      value={goal.targetDistanceKm}
                      min={1}
                      max={50}
                      step={0.5}
                      allowDecimal
                      ariaLabel="Target distance km"
                      compact
                      onChange={(km) => void manager.updateWorkoutGoal({ targetDistanceKm: km })}
                    />
                  </div>
                  <div className="setting-pill-row" role="group" aria-label="Race pacing strategy">
                    <span className="setting-inline-label">{tr('Strategy', 'Strategi')}</span>
                    {(
                      [
                        ['none', tr('Off', 'Mati')],
                        ['even', tr('Even', 'Rata')],
                        ['negative_split', 'Neg Split'],
                      ] as const
                    ).map(([strat, label]) => (
                      <button
                        key={strat}
                        type="button"
                        className="setting-pill-btn"
                        aria-pressed={(goal.pacingStrategy ?? 'none') === strat}
                        onClick={() => void manager.updateWorkoutGoal({ pacingStrategy: strat })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {(goal.pacingStrategy ?? 'none') !== 'none' && (
                    <>
                      <div className="rw-input-pair setting-inline-controls">
                        <span>{tr('Finish Time (Min)', 'Target Waktu (Mnt)')}</span>
                        <NumericStepperInput
                          value={goal.targetFinishMin ?? 30}
                          min={10}
                          max={360}
                          step={1}
                          ariaLabel="Target finish time minutes"
                          compact
                          onChange={(mins) => void manager.updateWorkoutGoal({ targetFinishMin: mins })}
                        />
                      </div>
                      <div className="setting-desc tabular-nums">
                        {(() => {
                          const strat = goal.pacingStrategy ?? 'even';
                          const finMin = goal.targetFinishMin ?? 30;
                          const km1 = computeStrategyTargetPaceForKm(goal.targetDistanceKm, finMin, 1, strat);
                          const lastKmNum = Math.max(1, Math.ceil(goal.targetDistanceKm));
                          const kmLast = computeStrategyTargetPaceForKm(goal.targetDistanceKm, finMin, lastKmNum, strat);
                          return strat === 'negative_split'
                            ? `KM 1: ${formatPaceShort(km1)}/km → KM ${lastKmNum}: ${formatPaceShort(kmLast)}/km`
                            : `${tr('Steady target', 'Target rata')}: ${formatPaceShort(km1)}/km`;
                        })()}
                      </div>
                      <div className="setting-pill-row">
                        <button
                          type="button"
                          className="setting-pill-btn"
                          aria-expanded={showSplitBand}
                          onClick={() => setShowSplitBand((v) => !v)}
                        >
                          <i className={showSplitBand ? 'ri-arrow-up-s-line' : 'ri-list-ordered'} aria-hidden="true" />{' '}
                          {showSplitBand
                            ? tr('Hide Split Table', 'Tutup Tabel Split')
                            : tr('View KM Split Table', 'Lihat Tabel Split KM')}
                        </button>
                        <button
                          type="button"
                          className="setting-pill-btn setting-pill-btn-accent"
                          onClick={() => {
                            const finMin = goal.targetFinishMin ?? 30;
                            const avgPace = Math.round((finMin * 60) / Math.max(1, goal.targetDistanceKm));
                            void manager.setActivityMode(ACTIVITY_MODES.RUN);
                            manager.setRunIntent('race');
                            void manager.updatePreferences({ coachStyle: 'race' });
                            void manager.updatePaceGuardrail({ enabled: false });
                            void manager.updateVirtualPacer({
                              enabled: true,
                              targetPaceSecPerKm: Math.max(180, Math.min(720, avgPace)),
                            });
                            void manager.updateWorkoutGoal({ halfwayAlert: true });
                            setRaceActivatedHint(true);
                            window.setTimeout(() => setRaceActivatedHint(false), 2600);
                          }}
                        >
                          <i className="ri-flag-2-fill" aria-hidden="true" />{' '}
                          {raceActivatedHint
                            ? tr('Race Day Active ✓', 'Mode Race Day Aktif ✓')
                            : tr('Apply Race Day Mode', 'Aktifkan Race Day')}
                        </button>
                      </div>
                      {showSplitBand && (() => {
                        const rows = buildRacePaceBand(
                          goal.targetDistanceKm,
                          goal.targetFinishMin ?? 30,
                          goal.pacingStrategy ?? 'even'
                        );
                        if (rows.length === 0) return null;
                        return (
                          <div className="race-band-table-wrap">
                            <table className="race-band-table tabular-nums">
                              <thead>
                                <tr>
                                  <th>KM</th>
                                  <th>{tr('Target Pace', 'Target Pace')}</th>
                                  <th>{tr('Clock', 'Waktu')}</th>
                                  <th>{tr('Phase', 'Fase')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {rows.map((r) => (
                                  <tr key={r.kmIndex}>
                                    <td>{r.kmLabel}</td>
                                    <td>{formatPaceShort(r.targetPaceSecPerKm)}/km</td>
                                    <td>{formatDuration(r.cumulativeSec * 1000)}</td>
                                    <td>
                                      <span className={`race-phase-tag phase-${r.phase}`}>
                                        {r.phase === 'start'
                                          ? tr('Easy', 'Santai')
                                          : r.phase === 'push'
                                            ? tr('Push', 'Dorong')
                                            : r.phase === 'final'
                                              ? tr('Finish', 'Finis')
                                              : tr('Steady', 'Stabil')}
                                      </span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        );
                      })()}
                      {guardrail.enabled && (
                        <div className="setting-pill-row">
                          <span className="setting-desc">
                            {tr(
                              'Manual Pace Zone is currently overriding this strategy.',
                              'Zona Pace manual saat ini menggantikan strategi ini.'
                            )}
                          </span>
                          <button
                            type="button"
                            className="setting-pill-btn"
                            onClick={() => void manager.updatePaceGuardrail({ enabled: false })}
                          >
                            {tr('Use Strategy', 'Pakai Strategi')}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
              {goal.type === 'time' && (
                <div className="rw-input-pair setting-inline-controls">
                  <span>{tr('Target (Min)', 'Target (Mnt)')}</span>
                  <NumericStepperInput
                    value={goal.targetDurationMin}
                    min={5}
                    max={240}
                    step={5}
                    ariaLabel="Target duration minutes"
                    compact
                    onChange={(mins) => void manager.updateWorkoutGoal({ targetDurationMin: mins })}
                  />
                </div>
              )}
              {goal.type !== 'none' && (
                <label className="setting-subtoggle" htmlFor="toggle-halfway">
                  <span>{tr('Halfway (50%) Turnaround Alert', 'Alarm Putar Balik 50% (Halfway)')}</span>
                  <input
                    id="toggle-halfway"
                    type="checkbox"
                    className="switch-input"
                    checked={goal.halfwayAlert}
                    onChange={(e) => void manager.updateWorkoutGoal({ halfwayAlert: e.target.checked })}
                  />
                </label>
              )}
            </div>
          </div>

          <div className="setting-item-block">
            <label className="setting-item" htmlFor="toggle-pace-guardrail">
              <div className="setting-row-left">
                <span className="setting-icon-inline" aria-hidden="true">
                  <i className="ri-shield-check-line" />
                </span>
                <div className="setting-copy">
                  <div className="setting-title">{tr('Pace Zone (Run Mode)', 'Zona Pace (Mode Run)')}</div>
                  <div className="setting-desc">
                    {guardrail.enabled
                      ? `${formatPaceShort(guardrail.minPaceSecPerKm)} – ${formatPaceShort(guardrail.maxPaceSecPerKm)} /km`
                      : tr('Voice alert if you run too fast or too slow.', 'Pengingat suara jika lari terlalu cepat atau terlalu pelan.')}
                  </div>
                </div>
              </div>
              <input
                id="toggle-pace-guardrail"
                type="checkbox"
                className="switch-input"
                checked={guardrail.enabled}
                onChange={(e) => void manager.updatePaceGuardrail({ enabled: e.target.checked })}
              />
            </label>
            {guardrail.enabled && (
              <div className="setting-inline-stack">
                <div className="rw-input-pair setting-inline-controls">
                  <span>{tr('Calibrate 5K (Min)', 'Kalibrasi 5K (Mnt)')}</span>
                  <NumericStepperInput
                    value={calib5kMin}
                    min={15}
                    max={55}
                    step={1}
                    ariaLabel="Recent or target 5K time minutes"
                    compact
                    onChange={(mins) => {
                      void manager.updatePreferences({ reference5kSec: mins * 60 });
                    }}
                  />
                </div>
                <div className="setting-pill-row" role="group" aria-label="Apply calibrated pace zone">
                  {(() => {
                    const zones = calibratePaceZonesFrom5k(calib5kMin * 60);
                    return (
                      [
                        ['Easy', zones.easy],
                        ['Steady', zones.steady],
                        ['Tempo', zones.tempo],
                      ] as const
                    ).map(([label, band]) => (
                      <button
                        key={label}
                        type="button"
                        className="setting-pill-btn tabular-nums"
                        aria-pressed={
                          guardrail.minPaceSecPerKm === band.minPaceSecPerKm &&
                          guardrail.maxPaceSecPerKm === band.maxPaceSecPerKm
                        }
                        onClick={() => {
                          void manager.updatePreferences({ reference5kSec: calib5kMin * 60 });
                          void manager.updatePaceGuardrail({
                            minPaceSecPerKm: band.minPaceSecPerKm,
                            maxPaceSecPerKm: band.maxPaceSecPerKm,
                          });
                          if (label === 'Tempo') {
                            void manager.updateTempoConfig({
                              targetPaceSecPerKm: Math.round(
                                (band.minPaceSecPerKm + band.maxPaceSecPerKm) / 2
                              ),
                            });
                          }
                        }}
                      >
                        {label} {formatPaceShort(band.minPaceSecPerKm)}
                      </button>
                    ));
                  })()}
                </div>
                <div className="setting-pill-row" role="group" aria-label="Pace guardrail presets">
                  {Object.values(PACE_GUARDRAIL_PRESETS).map((pr) => (
                    <button
                      key={pr.id}
                      type="button"
                      className="setting-pill-btn"
                      aria-pressed={
                        guardrail.minPaceSecPerKm === pr.minPaceSecPerKm &&
                        guardrail.maxPaceSecPerKm === pr.maxPaceSecPerKm
                      }
                      onClick={() =>
                        void manager.updatePaceGuardrail({
                          minPaceSecPerKm: pr.minPaceSecPerKm,
                          maxPaceSecPerKm: pr.maxPaceSecPerKm,
                        })
                      }
                    >
                      {pr.label}
                    </button>
                  ))}
                </div>
                <div className="rw-time-inputs setting-inline-controls">
                  <div className="rw-input-pair">
                    <span>{tr('Fast Min', 'Cepat Mnt')}</span>
                    <NumericStepperInput
                      value={Math.floor(guardrail.minPaceSecPerKm / 60)}
                      min={3}
                      max={12}
                      step={1}
                      ariaLabel="Guardrail fastest pace minutes"
                      compact
                      onChange={(m) =>
                        void manager.updatePaceGuardrail({
                          minPaceSecPerKm: m * 60 + (guardrail.minPaceSecPerKm % 60),
                        })
                      }
                    />
                  </div>
                  <div className="rw-input-pair">
                    <span>{tr('Fast Sec', 'Cepat Dtk')}</span>
                    <NumericStepperInput
                      value={guardrail.minPaceSecPerKm % 60}
                      min={0}
                      max={55}
                      step={5}
                      ariaLabel="Guardrail fastest pace seconds"
                      compact
                      onChange={(s) =>
                        void manager.updatePaceGuardrail({
                          minPaceSecPerKm: Math.floor(guardrail.minPaceSecPerKm / 60) * 60 + s,
                        })
                      }
                    />
                  </div>
                </div>
                <div className="rw-time-inputs setting-inline-controls">
                  <div className="rw-input-pair">
                    <span>{tr('Slow Min', 'Pelan Mnt')}</span>
                    <NumericStepperInput
                      value={Math.floor(guardrail.maxPaceSecPerKm / 60)}
                      min={4}
                      max={14}
                      step={1}
                      ariaLabel="Guardrail slowest pace minutes"
                      compact
                      onChange={(m) =>
                        void manager.updatePaceGuardrail({
                          maxPaceSecPerKm: m * 60 + (guardrail.maxPaceSecPerKm % 60),
                        })
                      }
                    />
                  </div>
                  <div className="rw-input-pair">
                    <span>{tr('Slow Sec', 'Pelan Dtk')}</span>
                    <NumericStepperInput
                      value={guardrail.maxPaceSecPerKm % 60}
                      min={0}
                      max={55}
                      step={5}
                      ariaLabel="Guardrail slowest pace seconds"
                      compact
                      onChange={(s) =>
                        void manager.updatePaceGuardrail({
                          maxPaceSecPerKm: Math.floor(guardrail.maxPaceSecPerKm / 60) * 60 + s,
                        })
                      }
                    />
                  </div>
                </div>
                <div className="setting-desc">
                  {tr(
                    'Calibrated zones are general estimates — faster pace = smaller number (e.g. 6:00 is faster than 7:00/km).',
                    'Zona kalibrasi bersifat estimasi umum — pace lebih cepat = angka lebih kecil (mis. 6:00 lebih cepat dari 7:00/km).'
                  )}
                </div>
                {guardrail.minPaceSecPerKm >= guardrail.maxPaceSecPerKm && (
                  <div className="warning-strip" style={{ marginTop: 4 }}>
                    <i className="ri-alert-line" aria-hidden="true" />
                    <span>
                      {tr(
                        'Fast pace must be smaller (faster) than Slow pace.',
                        'Batas Pace Cepat harus lebih kecil (lebih cepat) dari batas Pace Pelan.'
                      )}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="setting-item-block">
            <label className="setting-item" htmlFor="toggle-virtual-pacer">
              <div className="setting-row-left">
                <span className="setting-icon-inline" aria-hidden="true">
                  <i className="ri-ghost-line" />
                </span>
                <div className="setting-copy">
                  <div className="setting-title">{tr('Virtual Pacer', 'Virtual Pacer')}</div>
                  <div className="setting-desc">{tr('Live ahead/behind gap vs target pace.', 'Selisih jarak di depan/belakang target pace.')}</div>
                </div>
              </div>
              <input
                id="toggle-virtual-pacer"
                type="checkbox"
                className="switch-input"
                checked={pacer.enabled}
                onChange={(e) => void manager.updateVirtualPacer({ enabled: e.target.checked })}
              />
            </label>
            {pacer.enabled && (
              <div className="rw-time-inputs setting-inline-controls">
                <div className="rw-input-pair">
                  <span>{tr('Min', 'Mnt')}</span>
                  <NumericStepperInput
                    value={pacerMin}
                    min={2}
                    max={11}
                    step={1}
                    ariaLabel="Virtual pacer pace minutes"
                    compact
                    onChange={(m) => void manager.updateVirtualPacer({ targetPaceSecPerKm: m * 60 + pacerSec })}
                  />
                </div>
                <div className="rw-input-pair">
                  <span>{tr('Sec', 'Dtk')}</span>
                  <NumericStepperInput
                    value={pacerSec}
                    min={0}
                    max={55}
                    step={5}
                    ariaLabel="Virtual pacer pace seconds"
                    compact
                    onChange={(s) => void manager.updateVirtualPacer({ targetPaceSecPerKm: pacerMin * 60 + s })}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="setting-item-block">
            <label className="setting-item" htmlFor="toggle-hydration">
              <div className="setting-row-left">
                <span className="setting-icon-inline" aria-hidden="true">
                  <i className="ri-drop-line" />
                </span>
                <div className="setting-copy">
                  <div className="setting-title">{tr('Hydration & Fuel', 'Pengingat Minum & Gel')}</div>
                  <div className="setting-desc">{tr('Voice reminder to drink or take gel.', 'Alarm suara berkala untuk minum saat long run.')}</div>
                </div>
              </div>
              <input
                id="toggle-hydration"
                type="checkbox"
                className="switch-input"
                checked={hydration.enabled}
                onChange={(e) => void manager.updateHydrationAlert({ enabled: e.target.checked })}
              />
            </label>
            {hydration.enabled && (
              <div className="rw-input-pair setting-inline-controls">
                <span>{tr('Every (Min)', 'Tiap (Mnt)')}</span>
                <NumericStepperInput
                  value={hydration.intervalMinutes}
                  min={5}
                  max={60}
                  step={5}
                  ariaLabel="Hydration reminder interval minutes"
                  compact
                  onChange={(mins) => void manager.updateHydrationAlert({ intervalMinutes: mins })}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="settings-group">
        <p className="settings-group-label">{tr('Recording Controls', 'Kontrol Rekam')}</p>
        <div className="settings-list-group">
          <label className="setting-item" htmlFor="toggle-countdown">
            <div className="setting-row-left">
              <span className="setting-icon-inline" aria-hidden="true">
                <i className="ri-timer-flash-line" />
              </span>
              <div className="setting-copy">
                <div className="setting-title">{tr('3-Second Countdown', 'Hitung Mundur 3 Detik')}</div>
                <div className="setting-desc">{tr('3-2-1 lead-in before GPS recording starts.', 'Jeda 3-2-1 sebelum perekaman GPS dimulai.')}</div>
              </div>
            </div>
            <input
              id="toggle-countdown"
              type="checkbox"
              className="switch-input"
              checked={Boolean(uiPrefs.countdownEnabled)}
              onChange={(e) => void manager.updatePreferences({ countdownEnabled: e.target.checked })}
            />
          </label>

          <label className="setting-item" htmlFor="toggle-auto-pause">
            <div className="setting-row-left">
              <span className="setting-icon-inline" aria-hidden="true">
                <i className="ri-pause-circle-line" />
              </span>
              <div className="setting-copy">
                <div className="setting-title">{tr('Auto-Pause', 'Jeda Otomatis')}</div>
                <div className="setting-desc">{tr('Pause after 7s stopped; resume when moving.', 'Jeda otomatis saat berhenti 7 detik, lanjut saat bergerak.')}</div>
              </div>
            </div>
            <input
              id="toggle-auto-pause"
              type="checkbox"
              className="switch-input"
              checked={Boolean(uiPrefs.autoPauseEnabled)}
              onChange={(e) => void manager.updatePreferences({ autoPauseEnabled: e.target.checked })}
            />
          </label>

          <label className="setting-item" htmlFor="toggle-auto-lock">
            <div className="setting-row-left">
              <span className="setting-icon-inline" aria-hidden="true">
                <i className="ri-lock-line" />
              </span>
              <div className="setting-copy">
                <div className="setting-title">{tr('Auto Pocket Lock', 'Kunci Saku Otomatis')}</div>
                <div className="setting-desc">{tr('Dims & locks screen 15s into your run.', 'Redupkan & kunci sentuhan layar setelah 15 detik lari.')}</div>
              </div>
            </div>
            <input
              id="toggle-auto-lock"
              type="checkbox"
              className="switch-input"
              checked={uiPrefs.autoLockEnabled !== false}
              onChange={(e) => void manager.updatePreferences({ autoLockEnabled: e.target.checked })}
            />
          </label>
        </div>
      </div>
    </>
  );
}
