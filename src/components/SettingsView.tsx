import { useRef, useState } from 'react';
import {
  createBackupPayload,
  mergeBackupData,
  validateBackupPayload,
  type MergePreview,
} from '../engine/merge';
import type { AppSettings, BackupPayload, LocalDataSnapshot, ThemeMode } from '../types';

interface SettingsViewProps {
  settings: AppSettings;
  snapshot: LocalDataSnapshot;
  onUpdateSettings: (patch: Partial<Omit<AppSettings, 'key'>>) => Promise<void>;
  onApplyMerge: (merged: LocalDataSnapshot) => Promise<void>;
  onResetProgress: () => Promise<void>;
}

export function SettingsView({
  settings,
  snapshot,
  onUpdateSettings,
  onApplyMerge,
  onResetProgress,
}: SettingsViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'bad' | 'neutral' } | null>(
    null
  );
  const [pendingMerge, setPendingMerge] = useState<{
    payload: BackupPayload;
    merged: LocalDataSnapshot;
    preview: MergePreview;
  } | null>(null);

  async function handleExport() {
    try {
      const now = new Date();
      const payload = createBackupPayload(snapshot, settings, now);
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `oxford-3000-backup-${now.toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      await onUpdateSettings({ lastExportAt: now.toISOString() });
      setMessage({ text: 'تم تصدير النسخة الاحتياطية بنجاح.', tone: 'ok' });
    } catch {
      setMessage({ text: 'تعذّر تصدير الملف.', tone: 'bad' });
    }
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const check = validateBackupPayload(parsed);
      if (!check.ok) {
        setMessage({ text: `${check.error} لم تتغير بياناتك المحفوظة.`, tone: 'bad' });
        return;
      }
      const { merged, preview } = mergeBackupData(snapshot, check.payload);
      setPendingMerge({ payload: check.payload, merged, preview });
      setMessage(null);
    } catch {
      setMessage({
        text: 'فشلت قراءة الملف. بياناتك الحالية محفوظة ولم تُستبدل.',
        tone: 'bad',
      });
    }
  }

  async function confirmMerge() {
    if (!pendingMerge) return;
    await onApplyMerge(pendingMerge.merged);
    setPendingMerge(null);
    setMessage({ text: 'تم دمج البيانات بنجاح (الأحدث لكل بطاقة).', tone: 'ok' });
  }

  return (
    <section className="card">
      <div className="card-scroll">
        <div className="list-stack">
          <div className="field">
            <label htmlFor="theme-select">المظهر</label>
            <select
              id="theme-select"
              className="select-field"
              value={settings.theme}
              onChange={(e) => onUpdateSettings({ theme: e.target.value as ThemeMode })}
            >
              <option value="system">حسب الجهاز</option>
              <option value="light">فاتح</option>
              <option value="dark">داكن</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="daily-new">عدد الكلمات الجديدة يومياً</label>
            <input
              id="daily-new"
              className="input-field"
              type="number"
              min={1}
              max={30}
              value={settings.dailyNewLimit}
              onChange={(e) =>
                onUpdateSettings({ dailyNewLimit: Math.max(1, Number(e.target.value) || 10) })
              }
            />
          </div>

          <div className="field">
            <label htmlFor="cap-reduce">
              تقليل الجديد إلى 5 إذا زادت المراجعات المستحقة عن
            </label>
            <input
              id="cap-reduce"
              className="input-field"
              type="number"
              min={10}
              max={300}
              value={settings.reviewCapReduce}
              onChange={(e) =>
                onUpdateSettings({
                  reviewCapReduce: Math.max(1, Number(e.target.value) || 60),
                })
              }
            />
          </div>

          <div className="field">
            <label htmlFor="cap-stop">إيقاف الجديد إذا زادت المراجعات المستحقة عن</label>
            <input
              id="cap-stop"
              className="input-field"
              type="number"
              min={20}
              max={500}
              value={settings.reviewCapStop}
              onChange={(e) =>
                onUpdateSettings({
                  reviewCapStop: Math.max(1, Number(e.target.value) || 90),
                })
              }
            />
          </div>

          <hr style={{ border: 0, borderTop: '1px solid var(--border)', width: '100%' }} />

          <p className="mute" style={{ margin: 0, fontSize: '0.86rem' }}>
            آخر تصدير:{' '}
            {settings.lastExportAt
              ? new Date(settings.lastExportAt).toLocaleString('ar')
              : 'لم يتم بعد'}
          </p>

          <button type="button" className="btn primary" onClick={handleExport}>
            تصدير نسخة احتياطية (JSON)
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={handleFileSelected}
          />
          <button
            type="button"
            className="btn"
            onClick={() => fileInputRef.current?.click()}
          >
            استيراد ودمج ملف JSON
          </button>

          {message && (
            <p
              className={
                message.tone === 'ok'
                  ? 'ok-text'
                  : message.tone === 'bad'
                    ? 'bad-text'
                    : 'mute'
              }
              style={{ margin: 0, fontSize: '0.9rem' }}
            >
              {message.text}
            </p>
          )}

          {pendingMerge && (
            <div className="summary-list">
              <div className="hint-box" style={{ textAlign: 'right' }}>
                <strong>ملخّص قبل الدمج:</strong>
              </div>
              <div className="summary-row">
                <span>بطاقات تقدم جديدة ستُضاف</span>
                <strong>{pendingMerge.preview.progressAdded}</strong>
              </div>
              <div className="summary-row">
                <span>بطاقات ستُحدَّث من الملف (الأحدث)</span>
                <strong>{pendingMerge.preview.progressUpdatedFromImport}</strong>
              </div>
              <div className="summary-row">
                <span>بطاقات سيبقى سجلها المحلي (الأحدث)</span>
                <strong>{pendingMerge.preview.progressKeptLocal}</strong>
              </div>
              <div className="summary-row">
                <span>سجلات مراجعة جديدة ستُضاف</span>
                <strong>{pendingMerge.preview.logsAdded}</strong>
              </div>
              <div className="summary-row">
                <span>تعديلات بطاقات جديدة / محدّثة</span>
                <strong>
                  {pendingMerge.preview.overridesAdded +
                    pendingMerge.preview.overridesUpdatedFromImport}
                </strong>
              </div>
              <div className="summary-row">
                <span>نتائج اختبار مستوى جديدة / محدّثة</span>
                <strong>
                  {pendingMerge.preview.placementAdded +
                    pendingMerge.preview.placementUpdatedFromImport}
                </strong>
              </div>
              <div className="card-foot">
                <button type="button" className="btn primary" onClick={confirmMerge}>
                  تأكيد الدمج
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setPendingMerge(null)}
                >
                  إلغاء
                </button>
              </div>
            </div>
          )}

          <hr style={{ border: 0, borderTop: '1px solid var(--border)', width: '100%' }} />

          <button
            type="button"
            className="btn danger"
            onClick={() => {
              if (
                window.confirm(
                  'هل تريد تصفير التقدم وسجل المراجعات للتجربة؟ تعديلاتك على البطاقات ستبقى محفوظة.'
                )
              ) {
                void onResetProgress();
              }
            }}
          >
            تصفير التقدم للتجربة
          </button>
        </div>
      </div>
    </section>
  );
}
