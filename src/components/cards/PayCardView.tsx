"use client";

import { Money, useSettings } from "@/lib/settings";
import { daysBetween, formatCalendarDate, formatInstant } from "@/shared/dates";
import type { PayCard, PayStatus } from "@/shared/dto";
import { BangIcon, CheckIcon, CrossIcon, HourglassIcon } from "../icons";
import { PixelLink } from "../transition/PixelLink";
import { postPayUrl } from "@/shared/group-links";

export function StatusTag({ status }: { status: PayStatus }) {
  if (status === "cancelled")
    return (
      <span className="tag tag--cancelled">
        <CrossIcon size={10} /> Cancelled
      </span>
    );
  if (status === "paid")
    return (
      <span className="tag tag--paid">
        <CheckIcon size={13} /> Paid
      </span>
    );
  if (status === "overdue")
    return (
      <span className="tag tag--overdue">
        <BangIcon size={6} /> Overdue
      </span>
    );
  return (
    <span className="tag tag--active">
      <HourglassIcon size={10} /> Active
    </span>
  );
}

/** HP-style 10-segment bar; decorative (amounts are always written out). */
export function CoinMeter({ paid, total }: { paid: string; total: string }) {
  const p = BigInt(paid);
  const t = BigInt(total);
  const tenths = t > 0n ? Number((p * 20n) / t) / 2 : 0; // half-segment precision
  let full = Math.floor(tenths);
  let half = tenths - full >= 0.5;
  if (p > 0n && full === 0 && !half) half = true;
  if (p < t && full === 10) {
    full = 9;
    half = true;
  }
  return (
    <div className="meter" aria-hidden="true">
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className="meter__seg" data-on={i < full} data-half={i === full && half} />
      ))}
    </div>
  );
}

export function DueLine({ card, today }: { card: PayCard; today: string }) {
  const { timezone } = useSettings();
  // Month and day only; the year appears only when it isn't the current one.
  const day = (iso: string) => {
    const full = formatInstant(iso, timezone).replace(/,? \d+:\d+.*$/, "");
    return full.endsWith(today.slice(0, 4)) ? full.replace(/,? \d{4}$/, "") : full;
  };
  if (card.status === "cancelled" && card.cancelledAt) {
    return <span>Cancelled {day(card.cancelledAt)}</span>;
  }
  if (card.status === "paid" && card.settledAt) {
    return (
      <span>
        Posted {day(card.createdAt)}, settled {day(card.settledAt)}
      </span>
    );
  }
  const diff = daysBetween(today, card.dueDate);
  const date = formatCalendarDate(card.dueDate, { year: undefined });
  if (card.status === "overdue") {
    const late = -diff;
    return (
      <span>
        Was due {date}
        <span className="due-late">
          {late} day{late === 1 ? "" : "s"} late
        </span>
      </span>
    );
  }
  if (diff === 0) return <span className="due-soon">Due today</span>;
  if (diff === 1) return <span className="due-soon">Due tomorrow</span>;
  return <span>Due {date}</span>;
}

type Props = {
  groupId: string;
  onPayForOthers: (card: PayCard) => void;
  card: PayCard;
  today: string;
  style?: React.CSSProperties;
  headingLevel?: "h2" | "h3";
};

export function PayCardView({ groupId, onPayForOthers, card, today, style, headingLevel: H = "h3" }: Props) {
  const share = card.myShare;
  const owes = share && BigInt(share.remainingMinor) > 0n && (card.status === "active" || card.status === "overdue");
  return (
    <article className={`card pay-card pay-card--${card.status}`} style={style} aria-labelledby={`card-${card.id}`}>
      <header className="pay-card__top">
        <StatusTag status={card.status} />
        <p className="pay-card__due">
          <DueLine card={card} today={today} />
        </p>
      </header>

      <H className="pay-card__title" id={`card-${card.id}`}>
        {card.payName}
      </H>
      {card.descriptionPreview ? <p className="pay-card__desc">{card.descriptionPreview}</p> : null}
      <p className="pay-card__by">Requested by {card.requesterName}</p>

      <CoinMeter paid={card.paidMinor} total={card.totalMinor} />
      <dl className="stats pay-card__stats">
        <div>
          <dt>Total</dt>
          <dd>
            <Money minor={card.totalMinor} />
          </dd>
        </div>
        <div>
          <dt>Recorded</dt>
          <dd>
            <Money minor={card.paidMinor} />
          </dd>
        </div>
        <div>
          <dt>Remaining</dt>
          <dd>
            <Money minor={card.remainingMinor} />
          </dd>
        </div>
      </dl>
      <p className="pay-card__settled">
        {card.settledCount} of {card.participantCount} settled
      </p>

      <div className="pay-card__mine">
        {share ? (
          <>
            <p className="pay-card__mine-title">Your share</p>
            <dl className="mine-grid">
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
          </>
        ) : (
          <p className="pay-card__unassigned">You are not assigned to this request.</p>
        )}
      </div>

      <footer className="pay-card__actions">
        <PixelLink href={`/requests/${card.id}`} className="btn btn--paper btn--sm" variant="peek">
          <span className="btn__face">
            View details<span className="sr-only"> for {card.payName}</span>
          </span>
        </PixelLink>
        {owes ? (
          <PixelLink href={postPayUrl(groupId, { allocation: share!.allocationId })} className="btn btn--gold btn--sm" variant="run-left">
            <span className="btn__face">
              Pay my share<span className="sr-only"> of {card.payName}</span>
            </span>
          </PixelLink>
        ) : null}
        {card.canPayForOthers ? (
          <button type="button" className="btn btn--sm pay-card__other" aria-haspopup="dialog" onClick={() => onPayForOthers(card)}>
            <span className="btn__face">
              Pay for other<span className="sr-only"> on {card.payName}</span>
            </span>
          </button>
        ) : null}
      </footer>
    </article>
  );
}
