// FitGuide Web — карта тела для итога тренировки.
//
// Две фигуры (спереди/сзади) как в Android BodyMapView: тело приглушённое,
// основная нагрузка — акцентом с подсветкой, вспомогательная — тем же
// акцентом сильно бледнее. Ключи групп совпадают с muscleGroups[].icon.

import { MUSCLE_BODY_BACK, MUSCLE_BODY_FRONT, MUSCLE_FIT, MUSCLE_VIEW, type MuscleView } from '../data/muscleIcons';

const VIEWBOX: Record<MuscleView, string> = { front: '0 0 35 93', back: '37 0 35 93' };

function pathsFor(view: MuscleView, icons: string[]): string[] {
  const out: string[] = [];
  for (const icon of icons) {
    if ((MUSCLE_VIEW[icon] || 'front') !== view) continue;
    for (const d of MUSCLE_FIT[icon] || []) out.push(d);
  }
  return out;
}

function Figure({ view, primary, secondary, height }: {
  view: MuscleView;
  primary: string[];
  secondary: string[];
  height: number;
}) {
  const body = view === 'front' ? MUSCLE_BODY_FRONT : MUSCLE_BODY_BACK;
  const main = pathsFor(view, primary);
  const extra = pathsFor(view, secondary);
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
      <g
        fill="var(--p-circle)"
        fillOpacity={0.3}
        style={{ filter: 'drop-shadow(0 0 1.5px var(--p-circle))' }}
      >
        {extra.map((d, i) => <path key={`s${i}`} d={d} />)}
      </g>
      <g
        fill="var(--p-circle)"
        style={{ filter: 'drop-shadow(0 0 2.5px var(--p-circle))' }}
      >
        {main.map((d, i) => <path key={`p${i}`} d={d} />)}
      </g>
    </svg>
  );
}

/** Карта спереди и сзади. Пустые наборы — просто силуэты. */
export function BodyMap({ primary, secondary, height = 180 }: {
  primary: string[];
  secondary: string[];
  height?: number;
}) {
  return (
    <div className="flex justify-center items-start gap-4 mt-1.5">
      <Figure view="front" primary={primary} secondary={secondary} height={height} />
      <Figure view="back" primary={primary} secondary={secondary} height={height} />
    </div>
  );
}
