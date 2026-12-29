"use client";

import { groupsUrl } from "@/shared/group-links";
import type { Group } from "@/shared/dto";
import type { Reaction } from "../Pochi";
import { Typewriter } from "../Typewriter";
import { PixelLink } from "../transition/PixelLink";
import { PochiTour } from "./PochiTour";

type Props = { name: string; line: string; group: Group | null; pochi?: { r: Reaction; beat: number } };

/** Pochi's greeting. The gold plate names the current group and opens the Groups page. */
export function Hero({ name, line, group, pochi = { r: "idle", beat: 0 } }: Props) {
  return (
    <section className="hero" aria-labelledby="greeting">
      <PochiTour pochi={pochi} />
      <div className="dialog-box hero__dialog">
        <PixelLink href={groupsUrl(group?.id)} className="hero__nameplate" variant="run-left" label="Groups">
          <span>GROUPS:</span> <span className="hero__group">{group?.name ?? "none yet"}</span>
        </PixelLink>
        <h1 id="greeting" className="hero__hi" data-page-heading tabIndex={-1}>
          Hi, {name}!
        </h1>
        <p className="hero__line">
          <Typewriter text={line} />
        </p>
      </div>
    </section>
  );
}
