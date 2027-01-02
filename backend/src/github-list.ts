// The owner's GitHub as lists. The chat assistant knew one pull request at a time: how they all stand took it 24 to 36 lookups
// and ran out of rounds, and a merge of everything went out for seven of the forty-one that were open. One query answers both.
// Asked per message and kept a few minutes, never on a timer. Each costs one or two of the 5,000 points GitHub gives an hour.
import type { GithubList, GithubListed, OpenPrs, PrRow } from "../cloud/src/tools";

export type Graphql = (query: string) => Promise<any | null>;
/** `gh` answers even where a part is missing (a repository that was renamed): then with what it has. */
export const ghGraphql: Graphql = async (query) => {
  try {
    const p = Bun.spawn(["gh", "api", "graphql", "-f", `query=${query}`], { stdout: "pipe", stderr: "ignore" });
    const timer = setTimeout(() => p.kill(), 20_000);
    const out = await new Response(p.stdout).text();
    clearTimeout(timer);
    return JSON.parse(out).data ?? null;
  } catch { return null; }
};

const PR = "number title state isDraft headRefName updatedAt reviewDecision author { login } repository { nameWithOwner }";
const row = (n: any): PrRow => ({ repo: n.repository?.nameWithOwner ?? "", number: n.number, title: n.title ?? "", state: String(n.state ?? "OPEN").toLowerCase(), draft: !!n.isDraft,
  branch: n.headRefName, review: n.reviewDecision ? String(n.reviewDecision).toLowerCase().replaceAll("_", " ") : undefined, author: n.author?.login, updated: n.updatedAt });
const nodes = (c: any): any[] => (c?.nodes ?? []).filter((n: any) => n?.number);

const FRESH_MS = 10 * 60_000, PATIENCE_MS = 3000;
/** Every open pull request the owner has anywhere, and those of others in the owner's repositories. What was read in the last ten
 *  minutes does; a slow GitHub does not hold the owner's message up: then the list before stands, with its time. */
export function openPrReader(ask: Graphql = ghGraphql, clock = Date.now, patience = PATIENCE_MS) {
  let last: OpenPrs | undefined, asking: Promise<void> | undefined;
  return async (): Promise<OpenPrs> => {
    if (last && !last.failed && clock() - last.at < FRESH_MS) return last;
    asking ??= ask(`query { mine: search(query: "is:pr is:open archived:false author:@me", type: ISSUE, first: 100) { issueCount nodes { ... on PullRequest { ${PR} } } }
      others: search(query: "is:pr is:open archived:false user:@me -author:@me", type: ISSUE, first: 50) { issueCount nodes { ... on PullRequest { ${PR} } } } }`).then((d) => {
      if (d?.mine) last = { at: clock(), rows: [...nodes(d.mine).map(row), ...nodes(d.others).map((n) => ({ ...row(n), others: true }))], total: (d.mine.issueCount ?? 0) + (d.others?.issueCount ?? 0) };
    }).finally(() => { asking = undefined; });
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([asking, new Promise<void>((ok) => { timer = setTimeout(ok, patience); })]).catch(() => {});
    clearTimeout(timer);
    return last ?? { at: clock(), rows: [], total: 0, failed: true };
  };
}

const STATES = { pr: { open: "[OPEN]", closed: "[CLOSED]", merged: "[MERGED]", all: "[OPEN, CLOSED, MERGED]" }, issue: { open: "[OPEN]", closed: "[CLOSED]", merged: "[CLOSED]", all: "[OPEN, CLOSED]" } } as const;
const SEARCH = { open: "is:open", closed: "is:closed", merged: "is:merged", all: "" } as const;

/** Pull requests and issues (newest first) or branches (by name) of one repository; without one, what the owner opened anywhere. */
export async function githubList(q: GithubList, ask: Graphql = ghGraphql): Promise<GithubListed> {
  const most = Math.max(1, Math.min(q.limit ?? 100, 100)), state = q.state ?? "open";
  const [owner, name] = (q.repo ?? "").split("/").map((s) => JSON.stringify(s));
  const inRepo = (fields: string) => ask(`query { repository(owner: ${owner}, name: ${name}) { ${fields} } }`).then((d) => d?.repository);
  const found = (c: any, rows: (PrRow | string)[]): GithubListed => {
    if (!c) throw new Error(q.repo ? `${q.repo} not found or GitHub not reachable` : "GitHub not reachable");
    return { at: new Date().toISOString(), kind: q.kind, ...(q.repo ? { repo: q.repo } : {}), ...(q.kind === "branch" ? {} : { state }), total: c.totalCount ?? c.issueCount ?? rows.length, rows };
  };
  if (q.kind === "branch") {
    const r = await inRepo(`defaultBranchRef { name } refs(refPrefix: "refs/heads/", first: ${most}) { totalCount nodes { name target { ... on Commit { committedDate messageHeadline } } associatedPullRequests(first: 5, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { number state } } } }`);
    return found(r?.refs, (r?.refs?.nodes ?? []).map((b: any) => {
      const prs = b.associatedPullRequests?.nodes ?? [], pr = prs.find((p: any) => p.state === "OPEN") ?? prs[0];
      return `${b.name}: ${b.name === r.defaultBranchRef?.name ? "the default branch" : pr ? `#${pr.number} ${pr.state.toLowerCase()}` : "no pull request"}, last commit ${String(b.target?.committedDate ?? "").slice(0, 10)} "${String(b.target?.messageHeadline ?? "").slice(0, 80)}"`;
    }));
  }
  const fields = q.kind === "pr" ? `${PR} mergeable commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }` : "number title state updatedAt author { login } repository { nameWithOwner } labels(first: 5) { nodes { name } } comments { totalCount }";
  if (q.repo) {
    const key = q.kind === "pr" ? "pullRequests" : "issues";
    const c = (await inRepo(`list: ${key}(states: ${STATES[q.kind][state]}, first: ${most}, orderBy: { field: UPDATED_AT, direction: DESC }) { totalCount nodes { ${fields} } }`))?.list;
    return found(c, nodes(c).map((n) => lineOf(n, q.kind)));
  }
  const c = (await ask(`query { search(query: "is:${q.kind} ${q.kind === "issue" && state === "merged" ? SEARCH.closed : SEARCH[state]} archived:false author:@me sort:updated-desc", type: ISSUE, first: ${most}) { issueCount nodes { ... on ${q.kind === "pr" ? "PullRequest" : "Issue"} { ${fields} } } } }`))?.search;
  return found(c, nodes(c).map((n) => `${n.repository.nameWithOwner}${lineOf(n, q.kind)}`));
}
const lineOf = (n: any, kind: string): string => {
  const r = row(n), checks = String(n.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ?? "").toLowerCase();
  const open = r.state === "open" && kind === "pr" ? [n.mergeable === "CONFLICTING" && "conflicts", checks ? `checks ${checks}` : "no checks ran"] : [];
  const notes = [r.state, r.draft && "draft", r.review, ...open, ...(n.labels?.nodes ?? []).map((l: any) => l.name), n.comments?.totalCount && `${n.comments.totalCount} comments`].filter(Boolean);
  return `#${r.number} ${r.title.slice(0, 90)} [${notes.join(", ")}] ${kind === "pr" ? `${r.branch}, ` : ""}by ${r.author ?? "?"}, updated ${String(r.updated ?? "").slice(5, 16)}`;
};
