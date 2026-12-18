// Curseur qui ne se laisse pas accrocher en faisant défiler la page :
// - toucher la piste ne change rien, il faut attraper la pastille ;
// - la valeur ne bouge que si le geste part à l'horizontale (sinon la page défile) ;
// - clavier : flèches, Page préc./suiv., Début/Fin.
import { useRef } from "react";

interface Props {
  id?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  ariaLabel: string;
  /** Texte lu par les lecteurs d'écran (ex. "80 %"). */
  valueText?: string;
}

/** Déplacement horizontal minimal (px) avant de prendre la main sur le geste. */
const INTENT_PX = 8;

export function SafeSlider({ id, value, min, max, step, onChange, ariaLabel, valueText }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x0: number; y0: number; active: boolean } | null>(null);

  const clamp = (v: number) => {
    const snapped = Math.round((v - min) / step) * step + min;
    return Math.max(min, Math.min(max, Number(snapped.toFixed(6))));
  };
  const pct = ((value - min) / (max - min)) * 100;

  const valueAt = (clientX: number) => {
    const r = trackRef.current!.getBoundingClientRect();
    return clamp(min + ((clientX - r.left) / r.width) * (max - min));
  };

  const onPointerDown = (e: React.PointerEvent) => {
    drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, active: e.pointerType === "mouse" };
    if (e.pointerType === "mouse") (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.active) {
      const dx = Math.abs(e.clientX - d.x0);
      const dy = Math.abs(e.clientY - d.y0);
      if (dy > dx) {
        drag.current = null; // geste vertical : c'est un défilement
        return;
      }
      if (dx < INTENT_PX) return;
      d.active = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    onChange(valueAt(e.clientX));
  };
  const end = () => {
    drag.current = null;
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const big = (max - min) / 10;
    const next: Record<string, number> = {
      ArrowRight: value + step,
      ArrowUp: value + step,
      ArrowLeft: value - step,
      ArrowDown: value - step,
      PageUp: value + big,
      PageDown: value - big,
      Home: min,
      End: max,
    };
    if (e.key in next) {
      e.preventDefault();
      e.stopPropagation();
      onChange(clamp(next[e.key]));
    }
  };

  return (
    <div className="safe-slider" ref={trackRef}>
      <div className="safe-track" aria-hidden="true" />
      <div className="safe-fill" aria-hidden="true" style={{ width: `calc(${pct}% + 11px)` }} />
      <div
        id={id}
        className="safe-thumb"
        style={{ left: `${pct}%` }}
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={valueText}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={end}
        onPointerCancel={end}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}
