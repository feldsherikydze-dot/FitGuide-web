// FitGuide Web — иллюстрации упражнений «старт/финиш».
//
// Источник — RepDB free tier (exercise-dataset.com, CC-подобная свободная
// лицензия: бесплатно внутри приложения при подписи «Exercise data by RepDB»).
// Картинки уже подготовлены: фон вырезан, 384 px, WebP с альфой.
//
// moves.json: { "ex11": { slug, start, finish } }, finish = null у статических.

import moves from '../data/moves.json';

type MoveArt = { slug: string; start: string; finish: string | null };
const ART = moves as Record<string, MoveArt>;

/** Есть ли у упражнения картинки. Возвращает id упражнения или undefined. */
export function movementArtId(exerciseId?: string): string | undefined {
  if (!exerciseId) return undefined;
  return ART[exerciseId] ? exerciseId : undefined;
}

export function movementArt(id?: string): MoveArt | undefined {
  if (!id) return undefined;
  return ART[id];
}
