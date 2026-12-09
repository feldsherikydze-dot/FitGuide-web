// FitGuide Web — иллюстрации упражнений «старт/финиш».
//
// Источник — RepDB free tier (exercise-dataset.com, CC-подобная свободная
// лицензия: бесплатно внутри приложения при подписи «Exercise data by RepDB»).
// Картинки уже подготовлены: фон вырезан, 384 px, WebP с альфой.
//
// moves.json: { "ex11": { slug, start, finish } }, finish = null у статических.

import moves from '../data/moves.json';

type MoveArt = { slug: string; start: string; finish: string | null };

// Пути в moves.json записаны от корня сайта ('/moves/...'). На GitHub Pages
// приложение живёт в подпапке (/FitGuide-web/), поэтому абсолютный путь
// уводит на корень домена и даёт 404 — картинки выглядели «поломанными».
// Резолвим через BASE_URL, как exercises.json и звуки: base './'.
const BASE = import.meta.env.BASE_URL || './';

function assetUrl(path: string): string {
  if (/^(?:https?:|data:|blob:)/i.test(path)) return path;
  return BASE + path.replace(/^\.?\//, '');
}

const ART: Record<string, MoveArt> = Object.fromEntries(
  Object.entries(moves as Record<string, MoveArt>).map(([id, art]) => [
    id,
    {
      ...art,
      start: assetUrl(art.start),
      finish: art.finish ? assetUrl(art.finish) : null,
    },
  ]),
);

/** Есть ли у упражнения картинки. Возвращает id упражнения или undefined. */
export function movementArtId(exerciseId?: string): string | undefined {
  if (!exerciseId) return undefined;
  return ART[exerciseId] ? exerciseId : undefined;
}

export function movementArt(id?: string): MoveArt | undefined {
  if (!id) return undefined;
  return ART[id];
}
