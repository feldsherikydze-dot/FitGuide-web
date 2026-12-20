// Вкладка «Кухня» (порт KitchenFragment + activity_kitchen.xml).
// Меню на неделю под целевые калории с БЖУ. Дни — карточки: в свёрнутом виде
// калории и макросы, в раскрытом — приёмы, блюда, весовка продуктов и советы.

import { useCallback, useMemo, useState } from 'react';
import { useBodyLogStore, useProfileStore } from '../../core/store';
import { getJSON, setJSON, KEYS } from '../../core/storage';
import { caloriesFor, goalList, goalLabel, proteinPerKg, proteinWeight } from '../../core/goals';
import { effectiveTdee } from '../../core/adaptiveTdee';
import { week } from '../../core/nutrition';
import type { Day, Dish, Meal } from '../../core/nutrition';
import { Field, PrimaryButton, Toast } from '../progress/common';
import { useV2 } from '../../core/visual2';

interface MenuState {
  kcal: string;
  favs: string;
  dislikes: string;
  menu: Day[] | null;
}

const WEEKDAYS = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];

function todayName(): string {
  return WEEKDAYS[new Date().getDay()];
}

function sumDishes(dishes: Dish[]) {
  return dishes.reduce((a, d) => ({
    kcal: a.kcal + d.kcal, p: a.p + d.p, f: a.f + d.f, c: a.c + d.c,
  }), { kcal: 0, p: 0, f: 0, c: 0 });
}

function dayTotals(day: Day) {
  return day.meals.reduce((a, m) => {
    const t = sumDishes(m.dishes);
    return { kcal: a.kcal + t.kcal, p: a.p + t.p, f: a.f + t.f, c: a.c + t.c };
  }, { kcal: 0, p: 0, f: 0, c: 0 });
}

function mealTotals(meal: Meal) {
  return sumDishes(meal.dishes);
}

