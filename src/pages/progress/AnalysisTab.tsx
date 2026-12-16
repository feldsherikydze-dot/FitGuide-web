// Вкладка «Анализ» (порт AnalysisFragment + activity_analysis.xml).
//
// Чипы периода 7/30/90 дней, сводка, динамика по неделям, по упражнениям,
// советы, отклонения и кнопка выгрузки отчёта. Арифметика — в core/workAnalysis.

import { useMemo, useState } from 'react';
import { useCoachStore, useJournalStore, useProfileStore, useProgramsStore } from '../../core/store';
import { currentWeek, finishedSessions, phaseForWeek } from '../../core/coach';
import { missingWorkoutEntries } from '../../core/journalSync';
import { entryToSession } from '../../core/journalStats';
import { useExercises, usePicker } from '../../hooks/useExercises';
import { analyzePhase, type PlanReport } from '../../core/planAdvisor';
import {
  buildReport, fmtDur, fmtNum, fmtTonnage, kindByName, volumeNormNote, type ExKind,
} from '../../core/workAnalysis';
import {
  Card, Chevron, Hint, PrimaryButton, Toast,
} from './common';
import { normalizeExerciseKey } from '../../core/exercises';
import { buildAdvice } from '../../core/trainingAdvice';
import { STATUS_COLORS, type PeriodRange } from '../../core/volume';

const PERIOD_DAYS = [7, 30, 90];

const dayFmt = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: 'short' });

function dayLabel(ms: number): string {
  return dayFmt.format(new Date(ms));
}

function formatRange(fromMs: number, toMs: number): string {
  return `Период: ${dayLabel(fromMs)} — ${dayLabel(toMs)}`;
}

/** Тоннаж как в Android: от тонны — в тоннах. */
function fmtKg(kg: number): string {
  return `${fmtNum(kg)} кг`;
}

/** Пульс и калории: только с часов, поэтому считаем по фактам подходов. */
function heartFacts(
  sessions: { ts: number; setFacts?: Array<{ hrAvg?: number; kcal?: number }> }[],
  fromMs: number,
  toMs: number,
): { hrAvg: number; kcalTotal: number } {
  let sum = 0;
  let n = 0;
  let kcal = 0;
  for (const s of sessions) {
    if (!s || s.ts < fromMs || s.ts > toMs) continue;
    for (const f of s.setFacts || []) {
      if (f && f.hrAvg && f.hrAvg > 0) {
        sum += f.hrAvg;
        n++;
      }
      if (f && f.kcal && f.kcal > 0) kcal += f.kcal;
    }
  }
  return { hrAvg: n > 0 ? sum / n : 0, kcalTotal: kcal };
}

/**
 * Пульс с зоной по возрасту: максимум 220 − возраст, границы 60/75/85 %.
 * Без возраста показываем просто число — врать про зоны нельзя.
 */
function hrWithZone(hr: number, age: number): string {
  if (hr <= 0) return '';
  if (!age || age <= 0) return `${Math.round(hr)} уд/мин`;
  const max = Math.max(120, 220 - age);
  const z2 = Math.round(max * 0.6);
  const z3 = Math.round(max * 0.75);
  const z4 = Math.round(max * 0.85);
  const v = Math.round(hr);
  if (v < z2) return `${v} уд/мин · лёгкая зона (до ${z2})`;
  if (v < z3) return `${v} уд/мин · средняя зона (${z2}–${z3})`;
  if (v < z4) return `${v} уд/мин · жёсткая зона (${z3}–${z4})`;
  return `${v} уд/мин · выше жёсткой (от ${z4})`;
}

