// Every link that depends on a group carries it in the address, so two browser tabs never mix
// groups (ARCHITECTURE.md §3).

/** Remembers the last group for the bare "/" only. Checked against membership on the server. */
export const GROUP_COOKIE = "pochi_group";

const withQuery = (path: string, q: Record<string, string | undefined>) => {
  const s = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => !!e[1])).toString();
  return s ? `${path}?${s}` : path;
};

export const dashboardUrl = (group: string, tab?: string) => withQuery("/", { group, tab: tab === "active" ? undefined : tab });
export const groupsUrl = (group?: string) => withQuery("/groups", { group });
export const requestPayUrl = (group: string) => withQuery("/request-pay", { group });
/** `owner` is set only when paying for someone else. */
export const postPayUrl = (group: string, opts: { owner?: string; allocation?: string } = {}) => withQuery("/post-pay", { group, ...opts });
