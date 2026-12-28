// Строка плана упражнения в журнале и на PNG дня — паритет с Android
// (JournalEntry.planText): у статики (планка) и кардио повторов нет,
// поэтому показываем время, а не «1 × 0».

import { workLabel } from './cardio';

type PlanItem = {
  exercise: string;
  weightKg: number;
  reps: number;
  sets?: number;
};

/** Минимум полей факта, который нужен строке плана (общий для дня и сессии). */
type PlanFact = {
  exercise: string;
  reps?: number;
  plannedSec?: number;
  actualSec?: number;
  dropset?: boolean;
};

/** null — старая запись без фактов: вызывающий сам решает, что показать. */
export function planLine(e: { setFacts?: PlanFact[] }, it: PlanItem): string | null {
  const sets = Math.max(1, it.sets || 1);
  // Дроп-подходы — отдельные факты: в план-строку рабочих подходов не идут.
  const facts = (e.setFacts || []).filter(f => f.exercise === it.exercise && !f.dropset);

  // Статика: повторов нет. Время берём из любого факта подхода — старые
  // записи могли положить «1 минуту» в reps, это всё равно не кардио.
  if ((it.reps || 0) <= 0) {
    const hold = facts.find(f => (f.plannedSec || 0) > 0);
    if (hold) {
      const time = workLabel(hold.plannedSec || hold.actualSec || 0);
      return it.weightKg > 0.01
        ? `${sets} × ${time} · ${it.weightKg.toFixed(1)} кг`
        : `${sets} × ${time}`;
    }
    return null;
  }

  const cardio = facts.some(f => (f.plannedSec || 0) > 0);
  if (cardio) {
    return it.weightKg > 0.01
      ? `${sets} × ${it.reps} мин · ${it.weightKg.toFixed(1)} кг`
      : `${sets} × ${it.reps} мин`;
  }

  return it.weightKg > 0.01
    ? `${sets} × ${it.reps} · ${it.weightKg.toFixed(1)} кг`
    : `${sets} × ${it.reps}`;
}
