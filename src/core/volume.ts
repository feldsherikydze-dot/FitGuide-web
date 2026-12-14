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

export function volumeStatus(row: VolumeRow): 0 | 1 | 2 | 3 {
  if (!row.max) return 0;
  if (row.sets < row.min) return 1;
  if (row.sets > row.max) return 3;
  return 2;
}

const STATUS_COLORS = ['#6E767B', '#D89A1F', '#2FA84F', '#DF4A45'];

export function statusColor(row: VolumeRow): string {
  return STATUS_COLORS[volumeStatus(row)];
}

/** Свести подходы записей журнала в категории с нормами. */
export function computeVolume(
  entries: JournalEntry[],
  exercises: Exercise[],
  groupNames?: Record<string, string>,
  days = 7,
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
  const span = Math.max(1, days);
  for (const [key, sets] of setsByCat) {
    const cat = VOLUME_CATEGORIES.find(c => c.key === key);
    rows.push({
      key,
      name: cat?.name || groupNames?.[key] || key,
      // Нормы недельные: за 30/90 дней сырые подходы давали ложный «перебор».
      sets: Math.round((sets * 7) / span),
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
