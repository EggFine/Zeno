// Why queued work does not start, in words for the owner. Every machine puts the reason in its heartbeat (backend/src/cli.ts tick).
import type { HostInfo, Status } from "./hub";

/** What keeps a machine from starting the work that waits. */
export type Stall = "account" | "clis" | "github" | "resources" | "owner" | "woken" | "bench" | "exclusive" | "claim";
/** Those the owner can do something about first. */
const ORDER: Stall[] = ["account", "clis", "github", "resources", "owner", "woken", "bench", "exclusive", "claim"];

/** What is wrong, and the place in the app that helps, when there is one. */
export type QueueReason = { text: string; fix?: "accounts" };

const isAgent = (c: string) => c === "claude" || c === "codex" || c === "agy";
export const agentAccounts = (hosts: HostInfo[]) => hosts.flatMap((h) => h.accounts ?? []).filter((a) => isAgent(a.cli) && a.state !== "off");

/** Why no machine has an AI account to work with: none there, a sign-in missing, or a limit that passes by itself. */
function accountReason(hosts: HostInfo[], zh: boolean, clock: (iso: string) => string): QueueReason {
  const t = (en: string, cn: string) => (zh ? cn : en), all = agentAccounts(hosts);
  if (!hosts.some((h) => (h.clis ?? []).some(isAgent)))
    return { text: t("No computer that is online has Claude Code, Codex or Antigravity. Install one of them there and work starts.", "在线的电脑都没有安装 Claude Code、Codex 或 Antigravity。装好其中一个就会开始。") };
  const until = all.filter((a) => a.state === "cooldown" && a.until).map((a) => a.until!).sort()[0];
  if (until) return { text: t(`The AI accounts are out of quota. Work goes on around ${clock(until)}.`, `AI 账号的额度用完了，约 ${clock(until)} 恢复后继续。`), fix: "accounts" };
  if (all.some((a) => a.state === "login")) return { text: t("The AI account needs to sign in. Work starts once it has.", "AI 账号需要登录，登录后就会开始。"), fix: "accounts" };
  return { text: t("There is no AI account to work with. Add one and work starts.", "没有可用的 AI 账号。添加一个就会开始。"), fix: "accounts" };
}

/** Why the queue stands still; null while something can start, or nothing waits. */
export function queueReason(s: Pick<Status, "active" | "recent" | "hosts"> | null | undefined, zh: boolean, clock: (iso: string) => string): QueueReason | null {
  if (!s || !(s.recent ?? []).some((t) => t.state === "inbox" && !s.active.some((a) => a.id === t.id))) return null;
  const t = (en: string, cn: string) => (zh ? cn : en);
  if (!s.hosts.length) return { text: t("No computer is online. Work starts once one is on and connected.", "没有在线的电脑。开机联网后会自动开始。") };
  const workers = s.hosts.filter((h) => !h.worker_disabled);
  if (!workers.length) return { text: t("The computers that are online take no work. Let one of them in Settings, How it works.", "在线的电脑都设成了不接任务。可以在 设置 的 工作方式 里让其中一台接任务。") };
  if (!workers.every((h) => h.stall)) return null; // one of them takes it, or is about to
  const why = ORDER.find((x) => workers.some((h) => h.stall === x));
  switch (why) {
    case "account": return accountReason(workers, zh, clock);
    case "clis": return { text: t("The AI this work is limited to has no usable account on the computers that are online.", "这些任务限定了用哪个 AI，而在线的电脑上没有它的可用账号。"), fix: "accounts" };
    case "github": return { text: t("The GitHub quota is nearly used up. Work that needs GitHub goes on once it is back, within the hour.", "GitHub 的调用额度快用完了。需要 GitHub 的任务会在一小时内恢复后继续。") };
    case "resources": return { text: t("The computer is short of memory, disk space or free cores. Work starts once there is room.", "电脑的内存、磁盘或 CPU 不够用，有余量后就会开始。") };
    case "owner": return { text: t("You are using this computer. Work starts ten minutes after you leave it.", "你正在用这台电脑。离开 10 分钟后开始。") };
    case "woken": return { text: t("The computer has just woken up. Work starts in a moment.", "电脑刚从睡眠中醒来，稍后就会开始。") };
    case "bench": return { text: t("A measurement is running and must not be disturbed. Work starts when it ends.", "正在做性能测量，不能被打扰。结束后就会开始。") };
    case "exclusive": return { text: t("A task that needs the computer to itself is running. The others start when it ends.", "有个任务需要独占这台电脑。它结束后其他任务就会开始。") };
    case "claim": return { text: t("The computer could not take the work from the server. It tries again every minute.", "电脑没能从服务器领到任务，每分钟会再试一次。") };
    default: return null;
  }
}

/** What a new team still needs before it can work, in order. */
export type SetupStep = "machine" | "cli" | "account";
export function setupMissing(s: Pick<Status, "hosts"> | null | undefined): SetupStep[] {
  const hosts = s?.hosts ?? [];
  if (!hosts.length) return ["machine", "cli", "account"];
  if (!hosts.some((h) => (h.clis ?? []).some(isAgent))) return ["cli", "account"];
  // a limit passes by itself, so such an account counts; a machine from before this says nothing of accounts: not missing
  const known = hosts.some((h) => h.accounts), ready = agentAccounts(hosts).some((a) => a.state === "ok" || a.state === "cooldown");
  return known && !ready ? ["account"] : [];
}
