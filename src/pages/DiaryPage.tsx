// FitGuide Web — дневник и замеры тела (порт DiaryFragment + JournalFragment + BodyLogStore)

import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { clsx } from 'clsx';
import { Calendar, Plus, Trash2, NotebookPen, Ruler, TrendingUp, X, Check, ChevronLeft, Download, Share2, FileText } from 'lucide-react';
import { useCoachStore, useJournalStore, useBodyLogStore, useProfileStore } from '../core/store';
import { useExercises } from '../hooks/useExercises';
import { finishedSessions, tonnage, plural } from '../core/coach';
import { newId } from '../core/ids';
import { computeVolume, statusColor, weekEntries } from '../core/volume';
import { planLine } from '../core/journalPlan';
import { buildCoachReport } from '../core/report';
import {
  dayCardPng, reportCardPng, journalCsv, downloadBlob, downloadText, dayFileStamp,
} from '../core/shareCard';
import type { JournalEntry, BodyLogEntry } from '../data/types';

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export function DiaryPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<'calendar' | 'journal' | 'body'>('calendar');

  return (
    <div className="max-w-3xl mx-auto space-y-4 w-full max-w-full">
      <div className="flex items-center gap-1 safe-top-1">
        <button onClick={() => navigate(-1)} className="w-12 h-12 -ml-2 flex items-center justify-center rounded-full active:bg-black/5 flex-shrink-0"
          aria-label="Назад">
          <ChevronLeft size={26} style={{ color: 'var(--p-labels-text)' }} />
        </button>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-[var(--p-labels-text)]">Дневник</h1>
          <p className="text-[var(--color-text-secondary)] text-sm">Календарь тренировок, записи и замеры тела</p>
        </div>
      </div>

      <div className="bg-[var(--p-labels)] rounded-xl border border-[var(--p-outline)] p-1 flex">
        {([
          { id: 'calendar', label: 'Календарь', icon: Calendar },
          { id: 'journal', label: 'Записи', icon: NotebookPen },
          { id: 'body', label: 'Тело', icon: Ruler },
        ] as const).map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={clsx('flex-1 py-2 px-3 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-1.5',
              tab === t.id ? 'bg-[var(--p-circle)] text-[var(--p-on-circle)]' : 'text-[var(--color-text-secondary)] hover:bg-black/5')}>
            <t.icon className="w-4 h-4" /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'calendar' && <CalendarView />}
      {tab === 'journal' && <JournalView />}
      {tab === 'body' && <BodyView />}
    </div>
  );
}

// ---------------------------------------------------------------- календарь

