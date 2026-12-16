// «Рекомендации» — короткий разбор тренировок для дневника.
//
// Сначала факт: сколько тренировок и подходов, как отработан план. Потом
// отклонения с цифрами, потом — что делать. Каждая рекомендация привязана
// к своему отклонению, поэтому «делай больше» без числа и причины здесь не
// появляется. Правила осторожные: мало данных — так и говорим.
//
// Порт TrainingAdvice.java: Android и веб должны давать одинаковый вывод.

import type { Flag, Report } from './workAnalysis';
import type { VolumeRow } from './volume';

export interface Deviation {
  text: string;
  /** 0 — заметка, 1 — предупреждение, 2 — ошибка. */
  severity: 0 | 1 | 2;
}

export interface Recommendation {
  title: string;
  text: string;
}

export interface Advice {
  verdict: string;
  noDeviations: boolean;
  deviations: Deviation[];
  recommendations: Recommendation[];
}

interface Finding {
  priority: number;
  severity: 0 | 1 | 2;
  dev: string | null;
  recTitle: string | null;
  recText: string;
}

interface VolIssue {
  group: string;
  fact: number;
  target: number;
  diff: number;
}

function workoutWord(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'тренировка';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'тренировки';
  return 'тренировок';
}

function setWord(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'подход';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'подхода';
  return 'подходов';
}

function daysWord(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'день';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'дня';
  return 'дней';
}

function groupWord(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'группы';
  return 'групп';
}

function groupNoun(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'группа';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'группы';
  return 'групп';
}

function joinTop(names: string[], limit: number, unit = ''): string {
  const n = Math.min(names.length, limit);
  let out = '';
  for (let i = 0; i < n; i++) {
    if (i > 0) out += names.length <= limit && i === n - 1 ? ' и ' : ', ';
    out += names[i];
  }
  const rest = names.length - limit;
  if (rest > 0) {
    out += ` и ещё ${rest}`;
    if (unit) out += ` ${unit}`;
  }
  return out;
}

const lower = (names: string[]) => names.map(n => n.toLowerCase());

function fmtWeight(kg: number): string {
  return `${Math.round(kg * 10) / 10} кг`;
}

function volumeAction(sets: number): string {
  if (sets <= 4) return 'одно упражнение 3–4×10–12.';
  if (sets <= 8) return 'два упражнения по 3–4 подхода.';
  return '3 упражнения по 3–4 подхода, прибавку растяни на 2–3 недели.';
}

/** Подходов в неделю: подходы делим на число недель периода (avgWeeks). */
function factWeekly(report: Report, group: string, avgWeeks: number): number {
  const ms = report.byMuscle.get(group);
  if (!ms) return 0;
  return Math.round(ms.sets / Math.max(0.01, avgWeeks));
}

/**
 * Один недобор или перебор — конкретная строка. Если групп несколько, не
 * растягиваем карточку на девять одинаковых советов: общий вывод и три
 * главные группы, остальные — числом.
 */
function addVolumeFindings(
  out: Finding[], under: VolIssue[], over: VolIssue[], covered: Set<string>,
): void {
  if (under.length) {
    under.sort((a, b) => b.diff - a.diff);
    const names = under.map(v => v.group);
    const withNumbers = under.map(v => `${v.group} (${v.fact} из ${v.target})`);
    const total = under.reduce((s, v) => s + v.diff, 0);
    under.forEach(v => covered.add(v.group));
    if (under.length === 1) {
      const v = under[0];
      out.push({
        priority: 20, severity: 1,
        dev: `${v.group}: ${v.fact} из ${v.target} подходов в неделю — план недобран.`,
        recTitle: `${v.group}: добавь ${v.diff} ${setWord(v.diff)}`,
        recText: `Сейчас ${v.fact} при плане ${v.target}. Добавь ${v.diff} ${setWord(v.diff)} `
          + `за неделю: ${volumeAction(v.diff)}`,
      });
    } else {
      out.push({
        priority: 20, severity: 1,
        dev: `Недобор объёма у ${under.length} ${groupWord(under.length)}: `
          + `${joinTop(withNumbers, 3, groupNoun(under.length - 3))}.`,
        recTitle: `Добавь объём: ${lower(names).slice(0, 2).join(', ')}`,
        recText: `Не хватает ${total} ${setWord(total)} в неделю. Начни с групп: `
          + `${lower(names).slice(0, 3).join(', ')}. По 2–3 подхода на группу; прибавку растяни `
          + 'на 2–3 недели, чтобы не утонуть в усталости.',
      });
    }
  }
  if (over.length) {
    over.sort((a, b) => b.diff - a.diff);
    const names = over.map(v => v.group);
    const total = over.reduce((s, v) => s + v.diff, 0);
    over.forEach(v => covered.add(v.group));
    if (over.length === 1) {
      const v = over[0];
      out.push({
        priority: 30, severity: 1,
        dev: `${v.group}: ${v.fact} из ${v.target} — больше плана.`,
        recTitle: `${v.group}: убери ${v.diff} ${setWord(v.diff)}`,
        recText: `Перебор на ${v.diff} ${setWord(v.diff)}. Убери их или разнеси группу `
          + 'по разным дням — иначе восстановление просядет.',
      });
    } else {
      out.push({
        priority: 30, severity: 1,
        dev: `Перебор объёма у ${over.length} ${groupWord(over.length)}: `
          + `${joinTop(names, 3, groupNoun(over.length - 3))}.`,
        recTitle: `Сократи объём: ${lower(names).slice(0, 2).join(', ')}`,
        recText: `Лишних ${total} ${setWord(total)} в неделю. Убери по 1–2 подхода с групп: `
          + `${lower(names).slice(0, 3).join(', ')}. Следи за сном и самочувствием.`,
      });
    }
  }
}

