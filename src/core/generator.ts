// FitGuide Web — генератор программ (порт ProgramGenerator.java)
//
// Что учитывает (всё это реально меняет программу):
//  - цели (мультицели, ведущая цель по приоритету);
//  - уровень подготовки — объём на день;
//  - направление (пауэрлифтинг/бодибилдинг/без разницы);
//  - тип программы (авто/фулбоди/сплит/круговая);
//  - число дней и недель;
//  - периодизация (без / линейная / волнообразная);
//  - место тренировок (зал/дом) — через подбор упражнений.
//
// Научные ориентиры: MAV по RP (rpstrength / arvo.guru volume-landmarks),
// отдых по диапазону повторов (Тибадо), объём 6–16 подходов на мышцу в неделю.

import type { Program, Slot, Phase, Day, Exercise, GeneratorInput, ExercisesDB } from '../data/types';
import { STYLE, GOAL } from '../data/types';
import { GOALS, normalizeGoal, primaryGoal } from './goals';
import { getEquipCategory, isBasicExercise } from './exercises';
import { pregnancyAllows, pregnancyAdjustSets, pregnancyAdjustReps, pregnancyRestDelta } from './pregnancy';
import { volumeNorm } from './volumeNorms';
import { newId } from './ids';
import {
  focusKeys, focusLabel, focusMaxWeeklySets, focusSpec, focusSpecMissing, focusSpecSecond, focusVolumeFactor,
  effectiveFocus, fitsDay, isFocus, missingInDay, normalizeFocus,
} from './focus';

export const TYPE_AUTO = 'auto';
export const TYPE_FULLBODY = 'fullbody';
export const TYPE_SPLIT = 'split';
export const TYPE_CIRCUIT = 'circuit';

export const PERIOD_NONE = 0;
export const PERIOD_LINEAR = 1;
export const PERIOD_WAVE = 2;

/** Индекс разгрузочной фазы. */
const PHASE_DELOAD = 3;

export const ROLE_MAIN = 'main';
export const ROLE_SECONDARY = 'secondary';
export const ROLE_ISOLATION = 'isolation';

// ---------------------------------------------------------------- утилиты

/** Java String.hashCode — чтобы отбор упражнений совпадал с Android-версией. */
function javaHash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  }
  return h;
}

function floorMod(a: number, b: number): number {
  return ((a % b) + b) % b;
}

function settingsSeed(...parts: string[]): number {
  const sb = parts.map(p => p + '|').join('');
  // Java: Math.abs(int). Для Integer.MIN_VALUE abs остаётся отрицательным — повторяем.
  return Math.abs(javaHash(sb)) | 0;
}

function roundHalf(v: number): number {
  return v <= 0 ? 0 : Math.round(v * 2) / 2;
}

/** Уровень сложности упражнения как ранг: 1 — все, 2 — средний, 3 — сложный. */
export function levelRank(level: string | null | undefined): number {
  if (!level) return 3;
  const l = level.trim().toLowerCase();
  if (!l) return 3;
  if (l === 'beginner' || l === 'все' || l === 'начинающий') return 1;
  if (l === 'intermediate' || l === 'средний' || l === 'средний–продвинутый') return 2;
  return 3;
}

/** Сложность упражнения: 1 — для всех/новичкам, 2 — средний, 3 — продвинутый/элита. */
function difficultyRank(difficulty: string | null | undefined): number {
  const d = (difficulty || '').trim().toLowerCase();
  if (!d) return 3;
  if (d === 'все' || d === 'новичок' || d === 'начинающий' || d === 'beginner') return 1;
  if (d === 'средний' || d === 'средний–продвинутый' || d === 'средний-продвинутый'
    || d === 'intermediate') return 2;
  return 3;
}

/** Направление тренировок: пауэрлифтинг — только база, бодибилдинг — всё. */
export function isPowerExercise(ex: Exercise): boolean {
  if (isBasicExercise(ex)) return true;
  const n = (ex.name || '').toLowerCase();
  return n.includes('присед') || n.includes('станов') || n.includes('жим л')
    || n.includes('жим лежа') || n.includes('тяга') || n.includes('подтягива');
}

function trainDirFilter(list: Exercise[], style: string): Exercise[] {
  if (style !== STYLE.PL) return list;
  const out = list.filter(isPowerExercise);
  return out.length ? out : list;
}

// ---------------------------------------------------------------- шаблоны

interface Template { id: string; titles: string[] }

/** Кандидат слота: группа + приоритет подбора + роль + ключевые слова + запреты. */
interface Spec {
  group: string;
  priority: string;
  role: string;
  keys: string[];
  ban: string[];
  fixedSets: number;
  fixedReps: string | null;
}

function splitKeys(s: string): string[] {
  if (!s) return [];
  return s.split(';').map(p => p.trim().toLowerCase()).filter(Boolean);
}

function s(group: string, priority: string, role: string, keys: string, ban: string): Spec {
  return { group, priority, role, keys: splitKeys(keys), ban: splitKeys(ban), fixedSets: 0, fixedReps: null };
}

function sFix(group: string, priority: string, role: string, keys: string, ban: string, fixedSets: number, fixedReps: string): Spec {
  return { group, priority, role, keys: splitKeys(keys), ban: splitKeys(ban), fixedSets, fixedReps };
}

/** Матрица: дни/неделю → классический шаблон. Сила меняет схемы, не титулы. */
function buildTemplate(days: number, type: string, power: boolean): Template {
  if (type === TYPE_FULLBODY) {
    // Три дня — три разных тренировки. Раньше было A/B/A: третий день повторял
    // первый, а тренер склеивал одинаковые титулы и показывал 2 дня из 3.
    if (days === 3) return { id: 'fullbody_ab', titles: ['Полное тело A', 'Полное тело B', 'Полное тело C'] };
    return { id: 'fullbody_ab', titles: cycle(days, 'Полное тело A', 'Полное тело B') };
  }
  if (type === TYPE_CIRCUIT) {
    return { id: 'circuit', titles: cycle(days, 'Круговая A · 3 круга', 'Круговая B · 3 круга') };
  }
  switch (days) {
    case 2:
      return { id: 'fullbody_ab', titles: ['Полное тело A', 'Полное тело B'] };
    case 3:
      if (type === TYPE_SPLIT) return { id: 'bro3', titles: ['Грудь', 'Спина', 'Ноги'] };
      return { id: 'fullbody_ab', titles: ['Полное тело A', 'Полное тело B', 'Полное тело C'] };
    case 4:
      if (power) {
        return { id: 'phul', titles: ['Верх · сила', 'Низ · сила', 'Верх · объём', 'Низ · объём'] };
      }
      return { id: 'upper_lower', titles: ['Верх A', 'Низ A', 'Верх B', 'Низ B'] };
    case 5:
      return { id: 'ulppl', titles: ['Верх · жим', 'Низ · квадрицепс', 'Толкай', 'Тяни', 'Ноги'] };
    default:
      return { id: 'ppl_ab', titles: cycle(days, 'Толкай A', 'Тяни A', 'Ноги A', 'Толкай B', 'Тяни B', 'Ноги B') };
  }
}

function cycle(days: number, ...titles: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < days; i++) out.push(titles[i % titles.length]);
  return out;
}

/** Силовой ли день: здесь действуют низкие повторы (3–5 на базе). */
function isPowerDay(templateId: string, dayTitle: string, power: boolean): boolean {
  if (!power) return false;
  const t = dayTitle;
  if (t.includes('сила') || t.includes('Полное тело')) return true;
  if (templateId === 'ppl_ab') return t.includes(' A');
  return !t.includes('объём');
}

// ---------------------------------------------------------------- планы дней

function planForDay(dayTitle: string, female: boolean, strengthB: boolean, focus = '',
                    limit = 0): Spec[] {
  let out = withFocus(basePlanForDay(dayTitle, female, strengthB), dayTitle, focus, limit);
  if (limit > 0) {
    // Лимит дня применяется здесь, а не в сборке слотов: иначе частота встреч
    // (для деления недельного объёма) считала бы упражнения, которые в день
    // не влезли.
    out = ensureHinge(out, limit);
    if (out.length > limit) out = out.slice(0, limit);
  }
  return out;
}

/**
 * Гарантия шарнира в дне: бицепс бедра и ягодицы стоят в конце плана, поэтому
 * жёсткий лимит упражнений вырезает их первыми. У новичка в фулбоди тогда не
 * оставалось ни одного шарнира (аудит 1.51: бицепс бедра — 0 подходов/нед).
 * Меняем местами с последним слотом, который влезает в день.
 */
function ensureHinge(plan: Spec[], limit: number): Spec[] {
  if (limit <= 0 || plan.length <= limit) return plan;
  let hingeIn = false;
  let hingeAt = -1;
  for (let i = 0; i < plan.length; i++) {
    if (plan[i].priority !== 'hinge') continue;
    if (i < limit) { hingeIn = true; break; }
    if (hingeAt < 0) hingeAt = i;
  }
  if (hingeIn || hingeAt < 0) return plan;
  const out = plan.slice();
  const [hinge] = out.splice(hingeAt, 1);
  out.splice(Math.max(0, limit - 1), 0, hinge);
  return out;
}

/**
 * Акцент в дне: недостающая группа добавляется, приоритетные крупные идут
 * первыми, пока силы свежие. Мелкое (пресс, икры, руки-изоляция) остаётся в
 * конце — иначе акцент на пресс начинал бы тренировку с пресса.
 *
 * Если день уже полон (limit), добавка не дописывается в хвост — она там
 * обрезалась бы лимитом, и выбор «хочу пресс» тихо превращался бы в «пресса
 * нет». Вместо этого она вытесняет самую бесполезную изоляцию, а когда
 * изоляции нет — крайний слот.
 */
