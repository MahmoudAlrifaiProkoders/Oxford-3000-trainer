import { useState } from 'react';
import { applyOverrideToCard } from '../engine/db';
import { isCardMastered } from '../engine/scheduler';
import type { CardOverride, PlacementRecord, ProgressRecord, WordCard } from '../types';

interface MyWordsViewProps {
  cards: WordCard[];
  progressMap: Map<string, ProgressRecord>;
  placementMap: Map<string, PlacementRecord>;
  overrideMap: Map<string, CardOverride>;
  onEditCard: (card: WordCard) => void;
}

export function MyWordsView({
  cards,
  progressMap,
  placementMap,
  overrideMap,
  onEditCard,
}: MyWordsViewProps) {
  const [query, setQuery] = useState('');

  const filtered = cards.filter((base) => {
    const card = applyOverrideToCard(base, overrideMap.get(base.id));
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      card.word.toLowerCase().includes(q) ||
      card.arabic.includes(q) ||
      card.definitionEn.toLowerCase().includes(q)
    );
  });

  function getStatusLabel(cardId: string): string {
    const prog = progressMap.get(cardId);
    if (prog) {
      if (isCardMastered(prog)) return 'محفوظة';
      if (prog.lastRating === 'Again') return 'تحتاج إعادة';
      return 'قيد المراجعة';
    }
    const pl = placementMap.get(cardId);
    if (pl?.status === 'skipped') return 'تخطّيتها';
    if (pl?.status === 'study') return 'للدراسة';
    return 'غير مختبرة';
  }

  return (
    <section className="card">
      <div className="field">
        <label htmlFor="word-search">بحث في أول {cards.length} كلمة من A1</label>
        <input
          id="word-search"
          className="input-field"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ابحث بالإنجليزي أو العربي…"
        />
      </div>

      <div className="card-scroll">
        <div className="list-stack">
          {filtered.map((base) => {
            const ov = overrideMap.get(base.id);
            const card = applyOverrideToCard(base, ov);
            const status = getStatusLabel(base.id);
            return (
              <div key={base.id} className="word-row">
                <div className="word-row-main">
                  <div>
                    <span className="word-row-en">{card.word}</span>{' '}
                    <span className="badge">{status}</span>
                    {ov && <span className="badge warn" style={{ marginRight: 4 }}>معدّلة</span>}
                  </div>
                  <div className="word-row-ar">{card.arabic}</div>
                </div>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => onEditCard(card)}
                >
                  تعديل
                </button>
              </div>
            );
          })}
          {filtered.length === 0 && (
            <p className="mute" style={{ textAlign: 'center' }}>
              لا توجد نتائج مطابقة.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
