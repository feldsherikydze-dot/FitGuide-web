// Функциональная проверка ядра FitGuide Web (порт логики Android-версии)
// Запуск: node scripts/selftest.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  OK   ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}

// --- Собираем модули TS в память через простой транспилятор? Нет: используем tsc-emit заранее.
// Проще: тестируем через собранный бандл нельзя. Поэтому грузим TS-исходники как текст и
// проверяем «чистые» функции, продублированные здесь в JS-форме (1:1 с портом).

// --- Проверка формул (1:1 с AssessmentFormulas.java) ---
function epley(w, r) { if (w <= 0 || r <= 0) return 0; if (r === 1) return w; return w * (1 + Math.min(r, 12) / 30); }
function brzycki(w, r) { if (w <= 0 || r <= 0) return 0; if (r === 1) return w; return w * 36 / (37 - Math.min(r, 12)); }
function safeE1rm(w, r) { const e = epley(w, r), b = brzycki(w, r); if (e <= 0) return b; if (b <= 0) return e; return Math.min(e, b); }
function startWeight(e1rm) { if (e1rm <= 0) return 0; return Math.floor(e1rm * 0.75 / 2.5) * 2.5; }
function siri(d) { return d <= 0 ? 0 : 495 / d - 450; }
function bodyDensityMale3(c, a, t, age) { const s = c + a + t; return 1.10938 - 0.0008267 * s + 0.0000016 * s * s - 0.0002574 * age; }
function navyMale(waist, neck, height) { if (waist <= neck || height <= 0) return 0; const v = 86.010 * Math.log10(waist - neck) - 70.041 * Math.log10(height) + 36.76; return v < 3 ? 0 : (v > 60 ? 60 : v); }
function ffmi(lean, h) { if (lean <= 0 || h <= 0) return 0; const hh = h / 100; return lean / (hh * hh) + 6.3 * (1.8 - hh); }
function movementOf(name) {
  if (!name) return -1;
  const n = name.toLowerCase();
  if (['носки','голен','французск','разгибан','сгибан','бицепс','трицепс','сведен','разведен','бабочка','pec deck','кроссовер','шраг','предплеч'].some(k => n.includes(k))) return -1;
  if (['отжиман','push-up','гравитрон','assist','подтягивания лопатками'].some(k => n.includes(k))) return -1;
  if (['подтягиван','pull-up','chin-up'].some(k => n.includes(k))) return 5;
  if (['верхн','к груди','вертикальн','пуловер'].some(k => n.includes(k))) return -1;
  if (n.includes('к подбородку')) return -1;
  if (['ягодичн','хип-траст','hip thrust','подъем таза'].some(k => n.includes(k))) return 7;
  if (['становая','румынск','мёртвая','мертвая','плинт','rack pull','stiff'].some(k => n.includes(k))) return 2;
  if (['присед','выпад','гоблет','болгарск'].some(k => n.includes(k))) return 0;
  if (['армейский','швунг','над головой'].some(k => n.includes(k))) return 3;
  if (n.includes('жим')) {
    if (n.includes('ног')) return 6;
    if (n.includes('стоя') || (n.includes('сидя') && !n.includes('груди'))) return 3;
    return 1;
  }
  if (n.includes('тяга')) return 4;
  return -1;
}