export function AnalysisTab({ digest = false, range }: { digest?: boolean; range?: PeriodRange } = {}) {
  const coach = useCoachStore();
  const { sessions: allSessions } = coach;
  const { entries } = useJournalStore();
  const { profile } = useProfileStore();
  const { getById } = useProgramsStore();
  // Журнал — единый источник. Сессии догоняют только ещё не записанные
  // тренировки: после импорта из APK сессий может не быть вовсе.
  const sessions = useMemo(() => {
    const adds = missingWorkoutEntries(
      entries, finishedSessions(allSessions),
      id => getById(id)?.name,
    );
    const all = adds.length ? [...entries, ...adds] : entries;
    return all
      .filter(e => (e.items || []).length > 0)
      .map(entryToSession);
  }, [entries, allSessions, getById]);
  const { exercises, muscleGroups, groupNameById, byName } = useExercises();
  const picker = usePicker();
  const [periodDays, setPeriodDays] = useState(30);
  // Встроенный анализ в «Дневнике» живёт по периоду объёма (неделя / месяц /
  // всё время): отдельные чипы не нужны, а цифры должны совпадать с карточкой.
  const now = Date.now();
  const activeDays = digest && range ? range.days : periodDays;
  const [toast, setToast] = useState<string | null>(null);
  // Свёрнутость разделов — как в Android (AnalysisFragment.applySectionState).
  const [exCollapsed, setExCollapsed] = useState(false);
  const [tipsCollapsed, setTipsCollapsed] = useState(false);

  const fromMs = digest && range ? range.fromMs : now - activeDays * 24 * 3600 * 1000;
  const toMs = digest && range ? range.toMs : now;
  // Недель для приведения объёма к недельному: как в карточке объёма.
  const avgWeeks = digest && range
    ? range.weeks
    : activeDays / 7;

  // Имя упражнения → мышечная группа: объём считается по группе, а не по
  // отдельному упражнению (4 упражнения на грудь по 4 подхода — это 16, норма).
  const groupOf = useMemo(() => {
    const groupName = new Map(muscleGroups.map(g => [g.id, g.name]));
    const exGroup = new Map(exercises.map(e => [normalizeExerciseKey(e.name), e.muscleGroup]));
    return (name: string): string | null => {
      // Имя из программы может отличаться регистром/«ё»/двойным пробелом —
      // без нормализации такое упражнение молча выпадало из объёма.
      const gid = exGroup.get(normalizeExerciseKey(name));
      return gid ? (groupName.get(gid) || null) : null;
    };
  }, [exercises, muscleGroups]);

  // Вид упражнения: статика (планка, вакуум) не знает повторов и темпа,
  // шаги — не «повторы» в обычном смысле. Без этого анализ советует планке
  // «добавь вес» и считает «1 с на повтор».
  const kindOf = useMemo(() => {
    const exReps = new Map(exercises.map(e => [normalizeExerciseKey(e.name), e.reps || '']));
    return (name: string): ExKind | null => {
      const reps = exReps.get(normalizeExerciseKey(name));
      // «3×30–60 сек», «3×макс. время», «удержание» — статика без повторов.
      if (reps != null && /сек|время|удерж/i.test(reps)) return 'static';
      if (reps != null && /шаг/i.test(reps)) return 'steps';
      // Страховка: в каталоге бывают статические упражнения с reps «8-12».
      return kindByName(name) || (reps == null ? null : 'dynamic');
    };
  }, [exercises]);

  const report = useMemo(
    () => buildReport(sessions || [], fromMs, toMs, groupOf, kindOf, profile?.goal, profile?.level),
    [sessions, fromMs, toMs, groupOf, kindOf, profile?.goal, profile?.level],
  );
  const empty = report.isEmpty();

  // План текущей программы — та же фаза, что идёт по календарю (порт Android PlanAdvisor).
  const program = coach.activeProgramId ? getById(coach.activeProgramId) : null;
  const plan = useMemo<{ rep: PlanReport; programName: string; phaseLabel: string; week: number } | null>(() => {
    if (!program) return null;
    const week = currentWeek(program, coach.activeSince ?? null, now);
    const phase = phaseForWeek(program, week);
    if (!phase) return null;
    const rep = analyzePhase(phase, {
      picker,
      groupNameById: groupNameById(),
      byName: byName(),
      goal: profile?.goal,
      level: profile?.level,
    });
    if (rep.empty) return null;
    return { rep, programName: program.name, phaseLabel: phase.label || '', week };
  }, [program, coach.activeSince, now, picker, groupNameById, byName, profile?.goal, profile?.level]);

  // Строки «мышца | план | факт»: объединение плана и факта, план — сверху.
  const planRows = useMemo(() => {
    if (!plan) return [] as Array<{ group: string; plan: number | null; fact: number }>;
    const planMap = new Map(plan.rep.groupVolume);
    const factMap = new Map([...report.byMuscle.values()].map(m => [m.group, Math.round(m.setsPerWeek)]));
    const groups = new Set<string>([...planMap.keys(), ...factMap.keys()]);
    return [...groups]
      .map(g => ({ group: g, plan: planMap.has(g) ? planMap.get(g)! : null, fact: factMap.get(g) || 0 }))
      .sort((a, b) => (b.plan ?? -1) - (a.plan ?? -1) || b.fact - a.fact || a.group.localeCompare(b.group, 'ru'));
  }, [plan, report]);

  // Отклонения по объёму для встроенного анализа: таблица «план vs факт» остаётся
  // в календаре, здесь нужен только вывод — где недобор и где перебор.
  const planDeviations = useMemo(() => {
    if (!digest || !plan) return [] as string[];
    const planMap = new Map(plan.rep.groupVolume);
    // Та же формула, что в карточке объёма и в buildAdvice: подходы / недели.
    const fact = (g: string) => Math.round((report.byMuscle.get(g)?.sets ?? 0) / Math.max(0.01, avgWeeks));
    const groups = [...planMap.keys()].filter(g => (planMap.get(g) || 0) > 0);
    const out: string[] = [];
    groups
      .filter(g => fact(g) - planMap.get(g)! <= -Math.max(2, Math.round(planMap.get(g)! * 0.25)))
      .sort((a, b) => (fact(a) - planMap.get(a)!) - (fact(b) - planMap.get(b)!))
      .slice(0, 3)
      .forEach(g => out.push(`${g}: ${fact(g)} из ${planMap.get(g)} подходов — план недели недобран.`));
    groups
      .filter(g => fact(g) - planMap.get(g)! >= Math.max(3, Math.round(planMap.get(g)! * 0.4)))
      .sort((a, b) => (fact(b) - planMap.get(b)!) - (fact(a) - planMap.get(a)!))
      .slice(0, 2)
      .forEach(g => out.push(`${g}: ${fact(g)} из ${planMap.get(g)} — больше плана, следите за восстановлением.`));
    return out;
  }, [digest, plan, report, avgWeeks]);

  const heart = useMemo(() => heartFacts(sessions || [], fromMs, toMs), [sessions, fromMs, toMs]);

  // «Рекомендации»: встроенный разбор вместо старых карточек «Что делать»
  // и «Отклонения». Один источник и один порядок: вывод → отклонения → что делать.
  const advice = useMemo(
    () => buildAdvice(report, null, plan ? plan.rep.groupVolume : null,
      program?.daysPerWeek ?? 0, activeDays, avgWeeks),
    [report, plan, program, activeDays, avgWeeks],
  );

  const sharePct = report.totalDurationSec > 0 ? Math.round(report.workSharePct) : 0;

  const showToast = (text: string) => {
    setToast(text);
    window.setTimeout(() => setToast(null), 3000);
  };

  /** Пары «показатель — значение»: один список и для экрана, и для файла. */
  const summaryRows = (): Array<[string, string]> => {
    const rows: Array<[string, string]> = [
      ['Тренировок', String(report.workouts)],
      ['Всего времени', fmtDur(report.totalDurationSec)],
      ['Подходов', String(report.sets)],
    ];
    if (report.planPct > 0) rows.push(['Отработка плана', `${Math.round(report.planPct)} %`]);
    if (report.tonnage > 0) rows.push(['Тоннаж', fmtTonnage(report.tonnage)]);
    if (heart.hrAvg > 0) {
      rows.push(['Средний пульс', hrWithZone(heart.hrAvg, profile?.age || 0)]);
      if (heart.kcalTotal > 0) rows.push(['Калории с часов', `${Math.round(heart.kcalTotal)} ккал`]);
    }
    return rows;
  };

  const weekBody = (w: { workedSec: number; sets: number; planPct: number }): string => {
    const parts = [`под нагрузкой ${fmtDur(w.workedSec)}`];
    if (w.sets > 0) parts.push(`подходов ${w.sets}`);
    if (w.planPct > 0) parts.push(`план ${Math.round(w.planPct)} %`);
    return parts.join(' · ');
  };

  /** Строка цифр подхода: подходы · среднее · темп · план · за тренировку. */
  const exerciseStats = (st: {
    sets: number; avgSecPerSet: number; planPct: number;
    tempoSecPerRep: number; setsPerSession: number;
    kind: ExKind;
  }): string => {
    const parts = [`подходов ${st.sets}`];
    if (st.kind === 'static') {
      // Статика измеряется удержанием, а не «секундами на повтор».
      if (st.avgSecPerSet > 0) parts.push(`среднее удержание ${fmtDur(Math.round(st.avgSecPerSet))}`);
    } else {
      if (st.avgSecPerSet > 0) parts.push(`среднее ${fmtDur(Math.round(st.avgSecPerSet))}`);
      if (st.tempoSecPerRep > 0) {
        parts.push(`${Math.round(st.tempoSecPerRep)} с ${st.kind === 'steps' ? 'на шаг' : 'на повтор'}`);
      }
    }
    if (st.planPct > 0) parts.push(`${Math.round(st.planPct)} % от плана`);
    if (st.setsPerSession > 0) parts.push(`${Math.round(st.setsPerSession)} за тренировку`);
    return parts.join(' · ');
  };

  /** Отдельная строка факта: сколько повторов сделано против плана. */
  const exerciseReps = (st: {
    repsPlan: number; repsDone: number; repsSets: number; kind: ExKind;
  }): string | null => {
    if (st.kind !== 'dynamic' || st.repsSets <= 0 || st.repsPlan <= 0) return null;
    const done = Math.round(st.repsDone / st.repsSets);
    const plan = Math.round(st.repsPlan / st.repsSets);
    return `Повторы: ${done} из ${plan}`;
  };

  /** Полная строка для выгрузки: статистика + повторы. */
  const exerciseDetail = (st: {
    sets: number; avgSecPerSet: number; planPct: number;
    tempoSecPerRep: number; setsPerSession: number;
    repsPlan: number; repsDone: number; repsSets: number;
    kind: ExKind;
  }): string => {
    const stats = exerciseStats(st);
    const reps = exerciseReps(st);
    return reps ? `${stats} · ${reps}` : stats;
  };

  const exerciseWeight = (st: { weightFirst: number; weightLast: number; weightDeltaPct: number }): string | null => {
    if (st.weightFirst <= 0 || st.weightLast <= 0) return null;
    const delta = Math.abs(st.weightDeltaPct) < 0.5
      ? 'без изменений'
      : `${st.weightDeltaPct > 0 ? '+' : ''}${Math.round(st.weightDeltaPct)} %`;
    return `Вес: ${fmtKg(st.weightFirst)} → ${fmtKg(st.weightLast)} (${delta})`;
  };

  const saveReport = () => {
    if (empty) {
      showToast('За период нет данных — отчёт будет пустым');
      return;
    }
    try {
      const lines: string[] = [];
      lines.push('Анализ тренировок');
      lines.push(formatRange(fromMs, toMs));
      lines.push('');
      lines.push('== Сводка ==');
      lines.push(`Под нагрузкой: ${fmtDur(report.workedSec)}`);
      if (report.totalDurationSec > 0) lines.push(`${sharePct} % от времени тренировок`);
      for (const [label, value] of summaryRows()) lines.push(`${label}: ${value}`);

      if (report.byMuscle.size > 0) {
        lines.push('');
        lines.push('== Объём по мышцам ==');
        for (const m of [...report.byMuscle.values()].sort((a, b) => b.setsPerWeek - a.setsPerWeek)) {
          const deload = m.deloadWeeks > 0 ? ` (разгрузка ${Math.round(m.setsPerWeekDeload)})` : '';
          lines.push(`${m.group} — ${Math.round(m.setsPerWeek)} подх./нед.${deload}`);
        }
      }

      if (plan && planRows.length > 0) {
        lines.push('');
        lines.push('== План vs факт ==');
        const phaseNote = plan.phaseLabel
          ? `«${plan.programName}» · ${plan.phaseLabel} · неделя ${plan.week}`
          : `«${plan.programName}» · неделя ${plan.week}`;
        lines.push(`${phaseNote} · подходов в неделю`);
        for (const row of planRows) {
          lines.push(`${row.group} — план ${row.plan ?? '—'} · факт ${row.fact}`);
        }
      }

      if (report.byExercise.size > 0) {
        lines.push('');
        lines.push('== По упражнениям ==');
        for (const st of report.byExercise.values()) {
          lines.push(`${st.exercise} — ${exerciseDetail(st)}`);
          const weight = exerciseWeight(st);
          if (weight) lines.push(weight);
        }
      }

      const weeks = report.weeks.filter(w => w.workouts > 0 || w.sets > 0);
      if (weeks.length > 0) {
        lines.push('');
        lines.push('== Динамика по неделям ==');
        for (const w of weeks) lines.push(`Неделя с ${dayLabel(w.startMs)} — ${weekBody(w)}`);
      }

      if (report.tips.length > 0) {
        lines.push('');
        lines.push('== Что делать дальше ==');
        for (const t of report.tips) lines.push(`- ${t.title}: ${t.text}`);
      }

      if (report.flags.length > 0) {
        lines.push('');
        lines.push('== Отклонения ==');
        for (const f of report.flags) lines.push(`- ${f.text}`);
      }

      const name = `fitguide_analysis_${activeDays}d.txt`;
      const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      // Safari/iOS отменяет загрузку, если освободить URL сразу.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      showToast(`Отчёт сохранён: ${name}`);
    } catch {
      showToast('Не удалось сохранить отчёт');
    }
  };

  return (
    <div className="pb-6 space-y-2">
      {/* Период: в «Дневнике» диапазон задаёт карточка объёма */}
      {!digest && (
      <Card className="mt-2">
        <div className="text-[15px] font-bold" style={{ color: 'var(--color-text-main)' }}>
          Период
        </div>
        <div className="mt-1 flex gap-1.5">
          {PERIOD_DAYS.map(d => {
            const on = periodDays === d;
            return (
              <button
                key={d}
                onClick={() => setPeriodDays(d)}
                className={`fg-chip ${on ? 'fg-chip-on' : ''}`}
              >
                {d} дней
              </button>
            );
          })}
        </div>
      </Card>
      )}

      {empty && (
        <Hint className="px-8 py-12 text-center text-[15px]">
          Пока нет тренировок за период
        </Hint>
      )}

      {!empty && (
        <>
          {!digest && (
          <Card>
            <div className="text-[15px] font-bold" style={{ color: 'var(--color-text-main)' }}>
              Сводка
            </div>
            <div className="mt-2 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
              Под нагрузкой
            </div>
            <div className="mt-0.5 text-[28px] font-bold" style={{ color: 'var(--p-preset-primary)' }}>
              {fmtDur(report.workedSec)}
            </div>
            {report.totalDurationSec > 0 && (
              <div className="mt-0.5 text-[13px]" style={{ color: 'var(--color-text-secondary)' }}>
                {sharePct} % от времени тренировок
              </div>
            )}
            <div className="mt-2.5 space-y-1">
              {summaryRows().map(([label, value]) => (
                <div key={label} className="flex justify-between text-[14px]">
                  <span style={{ color: 'var(--color-text-secondary)' }}>{label}</span>
                  <span style={{ color: 'var(--color-text-main)', fontWeight: 700 }}>{value}</span>
                </div>
              ))}
            </div>
          </Card>
          )}

          {!digest && report.byMuscle.size > 0 && (
            <Card>
              <div className="text-[15px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                Объём по мышцам
              </div>
              <div className="mt-2 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
                подходов в неделю
              </div>
              <div className="mt-1 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
                {volumeNormNote(profile?.goal)}
              </div>
              {/* Колонки фиксированной ширины: иначе заголовок «осн. недели»
                  шире числа, и grid в каждой строке считает свою ширину —
                  числа съезжают относительно подписей. */}
              <div className="mt-1 grid grid-cols-[1fr_72px_72px] gap-x-2 text-[12px]"
                style={{ color: 'var(--color-text-secondary)' }}>
                <span />
                <span className="text-right">осн. недели</span>
                <span className="text-right">разгрузка</span>
              </div>
              <div className="mt-1 space-y-1">
                {[...report.byMuscle.values()]
                  .sort((a, b) => b.setsPerWeek - a.setsPerWeek)
                  .map(m => (
                    <div key={m.group} className="grid grid-cols-[1fr_72px_72px] gap-x-2 text-[14px]">
                      <span style={{ color: 'var(--color-text-secondary)' }}>{m.group}</span>
                      <span className="text-right" style={{ color: 'var(--color-text-main)', fontWeight: 700 }}>
                        {Math.round(m.setsPerWeek)}
                      </span>
                      <span className="text-right" style={{ color: 'var(--color-text-main)', fontWeight: 700 }}>
                        {m.deloadWeeks > 0 ? Math.round(m.setsPerWeekDeload) : '—'}
                      </span>
                    </div>
                  ))}
              </div>
            </Card>
          )}

          {!digest && plan && planRows.length > 0 && (
            <Card>
              <div className="text-[15px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                План vs факт
              </div>
              <div className="mt-1 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
                {plan.phaseLabel
                  ? `«${plan.programName}» · ${plan.phaseLabel} · неделя ${plan.week}`
                  : `«${plan.programName}» · неделя ${plan.week}`}
                {' · '}подходов в неделю · план — текущая фаза, факт — за выбранный период
              </div>
              <div className="mt-1 grid grid-cols-[1fr_64px_64px] gap-x-2 text-[12px]"
                style={{ color: 'var(--color-text-secondary)' }}>
                <span />
                <span className="text-right">план</span>
                <span className="text-right">факт</span>
              </div>
              <div className="mt-1 space-y-1">
                {planRows.map(row => (
                  <div key={row.group} className="grid grid-cols-[1fr_64px_64px] gap-x-2 text-[14px]">
                    <span style={{ color: 'var(--color-text-secondary)' }}>{row.group}</span>
                    <span className="text-right" style={{ color: 'var(--color-text-main)', fontWeight: 700 }}>
                      {row.plan ?? '—'}
                    </span>
                    <span className="text-right" style={{ color: 'var(--color-text-main)', fontWeight: 700 }}>
                      {row.fact}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {!digest && report.weeks.some(w => w.workouts > 0 || w.sets > 0) && (
            <Card>
              <div className="text-[15px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                Динамика по неделям
              </div>
              <div className="mt-2 space-y-2">
                {report.weeks.map((w, i) => {
                  if (w.workouts === 0 && w.sets === 0) return null;
                  return (
                    <div key={i}>
                      <div className="text-[14px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                        Неделя с {dayLabel(w.startMs)}
                      </div>
                      <div className="text-[13px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
                        {weekBody(w)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {!digest && (
          <Card>
            <button
              type="button"
              onClick={() => setExCollapsed(v => !v)}
              className="w-full min-h-[44px] flex items-center gap-2 text-left active:opacity-90"
            >
              <div className="flex-1 text-[15px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                По упражнениям
              </div>
              <Chevron open={!exCollapsed} />
            </button>
            {!exCollapsed && (
              <>
                {report.sets === 0 && (
                  <p className="mt-1.5 text-[13px]" style={{ color: 'var(--color-text-secondary)' }}>
                    Факты по подходам появятся после тренировок по времени под нагрузкой
                  </p>
                )}
                <div className="mt-2">
                  {[...report.byExercise.values()].map((st, i) => {
                    const reps = exerciseReps(st);
                    const weight = exerciseWeight(st);
                    return (
                      <div key={st.exercise}>
                        {i > 0 && <div className="h-px my-2.5" style={{ background: 'var(--color-outline)' }} />}
                        <div className="text-[14px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                          {st.exercise}
                        </div>
                        <div className="text-[13px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
                          {exerciseStats(st)}
                        </div>
                        {reps && (
                          <div className="text-[13px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
                            {reps}
                          </div>
                        )}
                        {weight && (
                          <div className="text-[13px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
                            {weight}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </Card>
          )}

          {digest && (
            <Card>
              <div className="text-[14px] leading-snug" style={{ color: 'var(--color-text-main)' }}>
                {advice.verdict}
              </div>

              <div className="mt-3 text-[13px] font-bold" style={{ color: 'var(--color-text-secondary)' }}>
                Отклонения
              </div>
              <div className="mt-1 space-y-1">
                {advice.deviations.length === 0 ? (
                  <div className="text-[13px] leading-snug" style={{ color: STATUS_COLORS[2] }}>
                    • Отклонений нет — режим ровный.
                  </div>
                ) : advice.deviations.map((d, i) => (
                  <div key={i} className="text-[13px] leading-snug" style={{
                    color: d.severity === 2 ? STATUS_COLORS[3]
                      : d.severity === 1 ? STATUS_COLORS[1] : 'var(--color-text-secondary)',
                  }}>
                    • {d.text}
                  </div>
                ))}
              </div>

              <div className="mt-3 text-[13px] font-bold" style={{ color: 'var(--color-text-secondary)' }}>
                Что делать
              </div>
              <div className="mt-1 space-y-2">
                {advice.recommendations.map((r, i) => (
                  <div key={i}>
                    <div className="text-[14px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                      {r.title}
                    </div>
                    <div className="pl-[14px] text-[13px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
                      {r.text}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {!digest && report.tips.length > 0 && (
            <Card>
              <button
                type="button"
                onClick={() => setTipsCollapsed(v => !v)}
                className="w-full min-h-[44px] flex items-center gap-2 text-left active:opacity-90"
              >
                <div className="flex-1 text-[15px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                  Что делать дальше
                </div>
                <Chevron open={!tipsCollapsed} />
              </button>
              {!tipsCollapsed && (
                <div className="mt-1.5 space-y-2">
                  {report.tips.map((t, i) => (
                    <div key={i}>
                      <div className="text-[14px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                        — {t.title}
                      </div>
                      <div className="pl-[14px] text-[13px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
                        {t.text}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {!digest && (report.flags.length > 0 || planDeviations.length > 0) && (
            <Card>
              <div className="text-[15px] font-bold" style={{ color: 'var(--color-text-main)' }}>
                Отклонения
              </div>
              <div className="mt-1.5 space-y-1">
                {planDeviations.map((t, i) => (
                  <div key={`plan-${i}`} className="text-[13px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
                    • {t}
                  </div>
                ))}
                {report.flags.map((f, i) => (
                  <div key={i} className="text-[13px] leading-snug" style={{ color: 'var(--color-text-secondary)' }}>
                    • {f.text}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </>
      )}

      {!digest && (
        <PrimaryButton className="mt-4 h-11" onClick={saveReport}>
          Выгрузить отчёт
        </PrimaryButton>
      )}

      {toast && <Toast text={toast} />}
    </div>
  );
}
