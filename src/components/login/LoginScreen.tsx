"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useTransitionNav } from "../transition/TransitionProvider";
import { PochiMascot, type Reaction } from "../Pochi";
import { FloatingIsland, LoginSky } from "./FloatingIsland";
import { MotionToggle } from "../MotionToggle";
import { BangIcon, CheckIcon, CoinIcon } from "../icons";
import type { Me } from "@/shared/dto";

export function LoginScreen({ next }: { next: string }) {
  const { navigate } = useTransitionNav();
  const [csrf, setCsrf] = useState<string | null>(null);
  const [loginName, setLoginName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reaction, setReaction] = useState<{ r: Reaction; beat: number }>({ r: "idle", beat: 0 });
  const errorRef = useRef<HTMLDivElement>(null);

  async function fetchToken() {
    const res = await api<{ csrfToken: string }>("/api/auth/csrf");
    if (res.ok) setCsrf(res.data.csrfToken);
    return res.ok ? res.data.csrfToken : null;
  }

  useEffect(() => {
    void fetchToken();
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!loginName.trim() || !password) {
      setError("Enter your login name and password.");
      setReaction((s) => ({ r: "shake", beat: s.beat + 1 }));
      return;
    }
    setBusy(true);
    const token = csrf ?? (await fetchToken());
    const res = await api<{ user: Me }>("/api/auth/login", { method: "POST", body: { loginName, password, remember }, csrf: token });
    if (res.ok) {
      setReaction((s) => ({ r: "cheer", beat: s.beat + 1 }));
      navigate(res.data.user.mustChangePassword ? "/change-password" : next, {
        variant: "drop-in",
        label: res.data.user.mustChangePassword ? "New password" : `Hi, ${res.data.user.displayName}!`,
        replace: true,
      });
      return;
    }
    setBusy(false);
    setPassword("");
    setShowPassword(false);
    if (res.code === "INVALID_CSRF") void fetchToken();
    setError(res.status === 401 ? "Invalid login name or password" : res.message);
    setReaction((s) => ({ r: "shake", beat: s.beat + 1 }));
    requestAnimationFrame(() => errorRef.current?.focus());
  }

  return (
    <div className="shell">
      <main className="login" id="main">
        <section className="login__scene" aria-hidden="true">
          <LoginSky />
          <div className="login__float">
            <PochiMascot size={256} reaction={reaction.r} beat={reaction.beat} className="login__pochi" />
            <FloatingIsland />
          </div>
        </section>

        <section className="login__card">
          <h1 className="wordmark" data-page-heading tabIndex={-1}>
            <CoinIcon size={40} className="wordmark__coin" />
            <span>
              Tropang <span className="wordmark__pochi">Pochi</span>
            </span>
          </h1>
          <p className="login__lede">Shared bills for the barkada. Log in to see who owes what.</p>

          <form className="panel login__form" onSubmit={submit} noValidate>
            <div className="field">
              <label className="field__label" htmlFor="loginName">
                Login name
              </label>
              <input
                id="loginName"
                className="input"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={loginName}
                onChange={(e) => setLoginName(e.target.value)}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "login-error" : undefined}
                required
              />
            </div>
            <div className="field">
              <label className="field__label" htmlFor="password">
                Password
              </label>
              <input
                id="password"
                className="input"
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "login-error" : undefined}
                required
              />
              <div className="remember login__show">
                <input
                  type="checkbox"
                  id="show-password"
                  checked={showPassword}
                  onChange={(e) => setShowPassword(e.target.checked)}
                  aria-controls="password"
                />
                <label className="remember__face" htmlFor="show-password">
                  <span className="remember__box" aria-hidden="true">
                    <CheckIcon size={13} className="remember__check" />
                  </span>
                  <span className="remember__text">
                    <span className="remember__label">Show password</span>
                  </span>
                </label>
              </div>
            </div>

            <div className="remember">
              <input
                type="checkbox"
                id="remember"
                name="remember"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                aria-describedby="remember-hint"
              />
              <label className="remember__face" htmlFor="remember">
                <span className="remember__box" aria-hidden="true">
                  <CheckIcon size={13} className="remember__check" />
                </span>
                <span className="remember__text">
                  <span className="remember__label">Keep me signed in</span>
                  <span className="remember__hint" id="remember-hint">
                    Stay signed in for up to 30 days, even after you close the browser. Use only on your own device.
                  </span>
                </span>
              </label>
            </div>

            {error ? (
              <div className="notice notice--error login__error" id="login-error" role="alert" tabIndex={-1} ref={errorRef}>
                <BangIcon size={8} />
                <span>{error}</span>
              </div>
            ) : null}

            <button type="submit" className="btn btn--gold btn--block login__submit" disabled={busy}>
              <span className="btn__face">{busy ? "Checking…" : "Log in"}</span>
            </button>
          </form>
          <p className="login__foot">Accounts are set up by the group owner. Ask them if you can&apos;t log in.</p>
          <MotionToggle className="login__motion" />
        </section>
      </main>
    </div>
  );
}
