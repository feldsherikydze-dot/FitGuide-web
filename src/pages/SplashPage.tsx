// FitGuide Web — стартовый экран (порт SplashActivity.java 1:1)
//
// Соответствует activity_splash.xml + SplashActivity.java:
// - Фон: свои картинки (ротация по dayOfYear) > фиксированный > случайный день
// - Режим фона: crop (centerCrop) / smear (заливка краями CLAMP) — долгий тап переключает
// - Приветствие по времени суток + имя пользователя
// - Пожелание дня (индекс = dayOfYear % wishes.length, сохраняется day+index)
// - Часы: вкл/выкл, режим analog/digital, стили classic/minimal/sport
// - Прогресс-бар снизу + бегущий человечек (ValueAnimator 900мс + DecelerateInterpolator)
// - Кнопка СТАРТ: фон = C (circleIcons), текст = contrastOn(C), radius 27dp, анимация появления
// - Навигация: fresh → Onboarding, иначе MainActivity (или Settings если splash выключен)

import { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { useProfileStore } from '../core/store';
import { getJSON, setJSON, KEYS, getString, setString } from '../core/storage';
import { usePaletteVars, asset } from '../components/ui';
import { slotColor, contrastOn } from '../core/palette';
import { useV2 } from '../core/visual2';

const WISHES = [
  'Желаю отличной тренировки!',
  'Пусть сегодня рекорды покоряются легко.',
  'Сегодня — лучший день стать сильнее.',
  'Движение — это жизнь. Живи на полную!',
  'Мышцы любят тех, кто не пропускает дни.',
  'Пусть заряд энергии хватит на весь день!',
  'Одна тренировка — и настроение гарантировано.',
  'Сегодня сделай чуть больше, чем вчера.',
  'Вода и белок — твои союзники.',
  'Пусть каждый подход приближает к цели.',
  'Твоё тело скажет спасибо за сегодняшнюю заботу.',
  'Идея дня: начни с простого, закончи рекордом.',
  'Лёгкой разминки и честного упорства!',
  'Сегодня ты — амбассадор собственной силы.',
  'Не сравнивай себя с другими — сравнивай со вчерашним собой.',
];

function greetingFor(hour: number): string {
  if (hour < 6) return 'Доброй ночи';
  if (hour < 12) return 'Доброе утро';
  if (hour < 18) return 'Добрый день';
  return 'Добрый вечер';
}

// --- Яркость фона: те же пороги и зоны, что в Android applyBackgroundContrast ---

type BgLuma = { topLight: boolean; bottomLight: boolean };

const DARK_LUMA: BgLuma = { topLight: false, bottomLight: false };

/** Светлая тема сейчас (явная или системная)? — для чистого фона без картинки. */
function isLightThemeNow(): boolean {
  const t = document.documentElement.getAttribute('data-theme');
  if (t) return t === 'light';
  return window.matchMedia ? !window.matchMedia('(prefers-color-scheme: dark)').matches : false;
}

/** sRGB → линейная яркость (WCAG): без неё тёмные тона завышаются. */
function linearChannel(value: number): number {
  const v = value / 255;
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function makeCanvas(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

/**
 * Рисует фон так, как его видно на экране (CSS cover/contain), и считает
 * среднюю яркость верхней (текст и часы) и нижней (кнопка, прогресс) зон.
 * Свои картинки — data-URL, встроенные — с того же origin, canvas не «пачкается».
 */
export function analyzeBackground(src: string, smear: boolean): Promise<BgLuma> {
  return new Promise((resolve) => {
    if (!src || typeof document === 'undefined') {
      resolve(DARK_LUMA);
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    img.onerror = () => resolve(DARK_LUMA);
    img.onload = () => {
      try {
        const vw = window.innerWidth || 1;
        const vh = window.innerHeight || 1;
        const k = Math.min(1, 96 / Math.max(vw, vh));
        const w = Math.max(16, Math.round(vw * k));
        const h = Math.max(16, Math.round(vh * k));
        const canvas = makeCanvas(w, h);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx || !img.width || !img.height) {
          resolve(DARK_LUMA);
          return;
        }
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, w, h);
        const imageRatio = img.width / img.height;
        const canvasRatio = w / h;

        const drawCover = (alpha = 1, blurPx = 0) => {
          ctx.save();
          ctx.globalAlpha = alpha;
          if (blurPx) ctx.filter = `blur(${blurPx}px)`;
          let dw: number;
          let dh: number;
          if (imageRatio > canvasRatio) {
            dh = h;
            dw = h * imageRatio;
          } else {
            dw = w;
            dh = w / imageRatio;
          }
          ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
          ctx.restore();
        };

        if (smear) {
          // CSS smear: размытый cover-слой 30% + чёткий contain по центру
          drawCover(0.3, 6);
          ctx.save();
          let dw: number;
          let dh: number;
          if (imageRatio > canvasRatio) {
            dw = w;
            dh = w / imageRatio;
          } else {
            dh = h;
            dw = h * imageRatio;
          }
          ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
          ctx.restore();
        } else {
          drawCover();
        }

        const data = ctx.getImageData(0, 0, w, h).data;
        const zone = (fromY: number, toY: number): number => {
          const y0 = Math.max(0, Math.floor(h * fromY));
          const y1 = Math.min(h - 1, Math.ceil(h * toY) - 1);
          const steps = 24;
          let sum = 0;
          let count = 0;
          for (let iy = 0; iy < steps; iy++) {
            const y = y0 + Math.round(((y1 - y0) * iy) / (steps - 1));
            for (let ix = 0; ix < steps; ix++) {
              const x = Math.min(w - 1, Math.round(((w - 1) * ix) / (steps - 1)));
              const i = (y * w + x) * 4;
              sum += 0.2126 * linearChannel(data[i])
                + 0.7152 * linearChannel(data[i + 1])
                + 0.0722 * linearChannel(data[i + 2]);
              count++;
            }
          }
          return count ? sum / count : 0;
        };

        resolve({ topLight: zone(0.04, 0.46) > 0.35, bottomLight: zone(0.72, 0.99) > 0.35 });
      } catch {
        resolve(DARK_LUMA);
      }
    };
    img.src = src;
  });
}

// Аналоговые часы — 3 стиля как в SplashClockView Android
function AnalogClockSplash({ size = 170, style = 'classic', light = false }: { size?: number; style?: string; light?: boolean }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const h = now.getHours();
  const m = now.getMinutes();
  const s = now.getSeconds();
  const secAngle = s * 6;
  const minAngle = m * 6 + s * 0.1;
  const hourAngle = ((h % 12) + m / 60) * 30;

  const isMinimal = style === 'minimal';
  const isSport = style === 'sport';
  const center = size / 2;
  const radius = size * 0.48;
  const tickOuter = radius;
  const tickInnerHour = radius - (isMinimal ? 6 : 12);
  const tickInnerMin = radius - (isMinimal ? 4 : 5);
  const hourHandLen = radius * 0.45;
  const minHandLen = radius * 0.7;
  const secHandLen = radius * 0.78;

  const ticks = Array.from({ length: 60 }, (_, i) => {
    const isHour = i % 5 === 0;
    return { i, isHour };
  });

  // На светлой картинке белые стрелки и деления исчезают — перекрашиваем
  // в тёмное, как SplashClockView.onLightBackground в Android. Акцентная
  // точка центра остаётся цветом стиля: она маленькая и видна на обоих фонах.
  const strokeColor = light
    ? 'rgba(0,0,0,0.8)'
    : isSport ? 'rgba(255,138,61,0.9)' : 'rgba(255,255,255,0.95)';
  const handColor = light ? '#000' : isSport ? '#FF8A3D' : '#fff';
  const secColor = light
    ? 'rgba(0,0,0,0.6)'
    : isSport ? 'rgba(255,138,61,0.6)' : 'rgba(255,255,255,0.6)';
  const centerColor = light ? (isSport ? '#FF8A3D' : '#000') : isSport ? '#FF8A3D' : '#fff';

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ display: 'block' }}>
      {!isMinimal && (
        <circle cx={center} cy={center} r={radius} fill="none" stroke={strokeColor} strokeWidth={isSport ? 3 : 2} />
      )}
      {ticks.map(t => {
        const a = (t.i * 6 - 90) * (Math.PI / 180);
        const r1 = tickOuter;
        const r2 = t.isHour ? tickInnerHour : tickInnerMin;
        const w = t.isHour ? (isMinimal ? 1.5 : 2) : 1;
        return (
          <line
            key={t.i}
            x1={center + r1 * Math.cos(a)} y1={center + r1 * Math.sin(a)}
            x2={center + r2 * Math.cos(a)} y2={center + r2 * Math.sin(a)}
            stroke={strokeColor} strokeWidth={w} strokeLinecap="round"
          />
        );
      })}
      <line x1={center} y1={center}
        x2={center + hourHandLen * Math.cos((hourAngle - 90) * (Math.PI / 180))}
        y2={center + hourHandLen * Math.sin((hourAngle - 90) * (Math.PI / 180))}
        stroke={handColor} strokeWidth={isSport ? 5 : 4} strokeLinecap="round" />
      <line x1={center} y1={center}
        x2={center + minHandLen * Math.cos((minAngle - 90) * (Math.PI / 180))}
        y2={center + minHandLen * Math.sin((minAngle - 90) * (Math.PI / 180))}
        stroke={handColor} strokeWidth={isSport ? 4 : 3} strokeLinecap="round" />
      {!isMinimal && (
        <line x1={center} y1={center}
          x2={center + secHandLen * Math.cos((secAngle - 90) * (Math.PI / 180))}
          y2={center + secHandLen * Math.sin((secAngle - 90) * (Math.PI / 180))}
          stroke={secColor} strokeWidth={2} strokeLinecap="round" />
      )}
      <circle cx={center} cy={center} r={isSport ? 6 : 4} fill={centerColor} />
    </svg>
  );
}

