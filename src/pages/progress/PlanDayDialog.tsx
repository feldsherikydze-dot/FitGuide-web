// Диалог дня календаря («Дневник» → «Календарь»).
//
// Сверху — что сделано (записи журнала), затем дни плана тренера: их можно
// перенести на другую дату или удалить, и очередь плана перестроится без
// нарушения порядка. Внизу — дополнительные (ручные) тренировки и добавление
// своей; они план не двигают.

import { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Dialog, DialogAction, OutlineButton } from './common';
import type { JournalEntry, Program } from '../../data/types';
import {
  addPlan, plansOn, removePlan, updatePlan, type CalendarPlan,
} from '../../core/calendarPlan';
import {
  baseOccurrences, deleteOccurrence, moveOccurrence, scheduleFor,
  type PlannedDay, type WorkoutRef,
} from '../../core/programSchedule';

const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

function slotLabel(p: PlannedDay): string {
  const [y, m, d] = p.date.split('-').map(Number);
  if (!y || !m || !d) return p.title;
  const dt = new Date(y, m - 1, d);
  return `${d} ${MONTHS_GEN[m - 1]}, ${WEEKDAYS[dt.getDay()]} · ${p.title}`;
}

function dayTitle(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return date;
  return `${d} ${MONTHS_GEN[m - 1]} ${y}`;
}

