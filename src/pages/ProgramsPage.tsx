// FitGuide Web — программы (порт ProgramHubActivity + ProgramDetailActivity)
//
// Генератор: цели, уровень, направление, тип, дни/недели, периодизация, место.
// Деталь: разбор плана (PlanAdvisor) — объём по мышцам и подсказки.

import { Fragment, useState, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { clsx } from 'clsx';
import { newId } from '../core/ids';
import {
  Plus, Trash2, Copy, Dumbbell, Zap, ChevronRight, AlertTriangle,
  CheckCircle, Lightbulb, Layers, Settings2, X, Link2,
} from 'lucide-react';
import {
  slotColor, contrastOn, withAlpha,
} from '../core/palette';
import { PageHeader } from '../components/ui';
import { useProgramsStore, useCoachStore, useProfileStore } from '../core/store';
import { useExercises, usePicker } from '../hooks/useExercises';
import { cardioDefaults, isCardioExercise, repsHasTime, strengthDefaults, workLabel } from '../core/cardio';
import { generateProgram, buildProgramName, PERIOD_LINEAR, PERIOD_NONE, PERIOD_WAVE, TYPE_AUTO, TYPE_CIRCUIT, TYPE_FULLBODY, TYPE_SPLIT } from '../core/generator';
import { analyzePhase } from '../core/planAdvisor';
import { shortExerciseName } from '../core/exercises';
import { GOALS, GOALS_ALL, GOAL_LABELS, GOAL_DESCRIPTIONS, goalLabel, normalizeGoal, recommendDays } from '../core/goals';
import { currentWeek, phaseForWeek, plural, removeDayCycle, renameDayCycle, swapDayCycle } from '../core/coach';
import { focusLabel } from '../core/focus';
import { dayChains, toggleLink, setChainRest, normalizeChains, dropsetPreview, chainRange, MAX_DROP_COUNT } from '../core/superset';
import { downloadProgramFile } from '../core/programFile';
import { useV2 } from '../core/visual2';
import type { Program, Phase, Day, Slot } from '../data/types';
import {
  Card, Dialog, DialogAction, Hint, PrimaryButton,
  ConfirmDialog, Toast, ReplaceExercisePicker,
} from './progress/common';
import { ExercisePickerScreen } from '../components/ExercisePickerScreen';

/** «Недели 1–3» или «Неделя 12», если фаза занимает одну неделю. */
const phaseRange = (start: number, end: number) =>
  start === end ? `Неделя ${start}` : `Недели ${start}–${end}`;

const TYPE_OPTIONS = [
  { value: TYPE_AUTO, label: 'Авто', desc: 'Система сама выберет сплит' },
  { value: TYPE_FULLBODY, label: 'Фулбоди', desc: 'Все тело за тренировку, 2–3 раза в неделю' },
  { value: TYPE_SPLIT, label: 'Сплит', desc: 'Разделение по группам мышц' },
  { value: TYPE_CIRCUIT, label: 'Круговая', desc: 'Минимальный отдых, кардионагрузка' },
];

const PERIOD_OPTIONS = [
  { value: PERIOD_NONE, label: 'Без периодизации', desc: 'Одинаковая нагрузка все недели' },
  { value: PERIOD_LINEAR, label: 'Линейная', desc: 'Накопление → Интенсификация → Пик → Разгрузка' },
  { value: PERIOD_WAVE, label: 'Волновая (DUP)', desc: 'Чередование объёма и интенсивности' },
];

const EQUIPMENT_GYM = [
  { value: 'barbell', label: 'Штанга' },
  { value: 'dumbbell', label: 'Гантели' },
  { value: 'cable', label: 'Блоки' },
  { value: 'smith', label: 'Смит' },
  { value: 'machine', label: 'Тренажёры' },
  { value: 'none', label: 'Нет — свой вес и подручное' },
];

const EQUIPMENT_HOME = [
  { value: 'none', label: 'Нет — свой вес и подручное' },
  { value: 'dumbbell', label: 'Гантели' },
  { value: 'band', label: 'Резинки' },
];

export function ProgramsPage() {
  const navigate = useNavigate();
  const { programs, add, remove } = useProgramsStore();
  const { profile } = useProfileStore();
  const { db } = useExercises();

  const [showGen, setShowGen] = useState(false);
  const [form, setForm] = useState({
    goal: normalizeGoal(profile?.goal || GOALS.MASS),
    level: profile?.level || 'intermediate',
    style: profile?.trainStyle || 'any',
    type: TYPE_AUTO,
    daysPerWeek: profile?.workoutsPerWeek || 3,
    weeks: 12,
    period: PERIOD_LINEAR,
    place: profile?.place || 'gym',
    equipment: profile?.equipment || [],
  });

  const pickPlace = (v: string) => {
    setForm(f => {
      if (v === 'home') {
        const home = f.equipment.filter(e => e === 'none' || e === 'dumbbell' || e === 'band');
        return { ...f, place: v, equipment: home.length ? home : ['none'] };
      }
      return { ...f, place: v, equipment: f.equipment.filter(e => e !== 'none' && e !== 'band') };
    });
  };

  const toggleEquip = (eq: string) => {
    setForm(f => {
      if (eq === 'none') {
        return { ...f, equipment: f.equipment.includes('none') ? [] : ['none'] };
      }
      const base = f.equipment.filter(e => e !== 'none');
      return {
        ...f,
        equipment: base.includes(eq) ? base.filter(e => e !== eq) : [...base, eq],
      };
    });
  };

  const generate = () => {
    if (!db) return;
    const homePicked = form.equipment.filter(e => e === 'none' || e === 'dumbbell' || e === 'band');
    const equipment = form.place === 'home'
      ? (homePicked.length ? homePicked : ['none'])
      : form.equipment;
    const program = generateProgram({
      name: buildProgramName(form.type, form.daysPerWeek, form.goal),
      goal: form.goal,
      level: form.level,
      daysPerWeek: form.daysPerWeek,
      weeks: form.weeks,
      place: form.place,
      style: form.style,
      periodType: form.period,
      type: form.type,
      equipment,
      age: profile?.age,
      female: profile?.gender === 'female',
      emphasis: profile?.trainingEmphasis,
      focus: profile?.focusMuscles,
      pregnant: profile?.lifeStage === 'pregnancy',
    }, db);
    add(program);
    setShowGen(false);
    navigate(`/programs/${program.id}`);
  };

  const duplicate = (p: Program) => {
    add({ ...p, id: newId(), name: p.name + ' (копия)', createdAt: Date.now() });
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5 w-full max-w-full">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--p-labels-text)]">Программы</h1>
          <p className="text-[var(--color-text-secondary)] text-sm">
            {programs.length} сохранено
          </p>
        </div>
        <button onClick={() => setShowGen(true)}
          className="px-4 py-2 bg-[var(--p-circle)] text-[var(--p-on-circle)] rounded-lg font-medium hover:bg-black/5 flex items-center gap-2">
          <Plus className="w-4 h-4" /> Новая программа
        </button>
      </div>

      {showGen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-[var(--p-labels)] rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-[var(--p-labels)] border-b border-[var(--p-outline)] p-4 rounded-t-2xl flex items-center justify-between">
              <h2 className="text-xl font-bold text-[var(--p-labels-text)]">Генератор программ</h2>
              <button onClick={() => setShowGen(false)} className="p-2 hover:bg-black/5 rounded-lg">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              <Field label="Цель">
                <div className="flex flex-wrap gap-2">
                  {GOALS_ALL.map(g => (
                    <button key={g} onClick={() => setForm(f => ({ ...f, goal: g }))}
                      className={clsx('px-3 py-1.5 rounded-lg border text-sm transition-colors',
                        form.goal === g
                          ? 'border-[var(--p-circle)] bg-[var(--p-circle)]/20 text-[var(--p-outline)]'
                          : 'border-[var(--p-outline)] text-[var(--color-text-secondary)]')}>
                      {GOAL_LABELS[g]}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-[var(--color-text-secondary)] mt-1.5">{GOAL_DESCRIPTIONS[form.goal]}</p>
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Уровень">
                  <select value={form.level} onChange={e => setForm(f => ({ ...f, level: e.target.value }))}
                    className={inputCls}>
                    <option value="beginner">Новичок (0–1 год)</option>
                    <option value="intermediate">Средний (1–3 года)</option>
                    <option value="advanced">Продвинутый (3+ года)</option>
                  </select>
                </Field>
                <Field label="Направление">
                  <select value={form.style} onChange={e => setForm(f => ({ ...f, style: e.target.value }))}
                    className={inputCls}>
                    <option value="any">Любое</option>
                    <option value="bb">Бодибилдинг</option>
                    <option value="pl">Пауэрлифтинг</option>
                  </select>
                </Field>
              </div>

              <Field label="Тип программы">
                <div className="grid gap-2 sm:grid-cols-2">
                  {TYPE_OPTIONS.map(t => (
                    <button key={t.value} onClick={() => setForm(f => ({ ...f, type: t.value }))}
                      className={clsx('p-3 rounded-lg border text-left transition-colors',
                        form.type === t.value
                          ? 'border-[var(--p-circle)] bg-[var(--p-circle)]/20'
                          : 'border-[var(--p-outline)] hover:border-[var(--p-outline)]')}>
                      <div className="font-medium text-[var(--p-labels-text)]">{t.label}</div>
                      <div className="text-xs text-[var(--color-text-secondary)]">{t.desc}</div>
                    </button>
                  ))}
                </div>
              </Field>

              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Дней в неделю">
                  <select value={form.daysPerWeek}
                    onChange={e => setForm(f => ({ ...f, daysPerWeek: parseInt(e.target.value) }))}
                    className={inputCls}>
                    {[2, 3, 4, 5, 6].map(d => <option key={d} value={d}>{d} дня</option>)}
                  </select>
                </Field>
                <Field label="Недель">
                  <input type="number" min="4" max="24" value={form.weeks}
                    onChange={e => setForm(f => ({ ...f, weeks: parseInt(e.target.value) || 12 }))}
                    className={inputCls + ' text-center'} />
                </Field>
                <Field label="Периодизация">
                  <select value={form.period} onChange={e => setForm(f => ({ ...f, period: parseInt(e.target.value) }))}
                    className={inputCls}>
                    {PERIOD_OPTIONS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                  </select>
                </Field>
              </div>

              <Field label="Место тренировок">
                <div className="flex gap-3">
                  {[{ v: 'gym', l: 'Зал', d: 'Полное оборудование' }, { v: 'home', l: 'Дом', d: 'Свой вес или минимальный инвентарь' }].map(p => (
                    <button key={p.v} onClick={() => pickPlace(p.v)}
                      className={clsx('flex-1 p-3 rounded-lg border text-left transition-colors',
                        form.place === p.v
                          ? 'border-[var(--p-circle)] bg-[var(--p-circle)]/20'
                          : 'border-[var(--p-outline)] hover:border-[var(--p-outline)]')}>
                      <div className="font-medium text-[var(--p-labels-text)]">{p.l}</div>
                      <div className="text-xs text-[var(--color-text-secondary)]">{p.d}</div>
                    </button>
                  ))}
                </div>
              </Field>

              <Field label={form.place === 'home' ? 'Оборудование дома' : 'Оборудование зала'}>
                <div className="flex flex-wrap gap-2">
                  {(form.place === 'home' ? EQUIPMENT_HOME : EQUIPMENT_GYM).map(eq => (
                    <button key={eq.value} onClick={() => toggleEquip(eq.value)}
                      className={clsx('px-3 py-1.5 rounded-lg border text-sm transition-colors',
                        form.equipment.includes(eq.value)
                          ? 'border-[var(--p-circle)] bg-[var(--p-circle)]/20 text-[var(--p-outline)]'
                          : 'border-[var(--p-outline)] text-[var(--color-text-secondary)]')}>
                      {eq.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-[var(--color-text-secondary)] mt-1.5">
                  {form.place === 'home'
                    ? 'Пусто или «Нет» — только свой вес и подручные средства: пол, стена, стул, полотенце.'
                    : 'Пусто — считаем, что есть всё. «Нет» — программа только на своём весе.'}
                </p>
              </Field>

              <div className="flex justify-end gap-3 pt-4 border-t border-[var(--p-outline)]">
                <button onClick={() => setShowGen(false)}
                  className="px-4 py-2 border border-[var(--p-outline)] rounded-lg text-[var(--color-text-secondary)] hover:bg-black/5">
                  Отмена
                </button>
                <button onClick={generate} disabled={!db}
                  className="px-4 py-2 bg-[var(--p-circle)] text-[var(--p-on-circle)] rounded-lg font-medium hover:bg-black/5 disabled:opacity-50 flex items-center gap-1.5">
                  <Zap className="w-4 h-4" /> Сгенерировать
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {programs.length === 0 && !showGen ? (
        <div className="text-center py-12 bg-[var(--p-labels)] rounded-xl border border-[var(--p-outline)]">
          <Dumbbell className="w-16 h-16 text-[var(--color-text-secondary)] mx-auto mb-4" />
          <h3 className="text-lg font-medium text-[var(--p-labels-text)] mb-2">Программ пока нет</h3>
          <p className="text-[var(--color-text-secondary)] mb-6">Сгенерируй первую под свою цель</p>
          <button onClick={() => setShowGen(true)}
            className="px-6 py-3 bg-[var(--p-circle)] text-[var(--p-on-circle)] rounded-lg font-medium hover:bg-black/5 inline-flex items-center gap-2">
            <Plus className="w-4 h-4" /> Создать
          </button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {programs.map(p => (
            <div key={p.id} className="bg-[var(--p-labels)] rounded-xl border border-[var(--p-outline)] overflow-hidden hover:border-[var(--p-outline)] transition-colors">
              <div className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-[var(--p-labels-text)] truncate">{p.name}</h3>
                    <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--color-text-secondary)] mt-1">
                      <span>{p.daysPerWeek} дн/нед</span><span>·</span>
                      <span>{p.weeks} нед</span><span>·</span>
                      <span>{p.phases.length} фаз</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button onClick={() => navigate(`/programs/${p.id}`)}
                      className="p-2 text-[var(--p-labels-text)] hover:bg-black/5 rounded-lg" title="Открыть">
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <button onClick={() => duplicate(p)}
                      className="p-2 text-[var(--color-text-secondary)] hover:bg-black/5 rounded-lg" title="Дублировать">
                      <Copy className="w-4 h-4" />
                    </button>
                    <button onClick={() => { if (confirm('Удалить программу?')) remove(p.id); }}
                      className="p-2 text-warning hover:bg-warning/20 rounded-lg" title="Удалить">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1 mt-3">
                  <span className="px-2 py-0.5 bg-[var(--p-circle)]/20 text-[var(--p-outline)] rounded text-xs">
                    {goalLabel(p.goal)}
                  </span>
                  {p.template && (
                    <span className="px-2 py-0.5 bg-[var(--p-outline)]/20 text-[var(--p-outline)] rounded text-xs">
                      {p.template}
                    </span>
                  )}
                  {p.phases.some(ph => ph.deload) && (
                    <span className="px-2 py-0.5 bg-[var(--p-circle)]/20 text-[var(--p-outline)] rounded text-xs">Разгрузка</span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const inputCls = 'w-full px-3 py-2 border border-[var(--p-outline)] rounded-lg bg-[var(--p-labels)] text-[var(--p-labels-text)]';

/** Уровень по-русски — как level_beginner / level_intermediate / level_advanced. */
function levelLabel(level: string): string {
  if (level === 'beginner') return 'Новичок';
  if (level === 'advanced') return 'Продвинутый';
  return 'Средний';
}

/** «1 подход / 2 подхода / 5 подходов» — как plurals slot_sets. */function pluralSets(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} подход`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} подхода`;
  return `${n} подходов`;
}

/** Подпись под упражнением — ровно как buildSlotRow в ProgramDetailActivity. */
function slotExtra(slot: Slot): string {
  const setsLabel = slot.sets > 0 ? pluralSets(slot.sets) + ' × ' : '';
  let extra = `${setsLabel}повторений — ${slot.reps} · Отдых: ${slot.rest}`;
  if ((slot.startWeight ?? 0) > 0) {
    const w = Math.abs(slot.startWeight! - Math.round(slot.startWeight!)) < 0.05
      ? String(Math.round(slot.startWeight!))
      : slot.startWeight!.toFixed(1);
    extra += ` · старт ${w} кг`;
  }
  if ((slot.workSec ?? 0) > 0 && !repsHasTime(slot.reps)) extra += ` · ${workLabel(slot.workSec!)}`;
  if (slot.dropset && slot.dropset.count > 0) extra += ` · дропсет −${slot.dropset.dropPct}%`;
  if (slot.group && slot.group !== slot.exercise) extra = `${slot.group} · ${extra}`;
  return extra;
}

// ---------------------------------------------------------------- деталь программы

export function ProgramDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const v2 = useV2();
  const { getById, update } = useProgramsStore();
  const coach = useCoachStore();
  const picker = usePicker();
  const { byName, groupNameById } = useExercises();

  const program = id ? getById(id) : undefined;
  const [selectedPhase, setSelectedPhase] = useState(0);
  const [editMode, setEditMode] = useState(false);

  const [renamingProgram, setRenamingProgram] = useState(false);
  const [programName, setProgramName] = useState('');
  const [renamingDay, setRenamingDay] = useState<{ day: Day; title: string } | null>(null);
  const [editingSlot, setEditingSlot] = useState<{
    day: Day; slot: Slot;
    sets: string; reps: string; rest: string; restEx: string;
    weight: string; workSec: string; workOn: boolean;
    inChain: boolean;
    dropOn: boolean; dropPct: number; dropReps: string; dropCount: number;
  } | null>(null);
  /** Диалог связки: отдых между упражнениями внутри круга (0 — без таймера). */
  const [chainEdit, setChainEdit] = useState<{ day: Day; li: number; rest: string } | null>(null);
  const [replacing, setReplacing] = useState<{ day: Day; slot: Slot } | null>(null);
  const [deleting, setDeleting] = useState<{ day: Day; slot: Slot } | null>(null);
  const [deletingDay, setDeletingDay] = useState<Day | null>(null);
  const [editingParams, setEditingParams] = useState<{ goal: string; level: string; weeks: string } | null>(null);
  const [copyingDay, setCopyingDay] = useState<Day | null>(null);
  const [clearingDay, setClearingDay] = useState<Day | null>(null);
  const [applyingDays, setApplyingDays] = useState(false);
  const [addingTo, setAddingTo] = useState<Day | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (text: string) => {
    setToast(text);
    window.setTimeout(() => setToast(null), 2500);
  };

  const outline = slotColor('outline');
  const labels = slotColor('labelsButtons');
  const circle = slotColor('circleIcons');
  const labelsText = slotColor('labelsText');

  const blend = (a: string, b: string, t: number): string => {
    const hex = (h: string) => h.replace('#', '');
    const ra = parseInt(hex(a).slice(0, 2), 16);
    const ga = parseInt(hex(a).slice(2, 4), 16);
    const ba = parseInt(hex(a).slice(4, 6), 16);
    const rb = parseInt(hex(b).slice(0, 2), 16);
    const gb = parseInt(hex(b).slice(2, 4), 16);
    const bb = parseInt(hex(b).slice(4, 6), 16);
    const r = Math.round(ra + (rb - ra) * t);
    const g = Math.round(ga + (gb - ga) * t);
    const bb2 = Math.round(ba + (bb - ba) * t);
    return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bb2.toString(16).padStart(2, '0')}`;
  };

  const roleBadge = (role: Slot['role'] | undefined) => {
    const label = role === 'main' ? 'осн' : role === 'secondary' ? 'всп' : role === 'isolation' ? 'изо' : null;
    if (!label) return null;
    const bg = blend(labels, circle, 0.35);
    return (
      <span className="flex-shrink-0" style={{
        background: bg, color: contrastOn(bg), fontSize: '10px', fontWeight: 700,
        borderRadius: '6px', padding: '1px 5px', lineHeight: 1,
      }}>{label}</span>
    );
  };

  // Хук обязан вызываться до любого раннего return — иначе порядок хуков
  // ломается при переходе «программа есть → программы нет».
  const phase = program ? program.phases[selectedPhase] : undefined;
  const week = phase ? phase.weekStart : 1;

  const report = useMemo(() => {
    if (!program || !phase) return null;
    return analyzePhase(phase, {
      picker,
      groupNameById: groupNameById(),
      byName: byName(),
      goal: program.goal,
      level: program.level,
    });
  }, [program, phase, picker, groupNameById, byName]);

  if (!program) {
    return (
      <div className="max-w-2xl mx-auto text-center py-12 w-full max-w-full">
        <h2 className="text-xl font-semibold mb-4" style={{ color: labelsText }}>
          Программа не найдена
        </h2>
        <button onClick={() => navigate('/programs')}
          className="fg-btn-primary px-4 py-2 rounded-lg text-sm font-medium">
          К списку
        </button>
      </div>
    );
  }

  // Фаза могла исчезнуть после правки программы — не роняем экран.
  if (!phase) {
    return (
      <div className="max-w-2xl mx-auto text-center py-12 w-full max-w-full">
        <h2 className="text-xl font-semibold mb-4" style={{ color: labelsText }}>
          Фаза не найдена
        </h2>
        <button onClick={() => setSelectedPhase(0)}
          className="fg-btn-primary px-4 py-2 rounded-lg text-sm font-medium">
          К первой фазе
        </button>
      </div>
    );
  }

  const setActive = () => {
    coach.setActiveProgram(program.id);
    coach.setCoachProgram(program.id);
    navigate('/coach');
  };

  const saveProgram = (next: Program) => {
    update(next);
  };

  /** Правка слотов одного дня (связки/дропсет/отдых). */
  const patchDaySlots = (day: Day, fn: (slots: Slot[]) => Slot[]) => {
    saveProgram({
      ...program,
      phases: program.phases.map(ph => (ph === phase
        ? { ...ph, days: ph.days.map(d => (d === day ? { ...d, slots: fn(d.slots) } : d)) }
        : ph)),
    });
  };
  const toggleLinkAt = (day: Day, li: number) => {
    patchDaySlots(day, slots => toggleLink(slots, li));
  };
  const applyChainRest = () => {
    if (!chainEdit) return;
    const sec = Math.max(0, Math.min(600, parseInt(chainEdit.rest, 10) || 0));
    patchDaySlots(chainEdit.day, slots => setChainRest(slots, chainEdit.li, sec));
    setChainEdit(null);
  };

  /** «+ Добавить день»: пустой день в конце фазы, дальше — упражнения из пикера. */
  const addDay = (phase: Phase) => {
    const day: Day = { title: `День ${phase.days.length + 1}`, slots: [] };
    const phases = program.phases.map(p =>
      p === phase ? { ...p, days: [...p.days, day] } : p
    );
    const daysPerWeek = Math.max(program.daysPerWeek, phase.days.length + 1);
    saveProgram({ ...program, phases, daysPerWeek });
  };

  const formatDate = (ts: number) =>
    new Date(ts).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });

  const toggleEdit = () => setEditMode(!editMode);

  const startWorkout = (day: Day) => {
    if (day.slots.length === 0) {
      showToast('В этом дне пока нет упражнений.');
      return;
    }
    coach.setActiveProgram(program.id);
    coach.setCoachProgram(program.id);
    navigate(`/workout?program=${encodeURIComponent(program.id)}&week=${week}&day=${encodeURIComponent(day.title)}`);
  };

  /* ---------- переименование программы ---------- */
  const openRenameProgram = () => {
    setProgramName(program.name);
    setRenamingProgram(true);
  };
  const applyRenameProgram = () => {
    const name = programName.trim();
    if (!name || name === program.name) {
      setRenamingProgram(false);
      return;
    }
    saveProgram({ ...program, name });
    setRenamingProgram(false);
  };

  /* ---------- переименование дня ---------- */
  const openRenameDay = (day: Day) => {
    setRenamingDay({ day, title: day.title });
  };
  const applyRenameDay = () => {
    if (!renamingDay) return;
    const title = renamingDay.title.trim();
    if (!title) return;
    saveProgram({
      ...program,
      phases: program.phases.map(ph => {
        if (ph !== phase) return ph;
        return {
          ...ph,
          days: ph.days.map(d => d === renamingDay.day ? { ...d, title } : d),
        };
      }),
    });
    renameDayCycle(program.id, renamingDay.day.title, title);
    setRenamingDay(null);
  };

  /* ---------- правка подхода ---------- */
  const openEditSlot = (day: Day, slot: Slot) => {
    const member = dayChains(day.slots).get(day.slots.indexOf(slot));
    setEditingSlot({
      day, slot,
      sets: String(slot.sets > 0 ? slot.sets : 3),
      reps: slot.reps, rest: slot.rest, restEx: slot.restEx || '',
      weight: (slot.startWeight ?? 0) > 0 ? String(slot.startWeight) : '',
      workSec: (slot.workSec ?? 0) > 0 ? String(slot.workSec) : '40',
      workOn: (slot.workSec ?? 0) > 0,
      inChain: !!member,
      dropOn: !!slot.dropset,
      dropPct: slot.dropset?.dropPct ?? 20,
      dropReps: slot.dropset?.reps ?? '',
      dropCount: slot.dropset?.count ?? 1,
    });
  };
  const applyEditSlot = () => {
    if (!editingSlot) return;
    const {
      day, slot, sets, reps, rest, restEx, weight, workSec, workOn,
      dropOn, dropPct, dropReps, dropCount,
    } = editingSlot;
    const next: Slot = {
      ...slot,
      sets: Math.max(1, Math.min(20, parseInt(sets, 10) || 3)),
      reps: reps.trim() || slot.reps,
      rest: rest.trim() || slot.rest,
      restEx: restEx.trim() || undefined,
      startWeight: parseFloat(weight.replace(',', '.')) || 0,
      workSec: workOn ? Math.max(1, Math.min(3600, parseInt(workSec, 10) || 40)) : 0,
      dropset: dropOn
        ? {
          dropPct: [10, 20, 30].includes(dropPct) ? dropPct : 20,
          reps: dropReps.trim() || '8',
          count: Math.max(1, Math.min(MAX_DROP_COUNT, dropCount || 1)),
        }
        : undefined,
    };
    saveProgram({
      ...program,
      phases: program.phases.map(ph => {
        if (ph !== phase) return ph;
        return {
          ...ph,
          days: ph.days.map(d => d === day
            ? { ...d, slots: d.slots.map(s => s === slot ? next : s) }
            : d),
        };
      }),
    });
    setEditingSlot(null);
  };

  /* ---------- замена упражнения ---------- */
  const openReplace = (day: Day, slot: Slot) => {
    setReplacing({ day, slot });
  };
  const applyReplace = (exercise: string) => {
    if (!replacing) return;
    const { day, slot } = replacing;
    const byNameMap = byName();
    const ex = byNameMap.get(exercise);
    const prev = byNameMap.get(slot.exercise);
    const group = ex ? (groupNameById()[ex.muscleGroup] || slot.group) : slot.group;
    let patch: Partial<Slot> = {};
    if (isCardioExercise(ex)) {
      patch = cardioDefaults(program.goal);
    } else if (isCardioExercise(prev)) {
      patch = strengthDefaults();
    }
    saveProgram({
      ...program,
      phases: program.phases.map(ph => {
        if (ph !== phase) return ph;
        return {
          ...ph,
          days: ph.days.map(d => d === day
            ? { ...d, slots: d.slots.map(s => s === slot ? { ...s, exercise, group, ...patch } : s) }
            : d),
        };
      }),
    });
    setReplacing(null);
  };

  /* ---------- удаление подхода ---------- */
  const openDelete = (day: Day, slot: Slot) => {
    setDeleting({ day, slot });
  };
  const applyDelete = () => {
    if (!deleting) return;
    const { day, slot } = deleting;
    saveProgram({
      ...program,
      phases: program.phases.map(ph => {
        if (ph !== phase) return ph;
        return {
          ...ph,
          days: ph.days.map(d => d === day
            ? { ...d, slots: normalizeChains(d.slots.filter(s => s !== slot)) }
            : d),
        };
      }),
    });
    setDeleting(null);
  };

  /* ---------- дни: перестановка, копия, удаление ---------- */
  const moveDay = (day: Day, dir: -1 | 1) => {
    const idx = phase.days.indexOf(day);
    const to = idx + dir;
    if (idx < 0 || to < 0 || to >= phase.days.length) return;
    const days = [...phase.days];
    days.splice(idx, 1);
    days.splice(to, 0, day);
    const neighbour = days[idx];
    if (neighbour) swapDayCycle(program.id, day.title, neighbour.title);
    saveProgram({
      ...program,
      phases: program.phases.map(ph => (ph === phase ? { ...ph, days } : ph)),
    });
  };

  const copyTitleIn = (days: Day[], title: string) => {
    const base = `${title} (копия)`;
    let out = base;
    let n = 2;
    while (days.some(d => d.title === out)) out = `${base} ${n++}`;
    return out;
  };

  const copyDayTitle = (title: string) => copyTitleIn(phase.days, title);

  const duplicateDay = (day: Day) => {
    const copy: Day = {
      title: copyDayTitle(day.title),
      slots: day.slots.map(s => ({ ...s })),
    };
    const days = [...phase.days];
    days.splice(phase.days.indexOf(day) + 1, 0, copy);
    saveProgram({
      ...program,
      phases: program.phases.map(ph => (ph === phase ? { ...ph, days } : ph)),
      daysPerWeek: Math.max(program.daysPerWeek, days.length),
    });
    setToast('День скопирован.');
  };

  const openDeleteDay = (day: Day) => {
    if (phase.days.length <= 1) {
      setToast('Нельзя удалить последний день программы.');
      return;
    }
    setDeletingDay(day);
  };

  const applyDeleteDay = () => {
    if (!deletingDay) return;
    const days = phase.days.filter(d => d !== deletingDay);
    const daysPerWeek = Math.max(1, ...program.phases.map(ph => (ph === phase ? days.length : ph.days.length)));
    removeDayCycle(program.id, deletingDay.title);
    saveProgram({
      ...program,
      phases: program.phases.map(ph => (ph === phase ? { ...ph, days } : ph)),
      daysPerWeek,
    });
    setDeletingDay(null);
  };

  /* ---------- параметры программы ---------- */
  const openParams = () => setEditingParams({
    goal: normalizeGoal(program.goal),
    level: program.level,
    weeks: String(program.weeks),
  });

  const applyParams = () => {
    if (!editingParams) return;
    const weeks = Math.max(1, Math.min(52, parseInt(editingParams.weeks, 10) || program.weeks));
    const oldWeeks = Math.max(1, program.weeks);
    const phases = program.phases.map(ph => {
      if (weeks === oldWeeks) return ph;
      const start = Math.max(1, Math.min(weeks, Math.round((ph.weekStart - 1) * weeks / oldWeeks) + 1));
      const end = Math.max(start, Math.min(weeks, Math.round(ph.weekEnd * weeks / oldWeeks)));
      return { ...ph, weekStart: start, weekEnd: end };
    });
    saveProgram({ ...program, goal: editingParams.goal, level: editingParams.level, weeks, phases });
    setEditingParams(null);
    setToast('Параметры сохранены.');
  };

  /* ---------- копия дня в другую фазу ---------- */
  const applyCopyDay = (target: Phase) => {
    if (!copyingDay) return;
    const copy: Day = {
      title: copyTitleIn(target.days, copyingDay.title),
      slots: copyingDay.slots.map(s => ({ ...s })),
    };
    saveProgram({
      ...program,
      phases: program.phases.map(ph => (ph === target ? { ...ph, days: [...ph.days, copy] } : ph)),
    });
    setCopyingDay(null);
    setToast(`День скопирован в «${phaseRange(target.weekStart, target.weekEnd)}».`);
  };

  /* ---------- очистка дня ---------- */
  const applyClearDay = () => {
    if (!clearingDay) return;
    saveProgram({
      ...program,
      phases: program.phases.map(ph => (ph === phase
        ? { ...ph, days: ph.days.map(d => (d === clearingDay ? { ...d, slots: [] } : d)) }
        : ph)),
    });
    setClearingDay(null);
  };

  /* ---------- дни одной фазы — на все фазы ---------- */
  const applyDaysToAllPhases = () => {
    saveProgram({
      ...program,
      phases: program.phases.map(ph => (ph === phase
        ? ph
        : { ...ph, days: phase.days.map(d => ({ ...d, title: copyTitleIn(ph.days, d.title), slots: d.slots.map(s => ({ ...s })) })) })),
    });
    setApplyingDays(false);
    setToast('Дни применены ко всем фазам.');
  };

  /* ---------- перемещение подхода ---------- */
  const moveSlot = (day: Day, slot: Slot, dir: -1 | 1) => {
    const idx = day.slots.indexOf(slot);
    const to = idx + dir;
    if (idx < 0 || to < 0 || to >= day.slots.length) return;
    const nextSlots = [...day.slots];
    nextSlots.splice(idx, 1);
    nextSlots.splice(to, 0, slot);
    saveProgram({
      ...program,
      phases: program.phases.map(ph => {
        if (ph !== phase) return ph;
        return { ...ph, days: ph.days.map(d => d === day ? { ...d, slots: normalizeChains(nextSlots) } : d) };
      }),
    });
  };

  /* ---------- добавление упражнения ---------- */
  const openAdd = (day: Day) => {
    setAddingTo(day);
  };
  const applyAdd = (names: string[]) => {
    if (!addingTo || names.length === 0) return;
    const sets = phase ? parseInt(String((phase.scheme.match(/^(\d+)/) || [0, 3])[1]), 10) || 3 : 3;
    const names2 = byName();
    const groupNames = groupNameById();
    const added: Slot[] = names.map(name => {
      const ex = names2.get(name);
      const base: Slot = {
        exercise: name,
        group: ex ? (groupNames[ex.muscleGroup] || '') : '',
        reps: '10–12',
        rest: '60–90 сек',
        sets,
        role: 'secondary',
      };
      return isCardioExercise(ex) ? { ...base, ...cardioDefaults(program.goal) } : base;
    });
    saveProgram({
      ...program,
      phases: program.phases.map(ph => {
        if (ph !== phase) return ph;
        return {
          ...ph,
          days: ph.days.map(d => d === addingTo
            ? { ...d, slots: [...d.slots, ...added] }
            : d),
        };
      }),
    });
    setAddingTo(null);
  };

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--color-bg)' }}>
      {/* Шапка как в APK: заголовок «Программы тренировок», без кнопок справа */}
      <PageHeader title="Программы тренировок" onBack={() => navigate('/programs')} />

      <div className="max-w-4xl mx-auto space-y-4 px-4 pb-30 w-full max-w-full">
        {/* Название программы — отдельной строкой, 22sp, переносится */}
        <div
          className="text-[22px] font-bold leading-tight pt-2 cursor-pointer"
          style={{ color: 'var(--color-text-main)' }}
          onClick={openRenameProgram}
          role="button"
          tabIndex={0}
        >
          {program.name}
        </div>
        <div className="text-[13px] leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
          {goalLabel(program.goal)} · {levelLabel(program.level)}
          <br />
          {program.daysPerWeek} {plural(program.daysPerWeek, 'тренировка', 'тренировки', 'тренировок')} в неделю · {program.weeks} нед.
          {program.focus ? (
            <>
              <br />
              Акцент: {focusLabel(program.focus)}
            </>
          ) : null}
        </div>
        <div className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
          Дата создания: {formatDate(program.createdAt)}
        </div>

        {/* Три кнопки на всю ширину: в v2 — как кнопки v2 (розовая primary + ghost с 3D-подъёмом),
            в классике — как btnCoach/btnEdit в APK; «Поделиться программой» тоже с обводкой */}
        <div className="flex flex-col gap-2 pt-1">
          <button
            onClick={setActive}
            className={clsx(
              'w-full px-4',
              v2 ? 'v2-btn-primary' : 'min-h-[48px] rounded-[22px] text-[14px] font-medium active:opacity-80'
            )}
            style={v2 ? undefined : { border: `1px solid ${outline}`, color: labelsText }}
          >
            Карманный тренер
          </button>
          <button
            onClick={toggleEdit}
            className={clsx(
              'w-full px-4',
              v2 ? 'v2-btn-ghost' : 'min-h-[48px] rounded-[22px] text-[14px] font-medium active:opacity-80'
            )}
            style={v2 ? undefined : { border: `1px solid ${outline}`, color: labelsText }}
          >
            {editMode ? 'Готово' : 'Редактировать'}
          </button>
          <button
            onClick={() => downloadProgramFile(program)}
            className={clsx(
              'w-full px-4',
              v2 ? 'v2-btn-ghost' : 'min-h-[44px] rounded-[22px] text-[13px] font-medium active:opacity-80'
            )}
            style={v2 ? undefined : { border: `1px solid ${outline}`, color: labelsText }}
          >
            Поделиться программой
          </button>
        </div>

        {/* Тренировочный план */}
        <div style={{ color: labelsText, fontWeight: 700, fontSize: '15px', marginBottom: '8px', marginTop: '10px' }}>
          Тренировочный план
        </div>

        {/* Карточка «Фазы» — как в вебе: выбираешь фазу, ниже только её дни */}
        <div style={{ background: 'var(--p-labels)', border: `1px solid ${outline}`, borderRadius: '18px', padding: '16px' }}>
          <div style={{ color: labelsText, fontWeight: 700, fontSize: '15px', marginBottom: '8px' }}>
            Фазы
          </div>
          {editMode && (
            <>
              <div
                onClick={openRenameProgram}
                className="cursor-pointer mb-1"
                style={{ color: labelsText, fontWeight: 700, fontSize: '13px', padding: '6px 8px' }}
              >
                Название программы
              </div>
              <div
                onClick={openParams}
                className="cursor-pointer mb-1"
                style={{ color: labelsText, fontWeight: 700, fontSize: '13px', padding: '6px 8px' }}
              >
                Параметры программы
              </div>
            </>
          )}
          <div className="space-y-2">
            {program.phases.map((ph, i) => {
              const sel = i === selectedPhase;
              return (
                <button
                  key={i}
                  onClick={() => setSelectedPhase(i)}
                  className="w-full text-left p-3 rounded-[14px] transition-colors focus:outline-none"
                  style={{
                    background: sel ? withAlpha(circle, 0.33) : 'transparent',
                    border: `${sel ? 2 : 1}px solid ${sel ? circle : withAlpha(outline, 0.6)}`,
                    color: 'var(--color-text-main)',
                  }}
                >
                  <div className="font-semibold text-[15px]">
                    {phaseRange(ph.weekStart, ph.weekEnd)} · {ph.label}
                  </div>
                  <div className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                    {ph.scheme}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Карточка выбранной фазы: заголовок, схема, анализ, дни */}
        {phase && (
          <div style={{ background: 'var(--p-labels)', border: `1px solid ${outline}`, borderRadius: '18px', padding: '16px', marginTop: '8px' }}>
            <div style={{ color: labelsText, fontWeight: 700, fontSize: '16px', marginBottom: '4px' }}>
              {phaseRange(phase.weekStart, phase.weekEnd)} · {phase.label}
            </div>
            <div className="text-sm" style={{ color: 'var(--color-text-secondary)', marginBottom: '10px' }}>
              {phase.scheme}
            </div>

            {report && !report.empty && (
              <div className="mt-4">
                {report.regionVolume.length > 0 && (
                  <div className="mt-4">
                    <div style={{ color: labelsText, fontWeight: 700, fontSize: '13px', marginBottom: '6px' }}>
                      Объём по регионам
                    </div>
                    <div className="space-y-3">
                      {report.regionVolume.map(([name, v]) => {
                        const max = Math.max(1, ...report.regionVolume.map(x => x[1]));
                        return (
                          <div key={name} className="flex items-center gap-3">
                            <span className="w-28 text-sm flex-shrink-0 truncate" style={{ color: 'var(--color-text-secondary)' }}>
                              {name}
                            </span>
                            <div className="flex-1 h-3 rounded overflow-hidden" style={{ background: withAlpha(outline, 0.26) }}>
                              <div className="h-full rounded" style={{ background: circle, width: `${Math.max(1, (v / max) * 100)}%` }} />
                            </div>
                            <span className="w-8 text-right text-xs font-mono" style={{ color: 'var(--color-text-secondary)' }}>
                              {v}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                {report.muscleVolume.length > 0 && (
                  <div className="mt-4">
                    <div style={{ color: labelsText, fontWeight: 700, fontSize: '13px', marginBottom: '6px' }}>
                      Объём по мышцам
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {report.muscleVolume.map(([name, v]) => (
                        <span key={name} className="px-2 py-1 rounded text-[11px] font-medium border flex-shrink-0" style={{
                          background: withAlpha(circle, 0.22),
                          borderColor: withAlpha(outline, 0.66),
                          color: 'var(--color-text-main)',
                        }}>
                          {name}: {v}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <div className="mt-4">
                  <div style={{ color: labelsText, fontWeight: 700, fontSize: '13px', marginBottom: '6px' }}>
                    Как улучшить план
                  </div>
                  <div style={{ color: 'var(--color-text-secondary)', fontSize: '13px', lineHeight: 1.5 }}>
                    <div style={{ marginBottom: '2px' }}>
                      {report.ok
                        ? 'План сбалансирован — можно тренироваться. Ниже — на что обратить внимание.'
                        : 'Есть что подтянуть:'}
                    </div>
                    {report.tips.map((t, i) => (
                      <div key={i} style={{ marginBottom: '2px' }}>• {t}</div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Дни фазы */}
            {phase.days.map((day, di) => (
              <div key={day.title} className="mt-5">
                <div style={{ borderTop: `1px solid ${withAlpha(outline, 0.44)}`, paddingTop: '10px' }} />
                <div
                  onClick={() => (editMode ? openRenameDay(day) : startWorkout(day))}
                  className="flex items-center justify-between cursor-pointer"
                  role="button"
                  tabIndex={0}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '15px', color: 'var(--color-text-main)' }}>
                      {day.title}
                    </div>
                    {day.slots.length === 0 && (
                      <div style={{ color: 'var(--color-text-secondary)', fontSize: '11px' }}>Нет упражнений</div>
                    )}
                  </div>
                  <div style={{ color: labelsText, fontSize: '13px', fontWeight: 600 }}>
                    {editMode ? 'Переименовать' : 'Начать тренировку'}
                  </div>
                </div>
                {editMode && (
                  <div className="flex items-center gap-2 mt-1 flex-wrap">
                    <button
                      onClick={(e) => { e.stopPropagation(); moveDay(day, -1); }}
                      disabled={di === 0}
                      className="text-xs px-2"
                      style={{ color: di === 0 ? 'var(--color-text-secondary)' : labelsText }}
                    >
                      ▲
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); moveDay(day, +1); }}
                      disabled={di === phase.days.length - 1}
                      className="text-xs px-2"
                      style={{ color: di === phase.days.length - 1 ? 'var(--color-text-secondary)' : labelsText }}
                    >
                      ▼
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); duplicateDay(day); }}
                      className="text-[12px] underline underline-offset-2"
                      style={{ color: labelsText }}
                    >
                      Дублировать
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); openDeleteDay(day); }}
                      className="text-[12px] underline underline-offset-2"
                      style={{ color: 'var(--color-text-secondary)' }}
                    >
                      Удалить
                    </button>
                    {program.phases.length > 1 && (
                      <button
                        onClick={(e) => { e.stopPropagation(); setCopyingDay(day); }}
                        className="text-[12px] underline underline-offset-2"
                        style={{ color: labelsText }}
                      >
                        В другую фазу
                      </button>
                    )}
                    {day.slots.length > 0 && (
                      <button
                        onClick={(e) => { e.stopPropagation(); setClearingDay(day); }}
                        className="text-[12px] underline underline-offset-2"
                        style={{ color: 'var(--color-text-secondary)' }}
                      >
                        Очистить
                      </button>
                    )}
                  </div>
                )}
                <div className="mt-2 space-y-2">
                  {day.slots.map((slot, si) => {
                    const chains = dayChains(day.slots);
                    const member = chains.get(si);
                    const nextMember = chains.get(si + 1);
                    const linkedNext = !!member && !!nextMember && member.key === nextMember.key;
                    return (
                    <Fragment key={si}>
                    <div className="py-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {member && (
                          <span className="inline-flex items-center justify-center px-1 min-w-[22px] rounded-[6px] text-[10px] font-bold flex-shrink-0"
                            style={{ background: 'var(--p-circle)', color: 'var(--p-on-circle)' }}
                            title="Суперсет">
                            {member.label}
                          </span>
                        )}
                        {roleBadge(slot.role)}
                        <span className="text-[14px] leading-snug" style={{ color: 'var(--color-text-main)' }}>
                          {shortExerciseName(slot.exercise)}
                        </span>
                      </div>
                      <div className="text-[12px] mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                        {slotExtra(slot)}
                      </div>
                      {editMode && (
                        <div className="flex items-center gap-2 mt-2 pt-2">
                          <button
                            onClick={(e) => { e.stopPropagation(); moveSlot(day, slot, -1); }}
                            disabled={si === 0}
                            className="text-xs px-2"
                            style={{ color: si === 0 ? 'var(--color-text-secondary)' : labelsText }}
                          >
                            ▲
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); moveSlot(day, slot, +1); }}
                            disabled={si === day.slots.length - 1}
                            className="text-xs px-2"
                            style={{ color: si === day.slots.length - 1 ? 'var(--color-text-secondary)' : labelsText }}
                          >
                            ▼
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); openEditSlot(day, slot); }}
                            className="text-[12px] underline underline-offset-2"
                            style={{ color: labelsText }}
                          >
                            Изменить
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); openReplace(day, slot); }}
                            className="text-[12px] underline underline-offset-2"
                            style={{ color: labelsText }}
                          >
                            Заменить
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); openDelete(day, slot); }}
                            className="text-[12px] underline underline-offset-2"
                            style={{ color: 'var(--color-text-secondary)' }}
                          >
                            Удалить
                          </button>
                        </div>
                      )}
                    </div>
                    {/* Строка-связка между соседними упражнениями (режим правки):
                        «Связать в суперсет» / «Суперсет A1–A2 · отдых внутри круга: N с». */}
                    {editMode && si < day.slots.length - 1 && (linkedNext ? (
                      <div className="flex items-center gap-1 pl-1 pr-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setChainEdit({ day, li: si, rest: String(member?.rest ?? 0) });
                          }}
                          className="flex-1 min-w-0 inline-flex items-center gap-1 rounded-[12px] px-2.5 min-h-[30px] text-[12px] font-semibold text-left active:opacity-80"
                          style={{ background: 'var(--p-circle)', color: 'var(--p-on-circle)' }}>
                          <Link2 size={12} className="flex-shrink-0" />
                          <span className="truncate">
                            Суперсет {chainRange(member)} · отдых внутри круга:{' '}
                            {member && member.rest > 0 ? `${member.rest} с` : 'без таймера'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); toggleLinkAt(day, si); }}
                          className="flex-shrink-0 whitespace-nowrap text-[12px] px-2 py-1.5 active:opacity-70"
                          style={{ color: 'var(--color-text-secondary)' }}>
                          Разорвать
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); toggleLinkAt(day, si); }}
                        className="ml-1 inline-flex items-center gap-1 rounded-full px-2.5 min-h-[30px] text-[12px] active:opacity-80"
                        style={{ background: 'transparent', color: 'var(--color-text-secondary)', border: '1px solid var(--p-circle)' }}>
                        <Link2 size={12} /> Связать в суперсет
                      </button>
                    ))}
                    </Fragment>
                  );
                  })}
                  {editMode && (
                    <div
                      onClick={(e) => { e.stopPropagation(); openAdd(day); }}
                      className="cursor-pointer mt-3"
                      style={{ color: labelsText, fontWeight: 700, fontSize: '13px', padding: '6px 8px' }}
                    >
                      + Добавить упражнение
                    </div>
                  )}
                </div>
              </div>
            ))}
            {editMode && (
              <div
                onClick={(e) => { e.stopPropagation(); addDay(phase); }}
                className="cursor-pointer mt-4"
                style={{ color: labelsText, fontWeight: 700, fontSize: '13px', padding: '6px 8px' }}
              >
                + Добавить день
              </div>
            )}
            {editMode && program.phases.length > 1 && (
              <div
                onClick={() => setApplyingDays(true)}
                className="cursor-pointer mt-2"
                style={{ color: labelsText, fontWeight: 700, fontSize: '13px', padding: '6px 8px' }}
              >
                Применить дни ко всем фазам
              </div>
            )}
          </div>
        )}
      </div>

      {/* Диалог переименования программы */}
      {renamingProgram && (
        <Dialog title="Название программы" onClose={() => setRenamingProgram(false)}
          actions={
            <>
              <DialogAction onClick={() => setRenamingProgram(false)}>Отмена</DialogAction>
              <DialogAction strong onClick={applyRenameProgram}>Сохранить</DialogAction>
            </>
          }>
          <Field label="Название программы">
            <input className="fg-input" value={programName} onChange={e => setProgramName(e.target.value)} />
          </Field>
        </Dialog>
      )}

      {/* Диалог переименования дня */}
      {renamingDay && (
        <Dialog title="Название дня" onClose={() => setRenamingDay(null)}
          actions={
            <>
              <DialogAction onClick={() => setRenamingDay(null)}>Отмена</DialogAction>
              <DialogAction strong onClick={applyRenameDay}>Сохранить</DialogAction>
            </>
          }>
          <Field label="Название дня">
            <input className="fg-input" value={renamingDay.title} onChange={e => setRenamingDay({ ...renamingDay, title: e.target.value })} />
          </Field>
        </Dialog>
      )}

      {/* Диалог правки подхода (подходы/повторы/отдых/вес/время) */}
      {editingSlot && (
        <Dialog title={editingSlot.slot.exercise} onClose={() => setEditingSlot(null)}
          actions={
            <>
              <DialogAction onClick={() => setEditingSlot(null)}>Отмена</DialogAction>
              <DialogAction strong onClick={applyEditSlot}>Сохранить</DialogAction>
            </>
          }>
          <div className="space-y-3 pt-1">
            <div>
              <div className="text-[11px] mb-1" style={{ color: 'var(--color-text-secondary)' }}>Подходы</div>
              <Field label="Подходы">
                <input className="fg-input" value={editingSlot.sets} onChange={e => setEditingSlot(s => s ? { ...s, sets: e.target.value } : null)} placeholder="3" />
              </Field>
            </div>
            <div>
              <div className="text-[11px] mb-1" style={{ color: 'var(--color-text-secondary)' }}>Повторы</div>
              <Field label="Повторы">
                <input className="fg-input" value={editingSlot.reps} onChange={e => setEditingSlot(s => s ? { ...s, reps: e.target.value } : null)} placeholder="10–12" />
              </Field>
            </div>
            <div>
              <div className="text-[11px] mb-1" style={{ color: 'var(--color-text-secondary)' }}>Отдых между подходами</div>
              <Field label="Отдых между подходами">
                <input className="fg-input" value={editingSlot.rest} onChange={e => setEditingSlot(s => s ? { ...s, rest: e.target.value } : null)} placeholder="60–90 сек" />
              </Field>
            </div>
            <div>
              <div className="text-[11px] mb-1" style={{ color: 'var(--color-text-secondary)' }}>
                {editingSlot.inChain ? 'Отдых между кругами суперсета' : 'Отдых между упражнениями'}
              </div>
              <Field label={editingSlot.inChain ? 'Отдых между кругами суперсета' : 'Отдых между упражнениями'}>
                <input className="fg-input" value={editingSlot.restEx} onChange={e => setEditingSlot(s => s ? { ...s, restEx: e.target.value } : null)} placeholder="—" />
              </Field>
            </div>
            <div>
              <div className="text-[11px] mb-1" style={{ color: 'var(--color-text-secondary)' }}>Стартовый вес, кг</div>
              <Field label="Стартовый вес, кг">
                <input className="fg-input" value={editingSlot.weight} onChange={e => setEditingSlot(s => s ? { ...s, weight: e.target.value } : null)} placeholder="Не задан" />
              </Field>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={editingSlot.workOn}
                onChange={() => setEditingSlot(s => s ? { ...s, workOn: !s.workOn } : null)}
                className="w-4 h-4 rounded"
                style={{ accentColor: labelsText }}
              />
              <span className="text-[13px] font-medium" style={{ color: 'var(--color-text-main)' }}>Считать время подхода</span>
            </div>
            {editingSlot.workOn && (
              <div>
                <Field label="Секунд на подход">
                  <input className="fg-input" value={editingSlot.workSec} onChange={e => setEditingSlot(s => s ? { ...s, workSec: e.target.value } : null)} placeholder="40" />
                </Field>
              </div>
            )}
            {/* Дропсет: галочка + сброс %, повторы после сброса, число сбросов */}
            <div className="pt-3" style={{ borderTop: '1px solid var(--p-outline)' }}>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={editingSlot.dropOn}
                  onChange={() => setEditingSlot(s => s ? {
                    ...s,
                    dropOn: !s.dropOn,
                    dropReps: !s.dropOn && !s.dropReps ? '6–8' : s.dropReps,
                  } : null)}
                  className="w-4 h-4 rounded"
                  style={{ accentColor: labelsText }}
                />
                <span className="text-[13px] font-bold" style={{ color: 'var(--color-text-main)' }}>Дропсет</span>
              </label>
              {editingSlot.dropOn && (
                <div className="mt-2 space-y-2">
                  <div>
                    <div className="text-[11px] mb-1" style={{ color: 'var(--color-text-secondary)' }}>Сброс веса</div>
                    <div className="flex gap-1.5">
                      {[10, 20, 30].map(pct => (
                        <button key={pct} type="button"
                          onClick={() => setEditingSlot(s => s ? { ...s, dropPct: pct } : null)}
                          className="flex-1 min-h-[36px] rounded-[14px] text-[12px] font-bold active:opacity-80"
                          style={editingSlot.dropPct === pct
                            ? { background: 'var(--p-circle)', color: 'var(--p-on-circle)' }
                            : { background: 'transparent', color: 'var(--p-labels-text)', border: '1px solid var(--p-outline)' }}>
                          −{pct}%
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="flex-1 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
                      Повторы после сброса
                    </span>
                    <input className="fg-input" style={{ width: 96 }}
                      value={editingSlot.dropReps} placeholder="6–8"
                      onChange={e => setEditingSlot(s => s ? { ...s, dropReps: e.target.value } : null)} />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="flex-1 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>Сбросов</span>
                    <button type="button" aria-label="Меньше сбросов"
                      onClick={() => setEditingSlot(s => s ? { ...s, dropCount: Math.max(1, s.dropCount - 1) } : null)}
                      className="w-11 min-h-[36px] rounded-[14px] text-[14px] font-bold active:opacity-80"
                      style={{ background: 'transparent', color: 'var(--p-labels-text)', border: '1px solid var(--p-outline)' }}>
                      −
                    </button>
                    <span className="w-8 text-center text-[14px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                      {editingSlot.dropCount}
                    </span>
                    <button type="button" aria-label="Больше сбросов"
                      onClick={() => setEditingSlot(s => s ? { ...s, dropCount: Math.min(MAX_DROP_COUNT, s.dropCount + 1) } : null)}
                      className="w-11 min-h-[36px] rounded-[14px] text-[14px] font-bold active:opacity-80"
                      style={{ background: 'transparent', color: 'var(--p-labels-text)', border: '1px solid var(--p-outline)' }}>
                      +
                    </button>
                  </div>
                  <div className="text-[12px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                    {dropsetPreview(
                      editingSlot.reps,
                      parseFloat(editingSlot.weight.replace(',', '.')) || 0,
                      {
                        dropPct: editingSlot.dropPct,
                        reps: editingSlot.dropReps.trim() || '8',
                        count: editingSlot.dropCount,
                      },
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </Dialog>
      )}

      {/* Диалог связки: отдых между упражнениями внутри круга (0 — без таймера) */}
      {chainEdit && (() => {
        const member = dayChains(chainEdit.day.slots).get(chainEdit.li);
        const cur = parseInt(chainEdit.rest, 10);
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
                    style={cur === sec
                      ? { background: 'var(--p-circle)', color: 'var(--p-on-circle)' }
                      : { background: 'transparent', color: 'var(--p-labels-text)', border: '1px solid var(--p-outline)' }}>
                    {sec === 0 ? '0' : `${sec} с`}
                  </button>
                ))}
              </div>
              <input className="fg-input mt-1.5" inputMode="numeric"
                value={chainEdit.rest} placeholder="Своё значение, сек"
                onChange={e => setChainEdit(c => c ? { ...c, rest: e.target.value } : null)} />
            </div>
          </Dialog>
        );
      })()}

      {/* Диалог замены упражнения: альтернативы + список группы, как в APK */}
      {replacing && (
        <ReplaceExercisePicker
          title="Заменить упражнение"
          currentName={replacing.slot.exercise}
          groupId={replacing.slot.group}
          onPick={applyReplace}
          onClose={() => setReplacing(null)}
        />
      )}

      {/* Диалог удаления подхода */}
      {editingParams && (
        <Dialog title="Параметры программы" onClose={() => setEditingParams(null)}
          actions={
            <>
              <DialogAction onClick={() => setEditingParams(null)}>Отмена</DialogAction>
              <DialogAction strong onClick={applyParams}>Сохранить</DialogAction>
            </>
          }>
          <div className="mb-3">
            <div style={{ color: 'var(--color-text-secondary)', fontSize: '13px', fontWeight: 700, marginBottom: '6px' }}>Цель</div>
            <select
              style={{ background: 'var(--p-labels)', border: '1px solid var(--p-outline)', color: 'var(--color-text-main)', width: '100%', padding: '12px 14px', borderRadius: '14px', fontSize: '15px' }}
              value={editingParams.goal}
              onChange={e => setEditingParams({ ...editingParams, goal: e.target.value })}
            >
              {GOALS_ALL.map(g => <option key={g} value={g}>{GOAL_LABELS[g]}</option>)}
            </select>
          </div>
          <div className="mb-3">
            <div style={{ color: 'var(--color-text-secondary)', fontSize: '13px', fontWeight: 700, marginBottom: '6px' }}>Уровень</div>
            <select
              style={{ background: 'var(--p-labels)', border: '1px solid var(--p-outline)', color: 'var(--color-text-main)', width: '100%', padding: '12px 14px', borderRadius: '14px', fontSize: '15px' }}
              value={editingParams.level}
              onChange={e => setEditingParams({ ...editingParams, level: e.target.value })}
            >
              <option value="beginner">Новичок</option>
              <option value="intermediate">Средний</option>
              <option value="advanced">Продвинутый</option>
            </select>
          </div>
          <div>
            <div style={{ color: 'var(--color-text-secondary)', fontSize: '13px', fontWeight: 700, marginBottom: '6px' }}>Недель в программе</div>
            <input
              style={{ background: 'var(--p-labels)', border: '1px solid var(--p-outline)', color: 'var(--color-text-main)', width: '100%', padding: '12px 14px', borderRadius: '14px', fontSize: '15px' }}
              type="number"
              min={1}
              max={52}
              value={editingParams.weeks}
              onChange={e => setEditingParams({ ...editingParams, weeks: e.target.value })}
            />
          </div>
        </Dialog>
      )}

      {copyingDay && (
        <Dialog title="Копировать день в фазу" onClose={() => setCopyingDay(null)}
          actions={<DialogAction onClick={() => setCopyingDay(null)}>Отмена</DialogAction>}>
          <div>
            {program.phases.filter(ph => ph !== phase).map((ph, i) => (
              <div
                key={i}
                onClick={() => applyCopyDay(ph)}
                className="cursor-pointer py-2"
                style={{ color: labelsText, fontSize: '15px' }}
              >
                {phaseRange(ph.weekStart, ph.weekEnd)}{ph.label ? ` · ${ph.label}` : ''}
              </div>
            ))}
          </div>
        </Dialog>
      )}

      {clearingDay && (
        <ConfirmDialog title="Очистить день?"
          message={`Все упражнения дня «${clearingDay.title}» будут удалены. Тренировки в истории останутся.`}
          onConfirm={applyClearDay}
          onClose={() => setClearingDay(null)}
        />
      )}

      {applyingDays && (
        <ConfirmDialog title="Применить ко всем фазам?"
          message={`Дни фазы «${phaseRange(phase.weekStart, phase.weekEnd)}» заменят дни в остальных фазах программы. Текущие упражнения там будут перезаписаны.`}
          onConfirm={applyDaysToAllPhases}
          onClose={() => setApplyingDays(false)}
        />
      )}

      {deletingDay && (
        <ConfirmDialog title="Удалить день?"
          message={`День «${deletingDay.title}» исчезнет из программы. Тренировки этого дня останутся в истории.`}
          onConfirm={applyDeleteDay}
          onClose={() => setDeletingDay(null)}
        />
      )}

      {deleting && (
        <ConfirmDialog title="Удалить упражнение?"
          message="Упражнение будет убрано из этого дня. Изменение сохранится сразу."
          onConfirm={applyDelete}
          onClose={() => setDeleting(null)}
        />
      )}

      {/* Экран добавления упражнения: дерево мышц, несколько сразу — как в APK */}
      {addingTo && (
        <ExercisePickerScreen
          title="Выберите упражнения"
          subtitle="Отметьте упражнения и нажмите «Добавить»"
          onPick={applyAdd}
          onClose={() => setAddingTo(null)} />
      )}

      <Toast text={toast} />
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5">{label}</label>
      {children}
    </div>
  );
}
