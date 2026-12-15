// Проверка фильтра атласа (src/core/anatomyFilter.ts) на мини-наборе.
//
// Фильтр — общий для веба и Android (ExerciseFilter.java): правила
// «пучок + тип + поиск» должны совпадать. Тест гоняет настоящий TS-модуль,
// поэтому правка правила на одной платформе валит этот прогон и Android-тест.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  OK   ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}

const source = readFileSync(join(root, 'src/core/anatomyFilter.ts'), 'utf8');
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const mod = await import('data:text/javascript;base64,' + Buffer.from(js, 'utf8').toString('base64'));

const ex = (id, name, type, subgroup = '', target = '') =>
  ({ id, name, type, subgroup, target, muscleGroup: 'g1' });

const LIST = [
  ex('a', 'Армейский жим штанги', 'базовое', 'front', 'передняя дельта'),
  ex('b', 'Жим гантелей сидя', 'базовое', 'front', 'передняя дельта'),
  ex('c', 'Махи гантелями в стороны', 'изолирующее', 'mid', 'средняя дельта'),
  ex('d', 'Разведения в наклоне', 'изолирующее', 'rear', 'задняя дельта'),
  ex('e', 'Жим в тренажёре Смита', 'базовое', ''),
  ex('f', 'Тяга к подбородку', 'изолирующее', '', 'трапеции'),
];

const ids = list => list.map(x => x.id).join(',');
const run = state => mod.filterAnatomyExercises(LIST, state);

console.log('\n=== Фильтр атласа: пучок + тип + поиск ===');

check('пустой фильтр — весь список', ids(run({})) === 'a,b,c,d,e,f', ids(run({})));

check('поиск по названию', ids(run({ query: 'жим' })) === 'a,b,e', ids(run({ query: 'жим' })));
check('поиск без учёта регистра', ids(run({ query: 'ЖИМ' })) === 'a,b,e', ids(run({ query: 'ЖИМ' })));
check('поиск по целевой мышце', ids(run({ query: 'трапец' })) === 'f', ids(run({ query: 'трапец' })));
check('поиск без совпадений', ids(run({ query: 'штангетка' })) === '', ids(run({ query: 'штангетка' })));

check('пучок front — свои + без пучка', ids(run({ subgroup: 'front' })) === 'a,b,e,f',
  ids(run({ subgroup: 'front' })));
check('пучок mid — свои + без пучка', ids(run({ subgroup: 'mid' })) === 'c,e,f',
  ids(run({ subgroup: 'mid' })));
check('пучок rear — свои + без пучка', ids(run({ subgroup: 'rear' })) === 'd,e,f',
  ids(run({ subgroup: 'rear' })));

check('тип basic', ids(run({ type: 'basic' })) === 'a,b,e', ids(run({ type: 'basic' })));
check('тип isolation', ids(run({ type: 'isolation' })) === 'c,d,f', ids(run({ type: 'isolation' })));

check('пучок + тип', ids(run({ subgroup: 'front', type: 'basic' })) === 'a,b,e',
  ids(run({ subgroup: 'front', type: 'basic' })));
check('пучок + тип без совпадений', ids(run({ subgroup: 'rear', type: 'basic' })) === 'e',
  ids(run({ subgroup: 'rear', type: 'basic' })));
check('поиск + пучок', ids(run({ query: 'жим', subgroup: 'front' })) === 'a,b,e',
  ids(run({ query: 'жим', subgroup: 'front' })));
check('всё вместе', ids(run({ query: 'гантел', subgroup: 'front', type: 'basic' })) === 'b',
  ids(run({ query: 'гантел', subgroup: 'front', type: 'basic' })));

check('пробелы в запросе игнорируются', ids(run({ query: '  жим  ' })) === 'a,b,e',
  ids(run({ query: '  жим  ' })));

console.log(`\n=== Фильтр атласа: ${pass} OK, ${fail} FAIL ===\n`);
process.exit(fail ? 1 : 0);
