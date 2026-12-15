// Копия общего набора проверок журнала в Android-репозиторий.
// Канон — FitGuide-web/testdata/journal-cases.json; запускать после правки:
//   npm run sync:fixtures
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const android = process.env.FITGUIDE_ANDROID || join(root, '..', 'FitGuide2');
const destDir = join(android, 'app', 'src', 'test', 'resources');
const src = join(root, 'testdata', 'journal-cases.json');
const dest = join(destDir, 'journal-cases.json');

if (!existsSync(join(android, 'app'))) {
  console.error(`Android-репозиторий не найден: ${android}`);
  console.error('Укажи путь в FITGUIDE_ANDROID или положи FitGuide2 рядом с FitGuide-web.');
  process.exit(1);
}

mkdirSync(destDir, { recursive: true });
copyFileSync(src, dest);
console.log(`OK: ${dest}`);
