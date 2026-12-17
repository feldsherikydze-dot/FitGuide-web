// FitGuide Web — карточка упражнения (порт ExerciseDetailActivity + activity_exercise_detail.xml).
// Тип, «Тренироваться», оборудование, зона/целевые/вспомогательные мышцы,
// описание, биомеханика, программа, ошибки, советы и техника выполнения.

import { useMemo } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useExercises } from '../hooks/useExercises';
import { useJournalStore } from '../core/store';
import { humanMuscle, isBasicExercise, ratingStars, ratingText } from '../core/exercises';
import { equipmentKind } from '../core/equipment';
import { MuscleIcon } from '../components/MuscleIcon';
import { EquipmentIcon } from '../components/EquipmentIcon';
import { MovementPhases } from '../components/MovementPhases';
import { movementArtId } from '../core/movement';
import { VIDEO_SOURCES, videoSearchUrl } from '../core/videoLinks';
import { slotColor, contrastOn, darken } from '../core/palette';

function blend(from: string, to: string, t: number): string {
  const parse = (hex: string) => {
    const h = hex.replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  };
  const [r1, g1, b1] = parse(from);
  const [r2, g2, b2] = parse(to);
  const mix = (a: number, b: number) => Math.round(a + (b - a) * t);
  const to2 = (n: number) => n.toString(16).padStart(2, '0');
  return `#${to2(mix(r1, r2))}${to2(mix(g1, g2))}${to2(mix(b1, b2))}`;
}

