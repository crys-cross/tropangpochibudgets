"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { api } from "@/lib/api";
import { useAuthFailure } from "@/lib/useAuthFailure";
import { useLiveRefresh } from "@/lib/useLiveRefresh";
import { useMoney, useSettings } from "@/lib/settings";
import { formatCalendarDate } from "@/shared/dates";
import { TABS, type BalanceLine, type DirectoryUser, type Me, type PayCard, type RequestList, type Tab } from "@/shared/dto";
import { PayCardView } from "../cards/PayCardView";
import { PochiMascot, type Reaction } from "../Pochi";
import { useTransitionNav } from "../transition/TransitionProvider";
import { PayForOthersDialog } from "../post-pay/PayForOthersDialog";
import { GROUP_COOKIE, dashboardUrl, postPayUrl, requestPayUrl } from "@/shared/group-links";
import { Hero } from "./Hero";
import { PixelLink } from "../transition/PixelLink";
import { BangIcon, CheckIcon, CrossIcon, FunnelIcon, HourglassIcon, ScrollIcon, SlotIcon } from "../icons";
import { EMPTY_FILTER, FilterDialog, filterCount, filterQuery, type BoardFilter } from "./FilterDialog";

const TAB_LABEL: Record<Tab, string> = { active: "Active", overdue: "Overdue", paid: "Paid", cancelled: "Cancelled" };
const TAB_ICON = { active: HourglassIcon, overdue: BangIcon, paid: CheckIcon, cancelled: CrossIcon } as const;
const TAB_ICON_SIZE: Record<Tab, number> = { active: 10, overdue: 6, paid: 13, cancelled: 10 };

