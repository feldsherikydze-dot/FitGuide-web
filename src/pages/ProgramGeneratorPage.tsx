// FitGuide Web — генератор программ (порт ProgramBuilderActivity + activity_program_builder.xml)
//
// Один в один с Android: имя, цель (мультивыбор), тип, уровень, дни, недели,
// направление, периодизация, оборудование и карточка «Как это устроено».

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { clsx } from 'clsx';
import { PageHeader } from '../components/ui';
import { useProgramsStore, useProfileStore } from '../core/store';
import { useExercises } from '../hooks/useExercises';
import {
  generateProgram, buildProgramName, PERIOD_LINEAR, PERIOD_NONE, PERIOD_WAVE,
  TYPE_AUTO, TYPE_CIRCUIT, TYPE_FULLBODY, TYPE_SPLIT,
} from '../core/generator';
import { GOALS_ALL, GOAL_LABELS, normalizeGoal } from '../core/goals';
import { FOCUS_ALL, FOCUS_LABELS, focusKeys, type FocusKey } from '../core/focus';
import { plural } from '../core/coach';
import { useV2 } from '../core/visual2';

const LEVELS = [
  { value: 'beginner', label: 'Новичок' },
  { value: 'intermediate', label: 'Средний' },
  { value: 'advanced', label: 'Продвинутый' },
];

const TYPES = [
  { value: TYPE_AUTO, label: 'Авто' },
  { value: TYPE_FULLBODY, label: 'Фулбоди (всё тело)' },
  { value: TYPE_SPLIT, label: 'Сплит' },
  { value: TYPE_CIRCUIT, label: 'Круговая' },
];

const PERIODS = [
  { value: PERIOD_NONE, label: 'Без периодизации' },
  { value: PERIOD_LINEAR, label: 'Линейная (объём → интенсивность → пик)' },
  { value: PERIOD_WAVE, label: 'Волнообразная (чередование)' },
];

const STYLES = [
  { value: 'any', label: 'Без разницы' },
  { value: 'bb', label: 'Бодибилдинг' },
  { value: 'pl', label: 'Пауэрлифтинг' },
];

const EQUIPMENT_GYM = [
  { value: 'barbell', label: 'Штанга и грифы' },
  { value: 'dumbbell', label: 'Гантели и свободные веса' },
  { value: 'cable', label: 'Блоки и кроссовер' },
  { value: 'smith', label: 'Смит' },
  { value: 'machine', label: 'Машинные тренажёры' },
  { value: 'none', label: 'Нет — свой вес и подручное' },
];

const EQUIPMENT_HOME = [
  { value: 'none', label: 'Нет — свой вес и подручное' },
  { value: 'dumbbell', label: 'Гантели и свободные веса' },
  { value: 'band', label: 'Резинки и эспандеры' },
];

const PLACES = [
  { value: 'gym', label: 'Зал' },
  { value: 'home', label: 'Дом' },
];

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={clsx('fg-chip', on && 'fg-chip-on')}>
      {children}
    </button>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-3.5 mb-1.5 text-[13px] font-bold" style={{ color: 'var(--color-text-secondary)' }}>
      {children}
    </div>
  );
}

