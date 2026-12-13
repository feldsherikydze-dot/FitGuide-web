// Кардио в программе: упражнения группы g17 идут по таймеру, а не по повторам.
//
// В каталоге у них bundle = "cardio". Слот получает workSec — тогда экран
// тренировки показывает обратный отсчёт подхода. Это зеркало Cardio.java,
// чтобы Android и веб давали одинаковые настройки.

import type { Exercise } from '../data/types';
import { GOALS, normalizeGoal } from './goals';

export const CARDIO_GROUP = 'g17';
/** 20 минут — дефолт, когда цель не известна. */
export const CARDIO_WORK_SEC = 20 * 60;
export const CARDIO_REPS = '20 мин';

/**
 * Доза кардио по умолчанию под цель: на массе и силе кардио только для
 * здоровья (10–15 мин), на сушке и похудении — рабочий инструмент дефицита
 * (30–35), на выносливости — основной объём (45). Цифры — стартовая точка:
 * слот всё равно редактируется вручную.
 */
export function cardioMinutes(goal?: string | null): number {
  switch (normalizeGoal(goal)) {
    case GOALS.MASS: return 15;
    case GOALS.STRENGTH: return 10;
    case GOALS.CUT: return 30;
    case GOALS.LOSE: return 35;
    case GOALS.RECOMP: return 25;
    case GOALS.ENDURANCE: return 45;
    default: return 20;
  }
}

/**
 * Недельная норма кардио, минут умеренного темпа. Доза на тренировку и норма
 * на неделю — разные вещи: 15 минут на массе не значит «15 в неделю».
 * Нижняя граница — 150 мин, рекомендация ACSM/ВОЗ для взрослых; выше — по
 * цели: силе и массе достаточно 150–180, дефициту и выносливости — больше.
 */
export interface CardioWeeklyNorm {
  min: number;
  max: number;
  /** Почему именно столько — для подписи. */
  note: string;
}

export function cardioWeeklyNorm(goal?: string | null): CardioWeeklyNorm {
  switch (normalizeGoal(goal)) {
    case GOALS.STRENGTH:
      return { min: 150, max: 180, note: 'минимум ACSM для сердца; больше — только если не мешает восстановлению' };
    case GOALS.MASS:
      return { min: 150, max: 180, note: 'минимум для здоровья; больше — если не мешает восстановлению' };
    case GOALS.RECOMP:
      return { min: 150, max: 240, note: 'жиросжигание без ущерба для мышц' };
    case GOALS.CUT:
      return { min: 150, max: 300, note: 'рабочий инструмент дефицита' };
    case GOALS.LOSE:
      return { min: 180, max: 300, note: 'основной инструмент дефицита' };
    case GOALS.ENDURANCE:
      return { min: 300, max: 420, note: 'основной объём подготовки' };
    default:
      return { min: 150, max: 300, note: 'норма для здоровья' };
  }
}

/** Одна строка для экрана «Анализ»: сколько кардио нужно на неделю. */
export function cardioWeeklyTip(goal?: string | null): string {
  const n = cardioWeeklyNorm(goal);
  return `Норма кардио на неделю: ${n.min}–${n.max} мин умеренного темпа — ${n.note}. `
    + 'Дели как удобно: 3–5 занятий.';
}

export interface CardioPatch {
  sets: number;
  reps: string;
  rest: string;
  restEx: string;
  startWeight: number;
  workSec: number;
}

export function isCardioExercise(ex?: Exercise | null): boolean {
  return !!ex && (ex.bundle === 'cardio' || ex.muscleGroup === CARDIO_GROUP);
}

/** Настройки слота под кардио: один «подход» на дозу под цель (по умолчанию 20 мин). */
export function cardioDefaults(goal?: string | null): CardioPatch {
  const workSec = cardioMinutes(goal) * 60;
  return {
    sets: 1,
    reps: workLabel(workSec),
    rest: '0 сек',
    restEx: '60 сек',
    startWeight: 0,
    workSec,
  };
}

/** Обратный переход: кардио заменили силовым — убираем таймер. */
export function strengthDefaults(): CardioPatch {
  return {
    sets: 3,
    reps: '10–12',
    rest: '60–90 сек',
    restEx: '2–3 мин',
    startWeight: 0,
    workSec: 0,
  };
}

/** В повторах уже время («20 мин», «40 сек»)? Тогда хвост «· 20 мин» — дубль. */
export function repsHasTime(reps?: string | null): boolean {
  if (!reps) return false;
  const s = reps.toLowerCase();
  return s.includes('мин') || s.includes('сек') || /(^|\s)с$/.test(s);
}

