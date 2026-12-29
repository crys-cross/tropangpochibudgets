"use client";

import { useCallback, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useAuthFailure } from "@/lib/useAuthFailure";
import { useLiveRefresh } from "@/lib/useLiveRefresh";
import { Money, useMoney, useSettings } from "@/lib/settings";
import { formatCalendarDate, formatInstant } from "@/shared/dates";
import type { PaymentEntry, RequestDetail } from "@/shared/dto";
import { CoinMeter, DueLine, StatusTag } from "../cards/PayCardView";
import { PochiAvatar } from "../Pochi";
import { BangIcon, CheckIcon, CoinIcon, CrossIcon, SparkleIcon } from "../icons";
import { RequestPayForm, type RequestFormProps } from "../request-pay/RequestPayForm";
import { PayForOthersDialog } from "../post-pay/PayForOthersDialog";
import { PixelLink } from "../transition/PixelLink";
import { useTransitionNav } from "../transition/TransitionProvider";
import { postPayUrl } from "@/shared/group-links";

export function RequestDetailView({ initial, justCreated, editor, preview = false }: { editor?: RequestFormProps; preview?: boolean; initial: RequestDetail; justCreated: boolean }) {
  const { timezone } = useSettings();
  const fmt = useMoney();
  const onAuthFailure = useAuthFailure();
  const { navigate } = useTransitionNav();
  const [payingFor, setPayingFor] = useState(false);
  const [d, setD] = useState(initial);
  // Freeze the version being edited even if live refresh sees a newer payment.
  const [editing, setEditing] = useState<RequestDetail | null>(null);
  const [saved, setSaved] = useState(false);
  const [olderHistory, setOlderHistory] = useState<PaymentEntry[]>([]);
  const [historyCursor, setHistoryCursor] = useState(initial.historyNextCursor);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [showCreated, setShowCreated] = useState(justCreated);
  const cancelRef = useRef<HTMLDialogElement>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [justCancelled, setJustCancelled] = useState(false);

  const refresh = useCallback(async () => {
    const res = await api<RequestDetail>(`/api/requests/${initial.id}`);
    if (res.ok) {
      setD(current => current.revision > res.data.revision ? current : res.data);
      // Older pages stay as loaded; newer payments arrive in the first page.
      setOlderHistory((older) => older.filter((o) => !res.data.history.some((h) => h.id === o.id)));
      if (olderHistory.length === 0) setHistoryCursor(res.data.historyNextCursor);
    } else onAuthFailure(res);
  }, [initial.id, onAuthFailure, olderHistory.length]);

  useLiveRefresh(() => void refresh(), timezone);

  async function loadOlder() {
    if (!historyCursor) return;
    setLoadingHistory(true);
    setHistoryError(false);
    const res = await api<RequestDetail>(`/api/requests/${d.id}?historyCursor=${encodeURIComponent(historyCursor)}`);
    setLoadingHistory(false);
    if (res.ok) {
      setOlderHistory((o) => [...o, ...res.data.history]);
      setHistoryCursor(res.data.historyNextCursor);
    } else if (!onAuthFailure(res)) setHistoryError(true);
  }

  async function confirmCancel() {
    setCancelling(true);
    setCancelError("");
    const res = await api<{ request: RequestDetail }>(`/api/requests/${d.id}/cancel`, { method: "POST" });
    setCancelling(false);
    if (res.ok) {
      cancelRef.current?.close();
      setD(res.data.request);
      setShowCreated(false);
      setJustCancelled(true);
      requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-page-heading]")?.focus());
    } else if (!onAuthFailure(res)) {
      setCancelError(res.message);
      void refresh(); // e.g. it became fully paid in the meantime
    }
  }

  function showHeading() {
    requestAnimationFrame(() => {
      window.scrollTo(0, 0);
      document.querySelector<HTMLElement>("[data-page-heading]")?.focus({ preventScroll: true });
    });
  }

  if (editing && editor) {
    return <RequestPayForm {...editor} edit={{
      request: editing,
      finish: (updated) => {
        setEditing(null);
        if (updated) {
          setD(updated);
          setHistoryCursor(updated.historyNextCursor);
          setOlderHistory([]);
          setShowCreated(false);
          setSaved(true);
        } else void refresh();
        showHeading();
      },
    }} />;
  }

  const share = d.myShare;
  const cancelled = d.status === "cancelled";
  const owes = share && BigInt(share.remainingMinor) > 0n && (d.status === "active" || d.status === "overdue");
  const history = [...d.history, ...olderHistory];

  return (
    <div className="detail">
      {saved && !cancelled && <div role="status" className="notice notice--success created-note">Changes saved.</div>}
      {showCreated ? (
        <div className="notice notice--success created-note" role="status">
          <SparkleIcon size={14} />
          <span>
            <strong>Request created.</strong> It&apos;s on the dashboard under {d.status === "overdue" ? "Overdue" : "Active"}.{" "}
            <button type="button" className="link" onClick={() => setShowCreated(false)}>
              Dismiss
            </button>
          </span>
        </div>
      ) : null}

      {justCancelled ? (
        <div className="notice created-note" role="status">
          <CrossIcon size={10} />
          <span>
            <strong>Request cancelled.</strong> It&apos;s on the dashboard under Cancelled. Payments already recorded stay in the history.{" "}
            <button type="button" className="link" onClick={() => setJustCancelled(false)}>
              Dismiss
            </button>
          </span>
        </div>
      ) : null}

      <header className="page-head detail-head">
        <div className="page-head__text">
          <div className="detail-head__meta">
            <StatusTag status={d.status} />
            <span className="detail-head__due">
              <DueLine card={d} today={d.businessDate} />
            </span>
          </div>
          <h1 className="page-title" data-page-heading tabIndex={-1}>
            {d.payName}
          </h1>
          <p className="page-intro">
            Requested by {d.requesterName} on {formatInstant(d.createdAt, timezone).replace(/,? \d+:\d+.*$/, "")}. Due{" "}
            {formatCalendarDate(d.dueDate)}. {d.splitMode === "even" ? "Split evenly." : "Custom split."}
            {d.delegated && <> Entered by {d.creatorName}.</>} Group: {d.group.name}.
          </p>
        </div>
        {!preview && d.canCancel ? (
          <div className="detail-head__actions">
            {editor && (
              <button type="button" className="btn btn--paper btn--sm" onClick={() => {
                setSaved(false);
                setEditing(d);
                showHeading();
              }}>
                <span className="btn__face">Edit</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn--paper btn--sm"
              aria-haspopup="dialog"
              onClick={() => {
                setCancelError("");
                cancelRef.current?.showModal();
              }}
            >
              <span className="btn__face">
                <CrossIcon size={10} />
                Cancel request
              </span>
            </button>
          </div>
        ) : null}
      </header>

      <div className="detail-grid">
        <div className="detail-main">
          <section className="panel" aria-labelledby="totals-title">
            <h2 id="totals-title" className="panel-title">
              Totals
            </h2>
            {d.description ? <p className="detail-desc">{d.description}</p> : null}
            <CoinMeter paid={d.paidMinor} total={d.totalMinor} />
            <dl className="stats">
              <div>
                <dt>Total</dt>
                <dd>
                  <Money minor={d.totalMinor} />
                </dd>
              </div>
              <div>
                <dt>Recorded</dt>
                <dd>
                  <Money minor={d.paidMinor} />
                </dd>
              </div>
              <div>
                <dt>Remaining</dt>
                <dd>
                  <Money minor={d.remainingMinor} />
                </dd>
              </div>
            </dl>
            <p className="pay-card__settled">
              {d.settledCount} of {d.participantCount} settled
            </p>
          </section>

          <section className="panel" aria-labelledby="people-title">
            <h2 id="people-title" className="panel-title">
              Everyone&apos;s share
            </h2>
            <div className="table-wrap">
              <table className="ptable">
                <thead>
                  <tr>
                    <th scope="col">Person</th>
                    <th scope="col" className="r">
                      Share
                    </th>
                    <th scope="col" className="r">
                      Paid
                    </th>
                    <th scope="col" className="r">
                      Left
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.participants.map((p) => {
                    const settled = BigInt(p.remainingMinor) === 0n;
                    return (
                      <tr key={p.userId} data-me={p.isMe}>
                        <th scope="row">
                          <span className="ptable__name">
                            {p.displayName}
                            {p.isMe ? <span className="chip__you">you</span> : null}
                          </span>
                          <span className={`ptable__state ${settled ? "is-settled" : cancelled ? "is-cancelled" : "is-owing"}`}>
                            {settled ? (
                              <>
                                <CheckIcon size={11} /> Settled
                              </>
                            ) : cancelled ? (
                              <>
                                <CrossIcon size={8} /> Unpaid {fmt(p.remainingMinor)}
                              </>
                            ) : (
                              <>
                                <BangIcon size={5} /> Owes {fmt(p.remainingMinor)}
                              </>
                            )}
                          </span>
                        </th>
                        <td className="r">
                          <Money minor={p.allocatedMinor} />
                        </td>
                        <td className="r">
                          <Money minor={p.paidMinor} />
                        </td>
                        <td className="r">
                          <Money minor={p.remainingMinor} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <div className="detail-side">
          {!preview && <section className="panel mine-panel" aria-labelledby="mine-title">
            <div className="preview-head">
              <PochiAvatar size={64} reaction="idle" />
              <h2 id="mine-title" className="panel-title">
                Your part
              </h2>
            </div>
            {share ? (
              <>
                <dl className="stats">
                  <div>
                    <dt>Share</dt>
                    <dd>
                      <Money minor={share.allocatedMinor} />
                    </dd>
                  </div>
                  <div>
                    <dt>Paid</dt>
                    <dd>
                      <Money minor={share.paidMinor} />
                    </dd>
                  </div>
                  <div>
                    <dt>Left</dt>
                    <dd>
                      <Money minor={share.remainingMinor} />
                    </dd>
                  </div>
                </dl>
                {owes ? (
                  <PixelLink href={postPayUrl(d.group.id, { allocation: share.allocationId })} className="btn btn--gold btn--block mine-panel__cta" variant="run-left">
                    <span className="btn__face">Pay my share</span>
                  </PixelLink>
                ) : cancelled ? (
                  <p className="mine-panel__done mine-panel__done--cancelled">
                    <CrossIcon size={10} /> This request was cancelled. No more payments can be recorded.
                  </p>
                ) : (
                  <p className="mine-panel__done">
                    <CheckIcon size={13} /> Your share is fully recorded.
                  </p>
                )}
              </>
            ) : (
              <p className="pay-card__unassigned">You are not assigned to this request.</p>
            )}
            {d.canPayForOthers ? (
              <button type="button" className="btn btn--sm btn--block mine-panel__other" aria-haspopup="dialog" onClick={() => setPayingFor(true)}>
                <span className="btn__face">Pay for others</span>
              </button>
            ) : null}
          </section>}

          <section className="panel" aria-labelledby="history-title">
            <h2 id="history-title" className="panel-title">
              History
            </h2>
            {history.length === 0 && !d.cancelledAt ? (
              <p className="history-empty">No payments recorded yet.</p>
            ) : (
              <ol className="history">
                {d.cancelledAt ? (
                  <li className="history__item history__item--cancel">
                    <CrossIcon size={14} className="history__coin" />
                    <span className="history__text">
                      <span>
                        Cancelled by <strong>{d.cancelledByName}</strong>
                      </span>
                      <time dateTime={d.cancelledAt} className="history__time">
                        {formatInstant(d.cancelledAt, timezone)}
                      </time>
                    </span>
                  </li>
                ) : null}
                {history.length === 0 ? (
                  <li className="history-empty history__item">No payments were recorded before it was cancelled.</li>
                ) : null}
                {history.map((h) => (
                  <li key={h.id} className="history__item">
                    <CoinIcon size={20} className="history__coin" />
                    <span className="history__text">
                      <span>
                        {h.recordedByName ? (
                          <>
                            <strong>{h.recordedByName}</strong> for <strong>{h.payerName}</strong>
                          </>
                        ) : (
                          <strong>{h.payerName}</strong>
                        )}{" "}
                        recorded <strong className="num">{fmt(h.amountMinor)}</strong>
                      </span>
                      <time dateTime={h.recordedAt} className="history__time">
                        {formatInstant(h.recordedAt, timezone)}
                      </time>
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {historyCursor ? (
              <button type="button" className="btn btn--paper btn--sm history__more" onClick={loadOlder} disabled={loadingHistory}>
                <span className="btn__face">{loadingHistory ? "Loading…" : "Show older payments"}</span>
              </button>
            ) : null}
            {historyError ? (
              <p className="field__error" role="alert">
                Couldn&apos;t load older payments. Try again.
              </p>
            ) : null}
            <p className="field__hint history__note">Times are when each entry was saved in the app, shown in {timezone.replace("_", " ")} time.</p>
          </section>
        </div>
      </div>

      {payingFor ? (
        <PayForOthersDialog
          groupId={d.group.id}
          request={d}
          onClose={() => setPayingFor(false)}
          onPick={(p) => navigate(postPayUrl(d.group.id, { owner: p.id, allocation: p.allocationId }), { variant: "run-left" })}
        />
      ) : null}

      {!preview && (d.canCancel || cancelling) ? (
        <dialog ref={cancelRef} className="modal" aria-labelledby="cancel-title" onCancel={(e) => cancelling && e.preventDefault()}>
          <div className="dialog-box confirm cancel-confirm">
            <h2 id="cancel-title" className="confirm__title">
              Cancel &ldquo;{d.payName}&rdquo;?
            </h2>
            <ul className="cancel-confirm__list">
              <li>No one can record new payments on it.</li>
              <li>
                {BigInt(d.paidMinor) > 0n
                  ? `The ${fmt(d.paidMinor)} already recorded stays in its history.`
                  : "Nothing has been recorded on it yet."}
              </li>
              <li>The history will show it was cancelled by you. This can&apos;t be undone.</li>
            </ul>
            {cancelError ? (
              <p className="field__error" role="alert">
                {cancelError}
              </p>
            ) : null}
            <div className="confirm__actions">
              <button type="button" className="btn btn--paper btn--sm" onClick={() => cancelRef.current?.close()} disabled={cancelling} autoFocus>
                <span className="btn__face">Keep request</span>
              </button>
              <button type="button" className="btn btn--berry btn--sm" onClick={confirmCancel} disabled={cancelling}>
                <span className="btn__face">{cancelling ? "Cancelling…" : "Cancel request"}</span>
              </button>
            </div>
          </div>
        </dialog>
      ) : null}
    </div>
  );
}
