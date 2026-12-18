// FitGuide Web — система палитр (порт ThemeManager.java + BaseActivity.tintTree)
//
// Четыре независимых слота цвета — ровно как в Android:
//   (A) Контур    — обводки карточек, чипов, полей; значок внутри кругляшка
//   (B) Ярлыки+кнопки — фон ярлыков, кнопок, полей ввода, мини-плеера
//   (C) Кругляшки — шапка (градиент), кружок под иконкой, выбранные чипы
//   (D) Надписи   — заголовки, текст и значки кнопок, ползунки.
//                   Пока не задан вручную — повторяет контур (A).
//
// Текст НА ярлыке (B) и НА кругляшке (C) — не слот, а авто-контраст к заливке.

import { getJSON, getString, setJSON, KEYS } from './storage';

export const PALETTE_KEYS = ['emerald', 'ocean', 'indigo', 'berry', 'sunset', 'graphite', 'kolizey'] as const;
export type PaletteKey = typeof PALETTE_KEYS[number];

/** Primary-цвета пресетов (совпадают с p_*_primary). */
export const PRIMARY_COLORS = [
  '#12A594', // emerald
  '#2F6FED', // ocean
  '#6C5CE7', // indigo
  '#D81B60', // berry
  '#E8590C', // sunset
  '#495057', // graphite
  '#00953E', // kolizey
];

/** Secondary-цвета пресетов (совпадают с p_*_accent). */
export const SECONDARY_COLORS = [
  '#FF9F1C', // emerald
  '#00B8D9', // ocean
  '#FF6B6B', // indigo
  '#9F45B7', // berry (ночной акцент: #8E24AA на тёмной поверхности даёт 2.3:1)
  '#FFC300', // sunset
  '#20C997', // graphite
  '#F3C20F', // kolizey
];

/** Градиент пресета (p_*_grad_start / p_*_grad_end) — фон bg_banner в Android. */
export const PRESET_GRADIENTS = [
  { from: '#2EB0A1', to: '#0E8476' }, // emerald
  { from: '#4880EF', to: '#2659BE' }, // ocean
  { from: '#7E70EA', to: '#564AB9' }, // indigo
  { from: '#DD3673', to: '#AD164D' }, // berry
  { from: '#EB6D29', to: '#BA470A' }, // sunset
  { from: '#5F656B', to: '#3A4046' }, // graphite
  { from: '#00A546', to: '#007C33' }, // kolizey
];

/** Базовые цвета интерфейса (colors.xml). */
export const BASE = {
  surface: '#FFFFFF',
  background: '#F5F8F6',
  textMain: '#1B1E20',
  textSecondary: '#6E767B',
  stroke: '#D8E4DC',
  outline: '#BFCFC4',
  surfaceVariant: '#EDF4EF',
  warning: '#C0392B',
  white: '#FFFFFF',
};

export type SlotName = 'outline' | 'labelsButtons' | 'circleIcons' | 'labelsText';

export interface PaletteState {
  /** Версия схемы: старые сохранённые палитры сбрасываются к дефолту Android. */
  v?: number;
  primary: number;
  secondary: number;
  /** Индекс пресета для слота. labelsText: null = наследует контур (A). */
  slots: { outline: number; labelsButtons: number; circleIcons: number; labelsText: number | null };
  /** Свой RGB тёмной темы (null = выключен). */
  custom: Record<SlotName, string | null>;
  /**
   * Свои цвета светлой темы — как ключи *_light в Android ThemeManager.
   * undefined — светлая тема наследует тёмную (A/C/D) или берёт белые окна (B).
   */
  customLight: Partial<Record<SlotName, string | null>>;
}

/** Версия схемы палитры. 2 — точные дефолты Android 1.18 (SplashActivity.java). */
const PALETTE_SCHEMA = 2;

const DEFAULT_PALETTE: PaletteState = {
  v: PALETTE_SCHEMA,
  primary: 0,
  secondary: 0,
  slots: { outline: 0, labelsButtons: 0, circleIcons: 0, labelsText: null },
  /**
   * Дефолт чистого запуска ровно как в SplashActivity.java:
   *   A (контур)        = rgb(255, 0, 91)  = #FF005B
   *   B (ярлыки+кнопки) = rgb(0, 0, 0)     = #000000
   *   C (кругляшки)     = rgb(143, 255, 0) = #8FFF00
   *   D (надписи)       = не задан вручную, повторяет A (в UI — карандаш).
   */
  custom: {
    outline: '#FF005B',
    labelsButtons: '#000000',
    circleIcons: '#8FFF00',
    labelsText: null,
  },
  // Светлая тема по умолчанию ничего не переопределяет: окна белые,
  // надписи тёмные (авто-контраст), контур и кругляшки — как в тёмной.
  customLight: {},
};

let state: PaletteState = loadPalette();
const listeners = new Set<() => void>();