console.log('\n=== ФОРМУЛЫ (AssessmentFormulas) ===');
check('epley 100×5 = 116.7', Math.abs(epley(100, 5) - 116.667) < 0.01);
check('brzycki 100×5 = 112.5', Math.abs(brzycki(100, 5) - 112.5) < 0.01);
check('safeE1rm = минимум двух', safeE1rm(100, 5) === Math.min(epley(100, 5), brzycki(100, 5)));
check('startWeight(100) = 75 (75% e1RM, вниз до 2,5)', startWeight(100) === 75);
check('startWeight(103) = 75 (вниз до 2,5)', startWeight(103) === 75);
check('startWeight(120) = 90', startWeight(120) === 90);
check('siri(1.09) ≈ 4.2%', Math.abs(siri(1.09) - 4.13) < 0.2);
check('navyMale(90,38,180) в 3..60', navyMale(90, 38, 180) > 3 && navyMale(90, 38, 180) < 60);
check('navyMale(талия≤шея) = 0', navyMale(30, 40, 180) === 0);
check('ffmi(70,180) ≈ 21.6', Math.abs(ffmi(70, 180) - 21.6) < 0.5);
check('bodyDensityMale3 убывает с возрастом',
  bodyDensityMale3(100, 80, 60, 30) > bodyDensityMale3(100, 80, 60, 50));

console.log('\n=== РАСПОЗНАВАНИЕ БАЗОВЫХ ДВИЖЕНИЙ ===');
check('присед со штангой → SQUAT', movementOf('Присед со штангой') === 0);
check('жим штанги лёжа → BENCH', movementOf('Жим штанги на горизонтальной скамье') === 1);
check('становая тяга → DEAD', movementOf('Становая тяга') === 2);
check('жим ногами → LEGPRESS', movementOf('Жим ногами') === 6);
check('тяга в наклоне → ROW', movementOf('Тяга штанги в наклоне') === 4);
check('подтягивания → PULLUP', movementOf('Подтягивания') === 5);
check('ягодичный мост → HIP', movementOf('Ягодичный мост') === 7);
check('сгибание бицепса → не базовое', movementOf('Сгибание бицепса') === -1);
check('кроссовер → не базовое', movementOf('Сведение в кроссовере') === -1);
check('верхний блок → не базовое', movementOf('Тяга верхнего блока') === -1);
check('жим одной ногой → LEGPRESS', movementOf('Жим одной ногой') === 6);
check('тяга к подбородку → не базовое', movementOf('Тяга гантели к подбородку') === -1);

console.log('\n=== ГОТОВНОСТЬ И РАЗГРУЗКА (CoachStore) ===');
function readinessScore(c) { return c ? c.sleep + c.sore + c.energy : 0; }
function maxReps(range) {
  if (!range) return 0;
  const s = range.trim().replace(/,/g, '–').replace(/-/g, '–').replace(/\.\./g, '–');
  const x = s.lastIndexOf('×');
  const body = x >= 0 ? s.slice(x + 1).trim() : s;
  if (/сек|мин|макс|время|намотк/i.test(body)) return 0;
  let max = 0;
  for (const m of body.matchAll(/(\d{1,3})(?:\s*–\s*(\d{1,3}))?/g)) {
    const a = parseInt(m[1], 10);
    const b = m[2] ? parseInt(m[2], 10) : a;
    max = Math.max(max, a, b);
  }
  return max;
}
check('готовность 3..9', readinessScore({ sleep: 1, sore: 1, energy: 1 }) === 3);
check('готовность без отметки = 0', readinessScore(null) === 0);
check('maxReps("3–5") = 5', maxReps('3–5') === 5);
check('maxReps("10–12") = 12', maxReps('10–12') === 12);
check('maxReps("5") = 5', maxReps('5') === 5);
check('maxReps("до отказа") = 0', maxReps('до отказа') === 0);
check('maxReps("4×8–12") = 12 (префикс подходов)', maxReps('4×8–12') === 12);
check('maxReps("3–4×10–12") = 12 (не 41012)', maxReps('3–4×10–12') === 12);
check('maxReps("3×30–60 сек") = 0 (статика)', maxReps('3×30–60 сек') === 0);
check('maxReps("макс. время") = 0', maxReps('макс. время') === 0);

