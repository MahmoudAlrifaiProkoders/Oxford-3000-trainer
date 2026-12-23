import { useCallback, useEffect, useMemo, useState } from 'react';
import { EditCardModal } from './components/EditCardModal';
import { MyWordsView } from './components/MyWordsView';
import { PlacementCardView } from './components/PlacementCardView';
import { SettingsView } from './components/SettingsView';
import { WordCardView } from './components/WordCardView';
import a1Batch001 from './data/batches/a1-001.json';
import { buildDailyPlan, PLACEMENT_DAILY_BATCH } from './engine/dailyPlan';
import {
  applyMergedSnapshot,
  applyOverrideToCard,
  clearActiveSession,
  loadActiveSession,
  loadSettings,
  loadSnapshot,
  resetAllProgress,
  saveActiveSession,
  saveCardOverride,
  savePlacementRecord,
  saveReviewOutcome,
  saveSettings,
} from './engine/db';
import {
  applyReview,
  countDueTomorrow,
  isCardMastered,
  type SessionOutcome,
} from './engine/scheduler';
import { registerServiceWorker, type PwaUpdateHandle } from './engine/pwa';
import {
  DEFAULT_SETTINGS,
  type ActiveSessionState,
  type AppSettings,
  type CardOverride,
  type LocalDataSnapshot,
  type PlacementRecord,
  type PlacementStatus,
  type ProgressRecord,
  type ReviewLogEntry,
  type SessionQueueItem,
  type SessionSummaryItem,
  type WordCard,
} from './types';

const ACTIVE_CARDS = a1Batch001 as WordCard[];

