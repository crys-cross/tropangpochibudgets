// Icons in two kinds: rendered pictures (coin, scroll, slot) and smooth drawn shapes that take
// the text color. `size` is the width; each icon keeps a fixed box so layouts don't shift.
/* eslint-disable @next/next/no-img-element */
import type { CSSProperties, ReactNode } from "react";

type IconProps = { size?: number; className?: string; style?: CSSProperties; title?: string };

function makePicture(src: string) {
  return function PictureIcon({ size = 24, className, style, title }: IconProps) {
    return (
      <span className={["icon3d", className].filter(Boolean).join(" ")} style={{ width: size, height: size, ...style }}>
        <img src={src} width={size} height={size} alt={title ?? ""} draggable={false} />
      </span>
    );
  };
}

/** Pochi's paw-print coin. */
export const CoinIcon = makePicture("/pochi/icon-coin.webp");
/** A notice scroll with a coin seal: REQUEST PAY. */
export const ScrollIcon = makePicture("/pochi/icon-scroll.webp");
/** A coin dropping into a box: POST PAY. */
export const SlotIcon = makePicture("/pochi/icon-slot.webp");

/**
 * Shapes are drawn on a 24×24 grid. `w`:`h` is the box they take up in the layout; the drawing
 * itself is 4px larger than the box's longer side and centered on it, so it stays readable small.
 */
function makeShape(w: number, h: number, shape: ReactNode, solid = false) {
  return function ShapeIcon({ size = w * 2, className, style, title }: IconProps) {
    const height = (size * h) / w;
    const unit = 24 / (Math.max(size, height) + 4);
    const vw = +(size * unit).toFixed(3);
    const vh = +(height * unit).toFixed(3);
    return (
      <svg
        width={size}
        height={height}
        viewBox={`${+(12 - vw / 2).toFixed(3)} ${+(12 - vh / 2).toFixed(3)} ${vw} ${vh}`}
        overflow="visible"
        fill={solid ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth={solid ? 2 : 3.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        style={style}
        aria-hidden={title ? undefined : true}
        role={title ? "img" : undefined}
      >
        {title ? <title>{title}</title> : null}
        {shape}
      </svg>
    );
  };
}

/** Coin seen edge-on (for spinning). */
export const CoinEdgeIcon = makeShape(
  12,
  12,
  <rect x="10" y="1.5" width="4" height="21" rx="2" style={{ fill: "var(--gold-lo)", stroke: "var(--outline)" }} strokeWidth={1.4} />,
);

export const CheckIcon = makeShape(11, 8, <path d="M3.5 13l6 6L20.5 6" />);

export const BangIcon = makeShape(6, 9, <path d="M12 3.5v10M12 20.5v.01" strokeWidth={5} />);

export const HourglassIcon = makeShape(
  8,
  8,
  <path d="M5 3h14M5 21h14M7 3c0 5 10 6 10 9s-10 4-10 9M17 3c0 5-10 6-10 9s10 4 10 9" />,
);

export const ArrowLeftIcon = makeShape(10, 7, <path d="M20.5 12H4M10.5 5.5L4 12l6.5 6.5" />);

export const ArrowRightIcon = makeShape(10, 7, <path d="M3.5 12H20M13.5 5.5L20 12l-6.5 6.5" />);

export const DoorIcon = makeShape(8, 8, <path d="M10 3H5v18h5M10.5 12h10M16.5 7.5L21 12l-4.5 4.5" />);

export const SparkleIcon = makeShape(
  7,
  7,
  <path
    d="M12 1.5l3 7.5 7.5 3-7.5 3-3 7.5-3-7.5L1.5 12 9 9z"
    style={{ fill: "var(--gold)", stroke: "var(--outline)" }}
    strokeWidth={2}
  />,
);

export const PersonIcon = makeShape(
  8,
  8,
  <>
    <circle cx="12" cy="7.5" r="4.5" />
    <path d="M3.5 21c0-4.5 3.5-6.5 8.5-6.5s8.5 2 8.5 6.5z" />
  </>,
  true,
);

export const FunnelIcon = makeShape(10, 9, <path d="M3 4h18l-7 9v6l-4 2v-8z" />, true);

export const CrossIcon = makeShape(8, 8, <path d="M5 5l14 14M19 5L5 19" />);