/**
 * Вид кардио, у которого скорость реально меняет расход: бег, ходьба,
 * велосипед. Зеркало Cardio.speedKind (Android).
 */
export function speedKind(name?: string | null): 'run' | 'walk' | 'bike' | null {
  if (!name) return null;
  const n = name.toLowerCase();
  if (n.includes('бег')) return 'run';
  if (n.includes('ходьб')) return 'walk';
  if (n.includes('вело')) return 'bike';
  return null;
}

/** Показывать ли поле «Скорость, км/ч» для этого кардио. */
export function hasSpeed(name?: string | null): boolean {
  return speedKind(name) !== null;
}

/**
 * MET (метаболический эквивалент) для кардио. Скорость и наклон, если заданы,
 * подставляют формулу ACSM; сопротивление тренажёра двигает MET по шкале
 * «легко—жёстко». Зеркало Cardio.metOf в APK.
 */
export function metOf(
  name?: string | null, speedKmh?: number | null,
  gradePct?: number | null, resistance?: number | null,
): number {
  const kind = speedKind(name);
  const v = speedKmh && speedKmh > 0 ? speedKmh : 0;
  const grade = gradePct && gradePct > 0 ? gradePct : 0;
  if (kind === 'run') {
    let met = v > 0 ? 1 + v * 0.95 : 9.8;
    if (grade > 0) {
      met += (0.9 * (v > 0 ? v : 9.5) * 1000 / 60) * (grade / 100) / 3.5;
    }
    return Math.max(3, Math.min(23, met));
  }
  if (kind === 'walk') {
    let met = v > 0 ? 1 + v * 0.5 : 4.3;
    if (grade > 0) {
      met += (1.8 * (v > 0 ? v : 5) * 1000 / 60) * (grade / 100) / 3.5;
    }
    return Math.max(2, Math.min(16, met));
  }
  if (kind === 'bike') {
    const met = v > 0 ? 0.55 * v - 3 : 8;
    return applyResistance(Math.max(3, Math.min(16, met)), resistance);
  }
  if (name) {
    const n = name.toLowerCase();
    if (n.includes('греб')) return applyResistance(7, resistance);
    if (n.includes('скакал')) return 10.5;
    if (n.includes('степ')) return applyResistance(8, resistance);
  }
  return applyResistance(5, resistance);
}

/** Уровень 1–10: 1 — легко (−40%), 10 — жёстко (+45%). Без уровня — как есть. */
function applyResistance(met: number, resistance?: number | null): number {
  if (!resistance || resistance <= 0) return met;
  const k = 0.6 + 0.085 * Math.max(1, Math.min(10, resistance));
  return Math.max(2, Math.min(20, met * k));
}

/** Наклон, %: у беговой дорожки и ходьбы он реально меняет расход. */
export function hasGrade(name?: string | null): boolean {
  const kind = speedKind(name);
  return kind === 'run' || kind === 'walk';
}

/** Сопротивление 1–10: вело, гребной, эллипс, степпер. */
export function hasResistance(name?: string | null): boolean {
  if (!name) return false;
  if (speedKind(name) === 'bike') return true;
  const n = name.toLowerCase();
  return n.includes('греб') || n.includes('эллип') || n.includes('степ');
}

/**
 * Плановая длительность подхода для статики «на время» (планка, вис,
 * удержание, вакуум). Зеркало WorkoutSession.staticWorkSec: верхняя граница
 * диапазона, «на сторону/ногу» — две стороны, «макс. время» — 60 с.
 * 0 — обычные повторы.
 */
export function staticWorkSec(reps?: string | null): number {
  if (!reps) return 0;
  const s = reps.trim().toLowerCase();
  if (!s) return 0;
  const timed = s.includes('сек') || s.includes('на время')
    || (s.includes('макс') && s.includes('время'));
  if (!timed) return 0;
  let max = 0;
  for (const m of s.matchAll(/\d{1,4}/g)) {
    const v = parseInt(m[0], 10) || 0;
    if (v > max) max = v;
  }
  if (max <= 0) max = 60;
  if (s.includes('на сторону') || s.includes('на ногу')) max *= 2;
  if (max < 10) max = 10;
  if (max > 300) max = 300;
  return max;
}

/** Время по-человечески: 1200 → «20 мин», 40 → «40 с» (Cardio.workLabel). */
export function workLabel(sec: number): string {
  if (!sec || sec <= 0) return '';
  if (sec >= 60) {
    const m = Math.floor(sec / 60);
    const r = sec % 60;
    return r === 0 ? `${m} мин` : `${m} мин ${r} с`;
  }
  return `${sec} с`;
}