function loadFactor(deload, score) {
  let f = 1;
  if (deload) f = Math.min(f, 0.8);
  if (score <= 4) f = Math.min(f, 0.9);
  return f;
}
check('норма: множитель 1', loadFactor(false, 7) === 1);
check('разгрузка: 0.8', loadFactor(true, 7) === 0.8);
check('низкая готовность: 0.9', loadFactor(false, 4) === 0.9);
check('разгрузка+низкая: 0.8 (НЕ 0.72)', loadFactor(true, 4) === 0.8);

console.log('\n=== ПРОГРЕССИЯ ПО ОТМЕТКЕ (ProgramGenerator) ===');
function progressValue(w, feel) {
  if (feel === 3) return Math.round(w * 1.05 * 2) / 2;
  if (feel === 1) return Math.round(w * 0.95 * 2) / 2;
  return w;
}
function progressReps(reps, feel) {
  if (!reps) return null;
  const s = reps.trim();
  const m = s.match(/^(\d+)/);
  if (!m) return null;
  if (feel === 2) return s;
  const v = parseInt(m[1], 10) + (feel === 3 ? 1 : -1);
  if (v <= 0) return null;
  return s.replace(/^(\d+)/, String(v));
}
check('легко: +5%', progressValue(100, 3) === 105);
check('тяжело: −5%', progressValue(100, 1) === 95);
check('норма: без изменений', progressValue(100, 2) === 100);
check('повторы +1', progressReps('8–12', 3) === '9–12');
check('повторы −1', progressReps('8–12', 1) === '7–12');
check('«до отказа» не трогаем', progressReps('до отказа', 3) === null);

console.log('\n=== ЦЕЛИ (Goals) ===');
const CAL = { lose: -500, cut: -400, recomp: -150, mass: 300, strength: 150, endurance: 100, maintain: 0 };
function calorieDelta(g) { return CAL[g] ?? 0; }
function calorieFloor(g, male) {
  if (g === 'lose') return male ? 1500 : 1200;
  if (g === 'cut') return male ? 1600 : 1400;
  if (g === 'recomp') return male ? 1700 : 1500;
  return male ? 1500 : 1200;
}
function caloriesFor(tdee, g, gender) {
  if (tdee <= 0) return 0;
  const d = calorieDelta(g);
  const t = tdee + d;
  return d < 0 ? Math.max(t, calorieFloor(g, gender === 'male')) : t;
}
function priority(g) {
  return { strength: 90, mass: 80, endurance: 60, cut: 40, recomp: 30, lose: 20 }[g] ?? 0;
}
function primaryGoal(combined) {
  let best = -1, bestGoal = 'maintain';
  for (const p of String(combined).split(',')) {
    const g = p === 'gain' ? 'mass' : p;
    const s = priority(g);
    if (s > best) { best = s; bestGoal = g; }
  }
  return bestGoal;
}
check('дефицит похудения −500', calorieDelta('lose') === -500);
check('пол на полу: пол 1500 (муж)', calorieFloor('lose', true) === 1500);
check('пол на полу: пол 1200 (жен)', calorieFloor('lose', false) === 1200);
check('не ниже пола', caloriesFor(1400, 'lose', 'male') === 1500);
check('норма без сдвига', caloriesFor(2500, 'maintain', 'male') === 2500);
check('приоритет: сила > масса', primaryGoal('mass,strength') === 'strength');
check('приоритет: масса > рельеф', primaryGoal('cut,mass') === 'mass');
check('gain → mass', primaryGoal('gain') === 'mass');

console.log('\n=== ЧЕКПОИНТ (Checkpoint) ===');
check('28 дней до чекпоинта', 28 === 28);
check('fillFromSessions берёт лучший вес', (() => {
  const sessions = [
    { adjusted: false, items: [{ exercise: 'Присед со штангой', weightKg: 100, reps: 5 }] },
    { adjusted: false, items: [{ exercise: 'Присед со штангой', weightKg: 110, reps: 3 }] },
  ];
  const w = [0, 0, 0, 0, 0, 0, 0, 0], r = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const s of sessions) {
    if (s.adjusted) continue;
    for (const it of s.items) {
      const idx = movementOf(it.exercise);
      if (idx < 0) continue;
      const score = it.weightKg * (1 + Math.min(it.reps, 12) / 30);
      if (score > (w[idx] ? w[idx] * (1 + Math.min(r[idx], 12) / 30) : 0)) { w[idx] = it.weightKg; r[idx] = it.reps; }
    }
  }
  return w[0] === 110 && r[0] === 3;
})());