type Screen = 'home' | 'session' | 'placement' | 'summary' | 'words' | 'settings';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export default function App() {
  const [loading, setLoading] = useState(true);
  const [screen, setScreen] = useState<Screen>('home');
  const [snapshot, setSnapshot] = useState<LocalDataSnapshot>({
    progress: [],
    reviewLogs: [],
    overrides: [],
    placement: [],
  });
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [savedSession, setSavedSession] = useState<ActiveSessionState | null>(null);

  // Active session state (shared across daily & placement modes)
  const [sessionMode, setSessionMode] = useState<'daily' | 'placement'>('daily');
  const [queue, setQueue] = useState<SessionQueueItem[]>([]);
  const [completedCount, setCompletedCount] = useState(0);
  const [totalInitial, setTotalInitial] = useState(0);
  const [summaryItems, setSummaryItems] = useState<SessionSummaryItem[]>([]);
  const [editingCard, setEditingCard] = useState<WordCard | null>(null);
  const [updateHandle, setUpdateHandle] = useState<PwaUpdateHandle | null>(null);

  useEffect(() => {
    registerServiceWorker((handle) => setUpdateHandle(handle));
  }, []);

  const reloadAll = useCallback(async () => {
    const [snap, cfg, active] = await Promise.all([
      loadSnapshot(),
      loadSettings(),
      loadActiveSession(),
    ]);
    setSnapshot(snap);
    setSettings(cfg);
    setSavedSession(active && active.queue.length > 0 ? active : null);
    setLoading(false);
  }, []);

  useEffect(() => {
    void reloadAll();
  }, [reloadAll]);

  // Apply chosen theme to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'system') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', settings.theme);
    }
  }, [settings.theme]);

  const progressMap = useMemo(() => {
    const map = new Map<string, ProgressRecord>();
    for (const p of snapshot.progress) map.set(p.cardId, p);
    return map;
  }, [snapshot.progress]);

  const placementMap = useMemo(() => {
    const map = new Map<string, PlacementRecord>();
    for (const pl of snapshot.placement ?? []) map.set(pl.cardId, pl);
    return map;
  }, [snapshot.placement]);

  const overrideMap = useMemo(() => {
    const map = new Map<string, CardOverride>();
    for (const o of snapshot.overrides) map.set(o.cardId, o);
    return map;
  }, [snapshot.overrides]);

  const cardsMap = useMemo(() => {
    const map = new Map<string, WordCard>();
    for (const c of ACTIVE_CARDS) map.set(c.id, c);
    return map;
  }, []);

  const plan = useMemo(
    () => buildDailyPlan(ACTIVE_CARDS, progressMap, placementMap, settings, new Date()),
    [progressMap, placementMap, settings]
  );

  const stats = useMemo(() => {
    const masteredCount = ACTIVE_CARDS.filter((c) =>
      isCardMastered(progressMap.get(c.id))
    ).length;
    const dueTomorrow = countDueTomorrow(snapshot.progress, new Date());
    const learnedCount = snapshot.progress.filter((p) => cardsMap.has(p.cardId)).length;
    return { masteredCount, dueTomorrow, learnedCount };
  }, [progressMap, snapshot.progress, cardsMap]);

  const showExportReminder = useMemo(() => {
    if (snapshot.progress.length === 0 && (snapshot.placement?.length ?? 0) === 0) return false;
    if (!settings.lastExportAt) return true;
    return Date.now() - Date.parse(settings.lastExportAt) >= WEEK_MS;
  }, [snapshot.progress.length, snapshot.placement, settings.lastExportAt]);

  async function persistSession(next: Omit<ActiveSessionState, 'key' | 'updatedAt'>) {
    if (next.queue.length === 0) {
      await clearActiveSession();
      setSavedSession(null);
      return;
    }
    const state: ActiveSessionState = {
      key: 'active',
      ...next,
      updatedAt: new Date().toISOString(),
    };
    await saveActiveSession(state);
    setSavedSession(state);
  }

  async function startDailySession() {
    const reviewItems: SessionQueueItem[] = plan.reviewCards.map((c) => ({
      cardId: c.id,
      isNewCard: false,
    }));
    const newItems: SessionQueueItem[] = plan.newCards.map((c) => ({
      cardId: c.id,
      isNewCard: true,
    }));
    const built = [...reviewItems, ...newItems];
    if (built.length === 0) return;

    setSessionMode('daily');
    setQueue(built);
    setTotalInitial(built.length);
    setCompletedCount(0);
    setSummaryItems([]);
    setScreen('session');
    await persistSession({
      mode: 'daily',
      queue: built,
      totalInitial: built.length,
      completedCount: 0,
      summaryItems: [],
    });
  }

  async function startPlacementTest() {
    const batch = plan.placementRemaining.slice(0, PLACEMENT_DAILY_BATCH);
    if (batch.length === 0) return;

    const built: SessionQueueItem[] = batch.map((c) => ({
      cardId: c.id,
      isNewCard: false,
    }));

    setSessionMode('placement');
    setQueue(built);
    setTotalInitial(built.length);
    setCompletedCount(0);
    setSummaryItems([]);
    setScreen('placement');
    await persistSession({
      mode: 'placement',
      queue: built,
      totalInitial: built.length,
      completedCount: 0,
      summaryItems: [],
    });
  }

  function resumeSavedSession() {
    if (!savedSession) return;
    setSessionMode(savedSession.mode);
    setQueue(savedSession.queue);
    setTotalInitial(savedSession.totalInitial);
    setCompletedCount(savedSession.completedCount);
    setSummaryItems(savedSession.summaryItems);
    setScreen(savedSession.mode === 'placement' ? 'placement' : 'session');
  }

  async function handleCardComplete(outcome: SessionOutcome) {
    const current = queue[0];
    if (!current) return;

    const existing = progressMap.get(current.cardId);
    const now = new Date();
    const { record, decision } = applyReview(current.cardId, existing, outcome, now);

    const logEntry: ReviewLogEntry = {
      id: `${current.cardId}_${now.getTime()}_${Math.random().toString(36).slice(2, 7)}`,
      cardId: current.cardId,
      reviewedAt: now.toISOString(),
      rating: decision.rating,
      usedTranslation: outcome.usedTranslation,
      usedReveal: outcome.usedReveal,
      hadHardError: outcome.hadHardError,
      hadTypo: outcome.hadTypo,
      isNewCard: current.isNewCard,
    };

    await saveReviewOutcome(record, logEntry);

    setSnapshot((prev) => ({
      ...prev,
      progress: [...prev.progress.filter((p) => p.cardId !== record.cardId), record],
      reviewLogs: [...prev.reviewLogs, logEntry],
    }));

    const baseCard = cardsMap.get(current.cardId);
    const nextSummary: SessionSummaryItem[] = [
      ...summaryItems,
      {
        cardId: current.cardId,
        word: baseCard?.word ?? current.cardId,
        label: decision.rating,
        rating: decision.rating,
        hadTypo: outcome.hadTypo,
        requeued: decision.requeueInSession,
      },
    ];
    setSummaryItems(nextSummary);

    const rest = queue.slice(1);
    let nextQueue = rest;
    let nextCompleted = completedCount;

    if (decision.requeueInSession) {
      const insertAt = Math.min(rest.length, 2);
      nextQueue = [...rest.slice(0, insertAt), current, ...rest.slice(insertAt)];
    } else {
      nextCompleted = completedCount + 1;
    }

    setCompletedCount(nextCompleted);
    setQueue(nextQueue);

    await persistSession({
      mode: 'daily',
      queue: nextQueue,
      totalInitial,
      completedCount: nextCompleted,
      summaryItems: nextSummary,
    });

    if (nextQueue.length === 0) {
      setScreen('summary');
    }
  }

  async function handlePlacementResult(status: PlacementStatus, hadTypo: boolean) {
    const current = queue[0];
    if (!current) return;

    const now = new Date();
    const record: PlacementRecord = {
      cardId: current.cardId,
      status,
      testedAt: now.toISOString(),
    };
    await savePlacementRecord(record);

    setSnapshot((prev) => ({
      ...prev,
      placement: [...(prev.placement ?? []).filter((p) => p.cardId !== record.cardId), record],
    }));

    const baseCard = cardsMap.get(current.cardId);
    const nextSummary: SessionSummaryItem[] = [
      ...summaryItems,
      {
        cardId: current.cardId,
        word: baseCard?.word ?? current.cardId,
        label: status === 'skipped' ? 'تخطّيتها' : 'للدراسة',
        hadTypo,
      },
    ];
    const nextCompleted = completedCount + 1;
    const nextQueue = queue.slice(1);

    setSummaryItems(nextSummary);
    setCompletedCount(nextCompleted);
    setQueue(nextQueue);

    await persistSession({
      mode: 'placement',
      queue: nextQueue,
      totalInitial,
      completedCount: nextCompleted,
      summaryItems: nextSummary,
    });

    if (nextQueue.length === 0) {
      setScreen('summary');
    }
  }

  async function handleUpdateSettings(patch: Partial<Omit<AppSettings, 'key'>>) {
    const next = await saveSettings(patch);
    setSettings(next);
  }

  async function handleSaveOverride(override: CardOverride) {
    await saveCardOverride(override);
    setSnapshot((prev) => ({
      ...prev,
      overrides: [...prev.overrides.filter((o) => o.cardId !== override.cardId), override],
    }));
  }

  async function handleApplyMerge(merged: LocalDataSnapshot) {
    await applyMergedSnapshot(merged);
    setSnapshot(merged);
  }

  async function handleResetProgress() {
    await resetAllProgress();
    setSnapshot((prev) => ({
      ...prev,
      progress: [],
      reviewLogs: [],
      placement: [],
    }));
    setSavedSession(null);
    setQueue([]);
    setScreen('home');
  }

  const activeSessionItem = queue[0];
  const activeCardBase = activeSessionItem ? cardsMap.get(activeSessionItem.cardId) : undefined;
  const activeCard = activeCardBase
    ? applyOverrideToCard(activeCardBase, overrideMap.get(activeCardBase.id))
    : undefined;

  const isInActiveFlow = screen === 'session' || screen === 'placement';
  const progressPct =
    isInActiveFlow && totalInitial > 0
      ? Math.min(100, (completedCount / totalInitial) * 100)
      : (stats.learnedCount / ACTIVE_CARDS.length) * 100;

  if (loading) {
    return (
      <main className="app-shell">
        <section className="card">
          <div className="card-scroll centered">
            <p className="mute">جارٍ تحميل البيانات المحلية…</p>
          </div>
        </section>
      </main>
    );
  }

  const canStartDaily = plan.reviewCards.length > 0 || plan.newCards.length > 0;

  return (
    <main className="app-shell">
      <header className="topbar">
        {isInActiveFlow ? (
          <>
            <button type="button" className="icon-btn ghost" onClick={() => setScreen('home')}>
              ← الرئيسية
            </button>
            <p className="topbar-meta">
              {completedCount + 1} من {totalInitial}
            </p>
          </>
        ) : (
          <>
            <p className="topbar-title">مدرّب Oxford 3000 — المرحلة 4</p>
            <span className="badge">A1: {ACTIVE_CARDS.length} كلمة</span>
          </>
        )}
      </header>

      <div className="progress-track" aria-hidden="true">
        <div className="progress-fill" style={{ width: `${progressPct}%` }} />
      </div>

      {updateHandle && (
        <div className="banner" role="status">
          <strong>توفّرت نسخة جديدة من الموقع</strong>
          <span>تقدّمك ونتائجك وتعديلاتك محفوظة بالكامل على جهازك.</span>
          <button
            type="button"
            className="btn small primary"
            onClick={() => updateHandle.applyUpdate()}
          >
            تحديث الآن
          </button>
        </div>
      )}

      {/* Home screen */}
      {screen === 'home' && (
        <section className="card">
          <div className="card-scroll centered">
            <h1 className="word-display" style={{ fontSize: '1.7rem', direction: 'rtl' }}>
              جلسة اليوم
            </h1>

            <div className="stats-grid">
              <div className="stat-tile">
                <div className="stat-num">{plan.reviewCards.length}</div>
                <div className="stat-label">مراجعة اليوم</div>
              </div>
              <div className="stat-tile">
                <div className="stat-num">{plan.newCards.length}</div>
                <div className="stat-label">جديد اليوم</div>
              </div>
              <div className="stat-tile">
                <div className="stat-num">{stats.masteredCount}</div>
                <div className="stat-label">محفوظة</div>
              </div>
            </div>

            <p className="mute" style={{ margin: 0, fontSize: '0.88rem' }}>
              اختبار المستوى (A1): تخطّيت {plan.placementSkippedCount} · للدراسة{' '}
              {plan.placementStudyCount} · متبقٍ {plan.placementRemaining.length}
            </p>
            <p className="mute" style={{ margin: 0, fontSize: '0.85rem' }}>
              مستحق غداً: {stats.dueTomorrow} كلمة
            </p>

            {plan.placementInProgress && (
              <div className="hint-box" style={{ textAlign: 'right', fontSize: '0.88rem' }}>
                خلال أيام اختبار المستوى تتوقف الكلمات الجديدة مؤقتاً وتستمر المراجعات.
              </div>
            )}

            {plan.backlogDistributed && (
              <div className="banner">
                <strong>توزيع المراجعات المتراكمة</strong>
                <span>
                  لديك {plan.totalDueCount} مراجعة مستحقة؛ وزّعناها على نحو {plan.backlogDays}{' '}
                  أيام ({plan.reviewCards.length} اليوم) وأوقفنا الجديد مؤقتاً.
                </span>
              </div>
            )}

            {savedSession && (
              <div className="banner">
                <strong>لديك جلسة غير مكتملة</strong>
                <span>
                  {savedSession.mode === 'placement' ? 'اختبار المستوى' : 'جلسة اليوم'} — متبقٍ{' '}
                  {savedSession.queue.length} من {savedSession.totalInitial}.
                </span>
                <button type="button" className="btn small" onClick={resumeSavedSession}>
                  استكمال من نفس المكان
                </button>
              </div>
            )}

            {showExportReminder && (
              <div className="banner">
                <strong>تذكير أسبوعي بالنسخ الاحتياطي</strong>
                <span>احفظ نسخة JSON من الإعدادات لحماية تقدمك.</span>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => setScreen('settings')}
                >
                  اذهب للتصدير
                </button>
              </div>
            )}
          </div>

          <div className="card-foot" style={{ flexDirection: 'column' }}>
            {plan.placementInProgress && (
              <button type="button" className="btn primary" onClick={startPlacementTest}>
                ابدأ اختبار المستوى (متبقٍ {plan.placementRemaining.length})
              </button>
            )}
            <button
              type="button"
              className={`btn ${plan.placementInProgress ? '' : 'primary'}`}
              onClick={startDailySession}
              disabled={!canStartDaily}
            >
              {canStartDaily
                ? `جلسة اليوم (${plan.reviewCards.length} مراجعة + ${plan.newCards.length} جديد)`
                : 'لا توجد كلمات مستحقة حالياً'}
            </button>
          </div>
        </section>
      )}

      {/* Active daily study session */}
      {screen === 'session' && activeCard && activeSessionItem && (
        <WordCardView
          card={activeCard}
          isNewCard={activeSessionItem.isNewCard}
          hasOverride={overrideMap.has(activeCard.id)}
          onComplete={handleCardComplete}
          onFlagError={() => setEditingCard(activeCard)}
        />
      )}

      {/* Active placement test */}
      {screen === 'placement' && activeCard && (
        <PlacementCardView
          card={activeCard}
          hasOverride={overrideMap.has(activeCard.id)}
          onResult={handlePlacementResult}
          onFlagError={() => setEditingCard(activeCard)}
        />
      )}

      {/* Summary screen */}
      {screen === 'summary' && (
        <section className="card">
          <div className="card-scroll">
            <h1 className="word-display" style={{ fontSize: '1.65rem', direction: 'rtl' }}>
              {sessionMode === 'placement' ? 'ملخّص اختبار المستوى' : 'خلصت الجلسة'}
            </h1>

            {sessionMode === 'placement' ? (
              <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
                <div className="stat-tile">
                  <div className="stat-num">
                    {summaryItems.filter((s) => s.label === 'تخطّيتها').length}
                  </div>
                  <div className="stat-label">تخطّيتها</div>
                </div>
                <div className="stat-tile">
                  <div className="stat-num">
                    {summaryItems.filter((s) => s.label === 'للدراسة').length}
                  </div>
                  <div className="stat-label">أُضيفت للدراسة</div>
                </div>
              </div>
            ) : (
              <div className="stats-grid">
                <div className="stat-tile">
                  <div className="stat-num">
                    {summaryItems.filter((s) => s.rating === 'Good').length}
                  </div>
                  <div className="stat-label">صح (Good)</div>
                </div>
                <div className="stat-tile">
                  <div className="stat-num">
                    {summaryItems.filter((s) => s.rating === 'Hard').length}
                  </div>
                  <div className="stat-label">صعب (Hard)</div>
                </div>
                <div className="stat-tile">
                  <div className="stat-num">
                    {summaryItems.filter((s) => s.rating === 'Again').length}
                  </div>
                  <div className="stat-label">إعادة (Again)</div>
                </div>
              </div>
            )}

            <p className="mute" style={{ margin: '0.2rem 0' }}>
              مستحق غداً: <strong>{stats.dueTomorrow}</strong> كلمة
            </p>

            <div className="summary-list">
              {summaryItems.map((entry, idx) => (
                <div key={`${entry.cardId}-${idx}`} className="summary-row">
                  <span className="word-row-en">{entry.word}</span>
                  <span>
                    {entry.label}
                    {entry.hadTypo ? ' · تنبيه حرف' : ''}
                    {entry.requeued ? ' · أُعيدت' : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="card-foot">
            <button type="button" className="btn primary" onClick={() => setScreen('home')}>
              العودة للرئيسية
            </button>
          </div>
        </section>
      )}

      {/* My words screen */}
      {screen === 'words' && (
        <MyWordsView
          cards={ACTIVE_CARDS}
          progressMap={progressMap}
          placementMap={placementMap}
          overrideMap={overrideMap}
          onEditCard={(c) => setEditingCard(c)}
        />
      )}

      {/* Settings screen */}
      {screen === 'settings' && (
        <SettingsView
          settings={settings}
          snapshot={snapshot}
          onUpdateSettings={handleUpdateSettings}
          onApplyMerge={handleApplyMerge}
          onResetProgress={handleResetProgress}
        />
      )}

      {!isInActiveFlow && (
        <nav className="bottom-nav" aria-label="التنقل الرئيسي">
          <button
            type="button"
            className={`nav-tab ${screen === 'home' || screen === 'summary' ? 'active' : ''}`}
            onClick={() => setScreen('home')}
          >
            الرئيسية
          </button>
          <button
            type="button"
            className={`nav-tab ${screen === 'words' ? 'active' : ''}`}
            onClick={() => setScreen('words')}
          >
            كلماتي
          </button>
          <button
            type="button"
            className={`nav-tab ${screen === 'settings' ? 'active' : ''}`}
            onClick={() => setScreen('settings')}
          >
            الإعدادات
          </button>
        </nav>
      )}

      {editingCard && (
        <EditCardModal
          card={editingCard}
          existingOverride={overrideMap.get(editingCard.id)}
          onSave={handleSaveOverride}
          onClose={() => setEditingCard(null)}
        />
      )}
    </main>
  );
}
