// FitGuide Web — фильтр упражнений внутри атласа.
//
// На вкладке «Упражнения» карточки мышцы нужен такой же отбор, как в «Базе
// упражнений»: пучок (подгруппа), тип и поиск по названию. Правила не
// дублируем по экранам — здесь один источник, его же проверяет
// scripts/anatomy-filter.mjs.
//
// Особенность базы: у части упражнений подгруппа не заполнена. Такие
// упражнения не прячутся при выборе пучка — иначе половина списка молча
// исчезла бы (то же правило в MuscleGroupActivity).

import type { Exercise } from '../data/types';

export interface AnatomyFilterState {
  /** Строка поиска по названию и целевой мышце. */
  query?: string;
  /** id пучка (подгруппы группы), '' — все. */
  subgroup?: string;
  /** 'basic' | 'isolation' | '' — как в «Базе упражнений». */
  type?: string;
}

function isBasic(ex: Exercise): boolean {
  const t = (ex.type || '').toLowerCase();
  return t === 'basic' || t.includes('базов');
}

function isIsolation(ex: Exercise): boolean {
  const t = (ex.type || '').toLowerCase();
  return t.includes('изолир');
}

export function filterAnatomyExercises(
  list: Exercise[],
  state: AnatomyFilterState = {},
): Exercise[] {
  const q = (state.query || '').trim().toLowerCase();
  const subgroup = state.subgroup || '';
  const type = state.type || '';

  return (list || []).filter(ex => {
    if (!ex) return false;

    if (type === 'basic' && !isBasic(ex)) return false;
    if (type === 'isolation' && !isIsolation(ex)) return false;

    if (subgroup) {
      const own = ex.subgroup || '';
      // Пустая подгруппа — упражнение не привязано к пучку, оставляем.
      if (own && own !== subgroup) return false;
    }

    if (q) {
      const hay = `${ex.name || ''} ${ex.target || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });
}
