// The floating island Pochi stands on. The picture is larger than its box because it has empty
// room around it; .island keeps the 320×125 space the layout was built on.
/* eslint-disable @next/next/no-img-element */

import type { CSSProperties } from "react";

const SKY_STARS: [left: number, top: number, d: number, twinkle?: boolean][] = [
  [9, 8, 4, true],
  [22, 26, 3],
  [30, -4, 3],
  [64, 2, 3, true],
  [78, 34, 4],
  [90, 10, 3],
];

export function FloatingIsland() {
  return (
    <span className="island">
      <img src="/pochi/island.webp" width={690} height={388} alt="" draggable={false} />
    </span>
  );
}

/** Extra sky around Pochi on the login screen: a few stars and clouds that scroll with him. */
export function LoginSky() {
  return (
    <span className="login__sky">
      {SKY_STARS.map(([left, top, d, twinkle], i) => (
        <span
          key={i}
          className={twinkle ? "star star--twinkle" : "star"}
          style={{ left: `${left}%`, top: `${top}%`, "--d": `${d}px`, animationDelay: twinkle ? `${i * -0.9}s` : undefined } as CSSProperties}
        />
      ))}
      <img className="cloud cloud--near" src="/pochi/cloud-b.webp" width={260} height={146} alt="" />
      <img className="cloud cloud--far" src="/pochi/cloud-a.webp" width={200} height={113} alt="" />
    </span>
  );
}
