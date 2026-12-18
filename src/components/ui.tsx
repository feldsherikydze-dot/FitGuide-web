// FitGuide Web — общие компоненты интерфейса (порт Android-разметки)

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { clsx } from 'clsx';
import {
  slotColor, circleGradient, topBarGradient, presetGradient, contrastOn, withAlpha, onGradient,
  subscribePalette, getPalette, PRIMARY_COLORS, PRESET_PRIMARY_DARK, PRESET_TINTS, PRESET_TINTS_DARK,
  type SlotName,
} from '../core/palette';

// ---------------------------------------------------------------- палитра

/**
 * Путь к файлу в public — относительный.
 * Приложение может лежать в подпапке (GitHub Pages /repo/): абсолютный
 * asset('icons/x.svg') ушёл бы в корень домена и дал 404.
 */
export function asset(path: string): string {
  const base = import.meta.env.BASE_URL || './';
  return base.endsWith('/') ? `${base}${path}` : `${base}/${path}`;
}

/** Подставляет цвета палитры в CSS-переменные. */
export function usePaletteVars() {
  const [, force] = useState(0);
  useEffect(() => subscribePalette(() => force(x => x + 1)), []);

  const outline = slotColor('outline');
  const labels = slotColor('labelsButtons');
  const labelsText = slotColor('labelsText');
  const circle = slotColor('circleIcons');
  const circleGrad = circleGradient();
  const grad = topBarGradient();
  const presetGrad = presetGradient();

  const root = document.documentElement;
  root.style.setProperty('--p-outline', outline);
  root.style.setProperty('--p-labels', labels);
  root.style.setProperty('--p-labels-text', labelsText);
  root.style.setProperty('--p-circle', circle);
  root.style.setProperty('--p-circle-from', circleGrad.from);
  root.style.setProperty('--p-circle-to', circleGrad.to);
  root.style.setProperty('--p-grad-from', grad.from);
  root.style.setProperty('--p-grad-to', grad.to);
  root.style.setProperty('--p-preset-grad-from', presetGrad.from);
  root.style.setProperty('--p-preset-grad-to', presetGrad.to);
  // Текст поверх градиентного баннера (bg_banner): на бирюзе textMain и
  // preset-primary сливались с фоном — цвет считаем от самого градиента.
  root.style.setProperty('--p-on-grad', onGradient());
  root.style.setProperty('--p-on-grad-soft', withAlpha(onGradient(), 0.8));
  // Primary/tint пресета: в CSS выбирается светлый или тёмный вариант по data-theme.
  const pi = getPalette().primary;
  root.style.setProperty('--p-preset-primary-light', PRIMARY_COLORS[pi] ?? PRIMARY_COLORS[0]);
  root.style.setProperty('--p-preset-primary-dark', PRESET_PRIMARY_DARK[pi] ?? PRESET_PRIMARY_DARK[0]);
  root.style.setProperty('--p-preset-tint-light', PRESET_TINTS[pi] ?? PRESET_TINTS[0]);
  root.style.setProperty('--p-preset-tint-dark', PRESET_TINTS_DARK[pi] ?? PRESET_TINTS_DARK[0]);
  // Авто-контраст к заливкам (как contrastOn в Android)
  root.style.setProperty('--p-on-outline', contrastOn(outline));
  root.style.setProperty('--p-on-labels', contrastOn(labels));
  root.style.setProperty('--p-on-labels-soft', withAlpha(contrastOn(labels), 0.8));
  root.style.setProperty('--p-on-circle', contrastOn(circle));
  root.style.setProperty('--p-on-circle-soft', withAlpha(contrastOn(circle), 0.8));
  // Приглушённый цвет надписей (D) — для placeholder'ов и второстепенного текста
  root.style.setProperty('--p-labels-text-soft', withAlpha(labelsText, 0.7));
  root.style.setProperty('--p-ripple', hexToRgba(labels, 0.12));
}

export function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  if (h.length < 6) return `rgba(0,0,0,${alpha})`;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

