// Напоминания о планах тренировок в веб-версии: Notification API вместо
// AlarmManager. Пока вкладка открыта, раз в полминуты проверяем, чей час
// подошёл, и показываем уведомление один раз (флаг reminded в плане).

import { loadPlans, planRemindAt, savePlans } from './calendarPlan';

const ASKED_KEY = 'plan_notify_asked';

export function planNotificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

/** Спрашиваем разрешение один раз, при первом плане со временем. */
export async function askPlanPermission(): Promise<boolean> {
  if (!planNotificationsSupported()) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  if (localStorage.getItem(ASKED_KEY)) return false;
  localStorage.setItem(ASKED_KEY, '1');
  try {
    const res = await Notification.requestPermission();
    return res === 'granted';
  } catch {
    return false;
  }
}

/** Показать уведомления по планам, чей срок напоминания наступил. */
export function checkPlanReminders(now = Date.now()): number {
  if (!planNotificationsSupported() || Notification.permission !== 'granted') return 0;
  const plans = loadPlans();
  let shown = 0;
  let dirty = false;
  for (const p of plans) {
    if (p.done || p.reminded) continue;
    const at = planRemindAt(p);
    if (at === null) continue;
    // Пропущенное больше чем на 6 часов не догоняем — иначе после отпуска
    // прилетит пачка старых напоминаний.
    if (at > now || now - at > 6 * 3600_000) continue;
    try {
      new Notification(p.time ? `Тренировка в ${p.time}` : 'Тренировка по плану', {
        body: p.title,
        tag: `plan-${p.id}`,
      });
      p.reminded = true;
      dirty = true;
      shown++;
    } catch {
      // Браузер без поддержки конструктора (Android Chrome) — молча выходим.
      return shown;
    }
  }
  if (dirty) savePlans(plans);
  return shown;
}