export function ExerciseDetailPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { exerciseId = '' } = useParams();
  const { exercises, muscleGroups, loading } = useExercises();
  const ex = exercises.find(e => e.id === exerciseId);
  // Карточку открыли из идущей тренировки: вторую сессию отсюда не запускаем.
  const fromWorkout = !!(location.state as { fromWorkout?: boolean } | null)?.fromWorkout;

  const circle = slotColor('circleIcons');
  const labels = slotColor('labelsButtons');

  const subgroup = useMemo(() => {
    if (!ex) return null;
    const g = muscleGroups.find(x => x.id === ex.muscleGroup);
    return g?.subgroups.find(s => s.id === ex.subgroup) || null;
  }, [ex, muscleGroups]);

  const group = useMemo(
    () => muscleGroups.find(g => g.id === ex?.muscleGroup),
    [ex, muscleGroups],
  );

  if (loading) {
    return <div className="text-center py-12 text-[var(--color-text-secondary)]">Загрузка базы упражнений…</div>;
  }
  if (!ex) {
    return <div className="text-center py-12 text-[var(--color-text-secondary)]">Упражнение не найдено</div>;
  }

  const basic = isBasicExercise(ex);
  const typeText = ex.exType || (basic ? 'Основное (базовое)' : 'Дополнительное (изолирующее)');
  const typeBg = blend(labels, circle, basic ? 1.0 : 0.6);
  const equip = equipmentKind(ex.equipmentType);
  const isCardio = group?.icon === 'cardio';

  const hasDescription = !!ex.description?.trim();
  const hasBiomech = !!ex.biomech?.trim() && ex.biomech !== ex.description;
  const hasProgram = ex.sets > 0 && !!ex.reps;

  // Уровень — как ExerciseDetailActivity.setLevelChip (русские значения разбираются).
  const lvl = (ex.difficulty || '').trim().toLowerCase();
  let levelText = '';
  let levelT = 0.55;
  if (lvl) {
    if (lvl.includes('продвинутый') || lvl === 'advanced') { levelText = 'Продвинутый'; levelT = 1.0; }
    else if (lvl.includes('средний') || lvl === 'intermediate') { levelText = 'Средний'; levelT = 0.78; }
    else { levelText = 'Новичок'; levelT = 0.55; }
  }
  const levelBg = blend(labels, circle, levelT);

  const setsText = `${ex.sets} × ${ex.reps}`;

  const train = () => {
    const sets = ex.sets > 0 ? ex.sets : 3;
    const reps = ex.reps || '10';
    const qs = new URLSearchParams({
      names: ex.name,
      title: ex.name,
      reps,
      sets: String(sets),
      rest: ex.rest || '',
    });
    navigate(`/workout?${qs.toString()}`);
  };

  // Карточки — как MaterialCardView в BaseActivity.tintSubtree: фон ярлыков (B),
  // обводка контуром (A), надписи внутри — авто-контраст к заливке.
  const cardStyle = {
    background: 'var(--p-labels)',
    border: '1px solid var(--p-outline)',
  } as const;

  const labelStyle = {
    color: 'var(--p-labels-text)',
    fontSize: '13px',
    fontWeight: 700,
    letterSpacing: '0.03em',
  } as const;

  return (
    <div className="max-w-2xl mx-auto w-full">
      {/* Шапка: назад + название (19sp, до 2 строк) */}
      <div className="flex items-center px-2 pb-1 w-full safe-top-1">
        <button
          onClick={() => navigate(-1)}
          aria-label="Назад"
          className="w-12 h-12 flex items-center justify-center rounded-full active:bg-black/5 flex-shrink-0"
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--p-labels-text)" strokeWidth="2.5"
            strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
        </button>
        <div className="ml-1 flex-1 min-w-0 text-[19px] font-bold leading-tight" style={{ color: 'var(--p-labels-text)' }}>
          {ex.name}
        </div>
      </div>

      <div className="px-4 pb-6 space-y-3">
        <div
          className="inline-block px-3.5 py-1.5 rounded-[7px] text-[13px] font-bold"
          style={{ background: typeBg, color: contrastOn(typeBg) }}
        >
          {typeText}
        </div>

        {!fromWorkout && (
          <button onClick={train} className="fg-btn fg-btn-primary w-full h-[52px]">
            Тренироваться
          </button>
        )}

        {/* Паспорт упражнения: карта мышц с подсветкой цели + схема снаряда.
            Для кардио тела-карты нет — вместо неё сердце. */}
        <div className="rounded-[18px] p-4 flex items-center gap-4" style={cardStyle}>
          <div className="flex-shrink-0 flex items-center justify-center" style={{ width: 78, height: 100 }}>
            {isCardio ? (
              <EquipmentIcon name="cardio" size={54} style={{ color: 'var(--p-circle)' }} />
            ) : (
              <MuscleIcon name={group?.icon || 'legs'} height={100} />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div style={labelStyle}>Снаряд</div>
            <div className="mt-1.5 flex items-start gap-2">
              <EquipmentIcon
                name={equip}
                size={24}
                className="flex-shrink-0 mt-0.5"
                style={{ color: 'var(--p-labels-text)' }}
              />
              <span className="text-[15px] leading-snug" style={{ color: 'var(--p-on-labels)' }}>
                {ex.equipment}
              </span>
            </div>
            <div className="mt-3" style={labelStyle}>Целевая мышца</div>
            <div className="mt-1.5 text-[15px] leading-snug" style={{ color: 'var(--p-on-labels)' }}>
              {humanMuscle(ex.target)}
            </div>
          </div>
        </div>

        {/* Две фазы упражнения: что происходит в начале и в конце. */}
        <div className="mt-3">
          <MovementPhases artId={movementArtId(ex.id)} />
        </div>

        {/* Зона (пучок), оценка и вспомогательные мышцы */}
        <div className="rounded-[18px] p-[18px]" style={cardStyle}>
          {subgroup && (
            <>
              <div style={labelStyle}>Зона (пучок)</div>
              <div className="mt-1.5 text-[15px]" style={{ color: 'var(--p-on-labels)' }}>
                {subgroup.name} — {subgroup.muscles}
              </div>
            </>
          )}
          {!!ex.rating && (
            <>
              <div className={subgroup ? 'mt-4' : ''} style={labelStyle}>Эффективность для целевой мышцы</div>
              <div className="mt-1.5 flex items-center gap-2">
                <span className="text-[19px] tracking-[0.08em]" style={{ color: 'var(--p-labels-text)' }}>
                  {ratingStars(ex.rating)}
                </span>
                <span className="text-[13px]" style={{ color: 'var(--p-on-labels-soft)' }}>
                  {ratingText(ex.rating)} из 6
                </span>
              </div>
              {!!ex.ratingWhy && (
                <div className="mt-1 text-[13px]" style={{ color: 'var(--p-on-labels-soft)' }}>
                  {ex.ratingWhy}
                </div>
              )}
            </>
          )}
          <div className="mt-4" style={labelStyle}>Вспомогательные мышцы</div>
          <div className="mt-1.5 text-[15px]" style={{ color: 'var(--p-on-labels)' }}>
            {ex.secondaryMuscles?.length ? ex.secondaryMuscles.join(', ') : 'Нет'}
          </div>
        </div>

        {/* Описание */}
        {hasDescription && (
          <div className="rounded-[18px] p-[18px]" style={cardStyle}>
            <div style={labelStyle}>Описание</div>
            <div
              className="mt-1.5 text-[15px] whitespace-pre-line"
              style={{ color: 'var(--p-on-labels)', lineHeight: 1.45 }}
            >
              {ex.description}
            </div>
          </div>
        )}

        {/* Биомеханика / ЭМГ */}
        {hasBiomech && (
          <div
            className="rounded-[18px] p-[18px]"
            style={cardStyle}
          >
            <div style={labelStyle}>Биомеханика / ЭМГ</div>
            <div
              className="mt-1.5 text-[14px]"
              style={{ color: 'var(--p-on-labels)', lineHeight: 1.45 }}
            >
              {ex.biomech}
            </div>
          </div>
        )}

        {/* Программа */}
        {hasProgram && (
          <div
            className="rounded-[18px] p-[18px]"
            style={cardStyle}
          >
            <div style={labelStyle}>Программа</div>
            <div className="mt-2 text-[17px] font-bold" style={{ color: 'var(--p-on-labels)' }}>
              {setsText}
            </div>
            {!!ex.rest && (
              <div className="mt-0.5 text-[14px]" style={{ color: 'var(--p-on-labels-soft)' }}>
                Отдых: {ex.rest}
              </div>
            )}
            {levelText && (
              <div
                className="mt-2.5 inline-block px-3 py-1 rounded-[7px] text-[12px] font-bold"
                style={{ background: levelBg, color: contrastOn(levelBg) }}
              >
                {levelText}
              </div>
            )}
          </div>
        )}

        {/* Частые ошибки */}
        {ex.mistakes?.length > 0 && (
          <>
            <div className="pt-3 text-[16px] font-bold" style={{ color: 'var(--p-labels-text)' }}>
              Частые ошибки
            </div>
            <div className="space-y-3">
              {ex.mistakes.map((m, i) => (
                <div key={i} className="text-[15px] leading-snug" style={{ color: 'var(--color-text-main)' }}>
                  •&nbsp;&nbsp;{m}
                </div>
              ))}
            </div>
          </>
        )}

        {/* Советы */}
        {ex.tips?.length > 0 && (
          <>
            <div className="pt-3 text-[16px] font-bold" style={{ color: 'var(--p-labels-text)' }}>
              Советы
            </div>
            <div className="space-y-3">
              {ex.tips.map((t, i) => (
                <div key={i} className="text-[15px] leading-snug" style={{ color: 'var(--color-text-main)' }}>
                  •&nbsp;&nbsp;{t}
                </div>
              ))}
            </div>
          </>
        )}

        {/* История упражнения: e1RM по тренировкам, последние подходы, плато. */}
        <ExerciseHistoryCard name={ex.name} onTrain={fromWorkout ? undefined : train} />

        {/* Техника: видео — подборка по названию упражнения (VK / YouTube).
            Текст 1:1 с Android: строка подсказки дословно та же. */}
        <div className="rounded-[18px] p-[18px]" style={cardStyle}>
          <div style={labelStyle}>Техника: видео</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {VIDEO_SOURCES.map((s, i) => (
              <a
                key={s.key}
                href={videoSearchUrl(s.key, ex.name)}
                target="_blank"
                rel="noopener noreferrer"
                className={`fg-btn ${i === 0 ? 'fg-btn-primary' : 'fg-btn-ghost'} px-4 py-2.5`}
              >
                {s.label}
              </a>
            ))}
          </div>
          <div className="mt-2 text-[12px]" style={{ color: 'var(--p-on-labels-soft)' }}>
            Откроется подборка по названию упражнения.
          </div>
        </div>

        {/* Техника выполнения */}
        {ex.steps?.length > 0 && (
          <>
            <div className="pt-3 text-[16px] font-bold" style={{ color: 'var(--p-labels-text)' }}>
              Техника выполнения
            </div>
            <div className="space-y-3">
              {ex.steps.map((s, i) => (
                <div key={i} className="flex items-start gap-3">
                  <span
                    className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 text-[14px] font-bold"
                    style={{
                      background: `linear-gradient(135deg, ${circle} 0%, ${darken(circle)} 100%)`,
                      color: contrastOn(circle),
                    }}
                  >
                    {i + 1}
                  </span>
                  <span className="flex-1 text-[15px] leading-snug pt-1" style={{ color: 'var(--color-text-main)' }}>
                    {s}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}

      </div>
    </div>
  );
}

// ---------------------------------------------------------------- история

interface HistorySession {
  date: number;
  weight: number;
  reps: number;
  sets: number;
  e1rm: number;
}

/** История упражнения: лучший e1RM, график по тренировкам и последние подходы. */
function ExerciseHistoryCard({ name, onTrain }: { name: string; onTrain?: () => void }) {
  const { entries } = useJournalStore();

  const sessions = useMemo(() => {
    const key = name.trim().toLowerCase();
    const list: HistorySession[] = [];
    for (const e of entries) {
      for (const it of e.items || []) {
        if ((it.exercise || '').trim().toLowerCase() !== key) continue;
        const reps = it.reps || 0;
        const weight = it.weightKg || 0;
        list.push({
          date: e.date,
          weight,
          reps,
          sets: it.sets || 1,
          e1rm: weight > 0 && reps > 0 ? weight * (1 + reps / 30) : 0,
        });
      }
    }
    list.sort((a, b) => a.date - b.date);
    return list;
  }, [entries, name]);

  const best = sessions.reduce((m, s) => Math.max(m, s.e1rm), 0);
  const last = sessions[sessions.length - 1];
  const weighted = sessions.filter(s => s.e1rm > 0);
  const chart = weighted.slice(-12);

  let plateau = false;
  if (weighted.length >= 3) {
    const tail = weighted.slice(-3).map(s => s.e1rm);
    const mx = Math.max(...tail);
    const mn = Math.min(...tail);
    plateau = mx > 0 && mx - mn <= mx * 0.01;
  }

  const fmt = (v: number) => (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1));
  const dateLabel = (ts: number) =>
    new Date(ts).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
  const rowText = (s: HistorySession) => {
    const w = s.weight > 0 ? `${fmt(s.weight)} кг` : 'свой вес';
    const reps = s.reps > 0 ? String(s.reps) : '—';
    return `${dateLabel(s.date)} · ${w} × ${reps}${s.e1rm > 0 ? ` · e1RM ${fmt(s.e1rm)} кг` : ''}`;
  };

  let coords: { x: number; y: number }[] = [];
  if (chart.length >= 2) {
    const min = Math.min(...chart.map(s => s.e1rm));
    const max = Math.max(...chart.map(s => s.e1rm));
    const span = max - min || 1;
    coords = chart.map((s, i) => ({
      x: (i / (chart.length - 1)) * 100,
      y: 38 - ((s.e1rm - min) / span) * 34,
    }));
  }

  return (
    <div>
      <div className="pt-3 text-[16px] font-bold" style={{ color: 'var(--p-labels-text)' }}>
        История упражнения
      </div>
      <div className="rounded-[18px] p-[18px]" style={{ background: 'var(--p-labels)', border: '1px solid var(--p-outline)' }}>
        {sessions.length === 0 ? (
          <>
            <div className="text-[13px] leading-relaxed" style={{ color: 'var(--p-on-labels-soft)' }}>
              Здесь появятся ваши подходы, график e1RM и динамика. Выполните упражнение в тренировке — карточка оживёт.
            </div>
            {onTrain && (
              <button onClick={onTrain} className="fg-btn fg-btn-primary mt-3 px-4 py-2.5">
                Тренировать
              </button>
            )}
          </>
        ) : (
          <>
            <div className="text-[13px] leading-relaxed" style={{ color: 'var(--p-on-labels)' }}>
              {best > 0 && <div>Лучший e1RM: <b>{fmt(best)} кг</b></div>}
              {last && <div className="mt-0.5">Последний раз: {rowText(last)}</div>}
            </div>
            {coords.length > 0 && (
              <div className="relative mt-3" style={{ height: 110 }}>
                <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="absolute inset-0 w-full h-full"
                  aria-hidden="true">
                  <polyline
                    points={coords.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ')}
                    fill="none"
                    stroke="var(--p-circle)"
                    strokeWidth={1.6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
                {coords.map((c, i) => (
                  <span
                    key={i}
                    style={{
                      position: 'absolute',
                      left: `${c.x}%`,
                      top: `${(c.y / 40) * 100}%`,
                      width: 6,
                      height: 6,
                      borderRadius: 99,
                      background: 'var(--p-circle)',
                      transform: 'translate(-50%, -50%)',
                    }}
                  />
                ))}
              </div>
            )}
            {plateau && (
              <div className="mt-2 text-[12px] leading-snug" style={{ color: 'var(--p-labels-text)' }}>
                Похоже на плато: e1RM не растёт 3 тренировки подряд. Попробуйте +1–2 кг или +1 повтор, либо разгрузку.
              </div>
            )}
            <div className="mt-2.5 space-y-1">
              {sessions.slice(-5).reverse().map((s, i) => (
                <div key={i} className="text-[12px]" style={{ color: 'var(--p-on-labels-soft)' }}>
                  {rowText(s)}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
