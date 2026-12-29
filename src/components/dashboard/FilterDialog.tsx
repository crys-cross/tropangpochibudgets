"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import type { Direction, DirectoryUser } from "@/shared/dto";

export type BoardFilter = { direction: Direction; from: string; to: string; userId: string };
export const EMPTY_FILTER: BoardFilter = { direction: "all", from: "", to: "", userId: "" };

export function filterCount(f: BoardFilter) {
  return (f.from || f.to ? 1 : 0) + (f.userId || f.direction !== "all" ? 1 : 0);
}

export function filterQuery(f: BoardFilter) {
  const q = new URLSearchParams();
  if (f.from) q.set("from", f.from);
  if (f.to) q.set("to", f.to);
  if (f.userId) q.set("user", f.userId);
  if (f.direction !== "all") q.set("direction", f.direction);
  const s = q.toString();
  return s ? `&${s}` : "";
}

type Props = {
  groupId: string;
  open: boolean;
  value: BoardFilter;
  users: DirectoryUser[] | null;
  onUsersLoaded: (u: DirectoryUser[]) => void;
  onApply: (f: BoardFilter) => void;
  onClose: () => void;
};

export function FilterDialog({ groupId, open, value, users, onUsersLoaded, onApply, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<BoardFilter>(value);
  const [usersError, setUsersError] = useState(false);
  const id = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setDraft(value);
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open, value]);

  useEffect(() => {
    if (!open || users) return;
    let cancelled = false;
    void (async () => {
      const all: DirectoryUser[] = [];
      let cursor: string | null = null;
      do {
        const q: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
        const res = await api<{ users: DirectoryUser[]; nextCursor: string | null }>(`/api/users?group=${groupId}&for=filter&limit=100${q}`);
        if (cancelled) return;
        if (!res.ok) {
          setUsersError(true);
          return;
        }
        all.push(...res.data.users);
        cursor = res.data.nextCursor;
      } while (cursor);
      setUsersError(false);
      onUsersLoaded(all);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, users, groupId, onUsersLoaded]);

  const rangeBad = Boolean(draft.from && draft.to && draft.from > draft.to);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (rangeBad) return;
    onApply(draft);
  }

  return (
    <dialog ref={ref} className="modal" aria-labelledby={`${id}-title`} onClose={onClose}>
      <form className="dialog-box filter" onSubmit={submit}>
        <h2 id={`${id}-title`} className="panel-title filter__title">
          Filter requests
        </h2>

        <fieldset className="filter__group">
          <legend className="field__label">Due between</legend>
          <div className="filter__range">
            <label className="field">
              <span className="filter__sub">From</span>
              <input
                type="date"
                className="input"
                value={draft.from}
                max={draft.to || undefined}
                aria-invalid={rangeBad || undefined}
                onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))}
              />
            </label>
            <label className="field">
              <span className="filter__sub">To</span>
              <input
                type="date"
                className="input"
                value={draft.to}
                min={draft.from || undefined}
                aria-invalid={rangeBad || undefined}
                onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
              />
            </label>
          </div>
          {rangeBad ? (
            <p className="field__error filter__error" role="alert">
              The start date must be on or before the end date.
            </p>
          ) : (
            <p className="filter__hint">Leave one side empty for an open range.</p>
          )}
        </fieldset>

        <label className="field filter__group">
          <span className="field__label">Person</span>
          <select
            className="input select"
            value={draft.userId}
            disabled={!users}
            onChange={(e) => {
              const userId = e.currentTarget.value;
              setDraft((d) => ({ ...d, userId }));
            }}
          >
            <option value="">Everyone</option>
            {users?.map((u) => (
              <option key={u.id} value={u.id}>
                {u.displayName}
              </option>
            ))}
          </select>
          {usersError && <span className="filter__hint">Couldn&apos;t load the member list. Close and try again.</span>}
        </label>

        <label className="field filter__group">
          <span className="field__label">Direction</span>
          <select className="input select" value={draft.direction}
            onChange={(e) => setDraft({ ...draft, direction: e.target.value as Direction })}>
            <option value="all">ALL</option>
            <option value="requested">REQUESTED</option>
            <option value="to-pay">TO PAY</option>
          </select>
          {!draft.userId && draft.direction !== "all" && <span className="filter__hint">
            {draft.direction === "requested"
              ? "Shows everyone's requests, with totals by requester."
              : "Shows everyone's requests, with totals by who pays."}
          </span>}
        </label>

        <div className="filter__actions">
          <button type="button" className="btn btn--paper btn--sm" onClick={() => setDraft(EMPTY_FILTER)}>
            <span className="btn__face">Clear all</span>
          </button>
          <span className="filter__spacer" />
          <button type="button" className="btn btn--paper btn--sm" onClick={onClose}>
            <span className="btn__face">Cancel</span>
          </button>
          <button type="submit" className="btn btn--gold btn--sm" disabled={rangeBad}>
            <span className="btn__face">Apply filter</span>
          </button>
        </div>
      </form>
    </dialog>
  );
}
