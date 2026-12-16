// FitGuide Web — недельные ориентиры объёма по группам мышц.
//
// Диапазоны — как в Android VolumeReport: рабочие подходы в неделю на группу.
// Спина = сумма широчайших (g3), трапеций (g2), ромбовидных (g5) и поясницы (g4).
// Группы без нормы (приводящие, предплечья, шея, кардио) показываются счётчиком.

import type { Exercise, JournalEntry } from '../data/types';

export interface VolumeCategory {
  key: string;
  name: string;
  groups: string[];
  min: number;
  max: number;
}

export const VOLUME_CATEGORIES: VolumeCategory[] = [
  { key: 'g16', name: 'Грудь', groups: ['g16'], min: 10, max: 16 },
  { key: 'back', name: 'Спина', groups: ['g2', 'g3', 'g4', 'g5'], min: 12, max: 18 },
  { key: 'g1', name: 'Плечи', groups: ['g1'], min: 10, max: 16 },
  { key: 'g9', name: 'Квадрицепс', groups: ['g9'], min: 10, max: 16 },
  { key: 'g10', name: 'Бицепс бедра', groups: ['g10'], min: 8, max: 14 },
  { key: 'g11', name: 'Ягодицы', groups: ['g11'], min: 8, max: 16 },
  { key: 'g6', name: 'Бицепс', groups: ['g6'], min: 6, max: 10 },
  { key: 'g7', name: 'Трицепс', groups: ['g7'], min: 6, max: 10 },
  { key: 'g13', name: 'Икры', groups: ['g13'], min: 8, max: 15 },
  { key: 'g14', name: 'Пресс', groups: ['g14'], min: 6, max: 12 },
];

export interface VolumeRow {
  key: string;
  name: string;
  sets: number;
  min: number;
  max: number; // 0 — ориентира нет
}

// Период показа объёма: неделя (текущая календарная, пн–вс), месяц
// (открытый в календаре) или всё время. Для месяца и «всего времени»
// подходы приводятся к среднему в неделю.
export type VolumePeriod = 'week' | 'month' | 'all';

export const VOLUME_PERIODS: { key: VolumePeriod; label: string }[] = [
  { key: 'week', label: 'Неделя' },
  { key: 'month', label: 'Месяц' },
  { key: 'all', label: 'Всё время' },
];

export interface PeriodRange {
  fromMs: number;
  toMs: number;
  /** Длина периода в днях — для подписей и порогов рекомендаций. */
  days: number;
  /** Недель для приведения объёма к недельному: 1 — неделя, дни/7 — месяц,
      число недель с тренировками — всё время. */
  weeks: number;
}

const DAY_MS = 24 * 3600 * 1000;

/** Начало календарной недели (понедельник 00:00) для момента ms. */
export function startOfWeek(ms: number): number {
  const d = new Date(ms);
  const dow = (d.getDay() + 6) % 7; // пн = 0
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow).getTime();
}

/** Диапазон выбранного периода. year/month — месяц, открытый в календаре (0..11). */
export function periodRange(
  period: VolumePeriod,
  entries: JournalEntry[],
  year: number,
  month: number,
  now = Date.now(),
): PeriodRange {
  if (period === 'week') {
    // Текущая календарная неделя: подходы как есть, без приведения.
    return { fromMs: startOfWeek(now), toMs: now, days: 7, weeks: 1 };
  }
  if (period === 'month') {
    const start = new Date(year, month, 1).getTime();
    const end = new Date(year, month + 1, 1).getTime() - 1;
    const monthDays = new Date(year, month + 1, 0).getDate();
    const nowDate = new Date(now);
    const isCurrent = nowDate.getFullYear() === year && nowDate.getMonth() === month;
    const isFuture = start > now;
    // Текущий месяц считаем по прошедшим дням: в середине месяца иначе
    // всегда было бы «мало» — будто месяц уже закончился.
    const days = isCurrent ? nowDate.getDate() : monthDays;
    const d = Math.max(1, days);
    return {
      fromMs: start,
      toMs: isCurrent ? now : end,
      days: d,
      weeks: d / 7,
    };
  }
  // Всё время: среднее в неделю по неделям, где реально были тренировки
  // (отпуск и перерывы среднее не тянут вниз).
  const timed = entries.filter(e => (e.items || []).length > 0 && e.date > 0);
  if (timed.length === 0) {
    return { fromMs: now, toMs: now, days: 1, weeks: 1 };
  }
  let minTs = Infinity;
  const weekSet = new Set<number>();
  for (const e of timed) {
    if (e.date < minTs) minTs = e.date;
    weekSet.add(startOfWeek(e.date));
  }
  const fromMs = startOfWeek(minTs);
  const toMs = Math.max(now, minTs);
  const days = Math.max(1, Math.round((toMs - fromMs) / DAY_MS));
  return { fromMs, toMs, days, weeks: Math.max(1, weekSet.size) };
}

/** Записи журнала в пределах периода [fromMs, toMs]. */
export function entriesInRange(entries: JournalEntry[], fromMs: number, toMs: number): JournalEntry[] {
  return entries.filter(e => e.date >= fromMs && e.date <= toMs);
}

export function volumeStatus(row: VolumeRow): 0 | 1 | 2 | 3 {
  if (!row.max) return 0;
  if (row.sets < row.min) return 1;
  if (row.sets > row.max) return 3;
  return 2;
}

/** Светофор объёма: 0 — нет данных, 1 — мало, 2 — норма, 3 — много (как volumeNone/Low/Ok/High в Android). */
export const STATUS_COLORS = ['#6E767B', '#D89A1F', '#2FA84F', '#DF4A45'];

export function statusColor(row: VolumeRow): string {
  return STATUS_COLORS[volumeStatus(row)];
}

/**
 * Свести подходы записей журнала в категории с нормами.
 * weeks — делитель для приведения к недельному (1 — подходы как есть за неделю,
 * дни/7 — среднее за месяц, число недель с тренировками — за всё время).
 */
export function computeVolume(
  entries: JournalEntry[],
  exercises: Exercise[],
  groupNames?: Record<string, string>,
  weeks = 1,
): VolumeRow[] {
  const byExercise = new Map<string, Exercise>();
  for (const ex of exercises) {
    byExercise.set(ex.name.trim().toLowerCase(), ex);
  }
  const setsByCat = new Map<string, number>();
  for (const e of entries) {
    for (const it of e.items || []) {
      const ex = byExercise.get((it.exercise || '').trim().toLowerCase());
      if (!ex) continue;
      const cat = VOLUME_CATEGORIES.find(c => c.groups.includes(ex.muscleGroup));
      const key = cat ? cat.key : ex.muscleGroup;
      setsByCat.set(key, (setsByCat.get(key) || 0) + Math.max(1, it.sets || 1));
    }
  }
  const rows: VolumeRow[] = [];
  const span = Math.max(0.01, weeks);
  for (const [key, sets] of setsByCat) {
    const cat = VOLUME_CATEGORIES.find(c => c.key === key);
    rows.push({
      key,
      name: cat?.name || groupNames?.[key] || key,
      // Нормы недельные: за месяц и всё время подходы приводятся к неделе.
      sets: Math.round(sets / span),
      min: cat?.min || 0,
      max: cat?.max || 0,
    });
  }
  return rows.sort((a, b) => b.sets - a.sets);
}

export function weekEntries(entries: JournalEntry[], days = 7): JournalEntry[] {
  const cutoff = Date.now() - days * 24 * 3600 * 1000;
  return entries.filter(e => e.date >= cutoff);
}