function dayAdvice(day: Day, targetKcal: number, proteinTarget: number, weightKg: number): string[] {
  const t = dayTotals(day);
  const out: string[] = [];
  const off = targetKcal > 0 ? Math.abs(t.kcal - targetKcal) / targetKcal : 0;
  if (off <= 0.05) {
    out.push(`Калории в цель: ${t.kcal} из ${targetKcal} ккал.`);
  } else {
    out.push(`Калории ${t.kcal} из ${targetKcal} — скорректируйте порции на ${t.kcal > targetKcal ? 'меньше' : 'больше'}.`);
  }
  if (proteinTarget > 0) {
    if (t.p >= proteinTarget * 0.95) {
      out.push(`Белок закрыт: ${t.p} г при цели ${proteinTarget} г.`);
    } else {
      out.push(`Белка не хватает ${Math.max(0, proteinTarget - t.p)} г — добавьте творог, яйца или протеин.`);
    }
  }
  if (weightKg > 0) {
    out.push(`Вода на день: ~${(weightKg * 0.03).toFixed(1)} л, равномерно между приёмами.`);
  }
  out.push('Овощи — в каждый приём, масло — не больше 1 ч. л. на блюдо.');
  return out;
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width="18" height="18" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 160ms ease', flex: '0 0 18px' }}
      aria-hidden="true"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

export function KitchenTab() {
  const { profile } = useProfileStore();
  const { logs } = useBodyLogStore();
  const v2 = useV2();
  const [state, setState] = useState<MenuState>(() => {
    const entries = getJSON<{ day: string; kcal: number }[]>(KEYS.DIARY_ENTRIES, []) || [];
    const tdee = effectiveTdee(profile, logs, entries).tdee;
    const calc = Math.round(caloriesFor(tdee, profile?.goal || '', profile?.gender)) || 2200;
    return { kcal: String(calc), favs: '', dislikes: '', menu: null };
  });
  const [open, setOpen] = useState<Record<string, boolean>>(() => ({ [todayName()]: true }));
  const [toast, setToast] = useState<string | null>('');

  const showToast = (text: string) => {
    setToast(text);
    window.setTimeout(() => setToast(null), 2500);
  };

  const targetKcal = useMemo(() => {
    const v = parseInt(state.kcal, 10) || 0;
    return Math.max(1200, Math.min(5000, v));
  }, [state.kcal]);

  // Норма белка от веса и цели: меню должно не только попадать в калории,
  // но и не проваливать белок (2.0 г/кг на массе — это ~30% калорий).
  const proteinTarget = useMemo(() => {
    const w = proteinWeight(profile);
    return w > 0 ? Math.round(w * proteinPerKg(profile?.goal || 'mass')) : 0;
  }, [profile]);

  const weightKg = useMemo(() => {
    const w = proteinWeight(profile);
    return w > 0 ? w : (profile?.weightKg || 0);
  }, [profile]);

  const goals = useMemo(() => {
    const g = profile?.goal ? goalList(profile.goal) : [];
    return g.map(goalLabel).join(' + ') || 'Поддержание';
  }, [profile]);

  const loadMenu = useCallback((): Day[] => {
    const raw = getJSON<Day[]>(KEYS.KITCHEN_MENU, []);
    return raw || [];
  }, []);

  const saveMenu = useCallback((menu: Day[]) => {
    setJSON(KEYS.KITCHEN_MENU, menu);
  }, []);

  const generate = useCallback(() => {
    const favs = state.favs.split(',').map(x => x.trim()).filter(Boolean);
    const dis = state.dislikes.split(',').map(x => x.trim()).filter(Boolean);
    const days = week(targetKcal, proteinTarget, profile?.goal || 'mass', favs, dis);
    saveMenu(days);
    setState(s => ({ ...s, menu: days }));
    showToast('Меню готово');
  }, [state.favs, state.dislikes, targetKcal, proteinTarget, profile?.goal, saveMenu, showToast]);

  const clear = useCallback(() => {
    saveMenu([]);
    setState(s => ({ ...s, menu: [] }));
    showToast('Меню очищено');
  }, [saveMenu, showToast]);

  const menu = state.menu ?? loadMenu();
  const hasMenu = menu.length > 0;

  const toggle = (name: string) => setOpen(s => ({ ...s, [name]: !s[name] }));

  return (
    <div className="pb-6 px-2">
      <div className="text-[18px] font-bold" style={{ color: 'var(--color-text-main)' }}>
        Кухня — меню на неделю
      </div>
      <div className="mt-1 text-[13px]" style={{ color: 'var(--color-text-secondary)' }}>
        По профилю, целям и КБЖУ. Нажмите на день — раскроются продукты, весовка и советы.
      </div>

      <div className="mt-3 text-[14px] font-bold" style={{ color: 'var(--p-labels-text)' }}>
        Цель: {goals} · ~{targetKcal} ккал/день
      </div>

      <div className="mt-1.5 space-y-2">
        <Field value={state.kcal} onChange={v => setState(s => ({ ...s, kcal: v }))}
          placeholder="Калории в день" inputMode="numeric" />
        <Field value={state.favs} onChange={v => setState(s => ({ ...s, favs: v }))}
          placeholder="Любимые продукты/блюда через запятую" inputMode="text" multiline />
        <Field value={state.dislikes} onChange={v => setState(s => ({ ...s, dislikes: v }))}
          placeholder="Не ем (исключить) через запятую" inputMode="text" multiline />
      </div>

      <PrimaryButton className="mt-2.5 h-12" onClick={hasMenu ? clear : generate}>
        {hasMenu ? 'Очистить меню' : 'Сгенерировать меню'}
      </PrimaryButton>

      <div className="mt-3 space-y-3">
        {menu.map(day => {
          const t = dayTotals(day);
          const isOpen = !!open[day.name];
          const pct = targetKcal > 0 ? Math.min(100, Math.round((t.kcal / targetKcal) * 100)) : 0;
          return (
            <div
              key={day.name}
              className={v2
                ? 'v2-card p-0 overflow-hidden'
                : 'rounded-[16px] border overflow-hidden'}
              style={v2 ? undefined : {
                background: 'var(--p-labels)',
                borderColor: 'var(--p-outline)',
              }}
            >
              <button
                type="button"
                onClick={() => toggle(day.name)}
                className="w-full text-left p-4 flex items-start gap-3 active:opacity-90"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[15px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                      {day.name}
                    </span>
                    <span
                      className={v2 ? 'v2-chip-lime' : 'text-[11px] font-bold px-2 py-0.5 rounded-full'}
                      style={v2 ? undefined : { background: 'var(--p-circle)', color: 'var(--p-on-circle)' }}
                    >
                      {t.kcal} ккал
                    </span>
                  </div>
                  <div className="mt-1 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
                    Б {t.p} · Ж {t.f} · У {t.c} · {day.meals.length} приёмов
                  </div>
                  <div className={v2 ? 'v2-bar mt-2' : 'mt-2 h-1.5 rounded-full overflow-hidden'}
                    style={v2 ? undefined : { background: 'var(--v2-track)' }}>
                    <i
                      className="block h-full rounded-full"
                      style={{
                        width: `${pct}%`,
                        background: 'linear-gradient(90deg, color-mix(in srgb, var(--p-circle) 60%, #000), var(--p-circle))',
                      }}
                    />
                  </div>
                </div>
                <span style={{ color: 'var(--color-text-secondary)', marginTop: 2 }}>
                  <Chevron open={isOpen} />
                </span>
              </button>

              {isOpen && (
                <div className="px-4 pb-4">
                  {day.meals.map((meal, mi) => {
                    const mt = mealTotals(meal);
                    return (
                      <div
                        key={`${meal.title}-${mi}`}
                        className="mt-3 rounded-[14px] p-3"
                        style={{ background: 'var(--color-surface-variant)', border: '1px solid var(--v2-hair)' }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-[13px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                            {meal.title}
                          </div>
                          <div className="text-[11.5px] tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>
                            {mt.kcal} ккал · Б{mt.p} Ж{mt.f} У{mt.c}
                          </div>
                        </div>
                        {meal.dishes.map((d, di) => (
                          <div key={`${mi}-${di}`} className="mt-2">
                            <div className="flex items-start justify-between gap-2">
                              <div className="text-[13px] font-semibold" style={{ color: 'var(--color-text-main)' }}>
                                {d.name}
                                {d.portion && Math.abs(d.portion - 1) > 0.01 ? (
                                  <span className="font-normal" style={{ color: 'var(--color-text-secondary)' }}>
                                    {' '}×{Math.round(d.portion * 100) / 100}
                                  </span>
                                ) : null}
                              </div>
                              <div className="text-[11.5px] tabular-nums whitespace-nowrap" style={{ color: 'var(--color-text-secondary)' }}>
                                {d.kcal} ккал
                              </div>
                            </div>
                            <div className="text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                              Б {d.p} · Ж {d.f} · У {d.c}
                            </div>
                            {d.components && d.components.length > 0 && (
                              <div className="mt-1.5 space-y-0.5">
                                {d.components.map((x, xi) => (
                                  <div key={`${di}-${xi}`} className="flex items-start justify-between gap-2 text-[11px]">
                                    <span style={{ color: 'var(--color-text-secondary)' }}>
                                      {x.name} — {x.grams} г
                                    </span>
                                    <span className="tabular-nums whitespace-nowrap" style={{ color: 'var(--color-text-secondary)' }}>
                                      {x.kcal} ккал · Б{x.p} Ж{x.f} У{x.c}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  })}

                  <div
                    className="mt-3 rounded-[14px] p-3"
                    style={{ background: 'var(--v2-a-soft)', border: '1px solid var(--v2-hair)' }}
                  >
                    <div className="text-[11px] font-bold uppercase tracking-[0.08em]" style={{ color: 'var(--p-outline)' }}>
                      Рекомендации
                    </div>
                    <ul className="mt-1.5 space-y-1">
                      {dayAdvice(day, targetKcal, proteinTarget, weightKg).map((line, i) => (
                        <li key={i} className="text-[11.5px] leading-snug" style={{ color: 'var(--color-text-main)' }}>
                          • {line}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <Toast text={toast} />
    </div>
  );
}
