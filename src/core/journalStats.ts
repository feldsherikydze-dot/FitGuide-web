// Общая арифметика по журналу: тоннаж, подходы, рекорды.
//
// Один источник для «Дневника», «Рекордов», «1ПМ» и карточки «Поделиться днём».
// Раньше каждая вкладка считала по-своему: дневник — по фактам подходов,
// рекорды и шеринг — по плану, и объём на соседних экранах расходился.
// Теперь правила одни:
//   • факты подходов важнее плана (план 4×10, по факту 10/8/8/6 — это 3,2 т, а не 4);
//   • упражнения без фактов (старые записи) считаются по плану;
//   • 1ПМ оценивается только по 1–10 повторам: выше формула Эпли врёт.

import type { JournalEntry, PrEntry, Session } from '../data/types';

/** Верхняя граница повторов, на которой оценка 1ПМ ещё осмысленна. */
export const RM_MAX_REPS = 10;

/**
 * Запись журнала → сессия тренера. Анализ и рекомендации должны считать по
 * журналу — единому источнику, — а не по live-сессиям: после импорта из APK
 * сессий может не быть, и дневник с рекомендациями показывали разные цифры.
 */
export function entryToSession(e: JournalEntry): Session {
  return {
    id: e.id,
    programId: '',
    week: 0,
    dayTitle: e.title || 'Тренировка',
    ts: e.date,
    startedAt: e.date,
    durationSec: e.durationSec,
    adjusted: e.adjusted,
    deload: e.deload,
    items: (e.items || []).map(it => ({
      exercise: it.exercise,
      weightKg: it.weightKg,
      reps: it.reps,
      sets: Math.max(1, it.sets || 1),
      targetSets: 0,
    })),
    setFacts: (e.setFacts || []).map(f => ({
      exercise: f.exercise,
      feel: (f.feel === 1 || f.feel === 3 ? f.feel : 2) as 1 | 2 | 3,
      reps: f.reps,
      weightKg: f.weightKg,
      actualSec: f.actualSec,
      plannedSec: f.plannedSec,
      hrAvg: f.hrAvg,
      kcal: f.kcal,
      speedKmh: f.speedKmh,
      gradePct: f.gradePct,
      resistance: f.resistance,
      ...(f.dropset ? { dropset: true } : {}),
    })),
  };
}

/** Оценка 1ПМ по Эпли. 0 — подход вне диапазона 1–10, оценка не нужна. */
export function estimateRm(weightKg: number, reps: number): number {
  if (!(weightKg > 0) || reps < 1 || reps > RM_MAX_REPS) return 0;
  return reps === 1 ? weightKg : weightKg * (1 + reps / 30);
}

/** Тоннаж записи: по фактам подходов; для упражнений без фактов — план. */
export function entryTonnage(e: JournalEntry): number {
  let total = 0;
  const covered = new Set<string>();
  for (const f of e.setFacts || []) {
    if (!f.exercise) continue;
    total += (f.weightKg || 0) * Math.max(0, f.reps || 0);
    covered.add(f.exercise);
  }
  for (const it of e.items || []) {
    if (covered.has(it.exercise)) continue;
    total += it.weightKg * it.reps * Math.max(1, it.sets || 1);
  }
  return total;
}

/** Подходы записи: факты + план для упражнений без фактов. */
export function entrySets(e: JournalEntry): number {
  let total = 0;
  const covered = new Set<string>();
  for (const f of e.setFacts || []) {
    if (!f.exercise) continue;
    total += 1;
    covered.add(f.exercise);
  }
  for (const it of e.items || []) {
    if (covered.has(it.exercise)) continue;
    total += Math.max(1, it.sets || 1);
  }
  return total;
}

export interface RecordRow {
  exercise: string;
  totalTonnage: number;
  totalSets: number;
  best1rm: number;
  maxWeight: number;
  maxReps: number;
  bestDate: number;
  manual: boolean;
}

/**
 * Лучший подход и 1ПМ. 1ПМ — только 1–10 повторов; лучший подход по весу
 * считается всегда, иначе многоповторка (15–20) вообще не попадала в рекорды.
 */
function addBest(r: RecordRow, weightKg: number, reps: number, date: number): void {
  // Статика и подтягивания без веса: 1ПМ не будет, но дата записи нужна.
  if (date > 0 && r.bestDate <= 0) r.bestDate = date;
  if (!(weightKg > 0) || reps < 1) return;
  if (weightKg > r.maxWeight || (weightKg === r.maxWeight && reps > r.maxReps)) {
    r.maxWeight = weightKg;
    r.maxReps = reps;
    if (r.bestDate <= 0) r.bestDate = date;
  }
  const rm = estimateRm(weightKg, reps);
  if (rm > r.best1rm) {
    r.best1rm = rm;
    r.bestDate = date;
  }
}

/**
 * Рекорды по журналу и ручным записям. Журнал — источник истины, как в
 * Android; сессии нужны только чтобы догнать ещё не записанные тренировки
 * (это делает вызывающий через missingWorkoutEntries).
 */
export function buildRecords(
  entries: JournalEntry[],
  prs: PrEntry[],
  bestManual: (name: string) => PrEntry | null,
): RecordRow[] {
  const byName = new Map<string, RecordRow>();
  const ensure = (name: string) => {
    let r = byName.get(name);
    if (!r) {
      r = {
        exercise: name, totalTonnage: 0, totalSets: 0, best1rm: 0,
        maxWeight: 0, maxReps: 0, bestDate: 0, manual: false,
      };
      byName.set(name, r);
    }
    return r;
  };

  for (const e of entries) {
    const factNames = new Set<string>();
    for (const f of e.setFacts || []) {
      if (!f.exercise) continue;
      factNames.add(f.exercise);
      const w = f.weightKg || 0;
      const reps = Math.max(0, f.reps || 0);
      const r = ensure(f.exercise);
      r.totalTonnage += w * reps;
      r.totalSets += 1;
      // Дроп-подход: тоннаж и объём — да, рекорды и 1ПМ — только рабочие подходы.
      if (!f.dropset) addBest(r, w, reps, e.date);
    }
    for (const it of e.items || []) {
      if (factNames.has(it.exercise)) continue;
      const sets = Math.max(1, it.sets || 1);
      const r = ensure(it.exercise);
      r.totalTonnage += it.weightKg * it.reps * sets;
      r.totalSets += sets;
      addBest(r, it.weightKg, it.reps, e.date);
    }
  }

  for (const p of prs) {
    const r = ensure(p.name);
    r.totalTonnage += p.weight * p.reps;
    r.totalSets += 1;
    addBest(r, p.weight, p.reps, p.date);
  }

  for (const r of byName.values()) r.manual = !!bestManual(r.exercise);

  return Array.from(byName.values()).sort(
    (a, b) => b.best1rm - a.best1rm || b.maxWeight - a.maxWeight);
}
