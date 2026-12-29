"use client";

import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useSettings } from "@/lib/settings";
import { useAuthFailure } from "@/lib/useAuthFailure";
import { useLiveRefresh } from "@/lib/useLiveRefresh";
import { groupsUrl } from "@/shared/group-links";
import type { GroupRow, Me } from "@/shared/dto";
import { PixelLink } from "../transition/PixelLink";
import { Hero } from "./Hero";

/** The dashboard for someone who isn't in an active group. */
export function NoGroup({ me, hasPast }: { me: Me; hasPast: boolean }) {
  const router = useRouter();
  const { timezone } = useSettings();
  const onAuthFailure = useAuthFailure();
  // An invite takes effect right away, so open the group as soon as there is one.
  useLiveRefresh(async () => {
    const res = await api<{ groups: GroupRow[] }>("/api/groups");
    if (!res.ok) onAuthFailure(res);
    else if (res.data.groups.some((g) => g.state === "active")) router.refresh();
  }, timezone);
  return (
    <div className="dash">
      <Hero name={me.displayName} group={null} line="You're not in a group yet. Make one, or ask a friend to invite you with your login name." />
      <nav className="actions" aria-label="Groups">
        <PixelLink href={groupsUrl()} className="btn btn--gold action" variant="run-left">
          <span className="btn__face">
            <span className="action__text">
              <span className="action__label">{hasPast ? "GROUPS" : "MAKE GROUP"}</span>
              <span className="action__sub">{hasPast ? "Make one or look back at past ones" : "Start sharing bills"}</span>
            </span>
          </span>
        </PixelLink>
      </nav>
    </div>
  );
}