// ---------------------------------------------------------------- иконка-маска

/**
 * Иконка через CSS mask: цвет задаётся снаружи, поэтому иконка перекрашивается
 * вместе с палитрой (в Android вектор заливается цветом темы).
 */
export function MaskIcon({ src, color, gradient, size = 24, className }: {
  src: string; color?: string; gradient?: string; size?: number; className?: string;
}) {
  return (
    <span
      className={clsx('block flex-shrink-0', className)}
      style={{
        width: size, height: size,
        WebkitMaskImage: `url(${src})`, maskImage: `url(${src})`,
        WebkitMaskSize: 'contain', maskSize: 'contain',
        WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat',
        WebkitMaskPosition: 'center', maskPosition: 'center',
        ...(gradient ? { backgroundImage: gradient } : { backgroundColor: color }),
      }}
    />
  );
}

// ---------------------------------------------------------------- верхняя панель

export function TopBar({ title, subtitle, right }: {
  title: string; subtitle?: string; right?: ReactNode;
}) {
  return (
    <header className="fg-topbar safe-top px-5 pt-2.5 pb-2.5 flex items-center gap-2 sticky top-0 z-30">
      <div className="flex-1 min-w-0">
        <div className="fg-topbar-title truncate">{title}</div>
        {subtitle && <div className="fg-topbar-sub truncate">{subtitle}</div>}
      </div>
      {right}
    </header>
  );
}

/**
 * Шапка внутреннего экрана — как в Android: стрелка назад + заголовок цветом (D).
 * Заголовки берутся из strings.xml (title_*).
 */
export function PageHeader({ title, subtitle, right, onBack }: {
  title: string; subtitle?: string; right?: ReactNode; onBack?: () => void;
}) {
  const navigate = useNavigate();
  return (
    <div className="fg-pagehead sticky top-0 z-30 flex items-center px-2 pb-1 w-full safe-top-1 bg-[var(--color-bg)]">
      <button
        onClick={() => (onBack ? onBack() : navigate('/'))}
        className="w-12 h-12 flex items-center justify-center rounded-full active:bg-black/5 flex-shrink-0"
        aria-label="Назад"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--p-labels-text)" strokeWidth="2.5"
          strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
      </button>
      <div className="ml-1 flex-1 min-w-0">
        <div className="text-[20px] font-bold truncate" style={{ color: 'var(--p-labels-text)' }}>
          {title}
        </div>
        {subtitle && (
          <div className="text-[12px] leading-snug line-clamp-2" style={{ color: 'var(--color-text-secondary)' }}>
            {subtitle}
          </div>
        )}
      </div>
      {right}
    </div>
  );
}

/** Кнопка-иконка в шапке: значок — авто-контраст к градиенту (C). */
export function TopBarButton({ onClick, icon, label }: { onClick: () => void; icon: string; label: string }) {
  return (
    <button onClick={onClick} aria-label={label} className="p-2.5 rounded-full active:bg-white/15 flex-shrink-0">
      <MaskIcon src={icon} color="var(--p-on-circle)" size={26} />
    </button>
  );
}

/**
 * Карточка-строка внутреннего хаба — MaterialCardView из Android:
 * фон — ярлыки (B), обводка — контур (A), кружок — градиент (C),
 * значок в кружке — контур (A), заголовок — надписи (D), подпись — textSecondary.
 */
export function HubCard({ icon, title, subtitle, onClick }: {
  icon: string; title: string; subtitle: string; onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="fg-hubcard w-full text-left flex items-center gap-3 p-3.5 mb-2.5 rounded-[18px] active:opacity-80"
      style={{ background: 'var(--p-labels)', border: '1px solid var(--p-outline)' }}
    >
      <span
        className="w-[42px] h-[42px] rounded-full flex items-center justify-center flex-shrink-0"
        style={{ background: 'linear-gradient(135deg, var(--p-circle-from), var(--p-circle-to))' }}
      >
        <MaskIcon src={icon} color="var(--p-outline)" size={22} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-bold leading-tight" style={{ color: 'var(--p-labels-text)' }}>
          {title}
        </span>
        <span className="block text-[12px] mt-0.5 leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
          {subtitle}
        </span>
      </span>
    </button>
  );
}

