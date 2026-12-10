'use client';

import { useEffect, useState } from 'react';
import { NumericStepperInput } from '@/components/NumericStepperInput';
import type { RunWalkConfig, WorkoutManager } from '@/engines/workout-manager';

interface RunWalkSheetProps {
  open: boolean;
  config: RunWalkConfig;
  manager: WorkoutManager;
  onClose: () => void;
}

export function RunWalkSheet({ open, config, manager, onClose }: RunWalkSheetProps) {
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
            Run-Walk Guide Setup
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
          <div className="rw-field-card">
            <div className="setting-title">Run Interval</div>
            <div className="rw-time-inputs">
              <div className="rw-input-pair">
                <span>Min</span>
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
                <span>Sec</span>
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

          <div className="rw-field-card">
            <div className="setting-title">Walk Interval</div>
            <div className="rw-time-inputs">
              <div className="rw-input-pair">
                <span>Min</span>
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
                <span>Sec</span>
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

          <div className="rw-field-card">
            <div>
              <div className="setting-title">Cool Down</div>
              <div className="setting-desc">
                Easy walk at the end so your breathing settles (0 = Off).
              </div>
            </div>
            <div className="rw-time-inputs">
              <div className="rw-input-pair">
                <span>Min</span>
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
                <span>Sec</span>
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

          <div className="rw-field-card">
            <label className="setting-title" htmlFor="rw-rounds-select">
              Rounds
            </label>
            <select
              id="rw-rounds-select"
              className="rw-select-input"
              value={rounds}
              onChange={(e) => setRounds(parseInt(e.target.value, 10) || 0)}
            >
              <option value={0}>Open (Repeat until Cool Down / Finish)</option>
              <option value={3}>3 Rounds</option>
              <option value={5}>5 Rounds</option>
              <option value={8}>8 Rounds</option>
              <option value={10}>10 Rounds</option>
            </select>
          </div>

          <div className="rw-field-card">
            <label className="setting-title" htmlFor="rw-start-with">
              Start With
            </label>
            <select
              id="rw-start-with"
              className="rw-select-input"
              value={startWith}
              onChange={(e) => setStartWith(e.target.value === 'walk' ? 'walk' : 'run')}
            >
              <option value="run">Run first</option>
              <option value="walk">Walk warm-up first</option>
            </select>
          </div>
        </div>

        <button type="button" className="btn btn-primary btn-compact" onClick={handleApply}>
          Apply Guide Setup
        </button>
      </div>
    </div>
  );
}
