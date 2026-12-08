// FitGuide Web — тип снаряда для пиктограмм карточки упражнения.
// 165 строк equipmentType в базе схлопываются в 20 понятных категорий.
// Тот же порядок проверок продублирован в Android (EquipmentKind.java) —
// менять только парой, иначе паритет картинок разъедется.

export type EquipmentKind =
  | 'barbell' | 'dumbbell' | 'machine' | 'cable' | 'bench'
  | 'pullup' | 'dips' | 'bodyweight' | 'band' | 'kettlebell'
  | 'plate' | 'ball' | 'trx' | 'abwheel'
  | 'run' | 'bike' | 'row' | 'rope' | 'cardio' | 'step';

/** Подписи для contentDescription / alt. */
export const EQUIPMENT_LABEL: Record<EquipmentKind, string> = {
  barbell: 'Штанга',
  dumbbell: 'Гантели',
  machine: 'Тренажёр',
  cable: 'Блок',
  bench: 'Скамья',
  pullup: 'Турник',
  dips: 'Брусья',
  bodyweight: 'Свой вес',
  band: 'Резинка',
  kettlebell: 'Гиря',
  plate: 'Блин',
  ball: 'Мяч',
  trx: 'Петли',
  abwheel: 'Ролик',
  run: 'Бег',
  bike: 'Велотренажёр',
  row: 'Гребной тренажёр',
  rope: 'Скакалка',
  cardio: 'Кардио',
  step: 'Степ',
};

const has = (s: string, ...keys: string[]) => keys.some(k => s.includes(k));

/**
 * Категория снаряда по строке equipmentType.
 * Сначала специфичное (скакалка, кабель, кардио), в конце — общий тренажёр:
 * иначе «Велотренажёр» попал бы в «тренажёр», а «кроссовер (два блока)» — туда же.
 */
export function equipmentKind(type: string | undefined | null): EquipmentKind {
  const s = (type || '').toLowerCase();

  if (has(s, 'скакалк')) return 'rope';
  if (has(s, 'роллер') || (has(s, 'ролик') && has(s, 'пресс'))) return 'abwheel';
  if (has(s, 'кроссовер', 'блок', 'трос')) return 'cable';

  if (has(s, 'велотренаж', 'вело')) return 'bike';
  if (has(s, 'гребн')) return 'row';
  if (has(s, 'дорожк', 'улица')) return 'run';
  if (has(s, 'эллипт', 'степпер')) return 'cardio';

  if (has(s, 'штанга', 'ez', 'т-гриф', 'треп-гриф')) return 'barbell';
  if (has(s, 'гиря') && !has(s, 'гантел')) return 'kettlebell';
  if (has(s, 'блин', 'панкерес', 'лямка')) return 'plate';
  if (has(s, 'гантел', 'гир')) return 'dumbbell';
  if (has(s, 'фитбол', 'медбол', 'мяч')) return 'ball';
  if (has(s, 'trx', 'кольца', 'петл')) return 'trx';
  if (has(s, 'эспандер', 'резин')) return 'band';
  if (has(s, 'турник', 'перекладин')) return 'pullup';
  if (has(s, 'брусья', 'паралет', 'высокие упоры')) return 'dips';

  if (has(s, 'смит', 'жим ногами', 'гакк', 'v-squat', 'маятник', 'glute drive',
    'бабочк', 'pec deck', 'гравитрон', 'тренаж', 'станок', 'ground base',
    'dynamax', 'ghd', 'пуловер')) return 'machine';

  if (has(s, 'платформа', 'степ')) return 'step';
  if (has(s, 'скамья', 'римск', 'гиперэкстензия', 'наклонная')) return 'bench';
  if (has(s, 'свой вес', 'не требуется', 'партнёр', 'коврик', 'стена',
    'фиксатор', 'помост', 'пол')) return 'bodyweight';

  return 'machine';
}
