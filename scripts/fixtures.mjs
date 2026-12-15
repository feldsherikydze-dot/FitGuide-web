// Проверка арифметики журнала на общем наборе веба и Android.
//
// Набор — testdata/journal-cases.json. Те же цифры проверяет Android
// (JournalStatsTest), поэтому расхождение «Рекордов» с «Дневником» снова
// проскочить не должно. TS-модуль не дублируем: транспилируем настоящий
// src/core/journalStats.ts и гоняем его же.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fixture = JSON.parse(readFileSync(join(root, 'testdata/journal-cases.json'), 'utf8'));

let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  OK   ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}

const near = (a, b) => Math.abs(a - b) <= 0.01;

const source = readFileSync(join(root, 'src/core/journalStats.ts'), 'utf8');
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const mod = await import('data:text/javascript;base64,' + Buffer.from(js, 'utf8').toString('base64'));

function toEntries(c) {
  return c.entries.map((e, i) => ({
    id: e.id || `case-${i}`,
    date: Date.parse(e.date),
    title: e.title || '',
    text: '',
    items: (e.items || []).map(it => ({ ...it })),
    setFacts: (e.setFacts || []).map(f => ({ ...f })),
  }));
}

function toPrs(c) {
  return (c.manual || []).map(m => ({
    name: m.name,
    weight: m.weight,
    reps: m.reps,
    date: Date.parse(m.date),
  }));
}

console.log('\n=== Арифметика журнала: общий набор веба и Android ===');
for (const r of fixture.rm) {
  check(`1ПМ ${r.weight} кг × ${r.reps}`, near(mod.estimateRm(r.weight, r.reps), r.expect),
    `получено ${mod.estimateRm(r.weight, r.reps)}`);
}

for (const c of fixture.cases) {
  const entries = toEntries(c);
  const expected = c.expect;

  (expected.entryTonnage || []).forEach((want, i) => {
    const got = mod.entryTonnage(entries[i]);
    check(`${c.name}: тоннаж записи ${i + 1}`, near(got, want), `получено ${got}, ждали ${want}`);
  });
  (expected.entrySets || []).forEach((want, i) => {
    const got = mod.entrySets(entries[i]);
    check(`${c.name}: подходы записи ${i + 1}`, got === want, `получено ${got}, ждали ${want}`);
  });

  const rows = mod.buildRecords(entries, toPrs(c), () => null);
  const order = expected.order || [];
  check(`${c.name}: строка на упражнение`, rows.length === order.length,
    `получено ${rows.length}, ждали ${order.length}`);
  order.forEach((name, i) => {
    check(`${c.name}: порядок ${i + 1}`, rows[i] && rows[i].exercise === name,
      `получено «${rows[i] && rows[i].exercise}», ждали «${name}»`);
  });

  const records = expected.records || {};
  for (const [name, want] of Object.entries(records)) {
    const row = rows.find(r => r.exercise === name);
    if (!row) {
      check(`${c.name}: ${name}`, false, 'нет строки');
      continue;
    }
    check(`${c.name}: ${name} — тоннаж`, near(row.totalTonnage, want.tonnage),
      `получено ${row.totalTonnage}, ждали ${want.tonnage}`);
    check(`${c.name}: ${name} — подходы`, row.totalSets === want.sets,
      `получено ${row.totalSets}, ждали ${want.sets}`);
    check(`${c.name}: ${name} — лучший вес`, near(row.maxWeight, want.maxWeight) && row.maxReps === want.maxReps,
      `получено ${row.maxWeight}×${row.maxReps}, ждали ${want.maxWeight}×${want.maxReps}`);
    check(`${c.name}: ${name} — 1ПМ`, near(row.best1rm, want.best1rm),
      `получено ${row.best1rm}, ждали ${want.best1rm}`);
    check(`${c.name}: ${name} — дата`, row.bestDate === Date.parse(want.bestDate),
      `получено ${new Date(row.bestDate).toISOString()}, ждали ${want.bestDate}`);
  }
}

console.log(`\n=== Арифметика журнала: ${pass} OK, ${fail} FAIL ===\n`);
process.exit(fail ? 1 : 0);