// Цифровые часы — 3 стиля как в Android applyDigitalClockStyle
function DigitalClockSplash({ style = 'classic', light = false }: { style?: string; light?: boolean }) {
  const [time, setTime] = useState(() => new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }));
  useEffect(() => {
    const t = setInterval(() => setTime(new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })), 1000);
    return () => clearInterval(t);
  }, []);

  const isMinimal = style === 'minimal';
  const isSport = style === 'sport';
  const fontSize = isMinimal ? 48 : isSport ? 58 : 64;
  const fontWeight = isMinimal ? 'normal' : 'bold';
  const fontFamily = isMinimal ? 'sans-serif' : isSport ? 'sans-serif-medium' : 'sans-serif-light';
  const color = isMinimal
    ? light ? 'rgba(0,0,0,0.8)' : 'rgba(255,255,255,0.8)'
    : isSport
      ? light ? '#1A1A1A' : '#FF8A3D'
      : light ? '#000' : '#FFFFFF';
  const shadow = light ? '0 2px 8px rgba(255,255,255,0.7)' : '0 2px 8px rgba(0,0,0,0.3)';

  return (
    <div
      style={{
        fontSize: `${fontSize}px`, fontWeight, fontFamily,
        color, textShadow: shadow,
        letterSpacing: isSport ? '2px' : '0',
      }}
    >
      {time}
    </div>
  );
}

