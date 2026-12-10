// FitGuide Web — стенд контраста палитр.
//
// Проверяет читаемость ключевых пар цветов для всех пресетов и для кастомной
// палитры владельца в тёмной и светлой темах. Цвета слотов читаются из
// источников: web — src/core/palette.ts, Android — ThemeManager.java (если
// репозиторий лежит рядом). Формулы — копия palette.ts / ThemeManager.java:
// WCAG-яркость, contrastOn (лучший из чёрного/белого), readableOn.
//
// Запуск: npm run contrast
// Код выхода 1 — есть пары ниже порога. Это повод поправить цвета, а не шум.

import { readFileSync, existsSync } from 'node:fs';

const webRoot = new URL('../', import.meta.url);
const webPalettePath = new URL('src/core/palette.ts', webRoot);
const androidRoot = new URL('../FitGuide2/', webRoot);
const androidThemePath = new URL(
  'app/src/main/java/com/fitguide/app/ThemeManager.java', androidRoot);

/** Достаёт массив '#RRGGBB' из TS: export const NAME = [ ... ]; */
function tsColors(source, name) {
  const block = source.match(new RegExp(`export const ${name}\\s*=\\s*\\[([\\s\\S]*?)\\];`));
  if (!block) throw new Error(`Не найден массив ${name} в palette.ts`);
  const body = block[1].replace(/\/\/.*$/gm, '');
  const out = [...body.matchAll(/'#([0-9A-Fa-f]{6})'/g)].map(m => `#${m[1].toUpperCase()}`);
  if (out.length === 0) throw new Error(`Пустой массив ${name} в palette.ts`);
  return out;
}

/** Достаёт массив 0xFFRRGGBB из Java: NAME = { ... }; */
function javaColors(source, name) {
  const block = source.match(new RegExp(`${name}\\s*=\\s*\\{([\\s\\S]*?)\\};`));
  if (!block) throw new Error(`Не найден массив ${name} в ThemeManager.java`);
  const body = block[1].replace(/\/\/.*$/gm, '');
  const out = [...body.matchAll(/0xFF([0-9A-Fa-f]{6})/g)].map(m => `#${m[1].toUpperCase()}`);
  if (out.length === 0) throw new Error(`Пустой массив ${name} в ThemeManager.java`);
  return out;
}

const webSource = readFileSync(webPalettePath, 'utf8');
const WEB = {
  primary: tsColors(webSource, 'PRIMARY_COLORS'),
  secondary: tsColors(webSource, 'SECONDARY_COLORS'),
};

// Android-репозиторий может отсутствовать (CI/чистый клон веба) — тогда
// проверяем веб-палитры, о чём честно пишем в отчёте.
const ANDROID = existsSync(androidThemePath)
  ? (() => {
    const src = readFileSync(androidThemePath, 'utf8');
    return {
      primary: javaColors(src, 'PRIMARY_PREVIEW'),
      secondary: javaColors(src, 'SECONDARY_PREVIEW'),
    };
  })()
  : null;

/** Токены темы: web — index.css, Android — values/values-night colors.xml. */
const THEMES = {
  'android-dark': {
    platform: 'android',
    surface: '#1B211D', textMain: '#E7EDE9', textSecondary: '#9BA8A0',
    outline: '#3A4A41', warning: '#FF8A80',
    tint: ['#12332E', '#18283F', '#24243E', '#3A1723', '#3D2312', '#1D2221', '#0F2A18'],
  },
  'android-light': {
    platform: 'android',
    surface: '#FFFFFF', textMain: '#1B1E20', textSecondary: '#6E767B',
    outline: '#BFCFC4', warning: '#C0392B',
    tint: ['#E3F4F2', '#E6EEFD', '#EDEBFC', '#FAE4EC', '#FCEBE2', '#E9EAEB', '#E3F4E9'],
  },
  'web-dark': {
    platform: 'web',
    surface: '#14171A', textMain: '#ECEFF1', textSecondary: '#9AA5A1',
    outline: '#3A4245', warning: '#FF8A80',
    tint: ['#12332E', '#18283F', '#24243E', '#3A1723', '#3D2312', '#1D2221', '#0F2A18'],
  },
  'web-light': {
    platform: 'web',
    surface: '#FFFFFF', textMain: '#1B1E20', textSecondary: '#6E767B',
    outline: '#BFCFC4', warning: '#C0392B',
    tint: ['#E3F4F2', '#E6EEFD', '#EDEBFC', '#FAE4EC', '#FCEBE2', '#E9EAEB', '#E3F4E9'],
  },
};

