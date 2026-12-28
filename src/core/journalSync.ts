// Запись завершённой тренировки в дневник — зеркало WorkoutActivity.saveJournal
// (buildJournalEntry → JournalStore.add). В вебе тренировки живут в coach-сессиях,
// а «Дневник → Записи» и календарь читают журнал: без этого веб-дневник после
// тренировок оставался пустым, хотя Android показывал их как обычно.

import type { JournalEntry, JournalSetFact, Session } from '../data/types';

/**
 * Начало тренировки по сессии.
 *
 * В вебе старт пишется в startedAt, а у сессий из Android-бэкапа его нет:
 * там ts — момент финиша (CoachStore.Session.ts = System.currentTimeMillis()
 * в commitFinish), а запись журнала датирована стартом (entry.date =
 * startedAtMs). Поэтому для импорта старт = ts − durationSec.
 */
export function sessionStartMs(s: Session): number {
  if (s.startedAt) return s.startedAt;
  const ts = s.ts || 0;
  if (ts && s.durationSec && s.durationSec > 0) return ts - s.durationSec * 1000;
  return ts;
}

/** Допуск при сверке времени: часы телефона и длительность могут разойтись на секунды. */
const TWIN_TOLERANCE_MS = 120_000;

/** Эта запись журнала — та же тренировка, что и сессия (по старту или интервалу). */
function isTwinSession(e: JournalEntry, s: Session): boolean {
  const start = sessionStartMs(s);
  if (Math.abs((e.date || 0) - start) <= TWIN_TOLERANCE_MS) return true;
  const ts = s.ts || 0;
  if (!ts) return false;
  const eDate = e.date || 0;
  const sDur = (s.durationSec || 0) * 1000;
  const eDur = (e.durationSec || 0) * 1000;
  // Импорт из Android: запись датирована стартом, сессия — финишем.
  if (sDur > 0 && eDate <= ts && ts <= eDate + sDur + TWIN_TOLERANCE_MS) return true;
  if (eDur > 0 && eDate <= ts && ts <= eDate + eDur + TWIN_TOLERANCE_MS) return true;
  return false;
}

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
    ...(f.dropset ? { dropset: true } : {}),
  }));

  const duration = durationSec ?? s.durationSec ?? 0;
  // Заголовок как EXTRA_TITLE в APK: «Программа · День», у свободной — имя дня.
  const title = programName ? `${programName} · ${s.dayTitle}` : (s.dayTitle || 'Тренировка');
  return {
    id: `j-${s.id}`,
    sessionId: s.id,
    // Как entry.date в buildJournalEntry: начало тренировки, а не момент финиша.
    date: sessionStartMs(s) || Date.now(),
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
    const twin = workouts.some(e => isTwinSession(e, s));
    if (twin) continue;
    const e = sessionToEntry(s, undefined, programNameOf?.(s.programId));
    if (e) out.push(e);
  }
  return out;
}

/**
 * Записи, которые веб сам добавил к сессиям из Android-бэкапа до того, как
 * научился сверять старт записи с финишем сессии (ts − durationSec).
 * Такая запись помечена sessionId сессии, а рядом лежит оригинал из APK без
 * sessionId — оригинал оставляем (в нём факты подходов), дубль убираем.
 */
export function duplicateWorkoutEntryIds(entries: JournalEntry[], sessions: Session[]): string[] {
  const byId = new Map(sessions.map(s => [s.id, s]));
  const workouts = entries.filter(e => (e.items || []).length > 0);
  const out: string[] = [];
  for (const e of workouts) {
    const sid = e.sessionId || (e.id && e.id.startsWith('j-') ? e.id.slice(2) : '');
    const s = sid ? byId.get(sid) : undefined;
    if (!s) continue;
    const twin = workouts.some(o => o.id !== e.id && !o.sessionId && isTwinSession(o, s));
    if (twin) out.push(e.id);
  }
  return out;
}

/** Журнал для расчётов: без дублей импорта + недостающие записи тренировок. */
export function mergedWorkoutEntries(
  entries: JournalEntry[],
  sessions: Session[],
  programNameOf?: (programId: string) => string | undefined,
): JournalEntry[] {
  const removed = new Set(duplicateWorkoutEntryIds(entries, sessions));
  const base = removed.size ? entries.filter(e => !removed.has(e.id)) : entries;
  const adds = missingWorkoutEntries(base, sessions, programNameOf);
  return adds.length ? [...base, ...adds] : base;
}
