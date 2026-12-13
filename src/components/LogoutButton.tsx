"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useTransitionNav } from "./transition/TransitionProvider";
import { DoorIcon } from "./icons";

export function LogoutButton() {
  const { navigate } = useTransitionNav();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function logout() {
    setBusy(true);
    setFailed(false);
    const res = await api("/api/auth/logout", { method: "POST", body: {} });
    if (res.ok || res.status === 401) {
      navigate("/login", { variant: "snooze", label: "See you soon", replace: true });
    } else {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="btn btn--paper btn--sm" onClick={logout} disabled={busy}>
        <span className="btn__face">
          <DoorIcon size={14} />
          {busy ? "Logging out…" : "Log out"}
        </span>
      </button>
      {failed ? (
        <span role="alert" className="hud__error">
          Couldn&apos;t log out. Try again.
        </span>
      ) : null}
    </>
  );
}
