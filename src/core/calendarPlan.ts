// Планы тренировок по дням календаря («Дневник» → «Календарь»).
// Журнал отвечает на «что сделано», планы — на «что запланировано».
// Хранение — как обычные настройки (localStorage), попадает в бэкап.

import { getJSON, setJSON } from './storage';
import { newId } from './ids';

const KEY = 'calendar_plans';

export interface CalendarPlan {
  id: string;
  /** yyyy-MM-dd */
  date: string;
  title: string;
  /** HH:mm; пусто — без времени. */
  time?: string;
  /** За сколько минут напомнить. */
  remindMin?: number;
  done?: boolean;
  /** Уведомление уже показано (на веб-версии). */
  reminded?: boolean;
}

export function loadPlans(): CalendarPlan[] {
  const raw = getJSON<CalendarPlan[]>(KEY, []);
  return Array.isArray(raw) ? raw.filter(p => p && p.id && p.date && p.title) : [];
}

export function savePlans(list: CalendarPlan[]): void {
  setJSON(KEY, list);
}

export function plansOn(date: string): CalendarPlan[] {
  return loadPlans().filter(p => p.date === date);
}

export function addPlan(p: Omit<CalendarPlan, 'id'>): CalendarPlan {
  const plan: CalendarPlan = { ...p, id: newId() };
  savePlans([...loadPlans(), plan]);
  return plan;
}

export function updatePlan(plan: CalendarPlan): void {
  savePlans(loadPlans().map(p => (p.id === plan.id ? plan : p)));
}

export function removePlan(id: string): void {
  savePlans(loadPlans().filter(p => p.id !== id));
}

/** Локальная дата в yyyy-MM-dd — как PlanStore.dateKey в APK. */
export function planDateKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Момент напоминания (план − remindMin), null — времени нет. */
export function planRemindAt(p: CalendarPlan): number | null {
  if (!p.time) return null;
  const [y, m, d] = p.date.split('-').map(Number);
  const [h, min] = p.time.split(':').map(Number);
  if (!y || !m || !d || Number.isNaN(h) || Number.isNaN(min)) return null;
  return new Date(y, m - 1, d, h, min, 0, 0).getTime() - (p.remindMin ?? 30) * 60_000;
}
