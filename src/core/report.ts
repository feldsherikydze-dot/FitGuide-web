// FitGuide Web — отчёт для тренера за неделю.
//
// Как в Android CoachReport: тренировки и объём за 7 дней, прогресс e1RM
// и плато за 30 дней. Без UI-зависимостей, кроме названий групп.

import type { Exercise, JournalEntry } from '../data/types';
import { epley } from './assessment';
import { computeVolume, weekEntries, type VolumeRow } from './volume';

export interface CoachReportData {
  workouts: number;
  sets: number;
  tonnage: number;
  volume: VolumeRow[];
  progress: string[];
  plateaus: string[];
  week: JournalEntry[];
  from: number;
  to: number;
}

export function buildCoachReport(
  all: JournalEntry[],
  exercises: Exercise[],
  groupNames?: Record<string, string>,
): CoachReportData {
  const now = Date.now();
  const week = weekEntries(all, 7);
  let sets = 0;
  let ton = 0;
  for (const e of week) {
    for (const it of e.items || []) {
      sets += Math.max(1, it.sets || 1);
      ton += (it.weightKg || 0) * (it.reps || 0) * Math.max(1, it.sets || 1);
    }
  }

  // Лучший e1RM по дням за 30 дней: первый и последний день.
  const cutoff30 = now - 30 * 24 * 3600 * 1000;
  const best = new Map<string, Map<number, number>>();
  for (const e of all) {
    if (e.date < cutoff30) continue;
    const day = Math.floor(e.date / (24 * 3600 * 1000));
    for (const it of e.items || []) {
      if (!it.exercise || !(it.weightKg > 0) || !(it.reps > 0)) continue;
      const rm = epley(it.weightKg, it.reps);
      const byDay = best.get(it.exercise) || new Map<number, number>();
      if (!byDay.has(day) || (byDay.get(day) as number) < rm) {
        byDay.set(day, rm);
      }
      best.set(it.exercise, byDay);
    }
  }

  const gains: { name: string; delta: number }[] = [];
  const plateaus: string[] = [];
  for (const [name, byDay] of best) {
    if (byDay.size < 2) continue;
    const days = [...byDay.keys()].sort((a, b) => a - b);
    const first = byDay.get(days[0]) as number;
    const last = byDay.get(days[days.length - 1]) as number;
    if (last - first > 0.05) {
      gains.push({ name, delta: last - first });
    }
    if (byDay.size >= 3 && first > 0 && ((last - first) / first) * 100 < 1) {
      plateaus.push(name);
    }
  }
  gains.sort((a, b) => b.delta - a.delta);

  return {
    workouts: week.length,
    sets,
    tonnage: ton,
    volume: computeVolume(week, exercises, groupNames),
    progress: gains.slice(0, 5).map(g => `${g.name} +${g.delta.toFixed(1)} кг`),
    plateaus: plateaus.slice(0, 5),
    week,
    from: now - 7 * 24 * 3600 * 1000,
    to: now,
  };
}
