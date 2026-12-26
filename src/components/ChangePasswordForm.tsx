"use client";

import { useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useAuthFailure } from "@/lib/useAuthFailure";
import { USER_PASSWORD_MIN as MIN } from "@/shared/password";
import type { Me } from "@/shared/dto";
import { PochiAvatar, type Reaction } from "./Pochi";
import { BangIcon } from "./icons";
import { useTransitionNav } from "./transition/TransitionProvider";

export function ChangePasswordForm({ required, name }: { required: boolean; name: string }) {
  const { navigate } = useTransitionNav();
  const onAuthFailure = useAuthFailure();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pochi, setPochi] = useState<{ r: Reaction; beat: number }>({ r: "idle", beat: 0 });
  const errRef = useRef<HTMLDivElement>(null);

  const length = [...next].length;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!current) errs.currentPassword = "Enter your current password.";
    if (length < MIN) errs.newPassword = `Use at least ${MIN} characters.`;
    if (confirm !== next) errs.confirm = "The two new passwords don't match.";
    setErrors(errs);
    setFormError(null);
    if (Object.keys(errs).length) {
      setPochi((p) => ({ r: "shake", beat: p.beat + 1 }));
      return;
    }
    setBusy(true);
    const res = await api<{ user: Me }>("/api/auth/change-password", {
      method: "POST",
      body: { currentPassword: current, newPassword: next },
    });
    if (res.ok) {
      setPochi((p) => ({ r: "cheer", beat: p.beat + 1 }));
      navigate("/", { variant: "drop-in", label: `Welcome, ${name}!`, replace: true });
      return;
    }
    setBusy(false);
    if (onAuthFailure(res)) return;
    setErrors(res.fields ?? {});
    setFormError(res.message);
    setPochi((p) => ({ r: "shake", beat: p.beat + 1 }));
    requestAnimationFrame(() => errRef.current?.focus());
  }

  return (
    <div className="narrow">
      <header className="page-head">
        <PochiAvatar size={64} reaction={pochi.r} beat={pochi.beat} />
        <div className="page-head__text">
          <h1 className="page-title" data-page-heading tabIndex={-1}>
            {required ? "Set your own password" : "Change password"}
          </h1>
          <p className="page-intro">
            {required
              ? "You're using a temporary password from the group owner. Choose a new one to continue."
              : "Changing your password signs you out everywhere else."}
          </p>
        </div>
      </header>

      <form className="panel" onSubmit={submit} noValidate>
        <input type="text" name="username" autoComplete="username" value={name} readOnly hidden />
        <div className="field">
          <label className="field__label" htmlFor="current">
            Current password
          </label>
          <input
            id="current"
            type="password"
            className="input"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            aria-invalid={!!errors.currentPassword}
            aria-describedby="current-err"
          />
          <Err id="current-err" text={errors.currentPassword} />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="new">
            New password
          </label>
          <input
            id="new"
            type="password"
            className="input"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            aria-invalid={!!errors.newPassword}
            aria-describedby="new-hint new-err"
          />
          <span className="field__hint" id="new-hint">
            At least {MIN} characters. Use a long, unique passphrase or a password manager.{" "}
            {next ? <strong className="num">{length < MIN ? `${MIN - length} more to go.` : "Long enough."}</strong> : null}
          </span>
          <Err id="new-err" text={errors.newPassword} />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="confirm">
            Type it again
          </label>
          <input
            id="confirm"
            type="password"
            className="input"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            aria-invalid={!!errors.confirm}
            aria-describedby="confirm-err"
          />
          <Err id="confirm-err" text={errors.confirm} />
        </div>

        {formError ? (
          <div className="notice notice--error form-error" role="alert" tabIndex={-1} ref={errRef}>
            <BangIcon size={8} />
            <span>{formError}</span>
          </div>
        ) : null}

        <button type="submit" className="btn btn--gold btn--block submit-btn" disabled={busy}>
          <span className="btn__face">{busy ? "Saving…" : "Save password"}</span>
        </button>
      </form>
    </div>
  );
}

function Err({ id, text }: { id: string; text?: string }) {
  return (
    <span id={id} className="field__error" role={text ? "alert" : undefined}>
      {text ? (
        <>
          <BangIcon size={6} />
          {text}
        </>
      ) : null}
    </span>
  );
}