function withFocus(plan: Spec[], dayTitle: string, focus: string, limit = 0): Spec[] {
  if (!focus || plan.length === 0) return plan;
  // 1) Порядок: крупные приоритетные — в начало, мелкое (пресс, икры) остаётся в конце.
  const ordered: Spec[] = [];
  const rest: Spec[] = [];
  for (const spec of plan) {
    const big = isFocus(focus, spec.group) && spec.group !== 'Пресс' && spec.group !== 'Икры';
    if (big) ordered.push(spec); else rest.push(spec);
  }
  ordered.push(...rest);
  // 2) Обрезаем день по лимиту ДО добавки: добавлять в хвост, который потом
  // отрежется, — значит обмануть выбор «хочу пресс». Режем не хвост, а самую
  // бесполезную спеку: дубль группы, затем изоляцию. Хвост — добро (пресс,
  // икры), он не должен страдать от переполнения дня.
  while (limit > 0 && ordered.length > limit) {
    const victim = pickVictim(ordered, focus, -1, true);
    if (victim < 0) ordered.pop();
    else ordered.splice(victim, 1);
  }
  const trimmed = ordered;
  const present = new Set(trimmed.map(spec => spec.group));
  // 3) Недостающее — вытеснением хвоста, а не удлинением дня.
  const added = new Set<string>();
  for (const key of missingInDay(focus, present)) {
    if (!fitsDay(key, dayTitle)) continue;
    // «Руки» — это две мышцы: пока focusSpecMissing находит недостающую,
    // добавляем вторую. Раньше дню доставался только трицепс, а бицепс
    // оставался с одной встречей в неделю — акцент на руки почти не рос.
    for (let pass = 0; pass < 2; pass++) {
      const add = focusSpecMissing(key, present);
      if (!add) break;
      const spec = s(add.group, add.priority, add.role, add.keys, add.ban);
      // Крупную группу ставим после первых базовых движений, а не в самый хвост:
      // иначе «акцент на ягодицы» стоял бы после всей изоляции, вопреки обещанию
      // «приоритетное — первым». Мелкое (пресс, икры, руки) остаётся в конце.
      if (!isIsoGroup(add.group)) {
        let at = 0;
        while (at < trimmed.length && at < 2 && trimmed[at].role === ROLE_MAIN) at++;
        trimmed.splice(at, 0, spec);
        if (limit > 0 && trimmed.length > limit) {
          const victim = pickVictim(trimmed, focus, at, false);
          if (victim < 0) { trimmed.splice(at, 1); break; }
          trimmed.splice(victim, 1);
        }
        present.add(add.group);
        added.add(add.group);
        continue;
      }
      if (limit <= 0 || trimmed.length < limit) {
        trimmed.push(spec);
      } else {
        const idx = pickVictim(trimmed, focus, -1, false);
        if (idx < 0) break; // всё в дне уже приоритетное — не ломаем
        trimmed[idx] = spec;
      }
      present.add(add.group);
      added.add(add.group);
    }
  }
  // 4) Второе упражнение на приоритетную крупную группу: другой угол/снаряд.
  // Один слот упирается в потолок подходов, поэтому без второго упражнения
  // «акцент на грудь» давал бы +1 подход и никакой видимой разницы.
  for (const key of focusKeys(focus)) {
    const second = focusSpecSecond(key);
    if (!second || !fitsDay(key, dayTitle)) continue;
    // Группу только что добавили сегодня — второго слота ей не даём: иначе один
    // акцент съедает по 10 подходов в день и вытесняет пресс/икры из недели.
    if (added.has(second.group)) continue;
    let count = 0;
    let at = -1;
    for (let i = 0; i < trimmed.length; i++) {
      if (trimmed[i].group === second.group) { count++; at = i; }
    }
    if (count !== 1) continue; // нет группы в дне или уже два упражнения
    const extra = s(second.group, second.priority, second.role, second.keys, second.ban);
    if (limit <= 0 || trimmed.length < limit) {
      trimmed.splice(at + 1, 0, extra);
      continue;
    }
    const idx = pickVictim(trimmed, focus, -1, true);
    if (idx < 0) continue; // не жертвуем основными движениями
    trimmed[idx] = extra;
  }
  return trimmed;
}

/**
 * Кого подвинуть ради акцента: сначала лишний (второй) слот неприоритетной
 * группы — он дублирует уже нагруженную мышцу; потом изоляцию вне акцента;
 * потом любое второстепенное. Так «акцент на ягодицы» не выкидывает пресс из
 * недели, а убирает лишний подход той же группы.
 */
function pickVictim(plan: Spec[], focus: string, skip: number, keepMain: boolean): number {
  const counts = new Map<string, number>();
  for (let i = 0; i < plan.length; i++) {
    if (i === skip) continue;
    const g = plan[i].group;
    counts.set(g, (counts.get(g) || 0) + 1);
  }
  for (let i = plan.length - 1; i >= 0; i--) {
    if (i === skip) continue;
    const sp = plan[i];
    if (isFocus(focus, sp.group)) continue;
    if (keepMain && sp.role === ROLE_MAIN) continue;
    if ((counts.get(sp.group) || 0) > 1) return i;
  }
  for (let i = plan.length - 1; i >= 0; i--) {
    if (i === skip) continue;
    const sp = plan[i];
    if (isFocus(focus, sp.group)) continue;
    if (keepMain && sp.role === ROLE_MAIN) continue;
    // Второе упражнение на приоритетную группу не отбирает пресс и икры:
    // это единственные слоты core/голени в дне, и они не восстанавливаются
    // из других дней так же легко, как дубль тяги или жима.
    if (keepMain && (sp.group === 'Пресс' || sp.group === 'Икры')) continue;
    if (isIsoGroup(sp.group)) return i;
  }
  for (let i = plan.length - 1; i >= 0; i--) {
    if (i === skip) continue;
    const sp = plan[i];
    if (isFocus(focus, sp.group)) continue;
    if (keepMain && sp.role === ROLE_MAIN) continue;
    if (keepMain && (sp.group === 'Пресс' || sp.group === 'Икры')) continue;
    return i;
  }
  return -1;
}

/** Изоляция, а не крупное движение: такую спеку можно подвинуть ради акцента. */
function isIsoGroup(group: string): boolean {
  return !(group === 'Грудь' || group === 'Широчайшие' || group === 'Плечи'
    || group === 'Квадрицепс' || group === 'Бицепс бедра' || group === 'Ягодицы');
}

/** План дня без учёта акцента: чистый шаблон сплита. */
function basePlanForDay(dayTitle: string, female: boolean, strengthB: boolean): Spec[] {
  const t = dayTitle;
  const variantB = t.includes('B') || t.includes('объём');
  const variantC = t.includes('C');
  if (t.includes('Круговая')) return circuitPlan(variantB, female);
  if (t.includes('Полное тело')) {
    if (variantC) return fullbodyC(female);
    if (variantB) return strengthB ? fullbodyBStrength(female) : fullbodyB(female);
    return fullbodyA(female);
  }
  if (t.includes('Верх')) {
    if (variantB) return female ? upperBFemale() : upperB();
    return female ? upperAFemale() : upperA();
  }
  if (t.includes('Низ')) {
    if (variantB) return female ? lowerBFemale() : lowerB();
    return female ? lowerAFemale() : lowerA();
  }
  if (t.includes('Толкай')) {
    if (female) return pushFemale();
    return variantB ? pushB() : pushA();
  }
  if (t.includes('Тяни')) return variantB ? pullB() : pullA();
  if (t.includes('Ноги')) {
    if (female) return legsAFemale();
    return variantB ? legsB() : legsA();
  }
  if (t.includes('Грудь')) return pushA();
  if (t.includes('Спина')) return pullA();
  // фолбэк: тяги + руки
  return [
    s('Широчайшие', 'row', ROLE_MAIN, 'наклон', 'блок'),
    s('Ромбовидные', 'row', ROLE_SECONDARY, 'гантел;нижнего', ''),
    s('Бицепс', 'curl', ROLE_ISOLATION, 'сгибан;молот', ''),
  ];
}

function circuitPlan(variantB: boolean, female = false): Spec[] {
  if (variantB) {
    if (female) {
      // Женская круговая: ягодицы и задняя поверхность бедра в каждом круге.
      return [
        s('Широчайшие', 'row', ROLE_SECONDARY, 'блок;подтягиван', ''),
        s('Квадрицепс', 'squat', ROLE_MAIN, 'присед;выпад', ''),
        s('Ягодицы', 'hinge', ROLE_SECONDARY, 'мост;выпад;хип-траст', ''),
        s('Плечи', 'press', ROLE_SECONDARY, 'жим;махи', ''),
        s('Бицепс бедра', 'hinge', ROLE_SECONDARY, 'румын;сгибан', ''),
        s('Трицепс', 'iso', ROLE_ISOLATION, '', ''),
      ];
    }
    return [
      s('Широчайшие', 'row', ROLE_SECONDARY, 'блок;подтягиван', ''),
      s('Квадрицепс', 'squat', ROLE_MAIN, 'присед;выпад', ''),
      s('Трицепс', 'iso', ROLE_ISOLATION, '', ''),
      s('Плечи', 'press', ROLE_SECONDARY, 'жим;махи', ''),
      s('Икры', 'calf', ROLE_ISOLATION, 'носк', ''),
      s('Бицепс', 'curl', ROLE_ISOLATION, 'сгибан', ''),
    ];
  }
  if (female) {
    return [
      s('Квадрицепс', 'squat', ROLE_MAIN, 'присед;выпад', ''),
      s('Ягодицы', 'hinge', ROLE_SECONDARY, 'мост;выпад;хип-траст', ''),
      s('Грудь', 'bench', ROLE_MAIN, 'жим;отжиман', ''),
      s('Широчайшие', 'row', ROLE_SECONDARY, 'тяга;блок', ''),
      s('Бицепс бедра', 'hinge', ROLE_SECONDARY, 'румын;сгибан', ''),
      s('Бицепс', 'curl', ROLE_ISOLATION, 'сгибан', ''),
    ];
  }
  return [
    s('Квадрицепс', 'squat', ROLE_MAIN, 'присед;выпад', ''),
    s('Грудь', 'bench', ROLE_MAIN, 'жим;отжиман', ''),
    s('Широчайшие', 'row', ROLE_SECONDARY, 'тяга;блок', ''),
    s('Плечи', 'press', ROLE_SECONDARY, 'жим;махи', ''),
    s('Бицепс бедра', 'hinge', ROLE_SECONDARY, 'румын;сгибан', ''),
    s('Бицепс', 'curl', ROLE_ISOLATION, 'сгибан', ''),
  ];
}

