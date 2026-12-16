// Правила ввода чисел (веб): src/core/numInput.ts.
// Общий список тест-кейсов с Android: app/src/test/.../NumRulesTest.java.
// Запуск: node scripts/numinput-test.mjs
import {
  cleanNumInput, parseNumInput, clampNum, roundKg, formatNumInput,
  MAX_GRADE_PCT, MAX_REPS, MAX_RESISTANCE, MAX_SETS, MAX_SPEED_KMH, MAX_WEIGHT_KG,
} from '../src/core/numInput.ts';

let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  OK   ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}
const isNaN = v => typeof v === 'number' && Number.isNaN(v);

console.log('\n=== Правила ввода чисел (numInput) ===');
// --- очистка при вводе
check("clean('') = ''", cleanNumInput('', 'decimal') === '');
check("clean('0') = '0'", cleanNumInput('0', 'decimal') === '0');
check("clean('05') = '5'", cleanNumInput('05', 'decimal') === '5');
check("clean('000') = '0'", cleanNumInput('000', 'decimal') === '0');
check("clean('00.5') = '0.5'", cleanNumInput('00.5', 'decimal') === '0.5');
check("clean('7,5') = '7,5'", cleanNumInput('7,5', 'decimal') === '7,5');
check("clean('7.5') = '7.5'", cleanNumInput('7.5', 'decimal') === '7.5');
check("clean('-1') = '-1'", cleanNumInput('-1', 'decimal') === '-1');
check("clean(',5') = '0,5'", cleanNumInput(',5', 'decimal') === '0,5');
check("clean('-.5') = '-0.5'", cleanNumInput('-.5', 'decimal') === '-0.5');
check("clean('7.5.2') = '7.52'", cleanNumInput('7.5.2', 'decimal') === '7.52');
check("clean('12abc3') = '123'", cleanNumInput('12abc3', 'decimal') === '123');
check("clean('999') = '999'", cleanNumInput('999', 'decimal') === '999');
check("clean int('05') = '5'", cleanNumInput('05', 'int') === '5');
check("clean int('7,5') = '75'", cleanNumInput('7,5', 'int') === '75');
check("clean int('-1') = '-1'", cleanNumInput('-1', 'int') === '-1');

// --- разбор: пустое — не 0
check("parse('') = NaN", isNaN(parseNumInput('', 'decimal')));
check("parse('-') = NaN", isNaN(parseNumInput('-', 'decimal')));
check("parse('.') = NaN", isNaN(parseNumInput('.', 'decimal')));
check("parse(',') = NaN", isNaN(parseNumInput(',', 'decimal')));
check("parse('0') = 0", parseNumInput('0', 'decimal') === 0);
check("parse('05') = 5", parseNumInput('05', 'decimal') === 5);
check("parse('7,5') = 7.5", parseNumInput('7,5', 'decimal') === 7.5);
check("parse('7.5') = 7.5", parseNumInput('7.5', 'decimal') === 7.5);
check("parse('7,') = 7", parseNumInput('7,', 'decimal') === 7);
check("parse('-1') = -1", parseNumInput('-1', 'decimal') === -1);
check("parse('999') = 999", parseNumInput('999', 'decimal') === 999);
check("parse int('05') = 5", parseNumInput('05', 'int') === 5);
check("parse int('7.5') = NaN", isNaN(parseNumInput('7.5', 'int')));

// --- границы: минус и 999 режутся потолком поля
check('clamp(-1, 0) = 0', clampNum(-1, 0) === 0);
check('clamp(999, 0, 20) = 20', clampNum(999, 0, MAX_SETS) === 20);
check('clamp(25, 1, 20) = 20', clampNum(25, 1, MAX_SETS) === 20);
check('clamp(999, 0, 500) = 500', clampNum(999, 0, MAX_WEIGHT_KG) === 500);
check('clamp(99, 0, 40) = 40', clampNum(99, 0, MAX_SPEED_KMH) === 40);
check('clamp(99, 0, 20) = 20', clampNum(99, 0, MAX_GRADE_PCT) === 20);
check('clamp(99, 0, 10) = 10', clampNum(99, 0, MAX_RESISTANCE) === 10);
check('clamp(999, 1, 120) = 120 (повторы)', clampNum(999, 1, MAX_REPS) === 120);
check('clamp(0, 1, 120) = 1 (повторы)', clampNum(0, 1, MAX_REPS) === 1);

