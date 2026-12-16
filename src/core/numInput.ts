// Единые правила ввода чисел в полях тренировки (веб-сторона).
//
// Зеркало Android NumRules.java — список тест-кейсов общий:
// scripts/numinput-test.mjs и app/src/test/.../NumRulesTest.java.
//
// Правила:
//  - пустое поле — пустое, не 0: пустое/недописанное значение не уходит в состояние;
//  - запятая и точка равнозначны при чтении числа;
//  - целые (повторы, подходы, уровень) — только цифры;
//  - ведущие нули отбрасываются: «05» → «5», «000» → «0»;
//  - минус допустим только первым символом и режется границей снизу;
//  - «,5» превращается в «0,5», лишние разделители отбрасываются;
//  - шаг веса 0.5 кг: 12,3 → 12,5.

export const MAX_WEIGHT_KG = 500;
export const MAX_SPEED_KMH = 40;
export const MAX_GRADE_PCT = 20;
export const MAX_RESISTANCE = 10;
export const MAX_SETS = 20;
export const MAX_REPS = 120;

export type NumKind = 'decimal' | 'int';

/** Только допустимые символы для поля: цифры, один разделитель (дробное), минус в начале. */
export function cleanNumInput(raw: string, kind: NumKind): string {
  const integer = kind === 'int';
  let s = raw.replace(integer ? /[^0-9-]/g : /[^0-9.,-]/g, '');
  const neg = s.startsWith('-');
  s = s.replace(/-/g, '');
  if (integer) {
    s = s.replace(/^0+(?=\d)/, '');
    return (neg ? '-' : '') + s;
  }
  const i = s.search(/[.,]/);
  if (i >= 0) {
    s = s.slice(0, i + 1) + s.slice(i + 1).replace(/[.,]/g, '');
  }
  // Начали с разделителя — показываем «0,»: иначе дробь выглядит как «,5».
  if (/^[.,]/.test(s)) s = '0' + s;
  s = s.replace(/^0+(?=\d)/, '');
  return (neg ? '-' : '') + s;
}

/** Число из строки поля; пустое/недописанное («-», «7,» ждёт продолжения, «.») → NaN. */
export function parseNumInput(raw: string, kind: NumKind): number {
  const s = raw.trim();
  if (!s) return NaN;
  if (kind === 'int') {
    if (!/^-?\d+$/.test(s)) return NaN;
    const v = parseInt(s, 10);
    return Number.isFinite(v) ? v : NaN;
  }
  if (!/^-?\d+[.,]?\d*$/.test(s)) return NaN;
  const v = parseFloat(s.replace(',', '.'));
  return Number.isFinite(v) ? v : NaN;
}

/** Границы поля: снизу min, сверху max (если задан). */
export function clampNum(n: number, min = 0, max?: number): number {
  return Math.max(min, max === undefined ? n : Math.min(max, n));
}

/** Шаг веса 0.5 кг: 12,3 → 12,5; 7,25 → 7,5. */
export function roundKg(v: number): number {
  return Math.round(v * 2) / 2;
}

/** Строка поля после нормализации (без лишних нулей и хвоста вроде «7,»). */
export function formatNumInput(n: number, kind: NumKind): string {
  if (!Number.isFinite(n)) return '';
  if (kind === 'int') return String(Math.round(n));
  const r = Math.round(n * 10) / 10;
  return String(r);
}