function fullbodyA(female: boolean): Spec[] {
  const plan = [
    s('Квадрицепс', 'squat', ROLE_MAIN, 'приседания со штангой;классические приседания', 'фронт;гакк'),
  ];
  if (female) {
    // женский акцент: ягодицы сразу после приседа — лимит дня их уже не срежет
    plan.push(s('Ягодицы', 'hinge', ROLE_SECONDARY, 'мост;хип-траст;выпад', ''));
  }
  plan.push(
    s('Грудь', 'bench', ROLE_MAIN, 'горизонтальной', 'наклон;обратным'),
    s('Широчайшие', 'row', ROLE_MAIN, 'наклон', 'блок;подтягиван;пуловер'),
    s('Плечи', 'press', ROLE_SECONDARY, 'стоя;сидя', 'махи;развед;блок'),
    s('Бицепс бедра', 'hinge', ROLE_SECONDARY, 'румын;сгибан', 'гипер'),
  );
  return plan;
}

function fullbodyB(female: boolean): Spec[] {
  const plan: Spec[] = [
    s('Квадрицепс', 'squat', ROLE_MAIN, 'приседания со штангой;классические приседания', 'фронт;гакк'),
    s('Плечи', 'press', ROLE_MAIN, 'армейский;жим гантелей сидя', 'махи;развед'),
    s('Широчайшие', 'row', ROLE_MAIN, 'подтягиван;блок', 'наклон'),
  ];
  if (!female) {
    plan.push(s('Грудь', 'bench', ROLE_SECONDARY, 'наклон', 'вниз;обратным'));
    // Шарнир есть и в дне B: иначе при 3 днях A/B/A бицепс бедра остаётся
    // с одной встречей в неделю, а у новичка — с нулём.
    plan.push(s('Бицепс бедра', 'hinge', ROLE_SECONDARY, 'румын;сгибан', 'гипер'));
  } else {
    // Грудь и у женщин — второй раз за неделю: в 2-дневном A/B иначе остаётся
    // одна встреча, и объём ниже нормы (аудит 1.69, D-01).
    plan.push(s('Грудь', 'bench', ROLE_SECONDARY, 'наклон', 'вниз;обратным'));
    plan.push(s('Ягодицы', 'hinge', ROLE_SECONDARY, 'мост;хип-траст', ''));
    plan.push(s('Бицепс бедра', 'hinge', ROLE_SECONDARY, 'румын;сгибан', ''));
  }
  plan.push(s('Бицепс', 'curl', ROLE_ISOLATION, 'сгибан;молот', ''));
  return plan;
}

function fullbodyBStrength(female: boolean): Spec[] {
  const plan: Spec[] = [
    s('Квадрицепс', 'squat', ROLE_MAIN, 'приседания со штангой;классические приседания', 'фронт;гакк'),
  ];
  if (female) plan.push(s('Ягодицы', 'hinge', ROLE_SECONDARY, 'мост;хип-траст', ''));
  else plan.push(s('Плечи', 'press', ROLE_MAIN, 'армейский;жим гантелей сидя', 'махи;развед'));
  // Становая 1×5 — осознанный выбор для силовой цели: тяжёлый одиночный
  // подход даёт стимул без накопления усталости, объём добирается приседом.
  plan.push(
    sFix('Поясница', 'hinge', ROLE_MAIN, 'классич', 'румын;мёртв;мертв;гипер;сумо', 1, '5'),
    // Второй раз за неделю крупные группы: иначе 2-дневный силовой фулбоди
    // оставлял грудь/спину/бицепс бедра с одной встречей и объём ниже нормы
    // (аудит 1.69, D-01).
    s('Грудь', 'bench', ROLE_SECONDARY, 'наклон', 'вниз;обратным'),
    s('Широчайшие', 'row', ROLE_SECONDARY, 'подтягиван;блок', 'наклон'),
    s('Бицепс бедра', 'hinge', ROLE_SECONDARY, 'румын;сгибан', 'гипер'),
    s('Бицепс', 'curl', ROLE_ISOLATION, 'сгибан;молот', ''),
  );
  return plan;
}

/**
 * Третий день 3-дневного фулбоди: не копия A, а шарнир + верх + добивка.
 * У женщин ягодицы идут вторым шарниром, у мужчин — прямая работа на трицепс;
 * пресс закрывает день у всех. Длина ровно 7 слотов — влезает в лимит дня.
 */
function fullbodyC(female: boolean): Spec[] {
  const plan: Spec[] = [
    s('Бицепс бедра', 'hinge', ROLE_MAIN, 'румын;станов;сгибан', 'гипер'),
    s('Грудь', 'bench', ROLE_MAIN, 'наклон', 'вниз;обратным'),
    s('Широчайшие', 'row', ROLE_MAIN, 'наклон', 'блок;подтягиван;пуловер'),
    s('Плечи', 'press', ROLE_SECONDARY, 'сидя;стоя', 'махи;развед'),
    s('Квадрицепс', 'squat', ROLE_SECONDARY, 'выпад;болгар;присед', 'фронт;гакк'),
  ];
  if (female) {
    plan.push(s('Ягодицы', 'hinge', ROLE_SECONDARY, 'мост;выпад;хип-траст', ''));
  } else {
    plan.push(s('Трицепс', 'iso', ROLE_ISOLATION, 'разгибан;блок;брус;узким', ''));
  }
  plan.push(s('Пресс', 'core', ROLE_ISOLATION, 'скручиван;планка', 'блок'));
  return plan;
}

function upperA(): Spec[] {
  return [
    s('Грудь', 'bench', ROLE_MAIN, 'горизонтальной', 'наклон;обратным'),
    s('Широчайшие', 'row', ROLE_MAIN, 'наклон', 'блок;подтягиван;пуловер'),
    s('Плечи', 'press', ROLE_SECONDARY, 'стоя;сидя', 'махи;развед;блок'),
    s('Широчайшие', 'row', ROLE_SECONDARY, 'блок', 'наклон;подтягиван;за голову'),
    // Руки — до добивки на дельты: при лимите 6 средний уровень иначе терял
    // оба прямых упражнения на руки целиком (аудит 1.51).
    s('Бицепс', 'curl', ROLE_ISOLATION, 'сгибан;молот', ''),
    s('Трицепс', 'iso', ROLE_ISOLATION, 'блок;канат', 'французск;лежа'),
    s('Плечи', 'iso', ROLE_ISOLATION, 'стороны', 'перед собой;наклон;блок;тренажер;кроссовер'),
  ];
}

function upperB(): Spec[] {
  return [
    s('Широчайшие', 'row', ROLE_MAIN, 'подтягиван', 'гравитрон;лопатк'),
    s('Грудь', 'bench', ROLE_MAIN, 'наклон', 'вниз;обратным'),
    s('Плечи', 'press', ROLE_SECONDARY, 'сидя', 'махи'),
    s('Ромбовидные', 'row', ROLE_SECONDARY, 'гантел;одной', 'блок;рычажн'),
    s('Бицепс', 'curl', ROLE_ISOLATION, 'молот', ''),
    s('Трицепс', 'iso', ROLE_ISOLATION, 'французск', ''),
    s('Грудь', 'iso', ROLE_ISOLATION, 'развед;кроссовер;пуловер', ''),
  ];
}

function upperAFemale(): Spec[] {
  return [
    s('Широчайшие', 'row', ROLE_MAIN, 'наклон', 'блок;подтягиван'),
    s('Грудь', 'bench', ROLE_SECONDARY, 'горизонтальной', 'наклон'),
    s('Плечи', 'press', ROLE_SECONDARY, 'стоя;сидя', 'махи'),
    s('Ромбовидные', 'row', ROLE_SECONDARY, 'гантел;блок', ''),
    s('Бицепс', 'curl', ROLE_ISOLATION, 'сгибан', ''),
    s('Трицепс', 'iso', ROLE_ISOLATION, 'блок', ''),
    s('Плечи', 'iso', ROLE_ISOLATION, 'стороны', 'перед собой;блок'),
  ];
}

function upperBFemale(): Spec[] {
  return [
    s('Широчайшие', 'row', ROLE_MAIN, 'подтягиван;блок', 'наклон'),
    s('Плечи', 'press', ROLE_SECONDARY, 'сидя;стоя', 'махи'),
    s('Ромбовидные', 'row', ROLE_SECONDARY, 'гантел;нижнего', ''),
    s('Грудь', 'bench', ROLE_SECONDARY, 'наклон', 'вниз'),
    s('Бицепс', 'curl', ROLE_ISOLATION, 'сгибан;молот', ''),
    s('Трицепс', 'iso', ROLE_ISOLATION, 'блок;канат', ''),
    s('Плечи', 'iso', ROLE_ISOLATION, 'стороны', ''),
  ];
}

function lowerA(): Spec[] {
  return [
    s('Квадрицепс', 'squat', ROLE_MAIN, 'классические;широкой', 'фронт;гакк'),
    s('Квадрицепс', 'squat', ROLE_SECONDARY, 'выпад;болгар;ногами', 'фронт'),
    s('Бицепс бедра', 'hinge', ROLE_SECONDARY, 'румын;сгибан', ''),
    // Ягодицы — вторая встреча в неделю: без неё они получали 4 подхода
    // против цели 13, и «акцент на ягодицы» упирался в отсутствие слота.
    s('Ягодицы', 'hinge', ROLE_SECONDARY, 'мост;хип-траст;отведен', ''),
    s('Икры', 'calf', ROLE_ISOLATION, 'носк', ''),
    s('Пресс', 'core', ROLE_ISOLATION, 'скручиван;планка', 'блок'),
  ];
}

