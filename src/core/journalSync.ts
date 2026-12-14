// Запись завершённой тренировки в дневник — зеркало WorkoutActivity.saveJournal
// (buildJournalEntry → JournalStore.add). В вебе тренировки живут в coach-сессиях,
// а «Дневник → Записи» и календарь читают журнал: без этого веб-дневник после
// тренировок оставался пустым, хотя Android показывал их как обычно.

import type { JournalEntry, JournalSetFact, Session } from '../data/types';

/** Тренировка → запись журнала. null — если подходов нет, писать нечего. */
export function sessionToEntry(
  s: Session,
  durationSec?: number,
  programName?: string,
): JournalEntry | null {
  const items = (s.items || [])
    .filter(it => (it.sets || 0) > 0)
    .map(it => ({ exercise: it.exercise, weightKg: it.weightKg, reps: it.reps, sets: it.sets }));
  if (!items.length) return null;

  const facts: JournalSetFact[] = (s.setFacts || []).map(f => ({
    exercise: f.exercise,
    plannedSec: f.plannedSec || 0,
    actualSec: f.actualSec || 0,
    reps: f.reps || 0,
    weightKg: f.weightKg || 0,
    hrAvg: f.hrAvg || 0,
    kcal: f.kcal || 0,
    speedKmh: f.speedKmh || 0,
    gradePct: f.gradePct || 0,
    resistance: f.resistance || 0,
    feel: f.feel,
  }));

  const duration = durationSec ?? s.durationSec ?? 0;
  // Заголовок как EXTRA_TITLE в APK: «Программа · День», у свободной — имя дня.
  const title = programName ? `${programName} · ${s.dayTitle}` : (s.dayTitle || 'Тренировка');
  return {
    id: `j-${s.id}`,
    sessionId: s.id,
    // Как entry.date в buildJournalEntry: начало тренировки, а не момент финиша.
    date: s.startedAt || s.ts || Date.now(),
    title,
    text: '',
    durationSec: duration > 0 ? duration : undefined,
    adjusted: s.adjusted || undefined,
    deload: s.deload || undefined,
    items,
    setFacts: facts.length ? facts : undefined,
  };
}

/**
 * Какие завершённые сессии ещё не имеют записи в журнале.
 *
 * Совпадение ищем по sessionId (наши записи), а для импортированных из Android —
 * по времени старта ±2 минуты: там запись и сессия пришли из разных ключей
 * одного бэкапа и id не связаны. Двух тренировок в одну минуту не бывает,
 * а ручные заметки без упражнений (items пуст) в проверку не попадают.
 */
export function missingWorkoutEntries(
  entries: JournalEntry[],
  sessions: Session[],
  programNameOf?: (programId: string) => string | undefined,
): JournalEntry[] {
  const workouts = entries.filter(e => (e.items || []).length > 0);
  const ids = new Set<string>();
  for (const e of workouts) {
    if (e.sessionId) ids.add(e.sessionId);
  }
  const out: JournalEntry[] = [];
  for (const s of sessions) {
    if (s.durationSec == null) continue; // незавершённая
    if (ids.has(s.id)) continue;
    const start = s.startedAt || s.ts || 0;
    const twin = workouts.some(e => Math.abs((e.date || 0) - start) <= 120_000);
    if (twin) continue;
    const e = sessionToEntry(s, undefined, programNameOf?.(s.programId));
    if (e) out.push(e);
  }
  return out;
}