export function SplashPage({ onDone, initialRoute }: { onDone?: () => void; initialRoute?: '/' | '/onboarding' | '/settings' }) {
  const { profile } = useProfileStore();
  usePaletteVars();
  const v2 = useV2();
  const bgEnabled = getString('splash_bg_enabled', '1') !== '0';

  // Вид 2.0 или выключенная «Картинка на заставке»: фото-подложка из index.html не нужна — сразу чистый фон.
  useEffect(() => {
    if (v2 || !bgEnabled) document.getElementById('bootSplash')?.remove();
  }, [v2, bgEnabled]);

  // Состояние
  const [loaded, setLoaded] = useState(false);
  // Картинка фона декодирована и готова к показу (Android: showBackground → revealBackground).
  const [bgReady, setBgReady] = useState(false);
  const [progress, setProgress] = useState(0);
  const [runnerPos, setRunnerPos] = useState(0);
  const [bgIndex, setBgIndex] = useState(1);
  const [quote, setQuote] = useState(WISHES[0]);
  const [now, setNow] = useState(new Date());
  const [mySplashBgs, setMySplashBgs] = useState<string[]>([]);
  const [smearMode, setSmearMode] = useState(false);
  const [bgLuma, setBgLuma] = useState<BgLuma>(DARK_LUMA);
  const [showGreeting, setShowGreeting] = useState(false);
  const [startButtonVisible, setStartButtonVisible] = useState(false);
  const [barVisible, setBarVisible] = useState(true);
  const [started, setStarted] = useState(false);
  const animFrameRef = useRef<number | null>(null);

  // Настройки из storage
  const clockEnabled = getString('splash_clock_enabled', '1') === '1';
  const clockMode = getString('splash_clock', 'analog'); // 'analog' | 'digital'
  const clockStyleAnalog = getString('splash_clock_style_analog', 'classic');
  const clockStyleDigital = getString('splash_clock_style_digital', 'classic');
  const fixedBg = getString('splash_bg_fixed', '');

  // Источник фона — один для отрисовки и для анализа яркости
  const bgSrc = useMemo(() => {
    const isOwn = bgIndex < 0;
    const idx = isOwn ? -bgIndex - 1 : bgIndex;
    if (isOwn) return mySplashBgs[idx] || '';
    return `${import.meta.env.BASE_URL}splash/splash_${idx}.jpg`;
  }, [bgIndex, mySplashBgs]);

  // Подложка из index.html (#bootSplash): картинка заставки рисуется браузером
  // ещё до запуска React — в PWA вместо экрана с ярлыком сразу видна картинка дня.
  const bootSrcRef = useRef<string>(
    typeof window !== 'undefined' ? ((window as any).__bootSplashSrc as string) || '' : '',
  );
  const hadBootSplashRef = useRef<boolean>(!!bootSrcRef.current);
  // Сравниваем абсолютные адреса: в index.html картинка задана через new URL,
  // а в React путь относительный (base './').
  const absUrl = (u: string): string => {
    try { return new URL(u, document.baseURI).href; } catch { return u; }
  };
  const sameAsBoot = !!bootSrcRef.current && absUrl(bgSrc) === bootSrcRef.current;

  // --- Фон проявляется сразу, как только картинка декодирована (как Android
  //     revealBackground: alpha 0→1 за 1600 мс), а не после полосы загрузки:
  //     раньше первые 900 мс экран был чёрным. ---
  useEffect(() => {
    if (!bgEnabled || !bgSrc) return;
    let cancelled = false;
    const done = () => {
      if (cancelled) return;
      setBgReady(true);
      // Подложка показывает ту же картинку — React-слой уже с ней, убираем
      // подложку: смена кадра незаметна.
      if (sameAsBoot) {
        const boot = document.getElementById('bootSplash');
        if (boot) boot.remove();
      }
    };
    setBgReady(false);
    const img = new Image();
    img.onload = done;
    img.onerror = done;
    img.src = bgSrc;
    if (img.complete && img.naturalWidth > 0) done();
    return () => { cancelled = true; };
  }, [bgSrc]);

  // Цвета
  const circleColor = slotColor('circleIcons');
  const onCircleColor = contrastOn(circleColor);

  // --- Загрузка своих фонов ---
  useEffect(() => {
    const raw = getJSON<string[]>('splash_my_bgs', []);
    setMySplashBgs(Array.isArray(raw) ? raw : []);
  }, []);

  // --- Режим фона (crop/smear) ---
  useEffect(() => {
    const mode = getString('splash_bg_mode', 'crop');
    setSmearMode(mode === 'smear');
  }, []);

  // --- Выбор фона: свои (ротация по дню) > фиксированный > случайный день ---
  const loadBackground = useCallback(() => {
    if (mySplashBgs.length > 0) {
      const dayOfYear = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / 86400000);
      const idx = dayOfYear % mySplashBgs.length;
      setBgIndex(-1 - idx); // отрицательный = свои картинки
      return;
    }
    if (fixedBg && fixedBg !== '') {
      const idx = parseInt(fixedBg, 10);
      if (!isNaN(idx) && idx >= 1 && idx <= 5) {
        setBgIndex(idx);
        return;
      }
    }
    const dayKey = new Date().toDateString();
    const stored = getJSON<{ day: string; index: number }>(KEYS.SPLASH_BG, { day: '', index: 0 });
    if (stored.day === dayKey) {
      setBgIndex(stored.index);
    } else {
      const idx = Math.floor(Math.random() * 5) + 1;
      setBgIndex(idx);
      setJSON(KEYS.SPLASH_BG, { day: dayKey, index: idx });
    }
  }, [mySplashBgs, fixedBg]);

  // --- Режим фона (crop/smear) ---
  const toggleBgMode = useCallback(() => {
    const next = !smearMode;
    setSmearMode(next);
    setString('splash_bg_mode', next ? 'smear' : 'crop');
    loadBackground();
  }, [smearMode, loadBackground]);

  useEffect(() => { loadBackground(); }, [loadBackground]);

  // --- Яркость фона: надписи и часы должны читаться на любой картинке ---
  useEffect(() => {
    if (!bgEnabled || !bgSrc) return;
    let cancelled = false;
    const run = () => {
      analyzeBackground(bgSrc, smearMode).then((luma) => {
        if (!cancelled) setBgLuma(luma);
      });
    };
    run();
    window.addEventListener('resize', run);
    return () => {
      cancelled = true;
      window.removeEventListener('resize', run);
    };
  }, [bgSrc, smearMode]);

  // --- Пожелание дня: dayOfYear, сохраняем day+index ---
  useEffect(() => {
    const dayOfYear = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / 86400000);
    const dayKey = new Date().toDateString();
    const stored = getJSON<{ day: string; index: number }>(KEYS.SPLASH_QUOTE, { day: '', index: 0 });
    let idx: number;
    if (stored.day === dayKey) {
      idx = stored.index % WISHES.length;
    } else {
      idx = dayOfYear % WISHES.length;
      setJSON(KEYS.SPLASH_QUOTE, { day: dayKey, index: idx });
    }
    setQuote(WISHES[idx]);
  }, []);

  // --- Время ---
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // --- Анимация прогресса + бегунка (900мс, DecelerateInterpolator) ---
  useEffect(() => {
    if (loaded || started) return;
    let start: number | null = null;
    const duration = 900;
    const animate = (ts: number) => {
      if (!start) start = ts;
      const elapsed = ts - start;
      const p = Math.min(elapsed / duration, 1);
      // DecelerateInterpolator: 1 - (1 - t)^2
      const eased = 1 - Math.pow(1 - p, 2);
      setProgress(eased * 100);
      setRunnerPos(eased * 100);
      if (p < 1) {
        animFrameRef.current = requestAnimationFrame(animate);
      } else {
        setLoaded(true);
        setShowGreeting(true);
        setStartButtonVisible(true);
        setBarVisible(false);        // Android: progress INVISIBLE, runner GONE
      }
    };
    animFrameRef.current = requestAnimationFrame(animate);
    // Страховка: если анимация не завершилась за 2с — скрываем бар принудительно
    const safetyTimer = window.setTimeout(() => {
      setLoaded(true);
      setShowGreeting(true);
      setStartButtonVisible(true);
      setBarVisible(false);
    }, 2000);
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      clearTimeout(safetyTimer);
    };
  }, [loaded, started]);

  const userName = profile?.name || '';

  const handleStart = () => {
    if (started) return;
    setStarted(true);
    const boot = document.getElementById('bootSplash');
    if (boot) boot.remove();
    const root = document.getElementById('rootSplash');
    if (root) {
      root.style.transition = 'opacity 400ms ease-out';
      root.style.opacity = '0';
    }
    if (onDone) window.setTimeout(onDone, 400);
  };

  // --- Рендер фона ---
  // forceFade: подложки #bootSplash уже нет (вид 2.0 её сразу убирает) —
  // картинка должна проявляться плавно, а не вставать рывком.
  const renderBg = (forceFade = false) => {
    const isOwn = bgIndex < 0;
    const src = bgSrc;
    if (!src) return null;

    const bgStyle: React.CSSProperties = {
      position: 'absolute',
      inset: 0,
      backgroundImage: `url(${src})`,
      backgroundSize: smearMode ? 'contain' : 'cover',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
      opacity: bgReady || isOwn ? 1 : 0,
      // Подложка #bootSplash уже показала эту же картинку — слой встаёт сразу.
      transition: !forceFade && hadBootSplashRef.current && sameAsBoot
        ? 'none'
        : 'opacity 1600ms ease-out',
    };

    // Обычный режим (centerCrop): один слой на весь экран.
    // Раньше здесь был <img> с тем же backgroundImage: картинка рисовалась дважды —
    // фоном (cover) и самим тегом в натуральную величину слева сверху.
    if (!smearMode) {
      return <div key={src} style={bgStyle} />;
    }

    // Smear режим: размытый cover-слой позади + чёткий contain-слой по центру
    return (
      <div key={src} style={{ ...bgStyle, backgroundImage: 'none' }}>
        <div style={{
          position: 'absolute', inset: 0,
          backgroundImage: `url(${src})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat',
          filter: 'blur(40px)',
          opacity: 0.3,
        }} />
        <div style={{
          position: 'absolute', inset: 0,
          backgroundImage: `url(${src})`,
          backgroundSize: 'contain',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat',
        }} />
      </div>
    );
  };

  const timeStr = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const dateStr = now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });

  // Палитра надписей по яркости картинки — как в Android applyTextPalette.
  // Без картинки (выключено «Картинка на заставке») — по теме: светлая тема → тёмные надписи.
  const cleanLight = isLightThemeNow();
  const topLight = bgEnabled ? bgLuma.topLight : cleanLight;
  const bottomLight = bgEnabled ? bgLuma.bottomLight : cleanLight;
  const primaryText = topLight ? 'rgba(0,0,0,0.95)' : '#fff';
  const secondaryText = topLight ? 'rgba(0,0,0,0.85)' : 'rgba(255,255,255,0.85)';
  const textShadow = topLight ? '0 1px 6px rgba(255,255,255,0.8)' : '0 1px 6px rgba(0,0,0,0.6)';
  // Чистый фон без картинки: тот же градиент, что у заставки вида 2.0 (по теме и палитре).
  const cleanBgStyle: React.CSSProperties = cleanLight
    ? {
        background: `radial-gradient(95% 62% at 100% 0%, color-mix(in srgb, var(--p-outline) 36%, transparent) 0%, transparent 66%), radial-gradient(95% 62% at 0% 100%, color-mix(in srgb, var(--p-circle) 34%, transparent) 0%, transparent 66%), linear-gradient(180deg, #ffffff 0%, #eff8f5 45%, #d9efe6 100%)`,
      }
    : {
        background: `radial-gradient(120% 130% at 100% 0%, color-mix(in srgb, var(--p-outline) 22%, transparent) 0%, transparent 48%), linear-gradient(180deg, #141718 0%, #000 62%)`,
      };

  // ---------- Вид 2.0 (превью): кольцевые часы, полоса с бегуном ----------
  // Фон заставки — как в Лаунчере 1: свои картинки > выбранная > картинка дня.
  // На картинке надписи/часы/полоса перекрашиваются по её яркости (primaryText…).
  if (v2) {
    const hourAngle = (now.getHours() % 12) * 30 + now.getMinutes() * 0.5;
    const minAngle = now.getMinutes() * 6 + now.getSeconds() * 0.1;
    const show = loaded && startButtonVisible;
    const onPhoto = bgEnabled && !!bgSrc && (bgReady || bgIndex < 0);
    const v2Text = onPhoto ? primaryText : undefined;
    const v2Text2 = onPhoto ? secondaryText : undefined;
    const v2Shadow = onPhoto ? textShadow : undefined;
    const ringOuter = onPhoto ? (topLight ? 'rgba(0,0,0,0.38)' : 'rgba(255,255,255,0.38)') : 'var(--v2-hair-strong)';
    const ringInner = onPhoto ? (topLight ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.22)') : 'var(--v2-hair)';
    const tickColor = onPhoto ? (topLight ? 'rgba(0,0,0,0.75)' : 'rgba(255,255,255,0.8)') : 'var(--color-text-secondary)';
    const hourColor = onPhoto ? (topLight ? '#0a0c0d' : '#ffffff') : 'var(--color-text-main)';
    return (
      <div id="rootSplash" className="fixed inset-0 z-50 v2-splash" onContextMenu={e => e.preventDefault()}>
        {bgEnabled && renderBg(true)}
        <div className="v2-splash-glow" />
        {/* Подложки под текстом на картинке — как в Лаунчере 1 */}
        {onPhoto && (
          <>
            <div
              style={{
                position: 'absolute', top: 0, left: 0, right: 0, height: '55%',
                background: `linear-gradient(to bottom, ${topLight ? 'rgba(255,255,255,0.70)' : 'rgba(0,0,0,0.45)'}, transparent)`,
                pointerEvents: 'none', transition: 'background 400ms ease',
              }}
            />
            <div
              style={{
                position: 'absolute', bottom: 0, left: 0, right: 0, height: '28%',
                background: `linear-gradient(to bottom, transparent, ${bottomLight ? 'rgba(255,255,255,0.70)' : 'rgba(0,0,0,0.55)'})`,
                pointerEvents: 'none', transition: 'background 400ms ease',
              }}
            />
          </>
        )}
        <div className="v2-splash-head" style={{ opacity: showGreeting ? 1 : 0, transition: 'opacity 400ms ease-out' }}>
          <div className="v2-splash-greet" style={{ color: v2Text, textShadow: v2Shadow, transition: 'color 400ms ease' }}>{greetingFor(now.getHours())}</div>
          {userName && <div className="v2-splash-name" style={{ color: v2Text2, textShadow: v2Shadow, transition: 'color 400ms ease' }}>{userName}</div>}
          <p className="v2-splash-quote" style={{ color: v2Text2, textShadow: v2Shadow, transition: 'color 400ms ease' }}>{quote}</p>
        </div>
        {clockEnabled && (
          clockMode === 'digital' ? (
            <div className="v2-splash-clock" style={{ display: 'grid', placeItems: 'center', position: 'relative' }}>
              <div className="v2-clock" style={{ fontSize: 44, color: v2Text, textShadow: v2Shadow, transition: 'color 400ms ease' }}>
                {now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
              </div>
            </div>
          ) : (
            <div className="v2-splash-clock" style={{ position: 'relative' }}>
              <svg viewBox="0 0 164 164" fill="none" aria-hidden="true">
                <circle cx="82" cy="82" r="78" stroke={ringOuter} strokeWidth="1.5" />
                <circle cx="82" cy="82" r="70" stroke={ringInner} strokeWidth="1" />
                <g stroke={tickColor} strokeWidth="2.4" strokeLinecap="round">
                  {Array.from({ length: 12 }, (_, i) => (
                    <path key={i} d="M82 10v7" transform={`rotate(${i * 30} 82 82)`} />
                  ))}
                </g>
                <path d="M82 82V50" stroke={hourColor} strokeWidth="4.5" strokeLinecap="round" transform={`rotate(${hourAngle} 82 82)`} />
                <path d="M82 82V34" stroke="var(--p-circle)" strokeWidth="2.6" strokeLinecap="round" transform={`rotate(${minAngle} 82 82)`} />
                <circle cx="82" cy="82" r="5" fill="var(--p-circle)" />
              </svg>
            </div>
          )
        )}
        {barVisible && (
          <div className="v2-splash-bar-wrap">
            <div
              className="v2-splash-bar"
              style={onPhoto ? { background: bottomLight ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.2)' } : undefined}
            >
              <i
                style={{
                  width: `${progress}%`,
                  ...(onPhoto ? { background: bottomLight ? 'rgba(0,0,0,0.8)' : '#fff' } : {}),
                }}
              />
              <b className="v2-splash-runner" style={{ left: `${progress}%` }} />
            </div>
          </div>
        )}
        <button
          id="btnStartSplash"
          onClick={handleStart}
          className="v2-splash-start"
          style={{
            opacity: show ? 1 : 0,
            transform: show ? 'scale(1)' : 'scale(0.7)',
            pointerEvents: show ? 'auto' : 'none',
          }}
        >
          Старт
        </button>
        <div
          className="v2-splash-ver"
          style={onPhoto ? { color: bottomLight ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.55)' } : undefined}
        >
          v{__APP_VERSION__} · {__BUILD_STAMP__}
        </div>
      </div>
    );
  }

  return (
    <div id="rootSplash" className="fixed inset-0 z-50 bg-black" style={!bgEnabled ? cleanBgStyle : undefined} onContextMenu={e => e.preventDefault()} onMouseDown={e => { if (e.button === 2) toggleBgMode(); }}>
      {/* Долгий тап / правый клик — переключение режима фона */}
      <div
        className="absolute inset-0"
        onMouseDown={e => { if (e.button === 2) e.preventDefault(); }}
        onContextMenu={e => { e.preventDefault(); toggleBgMode(); }}
        onTouchStart={e => {
          const touch = e.touches[0];
          (window as any).__longPressTimer = setTimeout(() => {
            toggleBgMode();
            navigator.vibrate?.(50);
          }, 500);
        }}
        onTouchEnd={e => { clearTimeout((window as any).__longPressTimer); }}
        onTouchMove={e => { clearTimeout((window as any).__longPressTimer); }}
      />

      {/* Фон */}
      {bgEnabled && renderBg()}

      {/* Подложки под текстом: от плотного края к прозрачной середине.
          На светлой картинке — белая дымка, на тёмной — чёрная. */}
      <div
        style={{
          position: 'absolute', top: 0, left: 0, right: 0, height: '55%',
          background: `linear-gradient(to bottom, ${topLight ? 'rgba(255,255,255,0.70)' : 'rgba(0,0,0,0.45)'}, transparent)`,
          pointerEvents: 'none', transition: 'background 400ms ease',
        }}
      />
      <div
        style={{
          position: 'absolute', bottom: 0, left: 0, right: 0, height: '28%',
          background: `linear-gradient(to bottom, transparent, ${bottomLight ? 'rgba(255,255,255,0.70)' : 'rgba(0,0,0,0.55)'})`,
          pointerEvents: 'none', transition: 'background 400ms ease',
        }}
      />

      {/* Прогресс-бар + бегунок (снизу, margins как в XML: 48dp start/end, 124dp bottom).
          После завершения анимации Android скрывает прогресс (INVISIBLE) и бегунка (GONE). */}
      {barVisible && (
      <div
        className="absolute bottom-0 left-0 right-0"
        style={{
          paddingBottom: '124px',
          paddingLeft: '48px',
          paddingRight: '48px',
          pointerEvents: 'none',
        }}
      >
        <div
          className="w-full h-[5px] rounded-full overflow-hidden"
          style={{ background: bottomLight ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.2)' }}
        >
          <div
            className="h-full transition-all duration-100"
            style={{ width: `${progress}%`, background: bottomLight ? 'rgba(0,0,0,0.8)' : '#fff' }}
          />
        </div>
        {/* Бегунок: 26px, позиции по progress, кадры 1-3 */}
        <div
          className="absolute -top-6 left-0 w-[24px] h-[24px]"
          style={{
            transform: `translateX(${Math.max(0, (progress / 100) * (window.innerWidth - 96 - 24))}px)`,
            filter: bottomLight ? 'brightness(0)' : 'brightness(0) invert(1)',
          }}
        >
          <img
            src={asset(`icons/ic_runner_${Math.min(3, Math.max(1, Math.floor(runnerPos / 34) + 1))}.svg`)}
            alt=""
            className="w-full h-full"
            style={{ imageRendering: 'pixelated' }}
          />
        </div>
      </div>
      )}

      {/* Приветствие + имя + пожелание + часы (появляются после завершения анимации прогресса) */}
      <div
        className="absolute top-0 left-0 right-0 flex flex-col items-center text-center"
        style={{
          paddingTop: '56px',
          paddingLeft: '32px',
          paddingRight: '32px',
          opacity: showGreeting ? 1 : 0,
          transition: 'opacity 400ms ease-out',
          pointerEvents: 'none',
        }}
      >
        <h1
          className="text-[30px] font-bold leading-tight"
          style={{ color: primaryText, textShadow, transition: 'color 400ms ease' }}
        >
          {greetingFor(now.getHours())}
        </h1>
        {userName && (
          <div
            className="mt-1 text-[18px]"
            style={{ color: secondaryText, textShadow, transition: 'color 400ms ease' }}
          >
            {userName}
          </div>
        )}
        <p
          className="mt-3 text-[15px] leading-snug max-w-[90%]"
          style={{ color: secondaryText, textShadow, transition: 'color 400ms ease' }}
        >
          {quote}
        </p>
        {clockEnabled && (
          <div className="mt-4">
            {clockMode === 'digital' ? (
              <DigitalClockSplash style={clockStyleDigital} light={topLight} />
            ) : (
              <AnalogClockSplash size={170} style={clockStyleAnalog} light={topLight} />
            )}
          </div>
        )}
      </div>

      {/* Кнопка СТАРТ (появляется после завершения анимации прогресса) */}
      <button
        id="btnStartSplash"
        onClick={handleStart}
        className="absolute bottom-0 left-1/2 mb-[40px] w-[220px] h-[54px] rounded-[27px] text-[18px] font-bold"
        style={{
          transform: 'translateX(-50%)',
          background: circleColor,
          color: onCircleColor,
          opacity: (loaded && startButtonVisible) ? 1 : 0,
          scale: (loaded && startButtonVisible) ? 1 : 0.7,
          transition: 'opacity 350ms ease-out, transform 350ms ease-out',
          pointerEvents: (loaded && startButtonVisible) ? 'auto' : 'none',
          boxShadow: '0 4px 16px rgba(0,0,0,0.3)',
        }}
      >
        Старт
      </button>

      {/* Версия сборки — сразу видно, свежая версия или старая из кэша */}
      <div
        className="absolute left-3 text-[10px]"
        style={{
          bottom: 'calc(4px + env(safe-area-inset-bottom, 0px))',
          color: bottomLight ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.45)',
          transition: 'color 400ms ease',
        }}
      >
        v{__APP_VERSION__} · {__BUILD_STAMP__}
      </div>
    </div>
  );
}