function lowerB(): Spec[] {
  return [
    s('Бицепс бедра', 'hinge', ROLE_MAIN, 'румын;станов', 'гипер;мертв;мёртв'),
    s('Ягодицы', 'hinge', ROLE_SECONDARY, 'мост;хип-траст', ''),
    s('Квадрицепс', 'squat', ROLE_SECONDARY, 'разгибан', ''),
    s('Икры', 'calf', ROLE_ISOLATION, 'носк', ''),
    s('Пресс', 'core', ROLE_ISOLATION, 'скручиван;планка', 'блок'),
  ];
}

function lowerAFemale(): Spec[] {
  return [
    s('Ягодицы', 'hinge', ROLE_MAIN, 'мост;хип-траст', ''),
    s('Квадрицепс', 'squat', ROLE_MAIN, 'классические;широкой;приседания со штангой', 'фронт;гакк'),
    s('Бицепс бедра', 'hinge', ROLE_SECONDARY, 'румын;сгибан', ''),
    s('Ягодицы', 'iso', ROLE_ISOLATION, 'назад;коленях;разведение', 'тренажер'),
    s('Икры', 'calf', ROLE_ISOLATION, 'носк', ''),
    s('Пресс', 'core', ROLE_ISOLATION, 'скручиван;планка', ''),
  ];
}

function lowerBFemale(): Spec[] {
  return [
    s('Квадрицепс', 'squat', ROLE_SECONDARY, 'болгар;выпад', ''),
    s('Ягодицы', 'hinge', ROLE_SECONDARY, 'выпад;сплит', 'мост'),
    s('Бицепс бедра', 'hinge', ROLE_SECONDARY, 'сгибан;румын', ''),
    s('Ягодицы', 'iso', ROLE_ISOLATION, 'назад;разведение', ''),
    s('Икры', 'calf', ROLE_ISOLATION, 'носк', ''),
    s('Пресс', 'core', ROLE_ISOLATION, 'скручиван;планка', ''),
  ];
}

function pushA(): Spec[] {
  return [
    s('Грудь', 'bench', ROLE_MAIN, 'горизонтальной', 'наклон;обратным'),
    s('Грудь', 'bench', ROLE_SECONDARY, 'наклон', 'вниз;обратным'),
    s('Плечи', 'press', ROLE_SECONDARY, 'стоя', 'махи'),
    s('Грудь', 'iso', ROLE_ISOLATION, 'развед;кроссовер;пуловер;брус', ''),
    s('Плечи', 'iso', ROLE_ISOLATION, 'стороны', ''),
    s('Трицепс', 'iso', ROLE_ISOLATION, 'блок;канат', 'французск;лежа'),
    s('Трицепс', 'iso', ROLE_ISOLATION, 'французск;лежа', 'блок'),
  ];
}

function pushB(): Spec[] {
  return [
    s('Плечи', 'press', ROLE_MAIN, 'стоя', 'махи'),
    s('Грудь', 'bench', ROLE_MAIN, 'наклон', 'вниз;обратным'),
    s('Плечи', 'press', ROLE_SECONDARY, 'сидя', 'махи'),
    s('Плечи', 'iso', ROLE_ISOLATION, 'стороны', ''),
    s('Трицепс', 'iso', ROLE_ISOLATION, 'французск', ''),
    s('Трицепс', 'iso', ROLE_ISOLATION, 'блок;канат', 'французск'),
    s('Грудь', 'iso', ROLE_ISOLATION, 'кроссовер;развед', ''),
  ];
}

function pushFemale(): Spec[] {
  return [
    s('Плечи', 'press', ROLE_MAIN, 'стоя', 'махи'),
    s('Грудь', 'bench', ROLE_SECONDARY, 'наклон', 'вниз;обратным'),
    s('Плечи', 'press', ROLE_SECONDARY, 'сидя', 'махи'),
    s('Плечи', 'iso', ROLE_ISOLATION, 'стороны', ''),
    s('Грудь', 'iso', ROLE_ISOLATION, 'развед', ''),
    s('Трицепс', 'iso', ROLE_ISOLATION, 'блок', ''),
    s('Трицепс', 'iso', ROLE_ISOLATION, 'французск', 'блок'),
  ];
}

function pullA(): Spec[] {
  return [
    s('Широчайшие', 'row', ROLE_MAIN, 'наклон', 'блок'),
    s('Широчайшие', 'row', ROLE_SECONDARY, 'блок', 'наклон;подтягиван'),
    s('Ромбовидные', 'row', ROLE_SECONDARY, 'гантел;нижнего;рычажн', ''),
    s('Плечи', 'iso', ROLE_ISOLATION, 'наклон;обратные', 'блок'),
    s('Бицепс', 'curl', ROLE_ISOLATION, 'сгибан', 'молот'),
    s('Бицепс', 'curl', ROLE_ISOLATION, 'молот;скотта', ''),
  ];
}

function pullB(): Spec[] {
  return [
    s('Широчайшие', 'row', ROLE_MAIN, 'подтягиван;блок', 'наклон'),
    s('Ромбовидные', 'row', ROLE_SECONDARY, 'нижнего;сидя', 'гантел'),
    s('Широчайшие', 'row', ROLE_SECONDARY, 'пуловер', ''),
    s('Плечи', 'iso', ROLE_ISOLATION, 'наклон', 'блок;тренажер'),
    s('Бицепс', 'curl', ROLE_ISOLATION, 'молот', ''),
    s('Бицепс', 'curl', ROLE_ISOLATION, 'сгибан', 'молот'),
  ];
}

function legsA(): Spec[] {
  return [
    s('Квадрицепс', 'squat', ROLE_MAIN, 'классические;широкой', 'фронт;гакк'),
    s('Бицепс бедра', 'hinge', ROLE_MAIN, 'румын;станов', 'гипер'),
    s('Квадрицепс', 'squat', ROLE_SECONDARY, 'выпад;ногами;болгар', ''),
    s('Ягодицы', 'hinge', ROLE_SECONDARY, 'мост;хип-траст', ''),
    s('Икры', 'calf', ROLE_ISOLATION, 'носк', ''),
    s('Пресс', 'core', ROLE_ISOLATION, 'скручиван;планка', ''),
  ];
}

function legsB(): Spec[] {
  return [
    s('Бицепс бедра', 'hinge', ROLE_MAIN, 'станов;румын', 'гипер'),
    s('Квадрицепс', 'squat', ROLE_MAIN, 'приседания со штангой;ногами', 'фронт'),
    s('Ягодицы', 'hinge', ROLE_SECONDARY, 'мост;выпад', ''),
    s('Квадрицепс', 'squat', ROLE_SECONDARY, 'разгибан', ''),
    s('Икры', 'calf', ROLE_ISOLATION, 'носк', ''),
    s('Пресс', 'core', ROLE_ISOLATION, 'планка;скручиван', ''),
  ];
}

function legsAFemale(): Spec[] {
  return [
    s('Ягодицы', 'hinge', ROLE_MAIN, 'мост;хип-траст', ''),
    s('Квадрицепс', 'squat', ROLE_MAIN, 'классические;широкой', 'фронт;гакк'),
    s('Бицепс бедра', 'hinge', ROLE_SECONDARY, 'румын;сгибан', ''),
    s('Квадрицепс', 'squat', ROLE_SECONDARY, 'выпад;болгар', ''),
    s('Ягодицы', 'iso', ROLE_ISOLATION, 'назад;разведение', ''),
    s('Икры', 'calf', ROLE_ISOLATION, 'носк', ''),
    s('Пресс', 'core', ROLE_ISOLATION, 'скручиван;планка', ''),
  ];
}

// ---------------------------------------------------------------- объём

/** Сколько раз в неделю мышца встречается в сплите (число дней, где она есть). */
function weeklyFrequency(dayTitles: string[], templateId: string, power: boolean, female: boolean,
                        focus = '', exLimit = 0): Map<string, number> {
  const freq = new Map<string, number>();
  for (const title of dayTitles) {
    const seen = new Set<string>();
    const strengthB = power && templateId === 'fullbody_ab' && title.includes('B');
    for (const spec of planForDay(title, female, strengthB, focus, exLimit)) seen.add(spec.group);
    for (const muscle of seen) freq.set(muscle, (freq.get(muscle) || 0) + 1);
  }
  return freq;
}

/** Крупные группы: у них выше и цель, и нижняя граница объёма. */
const LARGE_GROUPS = new Set([
  'Грудь', 'Широчайшие', 'Квадрицепс', 'Бицепс бедра', 'Ягодицы', 'Плечи',
]);

/**
 * Целевой недельный объём на мышцу (подходов/нед) — прямые подходы.
 * База — MAV по RP (rpstrength / arvo.guru volume-landmarks), но для мышц,
 * которым достаётся много непрямой работы (ромбовидные, ягодицы, дельты,
 * руки), цель ниже: иначе программа физически не может её набрать, а «Анализ»
 * ругает собственный генератор. Аудит 1.51.
 */
