// FitGuide Web — картинки и CSV для «Поделиться днём» и «Отчёт для тренера».
//
// Тот же смысл, что в Android ShareCard: PNG 1080 px с цветами текущей темы,
// плюс CSV по строкам журнала. Рисуем на canvas, отдаём Blob на скачивание.

import type { Exercise, JournalEntry } from '../data/types';
import { computeVolume, statusColor, type VolumeRow } from './volume';
import type { CoachReportData } from './report';

const W = 1080;
const M = 56;
const RADIUS = 44;
const SANS = '"Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';

interface Pal {
  bg: string;
  main: string;
  dim: string;
  accent: string;
  outline: string;
}

function pal(): Pal {
  const cs = getComputedStyle(document.documentElement);
  const get = (key: string, fallback: string) => cs.getPropertyValue(key).trim() || fallback;
  return {
    bg: get('--p-labels', '#ffffff'),
    main: get('--p-labels-text', '#1b1e20'),
    dim: get('--color-text-secondary', '#6e767b'),
    accent: get('--p-circle', '#2c8555'),
    outline: get('--p-outline', '#bfcfc4'),
  };
}

function setFont(ctx: CanvasRenderingContext2D, px: number, weight = 600) {
  ctx.font = `${weight} ${px}px ${SANS}`;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = (text || '').split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  let s = text || '';
  if (ctx.measureText(s).width <= maxWidth) return s;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) {
    s = s.slice(0, -1);
  }
  return `${s}…`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawLine(ctx: CanvasRenderingContext2D, y: number, p: Pal) {
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.strokeStyle = p.outline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(M, y);
  ctx.lineTo(W - M, y);
  ctx.stroke();
  ctx.restore();
}

function newCanvas(height: number, p: Pal): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = Math.round(height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.fillStyle = p.bg;
  roundRect(ctx, 0, 0, W, canvas.height, RADIUS);
  ctx.fill();
  return { canvas, ctx };
}

function minutes(sec?: number): string {
  const min = Math.floor(Math.max(0, sec || 0) / 60);
  return min > 0 ? `${min} мин` : '<1 мин';
}

function setsOf(e: JournalEntry): number {
  return (e.items || []).reduce((sum, it) => sum + Math.max(1, it.sets || 1), 0);
}

function tonnageOf(e: JournalEntry): number {
  return (e.items || []).reduce(
    (sum, it) => sum + (it.weightKg || 0) * (it.reps || 0) * Math.max(1, it.sets || 1), 0);
}

function fmtNum(v: number): string {
  return Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1);
}

function muscleLine(rows: VolumeRow[]): string {
  return rows.map(r => `${r.name} ${r.sets}`).join(' · ');
}

// ---------------------------------------------------------------- день