export function ProgramGeneratorPage() {
  const navigate = useNavigate();
  const v2 = useV2();
  const { add } = useProgramsStore();
  const { profile } = useProfileStore();
  const { db } = useExercises();

  const initPlace = profile?.place === 'home' ? 'home' : 'gym';
  const [goals, setGoals] = useState<string[]>(() => {
    const g = normalizeGoal(profile?.goal || 'mass');
    return g ? [g] : [];
  });
  const [name, setName] = useState(profile?.name ? `${profile.name} — программа` : '');
  const [level, setLevel] = useState(profile?.level || 'intermediate');
  const [days, setDays] = useState(profile?.workoutsPerWeek || 4);
  const [weeks, setWeeks] = useState(12);
  const [type, setType] = useState(TYPE_AUTO);
  const [style, setStyle] = useState(profile?.trainStyle || 'any');
  const [period, setPeriod] = useState<number>(PERIOD_LINEAR);
  const [place, setPlace] = useState(initPlace);
  const [equipment, setEquipment] = useState<string[]>(() => {
    const base = profile?.equipment || [];
    if (initPlace !== 'home') return base;
    const home = base.filter(v => v === 'none' || v === 'dumbbell' || v === 'band');
    return home.length ? home : ['none'];
  });
  const [focus, setFocus] = useState<string>(profile?.focusMuscles || '');

  const toggleGoal = (g: string) =>
    setGoals(list => (list.includes(g) ? list.filter(x => x !== g) : [...list, g]));

  const toggleEquip = (e: string) => {
    setEquipment(list => {
      if (e === 'none') return list.includes('none') ? [] : ['none'];
      const base = list.filter(x => x !== 'none');
      return base.includes(e) ? base.filter(x => x !== e) : [...base, e];
    });
  };

  const pickPlace = (v: string) => {
    setPlace(v);
    if (v === 'home') {
      setEquipment(list => {
        const home = list.filter(x => x === 'none' || x === 'dumbbell' || x === 'band');
        return home.length ? home : ['none'];
      });
    } else {
      setEquipment(list => list.filter(x => x !== 'none' && x !== 'band'));
    }
  };

  /** Дома пусто = ничего нет; в зале пусто = всё доступно; «Нет» в зале = только свой вес. */
  const equipmentForGenerate = (): string[] => {
    if (place === 'gym') return equipment;
    const picked = equipment.filter(x => x === 'none' || x === 'dumbbell' || x === 'band');
    return picked.length ? picked : ['none'];
  };

  /** Акцент: любой набор групп, можно все (тогда перекоса не будет). */
  const toggleFocus = (key: FocusKey) => {
    const picked = focusKeys(focus);
    const next = picked.includes(key) ? picked.filter(k => k !== key) : [...picked, key];
    setFocus(next.join(','));
  };

  const goal = useMemo(() => goals.join(',') || normalizeGoal(profile?.goal || 'mass'), [goals, profile]);

  const generate = () => {
    if (!db || goals.length === 0) return;
    const program = generateProgram({
      name: name.trim() || buildProgramName(type, days, goal),
      goal,
      level,
      daysPerWeek: days,
      weeks,
      place,
      style,
      periodType: period,
      type,
      equipment: equipmentForGenerate(),
      age: profile?.age,
      female: profile?.gender === 'female',
      emphasis: profile?.trainingEmphasis,
      focus: focus || profile?.focusMuscles,
      pregnant: profile?.lifeStage === 'pregnancy',
    }, db);
    add(program);
    navigate('/programs/mine');
  };

  return (
    <div className="max-w-2xl mx-auto pb-4 w-full max-w-full">
      <PageHeader title="Новая программа" onBack={() => navigate(-1)} />
      <div className="px-4">
        <div className="p-5 rounded-[18px]" style={{ background: 'var(--p-labels)', border: '1px solid var(--p-outline)' }}>
          <div className="text-[13px]" style={{ color: 'var(--color-text-secondary)' }}>
            Индивидуальные планы по линейной периодизации
          </div>

          <input
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="Название программы"
            className="fg-input mt-3"
          />

          <Label>Цель</Label>
          <div className="flex flex-wrap gap-x-1.5 gap-y-0.5">
            {GOALS_ALL.map(g => (
              <Chip key={g} on={goals.includes(g)} onClick={() => toggleGoal(g)}>
                {GOAL_LABELS[g]}
              </Chip>
            ))}
          </div>

          <Label>Тип программы</Label>
          <div className="flex flex-wrap gap-x-1.5 gap-y-0.5">
            {TYPES.map(t => (
              <Chip key={t.value} on={type === t.value} onClick={() => setType(t.value)}>{t.label}</Chip>
            ))}
          </div>
          <p className="mt-1.5 text-[12px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
            Авто подбирает формат по профилю: фулбоди — новичкам и 2–3 дням в неделю, сплит — 4–6 дням.
            Круговая: короткий отдых, акцент на выносливость и состав тела.
          </p>

          <Label>Уровень подготовки</Label>
          <div className="flex flex-wrap gap-x-1.5 gap-y-0.5">
            {LEVELS.map(l => (
              <Chip key={l.value} on={level === l.value} onClick={() => setLevel(l.value)}>{l.label}</Chip>
            ))}
          </div>

          <Label>Тренировок в неделю</Label>
          <div className="flex flex-wrap gap-x-1.5 gap-y-0.5">
            {[3, 4, 5, 6].map(d => (
              <Chip key={d} on={days === d} onClick={() => setDays(d)}>{d} {plural(d, 'день в неделю', 'дня в неделю', 'дней в неделю')}</Chip>
            ))}
          </div>

          <Label>Длительность</Label>
          <div className="flex flex-wrap gap-x-1.5 gap-y-0.5">
            {[4, 6, 8, 12].map(w => (
              <Chip key={w} on={weeks === w} onClick={() => setWeeks(w)}>{w} нед.</Chip>
            ))}
          </div>

          <Label>Направление тренировок</Label>
          <div className="flex flex-wrap gap-x-1.5 gap-y-0.5">
            {STYLES.map(s => (
              <Chip key={s.value} on={style === s.value} onClick={() => setStyle(s.value)}>{s.label}</Chip>
            ))}
          </div>

          <Label>Периодизация</Label>
          <div className="flex flex-wrap gap-x-1.5 gap-y-0.5">
            {PERIODS.map(p => (
              <Chip key={p.value} on={period === p.value} onClick={() => setPeriod(p.value)}>{p.label}</Chip>
            ))}
          </div>

          <Label>Место тренировок</Label>
          <div className="flex flex-wrap gap-x-1.5 gap-y-0.5">
            {PLACES.map(p => (
              <Chip key={p.value} on={place === p.value} onClick={() => pickPlace(p.value)}>
                {p.label}
              </Chip>
            ))}
          </div>

          <Label>Оборудование</Label>
          <div className="flex flex-wrap gap-x-1.5 gap-y-0.5">
            {(place === 'home' ? EQUIPMENT_HOME : EQUIPMENT_GYM).map(eq => (
              <Chip key={eq.value} on={equipment.includes(eq.value)} onClick={() => toggleEquip(eq.value)}>
                {eq.label}
              </Chip>
            ))}
          </div>
          <p className="mt-1.5 text-[12px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
            {place === 'home'
              ? 'Отметь, что есть дома. «Нет» — только свой вес и подручные средства: пол, стена, стул, полотенце. Пусто дома = ничего нет.'
              : 'Отметь, что есть в зале. «Нет» — программа только на своём весе. Ничего не выбрано — считаем, что есть всё.'}
          </p>

          <Label>Приоритетные группы</Label>
          <div className="flex flex-wrap gap-x-1.5 gap-y-0.5">
            {FOCUS_ALL.map(key => (
              <Chip key={key} on={focusKeys(focus).includes(key)} onClick={() => toggleFocus(key)}>
                {FOCUS_LABELS[key]}
              </Chip>
            ))}
          </div>
          <p className="mt-1.5 text-[12px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
            Необязательно, можно все. Отмеченные группы получат больше подходов и пойдут первыми
            в своём дне. Чем больше отмечено, тем мягче перекос — всё сразу = обычная программа.
            По умолчанию берётся из профиля.
          </p>

          <button
            onClick={generate}
            disabled={!db || goals.length === 0}
            className={clsx(
              'mt-4 w-full disabled:opacity-50',
              v2 ? 'v2-btn-primary' : 'h-[50px] rounded-[25px] text-[16px] font-bold uppercase tracking-[0.089em]'
            )}
            style={v2 ? undefined : { background: 'var(--p-labels)', border: '1px solid var(--p-outline)', color: 'var(--p-labels-text)' }}
          >
            Сгенерировать программу
          </button>
        </div>

        <div className="mt-2 p-5 rounded-[18px]" style={{ background: 'var(--p-labels)', border: '1px solid var(--p-outline)' }}>
          <div className="text-[16px] font-bold" style={{ color: 'var(--color-text-main)' }}>Как это устроено</div>
          <p className="mt-1.5 text-[13px] leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
            Линейная периодизация: мезоцикл делится на фазы «накопление объёма → интенсификация → пик силы».
            Сначала растёт количество работы (объём), затем сила и интенсивность. Каждая фаза уточняет подходы,
            повторы и отдых. Прогрессия нагрузок чередуется с фазами объёма, чтобы мышцы успевали
            восстанавливаться и расти. В последнем подходе базового упражнения оставляй 1–2 повтора
            в запасе (RIR 1–2), а не работай до отказа.
          </p>
        </div>
      </div>
    </div>
  );
}