function weeklyTargetSets(muscle: string, goal: string, level: string, phaseIndex: number,
                          deload: boolean, senior: boolean, female: boolean, focus = ''): number {
  let mav: number;
  if (female) {
    // женская ветка: акцент низ и спина; грудь — не ниже MEV, иначе
    // «Анализ» ругает собственную программу за 6 подходов
    switch (muscle) {
      case 'Грудь': mav = 12; break;
      case 'Широчайшие': mav = 13; break;
      case 'Ромбовидные': mav = 6; break;
      case 'Плечи': mav = 8; break;
      case 'Квадрицепс': mav = 13; break;
      case 'Бицепс бедра': mav = 10; break;
      case 'Ягодицы': mav = 13; break;
      case 'Бицепс':
      case 'Трицепс': mav = 8; break;
      case 'Икры': mav = 9; break;
      case 'Пресс': mav = 8; break;
      case 'Поясница': mav = 6; break;
      default: mav = 9;
    }
  } else {
    switch (muscle) {
      case 'Грудь': mav = 14; break;       // MEV 6–8 / MAV 12–18
      case 'Широчайшие': mav = 16; break; // MAV 14–20
      case 'Ромбовидные': mav = 5; break;  // живут за счёт тяг на широчайшие
      case 'Плечи': mav = 10; break;       // передняя дельта грузится жимами
      case 'Квадрицепс': mav = 14; break; // MAV 12–18
      case 'Бицепс бедра': mav = 10; break; // MAV 10–14
      case 'Ягодицы': mav = 10; break;
      case 'Бицепс': mav = 9; break;       // + непрямая работа в тягах
      case 'Трицепс': mav = 9; break;     // + непрямая работа в жимах
      case 'Икры': mav = 10; break;
      case 'Пресс': mav = 8; break;
      case 'Поясница': mav = 6; break;
      default: mav = 9;
    }
  }

  let f = 1;
  const g = normalizeGoal(goal);
  if (g === GOALS.STRENGTH) f *= 0.85;      // сила: меньше объёма, выше интенсивность
  else if (g === GOALS.ENDURANCE) f *= 1.1;
  if (level === 'beginner') f *= 0.7;
  else if (level === 'advanced') f *= 1.1;
  if (deload) f *= 0.5;                      // разгрузочная неделя
  else if (phaseIndex === 2) f *= 0.85;      // пик: объём снижается, интенсивность растёт
  if (senior) f *= 0.85;
  f *= focusVolumeFactor(focus, muscle);

  const weekly = Math.round(mav * f);
  if (deload) return Math.max(4, weekly);   // разгрузка — исключение из нижней границы
  const cap = focusMaxWeeklySets(focus, muscle);
  // Нижняя граница — MEV, а не «10 на всё»: ромбовидным и прессу 10 подходов
  // не нужны и не влезают в день рядом с базой. Порог не выше 80 % цели,
  // чтобы маленькие группы не получали недостижимую планку. Плюс общая норма
  // анализа (volumeNorms): иначе генератор и разбор тренировок спорят о том,
  // что считать недобором (аудит 1.69, D-01).
  const mavFloor = Math.min(LARGE_GROUPS.has(muscle) ? 10 : 6, Math.round(mav * 0.8));
  const floor = Math.max(mavFloor, volumeNorm(muscle, goal, level).lo);
  // новичку при акценте даём чуть больше, но не «взрослый» объём
  if (level === 'beginner') {
    return Math.max(floor, Math.min(Math.min(cap, isFocus(focus, muscle) ? 14 : 12), weekly));
  }
  return Math.max(floor, Math.min(cap, weekly));
}

/** Подходы на одну встречу мышцы в неделю: недельный объём / число встреч. */
function sessionSets(weeklyDays: Map<string, number>, goal: string, level: string,
                     phaseIndex: number, deload: boolean, senior: boolean, female: boolean,
                     focus = ''): Map<string, number> {
  const out = new Map<string, number>();
  for (const [muscle, days] of weeklyDays) {
    const sessions = Math.max(1, days);
    const weekly = weeklyTargetSets(muscle, goal, level, phaseIndex, deload, senior, female, focus);
    out.set(muscle, Math.max(2, Math.ceil(weekly / sessions)));
  }
  return out;
}

/** Нижняя граница нормы на одну встречу мышцы: защита от гардрейла дня. */
function sessionFloors(weeklyDays: Map<string, number>, goal: string,
                       level: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const [muscle, days] of weeklyDays) {
    const sessions = Math.max(1, days);
    out.set(muscle, Math.max(2, Math.ceil(volumeNorm(muscle, goal, level).lo / sessions)));
  }
  return out;
}

// ---------------------------------------------------------------- отдых и повторы

function maxRepsOf(reps: string | null | undefined): number {
  if (!reps) return 10;
  let max = 0;
  for (const part of reps.split(/[^0-9]+/)) {
    if (!part) continue;
    const n = parseInt(part, 10);
    if (!isNaN(n)) max = Math.max(max, n);
  }
  return max > 0 ? max : 10;
}

/** Диапазон отдыха в секундах: {lo, hi}. */
function restRangeSeconds(reps: string, deltaSec: number): [number, number] {
  const maxReps = maxRepsOf(reps);
  let lo: number, hi: number;
  if (maxReps <= 3) { lo = 180; hi = 240; }
  else if (maxReps <= 5) { lo = 120; hi = 180; }
  else if (maxReps <= 8) { lo = 90; hi = 120; }
  else if (maxReps <= 12) { lo = 60; hi = 90; }
  else if (maxReps <= 15) { lo = 45; hi = 60; }
  else if (maxReps <= 20) { lo = 30; hi = 45; }
  else { lo = 30; hi = 30; }
  lo = Math.max(15, lo + deltaSec);
  hi = Math.max(lo, hi + deltaSec);
  return [lo, hi];
}

/** Оформление диапазона секунд: «90–120 сек» / «2–3 мин». */
function formatRest(lo: number, hi: number): string {
  if (lo >= 120) {
    const a = Math.floor(lo / 60);
    let b = Math.ceil(hi / 60);
    if (b <= a) b = a + 1;
    return `${a}–${b} мин`;
  }
  return lo === hi ? `${lo} сек` : `${lo}–${hi} сек`;
}

function restForReps(reps: string, deltaSec: number): string {
  const [lo, hi] = restRangeSeconds(reps, deltaSec);
  return formatRest(lo, hi);
}

/** Отдых для слота: роль задаёт пол, повторы — базу, цель и профиль — правки. */
function restForMuscle(role: string, muscle: string, reps: string, deltaSec: number, goal: string): string {
  let [lo, hi] = restRangeSeconds(reps, 0);
  if (role === ROLE_MAIN) {
    // база: минимум 2–3 мин, даже если повторов много
    lo = Math.max(lo, 120);
    hi = Math.max(hi, 180);
  }
  if (role === ROLE_ISOLATION) {
    // изоляция: не короче 60–90 с. Короткий отдых режет объём следующего
    // подхода, а 30–45 с на 15–20 повторах — метаболический стресс, а не
    // гипертрофия (Grgic и др., 2018).
    lo = Math.max(lo, 60);
    hi = Math.max(hi, 90);
  }
  // На сушке и выносливости отдых НЕ сокращаем: дефицит сам бьёт по
  // работоспособности, укорачивать отдых — значит добивать объём.
  lo = Math.max(15, lo + deltaSec);
  hi = Math.max(lo, hi + deltaSec);
  return formatRest(lo, hi);
}

/**
 * Диапазон повторов слота: таблица «цель × роль».
 * Силовой контекст — низкие на базе.
 */
function slotReps(role: string, goal: string, phaseIndex: number, style: string, powerDay: boolean): string {
  if (style === STYLE.PL) powerDay = true;
  const g = normalizeGoal(goal);

  if (powerDay) {
    if (role === ROLE_MAIN) return phaseIndex >= 2 ? '2–3' : '3–5';
    if (role === ROLE_SECONDARY) return '5–8';
    return '8–12';
  }
  if (g === GOALS.CUT) {
    if (role === ROLE_MAIN) return '10–12';
    if (role === ROLE_SECONDARY) return '12–15';
    return '15–20';
  }
  if (g === GOALS.ENDURANCE || g === GOALS.LOSE) {
    if (role === ROLE_MAIN) return '12–15';
    return '15–20';
  }
  // масса / рекомпозиция / поддержание
  if (role === ROLE_MAIN) return '6–10';
  if (role === ROLE_SECONDARY) return '8–12';
  return '12–15';
}

/**
 * Подходы слота: вес роли в дневной норме мышцы (main 3 / secondary 2 / isolation 1).
 * Изоляции разрешаем 5 подходов (приоритетной — 7): иначе акцент на пресс,
 * икры или руки упирался бы в потолок одного слота, и объём не рос бы вовсе.
 * Аудит 1.51: при кап 4 руки получали 3–4 подхода в неделю против нормы 6–12.
 */
function slotSetsFor(role: string, dayTarget: number, weightSum: number, senior: boolean,
                     focused = false): number {
  const w = role === ROLE_MAIN ? 3 : (role === ROLE_SECONDARY ? 2 : 1);
  let sets = Math.round(dayTarget * w / Math.max(1, weightSum));
  if (role === ROLE_MAIN) sets = Math.max(3, Math.min(6, sets));
  else if (role === ROLE_SECONDARY) sets = Math.max(2, Math.min(6, sets));
  else sets = Math.max(2, Math.min(focused ? 7 : 6, sets));
  if (senior) sets = Math.max(2, sets - 1);
  return sets;
}

/** Потолок подхода на слот: тот же, что в slotSetsFor, но без senior-скидки. */
function slotCap(role: string, focused = false): number {
  if (role === ROLE_MAIN) return 6;
  if (role === ROLE_SECONDARY) return 6;
  return focused ? 7 : 6;
}

// ---------------------------------------------------------------- фазы

/** plan: {weekStart, weekEnd, phaseIndex}. Последняя неделя при 6+ неделях — разгрузка. */
function phasePlan(totalWeeks: number, periodType: number): { start: number; end: number; idx: number }[] {
  const plan: { start: number; end: number; idx: number }[] = [];
  const withDeload = totalWeeks >= 6;
  const workWeeks = withDeload ? totalWeeks - 1 : totalWeeks;

  if (periodType === PERIOD_NONE) {
    plan.push({ start: 1, end: workWeeks, idx: 1 });
  } else if (periodType === PERIOD_WAVE) {
    // блоки по 2 недели, волна: объём → интенсивность → пик → интенсивность
    const blockLen = Math.max(1, Math.min(2, Math.floor(workWeeks / 3)));
    const pattern = [0, 1, 2, 1];
    let week = 1;
    let i = 0;
    while (week <= workWeeks) {
      const end = Math.min(week + blockLen - 1, workWeeks);
      addBlock(plan, week, end, pattern[i % pattern.length]);
      week = end + 1;
      i++;
    }
  } else {
    // линейная: равные трети мезоцикла
    const phaseLen = Math.max(1, Math.floor(workWeeks / 3));
    let week = 1;
    while (week <= workWeeks) {
      const idx = Math.min(2, Math.floor((week - 1) / phaseLen));
      const end = Math.min(week + phaseLen - 1, workWeeks);
      addBlock(plan, week, end, idx);
      week = end + 1;
    }
  }

  if (withDeload) {
    // смягчённый микроцикл в конце мезоцикла
    plan.push({ start: totalWeeks, end: totalWeeks, idx: PHASE_DELOAD });
  }
  return plan;
}

