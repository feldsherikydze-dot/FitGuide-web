// Сверка записей журнала с сессиями тренера: src/core/journalSync.ts.
// Главный случай — импорт из Android: запись датирована стартом (entry.date =
// startedAtMs), а сессия — финишем (s.ts), поэтому дубль раньше не ловился.
// Запуск: node scripts/journalsync-test.mjs
import {
  sessionStartMs, sessionToEntry, missingWorkoutEntries,
  duplicateWorkoutEntryIds, mergedWorkoutEntries,
} from '../src/core/journalSync.ts';

let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  OK   ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}

console.log('\n=== journalSync ===');

const start = new Date(2026, 11, 14, 10, 0, 0).getTime();
const dur = 3600;
const finish = start + dur * 1000;
const items = [{ exercise: 'Жим штанги лежа классический', weightKg: 40, reps: 8, sets: 10 }];

const androidEntry = { id: 'a1', date: start, durationSec: dur, title: 'Программа · День 1', items };
const androidSession = { id: `s${finish}`, ts: finish, programId: 'p1', week: 1, dayTitle: 'День 1', durationSec: dur, items };

// --- старт сессии
check('android: старт = ts − durationSec', sessionStartMs(androidSession) === start);
check('веб: startedAt приоритетнее', sessionStartMs({ ...androidSession, startedAt: start + 5 }) === start + 5);
check('без duration: старт = ts', sessionStartMs({ ...androidSession, durationSec: undefined }) === finish);

// --- импорт из Android не даёт дубля
const adds1 = missingWorkoutEntries([androidEntry], [androidSession]);
check('android: запись старт / сессия финиш → дубля нет', adds1.length === 0, JSON.stringify(adds1));

// --- веб-сессия с startedAt
const webEntry = { id: 'j-w1', sessionId: 'w1', date: start + 3 * 60_000, durationSec: dur, items };
const webSession = { id: 'w1', ts: finish + 3 * 60_000, startedAt: start + 3 * 60_000, durationSec: dur, items };
check('веб: startedAt совпадает с записью → дубля нет', missingWorkoutEntries([webEntry], [webSession]).length === 0);

// --- сессии без записи добавляется одна, с датой старта
const adds2 = missingWorkoutEntries([], [androidSession]);
check('нет записи → добавляем одну', adds2.length === 1);
check('дата добавленной = старт, а не финиш', adds2[0]?.date === start, String(adds2[0]?.date));
check('sessionId проставлен', adds2[0]?.sessionId === androidSession.id);
check('добавленная запись сама себя не дублирует', missingWorkoutEntries(adds2, [androidSession]).length === 0);

// --- чистка уже созданных дублей (до фикса)
const dupEntry = { ...sessionToEntry(androidSession), id: 'j-' + androidSession.id, sessionId: androidSession.id, date: finish };
const dups = duplicateWorkoutEntryIds([androidEntry, dupEntry], [androidSession]);
check('дубль с sessionId найден', dups.length === 1 && dups[0] === dupEntry.id, JSON.stringify(dups));
const merged = mergedWorkoutEntries([androidEntry, dupEntry], [androidSession]);
check('после чистки остаётся оригинал из APK', merged.length === 1 && merged[0].id === 'a1');
check('оригинал с фактами не считается дублем',
  duplicateWorkoutEntryIds([androidEntry], [androidSession]).length === 0);

// --- чужая тренировка в тот же день не считается twins
const otherStart = start + 5 * 3600 * 1000;
const otherSession = { ...androidSession, id: `s${otherStart + dur * 1000}`, ts: otherStart + dur * 1000 };
check('другая тренировка через 5 часов → добавляется', missingWorkoutEntries([androidEntry], [otherSession]).length === 1);

// --- ручная заметка без упражнений не мешает
const note = { id: 'n1', date: start, title: 'Заметка', items: [] };
check('заметка без упражнений не ловит сессию', missingWorkoutEntries([note], [androidSession]).length === 1);

console.log(`\njournalSync: ${pass} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
