"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api, newIdempotencyKey } from "@/lib/api";
import { Money, useSettings } from "@/lib/settings";
import { useAuthFailure } from "@/lib/useAuthFailure";
import { useLiveRefresh } from "@/lib/useLiveRefresh";
import { dashboardUrl } from "@/shared/group-links";
import type { Group, GroupRow } from "@/shared/dto";
import { BangIcon, CheckIcon } from "../icons";
import { PochiMascot } from "../Pochi";
import { PixelLink } from "../transition/PixelLink";
import { useTransitionNav } from "../transition/TransitionProvider";

type Action = { kind: "make" } | { kind: "invite" | "disable" | "leave"; group: GroupRow };

export function Groups({ initial, currentId }: { initial: GroupRow[]; currentId: string | null }) {
  const { timezone } = useSettings();
  const onAuthFailure = useAuthFailure();
  const [groups, setGroups] = useState(initial);
  const [action, setAction] = useState<Action | null>(null);
  const [notice, setNotice] = useState("");

  async function refresh() {
    const res = await api<{ groups: GroupRow[] }>("/api/groups");
    if (res.ok) setGroups(res.data.groups);
    else onAuthFailure(res);
  }
  useLiveRefresh(() => void refresh(), timezone);

  const active = groups.filter((g) => g.state === "active");
  const created = active.filter((g) => g.role === "creator");
  const invited = active.filter((g) => g.role === "invited");
  const past = groups.filter((g) => g.state !== "active");

  const make = (
    <button type="button" className="btn btn--gold" aria-haspopup="dialog" onClick={() => setAction({ kind: "make" })}>
      <span className="btn__face">MAKE GROUP</span>
    </button>
  );
  const row = (g: GroupRow) => <Row key={g.id} group={g} current={g.id === currentId} onAction={(kind) => setAction({ kind, group: g })} />;

  return (
    <div className="form-page groups">
      <header className="page-head groups__head">
        <div className="page-head__text">
          <h1 className="page-title" data-page-heading tabIndex={-1}>
            Groups
          </h1>
          {groups.length > 0 ? <p className="page-intro">Pick a group to see its bills. Each one keeps its own requests and payments.</p> : null}
        </div>
        {groups.length > 0 ? make : null}
      </header>

      {notice ? (
        <div className="notice notice--success groups__notice" role="status">
          <CheckIcon size={13} />
          <span>{notice}</span>
        </div>
      ) : null}

      {groups.length === 0 ? (
        <div className="panel">
          <div className="empty">
            <PochiMascot size={256} pose="sit" />
            <div className="empty__text">
              <h2 className="empty__title">No groups yet</h2>
              <p>Make one for the people you split bills with, then invite them by login name.</p>
              <div className="empty__cta">{make}</div>
            </div>
          </div>
        </div>
      ) : null}

      {created.length > 0 ? <Section title="Groups you made">{created.map(row)}</Section> : null}
      {invited.length > 0 ? <Section title="Groups you were invited to">{invited.map(row)}</Section> : null}
      {past.length > 0 ? (
        <Section title="Past groups" hint="You can still look back at everything recorded here.">
          {past.map(row)}
        </Section>
      ) : null}

      {action ? (
        <ActionDialog
          action={action}
          onClose={() => setAction(null)}
          onDone={(text) => {
            setAction(null);
            setNotice(text);
            void refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <section className="panel groups__section" aria-labelledby={id}>
      <h2 id={id} className="panel-title">
        {title}
      </h2>
      {hint ? <p className="field__hint">{hint}</p> : null}
      <ul className="groups__list">{children}</ul>
    </section>
  );
}

function Row({ group: g, current, onAction }: { group: GroupRow; current: boolean; onAction: (kind: "invite" | "disable" | "leave") => void }) {
  const button = (kind: "invite" | "disable" | "leave", label: string, look: string) => (
    <button type="button" className={`btn ${look} btn--sm`} aria-haspopup="dialog" onClick={() => onAction(kind)}>
      <span className="btn__face">
        {label}
        <span className="sr-only"> {g.name}</span>
      </span>
    </button>
  );
  return (
    <li className="group-row">
      <div className="group-row__text">
        <PixelLink href={dashboardUrl(g.id)} className="link group-row__name" variant="run-right" label={g.name} aria-current={current || undefined}>
          {g.name}
        </PixelLink>
        <p className="group-row__meta">
          {current ? <span className="chip__you">open now</span> : null}
          {g.state === "active" ? (
            BigInt(g.owedMinor) > 0n ? (
              <span>
                You owe <Money minor={g.owedMinor} className="group-row__owed" />
              </span>
            ) : (
              <span>Nothing to pay</span>
            )
          ) : (
            <span>{g.state === "left" ? "You left this group" : "Disabled"}</span>
          )}
        </p>
      </div>
      {g.state === "active" ? (
        <div className="group-row__actions">
          {g.role === "creator" ? (
            <>
              {button("invite", "Invite", "")}
              {button("disable", "Disable", "btn--paper")}
            </>
          ) : (
            button("leave", "Leave", "btn--paper")
          )}
        </div>
      ) : null}
    </li>
  );
}

function ActionDialog({ action, onClose, onDone }: { action: Action; onClose: () => void; onDone: (notice: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { navigate } = useTransitionNav();
  const onAuthFailure = useAuthFailure();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [added, setAdded] = useState("");
  const [key, setKey] = useState(() => newIdempotencyKey());
  const id = useId();
  const { kind } = action;
  const group = kind === "make" ? null : action.group;

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if ((kind === "make" || kind === "invite") && !text.trim()) {
      setError(kind === "make" ? "Give the group a name." : "Enter their login name.");
      return;
    }
    setBusy(true);
    setError("");
    setAdded("");
    if (kind === "make") {
      const res = await api<{ group: Group }>("/api/groups", { method: "POST", body: { name: text }, idempotencyKey: key });
      if (res.ok) {
        ref.current?.close();
        navigate(dashboardUrl(res.data.group.id), { variant: "run-right", label: res.data.group.name });
        return;
      }
      setBusy(false);
      if (!onAuthFailure(res)) setError(res.fields?.name ?? res.message);
      return;
    }
    const res = await api<{ displayName?: string; already?: boolean }>(`/api/groups/${group!.id}/${kind}`, {
      method: "POST",
      body: kind === "invite" ? { loginName: text } : {},
    });
    setBusy(false);
    if (!res.ok) {
      if (!onAuthFailure(res)) setError(res.message);
      return;
    }
    if (kind === "invite") {
      // Stay open, so several people can be added in a row.
      setAdded(res.data.already ? `${res.data.displayName} is already in ${group!.name}.` : `${res.data.displayName} is now in ${group!.name}.`);
      setText("");
      return;
    }
    onDone(kind === "leave" ? `You left ${group!.name}. It's under Past groups.` : `${group!.name} is disabled. It's under Past groups.`);
  }

  const copy = {
    make: { title: "Make a group", go: "Make group", busy: "Making…", look: "btn--gold" },
    invite: { title: `Invite to ${group?.name}`, go: "Invite", busy: "Inviting…", look: "btn--gold" },
    disable: { title: `Disable ${group?.name}?`, go: "Disable group", busy: "Disabling…", look: "btn--berry" },
    leave: { title: `Leave ${group?.name}?`, go: "Leave group", busy: "Leaving…", look: "btn--berry" },
  }[kind];
  const points = {
    make: [],
    invite: [],
    disable: ["Every request must be paid or cancelled first.", "No one can post or pay in it again.", "Everyone in it can still look back at it.", "This can't be undone."],
    leave: [
      "Your shares must be paid first, and requests you posted must be paid or cancelled.",
      "You can still look back at everything up to now.",
      "Only the person who made the group can invite you back.",
    ],
  }[kind];

  return (
    <dialog ref={ref} className="modal" aria-labelledby={`${id}-title`} onClose={onClose} onCancel={(e) => busy && e.preventDefault()}>
      <form className="dialog-box confirm cancel-confirm group-dialog" onSubmit={submit} noValidate>
        <h2 id={`${id}-title`} className="confirm__title">
          {copy.title}
        </h2>
        {points.length ? (
          <ul className="cancel-confirm__list">
            {points.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        ) : (
          <div className="field group-dialog__field">
            <label className="field__label" htmlFor={`${id}-text`}>
              {kind === "make" ? "Group name" : "Their exact login name"}
            </label>
            <input
              id={`${id}-text`}
              className="input"
              value={text}
              maxLength={kind === "make" ? 60 : 64}
              autoCapitalize={kind === "make" ? "words" : "none"}
              autoComplete="off"
              spellCheck={false}
              autoFocus
              aria-invalid={error ? true : undefined}
              aria-describedby={`${id}-hint`}
              onChange={(e) => {
                setText(e.target.value);
                setKey(newIdempotencyKey());
              }}
            />
            <p className="group-dialog__hint" id={`${id}-hint`}>
              {kind === "make" ? "You can invite people once it's made." : "Ask them for the name they log in with. They join right away."}
            </p>
          </div>
        )}
        {error ? (
          <div className="notice notice--error group-dialog__note" role="alert">
            <BangIcon size={8} />
            <span>{error}</span>
          </div>
        ) : null}
        {added ? (
          <div className="notice notice--success group-dialog__note" role="status">
            <CheckIcon size={13} />
            <span>{added}</span>
          </div>
        ) : null}
        <div className="confirm__actions">
          <button type="button" className="btn btn--paper btn--sm" onClick={() => ref.current?.close()} disabled={busy} autoFocus={points.length > 0}>
            <span className="btn__face">{added ? "Done" : "Go back"}</span>
          </button>
          <button type="submit" className={`btn ${copy.look} btn--sm`} disabled={busy}>
            <span className="btn__face">{busy ? copy.busy : copy.go}</span>
          </button>
        </div>
      </form>
    </dialog>
  );
}