function addBlock(plan: { start: number; end: number; idx: number }[], start: number, end: number, idx: number): void {
  if (plan.length) {
    const last = plan[plan.length - 1];
    if (last.idx === idx && last.end + 1 === start) {
      last.end = end;
      return;
    }
  }
  plan.push({ start, end, idx });
}

const PHASE_LABELS: Record<number, string> = {
  0: 'Аккумуляция',
  1: 'Интенсификация',
  2: 'Пик',
  3: 'Разгрузка',
};

const PHASE_HINTS: Record<number, string> = {
  0: 'объём и техника',
  1: 'рабочий вес',
  2: 'интенсивность',
  3: 'восстановление',
};

/** Подходы на упражнение: сила тяжёлая, выносливость многоповторная, уровень корректирует. */
function setsFor(goal: string, phaseIndex: number, style: string, level: string): number {
  let sets: number;
  if (style === STYLE.PL) {
    sets = 5;
  } else {
    const g = normalizeGoal(goal);
    if (g === GOALS.STRENGTH) sets = 5;
    else if (g === GOALS.ENDURANCE) sets = 2 + Math.min(phaseIndex, 1);
    else if (g === GOALS.LOSE || g === GOALS.CUT || g === GOALS.RECOMP) sets = 3 + Math.min(phaseIndex, 1);
    else sets = 3 + phaseIndex;
  }
  if (level === 'beginner') sets = Math.max(2, sets - 1);
  else if (level === 'advanced' && style !== STYLE.PL) sets = sets + 1;
  return sets;
}

/** Авто: новичку и 2–3 дням — фулбоди (частота 2–3× на мышцу), дальше сплит. */
function resolveType(type: string, level: string, days: number): string {
  if (type === TYPE_FULLBODY || type === TYPE_SPLIT || type === TYPE_CIRCUIT) return type;
  if (level === 'beginner' || days <= 3) return TYPE_FULLBODY;
  return TYPE_SPLIT;
}

function exercisesPerDay(level: string, type: string): number {
  if (type === TYPE_CIRCUIT) return 6;
  // Лимит дня обязан вмещать полный шаблон: иначе малые мышцы (руки, икры,
  // пресс) и шарнир на бицепс бедра вырезаются как «хвост» плана. Аудит 1.51:
  // при 4/5/6 новичок оставался без румынской тяги, средний — без работы на руки.
  if (level === 'beginner') return 6;
  if (level === 'advanced') return 7;
  return 6;
}

// ---------------------------------------------------------------- подбор упражнений

// Домашний инвентарь и режим «ничего нет». Строки equipmentType перечисляют
// варианты через «/»; внутри варианта через запятую — то, что нужно одновременно.
// Поэтому «скамья, коврик» — это скамья И коврик (не подходит), а «штанга/свой вес»
// — либо штанга, либо свой вес (подходит для дома без штанги).
const HOME_ALLOWED = /(не требуется|свой вес|собственн|вес тела|коврик|стена|стул|пол\b|подручн|полотенц|рюкзак|гантел|гир[яи]|эспандер|резин|фитбол|медбол|мяч|скакалк)/;
const HOME_BANNED = /(штанг|гриф|стойк|блин|блок|кроссовер|тренаж|тренажер|рычажн|гравитрон|бабочк|гакк|хаммер|hammer|т-гриф|гиперэкстенз|помост|машина|станок|скамь|скотт|турник|перекладин|брус|паралет|trx|кольц|петл|ролик|роллер|пояс|лямк|манжет|фиксатор|платформ|степ)/;
// «Ничего нет» — только тело, пол, стена, стул, полотенце/рюкзак как отягощение.
// Турник, брусья, скамья, резинки и даже фитбол сюда не входят.
const BW_ALLOWED = /(не требуется|свой вес|собственн|вес тела|коврик|стена|стул|пол\b|подручн|полотенц|рюкзак|стол)/;
const BW_BANNED = /(штанг|гриф|стойк|блин|блок|кроссовер|тренаж|тренажер|рычажн|гравитрон|бабочк|гакк|хаммер|hammer|т-гриф|гиперэкстенз|помост|машина|станок|скамь|скотт|турник|перекладин|брус|паралет|trx|кольц|петл|ролик|роллер|пояс|лямк|манжет|фиксатор|платформ|степ|гантел|гир[яи]|эспандер|резин|фитбол|медбол|мяч|скакалк|партн[её]р)/;

function equipmentAlternatives(ex: Exercise): string[] {
  const s = `${ex.equipmentType || ''} ${ex.equipment || ''}`.trim().toLowerCase();
  if (!s) return [''];
  return s.split('/').map(a => a.trim());
}

function equipmentAltFits(alt: string, allowed: RegExp, banned: RegExp): boolean {
  const parts = alt.split(',').map(p => p.trim()).filter(Boolean);
  if (!parts.length) return true;
  return parts.every(p => allowed.test(p) && !banned.test(p));
}

function equipmentFits(ex: Exercise, allowed: RegExp, banned: RegExp): boolean {
  return equipmentAlternatives(ex).some(a => equipmentAltFits(a, allowed, banned));
}

/** Дом: свой вес, подручные средства, гантели/гири, резинки, мяч. */
function homeOk(ex: Exercise): boolean {
  return equipmentFits(ex, HOME_ALLOWED, HOME_BANNED);
}

/** «Ничего нет»: строго свой вес и подручные средства. */
function bodyweightOk(ex: Exercise): boolean {
  return equipmentFits(ex, BW_ALLOWED, BW_BANNED);
}

const NEED_RULES: Array<[RegExp, string]> = [
  [/гантел|гир[яи]/, 'dumbbell'],
  [/эспандер|резин/, 'band'],
  [/фитбол|медбол|мяч/, 'ball'],
  [/скакалк/, 'rope'],
  [/ролик/, 'abwheel'],
  [/турник|перекладин/, 'pullup'],
  [/брус|паралет/, 'dips'],
  [/trx|кольц|петл/, 'trx'],
  [/штанг|гриф/, 'barbell'],
  [/блок|кроссовер/, 'cable'],
  [/смит/, 'smith'],
  [/тренаж|станок|рычажн/, 'machine'],
];

/**
 * Для дома с выбранным инвентарём: упражнение не должно требовать чужого снаряда.
 * Поле инвентаря — альтернативы через «/», внутри альтернативы требования через
 * запятую. Подходит, если хоть одна альтернатива покрыта выбранным набором.
 * Иначе «гантели / штанга» дома с гантелями требовало бы и штангу.
 */
function homeEquipmentFits(ex: Exercise, cats: string[]): boolean {
  const fields = [ex.equipmentType || '', ex.equipment || ''];
  let any = false;
  for (const field of fields) {
    const f = field.toLowerCase().trim();
    if (!f) continue;
    any = true;
    for (const alt of f.split('/')) {
      const needs: string[] = [];
      for (const [re, id] of NEED_RULES) if (re.test(alt) && !needs.includes(id)) needs.push(id);
      if (needs.every(n => cats.includes(n))) return true;
    }
  }
  return !any;
}

function poolFor(all: Exercise[], spec: Spec, levelFilter: string, place: string, style: string,
                homeStrict: boolean, equipment: string[], pregnant: boolean): Exercise[] {
  let base = all;
  if (levelFilter) {
    const maxRank = levelRank(levelFilter);
    base = base.filter(ex => difficultyRank(ex.difficulty) <= maxRank);
  }
  base = trainDirFilter(base, style);

  // Дома пусто = ничего нет (в зале пусто = всё доступно): иначе «пусто» в анкете
  // дома тихо превращалось бы в гантели и скамьи, которых у человека нет.
  const noEquip = equipment.includes('none') || (place === 'home' && equipment.length === 0);
  const eqCats = equipment.filter(x => x !== 'none');
  const pool: Exercise[] = [];
  for (const ex of base) {
    // «Нет» — строгий режим: только свой вес и подручные средства.
    // Иначе дом фильтруется мягче (гантели/резинки/коврик), а зал — без ограничений.
    if (noEquip) {
      if (!bodyweightOk(ex)) continue;
    } else if (homeStrict && !homeOk(ex)) continue;

    if (!noEquip && homeStrict && eqCats.length && !homeEquipmentFits(ex, eqCats)) continue;

    // оборудование зала: упражнение должно уметь выполняться на том, что отмечено
    if (!noEquip && eqCats.length) {
      const cat = getEquipCategory(ex);
      if (cat !== '' && !eqCats.includes(cat)) continue;
    }

    const n = (ex.name || '').toLowerCase();
    const basic = isBasicExercise(ex);
    let match: boolean;
    switch (spec.priority) {
      case 'squat':
        match = n.includes('присед') || n.includes('жим ногами') || n.includes('выпад');
        break;
      case 'hinge':
        match = n.includes('станов') || n.includes('румын') || n.includes('тяга')
          || n.includes('ягодичный мост') || n.includes('разгибани')
          || n.includes('мост') || n.includes('сгибан');
        break;
      case 'curl':
        match = n.includes('сгибан') || n.includes('подъем') || n.includes('подъём')
          || n.includes('молот');
        break;
      case 'bench':
        match = n.includes('жим') || n.includes('отжиман') || basic;
        break;
      case 'press':
        match = n.includes('жим') || n.includes('махи') || n.includes('развед') || basic;
        break;
      case 'row':
        match = n.includes('тяга') || n.includes('тянут') || n.includes('подтягиван')
          || n.includes('пуловер') || basic;
        break;
      case 'iso':
        match = !basic;
        break;
      case 'calf':
        match = n.includes('подъем') || n.includes('подъём') || n.includes('икр')
          || n.includes('носк');
        break;
      default:
        match = true;
    }
    if (!match) continue;

    if (spec.keys.length) {
      let keyHit = false;
      for (const k of spec.keys) { if (n.includes(k)) { keyHit = true; break; } }
      if (!keyHit) continue;
    }

    let banned = false;
    for (const b of spec.ban) { if (n.includes(b)) { banned = true; break; } }
    if (banned) continue;

    if (pregnant && !pregnancyAllows(ex)) continue;

    pool.push(ex);
  }
  return pool;
}