/**
 * @param report     разбор WorkAnalysis за выбранный диапазон
 * @param volumeRows объём по мышцам (для случая без плана)
 * @param planVolume недельный план активной программы: Map или массив пар
 * @param planDaysWeek плановых тренировок в неделю (0 — неизвестно)
 * @param days       выбранный диапазон (дней — для подписей и порогов)
 * @param avgWeeks   недель для приведения объёма к недельному (не задано — days/7)
 */
export function buildAdvice(
  report: Report | null,
  volumeRows: VolumeRow[] | null | undefined,
  planVolume: Iterable<[string, number]> | null | undefined,
  planDaysWeek: number,
  days: number,
  avgWeeksOpt?: number,
): Advice {
  const out: Advice = { verdict: '', noDeviations: false, deviations: [], recommendations: [] };
  if (!report) {
    out.verdict = 'Данных пока нет.';
    out.deviations.push({ text: 'Нет разбора тренировок за этот период.', severity: 0 });
    out.recommendations.push({
      title: 'Начни с тренировки',
      text: 'После первой записи появятся подходы, объём и первые выводы.',
    });
    return out;
  }

  const span = Math.max(1, days);
  const weeks = Math.max(1, span / 7);
  // Неделя — как есть (1), месяц — дни/7, всё время — недели с тренировками.
  const avgWeeks = avgWeeksOpt && avgWeeksOpt > 0 ? avgWeeksOpt : span / 7;
  const timedPct = report.sets > 0
    ? Math.round((100 * (report.timedSets || 0)) / report.sets) : 0;
  const timeEnough = timedPct >= 40 && (report.timedSets || 0) >= 3;

  if (report.workouts === 0) {
    out.verdict = `За ${span} ${daysWord(span)} тренировок нет — анализировать нечего.`;
    out.deviations.push({ text: 'Нет тренировок за выбранный период.', severity: 0 });
    out.recommendations.push({
      title: 'Проведи первую тренировку',
      text: 'Отметь её в дневнике — после неё появятся подходы и объём.',
    });
    return out;
  }
  if (report.workouts < 2 || report.sets < 6) {
    out.verdict = `${report.workouts} ${workoutWord(report.workouts)} за ${span} `
      + `${daysWord(span)} · ${report.sets} ${setWord(report.sets)}. `
      + 'Данных мало: нужно хотя бы 3 тренировки и 6 подходов.';
    out.deviations.push({
      text: 'Пока мало данных для выводов по объёму и темпу.', severity: 0,
    });
    if (timeEnough && (report.planTimedSets || 0) >= 2 && report.planPct > 0) {
      out.recommendations.push(planPctRecommendation(report));
    }
    out.recommendations.push({
      title: 'Дай данным накопиться',
      text: 'Проведи ещё 1–2 тренировки в этом диапазоне — тогда покажу отклонения '
        + 'по объёму, темпу и восстановлению.',
    });
    return out;
  }

  const findings: Finding[] = [];
  const coveredGroups = new Set<string>();

  // --- регулярность ---------------------------------------------------------
  if (planDaysWeek > 0 && span >= 14) {
    const expected = planDaysWeek * weeks;
    if (report.workouts < expected * 0.6) {
      const need = Math.max(1, Math.round(expected));
      findings.push({
        priority: 10, severity: 1,
        dev: `${report.workouts} из ~${need} плановых тренировок за ${span} ${daysWord(span)} — пропуски.`,
        recTitle: 'Верни регулярность',
        recText: `План — ${planDaysWeek} ${workoutWord(planDaysWeek)} в неделю. Пропущенный `
          + 'день переноси на реальный слот, а не сдвигай очередь вперёд.',
      });
    }
  } else if (span >= 14 && (report.workouts * 7) / span < 1.5) {
    findings.push({
      priority: 15, severity: 1,
      dev: `${report.workouts} ${workoutWord(report.workouts)} за ${span} ${daysWord(span)} — меньше 2 в неделю.`,
      recTitle: 'Добавь тренировку в неделю',
      recText: 'Для прогресса нужны 2–3 тренировки в неделю. Начни с ближайшего '
        + 'свободного дня, не догоняй всё за один раз.',
    });
  }

  // --- объём: план или нормы ------------------------------------------------
  const planEntries = planVolume ? Array.from(planVolume) : [];
  if (planEntries.length) {
    const under: VolIssue[] = [];
    const over: VolIssue[] = [];
    for (const [group, plannedRaw] of planEntries) {
      const planned = plannedRaw || 0;
      if (planned <= 0) continue;
      const fact = factWeekly(report, group, avgWeeks);
      const underNeed = Math.max(2, Math.round(planned * 0.25));
      const overNeed = Math.max(3, Math.round(planned * 0.4));
      if (fact - planned <= -underNeed) {
        under.push({ group, fact, target: planned, diff: planned - fact });
      } else if (fact - planned >= overNeed) {
        over.push({ group, fact, target: planned, diff: fact - planned });
      }
    }
    addVolumeFindings(findings, under, over, coveredGroups);
  } else if (volumeRows) {
    const under: VolIssue[] = [];
    const over: VolIssue[] = [];
    for (const row of volumeRows) {
      if (!row || !row.max) continue;
      const weekly = row.sets;
      if (weekly < row.min) {
        under.push({ group: row.name, fact: weekly, target: row.min, diff: row.min - weekly });
      } else if (weekly > row.max) {
        over.push({ group: row.name, fact: weekly, target: row.max, diff: weekly - row.max });
      }
    }
    addVolumeFindings(findings, under, over, coveredGroups);
  }

  // --- время под нагрузкой ---------------------------------------------------
  if (timeEnough && report.totalDurationSec > 0 && report.workedSec > 0) {
    const share = Math.round(report.workSharePct);
    if (share < 25) {
      findings.push({
        priority: 25, severity: 1,
        dev: `Под нагрузкой ${share}% времени тренировок — отдых занимает больше, чем работа.`,
        recTitle: 'Сократи отдых',
        recText: 'Цель — 30–40% времени под нагрузкой. Между подходами 60–90 с, '
          + 'между упражнениями 2–3 мин.',
      });
    } else if (share > 60) {
      findings.push({
        priority: 55, severity: 0,
        dev: `Под нагрузкой ${share}% времени — очень плотно.`,
        recTitle: 'Оставь запас',
        recText: 'Держи 1–2 повтора в запасе и следи за техникой: плотность не '
          + 'должна превращаться в работу на отказ в каждом подходе.',
      });
    }
  }

  // --- отработка плана по времени -------------------------------------------
  if (timeEnough && (report.planTimedSets || 0) >= 3 && report.planPct > 0) {
    const pct = Math.round(report.planPct);
    if (pct < 80) {
      findings.push({
        priority: 45, severity: 1,
        dev: `Подходы короче плана: ${pct}% от планового времени.`,
        recTitle: 'Добавь вес или повтор',
        recText: 'Подход заканчивается раньше плана. Добавь 1–2 повтора или 2,5 кг, '
          + 'чтобы подойти к рабочему диапазону.',
      });
    } else if (pct > 120) {
      findings.push({
        priority: 45, severity: 1,
        dev: `Подходы длиннее плана: ${pct}% от планового времени.`,
        recTitle: 'Сократи подход',
        recText: 'Снизь вес на 5% или ускорь темп — ориентир 30–45 секунд на подход.',
      });
    }
  }

  // --- техника из флагов -----------------------------------------------------
  let flagCount = 0;
  for (const f of (report.flags || []) as Flag[]) {
    if (!f || !f.text || f.code === 'under') continue;
    let recTitle: string;
    let recText: string;
    switch (f.code || '') {
      case 'long':
        recTitle = 'Сократи длинный подход';
        recText = 'Снизь вес на 5% или сократи подход: держи 30–45 секунд работы, '
          + 'а не добивай усталость.';
        break;
      case 'short':
        recTitle = 'Добавь времени под нагрузкой';
        recText = 'Подход слишком короткий: добавь 1–2 повтора или немного веса, '
          + 'чтобы подход длился ближе к плану.';
        break;
      case 'fast':
        recTitle = 'Замедли темп';
        recText = 'Не гонись за скоростью: 2–3 секунды на опускание и контроль '
          + 'в нижней точке дают больше, чем рывок.';
        break;
      case 'over':
        recTitle = 'Вернись к плану';
        recText = 'Подходы регулярно дольше плана — это копит усталость. Держи '
          + 'плановое время и меняй вес.';
        break;
      default:
        recTitle = 'Поправь технику';
        recText = 'Следи за темпом и оставляй 1–2 повтора в запасе.';
    }
    findings.push({ priority: 40, severity: 1, dev: f.text, recTitle, recText });
    if (++flagCount >= 2) break;
  }

  // --- прогресс по упражнениям ----------------------------------------------
  const exercises = Array.from(report.byExercise.values()).sort((a, b) => b.sets - a.sets);
  let progressCount = 0;
  for (const st of exercises) {
    if (!st || st.sets < 6 || st.weightLast <= 0 || st.weightFirst <= 0) continue;
    if (st.weightDeltaPct <= -5) {
      findings.push({
        priority: 30, severity: 1,
        dev: `${st.exercise}: вес снизился ${fmtWeight(st.weightFirst)} → `
          + `${fmtWeight(st.weightLast)} (${Math.round(st.weightDeltaPct)}%).`,
        recTitle: `${st.exercise}: верни вес`,
        recText: 'Если снижение не запланировано, верни прежний вес и добавь подход. '
          + 'Резкое падение веса чаще говорит о недосыпе или отдыхе.',
      });
      if (++progressCount >= 2) break;
    } else if (Math.abs(st.weightDeltaPct) < 2.5 && span >= 21 && st.sets >= 8
      && st.feelHard > st.feelEasy) {
      findings.push({
        priority: 45, severity: 1,
        dev: `${st.exercise}: вес стоит ${span} ${daysWord(span)}, чаще «до отказа».`,
        recTitle: `${st.exercise}: разгрузи`,
        recText: 'Убери 1 подход на 1–2 недели. Когда вес и повторы вернутся, '
          + 'добавь его обратно — так прогресс пойдёт без ямы.',
      });
      if (++progressCount >= 2) break;
    } else if (st.weightDeltaPct >= 2.5 && st.repsSets >= 3 && st.repsPlan > 0
      && st.repsDone * 100 < st.repsPlan * 90) {
      const planAvg = st.repsPlan / st.repsSets;
      const doneAvg = st.repsDone / st.repsSets;
      findings.push({
        priority: 50, severity: 0,
        dev: `${st.exercise}: вес вырос на ${Math.round(st.weightDeltaPct)}%, `
          + `повторы просели (${Math.round(doneAvg)} из ${Math.round(planAvg)}).`,
        recTitle: `${st.exercise}: закрепи вес`,
        recText: 'Это ожидаемо после прибавки. Подержи вес 1–2 недели, пока '
          + 'повторы не вернутся к плану.',
      });
      if (++progressCount >= 2) break;
    }
  }

  // --- самочувствие ----------------------------------------------------------
  let feelCount = 0;
  for (const st of exercises) {
    if (!st) continue;
    const marks = st.feelOk + st.feelEasy + st.feelHard;
    if (marks < 3) continue;
    if (st.feelHard * 2 > marks && st.feelHard > st.feelEasy) {
      findings.push({
        priority: 35, severity: 1,
        dev: `${st.exercise}: ${st.feelHard} из ${marks} подходов — «до отказа».`,
        recTitle: `${st.exercise}: снизь вес`,
        recText: 'Снизь рабочий вес на 5% и оставляй 1–2 повтора в запасе — '
          + 'качество подходов важнее их количества.',
      });
      if (++feelCount >= 2) break;
    }
  }
  if (feelCount === 0) {
    for (const st of exercises) {
      if (!st) continue;
      const marks = st.feelOk + st.feelEasy + st.feelHard;
      if (marks >= 3 && st.feelEasy * 2 > marks && st.feelEasy > st.feelHard
        && st.weightLast > 0) {
        findings.push({
          priority: 70, severity: 0, dev: null,
          recTitle: `${st.exercise}: можно тяжелее`,
          recText: 'Чаще «легко». Добавь 2,5 кг или 1 повтор — рабочий вес перестал '
            + 'давать стимул.',
        });
        break;
      }
    }
  }

  // --- данных по времени мало ------------------------------------------------
  if (!timeEnough && report.sets >= 6) {
    findings.push({
      priority: 95, severity: 0, dev: null,
      recTitle: 'Отмечай время подхода',
      recText: `Таймер заполнен у ${report.timedSets || 0} из ${report.sets} подходов. `
        + 'Без него не видно темпа, отдыха и реальной доли работы — анализ будет точнее.',
    });
  }

  // --- сборка ----------------------------------------------------------------
  findings.sort((a, b) => (b.severity - a.severity) || (a.priority - b.priority));

  const devSeen = new Set<string>();
  for (const f of findings) {
    if (f.dev && !devSeen.has(f.dev) && out.deviations.length < 4) {
      devSeen.add(f.dev);
      out.deviations.push({ text: f.dev, severity: f.severity });
    }
  }
  const recSeen = new Set<string>();
  for (const f of findings) {
    if (f.recTitle && !recSeen.has(f.recTitle) && out.recommendations.length < 4) {
      recSeen.add(f.recTitle);
      out.recommendations.push({ title: f.recTitle, text: f.recText });
    }
  }
  if (!out.recommendations.length) {
    out.recommendations.push({
      title: 'Держи текущий режим',
      text: 'Объём, темп и восстановление в рабочем диапазоне. Меняй один параметр '
        + 'за раз — вес, подходы или отдых.',
    });
  }

  out.noDeviations = out.deviations.length === 0;
  out.verdict = buildVerdict(report, planEntries, volumeRows, span, timedPct, timeEnough, avgWeeks);
  return out;
}

