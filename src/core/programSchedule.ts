// Проекция активной программы тренера на календарь.
//
// Программа — это очередь тренировок (неделя → день). Календарь показывает:
//   • выполненные дни — на их фактических датах (✓);
//   • оставшуюся очередь — на ближайших слотах, начиная с сегодня/после
//     последней выполненной тренировки.
// Поэтому если сделать «грудь» сверх плана раньше, на её плановый день
// встанет следующая по программе тренировка («спина») — очередь сдвигается
// по факту, а не ждёт календарной даты.
//
// Ручной перенос/удаление меняют порядок этой очереди: удаление подтягивает
// следующие дни, перенос ставит день на выбранный слот. Порядок программы
// при этом сохраняется. Ручные тренировки живут отдельно (calendarPlan.ts).

import type { Program } from '../data/types';
import { getJSON, remove, setJSON } from './storage';

export interface PlanOccurrence {
  /** Устойчивый ключ внутри программы: w3d1 (неделя 3, день 1). */
  key: string;
  title: string;
  phaseLabel: string;
  week: number;
  /** yyyy-MM-dd */
  date: string;
}

export interface PlannedDay extends PlanOccurrence {
  /** День уже выполнен (дата — фактическая). */
  done?: boolean;
}

/** Выполненная тренировка программы: день и дата из журнала. */
export interface WorkoutRef {
  date: string;
  /** Название дня программы (без имени программы). */
  dayTitle: string;
}

interface ScheduleState {
  programId: string;
  /** Порядок ключей очереди; ключа нет — день удалён. */
  order: string[];
}

const STORE_KEY = 'plan_schedule_v1';

/** Смещения дней внутри недели: 3 тренировки — Пн/Ср/Пт и т.д. */
const OFFSETS: Record<number, number[]> = {
  1: [2],
  2: [0, 3],
  3: [0, 2, 4],
  4: [0, 1, 3, 4],
  5: [0, 1, 2, 3, 4],
  6: [0, 1, 2, 3, 4, 5],
  7: [0, 1, 2, 3, 4, 5, 6],
};

function offsetsFor(count: number): number[] {
  if (count <= 0) return [];
  if (OFFSETS[count]) return OFFSETS[count];
  return Array.from({ length: count }, (_, i) => i % 7);
}

export function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDays(base: Date, days: number): Date {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

/** Базовые слоты программы: очередь тренировок с датами от старта. */
export function baseOccurrences(program: Program, startMs: number): PlanOccurrence[] {
  if (!program || !program.phases || program.weeks <= 0) return [];
  const start = addDays(new Date(startMs > 0 ? startMs : Date.now()), 0);
  const out: PlanOccurrence[] = [];
  for (let week = 1; week <= program.weeks; week++) {
    const phase = program.phases.find(p => week >= p.weekStart && week <= p.weekEnd)
      ?? program.phases[program.phases.length - 1];
    const days = phase?.days ?? [];
    if (days.length === 0) continue;
    const offs = offsetsFor(days.length);
    for (let i = 0; i < days.length; i++) {
      const day = days[i];
      if (!day) continue;
      out.push({
        key: `w${week}d${i}`,
        title: day.title || `День ${i + 1}`,
        phaseLabel: phase?.label ?? '',
        week,
        date: localDateKey(addDays(start, (week - 1) * 7 + (offs[i] ?? i))),
      });
    }
  }
  return out;
}

function loadState(programId: string, baseKeys: string[]): ScheduleState {
  const raw = getJSON<ScheduleState | null>(STORE_KEY, null);
  if (raw && raw.programId === programId && Array.isArray(raw.order)) {
    const known = new Set(baseKeys);
    const order = raw.order.filter(k => known.has(k));
    for (const k of baseKeys) {
      if (!order.includes(k)) order.push(k);
    }
    return { programId, order };
  }
  return { programId, order: baseKeys.slice() };
}

function saveState(state: ScheduleState): void {
  setJSON(STORE_KEY, state);
}

/** Ключи выполненных дней и их фактические даты (сопоставление по названию дня). */
function matchDone(order: string[], base: PlanOccurrence[], workouts: WorkoutRef[]): Map<string, string> {
  const byKey = new Map(base.map(o => [o.key, o]));
  const matched = new Map<string, string>();
  const sorted = [...(workouts || [])]
    .filter(w => w && w.dayTitle)
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const w of sorted) {
    for (const key of order) {
      if (matched.has(key)) continue;
      const occ = byKey.get(key);
      if (!occ) continue;
      if (occ.title === w.dayTitle) {
        matched.set(key, w.date);
        break;
      }
    }
  }
  return matched;
}

