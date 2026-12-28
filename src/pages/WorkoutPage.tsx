// FitGuide Web — тренировка (порт WorkoutActivity.java, 1:1 по разметке activity_workout.xml)
//
// Поток как в APK 1.16:
//   подходы/повторы/вес → «Подход выполнен» → «Как прошёл подход?»
//   → оценка → факт подхода → сразу таймер отдыха (без промежуточного экрана).
// Оценка хранится по каждому подходу (setFeels + setFacts) и уходит тренеру.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { clsx } from 'clsx';
import { ChevronLeft, Play } from 'lucide-react';
import { useCoachStore, useProgramsStore, useOneRmStore, useProfileStore, useJournalStore } from '../core/store';
import { createSession, applyFeelProgression, loadFeel, setDelta, readinessScore, dayKey, estimateOneRepMax, planReps, replaceSlotIn, suggestWeight } from '../core/coach';
import { sessionToEntry } from '../core/journalSync';
import { playSignal } from '../core/signal';
import { cardioDefaults, cardioMinutes, hasSpeed, hasGrade, hasResistance, isCardioExercise, metOf, staticWorkSec, workLabel } from '../core/cardio';
import { dayChains, dropWeight, MAX_DROP_COUNT } from '../core/superset';
import { VIDEO_SOURCES, videoSearchUrl } from '../core/videoLinks';
import { equipmentKind } from '../core/equipment';
import { EquipmentIcon } from '../components/EquipmentIcon';
import { MuscleIcon } from '../components/MuscleIcon';
import { MovementPhases, MovementZoom, type MoveFrame } from '../components/MovementPhases';
import { BodyMap } from '../components/BodyMap';
import { movementArtId } from '../core/movement';
import { buildExerciseIndex, pluralExercises } from '../core/exerciseIndex';
import { contrastOn, slotColor, withAlpha } from '../core/palette';
import { useExercises } from '../hooks/useExercises';
import {
  clampNum, cleanNumInput, formatNumInput, parseNumInput, type NumKind,
  MAX_GRADE_PCT, MAX_REPS, MAX_RESISTANCE, MAX_SETS, MAX_SPEED_KMH, MAX_WEIGHT_KG,
} from '../core/numInput';
import {
  REDFLAGS_ADVICE_BODY, REDFLAGS_ADVICE_TITLE, REDFLAGS_BODY, REDFLAGS_TITLE,
  markRedFlags, redFlagsAnswer,
} from '../core/redFlags';
import { ReplaceExercisePicker } from './progress/common';
import type { Session, SessionItem, Slot, Program, Exercise } from '../data/types';
import { useV2 } from '../core/visual2';

const FEELS = [
  { v: 1 as const, label: 'До отказа' },
  { v: 2 as const, label: 'Предотказ' },
  { v: 3 as const, label: 'Легко' },
];

/** Оценка тренировки целиком: тут «до отказа» не подходит — спрашиваем про
 *  то, как далась вся работа, а не про отдельный подход. */
const SESSION_FEELS = [
  { v: 1 as const, label: 'Тяжело' },
  { v: 2 as const, label: 'В самый раз' },
  { v: 3 as const, label: 'Легко' },
];

