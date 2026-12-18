// FitGuide Web — профиль (порт ProfileActivity.java 1:1)
//
// Структура как в activity_profile.xml + ProfileActivity.java:
// 1. TopBar (стрелка назад + заголовок "Профиль" цветом D)
// 2. ScrollView → 3 карточки MaterialCardView + кнопка "Сохранить"
// Карточка 1: "Профиль" — имя, пол (чипы), возраст/рост/вес, активность (чипы),
//   цель (чипы мульти), стиль (чипы), уровень (чипы), %жира/тренировок в неделю
// Карточка 2: "О себе" — био (многострочное), страна/город
// Карточка 3: "Сохранённые профили" — список + кнопка "Очистить всё" (OutlinedButton)
// Кнопка "Сохранить" — filled, colorPrimary, 26dp radius, bold

import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { clsx } from 'clsx';
import { ChevronLeft, Save, Trash2, MapPin } from 'lucide-react';
import { PageHeader, usePaletteVars } from '../components/ui';
import { useProfileStore, useCoachStore, useProgramsStore } from '../core/store';
import { GOALS, GOALS_ALL, GOAL_LABELS, GOAL_DESCRIPTIONS, recommendDays, recommendPerWeek, caloriesFor, proteinPerKg, proteinWeight, fatsPerKg } from '../core/goals';
import { COMP_PHASE_ORDER, COMP_PHASE_LABELS, stageWeightKg, offseasonWeightKg } from '../core/seasonPlan';
import { EMPHASIS_LABELS, STAGE_LABELS, cycleInfo, healthNotes, type Emphasis, type LifeStage } from '../core/genderPolicy';
import { FOCUS_ALL, FOCUS_LABELS, focusKeys, type FocusKey } from '../core/focus';
import type { UserProfile } from '../data/types';
import { slotColor, contrastOn, withAlpha } from '../core/palette';
import { isV2 } from '../core/visual2';

const ACTIVITY_LEVELS = [
  { value: 'sedentary', label: 'Сидячий', factor: 1.2 },
  { value: 'light', label: 'Низкий', factor: 1.375 },
  { value: 'moderate', label: 'Умеренный', factor: 1.55 },
  { value: 'high', label: 'Высокий', factor: 1.725 },
  { value: 'athlete', label: 'Очень высокий', factor: 1.9 },
];

const LEVELS = [
  { value: 'beginner', label: 'Новичок' },
  { value: 'intermediate', label: 'Средний' },
  { value: 'advanced', label: 'Продвинутый' },
];

const STYLES = [
  { value: 'any', label: 'Без разницы' },
  { value: 'bb', label: 'Бодибилдинг' },
  { value: 'pl', label: 'Пауэрлифтинг' },
];

const PLACES = [
  { value: 'gym', label: 'Зал' },
  { value: 'home', label: 'Дом' },
];

const EQUIPMENT = [
  { id: 'barbell', label: 'Штанга' },
  { id: 'dumbbell', label: 'Гантели' },
  { id: 'cable', label: 'Блоки' },
  { id: 'smith', label: 'Смит' },
  { id: 'machine', label: 'Тренажёры' },
];

const CATEGORIES = [
  { id: '60', label: 'До 60 кг' },
  { id: '70', label: 'До 70 кг' },
  { id: '80', label: 'До 80 кг' },
  { id: '90', label: 'До 90 кг' },
  { id: '100', label: 'До 100 кг' },
  { id: '110+', label: '110+ кг' },
];

const DEFAULT_PROFILE: UserProfile = {
  // Пол не обязателен: пустая строка = «не указывать», физиология считается нейтрально.
  name: '', gender: '', age: 0, heightCm: 0, weightKg: 0,
  activityLevel: 'moderate', goal: GOALS.MASS, trainStyle: 'any',
  bodyFatPercent: 0, workoutsPerWeek: 0, bio: '', country: '', city: '',
  level: 'intermediate', equipment: [], place: 'gym',
  trainingEmphasis: 'auto', lifeStage: 'none', lastPeriodDate: 0, cycleLength: 28,
  focusMuscles: '',
};

