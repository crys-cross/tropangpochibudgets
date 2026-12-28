// The dusk meadow everything sits on: sky glow, a few stars, a paw-coin moon, two clouds and
// the hills. Purely decorative. The pictures come from brand_assets/scene.
/* eslint-disable @next/next/no-img-element */
import type { CSSProperties } from "react";

/** Stars sit in the gutters: `x` px outside the left or right edge of the page column. */
const STARS: { side: "l" | "r"; x: number; y: string; d: number; twinkle?: boolean }[] = [
  { side: "l", x: 122, y: "10%", d: 5, twinkle: true },
  { side: "l", x: 24, y: "17%", d: 3 },
  { side: "l", x: 80, y: "42%", d: 3 },
  { side: "l", x: 146, y: "56%", d: 4 },
  { side: "l", x: 8, y: "62%", d: 3, twinkle: true },
  { side: "r", x: 10, y: "36%", d: 4 },
  { side: "r", x: 118, y: "41%", d: 3, twinkle: true },
  { side: "r", x: 40, y: "61%", d: 3 },
  { side: "r", x: 142, y: "30%", d: 4 },
];

export function WorldBackdrop() {
  return (
    <div className="world" aria-hidden="true">
      {STARS.map((s, i) => (
        <span
          key={i}
          className={s.twinkle ? "star star--twinkle" : "star"}
          style={
            {
              left: s.side === "l" ? `calc(var(--edge-l) - ${s.x}px)` : `calc(var(--edge-r) + ${s.x}px)`,
              top: s.y,
              "--d": `${s.d}px`,
              animationDelay: s.twinkle ? `${i * -0.7}s` : undefined,
            } as CSSProperties
          }
        />
      ))}
      <span className="star world__star--phone" style={{ left: 5, top: "39%", "--d": "3px" } as CSSProperties} />
      <span className="star world__star--phone" style={{ right: 5, top: "50%", "--d": "3px" } as CSSProperties} />

      <img className="world__moon" src="/pochi/moon.webp" width={156} height={156} alt="" />
      <img className="cloud world__cloud--a" src="/pochi/cloud-a.webp" width={380} height={214} alt="" />
      <img className="cloud world__cloud--b" src="/pochi/cloud-b.webp" width={260} height={146} alt="" />

      <picture className="world__meadow">
        <source media="(max-width: 599px)" srcSet="/pochi/meadow-phone.webp" />
        <img src="/pochi/meadow-desktop.webp" alt="" />
      </picture>
    </div>
  );
}
