// FitGuide Web — суперсеты (связки соседних упражнений дня).
//
// Слоты дня, у которых одинаковый непустой `superset`, идут подряд и образуют
// цепочку: A1, A2, (A3…). В тренировке такая цепочка идёт кругами — по подходу
// каждого упражнения за круг. `supersetRest` — отдых между упражнениями внутри
// круга (0 = без таймера). Тот же смысл в Android (Program.Slot + WorkoutSession).

import type { Slot } from '../data/types';

export interface ChainSlot {
  superset?: string;
  supersetRest?: number;
}

export interface ChainMember {
  /** id связки (значение Superset у слотов). */
  key: string;
  /** Буква связки: A, B, C… */
  letter: string;
  /** Позиция в связке с нуля. */
  pos: number;
  /** Сколько упражнений в связке. */
  size: number;
  /** Индексы слотов дня, входящих в связку (по порядку). */
  chain: number[];
  /** Отдых между упражнениями внутри круга, сек (0 = без таймера). */
  rest: number;
  /** Подпись бейджа: A1, A2, A3… */
  label: string;
}

/** Буква связки по номеру: 0→A, 1→B, … */
function chainLetter(n: number): string {
  return String.fromCharCode(65 + (n % 26)) + (n >= 26 ? String(Math.floor(n / 26)) : '');
}

/**
 * Связки дня: соседние слоты с одинаковым непустым `superset` (2 и больше).
 * Возвращает карту «индекс слота → участник связки» (буквы по порядку в дне).
 */
export function dayChains<T extends ChainSlot>(slots: T[] | null | undefined): Map<number, ChainMember> {
  const out = new Map<number, ChainMember>();
  if (!slots || slots.length === 0) return out;
  let letterIdx = 0;
  let i = 0;
  while (i < slots.length) {
    const key = (slots[i]?.superset || '').trim();
    if (!key) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < slots.length && (slots[j + 1]?.superset || '').trim() === key) j++;
    const size = j - i + 1;
    if (size >= 2) {
      const letter = chainLetter(letterIdx++);
      const chain: number[] = [];
      let rest = 0;
      for (let k = i; k <= j; k++) {
        chain.push(k);
        rest = Math.max(rest, Number(slots[k]?.supersetRest) || 0);
      }
      chain.forEach((idx, pos) => {
        out.set(idx, { key, letter, pos, size, chain, rest, label: `${letter}${pos + 1}` });
      });
    }
    i = j + 1;
  }
  return out;
}

/** Диапазон связки для строки: «A1–A3» (как Supersets.chainRange в Android). */
export function chainRange(m: ChainMember | null | undefined): string {
  if (!m) return '';
  if (m.size <= 1) return m.label;
  return `${m.letter}1–${m.letter}${m.size}`;
}

/** Новый уникальный id связки. */
function newChainKey(slots: ChainSlot[]): string {
  const exists = (k: string) => slots.some(s => (s.superset || '') === k);
  let k: string;
  do {
    k = 'sg' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36);
  } while (exists(k));
  return k;
}

/** Отдых связки по слотам её отрезка. */
function restOfRun(slots: ChainSlot[], from: number, to: number): number {
  let rest = 0;
  for (let k = from; k <= to; k++) rest = Math.max(rest, Number(slots[k]?.supersetRest) || 0);
  return rest;
}

/**
 * Чинит связки: одиночные слоты (id без соседа с тем же id подряд) теряют
 * `superset`/`supersetRest`; повторный (не соседний) id получает новый ключ.
 * Возвращает тот же массив, если менять нечего.
 */
export function normalizeChains<T extends ChainSlot>(slots: T[]): T[] {
  let out: T[] | null = null;
  const ensure = () => {
    if (!out) out = slots.slice();
  };
  const used = new Set<string>();
  let i = 0;
  while (i < slots.length) {
    const key = (slots[i]?.superset || '').trim();
    if (!key) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < slots.length && (slots[j + 1]?.superset || '').trim() === key) j++;
    const len = j - i + 1;
    if (len < 2) {
      ensure();
      out![i] = { ...out![i], superset: undefined, supersetRest: undefined };
    } else if (used.has(key)) {
      // Несоседний дубль того же id — отделяем новый связкой.
      ensure();
      const nk = newChainKey(out!);
      for (let k = i; k <= j; k++) out![k] = { ...out![k], superset: nk, supersetRest: restOfRun(out!, i, j) };
      used.add(nk);
    } else {
      used.add(key);
    }
    i = j + 1;
  }
  return out || slots;
}

/**
 * Нажали значок-связку между слотами i и i+1:
 *  - оба свободны → новая связка из двух;
 *  - один в связке → второй добавляется в неё;
 *  - в разных связках → объединяются;
 *  - в одной связке → разрыв в этом месте (хвост отделяется).
 * Возвращает новый массив слотов.
 */