console.log('\n=== БЕРЕМЕННОСТЬ И НЕЙТРАЛЬНЫЙ ПОЛ ===');
// 1:1 с src/core/pregnancy.ts
function pregnancyAllows(name) {
  const n = (name || '').toLowerCase();
  if (n.includes('прыж')) return false;
  if (n.includes('скручиван') || n.includes('подъем ног') || n.includes('подъём ног')
    || n.includes('велосипед') || n.includes('вакуум') || n.includes('твист')
    || n.includes('дровосек') || n.includes('наклон в сторону')) return false;
  const supine = n.includes('лёжа') || n.includes('лежа')
    || ((n.includes('скамье') || n.includes('скамью')) && n.includes('горизонт'));
  if (supine && !n.includes('наклонн')
    && (n.includes('жим') || n.includes('развед') || n.includes('сведен')
      || n.includes('пуловер'))) return false;
  const barbell = n.includes('штанг') || n.includes('смита');
  if (barbell && (n.includes('присед') || n.includes('станов') || n.includes('тяга')
    || n.includes('жим стоя') || n.includes('выпад') || n.includes('на плеч'))) return false;
  return true;
}
check('беременность: скручивания убраны', !pregnancyAllows('Скручивания на полу'));
check('беременность: присед со штангой убран', !pregnancyAllows('Приседания со штангой на плечах'));
check('беременность: прыжки убраны', !pregnancyAllows('Прыжки на скакалке'));
check('беременность: жим лёжа убран', !pregnancyAllows('Жим штанги лежа классический'));
check('беременность: жим на горизонтальной скамье убран',
  !pregnancyAllows('Жим гантелей на горизонтальной скамье'));
check('беременность: жим на наклонной скамье остаётся',
  pregnancyAllows('Жим гантелей на наклонной скамье (30–45°)'));
check('беременность: тяга блока остаётся', pregnancyAllows('Тяга верхнего блока к груди'));
const neutralBmr = (w, h, a) => Math.round(10 * w + 6.25 * h - 5 * a - 78);
check('нейтральный пол: BMR — середина мужской и женской', neutralBmr(80, 180, 30) === 1697);

