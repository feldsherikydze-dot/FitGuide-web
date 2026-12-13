// Вкладка «Журнал» — история тренировок (порт JournalFragment + JournalAdapter).
//
// Карточка дня по умолчанию свёрнута: видна шапка со сводкой, по тапу
// раскрывается карта тела «как в финише», упражнения построчно и удаление
// внизу. Удаление — только текстом в развёрнутой карточке и с подтверждением.

import { useMemo, useState } from 'react';
import { useCoachStore, usePrStore } from '../../core/store';
import { finishedSessions } from '../../core/coach';
import { epley1RM } from '../../core/generator';
import { sessionDurationSec, sessionSets, sessionTonnage } from '../../core/workAnalysis';
import { workLabel } from '../../core/cardio';
import { planLine } from '../../core/journalPlan';
import {
  Card, Chevron, Dialog, DialogAction, Hint, Toast, formatDate,
} from './common';
import { BodyMap } from '../../components/BodyMap';
import { useExercises } from '../../hooks/useExercises';
import { buildExerciseIndex, type ExerciseIndex } from '../../core/exerciseIndex';
import { normalizeExerciseKey } from '../../core/exercises';
import { readableOn, slotColor } from '../../core/palette';
import type { Exercise, Session } from '../../data/types';

function duration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s < 10 ? `${m}:0${s}` : `${m}:${s}`;
}

interface MapResolver {
  index: ExerciseIndex;
  iconById: Map<string, string>;
  byName: Map<string, Exercise>;
}

interface JournalMap {
  primary: string[];
  secondary: string[];
  levels: Record<string, number>;
  muscles: string;
}

/**
 * Карта тела как в окне итога тренировки: основная группа ярко, вторичные
 * бледнее; под картой — объёмы по основным группам. Объём группы считаем по
 * основной группе упражнения, факты по подходам важнее плана.
 */
function buildSessionMap(session: Session, res: MapResolver): JournalMap | null {
  const { index, iconById, byName } = res;

  // Объём каждого упражнения: факты по подходам важнее плана (как tonnage()).
  const exTonnage = new Map<string, number>();
  const withFacts = new Set<string>();
  for (const f of session.setFacts || []) {
    if (!f?.exercise) continue;
    const key = normalizeExerciseKey(f.exercise);
    exTonnage.set(key, (exTonnage.get(key) || 0) + (f.weightKg || 0) * Math.max(0, f.reps || 0));
    withFacts.add(key);
  }

  const primaryIcons = new Set<string>();
  const secondaryIcons = new Set<string>();
  const groupVolume = new Map<string, number>();
  const iconVolume = new Map<string, number>();

  for (const it of session.items) {
    if (!it?.exercise) continue;
    const key = normalizeExerciseKey(it.exercise);
    const ex = byName.get(key);
    if (!ex) continue;
    const t = withFacts.has(key)
      ? (exTonnage.get(key) || 0)
      : (it.weightKg || 0) * (it.reps || 0) * (it.sets || 0);

    const primaryGid = ex.muscleGroup;
    const icon = iconById.get(primaryGid);
    const groupName = index.groupNameById.get(primaryGid) || '';
    if (icon) {
      primaryIcons.add(icon);
      if (groupName) groupVolume.set(groupName, (groupVolume.get(groupName) || 0) + t);
      iconVolume.set(icon, (iconVolume.get(icon) || 0) + t);
    }

    // Вторичные мышцы: цель и secondaryMuscles разрешаем в группы, как индекс.
    const seen = new Set<string>();
    for (const muscle of [ex.target, ...(ex.secondaryMuscles || [])]) {
      const low = (muscle || '').trim().toLowerCase();
      if (!low) continue;
      const gids: string[] = [];
      const byGroupName = index.groupIdByLowerName.get(low);
      if (byGroupName) gids.push(byGroupName);
      for (const gid of index.groupIdsByLowerSubgroup.get(low) || []) gids.push(gid);
      for (const gid of gids) {
        if (!gid || gid === primaryGid || seen.has(gid)) continue;
        seen.add(gid);
        const secIcon = iconById.get(gid);
        if (secIcon && !primaryIcons.has(secIcon)) secondaryIcons.add(secIcon);
      }
    }
  }
  for (const icon of [...secondaryIcons]) {
    if (primaryIcons.has(icon)) secondaryIcons.delete(icon);
  }
  if (primaryIcons.size === 0 && secondaryIcons.size === 0) return null;

  // Строка «Квадрицепс 5.4 т · Икры 7.0 т»: крупные объёмы первыми.
  const groups = [...groupVolume.entries()].sort((a, b) => b[1] - a[1]);
  const muscles = groups
    .map(([name, v]) => {
      if (v < 0.5) return name;
      const vol = v >= 1000 ? `${(v / 1000).toFixed(1)} т` : `${Math.round(v)} кг`;
      return `${name} ${vol}`;
    })
    .join(' · ');

  // Светофор относительно самой прокачанной группы: ≥60 % красный,
  // ≥30 % зелёный, иначе жёлтый (как levelMap в JournalAdapter).
  const max = Math.max(0, ...iconVolume.values());
  const levels: Record<string, number> = {};
  if (max > 0.5) {
    for (const [icon, v] of iconVolume) {
      if (v < 0.5) continue;
      const ratio = v / max;
      levels[icon] = ratio >= 0.6 ? 3 : ratio >= 0.3 ? 2 : 1;
    }
  }

  return {
    primary: [...primaryIcons],
    secondary: [...secondaryIcons],
    levels,
    muscles,
  };
}

