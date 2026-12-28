// «Своя сборка» — порт CustomProgramActivity (режим редактора).
//
// Структура 1:1 с Android: поле имени, галочка «Периодизация», карточки блоков
// (курс/блок с целью и неделями), дни с заголовком-переименованием, строки
// упражнений с ▲▼ и «−», кнопки «+ День» / «+ Упражнение» / «+ Блок».
// Все кнопки — MaterialButton после tintOne: фон (B), обводка (A), текст (D).

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type React from 'react';
import { Link2 } from 'lucide-react';
import { useProfileStore, useProgramsStore } from '../core/store';
import { GOALS, normalizeGoal } from '../core/goals';
import { newId } from '../core/ids';
import { useExercises } from '../hooks/useExercises';
import { cardioDefaults, isCardioExercise, repsHasTime, workLabel } from '../core/cardio';
import {
  dayChains, normalizeChains, toggleLink, setChainRest, dropsetPreview, chainRange, MAX_DROP_COUNT,
  type ChainMember,
} from '../core/superset';
import type { Exercise, Program } from '../data/types';
import {
  Dialog, DialogAction, ConfirmDialog, Toast,
  parseInt10, parseNum, trimNum,
} from './progress/common';
import { ExercisePickerScreen } from '../components/ExercisePickerScreen';
import { PageHeader } from '../components/ui';

const REPS_OPTIONS = ['3–5', '5–8', '8–10', '10–12', '12–15', '15–20', '20–25'];
const REST_OPTIONS = ['45–60 сек', '60–90 сек', '90–120 сек', '2–3 мин'];
const DEFAULT_WORK_SEC = 40;
const MIN_SETS = 1;
const MAX_SETS = 6;
const MIN_WEEKS = 1;
const MAX_WEEKS = 12;

const GOAL_ORDER = [GOALS.MASS, GOALS.LOSE, GOALS.STRENGTH, GOALS.CUT, GOALS.ENDURANCE, GOALS.RECOMP];
const GOAL_LABELS_RU: Record<string, string> = {
  [GOALS.MASS]: 'Масса',
  [GOALS.LOSE]: 'Похудение',
  [GOALS.STRENGTH]: 'Сила',
  [GOALS.CUT]: 'Рельеф',
  [GOALS.ENDURANCE]: 'Выносливость',
  [GOALS.RECOMP]: 'Рекомпозиция',
};

function defaultSets(goal: string): number {
  const g = normalizeGoal(goal);
  if (g === GOALS.STRENGTH) return 5;
  if (g === GOALS.CUT || g === GOALS.LOSE || g === GOALS.ENDURANCE) return 3;
  return 4;
}

function defaultReps(goal: string): string {
  const g = normalizeGoal(goal);
  if (g === GOALS.STRENGTH) return '3–5';
  if (g === GOALS.CUT || g === GOALS.LOSE || g === GOALS.ENDURANCE) return '12–15';
  return '8–12';
}

function defaultRest(goal: string): string {
  const g = normalizeGoal(goal);
  if (g === GOALS.STRENGTH) return '60–90 сек';
  if (g === GOALS.CUT || g === GOALS.LOSE || g === GOALS.ENDURANCE) return '45–60 сек';
  return '90–120 сек';
}

interface SlotDraft {
  exercise: string;
  reps: string;
  rest: string;
  restEx: string;
  sets: number;
  startWeight: number;
  workSec: number;
  /** Суперсет: id цепочки у соседних упражнений дня (см. core/superset.ts). */
  superset?: string;
  supersetRest?: number;
  dropset?: { dropPct: number; reps: string; count: number };
}

interface DayDraft {
  title: string;
  slots: SlotDraft[];
}

interface BlockDraft {
  goal: string;
  weeks: number;
  days: DayDraft[];
}

function emptySlot(exercise: string, ex?: Exercise | null, goal?: string | null): SlotDraft {
  const base: SlotDraft = { exercise, reps: '8–12', rest: '60–90 сек', restEx: '2–3 мин', sets: 3, startWeight: 0, workSec: 0 };
  return isCardioExercise(ex) ? { ...base, ...cardioDefaults(goal) } : base;
}

function emptyDay(title: string): DayDraft {
  return { title, slots: [] };
}

function emptyBlock(dayTitle: string): BlockDraft {
  return { goal: GOALS.MASS, weeks: 4, days: [emptyDay(dayTitle)] };
}

interface SlotEdit {
  bi: number; di: number; si: number;
  sets: string; reps: string; rest: string; restEx: string;
  weight: string; workSec: string; workOn: boolean;
  /** Участник суперсета: отдых между упражнениями внутри круга, сек. */
  inChain: boolean;
  chainRest: string;
  dropOn: boolean;
  dropPct: number;
  dropReps: string;
  dropCount: number;
}

