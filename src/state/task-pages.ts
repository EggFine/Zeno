// The list of all tasks, read a page at a time. Pure: the app says where its list ends, the server (or the demo) gives what comes after.
//
// The list moves while it is read: a task that changes goes to the top. By position the next page would then begin with a task
// that is shown already, and the changed one would be on no page. So a page goes by the last row (`after`), and brings along what
// has come in above the first one since (`newer`). An app that only sends `offset` still gets its page by position.

type Row = { id: string; created?: string; updated?: string };

/** Where a task stands in the list: newest change first, or newest first created. */
export const taskCursor = (t: Row, sort: string): string => `${(sort === "created" ? t.created : undefined) ?? t.updated ?? ""}~${t.id}`;
/** Below 0: `a` stands above `b`. No two tasks stand at the same place. */
function compare(a: string, b: string): number {
  const [i, j] = [a.lastIndexOf("~"), b.lastIndexOf("~")];
  return b.slice(0, j).localeCompare(a.slice(0, i)) || b.slice(j + 1).localeCompare(a.slice(i + 1));
}

export type PageAsked = { sort?: string; offset?: number; limit?: number; after?: string; newer?: string };
export const PAGE_MOST = 200;
/** `left`: how many come after this page. */
export function taskPage<T extends Row>(rows: T[], o: PageAsked): { tasks: T[]; total: number; left: number; newer?: T[] } {
  const all = rows.map((t) => ({ t, at: taskCursor(t, o.sort ?? "") })).sort((a, b) => compare(a.at, b.at));
  const limit = Math.max(1, Math.min(Number(o.limit) || 50, PAGE_MOST));
  const next = o.after ? all.findIndex((x) => compare(x.at, o.after!) > 0) : Math.max(0, Number(o.offset) || 0);
  const from = next < 0 ? all.length : next;
  const tasks = all.slice(from, from + limit);
  // more than a page of them: those nearest to the list, so that the rest is still above it the next time
  const above = o.newer ? all.filter((x) => compare(x.at, o.newer!) < 0).slice(-PAGE_MOST) : null;
  return { tasks: tasks.map((x) => x.t), total: all.length, left: Math.max(0, all.length - from - tasks.length), ...(above ? { newer: above.map((x) => x.t) } : {}) };
}
/** What a request for a page asks for. */
export const pageAsked = (q: { get(k: string): string | null | undefined }): PageAsked & { query: string; state: string } => ({
  query: q.get("q") ?? "", state: q.get("state") ?? "", sort: q.get("sort") ?? "",
  offset: Number(q.get("offset")), limit: Number(q.get("limit")), after: q.get("after") ?? "", newer: q.get("newer") ?? "",
});