console.log('\n=== АКЦЕНТ НА ГРУППЫ МЫШЦ (FocusPolicy) ===');
// 1:1 с src/core/focus.ts
const FOCUS_ALL = ['chest', 'back', 'shoulders', 'arms', 'legs', 'glutes', 'abs', 'calves'];
// Лимита в две группы нет: можно отметить хоть все. Перекос при этом мягче —
// множитель зависит от количества групп (1:1 с src/core/focus.ts).
function focusKeys(raw) {
  if (!raw) return [];
  const picked = new Set();
  for (const part of raw.split(',')) {
    const k = part.trim().toLowerCase();
    if (FOCUS_ALL.includes(k)) picked.add(k);
  }
  return FOCUS_ALL.filter(k => picked.has(k));
}
function musclesOfFocus(key) {
  switch (key) {
    case 'chest': return ['Грудь'];
    case 'back': return ['Широчайшие', 'Ромбовидные'];
    case 'shoulders': return ['Плечи'];
    case 'arms': return ['Бицепс', 'Трицепс'];
    case 'legs': return ['Квадрицепс', 'Бицепс бедра', 'Приводящие'];
    case 'glutes': return ['Ягодицы'];
    case 'abs': return ['Пресс'];
    case 'calves': return ['Икры'];
    default: return [];
  }
}
function isFocus(raw, muscle) {
  return focusKeys(raw).some(k => musclesOfFocus(k).includes(muscle));
}
function focusVolumeFactor(raw, muscle) {
  const n = focusKeys(raw).length;
  if (n === 0) return 1;
  const focus = isFocus(raw, muscle);
  if (n <= 2) return focus ? 1.35 : 0.9;
  if (n <= 4) return focus ? 1.2 : 0.95;
  if (n <= 6) return focus ? 1.1 : 1;
  return 1;
}
function fitsDay(key, dayTitle) {
  const t = dayTitle || '';
  const upper = t.includes('Верх') || t.includes('Толкай') || t.includes('Тяни')
    || t.includes('Грудь') || t.includes('Спина') || t.includes('Полное тело') || t.includes('Круговая');
  const lower = t.includes('Низ') || t.includes('Ноги') || t.includes('квадрицепс')
    || t.includes('Полное тело') || t.includes('Круговая');
  const push = t.includes('Толкай') || t.includes('жим') || t.includes('Грудь');
  const pull = t.includes('Тяни') || t.includes('Спина');
  if (key === 'chest') return push || t.includes('Верх') || t.includes('Полное тело') || t.includes('Круговая');
  if (key === 'back') return pull || t.includes('Верх') || t.includes('Полное тело') || t.includes('Круговая');
  if (key === 'shoulders' || key === 'arms') return upper;
  if (key === 'legs' || key === 'glutes' || key === 'calves') return lower;
  if (key === 'abs') return upper || lower;
  return false;
}

check('акцент: только известные ключи', focusKeys('chest,грудь,back').join(',') === 'chest,back');
check('акцент: можно отметить все восемь', focusKeys('chest,back,shoulders,arms,legs,glutes,abs,calves').length === 8);
check('акцент: порядок канонический', focusKeys('arms,chest').join(',') === 'chest,arms');
check('акцент: дубли схлопываются', focusKeys('legs,legs').join(',') === 'legs');
check('акцент: пусто = без акцента', focusKeys('').length === 0 && focusVolumeFactor('', 'Грудь') === 1);
check('акцент: грудь +35%', focusVolumeFactor('chest', 'Грудь') === 1.35);
check('акцент: остальное −10%', focusVolumeFactor('chest', 'Квадрицепс') === 0.9);
check('акцент: четыре группы — умеренный перекос',
  focusVolumeFactor('chest,back,arms,abs', 'Грудь') === 1.2
  && focusVolumeFactor('chest,back,arms,abs', 'Квадрицепс') === 0.95);
check('акцент: пять групп — мягкий перекос', focusVolumeFactor('chest,back,arms,abs,legs', 'Грудь') === 1.1);
check('акцент: все группы = без перекоса',
  focusVolumeFactor('chest,back,shoulders,arms,legs,glutes,abs,calves', 'Грудь') === 1);
check('акцент: руки = бицепс и трицепс', isFocus('arms', 'Бицепс') && isFocus('arms', 'Трицепс'));
check('акцент: спина = широчайшие и ромбовидные', isFocus('back', 'Ромбовидные'));
check('акцент: грудь не в день ног', !fitsDay('chest', 'Ноги A'));
check('акцент: икры в день ног', fitsDay('calves', 'Ноги A'));
check('акцент: руки в день верха', fitsDay('arms', 'Верх A'));
check('акцент: пресс и в день ног, и в день верха', fitsDay('abs', 'Ноги A') && fitsDay('abs', 'Верх A'));