function loadPalette(): PaletteState {
  const raw = getJSON<Partial<PaletteState>>(KEYS.PALETTE, {});
  // Старая схема (без v:2) могла хранить цвета других пресетов — сбрасываем
  // к дефолту Android, иначе пользователь видит «палитру не как в APK».
  if (raw.v !== PALETTE_SCHEMA) return { ...DEFAULT_PALETTE };
  return {
    ...DEFAULT_PALETTE,
    ...raw,
    slots: { ...DEFAULT_PALETTE.slots, ...(raw.slots || {}) },
    custom: { ...DEFAULT_PALETTE.custom, ...(raw.custom || {}) },
    customLight: { ...(raw.customLight || {}) },
  };
}

/**
 * Тема, для которой сейчас считаются цвета: явный data-theme, иначе системная.
 * Как isLightTheme() в Android — palette.ts не зависит от стора, чтобы не
 * получилось циклического импорта.
 */
export function activeTheme(): 'light' | 'dark' {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.dataset.theme;
    if (attr === 'light' || attr === 'dark') return attr;
    if (typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  }
  return 'dark';
}

export function getPalette(): PaletteState {
  return state;
}

export function subscribePalette(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function commit(next: PaletteState) {
  state = next;
  setJSON(KEYS.PALETTE, next);
  listeners.forEach(fn => fn());
}

export function setSlotPalette(slot: SlotName, index: number | null) {
  commit({ ...state, slots: { ...state.slots, [slot]: index } });
}

export function setSlotCustom(slot: SlotName, rgb: string | null) {
  // Цвет пишем в слот текущей темы: смена цвета в светлой не ломает тёмную
  // (в Android это ключи с суффиксом _light).
  if (activeTheme() === 'light') {
    commit({ ...state, customLight: { ...state.customLight, [slot]: rgb } });
  } else {
    commit({ ...state, custom: { ...state.custom, [slot]: rgb } });
  }
}

/** Свой цвет слота с учётом темы — для экрана палитры (как getCustom* в Android). */
export function getSlotCustom(slot: SlotName): string | null {
  if (activeTheme() === 'light') {
    const light = state.customLight[slot];
    if (light !== undefined) return light;
    // (B) в светлой теме белые окна не наследуют «чёрный» тёмной темы.
    if (slot === 'labelsButtons') return null;
  }
  return state.custom[slot];
}

export function resetPalette() {
  commit({ ...DEFAULT_PALETTE, customLight: {} });
}

/** Сообщить подписчикам, что сменилась тема: цвета слотов считаются заново. */
export function notifyPaletteListeners() {
  listeners.forEach(fn => fn());
}

/** Затемнение цвета как darken() в Android (factor 0.82). */
export function darken(hex: string, factor = 0.82): string {
  const h = hex.replace('#', '');
  if (h.length < 6) return hex;
  const r = Math.min(255, Math.round(parseInt(h.slice(0, 2), 16) * factor));
  const g = Math.min(255, Math.round(parseInt(h.slice(2, 4), 16) * factor));
  const b = Math.min(255, Math.round(parseInt(h.slice(4, 6), 16) * factor));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

/**
 * Цвет слота: свой RGB, если задан, иначе цвет пресета.
 *
 * Светлая тема повторяет ThemeManager.ensureCache(): окна (B) белые и не
 * наследуют тёмный кастом, надписи (D) — авто-контраст к окнам. Иначе
 * получалась «светлая тема» с чёрными карточками и лаймовым текстом.
 */
function rawSlotColor(slot: SlotName): string {
  const light = activeTheme() === 'light';
  const custom = getSlotCustom(slot);
  if (custom) return custom;
  switch (slot) {
    case 'outline':
      return SECONDARY_COLORS[state.slots.outline] ?? SECONDARY_COLORS[0];
    case 'labelsButtons':
      if (light) return '#FFFFFF';
      return PRIMARY_COLORS[state.slots.labelsButtons] ?? PRIMARY_COLORS[0];
    case 'circleIcons':
      return PRIMARY_COLORS[state.slots.circleIcons] ?? PRIMARY_COLORS[0];
    case 'labelsText': {
      // В светлой теме надписи контрастны белым окнам, а не повторяют контур.
      if (light) return contrastOn(rawSlotColor('labelsButtons'));
      // (D) по умолчанию повторяет контур (A), как cacheText в ThemeManager.
      const idx = state.slots.labelsText;
      if (idx === null) return rawSlotColor('outline');
      return SECONDARY_COLORS[idx] ?? SECONDARY_COLORS[0];
    }
  }
}

/** Вид 2.0 включён? (тот же ключ, что в core/visual2.ts — без циклического импорта) */
function v2On(): boolean {
  try {
    return getString('visual2', '0') === '1';
  } catch {
    return false;
  }
}

/**
 * Цвет слота для отрисовки. Под видом 2.0 окна (B) и надписи (D) — это
 * поверхности и текст вида 2.0 (градиентные карточки, белые/тёмные буквы),
 * а контур (A) и кругляшки (C) остаются из палитры владельца.
 */
export function slotColor(slot: SlotName): string {
  if (v2On()) {
    const light = activeTheme() === 'light';
    if (slot === 'labelsButtons') return light ? '#ffffff' : '#14181a';
    if (slot === 'labelsText') return light ? '#12171a' : '#f1f4f3';
  }
  return rawSlotColor(slot);
}

/** Настоящие цвета палитры (для экрана палитры — свотчи и пикер). */
export function paletteSlotColor(slot: SlotName): string {
  return rawSlotColor(slot);
}

/** Градиент круга под иконкой: C → darken(C, 0.82), как applyGradient(). */
export function circleGradient(): { from: string; to: string } {
  const c = slotColor('circleIcons');
  return { from: c, to: darken(c) };
}

/** Градиент шапки — тот же, что у кругляшков (C), как tintHeader(). */
export function topBarGradient(): { from: string; to: string } {
  return circleGradient();
}

/** Primary пресета в тёмной теме (values-night/palette_colors.xml). */
export const PRESET_PRIMARY_DARK = [
  '#4DBCAF', '#6393F2', '#9185ED', '#E25488', '#EE8349', '#777C81', '#00953E',
];

/** appSurfaceTint — подложка bg_result: светлая и тёмная (values-night). */
export const PRESET_TINTS = [
  '#E3F4F2', '#E6EEFD', '#EDEBFC', '#FAE4EC', '#FCEBE2', '#E9EAEB', '#E3F4E9',
];
export const PRESET_TINTS_DARK = [
  '#12332E', '#18283F', '#24243E', '#3A1723', '#3D2312', '#1D2221', '#0F2A18',
];

/**
 * Градиент bg_banner — из пресета темы (appGradientStart/End), а не из (C):
 * в Android ThemeManager.themeRes() берёт оверлей по индексу Primary-палитры,
 * поэтому кастомные A/B/C/D этот фон не меняют.
 */
export function presetGradient(): { from: string; to: string } {
  return PRESET_GRADIENTS[state.primary] ?? PRESET_GRADIENTS[0];
}

/** Контрастный цвет текста на заливке (как ThemeManager.contrastOn). */
export function contrastOn(hex: string): string {
  if (hex.replace('#', '').length < 6) return '#000000';
  // Не «на глаз», а максимальный контраст по WCAG: на средней бирюзе,
  // оранжевом и зелёном белый даёт ~3:1, а чёрный — ~5:1.
  return contrastRatio('#000000', hex) >= contrastRatio('#FFFFFF', hex)
    ? '#000000' : '#FFFFFF';
}

/** Яркость по WCAG (как ThemeManager.relativeLuminance). */
function wcagLum(hex: string): number {
  const h = hex.replace('#', '');
  const p = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
}

/**
 * Читаемый текст поверх градиентного баннера (bg_banner). textMain и
 * preset-primary рассчитаны на фон приложения: на бирюзовой карточке
 * «Дозировка» и «Рекомендуемые варианты» сливались с фоном. Берём середину
 * градиента и порог 0.179 — точку равного контраста чёрного и белого (WCAG).
 */
export function onGradient(): string {
  const g = presetGradient();
  const pa = parseInt(g.from.slice(1), 16);
  const pb = parseInt(g.to.slice(1), 16);
  const mid = '#' + [
    Math.round((((pa >> 16) & 255) + ((pb >> 16) & 255)) / 2),
    Math.round((((pa >> 8) & 255) + ((pb >> 8) & 255)) / 2),
    Math.round(((pa & 255) + (pb & 255)) / 2),
  ].map(v => v.toString(16).padStart(2, '0')).join('');
  return wcagLum(mid) > 0.179 ? '#111111' : '#FFFFFF';
}

/** Коэффициент контраста двух цветов (1..21), как ThemeManager.contrastRatio. */
export function contrastRatio(a: string, b: string): number {
  const la = wcagLum(a);
  const lb = wcagLum(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/** Смешение двух цветов: t=0 — a, t=1 — b. */
export function blend(a: string, b: string, t: number): string {
  const ha = a.replace('#', '');
  const hb = b.replace('#', '');
  if (ha.length < 6 || hb.length < 6) return a;
  const k = Math.max(0, Math.min(1, t));
  const ch = (i: number) => Math.round(
    parseInt(ha.slice(i, i + 2), 16) * (1 - k) + parseInt(hb.slice(i, i + 2), 16) * k,
  );
  return `#${[0, 2, 4].map(i => ch(i).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Читаемый вариант палитрового цвета на фоне: сохраняет оттенок, подмешивая
 * чёрный/белый, пока не наберётся контраст (readableOn в Android). Без него
 * лаймовый акцент (C) исчезал на белой карточке светлой темы.
 */
export function readableOn(fg: string, bg: string, minRatio = 4.5): string {
  if (contrastRatio(fg, bg) >= minRatio) return fg;
  const target = contrastOn(bg);
  for (let step = 1; step <= 10; step++) {
    const mixed = blend(fg, target, step / 10);
    if (contrastRatio(mixed, bg) >= minRatio) return mixed;
  }
  return target;
}

/** Тот же цвет с прозрачностью (withAlpha в Android). */
export function withAlpha(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  if (h.length < 6) return hex;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