function CalendarView() {
  const { sessions: allSessions } = useCoachStore();
  const sessions = finishedSessions(allSessions);
  const now = new Date();
  const [cursor, setCursor] = useState({ y: now.getFullYear(), m: now.getMonth() });

  // Карта «дата → тренировки»
  const byDay = useMemo(() => {
    const map = new Map<string, typeof sessions>();
    for (const s of sessions) {
      const d = new Date(s.ts);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(s);
    }
    return map;
  }, [sessions]);

  const first = new Date(cursor.y, cursor.m, 1);
  const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate();
  const offset = (first.getDay() + 6) % 7; // пн = 0

  const cells: (number | null)[] = [];
  for (let i = 0; i < offset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  const monthSessions = sessions.filter(s => {
    const d = new Date(s.ts);
    return d.getFullYear() === cursor.y && d.getMonth() === cursor.m;
  });
  const monthTonnage = monthSessions.reduce((sum, s) => sum + tonnage(s), 0);
  const monthVolume = monthSessions.reduce((sum, s) =>
    sum + s.items.reduce((v, i) => v + i.weightKg * i.reps * i.sets, 0), 0);

  return (
    <div className="bg-[var(--p-labels)] rounded-xl border border-[var(--p-outline)] p-4">
      <div className="flex items-center justify-between mb-4">
        <button onClick={() => setCursor(c => (c.m === 0 ? { y: c.y - 1, m: 11 } : { y: c.y, m: c.m - 1 }))}
          className="p-2 rounded-lg hover:bg-black/5">
          ←
        </button>
        <h2 className="font-semibold text-[var(--p-labels-text)]">{MONTHS[cursor.m]} {cursor.y}</h2>
        <button onClick={() => setCursor(c => (c.m === 11 ? { y: c.y + 1, m: 0 } : { y: c.y, m: c.m + 1 }))}
          className="p-2 rounded-lg hover:bg-black/5">
          →
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 mb-1">
        {WEEKDAYS.map(w => (
          <div key={w} className="text-center text-xs text-[var(--color-text-secondary)] font-medium">{w}</div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {cells.map((d, i) => {
          if (d === null) return <div key={i} />;
          const key = `${cursor.y}-${cursor.m}-${d}`;
          const list = byDay.get(key) || [];
          const isToday = d === now.getDate() && cursor.m === now.getMonth() && cursor.y === now.getFullYear();
          return (
            <div key={i}
              className={clsx(
                'aspect-square rounded-lg flex flex-col items-center justify-center text-sm relative',
                list.length
                  ? 'bg-[var(--p-circle)]/20 text-[var(--p-outline)] font-semibold'
                  : 'text-[var(--color-text-secondary)]',
                isToday && 'ring-2 ring-[var(--p-outline)]'
              )}>
              {d}
              {list.length > 0 && (
                <span className="text-[9px] leading-none mt-0.5">{list.length} тр.</span>
              )}
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-3 gap-3 mt-4 pt-4 border-t border-[var(--p-outline)]">
        <Stat label="Тренировок" value={String(monthSessions.length)} />
        <Stat label="Тоннаж" value={`${Math.round(monthTonnage / 1000)} т`} />
        <Stat label="Объём" value={`${Math.round(monthVolume / 1000)} т`} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- записи

function JournalView() {
  const { entries, addEntry, removeEntry } = useJournalStore();
  const { exercises, muscleGroups } = useExercises();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [shareFor, setShareFor] = useState<string | null>(null);

  const groupNames = useMemo(
    () => Object.fromEntries(muscleGroups.map(g => [g.id, g.name])),
    [muscleGroups],
  );

  const add = () => {
    if (!title.trim() && !text.trim()) return;
    const e: JournalEntry = {
      id: newId(),
      date: Date.now(),
      title: title.trim(),
      text: text.trim(),
      items: [],
    };
    addEntry(e);
    setTitle(''); setText(''); setAdding(false);
  };

  // CSV всего журнала — тот же формат, что в Android (строка на упражнение).
  const exportCsv = () => {
    downloadText(journalCsv(entries), `fitguide-journal-${dayFileStamp(Date.now())}.csv`);
  };

  const shareDay = async (e: JournalEntry, png: boolean) => {
    setShareFor(null);
    try {
      if (png) {
        const blob = await dayCardPng(e, exercises, groupNames);
        downloadBlob(blob, `fitguide-day-${dayFileStamp(e.date)}.png`);
      } else {
        downloadText(journalCsv([e]), `fitguide-day-${dayFileStamp(e.date)}.csv`);
      }
    } catch {
      // Картинка не собралась (canvas) — молча остаёмся, CSV всегда доступен.
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button
          onClick={exportCsv}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] active:bg-black/5"
          style={{ color: 'var(--p-labels-text)', border: '1px solid var(--p-outline)' }}
        >
          <Download className="w-4 h-4" /> Экспорт CSV
        </button>
      </div>

      <WeeklyVolumeCard />

      <div className="bg-[var(--p-labels)] rounded-xl border border-[var(--p-outline)] p-4">
        {adding ? (
          <div className="space-y-3">
            <input
              type="text" placeholder="Заголовок" value={title}
              onChange={e => setTitle(e.target.value)}
              className="w-full px-3 py-2 border border-[var(--p-outline)] rounded-lg bg-[var(--p-labels)] text-[var(--p-labels-text)]"
            />
            <textarea
              placeholder="Что записать?" value={text} rows={4}
              onChange={e => setText(e.target.value)}
              className="w-full px-3 py-2 border border-[var(--p-outline)] rounded-lg bg-[var(--p-labels)] text-[var(--p-labels-text)] resize-y"
            />
            <div className="flex gap-2 justify-end">
              <button onClick={() => setAdding(false)} className="px-3 py-1.5 rounded-lg text-[var(--color-text-secondary)] hover:bg-black/5">
                Отмена
              </button>
              <button onClick={add} className="px-3 py-1.5 bg-[var(--p-circle)] text-[var(--p-on-circle)] rounded-lg hover:bg-black/5">Сохранить</button>
            </div>
          </div>
        ) : (
          <button onClick={() => setAdding(true)} className="w-full flex items-center justify-center gap-2 py-2 text-[var(--p-labels-text)] hover:bg-black/5 rounded-lg">
            <Plus className="w-4 h-4" /> Новая запись
          </button>
        )}
      </div>

      {entries.length === 0 ? (
        <div className="text-center py-10 text-[var(--color-text-secondary)] bg-[var(--p-labels)] rounded-xl border border-[var(--p-outline)]">
          <NotebookPen className="w-10 h-10 mx-auto mb-2 opacity-50" />
          Записей пока нет
        </div>
      ) : entries.map(e => (
        <div key={e.id} className="bg-[var(--p-labels)] rounded-xl border border-[var(--p-outline)] p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs text-[var(--color-text-secondary)]">
                {new Date(e.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}
              </div>
              {e.title && <h3 className="font-semibold text-[var(--p-labels-text)] mt-0.5">{e.title}</h3>}
            </div>
            <div className="flex items-center gap-0.5 flex-shrink-0">
              <button
                onClick={() => setShareFor(shareFor === e.id ? null : e.id)}
                aria-label="Поделиться днём"
                className="p-1.5 text-[var(--color-text-secondary)] hover:bg-black/5 rounded-lg"
              >
                <Share2 className="w-4 h-4" />
              </button>
              <button onClick={() => { if (confirm('Удалить запись?')) removeEntry(e.id); }}
                className="p-1.5 text-[var(--color-text-secondary)] hover:text-warning hover:bg-warning/20 rounded-lg">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
          {shareFor === e.id && (
            <div className="mt-2 flex gap-2">
              <button onClick={() => shareDay(e, true)}
                className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-[13px]"
                style={{ border: '1px solid var(--p-outline)', color: 'var(--p-labels-text)' }}>
                <Share2 className="w-4 h-4" /> Картинка (PNG)
              </button>
              <button onClick={() => shareDay(e, false)}
                className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-[13px]"
                style={{ border: '1px solid var(--p-outline)', color: 'var(--p-labels-text)' }}>
                <FileText className="w-4 h-4" /> CSV для Excel
              </button>
            </div>
          )}
          {e.text && <p className="text-sm text-[var(--color-text-secondary)] mt-2 whitespace-pre-wrap">{e.text}</p>}
          {e.durationSec ? (
            <div className="text-xs text-[var(--color-text-secondary)] mt-2">
              Длительность: {Math.floor(e.durationSec / 60)} мин
            </div>
          ) : null}
          {e.items.length > 0 && (
            <div className="mt-2 space-y-1">
              {e.items.map((it, i) => (
                <div key={i} className="text-sm text-[var(--color-text-secondary)]">
                  {it.exercise}: {planLine(e, it) ?? `Подходов: ${Math.max(1, it.sets || 1)}`}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- замеры тела

function BodyView() {
  const { logs, addLog, removeLog } = useBodyLogStore();
  const { profile } = useProfileStore();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({
    weightKg: profile?.weightKg || 0,
    bodyFatPct: profile?.bodyFatPercent || 0,
    waistCm: 0, chestCm: 0, armCm: 0, thighCm: 0, calfCm: 0,
  });

  const add = () => {
    if (!form.weightKg) return;
    const e: BodyLogEntry = { id: newId(), date: Date.now(), ...form };
    addLog(e);
    setAdding(false);
  };

  const sorted = [...logs].sort((a, b) => b.date - a.date);
  const first = sorted[sorted.length - 1];
  const last = sorted[0];
  const delta = first && last ? last.weightKg - first.weightKg : 0;

  return (
    <div className="space-y-3">
      <div className="bg-[var(--p-labels)] rounded-xl border border-[var(--p-outline)] p-4">
        {adding ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Вес, кг" value={form.weightKg} onChange={v => setForm(f => ({ ...f, weightKg: v }))} step="0.1" />
              <Field label="% жира" value={form.bodyFatPct} onChange={v => setForm(f => ({ ...f, bodyFatPct: v }))} step="0.1" />
              <Field label="Талия, см" value={form.waistCm} onChange={v => setForm(f => ({ ...f, waistCm: v }))} step="0.5" />
              <Field label="Грудь, см" value={form.chestCm} onChange={v => setForm(f => ({ ...f, chestCm: v }))} step="0.5" />
              <Field label="Бицепс, см" value={form.armCm} onChange={v => setForm(f => ({ ...f, armCm: v }))} step="0.5" />
              <Field label="Бедро, см" value={form.thighCm} onChange={v => setForm(f => ({ ...f, thighCm: v }))} step="0.5" />
            </div>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setAdding(false)} className="px-3 py-1.5 rounded-lg text-[var(--color-text-secondary)] hover:bg-black/5">Отмена</button>
              <button onClick={add} className="px-3 py-1.5 bg-[var(--p-circle)] text-[var(--p-on-circle)] rounded-lg hover:bg-black/5">Сохранить</button>
            </div>
          </div>
        ) : (
          <button onClick={() => setAdding(true)} className="w-full flex items-center justify-center gap-2 py-2 text-[var(--p-labels-text)] hover:bg-black/5 rounded-lg">
            <Plus className="w-4 h-4" /> Записать замеры
          </button>
        )}
      </div>

      {sorted.length > 1 && (
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Сейчас" value={`${last.weightKg} кг`} />
          <Stat label="Динамика" value={`${delta > 0 ? '+' : ''}${delta.toFixed(1)} кг`} />
          <Stat label="Замеров" value={String(sorted.length)} />
        </div>
      )}

      {sorted.length === 0 ? (
        <div className="text-center py-10 text-[var(--color-text-secondary)] bg-[var(--p-labels)] rounded-xl border border-[var(--p-outline)]">
          <Ruler className="w-10 h-10 mx-auto mb-2 opacity-50" />
          Замеров пока нет
        </div>
      ) : sorted.map(e => (
        <div key={e.id} className="bg-[var(--p-labels)] rounded-xl border border-[var(--p-outline)] p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs text-[var(--color-text-secondary)]">
                {new Date(e.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}
              </div>
              <div className="font-semibold text-[var(--p-labels-text)] mt-0.5">
                {e.weightKg} кг{e.bodyFatPct ? ` · ${e.bodyFatPct}% жира` : ''}
              </div>
              <div className="text-xs text-[var(--color-text-secondary)] mt-1">
                {[e.waistCm && `талия ${e.waistCm}`, e.chestCm && `грудь ${e.chestCm}`,
                  e.armCm && `бицепс ${e.armCm}`, e.thighCm && `бедро ${e.thighCm}`]
                  .filter(Boolean).join(' · ')}
              </div>
            </div>
            <button onClick={() => { if (confirm('Удалить замер?')) removeLog(e.id); }}
              className="p-1.5 text-[var(--color-text-secondary)] hover:text-warning hover:bg-warning/20 rounded-lg">
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function Field({ label, value, onChange, step }: { label: string; value: number; onChange: (v: number) => void; step: string }) {
  return (
    <div>
      <label className="block text-xs text-[var(--color-text-secondary)] mb-1">{label}</label>
      <input
        type="number" step={step} value={value || ''}
        onChange={e => onChange(parseFloat(e.target.value) || 0)}
        className="w-full px-3 py-2 border border-[var(--p-outline)] rounded-lg bg-[var(--p-labels)] text-[var(--p-labels-text)] text-center"
      />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-3 bg-[var(--p-labels)] border border-[var(--p-outline)] rounded-lg text-center">
      <p className="text-xs text-[var(--color-text-secondary)]">{label}</p>
      <p className="font-bold text-[var(--p-labels-text)]">{value}</p>
    </div>
  );
}

// ---------------------------------------------------------------- объём

/** Недельный объём по мышечным группам из журнала (подходы за 7 дней). */
function WeeklyVolumeCard() {
  const { entries } = useJournalStore();
  const { exercises, muscleGroups } = useExercises();
  const [reportOpen, setReportOpen] = useState(false);

  const groupNames = useMemo(
    () => Object.fromEntries(muscleGroups.map(g => [g.id, g.name])),
    [muscleGroups],
  );

  const rows = useMemo(
    () => computeVolume(weekEntries(entries, 7), exercises, groupNames),
    [entries, exercises, groupNames],
  );

  const shareReport = async (png: boolean) => {
    setReportOpen(false);
    try {
      if (png) {
        const data = buildCoachReport(entries, exercises, groupNames);
        downloadBlob(await reportCardPng(data), `fitguide-report-${dayFileStamp(Date.now())}.png`);
      } else {
        const week = weekEntries(entries, 7);
        downloadText(journalCsv(week), `fitguide-week-${dayFileStamp(Date.now())}.csv`);
      }
    } catch {
      // см. shareDay
    }
  };

  return (
    <div className="bg-[var(--p-labels)] rounded-xl border border-[var(--p-outline)] p-4">
      <div className="text-[14px] font-semibold" style={{ color: 'var(--color-text-main)' }}>
        Объём по мышцам за 7 дней
      </div>
      {rows.length === 0 ? (
        <div className="mt-1 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
          Пока нет тренировок за последние 7 дней.
        </div>
      ) : (
        <div className="mt-2 space-y-1.5">
          {rows.map(r => {
            const scale = r.max || Math.max(20, r.sets);
            const color = statusColor(r);
            return (
              <div key={r.key}>
                <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--color-text-main)' }}>
                  <span>{r.name}</span>
                  <span style={{ color, fontWeight: 700 }}>
                    {r.max ? `${r.sets} · ${r.min}–${r.max}` : r.sets}
                  </span>
                </div>
                <div className="mt-0.5 h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--p-outline)' }}>
                  <div style={{
                    width: `${Math.min(100, (r.sets / scale) * 100)}%`,
                    height: '100%',
                    background: color,
                  }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
        <span><span style={{ color: '#D89A1F' }}>●</span> мало</span>
        <span><span style={{ color: '#2FA84F' }}>●</span> в норме</span>
        <span><span style={{ color: '#DF4A45' }}>●</span> много</span>
      </div>
      <div className="mt-1.5 text-[11px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
        Рабочие подходы в неделю на группу. Ориентиры — для роста; смотри на прогресс и восстановление.
      </div>
      <div className="mt-2 flex gap-2">
        <button
          onClick={() => setReportOpen(v => !v)}
          className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-[13px] font-bold"
          style={{ border: '1px solid var(--p-outline)', color: 'var(--p-labels-text)' }}
        >
          <FileText className="w-4 h-4" /> Отчёт для тренера
        </button>
      </div>
      {reportOpen && (
        <div className="mt-2 flex gap-2">
          <button onClick={() => shareReport(true)}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-[13px]"
            style={{ border: '1px solid var(--p-outline)', color: 'var(--p-labels-text)' }}>
            <Share2 className="w-4 h-4" /> Картинка (PNG)
          </button>
          <button onClick={() => shareReport(false)}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-[13px]"
            style={{ border: '1px solid var(--p-outline)', color: 'var(--p-labels-text)' }}>
            <Download className="w-4 h-4" /> CSV недели
          </button>
        </div>
      )}
    </div>
  );
}