// --- таблица кейсов «пусто, 0, 05, 7,5, 7.5, -1, 999» по полям тренировки
// (общий список с Android NumRulesTest)
const fieldTable = [
  // [поле, тип, raw, min, max, step, ожидание]
  ['подходы', 'int', '', 1, MAX_SETS, 0, NaN],
  ['подходы', 'int', '0', 1, MAX_SETS, 0, 1],
  ['подходы', 'int', '05', 1, MAX_SETS, 0, 5],
  ['подходы', 'int', '7,5', 1, MAX_SETS, 0, NaN],
  ['подходы', 'int', '-1', 1, MAX_SETS, 0, 1],
  ['подходы', 'int', '999', 1, MAX_SETS, 0, 20],
  ['повторы', 'int', '', 1, MAX_REPS, 0, NaN],
  ['повторы', 'int', '0', 1, MAX_REPS, 0, 1],
  ['повторы', 'int', '05', 1, MAX_REPS, 0, 5],
  ['повторы', 'int', '-1', 1, MAX_REPS, 0, 1],
  ['повторы', 'int', '999', 1, MAX_REPS, 0, 120],
  ['вес', 'decimal', '', 0, MAX_WEIGHT_KG, 0.5, NaN],
  ['вес', 'decimal', '0', 0, MAX_WEIGHT_KG, 0.5, 0],
  ['вес', 'decimal', '05', 0, MAX_WEIGHT_KG, 0.5, 5],
  ['вес', 'decimal', '7,5', 0, MAX_WEIGHT_KG, 0.5, 7.5],
  ['вес', 'decimal', '7.5', 0, MAX_WEIGHT_KG, 0.5, 7.5],
  ['вес', 'decimal', '-1', 0, MAX_WEIGHT_KG, 0.5, 0],
  ['вес', 'decimal', '999', 0, MAX_WEIGHT_KG, 0.5, 500],
  ['скорость', 'decimal', '', 0, MAX_SPEED_KMH, 0, NaN],
  ['скорость', 'decimal', '0', 0, MAX_SPEED_KMH, 0, 0],
  ['скорость', 'decimal', '05', 0, MAX_SPEED_KMH, 0, 5],
  ['скорость', 'decimal', '7,5', 0, MAX_SPEED_KMH, 0, 7.5],
  ['скорость', 'decimal', '7.5', 0, MAX_SPEED_KMH, 0, 7.5],
  ['скорость', 'decimal', '-1', 0, MAX_SPEED_KMH, 0, 0],
  ['скорость', 'decimal', '999', 0, MAX_SPEED_KMH, 0, 40],
];
for (const [field, kind, raw, min, max, step, want] of fieldTable) {
  const n = parseNumInput(raw, kind);
  const got = Number.isNaN(n) ? NaN : clampNum(step ? Math.round(n / step) * step : n, min, max);
  const ok = Number.isNaN(want) ? Number.isNaN(got) : got === want;
  check(`${field}: '${raw}' → ${want}`, ok, `(получили ${got})`);
}

// --- шаг веса 0.5 кг
check('roundKg(12.3) = 12.5', roundKg(12.3) === 12.5);
check('roundKg(12.2) = 12', roundKg(12.2) === 12);
check('roundKg(7.25) = 7.5', roundKg(7.25) === 7.5);
check('roundKg(0) = 0', roundKg(0) === 0);

// --- нормализация строки после ухода из поля
check("format(7.5) = '7.5'", formatNumInput(7.5, 'decimal') === '7.5');
check("format(5) = '5'", formatNumInput(5, 'decimal') === '5');
check("format int(5.4) = '5'", formatNumInput(5.4, 'int') === '5');

console.log(`\nИтого: ${pass} OK, ${fail} FAIL`);
if (fail > 0) process.exit(1);
