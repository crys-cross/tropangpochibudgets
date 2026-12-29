"use client";

import { useEffect, useId, useRef, useState } from "react";
import { api } from "@/lib/api";
import { Money } from "@/lib/settings";
import { useAuthFailure } from "@/lib/useAuthFailure";
import type { DirectoryUser, RequestDetail } from "@/shared/dto";

export type PayTarget = DirectoryUser & { allocationId?: string };
type Choice = PayTarget & { owesMinor?: string };

type Props = {
  groupId: string;
  /** Set when paying toward one bill: only people who still owe on it are listed. */
  request?: { id: string; payName: string };
  onPick: (target: PayTarget) => void;
  onClose: () => void;
};

/** Confirm first, then choose who to pay for. Mount it to open it. */
export function PayForOthersDialog({ groupId, request, onPick, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const onAuthFailure = useAuthFailure();
  const [choosing, setChoosing] = useState(false);
  const [people, setPeople] = useState<Choice[] | null>(null);
  const [error, setError] = useState("");
  const id = useId();
  const requestId = request?.id;

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  useEffect(() => {
    if (!choosing) return;
    let active = true;
    void (async () => {
      if (requestId) {
        const res = await api<RequestDetail>(`/api/requests/${requestId}`);
        if (!active) return;
        if (!res.ok) return void (onAuthFailure(res) || setError(res.message));
        const open = res.data.canPayForOthers ? res.data.participants.filter((p) => !p.isMe && BigInt(p.remainingMinor) > 0n) : [];
        setPeople(open.map((p) => ({ id: p.userId, displayName: p.displayName, allocationId: p.allocationId, owesMinor: p.remainingMinor })));
        return;
      }
      const all: DirectoryUser[] = [];
      let cursor: string | null = null;
      do {
        const next: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
        const res = await api<{ users: DirectoryUser[]; nextCursor: string | null }>(`/api/users?group=${groupId}&for=payers&limit=100${next}`);
        if (!active) return;
        if (!res.ok) return void (onAuthFailure(res) || setError(res.message));
        all.push(...res.data.users);
        cursor = res.data.nextCursor;
      } while (cursor);
      setPeople(all);
    })();
    return () => {
      active = false;
    };
  }, [choosing, groupId, requestId, onAuthFailure]);

  return (
    <dialog ref={ref} className="modal" aria-labelledby={`${id}-title`} onClose={onClose}>
      <div className="dialog-box confirm cancel-confirm">
        <h2 id={`${id}-title`} className="confirm__title">
          {choosing ? "Who are you paying for?" : "Pay as other?"}
        </h2>
        {!choosing ? (
          <ul className="cancel-confirm__list">
            <li>You&apos;ll record a payment on someone else&apos;s share.</li>
            <li>The history will show that you recorded it for them.</li>
            <li>A recorded payment can&apos;t be undone.</li>
          </ul>
        ) : error ? (
          <p className="field__error" role="alert">
            {error}
          </p>
        ) : !people ? (
          <p className="confirm__body" role="status">
            Loading people…
          </p>
        ) : people.length === 0 ? (
          <p className="confirm__body">{request ? `No one else owes anything on ${request.payName}.` : "There's no one else in this group yet."}</p>
        ) : (
          <ul className="pick">
            {people.map((p, i) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="btn btn--paper btn--sm btn--block pick__opt"
                  autoFocus={i === 0}
                  onClick={() => {
                    ref.current?.close();
                    onPick({ id: p.id, displayName: p.displayName, allocationId: p.allocationId });
                  }}
                >
                  <span className="btn__face">
                    <span className="pick__name">{p.displayName}</span>
                    {p.owesMinor ? (
                      <span className="pick__owes">
                        owes <Money minor={p.owesMinor} />
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="confirm__actions">
          <button type="button" className="btn btn--paper btn--sm" onClick={() => ref.current?.close()}>
            <span className="btn__face">Exit</span>
          </button>
          {!choosing ? (
            <button type="button" className="btn btn--gold btn--sm" onClick={() => setChoosing(true)} autoFocus>
              <span className="btn__face">Confirm</span>
            </button>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}
