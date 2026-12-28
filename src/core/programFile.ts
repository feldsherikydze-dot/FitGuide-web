// FitGuide Web — файл программы .fitguide (обмен с Android).
//
// Формат: JSON c полями format/version/program (совпадает с ProgramFile.java).
// Импорт сверяет упражнения с базой: незнакомые слоты пропускаются и считаются
// в отчёте; имя программы при конфликте получает суффикс «(импорт)».

import type { Exercise, Program } from '../data/types';
import { newId } from './ids';
import { MAX_DROP_COUNT } from './superset';

export const PROGRAM_FILE_FORMAT = 'fitguide.program';
export const PROGRAM_FILE_VERSION = 1;

export function programFileJson(p: Program): string {
  return JSON.stringify({
    format: PROGRAM_FILE_FORMAT,
    version: PROGRAM_FILE_VERSION,
    exportedAt: Date.now(),
    program: p,
  }, null, 2);
}

export interface ProgramImportResult {
  program: Program;
  skipped: number;
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** Разбор файла. Бросает исключение, если это не файл FitGuide. */
export function parseProgramFile(
  raw: string,
  exercises: Exercise[],
  existing: Program[],
): ProgramImportResult {
  let root: any;
  try {
    root = JSON.parse(raw);
  } catch {
    throw new Error('json');
  }
  if (root?.format !== PROGRAM_FILE_FORMAT) {
    throw new Error('format');
  }
  const version = num(root.version);
  if (version < 1 || version > PROGRAM_FILE_VERSION) {
    throw new Error('version');
  }
  const src = root.program;
  if (!src || typeof src !== 'object') {
    throw new Error('program');
  }

  const byName = new Map<string, Exercise>();
  for (const ex of exercises) {
    byName.set(ex.name.trim().toLowerCase(), ex);
  }

  let skipped = 0;
  const phases = (Array.isArray(src.phases) ? src.phases : []).map((ph: any) => ({
    weekStart: num(ph?.weekStart, 1),
    weekEnd: num(ph?.weekEnd, 1),
    label: str(ph?.label),
    scheme: str(ph?.scheme),
    deload: !!ph?.deload,
    days: (Array.isArray(ph?.days) ? ph.days : []).map((d: any) => ({
      title: str(d?.title),
      slots: (Array.isArray(d?.slots) ? d.slots : []).flatMap((s: any) => {
        const name = str(s?.exercise).trim();
        if (!name) return [];
        const ex = byName.get(name.toLowerCase());
        if (!ex) {
          skipped++;
          return [];
        }
        return [{
          exercise: ex.name,
          group: ex.muscleGroup,
          reps: str(s?.reps, '8–12'),
          rest: str(s?.rest, '90 сек'),
          sets: Math.max(0, num(s?.sets, 3)),
          ...(s?.role ? { role: s.role } : {}),
          ...(num(s?.startWeight) > 0 ? { startWeight: num(s.startWeight) } : {}),
          ...(str(s?.restEx) ? { restEx: str(s.restEx) } : {}),
          ...(num(s?.workSec) > 0 ? { workSec: num(s.workSec) } : {}),
          // Суперсет и дропсет (паритет с Program.java): старые файлы без полей читаются как раньше.
          ...(str(s?.superset) ? {
            superset: str(s.superset),
            supersetRest: Math.max(0, num(s?.supersetRest, 0)),
          } : {}),
          ...(() => {
            const d = s?.dropset;
            if (!d || typeof d !== 'object') return {};
            const dropPct = Math.max(0, Math.min(90, num(d.dropPct, 0)));
            const count = Math.max(0, Math.min(MAX_DROP_COUNT, num(d.count, 0)));
            if (dropPct <= 0 || count <= 0) return {};
            return { dropset: { dropPct, reps: str(d.reps) || '8', count } };
          })(),
        }];
      }),
    })).filter((d: any) => d.title || d.slots.length),
  })).filter((ph: any) => ph.days.length);

  if (!phases.some((ph: any) => ph.days.some((d: any) => d.slots.length))) {
    throw new Error('no exercises');
  }

  const base = str(src.name).trim() || 'Программа';
  let name = `${base} (импорт)`;
  let n = 2;
  while (existing.some(p => p.name.toLowerCase() === name.toLowerCase())) {
    name = `${base} (импорт ${n})`;
    n++;
  }

  const program: Program = {
    id: newId(),
    name,
    goal: str(src.goal, 'mass'),
    level: str(src.level, 'intermediate'),
    daysPerWeek: Math.max(1, num(src.daysPerWeek, phases[0]?.days.length || 1)),
    weeks: Math.max(1, num(src.weeks, 4)),
    createdAt: Date.now(),
    ...(str(src.template) ? { template: str(src.template) } : {}),
    ...(str(src.focus) ? { focus: str(src.focus) } : {}),
    phases,
  };
  return { program, skipped };
}

/** Скачать программу файлом .fitguide. */
export function downloadProgramFile(p: Program) {
  const safe = (p.name || 'program').replace(/[^\p{L}\p{N}._-]+/gu, '-');
  const blob = new Blob([programFileJson(p)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `fitguide-${safe}.fitguide`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