export function dayCardPng(
  e: JournalEntry,
  exercises: Exercise[],
  groupNames?: Record<string, string>,
): Promise<Blob> {
  const p = pal();
  const date = new Date(e.date).toLocaleString('ru-RU', {
    day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  const title = (e.title || 'Тренировка').trim();
  const stats = `${(e.items || []).length} упр. · ${setsOf(e)} подх. · ${fmtNum(tonnageOf(e))} кг · ${minutes(e.durationSec)}`;
  const muscles = muscleLine(computeVolume([e], exercises, groupNames));

  // Высоту считаем после измерения переносов.
  const probe = document.createElement('canvas').getContext('2d');
  if (!probe) throw new Error('canvas');
  setFont(probe, 32, 400);
  const muscleLines = wrap(probe, muscles, W - M * 2);
  let height = M + 46 + 62 + 52 + 40 + 30 + 24;
  height += (e.items || []).length * (50 + 36);
  height += 40 + 30 + muscleLines.length * 40;
  height += 44 + 30 + 56;

  const { canvas, ctx } = newCanvas(height, p);

  let y = M + 34;
  setFont(ctx, 30, 700);
  ctx.fillStyle = p.accent;
  ctx.fillText('FitGuide · тренировка', M, y);
  y += 56;
  setFont(ctx, 48, 700);
  ctx.fillStyle = p.main;
  ctx.fillText(date, M, y);
  y += 50;
  setFont(ctx, 36, 400);
  ctx.fillStyle = p.dim;
  ctx.fillText(ellipsize(ctx, title, W - M * 2), M, y);
  y += 40;
  setFont(ctx, 30, 400);
  ctx.fillText(stats, M, y);
  y += 28;
  drawLine(ctx, y, p);
  y += 26;

  for (const it of e.items || []) {
    y += 46;
    setFont(ctx, 38, 700);
    ctx.fillStyle = p.main;
    ctx.fillText(ellipsize(ctx, it.exercise || '', W - M * 2), M, y);
    y += 34;
    setFont(ctx, 30, 400);
    ctx.fillStyle = p.dim;
    const sub = it.weightKg > 0.01
      ? `${Math.max(1, it.sets || 1)}×${it.reps} · ${fmtNum(it.weightKg)} кг`
      : `${Math.max(1, it.sets || 1)}×${it.reps} · своё тело`;
    ctx.fillText(sub, M, y);
  }

  y += 44;
  setFont(ctx, 27, 700);
  ctx.fillStyle = p.dim;
  ctx.fillText('ПРОКАЧАЛИ', M, y);
  y += 6;
  setFont(ctx, 32, 400);
  ctx.fillStyle = p.main;
  for (const line of muscleLines) {
    y += 40;
    ctx.fillText(line, M, y);
  }

  setFont(ctx, 27, 400);
  ctx.fillStyle = p.dim;
  ctx.fillText('FitGuide — карманный тренер', M, canvas.height - 40);

  return toBlob(canvas);
}

// ---------------------------------------------------------------- отчёт

export function reportCardPng(d: CoachReportData): Promise<Blob> {
  const p = pal();
  const progressLines = d.progress.length ? d.progress : ['Пока мало данных для прогресса — нужно 2+ записи по упражнению.'];
  const plateauLines = d.plateaus.length ? d.plateaus : ['Плато нет — рост идёт.'];

  let height = M + 46 + 62 + 44 + 40 + 30 + 24;
  height += 40 + d.volume.length * 46;
  height += 44 + 40 + progressLines.length * 40;
  height += 44 + 40 + plateauLines.length * 40;
  height += 44 + 30 + 56;

  const { canvas, ctx } = newCanvas(height, p);

  let y = M + 34;
  setFont(ctx, 30, 700);
  ctx.fillStyle = p.accent;
  ctx.fillText('FitGuide · отчёт для тренера', M, y);
  y += 56;
  setFont(ctx, 44, 700);
  ctx.fillStyle = p.main;
  ctx.fillText('Последние 7 дней', M, y);
  y += 44;
  setFont(ctx, 30, 400);
  ctx.fillStyle = p.dim;
  ctx.fillText(`Тренировок: ${d.workouts} · Подходов: ${d.sets} · Объём: ${fmtNum(d.tonnage)} кг`, M, y);
  y += 26;
  drawLine(ctx, y, p);
  y += 32;

  setFont(ctx, 27, 700);
  ctx.fillStyle = p.accent;
  ctx.fillText('ОБЪЁМ ЗА НЕДЕЛЮ', M, y);
  for (const r of d.volume) {
    y += 46;
    setFont(ctx, 30, 400);
    ctx.fillStyle = p.main;
    ctx.fillText(r.name, M, y);
    const val = r.max ? `${r.sets} · ${r.min}–${r.max}` : String(r.sets);
    setFont(ctx, 30, 700);
    ctx.fillStyle = statusColor(r);
    ctx.fillText(val, W - M - ctx.measureText(val).width, y);
  }

  y += 44;
  setFont(ctx, 27, 700);
  ctx.fillStyle = p.accent;
  ctx.fillText('ПРОГРЕСС E1RM ЗА 30 ДНЕЙ', M, y);
  y += 4;
  setFont(ctx, 30, 400);
  ctx.fillStyle = p.dim;
  for (const line of progressLines) {
    y += 40;
    ctx.fillText(ellipsize(ctx, line, W - M * 2), M, y);
  }

  y += 44;
  setFont(ctx, 27, 700);
  ctx.fillStyle = p.accent;
  ctx.fillText('ПЛАТО', M, y);
  y += 4;
  setFont(ctx, 30, 400);
  ctx.fillStyle = p.dim;
  for (const line of plateauLines) {
    y += 40;
    ctx.fillText(ellipsize(ctx, line, W - M * 2), M, y);
  }

  setFont(ctx, 27, 400);
  ctx.fillStyle = p.dim;
  ctx.fillText('FitGuide — карманный тренер', M, canvas.height - 40);

  return toBlob(canvas);
}

// ---------------------------------------------------------------- CSV

/** CSV журнала: строка на подход-упражнение, как в Android. С BOM для Excel. */
export function journalCsv(entries: JournalEntry[]): string {
  const esc = (v: string) => (/[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const day = (ts: number) => {
    const d = new Date(ts);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mm}-${dd}`;
  };
  const clock = (ts: number) => {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  const rows = [
    'Дата;Время;Тренировка;Упражнение;Вес кг;Повторы;Подходы;Тоннаж кг;Длительность мин',
  ];
  const sorted = [...entries].sort((a, b) => a.date - b.date);
  for (const e of sorted) {
    const min = Math.round((e.durationSec || 0) / 60);
    if (!e.items?.length) {
      rows.push(`${day(e.date)};${clock(e.date)};${esc(e.title || '')};;;;;${min}`);
      continue;
    }
    for (const it of e.items) {
      const sets = Math.max(1, it.sets || 1);
      rows.push([
        day(e.date), clock(e.date), esc(e.title || ''), esc(it.exercise || ''),
        fmtNum(it.weightKg || 0), String(it.reps || 0), String(sets),
        fmtNum((it.weightKg || 0) * (it.reps || 0) * sets), String(min),
      ].join(';'));
    }
  }
  return `\uFEFF${rows.join('\n')}\n`;
}

// ---------------------------------------------------------------- файлы

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('png'))), 'image/png');
  });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadText(text: string, filename: string, mime = 'text/csv;charset=utf-8') {
  downloadBlob(new Blob([text], { type: mime }), filename);
}

/** Имя файла дня: fitguide-day-YYYY-MM-DD. */
export function dayFileStamp(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