// --- кнопки как MaterialButton после tintOne -----------------------------

const BTN = {
  background: 'var(--p-labels)',
  border: '1px solid var(--p-outline)',
  color: 'var(--p-labels-text)',
} as const;

function AddButton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full min-h-[44px] my-1.5 rounded-[26px] px-4 text-[14px] font-bold uppercase tracking-[0.089em] active:opacity-80"
      style={BTN}
    >
      {children}
    </button>
  );
}

function MiniBtn({ children, onClick, disabled, size = 24, radius = 12, fontSize = 7 }: {
  children: React.ReactNode; onClick: () => void; disabled?: boolean;
  size?: number; radius?: number; fontSize?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex items-center justify-center font-bold flex-shrink-0 active:opacity-80"
      style={{ ...BTN, width: size, height: size, borderRadius: radius, fontSize, opacity: disabled ? 0.35 : 1 }}
    >
      {children}
    </button>
  );
}

/** Карточка редактора — createCard(): colorSurface, обводка контуром палитры (A), радиус 12. */
const CARD: React.CSSProperties = {
  background: 'var(--color-surface)',
  border: '1px solid var(--p-outline)',
  borderRadius: 12,
};

export function CustomProgramPage() {
  const navigate = useNavigate();
  const { add } = useProgramsStore();
  const { profile } = useProfileStore();
  const { exercises } = useExercises();
  const [name, setName] = useState('');
  const [periodized, setPeriodized] = useState(false);
  const [blocks, setBlocks] = useState<BlockDraft[]>(() => [emptyBlock('Тренировка 1')]);
  const [toast, setToast] = useState<string | null>(null);
  const [confirmKind, setConfirmKind] = useState<'block' | 'day' | 'slot' | null>(null);
  const [confirmIdx, setConfirmIdx] = useState<{ bi: number; di?: number; si?: number } | null>(null);
  const [pickFor, setPickFor] = useState<{ bi: number; di: number } | null>(null);
  const [slotEdit, setSlotEdit] = useState<SlotEdit | null>(null);
  /** Диалог связки: отдых между упражнениями внутри круга (0 — без таймера). */
  const [chainEdit, setChainEdit] = useState<{ bi: number; di: number; li: number; rest: string } | null>(null);
  const [renameFor, setRenameFor] = useState<{ bi: number; di: number } | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [goalFor, setGoalFor] = useState<number | null>(null);
  const [weeksFor, setWeeksFor] = useState<number | null>(null);
  const [optionPick, setOptionPick] = useState<{ field: 'reps' | 'rest' | 'restEx'; options: string[]; value: string } | null>(null);

  const showToast = (text: string) => {
    setToast(text);
    window.setTimeout(() => setToast(null), 2500);
  };

  const getBlock = (bi: number) => blocks[bi];
  const getDay = (bi: number, di: number) => blocks[bi]?.days[di];
  const getSlot = (bi: number, di: number, si: number) => blocks[bi]?.days[di]?.slots[si];

  const addBlock = () => {
    const n = blocks.reduce((s, b) => s + b.days.length, 0) + 1;
    setBlocks(list => [...list, emptyBlock(`Тренировка ${n}`)]);
  };
  const removeBlock = (bi: number) => setBlocks(list => {
    const next = list.filter((_, i) => i !== bi);
    return next.length ? next : [emptyBlock('Тренировка 1')];
  });
  const setBlockGoal = (bi: number, goal: string) => setBlocks(list =>
    list.map((b, i) => i === bi ? { ...b, goal } : b));
  const setBlockWeeks = (bi: number, weeks: number) => {
    const v = Math.max(MIN_WEEKS, Math.min(MAX_WEEKS, weeks));
    setBlocks(list => list.map((b, i) => i === bi ? { ...b, weeks: v } : b));
  };

  const addDay = (bi: number) => {
    const n = blocks.reduce((s, b) => s + b.days.length, 0) + 1;
    setBlocks(list => list.map((b, i) => i === bi
      ? { ...b, days: [...b.days, emptyDay(`Тренировка ${n}`)] } : b));
  };
  const removeDay = (bi: number, di: number) => setBlocks(list => list.map((b, i) => i === bi
    ? { ...b, days: b.days.filter((_, d) => d !== di) } : b));
  const renameDay = (bi: number, di: number, title: string) => setBlocks(list => list.map((b, i) => i === bi
    ? { ...b, days: b.days.map((d, d2) => d2 === di ? { ...d, title } : d) } : b));

  const findExercise = (name: string) => exercises.find(e => e.name === name);

  const addSlots = (bi: number, di: number, names: string[]) => {
    setBlocks(list => list.map((b, i) => i === bi
      ? { ...b, days: b.days.map((d, d2) => d2 === di
        ? { ...d, slots: [...d.slots, ...names.map(name => emptySlot(name, findExercise(name), b.goal))] } : d) }
      : b));
    setPickFor(null);
  };
  const removeSlot = (bi: number, di: number, si: number) => setBlocks(list => list.map((b, i) => i === bi
    ? { ...b, days: b.days.map((d, d2) => d2 === di
      ? { ...d, slots: normalizeChains(d.slots.filter((_, s) => s !== si)) } : d) }
    : b));
  const moveSlot = (bi: number, di: number, si: number, dir: -1 | 1) => {
    const day = getDay(bi, di);
    if (!day || si + dir < 0 || si + dir >= day.slots.length) return;
    setBlocks(list => list.map((b, i) => i === bi
      ? { ...b, days: b.days.map((d, d2) => d2 === di
        ? { ...d, slots: normalizeChains(moveArrayItem(d.slots, si, si + dir)) } : d) }
      : b));
  };
  // Значок-связка между слотами li и li+1 (суперсет).
  const toggleLinkAt = (bi: number, di: number, li: number) => setBlocks(list => list.map((b, i) => i === bi
    ? { ...b, days: b.days.map((d, d2) => d2 === di
      ? { ...d, slots: toggleLink(d.slots, li) } : d) }
    : b));

  function moveArrayItem<T>(arr: T[], from: number, to: number): T[] {
    const res = [...arr];
    const item = res[from];
    res.splice(from, 1);
    res.splice(to, 0, item);
    return res;
  }

  const openSlotEdit = (bi: number, di: number, si: number) => {
    const s = getSlot(bi, di, si);
    if (!s) return;
    const day = getDay(bi, di);
    const member = day ? dayChains(day.slots).get(si) : undefined;
    setSlotEdit({
      bi, di, si,
      sets: String(s.sets), reps: s.reps, rest: s.rest, restEx: s.restEx,
      weight: s.startWeight > 0 ? trimNum(s.startWeight) : '',
      workSec: s.workSec > 0 ? String(s.workSec) : String(DEFAULT_WORK_SEC),
      workOn: s.workSec > 0,
      inChain: !!member,
      chainRest: String(member?.rest ?? s.supersetRest ?? 0),
      dropOn: !!s.dropset,
      dropPct: s.dropset?.dropPct ?? 20,
      dropReps: s.dropset?.reps ?? '',
      dropCount: s.dropset?.count ?? 1,
    });
  };

  const applySlotEdit = () => {
    if (!slotEdit) return;
    const {
      bi, di, si, sets, reps, rest, restEx, weight, workSec, workOn,
      inChain, chainRest, dropOn, dropPct, dropReps, dropCount,
    } = slotEdit;
    setBlocks(list => list.map((b, i) => i === bi
      ? { ...b, days: b.days.map((d, d2) => {
        if (d2 !== di) return d;
        let slots: SlotDraft[] = d.slots.map((s2, s3) => s3 === si
          ? { ...s2,
            sets: Math.max(MIN_SETS, Math.min(MAX_SETS, parseInt10(sets))), reps, rest, restEx,
            startWeight: parseNum(weight) || 0,
            workSec: workOn ? Math.max(1, Math.min(3600, parseInt10(workSec))) : 0,
            dropset: dropOn
              ? {
                dropPct: [10, 20, 30].includes(dropPct) ? dropPct : 20,
                reps: dropReps.trim() || '8',
                count: Math.max(1, Math.min(MAX_DROP_COUNT, dropCount || 1)),
              }
              : undefined,
          }
          : s2);
        // Отдых между упражнениями внутри круга — одинаково на всю цепочку.
        if (inChain) {
          const sec = Math.max(0, Math.min(600, parseInt10(chainRest) || 0));
          slots = setChainRest(slots, si, sec).map(s2 => ({ ...s2, supersetRest: sec }));
          return { ...d, slots };
        }
        return { ...d, slots };
      }) } : b));
    setSlotEdit(null);
  };

  const save = () => {
    const trimmed = name.trim() || 'Своя сборка';
    const pGoal = normalizeGoal(profile?.goal || GOALS.MASS);
    const pLevel = profile?.level || 'intermediate';

    let weekCursor = 1;
    const phases: Program['phases'] = blocks.map(b => {
      const sets = defaultSets(b.goal);
      const reps = defaultReps(b.goal);
      const rest = defaultRest(b.goal);
      const phase: Program['phases'][number] = {
        deload: false,
        weekStart: weekCursor,
        weekEnd: weekCursor + b.weeks - 1,
        label: periodized ? (GOAL_LABELS_RU[b.goal] || 'Масса') : 'Курс',
        scheme: `${sets} подхода × ${reps} повторений · отдых ${rest}`,
        days: b.days.map(d => ({
          title: d.title,
          slots: normalizeChains(d.slots).map(s => ({
            exercise: s.exercise, group: '', reps: s.reps || reps,
            rest: s.rest || rest, restEx: s.restEx,
            sets: s.sets > 0 ? s.sets : sets,
            startWeight: s.startWeight, workSec: s.workSec > 0 ? s.workSec : 0,
            ...(s.superset ? { superset: s.superset, supersetRest: s.supersetRest || 0 } : {}),
            ...(s.dropset ? { dropset: { ...s.dropset } } : {}),
          })),
        })),
      };
      weekCursor = phase.weekEnd + 1;
      return phase;
    });

    const totalWeeks = blocks.reduce((s, b) => s + b.weeks, 0);
    const maxDays = Math.max(1, ...blocks.map(b => b.days.length));

    const program: Program = {
      id: newId(), name: trimmed, goal: pGoal, level: pLevel,
      daysPerWeek: maxDays, weeks: Math.max(1, totalWeeks), createdAt: Date.now(), phases,
    };
    add(program);
    showToast('Комплекс сохранён в перечень тренировок');
    navigate('/programs/mine');
  };

  // ---------- строки ----------

  const exerciseLine = (n: number, s: SlotDraft) => {
    const weightPart = s.startWeight > 0 ? ` · старт ${trimNum(s.startWeight)} кг` : '';
    const workPart = s.workSec > 0 && !repsHasTime(s.reps) ? ` · ${workLabel(s.workSec)}` : '';
    const dropPart = s.dropset ? ` · дропсет −${s.dropset.dropPct}%` : '';
    return `${n}. ${s.exercise} — ${s.sets > 0 ? s.sets : 3}×${s.reps || '8–12'} · отдых ${s.rest || '60–90 сек'}${weightPart}${workPart}${dropPart}`;
  };

  const renderSlotRow = (bi: number, di: number, si: number, s: SlotDraft, member?: ChainMember) => {
    const day = getDay(bi, di);
    return (
      <div key={si} className="flex items-center gap-1 py-1 pl-2 pr-1">
        <MiniBtn disabled={si === 0} onClick={() => moveSlot(bi, di, si, -1)}>▲</MiniBtn>
        <button type="button" onClick={() => openSlotEdit(bi, di, si)}
          className="flex-1 min-w-0 flex items-center text-left text-[13px] px-1 py-1"
          style={{ color: 'var(--color-text-main)' }}>
          {member && (
            <span className="inline-flex items-center justify-center mr-1.5 px-1 min-w-[22px] rounded-[6px] text-[10px] font-bold flex-shrink-0"
              style={{ background: 'var(--p-circle)', color: 'var(--p-on-circle)' }}>
              {member.label}
            </span>
          )}
          <span className="min-w-0">{exerciseLine(member ? member.pos + 1 : si + 1, s)}</span>
        </button>
        <MiniBtn disabled={si === (day?.slots.length || 1) - 1} onClick={() => moveSlot(bi, di, si, 1)}>▼</MiniBtn>
        <MiniBtn size={28} radius={14} fontSize={14}
          onClick={() => { setConfirmKind('slot'); setConfirmIdx({ bi, di, si }); }}>−</MiniBtn>
      </div>
    );
  };

  // Строка-связка между соседними упражнениями дня (как buildLinkRow в Android):
  // «Связать в суперсет» или «Суперсет A1–A2 · отдых внутри круга: N с» + «Разорвать».
  const renderLinkRow = (bi: number, di: number, li: number, chains: Map<number, ChainMember>) => {
    const a = chains.get(li);
    const b = chains.get(li + 1);
    const linked = !!a && !!b && a.key === b.key;
    if (!linked) {
      return (
        <div key={`l${li}`} className="flex items-center pl-2 pr-1">
          <button type="button" onClick={() => toggleLinkAt(bi, di, li)}
            className="ml-2 inline-flex items-center gap-1 rounded-full px-2.5 min-h-[32px] text-[12px] active:opacity-80"
            style={{ background: 'transparent', color: 'var(--color-text-secondary)', border: '1px solid var(--p-circle)' }}>
            <Link2 size={12} /> Связать в суперсет
          </button>
        </div>
      );
    }
    const restTxt = a && a.rest > 0 ? `${a.rest} с` : 'без таймера';
    return (
      <div key={`l${li}`} className="flex items-center gap-1 pl-2 pr-1">
        <button type="button"
          onClick={() => setChainEdit({ bi, di, li, rest: String(a?.rest ?? 0) })}
          className="flex-1 min-w-0 inline-flex items-center gap-1 rounded-[12px] px-2.5 min-h-[32px] text-[12px] font-semibold text-left active:opacity-80"
          style={{ background: 'var(--p-circle)', color: 'var(--p-on-circle)' }}>
          <Link2 size={12} className="flex-shrink-0" />
          <span className="truncate">Суперсет {chainRange(a)} · отдых внутри круга: {restTxt}</span>
        </button>
        <button type="button" onClick={() => toggleLinkAt(bi, di, li)}
          className="flex-shrink-0 whitespace-nowrap text-[12px] px-2 py-2 active:opacity-70"
          style={{ color: 'var(--color-text-secondary)' }}>
          Разорвать
        </button>
      </div>
    );
  };

  const renderDay = (bi: number, di: number, d: DayDraft) => {
    const chains = dayChains(d.slots);
    return (
      <div key={di} className="px-3 py-2.5">
        <div className="p-3" style={CARD}>
          <button type="button" onClick={() => { setRenameFor({ bi, di }); setRenameTitle(d.title); }}
            className="block w-full text-left text-[14px] font-bold"
            style={{ color: 'var(--color-text-main)' }}>
            {d.title}
          </button>
          {d.slots.map((s, si) => (
            <div key={si}>
              {renderSlotRow(bi, di, si, s, chains.get(si))}
              {si < d.slots.length - 1 && renderLinkRow(bi, di, si, chains)}
            </div>
          ))}
          <AddButton onClick={() => setPickFor({ bi, di })}>+ Упражнение</AddButton>
          <MiniBtn size={28} radius={14} fontSize={14}
            onClick={() => { setConfirmKind('day'); setConfirmIdx({ bi, di }); }}>−</MiniBtn>
        </div>
      </div>
    );
  };

  const renderBlock = (bi: number, b: BlockDraft) => (
    <div key={bi} className="my-2 p-3" style={CARD}>
      <button type="button"
        onClick={() => periodized ? setGoalFor(bi) : setWeeksFor(bi)}
        className="block w-full text-left text-[15px] font-bold"
        style={{ color: 'var(--color-text-main)' }}>
        {periodized
          ? `Блок ${bi + 1} · ${GOAL_LABELS_RU[b.goal] || 'Масса'} · ${b.weeks} нед.`
          : 'Курс'}
      </button>
      <button type="button" onClick={() => setWeeksFor(bi)}
        className="block text-left text-[13px] py-0.5"
        style={{ color: 'var(--color-text-secondary)' }}>
        Недель: {b.weeks}
      </button>
      {periodized && (
        <MiniBtn size={28} radius={14} fontSize={14}
          onClick={() => { setConfirmKind('block'); setConfirmIdx({ bi }); }}>−</MiniBtn>
      )}
      {b.days.map((d, di) => renderDay(bi, di, d))}
      <AddButton onClick={() => addDay(bi)}>+ День</AddButton>
    </div>
  );

  // ---------- диалоги ----------

  const slotDialog = () => {
    if (!slotEdit) return null;
    const {
      bi, di, si, sets, reps, rest, restEx, weight, workSec, workOn,
      inChain, chainRest, dropOn, dropPct, dropReps, dropCount,
    } = slotEdit;
    const set = (patch: Partial<SlotEdit>) => setSlotEdit(s => s ? { ...s, ...patch } : null);
    const chipOn: React.CSSProperties = { background: 'var(--p-circle)', color: 'var(--p-on-circle)' };
    const chipOff: React.CSSProperties = {
      background: 'transparent', color: 'var(--p-labels-text)', border: '1px solid var(--p-outline)',
    };
    const preview = dropOn
      ? dropsetPreview(reps, parseNum(weight) || 0, { dropPct, reps: dropReps.trim() || '8', count: dropCount })
      : '';
    return (
      <Dialog title={getSlot(bi, di, si)?.exercise || 'Упражнение'} onClose={() => setSlotEdit(null)}
        actions={
          <>
            <DialogAction onClick={() => setSlotEdit(null)}>Отмена</DialogAction>
            <DialogAction strong onClick={applySlotEdit}>ОК</DialogAction>
          </>
        }>
        <div className="pt-1">
          <div className="text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>Подходы</div>
          <input value={sets} onChange={e => set({ sets: e.target.value })} inputMode="numeric"
            className="fg-input mt-1" />
        </div>

        <OptionRow label="Повторы" value={reps}
          onClick={() => setOptionPick({ field: 'reps', options: REPS_OPTIONS, value: reps })} />
        <OptionRow label="Отдых между подходами" value={rest}
          onClick={() => setOptionPick({ field: 'rest', options: REST_OPTIONS, value: rest })} />
        <OptionRow label={inChain ? 'Отдых между кругами суперсета' : 'Отдых между упражнениями'}
          value={restEx || '—'}
          onClick={() => setOptionPick({ field: 'restEx', options: REST_OPTIONS, value: restEx })} />

        {inChain && (
          <div className="mt-3">
            <div className="text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
              Отдых внутри круга, сек (0 — без таймера; настраивается и в строке связки)
            </div>
            <div className="flex items-center gap-1.5 mt-1.5">
              {[0, 10, 15, 30].map(sec => (
                <button key={sec} type="button" onClick={() => set({ chainRest: String(sec) })}
                  className="flex-1 min-h-[36px] rounded-[14px] text-[12px] font-bold active:opacity-80"
                  style={parseInt10(chainRest) === sec ? chipOn : chipOff}>
                  {sec === 0 ? '0' : `${sec} с`}
                </button>
              ))}
            </div>
            <input value={chainRest} onChange={e => set({ chainRest: e.target.value })} inputMode="numeric"
              placeholder="Своё значение, сек" className="fg-input mt-1.5" />
          </div>
        )}

        <div className="mt-3 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>Стартовый вес, кг</div>
        <input value={weight} onChange={e => set({ weight: e.target.value })} inputMode="decimal"
          placeholder="Не задан" className="fg-input mt-1" />

        <label className="flex items-center gap-2 mt-3 cursor-pointer select-none">
          <input type="checkbox" checked={workOn} onChange={() => set({ workOn: !workOn })}
            className="w-4 h-4" style={{ accentColor: 'var(--p-circle)' }} />
          <span className="text-[13px]" style={{ color: 'var(--color-text-main)' }}>Считать время подхода</span>
        </label>

        {workOn && (
          <div className="mt-2">
            <div className="text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>Секунд на подход</div>
            <input value={workSec} onChange={e => set({ workSec: e.target.value })} inputMode="numeric"
              className="fg-input mt-1" />
          </div>
        )}

        <div className="mt-3 pt-3" style={{ borderTop: '1px solid var(--p-outline)' }}>
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input type="checkbox" checked={dropOn}
              onChange={() => set({ dropOn: !dropOn, dropReps: !dropOn && !dropReps ? '6–8' : dropReps })}
              className="w-4 h-4" style={{ accentColor: 'var(--p-circle)' }} />
            <span className="text-[13px] font-bold" style={{ color: 'var(--color-text-main)' }}>Дропсет</span>
          </label>
          {dropOn && (
            <div className="mt-2">
              <div className="text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>Сброс веса</div>
              <div className="flex items-center gap-1.5 mt-1.5">
                {[10, 20, 30].map(pct => (
                  <button key={pct} type="button" onClick={() => set({ dropPct: pct })}
                    className="flex-1 min-h-[36px] rounded-[14px] text-[12px] font-bold active:opacity-80"
                    style={dropPct === pct ? chipOn : chipOff}>
                    −{pct}%
                  </button>
                ))}
              </div>
              <div className="mt-2 flex items-center gap-2">
                <span className="flex-1 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
                  Повторы после сброса
                </span>
                <input value={dropReps} onChange={e => set({ dropReps: e.target.value })}
                  placeholder="6–8" inputMode="numeric" className="fg-input"
                  style={{ width: 96 }} />
              </div>
              <div className="mt-2 flex items-center gap-1.5">
                <span className="flex-1 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>Сбросов</span>
                <button type="button" aria-label="Меньше сбросов"
                  onClick={() => set({ dropCount: Math.max(1, (dropCount || 1) - 1) })}
                  className="w-11 min-h-[36px] rounded-[14px] text-[14px] font-bold active:opacity-80"
                  style={chipOff}>
                  −
                </button>
                <span className="w-8 text-center text-[14px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                  {dropCount}
                </span>
                <button type="button" aria-label="Больше сбросов"
                  onClick={() => set({ dropCount: Math.min(MAX_DROP_COUNT, (dropCount || 1) + 1) })}
                  className="w-11 min-h-[36px] rounded-[14px] text-[14px] font-bold active:opacity-80"
                  style={chipOff}>
                  +
                </button>
              </div>
              <div className="mt-2 text-[12px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                {preview}
              </div>
            </div>
          )}
        </div>
      </Dialog>
    );
  };

  const applyChainRest = () => {
    if (!chainEdit) return;
    const { bi, di, li, rest } = chainEdit;
    const sec = Math.max(0, Math.min(600, parseInt10(rest) || 0));
    setBlocks(list => list.map((b, i) => i === bi
      ? { ...b, days: b.days.map((d, d2) => d2 === di
        ? { ...d, slots: setChainRest(d.slots, li, sec) } : d) }
      : b));
    setChainEdit(null);
  };

  const chainDialog = () => {
    if (!chainEdit) return null;
    const { bi, di, li, rest } = chainEdit;
    const day = getDay(bi, di);
    const member = day ? dayChains(day.slots).get(li) : undefined;
    const cur = parseInt10(rest);
    const chipOn: React.CSSProperties = { background: 'var(--p-circle)', color: 'var(--p-on-circle)' };
    const chipOff: React.CSSProperties = {
      background: 'transparent', color: 'var(--p-labels-text)', border: '1px solid var(--p-outline)',
    };
    return (
      <Dialog title={`Суперсет ${chainRange(member)}`} onClose={() => setChainEdit(null)}
        actions={
          <>
            <DialogAction onClick={() => setChainEdit(null)}>Отмена</DialogAction>
            <DialogAction strong onClick={applyChainRest}>ОК</DialogAction>
          </>
        }>
        <div className="pt-1">
          <div className="text-[13px]" style={{ color: 'var(--color-text-secondary)' }}>
            Упражнения идут по кругу: по подходу каждого за круг. Здесь — отдых внутри
            круга (0 — без таймера); отдых между кругами — «Отдых между кругами
            суперсета» в настройках упражнения.
          </div>
          <div className="text-[12px] mt-2.5" style={{ color: 'var(--color-text-secondary)' }}>
            Отдых между упражнениями внутри круга, сек
          </div>
          <div className="flex items-center gap-1.5 mt-1.5">
            {[0, 10, 15, 30].map(sec => (
              <button key={sec} type="button"
                onClick={() => setChainEdit(c => c ? { ...c, rest: String(sec) } : null)}
                className="flex-1 min-h-[36px] rounded-[14px] text-[12px] font-bold active:opacity-80"
                style={cur === sec ? chipOn : chipOff}>
                {sec === 0 ? '0' : `${sec} с`}
              </button>
            ))}
          </div>
          <input value={rest}
            onChange={e => setChainEdit(c => c ? { ...c, rest: e.target.value } : null)}
            inputMode="numeric" placeholder="Своё значение, сек" className="fg-input mt-1.5" />
        </div>
      </Dialog>
    );
  };

  const optionDialog = () => {
    if (!optionPick) return null;
    return (
      <Dialog title="" onClose={() => setOptionPick(null)}>
        <div className="py-1">
          {optionPick.options.map(o => (
            <button key={o} type="button"
              onClick={() => {
                const p = optionPick;
                setSlotEdit(s => {
                  if (!s) return s;
                  return p.field === 'reps' ? { ...s, reps: o }
                    : p.field === 'rest' ? { ...s, rest: o } : { ...s, restEx: o };
                });
                setOptionPick(null);
              }}
              className="block w-full text-left px-2 py-3 text-[15px] rounded-lg active:bg-white/10"
              style={{ color: o === optionPick.value ? 'var(--p-on-labels)' : 'var(--p-on-labels-soft)' }}>
              {o}
            </button>
          ))}
        </div>
      </Dialog>
    );
  };

  const goalDialog = () => {
    if (goalFor === null) return null;
    return (
      <Dialog title="Цель блока" onClose={() => setGoalFor(null)}>
        <div className="py-1">
          {GOAL_ORDER.map(g => (
            <button key={g} type="button"
              onClick={() => { setBlockGoal(goalFor, g); setGoalFor(null); }}
              className="block w-full text-left px-2 py-3 text-[15px] rounded-lg active:bg-white/10"
              style={{ color: 'var(--p-on-labels)' }}>
              {GOAL_LABELS_RU[g]}
            </button>
          ))}
        </div>
      </Dialog>
    );
  };

  const weeksDialog = () => {
    if (weeksFor === null) return null;
    const b = getBlock(weeksFor);
    if (!b) return null;
    return (
      <Dialog title={`Недель: ${b.weeks}`} onClose={() => setWeeksFor(null)}
        actions={
          <>
            <DialogAction onClick={() => setWeeksFor(null)}>Отмена</DialogAction>
            <DialogAction strong onClick={() => setWeeksFor(null)}>ОК</DialogAction>
          </>
        }>
        <div className="flex items-center justify-center gap-4 py-4">
          <button type="button" onClick={() => setBlockWeeks(weeksFor, b.weeks - 1)}
            className="w-12 h-12 rounded-[14px] text-[18px] font-bold active:opacity-80"
            style={{ background: 'var(--p-circle)', color: 'var(--p-on-circle)' }}>−</button>
          <span className="min-w-[48px] text-center text-[18px]" style={{ color: 'var(--p-on-labels)' }}>
            {b.weeks}
          </span>
          <button type="button" onClick={() => setBlockWeeks(weeksFor, b.weeks + 1)}
            className="w-12 h-12 rounded-[14px] text-[18px] font-bold active:opacity-80"
            style={{ background: 'var(--p-circle)', color: 'var(--p-on-circle)' }}>+</button>
        </div>
      </Dialog>
    );
  };

  const confirmDialog = () => {
    if (!confirmKind || !confirmIdx) return null;
    const { bi } = confirmIdx;
    const title = confirmKind === 'block' ? 'Удалить блок?'
      : confirmKind === 'day' ? 'Удалить день?'
      : 'Удалить упражнение?';
    const body = confirmKind === 'block'
      ? `Блок «${GOAL_LABELS_RU[getBlock(bi)?.goal] || 'Масса'} · ${getBlock(bi)?.weeks} нед.» будет удалён.`
      : confirmKind === 'day' ? `День «${getDay(bi, confirmIdx.di ?? 0)?.title}» будет удалён вместе с упражнениями.`
      : `Упражнение «${getSlot(bi, confirmIdx.di!, confirmIdx.si!)?.exercise}» будет удалено из дня.`;
    return (
      <ConfirmDialog title={title} message={body}
        onConfirm={() => {
          if (confirmKind === 'block') removeBlock(bi);
          else if (confirmKind === 'day') removeDay(bi, confirmIdx.di!);
          else if (confirmKind === 'slot') removeSlot(bi, confirmIdx.di!, confirmIdx.si!);
          setConfirmKind(null); setConfirmIdx(null);
        }}
        onClose={() => { setConfirmKind(null); setConfirmIdx(null); }} />
    );
  };

  const dayRenameDialog = () => {
    if (!renameFor) return null;
    const { bi, di } = renameFor;
    return (
      <Dialog title="Название дня" onClose={() => setRenameFor(null)}
        actions={
          <>
            <DialogAction onClick={() => setRenameFor(null)}>Отмена</DialogAction>
            <DialogAction strong onClick={() => {
              const t = renameTitle.trim();
              if (t) renameDay(bi, di, t);
              setRenameFor(null);
            }}>ОК</DialogAction>
          </>
        }>
        <input value={renameTitle} onChange={e => setRenameTitle(e.target.value)}
          placeholder="Название дня" className="fg-input" />
      </Dialog>
    );
  };

  return (
    <div className="max-w-2xl mx-auto pb-4 w-full max-w-full">
      <PageHeader title="Конструктор программы" subtitle="Курсы → дни → упражнения"
        onBack={() => navigate('/programs')} />

      <div className="px-4">
        <input value={name} onChange={e => setName(e.target.value)}
          placeholder="Название программы" className="fg-input" />

        <label className="flex items-center gap-2 mt-3 cursor-pointer select-none">
          <input type="checkbox" checked={periodized} onChange={() => setPeriodized(!periodized)}
            className="w-4 h-4" style={{ accentColor: 'var(--p-circle)' }} />
          <span className="text-[14px]" style={{ color: 'var(--color-text-main)' }}>Периодизация</span>
        </label>

        <div className="mt-1">
          {blocks.map((b, bi) => renderBlock(bi, b))}
          {!periodized && (
            <div className="my-2 p-3" style={CARD}>
              <AddButton onClick={addBlock}>+ Блок</AddButton>
            </div>
          )}
        </div>

        <button type="button" onClick={save}
          className="mt-2 w-full h-[52px] rounded-[26px] text-[16px] font-bold uppercase tracking-[0.089em] active:opacity-80"
          style={BTN}>
          Сохранить в перечень
        </button>
      </div>

      {slotDialog()}
      {chainDialog()}
      {optionDialog()}
      {goalDialog()}
      {weeksDialog()}
      {dayRenameDialog()}
      {confirmDialog()}

      {pickFor && (
        <ExercisePickerScreen title="Выберите упражнения"
          subtitle="Отметьте упражнения и нажмите «Добавить»"
          onPick={names => addSlots(pickFor.bi, pickFor.di, names)}
          onClose={() => setPickFor(null)} />
      )}

      <Toast text={toast} />
    </div>
  );
}

function OptionRow({ label, value, onClick }: { label: string; value: string; onClick: () => void }) {
  return (
    <div className="flex items-center gap-2 mt-2">
      <span className="flex-1 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>{label}</span>
      <button type="button" onClick={onClick}
        className="min-h-[36px] px-3 rounded-[14px] text-[12px] font-bold active:opacity-80"
        style={{ background: 'var(--p-circle)', color: 'var(--p-on-circle)' }}>
        {value || '—'}
      </button>
    </div>
  );
}