export function PlanDayDialog({ date, dayEntries, planned, program, programStart, workouts, onClose, onChanged }: {
  date: string;
  dayEntries: JournalEntry[];
  /** Дни плана на эту дату (обычно один). */
  planned: PlannedDay[];
  program: Program | null;
  programStart: number;
  /** Выполненные тренировки программы: перенос не должен ломать их места. */
  workouts: WorkoutRef[];
  onClose: () => void;
  onChanged?: () => void;
}) {
  const [extras, setExtras] = useState<CalendarPlan[]>(() => plansOn(date));
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('18:00');
  const [remindMin, setRemindMin] = useState(30);
  const [moving, setMoving] = useState<string | null>(null);

  const range = useMemo(() => {
    if (!program) return null;
    const base = baseOccurrences(program, programStart);
    if (base.length === 0) return null;
    const dates = base.map(o => o.date).sort();
    return { min: dates[0], max: dates[dates.length - 1] };
  }, [program, programStart]);

  // Слоты, на которые можно перенести день: реальные даты плана.
  const slots = useMemo(() => {
    if (!program || !moving) return [];
    return scheduleFor(program, programStart, workouts).filter(p => !p.done && p.key !== moving);
  }, [program, programStart, workouts, moving]);

  const refreshExtras = () => {
    setExtras(plansOn(date));
    onChanged?.();
  };

  const overPlan = planned.length === 0 && dayEntries.length > 0 && !!range
    && date >= range.min && date <= range.max;

  const addExtra = () => {
    const t = title.trim();
    if (!t) return;
    addPlan({
      date, title: t, time: time || undefined, remindMin, done: false,
    });
    setTitle('');
    setAdding(false);
    refreshExtras();
  };

  const movePlan = (key: string, to: string) => {
    if (!program || !to || to === date) {
      setMoving(null);
      return;
    }
    moveOccurrence(program, programStart, key, to, workouts);
    setMoving(null);
    onChanged?.();
  };

  const removePlanDay = (key: string) => {
    if (!program) return;
    deleteOccurrence(program, programStart, key);
    onChanged?.();
  };

  return (
    <Dialog title={dayTitle(date)} onClose={onClose} actions={
      <DialogAction onClick={onClose}>Закрыть</DialogAction>
    }>
      {dayEntries.length > 0 && (
        <>
          <div className="text-[12px] mb-1" style={{ color: 'var(--p-labels-text)' }}>
            {overPlan ? 'Сделано сверх плана' : 'Сделано в этот день'}
          </div>
          {dayEntries.map(e => (
            <div key={e.id} className="text-[14px] py-0.5 truncate" style={{ color: 'var(--p-on-labels)' }}>
              ✓ {e.title || 'Тренировка'}
            </div>
          ))}
        </>
      )}

      {planned.length > 0 && (
        <>
          <div className="text-[12px] mt-3 mb-1" style={{ color: 'var(--p-labels-text)' }}>
            По плану
          </div>
          {planned.map(p => (
            <div key={p.key} className="py-1.5">
              <div className="flex items-center gap-2">
                <span className="text-[14px] min-w-0 flex-1 truncate"
                  style={{ color: 'var(--p-on-labels)' }}>
                  {p.done ? '✓ ' : ''}{p.title}
                </span>
                {p.done ? (
                  <span className="text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                    выполнено
                  </span>
                ) : (
                  <>
                    <button onClick={() => setMoving(moving === p.key ? null : p.key)}
                      className="px-2 py-1 rounded-lg text-[12px] active:bg-black/5"
                      style={{ border: '1px solid var(--p-outline)', color: 'var(--p-labels-text)' }}>
                      Перенести
                    </button>
                    <button onClick={() => removePlanDay(p.key)}
                      className="p-1 rounded active:bg-black/5" aria-label="Удалить день плана">
                      <Trash2 size={15} style={{ color: 'var(--color-text-secondary)' }} />
                    </button>
                  </>
                )}
              </div>
              <div className="text-[11px] mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                {p.phaseLabel ? `${p.phaseLabel} · ` : ''}неделя {p.week} программы
              </div>
              {moving === p.key && (
                <div className="mt-1.5">
                  <div className="text-[11px] mb-1" style={{ color: 'var(--color-text-secondary)' }}>
                    Куда перенести: остальные дни сдвинутся, порядок сохранится
                  </div>
                  {slots.length === 0 ? (
                    <div className="text-[13px] py-1" style={{ color: 'var(--color-text-secondary)' }}>
                      Других дней в плане нет
                    </div>
                  ) : (
                    <div className="max-h-40 overflow-y-auto rounded-lg"
                      style={{ border: '1px solid var(--p-outline)' }}>
                      {slots.map(s => (
                        <button key={s.key} onClick={() => movePlan(p.key, s.date)}
                          className="w-full text-left px-2 py-1.5 text-[13px] active:bg-black/5"
                          style={{
                            color: 'var(--p-on-labels)',
                            borderBottom: '1px solid var(--p-outline)',
                          }}>
                          {slotLabel(s)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </>
      )}

      <div className="text-[12px] mt-3 mb-1" style={{ color: 'var(--p-labels-text)' }}>
        Дополнительно
      </div>
      {extras.length === 0 && (
        <div className="text-[13px] py-1" style={{ color: 'var(--color-text-secondary)' }}>
          На этот день пока ничего нет
        </div>
      )}
      {extras.map(p => (
        <div key={p.id} className="flex items-center gap-2 py-1">
          <input type="checkbox" checked={!!p.done}
            onChange={e => { updatePlan({ ...p, done: e.target.checked }); refreshExtras(); }}
            className="w-4 h-4 flex-shrink-0" />
          <span className={p.done ? 'line-through text-[14px] min-w-0 flex-1 truncate' : 'text-[14px] min-w-0 flex-1 truncate'}
            style={{ color: 'var(--p-on-labels)' }}>
            {p.title}
          </span>
          <input type="time" value={p.time ?? ''}
            onChange={e => {
              const t = e.target.value;
              updatePlan({ ...p, time: t || undefined, remindMin: p.remindMin || remindMin, reminded: false });
              refreshExtras();
            }}
            className="text-[12px] bg-transparent rounded px-1 py-0.5 flex-shrink-0"
            style={{ color: 'var(--p-labels-text)', border: '1px solid var(--p-outline)' }} />
          <button onClick={() => { removePlan(p.id); refreshExtras(); }}
            className="p-1 rounded active:bg-black/5 flex-shrink-0" aria-label="Удалить">
            <Trash2 size={15} style={{ color: 'var(--color-text-secondary)' }} />
          </button>
        </div>
      ))}

      {!adding && (
        <div className="mt-3">
          <OutlineButton onClick={() => setAdding(true)}>Своя тренировка</OutlineButton>
        </div>
      )}

      {adding && (
        <div className="mt-3 space-y-2">
          <input value={title} onChange={e => setTitle(e.target.value)}
            placeholder="Название тренировки"
            className="w-full px-3 py-2 rounded-lg text-[14px] bg-transparent"
            style={{ color: 'var(--p-on-labels)', border: '1px solid var(--p-outline)' }} />
          <div className="flex items-center gap-2">
            <input type="time" value={time} onChange={e => setTime(e.target.value)}
              className="px-2 py-1.5 rounded-lg text-[13px] bg-transparent"
              style={{ color: 'var(--p-on-labels)', border: '1px solid var(--p-outline)' }} />
            <select value={remindMin} onChange={e => setRemindMin(Number(e.target.value))}
              className="px-2 py-1.5 rounded-lg text-[13px] bg-transparent"
              style={{ color: 'var(--p-on-labels)', border: '1px solid var(--p-outline)' }}>
              <option value={0}>без напоминания</option>
              <option value={10}>за 10 мин</option>
              <option value={30}>за 30 мин</option>
              <option value={60}>за час</option>
            </select>
          </div>
          <div className="flex gap-2">
            <DialogAction onClick={addExtra}>Добавить</DialogAction>
            <OutlineButton onClick={() => setAdding(false)}>Отмена</OutlineButton>
          </div>
        </div>
      )}
    </Dialog>
  );
}