/** База первой для main/secondary, изоляция первой для isolation. */
function orderPool(pool: Exercise[], spec: Spec): Exercise[] {
  const basicFirst = spec.role !== ROLE_ISOLATION;
  const ordered: Exercise[] = [];
  for (const ex of pool) if (isBasicExercise(ex) === basicFirst) ordered.push(ex);
  for (const ex of pool) if (isBasicExercise(ex) !== basicFirst) ordered.push(ex);
  return ordered.length ? ordered : pool;
}

/**
 * Стадии: (1) уровень + ключи → (2) без уровня, ключи держим →
 * (3) полное ослабление. Ключи важнее уровня: снимаем уровень первым.
 */
function pick(groupExercises: Exercise[], spec: Spec, phaseIndex: number, seed: number,
              level: string, place: string, style: string, salt: string,
              used: Set<string>, equipment: string[], pregnant: boolean): Slot | null {
  const home = place === 'home';

  for (let stage = 0; stage < 3; stage++) {
    const levelFilter = stage === 0 ? level : '';
    const useSpec: Spec = (stage === 2 && spec.keys.length)
      ? { ...spec, keys: [], ban: [] }
      : spec;

    const pool = poolFor(groupExercises, useSpec, levelFilter, place, style, home, equipment, pregnant);
    const ordered = orderPool(pool, spec);
    if (!ordered.length) continue;

    const saltHash = salt ? javaHash(salt) : 0;
    // Java считает сумму в int: переполнение 32 бита — часть контракта паритета.
    const base = floorMod((seed + saltHash + phaseIndex * 7) | 0, ordered.length);
    for (let k = 0; k < ordered.length; k++) {
      const chosen = ordered[(base + k) % ordered.length];
      if (!chosen.name || used.has(chosen.name)) continue;
      used.add(chosen.name);
      return { exercise: chosen.name, group: spec.group, reps: '', rest: '', sets: 0 };
    }
  }
  return null;
}

// ---------------------------------------------------------------- сборка дня

interface BuildDayParams {
  dayTitle: string;
  templateId: string;
  goal: string;
  phaseIndex: number;
  seed: number;
  level: string;
  place: string;
  style: string;
  power: boolean;
  female: boolean;
  senior: boolean;
  pregnant: boolean;
  rest: string;
  exLimit: number;
  sessionSets: Map<string, number> | null;
  /** Нижняя граница нормы на встречу мышцы — приоритет защиты в гардрейле. */
  floorSets: Map<string, number> | null;
  phaseSets: number;
  restDelta: number;
  equipment: string[];
  /** Акцент на группы: chest,back (пусто = без акцента). */
  focus: string;
  groupIdByName: (name: string) => string | null;
  exercisesOf: (groupId: string) => Exercise[];
}

function buildDaySlots(p: BuildDayParams): Slot[] {
  const slots: Slot[] = [];
  const circuit = p.sessionSets === null;
  const strengthB = p.power && p.templateId === 'fullbody_ab' && p.dayTitle.includes('B');
  const plan = planForDay(p.dayTitle, p.female, strengthB, p.focus, p.exLimit);
  const powerDay = circuit ? false : isPowerDay(p.templateId, p.dayTitle, p.power);
  const fullbody = p.templateId === 'fullbody_ab';
  const beginner = p.level === 'beginner';

  const limit = Math.min(plan.length, Math.max(2, p.exLimit));
  const used = new Set<string>();
  const taken: Spec[] = [];

  for (let i = 0; i < limit; i++) {
    const spec = plan[i];
    const groupId = p.groupIdByName(spec.group);
    if (!groupId) continue;
    const slot = pick(p.exercisesOf(groupId), spec, p.phaseIndex, p.seed, p.level, p.place,
      p.style, `${p.dayTitle}|${spec.group}|${spec.role}|${i}`, used, p.equipment, p.pregnant);
    if (!slot) continue;

    slot.group = spec.group;
    slot.role = spec.role as Slot['role'];
    slot.reps = circuit ? '12–15'
      : (spec.fixedReps ?? slotReps(spec.role, p.goal, p.phaseIndex, p.style, powerDay));
    if (p.pregnant) slot.reps = pregnancyAdjustReps(slot.reps);
    slot.rest = circuit ? p.rest
      : restForMuscle(spec.role, spec.group, slot.reps, p.restDelta, p.goal);
    slots.push(slot);
    taken.push(spec);
  }

  if (circuit) {
    for (const s of slots) s.sets = p.phaseSets;
    return slots;
  }

  // Дневные цели мышц могут в сумме не влезть в разумный объём тренировки:
  // у 2-дневного фулбоди 6–7 групп по 4–6 подходов — это 30+ подходов за
  // сессию. Срезаем цели выше нормы-пола, пока сумма не уложится в кап дня;
  // недельный объём при этом остаётся не ниже нормы анализа, а план не
  // обещает больше, чем сессия выдерживает (аудит 1.69, D-01).
  const dayCap = beginner ? 24 : 34;
  const dayTargets = new Map<string, number>();
  for (let i = 0; i < slots.length; i++) {
    if (taken[i].fixedSets > 0) continue;
    const g = slots[i].group;
    if (!dayTargets.has(g)) dayTargets.set(g, p.sessionSets!.get(g) ?? p.phaseSets);
  }
  let budget = 0;
  for (let i = 0; i < slots.length; i++) {
    if (taken[i].fixedSets > 0) budget += taken[i].fixedSets;
  }
  for (const t of dayTargets.values()) budget += t;
  while (budget > dayCap) {
    let bestGroup = '';
    let bestSlack = 0;
    for (const [g, t] of dayTargets) {
      if (isFocus(p.focus, g) && bestGroup) continue;
      const floor = p.floorSets?.get(g) ?? Math.min(t, p.phaseSets);
      const slack = t - floor;
      if (slack > bestSlack) { bestGroup = g; bestSlack = slack; }
    }
    if (!bestGroup) break;
    dayTargets.set(bestGroup, dayTargets.get(bestGroup)! - 1);
    budget--;
  }

  // подходы: дневная норма мышцы делится между её слотами по весу роли
  const weightSum = new Map<string, number>();
  for (const spec of taken) {
    const w = spec.role === ROLE_MAIN ? 3 : (spec.role === ROLE_SECONDARY ? 2 : 1);
    weightSum.set(spec.group, (weightSum.get(spec.group) || 0) + w);
  }

  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const spec = taken[i];
    if (spec.fixedSets > 0) { s.sets = spec.fixedSets; continue; }
    const dayTarget = dayTargets.get(s.group) ?? p.sessionSets!.get(s.group) ?? p.phaseSets;
    let sets = slotSetsFor(spec.role, dayTarget, weightSum.get(s.group) ?? 1, p.senior,
      isFocus(p.focus, s.group));
    if (powerDay && fullbody && spec.role === ROLE_MAIN) {
      sets = beginner ? 5 : Math.max(4, Math.min(5, sets));
    }
    if (p.pregnant) sets = pregnancyAdjustSets(sets);
    s.sets = sets;
  }

  // Доводим дневную норму группы до цели: округление и минимумы слотов
  // могут оставить 1–2 подхода, и тогда недельный объём молча падает ниже
  // нормы (аудит 1.69, D-01). Добираем в пределах кап роли.
  for (const [group, target] of dayTargets) {
    const idxs: number[] = [];
    let current = 0;
    for (let i = 0; i < slots.length; i++) {
      if (slots[i].group !== group) continue;
      current += slots[i].sets;
      if (!(taken[i].fixedSets > 0)) idxs.push(i);
    }
    let guard = 0;
    while (current < target && guard++ < 64) {
      let best = -1;
      let bestRoom = 0;
      for (const i of idxs) {
        const room = slotCap(taken[i].role, isFocus(p.focus, slots[i].group)) - slots[i].sets;
        if (room > bestRoom) { best = i; bestRoom = room; }
      }
      if (best < 0) break;
      slots[best].sets++;
      current++;
    }
  }

  // гардрейл: подходов в день ≤ кап дня. Режем только excess над дневной
  // целью группы и не ниже нормы на встречу; main тоже режем в последнюю
  // очередь (до 3 подходов), если иначе сессия не влезает.
  // Приоритетные группы режем последними: иначе акцент съедался бы
  // собственным гардрейлом.
  const groupTotals = new Map<string, number>();
  for (const s of slots) groupTotals.set(s.group, (groupTotals.get(s.group) || 0) + s.sets);
  let total = slots.reduce((sum, s) => sum + s.sets, 0);
  const pickVictim = (protectTarget: boolean): number => {
    let best = -1;
    for (let i = 0; i < slots.length; i++) {
      const sp = taken[i];
      const s = slots[i];
      const minSets = sp.role === ROLE_MAIN ? 3 : 2;
      if (sp.fixedSets > 0 || s.sets <= minSets) continue;
      if (protectTarget) {
        const floor = p.floorSets?.get(s.group)
          ?? dayTargets.get(s.group) ?? p.phaseSets;
        if ((groupTotals.get(s.group) || 0) <= floor) continue;
      }
      if (isFocus(p.focus, s.group) && best >= 0) continue;
      if (best < 0 || s.sets > slots[best].sets) best = i;
    }
    return best;
  };
  while (total > dayCap) {
    let best = pickVictim(true);
    if (best < 0) best = pickVictim(false);
    if (best < 0) break;
    slots[best].sets--;
    groupTotals.set(slots[best].group, (groupTotals.get(slots[best].group) || 0) - 1);
    total--;
  }

  return slots;
}

