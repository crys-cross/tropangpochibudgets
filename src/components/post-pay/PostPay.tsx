"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, newIdempotencyKey } from "@/lib/api";
import { useAuthFailure } from "@/lib/useAuthFailure";
import { useLiveRefresh } from "@/lib/useLiveRefresh";
import { Money, useMoney, useSettings } from "@/lib/settings";
import { formatCalendarDate, formatInstant } from "@/shared/dates";
import { minorToDecimal, parseDecimalToMinor, type ParseResult } from "@/shared/money";
import { RequestDetailView } from "../detail/RequestDetailView";
import type { RequestDetail, BatchPaymentResult, PayCard, PayableList } from "@/shared/dto";
import { CoinMeter, DueLine, StatusTag } from "../cards/PayCardView";
import { PochiAvatar, PochiMascot, type Reaction } from "../Pochi";
import { BangIcon, CheckIcon, CoinIcon, SparkleIcon } from "../icons";
import { PixelLink } from "../transition/PixelLink";

type Stage = "form" | "saving" | "done";

/** allocationId → the amount text the user typed for that share. Insertion order is irrelevant;
 *  rows always render in the list's own (urgency) order. */
type Selection = Map<string, string>;

type Row = {
  id: string;
  card: PayCard;
  input: string;
  parsed: ParseResult;
  remaining: bigint;
  /** Amount that counts toward "Paying now": valid and within the share, else 0. */
  counted: bigint;
};

const shareId = (c: PayCard) => c.myShare!.allocationId;