/** ms → YYYY-MM-DD для input[type=date] в локальной зоне. */
function dateInputValue(ms?: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function dateFromInput(value: string): number {
  if (!value) return 0;
  const [y, m, d] = value.split('-').map(Number);
  if (!y || !m || !d) return 0;
  return new Date(y, m - 1, d).getTime();
}

function ChipFactoryStyle(checked: boolean) {
  const outline = slotColor('outline');
  const circle = slotColor('circleIcons');
  const labels = slotColor('labelsButtons');
  const labelsText = slotColor('labelsText');
  const onCircle = contrastOn(circle);
  // Android ChipFactory: checked → bg=colorPrimary (C), text=white; unchecked → bg=surface, text=appTextHeader (D)
  // В вебе: checked → C + onCircle; unchecked → B (labelsButtons как surface в диалогах) + onLabels (D)
  if (isV2()) {
    // Вид 2.0: чипы как .v2-chip-lime / .v2-chip-ghost (без розовой обводки)
    return {
      background: checked ? circle : 'transparent',
      color: checked ? onCircle : labelsText,
      borderColor: checked ? 'transparent' : 'var(--v2-hair-strong)',
    };
  }
  return {
    background: checked ? circle : labels,
    color: checked ? onCircle : labelsText,
    borderColor: checked ? circle : outline,
  };
}

// Android BaseActivity.paintField: заливка — ярлыки (B), обводка — контур (A).
// В фокусе обводка полная, без фокуса — 80% (withAlpha(outline, 0xCC)).
function InputFieldStyle(focused: boolean) {
  const outline = slotColor('outline');
  const labels = slotColor('labelsButtons');
  if (isV2()) {
    return {
      background: 'var(--v2-field)',
      borderColor: focused ? outline : 'var(--v2-hair-strong)',
      borderWidth: 1.5,
    };
  }
  return {
    background: labels,
    borderColor: focused ? outline : withAlpha(outline, 0.8),
    borderWidth: 1.5,
  };
}

export function ProfilePage() {
  const navigate = useNavigate();
  usePaletteVars();
  const { profile, setProfile, clearProfile } = useProfileStore();
  const coach = useCoachStore();
  const { programs, remove } = useProgramsStore();

  const [form, setForm] = useState<UserProfile>(profile || DEFAULT_PROFILE);
  const [showDelete, setShowDelete] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [selectedGoalChips, setSelectedGoalChips] = useState<string[]>([]);
  const selectedFocus = focusKeys(form.focusMuscles);
  /** Мультивыбор без ограничения: можно отметить все группы. */
  const toggleFocus = (key: FocusKey) => {
    const next = selectedFocus.includes(key)
      ? selectedFocus.filter(k => k !== key)
      : [...selectedFocus, key];
    setField('focusMuscles', next.join(','));
  };
  const [savedProfiles, setSavedProfiles] = useState<Array<{profile: UserProfile, index: number}>>([]);
  const [toast, setToast] = useState('');
  const [confirmBox, setConfirmBox] = useState<{ title: string; message: string; action: () => void } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(''), 2500);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    if (profile) {
      setForm(profile);
      // Инициализируем выбранные цели
      const goals = form.goal.split(',').filter(Boolean);
      setSelectedGoalChips(goals.length ? goals : [GOALS.MASS]);
    }
    // Загружаем сохранённые профили из localStorage (аналог ProfileStore.loadAll)
    loadSavedProfiles();
  }, [profile]);

  const loadSavedProfiles = () => {
    try {
      const raw = localStorage.getItem('fitguide_web_profile_history');
      if (raw) {
        const arr = JSON.parse(raw);
        setSavedProfiles(arr.map((p: UserProfile, i: number) => ({ profile: p, index: i })));
      }
    } catch { }
  };

  const saveProfileToHistory = (p: UserProfile) => {
    try {
      const raw = localStorage.getItem('fitguide_web_profile_history');
      const arr: UserProfile[] = raw ? JSON.parse(raw) : [];
      // Удаляем дубликат по имени
      const filtered = arr.filter(x => x.name !== p.name);
      const next = [p, ...filtered].slice(0, 10);
      localStorage.setItem('fitguide_web_profile_history', JSON.stringify(next));
      loadSavedProfiles();
    } catch { }
  };

  const removeProfileFromHistory = (index: number) => {
    try {
      const raw = localStorage.getItem('fitguide_web_profile_history');
      const arr: UserProfile[] = raw ? JSON.parse(raw) : [];
      arr.splice(index, 1);
      localStorage.setItem('fitguide_web_profile_history', JSON.stringify(arr));
      loadSavedProfiles();
    } catch { }
  };

  const clearProfileHistory = () => {
    localStorage.removeItem('fitguide_web_profile_history');
    loadSavedProfiles();
  };

  const setField = useCallback(<K extends keyof UserProfile>(k: K, v: UserProfile[K]) => {
    setForm(f => ({ ...f, [k]: v }));
  }, []);

  const setNumberField = useCallback(<K extends keyof UserProfile>(k: K, v: string) => {
    const n = v === '' ? 0 : parseFloat(v.replace(',', '.'));
    setForm(f => ({ ...f, [k]: isNaN(n) ? 0 : n } as UserProfile));
  }, []);

  const toggleGoalChip = (goal: string) => {
    setSelectedGoalChips(prev => {
      const next = prev.includes(goal) ? prev.filter(g => g !== goal) : [...prev, goal];
      // Несовместимые цели (mass + cut) — оставляем ведущую
      const primary = next[0];
      const compatible = next.filter(g => g === primary || (GOALS[primary as keyof typeof GOALS] && GOALS[g as keyof typeof GOALS] !== undefined));
      // Простая проверка: mass и cut несовместимы
      if (next.includes(GOALS.MASS) && next.includes(GOALS.CUT)) {
        return [GOALS.MASS];
      }
      return next.length ? next : [GOALS.MASS];
    });
  };

  const loadSavedProfile = (p: UserProfile) => {
    setForm(p);
    const goals = p.goal.split(',').filter(Boolean);
    setSelectedGoalChips(goals.length ? goals : [GOALS.MASS]);
    setToast('Профиль загружен');
  };

  const askRemoveProfile = (p: UserProfile, index: number) => {
    setConfirmBox({
      title: 'Удалить профиль?',
      message: `Профиль «${p.name || 'Без имени'}» будет удалён. Действие нельзя отменить.`,
      action: () => removeProfileFromHistory(index),
    });
  };

  const askClearProfiles = () => {
    setConfirmBox({
      title: 'Очистить все профили?',
      message: 'Будут удалены все сохранённые профили. Действие нельзя отменить.',
      action: () => clearProfileHistory(),
    });
  };

  const bmr = form.age && form.heightCm && form.weightKg
    ? Math.round(10 * form.weightKg + 6.25 * form.heightCm - 5 * form.age
        + (form.gender === 'male' ? 5 : form.gender === 'female' ? -161 : -78))
    : 0;
  const activityFactor = ACTIVITY_LEVELS.find(a => a.value === form.activityLevel)?.factor || 1.2;
  const tdee = bmr ? Math.round(bmr * activityFactor) : 0;
  const calories = caloriesFor(tdee, form.goal, form.gender);
  const protein = Math.round(proteinWeight(form) * proteinPerKg(form.goal));
  const fats = Math.round(form.weightKg * fatsPerKg(form.goal));
  const carbs = Math.max(0, Math.round((calories - protein * 4 - fats * 9) / 4));
  const bmi = form.heightCm && form.weightKg ? (form.weightKg / Math.pow(form.heightCm / 100, 2)).toFixed(1) : '—';

  const save = () => {
    if (!form.name.trim() || !(form.age > 0) || !(form.heightCm > 0) || !(form.weightKg > 0)) {
      setToast('Заполните имя и основные параметры');
      return;
    }
    const goalStr = selectedGoalChips.join(',') || GOALS.MASS;
    const toSave: UserProfile = form.gender === 'female'
      ? { ...form, goal: goalStr }
      : { ...form, goal: goalStr, lifeStage: 'none', lastPeriodDate: 0, cycleLength: 28 };
    setProfile(toSave);
    saveProfileToHistory(toSave);
    setToast('Профиль сохранён');
  };

  const doDelete = () => {
    if (!confirm('Удалить профиль и все данные? Действие необратимо.')) return;
    clearProfile();
    coach.resetCoach();
    programs.forEach(p => remove(p.id));
    setShowDelete(false);
    navigate('/');
  };

  const outline = slotColor('outline');
  const labels = slotColor('labelsButtons');
  const circle = slotColor('circleIcons');
  const labelsText = slotColor('labelsText');
  const v2 = isV2();
  // Тексты — как @color/textMain / @color/textSecondary (тема Android)
  const textMain = 'var(--color-text-main)';
  const textSecondary = 'var(--color-text-secondary)';
  // ?attr/colorAccent в Android = контур (A)
  const accent = outline;

  const cycle = cycleInfo(form.lastPeriodDate || 0, form.cycleLength || 28, Date.now());
  const health = healthNotes(form, Date.now());

  const cardStyle = v2
    ? {
      background: 'var(--v2-surface-grad)',
      border: '1px solid var(--v2-hair)',
      borderRadius: '22px',
      boxShadow: 'var(--v2-shadow)',
    }
    : {
      background: labels,
      border: `1px solid ${outline}`,
      borderRadius: '18px',
    };

  const cardHeaderStyle = { color: textMain, fontWeight: 700, fontSize: '16px', fontFamily: 'Roboto, sans-serif' };
  const cardDescStyle = { color: textSecondary, fontSize: '13px', marginTop: '4px' };
  const labelStyle = { color: textSecondary, fontWeight: 700, fontSize: '13px' };
  const optionalStyle = { color: accent, fontWeight: 700, fontSize: '13px', marginLeft: '3px' };

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--color-bg)' }}>
      <PageHeader
        title="Профиль"
        onBack={() => navigate('/')}
      />

      <div className="max-w-2xl mx-auto space-y-5 w-full max-w-full pb-20 px-4">
        {/* Карточка 1: Профиль */}
        <div style={cardStyle} className="p-5">
          <div style={cardHeaderStyle}>Профиль</div>
          <div style={cardDescStyle}>Заполни анкету. Обязательные поля — для расчёта калорий и прогрессии.</div>
          <div style={{ ...cardDescStyle, marginTop: '10px', fontSize: '12px' }}>* — необязательные поля</div>

          {/* Имя */}
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '3px', marginTop: '16px' }}>
            <label style={labelStyle}>Имя</label>
            <span style={optionalStyle}>*</span>
          </div>
          <input
            type="text"
            className="fg-input"
            value={form.name}
            onChange={e => setField('name', e.target.value)}
            placeholder="Как к тебе обращаться"
            onFocus={() => setFocusedField('name')}
            onBlur={() => setFocusedField(null)}
            style={{
              width: '100%', minWidth: 0, maxWidth: '100%', boxSizing: 'border-box',
              marginTop: '6px', padding: '12px 16px',
              fontSize: '15px', color: textMain,
              background: InputFieldStyle(focusedField === 'name').background,
              border: `${InputFieldStyle(focusedField === 'name').borderWidth}px solid ${InputFieldStyle(focusedField === 'name').borderColor}`,
              borderRadius: '14px', outline: 'none',
            }}
          />

          {/* Пол — чипы singleSelection */}
          <label style={{ ...labelStyle, marginTop: '16px', display: 'block' }}>Пол</label>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
            {(['male', 'female', ''] as const).map(g => {
              const checked = form.gender === g;
              const s = ChipFactoryStyle(checked);
              return (
                <button
                  key={g || 'none'}
                  onClick={() => {
                    setField('gender', g);
                    if (g !== 'female') {
                      setField('lifeStage', 'none');
                      setField('lastPeriodDate', 0);
                    }
                  }}
                  style={{
                    minHeight: '32px', padding: '0 12px', borderRadius: '8px',
                    border: `1px solid ${s.borderColor}`, background: s.background, color: s.color,
                    fontSize: '13px', fontWeight: 500, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  {g === 'male' ? 'Мужской' : g === 'female' ? 'Женский' : 'Не указывать'}
                </button>
              );
            })}
          </div>

          {/* Возраст / Рост / Вес — три колонки */}
          <div style={{ display: 'flex', gap: '10px', marginTop: '16px' }}>
            {[
              { key: 'age', label: 'Возраст', placeholder: '25' },
              { key: 'heightCm', label: 'Рост, см', placeholder: '180' },
              { key: 'weightKg', label: 'Вес, кг', placeholder: '80', step: '0.1' },
            ].map(f => (
              <div key={f.key} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                <label style={labelStyle}>{f.label}</label>
                <input
                  type="number"
                  className="fg-input"
                  step={f.step}
                  value={form[f.key as keyof UserProfile] === 0 ? '' : form[f.key as keyof UserProfile]}
                  onChange={e => setNumberField(f.key as keyof UserProfile, e.target.value)}
                  placeholder={f.placeholder}
                  onFocus={() => setFocusedField(f.key)}
                  onBlur={() => setFocusedField(null)}
                  style={{
                    width: '100%', minWidth: 0, boxSizing: 'border-box',
                    marginTop: '6px', padding: '12px 16px', fontSize: '15px', color: textMain,
                    background: InputFieldStyle(focusedField === f.key).background,
                    border: `${InputFieldStyle(focusedField === f.key).borderWidth}px solid ${InputFieldStyle(focusedField === f.key).borderColor}`,
                    borderRadius: '14px', outline: 'none',
                  }}
                />
              </div>
            ))}
          </div>

          {/* Активность — чипы singleSelection */}
          <label style={{ ...labelStyle, marginTop: '16px', display: 'block' }}>Активность</label>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
            {ACTIVITY_LEVELS.map(a => {
              const checked = form.activityLevel === a.value;
              const s = ChipFactoryStyle(checked);
              return (
                <button
                  key={a.value}
                  onClick={() => setField('activityLevel', a.value as typeof a.value)}
                  style={{
                    minHeight: '32px', padding: '0 12px', borderRadius: '8px',
                    border: `1px solid ${s.borderColor}`, background: s.background, color: s.color,
                    fontSize: '13px', fontWeight: 500, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  {a.label}
                </button>
              );
            })}
          </div>

          {/* Цель — чипы multiSelection */}
          <label style={{ ...labelStyle, marginTop: '16px', display: 'block' }}>Цель</label>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
            {GOALS_ALL.map(g => {
              const checked = selectedGoalChips.includes(g);
              const s = ChipFactoryStyle(checked);
              return (
                <button
                  key={g}
                  onClick={() => toggleGoalChip(g)}
                  style={{
                    minHeight: '32px', padding: '0 12px', borderRadius: '8px',
                    border: `1px solid ${s.borderColor}`, background: s.background, color: s.color,
                    fontSize: '13px', fontWeight: 500, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  {GOAL_LABELS[g]}
                </button>
              );
            })}
          </div>

          {/* Стиль тренировок — чипы singleSelection */}
          <label style={{ ...labelStyle, marginTop: '16px', display: 'block' }}>Направление</label>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
            {STYLES.map(s => {
              const checked = form.trainStyle === s.value;
              const cs = ChipFactoryStyle(checked);
              return (
                <button
                  key={s.value}
                  onClick={() => setField('trainStyle', s.value as typeof s.value)}
                  style={{
                    minHeight: '32px', padding: '0 12px', borderRadius: '8px',
                    border: `1px solid ${cs.borderColor}`, background: cs.background, color: cs.color,
                    fontSize: '13px', fontWeight: 500, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  {s.label}
                </button>
              );
            })}
          </div>

          {/* Уровень — чипы singleSelection */}
          <label style={{ ...labelStyle, marginTop: '16px', display: 'block' }}>Уровень</label>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
            {LEVELS.map(l => {
              const checked = form.level === l.value;
              const cs = ChipFactoryStyle(checked);
              return (
                <button
                  key={l.value}
                  onClick={() => setField('level', l.value as typeof l.value)}
                  style={{
                    minHeight: '32px', padding: '0 12px', borderRadius: '8px',
                    border: `1px solid ${cs.borderColor}`, background: cs.background, color: cs.color,
                    fontSize: '13px', fontWeight: 500, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  {l.label}
                </button>
              );
            })}
          </div>

          {/* Акцент программы — чипы singleSelection */}
          <label style={{ ...labelStyle, marginTop: '16px', display: 'block' }}>Акцент программы</label>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
            {(Object.keys(EMPHASIS_LABELS) as Emphasis[]).map(e => {
              const checked = (form.trainingEmphasis || 'auto') === e;
              const cs = ChipFactoryStyle(checked);
              return (
                <button
                  key={e}
                  onClick={() => setField('trainingEmphasis', e)}
                  style={{
                    minHeight: '32px', padding: '0 12px', borderRadius: '8px',
                    border: `1px solid ${cs.borderColor}`, background: cs.background, color: cs.color,
                    fontSize: '13px', fontWeight: 500, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  {EMPHASIS_LABELS[e]}
                </button>
              );
            })}
          </div>
          <div style={{ fontSize: '12px', lineHeight: 1.4, color: textSecondary, marginTop: '6px' }}>
            Пол задаёт только дефолт. «Ягодицы и ноги» — больше ягодиц и спины, меньше груди и рук;
            «Верх тела» — наоборот; «Баланс» — без перекоса.
          </div>

          {/* Приоритетные группы — мультивыбор, до двух */}
          <label style={{ ...labelStyle, marginTop: '16px', display: 'block' }}>Приоритетные группы</label>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
            {FOCUS_ALL.map(key => {
              const checked = selectedFocus.includes(key);
              const cs = ChipFactoryStyle(checked);
              return (
                <button
                  key={key}
                  onClick={() => toggleFocus(key)}
                  style={{
                    minHeight: '32px', padding: '0 12px', borderRadius: '8px',
                    border: `1px solid ${cs.borderColor}`, background: cs.background, color: cs.color,
                    fontSize: '13px', fontWeight: 500, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  {FOCUS_LABELS[key]}
                </button>
              );
            })}
          </div>
          <div style={{ fontSize: '12px', lineHeight: 1.4, color: textSecondary, marginTop: '6px' }}>
            Необязательно, можно все. Отмеченные группы получат больше подходов и пойдут первыми
            в своём дне; остальные чуть ужмутся. Чем больше отмечено, тем мягче перекос —
            всё сразу = обычная программа.
          </div>

          {form.gender === 'female' && (
            <>
              {/* Женское здоровье — необязательно */}
              <label style={{ ...labelStyle, marginTop: '16px', display: 'block' }}>Женское здоровье (необязательно)</label>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
            {(Object.keys(STAGE_LABELS) as LifeStage[]).map(s => {
              const checked = (form.lifeStage || 'none') === s;
              const cs = ChipFactoryStyle(checked);
              return (
                <button
                  key={s}
                  onClick={() => setField('lifeStage', s)}
                  style={{
                    minHeight: '32px', padding: '0 12px', borderRadius: '8px',
                    border: `1px solid ${cs.borderColor}`, background: cs.background, color: cs.color,
                    fontSize: '13px', fontWeight: 500, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  {STAGE_LABELS[s]}
                </button>
              );
            })}
          </div>

          <label style={{ ...labelStyle, marginTop: '12px', display: 'block' }}>Цикл: первый день последней менструации</label>
          <div style={{ display: 'flex', gap: '10px', marginTop: '6px', alignItems: 'center' }}>
            <input
              type="date"
              className="fg-input"
              value={dateInputValue(form.lastPeriodDate)}
              onChange={e => setField('lastPeriodDate', dateFromInput(e.target.value))}
              style={{
                flex: 1, minWidth: 0, boxSizing: 'border-box', padding: '12px 16px',
                fontSize: '15px', color: textMain,
                background: InputFieldStyle(false).background,
                border: `${InputFieldStyle(false).borderWidth}px solid ${InputFieldStyle(false).borderColor}`,
                borderRadius: '14px', outline: 'none',
              }}
            />
            <div style={{ width: '96px' }}>
              <input
                type="number"
                className="fg-input"
                min={21}
                max={45}
                value={form.cycleLength || 28}
                onChange={e => setNumberField('cycleLength', e.target.value)}
                style={{
                  width: '100%', boxSizing: 'border-box', padding: '12px 12px',
                  fontSize: '15px', color: textMain,
                  background: InputFieldStyle(false).background,
                  border: `${InputFieldStyle(false).borderWidth}px solid ${InputFieldStyle(false).borderColor}`,
                  borderRadius: '14px', outline: 'none',
                }}
              />
            </div>
          </div>

          {(cycle || health.length > 0) && (
            <div style={{ marginTop: '8px', fontSize: '13px', lineHeight: 1.45, color: textSecondary }}>
              {cycle && (
                <div>
                  День {cycle.day}, {cycle.label} фаза. {cycle.note}
                </div>
              )}
              {health.filter(n => !n.startsWith('Цикл:')).map((n, i) => (
                <div key={i} style={{ marginTop: '4px' }}>{n}</div>
              ))}
            </div>
          )}
            </>
          )}

          {/* % жира / тренировок в неделю — две колонки */}
          <div style={{ display: 'flex', gap: '10px', marginTop: '16px' }}>
            {[
              { key: 'bodyFatPercent', label: '% жира', placeholder: '18', step: '0.1' },
              { key: 'workoutsPerWeek', label: 'Тренировок в нед.', placeholder: '4' },
            ].map(f => (
              <div key={f.key} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '3px' }}>
                  <label style={labelStyle}>{f.label}</label>
                  <span style={optionalStyle}>*</span>
                </div>
                <input
                  type="number"
                  className="fg-input"
                  step={f.step}
                  value={form[f.key as keyof UserProfile] === 0 ? '' : form[f.key as keyof UserProfile]}
                  onChange={e => setNumberField(f.key as keyof UserProfile, e.target.value)}
                  placeholder={f.placeholder}
                  onFocus={() => setFocusedField(f.key)}
                  onBlur={() => setFocusedField(null)}
                  style={{
                    width: '100%', minWidth: 0, boxSizing: 'border-box',
                    marginTop: '6px', padding: '12px 16px', fontSize: '15px', color: textMain,
                    background: InputFieldStyle(focusedField === f.key).background,
                    border: `${InputFieldStyle(focusedField === f.key).borderWidth}px solid ${InputFieldStyle(focusedField === f.key).borderColor}`,
                    borderRadius: '14px', outline: 'none',
                  }}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Карточка 2: О себе */}
        <div style={cardStyle} className="p-5 mt-4">
          <div style={cardHeaderStyle}>О себе</div>
          <div style={cardDescStyle}>Коротко о себе, страна и город — для статистики и поиска напарников.</div>

          {/* Био — многострочное */}
          <label style={{ ...labelStyle, marginTop: '16px', display: 'block' }}>О себе</label>
          <textarea
            className="fg-input"
            value={form.bio}
            onChange={e => setField('bio', e.target.value)}
            placeholder="Расскажи о себе..."
            rows={3}
            onFocus={() => setFocusedField('bio')}
            onBlur={() => setFocusedField(null)}
            style={{
              width: '100%', minWidth: 0, maxWidth: '100%', boxSizing: 'border-box',
              marginTop: '6px', padding: '12px 16px', fontSize: '15px', color: textMain,
              fontFamily: 'inherit', resize: 'vertical',
              background: InputFieldStyle(focusedField === 'bio').background,
              border: `${InputFieldStyle(focusedField === 'bio').borderWidth}px solid ${InputFieldStyle(focusedField === 'bio').borderColor}`,
              borderRadius: '14px', outline: 'none',
            }}
          />

          {/* Страна / Город — две колонки */}
          <div style={{ display: 'flex', gap: '10px', marginTop: '16px' }}>
            {[
              { key: 'country', label: 'Страна', placeholder: 'Россия' },
              { key: 'city', label: 'Город', placeholder: 'Красноярск' },
            ].map(f => (
              <div key={f.key} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                <label style={labelStyle}>{f.label}</label>
                <input
                  type="text"
                  className="fg-input"
                  value={form[f.key as keyof UserProfile]}
                  onChange={e => setField(f.key as keyof UserProfile, e.target.value)}
                  placeholder={f.placeholder}
                  onFocus={() => setFocusedField(f.key)}
                  onBlur={() => setFocusedField(null)}
                  style={{
                    width: '100%', minWidth: 0, boxSizing: 'border-box',
                    marginTop: '6px', padding: '12px 16px', fontSize: '15px', color: textMain,
                    background: InputFieldStyle(focusedField === f.key).background,
                    border: `${InputFieldStyle(focusedField === f.key).borderWidth}px solid ${InputFieldStyle(focusedField === f.key).borderColor}`,
                    borderRadius: '14px', outline: 'none',
                  }}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Карточка 3: Сохранённые профили */}
        <div style={cardStyle} className="p-5 mt-4">
          <div style={cardHeaderStyle}>Сохранённые профили</div>
          <div style={cardDescStyle}>Сохранённые анкеты. Выбери — загрузится в форму.</div>

          {savedProfiles.length === 0 ? (
            <div style={{ marginTop: '12px', textAlign: 'center', color: textSecondary, fontSize: '13px' }}>
              Сохранённых профилей нет.<br/>Нажми «Сохранить» — текущий профиль добавится в историю.
            </div>
          ) : (
            <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {savedProfiles.map(({ profile: p, index }) => (
                <div
                  key={index}
                  onClick={() => loadSavedProfile(p)}
                  style={{
                    padding: '12px 16px', background: labels, border: `1px solid ${outline}`,
                    borderRadius: '12px', cursor: 'pointer',
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '15px', color: textMain }}>
                      {p.name || 'Без имени'}
                    </div>
                    <div style={{ fontSize: '12px', color: textSecondary, marginTop: '2px' }}>
                      {p.gender === 'female' ? 'Женский' : p.gender === 'male' ? 'Мужской' : 'Пол не указан'}
                      {p.age > 0 ? ` · ${p.age} лет` : ''}
                      {p.heightCm > 0 ? ` · ${p.heightCm} см` : ''}
                      {p.weightKg > 0 ? ` · ${p.weightKg.toFixed(1)} кг` : ''}
                    </div>
                  </div>
                  <button
                    onClick={e => { e.stopPropagation(); askRemoveProfile(p, index); }}
                    style={{
                      width: '28px', height: '28px', borderRadius: '50%',
                      background: 'transparent', border: `1px solid ${outline}`,
                      color: textSecondary, display: 'flex', alignItems: 'center', justifyContent: 'center',
                      cursor: 'pointer', fontSize: '16px', lineHeight: 1,
                    }}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Кнопка "Очистить всё" — OutlinedButton */}
          {savedProfiles.length > 0 && (
            <button
              onClick={() => {
                askClearProfiles();
              }}
              style={{
                marginTop: '16px', width: '100%', height: '48px', borderRadius: '24px',
                background: 'transparent', border: `1px solid ${outline}`,
                color: accent, fontSize: '14px', fontWeight: 500, cursor: 'pointer',
              }}
            >
              Очистить всё
            </button>
          )}
        </div>

        {/* Кнопка "Сохранить" — B/A/D, 26dp radius, bold (btnSaveProfile) */}
        <button
          onClick={save}
          style={v2 ? {
            marginTop: '8px', width: '100%', height: '52px', borderRadius: '26px',
            background: 'linear-gradient(180deg, color-mix(in srgb, var(--p-outline) 78%, #fff) 0%, var(--p-outline) 55%, color-mix(in srgb, var(--p-outline) 82%, #000) 100%)',
            color: '#fff', fontSize: '16px', fontWeight: 700,
            border: '1px solid transparent', cursor: 'pointer',
            boxShadow: '0 10px 24px color-mix(in srgb, var(--p-outline) 30%, transparent), inset 0 1px 0 rgba(255,255,255,0.25)',
          } : {
            marginTop: '8px', width: '100%', height: '52px', borderRadius: '26px',
            background: labels, color: labelsText, fontSize: '16px', fontWeight: 700,
            border: `1px solid ${outline}`, cursor: 'pointer',
          }}
        >
          Сохранить
        </button>
      </div>

      {confirmBox && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-6"
          onClick={() => setConfirmBox(null)}>
          <div className="w-full max-w-md rounded-2xl p-5"
            style={{ background: labels, border: `1px solid ${outline}` }}
            onClick={e => e.stopPropagation()}>
            <h3 style={{ color: textMain, fontSize: 18, fontWeight: 700, marginBottom: 8 }}>{confirmBox.title}</h3>
            <p style={{ color: textMain, fontSize: 15, lineHeight: 1.35 }}>{confirmBox.message}</p>
            <div className="flex gap-2 mt-4">
              <button onClick={() => setConfirmBox(null)}
                style={{ flex: 1, height: 44, borderRadius: 22, background: 'transparent', border: `1px solid ${outline}`, color: textMain, fontWeight: 600 }}>
                Отмена
              </button>
              <button
                onClick={() => { const a = confirmBox.action; setConfirmBox(null); a(); }}
                style={{ flex: 1, height: 44, borderRadius: 22, background: circle, border: `1px solid ${circle}`, color: 'var(--p-on-circle)', fontWeight: 600 }}>
                Удалить
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-8 px-4 py-2 rounded-full text-[13px] font-medium z-50"
          style={{ background: labels, color: labelsText, border: `1px solid ${outline}` }}>
          {toast}
        </div>
      )}
    </div>
  );
}