// Hand-placed pixel icons. Each row string is one row of pixels; letters map to palette colors.
import type { CSSProperties } from "react";

const PALETTE: Record<string, string> = {
  o: "#4a3328", // cocoa outline
  g: "#f0bc50", // gold
  h: "#ffe3a1", // gold highlight
  d: "#b8842c", // gold shade
  t: "#39715e", // teal
  T: "#63a58a", // teal highlight
  m: "#e4efda", // mint
  M: "#f3f8ee", // mint light
  b: "#b43f5a", // berry
  w: "#ffffff",
  c: "currentColor",
};

function runs(rows: string[]) {
  const out: { x: number; y: number; w: number; c: string }[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x]!;
      let w = 1;
      while (row[x + w] === ch) w++;
      if (ch !== ".") out.push({ x, y, w, c: ch });
      x += w;
    }
  });
  return out;
}

type IconProps = { size?: number; className?: string; style?: CSSProperties; title?: string };

function makeIcon(rows: string[]) {
  const cells = runs(rows);
  const w = rows[0]!.length;
  const h = rows.length;
  return function PixelIcon({ size = w * 2, className, style, title }: IconProps) {
    return (
      <svg
        width={size}
        height={(size * h) / w}
        viewBox={`0 0 ${w} ${h}`}
        shapeRendering="crispEdges"
        className={className}
        style={style}
        aria-hidden={title ? undefined : true}
        role={title ? "img" : undefined}
      >
        {title ? <title>{title}</title> : null}
        {cells.map((r, i) => (
          <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={PALETTE[r.c] ?? r.c} />
        ))}
      </svg>
    );
  };
}

/** Pochi's paw-print coin. */
export const CoinIcon = makeIcon([
  "....oooo....",
  "..oohhhhoo..",
  ".ohhggggddo.",
  ".ohgdgdgdgo.",
  "ohggdgdggddo",
  "ohgggggggddo",
  "ohggddddgddo",
  "ohgddddddgdo",
  ".ogdddddgdo.",
  ".oggggggddo.",
  "..ooddddoo..",
  "....oooo....",
]);

/** Coin seen edge-on (for spinning). */
export const CoinEdgeIcon = makeIcon([
  "....oooo....",
  "....ohdo....",
  "....ohdo....",
  "....ohdo....",
  "....ohdo....",
  "....ohdo....",
  "....ohdo....",
  "....ohdo....",
  "....ohdo....",
  "....ohdo....",
  "....ohdo....",
  "....oooo....",
]);

/** A notice scroll with a coin seal: REQUEST PAY. */
export const ScrollIcon = makeIcon([
  ".oooooooooo.",
  "oMMMMMMMMMMo",
  ".omMMMMMMmo.",
  ".omoooooomo.",
  ".omMMMMMMmo.",
  ".omoooooMmo.",
  ".omMMMMMMmo.",
  ".omooooooo..",
  ".omMMMMooggo",
  ".omMMMMoghdo",
  "oMMMMMMoogdo",
  ".ooooooo.oo.",
]);

/** A coin dropping into a slot: POST PAY. */
export const SlotIcon = makeIcon([
  "....oooo....",
  "...ohhggo...",
  "...ohggdo...",
  "...oggddo...",
  "....oooo....",
  "............",
  "oooooooooooo",
  "otttooootTTo",
  "otttttttttTo",
  "otttttttttto",
  "otttttttttto",
  "oooooooooooo",
]);

export const CheckIcon = makeIcon([
  ".........cc",
  "........ccc",
  ".......ccc.",
  "cc....ccc..",
  "ccc..ccc...",
  ".ccccccc...",
  "..ccccc....",
  "...ccc.....",
]);

export const BangIcon = makeIcon([
  "..cc..",
  ".cccc.",
  ".cccc.",
  ".cccc.",
  "..cc..",
  "..cc..",
  "......",
  "..cc..",
  "..cc..",
]);

export const HourglassIcon = makeIcon([
  "cccccccc",
  ".c....c.",
  ".cc..cc.",
  "..cccc..",
  "..cccc..",
  ".c.cc.c.",
  ".c....c.",
  "cccccccc",
]);

export const ArrowLeftIcon = makeIcon([
  "...cc.....",
  "..ccc.....",
  ".cccccccc.",
  "cccccccccc",
  ".cccccccc.",
  "..ccc.....",
  "...cc.....",
]);

export const ArrowRightIcon = makeIcon([
  ".....cc...",
  ".....ccc..",
  ".cccccccc.",
  "cccccccccc",
  ".cccccccc.",
  ".....ccc..",
  ".....cc...",
]);

export const DoorIcon = makeIcon([
  ".cccccc.",
  ".c....c.",
  ".c....c.",
  ".c....c.",
  ".c..c.c.",
  ".c....c.",
  ".c....c.",
  "cccccccc",
]);

export const SparkleIcon = makeIcon([
  "...h...",
  "...h...",
  "..hgh..",
  "hhgwghh",
  "..hgh..",
  "...h...",
  "...h...",
]);

export const PersonIcon = makeIcon([
  "..cccc..",
  ".cccccc.",
  ".cccccc.",
  "..cccc..",
  "........",
  ".cccccc.",
  "cccccccc",
  "cccccccc",
]);

export const FunnelIcon = makeIcon([
  "cccccccccc",
  "cccccccccc",
  ".cccccccc.",
  "..cccccc..",
  "...cccc...",
  "...cccc...",
  "...cccc...",
  "....ccc...",
  "....cc....",
]);

export const CrossIcon = makeIcon([
  "cc....cc",
  "ccc..ccc",
  ".cccccc.",
  "..cccc..",
  "..cccc..",
  ".cccccc.",
  "ccc..ccc",
  "cc....cc",
]);