function fmt(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${m}:${String(r).padStart(2, '0')}`;
}

/** Склонение «N подход / подхода / подходов» (как plurals slot_sets). */
function pluralSets(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} подход`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} подхода`;
  return `${n} подходов`;
}

/** Плитка цифры в итоге тренировки. */
function SumStat({ value, label }: { value: string; label: string }) {
  // Как styleStatTile в WorkoutActivity: заливка — onLabels с прозрачностью 0x12,
  // обводка — контур (A) с прозрачностью 0x55.
  const onLabels = contrastOn(slotColor('labelsButtons'));
  const outline = slotColor('outline');
  return (
    <div
      className="rounded-[14px] px-3 py-2.5"
      style={{
        background: withAlpha(onLabels, 0x12 / 255),
        border: `1px solid ${withAlpha(outline, 0x55 / 255)}`,
      }}
    >
      <div className="text-[19px] font-bold leading-tight fg-tnum" style={{ color: 'var(--p-circle)' }}>
        {value}
      </div>
      <div
        className="text-[10px] font-semibold uppercase mt-0.5"
        style={{ color: 'var(--color-text-secondary)', letterSpacing: '0.08em' }}
      >
        {label}
      </div>
    </div>
  );
}

/** Метка «вернуться в эту тренировку» после просмотра карточки упражнения. */
const RESUME_WORKOUT_KEY = 'fitguide_web_resume_workout';

/** «90 сек», «2 мин», «1:30» → секунды. */
function parseRest(v: string | undefined, fallback = 90): number {
  if (!v) return fallback;
  const s = String(v).trim().toLowerCase();
  const clock = s.match(/^(\d+):(\d+)$/);
  if (clock) return parseInt(clock[1], 10) * 60 + parseInt(clock[2], 10);
  const min = s.match(/(\d+(?:[.,]\d+)?)\s*мин/);
  if (min) return Math.round(parseFloat(min[1].replace(',', '.')) * 60);
  const sec = s.match(/(\d+)\s*сек/);
  if (sec) return parseInt(sec[1], 10);
  const num = s.match(/\d+/);
  return num ? parseInt(num[0], 10) : fallback;
}

function roundHalf(n: number): number {
  return Math.round(n * 2) / 2;
}

/** Вес без лишнего «.0», как WorkoutText.formatWeight(). */
function fmtKg(w: number): string {
  return w === Math.round(w) ? String(Math.round(w)) : String(w);
}

/** Упражнение одной строкой: название · подходы×повторы · вес (WorkoutText.exerciseLine). */
/**
 * Сколько пикселей снизу закрыто экранной клавиатурой. На iPhone `position:
 * fixed` считается от layout viewport, который клавиатура не уменьшает, —
 * модалки с полем ввода уезжали под клавиатуру, и кнопка «Дальше» была
 * недоступна. На Android Chrome layout обычно ужимается сам, тогда 0.
 */
function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    // Android Chrome сам ужимает layout-viewport под клавиатуру (resizes-content).
    // А во время анимации клавиатуры visual-viewport обгоняет window.innerHeight:
    // разрыв на пару кадров давал «мерцание» — окно прыгало и возвращалось.
    // На Android этот запас не нужен вовсе.
    if (/Android/i.test(navigator.userAgent)) return;
    const update = () => {
      const hidden = window.innerHeight - (vv.offsetTop + vv.height);
      // Порог отсекает адресную строку и анимации, оставляя клавиатуру.
      setInset(hidden > 120 ? Math.round(hidden) : 0);
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  return inset;
}

/**
 * Числовое поле подхода. Раньше это был `type="number"` с числом в состоянии:
 * на iPhone стирание превращало пустую строку в 0, и следующая цифра
 * печаталась перед нулём («0» → «01» → «012»). Теперь, пока поле в фокусе,
 * показывается черновик строкой; в состояние уходит разобранное число,
 * а пустое поле не подменяется нулём. На blur — нормализация и границы.
 */
function NumberInput({ value, onChange, min = 0, max, integer = false, step, className }: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  integer?: boolean;
  /** Шаг округления при сохранении (вес — 0.5 кг). */
  step?: number;
  className?: string;
}) {
  const kind: NumKind = integer ? 'int' : 'decimal';
  const [draft, setDraft] = useState(() => formatNumInput(value, kind));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(formatNumInput(value, kind));
  }, [value, focused, kind]);

  /** Разобрать, округлить по шагу и загнать в границы; null — число ещё не готово. */
  const normalize = (raw: string): number | null => {
    const n = parseNumInput(raw, kind);
    if (!Number.isFinite(n)) return null;
    const snapped = step ? Math.round(n / step) * step : n;
    return clampNum(snapped, min, max);
  };
  const commit = (raw: string) => {
    const n = normalize(raw);
    if (n !== null) onChange(n);
  };

  return (
    <input
      type="text"
      inputMode={integer ? 'numeric' : 'decimal'}
      enterKeyHint="done"
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      value={focused ? draft : formatNumInput(value, kind)}
      onFocus={() => {
        setFocused(true);
        setDraft(formatNumInput(value, kind));
      }}
      onChange={e => {
        const raw = cleanNumInput(e.target.value, kind);
        setDraft(raw);
        // Пустое и недописанное («-», «7,») в состояние не уходит: не 0.
        if (raw === '' || raw === '-' || raw.endsWith('.') || raw.endsWith(',')) return;
        commit(raw);
      }}
      onKeyDown={e => {
        // Клавиша «готово» на числовой клавиатуре Android/iOS: сохранить
        // и убрать клавиатуру. Без этого экранная галочка ничего не делала.
        if (e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        setFocused(false);
        const n = normalize(draft);
        if (n === null) {
          // Пустое или недописанное поле возвращается к последнему значению, а не к 0.
          setDraft(formatNumInput(value, kind));
          return;
        }
        onChange(n);
        setDraft(formatNumInput(n, kind));
      }}
      className={className}
    />
  );
}

function lineOf(it: SessionItem, slot?: Slot): string {
  let s = it.exercise;
  const sets = slot?.sets || it.targetSets || it.sets;
  if (sets > 0) {
    s += ` · ${sets}`;
    const reps = slot?.reps
      ? String(slot.reps).replace(/^\s*\d+(?:\s*[-–]\s*\d+)?\s*[xх×]\s*/, '')
      : (it.reps > 0 ? String(it.reps) : '');
    if (reps) s += `×${reps}`;
  }
  if (it.weightKg > 0) s += ` · ${fmtKg(it.weightKg)} кг`;
  return s;
}

/** Что делать после подхода/дропа: отдых, сразу к следующему упражнению или итог. */
type AfterSet =
  | { type: 'rest'; sec: number; kind: 'set' | 'ex' }
  | { type: 'jump'; idx: number }
  | { type: 'finish' };

export function WorkoutPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const v2 = useV2();
  const coach = useCoachStore();
  const { programs, getById, save: savePrograms } = useProgramsStore();
  const oneRm = useOneRmStore();
  const { profile } = useProfileStore();
  const { exercises, muscleGroups, groupNameById, loading: exercisesLoading } = useExercises();

  const adHocNames = (searchParams.get('names') || '').split('|').map(s => s.trim()).filter(Boolean);
  const adHoc = adHocNames.length > 0;
  const programId = adHoc ? 'adhoc' : (searchParams.get('program') || '');
  const week = adHoc ? 1 : parseInt(searchParams.get('week') || '1', 10);
  const dayTitle = adHoc
    ? (searchParams.get('title') || 'Своя тренировка')
    : decodeURIComponent(searchParams.get('day') || '');

  // Тренировка «с нуля» (WorkoutActivity.EXTRA_EXERCISES в Android):
  // упражнения, повторы, подходы и отдых приходят параметрами.
  const adHocProgram = useMemo<Program | null>(() => {
    if (!adHoc) return null;
    const reps = searchParams.get('reps') || '10';
    const sets = parseInt(searchParams.get('sets') || '0', 10) || 3;
    const rest = searchParams.get('rest') || '';
    const goal = profile?.goal;
    // Кардио приходит и «своей тренировкой» (карточка упражнения, группы):
    // без режима по времени оно просило вес и повторы. Доза — по цели профиля.
    const slots: Slot[] = adHocNames.map(name => {
      const base: Slot = { exercise: name, group: '', reps, rest, sets };
      const ex = exercises.find(e => e.name === name);
      if (isCardioExercise(ex)) {
        return { ...base, ...cardioDefaults(goal) };
      }
      // Статика «на время»: в базе у неё reps = «30–60 сек». Без этого
      // «своя тренировка» приходила с reps=10 и таймер не включался.
      const holdSec = staticWorkSec(ex?.reps || '');
      return holdSec > 0 && ex?.reps ? { ...base, reps: ex.reps } : base;
    });
    return {
      id: 'adhoc', name: dayTitle, goal: '', level: '', daysPerWeek: 1, weeks: 1,
      createdAt: Date.now(),
      phases: [{
        weekStart: 1, weekEnd: 1, label: '', scheme: '', deload: false,
        days: [{ title: dayTitle, slots }],
      }],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adHoc, searchParams, exercises, profile?.goal]);

  const storedProgram = getById(programId);
  const program = adHocProgram || storedProgram;
  const phase = program?.phases.find(p => week >= p.weekStart && week <= p.weekEnd);
  const day = adHoc ? adHocProgram?.phases[0].days[0] : phase?.days.find(d => d.title === dayTitle);

  // Старые программы и «своя тренировка» могли сохранить кардио без workSec:
  // приводим такие слоты к таймеру на лету, иначе экран просит вес и повторы.
  // Те же дефолты, что в APK (Cardio.applyDefaults + WorkoutSession.build).
  const daySlots = useMemo<Slot[]>(() => {
    if (!day) return [];
    return day.slots.map(s => {
      if (s.workSec && s.workSec > 0) return s;
      const ex = exercises.find(e => e.name === s.exercise);
      return isCardioExercise(ex) ? { ...s, ...cardioDefaults(program?.goal) } : s;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, exercises, program?.goal]);

  // Суперсеты дня: слот → участник цепочки (A1, A2…) и отдых внутри круга.
  const chainMap = useMemo(() => dayChains(daySlots), [daySlots]);

  const [session, setSession] = useState<Session | null>(null);
  const [idx, setIdx] = useState(0);
  const [, setTick] = useState(0);
  const [begun, setBegun] = useState(false);
  const [restEnd, setRestEnd] = useState<number | null>(null);
  const [restTotal, setRestTotal] = useState(0);
  const [restPaused, setRestPaused] = useState(false);
  const [restKind, setRestKind] = useState<'set' | 'ex'>('set');
  const [awaitingFeel, setAwaitingFeel] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  // «Завершить и сохранить» из карточки продолжения: ?finish=1 открывает итог.
  const finishFromUrl = searchParams.get('finish') === '1';
  const [finishPending, setFinishPending] = useState(finishFromUrl);
  const [exitOpen, setExitOpen] = useState(false);
  const [sessionFeel, setSessionFeel] = useState<1 | 2 | 3 | null>(null);
  const [hintOpen, setHintOpen] = useState(false);
  const [zoomFrame, setZoomFrame] = useState<MoveFrame | null>(null);
  const [swapOpen, setSwapOpen] = useState(false);
  const [weightsOpen, setWeightsOpen] = useState(false);
  const [records, setRecords] = useState<string[] | null>(null);
  const [restEditOpen, setRestEditOpen] = useState(false);
  const [restEditValue, setRestEditValue] = useState('90');
  // Сколько повторов реально получилось в подходе (как promptSetReps в APK).
  const [repsOpen, setRepsOpen] = useState(false);
  const [repsValue, setRepsValue] = useState('10');
  const [pendingReps, setPendingReps] = useState<number | null>(null);
  // Кардио: обратный отсчёт подхода (WorkoutActivity.renderSetTimer).
  const [timerEnd, setTimerEnd] = useState<number | null>(null);
  // Дропсет: после рабочего подхода — блок «дроп: 8×64» с «Сделал/Пропустить».
  const [dropState, setDropState] = useState<{
    idx: number; exercise: string; step: number; total: number;
    dropPct: number; reps: number; baseWeight: number; after: AfterSet;
  } | null>(null);
  const [toast, setToast] = useState('');
  // Скрининг красных флагов: показываем до первой тренировки, один раз.
  const [redOpen, setRedOpen] = useState(() => redFlagsAnswer() === '');
  const [redAdvice, setRedAdvice] = useState(false);
  // Высота клавиатуры для модалок: на iPhone fixed-слой её не учитывает.
  const kbInset = useKeyboardInset();

  const exStartRef = useRef(Date.now());
  const setStartRef = useRef(Date.now());
  // Накопленное активное время: как activeSec в WorkoutSession.java.
  const workSecRef = useRef(0);
  const exSecRef = useRef(0);
  const lastSetSecRef = useRef(0);
  // Добавка калорий кардио сверх MET 5: скорость учитывается точно.
  const extraKcalRef = useRef(0);

  const checkin = coach.checkins.find(c => c.day === dayKey(Date.now()));
  const score = readinessScore(checkin);
  const delta = setDelta(program || null, week, score);

  // ------------------------------------------------------------ сессия
  useEffect(() => {
    if (!program || !day) return;
    // База ещё грузится: без неё кардио не узнать, и «своя тренировка» с
    // кардио создалась бы с тремя подходами по 20 минут. Ждём базу.
    if (exercisesLoading) return;
    // Свежий список из стора: в StrictMode эффект вызывается дважды, и
    // замыкание с прошлым рендером создало бы сессию-двойник.
    const current = useCoachStore.getState().sessions;
    // Вернулись из карточки упражнения, открытой из «своей» тренировки, —
    // продолжаем тот же черновик, а не начинаем заново.
    const resumeId = sessionStorage.getItem(RESUME_WORKOUT_KEY);
    if (adHoc && resumeId) {
      const valid = current.find(s =>
        s.id === resumeId && s.durationSec == null
        && Date.now() - s.ts < 12 * 3600 * 1000
        && s.items.length === daySlots.length
        && s.items.every((it, i) => it.exercise === daySlots[i].exercise));
      if (valid) {
        sessionStorage.removeItem(RESUME_WORKOUT_KEY);
        setSession(valid);
        return;
      }
      sessionStorage.removeItem(RESUME_WORKOUT_KEY);
    }
    // Тренировка «с нуля» всегда начинается заново: у неё нет сохранённого
    // дня программы. Исключение — пустой черновик, созданный только что:
    // первый запуск может перезагрузить страницу (service worker забирает
    // контроль), и без этого правила в журнале появляется двойник.
    if (adHoc) {
      const twin = current.find(s =>
        s.programId === programId && s.dayTitle === dayTitle
        && s.durationSec == null && !s.startedAt
        && Date.now() - s.ts < 2 * 60 * 1000
        && s.items.length === daySlots.length
        && s.items.every((it, i) => it.exercise === daySlots[i].exercise && it.sets === 0));
      if (twin) {
        setSession(twin);
        return;
      }
    }
    if (!adHoc) {
      // Только незавершённый черновик: законченную тренировку того же дня
      // переиспользовать нельзя, иначе повтор дня перезапишет журнал.
      const valid = current.find(s =>
        s.programId === programId && s.week === week && s.dayTitle === dayTitle
        && s.items.length === daySlots.length && s.durationSec == null);
      if (valid) {
        setSession(valid);
        return;
      }
    }
    const created = createSession(programId, week, dayTitle, program, daySlots, score, current);
    useCoachStore.getState().addSession(created);
    setSession(created);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [programId, week, dayTitle, program?.id, day?.title, exercisesLoading]);

  // «Завершить и сохранить» с главной: черновик поднялся — открываем итог,
  // как будто подошли к концу тренировки (Сохранить / Не сохранять внутри).
  useEffect(() => {
    if (!finishPending) return;
    if (session && session.durationSec == null) {
      setFinishPending(false);
      setFinishOpen(true);
    }
  }, [finishPending, session]);

  // ------------------------------------------------------------ тикеры
  useEffect(() => {
    const t = setInterval(() => setTick(x => x + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const restLeft = restEnd === null ? 0 : Math.max(0, Math.ceil((restEnd - Date.now()) / 1000));

  // Отдых закончился. Как WorkoutSession.finishRest() в APK: между подходами
  // остаёмся на упражнении (следующий подход по той же кнопке), между
  // упражнениями — переходим к ближайшему несделанному. Отдых в активное
  // время подхода не входит, поэтому отсчёт стартует заново.
  useEffect(() => {
    if (restEnd === null || restPaused) return;
    if (Date.now() < restEnd) return;
    setRestEnd(null);
    setRestPaused(false);
    playSignal('restOver');
    setStartRef.current = Date.now();
    if (!session || !day || restKind !== 'ex') return;
    const nxt = nextUnfinished(idx, session.items);
    if (nxt >= 0) {
      setIdx(nxt);
      setHintOpen(false);
      exStartRef.current = Date.now();
      setStartRef.current = Date.now();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restEnd, restPaused, restLeft]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  /**
   * Следующее несделанное упражнение. Суперсет идёт кругами: после подхода
   * A1 — подход A2 и т.д.; после последнего в цепочке — снова первый, у кого
   * остались подходы. Цепочка закрыта — идём к следующему упражнению дня.
   * Пропустил упражнение, дошёл до конца, вернулся к пропущенному — оно стало
   * последним, отдыха после него нет. Возвращает индекс или -1.
   */
  const nextUnfinished = (from: number, list = session?.items || []): number => {
    const target = (i: number) => list[i].targetSets || daySlots[i]?.sets || 3;
    const open = (i: number) => i >= 0 && i < list.length && list[i].sets < target(i);
    const me = chainMap.get(from);
    if (me) {
      const later = me.chain.find(i => i > from && open(i));
      if (later != null) return later;
      const wrap = me.chain.find(i => open(i));
      if (wrap != null) return wrap;
      const last = me.chain[me.chain.length - 1];
      for (let i = last + 1; i < list.length; i++) if (open(i)) return i;
      for (let i = 0; i < list.length; i++) if (open(i)) return i;
      return -1;
    }
    for (let i = from + 1; i < list.length; i++) {
      if (open(i)) return i;
    }
    for (let i = 0; i < list.length; i++) {
      if (i !== from && open(i)) return i;
    }
    return -1;
  };
  const nextIdx = nextUnfinished(idx);
  // Отдых внутри круга суперсета: только что сделали подход упражнения связки,
  // дальше по кругу — следующее. Экран остаётся на текущем упражнении (видны
  // его чипы, включая дроп-сбросы), как в Android WorkoutSession.inChainRest.
  const restChainMe = chainMap.get(idx);
  const restChainNx = nextIdx >= 0 ? chainMap.get(nextIdx) : undefined;
  const inChainRest = restEnd !== null && restKind === 'ex'
    && !!restChainMe && !!restChainNx
    && restChainMe.key === restChainNx.key && restChainNx.pos > restChainMe.pos;
  // Отдых между упражнениями: сразу показываем следующее упражнение целиком —
  // название, поля, чипы (как в Android). После отдыха оно станет текущим.
  const restingNextEx = restEnd !== null && restKind === 'ex' && nextIdx >= 0 && !inChainRest;
  const viewIdx = restingNextEx ? nextIdx : idx;

  // ------------------------------------------------------------ данные
  const curItem = session?.items[viewIdx];
  const actualItem = session?.items[idx];
  const rawSlot: Slot | undefined = day?.slots[viewIdx];
  const curSlot: Slot | undefined = daySlots[viewIdx];
  const exercise = exercises.find(e => e.name === curItem?.exercise);
  const exerciseGroup = muscleGroups.find(g => g.id === exercise?.muscleGroup);
  // Кардио: даже без workSec (старая программа или «своя тренировка») идёт
  // по таймеру, а не по весу и повторам. Доза — по цели программы.
  const cardio = isCardioExercise(exercise);
  const legacyCardio = cardio && !(rawSlot?.workSec && rawSlot.workSec > 0);
  // Статика по времени (планка, вис, удержание): таймер и гонг, но без
  // кардио-полей — вес остаётся, «минуты» не спрашиваем. Время берём из базы
  // упражнения: «своя тренировка» могла прийти с reps=10 по умолчанию.
  const staticSec = !cardio
    ? (staticWorkSec(exercise?.reps || '') || staticWorkSec(curSlot?.reps || ''))
    : 0;
  const workTotal = Math.max(0, curItem?.workSec || curSlot?.workSec || (cardio ? cardioMinutes(program?.goal) * 60 : staticSec));
  const timeMode = workTotal > 0;
  const staticTime = timeMode && !cardio;
  // Скорость спрашиваем только у бега/ходьбы/велосипеда: она реально
  // меняет MET. Эллипсу и скакалке поле только мешало бы.
  const speedMode = cardio && hasSpeed(exercise?.name);
  // Наклон/сопротивление: у бега и ходьбы — %, у тренажёров — уровень 1–10.
  const gradeMode = cardio && hasGrade(exercise?.name);
  const resistMode = cardio && hasResistance(exercise?.name);
  const loadMode = gradeMode || resistMode;
  // В старом слоте могло остаться 3 подхода «по 20 минут»: у кардио подход
  // один, как в APK (Cardio.applyToItem).
  const targetSets = legacyCardio ? 1 : (curItem?.targetSets || curSlot?.sets || 3);
  const doneSets = curItem?.sets || 0;
  const exerciseDone = doneSets >= targetSets;
  const timerLeft = timerEnd === null ? 0 : Math.max(0, Math.ceil((timerEnd - Date.now()) / 1000));

  // Время подхода вышло — гонг и сразу факт, как после таймера в APK.
  useEffect(() => {
    if (timerEnd === null || timerLeft > 0) return;
    setTimerEnd(null);
    playSignal('setTimeUp');
    if (staticTime) {
      // Статика: повторов нет — сразу оценка подхода, без окна «минуты».
      // Отсчёт не сбрасываем: иначе факт подхода писал время выбора оценки,
      // а не время под нагрузкой (как WorkoutActivity.confirmSet в APK).
      setPendingReps(0);
      setAwaitingFeel(true);
      return;
    }
    // Кардио: факт — это минуты подхода, а не повторы.
    setRepsValue(String(timeMode
      ? Math.max(1, Math.round(workTotal / 60))
      : Math.max(1, curItem?.reps || planReps(curSlot?.reps || '') || 10)));
    setRepsOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timerEnd, timerLeft]);

  // Перешли на другое упражнение — старый отсчёт не тащим с собой.
  useEffect(() => {
    setTimerEnd(null);
  }, [idx]);

  const totalSets = useMemo(
    () => session
      ? session.items.reduce((n, it, i) => n + (it.targetSets || daySlots[i]?.sets || 3), 0)
      : 0,
    [session, daySlots],
  );
  const completedSets = useMemo(
    () => session ? session.items.reduce((n, it) => n + it.sets, 0) : 0,
    [session],
  );
  // Полоса прогресса всей тренировки: сделано подходов из плана (идея 1).
  const progressFrac = totalSets > 0 ? Math.min(1, completedSets / totalSets) : 0;

  // Факты по подходам текущего упражнения: чипы v2 показывают фактические
  // повторы×вес каждого завершённого подхода, а не значения из полей.
  // Дроп-подходы в чипы рабочих подходов не попадают.
  const curSetFacts = (session?.setFacts || []).filter(f => f.exercise === curItem?.exercise && !f.dropset);
  // Дроп-сбросы по номеру рабочего подхода: после чипа «1 · 8×80» — «↳ 6×64».
  // Считаем в порядке setFacts: рабочий факт открывает подход, дроп-факты
  // привязываются к нему.
  const curDropFacts: Record<number, Array<{ reps: number; weightKg: number }>> = {};
  {
    let working = 0;
    for (const f of session?.setFacts || []) {
      if (f.exercise !== curItem?.exercise) continue;
      if (f.dropset) {
        if (working > 0) {
          (curDropFacts[working] = curDropFacts[working] || []).push({
            reps: f.reps || 0, weightKg: typeof f.weightKg === 'number' ? f.weightKg : 0,
          });
        }
      } else {
        working++;
      }
    }
  }

  const elapsed = session && session.startedAt
    ? Math.max(0, Math.floor((Date.now() - session.startedAt) / 1000))
    : 0;

  // Тренировка «начата» — как shot.started в WorkoutService: до первого нажатия
  // кнопка называется «Начать», а не «Подход выполнен».
  const started = begun || completedSets > 0 || !!session?.startedAt;
  const allDone = session
    ? session.items.every((it, i) => it.sets >= (it.targetSets || daySlots[i]?.sets || 3))
    : false;
  const doneExercises = session ? session.items.filter(it => it.sets > 0).length : 0;
  const tonnage = session
    ? Math.round(
      session.items.reduce((n, it) => n + (it.sets > 0 ? it.sets * it.reps * it.weightKg : 0), 0)
      // Дроп-подходы входят в тоннаж тренировки.
      + (session.setFacts || []).reduce((n, f) => n + (f.dropset ? (f.reps || 0) * (f.weightKg || 0) : 0), 0),
    )
    : 0;

  // Какие группы реально работали: основная — ярко, вторичные — бледно.
  const summaryMap = useMemo(() => {
    const primary = new Set<string>();
    const secondary = new Set<string>();
    const names = new Set<string>();
    if (!session) return { primary: [] as string[], secondary: [] as string[], names: [] as string[] };
    const iconById = new Map<string, string>();
    for (const g of muscleGroups) if (g?.id && g.icon) iconById.set(g.id, g.icon);
    const idx = buildExerciseIndex(muscleGroups, exercises);
    const low = (v?: string | null) => (v || '').trim().toLowerCase();
    const addGroup = (gid: string | undefined, isPrimary: boolean) => {
      if (!gid) return;
      const icon = iconById.get(gid);
      if (icon) {
        if (isPrimary) primary.add(icon);
        else if (!primary.has(icon)) secondary.add(icon);
      }
      if (isPrimary) {
        const name = idx.groupNameById.get(gid);
        if (name) names.add(name);
      }
    };
    for (const it of session.items) {
      if (it.sets <= 0) continue;
      const ex: Exercise | undefined = exercises.find(e => e.name === it.exercise);
      if (!ex) continue;
      addGroup(ex.muscleGroup, true);
      const seen = new Set<string>();
      for (const muscle of [ex.target, ...(ex.secondaryMuscles || [])]) {
        const l = low(muscle);
        if (!l) continue;
        const gids: string[] = [];
        const byName = idx.groupIdByLowerName.get(l);
        if (byName) gids.push(byName);
        for (const gid of idx.groupIdsByLowerSubgroup.get(l) || []) gids.push(gid);
        for (const gid of gids) {
          if (seen.has(gid)) continue;
          seen.add(gid);
          addGroup(gid, false);
        }
      }
    }
    for (const icon of [...secondary]) {
      if (primary.has(icon)) secondary.delete(icon);
    }
    return { primary: [...primary], secondary: [...secondary], names: [...names] };
  }, [session, exercises, muscleGroups]);

  const summaryPraise = tonnage >= 6000
    ? 'Большой объём. Мышцы запомнят этот день.'
    : tonnage >= 2500
      ? 'Хороший объём — работа с телом сделана.'
      : 'Главное — сделано. Шаг за шагом.';

  // MET-оценка как в WorkoutSession.kcalPerSec(). Считаем только активное время,
  // как activeSec: отдых и простой в калории не идут. Для кардио со скоростью
  // берём MET вида (бег 10 км/ч ≈ 10.5), а не общие 5.0.
  const bodyKg = Math.max(30, profile?.weightKg || 75);
  const kcalPerSec = 5.0 * 3.5 * bodyKg / 200 / 60;
  // Калории — по реально текущему упражнению сессии (на отдыхе между
  // упражнениями на экране уже следующее, но подход был у прошлого).
  const actualExercise = exercises.find(e => e.name === actualItem?.exercise);
  const actualCardio = isCardioExercise(actualExercise);
  const metNow = metOf(actualExercise?.name, actualItem?.speedKmh, actualItem?.gradePct, actualItem?.resistance);
  const cardioKcalPerSec = metNow * 3.5 * bodyKg / 200 / 60;
  const liveSec = restEnd === null ? Math.max(0, (Date.now() - setStartRef.current) / 1000) : 0;
  const kcalWorkout = Math.round((workSecRef.current + liveSec) * kcalPerSec + extraKcalRef.current);
  const kcalExercise = Math.round((exSecRef.current + liveSec) * kcalPerSec);
  // «За подход» у кардио — по MET скорости, иначе подход и сумма тренировки
  // расходились бы в разы.
  const kcalSet = Math.round(lastSetSecRef.current * (actualCardio ? cardioKcalPerSec : kcalPerSec));

  // Превью следующего упражнения — только на последнем подходе текущего,
  // ровно как nextPreview() в WorkoutActivity (на отдыхе между упражнениями
  // следующее уже показано целиком — превью не нужно).
  const nextPreview = (!restingNextEx && doneSets === targetSets - 1 && nextIdx >= 0 && nextIdx !== idx)
    ? `Следующее упражнение: ${lineOf(session!.items[nextIdx], daySlots[nextIdx])}`
    : '';

  // Суперсет: шапка «Круг 2 из 4 · A1/A2» вместо «Упражнение X из N».
  const headMember = chainMap.get(viewIdx);
  const headChainRounds = headMember
    ? Math.max(...headMember.chain.map(i => session?.items[i]?.targetSets || daySlots[i]?.sets || 3))
    : 0;
  // Круг — по самому отстающему упражнению связки: на отдыхе внутри круга
  // экран остаётся на сделанном упражнении, и его sets+1 дал бы лишний круг.
  const headRound = headMember
    ? Math.min(headChainRounds,
      Math.min(...headMember.chain.map(i => session?.items[i]?.sets || 0)) + 1)
    : 0;
  const headChainLabels = headMember
    ? headMember.chain.map(i => chainMap.get(i)?.label || '').filter(Boolean).join('/')
    : '';
  const headKicker = headMember
    ? `Круг ${headRound} из ${headChainRounds} · ${headChainLabels}`
    : `Упражнение ${viewIdx + 1} из ${session?.items.length || 0}`;

  // Во время отдыха — что делать дальше (идея 3). Между упражнениями
  // строка не нужна: следующее упражнение уже показано целиком на экране.
  // В суперсете — какой значок и подход дальше. Между подходами — следующий подход.
  const restNextLine = restEnd === null
    ? ''
    : restKind === 'ex'
      ? (() => {
        // Цель отдыха — nextIdx: внутри круга это следующее упражнение связки
        // (экран при этом остаётся на текущем), после круга — первый должник.
        const ti = nextIdx >= 0 ? nextIdx : viewIdx;
        const hm = chainMap.get(ti);
        if (!hm) return '';
        const hit = session?.items[ti];
        const tSets = hit?.targetSets || daySlots[ti]?.sets || 3;
        const nRound = Math.min(tSets, (hit?.sets || 0) + 1);
        return `Дальше: ${hm.label} · подход ${nRound} из ${tSets}`;
      })()
      : `Дальше: подход ${Math.min(doneSets + 1, targetSets)} из ${targetSets}`
        + (timeMode
            ? ` · ${workLabel(workTotal)}`
            : (curItem
                ? (curItem.weightKg > 0
                    ? ` · ${fmtKg(curItem.weightKg)} кг × ${curItem.reps}`
                    : (curItem.reps > 0 ? ` · ${curItem.reps}` : ''))
                : ''));
  // Остаток отдыха полосой: ширина = сколько ещё осталось (идея 2).
  const restFrac = restTotal > 0 ? Math.max(0, Math.min(1, restLeft / restTotal)) : 0;

  const warmup = (() => {
    if (isCardioExercise(exercise)) {
      return 'Разминка: 3–5 мин лёгкого темпа, потом рабочий';
    }
    const w = curItem?.weightKg || 0;
    if (w <= 0) return 'Разминка: пустой гриф (или лёгкий вес) × 12–15';
    const pct = [0.4, 0.6, 0.8];
    const reps = [10, 6, 3];
    const parts: string[] = [];
    let prev = -1;
    pct.forEach((p, i) => {
      const kg = roundHalf(w * p);
      if (kg < 2.5 || kg <= prev) return;
      prev = kg;
      parts.push(`${fmtKg(kg)} кг ×${reps[i]}`);
    });
    return parts.length
      ? `Разминка: ${parts.join(' · ')}`
      : 'Разминка: пустой гриф (или лёгкий вес) × 12–15';
  })();

  // ------------------------------------------------------------ действия
  const patchItem = useCallback((patch: Partial<SessionItem>) => {
    setSession(prev => {
      if (!prev) return prev;
      const items = [...prev.items];
      items[viewIdx] = { ...items[viewIdx], ...patch };
      const next = { ...prev, items };
      coach.updateSession(prev.id, { items });
      return next;
    });
  }, [coach, viewIdx]);

  /**
   * Минуты кардио — это план, а не заметка: правим слот программы, чтобы
   * следующая тренировка открывалась с той же дозой. Только для сохранённой
   * программы: «своя тренировка» живёт один раз.
   */
  const rememberCardioMinutes = useCallback((m: number) => {
    if (!storedProgram || adHoc) return;
    const slot = day?.slots[viewIdx];
    if (!slot) return;
    slot.workSec = m * 60;
    slot.reps = `${m} мин`;
    slot.sets = 1;
    savePrograms(programs.map(p => (p.id === storedProgram.id ? storedProgram : p)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storedProgram?.id, adHoc, day, viewIdx, programs, savePrograms]);

  const startRest = (seconds: number, kind: 'set' | 'ex') => {
    setRestKind(kind);
    setRestTotal(seconds);
    setRestPaused(false);
    setRestEnd(Date.now() + seconds * 1000);
    setStartRef.current = Date.now();
  };

  /** После подхода: отдых какой и куда идти (суперсет идёт кругами). */
  const planAfterSet = (nxt: number, isLast: boolean): AfterSet => {
    const me = chainMap.get(idx);
    if (!me) {
      // Вне связки: пока подходы упражнения не кончились — отдых между
      // подходами здесь же, даже если nextUnfinished вернул -1 (одно упражнение
      // в тренировке или остальные уже закрыты).
      if (!isLast) return { type: 'rest', sec: parseRest(curSlot?.rest, 90), kind: 'set' };
      if (nxt < 0) return { type: 'finish' };
      const restValue = curSlot?.restEx || curSlot?.rest;
      return { type: 'rest', sec: parseRest(restValue, 90), kind: 'ex' };
    }
    if (nxt < 0) return { type: 'finish' };
    // Только это упражнение осталось открытым в связке (соседи закрыты) —
    // обычный отдых между его подходами.
    if (nxt === idx) return { type: 'rest', sec: parseRest(curSlot?.rest, 90), kind: 'set' };
    const nx = chainMap.get(nxt);
    if (nx && me.key === nx.key) {
      if (nx.pos > me.pos) {
        // Внутри круга суперсета: отдых цепочки; 0 — сразу следующее упражнение.
        if (me.rest <= 0) return { type: 'jump', idx: nxt };
        return { type: 'rest', sec: me.rest, kind: 'ex' };
      }
      // Круг завершён — отдых между упражнениями (restEx) перед следующим кругом;
      // отдых внутри круга — supersetRest (строка связки).
      const restValue = curSlot?.restEx || curSlot?.rest;
      return { type: 'rest', sec: parseRest(restValue, 90), kind: 'ex' };
    }
    // Связка закрыта — переходим к следующему упражнению дня.
    if (!isLast) return { type: 'rest', sec: parseRest(curSlot?.rest, 90), kind: 'set' };
    const restValue = curSlot?.restEx || curSlot?.rest;
    return { type: 'rest', sec: parseRest(restValue, 90), kind: 'ex' };
  };

  const runAfterSet = (a: AfterSet) => {
    if (a.type === 'finish') {
      // Последний подход тренировки — сразу поздравление, как в APK.
      setFinishOpen(true);
      return;
    }
    if (a.type === 'jump') {
      setIdx(a.idx);
      setHintOpen(false);
      exStartRef.current = Date.now();
      setStartRef.current = Date.now();
      return;
    }
    startRest(a.sec, a.kind);
  };

  /** Оценка выбрана: пишем факт подхода и сразу уходим в отдых. */
  const onFeel = (feel: 1 | 2 | 3) => {
    if (!session || !curItem || !curSlot || !awaitingFeel) return;
    const repsDone = pendingReps ?? curItem.reps;
    const nextSets = Math.min(targetSets, doneSets + 1);
    const feels = [...(curItem.setFeels || []), feel];
    const repsList = [...(curItem.setReps || []), repsDone];
    const items = [...session.items];
    items[viewIdx] = { ...curItem, sets: nextSets, feel, setFeels: feels, setReps: repsList };
    const activeSec = Math.max(1, Math.round((Date.now() - setStartRef.current) / 1000));
    // План по времени — только если он реально задан в программе (workSec).
    // Раньше здесь подставлялось 40 с, и анализ показывал «план 100%» там,
    // где плана нет вовсе.
    const plannedSec = timeMode ? workTotal : 0;
    // Кардио: калории подхода — по MET скорости, а не общим 5.0.
    const setMet = metOf(curItem.exercise, curItem.speedKmh, curItem.gradePct, curItem.resistance);
    const setKcal = Math.round(activeSec * setMet * 3.5 * bodyKg / 200 / 60);
    if (setMet > 5) {
      extraKcalRef.current += setKcal - Math.round(activeSec * kcalPerSec);
    }
    const facts = [...(session.setFacts || []), {
      exercise: curItem.exercise,
      feel,
      reps: repsDone,
      weightKg: curItem.weightKg,
      speedKmh: curItem.speedKmh || 0,
      gradePct: curItem.gradePct || 0,
      resistance: curItem.resistance || 0,
      atMs: Date.now(),
      actualSec: plannedSec > 0 && activeSec > plannedSec + 2 ? plannedSec : activeSec,
      plannedSec,
      kcal: plannedSec > 0 ? setKcal : undefined,
    }];
    const next: Session = { ...session, items, setFacts: facts };
    setSession(next);
    coach.updateSession(next.id, { items, setFacts: facts });

    // Активное время подхода — в калории (как kcalLastSet / activeSec).
    lastSetSecRef.current = activeSec;
    workSecRef.current += activeSec;
    exSecRef.current += activeSec;

    setAwaitingFeel(false);
    setPendingReps(null);
    setStartRef.current = Date.now();
    const isLast = nextSets >= targetSets;
    const after = planAfterSet(nextUnfinished(idx, items), isLast);
    // Дропсет: после рабочего подхода — блок «дроп: 8×64» (Сделал / Пропустить).
    const ds = curSlot.dropset;
    if (ds && ds.count > 0 && !cardio && !timeMode) {
      const dropReps = planReps(ds.reps) || Math.max(1, Math.round(repsDone / 2));
      setDropState({
        idx: viewIdx, exercise: curItem.exercise,
        step: 1, total: Math.max(1, Math.min(MAX_DROP_COUNT, ds.count)),
        dropPct: ds.dropPct, reps: dropReps,
        baseWeight: curItem.weightKg,
        after,
      });
      return;
    }
    runAfterSet(after);
  };

  /** Дроп-подход: «Сделал» (пишем факт с dropset=true) или «Пропустить». */
  const finishDrop = (record: boolean) => {
    if (!session || !dropState) return;
    const st = dropState;
    if (record) {
      const w = st.baseWeight > 0 ? dropWeight(st.baseWeight, st.dropPct, st.step) : 0;
      const facts = [...(session.setFacts || []), {
        exercise: st.exercise,
        feel: 2 as const,
        reps: st.reps,
        weightKg: w,
        atMs: Date.now(),
        dropset: true,
      }];
      const next: Session = { ...session, setFacts: facts };
      setSession(next);
      coach.updateSession(next.id, { setFacts: facts });
      if (st.step < st.total) {
        setDropState({ ...st, step: st.step + 1 });
        return;
      }
    }
    setDropState(null);
    setStartRef.current = Date.now();
    runAfterSet(st.after);
  };

  const skipRest = () => {
    const kind = restKind;
    setRestEnd(null);
    setRestPaused(false);
    // Пропуск отдыха не должен съедать подходы: между подходами остаёмся
    // здесь, к следующему упражнению ведёт только отдых «после упражнения».
    setStartRef.current = Date.now();
    if (!session || kind !== 'ex') return;
    // Ведём к ближайшему несделанному, а не к соседу по списку: сосед может
    // быть уже закрыт, если упражнение пропустили и вернулись к нему.
    const nxt = nextUnfinished(idx);
    if (nxt >= 0) {
      setIdx(nxt);
      setHintOpen(false);
      exStartRef.current = Date.now();
      setStartRef.current = Date.now();
    }
  };

  const changeRest = () => {
    setRestEditValue(String(restLeft > 0 ? restLeft : 90));
    setRestEditOpen(true);
  };

  const applyRest = () => {
    const seconds = Math.max(5, parseInt(restEditValue, 10) || 90);
    setRestTotal(seconds);
    setRestEnd(Date.now() + seconds * 1000);
    setRestPaused(false);
    setRestEditOpen(false);
  };

  /** Подтвердили фактические повторы подхода: дальше — оценка «как прошло». */
  const applyReps = () => {
    const n = Math.max(1, parseInt(repsValue, 10) || 1);
    setPendingReps(n);
    setRepsOpen(false);
    setAwaitingFeel(true);
    setStartRef.current = Date.now();
  };

  /** «Не предлагать»: CoachStore.setBanned — упражнение уходит из замен и прогрессии. */
  const banCurrent = () => {
    if (!curItem) return;
    if (!coach.banned.includes(curItem.exercise)) coach.toggleBanned(curItem.exercise);
    setSwapOpen(false);
    setToast('Ок, больше не предложу это упражнение.');
  };

  const goExercise = (dir: -1 | 1) => {
    if (!session) return;
    const next = Math.min(session.items.length - 1, Math.max(0, viewIdx + dir));
    setIdx(next);
    setAwaitingFeel(false);
    setPendingReps(null);
    setHintOpen(false);
    setRestEnd(null);
    exStartRef.current = Date.now();
    exSecRef.current = 0;
    setStartRef.current = Date.now();
  };

  const finish = () => {
    if (!session) return;
    const durationSec = Math.max(0, Math.round((Date.now() - (session.startedAt || session.ts)) / 1000));
    coach.updateSession(session.id, {
      feel: sessionFeel || undefined,
      setFacts: session.setFacts,
      durationSec,
    });

    // Как saveJournal в APK: тренировка сразу попадает в дневник, а не только
    // в историю тренера. «Записи» и календарь дневника читают журнал.
    try {
      const journal = useJournalStore.getState();
      const entry = sessionToEntry(session, durationSec, adHoc ? undefined : program?.name);
      if (entry && !journal.entries.some(e => e.sessionId === session.id)) {
        journal.addEntry(entry);
      }
    } catch {
      /* журнал не критичен для финиша */
    }

    // Автопрогрессия — один раз за тренировку, как progressByFeel в Android:
    // решение по нагрузочному сигналу (отказ первого/большинства подходов),
    // а не по последнему подходу.
    if (program) {
      let changed = false;
      for (const it of session.items) {
        if (it.sets <= 0) continue;
        const f = loadFeel(it.setFeels) || it.feel;
        if (!f || f < 1 || f > 3) continue;
        const updated = applyFeelProgression(
          program, week, dayTitle, it.exercise, it.weightKg, it.reps, f as 1 | 2 | 3);
        if (updated) changed = true;
      }
      if (changed) savePrograms(programs.map(p => (p.id === program.id ? program : p)));
    }

    // Рекорды — buildCongrats() из WorkoutActivity: сравниваем с прошлыми тренировками.
    const prev1rm: Record<string, number> = {};
    const prevWeight: Record<string, number> = {};
    for (const s of coach.sessions) {
      if (s.id === session.id || s.durationSec == null) continue;
      for (const it of s.items) {
        const r = estimateOneRepMax(it.weightKg, it.reps);
        if (prev1rm[it.exercise] == null || r > prev1rm[it.exercise]) prev1rm[it.exercise] = r;
        if (prevWeight[it.exercise] == null || it.weightKg > prevWeight[it.exercise]) prevWeight[it.exercise] = it.weightKg;
      }
    }
    const lines: string[] = [];
    for (const it of session.items) {
      if (it.sets <= 0 || it.weightKg <= 0) continue;
      const r = estimateOneRepMax(it.weightKg, it.reps);
      const best = prev1rm[it.exercise];
      const new1rm = best == null || r > best + 0.01;
      const w = prevWeight[it.exercise];
      if (new1rm) {
        lines.push(`${it.exercise} — ${fmtKg(it.weightKg)} кг × ${it.reps} (1ПМ ${fmtKg(r)} кг)`);
      } else if (w == null || it.weightKg > w) {
        lines.push(`${it.exercise} — взята новая масса ${fmtKg(it.weightKg)} кг`);
      }
    }

    setFinishOpen(false);
    if (lines.length > 0) {
      setRecords(lines);
      return;
    }
    setToast('Тренировка сохранена в журнале');
    window.setTimeout(() => navigate('/coach'), 1600);
  };

  /** «Не сохранять»: тренировка закрыта, черновик тоже — как service.discard(). */
  const discard = () => {
    if (session) coach.removeSession(session.id);
    navigate('/coach');
  };

  /** Главная кнопка: начать → оценка подхода → к пропущенным / итог. */
  const onPrimary = () => {
    if (!session || !curItem || !curSlot) return;
    if (!started) {
      setBegun(true);
      // Таймер тренировки стартует здесь, а не при открытии экрана.
      if (session && !session.startedAt) {
        const at = Date.now();
        setSession({ ...session, startedAt: at });
        coach.updateSession(session.id, { startedAt: at });
      }
      playSignal('setStart');
      setStartRef.current = Date.now();
      return;
    }
    if (!exerciseDone) {
      // Режим времени: сначала обратный отсчёт подхода, потом факт.
      if (timeMode) {
        if (timerEnd === null) {
          setTimerEnd(Date.now() + workTotal * 1000);
          setStartRef.current = Date.now();
          playSignal('setStart');
        } else if (staticTime) {
          // Статика: досрочное завершение — сразу оценка, без «минут».
          setTimerEnd(null);
          setPendingReps(0);
          setAwaitingFeel(true);
          setStartRef.current = Date.now();
        } else {
          // Кардио: досрочное завершение — спрашиваем минуты.
          setTimerEnd(null);
          setRepsValue(String(Math.max(1, Math.round(workTotal / 60))));
          setRepsOpen(true);
        }
        return;
      }
      // Сначала фактическое число повторов, потом оценка подхода — как в APK.
      const planned = Math.max(1, curItem.reps || planReps(curSlot.reps) || 10);
      setRepsValue(String(planned));
      setRepsOpen(true);
      return;
    }
    if (!allDone) {
      const i = session.items.findIndex((it, k) => it.sets < (it.targetSets || daySlots[k]?.sets || 3));
      if (i >= 0) {
        setIdx(i);
        setHintOpen(false);
        setRestEnd(null);
        exStartRef.current = Date.now();
        setStartRef.current = Date.now();
      }
      return;
    }
    setFinishOpen(true);
  };

  const mainLabel = !started
    ? 'Начать'
    : timerEnd !== null
      ? 'Завершить подход досрочно'
      : !exerciseDone
        ? (timeMode
            ? `Старт подхода · ${workLabel(workTotal)}`
            : `Подход выполнен (${doneSets + 1}/${targetSets})`)
        : allDone ? 'Завершить' : 'К пропущенным';

  const swapTo = (name: string) => {
    if (!session || !curItem) return;
    const oldName = curItem.exercise;
    const fresh = exercises.find(e => e.name === name);
    const oldEx = exercises.find(e => e.name === oldName);
    const toCardio = isCardioExercise(fresh);
    const fromCardio = isCardioExercise(oldEx);
    // Вес старой техники к новой не относится: подсказываем заново, как в APK
    // (WorkoutSession.swapTo сбрасывает вес и спрашивает тренера).
    const suggested = toCardio ? 0 : suggestWeight({
      sessions: coach.sessions,
      exercise: name,
      goal: program?.goal,
      repRange: curSlot?.reps,
      e1rm: oneRm.get(name) || 0,
    });
    const items = [...session.items];
    items[viewIdx] = {
      ...curItem,
      exercise: name,
      weightKg: suggested,
      // Кардио в замене сразу идёт по таймеру: минуты вместо повторов и один
      // подход на дозу. Ушли из кардио — возвращаем обычный режим.
      reps: toCardio
        ? Math.max(1, Math.round(cardioMinutes(program?.goal)))
        : (fromCardio ? 10 : curItem.reps),
      targetSets: toCardio ? 1 : (fromCardio ? 3 : curItem.targetSets),
      sets: 0,
      feel: undefined,
      setFeels: [],
      setReps: [],
    };
    const next = { ...session, items };
    setSession(next);
    coach.updateSession(next.id, { items });
    // Замена в окне тренировки правит и программу: иначе к следующему разу
    // день снова предлагал прежнее упражнение (как в APK с 1.65).
    if (!adHoc && storedProgram) {
      const groupName = fresh ? (groupNameById()[fresh.muscleGroup] || '') : '';
      if (replaceSlotIn(storedProgram, week, dayTitle, viewIdx, oldName, name, groupName,
        fresh ? toCardio : undefined, program?.goal)) {
        savePrograms(programs.map(p => (p.id === storedProgram.id ? storedProgram : p)));
      }
    }
    setSwapOpen(false);
    setToast('Упражнение заменено');
  };

  // ------------------------------------------------------------ рендер
  if (!program || !day) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6 text-center gap-4">
        <h2 className="text-xl font-bold" style={{ color: 'var(--color-text-main)' }}>Тренировка не найдена</h2>
        <button onClick={() => navigate('/coach')} className="fg-btn fg-btn-primary px-6 py-3">
          К тренеру
        </button>
      </div>
    );
  }
  if (!session || !curItem || !curSlot) {
    // Сессию создаёт эффект уже после первого кадра (и он ждёт справочник
    // упражнений). Без заглушки на миг мелькало «Тренировка не найдена» —
    // поэтому здесь только фон экрана, без текста.
    return <div className="min-h-screen" style={{ background: 'var(--color-bg)' }} />;
  }

  // Как OneRmStore.effective: только сохранённый 1ПМ, без оценки «на глаз».
  const oneRmValue = oneRm.get(curItem.exercise) || 0;
  const dropWeightNow = dropState
    ? (dropState.baseWeight > 0 ? dropWeight(dropState.baseWeight, dropState.dropPct, dropState.step) : 0)
    : 0;
  const dropLine = dropState
    ? `дроп: ${dropState.reps}${dropWeightNow > 0 ? `×${fmtKg(dropWeightNow)} кг` : ''}`
    : '';

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--color-bg)' }}>
      {/* ---------- Шапка ---------- */}
      {v2 ? (
        <div className="v2-appbar safe-top-1">
          <button onClick={() => setExitOpen(true)} className="v2-iconbtn" aria-label="Назад">
            <ChevronLeft size={20} />
          </button>
          <div className="flex-1" />
          <span className="v2-timer-chip"><i /><span className="tabular-nums">{fmt(elapsed)}</span></span>
          <button onClick={() => setFinishOpen(true)} className="v2-iconbtn" aria-label="Завершить тренировку">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m5 12.5 4.5 4.5L19 7.5" />
            </svg>
          </button>
        </div>
      ) : (
      <div className="flex items-center px-2 safe-top-1">
        <button onClick={() => setExitOpen(true)} className="w-12 h-12 flex items-center justify-center rounded-full active:bg-black/5"
          aria-label="Назад">
          <ChevronLeft size={26} style={{ color: 'var(--p-labels-text)' }} />
        </button>
        <div className="flex-1 min-w-0">
          <div className="text-[18px] font-bold leading-tight" style={{ color: 'var(--p-labels-text)' }}>Тренировка</div>
          <div className="text-[13px]" style={{ color: 'var(--color-text-secondary)' }}>
            {headKicker}
          </div>
        </div>
        <button onClick={() => setFinishOpen(true)} className="px-3 py-2.5 text-[14px] font-bold"
          style={{ color: 'var(--p-labels-text)' }}>
          Завершить
        </button>
      </div>
      )}

      {/* ---------- Тело ---------- */}
      <div className={v2 ? 'flex-1 overflow-y-auto px-4 pb-8' : 'flex-1 overflow-y-auto px-6 pb-8'}>
        {v2 ? (
          <>
            {/* Название — под кнопками и таймером: на узком экране не режется между ними */}
            <div className="v2-wk-headline">
              <div className="v2-wk-headline-day">{dayTitle || program.name || 'Тренировка'}</div>
              {dayTitle && program?.name && dayTitle !== program.name && (
                <div className="v2-wk-headline-prog">{program.name}</div>
              )}
            </div>
            {checkin && delta !== 0 && (
              <div className="text-[12px] py-1" style={{ color: 'var(--v2-danger)' }}>
                Разгрузка или низкая готовность: вес и объём скорректированы.
              </div>
            )}
            <div className="v2-ex-head">
              <div className="v2-kicker">
                {headKicker}
                {headMember && (
                  <span className="ml-1.5 inline-flex items-center justify-center px-1 rounded-[6px] text-[10px] font-bold align-middle"
                    style={{ background: 'var(--p-circle)', color: 'var(--p-on-circle)' }}>
                    {headMember.label}
                  </span>
                )}
              </div>
              <h2>{session.items[viewIdx].exercise}</h2>
              {headMember && (
                <div className="v2-chain-strip">
                  {headMember.chain.map(i => {
                    const it = session.items[i];
                    const cm = chainMap.get(i);
                    if (!it || !cm) return null;
                    const t = Math.max(1, it.targetSets || daySlots[i]?.sets || 3);
                    const done = Math.min(it.sets, t);
                    const chipCls = i === viewIdx ? 'v2-chain-chip v2-chain-chip-active'
                      : (done >= t ? 'v2-chain-chip v2-chain-chip-done' : 'v2-chain-chip');
                    return (
                      <span key={i} className={chipCls}>{cm.label} {done}/{t}</span>
                    );
                  })}
                </div>
              )}
            </div>
            {/* Действия: «Техника · видео» по центру, ниже одной строкой «Заменить» и «Рабочие веса» */}
            <div className="v2-wk-actions">
              <div className="v2-wk-actions-top">
                <button onClick={() => setHintOpen(true)} className="v2-chip-ghost">
                  <Play size={12} /> Техника · видео
                </button>
              </div>
              <div className="v2-wk-actions-row">
                <button onClick={() => setSwapOpen(true)} className="v2-chip-ghost">Заменить упражнение</button>
                {!cardio && (
                  <button onClick={() => setWeightsOpen(true)} className="v2-chip-ghost">Рабочие веса от 1ПМ</button>
                )}
              </div>
              {oneRmValue > 0 && <div className="v2-wk-onerm">1ПМ ≈ {fmtKg(oneRmValue)} кг</div>}
            </div>
            {warmup && <div className="v2-muted" style={{ marginTop: 8 }}>{warmup}</div>}
            {nextPreview && <div className="v2-muted" style={{ marginTop: 6 }}>{nextPreview}</div>}
          </>
        ) : (
        <>
        {/* Прогресс всей тренировки: тонкая полоса вместо дубля счётчика подходов. */}
        <div className="pt-3.5">
          <div className="fg-wk-bar" role="progressbar" aria-valuemin={0} aria-valuemax={totalSets}
            aria-valuenow={Math.min(completedSets, totalSets)}>
            <i style={{ width: `${Math.round(progressFrac * 100)}%` }} />
          </div>
          {nextPreview && (
            <div className="text-center pt-1.5 text-[12px] leading-snug"
              style={{ color: 'var(--color-text-secondary)' }}>
              {nextPreview}
            </div>
          )}
        </div>
        <div className="text-center py-0.5 text-[16px] font-bold fg-tnum"
          style={{ color: 'var(--p-labels-text)' }}>
          Тренировка: {fmt(elapsed)}
        </div>
        {checkin && delta !== 0 && (
          <div className="text-center text-[12px] py-1" style={{ color: 'var(--color-warning)' }}>
            Разгрузка или низкая готовность: вес и объём скорректированы.
          </div>
        )}

        <h1 className="text-center pt-3 text-[22px] font-bold leading-tight"
          style={{ color: 'var(--p-labels-text)' }}>
          {curItem.exercise}
        </h1>
        <button
          onClick={() => setHintOpen(true)}
          className="mx-auto mt-2 flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12px] font-semibold"
          style={{ borderColor: 'var(--p-outline)', color: 'var(--p-labels-text)' }}
        >
          <Play size={12} /> Техника · видео
        </button>
        <div className="text-center pt-1 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
          {warmup}
        </div>
        {oneRmValue > 0 && (
          <div className="text-center pt-1 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
            1ПМ ≈ {fmtKg(oneRmValue)} кг
          </div>
        )}

        {/* Замена и рабочие веса — рядом с названием, а не в самом низу (идея 4). */}
        <div className="flex gap-1 mt-1">
          <button onClick={() => setSwapOpen(true)} className="fg-wk-ghost flex-1">
            Заменить упражнение
          </button>
          {!cardio && (
            <button onClick={() => setWeightsOpen(true)} className="fg-wk-ghost flex-1">
              Рабочие веса от 1ПМ
            </button>
          )}
        </div>
        </>
        )}

        {/* Подходы / Повторы / Вес. Форма ловит клавишу «готово» на
            числовой клавиатуре: IME-действие отправляет форму, onSubmit
            снимает фокус и прячет клавиатуру (как в APK). */}
        <form
          className={`grid ${timeMode && loadMode && speedMode ? 'grid-cols-4' : (timeMode && !speedMode ? 'grid-cols-2' : 'grid-cols-3')} gap-2 mt-[18px]${v2 ? ' v2-wk-inputs' : ''}`}
          onSubmit={e => {
            e.preventDefault();
            (document.activeElement as HTMLElement | null)?.blur();
          }}
        >
          <label className="fg-wk-field">
            <NumberInput
              integer min={1} max={MAX_SETS}
              value={targetSets}
              onChange={v => patchItem({ targetSets: v })}
              className="fg-wk-input text-center fg-tnum text-[18px]"
            />
            <span>Подходы</span>
          </label>
          {!staticTime && (
          <label className="fg-wk-field">
            <NumberInput
              integer min={1} max={MAX_REPS}
              value={cardio ? Math.max(1, Math.round(workTotal / 60)) : curItem.reps}
              onChange={v => {
                if (!cardio) {
                  patchItem({ reps: v });
                  return;
                }
                // Кардио: «Минуты» — это доза подхода. Меняем и таймер, и слот
                // программы, иначе следующая тренировка снова была бы на 20.
                const m = Math.max(1, Math.min(120, v || 1));
                patchItem({ reps: m, workSec: m * 60 });
                rememberCardioMinutes(m);
              }}
              className="fg-wk-input text-center fg-tnum text-[18px]"
            />
            <span>{timeMode ? 'Минуты' : 'Повторы'}</span>
          </label>
          )}
          {speedMode && (
          <label className="fg-wk-field">
            <NumberInput
              min={0} max={MAX_SPEED_KMH}
              value={curItem.speedKmh || 0}
              onChange={v => patchItem({ speedKmh: v })}
              className="fg-wk-input text-center fg-tnum text-[18px]"
            />
            <span>Скорость, км/ч</span>
          </label>
          )}
          {gradeMode && (
          <label className="fg-wk-field">
            <NumberInput
              min={0} max={MAX_GRADE_PCT}
              value={curItem.gradePct || 0}
              onChange={v => patchItem({ gradePct: v })}
              className="fg-wk-input text-center fg-tnum text-[18px]"
            />
            <span>Наклон, %</span>
          </label>
          )}
          {resistMode && (
          <label className="fg-wk-field">
            <NumberInput
              integer min={0} max={MAX_RESISTANCE}
              value={curItem.resistance || 0}
              onChange={v => patchItem({ resistance: v })}
              className="fg-wk-input text-center fg-tnum text-[18px]"
            />
            <span>Уровень</span>
          </label>
          )}
          {!cardio && (
          <label className="fg-wk-field">
            <NumberInput
              min={0} max={MAX_WEIGHT_KG} step={0.5}
              value={curItem.weightKg}
              onChange={v => patchItem({ weightKg: v })}
              className="fg-wk-input text-center fg-tnum text-[18px]"
            />
            <span>Вес, кг</span>
          </label>
          )}
        </form>

        {/* Сделанные подходы: фактические повторы×вес на момент сдачи подхода
            (как в вид 2.0; в классике — свои fg-set-chip в палитре v1). */}
        <div className={v2 ? 'v2-set-chips mt-4' : 'fg-set-chips'}>
          {Array.from({ length: Math.max(1, targetSets) }, (_, i) => {
            const n = i + 1;
            const isDone = n <= doneSets;
            const isActive = n === doneSets + 1 && restEnd === null;
            const fact = isDone ? curSetFacts[n - 1] : undefined;
            const repsShown = fact && fact.reps && fact.reps > 0 ? fact.reps : curItem.reps;
            const weightShown = fact && typeof fact.weightKg === 'number' ? fact.weightKg : curItem.weightKg;
            const chip = v2 ? 'v2-set-chip' : 'fg-set-chip';
            const drops = isDone && !cardio ? (curDropFacts[n] || []) : [];
            return (
              <Fragment key={n}>
                <span className={clsx(chip, isDone && `${chip}-done`, isActive && `${chip}-active`)}>
                  {isDone && (
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m5 12.5 4.5 4.5L19 7.5" />
                    </svg>
                  )}
                  {n}{isDone && !cardio ? ` · ${repsShown}×${fmtKg(weightShown)}` : ''}
                </span>
                {drops.map((d, k) => (
                  <span key={`d${k}`} className={`${chip} ${chip}-drop`}>
                    ↳ {d.reps}×{fmtKg(d.weightKg)}
                  </span>
                ))}
              </Fragment>
            );
          })}
        </div>

        {!v2 && (
          <div className="text-center pt-[18px] text-[17px] font-bold" style={{ color: 'var(--color-text-main)' }}>
            Подход {doneSets} из {targetSets}
          </div>
        )}

        {/* Кнопка подхода / оценка */}
        {!awaitingFeel && restEnd === null && !dropState && (
          <button onClick={onPrimary} className="fg-wk-main mt-3 w-full">
            {mainLabel}
          </button>
        )}

        {awaitingFeel && (
          <>
            <div className="text-center pt-4 text-[13px]" style={{ color: 'var(--color-text-secondary)' }}>
              Как прошёл подход?
            </div>
            <div className="flex justify-center gap-2 mt-2 flex-wrap">
              {FEELS.map(f => (
                <button key={f.v} onClick={() => onFeel(f.v)} className="fg-wk-chip">
                  {f.label}
                </button>
              ))}
            </div>
          </>
        )}

        {/* Дропсет: после рабочего подхода — «дроп: 8×64» и «Сделал / Пропустить» */}
        {dropState && (
          <div className={v2 ? 'v2-card mt-4 p-3' : 'mt-4 rounded-xl p-3'}
            style={v2 ? undefined : { background: 'var(--p-labels)' }}>
            <div className="flex items-baseline justify-between gap-2">
              <div className="text-[13px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                Дропсет{dropState.total > 1 ? ` · сброс ${dropState.step} из ${dropState.total}` : ''}
              </div>
              <div className="text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
                −{dropState.dropPct}%
              </div>
            </div>
            <div className="text-[18px] font-bold mt-1" style={{ color: 'var(--color-text-main)' }}>
              {dropLine}
            </div>
            <div className="flex gap-2 mt-3">
              <button onClick={() => finishDrop(true)} className="fg-wk-main flex-1">Сделал</button>
              <button onClick={() => finishDrop(false)} className="fg-wk-outline flex-1">Пропустить</button>
            </div>
          </div>
        )}

        {/* Кардио: обратный отсчёт подхода вместо счётчика повторов */}
        {timerEnd !== null && (
          <div className="mt-4 flex flex-col items-center">
            <div className="text-[14px]" style={{ color: 'var(--color-text-secondary)' }}>
              Время подхода
            </div>
            <div className="text-[56px] font-bold fg-tnum leading-none my-1"
              style={{ color: 'var(--p-labels-text)' }}>
              {fmt(timerLeft)}
            </div>
            <div className="text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
              Всего {workLabel(workTotal)}
            </div>
          </div>
        )}

        {/* Отдых. Цифры — кнопка (как tvWkTimer в APK): тап открывает «Свой
            отдых». Без выделения текста: на iPhone долгое нажатие иначе
            показывает системное меню «Найти в Google». */}
        {restEnd !== null && (v2 ? (
          <>
            <section className="v2-card v2-rest mt-4">
              <div className="v2-ring">
                <svg viewBox="0 0 52 52" aria-hidden="true">
                  <circle cx="26" cy="26" r="21" fill="none" stroke="var(--v2-track)" strokeWidth="5" />
                  <circle cx="26" cy="26" r="21" fill="none" stroke="var(--p-circle)" strokeWidth="5" strokeLinecap="round"
                    strokeDasharray="131.9" strokeDashoffset={131.9 * (1 - restFrac)} />
                </svg>
                <button type="button" onClick={changeRest} aria-label="Изменить время отдыха" className="v2-ring-val">
                  {fmt(restLeft)}
                </button>
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-bold" style={{ color: 'var(--color-text-main)' }}>Отдых</div>
                <div className="text-[11.5px]" style={{ color: 'var(--color-text-secondary)' }}>
                  {restPaused ? 'пауза' : 'до следующего подхода'}
                </div>
                <div className="flex flex-wrap gap-3 mt-1.5">
                  <button onClick={() => setRestPaused(p => !p)} className="v2-btn-link">{restPaused ? 'Продолжить' : 'Пауза'}</button>
                  <button onClick={changeRest} className="v2-btn-link">Свой отдых</button>
                </div>
              </div>
              <button onClick={skipRest} className="v2-btn-ghost v2-btn-sm" style={{ width: 'auto', padding: '0 14px' }}>
                Пропустить
              </button>
            </section>
            {restNextLine && <div className="v2-muted text-center" style={{ marginTop: 8 }}>{restNextLine}</div>}
          </>
        ) : (
          <div className="mt-4 flex flex-col items-center fg-no-select">
            <div className="text-[14px]" style={{ color: 'var(--color-text-secondary)' }}>Отдых</div>
            <button type="button" onClick={changeRest} aria-label="Изменить время отдыха"
              className="text-[56px] font-bold fg-tnum leading-none my-1 bg-transparent border-0 p-0 focus:outline-none"
              style={{ color: 'var(--p-labels-text)' }}>
              {fmt(restLeft)}
            </button>
            <div className="fg-wk-bar w-full mt-1" role="progressbar" aria-valuemin={0} aria-valuemax={100}
              aria-valuenow={Math.round(restFrac * 100)}>
              <i style={{ width: `${Math.round(restFrac * 100)}%` }} />
            </div>
            {restNextLine && (
              <div className="text-center mt-2 text-[12px] leading-snug"
                style={{ color: 'var(--color-text-secondary)' }}>
                {restNextLine}
              </div>
            )}
            <button onClick={() => setRestPaused(p => !p)} className="fg-wk-accent w-full mt-1.5">
              {restPaused ? 'Продолжить' : 'Пауза'}
            </button>
            <div className="flex w-full mt-1">
              <button onClick={changeRest} className="flex-1 py-3 text-[14px]" style={{ color: 'var(--color-text-secondary)' }}>
                Свой отдых
              </button>
              <button onClick={skipRest} className="flex-1 py-3 text-[14px]" style={{ color: 'var(--color-text-secondary)' }}>
                Пропустить
              </button>
            </div>
          </div>
        ))}

        {/* Калории — только когда тренировка уже началась, как shot.started */}
        {started && (
          <div className="text-center mt-2 text-[13px]" style={{ color: 'var(--p-labels-text)' }}>
            {actualCardio
              ? `Подходов: ${completedSets} · Минут: ${session.items.reduce((n, it) => n + it.sets * it.reps, 0)} · Всего: ${kcalWorkout} ккал`
              : `Подход: ${kcalSet} ккал · Упражнение: ${kcalExercise} ккал · Тренировка: ${kcalWorkout} ккал`}
          </div>
        )}

        {/* Переключение упражнений — компактнее (идея 4) */}
        <div className="flex gap-2 mt-2">
          <button onClick={() => goExercise(-1)} disabled={viewIdx === 0} className="fg-wk-outline fg-wk-outline-sm flex-1 disabled:opacity-40">
            ← Упражнение
          </button>
          <button onClick={() => goExercise(1)} disabled={viewIdx + 1 >= session.items.length} className="fg-wk-outline fg-wk-outline-sm flex-1 disabled:opacity-40">
            Упражнение →
          </button>
        </div>

        <div className="h-6" />
      </div>

      {/* ---------- Тосты ---------- */}
      {toast && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-24 px-4 py-2 rounded-full text-[13px] font-medium text-white z-40"
          style={{ background: 'var(--p-labels)' }}>
          {toast}
        </div>
      )}

      {/* ---------- Завершение ---------- */}
      {finishOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center px-4">
          <div
            className="w-full max-w-md rounded-2xl p-3.5"
            style={{ background: 'var(--p-labels)', maxHeight: '90vh', overflowY: 'auto' }}
          >
            <div
              className="text-[11px] font-bold uppercase"
              style={{ color: 'var(--p-circle)', letterSpacing: '0.14em' }}
            >
              Тренировка завершена
            </div>
            <h3 className="text-[22px] font-bold leading-tight mt-0.5" style={{ color: 'var(--color-text-main)' }}>
              Работа сделана
            </h3>
            <p className="text-[14px] mt-1" style={{ color: 'var(--color-text-secondary)' }}>
              {`${pluralExercises(doneExercises)} · ${pluralSets(completedSets)} · ${fmt(elapsed)}`}
            </p>

            <div
              className="text-[11px] font-bold uppercase mt-2.5"
              style={{ color: 'var(--color-text-secondary)', letterSpacing: '0.12em' }}
            >
              Сегодня прокачали
            </div>
            <BodyMap primary={summaryMap.primary} secondary={summaryMap.secondary} height={132} />
            <div className="text-center text-[13px] font-bold mt-0.5" style={{ color: 'var(--color-text-main)' }}>
              {summaryMap.names.length ? summaryMap.names.join(' · ') : 'Кардио — сердце и выносливость'}
            </div>
            <div className="text-center text-[11px] mt-1" style={{ color: 'var(--color-text-secondary)' }}>
              ярко — основная нагрузка · бледно — вспомогательная
            </div>

            <div className="grid grid-cols-2 gap-2 mt-2.5">
              <SumStat value={fmt(elapsed)} label="Время" />
              <SumStat value={String(completedSets)} label="Подходы" />
              <SumStat value={tonnage.toLocaleString('ru-RU')} label="Тоннаж" />
              <SumStat value={String(kcalWorkout)} label="Ккал" />
            </div>

            <p className="text-[14px] leading-snug mt-2" style={{ color: 'var(--color-text-main)' }}>
              {summaryPraise}
            </p>

            <p className="text-[14px] mt-2 mb-2" style={{ color: 'var(--color-text-main)' }}>
              Как прошла тренировка?
            </p>
            <div className="flex gap-2 mb-2">
              {SESSION_FEELS.map(f => (
                <button key={f.v} onClick={() => setSessionFeel(f.v)}
                  className={clsx('fg-wk-chip flex-1', sessionFeel === f.v && 'fg-wk-chip-on')}>
                  {f.label}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <button onClick={discard} className="fg-wk-outline flex-1">Не сохранять</button>
              <button onClick={finish} className="fg-wk-main flex-1">Сохранить</button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- Скрининг красных флагов (перед первой тренировкой) ---------- */}
      {redOpen && (
        <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center px-6">
          <div className="w-full max-w-md rounded-2xl p-5 max-h-[85vh] overflow-y-auto" style={{ background: 'var(--p-labels)' }}>
            <h3 className="text-[18px] font-bold mb-2" style={{ color: 'var(--color-text-main)' }}>
              {REDFLAGS_TITLE}
            </h3>
            <p className="text-[14px] leading-relaxed whitespace-pre-line" style={{ color: 'var(--color-text-secondary)' }}>
              {REDFLAGS_BODY}
            </p>
            <div className="flex flex-col gap-2 mt-4">
              <button
                onClick={() => { markRedFlags('ok'); setRedOpen(false); }}
                className="fg-wk-main">
                Всё в порядке
              </button>
              <button
                onClick={() => { markRedFlags('flag'); setRedAdvice(true); }}
                className="fg-wk-outline">
                Есть такой пункт
              </button>
            </div>
          </div>
        </div>
      )}

      {redOpen && redAdvice && (
        <div className="fixed inset-0 z-[61] bg-black/60 flex items-center justify-center px-6">
          <div className="w-full max-w-md rounded-2xl p-5 max-h-[85vh] overflow-y-auto" style={{ background: 'var(--p-labels)' }}>
            <h3 className="text-[18px] font-bold mb-2" style={{ color: 'var(--color-text-main)' }}>
              {REDFLAGS_ADVICE_TITLE}
            </h3>
            <p className="text-[14px] leading-relaxed whitespace-pre-line" style={{ color: 'var(--color-text-secondary)' }}>
              {REDFLAGS_ADVICE_BODY}
            </p>
            <div className="flex flex-col gap-2 mt-4">
              <button
                onClick={() => { setRedAdvice(false); setRedOpen(false); }}
                className="fg-wk-outline">
                Продолжить осторожно
              </button>
              <button
                onClick={() => navigate(-1)}
                className="fg-wk-main">
                Вернуться
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- Выход из тренировки ----------
          Окно 1:1 как AlertDialog в Android (BaseActivity.tintDialog):
          плашка B во всю ширину с радиусом 16, текст 14px 80%, кнопки
          по содержимому у правого края: «Назад» — контур, «Завершить позже» —
          заливка A, обе 52px, радиус 12, шрифт bold, зазор 8. */}
      {exitOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center">
          <div
            className="w-full max-w-[496px] rounded-2xl"
            style={{ background: 'var(--p-labels)', padding: '16px 0 4px' }}
          >
            <p
              className="text-[14px] leading-snug px-6"
              style={{ color: 'var(--p-on-labels)', opacity: 0.8 }}
            >
              Выйти из тренировки? Прогресс сохранится — продолжишь с этого места.
            </p>
            <div className="flex items-center justify-end gap-2 pl-6 pr-3 mt-0.5">
              <button
                onClick={() => setExitOpen(false)}
                className="fg-wk-outline"
                style={{ height: 52, minHeight: 52, padding: '0 16px', fontWeight: 700, whiteSpace: 'nowrap', flex: 'none' }}
              >
                Назад
              </button>
              <button
                onClick={() => {
                  setExitOpen(false);
                  setToast('Прогресс сохранён — продолжишь с этого места.');
                  window.setTimeout(() => navigate('/coach'), 1200);
                }}
                className="fg-wk-main"
                style={{ padding: '0 16px', whiteSpace: 'nowrap', flex: 'none' }}>
                Завершить позже
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- Замена упражнения: альтернативы + список группы ---------- */}
      {swapOpen && (
        <ReplaceExercisePicker
          currentName={curItem.exercise}
          groupId={curSlot.group}
          onPick={swapTo}
          onClose={() => setSwapOpen(false)}
          onBan={banCurrent}
        />
      )}

      {/* ---------- Фактические повторы подхода ---------- */}
      {repsOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex justify-center px-6"
          style={{
            alignItems: 'center',
            paddingBottom: kbInset > 0 ? kbInset + 12 : 0,
          }}
          onClick={() => setRepsOpen(false)}>
          <form
            className="w-full max-w-md rounded-2xl p-5 max-h-full overflow-y-auto"
            style={{ background: 'var(--p-labels)' }}
            onClick={e => e.stopPropagation()}
            onSubmit={e => {
              e.preventDefault();
              applyReps();
            }}>
            <h3 className="text-[18px] font-bold mb-2" style={{ color: 'var(--color-text-main)' }}>
              {timeMode ? 'Сколько минут длился подход?' : 'Сколько повторов получилось?'}
            </h3>
            <div className="text-[13px] mb-1" style={{ color: 'var(--color-text-secondary)' }}>
              План: {timeMode ? workLabel(workTotal) : curItem.reps} · подход {doneSets + 1} из {targetSets}
            </div>
            <input
              value={repsValue}
              onChange={e => setRepsValue(e.target.value.replace(/[^0-9]/g, ''))}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyReps();
                }
              }}
              inputMode="numeric"
              enterKeyHint="done"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              className="fg-wk-modal-input"
            />
            <div className="flex gap-2 mt-4">
              <button type="button" onClick={() => setRepsOpen(false)} className="fg-wk-outline flex-1">Отмена</button>
              <button type="submit" className="fg-wk-main flex-1">Дальше</button>
            </div>
          </form>
        </div>
      )}

      {/* ---------- Новые рекорды (buildCongrats) ---------- */}
      {records && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-6">
          <div className="w-full max-w-md rounded-2xl p-5 max-h-[80vh] overflow-y-auto" style={{ background: 'var(--p-labels)' }}>
            <h3 className="text-[18px] font-bold mb-2" style={{ color: 'var(--color-text-main)' }}>
              Новые рекорды!
            </h3>
            <p className="text-[14px] leading-relaxed whitespace-pre-line" style={{ color: 'var(--color-text-main)' }}>
              {records.join('\n')}
            </p>
            <button
              onClick={() => { setRecords(null); navigate('/coach'); }}
              className="fg-wk-main w-full mt-4">
              Отлично
            </button>
          </div>
        </div>
      )}

      {/* ---------- Отдых между подходами ---------- */}
      {restEditOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex justify-center px-6"
          style={{
            alignItems: 'center',
            paddingBottom: kbInset > 0 ? kbInset + 12 : 0,
          }}
          onClick={() => setRestEditOpen(false)}>
          <form
            className="w-full max-w-md rounded-2xl p-5 max-h-full overflow-y-auto"
            style={{ background: 'var(--p-labels)' }}
            onClick={e => e.stopPropagation()}
            onSubmit={e => {
              e.preventDefault();
              applyRest();
            }}>
            <h3 className="text-[18px] font-bold mb-2" style={{ color: 'var(--color-text-main)' }}>
              Отдых между подходами
            </h3>
            <div className="text-[13px] font-bold mb-1" style={{ color: 'var(--color-text-secondary)' }}>Секунды</div>
            <input
              value={restEditValue}
              onChange={e => setRestEditValue(e.target.value.replace(/[^0-9]/g, ''))}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyRest();
                }
              }}
              inputMode="numeric"
              enterKeyHint="done"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              className="fg-wk-modal-input"
            />
            <div className="flex gap-2 mt-4">
              <button type="button" onClick={() => setRestEditOpen(false)} className="fg-wk-outline flex-1">Отмена</button>
              <button type="submit" className="fg-wk-main flex-1">Сохранить</button>
            </div>
          </form>
        </div>
      )}

      {/* ---------- Рабочие веса ---------- */}
      {weightsOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-6"
          onClick={() => setWeightsOpen(false)}>
          <div className="w-full max-w-md rounded-2xl p-5" style={{ background: 'var(--p-labels)' }}
            onClick={e => e.stopPropagation()}>
            <h3 className="text-[18px] font-bold mb-1" style={{ color: 'var(--color-text-main)' }}>
              Рабочие веса · 1ПМ {fmtKg(oneRmValue)} кг
            </h3>
            <p className="text-[13px] mb-3" style={{ color: 'var(--color-text-secondary)' }}>
              {curItem.exercise}
            </p>
            {oneRmValue > 0 ? (
              <div className="grid grid-cols-2 gap-2">
                {[90, 85, 80, 75, 70].map(p => (
                  <button key={p} onClick={() => { patchItem({ weightKg: roundHalf(oneRmValue * p / 100) }); setWeightsOpen(false); }}
                    className="fg-wk-outline">
                    {p}% — {fmtKg(roundHalf(oneRmValue * p / 100))} кг
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[13px]" style={{ color: 'var(--color-text-secondary)' }}>
                Сначала сохраните 1ПМ в «Мой прогресс» → вкладка 1ПМ
              </p>
            )}
            <button onClick={() => setWeightsOpen(false)} className="fg-wk-outline w-full mt-3">Закрыть</button>
          </div>
        </div>
      )}
      {/* ---------- Техника: шторка с видео ---------- */}
      {hintOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center"
          onClick={() => setHintOpen(false)}>
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-t-2xl p-5"
            style={{ background: 'var(--p-labels)' }}
            onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-[18px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                {curItem.exercise}
              </h3>
              <button onClick={() => setHintOpen(false)} className="text-[22px] leading-none px-1"
                style={{ color: 'var(--color-text-secondary)' }} aria-label="Закрыть">×</button>
            </div>
            <div className="mt-2 flex items-center gap-3">
              {exerciseGroup && (
                <div className="flex-shrink-0 flex items-center justify-center" style={{ width: 54, height: 68 }}>
                  {exerciseGroup.icon === 'cardio' ? (
                    <EquipmentIcon name="cardio" size={38} style={{ color: 'var(--p-circle)' }} />
                  ) : (
                    <MuscleIcon name={exerciseGroup.icon || 'legs'} height={68} />
                  )}
                </div>
              )}
              <div className="min-w-0 flex-1">
                {exercise && (
                  <div className="flex items-center gap-1.5 text-[12px]"
                    style={{ color: 'var(--color-text-secondary)' }}>
                    <EquipmentIcon name={equipmentKind(exercise.equipmentType)} size={16} className="flex-shrink-0" />
                    <span className="truncate">{exercise.equipment}</span>
                  </div>
                )}
                <div className="mt-0.5 text-[13px]" style={{ color: 'var(--color-text-secondary)' }}>
                  {exercise ? [exercise.target, ...(exercise.secondaryMuscles || [])].filter(Boolean).join(' · ') : curSlot?.group}
                </div>
              </div>
            </div>
            {/* Две фазы мелко: по тапу картинка увеличивается. */}
            {exercise && movementArtId(exercise.id) && (
              <div className="mt-3">
                <MovementPhases
                  artId={movementArtId(exercise.id)}
                  variant="sheet"
                  onZoom={setZoomFrame}
                />
              </div>
            )}
            <div className="mt-3 whitespace-pre-line text-[14px] leading-snug" style={{ color: 'var(--color-text-main)' }}>
              {exercise?.steps?.length
                ? exercise.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')
                : (exercise?.description || '')}
            </div>
            {exercise?.mistakes?.length ? (
              <div className="mt-3 text-[13px]" style={{ color: 'var(--color-text-secondary)' }}>
                Ошибки: {exercise.mistakes.join('; ')}
              </div>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2">
              {VIDEO_SOURCES.map((s, i) => (
                <a key={s.key} href={videoSearchUrl(s.key, curItem.exercise)}
                  target="_blank" rel="noopener noreferrer"
                  className={`fg-btn ${i === 0 ? 'fg-btn-primary' : 'fg-btn-ghost'} px-4 py-2.5`}>
                  {s.label}
                </a>
              ))}
            </div>
            <div className="mt-2 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
              Откроется подборка по названию упражнения.
            </div>
            {exercise?.id ? (
              <button
                onClick={() => {
                  // Остаёмся в приложении: в PWA ссылка с target=_blank уводила
                  // в браузер и теряла открытую тренировку.
                  if (adHoc && session) {
                    sessionStorage.setItem(RESUME_WORKOUT_KEY, session.id);
                  }
                  setHintOpen(false);
                  navigate(`/exercise/${exercise.id}`, { state: { fromWorkout: true } });
                }}
                className="inline-block mt-3 text-left text-[13px] font-semibold underline"
                style={{ color: 'var(--p-labels-text)' }}>
                Открыть в базе упражнений
              </button>
            ) : null}
          </div>
        </div>
      )}
      {zoomFrame && exercise && movementArtId(exercise.id) && (
        <MovementZoom
          artId={movementArtId(exercise.id)}
          frame={zoomFrame}
          onClose={() => setZoomFrame(null)}
        />
      )}
    </div>
  );
}