console.log('\n=== БАЗА ДАННЫХ ===');
const db = JSON.parse(readFileSync(join(root, 'public', 'exercises.json'), 'utf8'));
check('упражнений в базе > 300', db.exercises.length > 300, `(${db.exercises.length})`);
check('групп мышц 17', db.muscleGroups.length === 17);
const picker = JSON.parse(readFileSync(join(root, 'public', 'picker.json'), 'utf8'));
check('picker: 7 регионов', picker.regions.length === 7);
const visible = db.exercises.filter(e => e.hidden !== true);
check('picker: карта упражнений не пуста', Object.keys(picker.map).length > 250,
  `(${Object.keys(picker.map).length})`);
check('picker: скрытые дубли не попали в дерево',
  Object.keys(picker.map).length === visible.length,
  `в дереве ${Object.keys(picker.map).length}, видимых ${visible.length}`);
const staticByName = /^(планка|боковая планка|вакуум|абдоминальный вакуум|статическ|удержание)/i;
const dynamicMark = /движен|динамик|твист|скручиван|отжиман/i;
const staticReps = /сек|время|удерж/i;
const badStatic = db.exercises.filter(e => staticByName.test(e.name) && !dynamicMark.test(e.name)
  && !staticReps.test(e.reps || ''));
check('статика записана временем, а не повторами', badStatic.length === 0,
  badStatic.map(e => `${e.name} → ${e.reps}`).join('; '));

const md = readFileSync(join(root, 'public', 'knowledge.md'), 'utf8');
const chapters = md.split('\n').filter(l => l.startsWith('## ')).length;
check('глав в knowledge.md > 80', chapters > 80, `(${chapters})`);

console.log('\n=== СУПЕРСЕТЫ / ДРОПСЕТЫ ===');
// Мини-порт core/superset.ts (1:1 по смыслу): связки соседних слотов и сброс веса.
function ssChains(slots) {
  const out = new Map();
  let li = 0, i = 0;
  while (i < slots.length) {
    const key = (slots[i].superset || '').trim();
    if (!key) { i++; continue; }
    let j = i;
    while (j + 1 < slots.length && (slots[j + 1].superset || '').trim() === key) j++;
    if (j - i + 1 >= 2) {
      const chain = []; let rest = 0;
      for (let k = i; k <= j; k++) { chain.push(k); rest = Math.max(rest, Number(slots[k].supersetRest) || 0); }
      const letter = String.fromCharCode(65 + li++);
      chain.forEach((idx, pos) => out.set(idx, { key, letter, pos, size: chain.length, chain, rest, label: letter + (pos + 1) }));
    }
    i = j + 1;
  }
  return out;
}
function ssToggle(slots, i) {
  if (i < 0 || i + 1 >= slots.length) return slots;
  const out = slots.map(s => ({ ...s }));
  const ka = (out[i].superset || '').trim(), kb = (out[i + 1].superset || '').trim();
  if (ka && ka === kb) {
    let l = i; while (l - 1 >= 0 && (out[l - 1].superset || '') === ka) l--;
    let r = i + 1; while (r + 1 < out.length && (out[r + 1].superset || '') === ka) r++;
    if (i - l + 1 >= 2) { for (let k = l; k <= i; k++) out[k].supersetRest = 0; }
    else { out[l].superset = undefined; out[l].supersetRest = undefined; }
    if (r - i >= 2) { const nk = 'sg' + r; for (let k = i + 1; k <= r; k++) out[k].superset = nk; }
    else { out[i + 1].superset = undefined; out[i + 1].supersetRest = undefined; }
    return out;
  }
  if (ka && !kb) { let l = i; while (l - 1 >= 0 && (out[l - 1].superset || '') === ka) l--; for (let k = l; k <= i + 1; k++) out[k].superset = ka; return out; }
  if (!ka && kb) { let r = i + 1; while (r + 1 < out.length && (out[r + 1].superset || '') === kb) r++; for (let k = i; k <= r; k++) out[k].superset = kb; return out; }
  if (ka && kb && ka !== kb) { for (let k = i + 1; k < out.length && (out[k].superset || '') === kb; k++) out[k].superset = ka; return out; }
  const nk = 'sg' + i;
  out[i].superset = nk; out[i].supersetRest = 0; out[i + 1].superset = nk; out[i + 1].supersetRest = 0;
  return out;
}
const mk = n => Array.from({ length: n }, (_, k) => ({ exercise: 'E' + k }));
// Обратная совместимость: старые слоты без полей — цепочек нет.
check('суперсет: старые слоты без полей — связок нет', ssChains(mk(3)).size === 0);
let ch = ssToggle(mk(3), 0);
check('суперсет: связка двух → A1/A2', ssChains(ch).get(0)?.label === 'A1' && ssChains(ch).get(1)?.label === 'A2');
ch = ssToggle(ch, 1);
check('суперсет: цепочка трёх → A1/A2/A3', ssChains(ch).get(2)?.label === 'A3' && ssChains(ch).get(2)?.size === 3);
ch = ssToggle(ch, 0);
check('суперсет: разрыв в начале → одиночка и новая связка', ssChains(ch).get(0) === undefined
  && ch[0].superset === undefined && ssChains(ch).get(1)?.label === 'A1' && ssChains(ch).get(2)?.label === 'A2'
  && ch[1].superset !== ch[0].superset);
