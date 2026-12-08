// Пиктограммы снарядов для карточки упражнения и окна тренировки.
// Один стиль на обе платформы: 24×24, обводка 1.8, круглые концы.
// Данные — src/data/equipmentIcons.json; из него же генерируются
// Android-векторы res/drawable/ic_equip_*.xml (tools/gen-equipment-icons.mjs).

import type { CSSProperties } from 'react';
import icons from '../data/equipmentIcons.json';
import { EQUIPMENT_LABEL, type EquipmentKind } from '../core/equipment';

type Shape = { d: string; fill?: boolean; w?: number };
const SHAPES = icons as Record<string, Shape[]>;

export function EquipmentIcon({ name, size = 24, className, style }: {
  name: EquipmentKind | string;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const shapes = SHAPES[name] || SHAPES.machine;
  const title = EQUIPMENT_LABEL[name as EquipmentKind] || 'Снаряд';
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      style={style}
      role="img"
      aria-label={title}
      focusable="false"
    >
      <title>{title}</title>
      {shapes.map((s, i) => s.fill ? (
        <path key={i} d={s.d} fill="currentColor" />
      ) : (
        <path
          key={i}
          d={s.d}
          fill="none"
          stroke="currentColor"
          strokeWidth={s.w ?? 1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}
