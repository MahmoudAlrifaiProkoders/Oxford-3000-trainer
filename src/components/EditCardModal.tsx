import { useState } from 'react';
import type { CardOverride, WordCard } from '../types';

interface EditCardModalProps {
  card: WordCard;
  existingOverride?: CardOverride;
  onSave: (override: CardOverride) => Promise<void>;
  onClose: () => void;
}

export function EditCardModal({
  card,
  existingOverride,
  onSave,
  onClose,
}: EditCardModalProps) {
  const [arabic, setArabic] = useState(existingOverride?.arabic ?? card.arabic);
  const [definitionEn, setDefinitionEn] = useState(
    existingOverride?.definitionEn ?? card.definitionEn
  );
  const [exampleEn, setExampleEn] = useState(
    existingOverride?.exampleEn ?? card.exampleEn
  );
  const [ipa, setIpa] = useState(existingOverride?.ipa ?? card.ipa);
  const [flagNote, setFlagNote] = useState(existingOverride?.flagNote ?? '');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        cardId: card.id,
        arabic: arabic.trim() || card.arabic,
        definitionEn: definitionEn.trim() || card.definitionEn,
        exampleEn: exampleEn.trim() || card.exampleEn,
        ipa: ipa.trim() || card.ipa,
        flagged: true,
        flagNote: flagNote.trim() || undefined,
        updatedAt: new Date().toISOString(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="edit-card-title">
      <form className="modal-card" onSubmit={handleSubmit}>
        <div className="card-top-row">
          <h2 id="edit-card-title" className="modal-title">
            في غلط / تعديل «{card.word}»
          </h2>
          <button type="button" className="icon-btn ghost" onClick={onClose} aria-label="إغلاق">
            ✕
          </button>
        </div>

        <p className="mute" style={{ margin: 0, fontSize: '0.86rem' }}>
          تعديلاتك تُحفظ محلياً ولن يمسحها أي تحديث للمحتوى.
        </p>

        <div className="field">
          <label htmlFor="edit-arabic">المعنى بالعربية</label>
          <input
            id="edit-arabic"
            className="input-field"
            value={arabic}
            onChange={(e) => setArabic(e.target.value)}
            required
          />
        </div>

        <div className="field">
          <label htmlFor="edit-def">الشرح الإنجليزي</label>
          <input
            id="edit-def"
            className="input-field ltr-input"
            value={definitionEn}
            onChange={(e) => setDefinitionEn(e.target.value)}
            required
          />
        </div>

        <div className="field">
          <label htmlFor="edit-ex">جملة المثال</label>
          <textarea
            id="edit-ex"
            className="textarea-field ltr-input"
            value={exampleEn}
            onChange={(e) => setExampleEn(e.target.value)}
            required
          />
        </div>

        <div className="field">
          <label htmlFor="edit-ipa">اللفظ (IPA)</label>
          <input
            id="edit-ipa"
            className="input-field ltr-input"
            value={ipa}
            onChange={(e) => setIpa(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="edit-note">ملاحظة اختيارية عن الغلط</label>
          <input
            id="edit-note"
            className="input-field"
            value={flagNote}
            onChange={(e) => setFlagNote(e.target.value)}
            placeholder="مثلاً: المعنى الأشيع مختلف"
          />
        </div>

        <div className="card-foot">
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? 'جارٍ الحفظ…' : 'حفظ التعديل'}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            إلغاء
          </button>
        </div>
      </form>
    </div>
  );
}