function rgb(hex) {
  const h = String(hex).replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function channel(v) {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function lum(hex) {
  const [r, g, b] = rgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function ratio(a, b) {
  const la = lum(a);
  const lb = lum(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/** Как contrastOn: лучший из чёрного/белого, а не «на глаз». */
function contrastOn(hex) {
  return ratio('#000000', hex) >= ratio('#FFFFFF', hex) ? '#000000' : '#FFFFFF';
}

function blend(a, b, t) {
  const [ar, ag, ab] = rgb(a);
  const [br, bg, bb] = rgb(b);
  const ch = (x, y) => Math.round(x * (1 - t) + y * t);
  return '#' + [ch(ar, br), ch(ag, bg), ch(ab, bb)]
    .map(v => v.toString(16).padStart(2, '0')).join('');
}

/** Копия readableOn: подмешиваем к чёрному/белому до порога. */
function readableOn(fg, bg, minRatio) {
  if (ratio(fg, bg) >= minRatio) return fg;
  const target = contrastOn(bg);
  for (let step = 1; step <= 10; step++) {
    const mixed = blend(fg, target, step / 10);
    if (ratio(mixed, bg) >= minRatio) return mixed;
  }
  return target;
}

const checks = [];
function check(name, fg, bg, min) {
  const value = ratio(fg, bg);
  checks.push({ name, fg, bg, value, min, ok: value + 1e-9 >= min });
}

const CUSTOM = { name: 'custom-default', a: '#FF005B', b: '#000000', c: '#8FFF00', d: null };

let paletteCount = 0;

for (const [themeName, theme] of Object.entries(THEMES)) {
  const palettes = ANDROID && theme.platform === 'android' ? ANDROID : WEB;
  if (!palettes) continue;
  const presets = palettes.primary.map((b, i) => ({
    name: `preset-${i + 1}`,
    a: palettes.secondary[i],
    b,
    c: b,
    d: null,
  }));
  const light = themeName.endsWith('light');

  for (const [i, p] of [...presets, CUSTOM].entries()) {
    // Светлая тема: окна белые, надписи — авто-контраст к белым окнам
    // (ThemeManager.ensureCache); остальные слоты те же.
    const labels = light ? '#FFFFFF' : p.b;
    const text = light ? contrastOn('#FFFFFF') : (p.d || p.a);
    const label = `${themeName}/${p.name}`;
    paletteCount++;

    check(`${label}: авто-контраст на B`, contrastOn(labels), labels, 4.5);
    check(`${label}: иконки на C`, contrastOn(p.c), p.c, 3.0);
    check(`${label}: D на поверхности`, text, theme.surface, 3.0);
    check(`${label}: основной текст`, theme.textMain, theme.surface, 4.5);
    check(`${label}: вторичный текст`, theme.textSecondary, theme.surface, 4.5);
    check(`${label}: текст на заливке`, theme.textMain, theme.tint[i % 7], 4.5);
    check(`${label}: предупреждение`, theme.warning, theme.surface, 4.5);
    check(`${label}: контур`, theme.outline, theme.surface, 1.5);
    // Акцентные надписи на карточке прогоняются через readableOn — проверяем,
    // что функция действительно доводит их до 3:1.
    const cardBg = light ? '#FFFFFF' : theme.surface;
    check(`${label}: читаемый контур`, readableOn(p.a, cardBg, 3), cardBg, 3.0);
    check(`${label}: читаемый круг`, readableOn(p.c, cardBg, 3), cardBg, 3.0);
  }
}

const failed = checks.filter(c => !c.ok);
const byName = new Map();
for (const c of failed) {
  if (!byName.has(c.name)) byName.set(c.name, c);
}

console.log(`Палитр проверено: ${paletteCount}, пар: ${checks.length}, ниже порога: ${failed.length}`);
console.log(`Источники: web palette.ts${ANDROID ? ' + Android ThemeManager.java' : ' (Android-репозиторий не найден)'}`);
if (failed.length) {
  console.log('\nНиже порога:');
  for (const c of byName.values()) {
    console.log(`  FAIL ${c.name}: ${c.value.toFixed(2)} < ${c.min} (${c.fg} на ${c.bg})`);
  }
  process.exitCode = 1;
} else {
  console.log('Все пары прошли пороги.');
}

export { ratio, readableOn, contrastOn };