export function PostPay({ initial, preselect }: { initial: PayableList; preselect: string | null }) {
  const { currencyExponent, timezone } = useSettings();
  const fmt = useMoney();
  const onAuthFailure = useAuthFailure();
  const [list, setList] = useState(initial);
  const fullAmount = useCallback((c: PayCard) => minorToDecimal(c.myShare!.remainingMinor, currencyExponent), [currencyExponent]);
  const [selection, setSelection] = useState<Selection>(() => {
    const first = initial.cards.find((c) => c.myShare?.allocationId === preselect) ?? initial.cards[0];
    return new Map(first?.myShare ? [[first.myShare.allocationId, fullAmount(first)]] : []);
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  const [stage, setStage] = useState<Stage>("form");
  const [key, setKey] = useState(() => newIdempotencyKey());
  const [result, setResult] = useState<{ res: BatchPaymentResult; names: Record<string, string>; owedAfter: string } | null>(null);
  const [notice, setNotice] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const [pochi, setPochi] = useState<{ r: Reaction; beat: number }>({ r: "idle", beat: 0 });
  const [loadState, setLoadState] = useState<"ready" | "error">("ready");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const selectionRef = useRef(selection);
  useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);

  // ---- derived tally -------------------------------------------------------
  const rows: Row[] = list.cards
    .filter((c) => c.myShare && selection.has(c.myShare.allocationId))
    .map((card) => {
      const id = shareId(card);
      const input = selection.get(id)!;
      const parsed = parseDecimalToMinor(input, currencyExponent);
      const remaining = BigInt(card.myShare!.remainingMinor);
      const counted = parsed.ok && parsed.minor <= remaining ? parsed.minor : 0n;
      return { id, card, input, parsed, remaining, counted };
    });
  const totalOwed = BigInt(list.totalOwedMinor);
  const payingNow = rows.reduce((s, r) => s + r.counted, 0n);
  const leftAfter = totalOwed - payingNow;

  /** Any change to what would be submitted is a new intended submission → new key. */
  function changeSelection(fn: (prev: Selection) => Selection) {
    setSelection((prev) => fn(new Map(prev)));
    setKey(newIdempotencyKey());
  }

  // ---- data ----------------------------------------------------------------
  const refresh = useCallback(async () => {
    const res = await api<PayableList>("/api/payable-requests?limit=50");
    if (res.ok) {
      setList(res.data);
      setLoadState("ready");
      // Drop selections for shares that are no longer open; keep the user's typed amounts otherwise.
      const live = new Set(res.data.cards.map((c) => c.myShare?.allocationId));
      const prev = selectionRef.current;
      if ([...prev.keys()].some((id) => !live.has(id))) {
        setSelection(new Map([...prev].filter(([id]) => live.has(id))));
        setKey(newIdempotencyKey());
      }
      return res.data;
    }
    if (!onAuthFailure(res)) setLoadState("error");
    return null;
  }, [onAuthFailure]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useLiveRefresh(() => {
    if (stage === "form") void refresh();
  }, timezone);

  // ---- interactions ----------------------------------------------------------
  function toggle(card: PayCard) {
    const id = shareId(card);
    changeSelection((m) => {
      if (m.has(id)) m.delete(id);
      else m.set(id, fullAmount(card));
      return m;
    });
    setErrors(({ [id]: _drop, ...rest }) => rest);
    setNotice(null);
    setPochi((p) => ({ r: "hop", beat: p.beat + 1 }));
  }

  function setAmount(id: string, value: string) {
    changeSelection((m) => m.set(id, value));
    setErrors(({ [id]: _drop, ...rest }) => rest);
  }

  function rowError(r: Row): string | null {
    if (!r.parsed.ok) return r.parsed.error;
    if (r.parsed.minor > r.remaining) return `That's more than the ${fmt(r.remaining)} you have left here.`;
    return null;
  }

  /** Over-the-share errors show while typing; format errors wait until the field is left. */
  function visibleError(r: Row): string | null {
    if (errors[r.id]) return errors[r.id]!;
    const e = rowError(r);
    if (!e) return null;
    if (r.parsed.ok || touched.has(r.id)) return e;
    return null;
  }

  function review(e: FormEvent) {
    e.preventDefault();
    if (rows.length === 0) return;
    const next: Record<string, string> = {};
    for (const r of rows) {
      const err = rowError(r);
      if (err) next[r.id] = err;
    }
    setErrors(next);
    const firstBad = rows.find((r) => next[r.id]);
    if (firstBad) {
      document.getElementById(`amount-${firstBad.id}`)?.focus();
      return;
    }
    dialogRef.current?.showModal();
  }

  async function record() {
    if (rows.length === 0 || rows.some((r) => rowError(r))) return;
    const names = Object.fromEntries(rows.map((r) => [r.id, shareName(r.card)]));
    const owedBefore = totalOwed;
    setStage("saving");
    const res = await api<BatchPaymentResult>("/api/payments/batch", {
      method: "POST",
      body: { items: rows.map((r) => ({ allocationId: r.id, amountMinor: r.counted.toString() })) },
      idempotencyKey: key,
    });
    dialogRef.current?.close();
    if (res.ok) {
      setResult({ res: res.data, names, owedAfter: (owedBefore - BigInt(res.data.totalMinor)).toString() });
      setStage("done");
      setKey(newIdempotencyKey());
      setSelection(new Map());
      setTouched(new Set());
      setPochi((p) => ({ r: "cheer", beat: p.beat + 1 }));
      void refresh().then((fresh) => {
        if (fresh) setResult((r) => (r ? { ...r, owedAfter: fresh.totalOwedMinor } : r));
      });
      requestAnimationFrame(() => document.getElementById("result-title")?.focus());
      return;
    }
    setStage("form");
    if (onAuthFailure(res)) return;
    setPochi((p) => ({ r: "shake", beat: p.beat + 1 }));
    if (res.status === 0 || res.status >= 500) {
      // Unknown outcome: keep the same key so a retry can never record anything twice.
      setNotice({
        tone: "error",
        text: `${res.message} Retrying is safe: the same submission won't be recorded twice.`,
      });
      return;
    }
    setKey(newIdempotencyKey());
    if (res.code === "REQUEST_CANCELLED" || res.code === "STALE_SHARE") {
      await refresh();
      setNotice({ tone: "info", text: `${res.message} It was removed from your selection. Nothing was recorded. Review and submit again.` });
      return;
    }
    if (res.code === "AMOUNT_EXCEEDS_REMAINING" || res.code === "ALREADY_SETTLED") {
      const failedId = res.fields?.allocationId;
      const name = (failedId && names[failedId]) || "One of your shares";
      const fresh = await refresh();
      const now = fresh?.cards.find((c) => c.myShare?.allocationId === failedId);
      if (now?.myShare && failedId) {
        setSelection((m) => new Map(m).set(failedId, fullAmount(now)));
        setNotice({
          tone: "info",
          text: `${name} changed since you opened this page. You now have ${fmt(now.myShare.remainingMinor)} left on it, so its amount was reset. Nothing was recorded. Review and submit again.`,
        });
      } else {
        setNotice({
          tone: "info",
          text: `${name} is already fully recorded, so it was removed from your selection. Nothing was recorded. Review and submit again.`,
        });
      }
      return;
    }
    setNotice({ tone: "error", text: res.message });
  }

  function recordAnother() {
    const first = list.cards[0];
    setResult(null);
    setStage("form");
    setNotice(null);
    setErrors({});
    changeSelection(() => new Map(first?.myShare ? [[shareId(first), fullAmount(first)]] : []));
  }

  const symbol = fmt(0n).replace(/[\d.,\s]/g, "");
  const count = rows.length;

  return (
    <div className="form-page">
      <header className="page-head">
        <div className="page-head__text">
          <h1 className="page-title" data-page-heading tabIndex={-1}>
            Post pay
          </h1>
          <p className="page-intro">
            Record payments you made toward your shares. Pick one or more. This updates the shared record right away. It doesn&apos;t
            send money.
          </p>
        </div>
      </header>

      {stage === "done" && result ? (
        <PaymentDone
          result={result.res}
          names={result.names}
          owedAfter={result.owedAfter}
          pochi={pochi}
          hasMore={list.cards.length > 0}
          onAnother={recordAnother}
        />
      ) : list.cards.length === 0 ? (
        <div className="panel">
          {loadState === "error" ? (
            <div className="board__state">
              <div className="notice notice--error" role="alert">
                <BangIcon size={8} />
                <span>Couldn&apos;t load your open shares.</span>
              </div>
              <button type="button" className="btn btn--sm" onClick={() => refresh()}>
                <span className="btn__face">Try again</span>
              </button>
            </div>
          ) : (
            <div className="empty">
              <PochiMascot size={256} pose="sit" reaction="idle" />
              <div className="empty__text">
                <h2 className="empty__title">You&apos;re all paid up</h2>
                <p>You have no open shares to record. When someone adds you to a request, it shows up here.</p>
                <PixelLink href="/" className="btn btn--sm empty__cta" variant="run-right" label="Home">
                  <span className="btn__face">Back to dashboard</span>
                </PixelLink>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="pay-grid">
          <section className="share-list" aria-labelledby="shares-title">
            <h2 id="shares-title" className="section-title">
              Your open shares
            </h2>
            <p className="share-list__hint">Select every share you paid.</p>
            <div role="group" aria-labelledby="shares-title" className="share-options">
              {list.cards.map((c) => {
                const id = shareId(c);
                const on = selection.has(id);
                return (
                  <div className="share-wrap" key={id}>
                    <label className={`share-opt share-opt--${c.status}`} data-on={on}>
                      <input type="checkbox" name="share" value={id} checked={on} onChange={() => toggle(c)} />
                      <span className="share-opt__body">
                        <span className="share-opt__top">
                          <StatusTag status={c.status} />
                          <span className="share-opt__due">
                            <DueLine card={c} today={list.businessDate} />
                          </span>
                        </span>
                        <span className="share-opt__head">
                          <span className="share-opt__box" aria-hidden="true">
                            <CheckIcon size={13} />
                          </span>
                          <span className="share-opt__name">{shareName(c)}</span>
                        </span>
                        <span className="share-opt__left">
                          <span>You have left</span>
                          <Money minor={c.myShare!.remainingMinor} className="share-opt__amt" />
                        </span>
                      </span>
                    </label>
                    <button type="button" className="link share-details" aria-haspopup="dialog"
                      aria-label={`Details for ${shareName(c)}`} onClick={() => setPreviewId(c.id)}>Details</button>
                  </div>
                );
              })}
            </div>
            {list.nextCursor ? (
              <p className="field__hint">Showing your 50 most urgent shares. Your total includes all {list.openShareCount}.</p>
            ) : null}
            {/* Phone-width mirror of the tally, pinned while the list scrolls. The panel's tally is
                the announced one, so this copy is hidden from assistive tech. */}
            <div className="pay-dock" aria-hidden="true">
              <div>
                <span className="pay-dock__label">
                  Paying now{count > 0 ? ` (${count})` : ""}
                </span>
                <span key={payingNow.toString()} className="pay-dock__value pay-tally__tick num">
                  {fmt(payingNow)}
                </span>
              </div>
              <div>
                <span className="pay-dock__label">Left after</span>
                <span key={leftAfter.toString()} className="pay-dock__value pay-tally__tick num">
                  {fmt(leftAfter)}
                </span>
              </div>
            </div>
          </section>

          <form className="panel pay-form" onSubmit={review} noValidate aria-labelledby="pay-title">
            <div className="pay-form__head">
              <PochiAvatar size={64} reaction={pochi.r} beat={pochi.beat} />
              <div>
                <h2 id="pay-title" className="panel-title">
                  {count === 0 ? "Pick what you paid" : count === 1 ? "Paying 1 share" : `Paying ${count} shares`}
                </h2>
                <p className="pay-form__due">
                  {count === 0 ? "Select shares on the list to add them here." : "Each starts at the full amount you have left."}
                </p>
              </div>
            </div>

            <Tally owed={totalOwed} paying={payingNow} left={leftAfter} shares={list.openShareCount} />

            {count > 0 ? (
              <ul className="pay-items" aria-label="Amounts to record">
                {rows.map((r) => {
                  const err = visibleError(r);
                  return (
                    <li key={r.id} className="pay-item" data-bad={!!err}>
                      <div className="pay-item__head">
                        <div className="pay-item__title">
                          <span className="pay-item__name">{shareName(r.card)}</span>
                          <span className="pay-item__meta">
                            Due {formatCalendarDate(r.card.dueDate, { year: undefined })}. {fmt(r.remaining)} left.
                          </span>
                        </div>
                        <button type="button" className="pay-item__remove" onClick={() => toggle(r.card)}>
                          Remove<span className="sr-only"> {shareName(r.card)}</span>
                        </button>
                      </div>
                      <label className="sr-only" htmlFor={`amount-${r.id}`}>
                        Amount you paid toward {shareName(r.card)}
                      </label>
                      <div className="input-money">
                        <span className="input-money__symbol" aria-hidden="true">
                          {symbol}
                        </span>
                        <input
                          id={`amount-${r.id}`}
                          className="input"
                          inputMode="decimal"
                          autoComplete="off"
                          value={r.input}
                          onChange={(e) => setAmount(r.id, e.target.value)}
                          onBlur={() => setTouched((t) => new Set(t).add(r.id))}
                          aria-invalid={!!err}
                          aria-describedby={`amount-err-${r.id}`}
                        />
                      </div>
                      <span id={`amount-err-${r.id}`} className="field__error" role={err ? "alert" : undefined}>
                        {err ? (
                          <>
                            <BangIcon size={6} />
                            {err}
                          </>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            {count > 0 ? (
              <p className="field__hint pay-form__hint">Lower an amount to record a partial payment on that share.</p>
            ) : null}

            {notice ? (
              <div className={`notice ${notice.tone === "error" ? "notice--error" : ""}`} role="alert">
                <BangIcon size={8} />
                <span>{notice.text}</span>
              </div>
            ) : null}

            <button type="submit" className="btn btn--gold btn--block submit-btn" disabled={stage === "saving" || count === 0}>
              <span className="btn__face">{count > 1 ? `Review ${count} payments` : "Review payment"}</span>
            </button>
          </form>
        </div>
      )}

      {previewId && <SharePreview id={previewId} close={() => setPreviewId(null)} />}
      <dialog ref={dialogRef} className="modal" aria-labelledby="confirm-title" onCancel={(e) => stage === "saving" && e.preventDefault()}>
        {count > 0 ? (
          <div className="dialog-box confirm">
            <span className="confirm__coin" aria-hidden="true">
              <CoinIcon size={48} />
            </span>
            <h2 id="confirm-title" className="confirm__title">
              Record <span className="num">{fmt(payingNow)}</span>?
            </h2>
            <ul className="confirm__list">
              {rows.map((r) => (
                <li key={r.id}>
                  <span className="confirm__name">{shareName(r.card)}</span>
                  <span className="num">{fmt(r.counted)}</span>
                </li>
              ))}
            </ul>
            <p className="confirm__body">
              {count > 1 ? "These count" : "It counts"} immediately and everyone in the group can see {count > 1 ? "them" : "it"}. This app
              keeps the record only; it does not send money.
            </p>
            <p className="confirm__body">
              {leftAfter > 0n ? (
                <>
                  You&apos;ll still owe <strong>{fmt(leftAfter)}</strong> across your open shares.
                </>
              ) : (
                "This clears everything you owe."
              )}
            </p>
            <div className="confirm__actions">
              <button type="button" className="btn btn--paper btn--sm" onClick={() => dialogRef.current?.close()} disabled={stage === "saving"}>
                <span className="btn__face">Go back</span>
              </button>
              <button type="button" className="btn btn--gold" onClick={record} disabled={stage === "saving"} autoFocus>
                <span className="btn__face">{stage === "saving" ? "Recording…" : count > 1 ? `Record ${count} payments` : "Record payment"}</span>
              </button>
            </div>
          </div>
        ) : null}
      </dialog>
    </div>
  );
}

/** Owed − paying now = left after. The two live figures re-key on change so they "tick". */
function Tally({ owed, paying, left, shares }: { owed: bigint; paying: bigint; left: bigint; shares: number }) {
  const fmt = useMoney();
  return (
    <div className="pay-tally" aria-live="polite" aria-atomic="true">
      <dl className="pay-tally__sum">
        <div className="pay-tally__row">
          <dt>
            Total you owe
            <span className="pay-tally__sub">
              {shares} open share{shares === 1 ? "" : "s"}
            </span>
          </dt>
          <dd className="num">{fmt(owed)}</dd>
        </div>
        <div className="pay-tally__row pay-tally__row--paying">
          <dt>Paying now</dt>
          <dd className="num">
            <span className="pay-tally__op" aria-hidden="true">
              −
            </span>
            <span key={paying.toString()} className="pay-tally__tick">
              {fmt(paying)}
            </span>
          </dd>
        </div>
        <div className="pay-tally__row pay-tally__row--left">
          <dt>Left after</dt>
          <dd className="num">
            <span key={left.toString()} className="pay-tally__tick">
              {fmt(left)}
            </span>
          </dd>
        </div>
      </dl>
      <CoinMeter paid={paying.toString()} total={owed.toString()} />
    </div>
  );
}

function PaymentDone({
  result: r,
  names,
  owedAfter,
  pochi: p,
  hasMore,
  onAnother,
}: {
  result: BatchPaymentResult;
  names: Record<string, string>;
  owedAfter: string;
  pochi: { r: Reaction; beat: number };
  hasMore: boolean;
  onAnother: () => void;
}) {
  const fmt = useMoney();
  const { timezone } = useSettings();
  const many = r.items.length > 1;
  const settled = r.items.filter((i) => i.allocation.remainingMinor === "0").length;
  const nameOf = (i: BatchPaymentResult["items"][number]) => names[i.allocation.allocationId] ?? i.request.payName;
  return (
    <section className="panel done" aria-labelledby="result-title">
      <div className="done__stage" aria-hidden="true">
        <span className="done__coin">
          <CoinIcon size={48} />
        </span>
        <span className="done__spark done__spark--a">
          <SparkleIcon size={21} />
        </span>
        <span className="done__spark done__spark--b">
          <SparkleIcon size={14} />
        </span>
        <PochiMascot size={256} reaction={p.r} beat={p.beat} />
      </div>
      <div className="done__text">
        <h2 id="result-title" className="done__title" tabIndex={-1}>
          {many ? "Payments recorded" : "Payment recorded"}
        </h2>
        <p className="done__line">
          <strong>{fmt(r.totalMinor)}</strong> toward {many ? `${r.items.length} shares` : nameOf(r.items[0]!)}, recorded{" "}
          {formatInstant(r.recordedAt, timezone)}.
        </p>
        <dl className="stats done__stats">
          <div>
            <dt>Recorded now</dt>
            <dd>
              <Money minor={r.totalMinor} />
            </dd>
          </div>
          <div>
            <dt>Shares settled</dt>
            <dd>
              {settled} of {r.items.length}
            </dd>
          </div>
          <div>
            <dt>You still owe</dt>
            <dd>
              <Money minor={owedAfter} />
            </dd>
          </div>
        </dl>
        <ul className="done__list">
          {r.items.map((i) => (
            <li key={i.payment.id} className="done__request">
              <StatusTag status={i.request.status} />
              <span>
                {many ? (
                  <PixelLink href={`/requests/${i.request.id}`} className="link done__link" variant="peek">
                    {nameOf(i)}
                  </PixelLink>
                ) : (
                  <strong>{nameOf(i)}</strong>
                )}
                {": "}
                {fmt(i.payment.amountMinor)} recorded.{" "}
                {i.allocation.remainingMinor === "0" ? "Your share is settled." : `${fmt(i.allocation.remainingMinor)} of your share left.`}{" "}
                {i.request.status === "paid"
                  ? "Everyone's share is recorded, so it moved to Paid."
                  : `${i.request.settledCount} of ${i.request.participantCount} people settled.`}
              </span>
            </li>
          ))}
        </ul>
        <div className="done__actions">
          {hasMore ? (
            <button type="button" className="btn btn--gold btn--sm" onClick={onAnother}>
              <span className="btn__face">Record more</span>
            </button>
          ) : null}
          {!many ? (
            <PixelLink href={`/requests/${r.items[0]!.request.id}`} className="btn btn--paper btn--sm" variant="peek">
              <span className="btn__face">View details</span>
            </PixelLink>
          ) : null}
          <PixelLink href="/" className="btn btn--sm" variant="run-right" label="Home">
            <span className="btn__face">Back to dashboard</span>
          </PixelLink>
        </div>
      </div>
    </section>
  );
}

function shareName(card: PayCard) {
  return `${card.payName} – ${card.requesterName}`;
}

function SharePreview({ id, close }: { id: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState<RequestDetail | null>(null);
  const [error, setError] = useState("");
  const onAuthFailure = useAuthFailure();
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    let active = true;
    void api<RequestDetail>(`/api/requests/${id}`).then((res) => {
      if (!active) return;
      if (res.ok) setDetail(res.data);
      else if (!onAuthFailure(res)) setError(res.message);
    });
    return () => { active = false; };
  }, [id, onAuthFailure]);
  return (
    <dialog className="modal share-preview" ref={dialog} aria-label="Request details" onClose={close}>
      <div className="dialog-box">
        <button type="button" className="btn btn--paper btn--sm" aria-label="Close details" onClick={() => dialog.current?.close()}>
          <span className="btn__face">×</span>
        </button>
        {detail ? <RequestDetailView initial={detail} justCreated={false} preview /> : <p role="status">{error || "Loading details…"}</p>}
      </div>
    </dialog>
  );
}
