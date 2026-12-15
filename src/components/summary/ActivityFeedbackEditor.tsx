'use client';

import type { EffortRating } from '@/engines/workout-manager';
import type { ShoeRecord } from '@/lib/shoe-tracker';
import { useI18n } from '@/lib/i18n';
import { GlossaryHint } from '@/components/GlossaryHint';

interface ActivityFeedbackEditorProps {
  isFinished: boolean;
  saving: boolean;
  effortRating: EffortRating;
  bodyFeel: 'fresh' | 'sore' | 'pain' | null;
  noteDraft: string;
  noteSavedHint: boolean;
  activeShoes: ReadonlyArray<ShoeRecord>;
  selectedShoeId: string | null;
  onSelectEffort: (rating: EffortRating) => void;
  onSelectBodyFeel: (feel: 'fresh' | 'sore' | 'pain') => void;
  onNoteChange: (val: string) => void;
  onSaveDetailNote: () => void;
  onSelectShoe: (shoeId: string) => void;
}

export function ActivityFeedbackEditor({
  isFinished,
  saving,
  effortRating,
  bodyFeel,
  noteDraft,
  noteSavedHint,
  activeShoes,
  selectedShoeId,
  onSelectEffort,
  onSelectBodyFeel,
  onNoteChange,
  onSaveDetailNote,
  onSelectShoe,
}: ActivityFeedbackEditorProps) {
  const { tr } = useI18n();

  return (
    <>
      <div className="effort-section">
        <h2 className="section-heading" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span>{tr('EFFORT (TALK TEST)', 'RASA USAHA (TALK TEST)')}</span>
          <GlossaryHint term="talk_test" />
        </h2>
        <div className="effort-grid">
          <button
            type="button"
            className="effort-chip"
            data-effort="easy"
            aria-pressed={effortRating === 'easy'}
            disabled={saving}
            onClick={() => onSelectEffort('easy')}
          >
            <strong>{tr('Easy', 'Santai')}</strong>
            <span>{tr('Full sentences', 'Bisa ngobrol lancar')}</span>
          </button>
          <button
            type="button"
            className="effort-chip"
            data-effort="moderate"
            aria-pressed={effortRating === 'moderate'}
            disabled={saving}
            onClick={() => onSelectEffort('moderate')}
          >
            <strong>{tr('Moderate', 'Sedang')}</strong>
            <span>{tr('Short phrases', 'Kalimat pendek')}</span>
          </button>
          <button
            type="button"
            className="effort-chip"
            data-effort="hard"
            aria-pressed={effortRating === 'hard'}
            disabled={saving}
            onClick={() => onSelectEffort('hard')}
          >
            <strong>{tr('Hard', 'Berat')}</strong>
            <span>{tr('Few words', 'Terengah-engah')}</span>
          </button>
        </div>
      </div>

      <div className="effort-section">
        <h2 className="section-heading">{tr('BODY FEEL', 'KONDISI TUBUH')}</h2>
        <div className="effort-grid">
          <button
            type="button"
            className="effort-chip"
            data-effort="easy"
            aria-pressed={bodyFeel === 'fresh'}
            disabled={saving}
            onClick={() => onSelectBodyFeel('fresh')}
          >
            <strong>{tr('Fresh', 'Segar')}</strong>
            <span>{tr('Legs felt normal', 'Kaki terasa normal')}</span>
          </button>
          <button
            type="button"
            className="effort-chip"
            data-effort="moderate"
            aria-pressed={bodyFeel === 'sore'}
            disabled={saving}
            onClick={() => onSelectBodyFeel('sore')}
          >
            <strong>{tr('Tight / Sore', 'Pegal / Kaku')}</strong>
            <span>{tr('Mild muscle fatigue', 'Lelah otot ringan')}</span>
          </button>
          <button
            type="button"
            className="effort-chip"
            data-effort="hard"
            aria-pressed={bodyFeel === 'pain'}
            disabled={saving}
            onClick={() => onSelectBodyFeel('pain')}
          >
            <strong>{tr('Pain / Discomfort', 'Nyeri')}</strong>
            <span>{tr('Flag for rest', 'Tandai untuk istirahat')}</span>
          </button>
        </div>
      </div>

      <div className="effort-section">
        <h2 className="section-heading">{tr('NOTE', 'CATATAN')}</h2>
        <div className="shoe-add-row">
          <input
            type="text"
            className="text-input"
            value={noteDraft}
            maxLength={140}
            disabled={saving}
            placeholder={tr('e.g. Morning easy loop, felt smooth', 'mis. Lari pagi santai, napas lega')}
            onChange={(e) => onNoteChange(e.target.value)}
            onBlur={onSaveDetailNote}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !isFinished) onSaveDetailNote();
            }}
          />
          {!isFinished && (
            <button
              type="button"
              className="btn btn-secondary btn-compact"
              style={{ width: 'auto' }}
              onClick={onSaveDetailNote}
            >
              {noteSavedHint ? tr('Saved', 'Tersimpan') : tr('Save', 'Simpan')}
            </button>
          )}
        </div>
      </div>

      {activeShoes.length > 0 && (
        <div className="effort-section">
          <h2 className="section-heading">{tr('SHOE', 'SEPATU')}</h2>
          <div className="setting-pill-row">
            {activeShoes.map((sh) => (
              <button
                key={sh.id}
                type="button"
                className="setting-pill-btn"
                aria-pressed={selectedShoeId === sh.id}
                disabled={saving}
                onClick={() => onSelectShoe(sh.id)}
              >
                <i className="ri-footprint-line" aria-hidden="true" /> {sh.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
