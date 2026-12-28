// Safe response shapes shared by server and browser. Never secrets, hashes, or login names.

export type PayStatus = "active" | "overdue" | "paid" | "cancelled";
export type Tab = PayStatus;
export const TABS: Tab[] = ["active", "overdue", "paid", "cancelled"];

export type MoneySettings = { currency: string; currencyExponent: number; timezone: string };

export type MyShare = {
  allocationId: string;
  allocatedMinor: string;
  paidMinor: string;
  remainingMinor: string;
};

export type PayCard = {
  id: string;
  payName: string;
  descriptionPreview: string;
  creatorName: string;
  requesterName: string;
  delegated: boolean;
  dueDate: string;
  currency: string;
  totalMinor: string;
  paidMinor: string;
  remainingMinor: string;
  status: PayStatus;
  settledCount: number;
  participantCount: number;
  settledAt: string | null;
  createdAt: string;
  /** Set once the creator cancels; payments recorded before it stay in the history. */
  cancelledAt: string | null;
  cancelledByName: string | null;
  myShare: MyShare | null;
};

export type TabCounts = Record<Tab, number>;

/** The caller's own outstanding shares on Active/Overdue requests. */
export type MySummary = { owedMinor: string; openCount: number; overdueCount: number };

export type Direction = "all" | "requested" | "to-pay";
export type BalanceLine = {
  kind: "incoming" | "outgoing" | "self" | "everyone" | "payers";
  id: string;
  name: string;
  amount: string;
};

export type RequestList = {
  balances: BalanceLine[];
  tab: Tab;
  cards: PayCard[];
  counts: TabCounts;
  mine: MySummary;
  businessDate: string;
  timezone: string;
  nextCursor: string | null;
  /** True when a date range, person or direction filter narrowed this list (and its counts). */
  filtered: boolean;
};

export type Participant = {
  userId: string;
  displayName: string;
  allocatedMinor: string;
  paidMinor: string;
  remainingMinor: string;
  isMe: boolean;
};

export type PaymentEntry = {
  id: string;
  payerName: string;
  amountMinor: string;
  recordedAt: string;
};

export type RequestDetail = PayCard & {
  revision: number;
  requesterId: string;
  description: string;
  splitMode: "even" | "custom";
  /** True only for the creator, while the request is Active or Overdue. */
  canCancel: boolean;
  businessDate: string;
  participants: Participant[];
  history: PaymentEntry[];
  historyNextCursor: string | null;
};

export type DirectoryUser = { id: string; displayName: string };

export type PayableList = {
  cards: PayCard[];
  businessDate: string;
  timezone: string;
  nextCursor: string | null;
  /** Sum of the caller's remaining amounts over ALL payable shares, not just this page. */
  totalOwedMinor: string;
  openShareCount: number;
};

export type PaymentResult = {
  replayed: boolean;
  payment: { id: string; amountMinor: string; recordedAt: string };
  allocation: MyShare;
  request: Pick<PayCard, "id" | "payName" | "status" | "totalMinor" | "paidMinor" | "remainingMinor" | "settledCount" | "participantCount">;
};

export type BatchPaymentItem = { allocationId: string; amountMinor: string };

export type BatchPaymentResult = {
  replayed: boolean;
  totalMinor: string;
  recordedAt: string;
  items: PaymentResult[];
};

export type Me = { id: string; displayName: string; mustChangePassword: boolean };

export type ApiErrorBody = { error: { code: string; message: string; fields?: Record<string, string> } };
