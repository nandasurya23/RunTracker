'use client';

import { useEffect, useMemo, useState } from 'react';
import { NumericStepperInput } from '@/components/NumericStepperInput';
import {
  BEGINNER_5K_LADDER,
  computeRunWalkProgression,
  type BeginnerLadderStage,
} from '@/engines/interval-presets';
import { useI18n } from '@/lib/i18n';
import type {
  RunWalkConfig,
  SavedActivityRecord,
  WorkoutManager,
} from '@/engines/workout-manager';

interface RunWalkSheetProps {
  open: boolean;
  config: RunWalkConfig;
  activities?: ReadonlyArray<SavedActivityRecord>;
  manager: WorkoutManager;
  onClose: () => void;
}

export function RunWalkSheet({
  open,
  config,
  activities = [],
  manager,
  onClose,
}: RunWalkSheetProps) {
  const { tr } = useI18n();
  const progression = useMemo(() => computeRunWalkProgression(activities), [activities]);
  const [runMin, setRunMin] = useState(1);
  const [runSec, setRunSec] = useState(0);
  const [walkMin, setWalkMin] = useState(1);
  const [walkSec, setWalkSec] = useState(0);
  const [coolMin, setCoolMin] = useState(2);
  const [coolSec, setCoolSec] = useState(0);
  const [rounds, setRounds] = useState(0);
  const [startWith, setStartWith] = useState<'run' | 'walk'>('run');

  useEffect(() => {
    if (!open) return;
    setRunMin(Math.floor((config.runDurationSec ?? 60) / 60));
    setRunSec((config.runDurationSec ?? 60) % 60);
    setWalkMin(Math.floor((config.walkDurationSec ?? 60) / 60));
    setWalkSec((config.walkDurationSec ?? 60) % 60);
    setCoolMin(Math.floor((config.cooldownDurationSec ?? 120) / 60));
    setCoolSec((config.cooldownDurationSec ?? 120) % 60);
    setRounds(config.targetRounds ?? 0);
    setStartWith(config.startWith === 'walk' ? 'walk' : 'run');
  }, [open, config]);

  if (!open) return null;

  const handleApply = () => {
    const runDurationSec = Math.max(15, runMin * 60 + runSec);
    const walkDurationSec = Math.max(15, walkMin * 60 + walkSec);
    const cooldownDurationSec = Math.max(0, coolMin * 60 + coolSec);
    void manager.updateRunWalkConfig({
      presetId: 'custom',
      runDurationSec,
      walkDurationSec,
      cooldownDurationSec,
      targetRounds: rounds,
      startWith,
    });
    onClose();
  };

  const applyLadderStage = (st: BeginnerLadderStage) => {
    setRunMin(Math.floor(st.runDurationSec / 60));
    setRunSec(st.runDurationSec % 60);
    setWalkMin(Math.floor(st.walkDurationSec / 60));
    setWalkSec(st.walkDurationSec % 60);
    setCoolMin(Math.floor(st.cooldownDurationSec / 60));
    setCoolSec(st.cooldownDurationSec % 60);
    setRounds(st.targetRounds);
    setStartWith(st.stage <= 3 ? 'walk' : 'run');
  };

  return (
    <div
      className="bottom-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="runwalk-sheet-title"
      hidden={!open}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bottom-sheet-card bottom-sheet-tall">
        <div className="sheet-header">
          <h2 id="runwalk-sheet-title" className="sheet-title">
            {tr('Run-Walk Guide Setup', 'Atur Panduan Run-Walk')}
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close Run-Walk settings"
            onClick={onClose}
          >
            <i className="ri-close-line" aria-hidden="true" />
          </button>
        </div>

        <div className="settings-list">
          <div className="rw-field-row">
            <div>
              <div className="setting-title">
                {tr('0 → 5K Beginner Ladder', 'Tangga Pemula 0 → 5K')} ·{' '}
                {tr(
                  `Rec: Stage ${progression.recommendedStage.stage}`,
                  `Saran: Tahap ${progression.recommendedStage.stage}`
                )}
              </div>
              <div className="setting-desc">
                {tr(
                  `${progression.completedSessions} comfortable Run-Walk sessions done (advance every 3 easy/moderate runs).`,
                  `${progression.completedSessions} sesi Run-Walk nyaman selesai (naik tahap tiap 3 sesi santai/sedang).`
                )}
              </div>
            </div>
            <div className="setting-pill-row" role="group" aria-label="Beginner 5K progression stages">
              {BEGINNER_5K_LADDER.map((st) => {
                const isSelected =
                  runMin * 60 + runSec === st.runDurationSec &&
                  walkMin * 60 + walkSec === st.walkDurationSec &&
                  rounds === st.targetRounds;
                const isRec = st.stage === progression.recommendedStage.stage;
                return (
                  <button
                    key={st.stage}
                    type="button"
                    className="setting-pill-btn tabular-nums"
                    aria-pressed={isSelected}
                    onClick={() => applyLadderStage(st)}
                  >
                    {isRec ? '★ ' : ''}
                    {st.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rw-field-row">
            <div className="setting-title">{tr('Run Interval', 'Durasi Lari')}</div>
            <div className="rw-time-inputs">
              <div className="rw-input-pair">
                <span>{tr('Min', 'Mnt')}</span>
                <NumericStepperInput
                  value={runMin}
                  min={0}
                  max={60}
                  step={1}
                  ariaLabel="Run minutes"
                  compact
                  onChange={setRunMin}
                />
              </div>
              <div className="rw-input-pair">
                <span>{tr('Sec', 'Dtk')}</span>
                <NumericStepperInput
                  value={runSec}
                  min={0}
                  max={59}
                  step={5}
                  ariaLabel="Run seconds"
                  compact
                  onChange={setRunSec}
                />
              </div>
            </div>
          </div>

          <div className="rw-field-row">
            <div className="setting-title">{tr('Walk Interval', 'Durasi Jalan')}</div>
            <div className="rw-time-inputs">
              <div className="rw-input-pair">
                <span>{tr('Min', 'Mnt')}</span>
                <NumericStepperInput
                  value={walkMin}
                  min={0}
                  max={60}
                  step={1}
                  ariaLabel="Walk minutes"
                  compact
                  onChange={setWalkMin}
                />
              </div>
              <div className="rw-input-pair">
                <span>{tr('Sec', 'Dtk')}</span>
                <NumericStepperInput
                  value={walkSec}
                  min={0}
                  max={59}
                  step={5}
                  ariaLabel="Walk seconds"
                  compact
                  onChange={setWalkSec}
                />
              </div>
            </div>
          </div>

          <div className="rw-field-row">
            <div>
              <div className="setting-title">{tr('Cool Down', 'Pendinginan')}</div>
              <div className="setting-desc">
                {tr(
                  'Easy walk at the end so your breathing settles (0 = Off).',
                  'Jalan santai di akhir sesi agar napas kembali tenang (0 = Mati).'
                )}
              </div>
            </div>
            <div className="rw-time-inputs">
              <div className="rw-input-pair">
                <span>{tr('Min', 'Mnt')}</span>
                <NumericStepperInput
                  value={coolMin}
                  min={0}
                  max={30}
                  step={1}
                  ariaLabel="Cool down minutes"
                  compact
                  onChange={setCoolMin}
                />
              </div>
              <div className="rw-input-pair">
                <span>{tr('Sec', 'Dtk')}</span>
                <NumericStepperInput
                  value={coolSec}
                  min={0}
                  max={59}
                  step={5}
                  ariaLabel="Cool down seconds"
                  compact
                  onChange={setCoolSec}
                />
              </div>
            </div>
          </div>

          <div className="rw-field-row">
            <label className="setting-title" htmlFor="rw-rounds-select">
              {tr('Rounds', 'Jumlah Ronde')}
            </label>
            <select
              id="rw-rounds-select"
              className="rw-select-input"
              value={rounds}
              onChange={(e) => setRounds(parseInt(e.target.value, 10) || 0)}
            >
              <option value={0}>
                {tr('Open (Repeat until Cool Down / Finish)', 'Bebas (Ulangi sampai Pendinginan / Selesai)')}
              </option>
              <option value={3}>3 {tr('Rounds', 'Ronde')}</option>
              <option value={4}>4 {tr('Rounds', 'Ronde')}</option>
              <option value={5}>5 {tr('Rounds', 'Ronde')}</option>
              <option value={7}>7 {tr('Rounds', 'Ronde')}</option>
              <option value={8}>8 {tr('Rounds', 'Ronde')}</option>
              <option value={10}>10 {tr('Rounds', 'Ronde')}</option>
            </select>
          </div>

          <div className="rw-field-row">
            <label className="setting-title" htmlFor="rw-start-with">
              {tr('Start With', 'Mulai Dengan')}
            </label>
            <select
              id="rw-start-with"
              className="rw-select-input"
              value={startWith}
              onChange={(e) => setStartWith(e.target.value === 'walk' ? 'walk' : 'run')}
            >
              <option value="run">{tr('Run first', 'Lari dulu')}</option>
              <option value="walk">{tr('Walk warm-up first', 'Jalan pemanasan dulu')}</option>
            </select>
          </div>
        </div>

        <button type="button" className="btn btn-primary btn-compact" onClick={handleApply}>
          {tr('Apply Guide Setup', 'Terapkan Pengaturan')}
        </button>
      </div>
    </div>
  );
}