export function toggleLink<T extends ChainSlot>(slots: T[], i: number): T[] {
  if (i < 0 || i + 1 >= slots.length) return slots;
  const a = slots[i];
  const b = slots[i + 1];
  const ka = (a?.superset || '').trim();
  const kb = (b?.superset || '').trim();
  const out = slots.slice();
  const set = (k: number, key: string | undefined, rest?: number) => {
    const cur = out[k];
    out[k] = key
      ? { ...cur, superset: key, supersetRest: rest ?? (Number(cur.supersetRest) || 0) }
      : { ...cur, superset: undefined, supersetRest: undefined };
  };

  if (ka && ka === kb) {
    // Разрыв внутри связки: левая часть l..i и правая i+1..r.
    let l = i;
    while (l - 1 >= 0 && (out[l - 1]?.superset || '') === ka) l--;
    let r = i + 1;
    while (r + 1 < out.length && (out[r + 1]?.superset || '') === ka) r++;
    const leftLen = i - l + 1;
    const rightLen = r - i;
    const restLeft = restOfRun(out, l, i);
    const restRight = restOfRun(out, i + 1, r);
    if (leftLen >= 2) {
      for (let k = l; k <= i; k++) out[k] = { ...out[k], supersetRest: restLeft };
    } else {
      set(l, undefined);
    }
    if (rightLen >= 2) {
      const nk = newChainKey(out);
      for (let k = i + 1; k <= r; k++) out[k] = { ...out[k], superset: nk, supersetRest: restRight };
    } else {
      set(i + 1, undefined);
    }
    return normalizeChains(out);
  }

  if (ka && !kb) {
    let l = i;
    while (l - 1 >= 0 && (out[l - 1]?.superset || '') === ka) l--;
    const rest = restOfRun(out, l, i);
    for (let k = l; k <= i; k++) out[k] = { ...out[k], supersetRest: rest };
    set(i + 1, ka, rest);
    return normalizeChains(out);
  }

  if (!ka && kb) {
    let r = i + 1;
    while (r + 1 < out.length && (out[r + 1]?.superset || '') === kb) r++;
    const rest = restOfRun(out, i + 1, r);
    for (let k = i + 1; k <= r; k++) out[k] = { ...out[k], supersetRest: rest };
    set(i, kb, rest);
    return normalizeChains(out);
  }

  if (ka && kb && ka !== kb) {
    // Слияние двух связок: id левой остаётся, правая получает его.
    let l = i;
    while (l - 1 >= 0 && (out[l - 1]?.superset || '') === ka) l--;
    let r = i + 1;
    while (r + 1 < out.length && (out[r + 1]?.superset || '') === kb) r++;
    const rest = Math.max(restOfRun(out, l, i), restOfRun(out, i + 1, r));
    for (let k = l; k <= i; k++) out[k] = { ...out[k], supersetRest: rest };
    for (let k = i + 1; k <= r; k++) out[k] = { ...out[k], superset: ka, supersetRest: rest };
    return normalizeChains(out);
  }

  // Оба свободны → новая связка.
  const key = newChainKey(out);
  set(i, key, 0);
  set(i + 1, key, 0);
  return normalizeChains(out);
}

/** Выставить отдых между упражнениями внутри круга для связки слота `index`. */
export function setChainRest<T extends ChainSlot>(slots: T[], index: number, sec: number): T[] {
  const info = dayChains(slots).get(index);
  if (!info) return slots;
  const rest = Math.max(0, Math.min(600, Math.round(sec) || 0));
  const inChain = new Set(info.chain);
  return slots.map((s, k) => (inChain.has(k) ? { ...s, supersetRest: rest } : s));
}

/**
 * Потолок числа сбросов дропсета. Обычно делают 1–3 сброса (чаще два;
 * тройной/четверной — для продвинутых), 5 — с запасом сверху.
 */
export const MAX_DROP_COUNT = 5;

/** Параметры дропсета для показа/расчёта. */
export interface DropsetPlan {
  dropPct: number;
  reps: string;
  count: number;
}

/** Вес после сброса: −dropPct%, округление до 0.5 кг. */
export function dropWeight(weightKg: number, dropPct: number, step = 1): number {
  const k = Math.max(1, step);
  const raw = weightKg * Math.pow(1 - Math.max(0, Math.min(90, dropPct)) / 100, k);
  return Math.round(raw * 2) / 2;
}

/** План-строка дропсета для журнала: «4 × 8–10 + дропсет −20%». */
export function dropsetPlanLine(sets: number, reps: string, d: DropsetPlan | undefined): string {
  const base = `${sets} × ${reps}`;
  if (!d || !d.count) return base;
  return `${base} + дропсет −${d.dropPct}%`;
}

/** Предпросмотр дропсета: «12×80 → 8×64 кг» (со вторым сбросом — цепочкой). */
export function dropsetPreview(reps: string, weightKg: number, d: DropsetPlan): string {
  if (!d.count) return '';
  const repNum = (reps.match(/\d+/) || [reps])[0];
  const base = weightKg > 0 ? `${repNum}×${fmtW(weightKg)}` : repNum;
  const parts = [base];
  for (let k = 1; k <= Math.min(MAX_DROP_COUNT, Math.max(1, d.count)); k++) {
    const w = weightKg > 0 ? dropWeight(weightKg, d.dropPct, k) : 0;
    parts.push(w > 0 ? `${d.reps}×${fmtW(w)}` : d.reps);
  }
  return parts.join(' → ') + (weightKg > 0 ? ' кг' : '');
}

function fmtW(w: number): string {
  return Math.abs(w - Math.round(w)) < 0.05 ? String(Math.round(w)) : w.toFixed(1);
}

/** Пустой ли слот (для совместимости с Slot-типами). */
export type SlotWithChains = Pick<Slot, 'superset' | 'supersetRest' | 'dropset'>;
