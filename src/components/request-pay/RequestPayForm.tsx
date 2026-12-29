"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { api, newIdempotencyKey } from "@/lib/api";
import { useAuthFailure } from "@/lib/useAuthFailure";
import { useMoney, useSettings } from "@/lib/settings";
import { isCalendarDate } from "@/shared/dates";
import { minorToDecimal, parseDecimalToMinor } from "@/shared/money";
import { checkCustomSplit, evenSplit } from "@/shared/split";
import type { DirectoryUser, Group, Me, RequestDetail } from "@/shared/dto";
import { PochiAvatar, type Reaction } from "../Pochi";
import { BangIcon, CheckIcon, SparkleIcon } from "../icons";
import { useTransitionNav } from "../transition/TransitionProvider";

type Mode = "even" | "custom";
type Errors = Partial<Record<"payName" | "description" | "dueDate" | "total" | "people" | "split", string>>;

export type RequestFormProps = {
  group: Group;
  allowDelegation: boolean;
  me: Me;
  initialUsers: DirectoryUser[];
  nextCursor: string | null;
};
type Edit = { request: RequestDetail; finish: (updated?: RequestDetail) => void };

export function RequestPayForm({ group, me, initialUsers, nextCursor, allowDelegation, edit }: RequestFormProps & { edit?: Edit }) {
  const original = edit?.request;
  const locked = !!original && original.paidMinor !== "0";
  const { currencyExponent, timezone } = useSettings();
  const fmt = useMoney();
  const { navigate } = useTransitionNav();
  const onAuthFailure = useAuthFailure();

  const [users, setUsers] = useState(() => {
    if (!original) return initialUsers;
    // Keep all selected names visible, even beyond the first directory page.
    const members = new Map(initialUsers.map(u => [u.id, u]));
    for (const p of original.participants) members.set(p.userId, { id: p.userId, displayName: p.displayName });
    members.set(original.requesterId, { id: original.requesterId, displayName: original.requesterName });
    return [...members.values()];
  });
  const [cursor, setCursor] = useState(nextCursor);
  const [filter, setFilter] = useState("");
  const [requesterId, setRequesterId] = useState(original?.requesterId ?? me.id);
  const [payName, setPayName] = useState(original?.payName ?? "");
  const [description, setDescription] = useState(original?.description ?? "");
  const [dueDate, setDueDate] = useState(original?.dueDate ?? "");
  const [totalInput, setTotalInput] = useState(original ? minorToDecimal(original.totalMinor, currencyExponent) : "");
  const [selected, setSelected] = useState<string[]>(() => original?.participants.map(p => p.userId) ?? []);
  const [mode, setMode] = useState<Mode>(original?.splitMode ?? "even");
  const [custom, setCustom] = useState<Record<string, string>>(() => Object.fromEntries(
    original?.participants.map(p => [p.userId, minorToDecimal(p.allocatedMinor, currencyExponent)]) ?? [],
  ));
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<{ code: string; message: string } | null>(null);
  const [serverFields, setServerFields] = useState<Record<string, string>>({});
  const [key, setKey] = useState(() => newIdempotencyKey());
  const [pochi, setPochi] = useState<{ r: Reaction; beat: number }>({ r: "idle", beat: 0 });
  const errorRef = useRef<HTMLDivElement>(null);

  const nameOf = useMemo(() => new Map(users.map((u) => [u.id, u.id === me.id ? `${u.displayName} (you)` : u.displayName])), [users, me.id]);

  const total = parseDecimalToMinor(totalInput, currencyExponent);

  // Allocation preview, computed with the same shared code the server uses.
  const preview = useMemo(() => {
    if (!total.ok || selected.length === 0) return null;
    if (mode === "even") {
      const res = evenSplit(total.minor, selected);
      if (!res.ok) return { ok: false as const, error: res.error, rows: [], difference: 0n };
      const extra = new Set(res.extraUnitUserIds);
      return {
        ok: true as const,
        error: null,
        difference: 0n,
        rows: res.allocations.map((a) => ({ userId: a.userId, amount: a.amountMinor, extra: extra.has(a.userId), invalid: false })),
      };
    }
    const parsed = selected.map((id) => ({ id, p: parseDecimalToMinor(custom[id] ?? "", currencyExponent) }));
    const allocations = parsed.map(({ id, p }) => ({ userId: id, amountMinor: p.ok ? p.minor : 0n }));
    const check = checkCustomSplit(total.minor, allocations);
    return {
      ok: check.ok && parsed.every((x) => x.p.ok),
      error: parsed.some((x) => !x.p.ok) ? "Enter a positive amount for each person." : check.ok ? null : check.error,
      difference: check.ok ? 0n : check.differenceMinor,
      rows: parsed.map(({ id, p }) => ({ userId: id, amount: p.ok ? p.minor : null, extra: false, invalid: !p.ok })),
    };
  }, [total, selected, mode, custom, currencyExponent]);

  const errors: Errors = {};
  if (!payName.trim()) errors.payName = "Give this request a name.";
  else if ([...payName.trim()].length > 120) errors.payName = "Keep the name to 120 characters or fewer.";
  if ([...description].length > 2000) errors.description = "Keep the description to 2,000 characters or fewer.";
  if (!dueDate) errors.dueDate = "Choose a due date.";
  else if (!isCalendarDate(dueDate)) errors.dueDate = "Choose a real calendar date.";
  if (!total.ok) errors.total = total.error;
  if (selected.length === 0) errors.people = "Choose at least one person.";
  if (preview && !preview.ok && preview.error) errors.split = preview.error;
  const valid = Object.keys(errors).length === 0 && !!preview?.ok;

  const show = (field: string) => submitted || touched[field];
  const touch = (field: string) => setTouched((t) => ({ ...t, [field]: true }));

  // Pochi hops when the shares come out right.
  const wasValid = useRef(false);
  useEffect(() => {
    const balanced = !!preview?.ok;
    if (balanced && !wasValid.current) setPochi((p) => ({ r: "hop", beat: p.beat + 1 }));
    wasValid.current = balanced;
  }, [preview?.ok]);

  function toggle(id: string) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
    touch("people");
  }

  function fillEvenly() {
    if (!total.ok || selected.length === 0) return;
    const res = evenSplit(total.minor, selected);
    if (!res.ok) return;
    setCustom(Object.fromEntries(res.allocations.map((a) => [a.userId, minorToDecimal(a.amountMinor, currencyExponent)])));
  }

  async function loadMoreUsers() {
    if (!cursor) return;
    const res = await api<{ users: DirectoryUser[]; nextCursor: string | null }>(`/api/users?group=${group.id}&cursor=${encodeURIComponent(cursor)}`);
    if (res.ok) {
      setUsers((u) => [...u, ...res.data.users.filter(next => !u.some(old => old.id === next.id))]);
      setCursor(res.data.nextCursor);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (!valid || busy || !total.ok) {
      setPochi((p) => ({ r: "shake", beat: p.beat + 1 }));
      return;
    }
    setBusy(true);
    setServerError(null);
    setServerFields({});
    const base = {
      requesterId: requesterId === me.id ? undefined : requesterId,
      payName: payName.trim(),
      description: description.trim(),
      dueDate,
      totalAmountMinor: total.minor.toString(),
    };
    const body =
      mode === "even"
        ? { ...base, splitMode: "even", participantIds: selected }
        : {
            ...base,
            splitMode: "custom",
            allocations: preview!.rows.map((r) => ({ userId: r.userId, amountMinor: (r.amount ?? 0n).toString() })),
          };
    // Keep existing share IDs when the creator only corrected the text.
    const textOnly = original && requesterId === original.requesterId && dueDate === original.dueDate
      && mode === original.splitMode && base.totalAmountMinor === original.totalMinor
      && selected.length === original.participants.length
      && original.participants.every(p => preview!.rows.some(r =>
        r.userId === p.userId && r.amount?.toString() === p.allocatedMinor));
    const res = original
      ? await api<{ request: RequestDetail }>(`/api/requests/${original.id}`, {
          method: "PATCH",
          body: {
            revision: original.revision,
            paidMinor: original.paidMinor,
            changes: locked || textOnly ? { payName: base.payName, description: base.description } : body,
          },
        })
      : await api<{ request: RequestDetail }>(`/api/requests?group=${group.id}`, { method: "POST", body, idempotencyKey: key });
    if (res.ok) {
      setPochi((p) => ({ r: "cheer", beat: p.beat + 1 }));
      if (edit) return edit.finish(res.data.request);
      navigate(`/requests/${res.data.request.id}?created=1`, { variant: "peek", label: "Request created" });
      return;
    }
    setBusy(false);
    if (onAuthFailure(res)) return;
    setServerError({ code: res.code, message: res.message });
    setServerFields(res.fields ?? {});
    setPochi((p) => ({ r: "shake", beat: p.beat + 1 }));
    requestAnimationFrame(() => errorRef.current?.focus());
  }

  function startOver() {
    setKey(newIdempotencyKey());
    setServerError(null);
  }

  const shownUsers = filter.trim()
    ? users.filter((u) => u.displayName.toLowerCase().includes(filter.trim().toLowerCase()))
    : users;

  const fieldError = (field: keyof Errors, serverKey?: string) =>
    (show(field) && errors[field]) || (serverKey ? serverFields[serverKey] : undefined);

  return (
    <div className="form-page">
      <header className="page-head">
        <div className="page-head__text">
          <h1 className="page-title" data-page-heading tabIndex={-1}>
            {edit ? "Edit request" : "Request pay"}
          </h1>
          <p className="page-intro">{locked
            ? "A payment has been recorded. Only the pay name and description can change."
            : edit ? "Review the shares before saving. The original posting date stays the same."
            : `Split a bill in ${group.name}. Everyone in the group can see the request and who has paid their share.`}</p>
        </div>
      </header>

      <form className="form-grid" onSubmit={submit} noValidate>
        <div className="panel form-main">
          <fieldset className="fieldset">
            <legend className="panel-title">The bill</legend>
            {allowDelegation && (
              <div className="field">
                <label className="field__label" htmlFor="requester">Request on behalf of</label>
                <select id="requester" className="input select" value={requesterId} disabled={busy || locked}
                  onChange={(e) => setRequesterId(e.target.value)}>
                  <option value={me.id}>{me.displayName} (you)</option>
                  {users.filter((u) => u.id !== me.id).map((u) => (
                    <option key={u.id} value={u.id}>{u.displayName}</option>
                  ))}
                </select>
                {cursor && <button type="button" className="link" onClick={loadMoreUsers}>More members</button>}
              </div>
            )}

            <div className="field">
              <label className="field__label" htmlFor="payName">
                Pay name
              </label>
              <input
                id="payName"
                className="input"
                value={payName}
                maxLength={160}
                onChange={(e) => setPayName(e.target.value)}
                onBlur={() => touch("payName")}
                placeholder="Friday dinner"
                aria-invalid={!!fieldError("payName", "payName")}
                aria-describedby="payName-err"
              />
              <FieldError id="payName-err" text={fieldError("payName", "payName")} />
            </div>

            <div className="field">
              <label className="field__label" htmlFor="description">
                Description <span className="optional">Optional</span>
              </label>
              <textarea
                id="description"
                className="input"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                onBlur={() => touch("description")}
                placeholder="What it was for, and anything people should know."
                aria-invalid={!!fieldError("description", "description")}
                aria-describedby="description-hint description-err"
              />
              <span className="field__hint" id="description-hint">
                Plain text, up to 2,000 characters. {description.length > 1800 ? `${2000 - [...description].length} left.` : ""}
              </span>
              <FieldError id="description-err" text={fieldError("description", "description")} />
            </div>

            <div className="field-row">
              <div className="field">
                <label className="field__label" htmlFor="dueDate">
                  Due date
                </label>
                <input
                  id="dueDate" disabled={locked}
                  type="date"
                  className="input"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  onBlur={() => touch("dueDate")}
                  aria-invalid={!!fieldError("dueDate", "dueDate")}
                  aria-describedby="dueDate-hint dueDate-err"
                />
                <span className="field__hint" id="dueDate-hint">
                  Uses {timezone.replace("_", " ")} time. It becomes overdue the day after.
                </span>
                <FieldError id="dueDate-err" text={fieldError("dueDate", "dueDate")} />
              </div>

              <div className="field">
                <label className="field__label" htmlFor="total">
                  Total amount
                </label>
                <div className="input-money">
                  <span className="input-money__symbol" aria-hidden="true">
                    {fmt(0n).replace(/[\d.,\s]/g, "")}
                  </span>
                  <input
                    id="total" disabled={locked}
                    className="input"
                    inputMode="decimal"
                    autoComplete="off"
                    value={totalInput}
                    onChange={(e) => setTotalInput(e.target.value)}
                    onBlur={() => touch("total")}
                    placeholder="0.00"
                    aria-invalid={!!fieldError("total", "totalAmountMinor")}
                    aria-describedby="total-err"
                  />
                </div>
                <FieldError id="total-err" text={fieldError("total", "totalAmountMinor")} />
              </div>
            </div>
          </fieldset>

          <fieldset className="fieldset" disabled={locked}>
            <legend className="panel-title">Who owes a share?</legend>
            <p className="field__hint">Include yourself if you&apos;re paying part of it too.</p>
            {users.length > 10 ? (
              <div className="field people-filter">
                <label className="sr-only" htmlFor="people-filter">
                  Find a person
                </label>
                <input
                  id="people-filter"
                  className="input"
                  placeholder="Find a person"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
              </div>
            ) : null}
            <ul className="chips people" aria-describedby="people-err">
              {shownUsers.map((u) => {
                const on = selected.includes(u.id);
                return (
                  <li key={u.id} className="chip">
                    <input type="checkbox" id={`p-${u.id}`} checked={on} onChange={() => toggle(u.id)} />
                    <label className="chip__face" htmlFor={`p-${u.id}`}>
                      <span className="chip__token" aria-hidden="true">
                        {[...u.displayName][0]?.toUpperCase()}
                      </span>
                      {u.displayName}
                      {u.id === me.id ? <span className="chip__you">you</span> : null}
                      <CheckIcon size={13} className="chip__check" />
                    </label>
                  </li>
                );
              })}
            </ul>
            {cursor ? (
              <button type="button" className="link people-more" onClick={loadMoreUsers}>
                Show more people
              </button>
            ) : null}
            <FieldError id="people-err" text={fieldError("people", "participantIds")} />
          </fieldset>

          <fieldset className="fieldset" disabled={locked}>
            <legend className="panel-title">How to split</legend>
            <div className="segmented" role="radiogroup" aria-label="Split mode">
              <label className="segmented__opt">
                <input type="radio" name="mode" value="even" checked={mode === "even"} onChange={() => setMode("even")} />
                <span>Even</span>
              </label>
              <label className="segmented__opt">
                <input
                  type="radio"
                  name="mode"
                  value="custom"
                  checked={mode === "custom"}
                  onChange={() => {
                    setMode("custom");
                    if (Object.keys(custom).length === 0) fillEvenly();
                  }}
                />
                <span>Custom</span>
              </label>
            </div>
            <p className="field__hint">
              {mode === "even"
                ? "Everyone pays the same. If it doesn't divide exactly, a few people pay one centavo more."
                : "Type each person's share. The shares must add up to the total exactly."}
            </p>
          </fieldset>
        </div>

        <aside className="panel form-side" aria-labelledby="preview-title">
          <div className="preview-head">
            <PochiAvatar size={64} reaction={pochi.r} beat={pochi.beat} />
            <div>
              <h2 id="preview-title" className="panel-title">
                Who pays what
              </h2>
              <p className="preview-status" aria-live="polite">
                {!total.ok ? (
                  "Enter the total to see each share."
                ) : selected.length === 0 ? (
                  "Choose who owes a share."
                ) : preview?.ok ? (
                  <span className="ok">
                    <SparkleIcon size={14} /> Shares add up to {fmt(total.minor)}.
                  </span>
                ) : (
                  <span className="bad">{preview?.error}</span>
                )}
              </p>
            </div>
          </div>

          {preview && preview.rows.length > 0 ? (
            <ul className="alloc-list">
              {preview.rows
                .slice()
                .sort((a, b) => (nameOf.get(a.userId) ?? "").localeCompare(nameOf.get(b.userId) ?? ""))
                .map((row) => (
                  <li key={row.userId} className="alloc-row">
                    <span className="alloc-row__name">{nameOf.get(row.userId) ?? "Member"}</span>
                    {locked || mode === "even" ? (
                      <span className="alloc-row__amt">
                        {row.amount !== null ? fmt(row.amount) : "—"}
                        {row.extra ? <span className="alloc-row__extra">+1 centavo rounding</span> : null}
                      </span>
                    ) : (
                      <span className="input-money alloc-row__input">
                        <span className="input-money__symbol" aria-hidden="true">
                          {fmt(0n).replace(/[\d.,\s]/g, "")}
                        </span>
                        <input
                          className="input"
                          inputMode="decimal"
                          aria-label={`Share for ${nameOf.get(row.userId) ?? "member"}`}
                          aria-invalid={row.invalid && (submitted || !!custom[row.userId])}
                          value={custom[row.userId] ?? ""}
                          placeholder="0.00"
                          onChange={(e) => setCustom((c) => ({ ...c, [row.userId]: e.target.value }))}
                        />
                      </span>
                    )}
                  </li>
                ))}
            </ul>
          ) : null}

          {!locked && mode === "custom" && preview && total.ok ? (
            <div className={`balance ${preview.difference === 0n ? "balance--ok" : "balance--off"}`}>
              <span>{preview.difference > 0n ? "Not assigned yet" : preview.difference < 0n ? "Over the total by" : "Unassigned"}</span>
              <strong className="num">{fmt(preview.difference < 0n ? -preview.difference : preview.difference)}</strong>
            </div>
          ) : null}
          {!locked && mode === "custom" && total.ok && selected.length > 0 ? (
            <button type="button" className="link split-reset" onClick={fillEvenly}>
              Reset to an even split
            </button>
          ) : null}

          {serverError ? (
            <div className="notice notice--error form-error" role="alert" tabIndex={-1} ref={errorRef}>
              <BangIcon size={8} />
              <span>
                {serverError.message}
                {serverError.code === "IDEMPOTENCY_KEY_REUSED" ? (
                  <>
                    {" "}
                    <button type="button" className="link" onClick={startOver}>
                      Start a new request
                    </button>
                  </>
                ) : null}
              </span>
            </div>
          ) : null}

          {submitted && !valid ? (
            <div className="notice form-missing" role="status">
              <BangIcon size={8} />
              <span>
                <strong>Almost there.</strong> {Object.values(errors)[0] ?? "Check the shares."}
              </span>
            </div>
          ) : null}

          {(allowDelegation || original?.delegated) && <p className="payable-to" aria-live="polite">Payable to <strong>{nameOf.get(requesterId) ?? me.displayName}</strong></p>}
          <button type="submit" className="btn btn--gold btn--block submit-btn" aria-disabled={!valid || busy} disabled={busy}>
            <span className="btn__face">{edit ? (busy ? "Saving…" : "Save changes") : busy ? "Creating…" : "Create request"}</span>
          </button>
          {edit ? (
            <button type="button" className="btn btn--paper btn--block submit-btn" disabled={busy} onClick={() => edit.finish()}>
              <span className="btn__face">Discard changes</span>
            </button>
          ) : (
            <p className="field__hint submit-note">After the first payment, only the name and description can change.</p>
          )}
        </aside>
      </form>
    </div>
  );
}

function FieldError({ id, text }: { id: string; text?: string }) {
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
