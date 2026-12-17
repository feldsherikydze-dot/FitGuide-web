// FitGuide Web — «Вид 2.0» (превью).
//
// Переключатель в Настройках: fitguide_web_visual2 = '1' → на <html> вешается
// data-visual="v2". CSS и экраны под этим флагом рисуют новый визуальный язык
// из ПРОТОТИП-ВИЗУАЛА-2.0.html, без флага приложение выглядит как раньше.
// Данные, маршруты и логика не меняются — только оформление.

import { useEffect, useState } from 'react';
import { getString, setString } from './storage';

export const V2_KEY = 'visual2';
export const V2_EVENT = 'fg-visual2';

export function isV2(): boolean {
  try {
    return getString(V2_KEY, '0') === '1';
  } catch {
    return false;
  }
}

/** Ставит/снимает data-visual="v2" на <html> (CSS подхватывает сразу). */
export function applyV2(on: boolean = isV2()): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (on) root.setAttribute('data-visual', 'v2');
  else root.removeAttribute('data-visual');
  // Фон окна (полосы PWA, overscroll) — те же цвета, что в index.html.
  const light = root.getAttribute('data-theme') === 'light' ||
    (!root.hasAttribute('data-theme') && !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches));
  const bg = light ? (on ? '#eef4f1' : '#F5F8F6') : (on ? '#090b0d' : '#0D0F11');
  root.style.backgroundColor = bg;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', bg);
}

export function setV2(on: boolean): void {
  setString(V2_KEY, on ? '1' : '0');
  applyV2(on);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(V2_EVENT));
}

/** Реактивное значение флага: перерисовывает компонент при переключении. */
export function useV2(): boolean {
  const [on, setOn] = useState<boolean>(() => isV2());
  useEffect(() => {
    const sync = () => setOn(isV2());
    window.addEventListener(V2_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(V2_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return on;
}
