// FitGuide Web — дневник и замеры тела (порт DiaryFragment + JournalFragment + BodyLogStore)

import { useState, useMemo, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { clsx } from 'clsx';
import { NotebookPen, ChevronLeft, Download, Share2, FileText } from 'lucide-react';
import { useCoachStore, useJournalStore, useProgramsStore } from '../core/store';
import { useExercises } from '../hooks/useExercises';
import { plural } from '../core/coach';
import { getString, setString } from '../core/storage';
import {
  computeVolume, statusColor, weekEntries, VOLUME_PERIODS, periodRange, entriesInRange, STATUS_COLORS,
  type VolumePeriod, type PeriodRange,
} from '../core/volume';
import { buildReport, fmtDur } from '../core/workAnalysis';
import { planLine } from '../core/journalPlan';
import { workLabel } from '../core/cardio';
import { duplicateWorkoutEntryIds, missingWorkoutEntries } from '../core/journalSync';
import { entrySets, entryTonnage, entryToSession } from '../core/journalStats';
import { buildCoachReport } from '../core/report';
import { buildExerciseIndex, type ExerciseIndex } from '../core/exerciseIndex';
import { normalizeExerciseKey } from '../core/exercises';
import { readableOn, slotColor } from '../core/palette';
import {
  dayCardPng, reportCardPng, journalCsv, downloadBlob, downloadText, dayFileStamp,
} from '../core/shareCard';
import { AnalysisTab } from './progress/AnalysisTab';
import { BodyTab } from './progress/BodyTab';
import { OneRmTab } from './progress/OneRmTab';
import { RecordsTab } from './progress/RecordsTab';
import { PlanDayDialog } from './progress/PlanDayDialog';
import { BodyMap } from '../components/BodyMap';
import { Chevron, Dialog, DialogAction, formatDate } from './progress/common';
import { loadPlans, planDateKey, type CalendarPlan } from '../core/calendarPlan';
import { baseOccurrences, scheduleFor, type PlannedDay, type WorkoutRef } from '../core/programSchedule';
import { askPlanPermission, checkPlanReminders } from '../core/planNotifications';
import type { Exercise, JournalEntry } from '../data/types';

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export function DiaryPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // «Дневник» = бывший «Мой прогресс» + календарь. С главного приходим
  // сразу на календарь (/diary?tab=calendar). Анализ теперь живёт внутри
  // «Календаря» свёрнутым блоком, отдельной вкладки больше нет.
  type Tab = 'calendar' | 'records' | 'one_rm' | 'body';
  const wanted = params.get('tab');
  const initial: Tab = wanted === 'records' || wanted === 'one_rm' || wanted === 'body'
    ? wanted : 'calendar';
  const [tab, setTab] = useState<Tab>(initial);
  // Месяц календаря общий для вкладки «Календарь» и «Записи»: «Месяц» в
  // объёме — это тот месяц, что открыт в календаре.
  const nowDate = new Date();
  const [cursor, setCursor] = useState({ y: nowDate.getFullYear(), m: nowDate.getMonth() });
  const { sessions } = useCoachStore();
  const { entries } = useJournalStore();

  // Догоняем журнал: тренировки, завершённые до появления записи (или
  // импортированные в историю тренера), попадают в дневник один раз.
  useEffect(() => {
    const sessionsNow = useCoachStore.getState().sessions;
    // Дубли, которые веб сам добавил к сессиям из Android-бэкапа (ts — финиш,
    // запись журнала — старт): рядом лежит оригинал из APK, дубль убираем.
    for (const id of duplicateWorkoutEntryIds(useJournalStore.getState().entries, sessionsNow)) {
      useJournalStore.getState().removeEntry(id);
    }
    const adds = missingWorkoutEntries(
      useJournalStore.getState().entries,
      sessionsNow,
      id => useProgramsStore.getState().programs.find(p => p.id === id)?.name,
    );
    for (const e of adds) useJournalStore.getState().addEntry(e);
  }, [entries.length, sessions.length]);

  // Напоминания о планах: раз в полминуты, пока вкладка открыта.
  useEffect(() => {
    void askPlanPermission();
    checkPlanReminders();
    const t = window.setInterval(() => checkPlanReminders(), 30_000);
    return () => window.clearInterval(t);
  }, []);

  return (
    <div className="h-[100dvh] overflow-hidden flex flex-col w-full">
      <div className="flex-none max-w-3xl mx-auto w-full space-y-4">
        <div className="flex items-center gap-1 safe-top-1">
          <button onClick={() => navigate(-1)} className="w-12 h-12 -ml-2 flex items-center justify-center rounded-full active:bg-black/5 flex-shrink-0"
            aria-label="Назад">
            <ChevronLeft size={26} style={{ color: 'var(--p-labels-text)' }} />
          </button>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-[var(--p-labels-text)]">Дневник</h1>
            <p className="text-[var(--color-text-secondary)] text-sm">Календарь, записи, тело, рекорды и анализ</p>
          </div>
        </div>

        <div className="bg-[var(--p-labels)] rounded-xl border border-[var(--p-outline)] p-1 flex">
          {([
            { id: 'calendar', label: 'Календарь' },
            { id: 'records', label: 'Рекорды' },
            { id: 'one_rm', label: '1ПМ' },
            { id: 'body', label: 'Тело' },
          ] as const).map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={clsx('flex-1 py-2 px-1 rounded-lg text-[13px] font-medium transition-colors',
                tab === t.id ? 'bg-[var(--p-circle)] text-[var(--p-on-circle)]' : 'text-[var(--color-text-secondary)] hover:bg-black/5')}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-0 fg-scroll fg-no-scrollbar">
        <div className="max-w-3xl mx-auto w-full pt-4 pb-4">
          {tab === 'calendar' && (
            <div className="space-y-3">
              <CalendarView cursor={cursor} onCursor={setCursor} />
              <JournalView cursor={cursor} />
            </div>
          )}
          {tab === 'records' && <RecordsTab />}
          {tab === 'one_rm' && <OneRmTab />}
          {tab === 'body' && <BodyTab />}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- календарь

interface MapResolver {
  index: ExerciseIndex;
  iconById: Map<string, string>;
  byName: Map<string, Exercise>;
}

interface EntryMap {
  primary: string[];
  secondary: string[];
  levels: Record<string, number>;
  muscles: string;
}

/**
 * Карта тела как в окне итога тренировки и в Android-журнале: основная
 * группа ярко, вторичные бледнее; под картой — объёмы по группам.
 */
function buildEntryMap(e: JournalEntry, res: MapResolver): EntryMap | null {
  const { index, iconById, byName } = res;
  const exTonnage = new Map<string, number>();
  const withFacts = new Set<string>();
  for (const f of e.setFacts || []) {
    if (!f?.exercise) continue;
    const key = normalizeExerciseKey(f.exercise);
    exTonnage.set(key, (exTonnage.get(key) || 0) + (f.weightKg || 0) * Math.max(0, f.reps || 0));
    withFacts.add(key);
  }

  const primaryIcons = new Set<string>();
  const secondaryIcons = new Set<string>();
  const groupVolume = new Map<string, number>();
  const iconVolume = new Map<string, number>();

  for (const it of e.items || []) {
    if (!it?.exercise) continue;
    const key = normalizeExerciseKey(it.exercise);
    const ex = byName.get(key);
    if (!ex) continue;
    const t = withFacts.has(key)
      ? (exTonnage.get(key) || 0)
      : (it.weightKg || 0) * (it.reps || 0) * (it.sets || 0);

    const primaryGid = ex.muscleGroup;
    const icon = iconById.get(primaryGid);
    const groupName = index.groupNameById.get(primaryGid) || '';
    if (icon) {
      primaryIcons.add(icon);
      if (groupName) groupVolume.set(groupName, (groupVolume.get(groupName) || 0) + t);
      iconVolume.set(icon, (iconVolume.get(icon) || 0) + t);
    }

    const seen = new Set<string>();
    for (const muscle of [ex.target, ...(ex.secondaryMuscles || [])]) {
      const low = (muscle || '').trim().toLowerCase();
      if (!low) continue;
      const gids: string[] = [];
      const byGroupName = index.groupIdByLowerName.get(low);
      if (byGroupName) gids.push(byGroupName);
      for (const gid of index.groupIdsByLowerSubgroup.get(low) || []) gids.push(gid);
      for (const gid of gids) {
        if (!gid || gid === primaryGid || seen.has(gid)) continue;
        seen.add(gid);
        const secIcon = iconById.get(gid);
        if (secIcon && !primaryIcons.has(secIcon)) secondaryIcons.add(secIcon);
      }
    }
  }
  for (const icon of [...secondaryIcons]) {
    if (primaryIcons.has(icon)) secondaryIcons.delete(icon);
  }
  if (primaryIcons.size === 0 && secondaryIcons.size === 0) return null;

  const groups = [...groupVolume.entries()].sort((a, b) => b[1] - a[1]);
  const muscles = groups
    .map(([name, v]) => {
      if (v < 0.5) return name;
      const vol = v >= 1000 ? `${(v / 1000).toFixed(1)} т` : `${Math.round(v)} кг`;
      return `${name} ${vol}`;
    })
    .join(' · ');

  const max = Math.max(0, ...iconVolume.values());
  const levels: Record<string, number> = {};
  if (max > 0.5) {
    for (const [icon, v] of iconVolume) {
      if (v < 0.5) continue;
      const ratio = v / max;
      levels[icon] = ratio >= 0.6 ? 3 : ratio >= 0.3 ? 2 : 1;
    }
  }

  return {
    primary: [...primaryIcons],
    secondary: [...secondaryIcons],
    levels,
    muscles,
  };
}

function minSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.max(0, Math.round(sec % 60));
  return s < 10 ? `${m}:0${s}` : `${m}:${s}`;
}


function CalendarView({ cursor, onCursor }: {
  cursor: { y: number; m: number };
  onCursor: (c: { y: number; m: number }) => void;
}) {
  const { entries } = useJournalStore();
  // Тренировки в дневнике — записи журнала, как CalendarFragment в APK:
  // ручные заметки без упражнений день не отмечают.
  const workouts = useMemo(() => entries.filter(e => (e.items || []).length > 0), [entries]);
  const now = new Date();
  // Прошедшие дни не открываются: в прошлое не вернуться, тренировку
  // задним числом не запланировать.
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  // Тап по дню открывает планы/добавление тренировки; tick перерисовывает
  // отметки планов после изменений в диалоге.
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [planTick, setPlanTick] = useState(0);

  // Активная программа тренера: её дни план раскладывает по датам сам.
  const activeProgramId = useCoachStore(s => s.activeProgramId);
  const activeSince = useCoachStore(s => s.activeSince);
  const programSince = useCoachStore(s => s.programSince);
  const programs = useProgramsStore(s => s.programs);
  const sessions = useCoachStore(s => s.sessions);
  const program = useMemo(
    () => programs.find(p => p.id === activeProgramId) ?? null,
    [programs, activeProgramId],
  );
  const programStart = activeProgramId
    ? (programSince?.[activeProgramId] ?? activeSince ?? 0)
    : 0;

  // Выполненные дни программы из журнала: сессия знает программа/день,
  // у импортированных записей остаётся заголовок «Программа · День».
  const programWorkouts = useMemo(() => {
    if (!program) return [];
    const bySession = new Map(sessions.map(s => [s.id, s]));
    const out: WorkoutRef[] = [];
    for (const e of entries) {
      if (!e.items || e.items.length === 0) continue;
      const s = e.sessionId ? bySession.get(e.sessionId) : undefined;
      let dayTitle = '';
      if (s && s.programId === program.id) {
        dayTitle = s.dayTitle || '';
      } else if (e.title && e.title.startsWith(`${program.name} · `)) {
        dayTitle = e.title.slice(program.name.length + 3);
      }
      if (dayTitle) out.push({ date: planDateKey(e.date), dayTitle });
    }
    return out;
  }, [entries, sessions, program]);

  const plannedByDate = useMemo(() => {
    const map = new Map<string, PlannedDay[]>();
    if (!program) return map;
    for (const p of scheduleFor(program, programStart, programWorkouts)) {
      if (!map.has(p.date)) map.set(p.date, []);
      map.get(p.date)!.push(p);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [program, programStart, programWorkouts, planTick]);

  // Границы курса: тренировка вне дней плана, но внутри курса — «сверх плана».
  const courseRange = useMemo(() => {
    if (!program) return null;
    const base = baseOccurrences(program, programStart);
    if (base.length === 0) return null;
    const dates = base.map(o => o.date).sort();
    return { min: dates[0], max: dates[dates.length - 1] };
  }, [program, programStart]);

  const plansByDate = useMemo(() => {
    const map = new Map<string, CalendarPlan[]>();
    const all = loadPlans();
    for (const p of all) {
      if (!map.has(p.date)) map.set(p.date, []);
      map.get(p.date)!.push(p);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planTick]);

  // Карта «дата → тренировки»
  const byDay = useMemo(() => {
    const map = new Map<string, typeof workouts>();
    for (const w of workouts) {
      const d = new Date(w.date);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(w);
    }
    return map;
  }, [workouts]);

  const first = new Date(cursor.y, cursor.m, 1);
  const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate();
  const offset = (first.getDay() + 6) % 7; // пн = 0

  const cells: (number | null)[] = [];
  for (let i = 0; i < offset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  const monthEntries = workouts.filter(e => {
    const d = new Date(e.date);
    return d.getFullYear() === cursor.y && d.getMonth() === cursor.m;
  });
  const monthTonnage = monthEntries.reduce((sum, e) => sum + entryTonnage(e), 0);
  const monthVolume = monthEntries.reduce((sum, e) =>
    sum + (e.items || []).reduce((v, i) => v + i.weightKg * i.reps * Math.max(1, i.sets || 1), 0), 0);

  return (
    <div className="bg-[var(--p-labels)] rounded-xl border border-[var(--p-outline)] p-4">
      <div className="flex items-center justify-between mb-4">
        <button onClick={() => onCursor(cursor.m === 0 ? { y: cursor.y - 1, m: 11 } : { y: cursor.y, m: cursor.m - 1 })}
          className="p-2 rounded-lg hover:bg-black/5 text-[var(--p-labels-text)]">
          ←
        </button>
        <h2 className="font-semibold text-[var(--p-labels-text)]">{MONTHS[cursor.m]} {cursor.y}</h2>
        <button onClick={() => onCursor(cursor.m === 11 ? { y: cursor.y + 1, m: 0 } : { y: cursor.y, m: cursor.m + 1 })}
          className="p-2 rounded-lg hover:bg-black/5 text-[var(--p-labels-text)]">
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
          const dateKey = `${cursor.y}-${String(cursor.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          const list = byDay.get(key) || [];
          const planned = plannedByDate.get(dateKey) || [];
          const plans = plansByDate.get(dateKey) || [];
          const hasPlan = planned.length > 0 || plans.length > 0;
          const hasDonePlan = planned.some(p => p.done);
          const hasOpenPlan = planned.some(p => !p.done);
          const overPlan = list.length > 0 && !hasPlan && !!courseRange
            && dateKey >= courseRange.min && dateKey <= courseRange.max;
          const isToday = d === now.getDate() && cursor.m === now.getMonth() && cursor.y === now.getFullYear();
          const isPast = dateKey < todayKey;
          return (
            <button key={i} type="button"
              onClick={isPast ? undefined : () => setOpenDay(dateKey)}
              disabled={isPast}
              className={clsx(
                'aspect-square rounded-lg flex flex-col items-center justify-center text-sm relative',
                isPast ? 'cursor-default' : 'active:opacity-80',
                list.length
                  ? 'bg-[var(--p-circle)]/20 text-[var(--p-outline)] font-semibold'
                  : hasPlan
                    ? 'bg-[var(--p-circle)]/10 text-[var(--p-labels-text)]'
                    : 'text-[var(--color-text-secondary)]',
                isToday && 'ring-2 ring-[var(--p-outline)]'
              )}>
              {d}
              {(list.length > 0 || hasPlan) && (
                <span className="text-[9px] leading-none mt-0.5">
                  {overPlan ? `${list.length} · сверх` : (
                    <>
                      {list.length > 0 ? `${list.length} тр.` : ''}
                      {list.length > 0 && hasPlan ? ' · ' : ''}
                      {hasDonePlan ? '✓' : ''}
                      {hasDonePlan && hasOpenPlan ? ' ' : ''}
                      {hasOpenPlan ? 'план' : ''}
                    </>
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-3 gap-3 mt-4 pt-4 border-t border-[var(--p-outline)]">
        <Stat label="Тренировок" value={String(monthEntries.length)} />
        <Stat label="Тоннаж" value={`${Math.round(monthTonnage / 1000)} т`} />
        <Stat label="Объём" value={`${Math.round(monthVolume / 1000)} т`} />
      </div>

      {/* Экспорт журнала — внизу карточки календаря, а не отдельной кнопкой
          между блоками. */}
      <div className="mt-2 flex justify-center">
        <button
          onClick={() => downloadText(journalCsv(entries), `fitguide-journal-${dayFileStamp(Date.now())}.csv`)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] active:bg-black/5"
          style={{ color: 'var(--p-labels-text)' }}
        >
          <Download className="w-4 h-4" /> Экспорт CSV
        </button>
      </div>

      {openDay && (
        <PlanDayDialog
          date={openDay}
          dayEntries={workouts.filter(e => planDateKey(e.date) === openDay)}
          planned={plannedByDate.get(openDay) ?? []}
          program={program}
          programStart={programStart}
          workouts={programWorkouts}
          onClose={() => setOpenDay(null)}
          onChanged={() => setPlanTick(t => t + 1)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- записи

/** Подпись периода в заголовках карточек: «за неделю / за месяц / за всё время». */
function periodPhrase(p: VolumePeriod): string {
  return p === 'week' ? 'за неделю' : p === 'month' ? 'за месяц' : 'за всё время';
}

function JournalView({ cursor }: { cursor: { y: number; m: number } }) {
  const { entries, removeEntry } = useJournalStore();
  const { removeSession } = useCoachStore();
  const { exercises, muscleGroups } = useExercises();
  const [shareFor, setShareFor] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [pendingDelete, setPendingDelete] = useState<JournalEntry | null>(null);
  // Один период на объём, «Под нагрузкой» и рекомендации: неделя (текущая),
  // месяц (открытый в календаре) или всё время.
  const [volumePeriod, setVolumePeriod] = useState<VolumePeriod>(() => {
    const saved = getString('diary_volume_period', '');
    if (saved === 'week' || saved === 'month' || saved === 'all') return saved;
    // Старые 7/30/90 дней переносим на новый выбор.
    const old = Number(getString('diary_volume_days', '7'));
    return old === 30 ? 'month' : old === 90 ? 'all' : 'week';
  });
  const pickVolumePeriod = (p: VolumePeriod) => {
    setVolumePeriod(p);
    setString('diary_volume_period', p);
  };
  const range = useMemo(
    () => periodRange(volumePeriod, entries, cursor.y, cursor.m),
    [volumePeriod, entries, cursor.y, cursor.m],
  );

  const groupNames = useMemo(
    () => Object.fromEntries(muscleGroups.map(g => [g.id, g.name])),
    [muscleGroups],
  );

  // Справочник грузится асинхронно; карта перерисуется, когда он придёт.
  const mapResolver = useMemo<MapResolver>(() => {
    const iconById = new Map<string, string>();
    for (const g of muscleGroups) {
      if (g?.id && g.icon) iconById.set(g.id, g.icon);
    }
    const byName = new Map<string, Exercise>();
    for (const e of exercises) byName.set(normalizeExerciseKey(e.name), e);
    return { index: buildExerciseIndex(muscleGroups, exercises), iconById, byName };
  }, [exercises, muscleGroups]);

  const toggle = (id: string) => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  // Цвет удаления: акцент (C), читаемый на заливке карточки (B).
  const deleteColor = readableOn(slotColor('circleIcons'), slotColor('labelsButtons'), 3);

  const remove = (e: JournalEntry) => {
    removeEntry(e.id);
    if (e.sessionId) removeSession(e.sessionId);
    setPendingDelete(null);
  };

  // CSV всего журнала — тот же формат, что в Android (строка на упражнение).
  // Кнопка живёт внизу карточки календаря (CalendarView).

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
      <WeeklyVolumeCard period={volumePeriod} range={range} cursor={cursor}
        onPickPeriod={pickVolumePeriod} />

      <UnderLoadCard period={volumePeriod} range={range} />

      <AnalysisBlock period={volumePeriod} range={range} />

      {entries.length === 0 ? (
        <div className="text-center py-10 text-[var(--color-text-secondary)] bg-[var(--p-labels)] rounded-xl border border-[var(--p-outline)]">
          <NotebookPen className="w-10 h-10 mx-auto mb-2 opacity-50" />
          Записей пока нет
        </div>
      ) : (
        <div className="space-y-2">
          {entries.map(e => {
            const open = expanded.has(e.id);
            // Карту считаем только для раскрытых карточек: справочник большой.
            const map = open ? buildEntryMap(e, mapResolver) : null;
            const totalSets = entrySets(e);
            const tonnage = entryTonnage(e);
            return (
              <div
                key={e.id}
                className="rounded-[16px] p-4"
                style={{ background: 'var(--p-labels)', border: '1px solid var(--p-outline)' }}
              >
                <button
                  type="button"
                  onClick={() => toggle(e.id)}
                  className="w-full flex items-start gap-2 text-left active:opacity-90"
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-[15px] font-bold" style={{ color: 'var(--p-on-labels)' }}>
                      {formatDate(e.date, true)}
                    </div>
                    <div className="mt-0.5 text-[13px]" style={{ color: 'var(--p-on-labels-soft)' }}>
                      {e.title || 'Тренировка'}
                    </div>
                  </div>
                  <Chevron open={open} color="var(--p-on-labels-soft)" />
                </button>

                <div className="mt-2 text-[13px]" style={{ color: 'var(--p-on-labels-soft)' }}>
                  {e.items.length} упр., {totalSets} подх., объём {Math.round(tonnage)} кг
                  {e.durationSec ? `, ${minSec(e.durationSec)}` : ''}
                </div>

                {open && (
                  <div>
                    {/* Сначала карта тела: сразу видно, что прокачали и сколько. */}
                    {map && (
                      <div className="mt-2">
                        <div
                          className="text-[11px] font-bold"
                          style={{ color: 'var(--p-on-labels-soft)', letterSpacing: '0.12em' }}
                        >
                          ПРОКАЧАЛИ
                        </div>
                        <BodyMap
                          primary={map.primary}
                          secondary={map.secondary}
                          levels={map.levels}
                          height={120}
                        />
                        <div
                          className="mt-0.5 text-[13px] font-bold text-center"
                          style={{ color: 'var(--p-on-labels)' }}
                        >
                          {map.muscles}
                        </div>
                        <div
                          className="mt-0.5 text-[11px] text-center"
                          style={{ color: 'var(--p-on-labels-soft)' }}
                        >
                          жёлтый — меньше объёма · зелёный — средне · красный — больше всего
                        </div>
                      </div>
                    )}

                    <div className="mt-3">
                      {(e.items || []).map((it, i) => {
                        const facts = (e.setFacts || []).filter(f => f.exercise === it.exercise);
                        const staticItem = (it.reps || 0) <= 0;
                        const isCardioFact = (f: typeof facts[number]) =>
                          !staticItem && (f.plannedSec || 0) > 0;
                        const cardioDetail = facts
                          .filter(isCardioFact)
                          .map(f => {
                            const parts = [`${f.reps} мин`];
                            if ((f.speedKmh || 0) > 0) parts.push(`${(f.speedKmh as number).toFixed(1)} км/ч`);
                            if ((f.gradePct || 0) > 0) parts.push(`${Math.round(f.gradePct as number)}%`);
                            if ((f.resistance || 0) > 0) parts.push(`ур. ${f.resistance}`);
                            if ((f.kcal || 0) > 0) parts.push(`${Math.round(f.kcal as number)} ккал`);
                            return parts.join(' · ');
                          })
                          .join(' · ');
                        const holdDetail = facts
                          .filter(f => staticItem && (f.plannedSec || 0) > 0)
                          .map(f => workLabel(f.actualSec || f.plannedSec || 0))
                          .filter(Boolean)
                          .join(' · ');
                        const detail = facts
                          .filter(f => !staticItem && !isCardioFact(f) && (f.reps || 0) > 0)
                          .map(f => {
                            const feel = f.feel === 1 ? 'до отказа' : f.feel === 2 ? 'предотказ' : f.feel === 3 ? 'легко' : '';
                            return feel ? `${f.reps} (${feel})` : String(f.reps);
                          })
                          .join(' · ');
                        return (
                          <div key={`${it.exercise}-${i}`}>
                            {i > 0 && (
                              <div className="my-2" style={{ height: 1, background: 'var(--color-outline)' }} />
                            )}
                            <div className="text-[14px] font-bold" style={{ color: 'var(--p-on-labels)' }}>
                              {it.exercise}
                            </div>
                            <div className="mt-0.5 text-[13px]" style={{ color: 'var(--p-on-labels-soft)' }}>
                              {planLine(e, it) ?? `Подходов: ${Math.max(1, it.sets || 1)}`}
                            </div>
                            {cardioDetail && (
                              <div className="mt-0.5 text-[13px]" style={{ color: 'var(--p-on-labels-soft)' }}>
                                Кардио: {cardioDetail}
                              </div>
                            )}
                            {holdDetail && (
                              <div className="mt-0.5 text-[13px]" style={{ color: 'var(--p-on-labels-soft)' }}>
                                Время: {holdDetail}
                              </div>
                            )}
                            {detail && (
                              <div className="mt-0.5 text-[13px]" style={{ color: 'var(--p-on-labels-soft)' }}>
                                Повторы: {detail}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {e.text && (
                      <p className="mt-2 text-[13px] whitespace-pre-wrap" style={{ color: 'var(--p-on-labels-soft)' }}>
                        {e.text}
                      </p>
                    )}

                    <div className="mt-2 flex gap-2">
                      <button
                        onClick={() => setShareFor(shareFor === e.id ? null : e.id)}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-[13px]"
                        style={{ border: '1px solid var(--p-outline)', color: 'var(--p-labels-text)' }}
                      >
                        <Share2 className="w-4 h-4" /> Поделиться днём
                      </button>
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

                    <button
                      type="button"
                      onClick={() => setPendingDelete(e)}
                      className="mt-3.5 w-full py-2 text-[13px] font-bold active:opacity-80"
                      style={{ color: deleteColor }}
                    >
                      Удалить тренировку
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {pendingDelete && (
        <Dialog
          title="Удалить тренировку?"
          onClose={() => setPendingDelete(null)}
          actions={
            <>
              <DialogAction onClick={() => setPendingDelete(null)}>Отмена</DialogAction>
              <DialogAction strong onClick={() => remove(pendingDelete)}>Удалить</DialogAction>
            </>
          }
        >
          <p className="text-[14px]" style={{ color: 'var(--color-text-secondary)' }}>
            Удалить запись «{pendingDelete.title || 'Тренировка'}»? Восстановить её будет нельзя.
          </p>
        </Dialog>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  // Как addStat в CalendarFragment: число сверху, подпись снизу, без рамки.
  return (
    <div className="text-center">
      <p className="font-bold text-[18px] text-[var(--p-labels-text)]">{value}</p>
      <p className="text-[11px] text-[var(--color-text-secondary)]">{label}</p>
    </div>
  );
}

// ---------------------------------------------------------------- объём

/**
 * «Объём по мышцам» из журнала: неделя (текущая, как есть), месяц (открытый
 * в календаре, среднее в неделю) или всё время (среднее по неделям с
 * тренировками). Ориентиры 10–16 и т.д. — недельные, с ними сравнивается число.
 */
function WeeklyVolumeCard({ period, range, cursor, onPickPeriod }: {
  period: VolumePeriod;
  range: PeriodRange;
  cursor: { y: number; m: number };
  onPickPeriod: (p: VolumePeriod) => void;
}) {
  const { entries } = useJournalStore();
  const { exercises, muscleGroups } = useExercises();
  const [reportOpen, setReportOpen] = useState(false);
  // Как в APK: блок «Объём по мышцам» сворачивается, выбор запоминаем.
  const [open, setOpen] = useState(() => getString('diary_volume_open', '1') !== '0');
  const toggle = () => {
    const next = !open;
    setOpen(next);
    setString('diary_volume_open', next ? '1' : '0');
  };

  const groupNames = useMemo(
    () => Object.fromEntries(muscleGroups.map(g => [g.id, g.name])),
    [muscleGroups],
  );

  const rows = useMemo(
    () => computeVolume(entriesInRange(entries, range.fromMs, range.toMs),
      exercises, groupNames, range.weeks),
    [entries, exercises, groupNames, range],
  );

  const periodHint = period === 'week'
    ? 'Текущая неделя, пн–вс'
    : period === 'month'
      ? `${MONTHS[cursor.m]} ${cursor.y} · среднее в неделю`
      : 'Среднее в неделю по неделям с тренировками';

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
      <button onClick={toggle} className="w-full flex items-center justify-between text-left">
        <span className="text-[14px] font-semibold" style={{ color: 'var(--color-text-main)' }}>
          Объём по мышцам · {periodPhrase(period)}
        </span>
        <span className="text-[16px] leading-none" style={{ color: 'var(--color-text-secondary)' }}>
          {open ? '▾' : '▸'}
        </span>
      </button>
      {open && (
        <>
          <div className="mt-1 flex gap-1.5">
            {VOLUME_PERIODS.map(p => (
              <button key={p.key} onClick={() => onPickPeriod(p.key)}
                className={clsx('px-3 py-1 rounded-full text-[12px] border transition-colors',
                  period === p.key
                    ? 'bg-[var(--p-circle)] text-[var(--p-on-circle)] border-transparent'
                    : 'border-[var(--p-outline)] text-[var(--color-text-secondary)]')}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="mt-1 text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
            {periodHint}
          </div>
        </>
      )}
      {open && (<>
      {rows.length === 0 ? (
        <div className="mt-1 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
          Пока нет тренировок {periodPhrase(period)}.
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
        <span><span style={{ color: STATUS_COLORS[1] }}>●</span> мало</span>
        <span><span style={{ color: STATUS_COLORS[2] }}>●</span> в норме</span>
        <span><span style={{ color: STATUS_COLORS[3] }}>●</span> много</span>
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
      </>)}
    </div>
  );
}

// ---------------------------------------------------------------- под нагрузкой

/**
 * «Под нагрузкой» — отдельная карточка, как объём: главное число, доля
 * от времени тренировок, средний подход и отработка плана. Данные только
 * по подходам с таймером: ручная запись «60 минут» не даёт времени работы.
 */
function UnderLoadCard({ period, range }: { period: VolumePeriod; range: PeriodRange }) {
  const { entries } = useJournalStore();
  const [open, setOpen] = useState(() => getString('diary_under_load_open', '1') !== '0');
  const toggle = () => {
    const next = !open;
    setOpen(next);
    setString('diary_under_load_open', next ? '1' : '0');
  };

  const data = useMemo(() => {
    const from = range.fromMs;
    const to = range.toMs;
    // Журнал — единый источник: после импорта из APK сессий может не быть.
    const sessions = (entries || [])
      .filter(e => (e.items || []).length > 0)
      .map(entryToSession);
    const report = buildReport(sessions, from, to);
    const timedWorkouts = sessions.filter(
      s => s.ts >= from && s.ts <= to && (s.setFacts || []).some(f => (f.actualSec || 0) > 0),
    ).length;
    return { report, timedWorkouts };
  }, [entries, range]);

  const { report, timedWorkouts } = data;
  const hasTime = timedWorkouts > 0 && (report.timedSets || 0) > 0;
  const avgSec = hasTime ? Math.round(report.workedSec / report.timedSets) : 0;

  return (
    <div className="bg-[var(--p-labels)] rounded-xl border border-[var(--p-outline)] p-4">
      <button onClick={toggle} className="w-full flex items-center justify-between text-left">
        <span className="text-[14px] font-semibold" style={{ color: 'var(--color-text-main)' }}>
          Под нагрузкой · {periodPhrase(period)}
        </span>
        <span className="text-[16px] leading-none" style={{ color: 'var(--color-text-secondary)' }}>
          {open ? '▾' : '▸'}
        </span>
      </button>
      {open && (
        hasTime ? (
          <>
            <div className="mt-1 text-[26px] font-bold" style={{ color: 'var(--color-text-main)' }}>
              {fmtDur(report.workedSec)}
            </div>
            <div className="text-[13px]" style={{ color: 'var(--color-text-secondary)' }}>
              {report.totalDurationSec > 0
                ? `${Math.round(report.workSharePct)} % времени тренировок`
                : periodPhrase(period)}
            </div>
            <div className="mt-1 space-y-0.5 text-[13px]" style={{ color: 'var(--color-text-secondary)' }}>
              <div>Средний подход — {avgSec} с</div>
              {report.planTimedSets >= 1 && report.planPct > 0 && (
                <div>Отработка плана по времени — {Math.round(report.planPct)} %</div>
              )}
              <div>С таймером — {timedWorkouts} из {report.workouts} тренировок</div>
            </div>
            <div className="mt-1.5 text-[11px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
              Время под нагрузкой — сумма работы в подходах без отдыха. Доля — от общего времени тренировок.
            </div>
          </>
        ) : (
          <div className="mt-1 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
            Пока нет данных по времени подходов.
          </div>
        )
      )}
    </div>
  );
}

// ---------------------------------------------------------------- анализ

/**
 * «Анализ» — бывшая отдельная вкладка, теперь свёрнутый блок в журнале.
 * Внутри только выводы: сводка под нагрузкой, план vs факт, динамика,
 * советы и отклонения. Упражнения с цифрами уже есть в записях, поэтому
 * список упражнений и объём по мышцам здесь не дублируются.
 */
function AnalysisBlock({ period, range }: { period: VolumePeriod; range: PeriodRange }) {
  const [open, setOpen] = useState(() => getString('diary_analysis_open', '0') === '1');
  const toggle = () => {
    const next = !open;
    setOpen(next);
    setString('diary_analysis_open', next ? '1' : '0');
  };
  return (
    <div>
      <button onClick={toggle}
        className="w-full flex items-center justify-between px-4 py-3 rounded-xl border"
        style={{ background: 'var(--p-labels)', borderColor: 'var(--p-outline)' }}>
        <span className="text-[14px] font-semibold" style={{ color: 'var(--color-text-main)' }}>
          Рекомендации · {periodPhrase(period)}
        </span>
        <span className="text-[16px] leading-none" style={{ color: 'var(--color-text-secondary)' }}>
          {open ? '▾' : '▸'}
        </span>
      </button>
      {open && (
        <div className="mt-2">
          <AnalysisTab digest range={range} />
        </div>
      )}
    </div>
  );
}
