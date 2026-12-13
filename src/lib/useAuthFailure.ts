"use client";

import { useCallback } from "react";
import { useTransitionNav } from "@/components/transition/TransitionProvider";
import type { ApiFailure } from "./api";

/** Sends the user to log in (or change password) when a call fails for session reasons.
 *  Returns true when it handled the failure. */
export function useAuthFailure() {
  const { navigate } = useTransitionNav();
  return useCallback(
    (res: ApiFailure) => {
      if (res.status === 401) {
        const next = window.location.pathname + window.location.search;
        navigate(`/login?next=${encodeURIComponent(next)}`, { variant: "snooze", label: "Session ended", replace: true });
        return true;
      }
      if (res.code === "PASSWORD_CHANGE_REQUIRED") {
        navigate("/change-password", { replace: true });
        return true;
      }
      return false;
    },
    [navigate],
  );
}