/**
 * Раскладка плана: выполненные дни — на фактических датах, оставшаяся очередь —
 * на ближайших свободных слотах. Порядок очереди — из сохранённого state.
 */
function buildPlan(program: Program, base: PlanOccurrence[], order: string[],
                   workouts: WorkoutRef[]): PlannedDay[] {
  const byKey = new Map(base.map(o => [o.key, o]));
  const matched = matchDone(order, base, workouts);

  const done: PlannedDay[] = [];
  let lastDone = '';
  for (const key of order) {
    const occ = byKey.get(key);
    if (!occ || !matched.has(key)) continue;
    const date = matched.get(key)!;
    done.push({ ...occ, date, done: true });
    if (date > lastDone) lastDone = date;
  }

  // Оставшаяся очередь начинается после последней выполненной тренировки,
  // но не в прошлом: план всегда «живой» с сегодняшнего дня.
  const yesterday = localDateKey(addDays(new Date(), -1));
  const anchor = lastDone > yesterday ? lastDone : yesterday;
  const allSlots = base.map(o => o.date).sort();
  const slots = allSlots.filter(d => d > anchor);

  const remaining: PlannedDay[] = [];
  let si = 0;
  for (const key of order) {
    const occ = byKey.get(key);
    if (!occ || matched.has(key)) continue;
    if (si >= slots.length) break;
    remaining.push({ ...occ, date: slots[si++] });
    void key;
  }

  done.sort((a, b) => a.date.localeCompare(b.date));
  return [...done, ...remaining];
}

/** План на календаре: выполненные + оставшиеся дни. */
export function scheduleFor(program: Program | null, startMs: number,
                            workouts: WorkoutRef[] = []): PlannedDay[] {
  if (!program) return [];
  const base = baseOccurrences(program, startMs);
  if (base.length === 0) return [];
  const state = loadState(program.id, base.map(o => o.key));
  return buildPlan(program, base, state.order, workouts);
}

/** Перенос дня на выбранный слот плана: он встаёт на это место очереди.
 * Дата вне слотов обрезается до ближайшего (первый/последний слот).
 */
export function moveOccurrence(program: Program, startMs: number, key: string,
                               targetDate: string, workouts: WorkoutRef[] = []): void {
  const base = baseOccurrences(program, startMs);
  if (base.length === 0) return;
  const state = loadState(program.id, base.map(o => o.key));
  const plan = buildPlan(program, base, state.order, workouts);
  const matched = matchDone(state.order, base, workouts);
  if (matched.has(key)) return;

  const remainingDates = plan.filter(p => !p.done).map(p => p.date).sort();
  if (remainingDates.length === 0) return;
  let target = targetDate;
  if (target < remainingDates[0]) target = remainingDates[0];
  const last = remainingDates[remainingDates.length - 1];
  if (target > last) target = last;
  let rank = remainingDates.findIndex(d => d >= target);
  if (rank < 0) rank = remainingDates.length - 1;

  const unmatched = state.order.filter(k => !matched.has(k));
  const from = unmatched.indexOf(key);
  if (from < 0) return;
  unmatched.splice(from, 1);
  unmatched.splice(Math.max(0, Math.min(rank, unmatched.length)), 0, key);

  // Сохраняем позиции выполненных ключей, подменяя только очередь.
  let u = 0;
  state.order = state.order.map(k => (matched.has(k) ? k : unmatched[u++]));
  saveState(state);
}

/** Удаление дня из плана: остальные подтягиваются на слоты по порядку. */
export function deleteOccurrence(program: Program, startMs: number, key: string): void {
  const base = baseOccurrences(program, startMs);
  const state = loadState(program.id, base.map(o => o.key));
  state.order = state.order.filter(k => k !== key);
  saveState(state);
}

/** Сброс ручных правок (например, при смене программы). */
export function resetSchedule(): void {
  remove('plan_schedule_v1');
}