// ---------------------------------------------------------------- главная функция

export interface GenerateOptions {
  name: string;
  goal: string;
  level: string;
  daysPerWeek: number;
  weeks: number;
  place: string;
  style: string;
  periodType: number;
  type: string;
  equipment?: string[];
  age?: number;
  /** Старое поле: женский шаблон по полу. Оставлено для совместимости. */
  female?: boolean;
  /** Новый выбор: auto | glutes_legs | upper | balanced. */
  emphasis?: string;
  /** Беременность: правит объём и пул упражнений (см. pregnancy.ts). */
  pregnant?: boolean;
  /** Приоритетные группы: chest,back,... (до двух). */
  focus?: string;
}

/**
 * Ягодичный шаблон. «Авто» сохраняет прежнее поведение: female → ягодицы,
 * остальные → баланс. Явный акцент важнее пола.
 */
function resolveGlutes(opts: GenerateOptions): boolean {
  if (opts.emphasis === 'glutes_legs') return true;
  if (opts.emphasis === 'upper' || opts.emphasis === 'balanced') return false;
  return !!opts.female;
}

/** Для тестов: недельная цель объёма мышцы (подходов/нед). */
export function weeklyTargetFor(muscle: string, goal: string, level: string, focus = '',
                                female = false, senior = false, phaseIndex = 0,
                                deload = false): number {
  return weeklyTargetSets(muscle, goal, level, phaseIndex, deload, senior, female, focus);
}

/** Для отладки объёмов: частота встреч и подходы на сессию. */
export function debugVolume(dayTitles: string[], templateId: string, power: boolean,
                            female: boolean, goal: string, level: string, focus = '',
                            exLimit: number, phaseIndex = 0, senior = false,
                            deload = false): { freq: Record<string, number>; session: Record<string, number> } {
  const freq = weeklyFrequency(dayTitles, templateId, power, female, focus, exLimit);
  const session = sessionSets(freq, goal, level, phaseIndex, deload, senior, female, focus);
  return {
    freq: Object.fromEntries(freq),
    session: Object.fromEntries(session),
  };
}

export function generateProgram(opts: GenerateOptions, db: ExercisesDB): Program {
  const totalWeeks = opts.weeks > 0 ? opts.weeks : 12;
  const days = Math.max(2, Math.min(7, opts.daysPerWeek));
  const style = opts.style || STYLE.ANY;
  const resolvedType = resolveType(opts.type, opts.level, days);
  const circuit = resolvedType === TYPE_CIRCUIT;
  const primaryGoal = normalizeGoal(opts.goal);
  const power = style === STYLE.PL || primaryGoal === GOALS.STRENGTH;

  // Дома пустой список = «ничего нет» (в зале пусто = всё доступно). Приводим
  // к явному ['none'] сразу, чтобы и сид, и фильтр, и «00 vs none» совпадали.
  const rawEquip = opts.equipment || [];
  const equipment = opts.place === 'home' && rawEquip.length === 0 ? ['none'] : rawEquip;
  const seed = settingsSeed(opts.name, opts.goal, opts.level, String(days), String(totalWeeks),
    resolvedType, style, opts.place, String(opts.periodType), equipment.join(','));
  const template = buildTemplate(days, resolvedType, power);
  const exLimit = exercisesPerDay(opts.level, resolvedType)
    + (resolvedType === TYPE_FULLBODY ? 1 : 0);

  const age = opts.age || 0;
  const female = resolveGlutes(opts);
  const focus = normalizeFocus(opts.focus);
  // «Отмечено всё» = перекоса нет: считаем как обычную программу.
  const planFocus = effectiveFocus(focus);
  const senior = age >= 50;
  const pregnant = !!opts.pregnant;
  const restDelta = pregnant ? pregnancyRestDelta(senior ? 30 : 0) : (senior ? 30 : 0);

  // группы по имени
  const groupIdByName = (name: string): string | null => {
    const g = db.muscleGroups.find(x => x.name === name);
    return g ? g.id : null;
  };
  const exercisesOf = (groupId: string): Exercise[] =>
    db.exercises.filter(e => e.muscleGroup === groupId && !e.hidden);

  const p: Program = {
    id: newId(),
    name: opts.name,
    goal: opts.goal,
    level: opts.level,
    daysPerWeek: days,
    weeks: totalWeeks,
    createdAt: Date.now(),
    template: template.id,
    focus: focus || undefined,
    phases: [],
  };

  for (const block of phasePlan(totalWeeks, opts.periodType)) {
    const phaseIndex = block.idx;
    const deload = phaseIndex === PHASE_DELOAD;
    const schemeIndex = deload ? 1 : phaseIndex;

    const phase: Phase = {
      weekStart: block.start,
      weekEnd: block.end,
      label: deload ? PHASE_LABELS[3]
        : (opts.periodType === PERIOD_NONE ? 'Единый блок' : PHASE_LABELS[phaseIndex]),
      scheme: '',
      deload,
      days: [],
    };

    let sets = setsFor(opts.goal, schemeIndex, style, opts.level);
    if (senior) sets = Math.max(2, sets - 1);
    if (pregnant) sets = pregnancyAdjustSets(sets);
    let reps = slotReps(ROLE_MAIN, opts.goal, schemeIndex, style, power);
    if (senior && (reps === '1–3' || reps === '2–3')) reps = '3–5';
    if (pregnant) reps = pregnancyAdjustReps(reps);
    let rest = restForReps(reps, restDelta);
    if (circuit) { sets = 3; reps = '12–15'; rest = '30–45 сек'; }
    if (deload) sets = Math.max(2, sets - 2);

    const hint = PHASE_HINTS[phaseIndex] ?? PHASE_HINTS[2];
    let schemeReps = slotReps(ROLE_MAIN, opts.goal, schemeIndex, style, power);
    if (senior && (schemeReps === '1–3' || schemeReps === '2–3')) schemeReps = '3–5';
    if (pregnant) schemeReps = pregnancyAdjustReps(schemeReps);
    const prog = deload ? '' : (power ? ' · прогрессия силы' : ' · прогрессия массы');

    phase.scheme = circuit
      ? `${sets}×${reps}, ${rest} · ${hint}`
      : `${schemeReps} на базу · ${hint}${prog}`;

    const dayTitles = template.titles;
    const weeklyDays = weeklyFrequency(dayTitles, template.id, power, female, planFocus, exLimit);
    const daySets = circuit ? null
      : sessionSets(weeklyDays, opts.goal, opts.level, phaseIndex, deload, senior, female, planFocus);
    const floorSets = circuit ? null
      : sessionFloors(weeklyDays, opts.goal, opts.level);

    for (const dayTitle of dayTitles) {
      const day: Day = {
        title: dayTitle,
        slots: buildDaySlots({
          dayTitle, templateId: template.id, goal: opts.goal, phaseIndex, seed,
          level: opts.level, place: opts.place, style, power, female, senior, pregnant,
          rest, exLimit, sessionSets: daySets, floorSets, phaseSets: sets, restDelta,
          equipment, focus: planFocus, groupIdByName, exercisesOf,
        }),
      };
      phase.days.push(day);
    }
    p.phases.push(phase);
  }

  return p;
}

/** Удобная обёртка: из GeneratorInput. */
export function generateFromInput(input: GeneratorInput, db: ExercisesDB, profile?: {
  age?: number; female?: boolean; style?: string; emphasis?: string; lifeStage?: string;
  focus?: string;
}): Program {
  const goal = primaryGoal(input.goals.join(','));
  return generateProgram({
    name: buildProgramName(input.type, input.daysPerWeek, goal),
    goal,
    level: input.level,
    daysPerWeek: input.daysPerWeek,
    weeks: input.weeks,
    place: input.location,
    style: profile?.style || STYLE.ANY,
    periodType: input.periodization === 'linear' ? PERIOD_LINEAR
      : input.periodization === 'wave' ? PERIOD_WAVE : PERIOD_NONE,
    type: input.type,
    equipment: input.equipment,
    age: profile?.age ?? input.age,
    female: profile?.female ?? (input.gender === 'female'),
    emphasis: profile?.emphasis,
    pregnant: profile?.lifeStage === 'pregnancy',
    focus: profile?.focus,
  }, db);
}

export function buildProgramName(type: string, days: number, goal: string): string {
  const typeNames: Record<string, string> = {
    auto: 'Авто', fullbody: 'Фулбоди', split: 'Сплит', circuit: 'Круговая',
  };
  const goalNames: Record<string, string> = {
    [GOALS.STRENGTH]: 'Сила', [GOALS.MASS]: 'Масса',
    [GOALS.ENDURANCE]: 'Выносливость', [GOALS.CUT]: 'Рельеф', [GOALS.LOSE]: 'Похудение',
  };
  return `${typeNames[type] || type} ${days}дн · ${goalNames[normalizeGoal(goal)] || goal}`;
}

// ---------------------------------------------------------------- формулы e1RM

export function epley1RM(weight: number, reps: number): number {
  if (reps <= 1) return weight;
  return weight * (1 + reps / 30);
}

export function brzycki1RM(weight: number, reps: number): number {
  if (reps <= 1) return weight;
  return weight * 36 / (37 - reps);
}

export function calculate1RM(weight: number, reps: number): number {
  const e = epley1RM(weight, reps);
  const b = brzycki1RM(weight, reps);
  return Math.round(Math.min(e, b));
}

export { roundHalf };