export function JournalTab() {
  const { sessions, removeSession } = useCoachStore();
  const { prs } = usePrStore();
  const { exercises, muscleGroups } = useExercises();
  const [toast, setToast] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [pendingDelete, setPendingDelete] = useState<Session | null>(null);

  const list = useMemo(
    () => finishedSessions(sessions).sort((a, b) => b.ts - a.ts),
    [sessions],
  );

  const stats = useMemo(() => {
    let tonnage = 0;
    let best = 0;
    let bestName = '';
    for (const s of list) {
      tonnage += sessionTonnage(s);
      for (const it of s.items) {
        if (it.weightKg > 0 && it.reps > 0) {
          const rm = epley1RM(it.weightKg, it.reps);
          if (rm > best) { best = rm; bestName = it.exercise; }
        }
      }
    }
    for (const p of prs) {
      const rm = epley1RM(p.weight, p.reps);
      if (rm > best) { best = rm; bestName = p.name; }
    }
    return { tonnage, best, bestName };
  }, [list, prs]);

  // Справочник грузится асинхронно; карта перерисуется, когда он придёт.
  const mapResolver = useMemo<MapResolver>(() => {
    const iconById = new Map<string, string>();
    for (const g of muscleGroups) {
      if (g?.id && g.icon) iconById.set(g.id, g.icon);
    }
    const byName = new Map<string, Exercise>();
    for (const e of exercises) byName.set(normalizeExerciseKey(e.name), e);
    return {
      index: buildExerciseIndex(muscleGroups, exercises),
      iconById,
      byName,
    };
  }, [exercises, muscleGroups]);

  const toggle = (id: string) => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  const remove = (session: Session) => {
    removeSession(session.id);
    setPendingDelete(null);
    setToast('Тренировка удалена');
    window.setTimeout(() => setToast(null), 2000);
  };

  // Цвет удаления: акцент (C), читаемый на заливке карточки (B) — как readableOn.
  const deleteColor = readableOn(slotColor('circleIcons'), slotColor('labelsButtons'), 3);

  return (
    <div className="pb-6">
      <Card className="mt-2">
        <div className="text-[14px]" style={{ color: 'var(--color-text-main)' }}>
          Тренировок: {list.length}
        </div>
        <div className="mt-0.5 text-[14px]" style={{ color: 'var(--color-text-main)' }}>
          Общий объём: {Math.round(stats.tonnage)} кг
        </div>
        {stats.bestName && (
          <div className="mt-0.5 text-[14px]" style={{ color: 'var(--p-labels-text)' }}>
            Лучший 1ПМ: {stats.bestName} · {stats.best.toFixed(1)} кг
          </div>
        )}
      </Card>

      {list.length === 0 ? (
        <Hint className="px-8 py-12 text-center text-[15px] whitespace-pre-line">
          {'Нет записей.\nНачните тренировку, и она сохранится здесь.'}
        </Hint>
      ) : (
        <div className="mt-2">
          {list.map(s => {
            const totalSets = sessionSets(s);
            const tonnage = sessionTonnage(s);
            const open = expanded.has(s.id);
            // Карту считаем только для раскрытых карточек: справочник большой.
            const map = open ? buildSessionMap(s, mapResolver) : null;
            return (
              <div
                key={s.id}
                className="mb-2 rounded-[16px] p-4"
                style={{ background: 'var(--p-labels)', border: '1px solid var(--p-outline)' }}
              >
                <button
                  type="button"
                  onClick={() => toggle(s.id)}
                  className="w-full flex items-start gap-2 text-left active:opacity-90"
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-[15px] font-bold" style={{ color: 'var(--p-on-labels)' }}>
                      {formatDate(s.ts, true)}
                    </div>
                    <div className="mt-0.5 text-[13px]" style={{ color: 'var(--p-on-labels-soft)' }}>
                      {s.dayTitle || 'Тренировка'}
                    </div>
                  </div>
                  <Chevron open={open} color="var(--p-on-labels-soft)" />
                </button>

                <div className="mt-2 text-[13px]" style={{ color: 'var(--p-on-labels-soft)' }}>
                  {s.items.length} упр., {totalSets} подх., объём {Math.round(tonnage)} кг, {duration(sessionDurationSec(s))}
                </div>

                {open && (
                  <div>
                    {/* Сначала карта тела: сразу видно, что прокачали и сколько. */}
                    {map && (
                      <div className="mt-2">
                        <div
                          className="text-[11px] font-bold"
                          style={{ color: 'var(--p-on-labels-soft)', letterSpacing: '0.12em' }}
                        >
                          ПРОКАЧАЛИ
                        </div>
                        <BodyMap
                          primary={map.primary}
                          secondary={map.secondary}
                          levels={map.levels}
                          height={120}
                        />
                        <div
                          className="mt-0.5 text-[13px] font-bold text-center"
                          style={{ color: 'var(--p-on-labels)' }}
                        >
                          {map.muscles}
                        </div>
                        <div
                          className="mt-0.5 text-[11px] text-center"
                          style={{ color: 'var(--p-on-labels-soft)' }}
                        >
                          жёлтый — меньше объёма · зелёный — средне · красный — больше всего
                        </div>
                      </div>
                    )}

                    <div className="mt-3">
                      {s.items.map((it, i) => {
                        // Факты по подходам: реальные повторы и отметки «отказ /
                        // в самый раз / легко» — видно, где просели повторы.
                        const facts = (s.setFacts || []).filter(f => f.exercise === it.exercise);
                        // Кардио и статика тоже хранятся фактами: у кардио reps —
                        // это минуты, у статики повторов нет вовсе. Не выдаём их
                        // за «повторы» — показываем время, скорость и калории.
                        const staticItem = (it.reps || 0) <= 0;
                        const isCardioFact = (f: typeof facts[number]) =>
                          !staticItem && (f.plannedSec || 0) > 0;
                        const cardioDetail = facts
                          .filter(isCardioFact)
                          .map(f => {
                            const parts = [`${f.reps} мин`];
                            if ((f.speedKmh || 0) > 0) parts.push(`${(f.speedKmh as number).toFixed(1)} км/ч`);
                            if ((f.gradePct || 0) > 0) parts.push(`${Math.round(f.gradePct as number)}%`);
                            if ((f.resistance || 0) > 0) parts.push(`ур. ${f.resistance}`);
                            if ((f.kcal || 0) > 0) parts.push(`${Math.round(f.kcal as number)} ккал`);
                            return parts.join(' · ');
                          })
                          .join(' · ');
                        const holdDetail = facts
                          .filter(f => staticItem && (f.plannedSec || 0) > 0)
                          .map(f => workLabel(f.actualSec || f.plannedSec || 0))
                          .filter(Boolean)
                          .join(' · ');
                        const detail = facts
                          .filter(f => !staticItem && !isCardioFact(f) && (f.reps || 0) > 0)
                          .map(f => {
                            const feel = f.feel === 1 ? 'до отказа' : f.feel === 2 ? 'предотказ' : f.feel === 3 ? 'легко' : '';
                            return feel ? `${f.reps} (${feel})` : String(f.reps);
                          })
                          .join(' · ');
                        return (
                          <div key={`${it.exercise}-${i}`}>
                            {i > 0 && (
                              <div className="my-2" style={{ height: 1, background: 'var(--color-outline)' }} />
                            )}
                            <div className="text-[14px] font-bold" style={{ color: 'var(--p-on-labels)' }}>
                              {it.exercise}
                            </div>
                            <div className="mt-0.5 text-[13px]" style={{ color: 'var(--p-on-labels-soft)' }}>
                              {planLine(s, it) ?? `Подходов: ${Math.max(1, it.sets || 1)}`}
                            </div>
                            {cardioDetail && (
                              <div className="mt-0.5 text-[13px]" style={{ color: 'var(--p-on-labels-soft)' }}>
                                Кардио: {cardioDetail}
                              </div>
                            )}
                            {holdDetail && (
                              <div className="mt-0.5 text-[13px]" style={{ color: 'var(--p-on-labels-soft)' }}>
                                Время: {holdDetail}
                              </div>
                            )}
                            {detail && (
                              <div className="mt-0.5 text-[13px]" style={{ color: 'var(--p-on-labels-soft)' }}>
                                Повторы: {detail}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => setPendingDelete(s)}
                      className="mt-3.5 w-full py-2 text-[13px] font-bold active:opacity-80"
                      style={{ color: deleteColor }}
                    >
                      Удалить тренировку
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {pendingDelete && (
        <Dialog
          title="Удалить тренировку?"
          onClose={() => setPendingDelete(null)}
          actions={(
            <>
              <DialogAction onClick={() => setPendingDelete(null)}>Отмена</DialogAction>
              <DialogAction strong onClick={() => remove(pendingDelete)}>Удалить</DialogAction>
            </>
          )}
        >
          <div className="text-[14px]" style={{ color: 'var(--p-on-labels-soft)' }}>
            Запись исчезнет из журнала безвозвратно.
          </div>
        </Dialog>
      )}

      <Toast text={toast} />
    </div>
  );
}
