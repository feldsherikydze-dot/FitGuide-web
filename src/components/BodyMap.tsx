// FitGuide Web — карта тела для итога тренировки и журнала.
//
// Две фигуры (спереди/сзади) как в Android BodyMapView: тело приглушённое,
// основная нагрузка — акцентом с подсветкой, вспомогательная — тем же
// акцентом сильно бледнее. Ключи групп совпадают с muscleGroups[].icon.
//
// В журнале передаются уровни проработки (1 мало, 2 средне, 3 много):
// основные группы красятся светофором, как LEVEL_LOW/MID/HIGH в Android.

import { MUSCLE_BODY_BACK, MUSCLE_BODY_FRONT, MUSCLE_FIT, MUSCLE_VIEW, type MuscleView } from '../data/muscleIcons';
import { readableOn, slotColor } from '../core/palette';

const VIEWBOX: Record<MuscleView, string> = { front: '0 0 35 93', back: '37 0 35 93' };

/** Светофор проработки: фиксированные цвета, читаемые на любой палитре. */
const LEVEL_COLORS: Record<number, string> = {
  1: '#F5B301', // жёлтый — меньше объёма
  2: '#22C55E', // зелёный — средне
  3: '#E5484D', // красный — больше всего
};

function pathsFor(view: MuscleView, icons: string[]): string[] {
  const out: string[] = [];
  for (const icon of icons) {
    if ((MUSCLE_VIEW[icon] || 'front') !== view) continue;
    for (const d of MUSCLE_FIT[icon] || []) out.push(d);
  }
  return out;
}

function Figure({ view, primary, secondary, levels, height, accent }: {
  view: MuscleView;
  primary: string[];
  secondary: string[];
  levels?: Record<string, number>;
  height: number;
  accent: string;
}) {
  const body = view === 'front' ? MUSCLE_BODY_FRONT : MUSCLE_BODY_BACK;
  const width = Math.round((height * 35) / 93);

  return (
    <svg
      viewBox={VIEWBOX[view]}
      width={width}
      height={height}
      aria-hidden="true"
      focusable="false"
      style={{ overflow: 'visible' }}
    >
      <g
        fill="var(--color-text-secondary)"
        fillOpacity={0.28}
        stroke="var(--color-text-secondary)"
        strokeOpacity={0.34}
        strokeWidth={0.12}
        strokeLinejoin="round"
      >
        {body.map((d, i) => <path key={`b${i}`} d={d} />)}
      </g>
      {secondary.map(icon => pathsFor(view, [icon]).map((d, i) => (
        <path
          key={`s-${icon}-${i}`}
          d={d}
          fill={accent}
          fillOpacity={0.3}
          style={{ filter: `drop-shadow(0 0 1.5px ${accent})` }}
        />
      )))}
      {primary.map(icon => {
        // Уровень задан — цвет светофора; иначе обычный акцент палитры.
        const level = levels?.[icon];
        const color = (level && LEVEL_COLORS[level]) || accent;
        return pathsFor(view, [icon]).map((d, i) => (
          <path
            key={`p-${icon}-${i}`}
            d={d}
            fill={color}
            style={{ filter: `drop-shadow(0 0 2.5px ${color})` }}
          />
        ));
      })}
    </svg>
  );
}

/** Карта спереди и сзади. Пустые наборы — просто силуэты. */
export function BodyMap({ primary, secondary, levels, height = 180 }: {
  primary: string[];
  secondary: string[];
  /** Уровень проработки по ключу иконки: 1 жёлтый, 2 зелёный, 3 красный. */
  levels?: Record<string, number>;
  height?: number;
}) {
  // Акцент, читаемый на заливке карточки: в светлой теме лаймовый (C) на
  // белом почти исчезал — Android для этого делает readableOn(circle, labels).
  const accent = readableOn(slotColor('circleIcons'), slotColor('labelsButtons'), 3);
  return (
    <div className="flex justify-center items-start gap-4 mt-1.5">
      <Figure view="front" primary={primary} secondary={secondary} levels={levels} height={height} accent={accent} />
      <Figure view="back" primary={primary} secondary={secondary} levels={levels} height={height} accent={accent} />
    </div>
  );
}