function planPctRecommendation(report: Report): Recommendation {
  const pct = Math.round(report.planPct);
  if (pct < 80) {
    return {
      title: 'Добавь вес или повтор',
      text: `Подходы короче плана (${pct}%). Добавь 1–2 повтора или 2,5 кг.`,
    };
  }
  return {
    title: 'Сократи подход',
    text: `Подходы длиннее плана (${pct}%). Снизь вес на 5% или ускорь темп.`,
  };
}

function buildVerdict(
  r: Report,
  planEntries: [string, number][],
  volumeRows: VolumeRow[] | null | undefined,
  span: number,
  timedPct: number,
  timeEnough: boolean,
  avgWeeks: number,
): string {
  let s = `${r.workouts} ${workoutWord(r.workouts)} за ${span} ${daysWord(span)} · `
    + `${r.sets} ${setWord(r.sets)}`;
  if (timeEnough && (r.planTimedSets || 0) >= 3 && r.planPct > 0) {
    s += ` · план по времени ${Math.round(r.planPct)}%`;
  }
  s += '. ';

  let main: string | null = null;
  if (planEntries.length) {
    const under: string[] = [];
    for (const [group, plannedRaw] of planEntries) {
      const planned = plannedRaw || 0;
      if (planned <= 0) continue;
      const fact = factWeekly(r, group, avgWeeks);
      if (fact - planned <= -Math.max(2, Math.round(planned * 0.25))) under.push(group);
    }
    if (under.length) {
      main = `недобор объёма у ${under.length} ${groupWord(under.length)}`;
      if (under.length <= 3) main += ': ' + joinTop(lower(under), 3);
    }
  } else if (volumeRows && volumeRows.length) {
    let low = 0;
    let high = 0;
    for (const row of volumeRows) {
      if (!row || !row.max) continue;
      const weekly = row.sets;
      if (weekly < row.min) low++;
      else if (weekly > row.max) high++;
    }
    if (low > 0) main = `мало объёма у ${low} ${groupWord(low)}`;
    else if (high > 0) main = `перебор объёма у ${high} ${groupWord(high)}`;
  }
  if (main == null && timeEnough && r.totalDurationSec > 0 && r.workedSec > 0
    && r.workSharePct < 25) {
    main = 'мало времени под нагрузкой';
  }
  if (main == null && timeEnough && (r.planTimedSets || 0) >= 3 && r.planPct > 0
    && (r.planPct < 80 || r.planPct > 120)) {
    main = r.planPct < 80 ? 'подходы короче плана' : 'подходы длиннее плана';
  }
  if (main == null && timedPct < 40 && r.sets >= 6) {
    main = 'мало данных по времени подходов';
  }
  s += main == null ? 'Отклонений нет — режим ровный.' : `Главное — ${main}.`;
  return s;
}
