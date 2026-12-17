// FitGuide Web — две картинки упражнения: старт и финиш.
//
// Иллюстрации RepDB (free tier) подготовлены заранее: фон вырезан, 384 px,
// WebP с альфой — поэтому одинаково работают в тёмной и светлой теме.
//
// variant="card"  — крупно в карточке упражнения;
// variant="sheet" — мелко в шторке техники, по тапу открывается зум.

import { movementArt } from '../core/movement';

export type MoveFrame = 'start' | 'finish';

export function MovementPhases({ artId, variant = 'card', onZoom }: {
  artId?: string;
  variant?: 'card' | 'sheet';
  onZoom?: (frame: MoveFrame) => void;
}) {
  const art = movementArt(artId);
  if (!art) return null;

  const small = variant === 'sheet';
  const single = !art.finish;

  const frames: Array<{ key: MoveFrame; label: string; src: string }> = single
    ? [{ key: 'start', label: 'Положение', src: art.start }]
    : [
        { key: 'start', label: 'Старт', src: art.start },
        { key: 'finish', label: 'Финиш', src: art.finish as string },
      ];

  return (
    <div
      className={small ? 'rounded-[12px] px-2 py-2' : 'rounded-[18px] px-3 py-3'}
      style={{
        background: 'var(--p-labels)',
        border: small ? 'none' : '1px solid var(--p-outline)',
      }}
    >
      <div className={small ? 'flex gap-2' : 'flex gap-3'}>
        {frames.map(f => {
          const pic = (
            <img
              src={f.src}
              alt={f.label}
              className={small ? 'fg-move-img fg-move-img-sm' : single ? 'fg-move-img fg-move-img-single' : 'fg-move-img'}
              draggable={false}
            />
          );
          return (
            <figure key={f.key} className={single ? 'm-0 w-full' : 'flex-1 min-w-0 m-0'}>
              <div
                className={small
                  ? 'text-center text-[10px] font-semibold uppercase tracking-[0.08em] mb-0.5'
                  : 'text-center text-[11px] font-semibold uppercase tracking-[0.08em]'}
                style={{ color: 'var(--p-on-labels-soft)' }}
              >
                {f.label}
              </div>
              {small ? (
                <button
                  type="button"
                  onClick={() => onZoom?.(f.key)}
                  className="flex justify-center w-full rounded-[10px] active:bg-white/5"
                  style={{ background: 'transparent' }}
                  aria-label={`${f.label}: увеличить картинку`}
                >
                  {pic}
                </button>
              ) : (
                <div className="flex justify-center">{pic}</div>
              )}
            </figure>
          );
        })}
      </div>
    </div>
  );
}

/** Увеличенная картинка поверх шторки: тап по фону или крестик закрывает. */
export function MovementZoom({ artId, frame, onClose }: {
  artId?: string;
  frame: MoveFrame;
  onClose: () => void;
}) {
  const art = movementArt(artId);
  if (!art) return null;

  const single = !art.finish;
  const label = single ? 'Положение' : frame === 'start' ? 'Старт' : 'Финиш';
  const src = frame === 'start' || single ? art.start : (art.finish as string);

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center px-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${label}: картинка упражнения`}
    >
      <div
        className="w-full max-w-md rounded-2xl p-4"
        style={{ background: 'var(--p-labels)', border: '1px solid var(--p-outline)' }}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-2">
          <div className="text-[13px] font-semibold uppercase tracking-[0.08em]"
            style={{ color: 'var(--p-on-labels-soft)' }}>
            {label}
          </div>
          <button onClick={onClose} className="text-[22px] leading-none px-1"
            style={{ color: 'var(--p-on-labels-soft)' }} aria-label="Закрыть">×</button>
        </div>
        <img src={src} alt={label} className="fg-move-img fg-move-img-zoom" draggable={false} />
      </div>
    </div>
  );
}