export function Dashboard({ me, initial }: { me: Me; initial: RequestList }) {
  const fmt = useMoney();
  const { timezone } = useSettings();
  const onAuthFailure = useAuthFailure();
  const { navigate } = useTransitionNav();
  const groupId = initial.group.id;
  const [tab, setTab] = useState<Tab>(initial.tab);
  const [list, setList] = useState<RequestList>(initial);
  const [status, setStatus] = useState<"ready" | "loading" | "error">("ready");
  const [errorMsg, setErrorMsg] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [deal, setDeal] = useState(0); // replays the card-deal animation on tab change
  const [pochi, setPochi] = useState<{ r: Reaction; beat: number }>({ r: "idle", beat: 0 });
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ active: null, overdue: null, paid: null, cancelled: null });
  const reqId = useRef(0);
  const [filter, setFilter] = useState<BoardFilter>(EMPTY_FILTER);
  const filterRef = useRef(filter);
  filterRef.current = filter;
  const [filterOpen, setFilterOpen] = useState(false);
  const [payFor, setPayFor] = useState<PayCard | null>(null);
  const [users, setUsers] = useState<DirectoryUser[] | null>(null);

  const load = useCallback(
    async (t: Tab, opts: { limit?: number; quiet?: boolean; filter?: BoardFilter } = {}) => {
      const id = ++reqId.current;
      if (!opts.quiet) setStatus("loading");
      const f = opts.filter ?? filterRef.current;
      const res = await api<RequestList>(`/api/requests?group=${groupId}&tab=${t}&limit=${opts.limit ?? 20}${filterQuery(f)}`);
      if (id !== reqId.current) return; // a newer request superseded this one
      if (res.ok) {
        setList(res.data);
        setStatus("ready");
      } else if (!onAuthFailure(res)) {
        if (opts.quiet) return; // keep showing the last good data on a background refresh
        setErrorMsg(res.message);
        setStatus("error");
      }
    },
    [groupId, onAuthFailure],
  );

  // Keep the current search when returning from a request, scoped to this browser tab, member and group.
  const storageKey = `board:${me.id}:${groupId}`;
  const [restoredName, setRestoredName] = useState("");
  // Put the group in the address, and remember an active one for the next visit to "/".
  useEffect(() => {
    if (initial.group.state === "active") {
      document.cookie = `${GROUP_COOKIE}=${groupId}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
    }
    const url = new URL(window.location.href);
    if (!url.searchParams.has("group")) window.history.replaceState(window.history.state, "", dashboardUrl(groupId, initial.tab));
  }, [groupId, initial.group.state, initial.tab]);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const { filter: f, tab: previous, name } = JSON.parse(saved);
        if (!f || ![f.from, f.to, f.userId, name].every(value => typeof value === "string") ||
            !["all", "requested", "to-pay"].includes(f.direction)) throw new Error("Invalid saved filter");
        const target = !new URLSearchParams(location.search).has("tab") && TABS.includes(previous) ? previous : initial.tab;
        setTab(target);
        setFilter(f);
        setRestoredName(name);
        void load(target, { filter: f });
        return;
      }
    } catch { /* Storage may be disabled. */ }
    void load(initial.tab, { quiet: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLiveRefresh(() => void load(tab, { quiet: true, limit: Math.min(100, Math.max(20, list.cards.length)) }), timezone);

  function selectTab(t: Tab, focus = false) {
    if (focus) tabRefs.current[t]?.focus();
    if (t === tab) return;
    remember(filter, t);
    setTab(t);
    setDeal((d) => d + 1);
    setPochi((p) => ({ r: "hop", beat: p.beat + 1 }));
    const url = new URL(window.location.href);
    if (t === "active") url.searchParams.delete("tab");
    else url.searchParams.set("tab", t);
    window.history.replaceState(window.history.state, "", url);
    void load(t);
  }

  function onTabKey(e: KeyboardEvent<HTMLButtonElement>) {
    const i = TABS.indexOf(tab);
    let next: Tab | null = null;
    if (e.key === "ArrowRight") next = TABS[(i + 1) % TABS.length]!;
    else if (e.key === "ArrowLeft") next = TABS[(i + TABS.length - 1) % TABS.length]!;
    else if (e.key === "Home") next = TABS[0]!;
    else if (e.key === "End") next = TABS[TABS.length - 1]!;
    if (next) {
      e.preventDefault();
      selectTab(next, true);
    }
  }

  async function loadMore() {
    if (!list.nextCursor) return;
    const request = reqId.current;
    setLoadingMore(true);
    const res = await api<RequestList>(`/api/requests?group=${groupId}&tab=${tab}&cursor=${encodeURIComponent(list.nextCursor)}${filterQuery(filter)}`);
    setLoadingMore(false);
    if (request !== reqId.current) return;
    if (res.ok) setList((prev) => ({ ...res.data, cards: [...prev.cards, ...res.data.cards] }));
    else if (!onAuthFailure(res)) {
      setErrorMsg(res.message);
      setStatus("error");
    }
  }

  const { mine, group } = list;
  const readOnly = group.state !== "active";
  const owes = BigInt(mine.owedMinor) > 0n;
  const line = readOnly
    ? "This one is all in the past. Look back whenever you need to."
    : owes
    ? `You have ${fmt(mine.owedMinor)} left to pay on ${mine.openCount} request${mine.openCount === 1 ? "" : "s"}.` +
      (mine.overdueCount > 0 ? ` ${mine.overdueCount === 1 ? "One is" : `${mine.overdueCount} are`} overdue.` : "")
    : "You're all settled up. Nothing left to pay right now.";

  const showCards = list.tab === tab && status !== "error";
  const activeFilters = filterCount(filter);

  function remember(f: BoardFilter, selectedTab: Tab) {
    try {
      if (!filterCount(f)) sessionStorage.removeItem(storageKey);
      else {
        const name = users?.find(u => u.id === f.userId)?.displayName ?? restoredName;
        sessionStorage.setItem(storageKey, JSON.stringify({ filter: f, tab: selectedTab, name: f.userId ? name : "" }));
      }
    } catch { /* Filtering works without browser storage. */ }
  }

  function applyFilter(f: BoardFilter) {
    remember(f, tab);
    setFilterOpen(false);
    setFilter(f);
    setDeal((d) => d + 1);
    void load(tab, { filter: f });
  }

  const userName = filter.userId ? (users?.find((u) => u.id === filter.userId)?.displayName ?? (restoredName || "One person")) : null;
  const short = (d: string) => formatCalendarDate(d);
  const range =
    filter.from && filter.to
      ? filter.from === filter.to
        ? `due ${short(filter.from)}`
        : `due ${short(filter.from)} to ${short(filter.to)}`
      : filter.from
        ? `due from ${short(filter.from)}`
        : filter.to
          ? `due up to ${short(filter.to)}`
          : null;
  const matches = TABS.reduce((n, t) => n + list.counts[t], 0);
  const summary =
    activeFilters > 0 ? [userName || filter.direction !== "all" ? `${userName ?? "Everyone"} · ${filter.direction.replace("-", " ").toUpperCase()}` : null, range].filter(Boolean).join(", ").replace(/^due/, "Due") : null;

  return (
    <div className="dash">
      <Hero name={me.displayName} line={line} group={group} pochi={pochi} />
      {readOnly ? (
        <div className="notice dash__past" role="status">
          <HourglassIcon size={10} />
          <span>
            {group.state === "left"
              ? `You left ${group.name}. You can look back at requests posted before then, but not post or pay.`
              : `${group.name} is disabled. You can look back at everything, but not post or pay.`}
          </span>
        </div>
      ) : null}

      {readOnly ? null : (
      <nav className="actions" aria-label="Payments">
        <PixelLink href={requestPayUrl(groupId)} className="btn btn--gold action" variant="run-left">
          <span className="btn__face">
            <ScrollIcon size={36} />
            <span className="action__text">
              <span className="action__label">REQUEST PAY</span>
              <span className="action__sub">Split a new bill</span>
            </span>
          </span>
        </PixelLink>
        <PixelLink href={postPayUrl(groupId)} className="btn action" variant="run-left">
          <span className="btn__face">
            <SlotIcon size={36} />
            <span className="action__text">
              <span className="action__label">POST PAY</span>
              <span className="action__sub">
                {mine.openCount > 0 ? `${mine.openCount} share${mine.openCount === 1 ? "" : "s"} to record` : "Record a payment"}
              </span>
            </span>
          </span>
        </PixelLink>
      </nav>
      )}

      <section className="board" aria-label="Pay details">
        <div className="tabs" role="tablist" aria-label="Request status">
          {TABS.map((t) => {
            const Icon = TAB_ICON[t];
            const selected = t === tab;
            return (
              <button
                key={t}
                ref={(el) => {
                  tabRefs.current[t] = el;
                }}
                role="tab"
                id={`tab-${t}`}
                aria-selected={selected}
                aria-controls="tabpanel"
                tabIndex={selected ? 0 : -1}
                className={`tab tab--${t}`}
                onClick={() => selectTab(t)}
                onKeyDown={onTabKey}
              >
                <Icon size={TAB_ICON_SIZE[t]} />
                <span>{TAB_LABEL[t]}</span>
                <span className="tab__count num" aria-label={`${list.counts[t]} requests`}>
                  {list.counts[t]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="board__panel" role="tabpanel" id="tabpanel" aria-labelledby={`tab-${tab}`} aria-busy={status === "loading"}>
          <div className="board__bar">
            <p className="board__summary" aria-live="polite">
              {summary}
              {summary && status === "ready" && (
                <span>{list.counts[tab]} {TAB_LABEL[tab]} · {matches} across all tabs</span>
              )}
              {activeFilters > 0 ? (
                <button type="button" className="link board__clear" onClick={() => applyFilter(EMPTY_FILTER)}>
                  Clear filter
                </button>
              ) : null}
            </p>
            <button
              type="button"
              className="btn btn--paper btn--sm board__filter"
              aria-haspopup="dialog"
              aria-label={activeFilters > 0 ? `Filter, ${activeFilters} active` : "Filter"}
              onClick={() => setFilterOpen(true)}
            >
              <span className="btn__face">
                <FunnelIcon size={18} />
                <span>Filter</span>
                {activeFilters > 0 ? (
                  <span className="board__filter-count num" aria-hidden="true">
                    {activeFilters}
                  </span>
                ) : null}
              </span>
            </button>
          </div>
          {showCards && status === "ready" && list.filtered && list.cards.length > 0 && <Balances lines={list.balances} tab={tab} />}
          {status === "error" ? (
            <div className="board__state">
              <div className="notice notice--error" role="alert">
                <BangIcon size={8} />
                <span>{errorMsg || "Couldn't load these requests."}</span>
              </div>
              <button type="button" className="btn btn--sm" onClick={() => load(tab)}>
                <span className="btn__face">Try again</span>
              </button>
            </div>
          ) : status === "loading" ? (
            <div className="card-grid" aria-label="Loading requests">
              {[0, 1].map((i) => (
                <div key={i} className="card pay-card pay-card--skeleton">
                  <div className="skeleton" style={{ height: 24, width: "40%" }} />
                  <div className="skeleton" style={{ height: 28, width: "75%", marginTop: 16 }} />
                  <div className="skeleton" style={{ height: 16, width: "90%", marginTop: 16 }} />
                  <div className="skeleton" style={{ height: 18, marginTop: 24 }} />
                </div>
              ))}
            </div>
          ) : showCards && list.cards.length === 0 ? (
            activeFilters > 0 ? (
              <div className="empty">
                <PochiMascot size={256} pose="sit" reaction="idle" className="empty__pochi" />
                <div className="empty__text">
                  <h2 className="empty__title">No {TAB_LABEL[tab].toLowerCase()} requests match</h2>
                  {matches ? TABS.filter(t => list.counts[t] > 0).map(t => (
                    <p key={t}>
                      <button type="button" className="link" onClick={() => selectTab(t, true)}>
                        View {TAB_LABEL[t]} ({list.counts[t]})
                      </button>
                    </p>
                  )) : <p>Try a wider date range or a different person.</p>}
                  <p className="empty__nudge">
                    <button type="button" className="link" onClick={() => applyFilter(EMPTY_FILTER)}>
                      Clear filter
                    </button>
                  </p>
                </div>
              </div>
            ) : (
              <EmptyTab tab={tab} overdueCount={list.counts.overdue} onShowOverdue={() => selectTab("overdue")} />
            )
          ) : showCards ? (
            <>
              <div className="card-grid" key={deal}>
                {list.cards.map((card, i) => (
                  <PayCardView key={card.id} groupId={groupId} onPayForOthers={setPayFor} card={card} today={list.businessDate} style={{ "--i": Math.min(i, 8) } as React.CSSProperties} />
                ))}
              </div>
              {list.nextCursor ? (
                <div className="board__more">
                  <button type="button" className="btn btn--paper btn--sm" onClick={loadMore} disabled={loadingMore}>
                    <span className="btn__face">{loadingMore ? "Loading…" : "Show more"}</span>
                  </button>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
        <FilterDialog
          groupId={groupId}
          open={filterOpen}
          value={filter}
          users={users}
          onUsersLoaded={setUsers}
          onApply={applyFilter}
          onClose={() => setFilterOpen(false)}
        />
        <p className="board__foot">
          Due dates follow {timezone.replace("_", " ")} time. Today is {formatCalendarDate(list.businessDate)}.
        </p>
      </section>
      {payFor ? (
        <PayForOthersDialog
          groupId={groupId}
          request={payFor}
          onClose={() => setPayFor(null)}
          onPick={(p) => navigate(postPayUrl(groupId, { owner: p.id, allocation: p.allocationId }), { variant: "run-left" })}
        />
      ) : null}
    </div>
  );
}

function EmptyTab({ tab, overdueCount, onShowOverdue }: { tab: Tab; overdueCount: number; onShowOverdue: () => void }) {
  const copy: Record<Tab, { title: string; body: string }> = {
    active: { title: "No active requests", body: "Nothing is waiting on a future due date." },
    overdue: { title: "Nothing overdue", body: "Every unpaid request is still before its due date." },
    paid: { title: "No fully paid requests yet", body: "A request lands here once every share has been recorded." },
    cancelled: { title: "No cancelled requests", body: "When someone cancels a request they posted, it moves here with its payment history." },
  };
  return (
    <div className="empty">
      <PochiMascot size={256} pose="sit" reaction="idle" className="empty__pochi" />
      <div className="empty__text">
        <h2 className="empty__title">{copy[tab].title}</h2>
        <p>{copy[tab].body}</p>
        {tab === "active" && overdueCount > 0 ? (
          <p className="empty__nudge">
            {overdueCount} request{overdueCount === 1 ? " is" : "s are"} past due.{" "}
            <button type="button" className="link" onClick={onShowOverdue}>
              Show overdue
            </button>
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Balances({ lines, tab }: { lines: BalanceLine[]; tab: Tab }) {
  const fmt = useMoney();
  const sum = (rows: BalanceLine[]) => fmt(rows.reduce((total, r) => total + BigInt(r.amount), 0n));
  const title = tab === "paid" ? "Total paid" : tab === "cancelled" ? "Cancelled balance · no longer owed" : "Total outstanding";
  const owedBy = tab === "paid" ? "Paid by" : tab === "cancelled" ? "Previously owed by" : "Owed by";
  const labels = {
    outgoing: tab === "paid" ? "Paid to" : tab === "cancelled" ? "Previously owed to" : "To pay",
    incoming: owedBy,
    self: "Own share",
    everyone: "By requester",
    payers: owedBy,
  };
  return (
    <section className="balances" aria-label="Filtered totals">
      <strong>{title}<span className="num">{sum(lines)}</span></strong>
      {(["outgoing", "incoming", "self", "everyone", "payers"] as const).map((kind) => {
        const rows = lines.filter((r) => r.kind === kind);
        if (!rows.length) return null;
        return (
          <div key={kind}>
            <strong>{labels[kind]}{rows.length !== lines.length && <span className="num">{sum(rows)}</span>}</strong>
            {rows.map((r) => <div key={r.id}>{r.name}<span className="num">{fmt(r.amount)}</span></div>)}
          </div>
        );
      })}
    </section>
  );
}