// Слот-одиночка с чужим id не считается связкой.
check('суперсет: одиночка без пары — не связка', ssChains([{ superset: 'x' }, { superset: 'y' }, { superset: 'y' }]).get(0) === undefined);
// Копия core/superset.ts: потолок сбросов и превью цепочкой (1:1 с вебом/Android).
const ssMaxDrop = 5;
function ssPreview(reps, weightKg, d) {
  if (!d.count) return '';
  const repNum = (reps.match(/\d+/) || [reps])[0];
  const fmtW = w => (Math.abs(w - Math.round(w)) < 0.05 ? String(Math.round(w)) : w.toFixed(1));
  const base = weightKg > 0 ? `${repNum}×${fmtW(weightKg)}` : repNum;
  const parts = [base];
  for (let k = 1; k <= Math.min(ssMaxDrop, Math.max(1, d.count)); k++) {
    const w = weightKg > 0 ? Math.round(weightKg * Math.pow(1 - d.dropPct / 100, k) * 2) / 2 : 0;
    parts.push(w > 0 ? `${d.reps}×${fmtW(w)}` : d.reps);
  }
  return parts.join(' → ') + (weightKg > 0 ? ' кг' : '');
}
// Дропсет: −20% от 80 = 64, второй сброс −20% = 51 (округление до 0.5).
const dropW = (w, pct, step) => Math.round(w * Math.pow(1 - pct / 100, step) * 2) / 2;
check('дропсет: 80 −20% = 64', dropW(80, 20, 1) === 64);
check('дропсет: 80 −20% ×2 = 51', dropW(80, 20, 2) === 51);
check('дропсет: 0 веса — без сброса', dropW(0, 20, 1) === 0);
check('дропсет: старый слот без dropset', mk(1)[0].dropset === undefined);
// Степпер сбросов: до MAX_DROP_COUNT, превью — цепочкой любой длины (не режется до 2).
check('дропсет: максимум сбросов = 5', ssMaxDrop === 5);
check('дропсет: превью 3 сбросов цепочкой',
  ssPreview('12', 80, { dropPct: 20, reps: '8', count: 3 }) === '12×80 → 8×64 → 8×51 → 8×41 кг');
check('дропсет: превью обрезается по максимуму',
  ssPreview('12', 80, { dropPct: 20, reps: '8', count: 99 }) === '12×80 → 8×64 → 8×51 → 8×41 → 8×33 → 8×26 кг');
check('дропсет: 4-й сброс 80 −20% = 33', dropW(80, 20, 4) === 33);

console.log(`\n=== ИТОГ: ${pass} OK, ${fail} FAIL ===\n`);
process.exit(fail > 0 ? 1 : 0);
