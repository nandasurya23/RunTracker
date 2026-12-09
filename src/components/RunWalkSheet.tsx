'use client';

import { useEffect, useState } from 'react';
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
    const runDurationSec = Math.max(10, runMin * 60 + runSec);
    const walkDurationSec = Math.max(10, walkMin * 60 + walkSec);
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
              <label className="rw-input-pair">
                <span>Min</span>
                <input
                  type="number"
                  min={0}
                  max={60}
                  inputMode="numeric"
                  className="rw-num-input tabular-nums"
                  value={runMin}
                  onChange={(e) => setRunMin(Math.max(0, parseInt(e.target.value, 10) || 0))}
                />
              </label>
              <label className="rw-input-pair">
                <span>Sec</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  inputMode="numeric"
                  className="rw-num-input tabular-nums"
                  value={runSec}
                  onChange={(e) =>
                    setRunSec(Math.min(59, Math.max(0, parseInt(e.target.value, 10) || 0)))
                  }
                />
              </label>
            </div>
          </div>

          <div className="rw-field-card">
            <div className="setting-title">Walk Interval</div>
            <div className="rw-time-inputs">
              <label className="rw-input-pair">
                <span>Min</span>
                <input
                  type="number"
                  min={0}
                  max={60}
                  inputMode="numeric"
                  className="rw-num-input tabular-nums"
                  value={walkMin}
                  onChange={(e) => setWalkMin(Math.max(0, parseInt(e.target.value, 10) || 0))}
                />
              </label>
              <label className="rw-input-pair">
                <span>Sec</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  inputMode="numeric"
                  className="rw-num-input tabular-nums"
                  value={walkSec}
                  onChange={(e) =>
                    setWalkSec(Math.min(59, Math.max(0, parseInt(e.target.value, 10) || 0)))
                  }
                />
              </label>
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
              <label className="rw-input-pair">
                <span>Min</span>
                <input
                  type="number"
                  min={0}
                  max={30}
                  inputMode="numeric"
                  className="rw-num-input tabular-nums"
                  value={coolMin}
                  onChange={(e) => setCoolMin(Math.max(0, parseInt(e.target.value, 10) || 0))}
                />
              </label>
              <label className="rw-input-pair">
                <span>Sec</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  inputMode="numeric"
                  className="rw-num-input tabular-nums"
                  value={coolSec}
                  onChange={(e) =>
                    setCoolSec(Math.min(59, Math.max(0, parseInt(e.target.value, 10) || 0)))
                  }
                />
              </label>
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
