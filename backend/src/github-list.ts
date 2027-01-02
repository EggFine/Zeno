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

/** What a merge, a release or a clean-up of branches in `repo` would touch, as it stands right now, in lines: every open pull request,
 *  the branches without one (with what they have that the default branch has not), and the last release. In a repository the
 *  owner cannot push to only their own pull requests count. A GitHub that takes longer than `patience` is given up on: the owner's
 *  messages wait for each other. The branches are the slow half, and never take the pull requests down with them. */
export async function standing(repo: string, ask: Graphql = ghGraphql, patience = 6000): Promise<string> {
  const [owner, name] = repo.split("/").map((s) => JSON.stringify(s));
  const read = (fields: string) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([ask(`query { repository(owner: ${owner}, name: ${name}) { ${fields} } }`).then((a) => a?.repository),
      new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("GitHub took too long")), patience); })]).finally(() => clearTimeout(timer));
  };
  const [r, refs] = await Promise.all([read(`nameWithOwner viewerPermission releases(first: 5, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { tagName isPrerelease isDraft publishedAt } } pullRequests(states: OPEN, first: 100, orderBy: { field: CREATED_AT, direction: ASC }) { totalCount nodes { ${PR} viewerDidAuthor } }`),
    read(`defaultBranchRef { name } refs(refPrefix: "refs/heads/", first: 100) { totalCount nodes { name target { oid ... on Commit { committedDate messageHeadline } } compare(headRef: "HEAD") { behindBy } open: associatedPullRequests(first: 1, states: OPEN) { totalCount } merged: associatedPullRequests(first: 5, states: MERGED, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { number headRefOid baseRefName } } } }`).catch(() => undefined)]);
  if (!r) throw new Error(`${repo} not found or GitHub not reachable`);
  const own = /^(ADMIN|MAINTAIN|WRITE)$/.test(r.viewerPermission ?? ""), all = nodes(r.pullRequests), prs = own ? all : all.filter((n) => n.viewerDidAuthor);
  const list = prs.map((n) => { const p = row(n); return `#${p.number} ${p.title.slice(0, 60)}${[p.draft && "draft", p.review, !n.viewerDidAuthor && `by ${p.author ?? "somebody else"}, not the owner`].filter(Boolean).map((x) => ` (${x})`).join("")}`; });
  const out = [`${r.nameWithOwner ?? repo}, ${prs.length} open pull requests${own ? "" : " of the owner's"}${r.pullRequests?.totalCount > all.length ? ` among the first ${all.length} of ${r.pullRequests.totalCount}` : ""}: ${list.join("; ") || "none"}`];
  // one that could not be read is never told as "none": a merge of everything would pass those branches by
  if (own && !refs?.refs) out.push("branches: GitHub did not give them just now, so there may be some without a pull request; list them before you count on this");
  else if (own) {
    const into = refs.defaultBranchRef?.name ?? "the default branch", loose = refs.refs.nodes.filter((b: any) => b.name !== refs.defaultBranchRef?.name && !b.open?.totalCount);
    // squashed or rebased, its commits are not in there by their names: then the pull request it was merged with says it (into the
    // default branch: one that went into another feature branch is not in there yet)
    const by = (b: any) => b.merged?.nodes?.find((p: any) => p.baseRefName === refs.defaultBranchRef?.name), merged = (b: any) => b.compare?.behindBy === 0 || (!!by(b) && by(b).headRefOid === b.target?.oid);
    out.push(`branches without an open pull request that have commits ${into} has not: ${loose.filter((b: any) => !merged(b)).map((b: any) => `${b.name} (${b.compare?.behindBy ?? "?"} commits, last "${String(b.target?.messageHeadline ?? "").slice(0, 60)}"${by(b) ? `; #${by(b).number} from it was merged, this is newer` : ""})`).join("; ") || "none"}`);
    const done = loose.filter(merged);
    if (done.length) out.push(`branches already merged into ${into}: ${done.map((b: any) => b.name).join(", ")}`);
    if (refs.refs.totalCount > 100) out.push(`(${refs.refs.totalCount - 100} more branches)`);
  }
  const last = (r.releases?.nodes ?? []).find((x: any) => !x.isDraft);
  out.push(last ? `last release: ${last.tagName}${last.isPrerelease ? " (pre-release)" : ""}, ${String(last.publishedAt).slice(0, 10)}` : "no release on GitHub yet");
  return out.join("\n");
}