/** Заголовок раздела внутри хаба (13sp bold, цвет надписей (D)). */
export function HubSection({ children }: { children: ReactNode }) {
  return (
    <div className="fg-hubsec mt-4 mb-0.5 text-[13px] font-bold" style={{ color: 'var(--p-labels-text)' }}>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------- плитка ярлыка

export interface ToolDef {
  key: string;
  title: string;
  subtitle: string;
  icon: string;
  to: string;
}

export function ToolTile({ tool }: { tool: ToolDef }) {
  return (
    <Link to={tool.to} className="block">
      <div className="fg-tile min-h-[172px] flex flex-col items-center text-center px-4 py-[18px] h-full">
        <div className="fg-circle">
          <MaskIcon src={tool.icon} color="var(--p-outline)" size={26} />
        </div>
        {/* Как в APK: заголовок и подпись переносятся целиком, без обрезки.
            На узком экране iPhone «Карманный тренер» не влезал в одну строку
            и обрезался многоточием. */}
        <div className="mt-3 text-[15px] font-bold leading-tight break-words" style={{ color: 'var(--p-on-labels)' }}>
          {tool.title}
        </div>
        <div className="mt-0.5 text-[12px] leading-snug break-words" style={{ color: 'var(--p-on-labels-soft)' }}>
          {tool.subtitle}
        </div>
      </div>
    </Link>
  );
}

// ---------------------------------------------------------------- мини-плеер

export interface MiniPlayerState {
  title: string;
  subtitle: string;
  playing: boolean;
  /** Нет трека — транспорт (назад/дальше/стоп) скрыт. */
  idle?: boolean;
  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onOpen?: () => void;
}

/**
 * Мини-плеер из mini_player.xml: карточка (B) с обводкой (A), значок,
 * название/исполнитель, транспорт и закрытие. Тап по карточке открывает
 * полный экран «Плеер», как miniPlayerHost в MainActivity.
 */
export function MiniPlayer({ state }: { state: MiniPlayerState }) {
  // Без трека перелистывать/закрывать нечего — прячем кнопки, иначе подписи
  // обрезаются на узком экране (как и в Android-макете mini_player).
  const idle = state.idle === true;
  return (
    <div className="px-4 my-1">
      <div
        className="fg-miniplayer flex items-center gap-1.5 py-1.5 pl-4 pr-1.5"
        role="button"
        tabIndex={0}
        onClick={state.onOpen}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') state.onOpen?.(); }}
        style={{ cursor: state.onOpen ? 'pointer' : 'default' }}
      >
        <div className="w-11 h-11 rounded-[12px] flex items-center justify-center flex-shrink-0"
          style={{ background: 'var(--color-surface-variant)' }}>
          <MaskIcon src={asset('icons/ic_music.svg')} color="var(--p-labels-text)" size={24} />
        </div>
        <div className="flex-1 min-w-0 pl-1">
          <div className="text-[15px] font-bold truncate" style={{ color: 'var(--color-text-main)' }}>
            {state.title}
          </div>
          <div className="text-[12px] truncate mt-px" style={{ color: 'var(--color-text-secondary)' }}>
            {state.subtitle}
          </div>
        </div>
        {!idle && (
        <button
          onClick={e => { e.stopPropagation(); state.onPrev(); }}
          aria-label="Назад"
          className="w-10 h-10 flex items-center justify-center rounded-full active:bg-black/10 flex-shrink-0"
        >
          <MaskIcon src={asset('icons/ic_skip_prev.svg')} color="var(--p-labels-text)" size={24} />
        </button>
        )}
        <button
          onClick={e => { e.stopPropagation(); state.onToggle(); }}
          aria-label="Играть / пауза"
          className="w-[46px] h-[46px] flex items-center justify-center rounded-full active:bg-black/10 flex-shrink-0"
        >
          <MaskIcon src={asset(state.playing ? 'icons/ic_pause.svg' : 'icons/ic_play.svg')} color="var(--p-labels-text)" size={26} />
        </button>
        {!idle && (
        <button
          onClick={e => { e.stopPropagation(); state.onNext(); }}
          aria-label="Дальше"
          className="w-10 h-10 flex items-center justify-center rounded-full active:bg-black/10 flex-shrink-0"
        >
          <MaskIcon src={asset('icons/ic_skip_next.svg')} color="var(--p-labels-text)" size={24} />
        </button>
        )}
        {!idle && (
        <button
          onClick={e => { e.stopPropagation(); state.onClose(); }}
          aria-label="Остановить"
          className="w-10 h-10 flex items-center justify-center rounded-full active:bg-black/10 flex-shrink-0"
        >
          <MaskIcon src={asset('icons/ic_close.svg')} color="var(--p-labels-text)" size={24} />
        </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- поле поиска

export function SearchField({ value, onChange, placeholder, onFocus }: {
  value: string; onChange: (v: string) => void; placeholder: string; onFocus?: () => void;
}) {
  return (
    <div className="px-4 my-1">
      <div className="relative">
        <input
          type="text"
          value={value}
          onChange={e => onChange(e.target.value)}
          onFocus={onFocus}
          placeholder={placeholder}
          className="fg-input pr-10"
        />
        {value && (
          <button
            onClick={() => onChange('')}
            aria-label="Очистить"
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full"
          >
            <img src={asset('icons/ic_close.svg')} alt="" className="w-4 h-4 opacity-50" />
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- аналоговые часы

export function AnalogClock({ size = 170, style = 'classic' }: { size?: number; style?: string }) {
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

  const ticks = Array.from({ length: 60 }, (_, i) => {
    const isHour = i % 5 === 0;
    const len = isHour ? 12 : 5;
    const w = isHour ? 2 : 1;
    return { i, isHour, len, w };
  });

  return (
    <svg width={size} height={size} viewBox="0 0 200 200" style={{ display: 'block' }}>
      <circle cx="100" cy="100" r="96" fill="none" stroke="rgba(255,255,255,0.95)" strokeWidth="3" />
      {ticks.map(t => {
        const a = (t.i * 6 - 90) * (Math.PI / 180);
        const r1 = 90, r2 = 90 - t.len;
        return (
          <line
            key={t.i}
            x1={100 + r1 * Math.cos(a)} y1={100 + r1 * Math.sin(a)}
            x2={100 + r2 * Math.cos(a)} y2={100 + r2 * Math.sin(a)}
            stroke="rgba(255,255,255,0.9)" strokeWidth={t.w} strokeLinecap="round"
          />
        );
      })}
      {/* часовая */}
      <line x1="100" y1="100"
        x2={100 + 45 * Math.cos((hourAngle - 90) * (Math.PI / 180))}
        y2={100 + 45 * Math.sin((hourAngle - 90) * (Math.PI / 180))}
        stroke="#fff" strokeWidth="6" strokeLinecap="round" />
      {/* минутная */}
      <line x1="100" y1="100"
        x2={100 + 70 * Math.cos((minAngle - 90) * (Math.PI / 180))}
        y2={100 + 70 * Math.sin((minAngle - 90) * (Math.PI / 180))}
        stroke="#fff" strokeWidth="4" strokeLinecap="round" />
      {/* секундная */}
      <line x1="100" y1="100"
        x2={100 + 78 * Math.cos((secAngle - 90) * (Math.PI / 180))}
        y2={100 + 78 * Math.sin((secAngle - 90) * (Math.PI / 180))}
        stroke="rgba(255,255,255,0.6)" strokeWidth="2" strokeLinecap="round" />
      <circle cx="100" cy="100" r="5" fill="#fff" />
    </svg>
  );
}

// ---------------------------------------------------------------- экран-обёртка

export function Screen({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={clsx('min-h-screen flex flex-col', className)}>
      {children}
    </div>
  );
}
