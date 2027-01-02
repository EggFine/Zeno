// zeno chat client: one TSX app for the web (served by the hub), macOS, Linux and phones.
// Design: the NSH gallery's (~/work/nsh/examples/gallery): its theme tokens (theme.json is the
// gallery's), its shared UI layer (nsh-gallery-ui: palette, icons, tooltips, scroll bars), its
// pages at the left, the conversation at the right; sized up for reading a chat all day (16 pt text, 40 pt controls).
import { composerBeam } from "./src/ui/composer-beam";
import { endsComposing } from "./src/ui/composing";
import { L, lang, LANG_KEY, LANGS, plainFields } from "./src/state/i18n";
import { followLang } from "./src/state/interface-locale";

/** A sender's name in the current language (agents localized, others without the @host). */
/** Names the owner gave members, and those of members of their own (set while connected). */
const givenNames = signal<Record<string, string>>({});
const displayName = (from: string): string => agentDisplayName(from, lang() === "zh", givenNames());
import {
  cleanup,
  createAnimatedValue,
  createMotion,
  colorScheme,
  computed,
  batch,
  effect,
  host,
  Image,
  Overlay,
  Shader,
  keymap,
  lifecycle,
  locale,
  List,
  type ListRef,
  mount,
  platform,
  reduceMotion,
  safeArea,
  Scroll,
  type Signal,
  setColorScheme,
  signal,
  Storage,
  Text,
  untracked,
  Video,
  AudioPlayer,
  View,
  windowSize, token, openUrl, keyboardFrame, Keyboard, Picker, Clipboard, Notifications } from "nsh";
import { Speech } from "nsh-extra";
import fs from "fs/promises";
import type { InputRef, InputStyle, JSX, ScrollRef, ViewRef, ViewStyle } from "nsh";
import type { SpeechSession } from "nsh-extra";
import { TabPager } from "./src/ui/tab-pager";
import { Popover, Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, Toast, ToastStack, Button as BaseButton, ContextMenu, Dialog, Menu, MenuItem, Submenu, Input, NavPage, NavStack, NumberInput, Radio, RadioGroup, Scrollbar, Sheet, TextView, createNavStack, type MarkdownExtension, type TextViewBlock, type TextViewClasses, type TextViewCustomNode, type TextViewInline } from "nsh/base";
// MenuButton through the namespace: runtimes before NSH's native iOS controls (longbridge/nsh#1736) lack the export, and
// a missing named import would fail to link. Without it iOS keeps the drawn menu.
import * as nshBase from "nsh/base";
import { isAvailable as hasWindow, titleBar, currentWindow } from "nsh/desktop";
import { checkForPackage, checkForUpdate, downloadPackage, downloadUpdate, installAndRestart, restartToPackage, runningPackage } from "nsh/updater";
// shellInfo through the namespace: runtimes older than it lack the export, and a missing named import would fail to link
import * as nshUpdater from "nsh/updater";
import { CLIENT_VERSION } from "./src/state/version";
import { LICENSES } from "./src/state/licenses";
import { chatScreen, nsmetry } from "./src/state/analytics";
import { useNsMetry, useScreenTracking } from "nsmetry";

/** One row of the system menu `MenuButton` shows: an action, a submenu (`items`) or an inline group (`inline`). */
type MenuButtonItem = { id: string; label: string; icon?: string; disabled?: boolean; checked?: boolean; inline?: boolean; items?: MenuButtonItem[] };
type MenuButtonProps = { testID?: string; accessibilityLabel?: string; title?: string; items: MenuButtonItem[]; onSelect: (event: { id: string }) => void; style?: ViewStyle; children?: JSX.Element };
const MenuButton = (nshBase as { MenuButton?: (props: MenuButtonProps) => JSX.Element }).MenuButton;
import { createSettingsToast, SettingsToast } from "./src/settings/settings-toast";
import { agentDisplayName } from "./src/state/avatars";
import { ANSWER_MS, awaitingAnswer, awaitingReply, openProposal, unanswered } from "./src/state/discuss";
import { queueReason, type QueueReason, setupMissing } from "./src/state/queue";
import { mergeQuota, quotaName, quotaNow, type QuotaWindow } from "./src/state/quota";
import { searchWords } from "./src/state/chat-search";
import { describeMember, formatProfile, memberSlug, parseProfile, type Profile, ROLES } from "./src/state/roles";
import { cleanSignature, type SignedBy, signatureLine, signatureTemplate } from "./src/state/signature";
import { formatEvery, parseEvery, type Schedule, validClock, WEEKDAYS } from "./src/state/schedule";
import { badgeCount } from "./src/state/badge";
import { attachmentName, docTitle, isDoc, isImage, recentDocs, shortName } from "./src/state/files";
import markDark from "./assets/logo/mark-dark.png";
import markLight from "./assets/logo/mark-light.png";
import { parseHubMarkdown, wideTables } from "./src/state/markdown";
import { dialogLayer, layers, showAlert } from "./src/state/layers";
import { VIDEO } from "./src/state/markdown-media";
import { MarkdownImage, MarkdownVideo } from "./src/ui/markdown-media";
import { MediaMenu, MediaViewer, openMedia } from "./src/ui/media-viewer";
import { messageTags, taskTagId } from "./src/state/message-tags";
import { type Channel, channelDigest, sortChannels } from "./src/state/channels";
import { isRead, markRead, readElsewhere, unreadEvents, toggleMessageRead, type MessageReadState as ReadState } from "./src/state/read";
import { keepMainWindow, setupTray, type TrayChat } from "./src/state/tray";
import { setupAppMenu, type MenuChat } from "./src/state/app-menu";
import { createTimelineWindow } from "./src/state/timeline";
import { ShellUpdate } from "./src/overlays/shell-update";
import { CHECK_EVERY_MS, createUpdates, shellLine, type ShellInfo, type ShellUpdateState, type UpdateState } from "./src/state/update";
import { PrsPage, type PrsBar, type PrsHubBridge } from "./src/prs/PrsPage";
import { forgetPrRows, PrRows, TaskPrs, type PrRowsHost } from "./src/prs/PrRows";
import { createPrMerge, PrMergeDialog, tellPrOp } from "./src/prs/merge";
import { prCounts, type PrSnapshot } from "./src/state/prs";
import {
  alpha,
  clearGlassPill,
  colors,
  focusRing,
  fieldFocus,
  hovered,
  FormDialog,
  type FormSheetAction,
  Icon,
  type IconName,
  isDark,
  macPaneFill,
  macWindowBase,
  paneGlassEdge,
  radius,
  scrollbarTheme,
  Spinner,
  ThinkingDots,
  SendAgain,
  Unanswered,
  WaitedFor,
  toastGlassSurface,
  tints,
  Tooltip,
  Badge,
  Button,
  CloseButton,
  composerField,
  composerGlass,
  composerRow,
  corner,
  curve,
  duration,
  eases,
  glide,
  relayout,
  sink,
  controlFont,
  cardFill,
  fill,
  Count,
  glass,
  IconButton,
  Indicator,
  TaskCard,
  taskCardBox,
  taskDot,
  TaskLine,
  taskStates,
  StepBar,
  Skeleton,
  fading,
  firstRead,
  Fold,
  Swap,
  type IndicatorStatus,
  Input as TextField,
  SearchField,
  Kbd,
  LoadError,
  Empty,
  connections,
  RowLine,
  rowInset,
  size,
  statusColor,
  Switch,
  touch,
  MenuRow,
  menuRow,
  MenuSep,
  MenuPanel,
  PopIn,
  popupSurface,
  menuBox,
  menuEnter,
  menuLeave,
  menuPopup,
  menuRowHover,
  ListRow,
  SettingsGroup,
  SettingsHint,
  cardEdge,
  SettingsItem,
  SettingsRow,
  SettingsChoices,
  SettingsTile,
  NumberField,
  CodeField,
  PageHeader,
  pageContent,
  font,
  footRoom,
  leading,
  SegmentGroove,
  Segmented,
  pickedFill,
  usesFormSheet,
  textSize,
} from "./src/ui";
import { OrderList } from "./src/ui/order-list";
import {
  answeredIds,
  answerOf,
  withdrawalOf,
  choiceLabel,
  choicesOf,
  dayLabel,
  dayKey,
  groupByDay,
  dayRangeLabel,
  greeting,
  type HubEvent,
  initials,
  isAsk,
  isHub,
  isHubLine,
  ASSISTANT,
  EVERYONE,
  knownClis,
  orderOf,
  claudeModelOf,
  effortLabel,
  modelName,
  runSummary,
  runWithOf,
  isVideo,
  isAudio,
  loadOf,
  mediaUrl,
  merge,
  normalizeUrl,
  osOf,
  recommended,
  type Attachment,
  attachProblem,
  ATTACH_MAX_BYTES,
  ATTACH_PART_BYTES,
  textDocName,
  ATTACH_MAX_COUNT,
  type Ask,
  fileSize,
  insertText,
  pasteAsFile,
  filePath,
  imageType,
  rows,
  type Status,
  TAGS,
  timeOf,
  dateTimeOf,
  waiting,
  wsUrl,
  autonomyLabel,
  cliLabel,
  cliName,
  intervalsWith,
  activityLine,
  everyLabel,
  routineTimes,
  scheduleHere,
  scheduleLabel,
  patches,
  slackChannels,
  settingsShown,
  slackCreateUrl,
  type SlackCheck,
  type SlackCheckItem,
  type SlackView,
  type DiscordView,
  discordInviteUrl,
  toggleDiscordChannel,
  MEDIA_DAYS,
  mediaDaysOf,
  type SettingsView,
  type Routine,
  NOTIFY_KINDS,
  type NotifyKind,
  type QuietHours,
  notifyPrefsOf,
  notifyPatch,
  QUIET_PRESETS,
  quietKey,
  type Row,
  type DataFile,
  type RuleGroup,
  RULE_PREFIXES,
  groupRules,
  ruleTitle,
  stripFrontMatter,
  type HostInfo,
  type Command,
  type CommandItem,
  commandItems,
  savedCommands,
  BUILTIN_COMMANDS,
  slashQuery,
  needsLabel,
  updateLine,
  updateSummary,
  requestLine,
  type FleetRequest,
  type UpdateLine,
  isQueued,
  taskConversation,
  sentAt,
  type TaskInfo,
} from "./src/state/hub";
import { notificationFor, type NotifyRules } from "./src/state/notify";
import { listChange, type ListChange } from "./src/state/lists";
import { columns, nameOf, unmarked } from "./src/state/options";
import { createDrafts } from "./src/state/drafts";
import { PAGE_MOST, taskCursor } from "./src/state/task-pages";
import { type McpServer, mcpServers, mcpProblem, sameMcp, mcpVars, formatPairs, parsePairs, splitCommand, joinCommand } from "./src/state/mcp-servers";
import { pairOf } from "./src/state/pair";
import { DEMO_CODE, DEMO_EMAIL, DEMO_TOKEN, DEMO_TOTP, DEMO_URL, hubFetch, isDemo, openSocket, type Socket } from "./src/state/demo";
// Email sign-in code length (backend/cloud/src/index.ts CODE_LEN): letters and digits, case-insensitive.
const CODE_LEN = 8;

type Config = { url: string; token: string };
/** `token` holds the login session (sent as `Bearer`, and `?token=` on the WebSocket and media URLs). */
const KEYS = { url: "hub.url", token: "hub.token", email: "hub.email", theme: "hub.theme", seen: "hub.lastSeen", notifyOff: "hub.notifyOff", draft: "hub.draft", channelsOpen: "hub.channelsOpen" };
/** iOS and Android draw the pages' headers (title, back, swipe back); the desktops and the web show the app's. */
const systemHeader = platform.os === "ios" || platform.os === "android";
const MONO = "monospace";


// ---------------------------------------------------------------- settings & connection

type Page = { origin?: string; theme?: string | null; ref?: string | null; pair?: string };

/** A function of the page's host (host.js on the web: push, badge, ...); null where there is none or it failed. */
async function hostCall<T>(name: string, args?: Record<string, unknown>): Promise<T | null> {
  try {
    if (!host.available()) return null;
    return ((await host.call(name, args ?? {})) ?? null) as T | null;
  } catch {
    return null;
  }
}

/** Where the app was served from on the web (nsh.json `web.host`); nothing elsewhere. */
async function pageInfo(): Promise<Page> {
  try {
    if (!host.available()) return {};
    return ((await host.call("page")) ?? {}) as Page;
  } catch {
    return {};
  }
}

type Boot = { config: Config | null; suggested: string; served: boolean; email: string; ref: string | null; pair?: string };

async function loadConfig(): Promise<Boot> {
  const page = await pageInfo();
  if (page.theme === "light" || page.theme === "dark") showTheme(page.theme);
  else {
    const saved = await Storage.getItem(KEYS.theme);
    if (saved === "light" || saved === "dark") { showTheme(saved); themePref.set(saved); }
  }
  const saved = await Storage.getItem(LANG_KEY);
  if (saved === "en" || saved === "zh") lang.set(saved);
  revealed.set((await Storage.getItem(PRIVATE_KEY)) === "1");
  let url = (await Storage.getItem(KEYS.url)) ?? "";
  const token = (await Storage.getItem(KEYS.token)) ?? "";
  if (!url && page.origin) url = page.origin;
  const suggested = url || page.origin || "";
  const email = (await Storage.getItem(KEYS.email)) ?? "";
  return { config: url && token ? { url: normalizeUrl(url), token } : null, suggested, served: !!page.origin, email, ref: page.ref ?? null, ...(page.pair ? { pair: page.pair } : {}) };
}

/** Where the real session waits while the owner looks around the demo, so one tap brings it back. */
const REAL = { url: "hub.real.url", token: "hub.real.token", email: "hub.real.email" };
/** Whether a real session is currently parked while viewing Demo (reactive so Settings labels stay accurate). */
const parkedRealUrl = signal<string | null>(null);
/** When toggling Demo from inside Settings, reopen Settings on the same tab right after the hub swaps. */
let reopenSettingsTab: SettingsTab | null = null;
/** Set by App: swaps the connected hub without going through the login screen. */
let switchHub: (c: Config) => void = () => {};
/** Signed in: park the real session and open the on-device demo. In the demo: restore the parked session (or sign in). */
async function toggleDemo(cur: Config, opts?: { keepSettingsTab?: SettingsTab; onNeedLogin?: () => void }) {
  if (isDemo(cur.url)) {
    const url = await Storage.getItem(REAL.url);
    const token = await Storage.getItem(REAL.token);
    const savedEmail = await Storage.getItem(REAL.email);
    if (!url || !token) {
      opts?.onNeedLogin?.();
      return;
    }
    await Storage.removeItem(REAL.url);
    await Storage.removeItem(REAL.token);
    await Storage.removeItem(REAL.email);
    parkedRealUrl.set(null);
    await Storage.setItem(KEYS.url, url);
    await Storage.setItem(KEYS.token, token);
    if (savedEmail) await Storage.setItem(KEYS.email, savedEmail);
    reopenSettingsTab = opts?.keepSettingsTab ?? null;
    switchHub({ url, token });
  } else {
    const savedEmail = await Storage.getItem(KEYS.email);
    await Storage.setItem(REAL.url, cur.url);
    await Storage.setItem(REAL.token, cur.token);
    if (savedEmail) await Storage.setItem(REAL.email, savedEmail);
    parkedRealUrl.set(cur.url);
    await Storage.setItem(KEYS.url, DEMO_URL);
    await Storage.setItem(KEYS.token, DEMO_TOKEN);
    reopenSettingsTab = opts?.keepSettingsTab ?? null;
    switchHub({ url: DEMO_URL, token: DEMO_TOKEN });
  }
}
const demoLabel = (cur: Config) =>
  isDemo(cur.url)
    ? (parkedRealUrl() ? L("Back to my hub", "切回正式账号") : L("Sign in to live account", "登录正式账号"))
    : L("Switch to Demo", "切换到 Demo");

type Conn = "connecting" | "live" | "offline" | "unauthorized" | "blocked";
/** The Worker's IP allow-list (HUB_ALLOW_IPS) turned this device away; `ip` is its address as the Worker saw it. */
const ipBlocked = (status: number, data: unknown): string | null =>
  status === 403 && (data as { error?: unknown })?.error === "ip_blocked" ? String((data as { ip?: unknown }).ip ?? "?") : null;

/** Failed reconnects in a row before the owner hears about it; anything shorter recovers silently. */
const OFFLINE_AFTER = 5;
/** Heartbeat: a socket can die silently (sleep, network switch, idle NAT timeout) and never fire `close`, leaving the
 * chat "live" but frozen. Ping on this interval; no frame back within STALE_AFTER means the socket is dead. */
const PING_EVERY = 25_000;
const STALE_AFTER = 60_000;

/** Where the signed-in email of a server is kept between starts. */
const accountKeyOf = (url: string) => `hub.account:${url}`;
/** Where this device keeps what Today showed last, for the next start: the dashboard and the cards that waited. */
const todayKeyOf = (url: string) => `hub.today:${url}`;
const prsKeyOf = (url: string) => `hub.prs.cache:${url}`;
/** What the last owner of a server saw there: none of it stays on a device they signed out of. */
const forgetServer = (url: string) => Promise.all([accountKeyOf(url), todayKeyOf(url), prsKeyOf(url)].map((key) => Storage.removeItem(key)));
/** A message the server answered with an error. */
class SendError extends Error { constructor(text: string, readonly status: number) { super(text); } }
const TODAY_SAVE_MS = 5_000;
/** What comes in within this time makes one notification. */
const TELL_MS = 1_000;
/** How long a message of the conversation stands on screen before its list says so. */
const VIEWED_MS = 300;

function createHub(cfg: Config) {
  const events = signal<HubEvent[]>([]);
  const status = signal<Status | null>(null);
  const prs = signal<PrSnapshot>({ items: [], repos: [], updatedAt: "", ops: [] });
  const conn = signal<Conn>("connecting");
  const blockedIp = signal("");
  const loaded = signal(false);
  /** The dashboard was asked for once and answered, or did not come: what is missing by then is not merely late. */
  const asked = signal(false);
  /** Connections made so far: each new one sends again what did not get through. `conn` stays "live" over a short drop. */
  const links = signal(0);
  /** The cards Today showed last time, until the feed has been read. */
  const kept = signal<HubEvent[]>([]);
  /** The feed has been read from the server. */
  const fed = signal(false);
  /** The signed-in email. The server tells it: a pairing link signs a device in without one being typed. The last one is
   *  kept for the next start, and the one typed at an email sign-in stands in on a server too old to tell. */
  const account = signal(isDemo(cfg.url) ? DEMO_EMAIL : "");
  const accountKey = accountKeyOf(cfg.url);
  if (!isDemo(cfg.url)) void (async () => {
    const saved = (await Storage.getItem(accountKey)) || (await Storage.getItem(KEYS.email));
    if (saved && saved !== DEMO_EMAIL && !untracked(account)) account.set(saved);
  })();
  const headers = { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" };
  const prsCacheKey = prsKeyOf(cfg.url);
  let disposed = false;
  let socket: Socket | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let prsRefreshTimer: ReturnType<typeof setTimeout> | undefined;
  const detailInflight = new Set<string>();
  const pendingPrOps = signal<Record<string, { kind: "merge" | "override"; at: number; opId?: string }>>({});
  const prOpSettled = signal<{ prId: string; kind: "merge" | "override"; ok: boolean; gone?: boolean; message: string; at: number } | null>(null);
  let failures = 0;
  let lastFrame = 0;

  /** Presses the host has answered for, or has not in time, no longer hold their PR. */
  function settlePrOps(next: PrSnapshot) {
    const pending = untracked(pendingPrOps);
    const ids = Object.keys(pending);
    if (ids.length) {
      const nowMs = Date.now();
      let changed = false;
      const remaining: Record<string, { kind: "merge" | "override"; at: number; opId?: string }> = { ...pending };
      for (const id of ids) {
        const entry = pending[id];
        const op = (next.ops ?? []).find((o) =>
          o.prId === id && o.kind === entry.kind
          && (entry.opId ? o.id === entry.opId : (Date.parse(o.at) || 0) >= entry.at - 5_000),
        );
        const gone = !next.items.some((x) => x.id === id);
        if (op?.state === "error") {
          delete remaining[id];
          changed = true;
          prOpSettled.set({ prId: id, kind: entry.kind, ok: false, message: op.message || L("Operation failed.", "操作失败。"), at: nowMs });
        } else if (op?.state === "done") { // not when the PR is gone alone: it may have been closed
          delete remaining[id];
          changed = true;
          prOpSettled.set({
            prId: id,
            kind: entry.kind,
            ok: true,
            gone,
            message: op?.message || (entry.kind === "merge" ? L(`Merged ${id}`, `已合并 ${id}`) : L(`Updated ${id}`, `已更新 ${id}`)),
            at: nowMs,
          });
        } else if (nowMs - entry.at > 90_000 && entry.kind === "merge" && next.items.some((x) => x.id === id && x.merge)) {
          // several presses wait for each other: the host has the request and its own state shows from here on
          delete remaining[id];
          changed = true;
        } else if (nowMs - entry.at > 90_000) {
          delete remaining[id];
          changed = true;
          prOpSettled.set({
            prId: id,
            kind: entry.kind,
            ok: false,
            message: entry.kind === "merge" && gone ? L(`${id} is not open any more: merged or closed. See it on GitHub.`, `${id} 已不在未合并的 PR 里：可能已合并，也可能被关闭了，请到 GitHub 上看。`) : entry.kind === "merge"
              ? L(`Merge timed out for ${id}. Check host status or refresh.`, `${id} 合并超时，请看主机是否在线，或刷新确认。`)
              : L(`Review update timed out for ${id}. Check host status or refresh.`, `${id} 更改评审超时，请看主机是否在线，或刷新确认。`),
            at: nowMs,
          });
        }
      }
      if (changed) pendingPrOps.set(remaining);
    }
  }

  function applyPrs(next: PrSnapshot, fromServer = true) {
    if (prsRefreshTimer) { clearTimeout(prsRefreshTimer); prsRefreshTimer = undefined; }
    if (fromServer) settlePrOps(next);
    prs.set(next);
    if (!isDemo(cfg.url) && !disposed) {
      try {
        void Storage.setItem(prsCacheKey, JSON.stringify({ ...next, refreshing: false }));
      } catch {
        /* ignore quota / storage errors */
      }
    }
  }

  function markPrOpPending(prId: string, kind: "merge" | "override", opId?: string) {
    const cur = untracked(pendingPrOps);
    const prev = cur[prId];
    const at = prev && prev.kind === kind ? prev.at : Date.now();
    pendingPrOps.set({ ...cur, [prId]: { kind, at, ...(opId ? { opId } : prev?.kind === kind && prev.opId ? { opId: prev.opId } : {}) } });
    // no list comes from a host that is away
    setTimeout(() => { if (!disposed) settlePrOps(untracked(prs)); }, 91_000);
  }

  function clearPrOpPending(prId: string) {
    const cur = untracked(pendingPrOps);
    if (!(prId in cur)) return;
    const next = { ...cur };
    delete next[prId];
    pendingPrOps.set(next);
  }

  function patchPrOptimistic(prId: string, patch: Partial<PrSnapshot["items"][number]>) {
    const cur = untracked(prs);
    applyPrs({ ...cur, items: cur.items.map((x) => (x.id === prId ? { ...x, ...patch } : x)) }, false);
  }

  // Local-first offline cache: hydrate immediately on startup before the network answers
  if (!isDemo(cfg.url)) {
    void Storage.getItem(prsCacheKey).then((raw) => {
      if (disposed || !raw) return;
      try {
        const cached = JSON.parse(raw) as PrSnapshot;
        if (Array.isArray(cached.items) && !untracked(prs).updatedAt) {
          prs.set({ ...cached, refreshing: false });
        }
      } catch {
        /* corrupt cache */
      }
    }).catch(() => {});
  }

  // Today opens on what this device showed last, not on an empty page; what the server sends replaces it
  const todayKey = todayKeyOf(cfg.url);
  if (!isDemo(cfg.url)) {
    void Storage.getItem(todayKey).then((raw) => {
      if (disposed || !raw) return;
      try {
        const seen = JSON.parse(raw) as { status: Status; cards: HubEvent[] };
        if (!Array.isArray(seen.status?.hosts) || !Array.isArray(seen.status.active) || !Array.isArray(seen.status.decisions) || !Array.isArray(seen.cards)) return;
        if (!untracked(fed)) kept.set(seen.cards);
        if (!untracked(status)) status.set(seen.status);
      } catch {
        /* corrupt cache */
      }
    }).catch(() => {});
    let save: ReturnType<typeof setTimeout> | undefined;
    const write = () => {
      clearTimeout(save);
      save = undefined;
      const st = untracked(status);
      if (disposed || !st || !untracked(fed)) return;
      const open = new Set(st.decisions.map((d) => d.id));
      void Storage.setItem(todayKey, JSON.stringify({ status: st, cards: untracked(events).filter((e) => isAsk(e) && open.has(e.ref!)) })).catch(() => {});
    };
    effect(() => {
      if (!status() || !fed()) return;
      events();
      save ??= setTimeout(write, TODAY_SAVE_MS);
    });
    effect(() => { if (lifecycle() !== "active" && save) write(); });
    cleanup(() => clearTimeout(save));
  }

  const last = () => {
    const evs = untracked(events);
    return evs.length ? evs[evs.length - 1].ts : "";
  };

  /** The HTTP status the server last failed with; 0 when it did not answer at all. */
  const trouble = signal(0);
  let met = false; // connected at least once: a short drop then waits for a second failure before it is told
  /** The server's newest event at the last catch-up (`seq`). An event keeps the time of the computer that wrote it, whose clock may
   *  be slow or whose message late: asked for by time alone, it would never come. */
  let reached: number | undefined;
  /** Told what came in since the feed was read: live, or fetched after a break. `above`: the newest time there was before. `rest`: part
   *  of a gap, which was told of already as the newest of it came in. */
  type Arrival = (fresh: HubEvent[], above: string, rest: boolean) => void;
  const arrivals = new Set<Arrival>();
  const onArrival = (told: Arrival) => { arrivals.add(told); cleanup(() => arrivals.delete(told)); };
  function take(incoming: HubEvent[], above: string, rest = false) {
    const have = new Set(untracked(events).map((e) => e.id)), fresh = incoming.filter((e) => !have.has(e.id));
    if (!fresh.length) return;
    batch(() => {
      events.update((evs) => merge(evs, fresh));
      for (const told of arrivals) told(fresh, above, rest);
    });
  }
  /** What came in between two looks is more than one answer holds: the server gives the newest, and says where the rest begins. */
  const gaps: { after: number; before: number; above: string }[] = [];
  let filling = false;
  /** Fetches the rest, one answer after the other and only while the app is in use. A failure leaves it for the next look. */
  async function fillGaps() {
    if (filling) return;
    filling = true;
    try {
      while (gaps.length && !disposed && untracked(lifecycle) === "active") {
        const gap = gaps.at(-1)!, r = await hubFetch(`${cfg.url}/api/feed?after=${gap.after}&before=${gap.before}`, { headers });
        const body = (await r.json()) as { events: HubEvent[]; more?: number };
        if (!r.ok || !Array.isArray(body.events) || disposed) return;
        take(body.events, gap.above, true);
        if (body.more && body.more < gap.before) gap.before = body.more;
        else gaps.splice(gaps.indexOf(gap), 1);
      }
    } catch {
      /* the next look goes on */
    } finally {
      filling = false;
    }
  }
  /** Whether the server answered. */
  async function loadFeed(): Promise<boolean> {
    // until the feed was read once, all of it: a message sent or pushed before that is not where the history ends
    const since = untracked(fed) ? last() : "", after = since ? reached : undefined, query = since ? `?since=${encodeURIComponent(since)}${after === undefined ? "" : `&after=${after}`}` : "";
    let status = 0;
    try {
      const r = await hubFetch(`${cfg.url}/api/feed${query}`, { headers });
      status = r.status;
      if (r.status === 401) { conn.set("unauthorized"); return false; }
      const body = (await r.json().catch(() => ({}))) as { events: HubEvent[]; seq?: number; more?: number };
      const ip = ipBlocked(r.status, body);
      if (ip) { blockedIp.set(ip); conn.set("blocked"); return false; } // retried with the socket: the device may change networks
      if (untracked(conn) === "blocked") conn.set("connecting");
      if (!r.ok || !Array.isArray(body.events)) throw new Error(String(r.status));
      reached = body.seq;
      if (untracked(fed)) take(body.events, since);
      else events.update((evs) => merge(evs, body.events));
      if (after !== undefined && body.more && !gaps.some((g) => g.after === after)) gaps.push({ after, before: body.more, above: since });
      fed.set(true);
      kept.set([]);
      void fillGaps();
      return true;
    } catch {
      trouble.set(status >= 400 ? status : 0);
      const c = untracked(conn);
      if (!disposed && c !== "unauthorized" && c !== "blocked" && c !== "offline" && (!met || failures >= 2)) conn.set("offline");
      return false;
    } finally {
      loaded.set(true);
    }
  }

  async function loadStatus() {
    try {
      const r = await hubFetch(`${cfg.url}/api/status`, { headers });
      if (!r.ok) return;
      const next = (await r.json()) as Status;
      if (disposed) return; // signed out meanwhile: the email stays forgotten
      status.set(next);
      if (next.account && next.account !== untracked(account)) { account.set(next.account); void Storage.setItem(accountKey, next.account); }
    } catch {
      /* the feed reports the connection */
    } finally {
      asked.set(true);
    }
  }

  async function loadPrs() {
    try {
      const r = await hubFetch(`${cfg.url}/api/prs`, { headers });
      if (r.ok) {
        const snap = (await r.json()) as PrSnapshot;
        // Don't clobber a populated local-first cache with an empty cold-start Worker snapshot
        if (snap.updatedAt || !untracked(prs).items.length) applyPrs(snap);
      } else if (r.status === 404) {
        prs.update((p) => ({
          ...p,
          refreshing: false,
          error: L(
            "This hub doesn't support Pull Requests yet. Deploy the updated Worker & restart the primary host.",
            "云端的 Zeno 版本较旧，还看不了 PR。请更新云端和主机。",
          ),
        }));
      }
    } catch {
      /* offline: keep local-first cached snapshot intact */
    }
  }

  async function refreshPrs(force = false, repo?: string) {
    if (prsRefreshTimer) clearTimeout(prsRefreshTimer);
    prs.update((p) => ({ ...p, refreshing: true, error: undefined }));
    // Safety valve: never leave the UI stuck on a spinner if primary is offline or throttled
    prsRefreshTimer = setTimeout(() => {
      prsRefreshTimer = undefined;
      if (!disposed) prs.update((p) => (p.refreshing ? { ...p, refreshing: false } : p));
    }, 20_000);
    try {
      const r = await hubFetch(`${cfg.url}/api/prs/refresh`, {
        method: "POST",
        headers,
        body: JSON.stringify({ force, ...(repo ? { repo } : {}) }),
      });
      if (r.ok) {
        const data = (await r.json()) as PrSnapshot & { queued?: boolean };
        if (Array.isArray(data.items)) applyPrs(data);
        else if (!data.queued) await loadPrs();
      } else if (r.status === 404) {
        if (prsRefreshTimer) { clearTimeout(prsRefreshTimer); prsRefreshTimer = undefined; }
        prs.update((p) => ({
          ...p,
          refreshing: false,
          error: L(
            "This hub doesn't support Pull Requests yet. Deploy the updated Worker & restart the primary host.",
            "云端的 Zeno 版本较旧，还看不了 PR。请更新云端和主机。",
          ),
        }));
      } else {
        if (prsRefreshTimer) { clearTimeout(prsRefreshTimer); prsRefreshTimer = undefined; }
        const body = (await r.json().catch(() => ({}))) as { error?: string };
        prs.update((p) => ({ ...p, refreshing: false, error: body.error || `HTTP ${r.status}` }));
      }
    } catch (e) {
      if (prsRefreshTimer) { clearTimeout(prsRefreshTimer); prsRefreshTimer = undefined; }
      prs.update((p) => ({ ...p, refreshing: false, error: L("Can’t reach the server", "连不上服务器") }));
    }
  }

  async function loadPrDetail(repo: string, number: number) {
    const key = `${repo.toLowerCase()}#${number}`;
    if (detailInflight.has(key)) return;
    detailInflight.add(key);
    try {
      const r = await hubFetch(`${cfg.url}/api/prs/detail`, {
        method: "POST",
        headers,
        body: JSON.stringify({ repo, number }),
      });
      if (r.ok) {
        const data = (await r.json()) as { item?: PrSnapshot["items"][number] };
        if (data.item) {
          const cur = untracked(prs);
          const next: PrSnapshot = {
            ...cur,
            items: cur.items.map((x) => (x.id === data.item!.id ? data.item! : x)),
          };
          applyPrs(next);
        }
      }
    } catch {
      /* offline or unsupported hub — gracefully degrade to Tier-1 data */
    } finally {
      setTimeout(() => detailInflight.delete(key), 15_000);
    }
  }

  function setPrRepos(repos: string[]) {
    const clean = [...new Set(repos.map((r) => r.trim().toLowerCase()).filter(Boolean))];
    const allowed = new Set(clean);
    const cur = untracked(prs);
    const nextUpdatedAt: Record<string, string> = {};
    for (const [k, v] of Object.entries(cur.repoUpdatedAt ?? {})) {
      if (allowed.has(k)) nextUpdatedAt[k] = v;
    }
    applyPrs({
      ...cur,
      repos: clean,
      items: cur.items.filter((x) => allowed.has(x.repo.toLowerCase())),
      repoUpdatedAt: nextUpdatedAt,
    });
  }

  function stream() {
    if (disposed || untracked(conn) === "unauthorized") return;
    const ws = openSocket(wsUrl(cfg.url, cfg.token));
    socket = ws;
    ws.onopen = () => {
      failures = 0;
      met = true;
      lastFrame = Date.now();
      conn.set("live");
      // whatever changed while disconnected; from here on the hub pushes it. What waits for the connection goes by it too.
      void loadStatus().then(() => { if (!disposed) links.update((n) => n + 1); });
      loadPrs();
    };
    ws.onmessage = (m: { data: unknown }) => {
      if (ws === socket) lastFrame = Date.now();
      if (m.data === "pong") return;
      try {
        const d = JSON.parse(String(m.data)) as HubEvent & { $status?: Status; $prs?: PrSnapshot };
        if (d.$status) status.set(d.$status);
        else if (d.$prs) applyPrs(d.$prs);
        else take([d], last());
      } catch {
        /* not JSON */
      }
    };
    ws.onclose = () => {
      if (disposed || ws !== socket) return; // a socket replaced by `revive` already reconnected
      socket = null;
      if (++failures >= OFFLINE_AFTER && untracked(conn) !== "unauthorized" && untracked(conn) !== "blocked") conn.set("offline");
      clearTimeout(retry);
      retry = setTimeout(async () => {
        await loadFeed();
        stream();
      }, 3000);
    };
  }

  /** How far the files of messages not sent yet have come: a retry goes on from there. */
  const uploaded = new WeakMap<Attachment, { url: string; parts: number }>();
  /** A request sent again when it got lost on the way or the server stumbled: up to four times, none later than a minute after the first. */
  async function persist<R extends { status: number }>(go: () => Promise<R>): Promise<R> {
    const until = Date.now() + 60_000;
    for (let wait = 1000; ; wait *= 3) {
      const last = () => disposed || wait > 9000 || Date.now() + wait > until;
      try {
        const r = await go();
        if (r.status < 500 || last()) return r;
      } catch (e) {
        if (last()) throw e;
      }
      await new Promise((done) => setTimeout(done, wait));
    }
  }
  /** Uploads one file the owner attaches; resolves with its media path ("/media/…"). */
  async function upload(a: Attachment): Promise<string> {
    const size = a.file.size, count = Math.ceil(size / ATTACH_PART_BYTES);
    const post = async (path: string, body: Blob | FormData, type?: string) => {
      const r = await hubFetch(`${cfg.url}/api/uploads${path}`, { method: "POST", headers: { Authorization: headers.Authorization, ...(type ? { "Content-Type": type } : {}) }, body });
      return { status: r.status, url: r.ok ? ((await r.json()) as { url: string }).url : "" }; // an answer cut off is a lost one
    };
    const taken = (r: { status: number; url: string }) => {
      if (r.status === 401) conn.set("unauthorized");
      if (r.status === 409) uploaded.delete(a); // the server no longer has its beginning
      if (!r.url) throw new Error(L(`Couldn’t upload ${a.name} (${r.status})`, `${a.name} 上传失败（${r.status}）`));
      return r.url;
    };
    const lost = () => { throw new Error(L(`${a.name} didn’t get through: the connection is too slow or was cut`, `${a.name} 没传上去，网络太慢或断开了`)); };
    let { url, parts } = uploaded.get(a) ?? { url: "", parts: 0 };
    // In one request a picture has a minute to get through and is lost whole when the connection breaks, so on a poor one no retry ever helped.
    // Each request takes more of them while they go fast, and one again when they no longer do.
    for (let many = 1; count > 1 && parts < count; ) {
      const at = parts * ATTACH_PART_BYTES, from = parts ? `id=${encodeURIComponent(url.slice(7))}` : `name=${encodeURIComponent(a.name)}&type=${encodeURIComponent(a.type)}`;
      let sent = 0, started = 0;
      const go = () => persist(() => {
        if (sent) many = 1;
        sent = Math.min(many, count - parts); started = Date.now();
        return post(`/part?n=${parts}&of=${count}&${from}`, a.file.slice(at, at + sent * ATTACH_PART_BYTES), "application/octet-stream");
      });
      const r = await go().catch((e) => { if (sent === 1 || disposed) throw e; return go(); }).catch(lost); // several may have taken all the time there was: one may still get through
      if (r.status === 404) { uploaded.delete(a); url = ""; break; } // a server from before this takes it whole
      url = taken(r);
      parts += sent;
      uploaded.set(a, { url, parts });
      const took = Date.now() - started;
      if (took < 4000) many = Math.min(many * 2, 32);
      else if (took > 15_000) many = 1;
    }
    if (url) return url;
    const fd = new FormData();
    fd.append("file", a.file, a.name);
    url = taken(await post("", fd).catch(lost));
    uploaded.set(a, { url, parts: count });
    return url;
  }

  async function send(text: string, replyTo: string | null, files: Attachment[] = [], thread = false, clientId?: string, channel?: string, how: { ask?: Ask; now?: boolean; act?: boolean } = {}) {
    const attachments: string[] = [];
    for (const f of files) attachments.push(await upload(f));
    const r = await hubFetch(`${cfg.url}/api/messages`, {
      method: "POST",
      headers,
      body: JSON.stringify({ text, ...(clientId ? { client_id: clientId } : {}), ...(replyTo ? { reply_to: replyTo } : {}), ...(attachments.length ? { attachments } : {}), ...(thread ? { thread } : {}), ...(channel ? { channel } : {}), ...how }),
    }).catch(() => { throw new Error(L("Can’t reach the server", "连不上服务器")); });
    if (r.status === 401) conn.set("unauthorized");
    if (!r.ok) {
      if (r.status === 400) for (const f of files) uploaded.delete(f); // it may be the files it does not find: a retry sends them anew
      throw new SendError(L(`Send failed (${r.status})`, `发送失败（${r.status}）`), r.status);
    }
    const ev = (await r.json()) as HubEvent;
    if (ev?.id) events.update((evs) => merge(evs, [ev]));
    return ev?.id;
  }

  async function settings(patch?: Record<string, unknown>): Promise<SettingsView> {
    const r = await hubFetch(`${cfg.url}/api/settings`, patch ? { method: "PUT", headers, body: JSON.stringify(patch) } : { headers })
      .catch(() => { throw new Error(L("Can’t reach the server", "连不上服务器")); });
    if (r.status === 401) conn.set("unauthorized");
    if (!r.ok) throw new Error(L(`Couldn’t ${patch ? "save" : "load"} settings (${r.status})`, `设置${patch ? "保存" : "读取"}失败（${r.status}）`));
    return (await r.json()) as SettingsView;
  }

  /** A JSON call of the hub's API: never throws (status 0 when unreachable); a 401 ends the session. */
  async function api(method: string, path: string, body?: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
    try {
      const r = await hubFetch(`${cfg.url}${path}`, method === "GET" ? { headers } : { method, headers, body: JSON.stringify(body ?? {}) });
      if (r.status === 401) conn.set("unauthorized");
      let data: Record<string, unknown> = {};
      try {
        data = ((await r.json()) ?? {}) as Record<string, unknown>;
      } catch {
        /* no body */
      }
      return { ok: r.ok, status: r.status, data };
    } catch {
      return { ok: false, status: 0, data: {} };
    }
  }

  async function logout() {
    try {
      await hubFetch(`${cfg.url}/api/auth/logout`, { method: "POST", headers });
    } catch {
      /* forgotten locally either way */
    }
  }

  /** Drops a silently dead socket and reconnects at once, catching up on what was missed. */
  function revive() {
    const dead = socket;
    socket = null;
    try { dead?.close(); } catch { /* already gone */ }
    clearTimeout(retry);
    void loadFeed().then(stream);
  }

  /** The socket's health: ping it, and replace it when nothing (pong or event) came back in time, or when it
   *  is closed and never said so. */
  function heartbeat() {
    if (disposed || !socket || !socket.readyState) return;
    if (socket.readyState >= 2 || Date.now() - lastFrame > STALE_AFTER) return revive();
    try { socket.send("ping"); } catch { revive(); }
  }

  loadFeed().then(stream);
  loadStatus();
  loadPrs();
  const pinger = setInterval(heartbeat, PING_EVERY);
  // back from the background (or a sleeping laptop): fetch what was missed and check the socket right away
  effect(() => {
    if (lifecycle() !== "active") return;
    untracked(() => {
      if (disposed) return;
      void loadFeed();
      if (socket?.readyState !== 1 || Date.now() - lastFrame < PING_EVERY) return;
      const sent = Date.now();
      try { socket.send("ping"); } catch { return revive(); }
      setTimeout(() => !disposed && lastFrame < sent && revive(), 10_000); // a live socket answers well within this
    });
  });
  // the socket pushes the dashboard; only without it does the app poll, and slowly (Cloudflare free plan)
  const timer = setInterval(() => untracked(conn) !== "live" && loadStatus(), 120_000);
  const dispose = () => {
    disposed = true;
    clearInterval(timer);
    clearInterval(pinger);
    clearTimeout(retry);
    if (prsRefreshTimer) clearTimeout(prsRefreshTimer);
    socket?.close();
  };
  return { drafts: createDrafts(createAttachments), events, status, account, prs, pendingPrOps, prOpSettled, loadPrs, refreshPrs, loadPrDetail, setPrRepos, markPrOpPending, clearPrOpPending, patchPrOptimistic, conn, trouble, blockedIp, loaded, asked, links, kept, onArrival, reached: () => reached, /** More came in than was fetched so far. */ behind: () => gaps.length > 0, loadFeed, send, settings, api, logout, dispose, cfg };
}
type Hub = ReturnType<typeof createHub>;

/** Tells the team which language the owner picked (set while connected): the app and what the team writes go together. */
let teamLanguage: ((id: "en" | "zh") => void) | null = null;
function pickLang(id: string) {
  if (id !== "en" && id !== "zh") return;
  lang.set(id);
  Storage.setItem(LANG_KEY, id);
  teamLanguage?.(id);
}

/** English or Chinese; the app speaks English until the owner picks. */
function LangChoices() {
  return (
    <Choices
      label={L("Language", "语言")}
      choices={LANGS.map((l) => ({ id: l.id, label: l.label, testID: `lang-${l.id}` }))}
      selected={lang()}
      onPick={pickLang}
    />
  );
}

/** The appearance the user chose: the system's (the default), or one of its own. */
type ThemePref = "system" | "light" | "dark";
const themePref = signal<ThemePref>("system");
/** Shows it, in a browser's own bars too, which know the system's only (src/web/host.js); a phone's system bars follow by themselves. */
function showTheme(pref: ThemePref) {
  setColorScheme(pref);
  void hostCall("theme", { theme: pref });
}
function setTheme(pref: ThemePref) {
  themePref.set(pref);
  showTheme(pref);
  if (pref === "system") Storage.removeItem(KEYS.theme);
  else Storage.setItem(KEYS.theme, pref);
}
function toggleTheme() {
  setTheme(colorScheme() === "dark" ? "light" : "dark");
}
/** The three appearances, for the segmented controls (Auto first, as the system's own). */
const THEME_PREFS: ThemePref[] = ["system", "light", "dark"];
const themeTitle = (pref: ThemePref) => pref === "system" ? L("Auto", "跟随系统") : pref === "light" ? L("Light", "浅色") : L("Dark", "深色");
/** The appearance as segments: Auto, Light, Dark. `glass`: on the account sheet. */
function AppearanceSegments(props: { glass?: boolean; testID: string }) {
  return (
    <Segmented
      fill
      glass={props.glass}
      accessibilityLabel={L("Appearance", "外观")}
      options={THEME_PREFS.map((t) => ({ value: t, label: themeTitle(t), testID: `${props.testID}-${t}` }))}
      value={themePref()}
      onChange={setTheme}
    />
  );
}

// ---------------------------------------------------------------- small pieces (the gallery's idioms)

/**
 * Masks for a scroll's edge where no hairline parts it from what is beside it: its content fades out over that edge
 * rather than being cut off at it. A view takes one mask; a scroll that fades at both ends takes the top one on a view
 * around it.
 */
/** One fade length everywhere, kept short so a screen has few blurred bands. */
/** Native fading edge length for scrollable lists and panes (keeps scrollbars unmasked). */
const LIST_FADE = 14;
/** Shared edge for controls and grouped settings surfaces. */
const surfaceEdge = () => colors.line;
/** The desktops whose surfaces are drawn for a window with a material behind it. Only Windows 11 keeps one (Acrylic);
 * macOS drops it when the app starts. */
const windowMaterial = hasWindow && (platform.os === "macos" || platform.os === "windows");
/**
 * The chat as a floating pane on the window's base (macOS, wide): inset from the window's top, right and bottom
 * edges, with corners nested in the window's. The
 * card has a plain fill (`macPaneFill`), and a faint hairline rim marks its edge.
 */
const paneGlass = (): ViewStyle => {
  const mac = platform.os === "macos";
  // Nex-grade directional specular edge on macOS, with no glass under it: a pane-sized one is blurred again on every
  // frame of a scroll. Clean thin wash on Windows Acrylic.
  const rim = alpha(colors.text, mac ? (isDark() ? 0.08 : 0.05) : (isDark() ? 0.12 : 0.08));
  return {
    marginTop: paneInset, marginBottom: paneInset,
    borderRadius: corner.dialog, borderTopLeftRadius: corner.dialog, borderBottomLeftRadius: corner.dialog, borderTopRightRadius: corner.dialog, borderBottomRightRadius: corner.dialog,
    borderCurve: "continuous",
    borderWidth: mac ? 0 : 1, borderLeftWidth: mac ? 0 : 1, borderColor: rim, borderLeftColor: rim,
    ...(mac ? { backgroundColor: macPaneFill(), boxShadow: paneGlassEdge() }
      : windowMaterial ? { backgroundColor: alpha(colors.background, isDark() ? 0.5 : 0.72) }
      : { backgroundColor: colors.background, boxShadow: paneGlassEdge() }),
  };
};
/** The report reader's width when it first opens. */
const READER_WIDTH = 760;

/** Links use a quiet, underlined accent shared by the app's themes. */
const linkColor = () => token("link");

/** The app's mark at a size of its own. */
function Mark(props: { size?: number }) {
  const s = props.size ?? 24;
  return <Image src={isDark() ? markDark : markLight} accessibilityLabel="" style={{ width: s, height: s }} />;
}

/** Opens a task's page from a T-0000 in any text (set by the channel). */
let taskLink: (id: string) => void = () => {};
/** A task opened to go on talking about it: its page puts the caret in the box, with the step to confirm already in it. */
const discussing = signal<{ id: string; act?: string } | null>(null);
const discussTask = (id: string, act?: string) => { discussing.set({ id, ...(act ? { act } : {}) }); taskLink(id); };
/** What the PRs under a message work with (set by the channel). */
let prHost: PrRowsHost | null = null;

/** A task's state from the hub's status (set by the channel), for the chips' dots. */
let taskState: (id: string) => string | undefined = () => undefined;

/** The app's syntax in messages (`extensions`, `pattern`): task ids and decision / proposal ids, shown by `renderCustom`. */
const EXTENSIONS: MarkdownExtension[] = [
  // ids minted on a non-primary host carry its letter (T-M0001, D-H0002)
  { name: "task", pattern: "\\bT-[A-Z]?\\d{4}\\b" },
  { name: "item", pattern: "\\b[DP]-[A-Z]?\\d{4}\\b" },
];
/**
 * An id inside a file path ("tasks/done/T-0930.md", "T-0930/notes") names the file, not the task: it stays plain
 * text, so the path reads and copies whole. The patterns cannot see past the match (Rust's `regex` has no
 * lookaround), so this looks at the text on either side of each chip.
 */
function pathInlines(inlines: TextViewInline[]): TextViewInline[] {
  const out: TextViewInline[] = [];
  const text = (t: string) => {
    const prev = out[out.length - 1];
    if (prev?.type === "text") out[out.length - 1] = { ...prev, text: prev.text + t };
    else out.push({ type: "text", text: t });
  };
  inlines.forEach((i, k) => {
    if (i.type === "custom" && (i.name === "task" || i.name === "item")) {
      const prev = out[out.length - 1];
      const next = inlines[k + 1];
      const before = prev?.type === "text" ? prev.text : "";
      const after = next?.type === "text" ? next.text : "";
      if (/[\w.-]\/$/.test(before) || /^(\.\w|\/[\w.-])/.test(after)) return text(i.text ?? "");
    }
    if (i.type === "text") return text(i.text);
    out.push("content" in i && Array.isArray(i.content) ? ({ ...i, content: pathInlines(i.content) } as TextViewInline) : i);
  });
  return out;
}
const GH = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/(pull|issues)\/(\d+)\/?$/;

/** A bare GitHub PR or issue link reads as "nsh#747": still a plain link, not a chip (GFM autolinks bare URLs). */
function ghInlines(inlines: TextViewInline[]): TextViewInline[] {
  return inlines.map((i): TextViewInline => {
    if (i.type === "link") {
      const m = i.url.match(GH);
      const bare = i.content.length === 1 && i.content[0].type === "text" && i.content[0].text.replace(/\/$/, "") === i.url.replace(/\/$/, "");
      return m && bare ? { ...i, content: [{ type: "text", text: `${m[2]}#${m[4]}` }] } : i;
    }
    return "content" in i && Array.isArray(i.content) ? ({ ...i, content: ghInlines(i.content) } as TextViewInline) : i;
  });
}
/** A link's target, so ".../pull/12" and ".../issues/12" (what "nsh #12" links to) count as the same one. */
const linkKey = (url: string) => { const m = url.match(GH); return m ? `${m[1]}/${m[2]}#${m[4]}`.toLowerCase() : url.replace(/\/$/, ""); };
const inlineText = (i: TextViewInline): string => ("text" in i && typeof i.text === "string" ? i.text : "content" in i && Array.isArray(i.content) ? i.content.map(inlineText).join("") : "");
/**
 * A paragraph gives each link once: a later link to the same target is dropped when it is only the bare URL
 * ("NSH #1394 https://github.com/longbridge/nsh/pull/1394"), and otherwise keeps its words as plain text.
 */
function onceInlines(inlines: TextViewInline[], seen = new Set<string>()): TextViewInline[] {
  const out: TextViewInline[] = [];
  for (const i of inlines) {
    if (i.type === "link") {
      const key = linkKey(i.url);
      if (!seen.has(key)) { seen.add(key); out.push(i); continue; }
      const words = inlineText(i);
      if (words.replace(/\/$/, "") === i.url.replace(/\/$/, "")) {
        // drop the repeat with the space that joined it
        const prev = out[out.length - 1];
        if (prev?.type === "text") out[out.length - 1] = { ...prev, text: prev.text.replace(/[ \t]+$/, "") };
        continue;
      }
      out.push(...i.content);
      continue;
    }
    out.push("content" in i && Array.isArray(i.content) ? ({ ...i, content: onceInlines(i.content, seen) } as TextViewInline) : i);
  }
  return out;
}
function ghBlocks(blocks: TextViewBlock[]): TextViewBlock[] {
  return blocks.map((b): TextViewBlock => {
    const x = { ...b } as Record<string, unknown>;
    if (Array.isArray(x.content)) x.content = ghInlines(onceInlines(pathInlines(x.content as TextViewInline[])));
    if (Array.isArray(x.children)) x.children = ghBlocks(x.children as TextViewBlock[]);
    if (Array.isArray(x.items)) x.items = (x.items as { children: TextViewBlock[] }[]).map((it) => ({ ...it, children: ghBlocks(it.children) }));
    return x as TextViewBlock;
  });
}

/** Repositories the channel has linked so far, by name ("nsh" → "longbridge/nsh"; set by the channel). */
let knownRepos: () => Map<string, string> = () => new Map();

/** Every repository a GitHub link in `text` names, by lower-cased name. */
function reposIn(text: string, into = new Map<string, string>()): Map<string, string> {
  for (const m of text.matchAll(/github\.com\/([\w.-]+)\/([\w.-]+)\/(?:pull|issues)\/\d+/g)) into.set(m[2].toLowerCase(), `${m[1]}/${m[2]}`);
  return into;
}

const REF = /(^|[^\w\/\[#&])(?:([A-Za-z][\w.-]*)( ?))?#(\d+)\b/g;
/** A word before "#N" naming a repository, not what the ref is: "docs#3", "video-tool #2" (not "PR #3", "and #4"). */
const repoWord = (name: string, sp: string) => !/^(pr|issue)s?$/i.test(name) && (!sp || /[-_.\d]/.test(name));
/** A line's or clause's label ("docs：#12", "- web-app: ..."), not a URL's scheme. */
const LABEL = /(?:^|[\n。；;，,])[\s*+\-\d.)]*([A-Za-z][\w.-]*)\**\s*[:：](?!\/\/)/g;

/**
 * A "#746" is a GitHub PR or issue: "nsh #747" / "NSH#747" links to that repository when the channel has linked it
 * before; a bare "#747" to the one repository the message, or what it is about (`context`: a card's options, the
 * thread it belongs to), names. Fenced code blocks, code spans and existing Markdown links are left alone.
 */
function linkRepoRefs(text: string, context = ""): string {
  const known = reposIn(`${text}\n${context}`, new Map(knownRepos()));
  if (!known.size) return text;
  // the repositories in play: linked ones, and "name#N" naming a known one
  const named = new Set<string>([...reposIn(`${text}\n${context}`).values()]);
  for (const m of `${text}\n${context}`.matchAll(REF)) {
    const slug = m[2] && known.get(m[2].toLowerCase());
    if (slug) named.add(slug);
  }
  const only = named.size === 1 ? [...named][0] : null;
  // where each known repository is named in the text ("NSH：", "GPUI Kit", "nsh#1", a link): a bare "#N" belongs to the
  // closest one before it, so a per-project summary links each line's refs to its own project
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const names = [...known.keys()].sort((a, b) => b.length - a.length);
  const mention = new RegExp(`(?<![\\w-])(${names.map((k) => esc(k).replace(/[-_]/g, "[-_ ]?")).join("|")})(?![\\w-])`, "gi");
  const flat = (k: string) => k.toLowerCase().replace(/[-_ ]/g, "");
  const slugOf = (name: string) => [...known].find(([k]) => flat(k) === flat(name))?.[1];
  const marks: [number, string][] = [];
  for (const m of text.matchAll(mention)) {
    const slug = slugOf(m[1]);
    if (slug) marks.push([m.index!, slug]);
  }
  // a repository it doesn't know, named before a ref or as a label ("video-tool #2", "docs：#12"), ends the one
  // before it: the refs after it aren't that one's
  for (const m of text.matchAll(REF)) if (m[2] && repoWord(m[2], m[3]) && !slugOf(m[2])) marks.push([m.index! + m[1].length, ""]);
  for (const m of text.matchAll(LABEL)) if (repoWord(m[1], "") && !slugOf(m[1])) marks.push([m.index! + m[0].lastIndexOf(m[1]), ""]);
  marks.sort((a, b) => a[0] - b[0]);
  const near = (at: number) => { let s: string | null = null; for (const [i, slug] of marks) { if (i >= at) break; s = slug; } return s; };
  const url = (slug: string, n: string) => `https://github.com/${slug}/issues/${n}`;
  const linkPlain = (seg: string, segBase: number) => {
    let b = segBase;
    return seg.split(/(`[^`\n]*`|\[[^\]\n]*\]\([^)\n]*\))/).map((part, i) => {
      const off = b;
      b += part.length;
      return i % 2 ? part : part.replace(
        REF,
        (all, pre: string, name: string | undefined, sp: string, n: string, at: number) => {
          const slug = name && slugOf(name);
          if (slug) return `${pre}[${name}${sp}#${n}](${url(slug, n)})`;
          const repo = near(off + at + pre.length) ?? only;
          if (!repo || (name && repoWord(name, sp))) return all;
          return `${pre}${name ? name + sp : ""}[#${n}](${url(repo, n)})`;
        },
      );
    }).join("");
  };
  let fence: { ch: string; len: number } | null = null;
  let out = "", pos = 0;
  for (let at = 0; at < text.length; ) {
    const nl = text.indexOf("\n", at);
    const end = nl < 0 ? text.length : nl + 1;
    const line = text.slice(at, nl < 0 ? text.length : nl);
    const m = /^[ \t]{0,3}(`{3,}|~{3,})([^\r\n]*)\r?$/.exec(line);
    if (!fence) {
      if (m && (m[1][0] !== "`" || !m[2].includes("`"))) {
        if (at > pos) out += linkPlain(text.slice(pos, at), pos);
        fence = { ch: m[1][0], len: m[1].length };
        pos = at;
      }
    } else if (m && m[1][0] === fence.ch && m[1].length >= fence.len && /^[ \t]*$/.test(m[2])) {
      out += text.slice(pos, end);
      fence = null;
      pos = end;
    }
    at = end;
  }
  return pos < text.length ? out + (fence ? text.slice(pos) : linkPlain(text.slice(pos), pos)) : out;
}

/** The GitHub links of a message as it shows them, a bare "#747" included, as PR ids ("owner/repo#747"), each once. */
function linkedRefs(text: string, context: () => string): string[] {
  if (!/#\d|github\.com\//.test(text)) return [];
  const linked = linkRepoRefs(text, /#\d/.test(text) ? context() : "");
  return [...new Set([...linked.matchAll(/https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:pull|issues)\/(\d+)/g)].map((m) => `${m[1]}#${m[2]}`.toLowerCase()))];
}

/** Texts inside a pressable chip: a pointer, not the I-beam selectable texts force (per view on Linux). */
const chipText = { cursor: "pointer", userSelect: "none" } as const;
/** A message's first line, without markdown marks, for a one-line quote. */
const firstLine = (t: string) => (t.split("\n").find((l) => l.trim()) ?? "").replace(/^\s*(#+|>)\s*/, "").replace(/[*_`]/g, "").trim().slice(0, 80);
const chipFrame = (): ViewStyle => ({
  cursor: "pointer", verticalAlign: "middle", flexDirection: "row", alignItems: "center", gap: 5, marginHorizontal: 2, height: 20,
  borderRadius: corner.badge, borderCurve: "continuous", backgroundColor: alpha(colors.text, 0.07),
});
const chipHover = (): ViewStyle => ({ backgroundColor: alpha(colors.text, 0.12) });

function Custom(props: { node: TextViewCustomNode; small: boolean; ink?: boolean }) {
  const fg = () => (props.ink ? colors.onAccent : colors.text);
  const n = props.node;
  const fs = props.small ? 12 : 13;
  if (n.name === "task") {
    const st = () => taskStates()[taskState(n.text!) ?? ""];
    return (
      <View role="link" testID={`task-chip-${n.text}`} accessibilityLabel={L(`Task ${n.text}`, `任务 ${n.text}`)} onPress={() => taskLink(n.text!)}
        hoverStyle={chipHover()} style={{ ...chipFrame(), paddingHorizontal: 6 }}>
        <If when={st()}>
          <View style={{ cursor: "pointer", width: 6, height: 6, borderRadius: 3, backgroundColor: st()?.[1] ?? (props.ink ? alpha(colors.onAccent, 0.75) : colors.muted) }} />
        </If>
        <Text style={{ ...chipText, fontFamily: MONO, fontSize: fs, lineHeight: 16, color: fg() }}>{n.text}</Text>
      </View>
    );
  }
  return (
    <View style={{ verticalAlign: "middle", height: 20, justifyContent: "center", marginHorizontal: 2, paddingHorizontal: 6, borderRadius: corner.badge, backgroundColor: alpha(fg(), 0.07) }}>
      <Text style={{ fontFamily: MONO, fontSize: fs, lineHeight: 16, color: (props.ink ? alpha(colors.onAccent, 0.75) : colors.muted) }}>{n.text}</Text>
    </View>
  );
}

/** Selectable message Markdown. `classes`: of its parts (`wideTables`). */
function Rich(props: { text: string; muted?: boolean; quiet?: boolean; context?: string; scale?: number; report?: boolean; classes?: TextViewClasses; /** On the owner's dark bubble. */ ink?: boolean; /** A finger held on it opens the menu of what it is in, rather than picking words. */ held?: boolean }) {
  const fg = () => (props.ink ? colors.onAccent : colors.text);
  const small = !!(props.muted || props.quiet);
  const k = () => props.scale ?? 1;
  const fontSize = () => (props.quiet ? 13 : props.muted ? size.small : size.text) * k();
  const lineHeight = () => (props.quiet ? 19 : small ? 21 : size.line) * k();
  const doc = () => {
    // Reports preserve identifiers as text; chat-only chips can replace a heading prefix with an invisible attachment.
    const d = parseHubMarkdown(linkRepoRefs(props.text, props.context), props.report, props.report ? [] : EXTENSIONS);
    return messageTags({ ...d, blocks: ghBlocks(d.blocks) }, platform.os);
  };
  return (
    <View style={{ gap: 6 }}>
      <TextView
        document={doc()}
        selectable={!props.held}
        classes={props.classes}
        renderImage={(image, context) => <MarkdownImage image={image} linked={!!context.link} ink={props.ink} doc={doc} />}
        onLinkPress={({ url }) => {
          const task = taskTagId(url);
          if (task) taskLink(task);
          else if (/^(https?|mailto):/i.test(url)) void openUrl(url).catch(() => {});
        }}
        renderCustom={(node) => node.name === VIDEO ? <MarkdownVideo src={node.attributes?.src ?? ""} inline={!!node.attributes?.inline} doc={doc} /> : <Custom node={node} small={small} ink={props.ink} />}
        styles={{
          root: { gap: 8 * k(), fontSize: fontSize(), lineHeight: lineHeight(), color: small ? colors.muted : fg() },
          code: { fontFamily: MONO, fontSize: (small ? 13 : 14.5) * k(), color: fg(), backgroundColor: alpha(fg(), props.ink ? 0.16 : 0.07) },
          emphasis: { fontStyle: "normal", fontWeight: "600" },
          link: { color: props.ink ? colors.onAccent : linkColor(), textDecorationColor: props.ink ? alpha(colors.onAccent, 0.5) : token("link-underline") },
        }}
      />
    </View>
  );
}

function Media(props: { hub: Hub; path: string; /** Every attachment of its message, to page through when zoomed. */ siblings?: string[] }) {
  const src = mediaUrl(props.hub.cfg.url, props.hub.cfg.token, props.path);
  const ratio = signal(16 / 10);
  const frame: ViewStyle = { borderRadius: radius.inset, backgroundColor: colors.inset };
  const compact = (props.siblings ?? []).filter((path) => isImage(path) || isVideo(path)).length > 1;
  const tile = { width: 144, height: 108 };
  if (isDoc(props.path)) return <DocAttachment src={src} name={attachmentName(props.path)} />;
  if (isAudio(props.path)) return <AudioAttachment src={src} name={attachmentName(props.path)} />;
  // a log, a patch, a pptx: the image decoder can only fail on it, which reads as an expired image
  if (!isImage(props.path) && !isVideo(props.path)) return <FileAttachment src={src} name={attachmentName(props.path)} />;
  // a thumbnail that keeps the timeline readable; press it to see the full image or play the video full size
  const THUMB = 240;
  const size = () => compact ? tile : (ratio() >= 1 ? { width: THUMB, height: THUMB / ratio() } : { width: THUMB * ratio(), height: THUMB });
  // the message's images and videos, which the zoomed view pages through in a loop
  const media = () => (props.siblings ?? [props.path]).filter((p) => isImage(p) || isVideo(p));
  let thumb: ViewRef | undefined;
  const zoom = () => {
    const paths = media();
    void openMedia(paths.map((p) => ({ src: mediaUrl(props.hub.cfg.url, props.hub.cfg.token, p), video: isVideo(p) })), paths.indexOf(props.path), thumb);
  };
  if (isVideo(props.path)) {
    // the first frame as a still with a play badge: a video plays in the zoomed viewer, never at thumbnail size
    return (
      <MediaMenu src={src} name={attachmentName(props.path)} video onZoom={zoom}>
        <View ref={(r: ViewRef) => { thumb = r; }} testID="video-thumb" role="button" accessibilityLabel={L("Play video", "播放视频")} onPress={zoom} style={{ cursor: "pointer" }}>
          <Video
            src={src}
            paused
            muted
            onLoad={({ size }) => size.width && size.height && ratio.set(size.width / size.height)}
            style={{ ...frame, ...size(), objectFit: "cover", backgroundColor: "#000000", pointerEvents: "none" }}
          />
          <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
            <View style={{ width: 44, height: 44, borderRadius: corner.round, alignItems: "center", justifyContent: "center", backgroundColor: alpha("#000000", 0.55) }}>
              <Icon name="play" size={20} tint="#ffffff" />
            </View>
          </View>
        </View>
      </MediaMenu>
    );
  }
  const gone = signal(false); // past the media retention (or otherwise unavailable)
  return (
    <If
      when={!gone()}
      else={
        <View testID="media-gone" style={{ ...frame, ...(compact ? tile : { width: THUMB, height: 72 }), alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: textSize.note, color: colors.faint }}>{L("Image expired", "图片已过期")}</Text>
        </View>
      }
    >
      <MediaMenu src={src} name={attachmentName(props.path)} onZoom={zoom}>
        <View ref={(r: ViewRef) => { thumb = r; }} accessibilityLabel={L("View full size", "查看大图")} onPress={zoom} style={{ cursor: "pointer" }}>
          <Image
            src={src}
            onLoad={({ size }) => size.width && size.height && ratio.set(size.width / size.height)}
            onError={() => gone.set(true)}
            style={{ ...frame, ...size(), objectFit: "cover" }}
          />
        </View>
      </MediaMenu>
    </If>
  );
}

/**
 * An attachment the client cannot show inline (a log, a patch, a pptx, a pdf): a card that opens the authenticated file
 * itself, instead of handing it to the image decoder and reporting the load as an expired image.
 */
function FileAttachment(props: { src: string; name: string; testID?: string }) {
  return (
    <View
      testID={props.testID ?? "file-attachment"}
      role="button"
      accessibilityLabel={L(`Open ${props.name}`, `打开 ${props.name}`)}
      onPress={() => void openUrl(props.src).catch(() => {})}
      hoverStyle={hovered()}
      style={{
        flexDirection: "row", alignItems: "center", gap: 10, width: 480, maxWidth: "100%", paddingVertical: 8, paddingHorizontal: 10,
        borderRadius: radius.inset, borderCurve: "continuous", cursor: "pointer", backgroundColor: alpha(colors.text, 0.04),
      }}
    >
      <Icon name="document" size={18} tint={colors.muted} />
      <Text style={{ flex: 1, minWidth: 0, fontSize: textSize.note, lineHeight: 19, fontWeight: "600", color: colors.text, numberOfLines: 2 }}>{props.name}</Text>
      <Icon name="download" size={14} tint={colors.faint} />
    </View>
  );
}

/** "1:05" from seconds; nothing while the length is unknown. */
const playTime = (s: number) => Number.isFinite(s) && s >= 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "";

/**
 * A sound attachment (a wav an agent made, a voice note): played right in the message, with its name, a progress bar
 * and the time, and still downloadable. The player is made at the first press, so a timeline of sounds opens nothing.
 */
function AudioAttachment(props: { src: string; name: string }) {
  let player: AudioPlayer | null = null;
  const state = signal<"idle" | "loading" | "playing" | "paused" | "ended" | "error">("idle");
  const time = signal(0);
  const length = signal(NaN);
  cleanup(() => player?.pause());
  const toggle = () => {
    try {
      if (!player) {
        player = new AudioPlayer(props.src);
        player.on("load", ({ duration }) => length.set(duration));
        player.on("progress", ({ currentTime, duration }) => { time.set(currentTime); length.set(duration); });
        player.on("end", () => { state.set("ended"); time.set(0); });
        player.on("error", () => state.set("error"));
      }
      if (state() === "playing") { player.pause(); state.set("paused"); return; }
      if (state() === "ended") player.seek(0);
      state.set("loading");
      player.play().then(() => state.set("playing"), () => state.set("error"));
    } catch {
      state.set("error");
    }
  };
  const playing = () => state() === "playing" || state() === "loading";
  const share = () => (Number.isFinite(length()) && length() > 0 ? Math.min(1, time() / length()) : 0);
  return (
    <View
      testID="audio-attachment"
      style={{
        flexDirection: "row", alignItems: "center", gap: 10, width: 480, maxWidth: "100%", paddingVertical: 8, paddingHorizontal: 10,
        borderRadius: radius.inset, borderCurve: "continuous", backgroundColor: alpha(colors.text, 0.04),
      }}
    >
      <View
        testID="audio-play"
        role="button"
        accessibilityLabel={playing() ? L(`Pause ${props.name}`, `暂停 ${props.name}`) : L(`Play ${props.name}`, `播放 ${props.name}`)}
        onPress={toggle}
        hoverStyle={{ opacity: 0.85 }}
        style={{ width: 28, height: 28, borderRadius: corner.round, alignItems: "center", justifyContent: "center", backgroundColor: colors.accentFill, cursor: "pointer" }}
      >
        <Icon name={playing() ? "pause" : "play"} size={14} tint={colors.onAccent} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ flex: 1, minWidth: 0, fontSize: textSize.note, lineHeight: 19, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{props.name}</Text>
          <Text testID="audio-time" style={{ fontSize: textSize.small, color: state() === "error" ? colors.danger : colors.faint, fontVariant: ["tabular-nums"] }}>
            {state() === "error" ? L("Can't play", "无法播放") : [playTime(time()), playTime(length())].filter(Boolean).join(" / ")}
          </Text>
        </View>
        <View style={{ height: 3, borderRadius: 1.5, backgroundColor: alpha(colors.text, 0.1), overflow: "hidden" }}>
          <View style={{ width: `${share() * 100}%`, height: 3, backgroundColor: colors.accent }} />
        </View>
      </View>
      <View
        testID="audio-download"
        role="button"
        accessibilityLabel={L(`Open ${props.name}`, `打开 ${props.name}`)}
        onPress={() => void openUrl(props.src).catch(() => {})}
        style={{ padding: 4, cursor: "pointer" }}
      >
        <Icon name="download" size={14} tint={colors.faint} />
      </View>
    </View>
  );
}

/**
 * A message's attachments on one line: a single one as is; several in NSH's `Carousel`, a row that scrolls (touchpad,
 * swipe) and pages with the side arrows on hover instead of wrapping onto more lines and stretching the timeline.
 */
function MediaRow(props: { hub: Hub; paths: string[]; gap: number; align?: "flex-start" | "flex-end" }) {
  // images and videos page in one row; files and reports never join it: each gets its own line, as wide as the column allows
  const media = props.paths.filter((p) => isImage(p) || isVideo(p));
  const files = props.paths.filter((p) => !isImage(p) && !isVideo(p));
  return (
    <View testID="attachments" style={{ gap: props.gap, alignItems: props.align ?? "flex-start", alignSelf: "stretch", minWidth: 0 }}>
      <If when={media.length}><MediaStrip hub={props.hub} paths={media} gap={props.gap} /></If>
      <Each of={files}>{(a) => <Media hub={props.hub} path={a()} siblings={props.paths} />}</Each>
    </View>
  );
}

function MediaStrip(props: { hub: Hub; paths: string[]; gap: number }) {
  if (props.paths.length <= 1) return <Each of={props.paths}>{(a) => <Media hub={props.hub} path={a()} siblings={props.paths} />}</Each>;
  const over = signal(false);
  const side = (left: boolean): ViewStyle => ({
    position: "absolute", top: "50%", marginTop: -14, [left ? "left" : "right"]: 6, width: 28, height: 28, borderRadius: corner.round,
    alignItems: "center", justifyContent: "center", backgroundColor: alpha("#000000", 0.5), cursor: "pointer",
  });
  // as wide as its tiles (144 each), never wider than the column; past that the row scrolls
  const natural = props.paths.length * 144 + (props.paths.length - 1) * props.gap;
  return (
    <Carousel testID="media-row" accessibilityLabel={L("Attachments", "附件")} onMouseEnter={() => over.set(true)} onMouseLeave={() => over.set(false)} style={{ width: natural, maxWidth: "100%", minWidth: 0 }}>
      <CarouselContent style={{ gap: props.gap, alignItems: "flex-start" }}>
        <Each of={props.paths}>
          {(a, i) => (
            <CarouselItem accessibilityLabel={`${i() + 1} / ${props.paths.length}`}>
              <Media hub={props.hub} path={a()} siblings={props.paths} />
            </CarouselItem>
          )}
        </Each>
      </CarouselContent>
      <If when={over()}>
        <CarouselPrevious testID="media-row-prev" accessibilityLabel={L("Previous", "上一个")} style={side(true)}><Icon name="back" size={14} tint="#ffffff" /></CarouselPrevious>
        <CarouselNext testID="media-row-next" accessibilityLabel={L("Next", "下一个")} style={side(false)}><Icon name="chevron" size={14} tint="#ffffff" /></CarouselNext>
      </If>
    </Carousel>
  );
}

/** The report open in the chat's reader pane: one at a time, shared by every file card in the timeline. */
type DocRef = { src: string; name: string; at?: string };
const reading = signal<DocRef | null>(null);
/** The page the reader belongs to (a channel or a task); a report opened on one page never shows on another. */
const readerAt = signal("");
/** Report bodies already fetched, so reopening or switching back is instant. Bounded, newest kept; a failed one loads again when reopened or retried. */
type DocBody = { text: string | null; error: string };
const DOC_CACHE_MAX = 16;
const docCache = new Map<string, Signal<DocBody>>();
function clearDocCache() {
  docCache.clear();
  docTitles.clear();
  reading.set(null);
}
/** Review ledgers part the fields of a heading with "·", which the backend reads back; on screen they are commas. */
const noDots = (src: string, text: string) => (/reviews(\/|%2F)/i.test(src) ? plainFields(text) : text);
function loadDoc(src: string, body: Signal<DocBody>) {
  body.set({ text: null, error: "" });
  void hubFetch(src)
    .then(async (r) => {
      if (!r.ok) return body.set({ text: null, error: r.status === 404 ? L("This file has expired.", "这个文件已过期。") : L(`Couldn’t load (${r.status})`, `读取失败（${r.status}）`) });
      const text = noDots(src, stripFrontMatter(await r.text()));
      noteTitle(src, text);
      body.set({ text, error: "" });
    })
    .catch(() => {
      body.set({ text: null, error: L("Can’t reach the server", "连不上服务器") });
    });
}
/** Report titles (first `# ` heading) for the reader's list, kept for the session: a string each, so never evicted. */
const docTitles = new Map<string, Signal<string | null>>();
function noteTitle(src: string, text: string) {
  const t = docTitle(text);
  const hit = docTitles.get(src);
  if (hit) hit.set(t);
  else docTitles.set(src, signal(t));
}
/** A report's title, fetched once when it is first listed; null until known or when it has no heading. */
function titleOf(src: string): string | null {
  let hit = docTitles.get(src);
  if (!hit) {
    hit = signal<string | null>(null);
    docTitles.set(src, hit);
    const cached = docCache.get(src);
    const text = cached && untracked(cached).text;
    if (text != null) hit.set(docTitle(text));
    else void hubFetch(src).then(async (r) => { if (r.ok) noteTitle(src, stripFrontMatter(await r.text())); }).catch(() => {});
  }
  return hit();
}
function docBody(src: string) {
  const hit = docCache.get(src);
  if (hit) {
    docCache.delete(src);
    docCache.set(src, hit);
    if (untracked(hit).error) loadDoc(src, hit);
    return hit;
  }
  const body = signal<DocBody>({ text: null, error: "" });
  docCache.set(src, body);
  while (docCache.size > DOC_CACHE_MAX) docCache.delete(docCache.keys().next().value!);
  loadDoc(src, body);
  return body;
}
function retryDoc(src: string, body: Signal<DocBody>) {
  if (!docCache.has(src)) {
    docCache.set(src, body);
    while (docCache.size > DOC_CACHE_MAX) docCache.delete(docCache.keys().next().value!);
  }
  loadDoc(src, body);
}

/** A Markdown report attached to a message: a file card that opens the report in the chat's reader pane. */
/** A long paste waiting in the composer: a Markdown file tile the size of an image thumbnail. */
/** A file waiting to be sent that is not an image: its name and size, the end of a long name kept (the extension tells the kind). */
function FileChip(props: { file: Attachment; height: number }) {
  return (
    <View testID="pasted-doc" accessibilityLabel={props.file.name} style={{ width: 206, height: props.height, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, borderRadius: radius.inset, borderCurve: "continuous", borderWidth: 1, borderColor: colors.line, backgroundColor: colors.inset }}>
      <Icon name="document" size={18} tint={colors.muted} />
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text style={{ fontSize: textSize.small, lineHeight: 17, fontWeight: "500", color: colors.text, numberOfLines: 1 }}>{shortName(props.file.name)}</Text>
        <Text style={{ fontSize: textSize.small, lineHeight: 15, color: colors.faint, numberOfLines: 1 }}>{fileSize(props.file.size)}</Text>
      </View>
    </View>
  );
}

/** The + beside a message box. On a computer it opens the file dialog, which takes images too; a phone keeps photos and files
 *  in two pickers, so it asks which. */
function AttachButton(props: { files: ReturnType<typeof createAttachments>; testID: string; size: number; style?: ViewStyle; onDone?: () => void }) {
  const open = signal(false);
  const label = () => L("Add files", "添加文件");
  const pick = (how: () => Promise<void>) => void how().then(() => props.onDone?.());
  const button = (press?: () => void) => (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={label()}
      tooltip={touch ? undefined : <Tooltip label={L("Add files (or paste or drop them)", "添加文件（也可粘贴或拖入）")} />}
      onPress={press}
      hoverStyle={hovered()}
      style={{ width: props.size, height: props.size, borderRadius: props.size / 2, alignItems: "center", justifyContent: "center", ...props.style }}
    >
      <Icon name="plus" size={touch ? 22 : 18} tint={colors.text} />
    </View>
  );
  if (!touch) return button(() => pick(props.files.pick));
  return (
    <Menu open={open()} onOpenChange={({ open: v }) => open.set(v)} align="start" offset={6} margin={8} popupStyle={menuBox()} popupStartingStyle={menuEnter("top")} popupEndingStyle={menuLeave} trigger={button()}>
      <MenuPanel>
        <MenuRow testID={`${props.testID}-photos`} icon="photos" label={L("Photos", "照片")} onSelect={() => pick(props.files.pickPhotos)} />
        <MenuRow testID={`${props.testID}-files`} icon="document" label={L("Files", "文件")} onSelect={() => pick(props.files.pick)} />
      </MenuPanel>
    </Menu>
  );
}

function DocAttachment(props: { src: string; name: string; testID?: string }) {
  const active = () => reading()?.src === props.src && reading()?.at === readerAt();
  const stem = () => props.name.replace(/\.(md|markdown)$/i, "");
  return (
    <View
      testID={props.testID ?? "doc-attachment"}
      role="button"
      accessibilityLabel={L(`Open ${props.name}`, `打开 ${props.name}`)}
      accessibilityState={{ selected: active() }}
      onPress={() => reading.set(active() ? null : { src: props.src, name: props.name, at: readerAt() })}
      hoverStyle={active() ? undefined : { backgroundColor: alpha(colors.text, 0.07) }}
      style={{
        flexDirection: "row", alignItems: "center", gap: 10, width: 480, maxWidth: "100%", paddingVertical: 8, paddingHorizontal: 10,
        borderRadius: radius.inset, borderCurve: "continuous", cursor: "pointer",
        backgroundColor: active() ? pickedFill() : alpha(colors.text, 0.04), ...eases("background-color"),
      }}
    >
      <Icon name="document" size={18} tint={active() ? colors.info : colors.muted} />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={{ fontSize: textSize.note, lineHeight: 19, fontWeight: "600", color: colors.text, numberOfLines: 2 }}>{stem()}</Text>
        <Text style={{ fontSize: textSize.small, lineHeight: 16, color: active() ? colors.info : colors.faint }}>
          {active() ? L("Markdown, reading", "Markdown，正在阅读") : L("Markdown report", "Markdown 报告")}
        </Text>
      </View>
      <Icon name="chevron" size={14} tint={active() ? colors.info : colors.faint} />
    </View>
  );
}

/**
 * macOS sends Copy to the input that has the keyboard, so with a box still focused, text selected on the page above it
 * cannot be copied (NSH before #1410). A press on a page with no input of its own (a task's conversation, the reader)
 * gives the keyboard back to the window, as the main timeline does for its composer.
 */
const releaseKeyboard = () => { if (platform.os === "macos") Keyboard.dismiss(); };

const DOC_SCALES = [0.875, 1, 1.125, 1.25, 1.4];
/** The reader's text column, its side padding included. */
const DOC_COLUMN = 760;
/** The most a wide table reaches past the text on each side, so on a very wide window it still belongs to the text. */
const DOC_TABLE_ROOM = 200;
/** The narrowest reader that also lists recent reports: a 220pt list plus room for the text. */
const DOC_LIST_MIN_PANE = 600;
/** The reader's report list is folded away to give the text the whole pane; kept for the session. */
const docListShut = signal(false);
/** A report's day in the switcher: "12-01 14:05". */
const docDay = (ts: string) => { const d = new Date(ts); const p = (n: number) => String(n).padStart(2, "0"); return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
/**
 * The report reader, with its own text zoom. A report in a message opens it in a dialog over the window (`dialog`, a
 * sheet on phones) that closes with Escape, a press beside it or its close button; the Reports page (`page`) shows it
 * inline beside the list of every report, with no close or maximize button.
 */
function DocPane(props: { doc: DocRef; wide: boolean; mode?: "dialog" | "page"; expanded?: boolean; onExpand?: () => void; onClose?: () => void; /** Reports to switch between, newest first. */ docs?: (DocRef & { ts: string })[]; onPick?: (d: DocRef) => void; /** The pane's width. */ width?: number }) {
  const others = () => props.docs ?? [];
  // the list beside the text only while the text keeps a reading width; narrower, the title switches reports
  const listable = () => props.wide && others().length > 1 && (props.width ?? Infinity) >= DOC_LIST_MIN_PANE;
  const listed = () => listable() && !docListShut();
  const at = () => others().findIndex((d) => d.src === props.doc.src);
  // older is further down the list; the buttons wrap at neither end
  const go = (by: number) => { const i = at() + by; const d = others()[i]; if (i >= 0 && d) props.onPick?.(d); };
  // maximized, the dialog fills the window and its bar shares the row with the window controls (traffic lights on the
  // left on macOS, caption buttons on the right on Windows and Linux): keep the buttons clear of them
  const edge = () => hasWindow && props.mode === "dialog" && !!props.expanded;
  const step = signal(1);
  const padding = () => (props.wide ? 28 : 20);
  // looked up once per report, so a re-render never fetches again by itself
  const cell = computed(() => { const src = props.doc.src; return untracked(() => docBody(src)); });
  const body = () => cell()();
  // a switch shows the new title and a loading line at once; the report's text renders on the next frame, so a long
  // report never holds up the click
  const shown = signal("");
  effect(() => {
    const src = props.doc.src;
    const t = setTimeout(() => shown.set(src), 16);
    cleanup(() => clearTimeout(t));
  });
  // only a report with a table takes the classes: TextView lays a very long list out in full when it has any
  const tables = () => (/\||<table/i.test(body().text ?? "") ? wideTables(DOC_COLUMN, padding(), DOC_TABLE_ROOM) : undefined);
  const ready = () => shown() === props.doc.src && body().text !== null;
  const btn = (p: { id: string; icon: IconName; label: string; on?: boolean; disabled?: boolean; pop?: boolean; onPress: () => void }) => (
    <IconButton testID={p.id} icon={p.icon} label={p.label} size="sm" selected={p.on} disabled={p.disabled} pop={p.pop} onPress={p.onPress} />
  );
  return (
    <View testID="doc-reader" style={{ flex: 1, minWidth: 0, backgroundColor: colors.background }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 2, height: size.bar, paddingLeft: 14 + (edge() ? titleBar().left : 0), paddingRight: 8 + (edge() ? titleBar().right : 0), borderBottomWidth: 0.5, borderColor: surfaceEdge(), backgroundColor: colors.background }}>
        <If when={listable()} else={<Icon name="document" size={16} tint={colors.muted} />}>
          {btn({ id: "doc-list-toggle", icon: "contents", label: docListShut() ? L("Show report list", "显示报告列表") : L("Hide report list", "隐藏报告列表"), pop: false, onPress: () => docListShut.set(!docListShut()) })}
        </If>
        <If when={!listed() && others().length > 1} else={
          <Text testID="doc-title" style={{ flex: 1, minWidth: 0, marginLeft: 8, marginRight: 6, fontSize: textSize.note, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{props.doc.name}</Text>
        }>
          <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", marginLeft: 4, marginRight: 6 }}>
            <Menu
              align="start"
              offset={4}
              margin={8}
              popupStyle={touch ? menuPopup() : { ...menuBox(), maxWidth: 420, maxHeight: 420 }}
              popupStartingStyle={touch ? undefined : menuEnter("bottom")} popupEndingStyle={menuLeave}
              trigger={
                <View role="button" testID="doc-switch" accessibilityLabel={L("Recent reports", "最近的报告")} hoverStyle={{ backgroundColor: alpha(colors.text, 0.05) }}
                  style={{ flexShrink: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 4, height: 28, paddingHorizontal: 6, borderRadius: radius.control, cursor: "pointer" }}>
                  <Text testID="doc-title" style={{ flexShrink: 1, minWidth: 0, fontSize: textSize.note, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{props.doc.name}</Text>
                  <Icon name="chevron-down" size={13} tint={colors.faint} />
                </View>
              }
            >
              <MenuPanel>
                {others().map((r) => { const d = () => r; return (
                    <MenuRow testID="doc-switch-item" icon="document" checked={d().src === props.doc.src} onSelect={() => props.onPick?.(d())}>
                      <Text style={{ flex: 1, minWidth: 0, numberOfLines: 1, fontSize: textSize.note, color: colors.text, fontWeight: d().src === props.doc.src ? "500" : "400" }}>{titleOf(d().src) ?? d().name}</Text>
                      <Text style={{ fontSize: textSize.small, color: colors.faint, fontVariant: ["tabular-nums"] }}>{docDay(d().ts)}</Text>
                    </MenuRow>
                ); })}
              </MenuPanel>
            </Menu>
          </View>
        </If>
        <If when={others().length > 1}>
          {btn({ id: "doc-newer", icon: "chevron-up", label: L("Newer report", "较新的报告"), disabled: at() <= 0, onPress: () => go(-1) })}
          {btn({ id: "doc-older", icon: "chevron-down", label: L("Older report", "较早的报告"), disabled: at() < 0 || at() >= others().length - 1, onPress: () => go(1) })}
        </If>
        {btn({ id: "doc-zoom-out", icon: "zoom-out", label: L("Smaller text", "缩小文字"), disabled: step() === 0, onPress: () => step.set(Math.max(0, step() - 1)) })}
        <Text testID="doc-scale" style={{ width: 36, textAlign: "center", fontSize: textSize.small, fontVariant: ["tabular-nums"], color: colors.faint }}>{`${Math.round(DOC_SCALES[step()] * 100)}%`}</Text>
        {btn({ id: "doc-zoom-in", icon: "zoom-in", label: L("Larger text", "放大文字"), disabled: step() === DOC_SCALES.length - 1, onPress: () => step.set(Math.min(DOC_SCALES.length - 1, step() + 1)) })}
        {/* the hub serves Markdown as an attachment (backend/cloud/src/uploads.ts), so opening the file saves it */}
        {btn({ id: "doc-download", icon: "download", label: L("Download", "下载"), onPress: () => void openUrl(props.doc.src).catch(() => {}) })}
        <If when={props.wide && props.mode !== "page" && props.onExpand}>
          {btn({ id: "doc-expand", icon: props.expanded ? "minimize" : "maximize", label: props.expanded ? L("Restore reader", "还原阅读栏") : L("Maximize reader", "放大阅读栏"), on: props.expanded, pop: false, onPress: () => props.onExpand?.() })}
        </If>
        <If when={props.mode !== "page"}>
          {btn({ id: "doc-close", icon: "close", label: L("Close reader", "关闭阅读栏"), onPress: () => props.onClose?.() })}
        </If>
      </View>
      <View style={{ flex: 1, flexDirection: "row", minHeight: 0 }}>
      <If when={listed()}>
        {/* every recent report stays listed beside the text, so switching is one click */}
        <Scroll testID="doc-list" fadingEdgeLength={LIST_FADE} style={{ width: 220, flexShrink: 0, borderRightWidth: 0.5, borderColor: surfaceEdge() }}>
          <View style={{ padding: 6, gap: 1 }}>
            {others().map((r) => { const d = () => r; const on = () => d().src === props.doc.src; return (
              <View role="button" testID="doc-list-item" accessibilityLabel={titleOf(d().src) ?? d().name} accessibilityState={{ selected: on() }} onPress={() => { if (!on()) props.onPick?.(d()); }}
                hoverStyle={on() ? undefined : { backgroundColor: alpha(colors.text, 0.05) }}
                style={{ gap: 2, paddingHorizontal: 8, paddingVertical: 6, borderRadius: radius.control, cursor: "default", backgroundColor: on() ? pickedFill() : "transparent", ...eases("background-color") }}>
                <Text style={{ fontSize: textSize.note, color: colors.text, fontWeight: "500", numberOfLines: 2 }}>{titleOf(d().src) ?? d().name}</Text>
                <Text style={{ fontSize: textSize.small, color: on() ? colors.muted : colors.faint, fontVariant: ["tabular-nums"] }}>{docDay(d().ts)}</Text>
              </View>
            ); })}
          </View>
        </Scroll>
      </If>
      <Scroll class="@container" style={{ flex: 1 }} onTouchStartCapture={releaseKeyboard}>
        <View selectable style={{ width: "100%", maxWidth: DOC_COLUMN, alignSelf: "center", gap: 12, paddingHorizontal: padding(), paddingTop: 28, paddingBottom: 48 }}>
          <If when={ready()} else={
            <If when={body().error} else={
              <Skeleton testID="doc-status" label={L("Loading", "正在读取")} rows={6} />
            }>
              <LoadError testID="doc" text={body().error} onRetry={() => retryDoc(props.doc.src, cell())} />
            </If>
          }>
            <Rich text={body().text ?? ""} scale={DOC_SCALES[step()]} report classes={tables()} />
          </If>
        </View>
      </Scroll>
      </View>
    </View>
  );
}

/**
 * The Reports page: every Markdown report the team attached to a message, newest
 * first. Wide, the list sits beside the open report (the newest until another is picked); narrow, it is the whole page
 * and a report opens in the reader dialog or sheet.
 */
function ReportsPage(props: { docs: (DocRef & { ts: string })[]; wide: boolean; width: number; onOpen: (d: DocRef) => void }) {
  const picked = signal<string | null>(null);
  const current = () => props.docs.find((d) => d.src === picked()) ?? props.docs[0];
  return (
    <View testID="reports" style={{ flex: 1, minWidth: 0 }}>
      <If when={props.docs.length} else={
        <Empty testID="reports-empty" icon="document" style={{ flex: 1 }} text={L("No reports yet", "还没有报告")} detail={L("Markdown reports the team attaches to messages are listed here.", "成员附在消息里的 Markdown 报告会列在这里。")} />
      }>
        <If when={props.wide} else={
          <Scroll testID="reports-list" fadingEdgeLength={LIST_FADE} style={{ flex: 1 }}>
            <View style={{ padding: 8, paddingBottom: footRoom(8), gap: 1 }}>
              {props.docs.map((r) => { const d = () => r; return (
                <View role="button" testID="reports-item" accessibilityLabel={titleOf(d().src) ?? d().name} onPress={() => props.onOpen(d())}
                  hoverStyle={{ backgroundColor: alpha(colors.text, 0.05) }}
                  style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, paddingVertical: 10, borderRadius: radius.control }}>
                  <Icon name="document" size={17} tint={colors.muted} />
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={{ fontSize: textSize.body, color: colors.text, numberOfLines: 2 }}>{titleOf(d().src) ?? d().name}</Text>
                    <Text style={{ fontSize: textSize.small, color: colors.faint, fontVariant: ["tabular-nums"] }}>{docDay(d().ts)}</Text>
                  </View>
                  <Icon name="chevron" size={14} tint={colors.faint} />
                </View>
              ); })}
            </View>
          </Scroll>
        }>
          <DocPane mode="page" doc={current()!} wide docs={props.docs} width={props.width} onPick={(d) => picked.set(d.src)} />
        </If>
      </If>
    </View>
  );
}

// ---------------------------------------------------------------- timeline

/** Messages the hub just confirmed: a quiet check beside their timestamp fades away. */
const justSent = signal<Set<string>>(new Set());
const SENT_CHECK_MS = 1600;
function markSent(id: string | undefined) {
  if (!id) return;
  justSent.update((s) => new Set(s).add(id));
  setTimeout(() => justSent.update((s) => { const n = new Set(s); n.delete(id); return n; }), SENT_CHECK_MS);
}

/** Delivery feedback shares the timestamp’s visual weight, without a badge or bounce. */
function SentCheck() {
  const fade = createAnimatedValue(0);
  glide(fade, 1);
  const t = setTimeout(() => glide(fade, 0, duration.quick, "out"), SENT_CHECK_MS - duration.quick);
  cleanup(() => clearTimeout(t));
  return (
    <View
      testID="sent-check"
      accessibilityLabel={L("Sent", "已发送")}
      style={{ width: 14, height: 16, alignItems: "center", justifyContent: "center", opacity: fade }}
    >
      <Icon name="check" size={14} weight={2.2} tint={colors.muted} />
    </View>
  );
}

/**
 * A notice floating over the timeline (回到底部, 已发送, the connection notices): Liquid Glass where it is drawn, a light
 * fill over it; Linux and Android before 12 draw no backdrop, so it stays opaque there or the messages show through.
 */
const noticeGlass = (cornerRadius: number): ViewStyle => clearGlassPill({ radius: cornerRadius, interactive: false, tone: "neutral" });

type SendState = "sent" | "failed";
/** How long the floating status stays once the message is sent (or failed), fade-out included. */
const SEND_STATUS_MS = 1600;
/**
 * Above the composer while the reader is up in the history: 已发送 as soon as the message joins the timeline below (or
 * 发送失败 when it could not be delivered), then fades away. Glass like the back-to-bottom pill; it rises in, and the check pops in.
 */
function SendStatusPill(props: { state: SendState }) {
  const show = createAnimatedValue(0);
  const rise = createAnimatedValue(8);
  glide(show, 1);
  glide(rise, 0, duration.move);
  const pop = createAnimatedValue(0);
  let fadeTimer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(fadeTimer));
  effect(() => {
    const st = props.state;
    untracked(() => {
      if (st === "failed") show.set(1); // it may have begun to fade as 已发送
      if (st === "sent") glide(pop, 1);
      clearTimeout(fadeTimer);
      fadeTimer = setTimeout(() => glide(show, 0, duration.quick, "out"), SEND_STATUS_MS - duration.quick);
    });
  });
  const tint = () => (props.state === "failed" ? colors.danger : colors.text);
  return (
    <View
      testID="send-status"
      accessibilityLabel={props.state === "sent" ? L("Sent", "已发送") : L("Failed to send", "发送失败")}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        height: 32,
        paddingHorizontal: 14,
        ...noticeGlass(16),
        opacity: show,
        transform: [{ translateY: rise }],
      }}
    >
      <If when={props.state === "sent"}>
        <View style={{ opacity: pop, transform: [{ scale: pop }] }}><Icon name="check" size={14} weight={2.2} tint={colors.text} /></View>
      </If>
      <If when={props.state === "failed"}><Icon name="close" size={14} tint={colors.danger} /></If>
      <Text style={{ fontSize: textSize.note, fontWeight: "500", color: tint() }}>
        {props.state === "sent" ? L("Sent", "已发送") : L("Failed to send", "发送失败")}
      </Text>
    </View>
  );
}

/** A message the owner sent that the hub has not confirmed yet: it reads as sent unless delivery fails. */
type Outgoing = { id: string; ts: string; text: string; ref: string | null; files: Attachment[]; state: "held" | "sending" | "failed"; channel?: string; ask?: Ask; /** Why it failed, in the owner's words. */ why?: string; /** The card an option was pressed on, and that option; `open`: the hub listed it as open then. */ card?: { ref: string; choice: string; open?: boolean }; /** It went out once more by itself, or the server refused it: from here on only a press sends it. */ byHand?: boolean };

/** The card a message on its way answers, pressed or in words. */
const cardOf = (o: Pick<Outgoing, "text" | "ref" | "card">): string | null => o.card?.ref ?? (/^[DLP]-/.test(o.ref ?? "") ? o.ref : o.text.match(/^([DLP]-[A-Z]?\d{4}) \S/)?.[1] ?? null);

/** From this window width on, the app lays out for a desktop or tablet rather than a phone. */
const WIDE = 860;
/**
 * A touch screen roomy both ways (iOS's regular width and height: iPhone Duo's inner display, an iPad mini upright)
 * gets the column of pages too; a phone, or iPhone Duo's outer display, stays a phone with its tabs.
 */
const ROOMY = 640;
/** From this width on the conversation stays beside the page; narrower, it is one of the pages. */
const BESIDE = 960;
/** Whether the window lays out wide (the column of pages at its left) rather than as a phone. */
const isWide = () => {
  const { width, height } = windowSize();
  return width >= WIDE || (touch && width >= ROOMY && height >= ROOMY);
};

/** The label of an option button: the option's own text when the hub gives one ("B: 升级"). */
function optionText(e: HubEvent, c: string): string {
  if (c === "all" || c === "none") return choiceLabel(c);
  const full = (e.options ?? []).find((o) => new RegExp(`^\\s*${c}\\s*([:：.、)]|\\s)`).test(o));
  // a button can't hold a link: a GitHub PR / issue URL reads as "nsh#747"
  return full ? shortGitHubRefs(full.trim()) : choiceLabel(c);
}

/** Plain text that can't hold a link (buttons, notifications): a GitHub PR / issue URL reads as "nsh#747". */
function shortGitHubRefs(text: string): string {
  return text.replace(/https:\/\/github\.com\/[\w.-]+\/([\w.-]+)\/(?:pull|issues)\/(\d+)\/?/g, "$1#$2");
}

type Proposal = { n: string; title: string; agent: string; note: string };
/** The items of an approval batch, from either message format ("1. [agent] title (source)" or "1. 标题（agent）"). */
function proposalsOf(text: string): Proposal[] {
  const out: Proposal[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\\\s*$/, "").replace(/\*\*/g, "").trim();
    const m = line.match(/^(\d+)[.、]\s*(.+)$/);
    if (!m) continue;
    let rest = m[2], agent = "", note = "";
    const a = rest.match(/^\[([\w-]+)\]\s*/);
    if (a) { agent = a[1]; rest = rest.slice(a[0].length); }
    const src = rest.match(/\s*[(（]((?:routine|followup|approved)[^)）]*)[)）]\s*$/);
    if (src) {
      rest = rest.slice(0, src.index);
      const [kind, ref] = src[1].split(":");
      note = kind === "routine" ? L("Routines", "例行任务") : kind === "followup" && ref ? L("Follow-up", "后续任务") : "";
    }
    const who = rest.match(/\s*[(（]([\w-]+)[)）]\s*$/);
    if (!agent && who) { agent = who[1]; rest = rest.slice(0, who.index); }
    rest = rest.replace(/\s*·?\s*\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}\s*$/, "").trim();
    out.push({ n: m[1], title: rest, agent, note });
  }
  return out;
}

/** The checklist items of a card: an approval batch from its text, a next-steps menu from its options. */
function menuItems(e: HubEvent): Proposal[] {
  return proposalsOf(e.kind === "menu" ? (e.options ?? []).join("\n") : e.text);
}

/** An approval batch as a checklist: tick what may start, then approve. */
function ProposalList(props: { event: HubEvent; selection: Map<string, Signal<Set<string>>>; done: boolean; onAnswer: (ref: string, choice: string) => void; onReply: (ref: string) => void }) {
  const e = props.event;
  // a next-steps menu is the same checklist: several items may start at once (D-0215 was answered by typing "1,2")
  const menu = e.kind === "menu";
  const items = menuItems(e);
  let picked = props.selection.get(e.id);
  if (!picked) { picked = signal<Set<string>>(new Set()); props.selection.set(e.id, picked); }
  const selection = picked;
  const toggle = (n: string) => selection.update((s) => { const x = new Set(s); x.has(n) ? x.delete(n) : x.add(n); return x; });
  const answer = (c: string) => props.onAnswer(e.ref!, c);
  return (
    <>
      <View style={{ gap: 8 }}>
        <Each of={items}>
          {(it) => {
            const on = () => selection().has(it().n);
            return (
              <View
                role="checkbox"
                accessibilityState={{ checked: on() }}
                accessibilityLabel={it().title}
                testID={`proposal-${e.ref}-${it().n}`}
                onPress={props.done ? undefined : () => toggle(it().n)}
                hoverStyle={props.done ? undefined : { backgroundColor: colors.hover }}
                style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 16, paddingVertical: 13, borderRadius: corner.item, borderCurve: "continuous", backgroundColor: colors.background, cursor: props.done ? "default" : "pointer", opacity: props.done ? 0.5 : 1 }}
              >
                <View style={{ marginTop: 1, width: 16, height: 16, borderRadius: 4, borderWidth: on() ? 0 : 1.5, borderColor: colors.fieldBorder, backgroundColor: on() ? colors.accentFill : "transparent", alignItems: "center", justifyContent: "center" }}>
                  <If when={on()}><Icon name="check" size={12} tint={colors.onAccent} /></If>
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={{ numberOfLines: 2, fontSize: font.sm, lineHeight: leading.sm, color: colors.text, cursor: props.done ? "default" : "pointer" }}>{it().title}</Text>
                  <If when={it().agent || it().note}><Text style={{ fontSize: size.tiny, color: colors.faint, cursor: props.done ? "default" : "pointer" }}>{[it().agent && displayName(it().agent), it().note].filter(Boolean).join(L(", ", "，"))}</Text></If>
                </View>
              </View>
            );
          }}
        </Each>
      </View>
      <If when={!props.done}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <Button testID={`approve-${e.ref}`} label={selection().size ? L(`Approve selected (${selection().size})`, `批准所选（${selection().size}）`) : L("Approve selected", "批准所选")} variant="primary" disabled={!selection().size}
            onPress={() => answer([...selection()].sort((a, b) => +a - +b).join(","))} />
          <Button testID={`opt-${e.ref}-all`} label={L("Approve all", "全部批准")} variant="secondary" onPress={() => answer(menu ? "全部" : "all")} />
          <Button testID={`opt-${e.ref}-none`} label={L("None", "都不要")} variant="ghost" onPress={() => answer(menu ? "都不要" : "none")} />
        </View>
      </If>
    </>
  );
}

/** An answer to a card, as plain words: "P-0002 6,7,8" → "批准 6、7、8". */
/** The answer that sets a question aside (the hub's decisions.IGNORE). */
const IGNORE = "忽略";

/** What was answered to a card, in the words of the option taken. */
function chosenText(e: HubEvent, choice: string | null): string {
  if (!choice) return L("Replied", "已回复");
  const c = choicesOf(e).find((x) => x.toUpperCase() === choice.toUpperCase());
  return c && /^[A-Z]$/i.test(c) ? optionText(e, c) : answerText(`${e.ref} ${choice}`);
}

/** An answer on its way, in a few words: what was chosen (`bare`: only its words), else what was written. */
function choseText(o: Outgoing, e?: HubEvent, bare = false): string {
  if (!o.card) return firstLine(o.text.replace(/^[DLP]-[A-Z]?\d{4} /, ""));
  const { choice, ref } = o.card;
  if (choice === IGNORE) return L("Left to the team", "交给团队定");
  const words = e && choicesOf(e).some((c) => c === choice) && /^[A-Z]$/i.test(choice) ? optionText(e, choice).replace(new RegExp(`^\\s*${choice}\\s*[:：.、)]?\\s*`, "i"), "") : "", name = unmarked(nameOf(words).name || words); // one line: its name, where it has one
  if (words && words !== choice) return bare ? name : L(`Chose “${name}”`, `已选 ${name}`);
  const said = answerText(`${ref} ${choice}`);
  return bare || !ref.startsWith("P-") ? said : L(`Chose “${said}”`, `已选 ${said}`);
}

function answerText(t: string): string {
  const [, ref, rest] = t.match(/^([DLP]-[A-Z]?\d{4}) (.+)$/) ?? [, "", t];
  const a = rest.trim();
  if (ref.startsWith("P-") || /^\d+(\s*[,，]\s*\d+)+$/.test(a)) {
    if (/^(all|全部)$/i.test(a)) return L("Approve all", "全部批准");
    if (/^(none|都不要)$/i.test(a)) return L("None", "都不要");
    if (/^\d+(\s*[,，]\s*\d+)*$/.test(a)) { const items = a.split(/\s*[,，]\s*/); return L(`Approve ${items.join(", ")}`, `批准 ${items.join("、")}`); }
  }
  return a === IGNORE ? L("Ignored", "忽略") : L(`Chose ${a}`, `选 ${a}`);
}

/** The first line of a card's text, as plain words: what an answer replies to. */
function askLine(text: string): string {
  return (text.split("\n").find((l) => l.trim()) ?? "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*`_]/g, "").replace(/\\$/, "").replace(/\s*(?:建议：|Recommended: )\s*[A-Z]\s*$/, "").trim(); // its option says that it is recommended
}

type MsgActs = { text: string; id: string; onReply?: () => void; unread?: () => boolean; onToggleRead?: () => void; onDiscuss?: () => void };
/** The same actions where there is no hover: behind a finger held on the message (`children`). */
function MsgMenu(props: MsgActs & { children: JSX.Element }) {
  return (
    <ContextMenu disabled={!props.text.trim()} margin={8} popupStyle={menuBox()} popupStartingStyle={menuEnter()} trigger={props.children}>
      <MenuPanel>
        <MenuRow testID={`copy-${props.id}`} icon="copy" label={L("Copy", "复制")} onSelect={() => void Clipboard.writeText(props.text.trim()).catch(() => {})} />
        <If when={props.onReply}><MenuRow testID={`reply-${props.id}`} icon="reply" label={L("Reply", "回复")} onSelect={() => props.onReply?.()} /></If>
        <If when={props.onDiscuss}><MenuRow testID={`discuss-${props.id}`} icon="chat" label={L("Discuss in its task", "在任务里讨论")} onSelect={() => props.onDiscuss?.()} /></If>
        <If when={props.onToggleRead}><MenuRow testID={`toggle-read-${props.id}`} icon={props.unread?.() ? "check" : "unread"} label={props.unread?.() ? L("Mark as read", "标为已读") : L("Mark as unread", "标为未读")} onSelect={() => props.onToggleRead?.()} /></If>
      </MenuPanel>
    </ContextMenu>
  );
}
/** The team's latest words in a conversation: on a phone they keep their Copy button. */
const lastReply = (events: readonly HubEvent[]) => events.findLast((e) => e.kind !== "owner" && e.from !== "owner" && !e.thinking && !e.task && !isAsk(e) && !isHubLine(e) && !!e.text.trim())?.id;

/** A message's quick actions beside its name: copy its text, reply to what it is about. Shown on hover (`MsgMenu` where there is none). */
function MsgActions(props: MsgActs & { show: () => boolean; align?: "flex-start" | "flex-end" }) {
  const copied = signal(false);
  let t: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(t));
  const copy = () => {
    void Clipboard.writeText(props.text.trim()).then(() => {
      copied.set(true);
      clearTimeout(t);
      t = setTimeout(() => copied.set(false), 1500);
    }, () => {});
  };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", alignSelf: props.align ?? "flex-start", gap: touch ? 8 : 6, height: touch ? 36 : 24, marginLeft: props.align === "flex-end" ? 0 : -4, opacity: props.show() || copied() ? 1 : 0, ...eases("opacity") }}>
      <If when={props.onToggleRead}>
        <Button
          testID={`toggle-read-${props.id}`}
          size="sm"
          variant="ghost"
          accessibilityLabel={props.unread?.() ? L("Mark as read", "标为已读") : L("Mark as unread", "标为未读")}
          label={props.unread?.() ? L("Mark read", "标为已读") : L("Mark unread", "标为未读")}
          onPress={() => props.onToggleRead?.()}
        />
      </If>
      <IconButton testID={`copy-${props.id}`} icon={copied() ? "check" : "copy"} label={copied() ? L("Copied", "已复制") : L("Copy", "复制")} size="sm" tooltip={false} onPress={copy} />
      <If when={props.onReply}>
        <IconButton testID={`reply-${props.id}`} icon="reply" label={L("Reply", "回复")} size="sm" tooltip={false} onPress={() => props.onReply?.()} />
      </If>
      <If when={props.onDiscuss}>
        <IconButton testID={`discuss-${props.id}`} icon="chat" label={L("Discuss in its task", "在任务里讨论")} size="sm" onPress={() => props.onDiscuss?.()} />
      </If>
    </View>
  );
}

function OwnerBubble(props: { hub: Hub; event: HubEvent; out?: Outgoing; onRetry?: () => void; onRecall?: () => void; /** The thing this conversation is about: an answer to it needs no quote. */ about?: string; onRef?: (ref: string) => void }) {
  const e = props.event;
  // an answer sent from a card ("D-0015 忽略") names its card in the text, not in `ref`
  const ref = e.ref ?? e.text.match(/^([DLP]-[A-Z]?\d{4}) \S/)?.[1];
  const over = signal(false);
  const words = /^[DLP]-[A-Z]?\d{4} \S/.test(e.text) && !e.text.includes("\n") ? answerText(e.text) : e.text;
  // a reply to an agent's message about a task quotes that message (the last one about it before this)
  const said = () => [...props.hub.events()].reverse().find((x) => x.ref === ref && x.ts <= e.ts && x.kind !== "owner" && !isHub(x.from));
  // the message the preview shows: the card it answers, else the agent's message about the task
  const original = () => (ref ? props.hub.events().find((x) => x.ref === ref && isAsk(x)) ?? said() : undefined);
  const peek = signal(false);
  const asked = () => (ref ? askLine(props.hub.events().find((x) => x.ref === ref && isAsk(x))?.text ?? "") || (props.hub.status()?.decisions.find((d) => d.id === ref)?.question ?? "")
    || (/^T-/.test(ref) && said() ? `${displayName(said()!.from)}${L(": ", "：")}${firstLine(said()!.text)}` : "") : "");
  // "选 A" alone says little: the option's own words go under it, without the "A:" it already shows
  const chosen = () => {
    const card = ref && props.hub.events().find((x) => x.ref === ref && isAsk(x));
    const a = e.text.match(/^[DLP]-[A-Z]?\d{4} (\S+)$/)?.[1];
    if (!card || !a || !(card.options ?? []).length) return "";
    const t = optionText(card, a);
    return t === choiceLabel(a) ? "" : t.replace(new RegExp(`^\\s*${a}\\s*[:：.、)]?\\s*`, "i"), "");
  };
  const shown = (
    <View style={{ flexDirection: "row", justifyContent: "flex-end", paddingVertical: 8 }} onMouseEnter={() => over.set(true)} onMouseLeave={() => over.set(false)}>
      <View style={{ maxWidth: "82%", minWidth: 0, flexShrink: 1, alignItems: "flex-end", gap: 4 }}>
        <If
          when={props.out?.state === "failed"}
          else={
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4, minHeight: touch ? 28 : 24 }}>
              <If when={!touch && e.text.trim()}>
                <MsgActions id={e.id} text={words} show={over} align="flex-end" />
              </If>
              {/* only while it can still be taken back; the row keeps its height when this goes */}
              <If when={props.out?.state === "held"}>
                <View role="button" testID="recall-send" accessibilityLabel={L("Undo", "撤回")} onPress={() => props.onRecall?.()} hoverStyle={hovered()} style={{ height: touch ? 28 : 24, paddingHorizontal: 6, borderRadius: corner.badge, justifyContent: "center", cursor: "pointer" }}>
                  <Text style={{ fontSize: size.tiny, fontWeight: "600", color: colors.muted }}>{L("Undo", "撤回")}</Text>
                </View>
              </If>
              {/* The delivery mark floats left of the time, so it takes no room and never moves the header row. */}
              <View style={{ position: "relative", justifyContent: "center" }}>
                <If when={justSent().has(e.id)}><View style={{ position: "absolute", left: -18, top: 0, bottom: 0, justifyContent: "center" }}><SentCheck /></View></If>
                <Text style={{ fontSize: textSize.small, color: colors.faint, fontVariant: ["tabular-nums"] }}>{timeOf(e.ts)}</Text>
              </View>
            </View>
          }
        >
          <View role="button" onPress={props.onRetry} accessibilityLabel={L("Retry sending", "重试发送")} style={{ flexDirection: "row", gap: 6 }}>
            <Text style={{ fontSize: size.tiny, color: colors.danger }}>{L("Couldn’t send", "发送失败")}</Text>
            <Text style={{ fontSize: size.tiny, fontWeight: "600", color: colors.danger }}>{L("Retry", "重试")}</Text>
          </View>
          <If when={props.out?.why}>
            <Text testID="send-why" style={{ fontSize: size.tiny, lineHeight: 17, color: colors.muted, textAlign: "right" }}>{props.out!.why}</Text>
          </If>
        </If>
        {/* what this answers, quoted above the bubble; press previews the original in place, "Go to message" scrolls there */}
        <If when={ref && ref !== props.about}>
          <Popover
            open={peek()}
            onOpenChange={(o) => peek.set(o.open)}
            placement="bottom"
            align="end"
            offset={6}
            margin={8}
            popupEndingStyle={menuLeave}
            trigger={
              <View
                role="button"
                testID={`reply-to-${ref}`}
                accessibilityLabel={L(`Preview ${ref}`, `预览 ${ref}`)}
                hoverStyle={{ opacity: 1 }}
                style={{ cursor: "pointer", opacity: peek() ? 1 : 0.85, flexDirection: "row", alignItems: "center", gap: 6, maxWidth: 360, minWidth: 0, overflow: "hidden", paddingHorizontal: 4 }}
              >
                <Icon name="reply" size={13} tint={colors.faint} />
                {/* what it answers, in words; its number only when the words are no longer loaded */}
                <If when={asked()} else={<Text style={{ ...chipText, flexShrink: 0, fontFamily: MONO, fontSize: textSize.small, color: colors.muted }}>{ref}</Text>}>
                  <Text style={{ ...chipText, flexShrink: 1, minWidth: 0, numberOfLines: 1, fontSize: textSize.note, color: colors.faint }}>{asked()}</Text>
                </If>
              </View>
            }
          >
            {/* No padding on the card: the body scrolls edge to edge, so its scroll bar sits on the card's edge. */}
            <PopIn style={{ ...popupSurface(), width: 400, maxWidth: "100%", padding: 0, overflow: "hidden" }}>
              <View testID={`reply-preview-${ref}`} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 14, paddingRight: 6, paddingVertical: 6, minHeight: 44, borderBottomWidth: 0.5, borderBottomColor: surfaceEdge() }}>
                <If when={original()}>
                  <Text style={{ flexShrink: 1, fontSize: size.small, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{displayName(original()!.from)}</Text>
                </If>
                <If when={original()}>
                  <Text style={{ fontSize: textSize.small, color: colors.faint, fontVariant: ["tabular-nums"] }}>{timeOf(original()!.ts)}</Text>
                </If>
                <View style={{ flex: 1 }} />
                <Button testID={`reply-goto-${ref}`} label={L("Go to message", "跳到原消息")} variant="ghost" size="sm" onPress={() => { peek.set(false); props.onRef?.(ref!); }} />
              </View>
              <Scroll style={{ maxHeight: 320 }}>
                <View style={{ paddingHorizontal: 14, paddingTop: 10, paddingBottom: 12 }}>
                  <If when={original()} else={<Text style={{ fontSize: size.small, color: colors.muted, userSelect: "text" }}>{asked() || L("The original message is no longer loaded.", "原消息已不在当前记录里。")}</Text>}>
                    <Rich text={original()!.text} scale={0.9} />
                  </If>
                </View>
              </Scroll>
            </PopIn>
          </Popover>
        </If>
        <If when={e.attachments?.length}>
          <View testID="owner-images" style={{ alignSelf: "stretch", opacity: props.out ? 0.65 : 1 }}>
            <MediaRow hub={props.hub} paths={e.attachments ?? []} gap={6} align="flex-end" />
          </View>
        </If>
        <If when={e.text.trim() || e.ref}>
        <View
          style={{
            paddingHorizontal: 16,
            paddingVertical: 10,
            borderRadius: corner.group,
            borderBottomRightRadius: corner.badge,
            backgroundColor: colors.accentFill,
            gap: 4,
            // long code lines wrap or scroll inside the bubble, never widen it past the column
            maxWidth: "100%",
            minWidth: 0,
            overflow: "hidden",
          }}
        >
          {/^[DLP]-[A-Z]?\d{4} \S/.test(e.text) && !e.text.includes("\n")
            ? <>
                <Text style={{ fontSize: size.text, lineHeight: size.line, fontWeight: "600", color: colors.onAccent, userSelect: touch ? "none" : "text" }}>{words}</Text>
                <If when={chosen()}>
                  <Text testID={`answer-option-${ref}`} style={{ fontSize: size.small, lineHeight: 20, color: alpha(colors.onAccent, 0.78), userSelect: touch ? "none" : "text" }}>{chosen()}</Text>
                </If>
              </>
            : <Rich text={e.text} ink held={touch} />}
        </View>
        </If>
      </View>
    </View>
  );
  return touch ? <MsgMenu id={e.id} text={words}>{shown}</MsgMenu> : shown;
}

function Message(props: {
  hub: Hub;
  event: HubEvent;
  answered: () => Set<string>;
  /** Where a card's answer or withdrawal is looked up; the live feed by default (a task's page adds its older messages). */
  events?: () => HubEvent[];
  /** The pending ask the keyboard acts on. */
  target: () => string | null;
  onAnswer: (ref: string, choice: string) => void;
  onReply: (ref: string, note?: string) => void;
  selection?: Map<string, Signal<Set<string>>>;
  /** The team's latest words here (`lastReply`). */
  last?: () => boolean;
  /** Unread on this device; the dot by the name and the action under the message. */
  unread?: () => boolean;
  onToggleRead?: () => void;
  /** In the main chat: a message about a task carries a light line naming the task and its state, pressed to open it. */
  taskRef?: boolean;
  /** An answer to this card that is on its way: nobody has it yet, so the card does not say it was answered. */
  going?: (ref: string) => Outgoing | undefined;
  /** The answer's proposed step can still be taken; pressed, it goes to the composer to be confirmed. */
  onAct?: () => ((proposal: string) => void) | undefined;
  /** It says that the owner's message could not be handled: pressed, that goes out once more. */
  onRetry?: () => (() => void) | undefined;
}) {
  const e = props.event;
  if (e.thinking) return <ThinkingRow since={e.ts} />;
  const ask = isAsk(e);
  /** In the main chat: a message about a task can be talked over there, in its own conversation. */
  const onDiscuss = () => (!ask && props.taskRef && /^T-/.test(e.ref ?? "") ? () => discussTask(e.ref!) : undefined);
  // an agent's message about a task can be replied to: the reply goes to that task
  const replyable = !ask && !isHub(e.from) && !!e.ref && /^T-[A-Z]?\d{4,}$/.test(e.ref);
  const over = signal(false);
  const tag = TAGS()[e.kind];
  // what the message is about, for its bare "#746": the card's options, the task's title, the thread it belongs to
  const about = () => {
    if (!e.ref) return (e.options ?? []).join("\n");
    const s = props.hub.status();
    const task = [...(s?.active ?? []), ...(s?.recent ?? [])].find((t) => t.id === e.ref);
    return [...(e.options ?? []), task?.title ?? "", ...props.hub.events().filter((x) => x.ref === e.ref && x.id !== e.id).map((x) => x.text)].join("\n");
  };
  // a card asks its own question: its options stay the only thing to press there
  const prIds = computed(() => (ask || isHub(e.from) ? [] : linkedRefs(e.text, about)));
  const body = (
    <View selectable={!touch} style={{ gap: 10 }}>
      <Rich held={touch} text={ask ? e.text.replace(/\n*^(?:建议：|Recommended: ).*$/m, "").trimEnd() : e.text} muted={isHubLine(e)} context={about()} />
      <If when={e.attachments?.length}>
        <MediaRow hub={props.hub} paths={e.attachments ?? []} gap={10} />
      </If>
    </View>
  );
  const done = () => !!e.ref && props.answered().has(e.ref);
  const picked = () => (e.ref && done() ? answerOf(props.events?.() ?? props.hub.events(), e.ref) : null);
  const going = () => (ask && done() && !picked() ? props.going?.(e.ref!) : undefined);
  const withdrawn = () => (ask && done() ? withdrawalOf(props.events?.() ?? props.hub.events(), e.ref!) : undefined);
  if (e.task) return <NewTaskCard hub={props.hub} task={e.task} ts={e.ts} />;
  if (isHubLine(e) && !ask && !e.attachments?.length)
    // top-aligned on one shared line height: baseline alignment drifts once the text carries an inline chip
    return (
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, paddingVertical: 4 }}>
        <Text style={{ fontSize: textSize.small, lineHeight: 19, paddingTop: 1, color: colors.faint, fontVariant: ["tabular-nums"] }}>{timeOf(e.ts)}</Text>
        <View selectable style={{ flex: 1, minWidth: 0 }}><Rich text={e.text} quiet /></View>
      </View>
    );
  /** The card itself, read again: what was asked, every option, and which one was taken. */
  const open = signal(false);
  const question = e.kind === "login" ? L("An AI account has to sign in", "有个 AI 账号需要登录") : askLine(e.text).replace(/[:：]$/, "") || e.ref || "";
  const onReply = () => (e.ref && !(ask && !done()) && !(props.taskRef && isHub(e.from) && onDiscuss()) ? () => props.onReply(e.ref!, replyable ? firstLine(e.text) : undefined) : undefined);
  const shown = (
    <View testID={`msg-${e.id}`} style={{ paddingVertical: 10, paddingHorizontal: 10, marginHorizontal: -10, borderRadius: corner.item }} onMouseEnter={() => over.set(true)} onMouseLeave={() => over.set(false)}>
      <View style={{ minWidth: 0, gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 22 }}>
          <Text style={{ fontSize: textSize.body, fontWeight: "600", color: colors.text }}>{displayName(e.from)}</Text>
          <Text style={{ fontSize: textSize.small, color: colors.faint, fontVariant: ["tabular-nums"] }}>{timeOf(e.ts)}</Text>
          <If when={props.unread?.()}>
            <View testID={`unread-dot-${e.id}`} accessibilityLabel={L("Unread", "未读")} style={{ width: 7, height: 7, borderRadius: corner.round, backgroundColor: colors.text }} />
          </If>
          {tag && !ask ? <Badge label={tag} /> : null}
          <View style={{ flex: 1 }} />
          {/* with a pointer the actions sit in the header and show on hover; a phone has them behind a held finger (`MsgMenu`) */}
          <If when={!touch && e.text.trim()}>
            <MsgActions id={e.id} text={e.text} show={over} unread={props.unread} onToggleRead={props.onToggleRead} onDiscuss={onDiscuss()} onReply={onReply()} align="flex-end" />
          </If>
        </View>
        {ask ? (
          <If when={done()} else={
            <View role="button" testID={`go-${e.ref}`} accessibilityLabel={L(`Decide: ${question}`, `去决定：${question}`)} onPress={() => decideLink(e.ref!, e)} hoverStyle={{ opacity: 0.9 }} activeStyle={sink()} focusVisibleStyle={focusRing(2, true)}
              style={{ ...eases("transform", duration.settle), marginTop: 4, minHeight: 50, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10, borderRadius: corner.item, borderCurve: "continuous", backgroundColor: colors.accentFill, cursor: "pointer" }}>
              <Text style={{ flex: 1, minWidth: 0, fontSize: textSize.body, lineHeight: 21, fontWeight: "500", color: colors.onAccent, numberOfLines: 2 }}>{question}</Text>
              <Text style={{ fontSize: textSize.note, color: alpha(colors.onAccent, 0.8) }}>{L("Decide", "去决定")}</Text>
              <Icon name="chevron" size={14} tint={alpha(colors.onAccent, 0.8)} />
            </View>
          }>
            <View testID={`ask-done-${e.ref}`} style={{ marginTop: 2, gap: 6 }}>
              <View role="button" testID={`ask-open-${e.ref}`} accessibilityState={{ expanded: open() }} onPress={() => open.update((v) => !v)} hoverStyle={{ opacity: 0.8 }} style={{ gap: 4, cursor: "pointer" }}>
                <Text style={{ fontSize: textSize.body, lineHeight: 22, color: colors.muted }}>{question}</Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                  <If when={withdrawn()} else={<If when={going()} else={<><Icon name="check" size={14} tint={colors.text} /><Text testID={`replied-${e.ref}`} style={{ flexShrink: 1, fontSize: textSize.note, lineHeight: 20, fontWeight: "500", color: colors.text, numberOfLines: 2 }}>{chosenText(e, picked())}</Text></>}>
                    {(o) => <Text testID={`going-${e.ref}`} style={{ flexShrink: 1, fontSize: textSize.note, lineHeight: 20, color: colors.muted, numberOfLines: 2 }}>{L(`${choseText(o(), e)}, sending`, `${choseText(o(), e)}，正在发送`)}</Text>}
                  </If>}>
                    <Text testID={`withdrawn-${e.ref}`} style={{ fontSize: textSize.note, color: colors.muted }}>{L("Withdrawn", "已撤回")}</Text>
                  </If>
                  <Icon name={open() ? "chevron-up" : "chevron-down"} size={12} tint={colors.faint} />
                </View>
              </View>
              <If when={withdrawn()}>{(w) => <View testID={`withdrawn-reason-${e.ref}`} selectable={!touch}><Rich held={touch} text={w().withdrawn!} quiet /></View>}</If>
              <If when={open()}>
                <View testID={`ask-record-${e.ref}`} style={{ gap: 10, padding: 14, borderRadius: corner.item, borderCurve: "continuous", backgroundColor: alpha(colors.text, 0.05) }}>
                  {body}
                  <Each of={e.options ?? []}>{(o) => <Text style={{ fontSize: textSize.note, lineHeight: 20, color: colors.muted }}>{shortGitHubRefs(o())}</Text>}</Each>
                </View>
              </If>
            </View>
          </If>
        ) : (
          body
        )}
        <If when={e.proposal ? props.onAct?.() : undefined}>
          {(act) => <View style={{ alignSelf: "flex-start", marginTop: 6 }}><Button testID={`act-${e.id}`} size="sm" variant="secondary" label={L("Do this", "就这么做")} onPress={() => act()(e.proposal!)} /></View>}
        </If>
        <If when={e.failed ? props.onRetry?.() : undefined}>
          {(retry) => <View style={{ alignSelf: "flex-start", marginTop: 6 }}><SendAgain onPress={retry()} /></View>}
        </If>
        <If when={prHost && prIds().length ? prHost : null}>
          {(host) => <PrRows host={host()} ids={prIds()} />}
        </If>
        <If when={props.taskRef && replyable ? taskOf(props.hub, e.ref!) : null}>
          {(t) => <TaskRefLine id={e.ref!} title={t().title} state={t().state} />}
        </If>
        <If when={touch && props.last?.()}><MsgActions id={e.id} text={e.text} show={() => true} /></If>
      </View>
    </View>
  );
  return touch ? <MsgMenu id={e.id} text={e.text} unread={props.unread} onToggleRead={props.onToggleRead} onDiscuss={onDiscuss()} onReply={onReply()}>{shown}</MsgMenu> : shown;
}
/** Where the code an AI account's sign-in page gave goes: no id to type, unlike a reply in Slack. */
function LoginCode(props: { id: string; onSubmit: (code: string) => void }) {
  const code = signal("");
  const send = () => { const c = code().trim(); if (c) props.onSubmit(c); };
  return (
    <View style={{ width: "100%", maxWidth: 460, flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
      <View style={{ flex: 1, minWidth: 0 }}><Field label={L("Code from the sign-in page", "登录页给出的授权码")} value={code()} onChange={code.set} onSubmit={send} testID={`login-code-${props.id}`} placeholder={L("Paste it here", "粘贴到这里")} /></View>
      <Button testID={`login-send-${props.id}`} label={L("Submit", "提交")} variant="primary" disabled={!code().trim()} onPress={send} />
    </View>
  );
}

/** Zeno preparing an answer: its name as on the answer that takes this place, breathing dots, and after a while how long it has been. */
function ThinkingRow(props: { since: string }) {
  return (
    <View testID="thinking" style={{ paddingVertical: 10, gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", minHeight: 22 }}>
        <Text style={{ fontSize: textSize.body, fontWeight: "600", color: colors.text }}>{displayName("hub")}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}><ThinkingDots /><WaitedFor since={props.since} /></View>
    </View>
  );
}

/** A task the dashboard carries, by id. */
function taskOf(hub: Hub, id: string): { title: string; state?: string } | null {
  const s = hub.status();
  return [...(s?.active ?? []), ...(s?.recent ?? [])].find((t) => t.id === id) ?? null;
}

/** The task the assistant made from the owner's message: what it is, who has it and how it goes, pressed to open it. It follows
 *  the task's state, so the same card answers "did it start?" later on. */
function NewTaskCard(props: { hub: Hub; task: { id: string; title: string; agent: string }; ts: string }) {
  const live = computed(() => { const s = props.hub.status(); return [...(s?.active ?? []), ...(s?.recent ?? [])].find((t) => t.id === props.task.id) ?? null; });
  const state = () => live()?.state ?? "inbox";
  const who = () => displayName(live()?.agent ?? props.task.agent);
  const plan = () => live()?.activity?.plan ?? [];
  const doing = () => plan().find((p) => p.state === "active")?.text ?? activityLine(live()?.activity)?.text ?? "";
  const title = () => live()?.title ?? props.task.title;
  const detail = () => [who(), live()?.host, taskStates()[state()]?.[0], state() === "active" ? since(live()?.started) : ""].filter(Boolean).join(L(", ", "，"));
  return (
    <View style={{ paddingVertical: 6 }}>
      <ListRow testID={`new-task-${props.task.id}`} title={L(`Open task ${props.task.id}: ${title()}, ${detail()}`, `打开任务 ${props.task.id}：${title()}，${detail()}`)} onPress={() => taskLink(props.task.id)}
        style={{ ...taskCardBox(), width: "100%", maxWidth: 520, paddingHorizontal: 16, paddingVertical: 12, ...(windowMaterial ? { backgroundColor: cardFill() } : {}) }}>
        <If when={state() === "active"} else={<TaskLine state={state()} title={title()} note={who()} stacked noteTestID={`new-task-detail-${props.task.id}`} />}>
          <TaskCard title={title()} time={since(live()?.started)} plan={plan()} note={[who(), live()?.host, doing() || taskStates().active![0]].filter(Boolean).join(L(", ", "，"))} noteTestID={`new-task-detail-${props.task.id}`} />
        </If>
      </ListRow>
    </View>
  );
}

/** "chat icon  Task title  Needs your decision": which task a main-chat message is about, inline and light, not a card. */
function TaskRefLine(props: { id: string; title: string; state?: string }) {
  const st = () => taskStates()[props.state ?? ""];
  return (
    <View role="link" testID={`task-ref-${props.id}`} accessibilityLabel={L(`Open task ${props.id}: ${props.title}`, `打开任务 ${props.id}：${props.title}`)} onPress={() => taskLink(props.id)}
      hitSlop={touch ? { top: 7, bottom: 18, left: 8, right: 8 } : 0} // a line of small type: the room a finger needs is under it
      hoverStyle={{ opacity: 0.75 }} style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", maxWidth: "100%", marginTop: 6, cursor: "pointer" }}>
      <Icon name="chat" size={13} tint={colors.faint} />
      <Text style={{ flexShrink: 1, minWidth: 0, fontSize: textSize.small, color: colors.muted, cursor: "pointer" }}>{props.title}</Text>
      <If when={st()}>
        <Text style={{ flexShrink: 0, fontSize: textSize.small, color: props.state === "blocked" ? colors.warn : props.state === "failed" ? colors.danger : colors.faint, cursor: "pointer" }}>{st()![0]}</Text>
      </If>
    </View>
  );
}

/** A progress step's icon and color. */
const STEP_OF = (): Record<string, [IconName, string]> => ({
  chat: ["chat", colors.muted], start: ["play", colors.info], done: ["check", colors.up], fail: ["close", colors.danger],
  decision: ["pause", colors.warn], retry: ["replace", colors.muted], followup: ["plus", colors.muted],
  delegated: ["layers", colors.info], judge: ["sliders", colors.muted], edit: ["document", colors.muted],
});

/** "11-02 16:34", or "16:34" today. */
function clock(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  const today = new Date().toDateString() === d.toDateString();
  return `${today ? "" : `${p(d.getMonth() + 1)}-${p(d.getDate())} `}${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** "3 分钟" since an ISO time (to now, or to `end`). */
function since(iso?: string, end?: string): string {
  if (!iso) return "";
  const m = Math.max(0, Math.round(((end ? Date.parse(end) : Date.now()) - Date.parse(iso)) / 60000));
  return m < 1 ? L("just now", "刚刚") : m < 60 ? L(`${m} min`, `${m} 分钟`) : m < 1440 ? L(`${Math.floor(m / 60)} h`, `${Math.floor(m / 60)} 小时`) : L(`${Math.floor(m / 1440)} d`, `${Math.floor(m / 1440)} 天`);
}

const HISTORY_PAGE = 50;

/** One event read record, shared by all views on this device. The old chat watermark migrates once. */
function createMessageReads(hub: Hub) {
  const state = signal<ReadState>({ through: "", ids: [], marked: [] });
  const loaded = signal(false);
  const key = `hub.read:${hub.cfg.url}`;
  let saving = Promise.resolve();
  Promise.all([Storage.getItem(key), Storage.getItem(KEYS.seen), Storage.getItem("hub.markedUnread")]).then(([raw, old, marked]) => {
    let next: ReadState = { through: old ?? "", ids: [], marked: [] };
    try { const marks = JSON.parse(marked ?? "[]"); if (Array.isArray(marks)) next.marked = marks.filter((v: unknown) => typeof v === "string"); } catch {}
    try { const j = JSON.parse(raw ?? "null"); if (j && typeof j.through === "string" && Array.isArray(j.ids)) next = { through: j.through, ids: j.ids.filter((id: unknown) => typeof id === "string"), marked: Array.isArray(j.marked) ? j.marked.filter((v: unknown) => typeof v === "string") : next.marked, ...(Array.isArray(j.late) ? { late: j.late.filter((v: unknown) => typeof v === "string") } : {}), ...(typeof j.seq === "number" ? { seq: j.seq } : {}) }; } catch {}
    state.set(next); loaded.set(true);
    addLate(early);
  });
  const persist = (next: ReadState) => { state.set(next); saving = saving.then(async () => { await Storage.setItem(key, JSON.stringify(next)); await Storage.setItem("hub.markedUnread", JSON.stringify(next.marked ?? [])); }).catch(() => {}); };
  const early: string[] = []; // came in late before the record was read
  const addLate = (ids: string[]) => {
    if (!untracked(loaded)) return void early.push(...ids);
    const old = untracked(state), known = new Set([...old.ids, ...(old.late ?? [])]), add = ids.filter((id) => !known.has(id));
    if (add.length) persist({ ...old, late: [...(old.late ?? []), ...add] });
  };
  const countable = (events: HubEvent[]) => unreadEvents(events, { through: "", ids: [] }).map((e) => e.id);
  hub.onArrival((fresh, above) => addLate(countable(fresh.filter((e) => e.ts <= above))));
  // What came in while the app was closed, with a time from before the owner marked everything as read.
  let looked = false;
  effect(() => {
    if (looked || !loaded() || !hub.events().length) return;
    const { through, seq } = untracked(state), now = hub.reached();
    if (now === undefined) return;
    looked = true;
    if (!through || seq === undefined || now <= seq) return;
    void hub.api("GET", `/api/feed?since=${encodeURIComponent(through)}&after=${seq}`).then((r) => {
      if (!r.ok || !Array.isArray(r.data.events) || untracked(state).through !== through) return;
      const late = (r.data.events as HubEvent[]).filter((e) => e.ts <= through);
      batch(() => { hub.events.update((evs) => merge(evs, late)); addLate(countable(late)); });
    });
  });
  const read = (events: HubEvent[], explicit = false) => {
    if (!untracked(loaded)) return;
    const old = untracked(state);
    const marks = explicit ? (old.marked ?? []).filter((id) => !events.some((e) => e.id === id)) : old.marked;
    const base = marks?.length !== old.marked?.length ? { ...old, marked: marks } : old;
    const next = markRead(base, events, explicit);
    if (next !== old) persist(next);
  };
  /** These were on screen themselves. */
  const seen = (events: HubEvent[]) => { const old = untracked(state), next = markRead(old, events, true); if (next !== old) persist(next); };
  const unread = computed(() => loaded() ? unreadEvents(hub.events(), state()) : []);
  // the main chat's own: what was said inside a channel is counted on that channel only
  const main = computed(() => unread().filter((e) => !e.channel));
  return { loaded, state, read, seen, unread, main,
    ref: (id: string) => read(untracked(hub.events).filter((e) => e.ref === id), true),
    toggle: (e: HubEvent) => persist(toggleMessageRead(untracked(state), e)),
    all: () => {
      const through = untracked(hub.events).reduce((ts, e) => e.ts > ts ? e.ts : ts, untracked(state).through);
      // and how far the server had come, for what comes in late while the app is closed. Until it says so now, as far as it was known to
      // have come; what was pushed since then is kept by name, or it would count as late.
      const had = new Set(untracked(hub.events).map((e) => e.id)), then = hub.reached();
      persist({ through, ids: then === undefined ? [] : [...had], marked: [], ...(then === undefined ? {} : { seq: then }) });
      void hub.loadFeed().then((ok) => {
        const seq = hub.reached(), now = untracked(state);
        if (ok && seq !== undefined && now.through === through) persist({ ...now, ids: now.ids.filter((id) => !had.has(id)), seq });
      });
    },
  };
}
type MessageReads = ReturnType<typeof createMessageReads>;

/** Channel snapshots refresh from pushed task/channel revisions, never on a timer. */
/** How many channels the open Channels section lists before the rest fold under "More" (owner, T-10851: 5-10). */
const CHANNELS_SHOWN = 8;

function createChannels(hub: Hub, reads: MessageReads) {
  const list = signal<Channel[]>([]);
  let generation = 0;
  const load = async () => {
    const mine = ++generation;
    const r = await hub.api("GET", "/api/channels").catch(() => null);
    if (mine === generation && r?.ok && Array.isArray(r.data.channels)) list.set(sortChannels(r.data.channels as Channel[]));
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let revision = "";
  effect(() => {
    const st = hub.status();
    const next = JSON.stringify([st?.channels_revision, st?.tasks, st?.decisions, st?.recent?.map((t) => [t.id, t.updated])]);
    if (next === revision) return;
    revision = next;
    clearTimeout(timer); timer = setTimeout(() => void load(), 150);
  });
  cleanup(() => { clearTimeout(timer); generation++; });
  return {
    list, load, reads,
    unread: (c: Channel) => {
      const refs = new Set(c.refs ?? c.items.filter((i) => i.kind !== "report").map((i) => i.id));
      // the same messages the channel shows, so opening it clears exactly what was counted
      return channelDigest(reads.unread(), [...refs], c.slug, Infinity).length;
    },
    async save(slug: string, patch: { name?: string; goal?: string; archived?: boolean }) {
      generation++;
      const r = await hub.api("POST", "/api/channels", { slug, ...patch });
      if (r.ok) list.set(sortChannels(untracked(list).map((c) => (c.slug === slug ? { ...c, ...(patch.name ? { name: patch.name } : {}), ...(patch.goal !== undefined ? { goal: patch.goal } : {}), ...(patch.archived !== undefined ? { status: patch.archived ? "archived" : "active" } : {}) } : c))));
      return r.ok;
    },
  };
}
type Channels = ReturnType<typeof createChannels>;

/** A page whose head has scrolled out of sight: what its title bar shows in the head's place, and how to bring the head back. */
type Folded = { title: string; detail: string; reveal: () => void };
/** A task's own actions, carried by the page's bar instead of a band of their own: ending it as done or cancelled, or a note while it ends. */
type TaskActs = { busy: boolean; finish: () => void; cancel: () => void; /** Which of the two it can take now, and doing it. */ can?: "pause" | "resume"; control: () => void };
/** How far a page scrolls before its head's title row is under the bar: past a channel's 44 pt mark and name, past a task's state row and title. */
const CHANNEL_HEAD = 52;
const TASK_HEAD = 72;
const AT_TASK_END = 24;
type TaskRow = Row | { key: string; head: true } | { key: string; section: true } | { key: string; thinking: true } | { key: string; unanswered: true } | { key: string; activity: true };

/** One channel: its goal (editable), archive, and the tasks and cards that belong to it, newest first. */
/** A channel's head above its conversation: name and purpose together, actions out of the way. The conversation itself is the main chat's. */
function ChannelHeader(props: { channels: Channels; slug: string }) {
  const ch = () => props.channels.list().find((c) => c.slug === props.slug);
  const editing = signal(false);
  const goal = signal("");
  const name = signal("");
  const busy = signal(false);
  const saveGoal = async () => {
    busy.set(true);
    const n = untracked(name).trim(), g = untracked(goal).trim(), c = ch()!;
    const patch = { ...(n && n !== c.name ? { name: n } : {}), ...(g !== c.goal ? { goal: g } : {}) };
    if (!Object.keys(patch).length || (await props.channels.save(props.slug, patch))) editing.set(false);
    busy.set(false);
  };
  return (
    <View testID="channel-page" style={{ paddingTop: 8, paddingBottom: 12 }}>
        <If when={ch()} else={<Skeleton testID="channel-reading" label={L("Loading", "正在读取")} rows={3} />}>
          {/* header: a channel reads like a room, name and purpose together, actions out of the way */}
          <View testID="channel-header" style={{ flexDirection: "row", alignItems: "flex-start", gap: 14, paddingBottom: 8 }}>
            <View style={{ width: 44, height: 44, borderRadius: radius.card, alignItems: "center", justifyContent: "center", backgroundColor: alpha(colors.accent, 0.12) }}>
              <Text style={{ fontSize: textSize.title, fontWeight: "700", color: colors.accent }}>#</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text style={{ flexShrink: 1, fontSize: textSize.title, fontWeight: "700", color: colors.text, numberOfLines: 1 }}>{ch()!.name}</Text>
                <If when={ch()!.status === "archived"}><View testID="channel-archived"><Badge label={L("Archived", "已归档")} variant="warn" /></View></If>
                <If when={ch()!.status === "active" && ch()!.stale}><View testID="channel-stale"><Badge label={L("Quiet 7 days", "7 天无动静")} /></View></If>
              </View>
              <If when={editing()} else={
                <Text testID="channel-goal" style={{ fontSize: textSize.body, lineHeight: 21, color: ch()!.goal ? colors.muted : colors.faint, userSelect: "text" }}>{ch()!.goal || L("No goal yet", "还没有目标")}</Text>
              }>
                <View style={{ gap: 8, paddingTop: 4 }}>
                  <TextField
                    testID="channel-name-input"
                    value={name()}
                    onChange={name.set}
                    onSubmit={() => void saveGoal()}
                    placeholder={L("Channel name", "Channel 名称")}
                  />
                  <TextField
                    testID="channel-goal-input"
                    autoCorrect
                    value={goal()}
                    onChange={goal.set}
                    onSubmit={() => void saveGoal()}
                    placeholder={L("What this channel is for: the team assigns work by it", "这个 channel 是做什么的，团队按它归类工作")}
                  />
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <Button testID="channel-save-goal" variant="primary" label={L("Save", "保存")} disabled={busy()} onPress={() => void saveGoal()} />
                    <Button testID="channel-cancel-goal" variant="ghost" label={L("Cancel", "取消")} onPress={() => editing.set(false)} />
                  </View>
                </View>
              </If>
            </View>
            <View style={{ flexDirection: "row", gap: 4 }}>
              <If when={!editing()}>
                <Button testID="channel-edit-goal" variant="ghost" label={L("Edit", "编辑")} onPress={() => { name.set(ch()!.name); goal.set(ch()!.goal); editing.set(true); }} />
              </If>
              <Button testID="channel-archive" variant="ghost" label={ch()!.status === "archived" ? L("Unarchive", "取消归档") : L("Archive", "归档")}
                onPress={() => void props.channels.save(props.slug, { archived: ch()!.status !== "archived" })} />
            </View>
          </View>
        </If>
    </View>
  );
}

/** The history's status filter: id, label and the dot it shows (backend/cloud/src/tools.ts HISTORY_FILTERS holds the states). */
const HISTORY_FILTER = (): [string, string, IndicatorStatus][] => [
  ["", L("All tasks", "全部任务"), "idle"],
  ["active", L("In progress", "进行中"), "running"],
  ["blocked", L("Needs your decision", "等你决定"), "waiting"],
  ["waiting", L("Queued or waiting", "排队或等待"), "queued"],
  ["done", L("Done", "完成"), "done"],
  ["failed", L("Failed or cancelled", "失败或取消"), "error"],
];
/** The history's order: id and label (backend/cloud/src/tools.ts taskHistory sorts). */
const HISTORY_SORT = (): [string, string][] => [
  ["", L("Recently updated", "最近更新")],
  ["created", L("Recently created", "最近创建")],
];
const historyFilterLabel = (id: string) => HISTORY_FILTER().find((f) => f[0] === id)?.[1] ?? "";

/** The history's order, behind a button beside the search. */
function TaskOrder(props: { sort: string; onSort: (id: string) => void }) {
  return (
    <Menu align="end" offset={6} margin={8} popupStyle={menuBox()} popupStartingStyle={menuEnter()} popupEndingStyle={menuLeave}
      trigger={<View role="button" testID="task-sort" accessibilityLabel={L("Sort by", "排序")} tooltip={touch ? undefined : <Tooltip label={L("Sort by", "排序")} />} hoverStyle={hovered()}
        style={{ width: size.field, height: size.field, alignItems: "center", justifyContent: "center", borderRadius: corner.field, borderCurve: "continuous" }}><Icon name="sliders" size={17} tint={colors.muted} /></View>}>
      <MenuPanel style={{ minWidth: 180 }}>
        <Each of={HISTORY_SORT()}>{(o) => <MenuRow testID={`task-sort-${o()[0] || "updated"}`} label={o()[1]} checked={o()[0] === props.sort} onSelect={() => o()[0] !== props.sort && props.onSort(o()[0])} />}</Each>
      </MenuPanel>
    </Menu>
  );
}

/** What `TaskHistory` shows and how it was asked for: the same page again after a phone is turned (see `content`). */
const createHistory = () => ({
  tasks: signal<TaskInfo[]>([]),
  total: signal<number | null>(null),
  left: signal(0), // how many come after the last one here
  query: signal(""),
  searched: signal(""), // the query the shown results are for
  state: signal(""), // the status filter: "" for every task, else a HISTORY_FILTER id
  sort: signal(""), // the order: "" newest change first, "created" newest task first
  error: signal(""),
  loading: signal(false),
  searching: signal(false), // a first page is on its way (the field's spinner), not a "Load more"
  asked: 0, // the newest request; an older answer that lands late is dropped
  next: false, // the newest request was for the next page
});

/** 全部任务: every task the team has, newest first, a page at a time. */
function TaskHistory(props: { kept: ReturnType<typeof createHistory>; hub: Hub; wide: boolean; /** On screen, and not the tab beside the one that is. */ on: () => boolean; onTask: (id: string) => void }) {
  const kept = props.kept;
  const { tasks, total, left, query, searched, state, sort, error, loading, searching } = kept;
  /** The first page (`reset`), the next one, or (`again`) as many as are shown, as they are now. */
  async function load(reset: boolean, again = false) {
    const mine = ++kept.asked;
    kept.next = !reset;
    loading.set(true);
    let shown = reset ? [] : untracked(tasks);
    const by = untracked(sort);
    const q = reset && !again ? untracked(query).trim() : untracked(searched);
    if (reset) searching.set(!again);
    const ask = (limit: number, from: string) => props.hub.api("GET", `/api/tasks?limit=${Math.min(PAGE_MOST, limit)}&${from}&q=${encodeURIComponent(q)}&state=${untracked(state)}&sort=${by}`);
    // the next page goes by the last task here, and brings what has changed since; an older server goes by `offset`
    let r = await ask(again ? Math.max(HISTORY_PAGE, untracked(tasks).length) : HISTORY_PAGE, `offset=${shown.length}${shown.length ? `&after=${encodeURIComponent(taskCursor(shown.at(-1)!, by))}&newer=${encodeURIComponent(taskCursor(shown[0]!, by))}` : ""}`);
    if (mine !== kept.asked) return;
    let newer = (r.data.newer as TaskInfo[] | undefined) ?? [], page = (r.data.tasks as TaskInfo[] | undefined) ?? [];
    if (r.ok && shown.length && !r.data.newer && (Number(r.data.total) !== untracked(total) || page.some((t) => shown.some((s) => s.id === t.id)))) {
      // by position, and the list has moved since: what moved is at its top
      const all = shown.length + HISTORY_PAGE;
      r = await ask(all, "offset=0");
      if (mine !== kept.asked) return;
      newer = (r.data.tasks as TaskInfo[] | undefined) ?? [];
      if (r.ok && all <= PAGE_MOST) shown = page = [];
    }
    loading.set(false);
    searching.set(false);
    if (!r.ok) { error.set(r.status ? L(`Couldn’t load (${r.status})`, `读取失败（${r.status}）`) : L("Can’t reach the server", "连不上服务器")); return; }
    error.set("");
    if (reset) searched.set(q); // with its answer: until then the tasks here are narrowed by what is typed
    const ids = new Set<string>(), now = [...newer, ...shown, ...page].filter((t) => !ids.has(t.id) && !!ids.add(t.id));
    tasks.set(now);
    total.set(Number(r.data.total ?? 0));
    left.set(typeof r.data.left === "number" ? r.data.left : Math.max(0, Number(r.data.total ?? 0) - now.length));
  }
  /** What a task at work is at comes with the status, not with the history. */
  const running = (t: TaskInfo) => (now(t) === "active" ? props.hub.status()?.active.find((a) => a.id === t.id) ?? null : null);
  const doing = (t: TaskInfo) => t.activity?.plan?.find((p) => p.state === "active")?.text ?? activityLine(t.activity)?.text ?? "";
  /** Its state now: one ended from its row says so without the list being read again. */
  const now = (t: TaskInfo) => taskState(t.id) ?? t.state;
  /** What a card keeps free towards its neighbour: a line has room of its own above and below its words, a card has none. */
  const room = (next?: TaskInfo) => (!next ? 4 : running(next) ? 5 : 10);
  /** What is typed narrows the tasks already here, by what the server looks at too; Return asks it for every task. */
  const typed = () => (query().trim() === searched() ? "" : query().trim());
  const listed = computed(() => { const q = typed().toLowerCase(); return q ? tasks().filter((t) => `${t.id} ${t.title} ${t.agent ?? ""}`.toLowerCase().includes(q)) : tasks(); });
  // a phone keeps its tabs: each time this one comes up, it reads the tasks once, as a page opened anew does
  const on = computed(() => props.on()), first = firstRead(() => total() === null && !error());
  let read = untracked(total) !== null;
  let carried = !untracked(error) && (read || untracked(loading)); // over a turn of the phone: the tasks just shown, or on their way: nothing to read
  effect(() => {
    if (!on()) return;
    if (carried) { carried = false; return; }
    const again = read;
    read = true;
    untracked(() => void load(true, again));
  });
  return (
    <Scroll testID="task-history" fadingEdgeLength={LIST_FADE} style={{ flex: 1 }}>
      <View style={{ width: "100%", maxWidth: size.column, alignSelf: "center", gap: 12, paddingHorizontal: props.wide ? 32 : 16, paddingVertical: 20 }}>
        {/* typing narrows what is here; the server is asked on Return only: each search reads every task on it */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <SearchField
          style={{ flex: 1 }}
          testID="task-search"
          value={query()}
          onChange={query.set}
          onSubmit={() => void load(true)}
          onClear={() => { query.set(""); if (searched()) void load(true); }}
          placeholder={L("Search by ID, title or member", "搜索编号、标题或成员")}
          clearLabel={L("Clear search", "清除搜索")}
          loading={searching()}
          hint={query().trim() !== searched()}
        />
          <TaskOrder sort={sort()} onSort={(v) => { sort.set(v); void load(true); }} />
        </View>
        <Segmented<string> testID="task-filters" bleed={props.wide ? 32 : 16} accessibilityLabel={L("Filter tasks", "筛选任务")} value={state()} onChange={(v) => { state.set(v); void load(true); }}
          options={HISTORY_FILTER().map((f) => ({ value: f[0], label: f[0] ? f[1] : L("All", "全部"), testID: `task-filter-${f[0] || "all"}` }))} />
        <If when={error()}><LoadError testID="task-history-error" text={error()} loading={loading()} onRetry={() => void load(!kept.next, true)} /></If>
        <If when={typed() && total() !== null}>
          <Text testID="task-search-here" style={{ fontSize: textSize.note, lineHeight: 18, color: colors.faint }}>
            {listed().length
              ? L(`${listed().length} of the ${tasks().length} tasks shown here. ${touch ? "Search" : "Return"} looks through all of them.`, `已读到的 ${tasks().length} 个里有 ${listed().length} 个，${touch ? "点键盘上的“搜索”" : "按回车"}查全部`)
              : L(`None of the ${tasks().length} tasks shown here. ${touch ? "Search" : "Return"} looks through all of them.`, `已读到的 ${tasks().length} 个里没有，${touch ? "点键盘上的“搜索”" : "按回车"}查全部`)}
          </Text>
        </If>
        {/* what was asked for, not what stands in the search field by now */}
        <If when={!typed() && state() && !searched() && total() !== null && !error()}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text testID="task-filter-count" style={{ fontSize: textSize.note, color: colors.faint }}>
              {total() === 0 ? L(`No ${historyFilterLabel(state()).toLowerCase()} tasks`, `没有${historyFilterLabel(state())}的任务`) : L(`${total()} ${historyFilterLabel(state()).toLowerCase()}`, `${total()} 个${historyFilterLabel(state())}`)}
            </Text>
          </View>
        </If>
        <If when={!typed() && searched() && total() !== null && !error()}>
          <Text style={{ fontSize: textSize.note, color: colors.faint }}>
            {total() === 0
              ? L(`No tasks match “${searched()}”`, `没有与“${searched()}”匹配的任务`)
              : L(`${total()} ${total() === 1 ? "task matches" : "tasks match"} “${searched()}”`, `${total()} 个任务与“${searched()}”匹配`)}
          </Text>
        </If>
        <If when={!typed() && !searched() && !state() && total() === 0 && !loading()}><Empty testID="tasks-empty" icon="layers" text={L("No tasks yet", "还没有任务")} detail={L("What you ask the team for is listed here.", "你交给团队的事会列在这里。")} /></If>
        <View style={{ gap: 12 }}>
        <If when={first.places() && (loading() || total() !== null)}><View style={{ marginTop: 8, ...first.left() }}><Skeleton testID="tasks-reading" label={L("Loading", "正在读取")} rows={8} /></View></If>
        <If when={listed().length}><View style={{ gap: 12, opacity: first.content }}>
        <Each of={groupByDay(listed(), (t) => t.updated ?? "", 1)} key={(g) => g.key}>
          {(g) => (
        <View>
          <View style={{ marginTop: 8 }}><PartHead tight text={dayRangeLabel(g().newest, g().oldest)} /></View>
          <Each of={g().items} key={(t) => t.id}>
            {(t, i) => (
              <ListRow
                testID="task-row"
                title={`${t().id} ${t().title}`}
                onPress={() => props.onTask(t().id)}
                menu={taskMenu(props.hub, t().id, t().state)}
                menuOff={!canEnd(now(t()))}
                style={running(t()) ? { ...taskCardBox(), marginTop: room(g().items[i() - 1]), marginBottom: room(g().items[i() + 1]) } : undefined}
              >
                <If when={running(t())} else={<TaskLine state={now(t())} title={t().title} note={t().summary} time={t().updated ? (g().newest === g().oldest ? timeOf : clock)(t().updated!) : ""} />}>
                  {(r) => <TaskCard title={t().title} time={since(r().started)} plan={r().activity?.plan} note={[displayName(r().agent), doing(r())].filter(Boolean).join(L(", ", "，"))} />}
                </If>
              </ListRow>
            )}
          </Each>
        </View>
          )}
        </Each>
        <If when={!typed() && total() !== null && left() > 0}>
          <View style={{ alignSelf: "flex-start" }}>
            <Button testID="task-more" label={loading() ? L("Loading…", "读取中…") : L(`Load more (${left()} left)`, `加载更多（还有 ${left()} 个）`)} variant="secondary" disabled={loading()} onPress={() => void load(false)} />
          </View>
        </If>
        </View></If>
        </View>
      </View>
    </Scroll>
  );
}

/** The words around the first match, on one line. */
function excerpt(text: string, words: string[]): string {
  const flat = text.replace(/```[\w-]*|^\s*(?:#{1,6}|>+)\s+|\*\*|`/gm, " ").replace(/\s+/g, " ").trim(), low = flat.toLowerCase();
  const at = Math.min(...words.map((w) => low.indexOf(w)).filter((i) => i >= 0), flat.length);
  const from = at === flat.length ? 0 : Math.max(0, at - 36);
  return `${from ? "…" : ""}${flat.slice(from, from + 160)}${flat.length > from + 160 ? "…" : ""}`;
}

/** Search what was said: the server looks back step by step, newest first, and the owner decides how far. */
function ChatSearch(props: { hub: Hub; wide: boolean; here: (id: string) => boolean; onShow: (id: string) => void; onTask: (id: string) => void }) {
  const query = signal(""), searched = signal(""), error = signal("");
  const found = signal<HubEvent[]>([]), next = signal<string | null>(null), back = signal(""), loading = signal(false);
  const open = signal<ReadonlySet<string>>(new Set());
  let asked = 0;
  async function load(reset: boolean) {
    const q = reset ? untracked(query).trim() : untracked(searched), mine = ++asked;
    if (reset) { searched.set(q); found.set([]); next.set(null); back.set(""); open.set(new Set()); }
    error.set("");
    if (!q) return loading.set(false);
    loading.set(true);
    const r = await props.hub.api("GET", `/api/feed/search?q=${encodeURIComponent(q)}${reset ? "" : `&before=${encodeURIComponent(untracked(next) ?? "")}`}`);
    if (mine !== asked) return;
    loading.set(false);
    if (!r.ok) return error.set(r.status === 404 ? L("The server runs an older Zeno. Update it in Settings, Version, to search.", "服务器上的 Zeno 版本较旧，在 设置 的 版本 里更新后才能搜索。") : r.status ? L(`Couldn’t search (${r.status})`, `搜索失败（${r.status}）`) : L("Can’t reach the server", "连不上服务器"));
    found.update((list) => [...list, ...((r.data.events as HubEvent[] | undefined) ?? [])]);
    next.set((r.data.next as string | null | undefined) ?? null);
    if (typeof r.data.back === "string") back.set(r.data.back);
  }
  const since = () => (back() ? dayLabel(dayKey(back())) : "");
  const toggle = (id: string) => open.update((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  return (
    <Scroll testID="chat-search" fadingEdgeLength={LIST_FADE} style={{ flex: 1 }}>
      <View style={{ width: "100%", maxWidth: size.column, alignSelf: "center", gap: 12, paddingHorizontal: props.wide ? 32 : 16, paddingTop: 20, paddingBottom: footRoom(20) }}>
        {/* on Return, not on every keystroke: each step reads up to a thousand messages on the server */}
        <SearchField autoFocus testID="chat-search-field" value={query()} onChange={query.set} onSubmit={() => void load(true)} onClear={() => { query.set(""); void load(true); }}
          placeholder={L("Search what was said", "搜索说过的话")} clearLabel={L("Clear search", "清除搜索")} loading={loading()} hint={query().trim() !== searched()} />
        <If when={error()}><Text testID="chat-search-error" style={{ fontSize: textSize.note, color: colors.danger }}>{error()}</Text></If>
        <If when={!searched() && !error()}><Text testID="chat-search-about" style={{ fontSize: textSize.note, color: colors.faint }}>{L("Finds what you and the team said, in the chat and about tasks.", "能搜你和团队在会话和任务里说过的话。")}</Text></If>
        <Each of={found()} key={(e) => e.id}>
          {(e) => {
            const shown = () => open().has(e().id), task = () => (/^T-[A-Z]?\d{4,}$/.test(e().ref ?? "") ? e().ref! : "");
            return (
              <View testID="chat-hit" style={{ gap: 8, paddingHorizontal: 10, paddingVertical: 10, marginHorizontal: -10, borderRadius: corner.control }}>
                <View role="button" testID={`chat-hit-${e().id}`} accessibilityState={{ expanded: shown() }} onPress={() => toggle(e().id)} hoverStyle={{ opacity: 0.8 }} style={{ flexDirection: "row", gap: 10, cursor: "pointer" }}>
                  <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                    <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
                      <Text style={{ flex: 1, minWidth: 0, fontSize: textSize.note, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{e().from === "owner" ? L("You", "你") : displayName(e().from)}</Text>
                      <Text style={{ fontSize: textSize.small, color: colors.faint, fontVariant: ["tabular-nums"] }}>{clock(e().ts)}</Text>
                    </View>
                    <If when={!shown()}><Text style={{ fontSize: textSize.note, lineHeight: 20, color: colors.muted, numberOfLines: 2 }}>{excerpt(e().text, searchWords(searched())) || (e().attachments ?? []).map(attachmentName).join(L(", ", "，"))}</Text></If>
                  </View>
                </View>
                <If when={shown()}>
                  {/* only to read: an old card takes no answer from here */}
                  <View testID={`chat-full-${e().id}`} style={{ gap: 10 }}>
                    <Text style={{ userSelect: "text", fontSize: textSize.body, lineHeight: 22, color: colors.text }}>{e().text}</Text>
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <If when={props.here(e().id)}><Button size="sm" variant="secondary" label={L("Show in the chat", "在会话中查看")} onPress={() => props.onShow(e().id)} testID={`chat-show-${e().id}`} /></If>
                      <If when={task()}><Button size="sm" variant="secondary" label={L("Open the task", "打开任务")} onPress={() => props.onTask(task())} testID={`chat-task-${e().id}`} /></If>
                    </View>
                  </View>
                </If>
              </View>
            );
          }}
        </Each>
        <If when={searched() && !loading() && !error()}>
          <Text testID="chat-search-reach" style={{ fontSize: textSize.note, color: colors.faint }}>
            {next() ? (found().length ? L(`Searched back to ${since()}`, `已经找到 ${since()}`) : L(`Nothing since ${since()}`, `${since()} 以来没有找到`))
              : found().length ? L("That is all of it", "全部找完了") : L(`Nobody said “${searched()}”`, `没有找到“${searched()}”`)}
          </Text>
        </If>
        <If when={next()}>
          <View style={{ alignSelf: "flex-start" }}><Button testID="chat-search-more" size="sm" variant="secondary" label={L("Look further back", "继续往前找")} loading={loading()} disabled={loading()} onPress={() => void load(false)} /></View>
        </If>
      </View>
    </Scroll>
  );
}

/** Files attached to a message being written (pasted, dropped, picked); one set per composer. */
function createAttachments() {
  const list = signal<Attachment[]>([]);
  const note = signal<string | null>(null);
  let seq = 0;
  function attach(file: Blob, name: string, fromPicker = false) {
    // a Markdown or text file goes with the message as a document, like a long paste
    const doc = fromPicker ? null : textDocName(file.type, name);
    if (doc && !imageType(file.type, name)) return attachDoc(file, doc);
    // the photo picker only returns images, but phones often give them no type or extension; the server reads the bytes
    const type = imageType(file.type, name) ?? (fromPicker ? "image/jpeg" : null);
    const problem = attachProblem(name || L("The image", "图片"), file.size, list().length);
    if (problem) return note.set(problem);
    note.set(null);
    if (!type) return void list.update((a) => [...a, { id: `a${++seq}`, name, type: file.type || "application/octet-stream", size: file.size, file, preview: `${URL.createObjectURL(file)}#${encodeURIComponent(name)}` }]);
    const typed = file.type === type ? file : new Blob([file], { type: type! });
    const preview = URL.createObjectURL(typed);
    list.update((a) => [...a, { id: `a${++seq}`, name: name || `image-${seq}.png`, type: type!, size: file.size, file: typed, preview }]);
  }
  function unattach(id: string) {
    const a = list().find((x) => x.id === id);
    if (a) URL.revokeObjectURL(a.preview.replace(/#.*$/, ""));
    list.update((l) => l.filter((x) => x.id !== id));
    note.set(null);
  }
  /** Local files (`file:` URLs from a drop or a file manager's copy). */
  async function attachUris(uris: string[]) {
    for (const u of uris) {
      const path = filePath(u);
      const name = path.split(/[\\/]/).pop() ?? "file";
      try {
        const bytes = await fs.readFile(path);
        attach(new Blob([bytes as Uint8Array<ArrayBuffer>]), name);
      } catch {
        note.set(L(`Can’t read ${name} (a folder can’t be sent)`, `读不到 ${name}（文件夹不能直接发）`));
      }
    }
  }
  /** A long paste, kept as a Markdown file that goes with the message (read in the reader, not dumped into the box). */
  function attachText(text: string) {
    attachDoc(new Blob([text]), `pasted-${seq + 1}.md`);
  }
  /** A Markdown document that goes with the message: a long paste or a pasted/dropped text file. */
  function attachDoc(content: Blob, name: string) {
    const file = new Blob([content], { type: "text/markdown" });
    const problem = attachProblem(name, file.size, list().length);
    if (problem) return note.set(problem);
    note.set(null);
    ++seq;
    // the name rides on the preview URL so the sent message shows it as a document right away
    list.update((a) => [...a, { id: `a${seq}`, name, type: "text/markdown", size: file.size, file, preview: `${URL.createObjectURL(file)}#${encodeURIComponent(name)}` }]);
  }
  /** What a composer does with a paste (it takes pastes as reports): files attach, long text becomes a file, the rest goes in at the caret. */
  function paste(e: { text: string; files: File[]; uris: string[] }, value: string, sel: { start: number; end: number } | null, put: (value: string, at: number) => void) {
    for (const f of e.files) attach(f, f.name);
    if (e.uris.length) void attachUris(e.uris);
    if (!e.text || e.files.length || e.uris.length) return;
    if (pasteAsFile(e.text)) return attachText(e.text);
    const r = insertText(value, e.text, sel);
    put(r.value, r.at);
  }
  /** The system's file picker: any type, images too. */
  async function pick() {
    try {
      // a file over the limit comes with its size and no bytes: say which one
      for (const p of await Picker.pickFiles({ multiple: true, maxSize: ATTACH_MAX_BYTES })) {
        if (p.file) attach(p.file, p.name);
        else note.set(attachProblem(p.name, p.size, list().length));
      }
    } catch {
      note.set(L("Can’t pick files on this device", "这台设备上不能选择文件"));
    }
  }
  async function pickPhotos() {
    try {
      for (const p of await Picker.pickImages({ multiple: true, limit: ATTACH_MAX_COUNT })) attach(p.file, p.file.name, true);
    } catch {
      note.set(L("Can’t pick images on this device", "这台设备上不能选择图片"));
    }
  }
  return { list, note, attach, unattach, attachUris, attachText, paste, pick, pickPhotos };
}

/** What the owner can do about a task, under its title: pause and go on, run it again, or change who does it and how. */
function TaskControls(props: { hub: Hub; settings: Settings; task: TaskInfo; onNote: (text: string, bad?: boolean) => void; /** Done and Cancel in words, while the talk is beside the page; else the head they are in scrolls away, and the bar has them. */ end?: Pick<TaskActs, "busy" | "finish" | "cancel"> | null }) {
  const t = () => props.task, state = () => t().state ?? "";
  const busy = signal("");
  const open = signal(false);
  const change = signal<Ask>({});
  const priority = signal("");
  // it is done once the task's state moves on; a primary that never takes it up must not lock the buttons
  let release: ReturnType<typeof setTimeout> | undefined;
  let was = untracked(state);
  effect(() => {
    const now = state();
    untracked(() => { busy.set(""); clearTimeout(release); if (now !== was) { was = now; props.onNote(""); } }); // "Pausing…" is over
  });
  cleanup(() => clearTimeout(release));
  /** A task running on a machine other than the primary stops with that machine's next sync. */
  const away = () => state() === "active" && !!t().host && !(props.hub.status()?.hosts ?? []).find((h) => h.host === t().host)?.primary;
  async function act(name: string, body: Record<string, unknown>, said: string) {
    if (untracked(busy)) return false;
    busy.set(name);
    clearTimeout(release);
    release = setTimeout(() => busy.set(""), 120_000);
    const r = await props.hub.api("POST", "/api/tasks/act", { ...body, id: t().id });
    if (r.ok) props.onNote(said + (away() ? L(` It runs on ${t().host}, so this can take a minute or two.`, `它在 ${t().host} 上运行，可能要等一两分钟。`) : ""));
    else { busy.set(""); props.onNote(r.status ? L(`That did not work: ${String(r.data.error ?? r.status)}`, `没有成功：${String(r.data.error ?? r.status)}`) : L("Can’t reach the server. Try again.", "连不上服务器，请重试。"), true); }
    return r.ok;
  }
  const control = (action: string, said: string) => void act(action, { tool: "control_task", action }, said);
  const ended = () => ["failed", "cancelled", "rejected", "done"].includes(state());
  const queued = () => ["inbox", "nohost", "waiting", "parked"].includes(state());
  const changed = () => Object.keys(change()).length > 0;
  async function apply() {
    const who = untracked(change), p = untracked(priority), again = untracked(ended);
    // an ended task is queued again first, then goes to whom it was given
    if (again && !(await act("retry", { tool: "control_task", action: "retry" }, L("It runs again.", "已重新开始。")))) return;
    busy.set("");
    if (p && p !== (t().priority ?? "normal") && !(await act("change", { tool: "set_priority", priority: p }, L("Priority changed.", "优先级已改。")))) return;
    if (p) busy.set("");
    if (Object.keys(who).length && !(await act("change", { tool: "reassign_task", ...who }, L("Changed. It goes on from where it got to.", "已更改，会接着已完成的部分继续。")))) return;
    if (!untracked(ended) && !untracked(queued)) { /* its state moves on by itself */ } else busy.set("");
    change.set({}); priority.set(""); open.set(false);
  }
  const PRIORITY = () => [{ id: "urgent", label: L("Urgent", "紧急") }, { id: "high", label: L("High", "高") }, { id: "normal", label: L("Normal", "普通") }, { id: "low", label: L("Low", "低") }];
  /** A task that waits for the owner goes on with their decision, not with a button here. */
  const own = () => state() !== "blocked" && state() !== "proposed" && !!state();
  return (
    <If when={own() || props.end}>
      <View testID="task-controls" style={{ gap: 10 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <If when={state() === "active" || queued()}>
            <Button testID="task-pause" icon="pause" label={busy() === "pause" ? L("Pausing…", "正在暂停…") : L("Pause", "暂停")} disabled={!!busy()} onPress={() => control("pause", L("Pausing: what is done so far is kept.", "正在暂停，已完成的部分会保留。"))} />
          </If>
          <If when={state() === "paused"}>
            <Button testID="task-resume" variant="primary" icon="play" label={L("Go on", "继续")} disabled={!!busy()} onPress={() => control("resume", L("It goes on from where it got to.", "会接着已完成的部分继续。"))} />
          </If>
          <If when={ended()}>
            <Button testID="task-retry" variant={state() === "failed" ? "primary" : undefined} icon="replace" label={state() === "done" ? L("Do it again", "再做一次") : L("Try again", "重试")} disabled={!!busy()} onPress={() => control("retry", L("It runs again.", "已重新开始。"))} />
          </If>
          <If when={own()}>
          <Button testID="task-change" icon="sliders" label={ended() ? L("Try another way", "换个方式重试") : L("Change who or how", "换人或换模型")} checked={undefined} disabled={!!busy()}
            onPress={() => { if (!untracked(props.settings.view)) props.settings.load(); open.update((v) => !v); }} />
          </If>
          <If when={props.end}>{(a) => (
            <If when={!a().busy} else={<Text style={{ fontSize: textSize.note, color: colors.muted, paddingHorizontal: 6 }}>{L("Working…", "处理中…")}</Text>}>
              <Button testID="finish-task" icon="check" label={L("Mark as done", "标记完成")} onPress={() => a().finish()} />
              <Button testID="cancel-task" variant="danger" label={L("Cancel task", "取消任务")} onPress={() => a().cancel()} />
            </If>
          )}</If>
        </View>
        <If when={open()}>
          <View testID="task-choices" style={{ borderRadius: radius.inset, borderCurve: "continuous", backgroundColor: alpha(colors.text, 0.04), overflow: "hidden" }}>
            <RunChoices settings={props.settings} hub={props.hub} testID="change" value={change()} keep onChange={(v) => change.set(v)} />
            <If when={queued()}>
              <SettingsRow label={L("Priority", "优先级")} control={<Dropdown testID="change-priority" label={L("Priority", "优先级")} options={PRIORITY().map((o) => ({ ...o, testID: `change-priority-${o.id}` }))}
                selected={priority() || (t().priority ?? "normal")} value={PRIORITY().find((o) => o.id === (priority() || (t().priority ?? "normal")))?.label ?? ""} onPick={(id) => priority.set(id)} />} />
            </If>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: touch ? 16 : 12, paddingVertical: 8 }}>
              <Text style={{ flex: 1, fontSize: textSize.small, lineHeight: 17, color: colors.muted }}>{state() === "active" ? L("It stops where it is and goes on with the change. Work not pushed yet stays on its computer.", "会先停下，再按新的设置接着做。换电脑时，还没推送的改动会留在原来那台上。") : ""}</Text>
              <Button testID="change-apply" size="sm" pill variant="primary" label={ended() ? L("Try again", "重试") : L("Apply", "应用")} disabled={!!busy() || (!changed() && !priority())} onPress={() => void apply()} />
            </View>
          </View>
        </If>
      </View>
    </If>
  );
}

/** Above a composer that holds an agreed step: sending starts the work. */
function ActHint(props: { onCancel: () => void }) {
  return (
    <View testID="act-hint" style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 24, paddingHorizontal: 4 }}>
      <Text style={{ flexShrink: 1, fontSize: textSize.note, color: colors.muted }}>{L("Sending starts the work. Edit it first if you like.", "发出去就开始做，可以先改。")}</Text>
      <Button testID="act-cancel" size="sm" variant="ghost" label={L("Cancel", "取消")} onPress={props.onCancel} />
    </View>
  );
}

function TaskDetail(props: { hub: Hub; settings: Settings; id: string; wide: boolean; beside: () => boolean; onTalk: (talk: SideTalk | null) => void; onAccounts: () => void; onFold?: (folded: Folded | null) => void; onActions?: (acts: TaskActs | null) => void }) {
  // a task past the status snapshot's newest few is read on its own
  const older = signal<(TaskInfo & { decisions?: string[]; events?: HubEvent[] }) | null>(null);
  const missing = signal(false);
  const t = () => {
    const s = props.hub.status();
    return [...(s?.active ?? []), ...(s?.recent ?? [])].find((x) => x.id === props.id) ?? older() ?? undefined;
  };
  // always read: the page shows the task's whole conversation, and the app only holds the newest events
  const unread = signal(""); // why it could not be read; gone for good is `missing`
  async function load() {
    unread.set("");
    const r = await props.hub.api("GET", `/api/tasks/get?id=${encodeURIComponent(props.id)}`);
    if (r.ok) older.set(r.data as TaskInfo);
    else if (r.status === 404) missing.set(true);
    else unread.set(r.status ? L(`Couldn’t load (${r.status})`, `读取失败（${r.status}）`) : L("Can’t reach the server", "连不上服务器"));
  }
  void load();
  const cancellable = () => canEnd(t()?.state);
  // it ended: talked to again, it can be ended again
  effect(() => { if (t() && !cancellable()) untracked(() => taskEnded(props.id)); });
  const cancel = () => endTask(props.hub, props.id, false, t()?.state === "active");
  // the owner already finished it himself (merged by hand, …): end it as done, not cancelled
  const finish = () => endTask(props.hub, props.id, true, t()?.state === "active");
  // the task is its own conversation: what the owner and the team said about it, and a box to keep talking
  const saying = signal<HubEvent[]>([]);
  const talk = computed(() => {
    const refs = new Set([props.id, ...(older()?.decisions ?? []), ...(t()?.decision ? [t()!.decision!] : [])]);
    const here = merge(older()?.events ?? [], props.hub.events()), arrived = new Set(here.map((e) => e.client_id));
    return merge(here, saying().filter((e) => !arrived.has(e.id))).filter((e) => !!e.ref && refs.has(e.ref) && (e.thread || e.withdrawn || !(isHub(e.from) && e.kind === "system")));
  });
  /** The live feed with this task's older messages: where its cards' answers are looked up. */
  const heard = computed(() => merge(props.hub.events(), talk()));
  /** What the task produced: the reports and files the team attached to it, newest first, each name once: a rewritten report is uploaded anew and only its newest copy lists (images stay in
   *  the conversation). The head lists them so a finished task's result is one press away, not a scroll down. */
  const outputs = computed(() => {
    const seen = new Set<string>(), out: string[] = [];
    for (const e of [...talk()].reverse()) {
      if (e.from === "owner") continue;
      for (const p of [...(e.attachments ?? [])].reverse()) if (!isImage(p) && !isVideo(p) && !seen.has(attachmentName(p))) { seen.add(attachmentName(p)); out.push(p); }
    }
    return out;
  });
  /** Its pull requests: what it reported, and the open ones that name it (by their branch, before its first result). */
  const prIds = computed(() => [...new Set([...(older()?.prs ?? []), ...(t()?.prs ?? []),
    ...props.hub.prs().items.filter((p) => p.linkedTasks?.some((x) => x.id === props.id)).map((p) => p.id.toLowerCase())])]);
  /** Its runs: as read when the page opened, or as the status has them once a later one is there. Each has the last few only, so their number does not tell. */
  const runs = () => { const read = older()?.runs ?? [], now = t()?.runs ?? [], ended = (l: typeof now) => Date.parse(l.at(-1)?.ts ?? "") || 0; return ended(now) > ended(read) ? now : read; };
  const conversation = computed(() => taskConversation({ ...older(), ...t(), id: props.id, title: t()?.title ?? "", agent: t()?.agent ?? "", request: older()?.request ?? t()?.request, runs: runs() }, talk()));
  /** The questions this task put to the owner, oldest first, each with its answer (or that it still waits), and the last run's
   *  result: the head sums up what was decided and where it ended, so the owner need not read the whole conversation. */
  const decisions = computed(() => {
    const seen = new Set<string>(), all = conversation(), feed = heard(), out: { ref: string; ts: string; question: string; answer: string | null; ignored: boolean }[] = [];
    for (const e of all) {
      if (e.act) { out.push({ ref: "", ts: e.ts, question: firstLine(e.text), answer: L("Agreed in discussion", "讨论后定下"), ignored: false }); continue; }
      if (!isAsk(e) || seen.has(e.ref!)) continue;
      seen.add(e.ref!);
      const a = answerOf(feed, e.ref!);
      if (a === null && withdrawalOf(feed, e.ref!)) { out.push({ ref: e.ref!, ts: e.ts, question: askLine(e.text) || e.ref!, answer: L("Withdrawn", "已撤回"), ignored: true }); continue; }
      const opt = a && a !== IGNORE ? optionText(e, a.split(/[\s,，]/)[0]) : "";
      out.push({ ref: e.ref!, ts: e.ts, question: askLine(e.text) || e.ref!, answer: a === null ? null : a === IGNORE ? L("Ignored", "忽略") : opt && opt !== choiceLabel(a) ? opt : answerText(`${e.ref} ${a}`), ignored: a === IGNORE });
    }
    return out;
  });
  const lastRun = computed(() => { const x = runs().at(-1); return x && t()?.state !== "active" && x.summary ? x : null; });
  const timeline = computed(() => rows(conversation()));
  const latest = computed(() => lastReply(conversation()));
  /** Cards answered here whose answer is on its way: they take no second press. */
  const answering = signal<ReadonlyMap<string, Outgoing>>(new Map());
  const settled = computed(() => new Set([...answeredIds(heard(), props.hub.status()?.decisions), ...answering().keys()]));
  /** The same answer pressed again keeps its id: one whose reply was lost counts once. */
  const answerIds = new Map<string, string>();
  function answer(ref: string, choice: string) {
    if (untracked(settled).has(ref)) return;
    const text = `${ref} ${choice}`, id = answerIds.get(text) ?? `local:${crypto.randomUUID()}`;
    answerIds.set(text, id);
    answering.update((m) => new Map(m).set(ref, { id, ts: new Date().toISOString(), text, ref, files: [], state: "sending", card: { ref, choice } }));
    props.hub.send(text, ref, [], true, id)
      .catch((err) => note.set(String((err as Error)?.message ?? err)))
      .finally(() => answering.update((m) => { const next = new Map(m); next.delete(ref); return next; }));
  }
  // kept outside of the page: leaving it loses neither the words nor what could not be sent
  const drafts = props.hub.drafts, text = computed(() => drafts.of(props.id)?.text ?? "");
  const setText = (v: string) => drafts.set(props.id, v);
  let left = false;
  cleanup(() => { left = true; });
  // an answer still to come, looked at again when it would be overdue
  const clockTick = signal(0);
  const waitingFor = computed(() => { clockTick(); return awaitingAnswer(conversation(), Date.now(), props.id, heard(), props.hub.status()?.hub?.seen); });
  effect(() => {
    const e = waitingFor();
    if (!e) return;
    const t = setTimeout(() => clockTick.update((n) => n + 1), Math.max(0, Date.parse(e.ts) + ANSWER_MS - Date.now()) + 50);
    cleanup(() => clearTimeout(t));
  });
  const lost = computed(() => { clockTick(); return unanswered(conversation(), Date.now(), props.id, heard(), props.hub.status()?.hub?.seen); });
  const waiting = (): TaskRow[] => (waitingFor() ? [{ key: "thinking", thinking: true }] : lost() && !lost()!.told ? [{ key: `unanswered:${lost()!.event.id}`, unanswered: true }] : []);
  /** Sends the message that could not be handled once more. Not an agreed step, which may have got through before it failed, and
   *  not one with files, which only the owner can attach again. */
  const again = () => { const e = lost()?.told && lost()!.event; return e && !e.act && !e.attachments?.length ? () => void deliver(e.text, [], false, againId(e.id), true) : undefined; };
  /** Pressed again after a lost reply it counts once, as an answer does. */
  const againId = (of: string) => { const text = `again ${of}`, id = answerIds.get(text) ?? `local:${crypto.randomUUID()}`; answerIds.set(text, id); return id; };
  const proposal = computed(() => openProposal(conversation(), props.id)?.id);
  let taskComposer: InputRef | undefined;
  const typedText = endsComposing(text, () => taskComposer);
  /** The box holds an agreed step: sent, it is done rather than discussed. */
  const acting = computed(() => !!drafts.of(props.id)?.act);
  let wantsCaret = false;
  const confirmAct = (what: string) => {
    drafts.step(props.id, what);
    hint.set("");
    wantsCaret = true;
    taskComposer?.focus();
  };
  effect(() => {
    const d = discussing();
    if (d?.id !== props.id) return;
    untracked(() => {
      discussing.set(null);
      wantsCaret = true;
      if (d.act) confirmAct(d.act);
      else taskComposer?.focus();
    });
  });
  let taskCaret: { start: number; end: number } | null = null;
  const note = signal("");
  const hint = signal("");
  // images pasted or dropped on the box go with the message, as in the main chat
  const files = drafts.files(props.id);
  async function say() {
    const v = text().trim();
    const sent = files.list(), act = acting();
    if (!v && !sent.length) return;
    const { id } = drafts.leaving(props.id, v, act, sent);
    files.note.set(null);
    files.list.set([]);
    setText(""); // after the files: what waited beside a step comes back with its own
    await deliver(v, sent, act, id);
  }
  /** Says `v` here. `again`: not from the box, which keeps what is in it. */
  async function deliver(v: string, sent: Attachment[], act: boolean, id: string, again = false) {
    // reads as sent at once; only a failure brings the words back to the box, with the reason
    saying.update((l) => [...l, { id, ts: sentAt(untracked(conversation)), from: "owner", kind: "owner", ref: props.id, thread: true, ...(act ? { act } : {}), text: v, ...(sent.length ? { attachments: sent.map((f) => f.preview) } : {}) }]);
    hint.set("");
    note.set("");
    // what the owner just said is at the end of the page: go there, as the main chat does
    setTimeout(() => page?.scrollToEnd({ animated: !reduceMotion() }), 40);
    try {
      const now = untracked(() => t()?.state === "active" && atOnce());
      await props.hub.send(v, props.id, sent, true, id, undefined, { ...(now ? { now } : {}), ...(act ? { act } : {}) });
    } catch (e) {
      if (!again) drafts.giveBack(props.id, { id, text: v, act, files: sent });
      if (left && !again) { const title = untracked(t)?.title ?? props.id; props.settings.toast.show(L(`Couldn’t send what you said about “${title}”. It is still in that task’s box.`, `你在「${title}」里说的话没发出去，还在那个任务的输入框里。`), "danger"); }
      note.set(String((e as Error)?.message ?? e));
    }
    saying.update((l) => l.filter((x) => x.id !== id));
  }
  /** To a running task: it stops its current step to hear this, or reads it once the run ends. */
  const atOnce = signal(true);
  const composerHeight = signal(0);
  const taskFocused = signal(false);
  const showActivity = signal(false);
  const stateLabel = () => (t()!.state === "nohost" ? L(`Waiting for ${needsLabel(t()!.needs)}`, `等 ${needsLabel(t()!.needs)}`) : taskStates()[t()!.state ?? ""]?.[0] ?? t()!.state ?? "");
  // Once the title has scrolled under the page's bar, the bar carries it; back at the top, the head shows it again.
  let page: ListRef | undefined;
  const headPassed = signal(false);
  // Following the end, as the main chat does: the whole conversation arrives after the page opens.
  const atEnd = signal(true);
  const foldTitle = computed(() => (headPassed() && t() ? t()!.title : null));
  const foldDetail = computed(() => (headPassed() && t() ? stateLabel() : ""));
  effect(() => {
    const title = foldTitle(), detail = foldDetail();
    untracked(() => props.onFold?.(title === null ? null : { title, detail, reveal: () => page?.scrollToIndex({ index: 0, animated: !reduceMotion() }) }));
  });
  cleanup(() => props.onFold?.(null));
  // Done and Cancel sit in the page's bar, with its other buttons; the state reads in the head, under the title.
  const acts = computed(() => (!cancellable() ? null : endingTasks().has(props.id) ? "busy" : "open"));
  const can = computed(() => controlOf(t()?.state));
  effect(() => {
    const a = acts(), c = can();
    untracked(() => props.onActions?.(a === null ? null : { busy: a === "busy", finish: () => void finish(), cancel: () => void cancel(), can: c, control: () => { if (c) controlTask(props.hub, props.id, c); } }));
  });
  cleanup(() => props.onActions?.(null));
  // Top-aligned so the Task Header always sits cleanly at the top of the page (never sinking into empty space);
  // long conversations (> 8 items) still open at the latest message so the owner sees recent progress immediately.
  const list = computed((): TaskRow[] => (t() ? [{ key: "head", head: true }, ...(props.beside() ? [] : [...(timeline().length ? [{ key: "talk", section: true as const }] : []), ...timeline(), ...waiting()]), ...(t()!.steps?.length ? [{ key: "activity", activity: true as const }] : [])] : []));
  const rowCount = computed(() => list().length);
  // A page that nearly fits opens at its top, title and all: it follows the end once the owner has moved it, or something new has come.
  const follow = signal(false);
  let readAt = 0;
  effect(() => {
    const n = rowCount();
    if (untracked(props.beside)) return;
    if (readAt && Date.now() - readAt > 1500) follow.set(true);
    if (!readAt && untracked(timeline).length) readAt = Date.now();
    if ((n > 8 || untracked(follow)) && untracked(atEnd)) setTimeout(() => page?.scrollToEnd({ animated: false }), 40);
  });
  const taskRow = (row: TaskRow): JSX.Element => {
    if ("head" in row) return (
      <View style={{ paddingBottom: 14, gap: 18, ...(props.beside() ? {} : { borderBottomWidth: 0.5, borderBottomColor: colors.line }) }}>
        <View testID="task-head" style={{ gap: 8 }}>
          <Text testID="task-title" style={{ userSelect: "text", fontSize: textSize.display, lineHeight: props.wide ? 35 : 31, fontWeight: "600", letterSpacing: -0.4, color: colors.text }}>{t()!.title}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <Indicator status={taskDot[t()!.state ?? ""] ?? "idle"} />
            <Text testID="task-state" style={{ fontSize: textSize.note, lineHeight: 20, fontWeight: "500", color: t()!.state === "failed" ? colors.danger : colors.text }}>{stateLabel()}</Text>
            <Text style={{ flexShrink: 1, minWidth: 0, fontSize: textSize.note, lineHeight: 20, color: colors.muted }}>
              {[displayName(t()!.agent), t()!.host, modelName(t()!.activity?.model ?? t()!.model ?? cliName(t()!.cli ?? "")), t()!.effort && L(`${effortLabel(t()!.effort!)} thinking`, `思考${effortLabel(t()!.effort!)}`),
                t()!.state === "active" ? L(`Running ${since(t()!.started)}`, `已运行 ${since(t()!.started)}`) : t()!.started && t()!.finished ? L(`Took ${since(t()!.started, t()!.finished)}, finished ${clock(t()!.finished!)}`, `用时 ${since(t()!.started, t()!.finished)}，${clock(t()!.finished!)} 结束`) : "",
                Number(t()!.attempt ?? 1) > 1 ? L(`Attempt ${t()!.attempt}`, `第 ${t()!.attempt} 次`) : ""].filter(Boolean).join(L(", ", "，"))}
            </Text>
            <Text style={{ fontFamily: MONO, fontSize: textSize.small, color: colors.faint }}>{props.id}</Text>
          </View>
        </View>
        <If when={t()!.state === "active"}><RunProgress task={t()!} /></If>
        <TaskControls hub={props.hub} settings={props.settings} task={t()!} end={props.beside() && acts() ? { busy: acts() === "busy", finish: () => void finish(), cancel: () => void cancel() } : null} onNote={(text, bad) => { note.set(bad ? text : ""); hint.set(bad ? "" : text); }} />
        <If when={decisions().length ? decisions() : null}>
          {(items) => <TaskDecisions items={items()} result={lastRun()} pending={(ref) => !settled().has(ref)} />}
        </If>
        <If when={prHost && prIds().length ? prHost : null}>
          {(host) => (
            <View testID="task-prs" style={{ marginTop: 18, gap: 2 }}>
              <SectionHead label={L("Pull requests", "关联 PR")} count={prIds().length} />
              <TaskPrs host={host()} ids={prIds()} />
            </View>
          )}
        </If>
        <If when={outputs().length ? outputs() : null}>
          {(paths) => <TaskOutputs hub={props.hub} paths={paths()} />}
        </If>
        <If when={t()!.state === "inbox" ? whyQueued(props.hub) : null}>
          {(r) => <View style={{ marginTop: 16, paddingHorizontal: 14, paddingVertical: 11, borderRadius: radius.inset, backgroundColor: tints.warn }}><QueueNote testID="task-queue-why" reason={r()} onAccounts={props.onAccounts} /></View>}
        </If>
        <If when={t()!.state === "nohost"}>
          <View testID="task-nohost" style={{ marginTop: 16, paddingHorizontal: 14, paddingVertical: 11, borderRadius: radius.inset, backgroundColor: tints.warn }}>
            <Text style={{ fontSize: textSize.note, lineHeight: 21, color: colors.text }}>
              {L(`No ${needsLabel(t()!.needs)} is online, and other idle computers can’t take it. It starts automatically once one comes online; cancel it if you no longer need it.`, `现在没有在线的 ${needsLabel(t()!.needs)}，其他电脑闲着也接不了它。有 ${needsLabel(t()!.needs)} 上线后会自动开始；用不上的话可以取消。`)}
            </Text>
          </View>
        </If>
      </View>
    );
    if ("activity" in row) return (
      <View style={{ marginTop: 28, gap: 8 }}>
        <SectionHead testID="task-activity-toggle" label={L("Activity", "运行记录")} count={t()!.steps?.length ?? 0} open={showActivity()} onPress={() => { const open = !showActivity(); showActivity.set(open); if (open) setTimeout(() => page?.scrollToEnd({ animated: !reduceMotion() }), 40); }} />
        <Fold open={showActivity()} gap={8}>
          <View style={{ gap: 2, paddingLeft: 2 }}>
            <Each of={t()!.steps ?? []}>{(st) => (
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Text style={{ flexShrink: 0, width: 92, fontSize: textSize.small, lineHeight: 20, color: colors.faint, fontVariant: ["tabular-nums"] }}>{`${st().day ?? ""} ${st().time ?? ""}`.trim()}</Text>
                <Text style={{ flexShrink: 1, minWidth: 0, fontSize: textSize.note, lineHeight: 20, color: colors.muted }}>{st().text}</Text>
              </View>
            )}</Each>
          </View>
        </Fold>
      </View>
    );
    if ("thinking" in row) return <View style={{ marginTop: 14 }}><ThinkingRow since={waitingFor()?.ts ?? ""} /></View>;
    if ("unanswered" in row) return <View style={{ marginTop: 6 }}><Unanswered why={lost()?.held?.text} /></View>;
    if ("section" in row) return <View style={{ marginTop: 18 }}><SectionHead testID="task-talk-head" label={L("Conversation", "对话")} /></View>;
    if ("day" in row) return <Text style={{ alignSelf: "center", fontSize: textSize.note, color: colors.faint, marginTop: 22, marginBottom: 8 }}>{dayLabel(row.day)}</Text>;
    const e = row.event;
    if (e.from === "owner") return <OwnerBubble hub={props.hub} event={e} about={props.id} />;
    return <Message hub={props.hub} event={e} answered={settled} events={heard} target={() => null} last={() => latest() === e.id}
      onAnswer={answer}
      going={(ref) => answering().get(ref)}
      onAct={() => (proposal() === e.id ? confirmAct : undefined)}
      onRetry={() => (lost()?.told?.id === e.id ? again() : undefined)}
      onReply={() => hint.set(L("Write your instructions in the box below.", "在下面的输入框继续说。"))} />;
  };
  const box = () => (
    <If when={t()}>
      <View
        onLayout={({ bounds }) => composerHeight.set(bounds.size.height)}
        style={{ position: "absolute", bottom: 0, width: "100%", maxWidth: size.column, alignSelf: "center", gap: 6, paddingHorizontal: props.beside() ? 16 : props.wide ? 32 : 10, paddingTop: 4, paddingBottom: props.beside() ? 16 : touch && !props.wide ? (keyboardFrame().height > 0 ? 8 : Math.max(12, safeArea().bottom + 8)) : 12, pointerEvents: "box-none" }}
      >
        <If when={note()}>
          <Text style={{ fontSize: textSize.note, color: colors.danger }}>{note()}</Text>
        </If>
        <If when={acting()}>
          <ActHint onCancel={() => setText("")} />
        </If>
        <If when={hint() && !note()}>
          <Text style={{ fontSize: textSize.note, color: colors.muted }}>{hint()}</Text>
        </If>
        <If when={files.note()}>
          <Text testID="task-attach-note" style={{ fontSize: textSize.note, color: colors.danger }}>{files.note()}</Text>
        </If>
        <If when={files.list().length}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 4 }}>
            <Each of={files.list()} key={(a) => a.id}>
              {(a) => (
                <View testID="task-attachment" style={{ height: 56 }}>
                  <If when={!a().type.startsWith("image/")} else={
                    <MediaMenu src={a().preview} name={a().name}>
                      <Image src={a().preview} accessibilityLabel={a().name} style={{ width: 56, height: 56, borderRadius: radius.inset, backgroundColor: colors.inset, objectFit: "cover" }} />
                    </MediaMenu>
                  }>
                    <FileChip file={a()} height={56} />
                  </If>
                  <View
                    role="button"
                    accessibilityLabel={L(`Remove ${a().name}`, `移除 ${a().name}`)}
                    tooltip={touch ? undefined : <Tooltip label={L("Remove", "移除")} />}
                    onPress={() => files.unattach(a().id)}
                    hoverStyle={{ opacity: 0.85 }}
                    style={{ position: "absolute", top: -6, right: -6, width: 22, height: 22, borderRadius: corner.round, alignItems: "center", justifyContent: "center", backgroundColor: colors.text }}
                  >
                    <Icon name="close" size={10} tint={colors.background} />
                  </View>
                </View>
              )}
            </Each>
          </View>
        </If>
        <If when={t()!.state === "active" && (!!text().trim() || !!files.list().length)}>
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 4 }}>
            <Text style={{ fontSize: textSize.small, color: colors.muted }}>{L("It is working. It hears this", "它正在干活，这句话")}</Text>
            <Dropdown testID="hear" label={L("When it hears this", "什么时候告诉它")} value={atOnce() ? L("at once", "马上告诉它") : L("when it is done", "等它做完再说")} selected={atOnce() ? "now" : "later"} onPick={(id) => atOnce.set(id === "now")}
              options={[{ id: "now", testID: "hear-now", label: L("At once", "马上告诉它"), detail: L("It stops this step and goes on with your words; what is done is kept. A mere question does not stop it.", "停下手头这一步，带着你的话接着做，已完成的保留。只是问进展的话不会打断它。") },
                { id: "later", testID: "hear-later", label: L("When it is done", "等它做完再说"), detail: L("It finishes this run first, then takes your words in.", "先做完这一轮，再处理你的话。") }]} />
          </View>
        </If>
        <View testID="task-composer-box" style={composerRow(taskFocused())}>
          {/* as high as the field's one line and as far from the edge as in the chat's, so + is level with the words */}
          <AttachButton testID="task-attach" files={files} size={size.send} style={{ marginLeft: -14 }} onDone={() => taskComposer?.focus()} />
          <Input
            autoComplete="off"
            testID="task-composer"
            ref={(r) => { taskComposer = r; if (r && wantsCaret) { wantsCaret = false; r.focus(); } }}
            onFocus={() => taskFocused.set(true)}
            onBlur={() => taskFocused.set(false)}
            onSelectionChange={({ start, end }) => (taskCaret = { start, end })}
            multiline
            value={text()}
            onChange={({ value }) => { typedText(value); setText(value); }}
            pasteBehavior="report"
            onPaste={(e) => files.paste(e, text(), taskCaret, (v, at) => {
              setText(v);
              taskCaret = { start: at, end: at };
              taskComposer?.setSelection(at);
            })}
            submitBehavior={touch ? "newline" : "submit"}
            onSubmit={() => void say()}
            placeholder={t()!.state === "paused" ? L("Say something and it goes on…", "说句话，它就会继续…") : L("Say more about this task…", "接着说这个任务…")}
            class="placeholder:text-faint"
            style={{ ...composerField(), maxHeight: 160 }}
          />
          <IconButton variant="primary" icon="arrow-up" label={L("Send", "发送")} shortcut="Enter" testID="task-send" disabled={!text().trim() && !files.list().length} onPress={() => void say()} />
        </View>
      </View>
    </If>
  );
  /** The task's own conversation in the column beside its page. */
  let talkList: ListRef | undefined;
  const talkRows = computed((): TaskRow[] => [...timeline(), ...waiting()]);
  effect(() => { talkRows().length; if (untracked(props.beside)) setTimeout(() => talkList?.scrollToEnd({ animated: false }), 40); });
  const talkPane = () => (
    <View testID="task-talk" style={{ flex: 1, minWidth: 0 }}>
      <List testID="task-talk-list" onTouchStartCapture={releaseKeyboard} keyboardShouldPersistTaps="handled" each={talkRows()} keyExtractor={(row) => row.key} alignment="bottom" estimatedItemSize={100} ref={(r) => { talkList = r; }} style={{ flex: 1 }}
        contentStyle={{ paddingTop: 12, paddingBottom: composerHeight() + 16 }} maintainVisibleContentPosition={{ autoscrollToBottomThreshold: AT_TASK_END }}
        empty={() => <Text style={{ paddingHorizontal: 20, paddingTop: 8, fontSize: textSize.body, lineHeight: 23, color: colors.muted }}>{L("Nothing was said about it yet.", "还没有人说过什么。")}</Text>}>
        {(item) => <View selectable={!touch} style={{ paddingHorizontal: 20 }}><Each of={[item()!]} key={(r) => r.key}>{(r) => taskRow(r()!)}</Each></View>}
      </List>
      {box()}
    </View>
  );
  effect(() => {
    if (!props.beside()) return;
    untracked(() => props.onTalk({ title: L("About this task", "关于这个任务"), detail: L("It hears you at once", "说了它马上就会看到"), body: talkPane, focus: () => taskComposer?.focus() }));
    cleanup(() => untracked(() => props.onTalk(null)));
  });
  return (
    // ends above the keyboard, as the channel does: else iOS moves the whole page up, its head out of reach
    <View style={{ flex: 1, paddingBottom: keyboardFrame().height }}>
    <View style={{ flex: 1 }}>
    <List
      testID="task-page"
      each={list()}
      keyExtractor={(row) => row.key}
      alignment="top"
      fadingEdgeLength={{ start: 16, end: 20 }}
      maintainVisibleContentPosition={follow() ? { autoscrollToBottomThreshold: AT_TASK_END } : undefined}
      estimatedItemSize={120}
      ref={(r) => { page = r; }}
      scrollEventThrottle={100}
      onScroll={(ev) => {
        const passed = ev.offset.y > TASK_HEAD;
        if (passed !== untracked(headPassed)) headPassed.set(passed);
        const end = ev.contentSize.height - ev.offset.y - ev.size.height <= AT_TASK_END;
        if (end !== untracked(atEnd)) atEnd.set(end);
        if (ev.offset.y > 1) follow.set(true);
      }}
      onTouchStartCapture={releaseKeyboard}
      keyboardShouldPersistTaps="handled"
      style={{ flex: 1 }}
      contentStyle={{ paddingTop: 24, paddingBottom: composerHeight() + 24 }}
      empty={() => (
        <View style={{ width: "100%", maxWidth: size.column, alignSelf: "center", paddingHorizontal: props.wide ? 32 : 16, paddingTop: 24 }}>
          <If when={unread()} else={<If when={missing()} else={<Skeleton testID="task-reading" label={L("Loading", "正在读取")} rows={5} />}><Empty testID="task-missing" icon="layers" text={L("Can’t find this task", "找不到这个任务")} /></If>}>
            <LoadError testID="task-error" text={unread()} onRetry={() => void load()} />
          </If>
        </View>
      )}
    >
      {(item) => (
        <View selectable={!touch || !("event" in item()!)} style={{ width: "100%", maxWidth: size.column, alignSelf: "center", paddingHorizontal: props.wide ? 32 : 16, paddingTop: "event" in item()! ? 14 : 0 }}>
          <Each of={[item()!]} key={(r) => r.key}>{(r) => taskRow(r()!)}</Each>
        </View>
      )}
    </List>
    <If when={!props.beside()}>{box()}</If>
    </View>
    </View>
  );
}

/** A short horizontal meter: how full something is, 0..100. */
function Meter(props: { pct: number; tone?: "up" | "warn" | "danger" }) {
  const fill = () => ({ up: colors.up, warn: colors.warn, danger: colors.danger })[props.tone ?? "up"];
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.raised, overflow: "hidden" }}>
      <View style={{ width: `${Math.max(0, Math.min(100, props.pct))}%`, height: 6, borderRadius: 3, backgroundColor: fill() }} />
    </View>
  );
}

const usedTone = (pct: number): "up" | "warn" | "danger" => (pct >= 90 ? "danger" : pct >= 70 ? "warn" : "up");

/** How much of a subscription is used and when it starts over, a line and a bar for each of its limits. */
function QuotaLines(props: { windows: QuotaWindow[]; testID: string }) {
  return (
    <View testID={props.testID} style={{ gap: 8, paddingVertical: 4 }}>
      <Each of={props.windows} key={(w) => `${w.mins} ${w.model ?? ""}`}>
        {(w) => (
          <View style={{ gap: 5 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 8, rowGap: 2 }}>
              <Text style={{ flexGrow: 1, fontSize: textSize.small, color: colors.muted }}>{quotaName(w(), lang() === "zh")}</Text>
              <Text style={{ fontSize: textSize.small, color: w().used >= 90 ? colors.danger : colors.muted, fontVariant: ["tabular-nums"] }}>
                {L(`${w().used}% used`, `已用 ${w().used}%`) + (w().resets ? L(`, resets ${dateTimeOf(w().resets!)}`, `，${dateTimeOf(w().resets!)} 重置`) : "")}
              </Text>
            </View>
            <Meter pct={w().used} tone={usedTone(w().used)} />
          </View>
        )}
      </Each>
    </View>
  );
}

const ACCOUNT_STATE = (): Record<string, [string, "neutral" | "warn" | "danger"]> => ({ ok: [L("Available", "可用"), "neutral"], cooldown: [L("Cooling down", "冷却中"), "warn"], login: [L("Sign-in needed", "需要登录"), "danger"], off: [L("Paused", "已暂停"), "neutral"] });
/** An account's name as Settings → AI accounts shows it: the owner's label, else the built-in name. */
const accountTitle = (a: { cli: string; name: string; label?: string }) => a.label || (a.name !== "default" && a.name !== "api" ? a.name
  : a.cli === "claude" && a.name === "api" ? "claude-api" : cliName(a.cli).toLowerCase());

const ago = (iso?: string) => { const s = since(iso); return s === L("just now", "刚刚") || !s ? s : L(`${s} ago`, `${s}前`); };

function MachineDetail(props: { hub: Hub; host: string; wide: boolean; onTask: (id: string) => void }) {
  const h = () => props.hub.status()?.hosts.find((x) => x.host === props.host);
  const clisWithAccounts = () => [...new Set((h()?.accounts ?? []).map((a) => a.cli))];
  // The owner pins how this machine signs in; "auto" fails over between subscription and API key by itself.
  const wanted = signal<{ cli: string; mode: string } | null>(null);
  const pending = () => { const w = wanted(); return w && (h()?.accounts ?? []).some((a) => a.cli === w.cli && (a.mode ?? "auto") !== w.mode) ? w.cli : ""; };
  const switchAuth = async (cli: string, mode: string) => {
    wanted.set({ cli, mode });
    await props.hub.api("POST", "/api/fleet/auth", { host: props.host, cli, mode }).catch(() => {});
  };
  /** The technical lines (version, system, address) stay folded: they matter when something is wrong, not every day. */
  const details = signal(false);
  const stat = (label: string, value: string, pct: number, tone: "up" | "warn" | "danger", testID: string) => (
    <View testID={testID} style={{ flex: 1, minWidth: 0, gap: 8, paddingHorizontal: touch ? 16 : 12, paddingVertical: 14 }}>
      <Text style={{ fontSize: textSize.note, color: colors.muted, numberOfLines: 1 }}>{label}</Text>
      <Text style={{ fontSize: props.wide ? textSize.body : textSize.note, fontWeight: "600", color: colors.text, fontVariant: ["tabular-nums"], numberOfLines: 2 }}>{value}</Text>
      <Meter pct={pct} tone={tone} />
    </View>
  );
  /** One line of the details: what it is, and its value at the right. */
  const fact = (label: string, value: JSX.Element, first = false) => (
    <SettingsItem first={first} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <Text style={{ flex: 1, minWidth: 0, fontSize: controlFont, color: colors.muted }}>{label}</Text>
      {value}
    </SettingsItem>
  );
  const plain = (text: string) => <Text style={{ flexShrink: 1, userSelect: "text", fontSize: controlFont, color: colors.text, numberOfLines: 1 }}>{text}</Text>;
  const load = () => loadOf(h()!);
  const memUsed = () => 100 - (h()!.stats?.memFreePct ?? 100);
  const diskUsed = () => 100 - (h()!.stats?.diskFreePct ?? 100);
  /** A task on this machine: the look it has on every page, in a row of the card. */
  const row = (id: string, title: string, first: () => boolean, body: JSX.Element) => (
    <SettingsItem first={first()} label={title} testID={`machine-task-${id}`} onPress={() => props.onTask(id)} style={{ flexDirection: "row", alignItems: "center", minHeight: size.row, cursor: "pointer" }}>{body}</SettingsItem>
  );
  const none = (text: string) => <SettingsItem first><Text style={{ fontSize: controlFont, color: colors.faint }}>{text}</Text></SettingsItem>;
  /** The AI tools without an account of their own: the others are named by their accounts, once. */
  const bareClis = () => (h()?.clis ?? []).filter((c) => !clisWithAccounts().includes(c));
  return (
    <Scroll testID="machine-page" style={{ flex: 1 }}>
      <View style={{ width: "100%", maxWidth: size.column, alignSelf: "center", paddingHorizontal: props.wide ? 32 : 16, paddingTop: 24, paddingBottom: footRoom(24) }}>
        <If when={h()} else={<Text style={{ fontSize: textSize.body, color: colors.muted }}>{L(`${props.host} is offline.`, `${props.host} 现在不在线。`)}</Text>}>
          <View style={{ gap: 26 }}>
          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Indicator status="online" />
              <Text style={{ flexShrink: 1, userSelect: "text", fontSize: textSize.title, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{h()!.host}</Text>
              <If when={h()!.primary}><PrimaryBadge host={h()!.host} /></If>
            </View>
            <Text testID="machine-state" style={{ fontSize: textSize.note, color: colors.muted }}>
              {[L("Online", "在线"), h()!.busy ? L(`${h()!.busy} running`, `${h()!.busy} 个任务进行中`) : L("idle", "空闲")].join(L(", ", "，"))}
            </Text>
          </View>
          <View><PartHead text={L("Resources", "资源")} /><SettingsGroup testID="machine-resources">
            <View style={{ flexDirection: "row" }}>
              {stat(L("Load", "负载"), `${load()}%${h()!.stats?.cores && props.wide ? L(`, ${h()!.stats!.cores} cores`, `，${h()!.stats!.cores} 核`) : ""}`, load(), usedTone(load()), "machine-load")}
              {stat(L("Memory", "内存"), h()!.stats?.memFreePct != null ? L(`${memUsed()}% used`, `已用 ${memUsed()}%`) : L("Unknown", "未知"), memUsed(), usedTone(memUsed()), "machine-memory")}
              {stat(L("Disk", "磁盘"), L(`${h()!.stats?.diskFreeGB ?? "?"} GB free`, `剩余 ${h()!.stats?.diskFreeGB ?? "?"} GB`), diskUsed(), usedTone(diskUsed()), "machine-disk")}
            </View>
          </SettingsGroup></View>
          <If when={h()!.clis?.length || h()!.accounts?.length}>
            <View><PartHead text={L("AI", "AI")} /><SettingsGroup testID="machine-ai">
              <Each of={clisWithAccounts()} key={(c) => c}>
                {(c, i) => {
                  const list = () => (h()!.accounts ?? []).filter((a) => a.cli === c());
                  // show the owner's click at once: until the machine reports it, the pin they asked for is the one shown
                  const mode = () => (pending() === c() ? wanted()!.mode : list()[0]?.mode) ?? "auto";
                  // the built-in pair is pinned by kind (subscription login / settings.json key), named accounts by name
                  const pinOf = (a: { name: string; auth?: string }) => a.name === "default" || a.name === "api" ? (a.auth ?? "oauth") : a.name;
                  // a switched-off account is skipped even when pinned (the machine falls back to the others), so it never shows as pinned
                  const pinned = (a: { name: string; auth?: string; state?: string }) => mode() !== "auto" && a.state !== "off" && pinOf(a) === mode();
                  // a pin on an account that cannot run leaves the machine without this CLI: say so instead of looking idle
                  const stuck = () => mode() !== "auto" && pending() !== c() && !list().some((a) => a.active);
                  // the AI's own name once: an account called the same as its AI says only how it signs in
                  const named = (a: { cli: string; name: string; label?: string }) => accountTitle(a) !== cliName(a.cli).toLowerCase();
                  return (
                    <SettingsItem first={i() === 0} testID={`auth-${c()}`} style={{ gap: 2, paddingVertical: 10 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: touch ? 32 : 26 }}>
                        <Text style={{ flex: 1, fontSize: controlFont, fontWeight: "600", color: colors.text }}>{cliName(c())}</Text>
                        <If when={list().length > 1}>
                          <Button size="sm" variant={mode() === "auto" ? "secondary" : "ghost"} disabled={mode() === "auto"}
                            label={mode() === "auto" ? L("Auto switching", "自动切换中") : L("Switch automatically", "改回自动切换")}
                            onPress={() => void switchAuth(c(), "auto")} testID={`auth-auto-${c()}`} />
                        </If>
                      </View>
                      <Each of={list()}>
                        {(a) => (
                          <View>
                          <View testID={`auth-row-${c()}-${a().name}`} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: named(a()) ? 42 : 28 }}>
                            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                              <If when={named(a())}>
                                <Text style={{ fontSize: controlFont, color: a().state === "off" ? colors.muted : colors.text, numberOfLines: 1 }}>{accountTitle(a())}</Text>
                              </If>
                              <Text style={{ userSelect: "text", fontSize: textSize.small, color: colors.muted, numberOfLines: 1 }}>
                                {[a().auth === "api" ? "API Key" : L("Subscription", "订阅"), a().identity ? (a().identity!.includes("@") ? priv(a().identity!) : a().identity) : "", a().model].filter(Boolean).join(L(", ", "，"))}
                              </Text>
                            </View>
                            <If when={a().state !== "ok"}>
                              <Badge label={`${ACCOUNT_STATE()[a().state]?.[0] ?? a().state}${a().until ? L(` until ${dateTimeOf(a().until!)}`, ` 至 ${dateTimeOf(a().until!)}`) : ""}`} variant={ACCOUNT_STATE()[a().state]?.[1] ?? "neutral"} />
                            </If>
                            <If when={a().active || pinned(a())} else={<If when={list().length > 1 && a().state !== "off"}>
                              <Button size="sm" variant="secondary" label={L("Use", "使用")} disabled={pending() === c()} onPress={() => void switchAuth(c(), pinOf(a()))} testID={`auth-use-${c()}-${a().name}`} />
                            </If>}><View testID={`auth-badge-${c()}-${a().name}`}><Badge label={pinned(a()) ? L("Pinned", "已固定") : L("In use", "使用中")} variant="info" /></View></If>
                          </View>
                          <If when={quotaNow(a().quota).length}><QuotaLines windows={quotaNow(a().quota)} testID={`quota-${c()}-${a().name}`} /></If>
                          </View>
                        )}
                      </Each>
                      <If when={pending() === c()}>
                        <Text style={{ fontSize: textSize.note, color: colors.muted }}>{L("Switching… the computer picks it up with its next sync.", "切换中…电脑下次同步时生效。")}</Text>
                      </If>
                      <If when={stuck()}>
                        <Text testID={`auth-stuck-${c()}`} style={{ fontSize: textSize.note, color: colors.danger }}>{L("The pinned account can't run right now, so this computer runs no tasks on it. Switch automatically or use another account.", "已固定的账号现在用不了，这台电脑不会用它跑任务。可以改回自动切换，或换一个账号。")}</Text>
                      </If>
                    </SettingsItem>
                  );
                }}
              </Each>
              <Each of={bareClis()} key={(c) => c}>
                {(c, i) => (
                  <SettingsItem first={i() === 0 && !clisWithAccounts().length} testID={`machine-cli-${c()}`} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <Text style={{ flex: 1, fontSize: controlFont, fontWeight: "600", color: colors.text }}>{cliName(c())}</Text>
                    <Text style={{ fontSize: textSize.note, color: colors.faint }}>{L("Installed", "已安装")}</Text>
                  </SettingsItem>
                )}
              </Each>
            </SettingsGroup></View>
          </If>
          <View><PartHead text={L("Running", "进行中")} /><SettingsGroup testID="machine-running">
            <If when={h()!.running?.length} else={none(L("Nothing right now", "现在没有任务"))}>
              <Each of={h()!.running ?? []} key={(t) => t.id}>
                {(t, i) => row(t().id, t().title, () => i() === 0, <TaskCard title={t().title} time={since(t().started)} plan={t().activity?.plan} note={[displayName(t().agent), t().activity?.model, activityLine(t().activity)?.text].filter(Boolean).join(L(", ", "，"))} />)}
              </Each>
            </If>
          </SettingsGroup></View>
          <View><PartHead text={L("Recent", "最近")} /><SettingsGroup testID="machine-recent">
            <If when={h()!.recent?.length} else={none(L("No finished tasks yet", "还没有完成的任务"))}>
              <Each of={h()!.recent ?? []} key={(t) => t.id}>
                {(t, i) => row(t().id, t().title, () => i() === 0, <TaskLine state={t().state} title={t().title} time={t().finished ? ago(t().finished) : ""} />)}
              </Each>
            </If>
          </SettingsGroup></View>
          <View style={{ gap: 7 }}>
            <SectionHead testID="machine-details" label={L("Details", "详细信息")} open={details()} onPress={() => details.set(!details())} />
            <If when={details()}>
              <SettingsGroup title="" testID="machine-facts">
                {fact(L("System", "系统"), plain([h()!.os ?? osOf(h()!), h()!.arch].filter(Boolean).join(" ")), true)}
                <If when={h()!.rev}>{fact(L("Version", "版本"), <RevLink host={h()!} />)}</If>
                <If when={h()!.seen}>{fact(L("Last seen", "最近在线"), plain(ago(h()!.seen)))}</If>
                <If when={h()!.stats?.cores}>{fact(L("CPU cores", "处理器核心"), plain(String(h()!.stats?.cores ?? "")))}</If>
                <If when={h()!.lan}>{fact(L("LAN IP", "局域网 IP"), <Text testID={`lan-${h()!.host}`} style={{ userSelect: "text", fontFamily: MONO, fontSize: textSize.note, color: colors.text }}>{priv(h()!.lan!)}</Text>)}</If>
              </SettingsGroup>
            </If>
          </View>
          </View>
        </If>
      </View>
    </Scroll>
  );
}

// ---------------------------------------------------------------- pages

/** A section heading; pass `open` to make the section collapsible by clicking the heading. */
/** Why the queue stands still, as the machines report it. */
const whyQueued = (hub: Hub): QueueReason | null => queueReason(hub.status(), lang() === "zh", clock);

/** The reason queued work does not start, with the way to the settings that help. */
function QueueNote(props: { reason: QueueReason; small?: boolean; onAccounts: () => void; testID: string }) {
  return (
    <View testID={props.testID} style={{ gap: props.small ? 4 : 8 }}>
      <Text style={{ fontSize: props.small ? textSize.small : textSize.note, lineHeight: props.small ? 18 : 21, color: props.small ? colors.warn : colors.text }}>{props.reason.text}</Text>
      <If when={props.reason.fix}>
        <View style={{ flexDirection: "row" }}><Button size="sm" variant="secondary" label={L("Open AI accounts", "打开 AI 账号")} onPress={props.onAccounts} testID={`${props.testID}-fix`} /></View>
      </If>
    </View>
  );
}

/** What is wrong with the connection, as far as the server tells. */
const troubleText = (hub: Hub): string => (hub.trouble() >= 500
  ? L(`The server has a problem (${hub.trouble()}). Trying again…`, `服务器出错了（${hub.trouble()}），正在重试…`)
  : hub.status() ? L("Lost connection to Zeno. Reconnecting…", "与 Zeno 的连接断开了，正在重连…") : L("Can’t reach Zeno. Trying again…", "连不上 Zeno，正在重试…"));

const STARTERS = () => [
  L("Look through my code folders and describe each project in one line", "看看我的代码文件夹里有哪些项目，每个用一句话介绍"),
  L("List the outdated or vulnerable dependencies of a repository: ", "列出一个仓库里过期或有漏洞的依赖："),
  L("Look at the open issues and pick the three to fix first: ", "看看没关闭的 issue，挑出最该先修的三个："),
];

/** The chat before its first message: what a new team still needs, and then how to begin. */
function Welcome(props: { hub: Hub; onAccounts: () => void; onStart: (text: string) => void }) {
  const status = () => props.hub.status();
  const missing = computed(() => setupMissing(status()));
  const lost = () => props.hub.conn() === "offline" && !status();
  const online = () => (status()?.hosts ?? []).map((h) => h.host).join(L(", ", "、"));
  const steps = () => [
    { id: "machine", done: L(`Online: ${online()}`, `在线：${online()}`), label: L("A computer that stays on", "一台常开的电脑"), hint: L("Turn on the computer Zeno is installed on. Just installed? It shows up within two minutes.", "打开装了 Zeno 的电脑。刚装好的话，两分钟内会出现。") },
    { id: "cli", done: L("Found", "已找到"), label: L("Claude Code, Codex or Antigravity on it", "电脑上有 Claude Code、Codex 或 Antigravity"), hint: L("Install one of them on that computer. Zeno finds it by itself.", "在那台电脑上安装其中一个，Zeno 会自己找到它。"),
      act: { label: L("How to install", "怎么安装"), run: () => void openUrl("https://claude.com/claude-code") } },
    { id: "account", done: L("Ready", "可以用了"), label: L("An AI account", "一个 AI 账号"), hint: L("Add a subscription token or an API key once; every computer uses it.", "填一次订阅令牌或 API key，所有电脑共用。"),
      act: { label: L("Add an account", "添加账号"), run: props.onAccounts } },
  ] as { id: string; done: string; label: string; hint: string; act?: { label: string; run: () => void } }[];
  const setup = () => !!status() && missing().length > 0;
  const text = { fontSize: textSize.body, lineHeight: 24, color: colors.muted, textAlign: "center" } as const;
  return (
    <View testID="welcome" style={{ alignItems: "center", paddingTop: isWide() ? 120 : 64, paddingBottom: 32, gap: 12 }}>
      <Mark size={44} />
      <Text style={{ fontSize: textSize.display, fontWeight: "600", color: colors.text, letterSpacing: -0.4, textAlign: "center" }}>{lost() ? (props.hub.trouble() >= 500 ? L("The server has a problem", "服务器出错了") : L("Can’t reach Zeno", "连不上 Zeno")) : setup() ? L("A few steps to go", "还差几步就能开始") : greeting()}</Text>
      <Text style={text}>{lost() ? (props.hub.trouble() >= 500 ? L("The server answers with an error. Your messages show here once it works again.", "服务器返回了错误，恢复后这里会显示你的消息。") : L("Trying again. Check this device’s network. Your messages show here once it is connected.", "正在重试，请检查这台设备的网络。连上后这里会显示你的消息。"))
        : setup() ? L("The team can work once these three are in place.", "下面三样齐了，团队就能干活。") : L("Tell the team what you need done. It asks here when something needs your decision.", "把要做的事发给团队。等你决定时，会在这里问你。")}</Text>
      <If when={setup()}>
        <View testID="setup-steps" style={{ width: "100%", maxWidth: 460, marginTop: 12, borderRadius: radius.inset, borderCurve: "continuous", backgroundColor: alpha(colors.text, isDark() ? 0.05 : 0.032) }}>
          <Each of={steps()} key={(x) => x.id}>
            {(x, i) => {
              const done = () => !missing().includes(x().id as "machine");
              const next = () => missing()[0] === x().id;
              return (
                <View testID={`setup-${x().id}`} style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: i() ? 0.5 : 0, borderTopColor: surfaceEdge() }}>
                  <View style={{ width: 20, height: 20, marginTop: 1, borderRadius: corner.round, alignItems: "center", justifyContent: "center", backgroundColor: done() ? tints.up : alpha(colors.text, 0.08) }}>
                    <If when={done()} else={<Text style={{ fontSize: textSize.small, fontWeight: "600", color: next() ? colors.text : colors.faint }}>{String(i() + 1)}</Text>}><Icon name="check" size={12} tint={colors.up} /></If>
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                    <Text style={{ fontSize: textSize.body, lineHeight: 21, fontWeight: "500", color: done() || next() ? colors.text : colors.muted }}>{x().label}</Text>
                    <Text style={{ fontSize: textSize.note, lineHeight: 19, color: colors.muted }}>{done() ? x().done : x().hint}</Text>
                  </View>
                  <If when={!done() && next() && x().act}><Button size="sm" label={x().act?.label ?? ""} onPress={() => x().act?.run()} testID={`setup-${x().id}-go`} /></If>
                </View>
              );
            }}
          </Each>
        </View>
      </If>
      <If when={status() && !missing().length}>
        <View style={{ width: "100%", maxWidth: 460, marginTop: 12, gap: 8 }}>
          <Each of={STARTERS()} key={(x) => x}>
            {(x, i) => (
              <View testID={`starter-${i()}`} role="button" onPress={() => props.onStart(x())} hoverStyle={{ backgroundColor: alpha(colors.text, isDark() ? 0.09 : 0.06) }}
                style={{ paddingHorizontal: 14, paddingVertical: 11, borderRadius: corner.control, borderCurve: "continuous", backgroundColor: alpha(colors.text, isDark() ? 0.05 : 0.032), cursor: "pointer" }}>
                <Text style={{ fontSize: textSize.note, lineHeight: 20, color: colors.text }}>{x().replace(/[:：]\s*$/, "")}</Text>
              </View>
            )}
          </Each>
        </View>
      </If>
      <If when={!touch && !lost()}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 }}>
          <Kbd keys="/" />
          <Text style={{ fontSize: textSize.note, color: colors.faint }}>{L("Start typing", "开始输入")}</Text>
          <View style={{ width: 12 }} />
          <Kbd keys="?" />
          <Text style={{ fontSize: textSize.note, color: colors.faint }}>{L("All shortcuts", "全部快捷键")}</Text>
        </View>
      </If>
    </View>
  );
}

/** Ask before ending a task: cancel it, or mark it done when the owner finished it himself. */
async function confirmEndTask(id: string, done: boolean, running: boolean): Promise<boolean> {
  const r = done
    ? await showAlert({
      title: L("Mark this task as done?", "把这个任务标记为完成？"),
      description: running ? L("Whoever works on it stops, and the task is marked done.", "正在做的成员会停下，任务记为完成。") : L("The task will be marked done and won’t run again.", "任务记为完成，不再执行。"),
      actions: [
        { id: "keep", label: L("Cancel", "取消"), role: "cancel" },
        { id: "end", label: L("Mark as done", "标记完成") },
      ],
    })
    : await showAlert({
      title: L("Cancel this task?", "取消这个任务？"),
      description: running ? L("Whoever works on it stops. Changes already made stay in the repository.", "正在做的成员会停下，已经做了的改动保留在仓库里。") : L("This task won’t run again.", "这个任务不会再执行。"),
      actions: [
        { id: "keep", label: L("Don’t cancel", "不取消"), role: "cancel" },
        { id: "end", label: L("Cancel task", "取消任务"), role: "destructive" },
      ],
    });
  return r.action === "end";
}

/** Tasks being ended from here, until they are: Done and Cancel take no second press, on the page and in a list. */
const endingTasks = signal<ReadonlyMap<string, symbol>>(new Map());
const taskEnded = (id: string, press = untracked(endingTasks).get(id)) => {
  if (press && untracked(endingTasks).get(id) === press) endingTasks.update((m) => { const next = new Map(m); next.delete(id); return next; });
};
/** Ends a task the owner confirms: canceled, or done. */
async function endTask(hub: Hub, id: string, done: boolean, running: boolean): Promise<void> {
  if (untracked(endingTasks).has(id) || !(await confirmEndTask(id, done, running)) || untracked(endingTasks).has(id)) return;
  const press = Symbol(id);
  endingTasks.update((m) => new Map(m).set(id, press));
  const r = await hub.api("POST", "/api/tasks/cancel", done ? { id, done: true } : { id });
  // a host that never took it up must not lock the buttons
  if (r.ok) return void setTimeout(() => taskEnded(id, press), 120_000);
  taskEnded(id);
  await showAlert({
    title: done ? L("Could not mark the task as done", "没能把任务标记为完成") : L("Could not cancel the task", "没能取消任务"),
    description: r.status ? L(`The server returned ${r.status}. Try again.`, `服务器返回 ${r.status}，请重试。`) : L("Couldn’t reach the server. Try again.", "连不上服务器，请重试。"),
    actions: [{ id: "ok", label: L("OK", "好") }],
  });
}

/** The height of the window's own buttons, centered on the page's bar. */
const CAPTION = 40;
/** How far the page's pane sits from the window's edges. */
const paneInset = 12;
/**
 * A desktop window (macOS, Windows, Linux): the column of pages and a floating card on the window's base, with the compact
 * header row, the same layout on all three. macOS fills the base and the card with plain colors;
 * Windows and Linux draw both as solid fills.
 */
const desktopChrome = hasWindow && (platform.os === "macos" || platform.os === "windows" || platform.os === "linux");

/** Shows a decision on the Today page, where it is answered (set by the chat). */
let decideLink: (ref: string, card?: HubEvent) => void = () => {};

/** One thing that waits for the owner: the card the team sent, or only its question where that is older than the app's feed. */
type Waiting = { ref: string; question: string; event?: HubEvent; task?: string; /** The answer given to it, which did not get through. */ unsent?: Outgoing };

/** The states a task can be ended in: its page offers it then, and only then has its row in a list a menu. */
const canEnd = (state?: string) => ["active", "inbox", "nohost", "waiting", "parked", "paused", "blocked", "proposed"].includes(state ?? "");

/** Pauses a task, or lets a paused one go on. */
const controlTask = (hub: Hub, id: string, action: "pause" | "resume") => void hub.api("POST", "/api/tasks/act", { tool: "control_task", id, action }).then((r) => {
  if (!r.ok) void showAlert({ title: action === "pause" ? L("Could not pause the task", "没能暂停任务") : L("The task could not go on", "任务没能继续"), description: r.status ? String(r.data.error ?? r.status) : L("Can’t reach the server. Try again.", "连不上服务器，请重试。"), actions: [{ id: "ok", label: L("OK", "好") }] });
});
/** What of the two a task in this state can take. */
const controlOf = (state?: string) => (state === "paused" ? "resume" as const : ["active", "inbox", "nohost", "waiting", "parked"].includes(state ?? "") ? "pause" as const : undefined);

/** A task's right-click menu: pause it, go on, or end it, without opening it. `was`: its state as the list has it, for one past the status's newest few. */
function taskMenu(hub: Hub, id: string, was = ""): JSX.Element {
  const state = taskState(id) ?? was;
  const end = (done: boolean) => void endTask(hub, id, done, state === "active");
  return (
    <>
      <If when={controlOf(state) === "resume"}><MenuRow testID={`side-resume-${id}`} icon="play" label={L("Go on", "继续")} onSelect={() => controlTask(hub, id, "resume")} /></If>
      <If when={controlOf(state) === "pause"}><MenuRow testID={`side-pause-${id}`} icon="pause" label={L("Pause", "暂停")} onSelect={() => controlTask(hub, id, "pause")} /></If>
      <MenuRow testID={`side-done-${id}`} icon="check" label={L("Mark as done", "标记完成")} disabled={endingTasks().has(id)} onSelect={() => end(true)} />
      <MenuRow testID={`side-cancel-${id}`} icon="close" danger label={L("Cancel task", "取消任务")} disabled={endingTasks().has(id)} onSelect={() => end(false)} />
    </>
  );
}

const stepText = (plan: { state: string }[]) => { const at = plan.filter((p) => p.state !== "todo").length; return L(`Step ${at} of ${plan.length}`, `第 ${at} 步，共 ${plan.length} 步`); };

/** One choice of a decision, the whole width of its card: its short name, and under it all of what it does. The one the team recommends is filled.
 *  `named`: a choice of this card has a name, so those without one are set like the names if they are as short. */
function ChoiceRow(props: { letter: string; text: string; named: boolean; main: boolean; note?: string; testID: string; onPress: () => void }) {
  const ink = () => (props.main ? colors.onAccent : colors.text);
  const said = () => { const o = nameOf(props.text); return o.name ? { name: props.note ? unmarked(o.name) : o.name, rest: o.rest } : { name: props.text, rest: "" }; };
  return (
    <View role="button" testID={props.testID} accessibilityLabel={[props.letter, said().name, said().rest, props.note].filter(Boolean).join(L(", ", "，"))} onPress={props.onPress}
      hoverStyle={props.main ? { opacity: 0.9 } : { backgroundColor: colors.hover }} activeStyle={sink()} focusVisibleStyle={focusRing(2, true)}
      style={{ minHeight: 54, flexDirection: "row", alignItems: said().rest ? "flex-start" : "center", gap: 14, paddingHorizontal: isWide() ? 20 : 16, paddingVertical: said().rest ? 12 : 10, borderRadius: corner.item, borderCurve: "continuous", cursor: "pointer", backgroundColor: props.main ? colors.accentFill : colors.background, ...eases("transform", duration.settle) }}>
      <If when={props.letter}><Text style={{ fontSize: textSize.body, lineHeight: 22, fontWeight: "600", color: props.main ? alpha(colors.onAccent, 0.75) : colors.muted }}>{props.letter}</Text></If>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        {/* the note stands on the name's line, and what the choice does has the whole width under both */}
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <Text style={{ flex: 1, minWidth: 0, fontSize: textSize.body, lineHeight: 22, fontWeight: said().rest || (props.named && columns(props.text) <= 40) ? "600" : "400", color: ink() }}>{said().name}</Text>
          <If when={props.note}><Text testID={props.testID && `${props.testID}-note`} style={{ fontSize: textSize.note, lineHeight: 22, color: props.main ? alpha(colors.onAccent, 0.8) : colors.muted }}>{props.note}</Text></If>
        </View>
        <If when={said().rest}><Text testID={props.testID && `${props.testID}-rest`} style={{ fontSize: textSize.note, lineHeight: 20, color: props.main ? alpha(colors.onAccent, 0.8) : colors.muted }}>{said().rest}</Text></If>
      </View>
    </View>
  );
}

/** How long a card on Today has been in place before it takes an answer. */
const CARD_SETTLE_MS = 400;

/** The thing that waits for the owner now, with room to read it and its answers to press. The frame around it is Today's, which keeps it from one card to the next. */
function FocusCard(props: {
  hub: Hub; item: Waiting; /** It is on its way out, and answers to nothing. */ left: boolean; nth: string; more: boolean; onNext: () => void; onRetry: (o: Outgoing) => void;
  onAnswer: (ref: string, choice: string) => void; onReply: (ref: string) => void; onTask: (id: string) => void; selection: Map<string, Signal<Set<string>>>;
}) {
  const ref = props.item.ref, e = props.item.event;
  /** On its way out it takes no press; the keyboard can still be on one of its buttons. */
  const here = <A extends unknown[]>(press: (...a: A) => void) => (...a: A) => { if (!untracked(() => props.left)) press(...a); };
  const onAnswer = here((to: string, choice: string) => props.onAnswer(to, choice)), onReply = here((to: string) => props.onReply(to));
  const list = !!e && (e.kind === "proposals" || e.kind === "menu") && menuItems(e).length > 0, login = e?.kind === "login";
  const text = e ? e.text.replace(/\n*^(?:建议：|Recommended: ).*$/m, "").trimEnd().replace(/[ \t]*(?:建议：|Recommended: )\*?[A-Z]\*?$/, "") : ""; // the option itself says that it is recommended
  const first = text.split("\n").find((l) => l.trim()) ?? "";
  // the question is the card's title, which takes no links: what it names is under it, to press
  const refs = login || list ? [] : [...new Map([...linkRepoRefs(first, (e?.options ?? []).join("\n")).matchAll(/\[([^\]\n]+)\]\((https?:[^)\s]+)\)|https?:\/\/[^\s)]+/g)].map((m) => [m[2] ?? m[0], m[1] ?? shortGitHubRefs(m[0])])).entries()];
  const title = login ? L("An AI account has to sign in", "有个 AI 账号需要登录") : list ? (e!.kind === "menu" ? L("What should be next?", "下一步做哪些？") : L("The team would like to do these", "团队想做这些事，可以吗？")) : props.item.question;
  const body = list ? "" : login ? text : text.slice(text.indexOf(first) + first.length).trim();
  const rec = e ? recommended(e) : null;
  const choices = e && !list ? choicesOf(e).slice(0, 12) : [];
  const words = (c: string) => optionText(e!, c).replace(new RegExp(`^\\s*${c}\\s*[:：.、)]?\\s*`, "i"), "") || choiceLabel(c), named = choices.some((c) => nameOf(words(c)).name);
  const quiet = (testID: string, label: string, press: () => void) => <Button testID={props.left ? undefined : testID} variant="ghost" size="sm" label={label} onPress={here(press)} />;
  return (
    <View style={{ gap: 14, padding: isWide() ? 26 : 18, paddingBottom: isWide() ? 18 : 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Text style={{ flex: 1, minWidth: 0, fontSize: textSize.note, color: colors.muted, numberOfLines: 1 }}>{e ? `${displayName(e.from)}${L(", ", "，")}${clock(e.ts)}` : L("Needs your decision", "等你决定")}</Text>
        <If when={props.nth}><Text testID="focus-nth" style={{ fontSize: textSize.note, color: colors.muted, fontVariant: ["tabular-nums"] }}>{props.nth}</Text></If>
      </View>
      <If when={props.item.unsent}>{(o) => (
        <View testID={`unsent-${ref}`} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 14, paddingRight: 6, paddingVertical: 6, borderRadius: corner.item, borderCurve: "continuous", backgroundColor: tints.danger }}>
          <Icon name="alert-triangle" size={15} tint={colors.danger} />
          <Text style={{ flex: 1, minWidth: 0, fontSize: textSize.note, lineHeight: 20, color: colors.text, numberOfLines: 2 }}>{L(`Not sent: ${choseText(o(), e, true)}`, `没发出去：${choseText(o(), e, true)}`)}</Text>
          <Button testID={`resend-${ref}`} size="sm" variant="secondary" label={L("Retry", "重试")} onPress={here(() => props.onRetry(o()))} />
        </View>
      )}</If>
      <Text testID="focus-title" style={{ userSelect: "text", fontSize: title.length > 48 ? textSize.title : textSize.display, lineHeight: title.length > 48 ? 28 : isWide() ? 34 : 30, fontWeight: "600", letterSpacing: -0.3, color: colors.text }}>{title}</Text>
      <If when={refs.length}>
        <View testID="focus-links" style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 4, marginTop: -6 }}>
          <Each of={refs}>{(x) => <Text role="link" onPress={() => void openUrl(x()[0]).catch(() => {})} style={{ fontSize: textSize.note, lineHeight: 20, color: colors.text, textDecorationLine: "underline", textDecorationColor: colors.faint, cursor: "pointer" }}>{x()[1]}</Text>}</Each>
        </View>
      </If>
      <If when={body}><View selectable testID="focus-body"><Rich text={body} context={(e?.options ?? []).join("\n")} /></View></If>
      <If when={e?.attachments?.length}><MediaRow hub={props.hub} paths={e?.attachments ?? []} gap={10} /></If>
      <If when={list}><ProposalList event={e!} selection={props.selection} done={false} onAnswer={onAnswer} onReply={onReply} /></If>
      <If when={login && /<code>|<授权码>/.test(text)}><LoginCode id={ref} onSubmit={(code) => onAnswer(ref, code)} /></If>
      <If when={choices.length}>
        <View style={{ gap: 8 }}>
          <Each of={choices}>{(c) => <ChoiceRow testID={props.left ? "" : `opt-${ref}-${c()}`} letter={/^[A-Z]$/i.test(c()) ? c().toUpperCase() : ""} text={words(c())} named={named} main={rec === c()} note={rec === c() ? L("Recommended", "推荐") : undefined} onPress={() => onAnswer(ref, c())} />}</Each>
        </View>
      </If>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 2, rowGap: touch ? 8 : 2, marginLeft: -12 }}>
        {quiet(`other-${ref}`, L("I have another idea", "我有别的想法"), () => onReply(ref))}
        <If when={ref.startsWith("D-")}>{quiet(`ignore-${ref}`, L("You decide", "你们定"), () => onAnswer(ref, IGNORE))}</If>
        <If when={props.item.task}>{quiet(`discuss-${ref}`, L("Talk it over first", "先聊聊"), () => discussTask(props.item.task!))}</If>
        <If when={props.item.task}>{quiet(`ask-task-${ref}`, L("See the task", "看任务"), () => props.onTask(props.item.task!))}</If>
        <If when={props.more}>{quiet("focus-next", L("Next one first", "先看下一件"), props.onNext)}</If>
      </View>
    </View>
  );
}

/** A heading between the parts of a page, quiet, on the left edge of the cards under it: the one look of it on every white page. */
const PartHead = (props: { text: string; detail?: string; /** What follows brings room of its own. */ tight?: boolean }) => (
  <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8, marginBottom: props.tight ? 4 : 8 }}>
    <Text role="header" style={{ fontSize: textSize.note, fontWeight: "500", color: colors.muted }}>{props.text}</Text>
    <If when={props.detail}><Text style={{ fontSize: textSize.note, color: colors.faint, fontVariant: ["tabular-nums"] }}>{props.detail}</Text></If>
  </View>
);

/** The first page: what waits for the owner, one thing at a time; then what the team is at, and what it finished. */
function Today(props: {
  hub: Hub; /** The conversation, whose message box says what is wrong with the connection, is not on screen. */ alone: () => boolean; queue: () => Waiting[]; target: () => string | null; onNext: () => void; selection: Map<string, Signal<Set<string>>>;
  onAnswer: (ref: string, choice: string) => void; onReply: (ref: string) => void; onTask: (id: string) => void; onMachine: (host: string) => void;
  onAccounts: () => void; onStart: (text: string) => void; onPrs: () => void; onReports: () => void; onSignIn: () => void;
  /** The answer that can still be taken back. */ last: () => Outgoing | undefined; onUndo: (o: Outgoing) => void; onRetry: (o: Outgoing) => void;
}) {
  const s = () => props.hub.status();
  const at = () => Math.max(0, props.queue().findIndex((w) => w.ref === props.target()));
  const now = () => props.queue()[at()];
  const nth = () => (props.queue().length > 1 ? L(`${at() + 1} of ${props.queue().length}`, `第 ${at() + 1} 件，共 ${props.queue().length} 件`) : "");
  const active = () => s()?.active ?? [];
  const rest = () => (s()?.recent ?? []).filter((t) => !active().some((a) => a.id === t.id));
  const queued = () => rest().filter((t) => isQueued(t.state));
  const ended = () => rest().filter((t) => t.state === "done" || t.state === "failed");
  const today = () => ended().filter((t) => dayKey(t.finished ?? t.updated ?? "") === dayKey(new Date().toISOString()));
  const lately = () => (today().length ? today() : ended()).slice(0, 6);
  const waitsFor = computed(() => whyQueued(props.hub));
  /** Nothing has been done here yet, or something the team needs is missing. */
  /** Nothing is known yet: no page kept on this device, and the server has not answered. */
  const reading = () => !now() && !s() && !(props.hub.loaded() && props.hub.asked());
  const fresh = () => !now() && (!s() || setupMissing(s()).length > 0 || (!active().length && !rest().length));
  const trouble = () => ["offline", "unauthorized", "blocked"].includes(props.hub.conn());
  const ready = () => prCounts(props.hub.prs().items);
  const gap = { borderRadius: corner.group, borderCurve: "continuous", backgroundColor: colors.surface } as const;
  const more = (testID: string, icon: IconName, label: string, value: string, press: () => void) => (
    <ListRow testID={testID} onPress={press} title={label} style={{ ...gap, minHeight: 52, paddingHorizontal: 16 }}>
      <Icon name={icon} size={18} tint={colors.text} /><Text style={{ flex: 1, fontSize: textSize.body, color: colors.text }}>{label}</Text>
      <Text style={{ fontSize: textSize.note, color: colors.muted }}>{value}</Text><Icon name="chevron" size={14} tint={colors.faint} />
    </ListRow>
  );
  const taken = () => { const o = props.last(); return o ? { o, text: choseText(o, props.hub.events().find((e) => e.ref === o.card!.ref && isAsk(e)) ?? props.hub.kept().find((e) => e.ref === o.card!.ref)) } : null; };
  const first = firstRead(reading), undo = fading(taken, 8);
  return (
    <View style={{ flex: 1 }}>
    <Scroll testID="today" fadingEdgeLength={LIST_FADE} style={{ flex: 1 }}>
      <View style={{ width: "100%", maxWidth: size.column, alignSelf: "center", gap: 26, paddingHorizontal: isWide() ? 32 : 16, paddingTop: isWide() ? 4 : 12, paddingBottom: 32 }}>
        {/* with nothing read yet the page itself says it, once */}
        <If when={props.alone() && trouble() && !(fresh() && props.hub.conn() === "offline" && !s())}>
          <View testID="today-connection" style={{ ...gap, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 12 }}>
            <Text style={{ flex: 1, fontSize: textSize.note, lineHeight: 20, color: colors.text }}>{props.hub.conn() === "unauthorized" ? L("Your session expired. Please sign in again.", "登录已过期，请重新登录。")
              : props.hub.conn() === "blocked" ? L(`This device’s IP ${props.hub.blockedIp()} is not on the allow-list. Add it in Settings, IP allow-list, on a device that can connect.`, `这台设备的 IP ${props.hub.blockedIp()} 不在 IP 白名单里。请在能连上的设备上打开“设置”的“IP 白名单”加上它。`)
                : troubleText(props.hub)}</Text>
            <If when={props.hub.conn() === "blocked"}><Button size="sm" label={L("Copy IP", "复制 IP")} onPress={() => void Clipboard.writeText(props.hub.blockedIp())} /></If>
            <If when={props.hub.conn() === "unauthorized"}><Button size="sm" variant="primary" label={L("Sign in again", "重新登录")} onPress={props.onSignIn} /></If>
          </View>
        </If>
        <View style={{ gap: 26 }}>
        <If when={first.places()}><View style={first.left()}><Skeleton testID="today-reading" label={L("Loading", "正在读取")} card rows={3} /></View></If>
        <If when={!reading()}><View style={{ gap: 26, opacity: first.content }}>
        <If when={fresh()} else={
          <Swap testID={now() ? `ask-card-${now()!.ref}` : "all-clear"} value={{ w: now(), nth: nth(), more: props.queue().length > 1 }} id={({ w }) => (w ? `${w.ref}:${w.event?.id ?? ""}` : "")} same={(a, b) => a.w?.ref === b.w?.ref} style={{ borderRadius: corner.dialog, borderCurve: "continuous", backgroundColor: colors.surface }}>{(at, left) => <If when={at().w} else={
            <View style={{ gap: 6, padding: isWide() ? 26 : 18 }}>
              <Text style={{ fontSize: textSize.title, lineHeight: 29, fontWeight: "600", letterSpacing: -0.2, color: colors.text }}>{L("Nothing waits for you", "没有等你决定的事")}</Text>
              <Text style={{ fontSize: textSize.body, lineHeight: 21, color: colors.muted }}>{active().length ? L("The team goes on. What needs you shows up here.", "团队接着干活，有要你定的事会放到这里。") : L("The team is free. Tell it what to do next.", "团队现在闲着，可以告诉它接下来做什么。")}</Text>
            </View>
          }>
              {(w) => <FocusCard hub={props.hub} item={w()} left={left()} nth={at().nth} more={at().more} onRetry={props.onRetry} onNext={props.onNext} onAnswer={props.onAnswer} onReply={props.onReply} onTask={props.onTask} selection={props.selection} />}
          </If>}</Swap>
        }>
          <Welcome hub={props.hub} onAccounts={props.onAccounts} onStart={props.onStart} />
        </If>

        <If when={active().length}>
          <View testID="today-active">
            <PartHead text={L("In progress", "进行中")} />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
              <Each of={active()} key={(t) => t.id}>{(t) => {
                const plan = () => t().activity?.plan ?? [];
                const doing = () => plan().find((p) => p.state === "active")?.text ?? activityLine(t().activity)?.text ?? "";
                return (
                  <ListRow testID={`doing-${t().id}`} onPress={() => props.onTask(t().id)} title={t().title} menu={taskMenu(props.hub, t().id)}
                    style={{ ...taskCardBox(), flexGrow: 1, flexShrink: 1, flexBasis: 250, minWidth: 0 }}>
                    <TaskCard title={t().title} time={since(t().started)} plan={plan()} note={[displayName(t().agent), doing()].filter(Boolean).join(L(", ", "，"))} />
                  </ListRow>
                );
              }}</Each>
            </View>
          </View>
        </If>

        <If when={queued().length}>
          <View testID="today-queued">
            <PartHead text={L("Queued", "排队中")} detail={String(queued().length)} />
            <If when={waitsFor()}>{(r) => <View style={{ ...gap, paddingHorizontal: 18, paddingVertical: 14, marginBottom: 6 }}><QueueNote testID="side-queue-why" reason={r()} onAccounts={props.onAccounts} /></View>}</If>
            <Each of={queued()} key={(t) => t.id}>{(t) => (
              <ListRow testID={`queued-${t().id}`} onPress={() => props.onTask(t().id)} title={t().title} menu={taskMenu(props.hub, t().id)}>
                <TaskLine quiet state={t().state} title={t().title} note={t().state === "nohost" ? L(`Waiting for ${needsLabel(t().needs)}`, `等 ${needsLabel(t().needs)}`) : t().state === "inbox" ? "" : taskStates()[t().state ?? ""]?.[0] ?? ""} />
              </ListRow>
            )}</Each>
          </View>
        </If>

        <If when={lately().length}>
          <View testID="today-done">
            <PartHead text={today().length ? L("Finished today", "今天做完的") : L("Finished lately", "最近做完的")} />
            <Each of={lately()} key={(t) => t.id}>{(t) => (
              <ListRow testID={`ended-${t().id}`} onPress={() => props.onTask(t().id)} title={t().title}>
                <TaskLine state={t().state} title={t().title} note={t().state === "failed" ? "" : t().summary ?? displayName(t().agent)} time={clock(t().finished ?? t().updated ?? "")} />
              </ListRow>
            )}</Each>
          </View>
        </If>

        <If when={s()?.hosts.length}>
          <View testID="today-machines">
            <PartHead text={L("Computers", "电脑")} />
            <Each of={s()?.hosts ?? []} key={(h) => h.host}>{(h) => (
              <ListRow testID={`machine-${h().host}`} onPress={() => props.onMachine(h().host)} title={h().host}>
                <View style={{ width: 16, alignItems: "center" }}><Indicator status="online" /></View>
                <Text style={{ flexShrink: 1, minWidth: 0, fontSize: textSize.body, color: colors.text, numberOfLines: 1 }}>{h().host}</Text>
                <Text style={{ flex: 1, minWidth: 0, fontSize: textSize.note, color: colors.muted, numberOfLines: 1 }}>{(h().busy ?? 0) > 0 ? L(`${h().busy} running`, `${h().busy} 个任务在跑`) : L("Free", "空闲")}</Text>
                <Text style={{ fontSize: textSize.note, color: colors.muted, fontVariant: ["tabular-nums"] }}>{L(`Load ${loadOf(h())}%`, `负载 ${loadOf(h())}%`)}</Text>
              </ListRow>
            )}</Each>
          </View>
        </If>

        </View></If>
        </View>

        {/* a phone's tabs are four: the other two pages are reached from here */}
        <If when={!isWide()}>
          <View style={{ gap: 8 }}>
            {more("today-prs", "git-pr", "PR", ready().ready ? L(`${ready().ready} ready`, `${ready().ready} 个可合并`) : "", props.onPrs)}
            {more("today-reports", "document", L("Reports", "报告"), "", props.onReports)}
          </View>
        </If>
      </View>
    </Scroll>
    {/* the answer just given, while it can be taken back: over the page's foot, so nothing moves for it */}
    <If when={undo.value()}>
      {(t) => (
        <View style={{ position: "absolute", left: 16, right: 16, bottom: isWide() ? 20 : 12, alignItems: "center", pointerEvents: "box-none" }}>
          <View testID="today-undo" style={{ maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 6, minHeight: size.control, paddingLeft: 16, paddingRight: 6, ...noticeGlass(size.control / 2), backgroundColor: alpha(colors.popover, 0.96), ...undo.look() }}>
            <Text style={{ flexShrink: 1, minWidth: 0, fontSize: textSize.note, lineHeight: 20, color: colors.text, numberOfLines: 1 }}>{t().text}</Text>
            <Button testID="today-undo-press" variant="ghost" size="sm" label={L("Undo", "撤回")} onPress={() => props.onUndo(t().o)} />
          </View>
        </View>
      )}
    </If>
    </View>
  );
}

/** The pages of the app's first level: a column at the window's left, or a phone's tabs. */
type PageKey = "today" | "chat" | "tasks" | "prs" | "reports" | "search" | "team";
const PAGES = (): Record<PageKey, [string, IconName]> => ({
  today: [L("Today", "今天"), "clock"], chat: [L("Chat", "会话"), "chat"], tasks: [L("Tasks", "任务"), "layers"], prs: ["PR", "git-pr"],
  reports: [L("Reports", "报告"), "document"], search: [L("Search", "搜索"), "search"], team: [L("Settings", "设置"), "settings"],
});

function PageButton(props: { page: PageKey; on: boolean; count?: number; onPress: () => void; tab?: boolean }) {
  const look = () => PAGES()[props.page];
  return (
    <View role={props.tab ? "tab" : "button"} testID={`page-${props.page}-open`} accessibilityLabel={props.count ? `${look()[0]}${L(", ", "，")}${props.count}` : look()[0]} accessibilityState={{ selected: props.on }} onPress={props.onPress}
      hoverStyle={props.on || props.tab ? undefined : { backgroundColor: colors.glassHover }} activeStyle={{ opacity: 0.7 }} focusVisibleStyle={focusRing()}
      style={{ ...(props.tab ? { flex: 1, minHeight: 50 } : { minHeight: 60 }), alignItems: "center", justifyContent: "center", gap: 4, borderRadius: corner.item, borderCurve: "continuous", cursor: "pointer", backgroundColor: props.on && !props.tab ? pickedFill() : "transparent", ...eases("background-color") }}>
      <View style={{ position: "relative" }}>
        <Icon name={look()[1]} size={props.tab ? 23 : 21} weight={props.on ? 2 : 1.75} tint={props.on ? colors.text : colors.muted} />
        {/* in a phone's bar the number keeps clear of the hairline over it, and of the icon's own lines */}
        <If when={props.count}><View style={{ position: "absolute", ...(props.tab ? { left: 12, top: -8, padding: 2, borderRadius: corner.round, backgroundColor: colors.background } : { left: 14, top: -8 }) }}><Count testID={`page-${props.page}-count`} value={props.count ?? 0} /></View></If>
      </View>
      <Text style={{ fontSize: textSize.small, lineHeight: 16, fontWeight: props.on ? "600" : "400", color: props.on ? colors.text : colors.muted, numberOfLines: 1 }}>{look()[0]}</Text>
    </View>
  );
}

/** The window's left column: the pages, and at its foot the account. */
function Rail(props: { at: () => PageKey | null; waits: () => number; /** The conversation is one of the pages, with this many unread; null where it sits beside them. */ unread: () => number | null; onGo: (p: PageKey) => void; hub: Hub; onRestart: () => void; onSettings: () => void; onRules: () => void; reads: MessageReads }) {
  const pages = (): PageKey[] => ["today", ...(props.unread() === null ? [] : ["chat" as const]), "tasks", "prs", "reports", "search", "team"];
  return (
    <View testID="rail" role="tablist" accessibilityLabel={L("Pages", "页面")} style={{ flex: 1, minWidth: 0 }}>
      {/* macOS draws the window's three buttons over this corner */}
      <View desktop={{ windowDrag: true }} style={{ height: platform.os === "macos" && hasWindow ? 92 : 72, paddingTop: platform.os === "macos" && hasWindow ? 40 : 14, alignItems: "center", justifyContent: "center" }}>
        <Mark size={28} />
      </View>
      <Scroll testID="rail-pages" style={{ flex: 1 }}>
        <View style={{ gap: 6, paddingHorizontal: 10 }}>
          <Each of={pages()} key={(p) => p}>{(p) => <PageButton page={p()} on={props.at() === p()} count={(p() === "today" ? props.waits() : p() === "chat" ? props.unread() : 0) || undefined} onPress={() => props.onGo(p())} />}</Each>
        </View>
      </Scroll>
      <UpdateRow onRestart={props.onRestart} />
      <View style={{ paddingHorizontal: 10, paddingBottom: touch ? Math.max(10, safeArea().bottom) : 12 }}>
        <UserMenu column hub={props.hub} onSettings={props.onSettings} onRules={props.onRules} reads={props.reads} />
      </View>
    </View>
  );
}

/** A phone's pages, at the foot of the screen. */
function Tabs(props: { at: () => PageKey; waits: () => number; unread: () => number; onGo: (p: PageKey) => void; onHeight?: (h: number) => void; /** The keyboard lies over all of it. */ covered?: () => boolean }) {
  const covered = () => !!props.covered?.();
  const pages: PageKey[] = ["today", "chat", "tasks", "team"];
  return (
    <View testID="tabs" role="tablist" onLayout={({ bounds }) => props.onHeight?.(bounds.size.height)}
      accessibilityElementsHidden={covered()} importantForAccessibility={covered() ? "no-hide-descendants" : "auto"}
      style={{ flexDirection: "row", paddingHorizontal: 8, paddingTop: 8, paddingBottom: Math.max(6, safeArea().bottom), borderTopWidth: 0.5, borderTopColor: colors.line, backgroundColor: colors.background }}>
      <Each of={pages}>{(p) => <PageButton tab page={p()} on={props.at() === p()} count={(p() === "today" ? props.waits() : p() === "chat" ? props.unread() : 0) || undefined} onPress={() => props.onGo(p())} />}</Each>
    </View>
  );
}

/** What the conversation shows: everything, or one channel; and marking it read. */
function ChannelPicker(props: { channels: Channels; reads: MessageReads; at: () => string | null; onPick: (slug: string | null) => void; children: JSX.Element }) {
  const list = () => props.channels.list().filter((c) => c.status === "active");
  const unread = (slug: string | null) => { const c = slug ? props.channels.list().find((x) => x.slug === slug) : undefined; return c ? props.channels.unread(c) : slug ? 0 : props.reads.main().length; };
  const row = (slug: string | null, label: string) => (
    <MenuRow testID={`channel-${slug ?? "main"}`} label={label} checked={props.at() === slug} detail={unread(slug) ? L(`${unread(slug)} unread`, `${unread(slug)} 条未读`) : undefined} onSelect={() => props.onPick(slug)} />
  );
  return (
    <Menu align="start" offset={6} margin={8} popupStyle={menuBox()} popupStartingStyle={menuEnter("top")} popupEndingStyle={menuLeave} trigger={props.children}>
      <MenuPanel>
        {row(null, L("Everything", "全部"))}
        <Each of={list()} key={(c) => c.slug}>{(c) => row(c().slug, `# ${c().name}`)}</Each>
        <MenuSep />
        <MenuRow testID="read-all" icon="check" disabled={!props.reads.main().length} label={L("Mark all as read", "全部标为已读")} onSelect={props.reads.all} />
      </MenuPanel>
    </Menu>
  );
}

function UserMenu(props: { /** In the narrow column of pages: a picture over a word. */ column?: boolean; hub: Hub; onSettings: () => void; onRules: () => void; reads: MessageReads }) {
  /** The signed-in account: its email, shown as the local part where there is little room. */
  const email = props.hub.account;
  const account = () => email().split("@")[0] ?? "";
  // A pointer gets a compact popup at the trigger; a finger gets the sheet at the bottom with rows it can hit. A phone's
  // browser counts too; a tablet's keeps the popup, as `Menu` makes no sheet of a window that wide.
  const touch = platform.os === "ios" || platform.os === "android" || platform.idiom === "phone";
  /** iOS shows the system's own pull-down menu (`MenuButton`'s UIMenu) instead of the drawn one below. */
  const ios = platform.os === "ios";
  const m = touch
    ? { row: 52, padX: 16, gap: 12, icon: 20, label: textSize.body, value: textSize.note, avatar: 44, name: textSize.title, mail: textSize.note, seg: 44, segH: 44, sepX: 12 }
    // desktops: the shared menu row's measures (`menuRow`)
    : { row: menuRow.height, padX: menuRow.padX, gap: menuRow.gap, icon: menuRow.icon, label: menuRow.label.fontSize, value: font.xs, avatar: 30, name: font.sm, mail: font.xs, seg: 26, segH: 22, sepX: menuRow.padX };
  const sheet = (): ViewStyle => ({ left: 12, right: 12, bottom: Math.max(12, safeArea().bottom), padding: 12 });
  const surface = (): ViewStyle => touch
    // Android and phone browsers: opaque, as the sheet sits over the page's own rows.
    ? { backgroundColor: colors.raised, borderRadius: corner.sheet, borderCurve: "continuous", boxShadow: "0 10px 40px rgba(0,0,0,0.18)", ...sheet() }
    // No minWidth here: the language submenu takes this same style and should fit its rows; the menu gets its width from its header.
    // Windows: a popup's layer does not see the window under it, so its blur has nothing to blur; it stays all but opaque.
    // The web: the blur left the page's text readable through the menu, so that one is all but opaque too.
    : { ...glass(colors.surface, 12), ...(platform.os === "windows" ? { backgroundColor: alpha(colors.surface, 0.96) } : platform.os === "web" ? { backgroundColor: alpha(colors.popover, 0.985) } : {}), padding: 5 };
  const row = (): ViewStyle => ({ flexDirection: "row", alignItems: "center", gap: m.gap, ...(touch ? { minHeight: m.row, paddingVertical: 12 } : { height: m.row }), paddingHorizontal: m.padX, borderRadius: touch ? corner.control : corner.badge, borderCurve: "continuous" });
  const label = (text: string) => <Text style={{ flex: 1, minWidth: 0, fontSize: m.label, color: colors.text, ...(touch ? {} : { numberOfLines: 1 }) }}>{text}</Text>;
  const lead = (name: IconName) => <Icon name={name} size={m.icon} tint={colors.muted} />;
  const sep = () => <MenuSep />;
  /** A group of rows on the drawn sheet. */
  const group = () => colors.surface;
  /** One appearance of the account menu's segments: Auto (the system's, as it switches), Light or Dark. */
  const appearance = (pref: ThemePref, icon: IconName) => (
    <MenuItem testID={`theme-${pref}`} accessibilityLabel={themeTitle(pref)}
      role="menuitemradio" checked={themePref() === pref} closeOnSelect={false}
      onSelect={() => { if (themePref() !== pref) setTheme(pref); }}
      activeStyle={themePref() === pref ? undefined : hovered()}
      style={{ ...(touch ? { flex: 1, minHeight: m.segH, flexDirection: "row", gap: 8, padding: 8 } : { width: m.seg, height: m.segH }), alignItems: "center", justifyContent: "center", borderRadius: corner.round, borderCurve: "circular" }}>
      <Icon name={icon} size={touch ? 20 : 14} tint={themePref() === pref ? colors.text : colors.muted} />
      <If when={touch}><Text style={{ fontSize: textSize.body, color: themePref() === pref ? colors.text : colors.muted }}>{themeTitle(pref)}</Text></If>
    </MenuItem>
  );
  const radio = (text: string, on: () => boolean, pick: () => void, testID: string) => (
    <MenuItem testID={testID} role="menuitemradio" checked={on()} onSelect={() => !on() && pick()} hoverStyle={menuRowHover()} activeStyle={menuRowHover()} style={{ ...row(), ...(touch ? { backgroundColor: group(), marginTop: 4 } : { minWidth: 136 }) }}>
      {label(text)}
      <View style={{ width: m.icon }}>
        <If when={on()}>
          <Icon name="check" size={m.icon - 2} tint={colors.text} />
        </If>
      </View>
    </MenuItem>
  );
  const menuLabel = () => L("Account menu", "用户菜单");
  /** The menu is open: its trigger keeps its hover fill meanwhile, so the bar reads as the one the menu belongs to. */
  const menuShown = signal(false);
  /** Exact laid-out width of the trigger, so that the popup lines up with its edges. */
  const triggerWidth = signal(220);
  const triggerStyle = (): ViewStyle => ({ ...(menuShown() ? hovered() : {}), width: "100%", flexDirection: "row", alignItems: "center", gap: 8, minHeight: touch ? 44 : 36, paddingLeft: 10, paddingRight: 10, borderRadius: radius.control, borderCurve: "continuous", ...(props.column ? { flexDirection: "column", justifyContent: "center", gap: 3, minHeight: 56, paddingLeft: 4, paddingRight: 4, borderRadius: corner.item } : {}) });
  const triggerContent = () => props.column ? <>
    <Icon name="user" size={20} tint={colors.muted} />
    <Text testID="user-account" style={{ maxWidth: "100%", fontSize: textSize.small, lineHeight: 16, color: colors.muted, numberOfLines: 1 }}>{account() || L("Account", "账号")}</Text>
  </> : <>
    <Text testID="user-account" style={{ flex: 1, fontSize: textSize.note, fontWeight: "500", color: colors.text, numberOfLines: 1 }}>{account() || L("Account", "账号")}</Text>
    <Icon name="chevron-up" size={12} tint={colors.faint} />
  </>;
  if (ios) {
    /** iOS: the system sheet: the appearance as segments, then one card of rows. The languages are a page behind their row. */
    const open = signal(false);
    const page = signal<"menu" | "language">("menu");
    /** The page's height, which the sheet rests at and moves to as the page changes (an estimate until it is laid out). */
    const height = signal(320);
    /** There was something to mark as read when the sheet opened: read then, so the row does not go as the sheet closes. */
    const unread = signal(false);
    const show = () => { Keyboard.dismiss(); page.set("menu"); unread.set(props.reads.main().length > 0); open.set(true); };
    dialogLayer(open, () => open.set(false));
    /** Closes the sheet, then does what the row is for. */
    const then = (work: () => void) => () => { open.set(false); work(); };
    const icon = (name: IconName) => <Icon name={name} size={20} tint={colors.muted} />;
    // A component, so its color follows the appearance as it is switched on the sheet itself.
    const Heading = (p: { text: string }) => <Text style={{ fontSize: textSize.title, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{p.text}</Text>;
    return (
      <>
        <View role="button" testID="user-menu" accessibilityLabel={menuLabel()} onPress={show} activeStyle={hovered()} style={triggerStyle()}>
          {triggerContent()}
        </View>
        {/* The system's own sheet (UIKit): as tall as its rows, with the grabber, and on iOS 26 its floating glass. */}
        <Dialog
          open={open()}
          onOpenChange={({ open: o }) => open.set(o)}
          presentation="pageSheet"
          detents={[{ height: height() }]}
          grabber
          accessibilityLabel={menuLabel()}
        >
          {/* The sheet's glass alone leaves the page behind readable between the rows: a wash over it. It
              goes on under the home indicator, below the dialog's content; the sheet clips it. */}
          <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: -80, backgroundColor: alpha(colors.popover, 0.92), pointerEvents: "none" }} />
          <View testID="user-sheet" onLayout={({ bounds }) => height.set(Math.ceil(bounds.size.height))} style={{ paddingTop: 28, paddingBottom: 4 }}>
            <If when={page() === "language"} else={
              <View style={{ gap: 16 }}>
                <View style={{ gap: 2, paddingHorizontal: 20, paddingTop: 4 }}>
                  <Heading text={account() || L("Account", "账号")} />
                  <If when={email()}>
                    <Text style={{ fontSize: textSize.note, color: colors.muted, numberOfLines: 1 }}>{email()}</Text>
                  </If>
                </View>
                <View style={{ paddingHorizontal: 16 }}><AppearanceSegments glass testID="theme" /></View>
                <Section glass>
                  <SetRow first label={L("Settings", "设置")} leading={icon("settings")} inset={48} chevron onPress={then(props.onSettings)} testID="settings" />
                  <SetRow label={L("Rules & memory", "规则与记忆")} leading={icon("scroll")} inset={48} chevron onPress={then(props.onRules)} testID="menu-memory" />
                  <SetRow glass label={L("Language", "语言")} leading={icon("globe")} inset={48} value={LANGS.find((l) => l.id === lang())?.label} chevron onPress={() => page.set("language")} testID="menu-language" />
                  <If when={unread()}>
                    <SetRow label={L("Mark all as read", "全部已读")} leading={icon("check")} inset={48} onPress={then(props.reads.all)} testID="mark-all-read" />
                  </If>
                </Section>
              </View>
            }>
              <PopIn side="right">
                <View style={{ gap: 12 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 8, paddingRight: 20 }}>
                    <View role="button" testID="menu-language-back" accessibilityLabel={L("Back", "返回")} onPress={() => page.set("menu")} activeStyle={hovered()}
                      style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: corner.round }}>
                      <Icon name="back" size={20} tint={colors.text} />
                    </View>
                    <Heading text={L("Language", "语言")} />
                  </View>
                  <Section glass>
                    <Choices label={L("Language", "语言")}
                      choices={LANGS.map((l) => ({ id: l.id, label: l.label, testID: `menu-lang-${l.id}` }))}
                      selected={lang()}
                      onPick={(id) => { pickLang(id); page.set("menu"); }} />
                  </Section>
                </View>
              </PopIn>
            </If>
          </View>
        </Dialog>
      </>
    );
  }
  return (
    <Menu
      // The trigger sits at the foot of the column of pages: the menu always opens above it.
      placement="top"
      align="start"
      // Opening the account menu (settings, theme, language) on a phone hides the keyboard first.
      onOpenChange={(e) => { menuShown.set(e.open); if (e.open) Keyboard.dismiss(); }}
      offset={6}
      margin={8}
      // On a desktop the popup box carries the glass and its shadow, which a surface inside it would have clipped.
      popupStyle={touch ? surface() : menuBox(surface())}
      popupStartingStyle={touch ? undefined : menuEnter("top")} popupEndingStyle={menuLeave}
      backdropClass="bg-scrim"
      trigger={
        <View
          role="button"
          testID="user-menu"
          accessibilityLabel={menuLabel()}
          hoverStyle={hovered()}
          onLayout={({ bounds }) => { if (bounds.size.width > 0) triggerWidth.set(Math.round(bounds.size.width)); }}
          style={triggerStyle()}
        >
          {triggerContent()}
        </View>
      }
    >
      <View style={touch ? undefined : { width: Math.max(216, triggerWidth() - 10) /* room for most emails */ }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: touch ? 12 : 10, paddingHorizontal: m.padX, paddingTop: touch ? 12 : 6, paddingBottom: touch ? 24 : 7 }}>
        <View style={{ flex: 1, minWidth: 0, gap: touch ? 4 : 1 }}>
          <Text style={{ fontSize: m.name, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{account() || L("Account", "账号")}</Text>
          <If when={email()}>
            <Text style={{ fontSize: m.mail, color: colors.muted, numberOfLines: 1 }}>{email()}</Text>
          </If>
        </View>
      </View>
      <If when={!touch}>{sep()}</If>
      <View style={touch ? { backgroundColor: group(), borderRadius: corner.control, borderCurve: "continuous" } : {}}>
        <MenuItem testID="mark-all-read" disabled={!props.reads.main().length} onSelect={props.reads.all} hoverStyle={menuRowHover()} activeStyle={menuRowHover()} disabledStyle={{ opacity: 0.4 }} style={row()}>
          {lead("check")}{label(L("Mark all as read", "全部已读"))}
        </MenuItem>
        <MenuItem testID="menu-memory" onSelect={props.onRules} hoverStyle={menuRowHover()} activeStyle={menuRowHover()} style={row()}>
          {lead("scroll")}{label(L("Rules & memory", "规则与记忆"))}
        </MenuItem>
        <MenuItem testID="settings" onSelect={props.onSettings} hoverStyle={menuRowHover()} activeStyle={menuRowHover()} style={row()}>
          {lead("settings")}
          {label(L("Settings…", "设置…"))}
          <If when={touch} else={<Text style={{ fontSize: textSize.small, color: colors.faint }}>{keymap.label("mod+,")}</Text>}><Icon name="chevron" size={14} tint={colors.faint} /></If>
        </MenuItem>
        <Submenu offset={4}
          trigger={<View testID="menu-language" hoverStyle={menuRowHover()} activeStyle={menuRowHover()} style={row()}>
            {lead("globe")}
            {label(L("Language", "语言"))}
            <Text style={{ fontSize: m.value, color: colors.muted }}>{LANGS.find((l) => l.id === lang())?.label ?? "English"}</Text>
            <Icon name="chevron" size={touch ? 14 : 12} tint={colors.faint} />
          </View>}
          back={<View testID="menu-language-back" activeStyle={hovered()} style={row()}><Icon name="back" size={m.icon} tint={colors.muted} />{label(L("Back", "返回"))}</View>}>
          <PopIn side="right">
            <Each of={LANGS}>{(l) => radio(l().label, () => lang() === l().id, () => pickLang(l().id), `menu-lang-${l().id}`)}</Each>
          </PopIn>
        </Submenu>
      </View>
      <View style={touch ? { gap: 8, paddingTop: 16, paddingHorizontal: 4 } : { ...row(), height: 34 }}>
        <If when={!touch}>{lead(isDark() ? "moon" : "sun")}</If>
        <Text style={{ ...(touch ? { paddingHorizontal: 12 } : { flex: 1 }), fontSize: textSize.note, color: touch ? colors.muted : colors.text }}>{L("Appearance", "外观")}</Text>
        <SegmentGroove at={THEME_PREFS.indexOf(themePref())} of={THEME_PREFS.length} gap={touch ? 4 : 2}>
          {appearance("system", "sun-moon")}
          {appearance("light", "sun")}
          {appearance("dark", "moon")}
        </SegmentGroove>
      </View>
      </View>
    </Menu>
  );
}

// ---------------------------------------------------------------- app updates

const appUpdate = signal<UpdateState>({ kind: "none" });
const shellUpdate = signal<ShellUpdateState | null>(null);
const updates = createUpdates(
  {
    check: checkForUpdate,
    download: (progress) => downloadUpdate((p) => progress?.(p.total && p.total > 0 ? Math.min(100, p.received / p.total * 100) : null)),
    install: installAndRestart, open: async (url) => { if (!(await openUrl(url)).opened) throw new Error(L("Could not open the update link", "无法打开更新链接")); },
    // OTA: a signed package of the app's code. Phones cannot restart an app, so there it runs from the next launch.
    packages: { check: checkForPackage, download: () => downloadPackage(), restart: platform.os === "ios" || platform.os === "android" ? null : restartToPackage },
  },
  (state) => appUpdate.set(state),
  // iOS takes code by OTA only: its App Store build may still be in review when a release ships, so no shell offer.
  { onShell: (state) => shellUpdate.set(state), offerShell: platform.os !== "ios" },
);
/**
 * NSH's built-in update window (Sparkle-style): the new app version, its release notes, Skip This Version, Remind Me
 * Later and Install Update, then the download and Install and Relaunch. It keeps the owner's skip and "install
 * automatically" choices itself. Desktop only: phones get new code by OTA and never a store prompt. Shells built before
 * NSH had it still run this code (OTA), so it is looked up rather than imported, and they keep the Settings button.
 */
const promptForUpdate = platform.os === "macos" || platform.os === "windows" || platform.os === "linux"
  ? (nshUpdater as { promptForUpdate?: (options?: { quiet?: boolean; locale?: string }) => Promise<void> }).promptForUpdate
  : undefined;
/** Remind Me Later waits a day, as Sparkle's default schedule does; the hourly OTA check stays silent. */
const PROMPT_EVERY_MS = 24 * 60 * 60 * 1000;
const askForUpdate = (quiet: boolean) => Promise.resolve(promptForUpdate?.({ quiet, locale: lang() === "zh" ? "zh-CN" : "en" })).catch(() => {});

/** The first check waits for the app to settle; nsh/updater answers null where apps do not update (the web, a dev run). */
function watchUpdates() {
  const first = setTimeout(() => void updates.check(), 5000);
  const timer = setInterval(() => void updates.check(), CHECK_EVERY_MS);
  // The window asks after the OTA check, so a release it covers is already downloaded behind it.
  const prompt = promptForUpdate ? setTimeout(() => void askForUpdate(true), 15000) : undefined;
  const daily = promptForUpdate ? setInterval(() => void askForUpdate(true), PROMPT_EVERY_MS) : undefined;
  cleanup(() => { clearTimeout(first); clearInterval(timer); clearTimeout(prompt); clearInterval(daily); });
}

/** Above the account at the foot of the pages, only when there is something to press. */
function UpdateRow(props: { onRestart: () => void }) {
  const state = () => appUpdate();
  const version = () => { const u = state(); return u.kind === "none" ? "" : u.version; };
  const label = () => {
    const u = state();
    if (u.kind === "link") return L(`Download ${u.version}`, `下载新版本 ${u.version}`);
    if (u.kind === "installing") return L("Updating…", "正在更新…");
    if (u.kind === "failed") return L("Update failed. Click to retry.", "更新失败，点此重试");
    return L(`Restart to update to ${version()}`, `重启以更新到 ${version()}`);
  };
  const press = () => {
    const u = state();
    if (u.kind === "link") void openUrl(u.url).catch(() => {});
    else if (u.kind !== "installing") props.onRestart();
  };
  return (
    <If when={state().kind !== "none" && state().kind !== "staged"}>
      <View
        role="button"
        testID="app-update"
        accessibilityLabel={label()}
        onPress={press}
        class="active:bg-raised"
        style={{ minHeight: touch ? 44 : 36, justifyContent: "center", gap: 2, paddingHorizontal: 18, paddingVertical: 6, borderTopWidth: 1, borderTopColor: alpha(colors.text, 0.08) }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <If when={state().kind === "installing"}>
            <Spinner size={12} tint={colors.muted} />
          </If>
          <Text style={{ flexShrink: 1, fontSize: textSize.note, color: state().kind === "installing" ? colors.muted : colors.info, numberOfLines: 1 }}>{label()}</Text>
        </View>
        <If when={state().kind === "failed"}>
          <Text style={{ fontSize: textSize.small, lineHeight: 16, color: colors.muted, numberOfLines: 2 }}>{(state() as { message?: string }).message}</Text>
        </If>
      </View>
    </If>
  );
}

// ---------------------------------------------------------------- team settings

/** A stepper for one machine's task priority: higher takes tasks first, 0 is the default, negative only when others can't. */
function PriorityInput(props: { host: string; value: number; onChange: (value: number) => void }) {
  return (
    <NumberField
      testID={`priority-${props.host}`}
      accessibilityLabel={L(`Task priority of ${props.host}`, `${props.host} 的任务优先级`)}
      value={props.value}
      min={-10}
      max={10}
      onChange={(value) => { if (value >= -10 && value <= 10 && value !== props.value) props.onChange(value); }}
    />
  );
}
/** Machine priority rows: changes stay a local draft until Save sends them in one write (clicks never write). */
/** Marks the fleet's primary wherever machines are listed. */
function PrimaryBadge(props: { host: string }) {
  return (
    <View testID={`primary-${props.host}`} accessibilityLabel={L(`${props.host} is the primary`, `${props.host} 是主机`)}>
      <Badge label={L("Primary", "主机")} variant="info" size="sm" />
    </View>
  );
}

function HostPriorityRows(props: { hosts: { host: string; priority: number; primary?: boolean }[]; settings: Settings; row: (host: string, index: number, input: JSX.Element, primary: boolean) => JSX.Element }) {
  const draft = props.settings.drafts.priority;
  const busy = signal(false);
  const value = (h: { host: string; priority: number }) => draft()[h.host] ?? h.priority;
  const changed = () => Object.entries(draft()).filter(([host, v]) => props.hosts.find((h) => h.host === host)?.priority !== v);
  const commit = async () => {
    const table = Object.fromEntries(changed());
    if (!Object.keys(table).length || busy()) return;
    busy.set(true);
    if (await props.settings.save({ fleet: { host_priority: table } })) dropSaved(draft, table);
    busy.set(false);
  };
  return (
    <>
      <Each of={props.hosts}>
        {(h, i) => props.row(h().host, i(), (
          <PriorityInput host={h().host} value={value(h())} onChange={(v) => setDraft(draft, h().host, v, h().priority)} />
        ), !!h().primary)}
      </Each>
      <If when={changed().length > 0}>
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8, paddingHorizontal: 16, paddingVertical: 12 }}>
          <Button testID="priority-reset" label={L("Discard", "放弃")} variant="ghost" disabled={busy()} onPress={() => draft.set({})} />
          <Button testID="priority-save" label={L("Save", "保存")} variant="primary" disabled={busy()} onPress={commit} />
        </View>
      </If>
    </>
  );
}
type HostRow = { host: string; priority: number; primary?: boolean; tags?: string[]; caps?: string[] };
/** What a machine can do, as the scheduler sees it: its OS plus every tag it reported (detected or the owner's). */
const hostAbilities = (h: HostRow) => [...new Set((h.caps ?? []).filter((c) => !/^(host|arch|cli):/.test(c)).map((c) => c.replace(/^os:/, "")))];
const tagsText = (tags: string[] | undefined) => (tags ?? []).join(", ");
const tagsList = (text: string) => [...new Set(text.split(/[\s,]+/).map((t) => t.trim().toLowerCase()).filter(Boolean))];
/** Machine tags: what each machine can do (Android emulator, iOS simulator, Windows guest, benchmarks…). Tasks name a tag in
 *  `requires`, so the scheduler only sends Android work to a machine tagged android. Edits stay a draft until Save, which
 *  sits in the row being edited: with several machines the end of the list is out of sight. */
function HostTagRows(props: { hosts: HostRow[]; settings: Settings }) {
  const draft = props.settings.drafts.tags, from = props.settings.drafts.tagsFrom;
  const saving = signal<string[]>([]);
  const changed = (h: HostRow) => draft()[h.host] !== undefined && tagsText(tagsList(draft()[h.host])) !== tagsText(h.tags);
  const commit = async (h: HostRow) => {
    const { host } = h;
    if (!changed(h) || saving().includes(host)) return;
    const text = draft()[host], to = tagsList(text), change = listChange(from[host] ?? h.tags ?? [], to);
    saving.update((s) => [...s, host]);
    if (await props.settings.save((now) => ({ fleet: { host_tags: { [host]: change(now.effective.hosts?.find((x) => x.host === host)?.tags ?? []) } } }))) { from[host] = to; dropSaved(draft, { [host]: text }); }
    saving.update((s) => s.filter((x) => x !== host));
  };
  return (
    <Each of={props.hosts} key={(h) => h.host}>
      {(h, i) => {
        const shown = () => draft()[h().host] ?? tagsText(h().tags);
        let input: InputRef | undefined;
        const typed = endsComposing(shown, () => input);
        return (
        <SettingsItem testID={`tags-row-${h().host}`} first={i() === 0} style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
            <Text style={{ fontSize: textSize.note, fontWeight: "500", color: colors.text, marginRight: 4 }}>{h().host}</Text>
            <Each of={hostAbilities(h())}>{(t) => <Badge label={t()} variant="neutral" size="sm" pill />}</Each>
          </View>
          <View style={{ flexDirection: touch ? "column" : "row", gap: 8 }}>
            <Input
              ref={(r) => (input = r)}
              autoComplete="off"
              autoCorrect={false}
              testID={`tags-${h().host}`}
              accessibilityLabel={L(`Tags of ${h().host}`, `${h().host} 的标签`)}
              value={shown()}
              onChange={({ value }) => { typed(value); if (untracked(draft)[h().host] === undefined) from[h().host] = h().tags ?? []; setDraft(draft, h().host, value, tagsText(h().tags)); }}
              submitBehavior="submit"
              onSubmit={() => void commit(h())}
              placeholder={L("e.g. android, bench, windows-vm", "例如：android, bench, windows-vm")}
              class="placeholder:text-faint"
              hoverStyle={fieldHover()}
              focusStyle={fieldFocus()}
              style={{ ...fieldLook(), ...(touch ? {} : { flex: 1, minWidth: 0 }), height: touch ? size.field : 28, fontSize: textSize.small, borderRadius: corner.badge }}
            />
            <If when={changed(h())}>
              <DraftActions testID={`tags-${h().host}`} busy={saving().includes(h().host)} onSave={() => void commit(h())}
                onDiscard={() => setDraft(draft, h().host, "", "")} />
            </If>
          </View>
        </SettingsItem>
        );
      }}
    </Each>
  );
}
const TAGS_HINT = () => L(
  "Badges show what each computer reported (detected: android, ios, xcode, docker). Add tags it can't detect, comma-separated; tasks that require a tag only run on computers that have it. \"-tag\" hides a wrong detected one.",
  "标签是电脑实际上报的能力（自动探测 android、ios、xcode、docker）。探测不到的能力在输入框里补，逗号分隔；要求某个标签的任务只派给有这个标签的电脑。写 \"-标签\" 可去掉误判的探测结果。",
);
const PRIORITY_HINT = () => L(
  "Higher takes tasks first. While a higher computer is online, can run the task and isn't overloaded, others wait up to 10 minutes. 0 by default; a task's required or named computer still wins.",
  "数字大的电脑先接任务：它在线、能跑这个任务且不忙时，其他电脑最多等 10 分钟。默认 0；任务指定的电脑或硬性要求仍然优先。",
);

/** A shared stepper for the per-machine parallel limit. */
function ParallelInput(props: { value: number; onChange: (value: number) => void }) {
  return (
    <NumberField
      testID="parallel"
      accessibilityLabel={L("Tasks each computer runs at once", "每台电脑同时运行的任务数")}
      value={props.value}
      min={1}
      max={32}
      onChange={(value) => { if (value >= 1 && value <= 32 && value !== props.value) props.onChange(value); }}
    />
  );
}

/** A settings section: the gallery's Card (a title above one flat surface). */
const AUTONOMY_DETAIL = (): Record<string, string> => ({
  onboarding: L("Asks you about most things and learns from your answers", "大多数事先问你，从你的回答里学习"),
  assisted: L("Handles routine work, asks you about important things", "常规的事自己做，重要的先问你"),
  autonomous: L("Decides on its own, asks only about high-risk things", "自己拿主意，只有高风险的事才问你"),
});
/** The two entries above the members: the chat assistant, and what members without a choice of their own use. */
const SHARED_MEMBERS = (): Record<string, { name: string; about: string }> => ({
  [ASSISTANT]: { name: L("Chat assistant", "聊天助手"), about: L("Reads what you write, answers you, and turns work into tasks.", "读你发的话，回答问题，把活派给成员。") },
  [EVERYONE]: { name: L("Default for members", "成员的默认设置"), about: L("Used by every member with no choice of its own.", "没有单独设置的成员都用这个。") },
});
const memberName = (id: string) => SHARED_MEMBERS()[id]?.name ?? displayName(id);

/** One choice of `who`: a menu on the wide page, and on a phone a menu or a group of rows. */
type MemberChoice = { key: string; label: string; hint?: string; value: string; selected: string; options: DropdownOption[]; pick: (id: string) => void };
const memberChoice = (who: string, c: Omit<MemberChoice, "value">): MemberChoice =>
  ({ ...c, options: c.options.map((o) => ({ ...o, testID: `${c.key}-${who}-${o.id || "default"}` })), value: c.options.find((o) => o.id === c.selected)?.label ?? c.selected });

/** How `who` works with one CLI: its model (Claude's are picked, another CLI's is typed: `ModelField`) and thinking level. */
function cliChoices(st: Settings, who: string, cli: string): MemberChoice[] {
  const v = st.view(), m = v?.options.models, out: MemberChoice[] = [];
  if (!v || !m) return out;
  if (cli === "claude") {
    const own = runWithOf(v, who, cli).model ?? "", top = who === ASSISTANT ? m.assistant : who === EVERYONE ? m.default : claudeModelOf(v, EVERYONE);
    out.push(memberChoice(who, { key: "model-claude", label: L("Model", "模型"), selected: own,
      // `claude -p` never asks before it bills Fable to usage credits, so the choice has to say it
      hint: m.claude.includes("fable") ? L("Fable is the strongest. Some plans bill it to usage credits, without asking first.", "Fable 最强，但有些套餐会另外扣费，扣费前不会问你。") : undefined,
      options: [{ id: "", label: L(`Default (${top})`, `默认（${top}）`) }, ...[...new Set([...m.claude, ...(own ? [own] : [])])].map((id) => ({ id, label: modelName(id) }))],
      pick: (id) => st.save(patches.runWith(v, who, cli, { model: id })) }));
  }
  const base = who === ASSISTANT || who === EVERYONE ? "" : runWithOf(v, EVERYONE, cli).effort ?? "";
  out.push(memberChoice(who, { key: `effort-${cli}`, label: L("Thinking", "思考等级"),
    hint: L("Higher thinks longer: better on hard work, slower, and it uses more quota.", "越高想得越久：难题做得更好，但更慢、更费额度。"), selected: runWithOf(v, who, cli).effort ?? "",
    options: [{ id: "", label: base ? L(`Default (${effortLabel(base)})`, `默认（${effortLabel(base)}）`) : L("Default", "默认") }, ...(m.efforts[cli] ?? []).map((id) => ({ id, label: effortLabel(id) }))],
    pick: (id) => st.save(patches.runWith(v, who, cli, { effort: id })) }));
  return out;
}
/** What to know before the chat assistant answers with one of them. */
const ASSISTANT_NOTE = (): Record<string, string> => ({
  codex: L("It starts anew for each message, so an answer takes a few seconds longer.", "每条消息都要重新启动，回答会慢几秒。"),
  agy: L("It cannot look at pictures here; a message with one goes to the next on the list.", "在这里看不了图片，带图的消息会交给下一个。"),
});
function CliSettings(props: { settings: Settings; who: string; cli: string }) {
  return (
    <>
      <If when={props.who === ASSISTANT && ASSISTANT_NOTE()[props.cli]}>
        {(note) => <Text style={{ paddingHorizontal: touch ? 16 : 12, paddingTop: 10, fontSize: textSize.small, lineHeight: 17, color: colors.muted }}>{note()}</Text>}
      </If>
      <If when={props.cli !== "claude"}><ModelField settings={props.settings} who={props.who} cli={props.cli} /></If>
      <Each of={cliChoices(props.settings, props.who, props.cli)} key={(c) => c.key}>
        {(c, n) => <SettingsRow first={n() === 0} label={c().label} description={c().hint}
          control={<Dropdown testID={`${c().key}-${props.who}`} label={c().label} value={c().value} options={c().options} selected={c().selected} onPick={(k) => c().pick(k)} />} />}
      </Each>
    </>
  );
}

/** Which AIs do the work and in what order: whatever is on the list is used, top first, and nothing else. */
function AiOrder(props: { id: string; order: string[]; known: string[]; onOrder: (change: ListChange) => Promise<unknown>; least?: number; detail?: (cli: string) => string; settings?: (cli: string) => JSX.Element; none?: string }) {
  return (
    <OrderList
      testID={`ai-${props.id}`} label={L("Which AI, first choice first", "用哪个 AI，排在前面的先用")}
      known={props.known} order={props.order} onOrder={(to, from) => props.onOrder(listChange(from, to))} least={props.least} name={cliName} detail={props.detail} settings={props.settings} none={props.none}
      rest={props.order.length < props.known.length ? L("Not used. Drag one up to use it.", "没在用，拖上去就会用") : L("Drag one down here to leave it out.", "拖到这里就不用它")}
      words={{ drag: (n) => L(`Move ${n}`, `拖动 ${n} 调整顺序`), up: L("Move up", "上移"), down: L("Move down", "下移"), add: (n) => L(`Use ${n}`, `使用 ${n}`), remove: (n) => L(`Leave out ${n}`, `不用 ${n}`) }}
    />
  );
}
/** The line under an AI on the list: its model, and its thinking level where one was chosen. */
function cliDetail(v: SettingsView, who: string, cli: string): string {
  const own = runWithOf(v, who, cli), all = who === ASSISTANT ? {} : runWithOf(v, EVERYONE, cli);
  const named = cli === "claude" || own.model || all.model;
  return v.options.models ? [named ? "" : L("Its default model", "默认模型"), runSummary(v, who, cli)].filter(Boolean).join(L(", ", "，")) : "";
}
const ORDER_TITLE = () => L("Which AI", "用哪个 AI");
const ORDER_HINT = () => L("Tried from the top: the next one takes over when one fails or is out of quota. With one on the list, only that one is used.", "从上往下试，失败或额度用尽就换下一个。只放一个，就只用它。");

/** The AI part of a member's settings: the list, each AI's model and thinking inside its row, and the way back to the order
 *  every member follows. A primary from before the list has only the models to choose. */
function MemberAi(props: { settings: Settings; who: string }) {
  const st = props.settings, v = () => st.view()!, order = () => orderOf(v(), props.who);
  const member = () => v().effective.agents.find((a) => a.id === props.who);
  /** What decides the order while nobody set one here. */
  const follows = () => (member()?.follows ? L("It follows the default for members. A change here is for this member alone.", "现在跟随「成员的默认设置」，在这里改只影响这个成员。")
    : props.who === EVERYONE && v().effective.clis_auto ? L("Not set yet: the team picks by the task, usually Claude, then Codex. Once you change it, your order holds.", "还没排过：现在由团队按任务挑，通常先 Claude 再 Codex。你改过之后就按你的顺序来。") : "");
  const canReset = () => !!v().effective.clis && !follows() && props.who !== ASSISTANT;
  return (
    <If when={order()} else={<Each of={knownClis(v()).filter((c) => props.who !== ASSISTANT || c === "claude")} key={(c) => c}>{(c) => (
      <><Text style={{ paddingHorizontal: touch ? 16 : 12, paddingTop: 12, fontSize: textSize.note, fontWeight: "600", color: colors.text }}>{cliName(c())}</Text><CliSettings settings={st} who={props.who} cli={c()} /></>
    )}</Each>}>
      <View style={{ paddingHorizontal: 12, paddingVertical: 8 }}>
        <AiOrder id={props.who} order={order()!} known={knownClis(v())} onOrder={(change) => st.save((now) => {
          const next = change(orderOf(now, props.who) ?? []);
          // saved empty it would go back to the default
          return next.length ? patches.clis(props.who, next) : L("Another device took the others off the list, and one has to stay. Nothing was changed.", "别的设备已把其他几个移出，至少要留一个，什么都没改。");
        })}
          detail={(cli) => cliDetail(v(), props.who, cli)} settings={v().options.models ? (cli) => <CliSettings settings={st} who={props.who} cli={cli} /> : undefined} />
        <If when={follows()}>{(text) => <Text testID={`ai-follows-${props.who}`} style={{ paddingHorizontal: 4, paddingTop: 6, fontSize: textSize.small, lineHeight: 17, color: colors.muted }}>{text()}</Text>}</If>
        <If when={canReset()}>
          <View style={{ flexDirection: "row", paddingTop: 6 }}>
            <Button testID={`ai-reset-${props.who}`} size="sm" pill variant="ghost" label={props.who === EVERYONE ? L("Let the team pick", "交给团队按任务挑") : L("Follow the default for members", "改回跟随默认设置")} onPress={() => void st.save(patches.clis(props.who, []))} />
          </View>
        </If>
      </View>
    </If>
  );
}
/** How big a decision a member takes by itself; the shared entries have none. */
function autonomyChoice(st: Settings, who: string): MemberChoice | undefined {
  const v = st.view(), a = v?.effective.agents.find((x) => x.id === who);
  if (!v || !a) return;
  return memberChoice(who, { key: "autonomy", label: L("Autonomy", "自主程度"), hint: L("How big a decision needs your input first.", "多大的事需要先问你。"),
    options: v.options.autonomy.map((l) => ({ id: l, label: autonomyLabel(l), detail: AUTONOMY_DETAIL()[l] })), selected: a.autonomy, pick: (l) => st.save(patches.autonomy(who, l)) });
}

/** What a member is set to, in one line. */
const memberSummary = (v: SettingsView, id: string) => {
  const a = v.effective.agents.find((x) => x.id === id), order = orderOf(v, id);
  return [order ? cliLabel(order) : "", runSummary(v, id), a ? autonomyLabel(a.autonomy) : ""].filter(Boolean).join(L(", ", "，"));
};
const memberIds = (v: SettingsView) => [...(v.options.models ? [ASSISTANT, EVERYONE] : []), ...v.effective.agents.map((a) => a.id)];

/** "dev, Opus, high thinking": what was chosen, in one line; "" when nothing was. */
const askSummary = (a: Ask) => [a.agent && displayName(a.agent), a.model && modelName(a.model), a.effort && L(`${effortLabel(a.effort).toLowerCase()} thinking`, `思考${effortLabel(a.effort)}`), a.repo?.split("/").pop(), a.host].filter(Boolean).join(L(", ", "，"));

/** Who does a piece of work and how, a menu each: for the next message, or for a task there already (`keep`: nothing chosen
 *  leaves it as it is). Only what there is a choice of shows. */
function RunChoices(props: { settings: Settings; hub: Hub; value: Ask; onChange: (v: Ask) => void; testID: string; repo?: boolean; keep?: boolean }) {
  const rows = () => {
    const v = props.settings.view();
    if (!v) return [];
    const m = v.options.models, none = props.keep ? L("As it is", "不变") : L("Automatic", "自动");
    const repos = v.effective.github?.repos?.length ? v.effective.github.repos : props.hub.prs().repos ?? [], hosts = props.hub.status()?.hosts ?? [];
    const row = (key: keyof Ask, label: string, options: DropdownOption[]) => ({ key, label, options: [{ id: "", label: none }, ...options].map((o) => ({ ...o, testID: `${props.testID}-${key}-${o.id || "none"}` })) });
    return [
      row("agent", L("Member", "谁来做"), v.effective.agents.map((a) => ({ id: a.id, label: displayName(a.id), detail: a.about ?? a.title }))),
      ...(m ? [row("model", L("Model", "模型"), m.claude.map((id) => ({ id, label: modelName(id) }))), row("effort", L("Thinking", "思考等级"), (m.efforts.claude ?? []).map((id) => ({ id, label: effortLabel(id) })))] : []),
      ...(props.repo && repos.length ? [row("repo", L("Repository", "仓库"), repos.map((id) => ({ id, label: id })))] : []),
      ...(hosts.length > 1 ? [row("host", L("Computer", "电脑"), hosts.map((h) => ({ id: h.host, label: h.host })))] : []),
    ];
  };
  const text = (r: { key: keyof Ask; options: DropdownOption[] }) => r.options.find((o) => o.id === (props.value[r.key] ?? ""))?.label ?? props.value[r.key]!;
  return (
    <If when={props.settings.view()} else={
      <If when={props.settings.loadError()} else={<View style={{ padding: 12 }}><Skeleton label={L("Loading", "正在读取")} rows={2} /></View>}><SettingsLoadError settings={props.settings} style={{ padding: 12 }} /></If>
    }>
      <Each of={rows()} key={(r) => r.key}>
        {(r, i) => (
          <SettingsRow first={i() === 0} label={r().label}
            control={<Dropdown testID={`${props.testID}-${r().key}`} label={r().label} value={text(r())} options={r().options} selected={props.value[r().key] ?? ""}
              onPick={(id) => { const { [r().key]: _, ...rest } = props.value; props.onChange(id ? { ...rest, [r().key]: id } : rest); }} />} />
        )}
      </Each>
    </If>
  );
}

/** Codex and Antigravity take a model by its id, and which ones a login offers is only known to them: typed, not picked. */
function ModelField(props: { settings: Settings; who: string; cli: string }) {
  const saved = () => { const v = props.settings.view(); return (v && runWithOf(v, props.who, props.cli).model) ?? ""; };
  const draft = signal<string | undefined>(undefined);
  const ok = () => /^$|^[A-Za-z0-9][\w.:/@-]{0,99}$/.test((draft() ?? "").trim());
  const submit = async () => {
    const v = props.settings.view();
    if (v && ok()) await saveDraft(draft, (model) => props.settings.save(patches.runWith(v, props.who, props.cli, { model: model.trim() })));
  };
  const name = () => cliName(props.cli), id = () => `model-${props.cli}-${props.who}`;
  return (
    <View style={{ gap: 8, paddingHorizontal: touch ? 16 : 12, paddingVertical: 10 }}>
      <Field label={L("Model", "模型")} value={draft() ?? saved()} onChange={draft.set} onSubmit={() => void submit()} testID={id()}
        placeholder={L(`Default: what ${name()} uses on the computer`, `默认：跟随电脑上 ${name()} 的设置`)}
        hint={!ok() ? L("Letters, digits and . : / @ - _ only", "只能用字母、数字和 . : / @ - _")
          : props.cli === "agy" ? L("A model id, as agy models lists it", "填模型 ID，和 agy models 列出的写法一样") : L("A model id, as codex -m takes it", "填模型 ID，和 codex -m 的写法一样")} />
      <If when={draft() !== undefined && draft() !== saved()}>
        <DraftActions testID={id()} busy={props.settings.saving() > 0} onSave={() => void submit()} onDiscard={() => draft.set(undefined)} />
      </If>
    </View>
  );
}

/** A field of several lines in a form. */
function LongField(props: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; testID: string; height: number; autoFocus?: boolean }) {
  let input: InputRef | undefined;
  const typed = endsComposing(() => props.value, () => input);
  return (
    <View style={{ gap: 6 }}>
      <FieldLabel label={props.label} />
      <View style={longFieldLook()}>
        <Input ref={(r) => (input = r)} autoComplete="off" autoFocus={props.autoFocus} testID={props.testID} multiline value={props.value} onChange={({ value }) => { typed(value); props.onChange(value); }} placeholder={props.placeholder} class="placeholder:text-faint"
          style={{ width: "100%", height: props.height, paddingHorizontal: 0, paddingVertical: 0, borderWidth: 0, backgroundColor: "transparent", fontSize: controlFont, lineHeight: 21, color: colors.text }} />
      </View>
    </View>
  );
}

/** Reads one of the team's files: its text, null when there is none, or what went wrong. */
async function readFile(hub: Hub, path: string): Promise<{ text: string | null } | { error: string }> {
  const r = await hub.api("GET", `/api/files/read?path=${encodeURIComponent(path)}`);
  if (r.ok && typeof r.data.content === "string") return { text: r.data.content };
  return r.status === 404 ? { text: null } : { error: r.status ? L(`Couldn’t load (${r.status})`, `读取失败（${r.status}）`) : L("Can’t reach the server", "连不上服务器") };
}
/** Writes one, or removes it (null). `was` is the text the edit began from: when the team changed it meanwhile nothing is lost, and
 *  `now` is what it says today. */
async function writeFile(hub: Hub, path: string, content: string | null, was: string | null): Promise<{ error: string; now?: string | null }> {
  const r = await hub.api("POST", "/api/files/write", { path, content, was });
  if (r.ok) return { error: "" };
  if (r.status === 409) return { error: L("The team changed this meanwhile. Your text is still here: compare it with the latest, then save again to replace it.", "你编辑时团队也改了这份内容。你写的还在：对照最新内容看一眼，再点一次保存就会覆盖。"), now: (r.data.content as string | null | undefined) ?? null };
  return { error: r.status ? L(`Couldn’t save: ${String(r.data.error ?? r.status)}`, `没能保存：${String(r.data.error ?? r.status)}`) : L("Can’t reach the server. Try again.", "连不上服务器，请重试。") };
}

/** A member's name, what it is for and how it works: a new one ("" as `id`), from scratch or from a ready-made one, or one there is. */
function MemberEditor(props: { settings: Settings; id: string | null; onClose: () => void }) {
  const hub = props.settings.hub;
  const isNew = () => props.id === "";
  const name = signal(""), about = signal(""), body = signal(""), note = signal(""), from = signal("");
  const busy = signal(false);
  let was: string | null = null, base: Profile = { title: "", about: "", name: "", body: "" };
  const presets = () => props.settings.view()?.options.members ?? [];
  /** What the form starts from. The name field only holds a name the owner gave; the member's own shows behind it. */
  const fill = (id: string, text: string) => {
    base = parseProfile(text);
    name.set(base.name); body.set(base.body); about.set(describeMember(id, text, lang() === "zh").about ?? "");
  };
  effect(() => {
    const id = props.id;
    untracked(() => {
      note.set(""); from.set(""); was = null; base = { title: "", about: "", name: "", body: "" };
      name.set(""); about.set(""); body.set("");
      if (!id) return;
      busy.set(true);
      void readFile(hub, `agents/${id}/profile.md`).then((r) => {
        busy.set(false);
        if (untracked(() => props.id) !== id) return;
        if ("error" in r) return note.set(r.error);
        was = r.text;
        fill(id, r.text ?? "");
      });
    });
  });
  const ok = () => !busy() && !!body().trim() && (!isNew() || !!from() || !!name().trim());
  async function submit() {
    if (!ok()) return;
    const taken = (props.settings.view()?.effective.agents ?? []).map((a) => a.id);
    const id = props.id || from() || memberSlug(name(), taken);
    // one's own new member is called by its title; any other keeps its title and gets the name beside it
    const own = isNew() && !from();
    const text = formatProfile({ ...base, title: own ? name() : base.title, name: own ? "" : name(), about: about(), body: body() });
    busy.set(true);
    const r = await writeFile(hub, `agents/${id}/profile.md`, text, was);
    busy.set(false);
    note.set(r.error);
    if (r.now !== undefined) was = r.now;
    if (r.error) return;
    props.settings.load();
    props.onClose();
  }
  return (
    <FormDialog testID="member-editor" open={props.id !== null} onClose={props.onClose} width={600} scroll
      title={isNew() ? L("New member", "添加成员") : L(`Edit ${displayName(props.id ?? "")}`, `编辑「${displayName(props.id ?? "")}」`)}
      action={{ label: isNew() ? L("Add", "添加") : L("Save", "保存"), disabled: !ok(), onPress: () => void submit(), testID: "member-save" }}
      note={note()}>
      <If when={isNew() && presets().length}>
        <SettingsRow first label={L("Start from", "从哪里开始")} description={L("A ready-made member brings its instructions; change them as you like.", "现成的成员自带工作说明，可以再改。")}
          control={<Dropdown testID="member-from" label={L("Start from", "从哪里开始")} value={presets().find((m) => m.id === from())?.name ?? L("Blank", "空白")} selected={from()}
            options={[{ id: "", label: L("Blank", "空白"), testID: "member-from-blank" }, ...presets().map((m) => ({ id: m.id, label: m.name, detail: m.about, testID: `member-from-${m.id}` }))]}
            onPick={(id) => { from.set(id); const p = presets().find((m) => m.id === id); if (p) fill(id, p.text); else { base = { title: "", about: "", name: "", body: "" }; about.set(""); body.set(""); } }} />} />
      </If>
      <Field label={L("Name", "名字")} value={name()} onChange={(v) => { name.set(v); note.set(""); }} testID="member-name" maxLength={40} autoFocus={isNew()}
        placeholder={isNew() && !from() ? L("e.g. Data analyst", "例如：数据分析") : presets().find((m) => m.id === from())?.name ?? displayName(props.id || "")}
        hint={isNew() && !from() ? undefined : L("Leave it empty to call it by what it does.", "留空就按它的职责来称呼。")} />
      <Field label={L("What it is for", "负责什么")} value={about()} onChange={(v) => { about.set(v); note.set(""); }} testID="member-about-field" maxLength={300} placeholder={L("One sentence", "一句话说清楚")} />
      <LongField label={L("How it works", "工作说明")} value={body()} onChange={(v) => { body.set(v); note.set(""); }} testID="member-body" height={260}
        placeholder={L("What it should do and how, what to watch out for, what to bring back.", "让它做什么、怎么做、注意什么、做完给你什么。")} />
    </FormDialog>
  );
}

/** Removes a member after asking; its files go with it, and stay in the history on the server. */
async function removeMember(settings: Settings, id: string) {
  const r = await showAlert({
    title: L(`Remove ${displayName(id)}?`, `移除「${displayName(id)}」？`),
    description: L("Its instructions and memory are deleted. Tasks it has go to the lead, and its routines need another member.", "它的工作说明和记忆会删除。它手上的任务交给负责人，由它执行的例行任务需要换人。"),
    actions: [{ id: "keep", label: L("Cancel", "取消"), role: "cancel" }, { id: "remove", label: L("Remove", "移除"), role: "destructive" }],
  });
  if (r.action !== "remove") return;
  const text = await readFile(settings.hub, `agents/${id}/profile.md`);
  const w = "error" in text ? text : await writeFile(settings.hub, `agents/${id}/profile.md`, null, text.text);
  if (w.error) settings.toast.show(w.error, "danger"); else settings.load();
}

/** What a routine that reads this computer's history says before it is turned on. */
async function confirmLearning(): Promise<boolean> {
  const r = await showAlert({
    title: L("Let it read your AI history?", "允许读取你的 AI 对话记录？"),
    description: L("On every computer of the team it reads what you typed in Claude Code (~/.claude/projects) and Codex (~/.codex/sessions), from all projects. Keys and tokens are masked, and the extract stays on that computer. What it learns, such as how you decide and what you like, goes into the team's memory, which syncs through your own Cloudflare account and is sent to the AI with each task.",
      "它会在团队的每台电脑上，读取你在 Claude Code（~/.claude/projects）和 Codex（~/.codex/sessions）里输入过的内容，包括所有项目。密钥和令牌会打码，摘录只留在那台电脑上。学到的东西，比如你怎么判断、喜欢什么，会写进团队记忆：记忆经过你自己的 Cloudflare 账号同步，并随每个任务发给 AI。"),
    actions: [{ id: "on", label: L("Turn on", "开启") }, { id: "no", label: L("Cancel", "取消"), role: "cancel" }],
  });
  return r.action === "on";
}
/** Who does a routine, by name; undefined where there is no member to pick (learning, the usage report). */
const routineMember = (r: Routine) => (r.agent ? displayName(r.agent) : undefined);
/** Turns a routine on or off; one that reads the owner's history says what it reads first. */
async function switchRoutine(settings: Settings, r: Routine, on: boolean) {
  if (on && r.kind === "learn" && !(await confirmLearning())) return;
  await settings.save(patches.routine(r.name, { enabled: on }));
}

const DAY_LABEL = (d: string) => ({ MON: L("Monday", "周一"), TUE: L("Tuesday", "周二"), WED: L("Wednesday", "周三"), THU: L("Thursday", "周四"), FRI: L("Friday", "周五"), SAT: L("Saturday", "周六"), SUN: L("Sunday", "周日") })[d] ?? d;
/** When it runs: every so often, or on some days at a time. */
function ScheduleFields(props: { value: Schedule; offset?: number; onChange: (s: Schedule) => void }) {
  const v = () => props.value;
  const kinds = () => [["interval", L("Every so often", "每隔一段时间")], ["daily", L("Every day", "每天")], ["weekdays", L("On weekdays", "工作日")], ["weekly", L("Once a week", "每周")]] as const;
  const at = () => { const s = v(); return s.kind === "interval" ? "09:00" : s.at; };
  const every = () => { const s = v(); return s.kind === "interval" ? s.every : "1d"; };
  const day = () => { const s = v(); return s.kind === "weekly" ? s.day : "MON"; };
  const pick = (kind: string) => props.onChange(kind === "interval" ? { kind, every: "1h" } : kind === "weekly" ? { kind, day: day(), at: at() } : { kind: kind as "daily" | "weekdays", at: at() });
  return (
    <View style={{ gap: 6 }}>
      <FieldLabel label={L("When", "什么时候")} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <Dropdown field testID="routine-when" label={L("When", "什么时候")} value={kinds().find((k) => k[0] === v().kind)![1]} selected={v().kind} options={kinds().map(([id, label]) => ({ id, label, testID: `routine-when-${id}` }))} onPick={pick} />
        <If when={v().kind === "interval"}>
          <Dropdown field testID="routine-every" label={L("How often", "多久一次")} value={everyLabel(every())} selected={every()} options={intervalsWith(every()).map((id) => ({ id, label: everyLabel(id), testID: `routine-every-${id}` }))} onPick={(id) => props.onChange({ kind: "interval", every: id })} />
        </If>
        <If when={v().kind === "weekly"}>
          <Dropdown field testID="routine-day" label={L("Day", "星期几")} value={DAY_LABEL(day())} selected={day()} options={WEEKDAYS.map((id) => ({ id, label: DAY_LABEL(id), testID: `routine-day-${id}` }))} onPick={(id) => props.onChange({ kind: "weekly", day: id, at: at() })} />
        </If>
        <If when={v().kind !== "interval"}>
          <View style={{ width: 92 }}>
            <Input testID="routine-at" autoComplete="off" value={at()} maxLength={5} placeholder="09:00" accessibilityLabel={L("Time", "时间")} class="placeholder:text-faint"
              onChange={({ value }) => { const s = v(), t = value.replace("：", ":"); if (s.kind !== "interval") props.onChange({ ...s, at: t }); }} style={{ ...fieldLook(), height: FIELD_HEIGHT, fontSize: controlFont, color: colors.text }} />
          </View>
        </If>
      </View>
      <If when={scheduleHere(v(), props.offset)}>{(t) => <View testID="routine-here"><FieldHint text={t()} /></View>}</If>
    </View>
  );
}

/** A routine: what to do, when and who. A new one ("" as `name`), the owner's own, or one that came with Zeno, whose own text one
 *  press brings back. */
function RoutineEditor(props: { settings: Settings; name: string | null; onClose: () => void }) {
  const st = props.settings;
  const routine = () => st.view()?.effective.routines.find((r) => r.name === props.name);
  const isNew = () => props.name === "";
  const title = signal(""), prompt = signal(""), agent = signal("lead"), when = signal<Schedule>({ kind: "daily", at: "09:00" }), note = signal("");
  effect(() => {
    void props.name;
    untracked(() => {
      const r = routine();
      note.set(""); title.set(r?.title ?? ""); prompt.set(r?.prompt ?? ""); agent.set(r?.agent || "lead");
      when.set(r ? parseEvery(r.every) : { kind: "daily", at: "09:00" });
    });
  });
  /** Its text is code or fixed: only the schedule is the owner's. */
  const fixed = () => !!routine()?.kind;
  const clock = () => { const w = when(); return w.kind === "interval" || validClock(w.at); };
  const ok = () => clock() && (fixed() || (!!title().trim() && !!prompt().trim())) && st.saving() === 0;
  const agents = () => st.view()?.effective.agents ?? [];
  async function submit() {
    if (!ok()) return;
    const every = formatEvery(when()), name = props.name || `r-${Date.now().toString(36)}`;
    const saved = await st.save(patches.routine(name, fixed() ? { every } : { every, title: title().trim(), prompt: prompt().trim(), agent: agent(), ...(isNew() ? { custom: true, enabled: true } : {}) }));
    if (saved) props.onClose(); else note.set(st.error() || L("Couldn’t save. Try again.", "没能保存，请重试。"));
  }
  async function remove() {
    if ((await confirmLoss(L(`Delete “${routine()?.title}”?`, `删除「${routine()?.title}」？`), L("It will not run again.", "以后不会再运行。")))
      && (await st.save(patches.routine(props.name!, { deleted: true }), { text: L("Deleted", "已删除") }))) props.onClose();
  }
  return (
    <FormDialog testID="routine-editor" open={props.name !== null} onClose={props.onClose} width={580}
      title={isNew() ? L("New routine", "添加例行任务") : routine()?.title ?? L("Routine", "例行任务")}
      subtitle={isNew() ? L("Something the team does by itself, again and again.", "让团队自己定期去做的事。") : fixed() ? routine()?.desc : undefined}
      aside={isNew() || fixed() ? undefined : routine()?.custom
        ? <Button label={L("Delete", "删除")} variant="ghost" tone="danger" onPress={() => void remove()} testID="routine-delete" />
        : <Button label={L("Restore the original", "恢复默认")} variant="ghost" onPress={() => void st.save(patches.routine(props.name!, { title: "", prompt: "", agent: "", every: "" })).then((done) => done && props.onClose())} testID="routine-restore" />}
      action={{ label: isNew() ? L("Add", "添加") : L("Save", "保存"), disabled: !ok(), onPress: () => void submit(), testID: "routine-save" }}
      note={note() || (clock() ? undefined : L("Write the time as 09:00", "时间写成 09:00 这样"))}>
      <If when={!fixed()}>
        <Field label={L("Name", "名称")} value={title()} onChange={(v) => { title.set(v); note.set(""); }} testID="routine-title" maxLength={60} autoFocus={isNew()} placeholder={L("e.g. Watch the competition", "例如：看竞品动态")} />
        <LongField label={L("What to do", "做什么")} value={prompt()} onChange={(v) => { prompt.set(v); note.set(""); }} testID="routine-prompt" height={150}
          placeholder={L("e.g. Read our three competitors’ changelogs. Tell me what is new in five lines, most important first.", "例如：看三家竞品的更新日志，用五行告诉我有什么新东西，最重要的放前面。")} />
      </If>
      <ScheduleFields value={when()} offset={st.view()?.effective.utc_offset} onChange={(s) => { when.set(s); note.set(""); }} />
      <If when={!fixed()}>
        <View style={{ gap: 6, alignItems: "flex-start" }}>
          <FieldLabel label={L("Who does it", "谁来做")} />
          <Dropdown field testID="routine-agent" label={L("Who does it", "谁来做")} value={displayName(agent())} selected={agent()} options={agents().map((a) => ({ id: a.id, label: displayName(a.id), detail: a.about, testID: `routine-agent-${a.id}` }))} onPick={(id) => agent.set(id)} />
        </View>
      </If>
    </FormDialog>
  );
}

const ROUTINES_HINT = () => L("What the team does by itself on a schedule. Nothing runs until you turn it on; what you turn on runs without asking each time. Click one to change what it does.", "团队按时间自己做的事。你不打开就不会运行；打开的不会每次都来问你。点一下某项，可以改它做什么。");
/** When it runs next and ran last, by this device's clock. */
function RoutineTimes(props: { routine: Routine }) {
  return (
    <If when={routineTimes(props.routine).length}>
      <View testID={`routine-times-${props.routine.name}`} style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 12 }}>
        <Each of={routineTimes(props.routine)} key={(_, i) => i}>
          {(t) => <Text style={{ fontSize: textSize.small, lineHeight: 16, color: colors.muted, fontVariant: ["tabular-nums"] }}>{t()}</Text>}
        </Each>
      </View>
    </If>
  );
}
/** Settings → Routines on a wide window: on or off, when, and a press on the name to change what it does. */
function RoutineRows(props: { settings: Settings }) {
  const st = props.settings;
  const editing = signal<string | null>(null);
  return (
    <>
      <Each of={st.view()?.effective.routines ?? []} key={(r) => r.name}>
        {(r, i) => (
          <SettingsItem first={i() === 0} style={{ flexDirection: "row", alignItems: "center", minHeight: 48 }}>
            <View testID={`routine-edit-${r().name}`} role={canEditTeam(st) ? "button" : undefined} onPress={canEditTeam(st) ? () => editing.set(r().name) : undefined} hoverStyle={{ opacity: 0.8 }} style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
                <Text style={{ fontSize: textSize.note, fontWeight: "500", color: r().enabled ? colors.text : colors.muted, numberOfLines: 1 }}>{r().title ?? r().name}</Text>
                <If when={r().kind !== "usage-report" && routineMember(r())}>
                  <Text style={{ fontSize: textSize.small, color: colors.faint, numberOfLines: 1 }}>{routineMember(r())}</Text>
                </If>
              </View>
              <If when={r().desc}>
                <Text testID={`routine-desc-${r().name}`} style={{ fontSize: textSize.small, lineHeight: 16, color: colors.muted, numberOfLines: 2 }}>{r().desc}</Text>
              </If>
              <RoutineTimes routine={r()} />
            </View>
            <Dropdown
              testID={`every-${r().name}`}
              label={L("Runs", "运行")}
              value={scheduleLabel(r().every, st.view()?.effective.utc_offset)}
              options={intervalsWith(r().every).map((iv) => ({ id: iv, label: scheduleLabel(iv, st.view()?.effective.utc_offset), testID: `every-${r().name}-${iv}` }))}
              selected={r().every}
              onPick={(iv) => st.save(patches.routine(r().name, { every: iv }))}
            />
            <Switch testID={`routine-${r().name}`} label={r().title ?? r().name} checked={r().enabled} onChange={(on) => void switchRoutine(st, r(), on)} />
          </SettingsItem>
        )}
      </Each>
      <If when={canEditTeam(st)}>
        <AddRow first={!st.view()?.effective.routines.length} label={L("Add a routine", "添加例行任务")} onPress={() => editing.set("")} testID="routine-add" />
      </If>
      <RoutineEditor settings={st} name={editing()} onClose={() => editing.set(null)} />
    </>
  );
}

/** Settings → How it works: the limits and habits of the whole team, for both layouts (`Wrap` draws a group). */
/** Whether the machines keep themselves up to date and repair themselves. */
function CareSettings(props: { settings: Settings; Wrap: (p: { title?: string; hint?: string; children: JSX.Element }) => JSX.Element }) {
  const st = props.settings, Wrap = props.Wrap, w = () => st.view()?.effective.work;
  return (
    <If when={w()?.update && w()?.medic}>
      <Wrap title={L("On their own", "自动更新和修复")}>
        <SettingsRow first label={L("Update automatically", "自动更新")} description={L("When idle, a computer looks for a new version of Zeno and installs it. Off: only when you press Update all computers.", "电脑空闲时自己检查并安装新版 Zeno。关掉后，只在你点「更新所有电脑」时更新。")}
          control={<Switch testID="care-update" label={L("Update automatically", "自动更新")} checked={w()!.update!.auto} onChange={(on) => void st.save({ update: { auto: on } })} />} />
        <SettingsRow label={L("Repair automatically", "自动修复")} description={L("When an update, a start or a run of Zeno itself fails, an AI looks for the cause on that computer and fixes it. It uses your AI quota.", "Zeno 自己更新、启动或运行失败时，让 AI 在那台电脑上找原因并修好。会用你的 AI 额度。")}
          control={<Switch testID="care-repair" label={L("Repair automatically", "自动修复")} checked={w()!.medic!.enabled} onChange={(on) => void st.save({ medic: { enabled: on } })} />} />
        <If when={w()!.medic!.enabled}>
          <SettingsRow label={L("Send fixes to Zeno’s repository", "把修复提交到 Zeno 仓库")} description={L("A fix to Zeno’s own code also becomes a branch and a pull request there, in your GitHub name. Off: it stays on the computer until the next update.", "修了 Zeno 自己的代码时，用你的 GitHub 身份推分支、开 PR。关掉则只留在本机，到下次更新为止。")}
            control={<Switch testID="care-push" label={L("Send fixes to Zeno’s repository", "把修复提交到 Zeno 仓库")} checked={w()!.medic!.push} onChange={(on) => void st.save({ medic: { push: on } })} />} />
        </If>
      </Wrap>
    </If>
  );
}

function WorkSettings(props: { settings: Settings; Wrap: (p: { title?: string; hint?: string; children: JSX.Element }) => JSX.Element }) {
  const st = props.settings, Wrap = props.Wrap;
  const w = () => st.view()?.effective.work;
  const dirs = listText(), blocked = listText();
  const lines = (t: string) => t.split(/[\n,，]/).map((x) => x.trim()).filter(Boolean);
  const plain = (c: string) => c.replace(/^Bash\((.*):\*\)$/, "$1");
  const draftRow = (id: string, label: string, hint: string, draft: ListText, listOf: (v: SettingsView) => string[], placeholder: string, patch: (v: string[]) => Record<string, unknown>) => {
    const list = () => listOf(st.view()!), value = () => list().join("\n");
    return (
    <View style={{ gap: 8, paddingHorizontal: touch ? 16 : 12, paddingVertical: 10 }}>
      <LongField label={label} value={draft.text() ?? value()} onChange={(t) => typeList(draft, t, list())} placeholder={placeholder} testID={id} height={64} />
      <Text style={{ fontSize: textSize.small, lineHeight: touch ? 17 : 16, color: colors.muted }}>{hint}</Text>
      <If when={draft.text() !== undefined && draft.text() !== value()}>
        <DraftActions testID={id} busy={st.saving() > 0} onDiscard={() => draft.text.set(undefined)} onSave={() => void saveList(draft, lines, (change) => st.save((now) => patch(change(listOf(now)))))} />
      </If>
    </View>
    );
  };
  const MINUTES = [30, 60, 90, 120, 180, 300];
  const minutesLabel = (n: number) => (n % 60 ? L(`${n} minutes`, `${n} 分钟`) : L(n === 60 ? "1 hour" : `${n / 60} hours`, `${n / 60} 小时`));
  const minutesMenu = (id: string, label: string, value: number, options: number[], pick: (n: number) => void) => (
    <Dropdown testID={id} label={label} value={minutesLabel(value)} selected={String(value)} options={[...new Set([...options, value])].sort((a, b) => a - b).map((n) => ({ id: String(n), label: minutesLabel(n), testID: `${id}-${n}` }))} onPick={(n) => pick(Number(n))} />
  );
  return (
    <If when={w()}>
      {(x) => (
        <>
          <Wrap title={L("How the team works with you", "团队怎么配合你")}>
            <SettingsRow first label={L("Language", "团队用的语言")} description={L("What the team writes to you in. It follows the app’s language when you change that.", "团队写给你的内容用什么语言。切换应用语言时会一起改。")}
              control={<Segmented<string> accessibilityLabel={L("The team’s language", "团队用的语言")} value={st.view()!.effective.language ?? "zh"} onChange={(id) => void st.save(patches.language(id as "en" | "zh"))} options={LANGS.map((l) => ({ value: l.id, label: l.label, testID: `team-lang-${l.id}` }))} />} />
            <SettingsRow label={L("Decide small things for me", "小事替我决定")} description={L("An AI answers a member’s question when your past decisions make the answer clear. Off: every question comes to you.", "成员的问题，如果从你以前的决定能看出答案，就由 AI 代答。关掉后，每个问题都来问你。")}
              control={<Switch testID="work-judge" label={L("Decide small things for me", "小事替我决定")} checked={x().judge} onChange={(on) => void st.save({ judge: { enabled: on } })} />} />
            <SettingsRow label={L("Suggest next steps when idle", "没事做时建议下一步")} description={L("With nothing left to do, it sends you a short list to pick from. Each list uses some quota.", "手上没活时，列几件可以直接开干的事让你选。每次会用一些额度。")}
              control={<Switch testID="work-idle" label={L("Suggest next steps when idle", "没事做时建议下一步")} checked={x().idle.enabled} onChange={(on) => void st.save({ idle: { enabled: on } })} />} />
            <If when={x().idle.enabled}>
              <SettingsRow label={L("After it has been idle for", "空闲多久后问")} control={minutesMenu("work-idle-after", L("After it has been idle for", "空闲多久后问"), x().idle.after_minutes, [20, 60, 180, 720], (n) => void st.save({ idle: { after_minutes: n } }))} />
            </If>
          </Wrap>
          <If when={st.view()?.effective.signature}>{(g) => (
            <Wrap title={L("Signature", "尾部标注")}>
              <SignatureEditor testID="signature" settings={st} draft={st.drafts.signature} saved={() => g().text} sample={L("Thanks, the fix is in #477.", "谢谢，已在 #477 修复。")}
                by={() => ({ zeno: "Zeno", mark: `${MARK_AT}Zeno`, owner: g().owner })} save={(text) => st.save(patches.signature(text))}
                hint={L("Ends what Zeno writes for you on GitHub, in mail and elsewhere, in the team’s language. The icon shows on GitHub, with the default line.", "附在 Zeno 替你写的 GitHub 评论、PR、邮件等内容末尾，跟随团队用的语言。图标只在 GitHub 上、用默认标注时显示。")} />
            </Wrap>
          )}</If>
          <Wrap title={L("Each run", "每次运行")}>
            <SettingsRow first label={L("At most", "一轮最长")} description={L("A task that needs longer saves where it is and goes on in another run.", "到时间还没做完，会先保存进度，再开一轮接着做。")}
              control={minutesMenu("work-timeout", L("At most", "一轮最长"), x().timeout_minutes, MINUTES, (n) => void st.save({ clis: { timeout_minutes: n } }))} />
            {draftRow("work-dirs", L("Folders with your code", "代码放在哪些文件夹"), L("One per line, the same for every computer. The team looks for your repositories there.", "每行一个，所有电脑共用。团队会在这些文件夹里找你的仓库。"), dirs, (v) => v.effective.work!.work_dirs, "~/work", (v) => ({ resources: { work_dirs: v } }))}
          </Wrap>
          <Wrap title={L("What it may do on your computers", "它能在你电脑上做什么")} hint={L("Whichever AI is at work, a blocked command is stopped before it runs. That catches slips, not an AI that sets out to get past it.", "不管哪个 AI 在干活，被禁止的命令都会在执行前拦下。它防失手，防不住存心绕过去的 AI。")}>
            <SettingsRow first label={L("Without asking", "不用问你")} description={L("Read and change files in your work folders, run commands, create branches and open pull requests. It does not ask before each command.", "读写代码文件夹里的文件、运行命令、建分支、提 PR。不会每条命令都来问你。")} />
            <SettingsRow label={L("Only with your OK", "你同意才做")} description={L("Merge a pull request, publish a release or a package, change a repository’s settings, force-push, push to main or master.", "合并 PR、发布版本或软件包、改仓库设置、强制推送、推送到 main 或 master。")} />
            <SettingsRow label={L("Never", "从不")} description={L("Delete a repository, touch its secrets, wipe the disk or your home folder, kill processes by name.", "删除仓库、动仓库密钥、清空磁盘或主目录、按名字批量结束进程。")} />
            {draftRow("work-blocked", L("Commands you forbid", "你另外禁止的命令"), L("One per line, by how the command begins, for example: kubectl delete", "每行一条，写命令的开头，例如：kubectl delete"), blocked, (v) => v.effective.work!.blocked.map(plain), "kubectl delete", (v) => ({ gates: { extra: v } }))}
          </Wrap>
        </>
      )}
    </If>
  );
}

/** Settings → Members on a wide window: a row per member that opens in place to its choices, one open at a time. */
function MemberRows(props: { settings: Settings }) {
  const st = props.settings;
  const open = signal("");
  const editing = signal<string | null>(null);
  return (
    <>
    <Each of={st.view() ? memberIds(st.view()!) : []} key={(id) => id}>
      {(id, i) => (
        <>
          <SettingsItem testID={`member-${id()}`} first={i() === 0} onPress={() => open.set(open() === id() ? "" : id())} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52 }}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={{ fontSize: textSize.note, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{memberName(id())}</Text>
              <Text testID={`member-about-${id()}`} style={{ fontSize: textSize.small, lineHeight: 16, color: colors.muted, numberOfLines: 2 }}>{SHARED_MEMBERS()[id()]?.about ?? st.view()!.effective.agents.find((a) => a.id === id())?.about ?? ""}</Text>
            </View>
            <Text testID={`member-summary-${id()}`} style={{ flexShrink: 0, maxWidth: 300, fontSize: textSize.small, color: colors.muted, numberOfLines: 1 }}>{memberSummary(st.view()!, id())}</Text>
            <Icon name={open() === id() ? "chevron-down" : "chevron"} size={14} tint={colors.faint} />
          </SettingsItem>
          <Fold open={open() === id()}>
            <View testID={`member-choices-${id()}`} style={{ paddingLeft: 32, paddingBottom: 6 }}>
              <If when={orderOf(st.view()!, id())}><SettingsRow first label={ORDER_TITLE()} description={ORDER_HINT()} style={{ paddingBottom: 0 }} /></If>
              <MemberAi settings={st} who={id()} />
              <If when={autonomyChoice(st, id())}>{(c) => (
                <SettingsRow label={c().label} description={c().hint}
                  control={<Dropdown testID={`${c().key}-${id()}`} label={c().label} value={c().value} options={c().options} selected={c().selected} onPick={(k) => c().pick(k)} />} />
              )}</If>
              <If when={!SHARED_MEMBERS()[id()] && canEditTeam(st)}>
                <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 6 }}>
                  <Button testID={`member-edit-${id()}`} size="sm" pill icon="pencil" label={L("Name and instructions", "名字和工作说明")} onPress={() => editing.set(id())} />
                  <If when={id() !== "lead"}><Button testID={`member-remove-${id()}`} size="sm" pill variant="ghost" tone="danger" label={L("Remove", "移除")} onPress={() => void removeMember(st, id())} /></If>
                </View>
              </If>
            </View>
          </Fold>
        </>
      )}
    </Each>
    <If when={canEditTeam(st)}>
      <AddRow label={L("Add a member", "添加成员")} onPress={() => editing.set("")} testID="member-add" />
    </If>
    <MemberEditor settings={st} id={editing()} onClose={() => editing.set(null)} />
    </>
  );
}

/** Members, routines and the rest can be written from the app since the primary reports `work`; an older one would drop the edits. */
const canEditTeam = (st: Settings) => !!st.view()?.effective.work;


type DropdownOption = { id: string; label: string; detail?: string; testID?: string };

/**
 * A labelled value that opens a menu of its choices (each with a line saying what it means). At the end of a settings row
 * it is the bare value with a round chevron; among the fields of a form (`field`) it looks and lines up like one of them.
 */
function Dropdown(props: { field?: boolean; label: string; value: string; options: DropdownOption[]; selected: string; onPick: (id: string) => void; testID?: string }) {
  const open = signal(false);
  dialogLayer(open, () => open.set(false));
  const hasDetail = () => props.options.some((o) => !!o.detail);
  const longest = () => Math.max(0, ...props.options.map((o) => o.label.length));
  const width = () => hasDetail() ? { minWidth: 230, maxWidth: 310 } : { minWidth: Math.min(240, Math.max(148, Math.ceil(longest() * 10) + 46)), maxWidth: 260 };
  return (
    <Menu
      open={open()}
      onOpenChange={({ open: v }) => open.set(v)}
      align={props.field ? "start" : "end"}
      offset={6}
      margin={8}
      popupStyle={menuBox()} popupStartingStyle={menuEnter()} popupEndingStyle={menuLeave}
      trigger={
        <View
          role="button"
          testID={props.testID}
          accessibilityLabel={`${props.label}${L(": ", "：")}${props.value}`}
          hitSlop={touch && !props.field ? { top: 4, bottom: 4, left: 0, right: 0 } : 0}
          hoverStyle={props.field ? fieldHover() : { backgroundColor: colors.glassHover }}
          activeStyle={{ backgroundColor: colors.glassPressed }}
          style={{ flexDirection: "row", alignItems: "center", cursor: "default",
            ...(props.field ? { ...(fieldLook() as ViewStyle), gap: 10, height: FIELD_HEIGHT, paddingRight: 10, minWidth: 96 }
              : { gap: 6, height: touch ? 36 : 28, paddingLeft: 8, paddingRight: 4, borderRadius: corner.item, borderCurve: "circular", ...eases("background-color") }) }}
        >
          <Text style={{ flexGrow: props.field ? 1 : 0, fontSize: props.field ? controlFont : textSize.note, fontWeight: props.field ? "400" : "500", color: colors.text, numberOfLines: 1 }}>{props.value}</Text>
          <If when={!props.field} else={<Icon name="chevron-down" size={14} tint={colors.muted} />}>
            <View style={{ width: 20, height: 20, borderRadius: corner.round, backgroundColor: alpha(colors.text, isDark() ? 0.11 : 0.07), alignItems: "center", justifyContent: "center" }}>
              <Icon name="chevron-down" size={11} tint={colors.muted} />
            </View>
          </If>
        </View>
      }
    >
      <MenuPanel style={width()}>
      <Each of={props.options}>
        {(o) => (
          <MenuRow testID={o().testID} label={o().label} detail={o().detail} checked={o().id === props.selected}
            onSelect={() => o().id !== props.selected && props.onPick(o().id)} />
        )}
      </Each>
      </MenuPanel>
    </Menu>
  );
}

const Group = SettingsGroup;

// ---------------------------------------------------------------- notifications (Web Push through host.js; the system's in an installed app)

/** In an installed app (no page host) NSH shows the system's notifications; they appear while the app runs. */
const systemNotifications = () => !host.available();
/** The notifications this run showed, by id, to take them back. Ones without an event to open start with `zeno:`. */
const showing = new Set<string>();
const closeNotification = (id: string) => {
  if (!showing.delete(id)) return;
  Notifications.close(id).catch(() => {});
};
function clearNotification(ref: string) {
  if (systemNotifications()) closeNotification(ref);
  else hostCall("clearNotifications", { ref });
}
function setBadge(count: number) {
  if (systemNotifications()) Notifications.setBadge(count).catch(() => {}); // iOS refuses it before the permission
  else hostCall("setBadge", { count });
}
const DEVICES: Record<string, string> = { macos: "Mac", ios: "iPhone", android: "Android", windows: "Windows", linux: "Linux" };

type PushInfo = { supported: boolean; ios: boolean; standalone: boolean; permission: string; subscribed: boolean; endpoint: string | null; device: string };

async function systemInfo(): Promise<PushInfo | null> {
  try {
    const permission = await Notifications.permission();
    if (permission === "unavailable") return null;
    const off = !!(await Storage.getItem(KEYS.notifyOff));
    return { supported: true, ios: false, standalone: true, permission, subscribed: permission === "granted" && !off, endpoint: null, device: DEVICES[platform.os] ?? L("This device", "本设备") };
  } catch {
    return null;
  }
}

/** This device's push state and the steps that change it (the permission prompt needs the press that calls `enable`). */
function createPush(hub: Hub, success: (message: string) => void) {
  const info = signal<PushInfo | null>(null);
  const busy = signal(false);
  const note = signal<string | null>(null);
  const refresh = async () => info.set(systemNotifications() ? await systemInfo() : await hostCall<PushInfo>("pushState"));
  refresh();

  async function run(work: () => Promise<string>) {
    busy.set(true);
    note.set(null);
    try {
      success(await work());
    } catch (e) {
      note.set(e instanceof Error ? e.message : String(e));
    } finally {
      busy.set(false);
      await refresh();
    }
  }
  const enable = () =>
    run(async () => {
      if (systemNotifications()) {
        const permission = await Notifications.requestPermission();
        if (permission === "denied") throw new Error(L("Notifications are blocked. Allow Zeno in System Settings, then come back and turn them on.", "通知被拦截了：请在系统设置里允许 Zeno 发通知，再回来开启"));
        if (permission !== "granted") throw new Error(L("Notifications aren’t on", "没有开启通知"));
        await Storage.removeItem(KEYS.notifyOff);
        return L("On. Decisions that need you appear as system notifications.", "已开启：需要你决定的事会发到系统通知");
      }
      // Ask the browser first, while the press still counts as the user's gesture.
      const v = hub.api("GET", "/api/push/vapid");
      const key = (await v).data.publicKey;
      if (typeof key !== "string" || !key) throw new Error(L("The server hasn’t set up push yet, so it can’t be turned on", "服务器还没有配置推送，暂时无法开启"));
      const r = await hostCall<{ permission: string; subscription: unknown; device?: string }>("pushEnable", { publicKey: key });
      if (!r) throw new Error(L("Web push isn’t supported here", "这个环境不支持网页推送"));
      if (r.permission === "denied") throw new Error(L("Notifications are blocked. Allow Zeno in your browser or system settings, then come back and turn them on.", "通知被拦截了：请在浏览器或系统设置里允许 Zeno 发通知，再回来开启"));
      if (r.permission !== "granted" || !r.subscription) throw new Error(L("Notifications aren’t on", "没有开启通知"));
      const s = await hub.api("POST", "/api/push/subscribe", { subscription: r.subscription, device_label: r.device ?? untracked(info)?.device ?? L("Device", "设备") });
      if (!s.ok) throw new Error(L(`Subscription failed (${s.status || "can’t reach the server"})`, `订阅失败（${s.status || "连不上服务器"}）`));
      return L("On. Decisions that need you are pushed to this device.", "已开启：需要你决定的事会推送到这台设备");
    });
  const disable = () =>
    run(async () => {
      if (systemNotifications()) {
        await Storage.setItem(KEYS.notifyOff, "1");
        for (const id of [...showing]) closeNotification(id);
        return L("Notifications are off on this device", "已关闭这台设备的通知");
      }
      const r = await hostCall<{ endpoint: string | null }>("pushDisable");
      if (r?.endpoint) await hub.api("POST", "/api/push/unsubscribe", { endpoint: r.endpoint });
      return L("Notifications are off on this device", "已关闭这台设备的通知");
    });
  const test = () =>
    run(async () => {
      if (systemNotifications()) {
        showing.add("zeno:test");
        if (!(await Notifications.show({ id: "zeno:test", title: "Zeno", body: L("Test notification: system notifications are working.", "测试通知：系统通知已开通。"), silent: true }))) throw new Error(L("The system didn’t accept the notification", "系统没有接收这条通知"));
        return L("Test notification sent", "测试通知已发出");
      }
      const r = await hub.api("POST", "/api/push/test");
      if (!r.ok) throw new Error(L(`Couldn’t send the test notification (${r.status || "can’t reach the server"})`, `测试通知发送失败（${r.status || "连不上服务器"}）`));
      return L("Test notification sent. It should arrive in a few seconds.", "测试通知已发出，几秒内会到");
    });
  /** iOS shows web push only to an app added to the home screen. */
  const needsHomeScreen = () => !!info()?.ios && !info()?.standalone;
  const canAsk = () => !!info()?.supported && !needsHomeScreen();
  return { info, busy, note, refresh, enable, disable, test, needsHomeScreen, canAsk };
}
type Push = ReturnType<typeof createPush>;

function Steps(props: { steps: string[] }) {
  return (
    <View style={{ gap: 8 }}>
      <Each of={props.steps}>
        {(s, i) => (
          <View style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
            <View style={{ width: 22, height: 22, borderRadius: corner.round, alignItems: "center", justifyContent: "center", backgroundColor: tints.accent }}>
              <Text style={{ fontSize: textSize.small, fontWeight: "700", color: colors.accent }}>{String(i() + 1)}</Text>
            </View>
            <Text style={{ flex: 1, fontSize: textSize.body, lineHeight: 22, color: colors.text }}>{s()}</Text>
          </View>
        )}
      </Each>
    </View>
  );
}

function NotifySettings(props: { push: Push; view: SettingsView | null; save: (patch: SettingsChange) => void; wide: boolean }) {
  const push = props.push;
  const { prefs, setKind, setQuiet, state } = notifyModel(push, () => props.view, props.save);
  return (
    <View style={{ gap: 22 }}>
      <Group
        title={L("This device", "本设备通知")}
        hint={systemNotifications() ? L("While Zeno is running, decisions that need you appear as system notifications. Click one to jump to it.", "Zeno 运行时，等你决定的事会发系统通知，点开直接到这一条。") : L("Decisions that need you are pushed to your phone. You can pick an option right from the notification.", "等你决定的事推送到手机；通知上可以直接选择选项。")}
      >
        <SettingsItem first style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Indicator status={push.info()?.subscribed ? "online" : push.info()?.permission === "denied" ? "error" : "idle"} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={{ fontSize: textSize.note, fontWeight: "500", color: colors.text }}>{deviceName(push)}</Text>
              <Text testID="push-state" style={{ fontSize: textSize.small, lineHeight: 16, color: colors.muted }}>{state()}</Text>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <If
                when={push.info()?.subscribed}
                else={<Button testID="push-enable" size="sm" pill label={L("Turn on notifications", "开启通知")} variant="primary" loading={push.busy()} disabled={!push.canAsk()} onPress={push.enable} />}
              >
                <Button testID="push-test" size="sm" pill label={L("Send test", "发测试通知")} variant="secondary" loading={push.busy()} onPress={push.test} />
                <Button testID="push-disable" size="sm" pill label={L("Turn off", "关闭")} variant="ghost" onPress={push.disable} />
              </If>
            </View>
          </View>
          <If when={push.needsHomeScreen()}>
            <View style={{ gap: 8, padding: 12, borderRadius: corner.badge, backgroundColor: colors.inset }}>
              <Text style={{ fontSize: textSize.note, fontWeight: "600", color: colors.text }}>{L("Turn on notifications on iPhone", "在 iPhone 上开启通知")}</Text>
              <Steps steps={[L("In Safari, tap the Share button at the bottom", "在 Safari 里点底部的「分享」按钮"), L("Choose “Add to Home Screen”, then tap “Add”", "选「添加到主屏幕」，再点「添加」"), L("Open Zeno from the Home Screen, sign in, and tap “Turn on notifications” here", "从主屏幕打开 Zeno，登录后回到这里点「开启通知」")]} />
            </View>
          </If>
          <If when={push.info()?.permission === "denied" && !push.needsHomeScreen()}>
            <Text style={{ fontSize: textSize.small, lineHeight: 17, color: colors.muted }}>{systemNotifications() ? L("Allow Zeno in System Settings → Notifications, then come back and turn them on.", "在系统设置 → 通知里允许 Zeno，再回来开启。") : L("Allow Zeno in the browser’s site settings (or System Settings → Notifications), then reload and turn them on.", "在浏览器的网站设置（或系统设置 → 通知）里允许 Zeno，然后刷新页面再开启。")}</Text>
          </If>
          <If when={push.note()}>
            <Text testID="push-note" style={{ fontSize: textSize.small, lineHeight: 17, color: colors.danger }}>{push.note()}</Text>
          </If>
        </SettingsItem>
      </Group>

      <If when={props.view}>
        <Group title={L("What to push", "推送类型")}>
          <Each of={NOTIFY_KINDS()}>
            {(k, i) => (
              <SettingsRow
                first={i() === 0}
                label={k()[1]}
                control={
                  <Switch
                    testID={`notify-${k()[0]}`}
                    label={k()[1]}
                    checked={prefs().kinds[k()[0]]}
                    onChange={(on) => setKind(k()[0], on)}
                  />
                }
              />
            )}
          </Each>
        </Group>

        <Group
          title={L("Quiet hours", "免打扰时段")}
          hint={L(`Recorded but not pushed during these hours (time zone ${prefs().tz}).`, `这段时间只记录，不推送通知（时区 ${prefs().tz}）。`)}
        >
          <SettingsRow
            first
            stacked={touch}
            label={L("Schedule", "免打扰窗口")}
            control={
              <Segmented<string>
                accessibilityLabel={L("Quiet hours", "免打扰时段")}
                value={quietKey(prefs().quiet_hours)}
                onChange={(k) => {
                  const found = QUIET_PRESETS().find((q) => quietKey(q.value) === k);
                  if (found) setQuiet(found.value);
                }}
                options={QUIET_PRESETS().map((q) => ({
                  value: quietKey(q.value),
                  label: q.label,
                  testID: `quiet-${quietKey(q.value)}`,
                }))}
              />
            }
          />
        </Group>
      </If>
    </View>
  );
}

/** What to save: the changed values, or for a list, which is saved whole (commands, MCP servers, repositories), a function that makes
 *  the change on the settings as they are on the server, read just before. A list that could not be read looks empty, and one read
 *  this morning lacks what another device has added since: saved like that, the rest would be gone for the whole team. It answers
 *  with the reason (a text) when the change cannot be made there. */
type SettingsChange = Record<string, unknown> | ((now: SettingsView) => Record<string, unknown> | string);
/** Until a computer has reported, the server has no settings, only an empty answer: nothing to show, and nothing to change a list on. */
const settingsHere = (v: SettingsView) => Array.isArray(v?.effective?.agents);
/** An entry edited or switched here that is not on the list any more: it is not quietly put back. */
const goneText = (name: string) => L(`“${name}” was deleted or renamed on another device`, `「${name}」已在别的设备上删除或改名`);

/** The team's settings, shared by the settings page and the pages it pushes on phones. */
function createSettings(hub: Hub) {
  const view = signal<SettingsView | null>(null);
  const error = signal("");
  /** Why they could not be read. Apart from `error`, which a change left: that one is not for a Retry to settle. */
  const loadError = signal("");
  const toast = createSettingsToast();
  const saving = signal(0);
  let writes = Promise.resolve();
  let revision = 0;
  let confirmed: SettingsView | null = null;
  const pending: { patch: SettingsChange }[] = [];
  function merge(base: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
    const result = { ...base };
    for (const [key, value] of Object.entries(patch)) {
      const previous = result[key];
      result[key] = value && typeof value === "object" && !Array.isArray(value)
        ? merge(previous && typeof previous === "object" && !Array.isArray(previous) ? previous as Record<string, unknown> : {}, value as Record<string, unknown>)
        : value;
    }
    return result;
  }
  function refresh() {
    if (!confirmed) return;
    const next = pending.reduce((now, { patch }) => {
      const p = typeof patch === "function" ? patch(settingsShown(now)) : patch;
      return typeof p === "string" ? now : { ...now, current: merge(now.current, p) };
    }, confirmed);
    view.set(settingsShown(next));
  }
  const read = async (): Promise<SettingsView> => {
    const v = await hub.settings();
    if (!settingsHere(v)) throw new Error(L("The team’s settings are not here yet: no computer has reported them", "还没有团队的设置：没有电脑上报过"));
    return v;
  };
  let loading: Promise<boolean> | null = null;
  /** Whether what the server has now is shown. */
  const load = (): Promise<boolean> => {
    if (loading) return loading;
    error.set("");
    loadError.set("");
    const started = revision;
    return loading = read()
      .then((v) => {
        if (started !== revision || saving()) return false;
        const prev = confirmed;
        confirmed = v;
        try {
          refresh();
        } catch (e) {
          confirmed = prev;
          throw e;
        }
        return true;
      })
      .catch((e) => {
        if (started === revision && !saving()) loadError.set(String((e as { message?: unknown })?.message ?? e));
        return false;
      })
      .finally(() => {
        loading = null;
      });
  };
  /** Whether it was saved. What a control was editing must stay in it until this says so. `said`: what the toast says instead of
   *  "Saved", and what takes it back. */
  async function save(patch: SettingsChange, said?: { text: string; undo?: () => void }): Promise<boolean> {
    revision++;
    error.set("");
    toast.dismiss();
    saving.update((n) => n + 1);
    const item = { patch };
    pending.push(item);
    try {
      refresh();
      const request = writes.then(async () => {
        if (typeof patch !== "function") return hub.settings(patch);
        confirmed = await read().catch((e: Error) => { throw new Error(L(`${e.message}. Nothing was changed.`, `${e.message}，什么都没改。`)); });
        const p = patch(settingsShown(confirmed));
        if (typeof p === "string") throw new Error(p);
        return hub.settings(p);
      });
      writes = request.then(() => {}, () => {});
      const saved = await request;
      if (settingsHere(saved)) confirmed = saved;
      loadError.set("");
      return true;
    } catch (e) {
      error.set(e instanceof Error ? e.message : String(e));
      toast.show(error(), "danger"); // the page's own line is at its top, often scrolled away
      return false;
    } finally {
      pending.splice(pending.indexOf(item), 1);
      refresh();
      saving.update((n) => n - 1);
      if (!saving() && !error()) {
        toast.show(said?.text ?? L("Saved", "已保存"), "success", said?.undo);
      }
    }
  }
  /** Edits that wait for their Save. Kept here, not in the page: another tab, or closing the window, does not drop them. */
  const drafts = {
    tags: signal<Record<string, string>>({}),
    /** Each machine's tags as they were when the typing began. */
    tagsFrom: {} as Record<string, string[]>,
    priority: signal<Record<string, number>>({}),
    slackSignature: signal<string | undefined>(undefined),
    discordSignature: signal<string | undefined>(undefined),
    signature: signal<string | undefined>(undefined),
    discordKeywords: listText(),
    repo: signal(""),
    /** What to add to and take off the list, not a copy of it: a copy would undo what another device changed meanwhile. */
    allowIps: signal<{ add: string[]; remove: string[] }>({ add: [], remove: [] }),
  };
  // the command being added in 常用指令 (kept here: the settings page may be laid out again while typing)
  /** The command editor: `editing` is undefined when closed, "" for a new command, else the name being edited. */
  /** `left`: what was typed in a dialog closed without Save or Cancel, there again when it opens for the same one (`of`; "": a new one). */
  const commandDraft = { name: signal(""), text: signal(""), editing: signal<string | undefined>(undefined), note: signal(""), left: signal<{ of: string; name: string; text: string } | null>(null) };
  /** The section the wide settings page shows (its list picks it). */
  const tab = signal<SettingsTab>("notify");
  /** The MCP server editor: `editing` as for commands. */
  const mcpDraft = { editing: signal<string | undefined>(undefined), name: signal(""), type: signal<"stdio" | "http">("stdio"), command: signal(""), env: signal(""), url: signal(""), headers: signal(""), note: signal("") };
  /** The team's shared keys (names only: values never come back to the app) and the key editor. */
  const secrets = signal<{ name: string; updated: string }[] | null>(null);
  const loadSecrets = async () => {
    const r = await hub.api("GET", "/api/secrets");
    if (r.ok && Array.isArray(r.data.secrets)) secrets.set(r.data.secrets as { name: string; updated: string }[]);
  };
  const putSecret = async (name: string, value: string | null, said = value === null ? L("Deleted", "已删除") : L("Saved", "已保存")) => {
    saving.update((n) => n + 1);
    const r = await hub.api("PUT", "/api/secrets", { name, value });
    saving.update((n) => n - 1);
    if (r.ok && Array.isArray(r.data.secrets)) { secrets.set(r.data.secrets as { name: string; updated: string }[]); toast.show(said); return true; }
    error.set(String(r.data.error ?? L(`Couldn’t save the key (${r.status})`, `密钥保存失败（${r.status}）`)));
    return false;
  };
  /** The stored values of AI-account credentials (keys, tokens, hosts), for the account editor; other secrets never come back. */
  const revealSecrets = async (names: string[]): Promise<Record<string, string>> => {
    if (!names.length) return {};
    const r = await hub.api("POST", "/api/secrets/reveal", { names }).catch(() => null);
    return r?.ok && r.data.values && typeof r.data.values === "object" ? (r.data.values as Record<string, string>) : {};
  };
  /** Every online machine's AI accounts as it last reported them (state, cooldown, which one is in use). */
  const hostAccounts = () => (hub.status()?.hosts ?? []).flatMap((h) => (h.accounts ?? []).map((a) => ({ ...a, host: h.host })));
  const secretDraft = { editing: signal<string | undefined>(undefined), name: signal(""), value: signal(""), note: signal("") };
  /** Remote MCP servers signed in once for every machine (the Worker keeps and renews the tokens; none come here). */
  const oauth = signal<{ name: string; signed_in: boolean; expires_at?: number; renewable: boolean }[] | null>(null);
  const oauthBusy = signal("");
  const loadOAuth = async () => {
    const r = await hub.api("GET", "/api/mcp-oauth");
    if (r.ok && Array.isArray(r.data.servers)) oauth.set(r.data.servers as never);
  };
  const signIn = async (name: string) => {
    oauthBusy.set(name);
    const r = await hub.api("POST", "/api/mcp-oauth/start", { name });
    oauthBusy.set("");
    if (!r.ok || typeof r.data.url !== "string") return error.set(String(r.data.error ?? L(`Couldn’t start signing in (${r.status})`, `无法开始登录（${r.status}）`)));
    if (!(await openUrl(r.data.url).catch(() => ({ opened: false }))).opened) return error.set(L("Could not open the sign-in page", "无法打开登录页面"));
    toast.show(L("Finish signing in in the browser, then come back", "在浏览器里完成登录后回到这里"));
    // the browser finishes it with the Worker: look until it shows up (up to the sign-in link's 10 minutes)
    for (let i = 0; i < 200; i++) {
      await new Promise((ok) => setTimeout(ok, 3000));
      await loadOAuth();
      if ((oauth() ?? []).some((o) => o.name === name && o.signed_in)) return;
    }
  };
  const signOut = async (name: string) => {
    const r = await hub.api("DELETE", `/api/mcp-oauth?name=${encodeURIComponent(name)}`);
    if (r.ok && Array.isArray(r.data.servers)) { oauth.set(r.data.servers as never); toast.show(L("Signed out", "已退出登录")); }
    else error.set(String(r.data.error ?? L(`Couldn’t sign out (${r.status})`, `没能退出登录（${r.status}）`)));
  };
  return { hub, view, error, loadError, toast, saving, load, save, drafts, commandDraft, mcpDraft, tab, secrets, loadSecrets, putSecret, revealSecrets, hostAccounts, secretDraft, oauth, oauthBusy, loadOAuth, signIn, signOut };
}
type Settings = ReturnType<typeof createSettings>;
/** Takes one entry off a saved list, with an Undo that puts it back where it was, in the list as it is by then. */
function takeOff(list: () => string[], item: string, save: (change: ListChange, said: { text: string; undo?: () => void }) => Promise<boolean>) {
  const at = list().indexOf(item);
  void save((now) => now.filter((x) => x !== item), { text: L("Removed", "已移除"), undo: () => {
    if (!list().includes(item)) void save((now) => (now.includes(item) ? now : [...now.slice(0, at), item, ...now.slice(at)]), { text: L("Put back", "已放回") });
  } });
}
/** Asks before something that cannot be brought back goes; `lost` says what goes with it. */
const confirmLoss = async (title: string, lost: string, label = L("Delete", "删除")): Promise<boolean> =>
  (await showAlert({ title, description: lost, actions: [{ id: "keep", label: L("Cancel", "取消"), role: "cancel" }, { id: "delete", label, role: "destructive" }] })).action === "delete";
/** Signing this device out, after asking. */
async function confirmSignOut(signOut: () => void) {
  const r = await showAlert({
    title: L("Sign out?", "退出登录？"),
    description: L("Notifications will be turned off on this device, and you’ll need to sign in again next time.", "这台设备会关闭通知，下次打开需要重新登录。"),
    actions: [
      { id: "cancel", label: L("Cancel", "取消"), role: "cancel" },
      { id: "logout", label: L("Sign out", "退出登录"), role: "destructive" },
    ],
  });
  if (r.action === "logout") signOut();
}
/** The settings could not be read. */
function SettingsLoadError(props: { settings: Settings; style?: ViewStyle }) {
  return <If when={props.settings.loadError()}><LoadError testID="settings-load-error" text={props.settings.loadError()} onRetry={props.settings.load} style={props.style} /></If>;
}

/** Send a field's draft. It leaves the field only once it was saved, and only if nothing was typed meanwhile. */
async function saveDraft(draft: Signal<string | undefined>, send: (value: string) => Promise<boolean>) {
  const sent = untracked(draft);
  if (sent !== undefined && (await send(sent)) && untracked(draft) === sent) draft.set(undefined);
}
/** The same for a table of drafts, one per machine. */
function dropSaved<T>(draft: Signal<Record<string, T>>, sent: Record<string, T>) {
  draft.update((d) => Object.fromEntries(Object.entries(d).filter(([k, v]) => !(k in sent) || v !== sent[k])));
}
/** A list edited as text. `from`: the list the typing began with; what another device changes after that is no part of the edit. */
type ListText = { text: Signal<string | undefined>; from: string[] };
const listText = (): ListText => ({ text: signal<string | undefined>(undefined), from: [] });
function typeList(d: ListText, text: string, shown: string[]) {
  if (untracked(d.text) === undefined) d.from = shown;
  d.text.set(text);
}
const saveList = (d: ListText, split: (text: string) => string[], save: (change: ListChange) => Promise<boolean>) => saveDraft(d.text, async (text) => {
  const from = d.from, to = split(text), saved = await save(listChange(from, to));
  if (saved && d.from === from) d.from = to; // what was typed meanwhile goes on from there
  return saved;
});
/** One machine's draft changed. Put back to the saved value it is no edit any more, so it must not hide a later change made elsewhere. */
function setDraft<T>(draft: Signal<Record<string, T>>, key: string, value: T, saved: T) {
  draft.update((d) => { const { [key]: _, ...rest } = d; return value === saved ? rest : { ...rest, [key]: value }; });
}
/** A word before Zeno's own line is changed: what it is there for. */
const confirmSignature = async (): Promise<boolean> => (await showAlert({
  title: L("Change the default line?", "要换掉默认标注吗？"),
  description: L(
    "This line tells people that an AI did the work, and introduces Zeno to them along the way. If you like Zeno, you are welcome to keep it.",
    "这行字会告诉对方内容出自 AI，也顺便介绍一下 Zeno。如果你觉得 Zeno 好用，欢迎留着它。",
  ),
  actions: [
    { id: "keep", label: L("Cancel", "取消"), role: "cancel" },
    { id: "edit", label: L("Continue", "继续修改") },
  ],
})).action === "edit";

/** Where the preview of a signature draws the mark. */
const MARK_AT = "\u0000";

/** The line under what Zeno posts: how it reads under a message, a field to change it, with a word first where it is Zeno's own, and
 *  a button back to the default, which is there (dimmed) also while the default is in use, so that it can be found. */
function SignatureEditor(props: {
  testID: string; settings: Settings; draft: Signal<string | undefined>; saved: () => string;
  /** The owner's line for everywhere, which one place follows while it has none of its own. */
  shared?: () => string;
  sample: string; by: () => SignedBy; hint: string; saveID?: string; save: (text: string) => Promise<boolean>;
}) {
  // the line follows the team's language, which is not always the app's
  const zh = () => (props.settings.view()?.effective.language ?? lang()) !== "en";
  const inUse = () => props.saved().trim() || props.shared?.().trim() || "";
  const line = (text: string) => signatureLine(text, { agent: agentDisplayName("lead", zh()), model: "Opus 5.6", ...props.by() }, zh());
  // what is there without a text for this place, with its blanks
  const standard = () => props.shared?.().trim() || signatureTemplate(zh());
  // around the mark: one part where the line has none
  const parts = () => line(cleanSignature(props.draft() ?? inUse()) || standard()).split(MARK_AT);
  const start = async () => {
    if (!untracked(inUse) && !(await confirmSignature())) return;
    props.draft.set(untracked(inUse) || untracked(standard));
  };
  // the default is kept as "", so that it goes on following the language, and here the line for everywhere
  const send = () => void saveDraft(props.draft, (v) => { const text = cleanSignature(v); return props.save(text === untracked(standard) ? "" : text); });
  const reset = (isDefault: () => boolean, onPress: () => void) => (
    <Button testID={`${props.testID}-reset`} size="sm" pill variant="ghost" label={L("Restore default", "恢复默认")} disabled={isDefault() || props.settings.saving() > 0} onPress={onPress} />
  );
  return (
    <View style={{ gap: 12, paddingHorizontal: touch ? 16 : 14, paddingVertical: 12 }}>
      <View testID={`${props.testID}-preview`} style={{ gap: 4, paddingLeft: 12, borderLeftWidth: 3, borderColor: colors.border }}>
        <Text style={{ fontSize: controlFont, lineHeight: touch ? 21 : 19, color: colors.text }}>{props.sample}</Text>
        <Text testID={`${props.testID}-line`} style={{ fontSize: textSize.small, lineHeight: touch ? 19 : 17, color: colors.muted }}>
          {parts()[0]}
          <If when={parts().length > 1}><View testID={`${props.testID}-mark`} style={{ verticalAlign: "middle", width: touch ? 18 : 17 }}><Mark size={touch ? 14 : 13} /></View></If>
          {parts()[1] ?? ""}
        </Text>
      </View>
      <If when={props.draft() !== undefined} else={
        <View style={{ flexDirection: touch ? "column" : "row", alignItems: touch ? "stretch" : "center", gap: 8 }}>
          <Text style={{ ...(touch ? {} : { flex: 1, minWidth: 0 }), fontSize: textSize.small, lineHeight: touch ? 17 : 16, color: colors.muted }}>{props.hint}</Text>
          <View style={{ flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 6 }}>
            {reset(() => !props.saved().trim(), () => void props.save(""))}
            <Button testID={`${props.testID}-edit`} size="sm" pill variant="secondary" label={L("Change", "修改")} onPress={() => void start()} />
          </View>
        </View>
      }>
        <LongField autoFocus testID={props.testID} height={touch ? 84 : 64} label={L("Signature", "尾部标注")} value={props.draft() ?? ""} onChange={(v) => props.draft.set(v)} placeholder={standard()} />
        <Text style={{ fontSize: textSize.small, lineHeight: touch ? 17 : 16, color: colors.muted }}>{L(
          "Filled in for each message: {zeno} with its link, {owner} you, {agent} the member, {model} the AI model.",
          "这几处会自动填上：{zeno} 是 Zeno 和链接，{owner} 是你，{agent} 是成员，{model} 是 AI 模型。",
        )}</Text>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
          {reset(() => props.draft()?.trim() === standard(), () => props.draft.set(untracked(standard)))}
          <DraftActions testID={props.testID} saveID={props.saveID} busy={props.settings.saving() > 0} onSave={send} onDiscard={() => props.draft.set(undefined)} />
        </View>
      </If>
    </View>
  );
}

/** Discard and Save, beside the edits they act on. */
function DraftActions(props: { testID: string; saveID?: string; busy?: boolean; onDiscard: () => void; onSave: () => void }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 6 }}>
      <Button testID={`${props.testID}-discard`} size="sm" pill label={L("Discard", "放弃")} variant="ghost" disabled={props.busy} onPress={props.onDiscard} />
      <Button testID={props.saveID ?? `${props.testID}-save`} size="sm" pill label={L("Save", "保存")} variant="primary" disabled={props.busy} onPress={props.onSave} />
    </View>
  );
}

/** The sections of the wide settings page, in its list's order. */
const SETTINGS_TABS = () => [
  ["notify", L("Notifications", "通知"), "bell"],
  ["members", L("Members", "成员"), "users"],
  ["routines", L("Routines", "例行任务"), "routine"],
  ["parallel", L("How it works", "工作方式"), "layers"],
  ["commands", L("Commands", "常用指令"), "terminal"],
  ["mcp", "MCP", "components"],
  ["claude", L("AI accounts", "AI 账号"), "key"],
  ["slack", "Slack", "hash"],
  ["discord", "Discord", "chat"],
  ["github", "GitHub", "github"],
  ["storage", L("Storage", "存储"), "photos"],
  ["version", L("Version", "版本"), "package"],
  ["rules", L("Rules & memory", "规则与记忆"), "scroll"],
  ["licenses", L("Open source licenses", "开源许可"), "document"],
  ["account", L("Account", "账号"), "user"],
] as const;
type SettingsTab = ReturnType<typeof SETTINGS_TABS>[number][0];

/** Each section's icon tile color, as the system's Settings colors its sections. */
/** What each part of the settings is for, in a few words. */
const SETTINGS_ABOUT = (): Record<SettingsTab, string> => ({
  notify: L("When Zeno may interrupt you", "什么时候可以打扰你"), members: L("Who does what, and with which AI", "谁做什么，用哪个 AI"), routines: L("What runs by itself, and when", "定时自己做的事"),
  parallel: L("Language, limits, what to ask first", "语言、并行数、哪些先问你"), commands: L("Your own words behind a /", "输入 / 就能用的话"), mcp: L("Tools and keys for the team", "给团队用的工具和密钥"),
  claude: L("Claude, Codex, Antigravity", "Claude、Codex、Antigravity"), slack: L("Give work and answer there", "在 Slack 里派活和回复"), discord: L("Give work and answer there", "在 Discord 里派活和回复"),
  github: L("Repositories and merging", "关联的仓库，怎么合并"), storage: L("How long files are kept", "文件保留多久"), version: L("Updates and repairs", "更新和自动修复"), rules: L("What the team keeps to", "团队记住的规则和偏好"),
  licenses: L("The work of others inside", "里面用到的开源项目"), account: L("Devices and sign-in", "设备和登录"),
});
/** The list's groups of sections (the account comes last). */
const SETTINGS_GROUPS: SettingsTab[][] = [["notify"], ["members", "routines", "parallel"], ["commands", "mcp", "claude", "slack", "discord", "github"], ["storage", "version", "rules", "licenses"]];

/** Words that find a section in the settings search besides its name (what is on its page), in both languages. */
const TAB_WORDS: Record<SettingsTab, string> = {
  notify: "push quiet hours alerts 推送 免打扰 提醒",
  members: "agents members model autonomy roles cli effort thinking reasoning assistant opus sonnet haiku fable codex agy antigravity 角色 模型 自主 思考 等级 助手",
  routines: "schedule cron timer 定时 计划",
  parallel: "machines computers priority tags concurrency hosts android ios 机器 电脑 优先级 标签 并发 language judge idle timeout folders permissions 语言 拍板 决定 空闲 时长 文件夹 权限 signature footer attribution 尾部标注 署名 签名",
  commands: "slash prompts 指令 斜杠",
  mcp: "servers tools keys secrets oauth 服务 工具 密钥",
  claude: "token api key subscription account codex agy antigravity 令牌 订阅 账号",
  slack: "messages reply mentions dm token workspace 消息 回复 提及 私信 令牌 工作区",
  discord: "community server bot channels forum digest questions 社区 服务器 机器人 频道 论坛 汇总 问题",
  github: "pull requests pr repos repositories merge squash 仓库 合并 评审 项目",
  storage: "images media retention 图片 保留 媒体",
  version: "update upgrade machines computers code 电脑 更新 升级 代码",
  rules: "memory preferences decisions 记忆 偏好 决策 决定",
  licenses: "legal copyright notices third party mit apache 法律 版权 声明 第三方",
  account: "sign out logout server connection language ip allow privacy hide show email address url 退出 登录 服务器 连接 语言 白名单 隐私 隐藏 显示 邮箱 地址",
};

/** The settings sections whose name or contents match the search. */
const matchTabs = (q: string): Set<SettingsTab> => {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return new Set(SETTINGS_TABS().filter(([k, label]) => {
    const hay = `${label} ${k} ${TAB_WORDS[k]}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  }).map((t) => t[0]));
};

/**
 * IP addresses and the emails of AI accounts show as `****` while private info is hidden, so a screenshot or someone
 * looking over the shoulder does not leak them. One switch on the Account page shows or hides all of them; hidden is the
 * default and the choice is kept on this device. The owner's own email always shows, and the server address has a row of
 * its own (`AddressRow`).
 */
const PRIVATE_KEY = "hub.showPrivate";
const revealed = signal(false);
const MASK = "****";
const setRevealed = (on: boolean) => { revealed.set(on); void Storage.setItem(PRIVATE_KEY, on ? "1" : "0"); };
/** `value` as it is while private info is shown, else `****`. */
const priv = (value: string) => revealed() ? value : MASK;
const PRIVATE_LABEL = () => L("Show IPs and AI account emails", "显示 IP 和 AI 账号邮箱");
const PRIVATE_HINT = () => L("While this is off, IPs and the emails of AI accounts show as ****, so screenshots and screen sharing stay safe. The address under your account shows only when you press it.", "关闭时，IP 和 AI 账号的邮箱显示为 ****，截图或共享屏幕时不会泄露。账号下面的地址要点一下才显示。");
/** The one switch that shows or hides every IP and AI account email in the app. */
function PrivateSwitch() {
  return <Switch testID="show-private" label={PRIVATE_LABEL()} checked={revealed()} onChange={setRevealed} />;
}
/** Who is signed in, as a title. A server without an owner email has none to tell. */
const accountTitleOf = (hub: Hub) => hub.account() || L("My account", "我的账号");
/** The server's address on the Account page: `****` until pressed, and hidden again the next time the page opens. */
function AddressRow(props: { url: string }) {
  const show = signal(false);
  const text = () => show() ? props.url.replace(/^https?:\/\//, "") : MASK;
  return (
    <SetRow label={L("Address", "地址")} detail={text()} onPress={() => show.update((x) => !x)} testID="account-address"
      accessibilityLabel={show() ? L(`Address, ${text()}. Press to hide`, `地址，${text()}，点按隐藏`) : L("Address, hidden. Press to show", "地址，已隐藏，点按显示")}
      trailing={<Icon name={show() ? "eye-off" : "eye"} size={touch ? 20 : 16} tint={colors.muted} />} />
  );
}

/** What the connection to the server is doing, for the settings' account card. */
const connLabel = (c: string) => c === "live" ? L("Connected", "已连接") : c === "unauthorized" ? L("Signed out", "登录已过期") : c === "blocked" ? L("Blocked", "已拦截") : L("Reconnecting…", "重连中…");
const connStatus = (c: string): IndicatorStatus => c === "live" ? "online" : c === "unauthorized" || c === "blocked" ? "error" : "waiting";

/** The wide (desktop, tablet, wide browser) settings page. */
function TeamSettings(props: { hub: Hub; push: Push; settings: Settings; wide: boolean; onRule: (path: string) => void; onConnection: () => void; onDisconnect: () => void; onMachine: (host: string) => void }) {
  const { view, error, save } = props.settings;
  props.settings.load();
  const eff = () => view()?.effective;
  const tab = props.settings.tab;
  const on = (k: SettingsTab) => tab() === k;
  const query = signal("");
  const found = () => query().trim() ? matchTabs(query()) : new Set(SETTINGS_TABS().map((t) => t[0]));
  const goTab = (next: SettingsTab) => tab.set(next);
  let detailScroll: ScrollRef | undefined;
  effect(() => {
    tab();
    untracked(() => detailScroll?.scrollTo({ y: 0, animated: false }));
  });
  const activeTitle = () => SETTINGS_TABS().find((t) => t[0] === tab())?.[1] ?? L("Settings", "设置");
  const item = (k: SettingsTab, title: string, detail: string) => (
    <View role="tab" testID={`settings-tab-${k}`} accessibilityLabel={title} accessibilityState={{ selected: on(k) }} onPress={() => goTab(k)}
      hoverStyle={on(k) ? undefined : { backgroundColor: colors.glassHover }} focusVisibleStyle={focusRing()}
      style={{ gap: 1, paddingHorizontal: 14, paddingVertical: 9, borderRadius: corner.item, borderCurve: "continuous", cursor: "pointer", backgroundColor: on(k) ? pickedFill() : "transparent", ...eases("background-color") }}>
      <Text style={{ fontSize: textSize.body, lineHeight: 20, fontWeight: on(k) ? "600" : "500", color: colors.text, numberOfLines: 1 }}>{title}</Text>
      <Text style={{ fontSize: textSize.small, lineHeight: 17, color: colors.muted, numberOfLines: 1 }}>{detail}</Text>
    </View>
  );
  return (
    <View testID="settings-window" style={{ flex: 1, flexDirection: "row", minWidth: 0 }}>
      <View testID="settings-nav" role="tablist" style={{ width: 252, flexShrink: 0, paddingLeft: 20, paddingBottom: 12 }}>
        <View style={{ paddingHorizontal: 2, paddingBottom: 8 }}>
          <SearchField
            testID="settings-search"
            value={query()}
            onChange={query.set}
            onSubmit={() => { const first = SETTINGS_TABS().find((t) => found().has(t[0])); if (first) goTab(first[0]); }}
            onClear={() => query.set("")}
            placeholder={L("Search settings", "搜索设置")}
            clearLabel={L("Clear search", "清除搜索")}
          />
        </View>
        <Scroll testID="settings-list" fadingEdgeLength={LIST_FADE} style={{ flex: 1 }}>
          <View style={{ gap: 2, paddingVertical: 4 }}>
            <Each of={SETTINGS_GROUPS.flat().filter((k) => found().has(k))} key={(k) => k}>
              {(k) => item(k(), SETTINGS_TABS().find((t) => t[0] === k())![1], SETTINGS_ABOUT()[k()])}
            </Each>
            <If when={found().has("account")}>{item("account", L("Account", "账号"), `${props.hub.conn() === "live" ? "" : connLabel(props.hub.conn()) + L(", ", "，")}${accountTitleOf(props.hub)}`)}</If>
            <If when={found().size === 0}>
              <Empty testID="settings-search-empty" style={{ paddingHorizontal: 14, paddingVertical: 20 }} text={L("No settings match", "没有匹配的设置")} />
            </If>
          </View>
        </Scroll>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Scroll ref={(r) => { detailScroll = r; }} fadingEdgeLength={LIST_FADE} style={{ flex: 1 }}>
          <View style={{ width: "100%", maxWidth: 620, alignSelf: "center", gap: 22, paddingHorizontal: 28, paddingTop: 2, paddingBottom: 76 /* clears a toast */ }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Text role="header" testID="settings-page-title" style={{ flex: 1, minWidth: 0, fontSize: textSize.display, lineHeight: 32, fontWeight: "600", letterSpacing: -0.3, color: colors.text, numberOfLines: 1 }}>{activeTitle()}</Text>
            </View>
            <If when={error()}>
              <Text testID="settings-note" style={{ alignSelf: "flex-end", fontSize: textSize.small, color: error() ? colors.danger : colors.up }}>{error()}</Text>
            </If>
            <SettingsLoadError settings={props.settings} />
            <If when={on("notify")}>
              <NotifySettings push={props.push} view={view()} save={save} wide={props.wide} />
            </If>
            <If when={on("members") || on("routines") || on("parallel")}>
            <If when={eff()} else={<If when={!props.settings.loadError()}><Skeleton testID="settings-reading" label={L("Loading", "正在读取")} boxed rows={5} /></If>}>
              {(e) => (
                <View style={{ gap: 22 }}>
                  <If when={on("members")}>
                  <Group hint={L("Press one to choose which AI it runs on, how hard it thinks, and how big a decision it brings to you.", "点开可以设置它用哪个 AI、思考多深、多大的事要先问你。")}>
                    <MemberRows settings={props.settings} />
                  </Group>
                  </If>

                  <If when={on("routines")}>
                  <Group hint={ROUTINES_HINT()}>
                    <RoutineRows settings={props.settings} />
                  </Group>
                  </If>

                  <If when={on("parallel")}>
                  <WorkSettings settings={props.settings} Wrap={Group} />
                  <Group title={L("Concurrency", "任务并发")}>
                    <SettingsRow
                      first
                      label={L("Tasks each computer runs at once", "每台电脑同时运行的任务数")}
                      control={<ParallelInput value={e().max_parallel ?? 2} onChange={(value) => save(patches.maxParallel(value))} />}
                    />
                  </Group>
                  <If when={(e().hosts ?? []).length > 0}>
                  <Group title={L("Computer tags", "电脑标签")} hint={TAGS_HINT()}>
                    <HostTagRows hosts={e().hosts ?? []} settings={props.settings} />
                  </Group>
                  <Group title={L("Computer priority", "电脑优先级")} hint={PRIORITY_HINT()}>
                    <HostPriorityRows hosts={e().hosts ?? []} settings={props.settings} row={(host, i, input, primary) => (
                      <SettingsItem first={i === 0} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                        <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 }}>
                          <Text style={{ flexShrink: 1, fontSize: textSize.note, color: colors.text, numberOfLines: 1 }}>{host}</Text>
                          <If when={primary}><PrimaryBadge host={host} /></If>
                        </View>
                        {input}
                      </SettingsItem>
                    )} />
                  </Group>
                  </If>
                  </If>
                </View>
              )}
            </If>
            </If>
            <If when={on("commands")}>
              <Group hint={L("Type / in the message box to use one. Built-in commands perform an action; ones you add send a message to the team.", "在输入框里输入 / 选用。内置指令执行操作，你添加的指令把一段话发给团队。")}>
                <CommandRows settings={props.settings} />
              </Group>
            </If>
            <If when={on("mcp")}>
            <Group title={L("MCP servers", "MCP 服务")} hint={MCP_HINT()}>
              <McpRows settings={props.settings} />
            </Group>
            </If>
            <If when={on("claude")}>
            <Group hint={ACCOUNTS_HINT()}>
              <AccountRows settings={props.settings} />
            </Group>
            </If>
            <If when={on("slack")}>
              <SlackSettings hub={props.hub} settings={props.settings} Wrap={Group} />
            </If>
            <If when={on("discord")}>
              <DiscordSettings settings={props.settings} Wrap={Group} />
            </If>
            <If when={on("github")}>
              <GithubSettings hub={props.hub} settings={props.settings} Wrap={Group} />
            </If>
            <If when={on("mcp")}>
            <Group title={L("Keys", "密钥")} hint={SECRETS_HINT()}>
              <SecretRows settings={props.settings} />
            </Group>
            </If>
            <If when={on("storage")}>
            <Group title={L("File retention", "文件保留")} hint={MEDIA_HINT()}>
              <SettingsRow
                first
                label={L("Keep the chat’s images and files for", "聊天里的图片和文件保留")}
                control={
                  <Segmented<string>
                    accessibilityLabel={L("File retention", "文件保留")}
                    value={view() ? String(mediaDaysOf(view())) : "30"}
                    onChange={(id) => save(patches.mediaDays(Number(id)))}
                    options={MEDIA_DAYS.map((d) => ({ value: String(d), label: L(`${d} days`, `${d} 天`), testID: `media-days-${d}` }))}
                  />
                }
              />
            </Group>
            </If>
            <If when={on("version")}>
            <Group hint={L("The code each computer runs. Updating makes every computer pull the latest code, and the primary also redeploys the server.", "每台电脑运行的代码。更新会让所有电脑拉取最新代码，主机同时重新发布线上。")}>
              <VersionRows hub={props.hub} onMachine={props.onMachine} />
            </Group>
            <CareSettings settings={props.settings} Wrap={Group} />
            </If>
            <If when={on("rules")}><RulesList inline hub={props.hub} onOpen={props.onRule} /></If>
            <If when={on("licenses")}>
            <Group hint={LICENSES_HINT()}>
              <LicenseRows />
            </Group>
            </If>
            <If when={on("account")}>
            <Group title={L("Language", "界面语言")}>
              <SettingsRow
                first
                label={L("Language", "显示语言")}
                control={
                  <Segmented<string>
                    accessibilityLabel={L("Language", "语言")}
                    value={lang()}
                    onChange={pickLang}
                    options={LANGS.map((l) => ({ value: l.id, label: l.label, testID: `lang-${l.id}` }))}
                  />
                }
              />
            </Group>
            <Group title={L("This device", "这台设备")} hint={L("You stay signed in on this device and reconnect automatically next time.", "登录状态保存在这台设备上，下次打开自动连接。")}>
              <SettingsItem first style={{ flexDirection: props.wide ? "row" : "column", alignItems: props.wide ? "center" : "stretch", gap: 10 }}>
                <View style={{ flex: props.wide ? 1 : undefined, flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Indicator status={props.hub.conn() === "live" ? "online" : props.hub.conn() === "unauthorized" || props.hub.conn() === "blocked" ? "error" : "waiting"} />
                  <Text testID="account-email" style={{ flex: 1, fontSize: textSize.note, color: colors.text, numberOfLines: 1 }}>{accountTitleOf(props.hub)}</Text>
                </View>
                <View style={{ flexDirection: "row", gap: 6 }}>
                  <Button size="sm" pill label={demoLabel(props.hub.cfg)} variant="secondary" onPress={() => void toggleDemo(props.hub.cfg, { keepSettingsTab: "account", onNeedLogin: props.onDisconnect })} testID="switch-demo" />
                  <Button size="sm" pill label={L("Sign out", "退出登录")} variant="danger" onPress={() => void confirmSignOut(props.onDisconnect)} testID="logout" />
                </View>
              </SettingsItem>
              <AddressRow url={props.hub.cfg.url} />
            </Group>
            <Group title={L("Add a device", "添加设备")} hint={PAIR_HINT()}>
              <PairDevice hub={props.hub} />
            </Group>
            <Group title={L("IP allow-list", "IP 白名单")} hint={ALLOW_HINT()}>
              <AllowIpRows hub={props.hub} settings={props.settings} />
            </Group>
            <Group title={L("Privacy", "隐私保护")} hint={PRIVATE_HINT()}>
              <SettingsRow
                first
                label={PRIVATE_LABEL()}
                control={<PrivateSwitch />}
              />
            </Group>
            </If>
          </View>
        </Scroll>
      </View>
    </View>
  );
}

const PAIR_HINT = () => L("A link signs one device in, once, within 10 minutes. Send it only to yourself.", "一条链接只能登录一台设备，10 分钟内有效，用一次就作废。只发给你自己。");
/** Settings → Account: a one-time link that signs another device in. */
function PairDevice(props: { hub: Hub }) {
  const link = signal<{ url: string; code: string } | null>(null), note = signal(""), busy = signal(false), copied = signal(false);
  async function make() {
    if (busy()) return;
    busy.set(true); note.set(""); copied.set(false);
    const r = await props.hub.api("POST", "/api/host/pair", {});
    busy.set(false);
    if (r.ok && typeof r.data.url === "string") link.set({ url: r.data.url, code: String(r.data.code) });
    else note.set(r.status === 404 ? L("Update your Zeno server first.", "请先更新 Zeno 服务器。") : L("Couldn’t make a link. Try again.", "没能生成链接，请重试。"));
  }
  return (
    <>
      <SetRow first label={link() ? L("Make a new link", "重新生成链接") : L("Make a pairing link", "生成配对链接")} tone="accent" disabled={busy()} onPress={() => void make()} testID="pair-make" />
      <If when={note()}><Text testID="pair-note" style={{ paddingHorizontal: touch ? 16 : 12, paddingBottom: 10, fontSize: textSize.note, color: colors.danger }}>{note()}</Text></If>
      <If when={link()}>
        {(l) => (
          <View style={{ gap: 8, paddingHorizontal: touch ? 16 : 12, paddingBottom: 12 }}>
            <Text testID="pair-url" style={{ userSelect: "text", fontFamily: MONO, fontSize: textSize.small, lineHeight: 18, color: colors.text }}>{l().url}</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Text style={{ flex: 1, fontSize: textSize.note, color: colors.muted }}>{L(`Or enter the code ${l().code.slice(0, 4)}-${l().code.slice(4)} in the app`, `或者在应用里填配对码 ${l().code.slice(0, 4)}-${l().code.slice(4)}`)}</Text>
              <Button testID="pair-copy" size="sm" pill label={copied() ? L("Copied", "已复制") : L("Copy the link", "复制链接")} onPress={() => void Clipboard.writeText(l().url).then(() => copied.set(true)).catch(() => {})} />
            </View>
          </View>
        )}
      </If>
    </>
  );
}

// ---------------------------------------------------------------- settings on phones (iOS / Android Settings)

/** This device's time zone, for quiet hours set here. */
const deviceZone = (): string => {
  try { const tz = Intl.DateTimeFormat().resolvedOptions().timeZone; if (tz) return tz; } catch { /* a runtime without Intl: by the clock's offset */ }
  const h = -new Date().getTimezoneOffset() / 60;
  return Number.isInteger(h) && h !== 0 ? `Etc/GMT${h > 0 ? "-" : "+"}${Math.abs(h)}` : "UTC"; // Etc/GMT-8 is UTC+8
};
/** What the notification settings show and change, for both layouts. */
function notifyModel(push: Push, view: () => SettingsView | null, save: (patch: SettingsChange) => void) {
  const tz = deviceZone();
  const prefs = () => notifyPrefsOf(view(), tz);
  /** Only what was changed here: the rest may have been changed on another device. The time zone goes along, which security mails use too. */
  const setKind = (kind: NotifyKind, on: boolean) => save((now) => notifyPatch({ kinds: { [kind]: on }, tz: notifyPrefsOf(now, tz).tz }));
  const setQuiet = (quiet_hours: QuietHours) => save(notifyPatch({ quiet_hours, tz: prefs().tz }));
  const state = () => {
    const i = push.info();
    if (!i) return systemNotifications() ? L("System notifications aren’t available here (open the hub’s web page in a phone browser to get push)", "这个环境还不能发系统通知（可以在手机浏览器打开 hub 的网页接收推送）") : L("Web push isn’t supported here (open the hub’s web page in a phone browser)", "这个环境不支持网页推送（请用手机浏览器打开 hub 的网页）");
    if (push.needsHomeScreen()) return L("On iPhone, add Zeno to the Home Screen first", "iPhone 需要先把 Zeno 添加到主屏幕");
    if (!i.supported) return L("This browser doesn’t support web push", "这个浏览器不支持网页推送");
    if (i.permission === "denied") return systemNotifications() ? L("Blocked by the system", "通知被系统拦截了") : L("Blocked by the browser", "通知被浏览器拦截了");
    return i.subscribed ? L("On", "已开启") : L("Off", "未开启");
  };
  /** The short form for a row's value. */
  const short = () => {
    const i = push.info();
    if (!i || !i.supported || push.needsHomeScreen()) return L("Unavailable", "不可用");
    if (i.permission === "denied") return L("Blocked", "已拦截");
    return i.subscribed ? L("On", "已开启") : L("Off", "未开启");
  };
  return { prefs, setKind, setQuiet, state, short };
}

/**
 * A grouped, inset section: a muted title above, rows on one rounded surface, a hint below. `glass`: on a glass sheet, the
 * card is a thin wash of the material rather than a slab over it.
 */
function Section(props: { title?: string; hint?: string; testID?: string; glass?: boolean; children: JSX.Element }) {
  return (
    <View testID={props.testID} style={{ gap: 7 }}>
      <If when={props.title}>
        <Text style={{ paddingHorizontal: 32, fontSize: textSize.note, fontWeight: "500", color: colors.muted }}>{props.title}</Text>
      </If>
      {/* Phones draw a grouped card with no edge, as the system's Settings; elsewhere a hairline, as the composer's. */}
      <View style={{ marginHorizontal: 16, borderRadius: radius.card, borderCurve: "continuous", overflow: "hidden",
        ...(props.glass ? { backgroundColor: alpha(colors.text, fill.rest) }
          : touch ? { backgroundColor: groupedCard() }
          : { borderWidth: 0.5, borderColor: alpha(colors.text, 0.12), backgroundColor: colors.surface }) }}>{props.children}</View>
      <If when={props.hint}>
        <SettingsHint text={props.hint!} style={{ paddingHorizontal: 32, fontSize: textSize.note, lineHeight: 19, color: colors.faint }} />
      </If>
    </View>
  );
}

/** The code a machine runs: the short commit, a link to it on GitHub. */
function RevLink(props: { host: HostInfo }) {
  const short = () => (props.host.rev ?? "").slice(0, 7);
  return (
    <Text
      role={props.host.rev_url ? "link" : undefined}
      testID={`rev-${props.host.host}`}
      accessibilityLabel={L(`Version ${short()}`, `版本 ${short()}`)}
      onPress={props.host.rev_url ? () => void openUrl(props.host.rev_url!).catch(() => {}) : undefined}
      style={{ fontFamily: MONO, fontSize: textSize.note, color: props.host.rev_url ? linkColor() : colors.muted }}
    >
      {short()}
    </Text>
  );
}

/** The owner's last update request, shared by Settings and the / command so a second click can't send another one. */
const fleetRequest = signal<FleetRequest | null>(null);
/** The 更新所有机器 line: our own request until the hub reports it, then the machines' progress. */
const fleetLine = (hub: Hub, now = Date.now()): { text: string; busy: boolean; tone?: UpdateLine["tone"] } | null => requestLine(fleetRequest(), hub.status(), now) ?? updateSummary(hub.status(), now);

/** Ask every machine to update to the latest code; the primary also redeploys the web app and the Worker. */
async function updateAllMachines(hub: Hub) {
  if (fleetLine(hub)?.busy) return;
  const r = await showAlert({
    title: L("Update all computers?", "更新所有电脑？"),
    description: L("Each computer pulls the latest code and restarts. Idle computers update now; busy ones restart when their tasks finish. The primary also redeploys the server.", "每台电脑拉取最新代码后重启：空闲的马上更新，有任务在跑的等跑完再重启。主机同时重新发布线上。"),
    actions: [
      { id: "cancel", label: L("Cancel", "取消"), role: "cancel" },
      { id: "update", label: L("Update", "更新") },
    ],
  });
  if (r.action !== "update" || fleetLine(hub)?.busy) return;
  fleetRequest.set({ since: Date.now(), prev: hub.status()?.update?.at });
  const res = await hub.api("POST", "/api/fleet/update");
  if (!res.ok) fleetRequest.set({ since: Date.now(), error: res.status ? L(`the server answered ${res.status}`, `服务器返回 ${res.status}`) : L("couldn't reach the server", "连不上服务器") });
}

/** One row per online machine with the commit it runs, then the button that updates them all. */
/** The commands typed after "/" in the composer: the built-ins, the saved ones (deletable), and a form to add one. */
function CommandRows(props: { settings: Settings }) {
  const { view } = props.settings;
  const saved = () => savedCommands(view());
  const { name, text, editing, note, left } = props.settings.commandDraft;
  const open = (c?: Command) => {
    const from = left()?.of === (c?.name ?? "") ? left()! : c;
    name.set(from?.name ?? ""); text.set(from?.text ?? ""); note.set("");
    editing.set(c?.name ?? "");
  };
  return (
    <>
      <SettingsRow
        first
        label={L("/Update all computers", "/更新所有电脑")}
        description={L("Make every computer pull the latest code and restart", "让所有电脑拉取最新代码并重启")}
        testID="command-row-builtin"
        control={<Badge label={L("Built-in", "内置")} size="sm" pill />}
      />
      <Each of={saved()} key={(c) => c.name}>
        {(c) => (
          <SettingsRow
            testID={`command-row-${c().name}`}
            label={`/${c().name}`}
            description={c().text}
            onPress={() => open(c())}
            control={<Icon name="chevron" size={12} tint={colors.faint} />}
          />
        )}
      </Each>
      <AddRow label={L("New command", "添加指令")} onPress={() => open()} testID="command-new" />
      <CommandEditor settings={props.settings} />
    </>
  );
}

/** What the command's dialog holds and does. */
function useCommandEditor(settings: Settings) {
  const { view, save } = settings;
  const { name, text, editing, note, left } = settings.commandDraft;
  const isNew = () => editing() === "";
  const close = (done = false) => {
    const of = editing() ?? "", was = savedCommands(view()).find((c) => c.name === of);
    left.set(done || (name() === (was?.name ?? "") && text() === (was?.text ?? "")) ? null : { of, name: name(), text: text() });
    editing.set(undefined);
  };
  const others = () => savedCommands(view()).filter((c) => c.name !== editing());
  const clean = () => name().trim().replace(/^\//, "").replace(/\s+/g, "-");
  const ok = () => !!clean() && !!text().trim() && !settings.saving();
  const submit = async () => {
    const n = clean(), t = text().trim();
    if (!n) return note.set(L("Give the command a name", "给指令起个名字"));
    if (!t) return note.set(L("Write what this command sends to the team", "写下这条指令要发给团队的话"));
    if (BUILTIN_COMMANDS().some((b) => b.name === n)) return note.set(L(`“${n}” is a built-in command`, `「${n}」是内置指令的名字`));
    const was = editing(), taken = L(`“/${n}” already exists`, `已经有一条「/${n}」`);
    if (others().some((c) => c.name === n && c.text !== t)) return note.set(taken);
    const saved = await save((now) => {
      const list = savedCommands(now), i = list.findIndex((c) => c.name === was);
      if (i < 0 && list.some((c) => c.name === n && c.text === t)) return { commands: list }; // saved before, only the answer got lost
      if (was && i < 0) return goneText(`/${was}`);
      if (list.some((c, j) => c.name === n && j !== i)) return taken;
      return { commands: i < 0 ? [...list, { name: n, text: t }] : list.map((c, j) => (j === i ? { name: n, text: t } : c)) };
    });
    if (editing() !== was || clean() !== n || text().trim() !== t) return; // closed meanwhile, or another one is open
    if (saved) return close(true);
    if (was && !savedCommands(view()).some((c) => c.name === was)) editing.set(""); // gone: what was typed can still be added as a new one
    note.set(settings.error());
  };
  const remove = async () => {
    const n = editing();
    if (!(await confirmLoss(L(`Delete “/${n}”?`, `删除「/${n}」？`), L("The message it sends is deleted with it.", "它要发的那段话会一起删除。")))) return;
    close(true);
    await save((now) => ({ commands: savedCommands(now).filter((c) => c.name !== n) }), { text: L("Deleted", "已删除") });
  };
  return { name, text, editing, note, isNew, close, clean, ok, submit, remove };
}

/** New / edit / delete one saved command. */
function CommandEditor(props: { settings: Settings }) {
  const ed = useCommandEditor(props.settings);
  return (
    <FormDialog
      testID="command-editor"
      open={ed.editing() !== undefined}
      onClose={() => ed.close()}
      onCancel={() => ed.close(true)}
      width={540}
      title={ed.isNew() ? L("New command", "添加指令") : L("Edit command", "编辑指令")}
      subtitle={ed.isNew() ? L("A message you send often, one / away in the message box.", "常发的一段话，在输入框里输入 / 即可选用。") : `/${ed.editing()}`}
      aside={
        <If when={!ed.isNew()}>
          <Button label={L("Delete", "删除")} variant="ghost" tone="danger" onPress={() => void ed.remove()} testID="command-delete" />
        </If>
      }
      action={{ label: ed.isNew() ? L("Add", "添加") : L("Save", "保存"), disabled: !ed.ok(), onPress: () => void ed.submit(), testID: "command-save" }}
      note={ed.note()}
    >
      <Field label={L("Name", "名称")} value={ed.name()} onChange={(v) => { ed.name.set(v); ed.note.set(""); }} placeholder={L("e.g. daily-report", "例如：日报")} testID="command-name" autoFocus={ed.isNew()} hint={ed.clean() ? L(`Type /${ed.clean()} in the message box to use it`, `在输入框里输入 /${ed.clean()} 选用`) : L("Type / and the name in the message box to use it", "在输入框里输入 / 加名称选用")} />
      <View style={{ gap: 6 }}>
        <FieldLabel label={L("Message to the team", "发给团队的话")} />
        <View style={longFieldLook()}>
          <Input
            autoComplete="off"
            testID="command-text"
            multiline
            value={ed.text()}
            onChange={({ value }) => { ed.text.set(value); ed.note.set(""); }}
            placeholder={L("e.g. Summarize today’s progress on each project as a daily report,\none section per project, conclusion first.", "例如：把今天各项目的进展整理成日报发给我，\n按项目分段，每段先说结论。")}
            class="placeholder:text-faint"
            style={{ width: "100%", height: 150, paddingHorizontal: 0, paddingVertical: 0, borderWidth: 0, backgroundColor: "transparent", fontSize: controlFont, lineHeight: 21, color: colors.text }}
          />
        </View>
      </View>
    </FormDialog>
  );
}

const MCP_HINT = () => L(
  "Tools every member can use, on every computer.\n\nA remote server that uses OAuth: sign in once here. Never paste a key into a server: add it under Keys below and write ${NAME} where it goes.",
  "每个成员在每台电脑上都能用的工具。\n\n用 OAuth 的远程服务，在这里登录一次即可。不要把密钥直接填进服务：在下方「密钥」里添加，再在需要的位置写 ${NAME}。",
);
/** Shared keys the task runner reads itself (backend/src/accounts.ts), shown as their own section rather than as MCP keys. */
const CLAUDE_KEYS = [
  { name: "CLAUDE_CODE_OAUTH_TOKEN", label: () => L("Claude login", "Claude 登录"), hint: () => L("Token from claude setup-token (valid one year)", "claude setup-token 输出的令牌（一年有效）") },
  { name: "ANTHROPIC_API_KEY", label: () => "API Key", hint: () => L("Used when the subscription runs out", "订阅额度用尽时使用") },
  { name: "ANTHROPIC_BASE_URL", label: () => "Base URL", hint: () => L("Optional, for a gateway or proxy", "可选，用于网关或代理") },
];
const ACCOUNTS_HINT = () => L(
  "The AI accounts the team works with. The one with the highest priority goes first; when its quota runs out, the next takes over.\n\nAn account is used again as soon as its quota resets. Turn off “Use this account” in its editor to pause it on every computer. Claude accounts are entered once here and shared by every computer (get a subscription token with claude setup-token); Codex and Antigravity use each computer's own sign-in (codex login, agy login). A task that does not ask for one uses Claude accounts before Codex; Antigravity is only used where you chose it.\n\nHow much of a subscription is used comes from the AI's own command-line tool, read about every 15 minutes. One that does not tell shows no numbers.",
  "团队干活用的 AI 账号。优先级数字大的先用，额度用完就换下一个。\n\n额度恢复后立即切回。在账号的编辑框里关闭「使用这个账号」可以暂停它，所有电脑都不再用。Claude 账号在这里填一次，所有电脑共用（订阅令牌用 claude setup-token 获取）；Codex 和 Antigravity 使用各电脑自己的登录（codex login、agy login）。任务没有指定时，先用 Claude 账号，再用 Codex；Antigravity 只在你选了它的地方使用。\n\n额度用了多少由各 AI 的命令行工具提供，约 15 分钟读一次，读不到就不显示。",
);

/** One row of the Accounts list. `pref` is its key in settings.json (claude_accounts): "default" / "api" for the
 *  shared CLAUDE_CODE_OAUTH_TOKEN / ANTHROPIC_API_KEY, a named account's lowercase name, "codex.default" for Codex, "agy.default" for Antigravity. */
type AccountRow = { pref: string; cli: "claude" | "codex" | "agy"; kind: "oauth" | "api" | "login"; fallback: string; keys: string[]; prefix?: string; host?: boolean };

/** Named Claude accounts, each stored as shared keys CLAUDE_ACCOUNT_<NAME>_TOKEN, or _API_KEY with an optional
 *  _BASE_URL (backend/src/accounts.ts namedAccounts). Every machine can use them; the machine page picks one or Auto. */
const ACCOUNT_KEY = /^CLAUDE_ACCOUNT_([A-Z0-9]+(?:_[A-Z0-9]+)*?)_(TOKEN|API_KEY|BASE_URL)(?:_([2-9]|[1-9]\d))?$/;
/** The team API account's key and host, plus numbered extras Zeno 1.2.11 could store (ANTHROPIC_API_KEY_2 …). */
const TEAM_API_KEY = /^ANTHROPIC_(API_KEY|BASE_URL)(?:_([2-9]|[1-9]\d))?$/;
/** A secret and its numbered siblings (NAME, NAME_2 …), in use order. An account holds one API key and one host;
 *  Zeno 1.2.11 could store extra ones as numbered siblings, which the first one stands for until the account is saved. */
const numberedNames = (all: { name: string }[], base: string) =>
  all.flatMap((k) => { const m = k.name.match(new RegExp(`^${base}(?:_([2-9]|[1-9]\\d))?$`)); return m ? [{ name: k.name, n: m[1] ? +m[1] : 1 }] : []; })
    .sort((a, b) => a.n - b.n);
/** The plain name of a possibly numbered secret: ANTHROPIC_API_KEY_2 → ANTHROPIC_API_KEY. */
const unnumbered = (name: string) => name.replace(/_(?:[2-9]|[1-9]\d)$/, "");
/** Settings → Accounts: every AI account in one list, each with its own name, priority and credentials. */
function AccountRows(props: { settings: Settings }) {
  const st = props.settings;
  void st.loadSecrets();
  const prefs = () => ((st.view()?.current as { claude_accounts?: Record<string, { label?: string; priority?: number; enabled?: boolean }> } | undefined)?.claude_accounts ?? {});
  const pref = (k: string) => prefs()[k] ?? {};
  const prioOf = (r: AccountRow) => Number(pref(r.pref).priority) || 0;
  const on = (r: AccountRow) => pref(r.pref).enabled !== false;
  const list = (): AccountRow[] => {
    const secrets = st.secrets() ?? [];
    const has = (n: string) => secrets.some((k) => k.name === n);
    const rows: AccountRow[] = [];
    if (has("CLAUDE_CODE_OAUTH_TOKEN")) rows.push({ pref: "default", cli: "claude", kind: "oauth", fallback: "claude", keys: ["CLAUDE_CODE_OAUTH_TOKEN"] });
    const team = secrets.filter((k) => TEAM_API_KEY.test(k.name));
    if (team.some((k) => k.name.startsWith("ANTHROPIC_API_KEY"))) rows.push({ pref: "api", cli: "claude", kind: "api", fallback: "claude-api", keys: team.map((k) => k.name), host: team.some((k) => k.name.startsWith("ANTHROPIC_BASE_URL")) });
    const named = new Map<string, AccountRow>();
    for (const k of secrets) {
      const x = k.name.match(ACCOUNT_KEY);
      if (!x) continue;
      const r = named.get(x[1]) ?? { pref: x[1].toLowerCase(), cli: "claude" as const, kind: "api" as const, fallback: x[1].toLowerCase(), keys: [], prefix: `CLAUDE_ACCOUNT_${x[1]}_` };
      if (x[2] === "TOKEN" && !x[3]) r.kind = "oauth";
      if (x[2] === "BASE_URL") r.host = true;
      r.keys.push(k.name);
      named.set(x[1], r);
    }
    rows.push(...[...named.values()].sort((a, b) => a.pref.localeCompare(b.pref)));
    // without a shared token the computers use their own Claude sign-in; one nobody signed in to is no news beside other accounts
    if (st.secrets() && !has("CLAUDE_CODE_OAUTH_TOKEN") && st.hostAccounts().some((a) => a.cli === "claude" && a.name === "default" && a.auth === "oauth" && (a.state !== "login" || !rows.length)))
      rows.unshift({ pref: "default", cli: "claude", kind: "login", fallback: "claude", keys: [] });
    rows.push({ pref: "codex.default", cli: "codex", kind: "login", fallback: "codex", keys: [] });
    // a primary that does not know Antigravity has no use for its row
    if (st.view()?.options.models?.efforts.agy || st.hostAccounts().some((a) => a.cli === "agy")) rows.push({ pref: "agy.default", cli: "agy", kind: "login", fallback: "antigravity", keys: [] });
    // the order machines use them in: Claude, then Codex, then Antigravity (the CLI preference), then within each CLI
    // backend/src/accounts.ts byPriority: priority, then subscriptions before API keys
    const cli = (r: AccountRow) => ({ claude: 0, codex: 1, agy: 2 })[r.cli], api = (r: AccountRow) => (r.kind === "api" ? 1 : 0);
    return rows.map((r, i) => ({ r, i })).sort((x, y) => cli(x.r) - cli(y.r) || prioOf(y.r) - prioOf(x.r) || api(x.r) - api(y.r) || x.i - y.i).map((x) => x.r);
  };
  const shown = (r: AccountRow) => pref(r.pref).label || r.fallback;
  /** The credential (token or API key, not the host) an account uses: the plain name, else the lowest numbered one. */
  const keyOf = (r: AccountRow) => r.keys.filter((k) => !/BASE_URL/.test(k)).sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
  /** Every Claude account's key, read once per change of the stored list, so each row can show its first and last
   *  characters and two accounts can be told apart without opening them. */
  const peek = signal<Record<string, string>>({});
  let peeked = "";
  effect(() => {
    const names = list().map(keyOf).filter((k): k is string => !!k);
    const stamp = names.map((n) => `${n}@${(st.secrets() ?? []).find((k) => k.name === n)?.updated ?? ""}`).join(",");
    if (stamp === peeked) return;
    peeked = stamp;
    // an empty answer (offline, a failed read) is tried again on the next change instead of being kept
    void st.revealSecrets(names).then((v) => { if (peeked !== stamp) return; peek.set(v); if (names.length && !Object.keys(v).length) peeked = ""; });
  });
  const peekOf = (r: AccountRow) => { const k = keyOf(r), v = k ? peek()[k] : undefined; return v ? maskSecret(v) : ""; };
  const kindText = (r: AccountRow) => r.cli === "codex" ? L("Codex, each computer's own login", "Codex，各电脑自己的登录")
    : r.cli === "agy" ? L("Antigravity, each computer's own sign-in", "Antigravity，各电脑自己的登录")
    : r.kind === "login" ? L("Claude, each computer's own login", "Claude，各电脑自己的登录")
    : r.kind === "oauth" ? L("Claude subscription token", "Claude 订阅令牌") : apiKindText(r);
  /** "Claude, API Key, Host" for an API account with its own host. */
  const apiKindText = (r: AccountRow) => ["Claude", "API Key", ...(r.host ? ["Host"] : [])].join(L(", ", "，"));

  const reportsOf = (r: AccountRow) => st.hostAccounts().filter((a) => a.cli === r.cli && (a.cli === "claude" ? a.name : `${a.cli}.${a.name}`) === r.pref);
  /** What is used of an account's quota. Computers signed in to different accounts of their own are told apart by name. */
  const quotasOf = (r: AccountRow): { who: string; windows: QuotaWindow[] }[] => {
    if (!on(r)) return [];
    const by = new Map<string, ReturnType<typeof reportsOf>>();
    for (const a of reportsOf(r)) { const k = r.kind === "login" ? a.identity ?? a.host : ""; by.set(k, [...(by.get(k) ?? []), a]); }
    return [...by.values()].map((xs) => ({ who: by.size > 1 ? xs.map((a) => a.host).join(L(", ", "、")) : "", windows: mergeQuota(xs.map((a) => a.quota)) })).filter((q) => q.windows.length);
  };

  /** What the machines report about an account: in use where, cooling down until when, or needing a sign-in. */
  const statusOf = (r: AccountRow): { label: string; variant: "neutral" | "info" | "warn" | "danger"; testID: string }[] => {
    if (!on(r)) return [{ label: L("Paused", "已暂停"), variant: "neutral", testID: "paused" }];
    const xs = reportsOf(r);
    const where = (hs: string[]) => (hs.length === 1 ? hs[0] : L(`${hs.length} computers`, `${hs.length} 台`));
    const hostsOf = (f: (a: (typeof xs)[number]) => boolean) => [...new Set(xs.filter(f).map((a) => a.host))];
    const out: { label: string; variant: "neutral" | "info" | "warn" | "danger"; testID: string }[] = [];
    const login = hostsOf((a) => a.state === "login");
    if (login.length) out.push({ label: L(`Sign-in needed: ${where(login)}`, `需要登录：${where(login)}`), variant: "danger", testID: "login" });
    // Each machine keeps its own cooldown and reports it in a heartbeat that can lag: drop ones already over, and
    // name the machines when only some are cooling, so "In use: 2 machines" beside it is not a contradiction (T-14132).
    const cool = xs.filter((a) => a.state === "cooldown" && !(a.until && Date.parse(a.until) <= Date.now()));
    if (cool.length) {
      const until = cool.map((a) => a.until ?? "").filter(Boolean).sort()[0];
      const coolHosts = [...new Set(cool.map((a) => a.host))];
      const which = coolHosts.length < new Set(xs.map((a) => a.host)).size ? L(` on ${where(coolHosts)}`, `（${where(coolHosts)}）`) : "";
      out.push({ label: until ? L(`Cooling down${which} until ${dateTimeOf(until)}`, `冷却中${which}，至 ${dateTimeOf(until)}`) : L(`Cooling down${which}`, `冷却中${which}`), variant: "warn", testID: "cooldown" });
    }
    const using = hostsOf((a) => !!a.active);
    if (using.length) out.unshift({ label: L(`In use: ${where(using)}`, `使用中：${where(using)}`), variant: "info", testID: "active" });
    if (!out.length && xs.length) out.push({ label: L("Available", "可用"), variant: "neutral", testID: "ok" });
    return out;
  };

  const open = signal(false);
  /** The row being edited (its pref key), "" while adding a new account. */
  const editing = signal("");
  const name = signal(""), kind = signal<"oauth" | "api">("oauth"), token = signal(""), key = signal(""), base = signal(""), note = signal("");
  const label = signal(""), prio = signal(""), enabledDraft = signal(true);
  /** The edited account's stored credentials (secret name → value), read when the editor opens; null while loading. */
  const values = signal<Record<string, string> | null>(null);
  /** Credentials switched to a text field (secret name → new text); the others show as labels. */
  const drafts = signal<Record<string, string>>({});
  /** Set while a host is being added to an API account that has none. */
  const addingHost = signal(false);
  const cur = () => list().find((r) => r.pref === editing());
  const prioOk = () => !prio().trim() || /^-?\d{1,2}$/.test(prio().trim());
  const clean = () => name().trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const ok = () => prioOk() && !st.saving() && (editing() ? true : !!clean() && (kind() === "oauth" ? !!token().trim() : !!key().trim()));
  const reset = () => {
    editing.set(""); name.set(""); kind.set("oauth"); token.set(""); key.set(""); base.set(""); note.set(""); label.set(""); prio.set("");
    enabledDraft.set(true); values.set(null); drafts.set({}); addingHost.set(false);
  };
  const edit = (r: AccountRow) => {
    reset();
    editing.set(r.pref);
    // show what is in effect now, not just placeholders
    label.set(pref(r.pref).label || r.fallback);
    prio.set(String(Number(pref(r.pref).priority) || 0));
    enabledDraft.set(on(r));
    if (r.keys.length) void st.revealSecrets(r.keys).then((v) => { if (editing() === r.pref) values.set(v); });
    else values.set({});
    open.set(true);
  };
  const savePref = (k: string, enabled?: boolean) => {
    const p = prio().trim();
    const l = label().trim(), fb = cur()?.fallback;
    return st.save({ claude_accounts: { [k]: { label: l === fb ? "" : l, priority: p ? Number(p) : null, ...(enabled === undefined ? {} : { enabled }) } } });
  };
  /** Secret names of a Claude row's credentials. */
  const names = (r: AccountRow) => r.prefix ? { token: r.prefix + "TOKEN", key: r.prefix + "API_KEY", base: r.prefix + "BASE_URL" }
    : { token: "CLAUDE_CODE_OAUTH_TOKEN", key: "ANTHROPIC_API_KEY", base: "ANTHROPIC_BASE_URL" };
  const savedAt = (n: string) => (st.secrets() ?? []).find((k) => k.name === n)?.updated?.slice(0, 10);
  const submit = async () => {
    const r = cur();
    if (r) {
      // only credentials opened for editing and actually changed are written; an emptied field keeps the stored value
      const n = names(r);
      let done = true;
      // a value shown from an old numbered name (NAME_2) is saved under the plain name
      for (const [secret, v] of Object.entries(drafts())) {
        const t = v.trim(), to = unnumbered(secret);
        if (done && t && (t !== values()?.[secret] || to !== secret)) { done = await st.putSecret(to, t); if (done) values.update((v) => ({ ...v, [to]: t })); }
      }
      if (r.kind === "api" && done && base().trim()) { done = await st.putSecret(n.base, base().trim()); if (done) values.update((v) => ({ ...v, [n.base]: base().trim() })); }
      if (r.kind === "api" && done) done = (await tidy(n.key)) && (await tidy(n.base));
      if (done) done = await savePref(r.pref, enabledDraft() === on(r) ? undefined : enabledDraft());
      if (done) { if (editing() === r.pref) open.set(false); }
      else note.set(st.error());
      return;
    }
    const n = clean();
    if (!/^[A-Z]/.test(n)) return note.set(L("Start the name with a letter", "名称需以字母开头"));
    if (list().some((a) => a.prefix === `CLAUDE_ACCOUNT_${n}_`)) return note.set(L(`“${n.toLowerCase()}” already exists`, `已经有「${n.toLowerCase()}」了`));
    const p = `CLAUDE_ACCOUNT_${n}_`;
    const stored = kind() === "oauth" ? await st.putSecret(p + "TOKEN", token().trim())
      : (await st.putSecret(p + "API_KEY", key().trim())) && (!base().trim() || (await st.putSecret(p + "BASE_URL", base().trim())));
    // a new account starts switched on, even when a deleted one of the same name had been switched off
    if (!stored) return note.set(st.error());
    const pref = n.toLowerCase();
    const saved = (await st.save({ claude_accounts: { [pref]: { enabled: true } } })) && (!(label().trim() || prio().trim()) || (await savePref(pref)));
    if (editing() || clean() !== n) return; // closed meanwhile, or another account is open
    if (saved) { open.set(false); reset(); return; }
    // the key is stored, so the account exists: the same editor goes on as its editor, with what was typed
    values.set({});
    editing.set(pref);
    note.set(st.error());
  };
  /** Leave one stored value under the plain name and delete the numbered extras Zeno 1.2.11 could add: the one in use
   *  (the plain name, else the lowest number) stays, the others go. Without the revealed value nothing is moved. */
  const tidy = async (plain: string) => {
    const stored = numberedNames(st.secrets() ?? [], plain), extra = stored.filter((x) => x.name !== plain);
    if (!extra.length) return true;
    if (!stored.some((x) => x.name === plain) && !values()?.[plain]) {
      const v = values()?.[extra[0].name];
      if (!v || !(await st.putSecret(plain, v))) return !v;
      values.update((m) => ({ ...m, [plain]: v }));
    }
    for (const x of extra) if (!(await st.putSecret(x.name, null, L("Saved", "已保存")))) return false;
    return true;
  };
  /** The stored secret name of the edited account's key (or host): the plain name, else an old numbered one. */
  const storedOf = (which: "key" | "base") => { const r = cur(); return r ? numberedNames(st.secrets() ?? [], names(r)[which])[0]?.name : undefined; };
  const removeHost = async () => {
    const r = cur();
    if (!r) return;
    const res = await showAlert({
      title: L("Delete Host?", "删除 Host？"),
      description: L("Computers call the official Anthropic API with this key within a minute.", "各电脑一分钟内改用这个 Key 直连 Anthropic 官方 API。"),
      actions: [{ id: "cancel", label: L("Cancel", "取消"), role: "cancel" }, { id: "delete", label: L("Delete", "删除"), role: "destructive" }],
    });
    if (res.action !== "delete") return;
    const hosts = numberedNames(st.secrets() ?? [], names(r).base);
    drafts.update((d) => Object.fromEntries(Object.entries(d).filter(([k]) => !hosts.some((h) => h.name === k))));
    for (const h of hosts) if (!(await st.putSecret(h.name, null))) return;
  };
  const remove = async (r: AccountRow) => {
    const res = await showAlert({
      title: L(`Delete account ${shown(r)}?`, `删除账号 ${shown(r)}？`),
      description: L("Computers stop using it at their next key refresh (within a minute).", "各电脑在下次刷新密钥时（一分钟内）停止使用它。"),
      actions: [{ id: "cancel", label: L("Cancel", "取消"), role: "cancel" }, { id: "delete", label: L("Delete", "删除"), role: "destructive" }],
    });
    if (res.action === "delete") { open.set(false); for (const k of r.keys) await st.putSecret(k, null); }
  };
  /** One stored credential in the editor: a label (keys masked) until Edit turns it into a field holding the old value. */
  const credential = (secret: string, title: string, masked: boolean, del?: () => void) => (
    <CredentialRow title={title} masked={masked} value={values() ? values()![secret] ?? null : undefined} at={savedAt(secret)}
      draft={drafts()[secret]} onDraft={(v) => drafts.update((d) => ({ ...d, [secret]: v }))} onDelete={del} testID={`account-cred-${secret.toLowerCase()}`} />
  );
  const heading = (t: string) => <Text style={{ fontSize: textSize.note, fontWeight: "600", color: colors.text }}>{t}</Text>;
  return (
    <>
      <Each of={list()} key={(r) => r.pref}>
        {(r, i) => (
          <SettingsItem first={i() === 0} testID={`account-${r().pref}`} onPress={() => edit(r())} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8, minWidth: 0 }}>
                <Text style={{ fontSize: controlFont, fontWeight: "500", color: on(r()) ? colors.text : colors.muted, flexShrink: 1, numberOfLines: 1 }}>{shown(r())}</Text>
                <If when={peekOf(r())}>
                  <Text testID={`account-peek-${r().pref}`} style={{ fontFamily: MONO, fontSize: textSize.small, color: colors.faint, flexShrink: 1, numberOfLines: 1, userSelect: "none" }}>{peekOf(r())}</Text>
                </If>
              </View>
              <Text style={{ fontSize: textSize.small, lineHeight: 16, color: colors.muted, numberOfLines: 1 }}>{[kindText(r()), L(`priority ${prioOf(r())}`, `优先级 ${prioOf(r())}`)].join(L(", ", "，"))}</Text>
              <If when={statusOf(r()).length > 0}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 2 }}>
                  <Each of={statusOf(r())} key={(b) => b.testID}>
                    {(b) => <View testID={`account-status-${r().pref}-${b().testID}`}><Badge label={b().label} variant={b().variant} /></View>}
                  </Each>
                </View>
              </If>
              <Each of={quotasOf(r())} key={(q) => q.who}>
                {(q) => (
                  <View style={{ marginTop: 4 }}>
                    <If when={q().who}><Text style={{ fontSize: textSize.small, color: colors.text, numberOfLines: 1 }}>{q().who}</Text></If>
                    <QuotaLines windows={q().windows} testID={`account-quota-${r().pref}`} />
                  </View>
                )}
              </Each>
            </View>
            <Icon name="chevron" size={12} tint={colors.faint} />
          </SettingsItem>
        )}
      </Each>
      <AddRow first={!list().length} label={L("Add account", "添加账号")} onPress={() => { reset(); open.set(true); }} testID="account-new" />
      <FormDialog
        testID="account-editor"
        scroll
        open={open()}
        onClose={() => open.set(false)}
        title={editing() ? L("Edit account", "编辑账号") : L("Add account", "添加账号")}
        subtitle={cur() ? kindText(cur()!) : L("Every computer can use it; pick it on a computer's page.", "所有电脑都能使用，在电脑详情页选择。")}
        aside={
          <If when={cur()?.keys.length}>
            <Button label={L("Delete", "删除")} variant="ghost" tone="danger" onPress={() => { const r = cur(); if (r) void remove(r); }} testID="account-delete" />
          </If>
        }
        action={{ label: editing() ? L("Save", "保存") : L("Add", "添加"), disabled: !ok(), onPress: () => void submit(), testID: "account-save" }}
        note={note()}
      >
        <If when={editing()} else={
        <>
        <Field label={L("Name", "名称")} value={name()} onChange={(v) => { name.set(v); note.set(""); }} placeholder="work" testID="account-name" autoFocus />
        <Segmented value={kind()} onChange={(v) => kind.set(v)} fill
          options={[{ value: "oauth", label: L("Claude subscription", "Claude 订阅") }, { value: "api", label: "Claude API Key" }] as const} />
        <If when={kind() === "oauth"}>
          <Field label={L("Token", "令牌")} value={token()} onChange={token.set} testID="account-token"
            hint={L("Run claude setup-token and paste what it prints", "运行 claude setup-token，粘贴输出的令牌")} />
        </If>
        <If when={kind() === "api"}>
          <Field label="API Key" value={key()} onChange={key.set} testID="account-key"
            hint={L("For another key, add another account.", "另一个 Key 请另建一个账号。")} />
          <Field label="Host" value={base()} onChange={base.set} placeholder="https://api.anthropic.com" testID="account-base"
            hint={L("Optional, for a gateway or proxy", "可选，用于网关或代理")} />
        </If>
        </>
        }>
          <Field label={L("Display name", "显示名称")} value={label()} onChange={label.set} placeholder={cur()?.fallback ?? ""} testID="account-label" maxLength={40} />
          <If when={cur()?.kind === "oauth" && cur()?.cli === "claude"}>
            <View style={{ gap: 6 }}>
              {heading(L("Token", "令牌"))}
              {credential(names(cur()!).token, L("Token", "令牌"), true)}
            </View>
          </If>
          <If when={cur()?.kind === "api"}>
            <View testID="account-keys" style={{ gap: 6 }}>
              {heading("API Key")}
              {credential(storedOf("key") ?? names(cur()!).key, "API Key", true)}
            </View>
            <View testID="account-hosts" style={{ gap: 6 }}>
              {heading("Host")}
              <If when={storedOf("base")}>
                {credential(storedOf("base")!, "Host", false, () => void removeHost())}
              </If>
              <If when={!storedOf("base") && !addingHost()}>
                <Text style={{ fontSize: textSize.note, color: colors.faint }}>{L("None: the official Anthropic API", "未设置：使用 Anthropic 官方 API")}</Text>
                <Button size="sm" variant="ghost" label={L("Set Host", "设置 Host")} onPress={() => addingHost.set(true)} testID="account-add-base" />
              </If>
              <If when={!storedOf("base") && addingHost()}>
                <Field label="Host" value={base()} onChange={base.set} placeholder="https://api.anthropic.com" testID="account-base" autoFocus
                  hint={L("For a gateway or proxy", "用于网关或代理")} />
              </If>
            </View>
          </If>
          <If when={cur()?.cli === "claude" && cur()?.kind === "login"}>
            <Text style={{ fontSize: textSize.note, color: colors.faint }}>{L("Claude signs in on each computer with claude /login. To share one sign-in, add an account with a token.", "Claude 在各电脑上用 claude /login 登录。想让所有电脑共用一个登录，可以添加账号并填写令牌。")}</Text>
          </If>
          <If when={cur()?.cli === "codex"}>
            <Text style={{ fontSize: textSize.note, color: colors.faint }}>{L("Codex signs in on each computer with codex login; nothing to paste here.", "Codex 在各电脑上用 codex login 登录，这里不需要填写令牌。")}</Text>
          </If>
          <If when={cur()?.cli === "agy"}>
            <Text style={{ fontSize: textSize.note, color: colors.faint }}>{L("Antigravity signs in on each computer with agy login; nothing to paste here.", "Antigravity 在各电脑上用 agy login 登录，这里不需要填写令牌。")}</Text>
          </If>
        </If>
        <Field label={L("Priority", "优先级")} value={prio()} onChange={(v) => { prio.set(v); note.set(""); }} placeholder="0" keyboardType="number-pad" maxLength={3} testID="account-priority"
          hint={prioOk() ? L("Higher is used first while it has quota (-99 to 99). Equal: subscriptions before API keys.", "数字大的先用，额度用完才换下一个，恢复后立即切回（-99 到 99）。相同时订阅先于 API Key。") : L("Enter a whole number from -99 to 99", "请输入 -99 到 99 的整数")} />
        <If when={editing()}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={{ fontSize: textSize.note, color: colors.text }}>{L("Use this account", "使用这个账号")}</Text>
              <Text style={{ fontSize: textSize.small, color: colors.faint }}>{L("Off pauses it on every computer until switched back on.", "关闭后所有电脑暂停使用，直到重新打开。")}</Text>
            </View>
            <Switch testID="account-enabled" label={L("Use this account", "使用这个账号")} checked={enabledDraft()} onChange={enabledDraft.set} />
          </View>
        </If>
      </FormDialog>
    </>
  );
}

/** A stored key with only its middle hidden, "sk-ant-api03-AbCd••••wxyz": the shared prefix (sk-ant-oat01-, sk-) plus
 *  four characters, then the last four, so keys that all start alike can still be told apart. At least half stays hidden. */
const maskSecret = (v: string) => {
  const pre = v.match(/^sk-ant-[a-z]+\d*-|^sk-/i)?.[0].length ?? 0;
  const head = pre + 4, tail = 4;
  return head + tail > v.length / 2 ? "•".repeat(8) : `${v.slice(0, head)}••••${v.slice(-tail)}`;
};

/** One stored credential in the account editor. As a label it shows the value (a key masked, with a toggle to show it);
 *  Edit turns it into a field that starts with the old value. `value` is undefined while loading, null when unreadable. */
function CredentialRow(props: { title: string; masked: boolean; value: string | null | undefined; at?: string; draft: string | undefined;
  onDraft: (v: string) => void; onDelete?: () => void; testID: string }) {
  const show = signal(false);
  const text = () => props.value === undefined ? L("Loading…", "读取中…")
    : props.value === null ? (props.at ? L(`saved ${props.at}`, `${props.at} 保存`) : L("saved", "已保存"))
    : props.masked && !show() ? maskSecret(props.value) : props.value;
  return (
    <If when={props.draft === undefined} else={
      <Field label={props.title} value={props.draft ?? ""} onChange={props.onDraft} autoFocus testID={`${props.testID}-input`}
        hint={L("Saved when you press Save; left empty, the stored value stays.", "点保存后生效；清空则保持原值。")} />
    }>
      <View testID={props.testID} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 30 }}>
        <Text style={{ fontSize: textSize.note, color: colors.text }}>{props.title}</Text>
        <Text testID={`${props.testID}-value`} style={{ flex: 1, minWidth: 0, fontFamily: MONO, fontSize: textSize.small, color: colors.muted, numberOfLines: 1, userSelect: show() || !props.masked ? "text" : "none" }}>{text()}</Text>
        <If when={props.masked && typeof props.value === "string"}>
          <IconButton icon={show() ? "eye-off" : "eye"} size="sm" label={show() ? L(`Hide ${props.title}`, `隐藏 ${props.title}`) : L(`Show ${props.title}`, `显示 ${props.title}`)}
            onPress={() => show.update((x) => !x)} testID={`${props.testID}-show`} />
        </If>
        <Button size="sm" variant="ghost" label={L("Edit", "编辑")} disabled={props.value === undefined} onPress={() => props.onDraft(props.value ?? "")} testID={`${props.testID}-edit`} />
        <If when={props.onDelete}>
          <IconButton icon="close" size="sm" label={L(`Delete ${props.title}`, `删除 ${props.title}`)} onPress={() => props.onDelete?.()} testID={`${props.testID}-delete`} />
        </If>
      </View>
    </If>
  );
}

/** The end of a stored key's row: masked dots and a chevron, the whole row opening its editor. */
function SetSecretMark() {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Text style={{ fontFamily: MONO, fontSize: textSize.note, color: colors.faint }}>••••••</Text>
      <Icon name="chevron" size={12} tint={colors.faint} />
    </View>
  );
}

const SECRETS_HINT = () => L(
  "Entered once here, used by every computer. A saved key can be replaced or deleted, never shown again.\n\nStored encrypted in your own cloud, never in the team's data. A computer's own environment variable is used when no key here has that name.",
  "在这里填一次，所有电脑都能用。保存后只能替换或删除，不能再查看。\n\n加密保存在你自己的云端，不进团队数据。这里没有的名字，才使用电脑自己的同名环境变量。",
);

const ALLOW_HINT = () => L(
  "Only these networks can open Zeno: the app, the web page and the computers. A change takes up to a minute after Save.\n\nA range such as 1.2.3.0/24 covers a whole network. Phones on mobile data often change IPv6 addresses, so add their /64.",
  "只有这些网络能打开 Zeno，包括客户端、网页和各台电脑。点保存后一分钟内生效。\n\n可以写网段，如 1.2.3.0/24。手机流量的 IPv6 地址常变，写它的 /64 网段。",
);

type AllowView = { entries: { value: string; mine: boolean }[]; on: boolean; ip: string; machines: string[]; pending: { value: string; at: number; error?: string } | null };
/** Loose shape check before an entry goes into the draft; the Worker parses it for real on Save. */
const ALLOW_ENTRY = /^(\d{1,3}(\.\d{1,3}){3}|[0-9a-f:]*:[0-9a-f:.]*)(\/\d{1,3})?$/i;

/** The Worker's IP allow-list (HUB_ALLOW_IPS): edit the rows, then Save once. */
function AllowIpRows(props: { hub: Hub; settings: Settings }) {
  const view = signal<AllowView | null>(null);
  const draft = props.settings.drafts.allowIps;
  const busy = signal(false), note = signal("");
  const adding = signal(false), entry = signal(""), entryNote = signal("");
  let alive = true, polling = false;
  cleanup(() => { alive = false; });
  const load = async (): Promise<boolean> => {
    const r = await props.hub.api("GET", "/api/allow-ips").catch(() => null), ok = !!r?.ok && Array.isArray(r.data.entries);
    if (ok) view.set(r!.data as unknown as AllowView);
    return ok;
  };
  // after a save, look until the primary has set the secret (the Worker then reports the new list) or reports an error
  const watch = async () => {
    if (polling) return;
    polling = true;
    for (let i = 0; alive && i < 45 && view()?.pending && !view()!.pending!.error; i++) {
      await new Promise((ok) => setTimeout(ok, 4000));
      await load();
    }
    polling = false;
  };
  void load().then(() => { if (view()?.pending) void watch(); });
  /** The list as it will be. One still being applied is not among the server's entries: a change made on those would undo it. */
  const live = () => { const v = view(), p = v?.pending; return p && !p.error ? p.value.split(",").filter(Boolean) : (v?.entries ?? []).map((e) => e.value); };
  const list = () => [...live().filter((v) => !draft().remove.includes(v)), ...draft().add.filter((v) => !live().includes(v))];
  const mine = (v: string) => (view()?.entries ?? []).some((e) => e.value === v && e.mine);
  const dirty = () => list().join(",") !== live().join(",");
  const clear = () => draft.set({ add: [], remove: [] });
  const remove = (v: string) => { draft.update((d) => ({ add: d.add.filter((x) => x !== v), remove: live().includes(v) ? [...d.remove, v] : d.remove })); note.set(""); };
  const openAdd = () => { entry.set(view()?.ip && !list().length ? view()!.ip : ""); entryNote.set(""); adding.set(true); };
  const add = () => {
    const v = entry().trim().toLowerCase();
    if (!ALLOW_ENTRY.test(v)) return entryNote.set(L("Enter an IPv4 or IPv6 address, optionally with /prefix", "请输入 IPv4 或 IPv6 地址，可带 /网段长度"));
    if (list().includes(v)) return entryNote.set(L(`${v} is already on the list`, `${v} 已经在名单里`));
    draft.update((d) => ({ add: live().includes(v) ? d.add : [...d.add, v], remove: d.remove.filter((x) => x !== v) })); note.set(""); adding.set(false);
  };
  const save = async (force = false): Promise<void> => {
    busy.set(true); note.set("");
    // saved whole, so what was changed here goes onto the list as it is now: unread it looks empty, and would shut the others out
    if (!(await load())) { busy.set(false); return note.set(L("Couldn’t read the list. Nothing was changed.", "没能读取名单，什么都没改。")); }
    const r = await props.hub.api("PUT", "/api/allow-ips", { entries: list(), force }).catch(() => null);
    busy.set(false);
    if (r?.ok) { view.set(r.data as unknown as AllowView); clear(); }
    void watch(); // refused too: the list just read may have another device's change on its way
    if (r?.ok) return;
    const msg = String(r?.data.error ?? L(`Couldn’t save (${r?.status ?? "offline"})`, `保存失败（${r?.status ?? "离线"}）`));
    if (r?.data.code === "machines") {
      const a = await showAlert({
        title: L("Shut out a computer?", "要挡住电脑吗？"), description: msg,
        actions: [{ id: "cancel", label: L("Cancel", "取消"), role: "cancel" }, { id: "save", label: L("Save anyway", "仍然保存"), role: "destructive" }],
      });
      if (a.action === "save") return save(true);
      return;
    }
    note.set(msg);
  };
  const pending = () => view()?.pending;
  return (
    <>
      <If when={view() && !list().length}>
        <SetRow first label={L("Off", "未开启")} detail={L("Any network can open the login page. Add an entry to turn it on.", "任何网络都能打开登录页。添加一项即开启。")} testID="allow-off" />
      </If>
      <Each of={list()} key={(v) => v}>
        {(v, i) => (
          <SettingsItem first={i() === 0} testID={`allow-row-${v()}`} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Text style={{ flex: 1, minWidth: 0, fontFamily: MONO, fontSize: textSize.small, color: colors.text, numberOfLines: 1 }}>{priv(v())}</Text>
            <If when={mine(v())}>
              <Badge label={L("This device", "本设备")} variant="info" />
            </If>
            <IconButton testID={`allow-remove-${v()}`} icon="close" label={L(`Remove ${priv(v())}`, `移除 ${priv(v())}`)} size="sm" disabled={busy()} onPress={() => remove(v())} />
          </SettingsItem>
        )}
      </Each>
      <AddRow first={!view()} label={L("Add IP or range", "添加 IP 或网段")} disabled={busy()} onPress={openAdd} testID="allow-add" />
      <If when={pending()}>
        <SetRow
          label={pending()?.error ? L("Not applied", "没有生效") : L("Applying…", "正在生效…")}
          detail={pending()?.error ?? L("Waiting for the primary to update the server", "等主机更新线上")}
          tone={pending()?.error ? "danger" : undefined}
          leading={pending()?.error ? undefined : <Spinner size={14} tint={colors.muted} />}
          testID="allow-pending"
        />
      </If>
      <If when={dirty() || note()}>
        <View style={{ gap: 8, paddingHorizontal: rowInset, paddingVertical: 12 }}>
          <RowLine />
          <If when={note()}>
            <Text testID="allow-note" style={{ fontSize: textSize.note, color: colors.danger, userSelect: "text" }}>{note()}</Text>
          </If>
          <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
            <Button label={L("Discard", "放弃修改")} variant="ghost" disabled={busy() || !dirty()} onPress={() => { clear(); note.set(""); }} testID="allow-discard" />
            <Button label={busy() ? L("Saving…", "正在保存…") : L("Save", "保存")} variant="primary" disabled={busy() || !dirty()} onPress={() => void save()} testID="allow-save" />
          </View>
        </View>
      </If>
      <FormDialog
        testID="allow-editor"
        open={adding()}
        onClose={() => adding.set(false)}
        title={L("Add IP or range", "添加 IP 或网段")}
        subtitle={view()?.ip ? L(`This device's IP: ${priv(view()!.ip)}`, `这台设备的 IP：${priv(view()!.ip)}`) : undefined}
        aside={
          <If when={view()?.ip && !list().includes(view()!.ip)}>
            <Button label={L("Use this device's IP", "填入本机 IP")} variant="ghost" onPress={() => { entry.set(view()!.ip); entryNote.set(""); }} testID="allow-use-mine" />
          </If>
        }
        action={{ label: L("Add", "添加"), disabled: !entry().trim(), onPress: add, testID: "allow-confirm" }}
        note={entryNote()}
        noteTestID="allow-entry-note"
      >
        <Field
          label={L("IP or range", "IP 或网段")}
          value={entry()}
          onChange={(v) => { entry.set(v); entryNote.set(""); }}
          placeholder={L("203.0.113.7 or 203.0.113.0/24", "203.0.113.7 或 203.0.113.0/24")}
          testID="allow-entry"
          autoFocus
          hint={L("Added to the list below; nothing changes until you Save.", "加到下方名单里，点保存后才生效。")}
          onSubmit={add}
        />
      </FormDialog>
    </>
  );
}

/** The shared MCP servers: one row each (its command or address, an on/off switch), then "Add". */
function McpRows(props: { settings: Settings }) {
  const { view, save } = props.settings;
  const list = () => mcpServers(view()?.current?.mcp_servers);
  const d = props.settings.mcpDraft;
  const open = (s?: McpServer) => {
    d.name.set(s?.name ?? ""); d.type.set(s?.type ?? "stdio");
    d.command.set(s?.command ? joinCommand([s.command, ...(s.args ?? [])]) : "");
    d.env.set(formatPairs(s?.env)); d.url.set(s?.url ?? ""); d.headers.set(formatPairs(s?.headers, ": ")); d.note.set("");
    d.editing.set(s?.name ?? "");
  };
  const toggle = (name: string, on: boolean) => save((now) => {
    const cur = mcpServers(now.current?.mcp_servers);
    return cur.some((s) => s.name === name) ? { mcp_servers: cur.map((s) => (s.name === name ? { ...s, enabled: on } : s)) } : goneText(name);
  });
  const missingKeys = (s: McpServer) => { const have = new Set((props.settings.secrets() ?? []).map((k) => k.name)); return mcpVars(s).filter((v) => !have.has(v)); };
  const st = props.settings;
  void st.loadOAuth();
  // a remote server with its own Authorization header does not sign in
  const canSignIn = (s: McpServer) => s.type === "http" && !Object.keys(s.headers ?? {}).some((k) => k.toLowerCase() === "authorization");
  const signedIn = (name: string) => (st.oauth() ?? []).find((o) => o.name === name && o.signed_in);
  const signOut = async (name: string) => {
    if (await confirmLoss(L(`Sign out of “${name}”?`, `退出「${name}」的登录？`), L("No computer can use its tools until you sign in again.", "重新登录之前，所有电脑都不能用它的工具。"), L("Sign out", "退出登录"))) await st.signOut(name);
  };
  return (
    <>
      <Each of={list()} key={(s) => s.name}>
        {(s, i) => (
          <SettingsItem first={i() === 0} testID={`mcp-row-${s().name}`} style={{ flexDirection: "row", alignItems: "center" }}>
            <View
              role="button"
              accessibilityLabel={L(`Edit MCP server ${s().name}`, `编辑 MCP 服务 ${s().name}`)}
              onPress={() => open(s())}
              style={{ flex: 1, minWidth: 0, gap: 3 }}
            >
              <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
                <Text style={{ fontSize: controlFont, fontWeight: "500", color: s().enabled === false ? colors.faint : colors.text, numberOfLines: 1 }}>{s().name}</Text>
                <Text style={{ fontSize: textSize.small, color: colors.faint }}>{s().type === "http" ? "HTTP" : "stdio"}</Text>
              </View>
              <Text style={{ fontFamily: MONO, fontSize: textSize.small, lineHeight: 18, color: colors.muted, numberOfLines: 1 }}>{s().type === "http" ? s().url : joinCommand([s().command ?? "", ...(s().args ?? [])])}</Text>
              <If when={missingKeys(s()).length}>
                <Text style={{ fontSize: textSize.small, color: colors.faint, numberOfLines: 1 }}>{L(`Not in Keys (each computer needs it set): ${missingKeys(s()).join(", ")}`, `「密钥」里没有，需各电脑自行设置：${missingKeys(s()).join("、")}`)}</Text>
              </If>
              <If when={canSignIn(s()) && signedIn(s().name)}>
                <Text testID={`mcp-oauth-state-${s().name}`} style={{ fontSize: textSize.small, color: colors.faint, numberOfLines: 1 }}>{L("Signed in for every computer", "已登录，所有电脑共用")}</Text>
              </If>
            </View>
            <If when={canSignIn(s())}>
              <If
                when={signedIn(s().name)}
                else={<Button label={L("Sign in", "登录")} size="sm" variant="secondary" loading={st.oauthBusy() === s().name} onPress={() => void st.signIn(s().name)} testID={`mcp-signin-${s().name}`} />}
              >
                <Button label={L("Sign out", "退出")} size="sm" variant="ghost" onPress={() => void signOut(s().name)} testID={`mcp-signout-${s().name}`} />
              </If>
            </If>
            <Switch testID={`mcp-enabled-${s().name}`} label={s().name} checked={s().enabled !== false} onChange={(on) => toggle(s().name, on)} />
          </SettingsItem>
        )}
      </Each>
      <AddRow first={!list().length} label={L("Add MCP server", "添加 MCP 服务")} onPress={() => open()} testID="mcp-new" />
      <McpEditor settings={props.settings} />
    </>
  );
}

/** A multi-line monospace field, for "KEY=value" lines. */
function PairsField(props: { label: string; value: string; onChange: (v: string) => void; placeholder: string; hint: string; testID: string }) {
  return (
    <View style={{ gap: 6 }}>
      <FieldLabel label={props.label} />
      <View style={longFieldLook()}>
        <Input
          autoComplete="off"
          autoCorrect={false}
          testID={props.testID}
          multiline
          value={props.value}
          onChange={({ value }) => props.onChange(value)}
          placeholder={props.placeholder}
          class="placeholder:text-faint"
          style={{ width: "100%", height: 92, paddingHorizontal: 0, paddingVertical: 0, borderWidth: 0, backgroundColor: "transparent", fontFamily: MONO, fontSize: textSize.small, lineHeight: 20, color: colors.text }}
        />
      </View>
      <FieldHint text={props.hint} />
    </View>
  );
}

/** New / edit / delete one MCP server, in a dialog. */
function McpEditor(props: { settings: Settings }) {
  const { view, save } = props.settings;
  const d = props.settings.mcpDraft;
  const isNew = () => d.editing() === "";
  const close = () => d.editing.set(undefined);
  const list = () => mcpServers(view()?.current?.mcp_servers);
  const draft = (): McpServer => {
    const prev = list().find((s) => s.name === d.editing());
    const base = { name: d.name().trim(), enabled: prev?.enabled ?? true };
    if (d.type() === "http") return { ...base, type: "http", url: d.url().trim(), headers: parsePairs(d.headers(), ":") };
    const [command = "", ...args] = splitCommand(d.command());
    return { ...base, type: "stdio", command, args, env: parsePairs(d.env()) };
  };
  const problem = (s: McpServer) => {
    const p = mcpProblem(s, list().filter((o) => o.name !== d.editing() && !sameMcp(o, s)));
    if (!p) return "";
    if (p.code === "name") return L("Name: letters, digits, - and _, up to 40", "名称只能用字母、数字、- 和 _，最多 40 个字符");
    if (p.code === "duplicate") return L(`“${s.name}” already exists`, `已经有「${s.name}」了`);
    if (p.code === "command") return L("Write the command that starts the server", "填写启动服务的命令");
    if (p.code === "url") return L("The address starts with https://", "地址以 https:// 开头");
    return L(`${p.field} looks like a key. Add it under Keys and write \${NAME} here`, `${p.field} 看起来是密钥。请在「密钥」里添加，这里写 \${NAME}`);
  };
  const ok = () => !!d.name().trim() && (d.type() === "http" ? !!d.url().trim() : !!d.command().trim()) && !props.settings.saving();
  const submit = async () => {
    const s = draft();
    const bad = problem(s);
    if (bad) return d.note.set(bad);
    const was = d.editing(), typed = JSON.stringify([d.name(), d.command(), d.env(), d.url(), d.headers()]);
    const saved = await save((now) => {
      const cur = mcpServers(now.current?.mcp_servers), i = cur.findIndex((o) => o.name === was);
      if (i < 0 && cur.some((o) => sameMcp(o, s))) return { mcp_servers: cur }; // saved before, only the answer got lost
      if (was && i < 0) return goneText(was);
      if (cur.some((o, j) => o.name === s.name && j !== i)) return L(`“${s.name}” already exists`, `已经有「${s.name}」了`);
      return { mcp_servers: i < 0 ? [...cur, s] : cur.map((o, j) => (j === i ? { ...s, enabled: o.enabled } : o)) };
    });
    if (d.editing() !== was || typed !== JSON.stringify([d.name(), d.command(), d.env(), d.url(), d.headers()])) return; // closed meanwhile, or another one is open
    if (saved) return close();
    if (was && !list().some((o) => o.name === was)) d.editing.set(""); // gone: what was typed can still be added as a new one
    d.note.set(props.settings.error());
  };
  const remove = async () => {
    const n = d.editing();
    if (!(await confirmLoss(L(`Delete “${n}”?`, `删除「${n}」？`), L("Its settings are deleted, and the team can’t use its tools any more.", "它的设置会删除，团队不能再用它的工具。")))) return;
    close();
    await save((now) => ({ mcp_servers: mcpServers(now.current?.mcp_servers).filter((s) => s.name !== n) }), { text: L("Deleted", "已删除") });
  };
  const edit = (f: (v: string) => void) => (v: string) => { f(v); d.note.set(""); };
  return (
    <FormDialog
      testID="mcp-editor"
      open={d.editing() !== undefined}
      onClose={close}
      width={540}
      scroll
      title={isNew() ? L("Add MCP server", "添加 MCP 服务") : L("Edit MCP server", "编辑 MCP 服务")}
      subtitle={isNew() ? L("Every member can use its tools, on every computer.", "所有电脑上的成员都能使用它的工具。") : d.editing()}
      aside={
        <If when={!isNew()}>
          <Button label={L("Delete", "删除")} variant="ghost" tone="danger" onPress={() => void remove()} testID="mcp-delete" />
        </If>
      }
      action={{ label: isNew() ? L("Add", "添加") : L("Save", "保存"), disabled: !ok(), onPress: () => void submit(), testID: "mcp-save" }}
      note={d.note()}
    >
      <Field label={L("Name", "名称")} value={d.name()} onChange={edit(d.name.set)} placeholder={L("e.g. github", "例如：github")} testID="mcp-name" autoFocus={isNew()} />
      <Segmented
        options={[{ value: "stdio", label: L("Command (stdio)", "本地命令（stdio）") }, { value: "http", label: L("Remote (HTTP)", "远程（HTTP）") }] as const}
        value={d.type()}
        onChange={(v) => { d.type.set(v); d.note.set(""); }}
        fill
      />
      <If
        when={d.type() === "http"}
        else={
          <>
            <Field label={L("Command", "命令")} value={d.command()} onChange={edit(d.command.set)} placeholder="npx -y @modelcontextprotocol/server-github" testID="mcp-command" hint={L("Each computer runs it, so it must be installed there.", "每台电脑各自运行，需要在电脑上可用。")} />
            <PairsField label={L("Environment", "环境变量")} value={d.env()} onChange={edit(d.env.set)} placeholder={"GITHUB_PERSONAL_ACCESS_TOKEN=${GITHUB_TOKEN}"} hint={L("One KEY=value per line.", "每行一个 KEY=value。")} testID="mcp-env" />
          </>
        }
      >
        <Field label={L("Address", "地址")} value={d.url()} onChange={edit(d.url.set)} placeholder="https://mcp.example.com/mcp" testID="mcp-url" keyboardType="url" autoComplete="url" />
        <PairsField label={L("Headers", "请求头")} value={d.headers()} onChange={edit(d.headers.set)} placeholder={"Authorization: Bearer ${EXAMPLE_TOKEN}"} hint={L("One Name: value per line.", "每行一个 Name: value。")} testID="mcp-headers" />
      </If>
    </FormDialog>
  );
}

/** The team's shared keys: one row each (name, when it was set), then "Add". Values are write-only. */
function SecretRows(props: { settings: Settings }) {
  const st = props.settings;
  const d = st.secretDraft;
  void st.loadSecrets();
  const open = (name?: string) => { d.name.set(name ?? ""); d.value.set(""); d.note.set(""); d.editing.set(name ?? ""); };
  const list = () => (st.secrets() ?? []).filter((k) => !CLAUDE_KEYS.some((c) => c.name === k.name) && !ACCOUNT_KEY.test(k.name) && !TEAM_API_KEY.test(k.name));
  return (
    <>
      <Each of={list()} key={(k) => k.name}>
        {(k, i) => (
          <SettingsItem first={i() === 0} testID={`secret-row-${k().name}`} onPress={() => open(k().name)} style={{ flexDirection: "row", alignItems: "center" }}>
            <View accessibilityLabel={L(`Replace key ${k().name}`, `替换密钥 ${k().name}`)} style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={{ fontFamily: MONO, fontSize: textSize.small, color: colors.text, numberOfLines: 1 }}>{k().name}</Text>
              <Text style={{ fontSize: textSize.small, color: colors.faint }}>{L(`Set ${dayLabel(dayKey(k().updated))}`, `${dayLabel(dayKey(k().updated))}设置`)}</Text>
            </View>
            <SetSecretMark />
          </SettingsItem>
        )}
      </Each>
      <AddRow first={!list().length} label={L("Add key", "添加密钥")} onPress={() => open()} testID="secret-new" />
      <SecretEditor settings={st} />
    </>
  );
}

/** Add / replace / delete one shared key, in a dialog. The current value is never shown. */
function SecretEditor(props: { settings: Settings }) {
  const st = props.settings;
  const d = st.secretDraft;
  const isNew = () => d.editing() === "";
  const close = () => d.editing.set(undefined);
  const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
  const ok = () => NAME.test(d.name().trim()) && !!d.value();
  const submit = async () => {
    const name = d.name().trim();
    if (!NAME.test(name)) return d.note.set(L("Name: letters, digits and _, not starting with a digit", "名称只能用字母、数字和 _，不能以数字开头"));
    if (isNew() && (st.secrets() ?? []).some((k) => k.name === name)) return d.note.set(L(`“${name}” already exists`, `已经有「${name}」了`));
    const want = SLACK_KEYS.find((k) => k.name === name)?.prefix;
    if (want && !d.value().trim().startsWith(want)) return d.note.set(L(`This token starts with ${want}`, `这个令牌以 ${want} 开头`));
    if (await st.putSecret(name, want ? d.value().trim() : d.value())) { d.value.set(""); close(); }
    else d.note.set(st.error()); // the settings page's own line is behind the editor
  };
  const remove = async () => {
    const n = d.editing()!, name = known()?.label() ?? n;
    if (!(await confirmLoss(L(`Delete “${name}”?`, `删除「${name}」？`), L("Nobody can see its value again: to use it later you need to get a new one. What uses it now may stop working.", "它的内容再也看不到，以后要用只能重新申请一个。正在用它的地方可能会停止工作。")))) return;
    close();
    await st.putSecret(n, null);
  };
  const edit = (f: (v: string) => void) => (v: string) => { f(v); d.note.set(""); };
  // a Claude credential is edited under its friendly name, with the variable it sets underneath
  const known = () => [...CLAUDE_KEYS, ...SLACK_KEYS, ...DISCORD_KEYS].find((k) => k.name === d.editing());
  // a Claude credential row opens this editor before anything is stored under its name
  const stored = () => (st.secrets() ?? []).some((k) => k.name === d.editing());
  return (
    <FormDialog
      testID="secret-editor"
      open={d.editing() !== undefined}
      onClose={close}
      title={isNew() ? L("Add key", "添加密钥") : known() ? (stored() ? L(`Replace ${known()!.label()}`, `替换 ${known()!.label()}`) : L(`Set ${known()!.label()}`, `设置 ${known()!.label()}`)) : L("Replace key", "替换密钥")}
      subtitle={isNew() ? L("Every computer can use it; it is never shown again after saving.", "所有电脑都能使用，保存后不再显示。") : d.editing()}
      mono={!isNew()}
      aside={
        <If when={!isNew() && stored()}>
          <Button label={L("Delete", "删除")} variant="ghost" tone="danger" onPress={() => void remove()} testID="secret-delete" />
        </If>
      }
      action={{ label: isNew() ? L("Add", "添加") : stored() ? L("Replace", "替换") : L("Save", "保存"), disabled: !ok(), onPress: () => void submit(), testID: "secret-save" }}
      note={d.note()}
    >
      <If when={isNew()}>
        <Field label={L("Name", "名称")} value={d.name()} onChange={edit(d.name.set)} placeholder="GITHUB_TOKEN" testID="secret-name" autoFocus hint={L("Write it as ${NAME} in an MCP server.", "在 MCP 服务里写成 ${NAME}。")} />
      </If>
      <Field
        label={isNew() || !stored() ? L("Value", "值") : L("New value", "新的值")}
        value={d.value()}
        onChange={edit(d.value.set)}
        masked
        placeholder={L("Paste it here", "粘贴到这里")}
        testID="secret-value"
        autoFocus={!isNew()}
        hint={isNew() || !stored() ? undefined : L("The current value stays until you replace it.", "替换之前，仍使用当前的值。")}
        onSubmit={() => ok() && void submit()}
      />
    </FormDialog>
  );
}

function VersionRows(props: { hub: Hub; onMachine?: (host: string) => void }) {
  const hosts = () => props.hub.status()?.hosts ?? [];
  // the lines age (waiting → not responding, finished → hidden): re-read the clock every few seconds
  const clock = signal(Date.now());
  const timer = setInterval(() => clock.set(Date.now()), 5000);
  cleanup(() => clearInterval(timer));
  const request = () => props.hub.status()?.update?.at;
  const summary = () => fleetLine(props.hub, clock());
  const toneColor = (t: UpdateLine["tone"]) => (t === "ok" ? colors.up : t === "bad" ? colors.danger : colors.muted);
  // This app's own code: the release it was built for, or the OTA package it runs (nsh/updater).
  const ota = runningPackage();
  const client = ota ? L(`${ota.version} (OTA build ${ota.build})`, `${ota.version}（OTA 构建 ${ota.build}）`) : CLIENT_VERSION;
  // The installed app around that code (on iOS its CFBundleShortVersionString / CFBundleVersion) and its NSH runtime.
  const info = (nshUpdater as { shellInfo?: () => ShellInfo }).shellInfo?.();
  const shell = shellLine(info, platform.os, lang() === "zh");
  // Settings' manual check: the same OTA flow as the hourly one, with an answer either way.
  const checking = signal(false);
  const checked = signal<"" | "ready" | "shell" | "latest" | "failed">("");
  const checkNow = async () => {
    if (checking()) return;
    checking.set(true);
    checked.set("");
    checked.set(await updates.checkNow());
    checking.set(false);
  };
  const phone = platform.os === "ios" || platform.os === "android";
  const checkedText = () => {
    const u = appUpdate();
    const v = checked() === "shell" ? (u.kind === "link" ? u.version : shellUpdate()?.version ?? "") : u.kind === "none" ? "" : u.version;
    switch (checked()) {
      case "ready": return phone ? L(`${v} is downloaded. Reopen Zeno to use it.`, `${v} 已下载，重新打开 Zeno 即可使用。`) : L(`${v} is downloaded. Press Restart at the foot of the left column to use it.`, `${v} 已下载，在左栏底部点重启即可更新。`);
      case "shell": return L(`This is the latest code. A new version of the installed app, ${v}, is available below.`, `代码已是最新。安装包有新版本 ${v}，可在下方更新。`);
      case "latest": return L("You’re up to date.", "已是最新版本。");
      case "failed": return L("Couldn’t check for updates. Check your network and try again.", "检查更新失败，请检查网络后重试。");
      default: return "";
    }
  };
  const shellText = shell?.text === "no-packages" ? L(`${info!.version ?? "?"} (${info!.build ?? "?"}) takes no over-the-air updates: install the app again`, `${info!.version ?? "?"}（${info!.build ?? "?"}）收不到自动更新：请重新安装 App`)
    : shell?.text;
  return (
    <>
      <SetRow first label={L("This app", "本机客户端")} value={client} testID="version-client"
        trailing={<Button label={checking() ? L("Checking…", "检查中…") : L("Check for updates", "检查更新")} size="sm" variant="secondary" loading={checking()} disabled={checking()} onPress={() => void checkNow()} testID="check-update" />}
        below={<If when={checked()}><Text testID="check-update-result" style={{ fontSize: textSize.note, lineHeight: 18, color: checked() === "failed" ? colors.danger : colors.muted }}>{checkedText()}</Text></If>} />
      <If when={shell}>
        <SetRow label={L("Installed app", "安装包")} value={shell?.tone === "ok" ? shellText : undefined} detail={shell?.tone === "bad" ? shellText : undefined} tone={shell?.tone === "bad" ? "danger" : undefined} testID="version-shell" below={<ShellUpdate state={shellUpdate()} onUpdate={() => void (promptForUpdate ? askForUpdate(false) : updates.installShell())} />} />
      </If>
      <Each of={hosts()} key={(h) => h.host}>
        {(h) => {
          const line = () => updateLine(h(), request(), clock());
          return (
            <SetRow
              label={h().host}
              badge={h().primary ? <PrimaryBadge host={h().host} /> : undefined}
              value={h().rev?.slice(0, 7) ?? L("Unknown", "未知")}
              chevron={!!props.onMachine}
              onPress={props.onMachine ? () => props.onMachine!(h().host) : undefined}
              testID={`version-${h().host}`}
              below={
                <If when={line()}>
                  <View testID={`update-${h().host}`} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <If when={line()!.busy}>
                      <Spinner size={12} tint={colors.muted} />
                    </If>
                    <Text style={{ flexShrink: 1, fontSize: textSize.note, lineHeight: 18, color: toneColor(line()!.tone) }}>{line()!.text}</Text>
                  </View>
                </If>
              }
            />
          );
        }}
      </Each>
      <SetRow
        first={!hosts().length}
        label={summary()?.busy ? L("Updating…", "正在更新…") : L("Update all computers", "更新所有电脑")}
        detail={summary()?.tone === "bad" ? undefined : summary()?.text}
        below={<If when={summary()?.tone === "bad"}><Text testID="update-fleet-error" style={{ fontSize: textSize.note, lineHeight: 18, color: colors.danger }}>{summary()!.text}</Text></If>}
        tone="accent"
        disabled={!!summary()?.busy}
        onPress={() => void updateAllMachines(props.hub)}
        testID="update-fleet"
      />
    </>
  );
}

const LICENSES_HINT = () => L("Zeno is open source; its code is at github.com/EggFine/Zeno. It includes the work of others listed here. Select one to read its license.", "Zeno 是开源软件，源码在 github.com/EggFine/Zeno。它包含这里列出的第三方作品，点按可查看许可全文。");

/** Settings → Open source licenses: the notices that have to travel with every copy (scripts/licenses.ts), one open at a time. */
function LicenseRows() {
  const open = signal("");
  return (
    <Each of={LICENSES} key={(l) => l.name}>
      {(l, i) => (
        <>
          <SetRow
            first={i() === 0}
            label={l().name}
            detail={l().license.length > 12 ? `${l().license}\n${l().by}` : l().by}
            value={l().license.length > 12 ? undefined : l().license}
            chevron
            onPress={() => open.set(open() === l().name ? "" : l().name)}
            testID={`license-${i()}`}
          />
          <If when={open() === l().name}>
            <View selectable testID="license-text" style={{ paddingHorizontal: rowInset, paddingBottom: 14 }}><Text style={{ fontSize: textSize.small, lineHeight: 18, color: colors.muted }}>{`${l().url}\n\n${l().text}`}</Text></View>
          </If>
        </>
      )}
    </Each>
  );
}

/** The last row of a list that adds to it: a plus and what it adds, the same on every page. */
function AddRow(props: { label: string; first?: boolean; disabled?: boolean; onPress: () => void; testID: string }) {
  return <SetRow first={props.first} label={props.label} tone="accent" leading={<Icon name="plus" size={16} tint={props.disabled ? colors.faint : colors.info} />} disabled={props.disabled} onPress={props.onPress} testID={props.testID} />;
}

/** A row of a section, at least 48 pt tall: a label (and a line under it), then a value, a control or a chevron. */
function SetRow(props: {
  label: string;
  /** A tag right after the label (the primary machine). */
  badge?: JSX.Element;
  detail?: string;
  value?: string;
  first?: boolean;
  chevron?: boolean;
  tone?: "danger" | "accent";
  leading?: JSX.Element;
  trailing?: JSX.Element;
  /** Under the label and detail (a progress line). */
  below?: JSX.Element;
  inset?: number;
  /** On a glass sheet, whose dark material is too light for the faint tone: the value is a wash of the text. */
  glass?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  /** What a screen reader says, when the label and value do not say it. */
  accessibilityLabel?: string;
  testID?: string;
}) {
  const press = () => (props.disabled ? undefined : props.onPress);
  return (
    <View
      role={props.onPress ? "button" : undefined}
      testID={props.testID}
      accessibilityLabel={props.onPress ? props.accessibilityLabel ?? [props.label, props.value].filter(Boolean).join("，") : undefined}
      accessibilityState={props.onPress ? { disabled: !!props.disabled } : undefined}
      onPress={press()}
      activeStyle={props.onPress && !props.disabled ? hovered() : undefined}
      style={{ minHeight: touch ? 46 : 40, flexDirection: "row", alignItems: "center", gap: touch ? 12 : 8, paddingHorizontal: rowInset, paddingVertical: touch ? 9 : 8 }}
    >
      <If when={!props.first}>
        <RowLine inset={props.inset} />
      </If>
      {props.leading}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 }}>
        <Text
          style={{
            flexShrink: 1,
            flexGrow: props.badge ? 0 : 1,
            fontSize: controlFont,
            fontWeight: props.tone === "accent" ? "500" : "400",
            textAlign: props.tone === "danger" && props.onPress && !props.trailing && !props.chevron ? "center" : "left",
            color: props.disabled ? colors.faint : props.tone === "danger" ? colors.danger : props.tone === "accent" ? colors.info : colors.text,
            numberOfLines: 1,
          }}
        >
          {props.label}
        </Text>
        {props.badge}
        </View>
        <If when={props.detail}>
          <Text style={{ fontSize: textSize.note, lineHeight: 18, color: colors.muted }}>{props.detail}</Text>
        </If>
        {props.below}
      </View>
      <If when={props.value}>
        <Text style={{ flexShrink: 1, fontSize: controlFont, color: props.glass ? alpha(colors.text, 0.85) : colors.faint, numberOfLines: 1 }}>{props.value}</Text>
      </If>
      {props.trailing}
      <If when={props.chevron}>
        <Icon name="chevron" size={12} tint={colors.faint} />
      </If>
    </View>
  );
}

/** Settings → Slack / Discord: which AI handles its messages, first choice first, apart from the lead's own order in
 *  Members. Hidden while the primary is too old to report it. */
function WatchAgentRow(props: { id: "slack" | "discord"; settings: Settings; order?: string[]; hint: string; save: (change: ListChange) => Promise<unknown> }) {
  const view = () => props.settings.view();
  const lead = () => view()?.effective.agents.find((a) => a.id === "lead")?.clis ?? [];
  return (
    <If when={view() && props.order}>
      <SettingsItem testID={`${props.id}-agent`} style={{ gap: 6 }}>
        <Text style={{ fontSize: controlFont, color: colors.text, numberOfLines: 1 }}>{ORDER_TITLE()}</Text>
        <Text style={{ fontSize: textSize.small, color: colors.faint }}>{props.hint}</Text>
        <AiOrder id={props.id} order={props.order!} known={knownClis(view()!)} onOrder={props.save} least={0}
          none={L(`Same as ${displayName("lead")}${lead().length ? `: ${cliLabel(lead())}` : ""}`, `跟随${displayName("lead")}${lead().length ? `：${cliLabel(lead())}` : ""}`)} />
      </SettingsItem>
    </If>
  );
}

/** The two tokens Slack gives, stored as the team's shared keys (backend/src/slack.ts reads them on the primary). */
const SLACK_KEYS = [
  { name: "SLACK_APP_TOKEN", prefix: "xapp-", label: () => L("App token", "App 令牌"), hint: () => L("Basic Information → App-Level Tokens, scope connections:write", "Basic Information → App-Level Tokens，权限选 connections:write") },
  { name: "SLACK_USER_TOKEN", prefix: "xoxp-", label: () => L("User token", "用户令牌"), hint: () => L("Install App → User OAuth Token", "Install App → User OAuth Token") },
];
/** `saved`: both tokens are already in Settings, so "setup" only means the primary has not read them yet. */
const SLACK_STATE = (v: SlackView | undefined, saved = false): { status: IndicatorStatus; label: string } => {
  switch (v?.state === "setup" && saved ? "connecting" : v?.state) {
    case "connected": return { status: "online", label: L("Connected", "已连接") };
    case "connecting": return { status: "waiting", label: L("Connecting…", "连接中…") };
    case "setup": return { status: "waiting", label: L("Waiting for the two tokens", "等待填写两个令牌") };
    case "error": return { status: "error", label: L("Can’t connect", "连接失败") };
    default: return { status: "idle", label: L("Off", "未开启") };
  }
};
/** What a failed connection means, in words the owner can act on. */
const slackError = (code?: string) =>
  code === "token_rejected" ? L("Slack rejected a token. Paste a new one below.", "Slack 拒绝了令牌，请在下方重新粘贴。")
  : code === "token_type" ? L("A token is in the wrong place: the App token starts with xapp-, the User token with xoxp-.", "令牌填反了：App 令牌以 xapp- 开头，用户令牌以 xoxp- 开头。")
  : code === "missing_scope" ? L("The app is missing a permission. Create it again from step 1.", "App 缺少权限，请按第 1 步重新创建。")
  : code ?? "";
const slackShort = (v: SlackView | undefined) => v ? SLACK_STATE(v).label : undefined;
const SLACK_LIMITS = [0, 5, 10, 20];
const slackLimitLabel = (n: number) => n === 0 ? L("Never, ask me", "不代答，全部问我") : L(`${n} replies`, `${n} 条`);

/** The channels Zeno may answer in: DMs first (always), one row per channel with Remove, then Add. Each change saves. */
function SlackChannelRows(props: { channels: string[]; names?: Record<string, string>; save: (change: ListChange) => Promise<boolean>; onRemove: (channel: string) => void }) {
  const adding = signal(false), entry = signal(""), note = signal(""), busy = signal(false);
  const parsed = () => slackChannels(entry());
  const openAdd = () => { entry.set(""); note.set(""); adding.set(true); };
  const add = async () => {
    if (busy()) return;
    const ids = parsed();
    if (!ids.length) return note.set(L("Paste a channel link or ID (it starts with C, e.g. C0123ABCD)", "请粘贴频道链接或 ID（以 C 开头，如 C0123ABCD）"));
    const fresh = ids.filter((c) => !props.channels.includes(c));
    if (!fresh.length) return note.set(L("Already on the list", "已经在列表里"));
    busy.set(true);
    if (await props.save((now) => [...now, ...fresh.filter((c) => !now.includes(c))])) adding.set(false);
    else note.set(L("Not saved. Try again.", "没有保存成功，请重试。"));
    busy.set(false);
  };
  return (
    <>
      <SettingsItem first testID="slack-channel-dm" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={{ fontSize: controlFont, color: colors.text, numberOfLines: 1 }}>{L("Direct messages", "私信")}</Text>
          <Text style={{ fontSize: textSize.small, color: colors.faint, numberOfLines: 1 }}>{L("Always allowed", "始终允许")}</Text>
        </View>
      </SettingsItem>
      <Each of={props.channels} key={(c) => c}>
        {(c) => (
          <SettingsItem testID={`slack-channel-${c()}`} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <If when={props.names?.[c()]} else={
              <Text testID={`slack-channel-name-${c()}`} style={{ flex: 1, minWidth: 0, fontFamily: MONO, fontSize: textSize.small, color: colors.text, numberOfLines: 1 }}>{`#${c()}`}</Text>
            }>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text testID={`slack-channel-name-${c()}`} style={{ fontSize: controlFont, color: colors.text, numberOfLines: 1 }}>{`#${props.names![c()]}`}</Text>
                <Text style={{ fontFamily: MONO, fontSize: textSize.small, color: colors.faint, numberOfLines: 1 }}>{c()}</Text>
              </View>
            </If>
            <IconButton testID={`slack-channel-remove-${c()}`} icon="close" label={L(`Remove #${props.names?.[c()] ?? c()}`, `移除 #${props.names?.[c()] ?? c()}`)} size="sm" onPress={() => props.onRemove(c())} />
          </SettingsItem>
        )}
      </Each>
      <AddRow label={L("Add channel", "添加频道")} onPress={openAdd} testID="slack-channel-add" />
      <FormDialog
        testID="slack-channel-editor"
        open={adding()}
        onClose={() => adding.set(false)}
        title={L("Add channel", "添加频道")}
        subtitle={L("In Slack: channel name → Copy link, or the ID at the bottom of the channel details", "在 Slack 里：点频道名 → 复制链接，或频道详情底部的 ID")}
        action={{ label: L("Add", "添加"), disabled: !entry().trim() || busy(), onPress: () => void add(), testID: "slack-channel-confirm" }}
        note={note()}
      >
        <Field
          label={L("Channel link or ID", "频道链接或 ID")}
          value={entry()}
          onChange={(v) => { entry.set(v); note.set(""); }}
          placeholder="https://acme.slack.com/archives/C0123ABCD"
          testID="slack-channel-entry"
          autoFocus
          hint={parsed().length > 1 ? L(`Adds ${parsed().length} channels`, `将添加 ${parsed().length} 个频道`) : L("Several at once: separate with commas", "一次添加多个：用逗号分隔")}
          onSubmit={() => void add()}
        />
      </FormDialog>
    </>
  );
}

/** A Check line's title and what it found, in the owner's words. */
function slackCheckLine(it: SlackCheckItem, names?: Record<string, string>): { title: string; mono: boolean; text: string } {
  const [kind, arg = ""] = it.id.split(/:(.*)/s);
  if (kind === "scope") return { title: arg, mono: true, text: it.status === "ok" ? L("Granted", "已授予")
    : L("Missing: add it under OAuth & Permissions → User Token Scopes, then Reinstall to Workspace", "缺少：在 OAuth & Permissions → User Token Scopes 添加，再点 Reinstall to Workspace") };
  if (kind === "channel") return { title: `#${it.detail ?? names?.[arg] ?? arg}`, mono: !(it.detail ?? names?.[arg]), text:
    it.status === "ok" ? L("Readable, and you are in it", "可读取，你在频道里")
    : it.code === "not_in_channel" ? L("You are not in this channel: Zeno only sees conversations you are in", "你不在这个频道里：Zeno 只能看到你所在的对话")
    : it.code === "channel_not_found" ? L("Not found, or a private channel you are not in", "找不到频道，或是你不在其中的私有频道")
    : it.code === "missing_scope" ? L("Needs channels:read and groups:read to be read", "需要 channels:read 和 groups:read 才能读取")
    : slackError(it.code) };
  const app = kind === "app_token";
  return { title: app ? L("App token", "App 令牌") : L("User token", "用户令牌"), mono: false, text:
    it.status === "ok" ? (it.detail ?? L("Works", "可用"))
    : it.code === "missing" ? L(`Not set: paste it in step ${app ? 2 : 3} below`, `未设置：在下方第 ${app ? 2 : 3} 步粘贴`)
    : slackError(it.code) };
}

/** Settings → Slack → Check: the primary asks Slack whether both tokens work, every permission the app needs is
 *  granted, and each allowed channel can be read. The result folds to one line; it opens by itself on a problem. */
function SlackCheckRows(props: { hub: Hub; view: () => SlackView; reload: () => void }) {
  const checking = signal(false), note = signal(""), local = signal<SlackCheck | undefined>(undefined);
  const open = signal<boolean | undefined>(undefined);
  const result = () => { const a = local(), b = props.view().check; return a && (!b || a.at >= b.at) ? a : b; };
  const bad = () => (result()?.items ?? []).filter((i) => i.status !== "ok");
  const expanded = () => open() ?? bad().length > 0;
  const run = async () => {
    checking.set(true); note.set(""); open.set(undefined);
    const before = props.view().check?.at ?? "";
    const r = await props.hub.api("POST", "/api/slack/check");
    if (!r.ok) {
      checking.set(false);
      note.set(r.status === 404 ? L("The server runs an older Zeno: update all computers to check", "服务端的 Zeno 版本较旧：更新所有电脑后才能检查")
        : L(`Could not start the check (${r.status || "offline"})`, `无法开始检查（${r.status || "离线"}）`));
      return;
    }
    if (r.data.check) { local.set(r.data.check as SlackCheck); checking.set(false); return; }
    // through the cloud: the primary checks and pushes the result with the settings; read them again until it is there
    for (let i = 0; i < 20 && (props.view().check?.at ?? "") <= before; i++) { await new Promise((ok) => setTimeout(ok, 1500)); props.reload(); }
    checking.set(false);
    if ((props.view().check?.at ?? "") <= before) note.set(L("The primary computer did not answer. Is it online?", "主机没有回应，它在线吗？"));
  };
  const time = (at: string) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return (
    <>
      <SettingsItem testID="slack-check" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={{ fontSize: controlFont, color: colors.text, numberOfLines: 1 }}>{L("Check permissions", "检查权限")}</Text>
          <Text testID="slack-check-note" style={{ fontSize: textSize.small, color: note() ? colors.danger : colors.faint, numberOfLines: 2 }}>
            {note() || L("Asks Slack whether the tokens, permissions and channels work", "向 Slack 确认令牌、权限和频道是否正常")}
          </Text>
        </View>
        <Button label={checking() ? L("Checking…", "检查中…") : L("Check", "检查")} size="sm" variant="secondary" disabled={checking()} onPress={() => void run()} testID="slack-check-run" />
      </SettingsItem>
      <If when={result()}>
        {(c) => (
          <>
            <SettingsItem testID="slack-check-summary" onPress={() => open.set(!expanded())} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Indicator status={bad().some((i) => i.status === "fail") ? "error" : bad().length ? "waiting" : "online"} />
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text testID="slack-check-result" style={{ fontSize: controlFont, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>
                  {bad().length ? L(`${bad().length} of ${c().items.length} checks need attention`, `${c().items.length} 项检查中 ${bad().length} 项有问题`) : L(`All ${c().items.length} checks passed`, `${c().items.length} 项检查全部通过`)}
                </Text>
                <Text style={{ fontSize: textSize.small, color: colors.faint, numberOfLines: 1 }}>{L(`Checked at ${time(c().at)}`, `检查于 ${time(c().at)}`)}</Text>
              </View>
              <Icon name={expanded() ? "chevron-up" : "chevron-down"} size={14} tint={colors.faint} />
            </SettingsItem>
            <Fold open={expanded()}>
              <Each of={c().items} key={(i) => i.id}>
                {(i) => (
                  <SettingsItem testID={`slack-check-item-${i().id}`} style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, paddingLeft: 34 }}>
                    <Icon name={i().status === "ok" ? "check" : "close"} size={14} tint={i().status === "ok" ? colors.up : i().status === "warn" ? colors.warn : colors.danger} />
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text style={{ fontSize: textSize.note, color: colors.text, fontFamily: slackCheckLine(i(), props.view().names).mono ? MONO : undefined, numberOfLines: 1 }}>{slackCheckLine(i(), props.view().names).title}</Text>
                      <Text style={{ fontSize: textSize.small, color: i().status === "ok" ? colors.faint : i().status === "warn" ? colors.warn : colors.danger, numberOfLines: 3 }}>{slackCheckLine(i(), props.view().names).text}</Text>
                    </View>
                  </SettingsItem>
                )}
              </Each>
            </Fold>
          </>
        )}
      </If>
    </>
  );
}

/** The Discord bot token, stored as the team's shared key (backend/src/discord.ts reads it on the primary). */
const DISCORD_KEYS = [
  { name: "DISCORD_BOT_TOKEN", prefix: "", label: () => L("Bot token", "Bot 令牌"), hint: () => L("Bot → Reset Token, then copy it", "Bot 页 → Reset Token，然后复制") },
];
const DISCORD_STATE = (v: DiscordView | undefined, saved = false): { status: IndicatorStatus; label: string } => {
  switch (v?.state === "setup" && saved ? "connecting" : v?.state) {
    case "connected": return { status: "online", label: L("Connected", "已连接") };
    case "connecting": return { status: "waiting", label: L("Connecting…", "连接中…") };
    case "setup": return { status: "waiting", label: L("Waiting for the bot token", "等待填写 Bot 令牌") };
    case "error": return { status: "error", label: L("Can’t connect", "连接失败") };
    default: return { status: "idle", label: L("Off", "未开启") };
  }
};
/** Discord's state for the phone's settings index. */
const discordShort = (v: DiscordView | undefined) => v ? DISCORD_STATE(v).label : undefined;
const discordError = (code?: string) =>
  code === "token_rejected" ? L("Discord rejected the token. Reset it on the Bot page and paste it again.", "Discord 拒绝了令牌，请在 Bot 页重置后重新粘贴。")
  : code === "intents" ? L("Turn on Message Content Intent on the Bot page (step 2).", "请在 Bot 页开启 Message Content Intent（第 2 步）。")
  : code ?? "";
const DISCORD_LIMITS = [0, 10, 20, 50];
const DISCORD_PORTAL = "https://discord.com/developers/applications";

/** Settings → Discord: connect a bot of your own in four steps, pick the channels Zeno watches, and the reply rules.
 *  Like Settings → Slack, but Zeno speaks as its own bot to a community, not as the owner. */
function GithubSettings(props: { hub: Hub; settings: Settings; Wrap: (p: { title?: string; hint?: string; children: JSX.Element }) => JSX.Element }) {
  const { view, save } = props.settings;
  const draft = props.settings.drafts.repo;
  const reposOf = (v: SettingsView | null) => {
    const cur = (v?.current as Record<string, unknown> | undefined)?.github as { repos?: string[] } | undefined;
    const eff = v?.effective?.github;
    const list = Array.isArray(cur?.repos) ? cur!.repos : Array.isArray(eff?.repos) ? eff!.repos : [];
    return [...new Set(list.map((x) => String(x).trim().toLowerCase()).filter(Boolean))];
  };
  const currentRepos = () => reposOf(view());
  const mergeMethod = (): "squash" | "merge" | "rebase" => {
    const cur = (view()?.current as Record<string, unknown> | undefined)?.github as { default_merge_method?: string } | undefined;
    const eff = view()?.effective?.github?.default_merge_method;
    const m = cur?.default_merge_method ?? eff ?? "squash";
    return m === "merge" || m === "rebase" ? m : "squash";
  };
  /** Shows the list at once; a refused save puts the previous one back. */
  const setRepos = async (change: ListChange, said?: { text: string; undo?: () => void }) => {
    const before = currentRepos();
    props.hub.setPrRepos(change(before));
    const saved = await save((now) => ({ github: { repos: change(reposOf(now)) } }), said);
    props.hub.setPrRepos(saved ? currentRepos() : before);
    if (!saved) void props.hub.loadPrs(); // with the pull requests taken off with it
    return saved;
  };
  const addRepo = async () => {
    const typed = untracked(draft);
    const raw = typed.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
    const m = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/.exec(raw);
    if (!m) return;
    const slug = m[1].toLowerCase();
    draft.set("");
    if (await setRepos((now) => (now.includes(slug) ? now : [...now, slug]))) void props.hub.refreshPrs(true, slug);
    else if (!untracked(draft)) draft.set(typed);
  };
  const removeRepo = (slug: string) => takeOff(currentRepos, slug, async (change, said) => {
    const saved = await setRepos(change, said);
    if (saved && currentRepos().includes(slug)) void props.hub.refreshPrs(true, slug); // put back: with its pull requests
    return saved;
  });
  const Wrap = props.Wrap;
  return (
    <View style={{ gap: touch ? GROUP_GAP : 22 }}>
      <Wrap
        title={L("Repositories", "关联仓库")}
        hint={L("Only open PRs from these repositories are tracked and shown in the Pull Requests switcher (in this order).", "只看这些仓库里打开的 PR，并按这个顺序排在 PR 页的仓库菜单里。")}
      >
        <SettingsItem first style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <TextField
              testID="github-repo-input"
              value={draft()}
              onChange={draft.set}
              onSubmit={() => void addRepo()}
              placeholder="owner/repo"
            />
          </View>
          <Button testID="github-repo-add" size="sm" variant="secondary" label={L("Add", "添加")} disabled={!draft().trim()} onPress={() => void addRepo()} />
        </SettingsItem>
        <Each of={currentRepos()} key={(r) => r}>
          {(r) => (
            <SettingsItem style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontSize: textSize.note, fontFamily: MONO, color: colors.text }}>{r()}</Text>
              <IconButton testID={`github-repo-remove-${r()}`} icon="close" size="sm" label={L(`Remove ${r()}`, `移除 ${r()}`)} onPress={() => removeRepo(r())} />
            </SettingsItem>
          )}
        </Each>
      </Wrap>

      <Wrap title={L("Merging", "合并偏好")} hint={L("Default merge method used when merging approved PRs from Zeno.", "在 Zeno 中直接合并已通过 PR 时的默认合并方式。")}>
        <SettingsItem first style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ fontSize: controlFont, color: colors.text }}>{L("Default merge method", "默认合并方式")}</Text>
          <Segmented<"squash" | "merge" | "rebase">
            accessibilityLabel={L("Default merge method", "默认合并方式")}
            value={mergeMethod()}
            onChange={(m) => save({ github: { default_merge_method: m } })}
            options={[
              { value: "squash", label: "Squash" },
              { value: "merge", label: "Merge" },
              { value: "rebase", label: "Rebase" },
            ]}
          />
        </SettingsItem>
      </Wrap>
    </View>
  );
}

function DiscordSettings(props: { settings: Settings; Wrap: (p: { title?: string; hint?: string; children: JSX.Element }) => JSX.Element }) {
  const st = props.settings;
  const { view, save } = st;
  void st.loadSecrets();
  const W = props.Wrap;
  const dv = () => view()?.effective.discord;
  const has = (name: string) => (st.secrets() ?? []).find((k) => k.name === name);
  const saved = () => !!has("DISCORD_BOT_TOKEN");
  const d = st.secretDraft;
  const openKey = (name: string) => { d.name.set(name); d.value.set(""); d.note.set(""); d.editing.set(name); };
  const keywords = st.drafts.discordKeywords;
  const keywordsOf = (v: SettingsView | null) => v?.effective.discord?.rules.keywords ?? [];
  const saveKeywords = () => void saveList(keywords, (t) => t.split(/[,，\n]/).map((k) => k.trim()).filter(Boolean), (change) => save((now) => patches.discord({ keywords: change(keywordsOf(now)) })));
  const open = (url: string) => void openUrl(url).catch(() => st.error.set(L("Could not open the browser", "无法打开浏览器")));
  const invite = () => { const v = dv(); if (v?.app) open(discordInviteUrl(v.app, v.permissions)); };
  const watchedIn = (g: string) => dv()?.rules.guilds.find((x) => x.id === g)?.channels ?? [];
  const setChannel = (g: { id: string; name?: string }, c: string, on: boolean) => void save((now) => patches.discord({ guilds: toggleDiscordChannel(now.effective.discord?.rules.guilds ?? [], g, c, on) }));
  // the servers to show: the ones the bot is in (live), plus any saved one it no longer reports
  const servers = () => {
    const v = dv(); if (!v) return [];
    const live = v.guilds ?? [];
    return [...live, ...v.rules.guilds.filter((g) => !live.some((l) => l.id === g.id)).map((g) => ({ id: g.id, name: g.name ?? g.id, channels: [] as { id: string; name: string; forum?: boolean }[] }))];
  };
  const chName = (g: { channels: { id: string; name: string }[] }, id: string) => g.channels.find((c) => c.id === id)?.name ?? id;
  const steps = () => [
    { id: "create", title: L("1. Create an application and its bot", "1. 创建应用和 Bot"), hint: L("Developer Portal → New Application, then the Bot page", "Developer Portal → New Application，然后进入 Bot 页"), action: L("Open Portal", "打开 Portal"), run: () => open(DISCORD_PORTAL) },
    { id: "intent", title: L("2. Turn on Message Content Intent", "2. 开启 Message Content Intent"), hint: L("Bot page → Privileged Gateway Intents. Without it Zeno cannot read questions", "Bot 页 → Privileged Gateway Intents，不开就读不到消息内容"), action: L("Open Portal", "打开 Portal"), run: () => open(DISCORD_PORTAL) },
  ];
  return (
    <If when={dv()} else={<W><Text style={{ padding: 14, fontSize: textSize.note, color: colors.faint }}>{view() ? L("The primary computer runs an older Zeno: update it to use Discord.", "主机的 Zeno 版本较旧，更新后才能使用 Discord。") : L("Loading…", "读取中…")}</Text></W>}>
      {(v) => (
        <>
          <W hint={L(
            "Zeno joins your community servers as a bot. It reads the channels you pick, answers technical questions with a cited source, and sends you a daily digest of topics, feedback, open questions and likely bugs. No AI runs while the channels are quiet.",
            "Zeno 以 Bot 身份加入你的社区服务器，只读取你选定的频道：技术问题附上出处直接解答，每天给你一份汇总，包括讨论话题、反馈、未回答的问题和可能的 Bug。频道没有新消息时不运行 AI。",
          )}>
            <SettingsItem first testID="discord-status" style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                  <Indicator status={DISCORD_STATE(v(), saved()).status} />
                  <Text testID="discord-state" style={{ fontSize: controlFont, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{DISCORD_STATE(v(), saved()).label}</Text>
                </View>
                <If when={v().state === "connected" && v().bot}>
                  <Text testID="discord-account" style={{ fontSize: textSize.small, color: colors.faint, numberOfLines: 1 }}>{`@${v().bot}${L(", ", "，")}${L(`${(v().guilds ?? []).length} ${(v().guilds ?? []).length === 1 ? "server" : "servers"}`, `${(v().guilds ?? []).length} 个服务器`)}`}</Text>
                </If>
                <Text style={{ fontSize: textSize.small, color: v().state === "error" ? colors.danger : colors.faint, numberOfLines: 2 }}>
                  {v().state === "connected" ? L(`Today: ${v().received} messages, ${v().replied} answered`, `今天 ${v().received} 条消息，解答 ${v().replied} 条`)
                    : v().state === "error" ? discordError(v().error)
                    : v().state === "setup" && saved() ? L("Token saved. The primary computer connects within a minute or two", "令牌已保存，主机一两分钟内连上")
                    : v().state === "setup" ? L("Finish steps 1–4 below", "完成下方第 1–4 步")
                    : L("Turn it on, then connect your bot below", "开启后，在下方连接你的 Bot")}
                </Text>
              </View>
              <Switch testID="discord-enabled" label={L("Watch Discord", "关注 Discord")} checked={v().rules.enabled} onChange={(on) => void save(patches.discord({ enabled: on }))} />
            </SettingsItem>
            <WatchAgentRow id="discord" settings={st} order={v().rules.cli} save={(change) => save((now) => patches.discord({ cli: change(now.effective.discord?.rules.cli ?? []) }))}
              hint={L("For answers and the daily digest", "用于解答和每日汇总")} />
          </W>
          <W title={L("Connect your bot", "连接 Bot")} hint={L(
            "A bot of your own, in the servers you invite it to. It only asks for View Channels, Read Message History, Send Messages and Send Messages in Threads. The token is sealed and stays with your computers; Zeno never shows it again.",
            "在你自己的开发者账号下建一个 Bot，只加入你邀请它的服务器。权限只要查看频道、读取消息历史、发送消息和在子区发送消息。令牌加密保存，只给你的电脑使用，保存后不再显示。",
          )}>
            <Each of={steps()} key={(s) => s.id}>
              {(s, i) => (
                <SettingsItem first={i() === 0} testID={`discord-step-${s().id}`} onPress={s().run} style={{ flexDirection: "row", alignItems: "center" }}>
                  <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                    <Text style={{ fontSize: controlFont, color: colors.text, numberOfLines: 1 }}>{s().title}</Text>
                    <Text style={{ fontSize: textSize.small, color: colors.faint, numberOfLines: 2 }}>{s().hint}</Text>
                  </View>
                  <Button label={s().action} size="sm" variant="secondary" onPress={s().run} testID={`discord-step-${s().id}-open`} />
                </SettingsItem>
              )}
            </Each>
            <SettingsItem testID="discord-key-DISCORD_BOT_TOKEN" onPress={() => openKey("DISCORD_BOT_TOKEN")} style={{ flexDirection: "row", alignItems: "center" }}>
              <View accessibilityLabel={L("Bot token", "Bot 令牌")} style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text style={{ fontSize: controlFont, color: colors.text, numberOfLines: 1 }}>{L("3. Bot token", "3. Bot 令牌")}</Text>
                <Text style={{ fontSize: textSize.small, color: colors.faint, numberOfLines: 2 }}>{has("DISCORD_BOT_TOKEN") ? L(`Set ${dayLabel(dayKey(has("DISCORD_BOT_TOKEN")!.updated))}`, `${dayLabel(dayKey(has("DISCORD_BOT_TOKEN")!.updated))}设置`) : DISCORD_KEYS[0]!.hint()}</Text>
              </View>
              <If when={has("DISCORD_BOT_TOKEN")} else={<Button label={L("Paste", "粘贴")} size="sm" variant="secondary" onPress={() => openKey("DISCORD_BOT_TOKEN")} testID="discord-key-set" />}>
                <SetSecretMark />
              </If>
            </SettingsItem>
            <SettingsItem testID="discord-step-invite" onPress={invite} style={{ flexDirection: "row", alignItems: "center" }}>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text style={{ fontSize: controlFont, color: colors.text, numberOfLines: 1 }}>{L("4. Invite the bot to your servers", "4. 邀请 Bot 加入服务器")}</Text>
                <Text style={{ fontSize: textSize.small, color: colors.faint, numberOfLines: 2 }}>{v().app ? L("Opens Discord with the minimum permissions filled in: pick a server, then Authorize", "打开 Discord，最小权限已填好：选择服务器，点 Authorize") : L("Available once the bot is connected", "Bot 连上之后可用")}</Text>
              </View>
              <Button label={L("Invite", "邀请")} size="sm" variant="secondary" disabled={!v().app} onPress={invite} testID="discord-invite" />
            </SettingsItem>
            <SecretEditor settings={st} />
          </W>
          <W title={L("Channels Zeno watches", "关注的频道")} hint={L(
            "Messages in these channels, their threads and forum posts reach Zeno. Pick help, questions and feedback channels; leave out chatter.",
            "这些频道及其子区、论坛帖子里的消息会交给 Zeno。建议选帮助、提问、反馈类频道，闲聊频道不要选。",
          )}>
            <If when={servers().length} else={<SettingsItem first testID="discord-no-servers"><Text style={{ fontSize: textSize.note, color: colors.faint }}>{L("No servers yet. Connect the bot and invite it (step 4); its servers show up here.", "还没有服务器。连上 Bot 并邀请它（第 4 步）后，服务器会出现在这里。")}</Text></SettingsItem>}>
              <Each of={servers()} key={(g) => g.id}>
                {(g, gi) => (
                  <>
                    <SettingsItem first={gi() === 0} testID={`discord-guild-${g().id}`} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                      <Icon name="layers" size={16} tint={colors.muted} />
                      <Text style={{ flex: 1, minWidth: 0, fontSize: controlFont, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{g().name}</Text>
                      <Dropdown
                        testID={`discord-add-${g().id}`}
                        label={L("Watch", "关注")}
                        value={L("Add channel", "添加频道")}
                        options={g().channels.filter((c) => !watchedIn(g().id).includes(c.id)).map((c) => ({ id: c.id, label: `${c.forum ? "▤ " : "#"}${c.name}`, testID: `discord-add-${c.id}` }))}
                        selected=""
                        onPick={(id) => setChannel(g(), id, true)}
                      />
                    </SettingsItem>
                    <Each of={watchedIn(g().id)} key={(c) => c}>
                      {(c) => (
                        <SettingsItem testID={`discord-channel-${c()}`} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 40 }}>
                          <Text style={{ flex: 1, minWidth: 0, fontSize: controlFont, color: colors.text, numberOfLines: 1 }}>{`#${chName(g(), c())}`}</Text>
                          <IconButton testID={`discord-channel-remove-${c()}`} icon="close" label={L(`Stop watching #${chName(g(), c())}`, `不再关注 #${chName(g(), c())}`)} size="sm" onPress={() => setChannel(g(), c(), false)} />
                        </SettingsItem>
                      )}
                    </Each>
                  </>
                )}
              </Each>
            </If>
          </W>
          <W title={L("Answers", "解答")} hint={L(
            "Zeno answers only technical questions, with a link to the docs, issue or code it checked, once per message, never to bots. It never talks about the roadmap, release dates, promises, business or people; those go to your daily digest. These rules are enforced in code.",
            "Zeno 只解答技术问题，并附上它查过的文档、issue 或代码链接；每条消息最多答一次，不回复 Bot。路线图、发布时间、承诺、商务和人事一律不答，留在每日汇总里给你。这些规则由程序强制执行。",
          )}>
            <SettingsItem first testID="discord-limit" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text style={{ fontSize: controlFont, color: colors.text, numberOfLines: 1 }}>{L("Answers per day", "每天解答上限")}</Text>
                <Text style={{ fontSize: textSize.small, color: colors.faint, numberOfLines: 2 }}>{L("Past the limit, questions wait for the digest", "超过上限后，问题留到每日汇总")}</Text>
              </View>
              <Dropdown
                testID="discord-limit-menu"
                label={L("Up to", "上限")}
                value={v().rules.daily_limit === 0 ? L("Never, digest only", "不解答，只汇总") : L(`${v().rules.daily_limit} answers`, `${v().rules.daily_limit} 条`)}
                options={DISCORD_LIMITS.map((n) => ({ id: String(n), label: n === 0 ? L("Never, digest only", "不解答，只汇总") : L(`${n} answers`, `${n} 条`), testID: `discord-limit-${n}` }))}
                selected={String(v().rules.daily_limit)}
                onPick={(id) => void save(patches.discord({ daily_limit: Number(id) }))}
              />
            </SettingsItem>
            <SignatureEditor testID="discord-signature" saveID="discord-save" settings={st} draft={st.drafts.discordSignature} saved={() => v().rules.signature} shared={() => st.view()?.effective.signature?.text ?? ""}
              sample={L("Yes: call `setTitle` on the window.", "可以，在窗口上调用 `setTitle`。")} by={() => ({ zeno: "Zeno", owner: st.view()?.effective.language === "en" ? "the maintainers" : "维护者", agent: "" })}
              save={(text) => save(patches.discord({ signature: text }))} hint={L("Always under an answer, so that people know it comes from an AI.", "始终附在解答下面，让社区知道回答来自 AI。")} />
            <View style={{ gap: 12, paddingHorizontal: 14, paddingVertical: 12 }}>
              <Field
                label={L("Follow only messages containing", "只跟进包含这些关键词的消息")}
                value={keywords.text() ?? keywordsOf(view()).join(", ")}
                onChange={(t) => typeList(keywords, t, keywordsOf(view()))}
                onSubmit={saveKeywords}
                placeholder={L("Empty: every message", "留空：所有消息")}
                hint={L("Comma-separated, case-insensitive; mentions count as @name. Other messages are dropped before any AI reads them.", "用逗号分隔，不分大小写；@ 提及按 @名字 匹配。其余消息直接丢弃，不交给 AI 读取。")}
                testID="discord-keywords"
              />
              <If when={keywords.text() !== undefined}>
                <DraftActions testID="discord-keywords" saveID="discord-keywords-save" busy={st.saving() > 0} onSave={saveKeywords} onDiscard={() => keywords.text.set(undefined)} />
              </If>
            </View>
          </W>
        </>
      )}
    </If>
  );
}

/** Settings → Slack: turn it on, connect the workspace in three steps, and set what Zeno may answer by itself.
 *  `Wrap` is the page's section (Group on wide pages, Section on phones). */
function SlackSettings(props: { hub: Hub; settings: Settings; Wrap: (p: { title?: string; hint?: string; children: JSX.Element }) => JSX.Element }) {
  const st = props.settings;
  const { view, save } = st;
  void st.loadSecrets();
  const W = props.Wrap;
  const sv = () => view()?.effective.slack;
  const rules = () => sv()?.rules;
  const setChannels = (change: ListChange, said?: { text: string; undo?: () => void }) => save((now) => patches.slack({ channels: change(now.effective.slack?.rules.channels ?? []) }), said);
  const has = (name: string) => (st.secrets() ?? []).find((k) => k.name === name);
  const saved = () => SLACK_KEYS.every((k) => has(k.name));
  const d = st.secretDraft;
  const openKey = (name: string) => { d.name.set(name); d.value.set(""); d.note.set(""); d.editing.set(name); };
  const create = () => { const m = sv()?.manifest; if (m) void openUrl(slackCreateUrl(m)).catch(() => st.error.set(L("Could not open the browser", "无法打开浏览器"))); };
  return (
    <If when={sv()} else={<W><Text style={{ padding: 14, fontSize: textSize.note, color: colors.faint }}>{view() ? L("The primary computer runs an older Zeno: update it to use Slack.", "主机的 Zeno 版本较旧，更新后才能使用 Slack。") : L("Loading…", "读取中…")}</Text></W>}>
      {(v) => (
        <>
          <W hint={L(
            "Zeno watches your DMs, @mentions and threads you replied in. It answers facts it can check by itself and brings everything else to you as a decision with a drafted reply. No AI runs while Slack is quiet.",
            "Zeno 关注你的私信、@你的消息和你回复过的讨论串。能查证的事实它直接代答，其余的整理成卡片，附上建议回复交给你选。Slack 没有新消息时不运行 AI。",
          )}>
            <SettingsItem first testID="slack-status" style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                  <Indicator status={SLACK_STATE(v(), saved()).status} />
                  <Text testID="slack-state" style={{ fontSize: controlFont, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{SLACK_STATE(v(), saved()).label}</Text>
                </View>
                {/* Connected: who on one line (the handle first, a long workspace name truncates), today's count on the next, so neither wraps mid-phrase. */}
                <If when={v().state === "connected"}>
                  <Text testID="slack-account" style={{ fontSize: textSize.small, color: colors.faint, numberOfLines: 1 }}>{`@${v().user}${L(", ", "，")}${v().team}`}</Text>
                </If>
                <Text style={{ fontSize: textSize.small, color: v().state === "error" ? colors.danger : colors.faint, numberOfLines: 2 }}>
                  {v().state === "connected" ? L(`Today: ${v().received} messages, ${v().replied} answered`, `今天 ${v().received} 条消息，代答 ${v().replied} 条`)
                    : v().state === "error" ? slackError(v().error)
                    : v().state === "setup" && saved() ? L("Tokens saved. The primary computer connects within a minute or two", "令牌已保存，主机一两分钟内连上")
                    : v().state === "setup" ? L("Finish steps 1–3 below", "完成下方第 1–3 步")
                    : L("Turn it on, then connect your workspace below", "开启后，在下方连接你的工作区")}
                </Text>
              </View>
              <Switch testID="slack-enabled" label={L("Watch Slack", "关注 Slack")} checked={v().rules.enabled} onChange={(on) => void save(patches.slack({ enabled: on }))} />
            </SettingsItem>
            <WatchAgentRow id="slack" settings={st} order={v().rules.cli} save={(change) => save((now) => patches.slack({ cli: change(now.effective.slack?.rules.cli ?? []) }))}
              hint={L("Handles your Slack messages", "处理 Slack 消息和代答")} />
            <If when={v().rules.enabled}>
              <SlackCheckRows hub={props.hub} view={v} reload={st.load} />
            </If>
          </W>
          <W title={L("Connect your workspace", "连接工作区")} hint={L(
            "A Slack app of your own, created from Zeno's template. It reads and replies as you and only sees conversations you are in. The tokens are sealed and stay with your computers; Zeno never shows them again.",
            "用 Zeno 的模板在你的工作区创建一个专属 Slack App，以你的身份读消息和回复，只能看到你所在的对话。令牌加密保存，只给你的电脑使用，保存后不再显示。",
          )}>
            <SettingsItem first testID="slack-step-create" onPress={create} style={{ flexDirection: "row", alignItems: "center" }}>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text style={{ fontSize: controlFont, color: colors.text, numberOfLines: 1 }}>{L("1. Create the Slack app", "1. 创建 Slack App")}</Text>
                <Text style={{ fontSize: textSize.small, color: colors.faint, numberOfLines: 2 }}>{L("Opens Slack with everything filled in: pick your workspace, then Create", "打开 Slack，配置已填好：选择工作区，点 Create")}</Text>
              </View>
              <Button label={L("Open Slack", "打开 Slack")} size="sm" variant="secondary" onPress={create} testID="slack-create" />
            </SettingsItem>
            <Each of={SLACK_KEYS} key={(k) => k.name}>
              {(k, i) => (
                <SettingsItem testID={`slack-key-${k().name}`} onPress={() => openKey(k().name)} style={{ flexDirection: "row", alignItems: "center" }}>
                  <View accessibilityLabel={k().label()} style={{ flex: 1, minWidth: 0, gap: 3 }}>
                    <Text style={{ fontSize: controlFont, color: colors.text, numberOfLines: 1 }}>{`${i() + 2}. ${k().label()}`}</Text>
                    <Text style={{ fontSize: textSize.small, color: colors.faint, numberOfLines: 2 }}>{has(k().name) ? L(`Set ${dayLabel(dayKey(has(k().name)!.updated))}`, `${dayLabel(dayKey(has(k().name)!.updated))}设置`) : k().hint()}</Text>
                  </View>
                  <If when={has(k().name)} else={<Button label={L("Paste", "粘贴")} size="sm" variant="secondary" onPress={() => openKey(k().name)} testID={`slack-key-set-${k().name}`} />}>
                    <SetSecretMark />
                  </If>
                </SettingsItem>
              )}
            </Each>
            <SecretEditor settings={st} />
          </W>
          <W title={L("Automatic replies", "自动代答")} hint={L(
            "Zeno answers by itself only with facts it checked or decisions you already made, never agreeing, promising, naming dates or money for you, once per thread, and not after you replied. These rules are enforced in code. Everything else waits for you.",
            "只有查证过的事实或你以前的决定才会代答；不替你同意、承诺，不提日期和金额；每个讨论串最多一次，你回复过就不再代答。这些规则由程序强制执行，其余一律等你决定。",
          )}>
            <SettingsItem first testID="slack-limit" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text style={{ fontSize: controlFont, color: colors.text, numberOfLines: 1 }}>{L("Replies per day", "每天代答上限")}</Text>
                <Text style={{ fontSize: textSize.small, color: colors.faint, numberOfLines: 2 }}>{L("Past the limit, every message waits for you", "超过上限后，消息都等你处理")}</Text>
              </View>
              <Dropdown
                testID="slack-limit-menu"
                label={L("Up to", "上限")}
                value={slackLimitLabel(v().rules.daily_limit)}
                options={SLACK_LIMITS.map((n) => ({ id: String(n), label: slackLimitLabel(n), testID: `slack-limit-${n}` }))}
                selected={String(v().rules.daily_limit)}
                onPick={(id) => void save(patches.slack({ daily_limit: Number(id) }))}
              />
            </SettingsItem>
          </W>
          <W title={L("Where it may answer", "允许代答的地方")} hint={L(
            "DMs are always allowed. Add the channels where Zeno may also answer for you; anywhere else it only brings you a decision.",
            "私信始终允许。再添加允许 Zeno 代答的频道；其他地方只整理成卡片交给你。",
          )}>
            <SlackChannelRows channels={v().rules.channels} names={v().names} save={setChannels}
              onRemove={(c) => takeOff(() => view()?.effective.slack?.rules.channels ?? [], c, setChannels)} />
          </W>
          <W title={L("Signature", "尾部标注")}>
            <SignatureEditor testID="slack-signature" saveID="slack-save" settings={st} draft={st.drafts.slackSignature} saved={() => v().rules.signature} shared={() => st.view()?.effective.signature?.text ?? ""}
              sample={L("Thanks, the fix is in #477.", "谢谢，已在 #477 修复。")} by={() => ({ zeno: "Zeno", owner: `@${v().user || L("you", "你")}` })}
              save={(text) => save(patches.slack({ signature: text }))} hint={L("In grey under every reply Zeno sends for you.", "以灰色小字附在 Zeno 代你发出的每条回复下面。")} />
          </W>
        </>
      )}
    </If>
  );
}

const MEDIA_HINT = () => L("How long images and files in the chat are kept. They’re deleted when they expire.", "聊天里的图片和文件保存多久，过期后自动删除。");

/** How long images are kept: 7, 14, 30 or 90 days. */
function MediaDaysChoices(props: { settings: Settings }) {
  const { view, save } = props.settings;
  return (
    <Choices
      label={L("File retention", "文件保留")}
      choices={MEDIA_DAYS.map((d) => ({ id: String(d), label: L(`${d} days`, `${d} 天`), testID: `media-days-${d}` }))}
      selected={view() ? String(mediaDaysOf(view())) : null}
      onPick={(id) => save(patches.mediaDays(Number(id)))}
    />
  );
}

type Choice = { id: string; label: string; detail?: string; testID: string };

/** Pick one of a few: a radio set of rows, the chosen one checked. */
const Choices = SettingsChoices;

/**
 * The grouped pages of phones, as the system's Settings: cards one step above the page in both appearances. Both colors
 * come from the theme, so a palette change moves the page, its header and its cards together.
 */
const groupedPage = () => (!touch || isDark() ? colors.background : token("muted"));
const groupedCard = () => (isDark() ? colors.surface : colors.field);
/** The routes drawn by `Grouped`, whose header takes the same color as the page under it. */
const isGrouped = (r: Route) => touch && !(r.name === "team" && isWide()) && ["team", "settings", "notify", "member", "routine", "rules"].includes(r.name);
const pageColor = (r: Route) => (isGrouped(r) ? groupedPage() : colors.background);

/** The column of sections on a grouped page, narrower than a page's text. */
const GROUPED_COLUMN = 640;
/** Between two groups of a grouped page. */
const GROUP_GAP = 24;

/** A page of sections on the grouped background. */
function Grouped(props: { testID?: string; settings?: Settings; children: JSX.Element }) {
  return (
    <View testID="grouped-page" style={{ flex: 1, backgroundColor: groupedPage() }}>
      <If when={props.settings}>
        <SaveNote settings={props.settings!} />
        <SettingsLoadError settings={props.settings!} style={{ paddingHorizontal: 32, paddingVertical: 8 }} />
      </If>
      <Scroll testID={props.testID} fadingEdgeLength={LIST_FADE} style={{ flex: 1 }}>
        <View style={{ width: "100%", maxWidth: GROUPED_COLUMN, alignSelf: "center", gap: GROUP_GAP, paddingTop: 16, paddingBottom: footRoom(32) }}>{props.children}</View>
      </Scroll>
    </View>
  );
}

function SaveNote(props: { settings: Settings }) {
  return (
    <If when={props.settings.error()}>
      <Text testID="settings-note" style={{ paddingHorizontal: 32, paddingVertical: 8, fontSize: textSize.note, color: props.settings.error() ? colors.danger : colors.up }}>
        {props.settings.error()}
      </Text>
    </If>
  );
}

/** This device and its browser, as the page names them ("iPhone, Safari"), with the punctuation of the language in use. */
const deviceName = (push: Push) => push.info()?.device?.replace(/[,，] ?/, L(", ", "，")) ?? L("This device", "本设备");

const routineValue = (r: Routine, offset?: number) => (r.enabled ? scheduleLabel(r.every, offset) : L("Off", "已关闭"));

/** The pages the phone's settings index pushes: the wide page's tabs, plus 通用 (appearance and language). */
type PhoneSection = SettingsTab | "general";
const phoneSectionTitle = (s: PhoneSection) => s === "general" ? L("Appearance & language", "外观与语言") : SETTINGS_TABS().find((t) => t[0] === s)?.[1] ?? s;
const phoneSectionIcon = (s: PhoneSection): IconName => s === "general" ? "globe" : SETTINGS_TABS().find((t) => t[0] === s)?.[2] ?? "settings";

/**
 * 设置 on a phone: an index in the style of the system's Settings, one row per section. Each row pushes the section's
 * page on the navigation stack (notifications and memory push their own pages directly).
 */
function PhoneSettings(props: { hub: Hub; push: Push; settings: Settings; /** On screen, and not the tab beside the one that is. */ on: () => boolean; onOpen: (r: Route) => void; onDisconnect: () => void }) {
  const { view } = props.settings;
  const on = computed(() => props.on());
  effect(() => { if (on()) untracked(props.settings.load); });
  const notify = notifyModel(props.push, view, props.settings.save);
  const eff = () => view()?.effective;
  const row = (s: PhoneSection, first: boolean, value?: () => string | undefined) => (
    <SetRow
      first={first}
      leading={<SettingsTile icon={phoneSectionIcon(s)} size={30} />}
      inset={57}
      label={phoneSectionTitle(s)}
      value={value?.()}
      chevron
      onPress={() => props.onOpen(s === "notify" ? { name: "notify" } : s === "rules" ? { name: "rules" } : { name: "settings", section: s })}
      testID={s === "notify" ? "settings-notify" : s === "rules" ? "settings-rules" : `settings-section-${s}`}
    />
  );
  const routinesOn = () => (eff()?.routines ?? []).filter((r) => r.enabled).length;
  return (
    <Grouped testID="phone-settings" settings={props.settings}>
      <Section>
        {/* As the system's Settings opens with the account: who is signed in, and how the server is connected. */}
        <View
          role="button"
          testID="settings-section-account"
          accessibilityLabel={[phoneSectionTitle("account"), accountTitleOf(props.hub), connLabel(props.hub.conn())].join(L(", ", "，"))}
          onPress={() => props.onOpen({ name: "settings", section: "account" })}
          class="active:bg-raised"
          style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingLeft: 16, paddingRight: 14, paddingVertical: 12 }}
        >
          <Mark size={52} />
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            {/* A long email is set smaller rather than cut: 158 is what the row holds beside it, 0.6 a letter's width at most. */}
            <Text testID="settings-account" style={{ fontSize: Math.max(12, Math.min(17, Math.floor((windowSize().width - 158) / (0.6 * accountTitleOf(props.hub).length)))), fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{accountTitleOf(props.hub)}</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Indicator status={connStatus(props.hub.conn())} />
              <Text testID="settings-conn" style={{ flexShrink: 1, minWidth: 0, fontSize: textSize.note, color: colors.muted, numberOfLines: 1 }}>{connLabel(props.hub.conn())}</Text>
            </View>
          </View>
          <Icon name="chevron" size={16} tint={colors.faint} />
        </View>
      </Section>
      <Section>
        {row("notify", true, notify.short)}
        {row("general", false, () => LANGS.find((l) => l.id === lang())?.label)}
      </Section>
      <Section title={L("Team", "团队")}>
        {row("members", true, () => eff() ? String(eff()!.agents.length) : undefined)}
        {row("routines", false, () => eff() ? L(`${routinesOn()} on`, `${routinesOn()} 个开启`) : undefined)}
        {row("parallel", false, () => eff() ? L(`${eff()!.max_parallel ?? 2} at once`, `同时 ${eff()!.max_parallel ?? 2} 个`) : undefined)}
      </Section>
      <Section title={L("Tools", "工具")}>
        {row("commands", true)}
        {row("mcp", false)}
        {row("claude", false)}
        {row("slack", false, () => slackShort(eff()?.slack))}
        {row("discord", false, () => discordShort(eff()?.discord))}
        {row("github", false, () => { const n = eff()?.github?.repos?.length; return n ? String(n) : undefined; })}
      </Section>
      <Section title={L("System", "系统")}>
        {row("storage", true, () => view() ? L(`${mediaDaysOf(view())} days`, `${mediaDaysOf(view())} 天`) : undefined)}
        {row("version", false)}
        {row("rules", false)}
        {row("licenses", false)}
      </Section>
    </Grouped>
  );
}

/** One section of 设置 on a phone, pushed from the index. */
function PhoneSettingsSection(props: { section: PhoneSection; hub: Hub; push: Push; settings: Settings; onOpen: (r: Route) => void; onDisconnect: () => void }) {
  const { view, save } = props.settings;
  props.settings.load();
  const eff = () => view()?.effective;
  const is = (s: PhoneSection) => props.section === s;
  const adding = signal<"member" | "routine" | null>(null);
  const loading = () => <If when={!props.settings.loadError()}><View style={{ paddingHorizontal: 16 }}><Skeleton testID="settings-reading" label={L("Loading", "正在读取")} boxed rows={5} /></View></If>;
  return (
    <Grouped testID={`phone-settings-${props.section}`} settings={props.settings}>
      <If when={is("general")}>
        <Section title={L("Appearance", "外观")}>
          <View style={{ paddingHorizontal: 16, paddingVertical: 12 }}><AppearanceSegments testID="settings-appearance" /></View>
        </Section>
        <Section title={L("Language", "语言")}>
          <LangChoices />
        </Section>
      </If>
      <If when={is("members") || is("routines") || is("parallel")}>
        <If when={eff()} else={loading()}>
          {(e) => (
            <View style={{ gap: GROUP_GAP }}>
              <If when={is("members")}>
                <Section hint={L("Open one to choose which AI it runs on, how hard it thinks, and how big a decision it brings to you.", "点开可以设置它用哪个 AI、思考多深、多大的事要先问你。")}>
                  <Each of={memberIds(view()!)} key={(id) => id}>
                    {(id, i) => (
                      <SetRow
                        first={i() === 0}
                        label={memberName(id())}
                        detail={memberSummary(view()!, id())}
                        chevron
                        onPress={() => props.onOpen({ name: "member", id: id() })}
                        testID={`member-${id()}`}
                      />
                    )}
                  </Each>
                  <If when={canEditTeam(props.settings)}><AddRow label={L("Add a member", "添加成员")} onPress={() => adding.set("member")} testID="member-add" /></If>
                </Section>
              </If>
              <If when={is("routines")}>
                <Section hint={ROUTINES_HINT()}>
                  <Each of={e().routines} key={(r) => r.name}>
                    {(r, i) => (
                      <SetRow
                        first={i() === 0}
                        label={r().title ?? r().name}
                        detail={routineMember(r())}
                        value={routineValue(r(), e().utc_offset)}
                        below={<RoutineTimes routine={r()} />}
                        accessibilityLabel={[r().title ?? r().name, routineValue(r(), e().utc_offset), ...routineTimes(r())].filter(Boolean).join("，")}
                        chevron
                        onPress={() => props.onOpen({ name: "routine", routine: r().name })}
                        testID={`routine-row-${r().name}`}
                      />
                    )}
                  </Each>
                  <If when={canEditTeam(props.settings)}><AddRow first={!e().routines.length} label={L("Add a routine", "添加例行任务")} onPress={() => adding.set("routine")} testID="routine-add" /></If>
                </Section>
              </If>
              <MemberEditor settings={props.settings} id={adding() === "member" ? "" : null} onClose={() => adding.set(null)} />
              <RoutineEditor settings={props.settings} name={adding() === "routine" ? "" : null} onClose={() => adding.set(null)} />
              <If when={is("parallel")}>
                <WorkSettings settings={props.settings} Wrap={Section} />
                <Section hint={L("Tasks each computer runs at once, 1 to 32.", "每台电脑同时运行的任务数，1 到 32。")}>
                  <SetRow
                    first
                    label={L("At once", "同时运行")}
                    trailing={<ParallelInput value={e().max_parallel ?? 2} onChange={(value) => save(patches.maxParallel(value))} />}
                  />
                </Section>
                <If when={(e().hosts ?? []).length > 0}>
                  <Section title={L("Computer tags", "电脑标签")} hint={TAGS_HINT()}>
                    <HostTagRows hosts={e().hosts ?? []} settings={props.settings} />
                  </Section>
                  <Section title={L("Computer priority", "电脑优先级")} hint={PRIORITY_HINT()}>
                    <HostPriorityRows hosts={e().hosts ?? []} settings={props.settings} row={(host, i, input, primary) => <SetRow first={i === 0} label={host} badge={primary ? <PrimaryBadge host={host} /> : undefined} trailing={input} />} />
                  </Section>
                </If>
              </If>
            </View>
          )}
        </If>
      </If>
      <If when={is("commands")}>
        <Section hint={L("Type / in the message box to use one. Built-in commands perform an action; ones you add send a message to the team.", "在输入框里输入 / 选用。内置指令执行操作，你添加的指令把一段话发给团队。")}>
          <CommandRows settings={props.settings} />
        </Section>
      </If>
      <If when={is("mcp")}>
        <Section title={L("MCP servers", "MCP 服务")} hint={MCP_HINT()}>
          <McpRows settings={props.settings} />
        </Section>
        <Section title={L("Keys", "密钥")} hint={SECRETS_HINT()}>
          <SecretRows settings={props.settings} />
        </Section>
      </If>
      <If when={is("claude")}>
        <Section hint={ACCOUNTS_HINT()}>
          <AccountRows settings={props.settings} />
        </Section>
      </If>
      <If when={is("slack")}>
        <SlackSettings hub={props.hub} settings={props.settings} Wrap={Section} />
      </If>
      <If when={is("discord")}>
        <DiscordSettings settings={props.settings} Wrap={Section} />
      </If>
      <If when={is("github")}>
        <GithubSettings hub={props.hub} settings={props.settings} Wrap={Section} />
      </If>
      <If when={is("storage")}>
        <Section title={L("File retention", "文件保留")} hint={MEDIA_HINT()}>
          <MediaDaysChoices settings={props.settings} />
        </Section>
      </If>
      <If when={is("version")}>
        <Section hint={L("The code each computer runs. Updating makes every computer pull the latest code, and the primary also redeploys the server.", "每台电脑运行的代码。更新会让所有电脑拉取最新代码，主机同时重新发布线上。")}>
          <VersionRows hub={props.hub} onMachine={(host) => props.onOpen({ name: "host", host })} />
        </Section>
        <CareSettings settings={props.settings} Wrap={Section} />
      </If>
      <If when={is("licenses")}>
        <Section hint={LICENSES_HINT()}>
          <LicenseRows />
        </Section>
      </If>
      <If when={is("account")}>
        <Section hint={L("You stay signed in on this device and reconnect automatically next time.", "登录状态保存在这台设备上，下次打开自动连接。")}>
          <SetRow
            first
            leading={<Indicator status={props.hub.conn() === "live" ? "online" : props.hub.conn() === "unauthorized" || props.hub.conn() === "blocked" ? "error" : "waiting"} />}
            label={accountTitleOf(props.hub)}
            testID="account-email"
          />
          <AddressRow url={props.hub.cfg.url} />
          <SetRow label={demoLabel(props.hub.cfg)} onPress={() => void toggleDemo(props.hub.cfg, { keepSettingsTab: "account", onNeedLogin: props.onDisconnect })} testID="switch-demo" />
        </Section>
        <Section title={L("Add a device", "添加设备")} hint={PAIR_HINT()}>
          <PairDevice hub={props.hub} />
        </Section>
        <Section title={L("IP allow-list", "IP 白名单")} hint={ALLOW_HINT()}>
          <AllowIpRows hub={props.hub} settings={props.settings} />
        </Section>
        <Section title={L("Privacy", "隐私")} hint={PRIVATE_HINT()}>
          <SetRow first label={PRIVATE_LABEL()} trailing={<PrivateSwitch />} />
        </Section>
        <Section>
          <SetRow first label={L("Sign out", "退出登录")} tone="danger" onPress={() => void confirmSignOut(props.onDisconnect)} testID="logout" />
        </Section>
      </If>
    </Grouped>
  );
}

/** 通知 on a phone: this device, what is pushed, and the quiet hours. */
function PhoneNotify(props: { push: Push; settings: Settings }) {
  const push = props.push;
  const { view, save } = props.settings;
  const notify = notifyModel(push, view, save);
  return (
    <Grouped testID="phone-notify" settings={props.settings}>
      <Section title={L("This device", "本设备")} hint={L("When on, important messages are pushed to this device.", "开启后，重要消息会推送到这台设备。")}>
        <SetRow first label={deviceName(push)} trailing={<Text testID="push-state" style={{ fontSize: textSize.body, color: colors.muted }}>{notify.short()}</Text>} />
        <If
          when={push.info()?.subscribed}
          else={<SetRow label={L("Turn on notifications", "开启通知")} tone="accent" disabled={!push.canAsk() || push.busy()} onPress={push.enable} testID="push-enable" />}
        >
          <SetRow label={L("Send test notification", "发送测试通知")} tone="accent" disabled={push.busy()} onPress={push.test} testID="push-test" />
          <SetRow label={L("Turn off on this device", "关闭本设备通知")} tone="danger" onPress={push.disable} testID="push-disable" />
        </If>
      </Section>
      <If when={push.note()}>
        <Text testID="push-note" style={{ marginTop: -20, paddingHorizontal: 32, fontSize: textSize.note, color: colors.danger }}>{push.note()}</Text>
      </If>
      <If when={push.needsHomeScreen()}>
        <Section title={L("Turn on notifications on iPhone", "在 iPhone 上开启通知")}>
          <View style={{ padding: 16 }}>
            <Steps steps={[L("In Safari, tap the Share button at the bottom", "在 Safari 里点底部的「分享」按钮"), L("Choose “Add to Home Screen”, then tap “Add”", "选「添加到主屏幕」，再点「添加」"), L("Open Zeno from the Home Screen, sign in, and tap “Turn on notifications” here", "从主屏幕打开 Zeno，登录后回到这里点「开启通知」")]} />
          </View>
        </Section>
      </If>
      <If when={push.info()?.permission === "denied" && !push.needsHomeScreen()}>
        <Text style={{ paddingHorizontal: 32, fontSize: textSize.note, lineHeight: 18, color: colors.muted }}>{L(`${notify.state()}: allow Zeno in the browser’s site settings (or System Settings → Notifications), then reload and turn it on.`, `${notify.state()}：在浏览器的网站设置（或系统设置 → 通知）里允许 Zeno，然后刷新页面再开启。`)}</Text>
      </If>
      <If when={view()}>
        <Section title={L("What to push", "推送哪些")}>
          <Each of={NOTIFY_KINDS()}>
            {(k, i) => (
              <SetRow
                first={i() === 0}
                label={k()[1]}
                trailing={
                  <Switch
                    testID={`notify-${k()[0]}`}
                    label={k()[1]}
                    checked={notify.prefs().kinds[k()[0]]}
                    onChange={(on) => notify.setKind(k()[0], on)}
                  />
                }
              />
            )}
          </Each>
        </Section>
        <Section title={L("Quiet hours", "免打扰时段")} hint={L(`Recorded but not pushed during these hours (time zone ${notify.prefs().tz}).`, `这段时间只记下，不推送（时区 ${notify.prefs().tz}）。`)}>
          <Choices
            label={L("Quiet hours", "免打扰时段")}
            choices={QUIET_PRESETS().map((q) => ({ id: quietKey(q.value), label: q.label, testID: `quiet-${quietKey(q.value)}` }))}
            selected={quietKey(notify.prefs().quiet_hours)}
            onPick={(id) => notify.setQuiet(QUIET_PRESETS().find((q) => quietKey(q.value) === id)!.value)}
          />
        </Section>
      </If>
    </Grouped>
  );
}

/** A member on a phone: which AI it runs on, how hard it thinks, and its autonomy. */
function PhoneMember(props: { id: string; settings: Settings }) {
  const { view } = props.settings;
  const known = () => !!view() && memberIds(view()!).includes(props.id);
  const editing = signal(false);
  return (
    <Grouped testID="phone-member" settings={props.settings}>
      <If when={known()} else={<Empty text={L("No such member", "没有这个成员")} />}>
        <Section title={orderOf(view()!, props.id) ? ORDER_TITLE() : undefined} hint={orderOf(view()!, props.id) ? ORDER_HINT() : undefined}>
          <MemberAi settings={props.settings} who={props.id} />
        </Section>
        <If when={autonomyChoice(props.settings, props.id)}>{(c) => (
          <Section title={c().label} hint={c().hint}>
            <Choices label={c().label} choices={c().options.map((o) => ({ id: o.id, label: o.label, testID: o.testID }))} selected={c().selected} onPick={(k) => c().pick(k)} />
          </Section>
        )}</If>
        <If when={!SHARED_MEMBERS()[props.id] && canEditTeam(props.settings)}>
          <Section>
            <SetRow first label={L("Name and instructions", "名字和工作说明")} chevron onPress={() => editing.set(true)} testID={`member-edit-${props.id}`} />
            <If when={props.id !== "lead"}><SetRow label={L("Remove", "移除")} tone="danger" onPress={() => void removeMember(props.settings, props.id)} testID={`member-remove-${props.id}`} /></If>
          </Section>
          <MemberEditor settings={props.settings} id={editing() ? props.id : null} onClose={() => editing.set(false)} />
        </If>
      </If>
    </Grouped>
  );
}

/** A routine on a phone: on or off, and how often. */
function PhoneRoutine(props: { name: string; settings: Settings }) {
  const editing = signal(false);
  const { view, save } = props.settings;
  const routine = () => view()?.effective.routines.find((r) => r.name === props.name);
  return (
    <Grouped testID="phone-routine" settings={props.settings}>
      <If when={routine()} else={<Empty text={L("No such routine", "没有这个例行任务")} />}>
        {(r) => (
          <>
            <Section hint={[r().desc, routineMember(r()) && L(`Done by ${routineMember(r())}.`, `由「${routineMember(r())}」执行。`), routineTimes(r()).join(L(", ", "，"))].filter(Boolean).join("\n")}>
              <SetRow
                first
                label={L("Enabled", "启用")}
                trailing={<Switch testID={`routine-${props.name}`} label={L("Enabled", "启用")} checked={r().enabled} onChange={(on) => void switchRoutine(props.settings, r(), on)} />}
              />
              <If when={canEditTeam(props.settings)}><SetRow label={L("Change what it does", "改内容和时间")} chevron onPress={() => editing.set(true)} testID={`routine-edit-${props.name}`} /></If>
            </Section>
            <Section title={L("Interval", "运行间隔")}>
              <Choices
                label={L("Interval", "运行间隔")}
                choices={intervalsWith(r().every).map((iv) => ({ id: iv, label: scheduleLabel(iv, view()?.effective.utc_offset), testID: `every-${props.name}-${iv}` }))}
                selected={r().every}
                onPick={(iv) => save(patches.routine(props.name, { every: iv }))}
              />
            </Section>
            <RoutineEditor settings={props.settings} name={editing() ? props.name : null} onClose={() => editing.set(false)} />
          </>
        )}
      </If>
    </Grouped>
  );
}

// ---------------------------------------------------------------- the team's rules and memory

/** 记忆: policies, the owner's memory, each agent's profile and memory, closed decisions. */
function RulesList(props: { hub: Hub; /** In the settings window, whose page scrolls and has the title. */ inline?: boolean; onOpen: (path: string) => void }) {
  const Page = (p: { children: JSX.Element }) => (props.inline ? <View testID="rules" style={{ gap: 22 }}>{p.children}</View> : <Grouped testID="rules">{p.children}</Grouped>);
  const Part: (p: { title: string; hint?: string; testID?: string; children: JSX.Element }) => JSX.Element = props.inline ? Group : Section;
  const inset = props.inline ? 12 : 32;
  const groups = signal<RuleGroup[] | null>(null);
  const error = signal("");
  /** Groups whose history is open; folded by default so the files in force are what the page shows. */
  const unfolded = signal<Set<string>>(new Set());
  const toggle = (key: string) => { const s = new Set(unfolded()); if (!s.delete(key)) s.add(key); unfolded.set(s); };
  const adding = signal(false), saying = signal(""), note = signal(""), busy = signal(false);
  /** What the owner wants kept in mind, as a line of memory/principles.md, which every member reads. */
  async function add() {
    const text = saying().trim(), path = "memory/principles.md";
    if (!text || busy()) return;
    busy.set(true);
    const r = await readFile(props.hub, path);
    const w = "error" in r ? r : await writeFile(props.hub, path, `${(r.text ?? "# Principles\n").replace(/\s*$/, "\n")}- ${text.replace(/\s*\n\s*/g, " ")} (${new Date().toISOString().slice(0, 10)})\n`, r.text);
    busy.set(false);
    note.set(w.error);
    if (!w.error) { saying.set(""); adding.set(false); props.onOpen(path); }
  }
  async function load() {
    error.set("");
    const lists: Record<string, DataFile[]> = {};
    for (const pre of RULE_PREFIXES) {
      const r = await props.hub.api("GET", `/api/files/list?prefix=${encodeURIComponent(pre)}`);
      if (!r.ok) { error.set(r.status ? L(`Couldn’t load (${r.status})`, `读取失败（${r.status}）`) : L("Can’t reach the server", "连不上服务器")); return; }
      lists[pre] = (r.data.files as DataFile[] | undefined) ?? [];
    }
    groups.set(groupRules(lists, displayName));
  }
  void load();
  return (
    <Page>
      <Text style={{ paddingHorizontal: inset, fontSize: textSize.note, lineHeight: 18, color: colors.muted }}>{L("The rules and memory the team works by. The team keeps them up as it works, and you can change any of them.", "团队做事依据的规则和记忆。它们会边做边更新，你也可以随时改。")}</Text>
      <If when={groups()} else={
        <If when={error()} else={<Skeleton testID="knowledge-reading" label={L("Loading", "正在读取")} boxed rows={5} />}><LoadError text={error()} onRetry={() => void load()} style={{ paddingHorizontal: inset }} /></If>
      }>
        {(gs) => (
          <>
          <Part title="">
            <AddRow first label={L("Tell the team something to keep in mind", "告诉团队一件要一直记住的事")} onPress={() => { note.set(""); adding.set(true); }} testID="rule-add" />
          </Part>
          <Each of={gs()} key={(g) => g.key}>
            {(g) => (
              <Part title={g().title} hint={g().hint} testID={`rules-${g().key}`}>
                <If when={g().items.length || g().older.length} else={<SetRow first label={L("Nothing yet", "暂无内容")} disabled />}>
                  <Each of={g().items} key={(it) => it.path}>
                    {(it, i) => (
                      <SetRow first={i() === 0} label={it().title} value={it().detail} chevron onPress={() => props.onOpen(it().path)} testID={`rule-${it().path}`} />
                    )}
                  </Each>
                  <If when={g().older.length}>
                    <SetRow
                      first={!g().items.length}
                      label={unfolded().has(g().key)
                        ? L("Hide history", "收起历史")
                        : g().key === "memory" ? L(`Archived (${g().older.length})`, `历史归档（${g().older.length}）`) : L(`${g().older.length} older`, `更早的 ${g().older.length} 项`)}
                      tone="accent"
                      onPress={() => toggle(g().key)}
                      testID={`rules-more-${g().key}`}
                    />
                    <Fold open={unfolded().has(g().key)}>
                      <Each of={g().older} key={(it) => it.path}>
                        {(it) => (
                          <SetRow label={it().title} value={it().detail} chevron onPress={() => props.onOpen(it().path)} testID={`rule-${it().path}`} />
                        )}
                      </Each>
                    </Fold>
                  </If>
                </If>
              </Part>
            )}
          </Each>
          </>
        )}
      </If>
      <FormDialog testID="rule-add-editor" open={adding()} onClose={() => adding.set(false)} width={520} title={L("Something to keep in mind", "要一直记住的事")}
        subtitle={L("Every member reads it before each task.", "每个成员开工前都会读到。")}
        action={{ label: L("Add", "添加"), disabled: !saying().trim() || busy(), onPress: () => void add(), testID: "rule-add-save" }} note={note()}>
        <LongField label={L("What", "内容")} value={saying()} onChange={(v) => { saying.set(v); note.set(""); }} testID="rule-add-text" height={110} autoFocus
          placeholder={L("e.g. Write commit messages in English. Never touch the payment code without asking me.", "例如：提交说明用中文写。没问过我不要动支付相关的代码。")} />
      </FormDialog>
    </Page>
  );
}

/** What the owner may change here (backend/cloud/src/files.ts `editable`); decisions, reports and reviews are records. */
const editableDoc = (path: string) => /^(?:memory\/.+|policies\/[^/]+|agents\/[\w-]+\/(?:profile|memory))\.md$/.test(path);
/** One rules or memory file, rendered as markdown; the owner's own ones open for editing in place. */
function RuleDoc(props: { hub: Hub; path: string; wide: boolean }) {
  const file = signal<string | null>(null);
  const error = signal(""), gone = signal(false), note = signal(""), busy = signal(false);
  /** The text being edited, front matter and all; undefined while reading. */
  const draft = signal<string | undefined>(undefined);
  const text = () => (file() === null ? null : stripFrontMatter(file()!));
  async function load() {
    error.set("");
    const r = await readFile(props.hub, props.path);
    if ("error" in r) error.set(r.error); else if (r.text === null) gone.set(true); else file.set(r.text);
  }
  void load();
  async function save() {
    const sent = draft();
    if (sent === undefined || busy()) return;
    busy.set(true);
    const r = await writeFile(props.hub, props.path, sent, file());
    busy.set(false);
    if (r.now !== undefined) file.set(r.now);
    if (!r.error) file.set(sent);
    // meanwhile the owner may have typed on, which stays to be saved next, or pressed Cancel
    if (draft() !== undefined) note.set(r.error);
    if (!r.error && draft() === sent) draft.set(undefined);
  }
  return (
    <Scroll testID="rule-doc" style={{ flex: 1, backgroundColor: colors.background }} contentStyle={pageContent} keyboardShouldPersistTaps="handled">
      <View style={{ width: "100%", maxWidth: size.column, alignSelf: "center", gap: 12, paddingHorizontal: props.wide ? 32 : 16, paddingTop: 20, paddingBottom: footRoom(32) }}>
        <PageHeader style={{ marginBottom: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Text style={{ flex: 1, minWidth: 0, fontSize: textSize.title, fontWeight: "600", color: colors.text }}>{ruleTitle(props.path, displayName)}</Text>
            <If when={file() !== null && editableDoc(props.path) && draft() === undefined}>
              <Button testID="rule-edit" size="sm" pill icon="pencil" label={L("Edit", "编辑")} disabled={busy()} onPress={() => { note.set(""); draft.set(file()!); }} />
            </If>
          </View>
          <Text style={{ fontFamily: MONO, fontSize: textSize.small, color: colors.faint }}>{props.path}</Text>
        </PageHeader>
        <If when={draft() !== undefined}>
          <View style={{ gap: 10 }}>
            <LongField label={L("Text", "内容")} value={draft() ?? ""} onChange={(v) => { draft.set(v); note.set(""); }} testID="rule-text" height={Math.max(260, windowSize().height - 360)} autoFocus />
            <If when={note()}><Text testID="rule-note" style={{ fontSize: textSize.note, lineHeight: 19, color: colors.danger }}>{note()}</Text></If>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <Button testID="rule-cancel" size="sm" pill variant="ghost" label={L("Cancel", "取消")} onPress={() => { draft.set(undefined); note.set(""); }} />
              <Button testID="rule-save" size="sm" pill variant="primary" label={busy() ? L("Saving…", "保存中…") : L("Save", "保存")} disabled={busy() || (draft() === file() && !note())} onPress={() => void save()} />
            </View>
          </View>
        </If>
        <If when={draft() === undefined || !!note()}>
          <If when={text() !== null} else={
            <If when={error() || gone()} else={<Skeleton label={L("Loading", "正在读取")} rows={5} />}>
              <LoadError text={error() || L("This file no longer exists.", "这个文件已经不在了。")} onRetry={gone() ? undefined : () => void load()} />
            </If>
          }>
            <If when={(text() ?? "").trim()} else={<Text style={{ fontSize: textSize.note, color: colors.faint }}>{L("(Empty file)", "（空文件）")}</Text>}>
              <Rich text={text() ?? ""} />
            </If>
          </If>
        </If>
      </View>
    </Scroll>
  );
}

// ---------------------------------------------------------------- commands ("/" in the composer)

/** The commands a "/" draft matches, above the composer. While it shows, Up / Down (and Ctrl+P / Ctrl+N) move the
 * pick, Tab or Return runs it, Escape closes the list (clearing the "/"). */
/** Nex CommandPalette-style Liquid Glass slash command menu above the composer. */
function CommandList(props: {
  items: CommandItem[];
  selected: number;
  touch: boolean;
  onHover: (i: number) => void;
  onMove: (delta: number) => void;
  onRun: (c: CommandItem) => void;
  onClose: () => void;
  onManage: () => void;
}) {
  const run = () => { const c = props.items[props.selected]; if (c) props.onRun(c); };
  keymap.bind(
    { up: () => props.onMove(-1), down: () => props.onMove(1), "ctrl+p": () => props.onMove(-1), "ctrl+n": () => props.onMove(1), tab: run, escape: props.onClose },
    { when: "always", repeat: true },
  );
  return (
    <View
      testID="commands"
      role="menu"
      accessibilityLabel={L("Commands", "指令")}
      style={{
        width: "100%",
        maxWidth: 440,
        padding: 6,
        overflow: "hidden",
        ...toastGlassSurface(12),
      }}
    >
      <Each of={props.items} key={(c) => c.id}>
        {(c, i) => {
          const sel = () => i() === props.selected;
          return (
            <View
              testID={`command-${c().id}`}
              role="menuitem"
              accessibilityLabel={c().name}
              accessibilityState={{ selected: sel() }}
              onPress={() => props.onRun(c())}
              onMouseEnter={() => props.onHover(i())}
              hoverStyle={sel() ? undefined : { backgroundColor: colors.glassHover }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 9,
                height: props.touch ? 40 : 32,
                paddingHorizontal: 10,
                borderRadius: corner.badge,
                borderCurve: "continuous",
                backgroundColor: sel() ? pickedFill() : "transparent",
                cursor: "default",
                ...eases("background-color"),
              }}
            >
              <Icon name={c().id.startsWith("builtin:") ? "refresh" : "terminal"} size={14} tint={sel() ? colors.text : colors.muted} />
              <Text style={{ flexShrink: 0, maxWidth: 180, fontSize: textSize.note, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{`/${c().name}`}</Text>
              <Text style={{ flex: 1, minWidth: 0, fontSize: textSize.small, color: colors.muted, numberOfLines: 1 }}>{c().detail}</Text>
              <If when={sel() && !props.touch}>
                <Text style={{ fontSize: textSize.small, fontWeight: "600", color: colors.muted }}>↵</Text>
              </If>
            </View>
          );
        }}
      </Each>
      <If when={!props.items.length}>
        <Text style={{ paddingHorizontal: 10, paddingVertical: 10, fontSize: textSize.note, color: colors.muted }}>{L("No matching commands", "没有匹配的指令")}</Text>
      </If>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, height: 30, paddingHorizontal: 10, marginTop: 4, borderTopWidth: 0.5, borderTopColor: cardEdge() }}>
        <If when={!props.touch}>
          <Text style={{ flex: 1, fontSize: textSize.small, color: colors.faint }}>{L("↑↓ Select, ↵ Run, Esc Close", "↑↓ 选择，↵ 执行，Esc 关闭")}</Text>
        </If>
        <View
          testID="manage-commands"
          role="button"
          onPress={props.onManage}
          hoverStyle={{ opacity: 0.8 }}
          style={{ marginLeft: props.touch ? 0 : undefined, flexDirection: "row", alignItems: "center", gap: 4, cursor: "default" }}
        >
          <Icon name="sliders" size={12} tint={colors.info} />
          <Text style={{ fontSize: textSize.small, fontWeight: "500", color: colors.info }}>{L("Manage…", "管理指令…")}</Text>
        </View>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- keyboard help

const SHORTCUTS = (): [string, string][] => [
  ["Enter", L("Send", "发送")],
  ["Shift+Enter", L("New line", "换行")],
  [`${keymap.label("mod+enter")}`, L("Send (anytime)", "发送（任何时候）")],
  [`/ | ${keymap.label("mod+k")}`, L("Focus the message box", "聚焦输入框")],
  [`1 – 9 | ${keymap.label("alt+1")}…`, L("Pick an option on the current decision", "选当前这件事的选项")],
  [`J / K | ${keymap.label("alt+j")} / ${keymap.label("alt+k")}`, L("Next / previous pending decision", "下一件 / 上一件等你决定的事")],
  [`R | ${keymap.label("alt+r")}`, L("Reply to the current decision (other instructions)", "回复当前这件事（其他指示）")],
  [`G | ${keymap.label("alt+g")}`, L("Back to bottom", "回到底部")],
  ["Esc", L("Cancel reply / leave the message box / close", "取消回复 / 离开输入框 / 关闭")],
  [keymap.label("shift+escape"), L("Maximize / restore report reader", "放大 / 还原阅读栏")],
  [keymap.label("mod+,"), L("Team settings", "团队设置")],
  [keymap.label("mod+shift+f"), L("Search messages", "搜索会话")],
  [keymap.label("mod+shift+p"), "PR"],
  [keymap.label("mod+b"), L("Show / hide the conversation", "显示 / 隐藏右边的会话")],
  [keymap.label("mod+shift+l"), L("Toggle light / dark", "切换浅色 / 深色")],
  ["?", L("All keyboard shortcuts", "快捷键一览")],
];

/** The keyboard shortcuts, in a `Dialog`: Escape, the backdrop and the close button close it. */
function HelpSheet(props: { open: boolean; onClose: () => void }) {
  dialogLayer(() => props.open, () => props.onClose());
  return (
    <Dialog
      testID="help"
      open={props.open}
      autoFocus={false}
      animation="fade"
      onOpenChange={({ open }) => !open && props.onClose()}
      backdropClass="bg-scrim"
      backdropTestID="help-backdrop"
      style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 16, pointerEvents: "box-none" }}
    >
      <View
        accessibilityLabel={L("Keyboard shortcuts", "键盘快捷键")}
        style={{
          width: "100%",
          maxWidth: 520,
          borderRadius: corner.item,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface,
          overflow: "hidden",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 20, paddingRight: 14, height: 56, borderBottomWidth: 0.5, borderBottomColor: surfaceEdge() }}>
          <Text style={{ flex: 1, fontSize: textSize.body, fontWeight: "600", color: colors.text }}>{L("Keyboard shortcuts", "键盘快捷键")}</Text>
          <CloseButton label={L("Close", "关闭")} shortcut="Esc" onPress={props.onClose} />
        </View>
        <View style={{ paddingVertical: 8 }}>
          <Each of={SHORTCUTS()}>
            {(s) => (
              <View style={{ flexDirection: "row", alignItems: "center", minHeight: 38, paddingHorizontal: 20, gap: 12 }}>
                <Text style={{ flex: 1, fontSize: textSize.body, color: colors.text }}>{s()[1]}</Text>
                <View style={{ flexDirection: "row", gap: 4 }}>
                  <Each of={s()[0].split(" | ")}>{(k) => <Kbd keys={k()} />}</Each>
                </View>
              </View>
            )}
          </Each>
        </View>
        <Text style={{ fontSize: textSize.note, color: colors.faint, paddingHorizontal: 20, paddingBottom: 16 }}>{L("Single-key shortcuts work outside the message box; while typing, use the Alt (⌥) combinations.", "单键快捷键在输入框外生效；打字时用带 Alt（⌥）的组合键。")}</Text>
      </View>
    </Dialog>
  );
}

// ---------------------------------------------------------------- chat

/** The pages of the stack: today or a phone's tab, what the column of pages opens, and settings with the pages it pushes on phones. */
type Route =
  | { name: "today" }
  | { name: "channel" }
  | { name: "team" }
  | { name: "task"; id: string }
  | { name: "host"; host: string }
  | { name: "notify" }
  | { name: "settings"; section: PhoneSection }
  | { name: "member"; id: string }
  | { name: "routine"; routine: string }
  | { name: "rules" }
  | { name: "tasks" }
  | { name: "search" }
  | { name: "prs" }
  | { name: "pr"; id: string }
  | { name: "reports" }
  | { name: "doc"; path: string };
const TODAY: Route = { name: "today" };
/** The conversation: a page of its own on a phone, always beside the page on a wide window. */
const CHANNEL: Route = { name: "channel" };
const TASKS: Route = { name: "tasks" }, TEAM: Route = { name: "team" };
/** A phone's tabs, in the order they stand beside each other. */
const TABS: readonly Route[] = [TODAY, CHANNEL, TASKS, TEAM];
/** The one page at the bottom of a phone's stack: it holds the tabs. Only the stack itself meets it (`createPages`). */
const HOME: Route = { name: "today" };

/**
 * The stack of pages. On a phone (`tabbed`) its first page is always `HOME`, with the tabs side by side, and `tab` is
 * the one shown; `routes` has that tab in its place. So the rest of the app reads and sets the same routes in every
 * layout, and the others (a wide window, a narrow one on a desktop) have a page for each route.
 */
function createPages(routes: Route[], tabbed: () => boolean, /** The layout changes, and with it the pages that were tabs are made anew. */ turning: () => void) {
  const isTab = (r: Route | undefined) => !!r && TABS.includes(r);
  const tab = signal<Route>(isTab(routes[0]) ? routes[0]! : TODAY);
  /** The tab a swipe came to rest on: what a page reads anew as it comes up waits for that. */
  const rested = signal(untracked(tab));
  const laid = (rs: readonly Route[]): Route[] => (untracked(tabbed) && isTab(rs[0]) ? [HOME, ...rs.slice(1)] : [...rs]);
  const stack = createNavStack<Route>(laid(routes));
  const shown = computed(() => stack.routes().map((r) => (r === HOME ? tab() : r)));
  let covered = false;
  const setRoutes = (rs: Route[]) => {
    if (isTab(rs[0])) {
      covered = untracked(stack.routes).length > 1 || rs.length > 1;
      tab.set(rs[0]!);
      rested.set(rs[0]!);
    }
    stack.setRoutes(laid(rs));
  };
  let rest: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(rest));
  // a window that grows or shrinks across the layouts: a page picked in the column is a phone's tab, and back
  let was = untracked(tabbed);
  effect(() => {
    const now = tabbed();
    if (now === was) return;
    was = now;
    const rs = untracked(shown);
    turning();
    setRoutes(now && rs[0] === TODAY && isTab(rs[1]) ? rs.slice(1) : [...rs]);
  });
  return {
    stack, tab, rested, setRoutes, routes: shown, push: stack.push, pop: stack.pop, replace: stack.replace, remove: stack.remove,
    swiped: (r: Route) => { tab.set(r); clearTimeout(rest); rest = setTimeout(() => rested.set(untracked(tab)), 250); },
    /** The last change of tab came with a page over the tabs: that page moves, and the tab under it is just there. */
    covered: () => covered,
  };
}
/** What a page with a conversation of its own (a task, a pull request) puts in the column at the right. */
type SideTalk = { title: string; detail: string; body: () => JSX.Element; focus?: () => void };

function Chat(props: { hub: Hub; openRef?: string | null; onConnection: () => void; onDisconnect: () => void; onTray?: (chat: TrayChat | null) => void; onMenu?: (chat: MenuChat | null) => void }) {
  const hub = props.hub;
  const settings = createSettings(hub);
  // the names as the settings have them, a change just made included; else as the status brings them
  effect(() => {
    const names = { ...hub.status()?.names };
    for (const a of settings.view()?.effective.agents ?? []) if (a.name) { if (a.custom || !ROLES[a.id]) names[a.id] = a.name; else delete names[a.id]; }
    givenNames.set(names);
  });
  teamLanguage = (id) => void settings.save(patches.language(id));
  cleanup(() => { teamLanguage = null; givenNames.set({}); });
  const push = createPush(hub, settings.toast.show);
  const reads = createMessageReads(hub);
  const channels = createChannels(hub, reads);
  const wide = isWide;
  /** The conversation beside the page; the owner may fold it away. */
  const talkOpen = signal(true);
  const setTalkOpen = (open: boolean) => {
    if (open === untracked(talkOpen)) return;
    relayout();
    talkOpen.set(open);
  };
  const sideTalk = signal<SideTalk | null>(null);
  const help = signal(false);
  const resumeTab = reopenSettingsTab;
  reopenSettingsTab = null;
  if (resumeTab) settings.tab.set(resumeTab);
  // The pages: today at the bottom, or on a phone the tab picked; above it what a link, a list or the page column opened.
  const nav = createPages(resumeTab ? (wide() ? [TODAY, TEAM] : [TEAM]) : [TODAY], () => touch && !wide(), () => keepPlace());
  const top = () => { const r = nav.routes(); return r[r.length - 1]; };
  // Any page change (settings, a task, back) takes the keyboard down with the input it served.
  let lastTop: Route | undefined;
  effect(() => { const t = top(); if (lastTop !== undefined && t !== lastTop) Keyboard.dismiss(); lastTop = t; });
  /** Room for the conversation beside the page. */
  const roomy = () => wide() && windowSize().width >= BESIDE;
  /** The conversation is beside the page. Settings and reports take the whole width: they are not talked about. */
  const aside = () => roomy() && talkOpen() && !["team", "settings", "reports", "doc", "rules", "member", "routine", "notify"].includes(top().name);
  const asideWidth = () => Math.round(Math.max(300, Math.min(384, windowSize().width * 0.29)));
  /** The team's conversation is on screen: a page, or the column at the right while the page beside it has no talk of its own. */
  const onChannel = () => (roomy() ? aside() && !sideTalk() : top().name === "channel");
  /** Only a phone has its tabs at the bottom of the stack; and where the conversation is beside the page, it is no page itself. */
  effect(() => {
    if (!wide()) return;
    const beside = roomy(), r = untracked(nav.routes), at = r[0]!.name;
    if (at !== "today" && (beside || at !== "channel")) nav.setRoutes([TODAY, ...(at === "channel" ? r.slice(1) : r)]);
  });
  /** Brings the team's conversation to the screen. */
  const goChat = () => {
    if (untracked(onChannel)) return;
    if (!untracked(roomy)) return nav.setRoutes([CHANNEL]);
    setTalkOpen(true);
    if (!untracked(onChannel)) nav.setRoutes([TODAY]);
  };
  const focusTeam = () => { const there = untracked(onChannel); goChat(); if (there) composer?.focus(); else setTimeout(() => composer?.focus(), 80); };
  /** Folds the conversation away or brings it back; where it is a page of its own, goes to it and back. */
  const toggleTalk = () => {
    if (untracked(roomy)) return setTalkOpen(!untracked(talkOpen));
    if (untracked(onChannel)) nav.setRoutes([TODAY]); else goChat();
  };
  /** Ready to type, wherever the conversation is. */
  const focusBox = () => {
    const own = untracked(sideTalk);
    if (own?.focus && untracked(aside)) return own.focus();
    focusTeam();
  };
  /** The channel the conversation is narrowed to (a Slack-like topic), or null for the main chat. Same view, same composer. */
  const scope = signal<string | null>(null);
  effect(() => { const r = top(); readerAt.set(r.name === "task" ? `task:${r.id}` : r.name === "channel" ? `channel:${scope() ?? ""}` : r.name); });
  const scoped = () => { const slug = scope(); return slug ? channels.list().find((c) => c.slug === slug) : undefined; };
  // Analytics: the page's kind only; a channel's slug, a task id or a doc path never leaves the device.
  effect(() => {
    const r = top();
    chatScreen.set(r.name === "channel" ? (scope() ? "/channel" : "/chat") : r.name === "today" ? "/today" : r.name === "team" ? "/settings" : r.name === "settings" ? `/settings/${r.section}` : `/${r.name}`);
  });
  cleanup(() => chatScreen.set(null));
  const openScope = (slug: string | null) => { scope.set(slug); goChat(); };
  // a channel's history beyond what this device holds; what is said there arrives live like the main chat's
  const channelFeed = signal<HubEvent[]>([]);
  effect(() => {
    const slug = scope();
    scoped()?.last_activity;
    if (!slug) { channelFeed.set([]); return; }
    void hub.api("GET", `/api/channels/feed?slug=${encodeURIComponent(slug)}`).then((r) => {
      if (untracked(scope) === slug && r?.ok && Array.isArray(r.data.events)) channelFeed.set(r.data.events as HubEvent[]);
    }).catch(() => {});
  });
  /** Shows a page over the one at the bottom, in place of what was open there (the column's pages are siblings). */
  const show = (...routes: Route[]) => nav.setRoutes([untracked(nav.routes)[0]!, ...routes]);
  const openHost = (h: string) => show({ name: "host", host: h });
  /** A task: from a machine's page it goes on top (back returns to the machine), else in place. */
  const openTask = (id: string) => {
    const t = untracked(top);
    // from a list or another thing's page it goes on top, so that back returns there; from today or the conversation in place
    if (t.name !== "today" && t.name !== "task" && !(t.name === "channel" && !untracked(scope))) nav.push({ name: "task", id });
    else show({ name: "task", id });
  };
  taskLink = openTask;
  const repos = computed(() => { const m = new Map<string, string>(); for (const e of props.hub.events()) reposIn(`${e.text}\n${(e.options ?? []).join("\n")}`, m); return m; });
  knownRepos = repos;
  taskState = (id) => { const s = props.hub.status(); return [...(s?.active ?? []), ...(s?.recent ?? [])].find((t) => t.id === id)?.state ?? (s?.active?.some((t) => t.id === id) ? "active" : undefined); };
  /** A card being scrolled to (from a notification, a quote): entering the conversation leaves the scroll to it. */
  let jumping: string | null = null;
  // Entering the channel (first load, back from a task or settings) shows the latest messages.
  effect(() => { if (onChannel() && !jumping) { atEnd.set(true); unseen.set(0); toEnd(); } });
  const draft = signal("");
  const replyTo = signal<string | null>(null);
  /** What the reply answers, for the chip ("Kai：nsh #812 主要修的是…"); none for a decision (its id says it). */
  const replyNote = signal<string | null>(null);
  const focused = signal(false);
  /** Who does the next message and how, where the owner chose; empty leaves it to the assistant. */
  const ask = signal<Ask>({});
  const askOpen = signal(false);
  const inputHeight = signal(28);
  const outbox = signal<Outgoing[]>([]);
  const delivered = signal<Outgoing[]>([]);
  const atEnd = signal(true);
  /** The channel's head (name, goal, actions) has scrolled under the bar. */
  const headPassed = signal(false);
  const unseen = signal(0);
  const chosen = signal<string | null>(null);

  // The server can accept a message even when the POST response is lost (e.g. iOS
  // suspends the app). A streamed/replayed event is also a delivery receipt.
  effect(() => {
    const receipts = new Set(hub.events().filter((e) => e.kind === "owner").map((e) => e.client_id));
    const pending = untracked(outbox);
    const remaining = pending.filter((o) => !receipts.has(o.id));
    if (remaining.length !== pending.length) outbox.set(remaining);
  });

  /** Everything said in the conversation on screen: the hub's events and the messages on their way. */
  const spoken = computed(() => {
    const slug = scope();
    const sent = outbox().filter((o) => (o.channel ?? null) === slug), received = new Set(sent.length ? hub.events().flatMap((e) => e.client_id ?? []) : []);
    const outgoing = sent.filter((o) => !received.has(o.id)).map((o) => ({
      id: o.id, ts: o.ts, from: "owner", kind: "owner" as const, text: o.text, ref: o.ref ?? undefined, channel: o.channel,
      attachments: o.files.length ? o.files.map((f) => f.preview) : undefined,
    }));
    if (slug) {
      const ch = untracked(scoped);
      const refs = scoped()?.refs ?? ch?.items.filter((i) => i.kind !== "report").map((i) => i.id) ?? [];
      return merge(channelDigest(merge(channelFeed(), hub.events()), refs, slug, Infinity), outgoing);
    }
    return merge(hub.events().filter((e) => !e.thread && !e.channel && !(e.kind === "system" && e.text.startsWith("⚙️ 设置已更新"))), outgoing);
  });
  /** The timeline's messages: a "thinking" mark is none, it makes the dots at the end stay. */
  const shown = computed(() => (spoken().some((e) => e.thinking) ? spoken().filter((e) => !e.thinking) : spoken()));
  // The answer still to come there, from the moment the message is sent; looked at again when it would be overdue.
  const thinkingTick = signal(0);
  const owed = computed(() => {
    thinkingTick();
    const failed = new Set(outbox().filter((o) => o.state === "failed").map((o) => o.id));
    return awaitingReply(failed.size ? spoken().filter((e) => !failed.has(e.id)) : spoken(), Date.now(), hub.events(), hub.status()?.hub?.seen);
  });
  effect(() => {
    const w = owed();
    if (!w) return;
    const t = setTimeout(() => thinkingTick.update((n) => n + 1), Math.max(0, w.until - Date.now()) + 50);
    cleanup(() => clearTimeout(t));
  });
  const opening = firstRead(() => !hub.loaded(), true);
  const bottom = fading(() => !atEnd() && shown().length > 0 && { fresh: unseen() });
  const lost = fading(() => { const c = hub.conn(); return (c === "offline" || c === "unauthorized") && c; });
  /** What did not get through. An answer among it has settled nothing: its card waits again. */
  const unsent = computed(() => outbox().filter((o) => o.state === "failed"));
  const latest = computed(() => lastReply(shown()));
  // one answer state for every view: the owner may answer a card in the main chat that a channel also shows
  const answered = computed(() => {
    const lost = new Set(unsent().map((o) => o.id));
    return answeredIds(merge(hub.events(), lost.size ? shown().filter((e) => !lost.has(e.id)) : shown()), hub.status()?.decisions);
  });
  // every view's pending replies, not just this one's: the Today page takes cards from all channels
  const onTheirWay = () => { const sent = [...outbox().filter((o) => o.state !== "failed"), ...delivered()], there = new Set(sent.length ? hub.events().flatMap((e) => e.client_id ?? []) : []); return sent.filter((o) => !there.has(o.id)); };
  const answeredAll = computed(() => answeredIds([...hub.events(), ...onTheirWay().map((o) => ({ id: o.id, ts: o.ts, from: "owner", kind: "owner" as const, text: o.text, ref: o.ref ?? undefined, attachments: o.files.map((f) => f.preview) }))], hub.status()?.decisions));
  // a different hub or a sign-out starts with no reports kept from the last one
  cleanup(clearDocCache);
  const readerWide = signal(false);
  /** The page's own room, between the column of pages and the conversation. */
  const chatRoom = () => windowSize().width - (wide() ? size.rail + (aside() ? asideWidth() : paneInset) : 0);
  /** A wide page shows the list above the selected PR; on a phone a PR is a page of its own over the list. */
  const prsBoth = computed(() => wide());
  const prId = signal<string | null>(null);
  const openPrs = () => { prId.set(null); show({ name: "prs" }); };
  const selectPr = (id: string | null) => {
    const t = untracked(top);
    if (!id || (untracked(prsBoth) && t.name !== "pr")) { prId.set(id); return; }
    // the page's shortcuts also reach it under a task or a report, which stays on top
    if (t.name !== "prs" && t.name !== "pr") return;
    prId.set(id);
    if (t.name === "prs") nav.push({ name: "pr", id });
    else if (t.id !== id) nav.replace({ name: "pr", id });
  };
  // An iPad turned, a window widened: the open PR moves beside the list (`PrsPage` opens its page the other way).
  effect(() => {
    if (!prsBoth()) return;
    const routes = untracked(nav.routes);
    // one opened from a message has no list under it and stays
    const list = routes.findIndex((r) => r.name === "prs");
    if (list >= 0 && routes.some((r, i) => i > list && r.name === "pr")) nav.setRoutes(routes.filter((r, i) => i < list || r.name !== "pr"));
  });
  /**
   * macOS, wide: the chat floats as a pane inset from the window's edges, on the window's base, both plain fills, a faint
   * hairline rim drawing its edge, and no shadow (a shadow under a
   * see-through pane is a mask the window server redraws on every frame of a resize).
   */
  const floating = () => desktopChrome && wide();
  /** A desktop window's header: the page bar shares one row with the window controls and the conversation's head. */
  const macHead = () => desktopChrome && wide();
  // Windows draws its caption buttons a full title bar tall in the window's corner: on the floating card they move into
  // its header (a pane inset and its 1 pt rim in from the top and right), so their hover fill stays inside the card.
  if (platform.os === "windows" && hasWindow) {
    effect(() => {
      const inset = floating() ? paneInset + 1 : 0;
      currentWindow().set({ titleBar: { style: "hidden", height: inset ? CAPTION : size.bar, ...(inset ? { controlsOffset: { x: inset + 4, y: inset + (size.bar - CAPTION) / 2 } } : {}) } });
    });
  }
  const shownDoc = () => { const d = reading(); return d && d.at === readerAt() ? d : null; };
  dialogLayer(() => !!shownDoc(), () => reading.set(null));
  /** Every report the team attached to a message (main chat, channels and tasks), newest first, for the Reports page. */
  const allReports = computed(() => recentDocs(hub.events(), Date.now(), Infinity).map((d) => ({ src: mediaUrl(hub.cfg.url, hub.cfg.token, d.path), name: d.name, ts: d.ts })));
  const toggleReaderWide = () => { relayout(); readerWide.set(!untracked(readerWide)); };
  // Shift+Esc maximizes or restores the open reader dialog
  keymap.bind("shift+escape", () => { if (!touch && untracked(shownDoc)) toggleReaderWide(); }, { when: "always" });
  const readerPane = () => {
    const d = shownDoc();
    if (!d) return null;
    return <DocPane mode="dialog" doc={d} wide={!touch} expanded={readerWide()} onExpand={toggleReaderWide} onClose={() => reading.set(null)} />;
  };
  /** The messages on screen, as the list last reported them, and the view they were in. */
  const visibleMessages = signal<{ scope: string | null; events: HubEvent[]; rows: [number, number] }>({ scope: null, events: [], rows: [0, -1] });
  let readTimer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(readTimer));
  effect(() => {
    clearTimeout(readTimer);
    if (!reads.loaded() || lifecycle() !== "active") return;
    const route = top();
    if (onChannel()) {
      const slug = scope();
      // At the end the newest row is on screen: the whole view is read once it stayed there a moment (after the
      // entry's "new messages" divider is placed). The list reports its viewable rows by index only, so a channel
      // with as many rows as the view before reports nothing new; this doesn't wait for that report.
      if (atEnd()) {
        shown();
        readTimer = setTimeout(() => {
          if (untracked(atEnd) && untracked(onChannel) && untracked(scope) === slug && untracked(lifecycle) === "active") reads.read(untracked(shown) as HubEvent[]);
        }, 300);
        return;
      }
      // Reading is top-down: everything at or above the newest row on screen counts as read, so rows the
      // reader scrolled past don't pop back as unread later. Rows reported in another view say nothing about this one.
      const v = visibleMessages();
      const seen = v.scope === slug ? v.events : [];
      const newest = seen.reduce((ts, e) => (e.ts > ts ? e.ts : ts), "");
      reads.read(newest ? untracked(shown).filter((e) => e.ts <= newest) as HubEvent[] : seen);
    }
    else if (route.name === "task") { hub.events(); reads.ref(route.id); }
  });
  // "以下为新消息": above the first unread message when entering a view, from the one read record the
  // main chat and every channel share; fixed for the visit so reading on doesn't move it.
  const divider = signal<string | null | undefined>(undefined);
  let dividerScope: string | null | undefined;
  effect(() => {
    const slug = scope();
    if (!hub.loaded() || !reads.loaded()) return;
    if (slug && !scoped()) return;
    if (dividerScope === slug && untracked(divider) !== undefined) return;
    dividerScope = slug;
    divider.set(untracked(shown).find((e) => e.kind !== "owner" && !isRead(e, untracked(reads.state)))?.id ?? null);
  });
  // List diffs its items by identity: rebuilt rows would read as all replaced on every new message,
  // losing their measurements and the reader's place. Reuse each row while its event is the same.
  type TimelineRow = Row | { key: string; unread: true } | { key: string; more: number } | { key: string; head: string } | { key: string; thinking: true };
  /** The newest messages shown; older ones wait behind 「加载更早的消息」 so the list stays short. */
  const PAGE = 200;
  const limit = signal(PAGE);
  let built = new Map<string, TimelineRow>();
  let timelineWindow = createTimelineWindow(PAGE);
  const UNREAD: TimelineRow = { key: "unread", unread: true }, THINKING: TimelineRow = { key: "thinking", thinking: true };
  const owing = computed(() => !!owed());
  const timeline = computed((): TimelineRow[] => {
    const d = divider();
    const next = new Map<string, TimelineRow>();
    const out: TimelineRow[] = [];
    const all = shown();
    const hidden = timelineWindow.update(all, hub.loaded(), limit(), untracked(atEnd) && untracked(onChannel));
    // a channel's head stays the first row, above any older history still to load, so its name, goal and actions are always at the top
    const slug = scope();
    if (slug) {
      const key = `head:${slug}`;
      const head = built.get(key) ?? { key, head: slug };
      next.set(key, head);
      out.push(head);
    }
    if (hidden) {
      const old = built.get("more");
      const more = old && "more" in old && old.more === hidden ? old : { key: "more", more: hidden };
      next.set("more", more);
      out.push(more);
    }
    for (const row of rows(hidden ? all.slice(hidden) : all)) {
      if ("event" in row && row.event.id === d) out.push(UNREAD);
      const old = built.get(row.key);
      const keep = old && ("event" in row ? "event" in old && old.event === row.event : "day" in old);
      const r = keep ? old : row;
      next.set(r.key, r);
      out.push(r);
    }
    if (owing()) out.push(THINKING);
    built = next;
    return out;
  });
  // What came in late stands above what was read already: it is read once it was on screen itself. By the places on screen: the list
  // tells them only when they are others, not when another row, or another conversation, has come to stand in the same ones. It tells
  // them VIEWED_MS after the rows changed, so until well after that the ones known here may be from before.
  effect(() => {
    scope();
    if (!reads.loaded() || !reads.state().late?.length || lifecycle() !== "active" || !onChannel()) return;
    const on = visibleMessages(), all = timeline();
    const t = setTimeout(() => reads.seen(all.slice(Math.max(0, on.rows[0]), on.rows[1] + 1).flatMap((r) => ("event" in r ? [r.event] : []))), VIEWED_MS + 400);
    cleanup(() => clearTimeout(t));
  });
  const pending = computed(() => hub.events().filter((e) => isAsk(e) && !answered().has(e.ref!)));
  /** The badge and the tray count the hub's open cards, as the Today page does (see badge.ts). */
  const waitingCount = computed(() => badgeCount(hub.status(), answered(), pending().length));
  /** What waits for the owner, newest first, as the Today page takes it one by one. The hub's list of open cards knows best: a
   *  card answered in other words leaves it while its message stays. One that came a moment ago may not be on it yet. */
  const carried = signal<HubEvent | null>(null); // a card opened from its task's page, where older ones than the app's feed show too
  const queue = computed((): Waiting[] => {
    const done = answeredAll(), cards = new Map<string, HubEvent>(), own = carried();
    if (own?.ref && !done.has(own.ref)) cards.set(own.ref, own);
    for (const e of [...hub.kept(), ...pending()]) if (!done.has(e.ref!)) cards.set(e.ref!, e);
    const st = hub.status(), open = waiting(st).filter((d) => !done.has(d.id)), ids = new Set(open.map((d) => d.id));
    const recent = Date.now() - 10 * 60_000;
    const out: Waiting[] = [...cards.values()].filter((e) => !st || ids.has(e.ref!) || e.ref === own?.ref || e.kind === "login" || Date.parse(e.ts) > recent)
      .map((e) => ({ ref: e.ref!, event: e, question: askLine(e.text) || e.ref!, task: open.find((d) => d.id === e.ref)?.task }));
    const all: Waiting[] = [...out.reverse(), ...open.filter((d) => !cards.has(d.id)).map((d) => ({ ref: d.id, question: d.question || d.id, task: d.task })).reverse()];
    // an answer that did not get through is the first thing to see to
    const lost = new Map(unsent().flatMap((o) => { const ref = cardOf(o); return ref ? [[ref, o] as const] : []; }));
    return lost.size ? [...all.filter((w) => lost.has(w.ref)), ...all.filter((w) => !lost.has(w.ref))].map((w) => ({ ...w, unsent: lost.get(w.ref) })) : all;
  });
  /** The one the Today page shows and the keys act on: the one picked, else the newest. */
  const target = computed(() => { const q = queue(), c = chosen(); return q.find((w) => w.ref === c)?.ref ?? q[0]?.ref ?? null; });
  const proposalSelection = new Map<string, Signal<Set<string>>>();
  let scroller: ListRef | undefined;
  let composer: InputRef | undefined;
  const typedDraft = endsComposing(draft, () => composer);

  let count = 0;
  const toEnd = (animated = false) => setTimeout(() => scroller?.scrollToEnd({ animated }), 40);
  // Switching between the main chat and a channel (or channel to channel) is entering too: start at the latest message.
  effect(() => { scope(); if (untracked(onChannel) && !jumping) { atEnd.set(true); unseen.set(0); toEnd(); } });
  /** The tasks were on screen as the phone was turned: the page made anew for the other layout takes them over. */
  let carryTasks = false;
  /** A phone turned: the reader stays at the message they were at, the writer in the message box. */
  function keepPlace() {
    carryTasks = untracked(nav.routes).includes(TASKS);
    setTimeout(() => { carryTasks = false; }, 300);
    if (!untracked(onChannel)) return;
    const row = untracked(atEnd) ? -1 : firstVisibleRow, writing = untracked(focused);
    setTimeout(() => {
      if (row >= 0) scroller?.scrollToIndex({ index: row, animated: false });
      if (writing) composer?.focus();
    }, 150);
  }
  // A phone keeps the conversation beside the other tabs: out of sight it goes to its end, where a swipe back enters it.
  effect(() => {
    if (!touch || wide() || nav.rested() === CHANNEL) return;
    const t = setTimeout(() => scroller?.scrollToEnd({ animated: false }), 300);
    cleanup(() => clearTimeout(t));
  });
  // A channel's history arrives after the switch; land on its end unless the reader has scrolled up meanwhile.
  effect(() => { channelFeed(); if (untracked(atEnd) && !jumping) toEnd(); });
  // The list follows its end by itself (alignment="bottom"); scrolled further up than AT_END, it stays put and this counts what came below.
  const AT_END = 24;
  // Only others' messages count: the owner's own send is followed by the status above the composer, and its
  // local copy and the hub's echo would otherwise count twice.
  const incoming = () => shown().reduce((n, e) => n + (e.kind === "owner" ? 0 : 1), 0);
  effect(() => {
    const n = incoming();
    const grew = n > count;
    count = n;
    if (grew && !untracked(atEnd)) unseen.update((u) => u + 1);
  });
  /** What the floating composer covers at the bottom of the timeline. */
  const composerHeight = signal(0);
  const beamDuration = 1500;
  /** Messages sent from the composer; while one can still be recalled or is on its way, the light keeps circling. */
  const composerSent = new Set<string>();
  const sweeps = signal<number[]>([]);
  /** The shader's clock time the light has faded out by: far away while busy. */
  const sweepUntil = signal(1e6);
  let sweepId = 0;
  let sweepStart = 0;
  let sweepTimer: ReturnType<typeof setTimeout>;
  cleanup(() => clearTimeout(sweepTimer));
  // Keep every explicit timeline jump short, including off-screen decision cards.
  // Stage the target one viewport away, let recycled rows lay out, then use the
  // platform's smooth scroll for the final screen instead of traversing the history.
  let firstVisibleRow = -1;
  let lastVisibleRow = -1;
  let timelineHeight = 600;
  let jumpVersion = 0;
  const cancelJump = () => { jumpVersion++; };
  cleanup(cancelJump);
  function scrollTimeline(index: number, end = false) {
    const list = scroller;
    if (!list || index < 0) return;
    const version = ++jumpVersion;
    const animated = !reduceMotion();
    const finish = () => {
      if (version !== jumpVersion || scroller !== list) return;
      if (end) list.scrollToEnd({ animated });
      else list.scrollToIndex({ index, viewOffset: 24, animated });
    };
    // Out of sight (or unknown), never animate across the history: the glide is decoration with a fixed
    // duration, so stage the target one viewport away without animation, re-stage while row measuring
    // moves it, and only then glide the last screen.
    const far = firstVisibleRow < 0 || index < firstVisibleRow - 1 || index > lastVisibleRow + 1;
    if (!animated || !far) { finish(); return; }
    const direction = end || index > lastVisibleRow ? 1 : -1;
    const stage = () => list.scrollToIndex({
      index, viewPosition: end ? 1 : 0,
      viewOffset: (end ? 0 : 24) + direction * timelineHeight,
      animated: false,
    });
    let tries = 0;
    const settle = () => {
      if (version !== jumpVersion || scroller !== list) return;
      // Staged, the target sits about one viewport past the visible rows.
      const span = lastVisibleRow - firstVisibleRow + 1;
      const near = direction > 0 ? index - lastVisibleRow <= span + 2 : firstVisibleRow - index <= span + 2;
      if (near || ++tries >= 4) { finish(); return; }
      stage();
      requestAnimationFrame(() => requestAnimationFrame(settle));
    };
    stage();
    requestAnimationFrame(() => requestAnimationFrame(settle));
  }
  const jumpToEnd = () => {
    unseen.set(0);
    scrollTimeline(untracked(timeline).length - 1, true);
  };
  // another channel is another conversation: its own window, its own page of history, opened at its latest
  let windowScope: string | null = null;
  effect(() => {
    const slug = scope();
    if (slug === windowScope) return;
    windowScope = slug;
    timelineWindow = createTimelineWindow(PAGE);
    built = new Map();
    limit.set(PAGE);
    headPassed.set(false);
    atEnd.set(true); unseen.set(0); count = untracked(incoming); toEnd();
  });
  // Pages whose head has scrolled under the bar, which then carries a compact title instead; back at the head it unfolds.
  const taskFolds = signal<Record<string, Folded | null>>({});
  const taskActs = signal<Record<string, TaskActs | null>>({});
  const actsOf = (r: Route): TaskActs | null => (!aside() && r.name === "task" ? taskActs()[r.id] ?? null : null);
  /** iOS: a Pull Requests page's actions, in its navigation bar. */
  const prBars = signal<Record<string, PrsBar>>({});
  const prBarKey = (r: Route) => (r.name === "pr" ? r.id : r.name);
  const prBarOf = (r: Route): PrsBar | null => (r.name === "prs" || r.name === "pr" ? prBars()[prBarKey(r)] ?? null : null);
  const setPrBar = platform.os === "ios" ? (r: Route) => (bar: PrsBar | null) => prBars.update((m) => {
    const { [prBarKey(r)]: _, ...rest } = m;
    return bar ? { ...rest, [prBarKey(r)]: bar } : rest;
  }) : null;
  /** A phone's bar has one button for them, and its menu says them in words: a check and a square alone read as a box to tick. */
  const ActsMenu = (p: { acts: TaskActs }) => (
    <Menu align="end" offset={6} margin={8} popupStyle={menuBox()} popupStartingStyle={menuEnter()}
      trigger={<View role="button" testID="task-menu" accessibilityLabel={L("More", "更多")} hoverStyle={hovered()} style={{ width: size.control, height: size.control, borderRadius: corner.icon, alignItems: "center", justifyContent: "center" }}><Icon name="ellipsis" size={20} tint={colors.text} /></View>}>
      <MenuPanel>
        <If when={p.acts.can}><MenuRow testID="control-task" icon={p.acts.can === "resume" ? "play" : "pause"} label={p.acts.can === "resume" ? L("Go on", "继续") : L("Pause", "暂停")} onSelect={() => p.acts.control()} /></If>
        <MenuRow testID="finish-task" icon="check" label={L("Mark as done", "标记完成")} onSelect={() => p.acts.finish()} />
        <MenuRow testID="cancel-task" icon="close" danger label={L("Cancel task", "取消任务")} onSelect={() => p.acts.cancel()} />
      </MenuPanel>
    </Menu>
  );
  /** A task's Done and Cancel, as the bar's other small buttons. */
  const TaskActButtons = (p: { acts: TaskActs }) => (
    <If when={!p.acts.busy} else={<Text style={{ fontSize: textSize.note, color: colors.muted, paddingHorizontal: 6 }}>{L("Working…", "处理中…")}</Text>}>
      <If when={touch || !wide()} else={
        <View style={{ flexDirection: "row", alignItems: "center", gap: macHead() ? 4 : 6 }}>
          <IconButton testID="finish-task" label={L("Done", "完成")} icon="check" onPress={() => p.acts.finish()} />
          <IconButton testID="cancel-task" label={L("Cancel task", "取消任务")} icon="stop" onPress={() => p.acts.cancel()} />
        </View>
      }><ActsMenu acts={p.acts} /></If>
    </If>
  );
  const folded = (r: Route): Folded | null => {
    if (r.name === "task") return taskFolds()[r.id] ?? null;
    if (r.name !== "channel" || !headPassed() || !scope()) return null;
    const c = scoped();
    return { title: `# ${c?.name ?? scope()}`, detail: c?.goal ?? "", reveal: () => scrollTimeline(0) };
  };

  const reply = (ref: string, note?: string) => {
    replyNote.set(note ?? null);
    replyTo.set(ref);
    focusTeam();
  };

  // A message reads as sent at once but leaves a few seconds later, so 撤回 (or Mod+Z) can still take it back.
  const UNDO_MS = 5000;
  const holds = new Map<string, ReturnType<typeof setTimeout>>();
  /** The message the floating send status is about, sent while the reader was up in the history. Like its bubble, it reads
   *  as sent at once: the hold before delivery is ours (it keeps Undo open), so waiting for the hub would look like lag. */
  const statusId = signal<string | null>(null);
  let statusTimer: ReturnType<typeof setTimeout>;
  cleanup(() => clearTimeout(statusTimer));
  const sendStatus = computed((): SendState | null => {
    const id = statusId();
    if (!id) return null;
    return outbox().some((x) => x.id === id && x.state === "failed") ? "failed" : "sent";
  });
  effect(() => {
    const id = statusId();
    if (sendStatus()) {
      clearTimeout(statusTimer);
      statusTimer = setTimeout(() => { if (untracked(statusId) === id) statusId.set(null); }, SEND_STATUS_MS);
    }
  });
  // Back at the end, the message itself is in sight.
  effect(() => { if (atEnd()) untracked(() => statusId.set(null)); });
  function send(text: string, ref: string | null, id = `local:${crypto.randomUUID()}`, files: Attachment[] = [], silent = false, who?: Ask, card?: Outgoing["card"]) {
    const ts = sentAt(untracked(shown));
    const channel = untracked(scope) ?? undefined;
    outbox.update((o) => [...o.filter((x) => x.id !== id), { id, ts, text, ref, files, state: "held", channel, ...(who ? { ask: who } : {}), ...(card ? { card } : {}) }]);
    // answering a card is a quiet act: the reader stays where the card is. Reading further up, the
    // reader stays too, and a status above the composer says at once that the message is in the timeline.
    if (!silent) {
      // The list follows its end in the same frame; no glide on top, which would hold the message back.
      if (untracked(atEnd)) { cancelJump(); unseen.set(0); toEnd(); }
      else { clearTimeout(statusTimer); statusId.set(id); }
    }
    holds.set(id, setTimeout(() => { holds.delete(id); void deliver(id); }, UNDO_MS));
  }
  function deliverHeld() {
    return [...holds].map(([id, hold]) => {
      clearTimeout(hold);
      holds.delete(id);
      return deliver(id);
    });
  }
  // Leaving the app must not strand a message that already looks sent.
  effect(() => {
    if (lifecycle() !== "active") deliverHeld();
  });
  // An update restarts the app: what looks sent leaves first, and what is being typed comes back.
  async function restartToUpdate() {
    await Promise.allSettled(deliverHeld());
    const typed = [draft(), ...setAside.map((x) => x.text).reverse()].filter((x) => x.trim()).join("\n");
    if (typed) await Storage.setItem(KEYS.draft, typed);
    await updates.install();
    await Storage.removeItem(KEYS.draft); // the install failed: this run still holds the draft
  }
  Storage.getItem(KEYS.draft).then((v) => {
    if (!v) return;
    if (!untracked(draft)) draft.set(v);
    void Storage.removeItem(KEYS.draft);
  });
  /** What was being written to somebody else when a message came back to the box by Undo, the latest last: here again once the box is empty. */
  const setAside: { text: string; ref: string | null; note: string | null; files: Attachment[]; ask: Ask; on: string | null }[] = [];
  effect(() => {
    if (draft() || attachments().length) return;
    queueMicrotask(() => { // not while a message is still leaving the box
      if (untracked(draft) || untracked(attachments).length) return;
      const x = setAside.pop();
      if (!x) return;
      draft.set(x.text);
      replyNote.set(x.note);
      replyTo.set(x.ref);
      attachments.set(x.files);
      ask.set(x.ask);
      begunOn = x.on;
    });
  });
  function undo(id?: string) {
    const o = id ? outbox().find((x) => x.id === id) : [...outbox()].reverse().find((x) => x.state === "held");
    if (!o || !holds.has(o.id)) return false;
    if (untracked(statusId) === o.id) statusId.set(null);
    clearTimeout(holds.get(o.id));
    holds.delete(o.id);
    unreadWords.delete(o.id);
    outbox.update((list) => list.filter((x) => x.id !== o.id));
    if (o.card) chosen.set(o.card.ref); // back on the page, wherever it stood in the queue
    if (!/^[DLP]-[A-Z]?\d{4} \S+$/.test(o.text) || o.ref || o.files.length) {
      if (speech() !== "off") stopDictation(true); // its next words would take the box over
      // typed after it: stays, under it; but not where one of them is a reply, which the other words are no part of
      if ((draft().trim() || attachments().length) && replyTo() !== o.ref) {
        setAside.push({ text: draft(), ref: replyTo(), note: replyNote(), files: attachments(), ask: ask(), on: begunOn });
        draft.set("");
        attachments.set([]);
        ask.set({});
      }
      const since = draft();
      draft.set(since.trim() ? `${o.text}\n${since}` : o.text);
      if (replyTo() !== o.ref) { replyNote.set(null); replyTo.set(o.ref); }
      attachments.update((a) => [...o.files, ...a]);
      if (o.ask) ask.set(o.ask);
      composer?.focus();
    }
    return true;
  }
  async function deliver(id: string) {
    const o = outbox().find((x) => x.id === id);
    if (!o || o.state === "sending") return;
    keepWords(id);
    const { text, ref, files, channel, ask: who, card } = o;
    // pressed on a card settled elsewhere meanwhile (another device, a withdrawal): nothing is left to answer
    const st = untracked(hub.status);
    if (card && (answeredIds(untracked(hub.events), st?.decisions).has(card.ref) || (card.open && st && !waiting(st).some((d) => d.id === card.ref)))) return void outbox.update((l) => l.filter((x) => x.id !== id));
    if (o.state === "failed" && untracked(statusId) === id) statusId.set(null); // retried: nothing to say until it is known
    outbox.update((l) => l.map((x) => (x.id === id ? { ...x, state: "sending" } : x)));
    try {
      markSent(await hub.send(text, ref, files, false, id, channel, who ? { ask: who } : {}));
      delivered.update((d) => [...d.slice(-50), o]); // until the hub's own event arrives
      outbox.update((o) => o.filter((x) => x.id !== id));
    } catch (e) {
      const refused = e instanceof SendError && e.status >= 400 && e.status < 500;
      outbox.update((o) => o.map((x) => (x.id === id ? { ...x, state: "failed", why: e instanceof Error ? e.message : undefined, ...(refused ? { byHand: true } : {}) } : x)));
      // its bubble says so too, but the reader up in the history cannot see it
      if (!untracked(atEnd) && untracked(outbox).some((x) => x.id === id) && (channel ?? null) === untracked(scope)) statusId.set(id);
    }
  }
  // Connected again: an answer that did not get through goes out once more by itself, and only once. The hub knows each
  // message by its id, so none counts twice. Files would be stored anew with every try: those wait for a press.
  effect(() => {
    if (!hub.links()) return;
    untracked(() => {
      const done = answeredIds(hub.events(), hub.status()?.decisions), open = new Set(waiting(hub.status()).map((d) => d.id));
      const again = unsent().filter((o) => {
        const ref = cardOf(o);
        if (!ref || o.files.length || o.byHand || ref === replyTo()) return false; // or the owner is writing another answer to it
        return !!o.card || ((open.has(ref) || ref.startsWith("L-")) && !done.has(ref)); // a sign-in is never on the hub's list; a pressed one whose card was settled meanwhile is let go by `deliver`
      }).map((o) => o.id);
      if (!again.length) return;
      outbox.update((l) => l.map((o) => (again.includes(o.id) ? { ...o, byHand: true } : o)));
      for (const id of again) void deliver(id);
    });
  });
  // Commands: a draft of "/<query>" lists the built-in and saved commands; Return runs the first one.
  const slash = () => slashQuery(draft());
  const commands = () => { const q = slash(); return q == null ? [] : commandItems(settings.view(), q).slice(0, 8); };
  /** The command Return runs: Up and Down move it, a new query starts it over at the first. */
  const cmdSel = signal(0);
  effect(() => { slash(); cmdSel.set(0); });
  const pickedCommand = () => commands()[Math.min(cmdSel(), commands().length - 1)];
  // read each time the list opens: a command changed on another device must not send its old words
  const choosing = computed(() => slash() != null);
  let commandsRead = Promise.resolve(true);
  /** Messages made from a command whose words are still being read, with its name. */
  const unreadWords = new Map<string, string>();
  /** Such a message goes out as it is. */
  const keepWords = (id: string) => {
    const name = unreadWords.get(id);
    if (unreadWords.delete(id)) settings.toast.show(L(`Couldn’t read the newest words of “/${name}” in time. It goes out with those this device has.`, `没来得及读到「/${name}」的最新内容，按这台设备上的内容发出。`), "danger");
  };
  effect(() => { if (choosing()) commandsRead = untracked(settings.load); });
  function runCommand(c: CommandItem) {
    draft.set("");
    inputHeight.set(28);
    if (c.action === "update-fleet") return void updateAllMachines(hub);
    if (!c.text) return;
    const id = `local:${crypto.randomUUID()}`;
    send(c.text, null, id);
    // sent before they were read: the message is still held here for Undo, and takes the words as they are now
    unreadWords.set(id, c.name);
    void commandsRead.then((read) => {
      if (!read) return keepWords(id);
      if (!unreadWords.delete(id)) return;
      const now = savedCommands(untracked(settings.view)).find((x) => x.name === c.name)?.text;
      if (now) outbox.update((l) => l.map((o) => (o.id === id && o.state === "held" ? { ...o, text: now } : o)));
    });
  }

  /** The card on screen as the message was begun: a bare "B" is for that one, also when another came up before it was sent. */
  let begunOn: string | null = null;
  effect(() => { begunOn = draft() ? begunOn ?? untracked(target) : null; });
  effect(() => { chosen(); begunOn = untracked(draft) ? untracked(target) : null; }); // turned to another card: it is for that one
  /** An answer that did not get through is replaced by the next one to the same card, not sent as well. */
  const replaceUnsent = (ref: string | null) => { if (ref) outbox.update((l) => l.filter((o) => o.state !== "failed" || cardOf(o) !== ref)); };

  function submit() {
    if (speech() !== "off") stopDictation(true);
    if (slash() != null && commands().length && !attachments().length) return runCommand(pickedCommand()!);
    const v = draft().trim();
    const files = attachments();
    if (!v && !files.length) return;
    const who = !replyTo() && askSummary(ask()) ? ask() : undefined;
    // A bare choice ("1", "B", "1,3", "全部") answers the decision the keyboard is on, never becomes a new task.
    const r = replyTo() ?? (!files.length && !who && /^([1-9](\s*[,，]\s*[1-9])*|[A-Za-z]|全部|都不要)$/.test(v) ? (queue().some((w) => w.ref === begunOn) ? begunOn : target()) : null);
    draft.set("");
    replyTo.set(null);
    attachments.set([]);
    attachNote.set(null);
    ask.set({});
    askOpen.set(false);
    inputHeight.set(28);
    const id = `local:${crypto.randomUUID()}`;
    replaceUnsent(cardOf({ text: v, ref: r }));
    composerSent.add(id);
    send(v, r, id, files, false, who);
    letGo();
  }
  /** The card the owner turned to is answered: should it come back by itself, it is not one they turned to. */
  const letGo = () => { if (chosen() && !queue().some((w) => w.ref === chosen())) chosen.set(null); };

  // Images the owner attaches: pasted, dropped on the window, or picked.
  const files = createAttachments();
  const { list: attachments, note: attachNote, attach, unattach, attachUris, paste } = files;
  /** The attached images, to page through full size. */
  const imageAttachments = () => attachments().filter((a) => a.type.startsWith("image/"));
  const viewAttachment = (id: string) => {
    const images = imageAttachments();
    void openMedia(images.map((a) => ({ src: a.preview, name: a.name })), images.findIndex((a) => a.id === id));
  };
  // A file drag over the window: null when none, else the offered files (empty until the shell reports them).
  const dropping = signal<string[] | null>(null);
  // Dictation (语音输入): nsh-extra's Speech, which uses the system recognizer in the native apps and
  // the browser's speech recognition on the web. Its words land in the composer where the caret was
  // (or at the end), live as they are heard; nothing is sent. Where it is unavailable, there is no button.
  const canDictate = signal(false);
  const speech = signal<"off" | "on" | "stopping">("off");
  /** The light circles the composer as long as something is under way: dictation, or a sent message not yet delivered. */
  const busy = computed(() => {
    if (speech() === "on") return true;
    const here = scope() ?? null;
    return outbox().some((o) => composerSent.has(o.id) && (o.state === "held" || o.state === "sending") && (o.channel ?? null) === here);
  });
  effect(() => {
    const on = busy() && !reduceMotion();
    untracked(() => {
      const lit = sweeps().length > 0;
      if (on) {
        clearTimeout(sweepTimer);
        sweepUntil.set(1e6);
        if (!lit) { sweepStart = Date.now(); sweeps.set([++sweepId]); }
        return;
      }
      if (!lit || sweepUntil() < 1e6) return;
      for (const id of composerSent) if (!outbox().some((o) => o.id === id && (o.state === "held" || o.state === "sending"))) composerSent.delete(id);
      // Finish fading from where the light is now, and never cut short its first lap.
      const now = (Date.now() - sweepStart) / 1000;
      const until = Math.max(now + 0.18 * beamDuration / 1000, beamDuration / 1000);
      sweepUntil.set(until);
      sweepTimer = setTimeout(() => sweeps.set([]), (until - now) * 1000);
    });
  });
  let session: SpeechSession | null = null;
  void Speech.available()
    .catch(() => false)
    .then((ok) => canDictate.set(ok));
  let caret: { start: number; end: number } | null = null;
  let before = "";
  let after = "";
  let dictated = ""; // the draft as dictation last left it: anything else is the owner typing
  /** The recognizer's language: the device's Chinese, else Mandarin (the team is written to in Chinese). */
  const speechLang = () => {
    const l = String(locale() ?? "");
    return /^zh\b/i.test(l) ? l : "zh-CN";
  };
  const speechError = (e: string) =>
    e === "not-allowed" || e === "service-not-allowed" ? (platform.os === "web" ? L("No microphone permission. Allow the microphone in your browser settings.", "没有麦克风权限，请在浏览器设置里允许使用麦克风") : L("No microphone or speech recognition permission. Allow it in System Settings.", "没有麦克风或语音识别权限，请在系统设置里允许"))
      : e === "no-speech" ? L("Didn’t hear anything", "没有听到声音")
      : e === "audio-capture" ? L("No microphone found", "找不到麦克风")
      : e === "network" ? L("Speech recognition needs a network connection", "语音识别需要联网")
      : e === "language-not-supported" ? L("This device doesn’t support Chinese speech recognition", "这台设备不支持中文语音识别")
      : e === "unavailable" ? L("Voice input isn’t available on this device", "这台设备不能语音输入")
      : L("Voice input failed", "语音输入出错了");
  /** The whole transcript so far (final and still-being-heard words). */
  const heard = (text: string) => {
    if (untracked(speech) === "off") return;
    const words = text.trim();
    // a space between Latin words, none in Chinese
    const gap = /[A-Za-z0-9.,!?;:]$/.test(before) && /^[A-Za-z0-9]/.test(words) ? " " : "";
    const head = before + gap + words;
    dictated = head + after;
    draft.set(dictated);
    composer?.setSelection(head.length, head.length);
  };
  const ended = (error?: string | null) => {
    if (untracked(speech) === "off") return;
    speech.set("off");
    if (error) attachNote.set(speechError(error));
  };
  function startDictation() {
    const v = draft();
    const start = Math.min(caret?.start ?? v.length, v.length);
    const end = Math.min(Math.max(caret?.end ?? v.length, start), v.length);
    before = v.slice(0, start);
    after = v.slice(end);
    dictated = v;
    attachNote.set(null);
    speech.set("on");
    try {
      const s = Speech.start({ lang: speechLang() });
      session = s;
      s.on("result", (r) => session === s && heard(r.text));
      s.on("end", (e) => {
        if (session !== s) return;
        session = null;
        ended(e.error);
      });
    } catch {
      session = null;
      speech.set("off");
      attachNote.set(L("Couldn’t start voice input", "无法开始语音输入"));
    }
  }
  /** Stop listening: the words still being heard arrive first, unless `drop` (the draft was sent or edited). */
  function stopDictation(drop = false) {
    if (drop) {
      speech.set("off");
      if (session) { const s = session; session = null; s.abort(); }
    } else {
      speech.set("stopping");
      session?.stop();
    }
  }
  /** The mic / stop button: start, stop (keeping the words), and if the recognizer hangs while finishing, a second press ends it. */
  const toggleDictation = () => (speech() === "off" ? startDictation() : stopDictation(speech() === "stopping"));
  cleanup(() => {
    if (untracked(speech) !== "off") stopDictation(true);
  });

  const canSend = () => !!draft().trim() || attachments().length > 0;
  const compactComposer = () => !focused() && !draft() && !attachments().length && !replyTo() && speech() === "off" && !askOpen() && !askSummary(ask());
  const answer = (ref: string, c: string) => {
    if (untracked(answeredAll).has(ref)) return; // a second press before the card has locked
    clearNotification(ref);
    replaceUnsent(ref);
    const sent = send(`${ref} ${c}`, null, undefined, [], true, undefined, { ref, choice: c, open: waiting(untracked(hub.status)).some((d) => d.id === ref) });
    letGo();
    return sent;
  };
  /** A card that has only just taken another's place on Today takes no answer yet: the press was meant for the one before it. */
  let cardSince = 0, wasShown: { ref: string; id?: string } | null = null;
  effect(() => {
    const ref = target(), id = queue().find((w) => w.ref === ref)?.event?.id;
    const other = !!ref && !!wasShown && (ref !== wasShown.ref ? ref !== untracked(chosen) /* one the owner turned to is meant */ : !!id && !!wasShown.id && id !== wasShown.id);
    if (other) cardSince = Date.now();
    wasShown = ref ? { ref, id } : null;
  });
  const answerToday = (ref: string, c: string) => { if (ref === untracked(target) && Date.now() - cardSince >= CARD_SETTLE_MS) return answer(ref, c); };
  /** The answer that can still be taken back on Today, the newest first. */
  const lastAnswer = computed(() => outbox().findLast((o) => !!o.card && o.state === "held"));

  function pick(ref: string) {
    clearNotification(ref);
    if (untracked(queue).some((w) => w.ref === ref)) {
      chosen.set(ref);
      if (untracked(top).name !== "today") nav.setRoutes([TODAY]);
      return;
    }
    // answered, or not a card at all: where it was said
    jumping = ref;
    atEnd.set(false);
    const back = !untracked(onChannel);
    goChat();
    if (untracked(scope) && !untracked(shown).some((e) => e.ref === ref)) scope.set(null);
    setTimeout(() => toCard(ref, 4), back ? 120 : 0);
  }
  decideLink = (ref, card) => {
    if (card) carried.set(card);
    pick(ref);
  };
  /** A message found by the search, in its place in the conversation. */
  function showMessage(id: string) {
    jumping = id;
    atEnd.set(false);
    scope.set(null);
    goChat();
    setTimeout(() => {
      const at = shown().findIndex((e) => e.id === id);
      if (at >= 0 && shown().length - at > untracked(limit)) limit.set(shown().length - at);
      if (jumping === id) jumping = null;
      scrollTimeline(timeline().findIndex((row) => "event" in row && row.event.id === id));
    }, 160);
  }
  /** Virtualized cards can be off screen; locate the row by identity instead of measuring a view. */
  function toCard(ref: string, tries: number) {
    const at = shown().findIndex((e) => e.ref === ref && isAsk(e));
    if (at >= 0 && shown().length - at > untracked(limit)) limit.set(shown().length - at); // older than the page: show it
    const index = timeline().findIndex((row) => "event" in row && row.event.ref === ref && isAsk(row.event));
    if (index >= 0 && scroller) {
      scrollTimeline(index);
      if (jumping === ref) jumping = null;
    } else if (tries > 0 && !scroller) {
      setTimeout(() => toCard(ref, tries - 1), 80);
    } else {
      if (jumping === ref) jumping = null;
    }
  }

  // Opened from a notification (`?ref=`), or one clicked while the app is open: show that event.
  let openRef = props.openRef ?? null;
  effect(() => {
    const loaded = hub.loaded();
    if (!openRef || !loaded) return;
    const ref = openRef;
    openRef = null;
    setTimeout(() => pick(ref), 300);
  });
  if (host.available()) {
    host.on("open", (p) => {
      const ref = (p as { ref?: string | null } | null)?.ref;
      if (ref) setTimeout(() => pick(ref), 50);
    });
  }
  // The app's badge and the page's title count the decisions waiting. iOS needs the permission, so it follows that too.
  effect(() => {
    const n = waitingCount();
    push.info();
    if (hub.loaded()) setBadge(n);
  });
  if (systemNotifications()) {
    // A press can start the app; before the timeline loads the effect above opens it.
    cleanup(Notifications.on("press", ({ id }) => {
      if (id.startsWith("zeno:")) return;
      if (untracked(hub.loaded)) setTimeout(() => pick(id), 50);
      else openRef = id;
    }));
    // Back in the app: the owner may have changed the permission in the system's settings.
    effect(() => {
      if (lifecycle() === "active") void push.refresh();
    });
    // While the app is not in front, what would reach a browser as Web Push shows as a system notification. What comes in together
    // (the app was away, or a computer sends all it has) is told once, however much it is; only a card that waits for an answer has a
    // notification of its own, which opens it and goes when it is answered.
    const MANY = "zeno:many";
    type Told = { id: string; title: string; body: string };
    let came: HubEvent[] = [], many = 0, telling: ReturnType<typeof setTimeout> | undefined;
    hub.onArrival((fresh, _, rest) => {
      if (rest || untracked(lifecycle) === "active" || !untracked(push.info)?.subscribed) return;
      came.push(...fresh);
      telling ??= setTimeout(() => void tell(), TELL_MS);
    });
    cleanup(() => clearTimeout(telling));
    effect(() => { if (lifecycle() === "active") { many = 0; closeNotification(MANY); } });
    async function tell() {
      const all = came, done = untracked(answered);
      came = []; telling = undefined;
      const left = all.filter((e, i) => notificationFor(e, {}) && !(isAsk(e) && done.has(e.ref!)) && !readElsewhere(e, all.slice(i + 1)));
      if (!left.length) return;
      const r = await hub.api("GET", "/api/settings"), prefs = (r.data.current as { notify_prefs?: NotifyRules } | undefined)?.notify_prefs ?? {};
      if (untracked(lifecycle) === "active") return;
      const settled = untracked(answered), rules = { ...prefs, lang: lang() }, cards = new Map<string, Told>(), others = new Map<string, Told>();
      for (const e of left) {
        const note = notificationFor(e, rules);
        if (!note) continue;
        if (!isAsk(e)) others.set(e.ref ?? e.id, { ...note, id: e.ref ?? `zeno:${e.kind}` });
        else if (!settled.has(e.ref!)) cards.set(e.ref!, { ...note, id: e.ref! });
      }
      const said = [...others].flatMap(([ref, n]) => (cards.has(ref) ? [] : [n])), one = said.at(-1); // about a card that is told itself
      if (said.length > 1) {
        many += said.length;
        show({ id: MANY, title: hub.behind() ? L(`${many}+ new messages`, `${many}+ 条新消息`) : L(`${many} new messages`, `${many} 条新消息`), body: one!.title === "Zeno" ? one!.body : L(`${one!.title}: ${one!.body}`, `${one!.title}：${one!.body}`) });
      } else if (one) show(one);
      for (const card of cards.values()) show(card);
    }
    function show({ id, title, body }: Told) {
      showing.add(id);
      void Notifications.show({ id, title, body, silent: true }); // Zeno is quiet: the notification alone, no sound
    }
    // Answered, here or on another device: the notification has done its job.
    effect(() => {
      const done = answered();
      for (const id of [...showing]) if (done.has(id)) closeNotification(id);
    });
  }
  // A new decision while the app is open: a quiet toast and a short vibration.
  const toast = signal<{ ref: string; text: string } | null>(null);
  const toastShown = fading(toast);
  let known: Set<string> | null = null;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(toastTimer));
  effect(() => {
    const asks = pending();
    if (!hub.loaded()) return;
    if (!known) {
      known = new Set(asks.map((e) => e.ref!));
      return;
    }
    const fresh = asks.filter((e) => !known!.has(e.ref!));
    for (const e of asks) known.add(e.ref!);
    if (!fresh.length) return;
    const e = fresh[fresh.length - 1];
    toast.set({ ref: e.ref!, text: e.text.split("\n")[0].replace(/[*`]/g, "").slice(0, 80) });
    hostCall("vibrate");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.set(null), 6000);
  });
  /** J / K and "next one first": another of the things that wait, round and round. */
  function step(by: number) {
    const q = queue();
    if (!q.length) return;
    const at = Math.max(0, q.findIndex((w) => w.ref === target()));
    pick(q[untracked(top).name === "today" ? (at + by + q.length) % q.length : at]!.ref);
  }
  /** A number takes that option of the card on the Today page. */
  function choose(n: number) {
    const e = queue().find((w) => w.ref === target())?.event;
    if (!e || top().name !== "today") return;
    const c = choicesOf(e)[n];
    if (c) answerToday(e.ref!, c);
  }
  /** 记忆, from the account menu. */
  const openRules = () => show({ name: "rules" });
  const openSettingsAt = (tab: "github" | "claude" | "commands") => {
    if (!wide()) return nav.push({ name: "settings", section: tab });
    settings.tab.set(tab);
    show(TEAM);
  };
  const openTeam = () => {
    if (wide()) show(TEAM);
    else nav.setRoutes([TEAM]);
  };
  /** A page of the first level: the window's column, or a phone's tabs. */
  const go = (p: PageKey) => {
    if (p === "prs") return openPrs();
    if (p === "team") return openTeam();
    if (p === "today" || p === "chat") return nav.setRoutes([p === "chat" ? CHANNEL : TODAY]);
    if (!untracked(wide) && p === "tasks") return nav.setRoutes([TASKS]);
    show(p === "tasks" ? TASKS : { name: p });
  };
  const page = (): PageKey => {
    const r = nav.routes(), at = (r[0]!.name === "today" || (wide() && r.length > 1) ? r[1] : r[0])?.name;
    switch (at) {
      // opened from today or the conversation, a thing's own page is still theirs: back returns there
      case undefined: case "host": case "task": case "pr": return r[0]!.name === "channel" ? "chat" : "today";
      case "channel": return "chat";
      case "tasks": return "tasks";
      case "prs": return "prs";
      case "reports": return "reports";
      case "search": return "search";
      default: return "team";
    }
  };
  /** The tab a phone's bar marks: also while a page opened from it comes or goes over it, whatever that page is. */
  const tabShown = (): PageKey => { const { name } = nav.tab(); return name === "channel" ? "chat" : name as PageKey; };
  const tabsHeight = signal(0);
  // The tray menu counts the decisions waiting and opens the one the keys act on, or the team settings.
  effect(() => props.onTray?.({ pending: waitingCount(), review: () => { const ref = untracked(target); if (ref) pick(ref); }, settings: openTeam }));
  cleanup(() => props.onTray?.(null));
  // The application menu runs the same commands as the keys below (and names their keystrokes).
  effect(() => props.onMenu?.({
    conversation: roomy() ? talkOpen() : onChannel(),
    pending: waitingCount(),
    settings: openTeam,
    toggleConversation: toggleTalk,
    channel: () => openScope(null),
    tasks: () => show({ name: "tasks" }),
    memory: () => openRules(),
    next: () => step(1),
    previous: () => step(-1),
    reply: () => { const ref = untracked(target); if (ref) reply(ref); },
    bottom: jumpToEnd,
    compose: focusBox,
    shortcuts: () => help.set(true),
  }));
  cleanup(() => props.onMenu?.(null));

  /** The conversation's own keys rest while a dialog is over it. */
  const uncovered = (run: () => unknown) => () => { if (!untracked(layers).length) run(); };
  // Shortcuts. Single keys never fire while typing (`notEditing`).
  keymap.bind("mod+enter", uncovered(submit), { when: "always" });
  keymap.bind("mod+k", focusBox, { when: "always" });
  // Mod+Z recalls a held message only while the draft is empty and one is held; otherwise the key stays with the
  // composer, whose own undo / redo must keep working.
  effect(() => {
    if (draft() || !outbox().some((o) => o.state === "held")) return;
    const off = keymap.bind("mod+z", () => { undo(); }, { when: "always" });
    cleanup(off);
  });
  keymap.bind("mod+,", openTeam, { when: "always" });
  keymap.bind("mod+b", toggleTalk, { when: "always" });
  keymap.bind("mod+shift+p", openPrs, { when: "always" });
  keymap.bind("mod+shift+f", () => show({ name: "search" }), { when: "always" });
  keymap.bind("mod+shift+l", toggleTheme, { when: "always" });
  keymap.bind(
    {
      "/": focusBox,
      "shift+/": () => help.set(!untracked(help)),
      j: uncovered(() => step(1)),
      k: uncovered(() => step(-1)),
      r: uncovered(() => target() && reply(target()!)),
      g: jumpToEnd,
      "shift+g": jumpToEnd,
      ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(i + 1), uncovered(() => choose(i))])),
    },
    { when: "notEditing" },
  );
  // The same moves with Alt work while typing, so the cursor never has to leave the composer.
  keymap.bind(
    {
      "alt+j": uncovered(() => step(1)),
      "alt+k": uncovered(() => step(-1)),
      "alt+r": uncovered(() => target() && reply(target()!)),
      "alt+g": jumpToEnd,
      ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`alt+${i + 1}`, uncovered(() => choose(i))])),
    },
    { when: "always" },
  );
  // Escape is NSH's: it closes the newest menu, alert or dialog, else leaves the focused field, else goes back a page. A
  // binding takes the key from all of them, so it exists only while there is something NSH does not do by itself. The command
  // list has its own. Touch devices with a hardware keyboard do not leave a field or a page by themselves.
  const cancel = (): (() => void) | undefined => {
    const top = layers().at(-1);
    if (top) return top.appCloses ? top.close : undefined;
    if (slash() != null) return undefined;
    if (replyTo()) return () => replyTo.set(null);
    if (askOpen() && onChannel()) return () => askOpen.set(false);
    if (touch && focused()) return () => composer?.blur();
    if (touch && nav.routes().length > 1) return () => nav.pop();
  };
  effect(() => {
    const run = cancel();
    if (run) cleanup(keymap.bind("escape", run, { when: "always" }));
  });

  /** The press that just began is on the message box. */
  let onBox = false;
  /** One beside it folds the send options away, what was picked kept; not one on a list of choices open over them. */
  const pressed = () => {
    if (!untracked(askOpen) || untracked(layers).length) return;
    onBox = false;
    setTimeout(() => { if (!onBox) askOpen.set(false); }, 0);
  };

  /** The channel: the timeline and the composer. */
  const channelPage = () => (
    <View style={{ flex: 1, flexDirection: "row", minWidth: 0 }}>
      <View testID="conversation" style={{ flex: 1, minWidth: 0, backgroundColor: wide() ? "transparent" : colors.background, paddingBottom: touch && !wide() ? 0 : keyboardFrame().height }}>
          <View
            testID="composer-area"
            style={{ flex: 1 }}
          >
            <List
              testID="timeline"
              each={timeline()}
              fadingEdgeLength={{ start: 16, end: 20 }}
              viewabilityConfig={{ minimumViewTime: VIEWED_MS }}
              onViewableItemsChange={({ viewableItems }) => {
                firstVisibleRow = viewableItems.reduce((m, t) => Math.min(m, t.index ?? Infinity), Infinity);
                lastVisibleRow = viewableItems.reduce((m, t) => Math.max(m, t.index ?? -1), -1);
                visibleMessages.set({ scope: untracked(scope), events: viewableItems.flatMap((t) => "event" in t.item ? [t.item.event] : []), rows: [firstVisibleRow, lastVisibleRow] });
              }}
              alignment="bottom"
              maintainVisibleContentPosition={{ autoscrollToBottomThreshold: AT_END }}
              estimatedItemSize={120}
              contentStyle={{ paddingTop: wide() ? 24 : 12, paddingBottom: composerHeight() + 16 }}
              keyExtractor={(row) => row.key}
              ref={(r) => { scroller = r; }}
              onLayout={({ bounds }) => { timelineHeight = Math.max(1, bounds.size.height); }}
              onTouchStartCapture={() => {
                cancelJump();
                // Ends typing, so J / K / R and the digits act on the decision pressed. The web does this by itself.
                if (platform.os !== "android" && platform.os !== "web" && focused()) composer?.blur();
              }}
              style={{ flex: 1, opacity: opening.content }}
              scrollEventThrottle={100}
              keyboardShouldPersistTaps="handled"
              onScroll={(ev) => {
                const end = ev.contentSize.height - ev.offset.y - ev.size.height <= AT_END;
                if (end !== untracked(atEnd)) atEnd.set(end);
                if (end) unseen.set(0);
                const passed = ev.offset.y > (wide() ? 24 : 12) + CHANNEL_HEAD;
                if (passed !== untracked(headPassed)) headPassed.set(passed);
              }}
              empty={() => <View style={{ width: "100%", maxWidth: size.column + gutter() * 2, alignSelf: "center", paddingHorizontal: gutter(), paddingTop: wide() ? 24 : 12, paddingBottom: composerHeight() + 16 }}>
                <If when={!hub.loaded()}>
                  <Skeleton testID="chat-reading" label={L("Loading", "正在读取")} rows={6} />
                </If>
                <If when={hub.loaded() && shown().length === 0}>
                  <View testID="chat-empty" style={{ paddingTop: 8 }}>
                    <Text style={{ fontSize: textSize.body, lineHeight: 23, color: colors.muted }}>{hub.conn() === "offline" ? L("What was said shows here once Zeno is reached.", "连上 Zeno 后，说过的话会显示在这里。") : L("Tell the team what you need done. It answers here.", "把要做的事告诉团队，它会在这里回你。")}</Text>
                  </View>
                </If>
              </View>}
            >
              {(item) => (
                <View style={{ width: "100%", maxWidth: size.column + gutter() * 2, alignSelf: "center", paddingHorizontal: gutter() }}>
                <Each of={[item()]} key={(r) => ("event" in r ? r.event.id : r.key)}>
                  {(r) => {
                    const row = r();
                    if ("head" in row) {
                      return (
                        <View>
                          <ChannelHeader channels={channels} slug={row.head} />
                          <If when={shown().length === 0}>
                            <View testID="channel-empty" style={{ gap: 6, paddingVertical: 16 }}>
                              <Text style={{ fontSize: textSize.body, fontWeight: "600", color: colors.text }}>{L(`This is the start of #${scoped()?.name ?? row.head}`, `这里是 #${scoped()?.name ?? row.head} 的开始`)}</Text>
                              <Text style={{ fontSize: textSize.note, lineHeight: 21, color: colors.muted }}>{L("Results and decisions for this topic land here. What you say here stays here, out of the main chat.", "这个话题的结果和决定会出现在这里。在这里说的话只留在这里，不进主会话。")}</Text>
                            </View>
                          </If>
                        </View>
                      );
                    }
                    if ("more" in row) {
                      return (
                        <View style={{ alignItems: "center", marginTop: 16, marginBottom: 4 }}>
                          <Button testID="timeline-more" label={L(`Load earlier messages (${row.more})`, `加载更早的消息（还有 ${row.more} 条）`)} variant="secondary" onPress={() => limit.set(untracked(limit) + PAGE)} />
                        </View>
                      );
                    }
                    if ("thinking" in row) return <ThinkingRow since={owed()?.event.ts ?? ""} />;
                    if ("unread" in row) {
                      return (
                        <View testID="unread" style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 16, marginBottom: 4 }}>
                          <View style={{ flex: 1, height: 1, backgroundColor: alpha(colors.text, 0.3) }} />
                          <Text testID="unread-label" style={{ fontSize: textSize.small, fontWeight: "600", color: colors.text }}>{L("New messages", "以下为新消息")}</Text>
                          <View style={{ flex: 1, height: 1, backgroundColor: alpha(colors.text, 0.3) }} />
                        </View>
                      );
                    }
                    if ("day" in row) {
                      return (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 24, marginBottom: 8 }}>
                          <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
                          <Text style={{ fontSize: textSize.note, fontWeight: "500", color: colors.faint }}>{dayLabel(row.day)}</Text>
                          <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
                        </View>
                      );
                    }
                    const arriving = timelineWindow.takeArrival(row.event.id) && !reduceMotion();
                    if (row.event.kind === "owner") {
                      const out = () => outbox().find((o) => o.id === row.event.id);
                      // Just sent: readable in its place from the first frame, with only a small settle. Fading in, or
                      // rising from behind the composer, leaves an empty gap where the message should be: it looks like lag.
                      const sent = arriving && untracked(out) !== undefined;
                      const entrance = arriving ? createMotion({
                        enter: sent
                          ? { keyframes: { translateY: [8, 0], scale: [0.97, 1] }, duration: duration.settle, easing: curve.in }
                          : { keyframes: { opacity: [0, 1], translateY: [8, 0] }, duration: duration.settle, easing: curve.in },
                      }) : undefined;
                      return <View testID={sent ? "sent-entrance" : undefined} style={[entrance?.style ?? null, { transformOrigin: "right bottom" }]}><OwnerBubble hub={hub} event={row.event} out={out()} onRetry={() => void deliver(row.event.id)} onRecall={() => undo(row.event.id)} onRef={pick} /></View>;
                    }
                    const entrance = arriving ? createMotion({
                      enter: { keyframes: { opacity: [0, 1], translateY: [8, 0] }, duration: duration.settle, easing: curve.in },
                    }) : undefined;
                    return (
                      <View style={entrance?.style}>
                        <Message
                          hub={hub}
                          event={row.event}
                          answered={answered}
                          target={target}
                          going={(ref) => outbox().find((o) => o.state !== "failed" && cardOf(o) === ref)}
                          onAnswer={answer}
                          onReply={reply}
                          onAct={() => (/^T-/.test(row.event.ref ?? "") && openProposal(hub.events(), row.event.ref)?.id === row.event.id ? (what) => discussTask(row.event.ref!, what) : undefined)}
                          selection={proposalSelection}
                          last={() => latest() === row.event.id}
                          taskRef
                          unread={() => reads.loaded() && !isRead(row.event, reads.state())}
                          onToggleRead={() => reads.toggle(row.event)}
                        />
                      </View>
                    );
                  }}
                </Each>
                </View>
              )}
            </List>

            <If when={bottom.value()}>{(b) => (
              <View style={{ position: "absolute", left: 0, right: 0, bottom: composerHeight() + 4, paddingVertical: 4, alignItems: "center", pointerEvents: "box-none" }}>
                <View
                  testID="to-end"
                  role="button"
                  accessibilityLabel={L("Back to bottom", "回到底部")}
                  onPress={jumpToEnd}
                  hoverStyle={{ opacity: 0.92 }}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    height: 38,
                    paddingHorizontal: 16,
                    ...clearGlassPill({ radius: 19, interactive: true, tone: b().fresh ? "accent" : "neutral" }),
                    ...bottom.look(),
                  }}
                >
                  <Icon name="arrow-down" size={15} tint={b().fresh ? colors.onAccent : colors.text} />
                  <Text style={{ fontSize: textSize.note, fontWeight: "600", color: b().fresh ? colors.onAccent : colors.text }}>
                    {b().fresh ? L(`${b().fresh} new message${b().fresh === 1 ? "" : "s"}`, `${b().fresh} 条新消息`) : L("Back to bottom", "回到底部")}
                  </Text>
                  <If when={!touch}>
                    <Text style={{ fontSize: textSize.small, color: b().fresh ? alpha(colors.onAccent, 0.78) : colors.faint }}>G</Text>
                  </If>
                </View>
              </View>
            )}</If>

            {/* keyed by the message: a second one sent while this shows gets its own */}
            <Each of={statusId() ? [statusId()!] : []} key={(id) => id}>{() => (
              <View style={{ position: "absolute", left: 0, right: 0, bottom: composerHeight() + (!atEnd() && shown().length > 0 ? 50 : 4), paddingVertical: 4, alignItems: "center", pointerEvents: "none" }}>
                <SendStatusPill state={sendStatus() ?? "sent"} />
              </View>
            )}</Each>

          {/* The composer floats over the timeline, which scrolls on under its glass. */}
          <View
            onLayout={({ bounds }) => composerHeight.set(bounds.size.height)}
            style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: wide() ? 16 : 10, paddingTop: 4, paddingBottom: wide() ? 16 : 10, pointerEvents: "box-none" }}
          >
            <View style={{ width: "100%", maxWidth: size.column, alignSelf: "center", gap: 8, pointerEvents: "box-none" }}>
              <If when={hub.conn() === "blocked"}>
                <View style={{ gap: 6, paddingHorizontal: 14, paddingVertical: 10, ...noticeGlass(radius.inset) }}>
                  <Text style={{ fontSize: textSize.note, color: colors.danger }}>
                    {L(`This device's public IP ${hub.blockedIp()} isn't on the Worker's allow-list (HUB_ALLOW_IPS). Add it under Settings › IP allow-list on a device that can connect (or on the host); Zeno reconnects by itself.`,
                      `这台设备的出口 IP ${hub.blockedIp()} 不在 IP 白名单里。在能连上的设备的 设置 › IP 白名单 里把它加进去（或在主机上改 HUB_ALLOW_IPS），Zeno 会自动重连。`)}
                  </Text>
                  <View style={{ flexDirection: "row" }}>
                    <Button label={L("Copy IP", "复制 IP")} onPress={() => void Clipboard.writeText(hub.blockedIp())} />
                  </View>
                </View>
              </If>
              <If when={lost.value()}>{(c) => (
                // A floating pill of glass, like 回到底部 and 已发送 above it, so the notices over the timeline read as one set.
                <View
                  testID="connection-notice"
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    alignSelf: "center",
                    maxWidth: "100%",
                    gap: 8,
                    minHeight: 38,
                    paddingLeft: 16,
                    paddingRight: c() === "unauthorized" ? 4 : 16,
                    paddingVertical: 4,
                    ...noticeGlass(19),
                    ...lost.look(),
                  }}
                >
                  <If when={c() === "offline"}><Spinner size={12} tint={colors.warn} /></If>
                  <Text style={{ flexShrink: 1, fontSize: textSize.note, fontWeight: "500", color: c() === "unauthorized" ? colors.danger : colors.warn }}>
                    {c() === "unauthorized" ? L("Your session expired. Please sign in again.", "登录已过期，请重新登录。") : troubleText(hub)}
                  </Text>
                  <If when={c() === "unauthorized"}>
                    <Button size="sm" label={L("Sign in again", "重新登录")} variant="danger" onPress={props.onConnection} />
                  </If>
                </View>
              )}</If>
              <If when={slash() != null}>
                <CommandList
                  items={commands()}
                  selected={commands().length ? Math.min(cmdSel(), commands().length - 1) : -1}
                  touch={touch}
                  onHover={(i) => cmdSel.set(i)}
                  onMove={(d) => { const n = untracked(commands).length; if (n) cmdSel.set((untracked(cmdSel) + d + n) % n); }}
                  onRun={(c) => runCommand(c)}
                  onClose={() => draft.set("")}
                  onManage={() => {
                    draft.set("");
                    openSettingsAt("commands");
                  }}
                />
              </If>
              <View
                testID="composer-box"
                onTouchStartCapture={() => { onBox = true; }}
                style={{
                  flexDirection: "column",
                  alignItems: "stretch",
                  overflow: "hidden",
                  gap: 6,
                  paddingTop: compactComposer() ? 4 : 12,
                  paddingBottom: compactComposer() ? 4 : (touch ? 44 : 36) + 14,
                  paddingLeft: 18,
                  paddingRight: 8,
                  ...composerGlass(focused()),
                  // The compact outline and its round controls share a center: radius + 4pt inset.
                  ...(compactComposer() ? { borderRadius: corner.composerCompact } : {}),
                  ...(dropping() && onChannel() ? { borderColor: colors.accent, borderStyle: "dashed" as const } : {}),
                }}
              >
                <Each of={sweeps()}>
                  {() => (
                    <Shader
                      testID="composer-sweep"
                      source={composerBeam}
                      uniforms={{ radius: compactComposer() ? corner.composerCompact : corner.composer, tint: colors.info, duration: beamDuration / 1000, until: sweepUntil() }}
                      style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, pointerEvents: "none" }}
                    />
                  )}
                </Each>
                <If when={replyTo()}>
                  {(ref) => (
                    <View testID="reply-chip" style={{ flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start", maxWidth: "100%", height: 30, paddingLeft: 10, paddingRight: 4, borderRadius: corner.badge, backgroundColor: tints.accent }}>
                      <Text style={{ ...chipText, flexShrink: 1, numberOfLines: 1, fontSize: textSize.note, fontWeight: "500", color: colors.accent }}>{firstLine(replyNote() ?? shown().findLast((e) => e.ref === ref())?.text ?? ref()).replace(/\s+/g, " ").trim()}</Text>
                      <View
                        onPress={() => replyTo.set(null)}
                        testID="reply-cancel"
                        role="button"
                        hitSlop={touch ? 10 : 0}
                        accessibilityLabel={L("Cancel reply", "取消回复")}
                        tooltip={<Tooltip label={L("Cancel reply", "取消回复")} shortcut="Esc" />}
                        hoverStyle={hovered()}
                        style={{ width: 24, height: 24, borderRadius: corner.badge, alignItems: "center", justifyContent: "center" }}
                      >
                        <Icon name="close" size={13} tint={colors.accent} />
                      </View>
                    </View>
                  )}
                </If>
                <If when={attachments().length}>
                  <>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 2 }}>
                      <Each of={attachments()} key={(a) => a.id}>
                        {(a) => (
                          <View testID="attachment" style={{ height: 64 }}>
                            <If when={!a().type.startsWith("image/")} else={
                              <MediaMenu src={a().preview} name={a().name} onZoom={() => viewAttachment(a().id)}>
                                <View
                                  role="button"
                                  accessibilityLabel={L(`View ${a().name}`, `查看 ${a().name}`)}
                                  onPress={() => viewAttachment(a().id)}
                                  style={{ width: 64, height: 64, cursor: "pointer" }}
                                >
                                  <Image
                                    src={a().preview}
                                    style={{ width: 64, height: 64, borderRadius: radius.inset, backgroundColor: colors.inset, objectFit: "cover" }}
                                  />
                                </View>
                              </MediaMenu>
                            }>
                              <FileChip file={a()} height={64} />
                            </If>
                            <View
                              testID="remove-attachment"
                              role="button"
                              accessibilityLabel={L(`Remove ${a().name}`, `移除 ${a().name}`)}
                              tooltip={touch ? undefined : <Tooltip label={L("Remove", "移除")} />}
                              onPress={() => unattach(a().id)}
                              hoverStyle={{ opacity: 0.85 }}
                              style={{
                                position: "absolute", top: -6, right: -6, width: 22, height: 22, borderRadius: corner.round,
                                alignItems: "center", justifyContent: "center",
                                backgroundColor: colors.text,
                              }}
                            >
                              <Icon name="close" size={10} tint={colors.background} />
                            </View>
                          </View>
                        )}
                      </Each>
                    </View>
                  </>
                </If>
                <If when={askOpen() && !replyTo()}>
                  <View testID="send-choices" style={{ borderRadius: radius.inset, borderCurve: "continuous", backgroundColor: alpha(colors.text, 0.04), overflow: "hidden" }}>
                    <RunChoices settings={settings} hub={hub} testID="ask" value={ask()} repo onChange={(v) => ask.set(v)} />
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: touch ? 16 : 12, paddingBottom: 8 }}>
                      <Text style={{ flex: 1, fontSize: textSize.small, lineHeight: 17, color: colors.muted }}>{askSummary(ask()) ? L("Only for the next message: it becomes a task at once.", "只管接下来这一条：发出后直接变成任务。") : L("Leave it as it is and the assistant decides.", "都不选，就由助手决定。")}</Text>
                      <If when={askSummary(ask())}><Button testID="ask-clear" size="sm" pill variant="ghost" label={L("Clear", "清空")} onPress={() => ask.set({})} /></If>
                      <Button testID="ask-done" size="sm" pill label={L("Done", "好了")} onPress={() => { askOpen.set(false); composer?.focus(); }} />
                    </View>
                  </View>
                </If>
                <If when={attachNote()}>
                  {(note) => <Text testID="attach-note" style={{ fontSize: textSize.note, color: colors.danger }}>{note()}</Text>}
                </If>
                <Input
                  autoComplete="off"
                  testID="composer"
                  ref={(r) => (composer = r)}
                  multiline
                  submitBehavior={touch ? "newline" : "submit"}
                  onSubmit={submit}
                  value={draft()}
                  onChange={({ value }) => {
                    typedDraft(value);
                    draft.set(value);
                    if (untracked(speech) !== "off" && value !== dictated) stopDictation(true);
                  }}
                  onSelectionChange={({ start, end }) => (caret = { start, end })}
                  pasteBehavior="report"
                  onPaste={(e) => paste(e, draft(), caret, (v, at) => {
                    draft.set(v);
                    caret = { start: at, end: at };
                    composer?.setSelection(at);
                  })}
                  onFocus={() => {
                    if (compactComposer()) relayout(duration.settle);
                    focused.set(true);
                  }}
                  onBlur={() => {
                    if (!draft() && !attachments().length && !replyTo()) relayout(duration.settle);
                    focused.set(false);
                  }}
                  // the text's height, plus the 2 + 2 of padding below, or the last line scrolls under the bottom edge
                  onContentSizeChange={({ size: s }) => inputHeight.set(Math.min(220, Math.max(28, s.height + 4)))}
                  placeholder={replyTo() ? L("Your reply…", "写下你的回复…") : scope() ? L(`Message #${scoped()?.name ?? scope()}`, `在 #${scoped()?.name ?? scope()} 里讨论…`) : L("Message your team…", "给团队发消息…")}
                  class={platform.os === "ios" ? "placeholder:text-muted-foreground" : "placeholder:text-faint"}
                  style={{
                    height: compactComposer() ? (touch ? 44 : 36) : inputHeight(),
                    marginLeft: compactComposer() ? (touch ? 44 : 36) * 2 - 6 : 0,
                    marginRight: compactComposer() && canDictate() ? (touch ? 44 : 36) + 8 : 0,
                    // desktops: a size under the messages', so the field reads as a field, not as another message
                    // (its line 22 pt, padded to the same 36 pt pill, so the text stays centred on the round buttons)
                    minWidth: 0, fontSize: size.text, lineHeight: touch ? 24 : 22, color: colors.text,
                    // Windows, compact: the line sits 1.5 pt above the pill's middle, where its font's ink centres on the
                    // round buttons' (measured); other desktops keep an even inset
                    ...(compactComposer() && !touch
                      ? (platform.os === "windows" ? { paddingTop: 5.5, paddingBottom: 8.5 } : { paddingVertical: 7 })
                      : { paddingVertical: compactComposer() ? 10 : 2 }),
                  }}
                />
                {/* Keep the toolbar and its buttons in one place in the tree as the field expands. */}
                <View style={{ position: "absolute", left: compactComposer() ? 12 : 18, right: compactComposer() ? 4 : 8, bottom: compactComposer() ? 4 : 8, flexDirection: "row", alignItems: "center", gap: 8, pointerEvents: "box-none" }}>
                  <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0, pointerEvents: "box-none" }}>
                    <AttachButton testID="attach" files={files} size={touch ? 44 : 36} style={{ marginLeft: -8 }} onDone={() => composer?.focus()} />
                    <If when={!replyTo()}>
                      <View testID="send-options" role="button" accessibilityLabel={L(`Who does it and how: ${askSummary(ask()) || "the assistant decides"}`, `交给谁、怎么做：${askSummary(ask()) || "由助手决定"}`)}
                        accessibilityState={{ expanded: askOpen() }}
                        tooltip={touch ? undefined : <Tooltip label={L("Choose who does it, the model, the repository and the computer", "选谁来做、用什么模型、哪个仓库、哪台电脑")} />}
                        onPress={() => { if (!untracked(settings.view)) settings.load(); askOpen.update((v) => !v); }}
                        hoverStyle={hovered()}
                        style={{ height: touch ? 44 : 36, minWidth: touch ? 44 : 36, flexShrink: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: askSummary(ask()) ? 10 : 0, marginLeft: -4, borderRadius: corner.round, backgroundColor: askSummary(ask()) || askOpen() ? tints.info : undefined }}>
                        <Icon name="sliders" size={touch ? 20 : 16} tint={askSummary(ask()) || askOpen() ? colors.info : colors.muted} />
                        <If when={askSummary(ask())}><Text testID="send-options-summary" style={{ flexShrink: 1, minWidth: 0, fontSize: textSize.note, color: colors.info, numberOfLines: 1 }}>{askSummary(ask())}</Text></If>
                      </View>
                    </If>
                    <If when={speech() !== "off"}>
                      <Text testID="dictating" style={{ fontSize: textSize.note, color: colors.accent, numberOfLines: 1 }}>
                        {speech() === "on" ? L("Listening…", "正在听…") : L("Recognizing…", "正在识别…")}
                      </Text>
                    </If>
                  </View>
                  <If when={canDictate()}>
                    {/* a large round target beside send, unfilled so it does not compete with send; while listening it becomes a red stop in the same place */}
                    <View
                      testID="dictate"
                      role="button"
                      accessibilityLabel={speech() === "off" ? L("Voice input", "语音输入") : L("Stop voice input", "停止语音输入")}
                      accessibilityState={{ selected: speech() !== "off" }}
                      tooltip={touch ? undefined : <Tooltip label={speech() === "off" ? L("Voice input", "语音输入") : L("Stop voice input", "停止语音输入")} />}
                      onPress={toggleDictation}
                      hoverStyle={speech() === "off" ? hovered() : { opacity: 0.9 }}
                      style={{
                        width: touch ? 44 : 36,
                        height: touch ? 44 : 36,
                        borderRadius: corner.round,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: speech() === "off" ? undefined : tints.danger,
                        ...eases("background-color"),
                      }}
                    >
                      <Icon name={speech() === "off" ? "mic" : "stop"} size={speech() === "off" ? (touch ? 22 : 19) : (touch ? 18 : 16)} tint={speech() === "off" ? colors.text : colors.danger} />
                    </View>
                  </If>
                  <If when={!compactComposer()}>
                    <IconButton variant="primary" icon="arrow-up" label={L("Send", "发送")} shortcut="Enter" testID="send" disabled={!canSend()} onPress={submit} />
                  </If>
                </View>
              </View>
            </View>
          </View>
          </View>
      </View>
    </View>
  );
  const gutter = () => (wide() ? 20 : 16);
  const titleOf = (r: Route): string => {
    switch (r.name) {
      case "today": return L("Today", "今天");
      case "channel": return scope() ? `# ${scoped()?.name ?? scope()}` : L("Chat", "会话");
      case "team": return L("Settings", "设置");
      case "task": return L("Task", "任务");
      case "tasks": return L("Tasks", "任务");
      case "search": return L("Search messages", "搜索会话");
      case "prs": return "PR";
      case "pr": return r.id.slice(r.id.lastIndexOf("/") + 1).replace("#", " #");
      case "reports": return L("Reports", "报告");
      case "host": return L("Computer", "电脑"); // its name leads the page
      case "notify": return L("Notifications", "通知");
      case "settings": return phoneSectionTitle(r.section);
      case "member": return memberName(r.id);
      case "routine": return settings.view()?.effective.routines.find((x) => x.name === r.routine)?.title ?? r.routine;
      case "rules": return L("Rules & memory", "规则与记忆");
      case "doc": return ruleTitle(r.path, displayName);
    }
  };
  /** The back button's label: the title of the page it returns to. */
  const backTitle = (r: Route | undefined) => (r ? titleOf(r) : "");
  const below = (r: Route) => { const rs = nav.routes(); const i = rs.indexOf(r); return i > 0 ? rs[i - 1] : undefined; };
  /** A folded page's compact title in its bar: pressing it scrolls back to the head. Centered in two lines in a phone's system header. */
  const FoldedTitle = (p: { folded: Folded; stacked?: boolean }) => (
    <View
      testID="page-title-folded"
      role="button"
      accessibilityLabel={L(`${p.folded.title}, back to the top`, `${p.folded.title}，回到顶部`)}
      onPress={() => p.folded.reveal()}
      style={p.stacked
        // Native header slots are measured at intrinsic width, so a percentage
        // alone cannot constrain them. Reserve 80pt per side for bar controls
        // and their margins, including on an iPad.
        ? { width: Math.max(0, chatRoom() - 160), minWidth: 0, alignItems: platform.os === "ios" ? "center" : "flex-start", overflow: "hidden" }
        : { flexShrink: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 }}
    >
      <Text style={{ flexShrink: 1, minWidth: 0, maxWidth: "100%", fontSize: macHead() ? textSize.note : textSize.body, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{p.folded.title}</Text>
      <If when={p.folded.detail}>
        <Text testID="page-title-detail" style={{ flexShrink: 4, minWidth: 0, maxWidth: "100%", fontSize: p.stacked || macHead() ? textSize.small : textSize.note, color: colors.muted, numberOfLines: 1 }}>{p.folded.detail}</Text>
      </If>
    </View>
  );
  /**
   * The pages the floating pane shows the window's material through: today and the settings on Windows (over Acrylic). Other pages keep their fill: one opened from a page slides in over the page below it.
   */
  const seeThrough = (route: Route) => floating() && platform.os === "windows" && (route === TODAY || route === TEAM);
  const pickerButton = () => (
    <View role="button" testID="channel-picker" accessibilityLabel={L("Choose a channel", "选择频道")} hoverStyle={hovered()} style={{ width: size.control, height: size.control, borderRadius: corner.icon, alignItems: "center", justifyContent: "center" }}>
      <Icon name="hash" size={19} tint={colors.text} />
    </View>
  );
  /** The head of the conversation's column: whose it is, and which channel it shows. */
  const AsideHead = () => (
    <View desktop={{ windowDrag: true }} style={{ height: size.bar + paneInset, paddingTop: paneInset, flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 20, paddingRight: (hasWindow ? titleBar().right : 0) + 12 }}>
      <If when={sideTalk()} else={
        <ChannelPicker channels={channels} reads={reads} at={scope} onPick={openScope}>
          <View role="button" testID="channel-picker" accessibilityLabel={L("Choose a channel", "选择频道")} hoverStyle={{ opacity: 0.75 }} style={{ flexShrink: 1, minWidth: 0, gap: 1, cursor: "pointer" }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text testID="talk-title" style={{ flexShrink: 1, minWidth: 0, fontSize: textSize.body, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{scope() ? `# ${scoped()?.name ?? scope()}` : L("Talk to the team", "会话")}</Text>
              <If when={reads.main().length && !scope()}><Count testID="channel-unread" accessibilityLabel={L(`${reads.main().length} unread`, `${reads.main().length} 条未读`)} value={reads.main().length} /></If>
              <Icon name="chevron-down" size={13} tint={colors.faint} />
            </View>
            <Text style={{ fontSize: textSize.small, color: colors.muted, numberOfLines: 1 }}>{scope() ? scoped()?.goal || L("A channel", "频道") : L("What to do, what to change", "要做什么、改什么，都在这里说")}</Text>
          </View>
        </ChannelPicker>
      }>
        {(t) => (
          <View style={{ flexShrink: 1, minWidth: 0, gap: 1 }}>
            <Text testID="talk-title" style={{ fontSize: textSize.body, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{t().title}</Text>
            <Text style={{ fontSize: textSize.small, color: colors.muted, numberOfLines: 1 }}>{t().detail}</Text>
          </View>
        )}
      </If>
    </View>
  );
  /** Pages of one centered column: their title stands on the column's own left edge, not on the window's. */
  const overColumn = (r: Route) => wide() && ["today", "tasks", "search"].includes(r.name);
  const title = (r: Route) => (
    <If when={folded(r)} else={<Text testID="page-title" style={{ fontSize: wide() || below(r) ? textSize.body : textSize.display, letterSpacing: wide() || below(r) ? 0 : -0.4, fontWeight: "600", color: colors.text, numberOfLines: 1 }}>{titleOf(r)}</Text>}>
      {(f) => <FoldedTitle folded={f()} />}
    </If>
  );
  /** A phone's browser: the way back is an arrow, as in Android's own header. Beside the page's title, the title of the
   *  page it returns to read as part of it ("Tasks Task"); the arrow's accessible name still says where it goes. */
  const arrowOnly = () => touch && !wide();
  /** On its side a phone is wider than the column a page's content stays in: the header starts and ends with that column. */
  const besideColumn = (route: Route) => (wide() || hasWindow || ["prs", "pr"].includes(route.name) ? 0 : Math.max(0, (windowSize().width - (isGrouped(route) ? GROUPED_COLUMN : size.column)) / 2));
  /** The page header on desktops and the web; phones use the system header. */
  const Bar = (p: { route: Route }) => (
    <View
      desktop={{ windowDrag: true }}
      onTouchStartCapture={() => { if (platform.os === "macos" && focused()) composer?.blur(); }}
      style={{
        // level with the window's own buttons and the conversation's head, which share the row
        height: size.bar,
        flexDirection: "row",
        alignItems: "center",
        gap: macHead() ? 4 : 6,
        paddingLeft: wide() ? 32 : (hasWindow ? titleBar().left : 0) + 16 + besideColumn(p.route),
        // the window's buttons sit in its corner: over the conversation, or over this bar where that is not shown
        paddingRight: (hasWindow && !(wide() && aside()) ? Math.max(0, titleBar().right - (floating() ? paneInset : 0)) : 0) + (wide() ? 16 : 8) + besideColumn(p.route),
        backgroundColor: seeThrough(p.route) ? "transparent" : pageColor(p.route),
      }}
    >
      <If when={overColumn(p.route)}>
        <View style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, pointerEvents: "none" }}>
          <View style={{ flex: 1, width: "100%", maxWidth: size.column, alignSelf: "center", flexDirection: "row", alignItems: "center", paddingLeft: 32, paddingRight: 64 }}>{title(p.route)}</View>
        </View>
      </If>
      {/* the column's pages are siblings: only what was opened from a page leads back */}
      <If when={wide() && ["tasks", "prs", "reports", "search", "team"].includes(p.route.name) ? undefined : below(p.route)}>
        {(b) => (
          <View
            role="button"
            accessibilityLabel={L(`Back to ${backTitle(b())}`, `返回${backTitle(b())}`)}
            onPress={() => nav.pop()}
            hoverStyle={hovered()}
            // macOS's header: the small buttons' height and type, its fill inside the bar's row
            style={arrowOnly()
              ? { width: size.control, height: size.control, alignItems: "center", justifyContent: "center", marginLeft: -14, marginRight: -6, borderRadius: corner.icon, borderCurve: "continuous" }
              : { height: touch ? 44 : macHead() ? size.controlSm : 32, flexDirection: "row", alignItems: "center", gap: 2, paddingLeft: macHead() ? 2 : 4, paddingRight: macHead() ? 8 : 10, marginLeft: macHead() ? -6 : 0, borderRadius: macHead() ? corner.icon : radius.control, borderCurve: "continuous" }}
          >
            <Icon name="back" size={arrowOnly() ? 24 : macHead() ? 16 : 18} tint={colors.accent} />
            <If when={!arrowOnly()}><Text testID="back-title" style={{ maxWidth: 200, fontSize: macHead() ? textSize.note : textSize.body, fontWeight: "500", color: colors.accent, numberOfLines: 1 }}>{backTitle(b())}</Text></If>
          </View>
        )}
      </If>
      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 }}>
        <If when={!overColumn(p.route)}>{title(p.route)}</If>
      </View>
      <If when={actsOf(p.route)}>{(a) => <TaskActButtons acts={a()} />}</If>
      <If when={p.route === CHANNEL}><ChannelPicker channels={channels} reads={reads} at={scope} onPick={openScope}>{pickerButton()}</ChannelPicker></If>
      <If when={!wide() && p.route === TODAY}><IconButton icon="search" label={L("Search messages", "搜索会话")} onPress={() => show({ name: "search" })} testID="today-search" /></If>
      <If when={roomy() && !talkOpen() && !["team", "reports"].includes(p.route.name)}>
        <IconButton icon="chat" label={L("Show the conversation", "显示会话")} shortcut={keymap.label("mod+b")} onPress={() => setTalkOpen(true)} testID="talk-show" />
      </If>
    </View>
  );
  const prBridge: PrsHubBridge = {
    prs: hub.prs,
    configuredRepos: () => {
      const cur = (settings.view()?.current as Record<string, unknown> | undefined)?.github as { repos?: string[] } | undefined;
      const eff = settings.view()?.effective?.github;
      const list = Array.isArray(cur?.repos) ? cur!.repos : Array.isArray(eff?.repos) ? eff!.repos : [];
      return [...new Set(list.map((x) => String(x).trim().toLowerCase()).filter(Boolean))];
    },
    events: hub.events,
    api: hub.api,
    onRefresh: hub.refreshPrs,
    onLoadPrs: hub.loadPrs,
    onLoadDetail: hub.loadPrDetail,
    hostSeen: () => hub.status()?.hub?.seen,
    drafts: hub.drafts,
    onSendToTask: (taskId, text, id, act) => hub.send(text, taskId, [], true, id, undefined, act ? { act } : {}).then(() => {}),
    pendingPrOps: hub.pendingPrOps,
    prOpSettled: hub.prOpSettled,
    onMarkPrOpPending: hub.markPrOpPending,
    onClearPrOpPending: hub.clearPrOpPending,
    onPatchPrOptimistic: hub.patchPrOptimistic,
    onOpenTask: openTask,
    onOpenDocFile: (path) => nav.push({ name: "doc", path }),
    onOpenMediaDoc: (path, name) => reading.set({ src: mediaUrl(hub.cfg.url, hub.cfg.token, path), name, at: readerAt() }),
    files: (paths, mine) => <MediaRow hub={hub} paths={paths} gap={mine ? 6 : 10} align={mine ? "flex-end" : undefined} />,
    onOpenDecision: pick,
    onOpenGithubSettings: () => openSettingsAt("github"),
    onToast: settings.toast.show,
    nameOf: displayName,
  };
  // Merging from a message: the same confirmation as on the PR's page, over the conversation.
  const prMerge = createPrMerge(prBridge);
  const openPrPage = (id: string) => nav.push({ name: "pr", id });
  prHost = {
    bridge: prBridge,
    onOpen: openPrPage,
    onMerge: (pr) => {
      prMerge.useDefaultMethod(pr);
      prMerge.confirm(pr);
      // the list has no descriptions: the commit's comes with the details
      if (!pr.detailFetchedAt || pr.detailFetchedAt < pr.updatedAt) void hub.loadPrDetail(pr.repo, pr.number);
    },
  };
  cleanup(() => { prHost = null; forgetPrRows(); });
  effect(() => tellPrOp(prBridge));
  const talkOfPr = (t: { body: () => JSX.Element; focus: () => void } | null) => sideTalk.set(t && { title: L("About this PR", "关于这个 PR"), detail: L("Ask why, or have it changed", "问它为什么，或者让它改"), ...t });
  /** Whether a page is the tab shown, where it is one of a phone's tabs (as it is made: turned, the phone makes it anew). */
  const tabOn = (r: Route) => {
    const alone = !touch || untracked(wide) || !TABS.includes(r);
    return () => alone || nav.rested() === r;
  };
  // Turned, a large phone is wide: its tabs are pages of the stack then, made anew. The tasks searched for stay.
  let history = createHistory();
  const historyOf = () => (carryTasks ? history : (history = createHistory()));
  const content = (r: Route) => {
    switch (r.name) {
      case "today": return (
        <Today hub={hub} alone={() => !aside()} queue={queue} target={target} onNext={() => step(1)} selection={proposalSelection} onAnswer={answerToday} onReply={reply} onTask={openTask} onMachine={openHost}
          last={lastAnswer} onUndo={(o) => { if (undo(o.id)) chosen.set(o.card!.ref); }} onRetry={(o) => void deliver(o.id)}
          onAccounts={() => openSettingsAt("claude")} onStart={(text) => { draft.set(text); focusTeam(); }} onPrs={openPrs} onReports={() => show({ name: "reports" })} onSignIn={props.onConnection} />
      );
      case "channel": return channelPage();
      case "task": return <TaskDetail hub={hub} settings={settings} id={r.id} wide={wide()} beside={aside} onTalk={(t) => sideTalk.set(t)} onAccounts={() => openSettingsAt("claude")} onFold={(f) => taskFolds.update((m) => ({ ...m, [r.id]: f }))} onActions={(a) => taskActs.update((m) => ({ ...m, [r.id]: a }))} />;
      case "tasks": {
        const kept = historyOf();
        return <TaskHistory kept={kept} hub={hub} wide={wide()} on={tabOn(r)} onTask={openTask} />;
      }
      case "search": return <ChatSearch hub={hub} wide={wide()} here={(id) => shown().some((e) => e.id === id)} onShow={showMessage} onTask={openTask} />;
      case "prs": return (
        <PrsPage
          wide={prsBoth()}
          bridge={prBridge}
          selectedId={prId()}
          onSelect={selectPr}
          onBar={setPrBar?.(r)}
          beside={aside}
          onTalk={talkOfPr}
        />
      );
      case "pr": return <PrsPage alone beside={aside} onTalk={talkOfPr} onBar={setPrBar?.(r)} wide={false} bridge={prBridge} selectedId={r.id} onSelect={selectPr} onGone={() => nav.remove(r)} />;
      case "reports": return <ReportsPage docs={allReports()} wide={wide()} width={chatRoom()} onOpen={(d) => reading.set({ src: d.src, name: d.name, at: readerAt() })} />;
      case "host": return <MachineDetail hub={hub} host={r.host} wide={wide()} onTask={openTask} />;
      case "team":
        return (
          <If
            when={wide()}
            else={<PhoneSettings hub={hub} push={push} settings={settings} on={tabOn(r)} onOpen={(x) => nav.push(x)} onDisconnect={props.onDisconnect} />}
          >
            <TeamSettings hub={hub} push={push} settings={settings} wide={wide()} onRule={(path) => nav.push({ name: "doc", path })} onConnection={props.onConnection} onDisconnect={props.onDisconnect} onMachine={(host) => nav.push({ name: "host", host })} />
          </If>
        );
      case "settings": return <PhoneSettingsSection section={r.section} hub={hub} push={push} settings={settings} onOpen={(x) => nav.push(x)} onDisconnect={props.onDisconnect} />;
      case "notify": return <PhoneNotify push={push} settings={settings} />;
      case "member": return <PhoneMember id={r.id} settings={settings} />;
      case "routine": return <PhoneRoutine name={r.routine} settings={settings} />;
      case "rules": return <RulesList hub={hub} onOpen={(path) => nav.push({ name: "doc", path })} />;
      case "doc": return <RuleDoc hub={hub} path={r.path} wide={wide()} />;
    }
  };

  return (
    <View
      testID="drop-window"
      onTouchStartCapture={pressed}
      onFileDragEnter={(e?: { uris?: string[] }) => dropping.set(e?.uris ?? [])}
      onFileDragLeave={() => dropping.set(null)}
      onFileDrop={({ uris }) => {
        dropping.set(null);
        // files land in the chat composer: from a task or doc page, go back to the chat first
        goChat();
        void attachUris(uris);
      }}
      // Windows: a tint over the window's Acrylic, which shows through around the floating pane. macOS: a plain fill
      style={{ flex: 1, flexDirection: "row", backgroundColor: platform.os === "macos" ? macWindowBase() : windowMaterial ? alpha(colors.sidebar, 0.93) : colors.sidebar, overflow: "hidden" }}
    >
      <If when={wide()}>
        <View style={{ width: size.rail, flexShrink: 0 }}>
          <Rail hub={hub} at={page} waits={() => queue().length} unread={() => (roomy() ? null : reads.main().length)} onGo={go} onRestart={() => void restartToUpdate()} onSettings={openTeam} onRules={() => openRules()} reads={reads} />
        </View>
      </If>
      <View testID="chat-pane" style={{ flex: 1, minWidth: 0, backgroundColor: colors.background, borderCurve: "continuous", overflow: "hidden",
        ...(wide() ? { ...paneGlass(), marginRight: aside() ? 0 : paneInset } : {}) }}>
      <NavStack state={nav.stack} testID="pages" style={{ flex: 1, minWidth: 0 }}>
        {(page, index) => {
          /** The page, or the tab shown of those the first page holds on a phone. */
          const at = () => (page === HOME ? nav.tab() : page);
          return <NavPage
            testID={`page-${at().name}`}
            // a page picked in the column replaces the view at once; a page opened from a page follows the
            // platform: the system's transition on phones and tablets, at once on desktop
            animation={wide() && index() <= 1 ? "none" : "default"}
            title={titleOf(at())}
            header={systemHeader ? undefined : <Bar route={at()} />}
            // a PR's bar holds its number and a button too: a short way back
            headerBackTitle={at().name === "prs" && platform.os === "ios" ? "PRs" : backTitle(at())}
            // iOS draws the bar's trailing buttons itself: today's search, a task's Done and Cancel
            ios={at() === TODAY ? { headerRightItems: [{ key: "today-search", symbol: "magnifyingglass", label: L("Search messages", "搜索会话"), onPress: () => show({ name: "search" }) }] }
              : actsOf(at()) && !actsOf(at())!.busy ? { headerRightItems: [{ key: "task-menu", symbol: "ellipsis", label: L("More", "更多"), menu: [
                ...(actsOf(at())!.can ? [{ label: actsOf(at())!.can === "resume" ? L("Go on", "继续") : L("Pause", "暂停"), symbol: actsOf(at())!.can === "resume" ? "play" : "pause", onSelect: () => actsOf(at())?.control() }] : []),
                { label: L("Mark as done", "标记完成"), symbol: "checkmark", onSelect: () => actsOf(at())?.finish() },
                { label: L("Cancel task", "取消任务"), symbol: "xmark", destructive: true, onSelect: () => actsOf(at())?.cancel() },
              ] }] }
              : prBarOf(at()) ? { headerRightItems: prBarOf(at())!.items() } : undefined}
            headerTitle={
              // phones: a folded page's compact title replaces the system title until its head is back in sight
              systemHeader && folded(at()) ? <FoldedTitle folded={folded(at())!} stacked /> : prBarOf(at())?.title?.()
            }
            headerRight={systemHeader && at() === CHANNEL ? <ChannelPicker channels={channels} reads={reads} at={scope} onPick={openScope}>{pickerButton()}</ChannelPicker>
              : systemHeader && at() === TODAY ? <IconButton icon="search" label={L("Search messages", "搜索会话")} onPress={() => show({ name: "search" })} testID="today-search" />
              : systemHeader && actsOf(at()) ? <TaskActButtons acts={actsOf(at())!} /> : prBarOf(at())?.right()}
            // the page's own opaque fill is the system window's color (macOS's neutral #1e1e1e when dark), not the theme's: it
            // would hide the pane's fill and sit lighter than the cards on it
            contentBackground={!seeThrough(at())}
            style={{ backgroundColor: seeThrough(at()) ? "transparent" : pageColor(at()) }}
            // phones: the system header in the page's color (Android's own is a Material grey, off the theme)
            headerStyle={systemHeader ? { backgroundColor: pageColor(at()), color: colors.text, tintColor: colors.text } : undefined}
          >
            {page !== HOME ? content(page) : (
              // The bar belongs to this page: one opened from it slides over both, and back uncovers both. Outside the stack
              // the bar went at once as a page came, and the page under it grew while it was still in sight.
              <View style={{ flex: 1 }}>
                <TabPager tabs={TABS} at={nav.tab} onAt={nav.swiped} still={nav.covered} ready={hub.loaded} background={pageColor}>{content}</TabPager>
                {/* The keyboard slides over the bar too; this is the room it takes above it. It is under the pager, not in the
                    tabs: a scroll view it covers makes room of its own, which the system would add to the conversation's. */}
                <View style={{ height: nav.routes().length === 1 ? Math.max(0, keyboardFrame().height - tabsHeight()) : 0 }} />
                <Tabs at={tabShown} waits={() => queue().length} unread={() => reads.main().length} onGo={go} onHeight={tabsHeight.set} covered={() => keyboardFrame().height > 0 && keyboardFrame().height >= tabsHeight()} />
              </View>
            )}
          </NavPage>;
        }}
      </NavStack>
      {/* a narrow window on a desktop: its pages change at once, and the bar with them */}
      <If when={!touch && !wide() && nav.routes().length === 1 && keyboardFrame().height === 0}>
        <Tabs at={page} waits={() => queue().length} unread={() => reads.main().length} onGo={go} />
      </If>
      </View>
      <If when={aside()}>
        <View testID="talk" style={{ width: asideWidth(), flexShrink: 0 }}>
          <AsideHead />
          <If when={sideTalk()} else={channelPage()}>{(t) => <Each of={[t()]}>{(x) => x().body()}</Each>}</If>
        </View>
      </If>

      {/* A report opened from a message: a dialog over the window, closed with Escape, a press beside it or its close button. */}
      <If when={!touch}>
        <Dialog
          testID="doc-dialog"
          open={!!shownDoc()}
          autoFocus={false}
          animation="fade"
          onOpenChange={({ open }) => { if (!open) reading.set(null); }}
          backdropClass="bg-scrim"
          style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: readerWide() ? 0 : 32, pointerEvents: "box-none" }}
        >
          <View testID="doc-side" style={{
            width: readerWide() ? "100%" : Math.min(windowSize().width - 64, READER_WIDTH + 120), height: "100%", maxHeight: readerWide() ? "100%" : 1000,
            borderRadius: readerWide() ? 0 : corner.dialog, borderCurve: "continuous", borderWidth: readerWide() ? 0 : 0.5, borderColor: colors.border,
            backgroundColor: colors.background, overflow: "hidden", boxShadow: readerWide() ? "none" : "0 18px 48px rgba(0,0,0,0.22)",
          }}>
            {readerPane()}
          </View>
        </Dialog>
      </If>

      {/* A touch screen: the report reader is a sheet from the bottom over the page. */}
      <If when={touch}>
        <Sheet
          side="bottom"
          open={!!shownDoc()}
          onOpenChange={({ open }) => { if (!open) reading.set(null) }}
          closeOnSwipe
          backdropClass="bg-scrim"
          popupStyle={{
            height: windowSize().height - safeArea().top - 8, paddingBottom: safeArea().bottom, overflow: "hidden",
            borderTopLeftRadius: corner.sheet, borderTopRightRadius: corner.sheet, borderCurve: "continuous", backgroundColor: colors.background,
          }}
        >
          <View testID="doc-sheet" style={{ flex: 1 }}>{readerPane()}</View>
        </Sheet>
      </If>

      <PrMergeDialog bridge={prBridge} merge={prMerge} />

      <SettingsToast state={settings.toast} />
      <If when={toastShown.value()}>
        {(t) => (
          <Overlay style={{ top: touch ? safeArea().top + 8 : size.bar + 10, left: 0, right: 0, alignItems: "center", paddingHorizontal: 12, pointerEvents: "box-none" }}>
            <ToastStack placement="topCenter" onCancel={() => toast.set(null)}
              motion={{ duration: reduceMotion() ? 0 : duration.move }}
              style={{ width: "100%", maxWidth: 520 }}>
              <Toast testID="decision-notification" transitionStatus="present" swipeDirection="up"
                accessibilityLabel={L(`New decision ${t().ref}: ${t().text}`, `等你决定 ${t().ref}：${t().text}`)}
                onDismissRequest={() => toast.set(null)}
                style={{ width: "100%", flexDirection: "row", alignItems: "flex-start", ...toastGlassSurface(touch ? 18 : 14), ...toastShown.look() }}>
                <BaseButton testID="toast" accessibilityLabel={L(`View ${t().ref}`, `查看 ${t().ref}`)}
                  class="focus-visible:ring-2 focus-visible:ring-ring active:opacity-70"
                  onPress={() => {
                    const ref = t().ref;
                    toast.set(null);
                    pick(ref);
                  }}
                  style={{ flex: 1, minWidth: 0, minHeight: 44, padding: 12, alignItems: "stretch", gap: 4 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Indicator status="waiting" />
                    <Text style={{ flex: 1, minWidth: 0, fontSize: textSize.note, fontWeight: "600", color: colors.muted, numberOfLines: 1 }}>
                      {L("Needs your decision", "有件事等你决定")}
                    </Text>
                  </View>
                  <Text style={{ fontSize: textSize.body, color: colors.text, numberOfLines: 2 }}>{shortGitHubRefs(t().text)}</Text>
                </BaseButton>
                <BaseButton testID="dismiss-decision-notification" accessibilityLabel={L("Dismiss notification", "关闭通知")}
                  onPress={() => toast.set(null)} class="focus-visible:ring-2 focus-visible:ring-ring active:opacity-70"
                  style={{ width: 44, height: 44, flexShrink: 0, alignItems: "center", justifyContent: "center" }}>
                  <Icon name="close" size={16} tint={colors.muted} />
                </BaseButton>
              </Toast>
            </ToastStack>
          </Overlay>
        )}
      </If>

      <MediaViewer />
      <HelpSheet open={help()} onClose={() => help.set(false)} />
      <If when={dropping()}>
        {(files) => <DropTarget files={files()} />}
      </If>
    </View>
  );
}

/** What a file drag over the window shows: the whole window becomes the target, saying what the drop will do. */
function DropTarget(props: { files: string[] }) {
  const names = () => props.files.map((u) => { const n = u.split(/[\\/]/).pop() ?? ""; try { return decodeURIComponent(n); } catch { return n; } });
  const detail = () => {
    const n = names().length;
    if (n === 0) return L("Files are added to the message", "文件会添加到消息中");
    return n === 1 ? names()[0] : L(`${n} files`, `${n} 个文件`);
  };
  return (
    <View testID="drop-target" style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, padding: 12, pointerEvents: "none" }}>
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 12, borderRadius: corner.group, borderCurve: "continuous", borderWidth: 2, borderStyle: "dashed", borderColor: colors.accent, backgroundColor: alpha(colors.background, 0.88) }}>
        <View style={{ width: 56, height: 56, borderRadius: corner.item, alignItems: "center", justifyContent: "center", backgroundColor: tints.accent }}>
          <Icon name="document" size={28} tint={colors.accent} />
        </View>
        <Text style={{ fontSize: textSize.body, fontWeight: "600", color: colors.text }}>{L("Drop to attach", "松开以添加附件")}</Text>
        <Text testID="drop-detail" style={{ fontSize: textSize.note, color: colors.muted, numberOfLines: 1, maxWidth: 360 }}>{detail()}</Text>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- connect

/** A form field's label: quieter than the dialog's title, so the fields read as one group under it. */
function FieldLabel(props: { label: string }) {
  return <Text style={{ fontSize: font.xs + 1, lineHeight: leading.xs, fontWeight: "500", color: colors.muted }}>{props.label}</Text>;
}

/** A field's hint under it. */
function FieldHint(props: { text: string }) {
  return <Text style={{ fontSize: font.xs, lineHeight: leading.xs + 1, color: colors.faint }}>{props.text}</Text>;
}

/**
 * The look every text field of a form shares (`Field`, a multi-line field): the field fill and hairline, a firmer edge
 * under the pointer, and on focus a stronger edge (`fieldFocus`) with no ring around it.
 */
const fieldLook = (): InputStyle => ({
  paddingHorizontal: 12,
  borderRadius: corner.field,
  borderCurve: "continuous",
  borderWidth: 1,
  borderColor: colors.fieldBorder,
  backgroundColor: colors.field,
  color: colors.text,
  ...eases("border-color, outline-color"),
});
/** How high a field of a form is, and what stands in line with one. */
const FIELD_HEIGHT = touch ? size.field : size.control;
/** The frame of a field of several lines: its text starts where a one-line field's does. */
const longFieldLook = (): ViewStyle => ({ ...(fieldLook() as ViewStyle), paddingHorizontal: 12, paddingVertical: touch ? 8 : 4, overflow: "hidden" });
const fieldHover = (): ViewStyle => ({ borderColor: alpha(colors.text, 0.24) });

function Field(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onSubmit?: () => void;
  placeholder?: string;
  masked?: boolean;
  testID?: string;
  hint?: string;
  autoFocus?: boolean;
  keyboardType?: "email-address" | "number-pad" | "url";
  autoComplete?: "email" | "one-time-code" | "url";
  maxLength?: number;
  big?: boolean;
}) {
  let input: InputRef | undefined;
  const typed = endsComposing(() => props.value, () => input);
  return (
    <View style={{ gap: 6 }}>
      <FieldLabel label={props.label} />
      <Input
        ref={(r) => (input = r)}
        testID={props.testID}
        value={props.value}
        masked={props.masked}
        autoFocus={props.autoFocus}
        keyboardType={props.keyboardType}
        autoComplete={props.autoComplete ?? "off"}
        maxLength={props.maxLength}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={props.placeholder}
        class="placeholder:text-faint"
        submitBehavior="submit"
        onSubmit={() => props.onSubmit?.()}
        onChange={({ value }) => { typed(value); props.onChange(value); }}
        hoverStyle={fieldHover()}
        focusStyle={fieldFocus()}
        style={{
          ...fieldLook(),
          height: props.big ? 56 : FIELD_HEIGHT,
          fontSize: controlFont,
          ...(props.big ? { fontSize: textSize.display, letterSpacing: 10, textAlign: "center", fontVariant: ["tabular-nums"] } : {}),
        }}
      />
      <If when={props.hint}>
        <FieldHint text={props.hint!} />
      </If>
    </View>
  );
}

const RESEND = 60;

async function postJson(url: string, body: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
  let r: Awaited<ReturnType<typeof hubFetch>>;
  try {
    r = await hubFetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("unreachable");
  }
  let data: Record<string, unknown> = {};
  try {
    data = ((await r.json()) ?? {}) as Record<string, unknown>;
  } catch {
    /* no body */
  }
  return { status: r.status, data };
}

/** A message that can be said again: one on screen follows the language when it is switched. */
type Say = () => string;
class Said extends Error {
  constructor(readonly say: Say) { super(say()); }
}

/**
 * The bar over the login: it drags the window, as the bars of the signed-in pages do, clear of the window's own buttons.
 * It holds the language, which otherwise is only in the account menu and the settings.
 */
function LoginBar() {
  return (
    <View testID="login-bar" desktop={{ windowDrag: true }}
      style={{ height: size.bar, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", paddingLeft: (hasWindow ? titleBar().left : 0) + 12, paddingRight: (hasWindow ? titleBar().right : 0) + 12 }}>
      {/* on touch screens the segments share the width they are given; large system text may take more */}
      <View desktop={{ windowDrag: false }} style={{ minWidth: touch ? 176 : undefined }}>
        <Segmented<string>
          size="small"
          accessibilityLabel={L("Language", "语言")}
          value={lang()}
          onChange={pickLang}
          options={LANGS.map((l) => ({ value: l.id, label: l.label, testID: `login-lang-${l.id}` }))}
        />
      </View>
    </View>
  );
}

/** Login: a pairing link or code made on the owner's computer, or an email that gets a one-time code. On the web served by the hub the server is the page's own origin. */
function Login(props: { url: string; served: boolean; email: string; pair?: string; notice?: Say | null; onLogin: (c: Config) => void }) {
  const url = signal(props.url);
  const editUrl = signal(!props.served);
  const email = signal(props.email);
  const code = signal("");
  const totp = signal(""); // the authenticator app's 6 digits: every sign-in needs it (bound on the host: zeno 2fa setup)
  /** Pairing needs nothing set up on the server, so a device that never used an email starts with it. */
  const step = signal<"pair" | "email" | "code">(props.email && !props.pair ? "email" : "pair");
  const pairCode = signal(props.pair ?? "");
  const error = signal<Say | null>(props.notice ?? null);
  const busy = signal(false);
  const wait = signal(0);
  let timer: ReturnType<typeof setInterval> | undefined;
  cleanup(() => clearInterval(timer));
  const server = () => normalizeUrl(url());
  /** What went wrong, for the error line. `at` is the address that was tried, whatever is typed since. */
  const explain = (err: unknown, at: string): Say => {
    if (err instanceof Said) return err.say;
    if (err instanceof Error && err.message !== "unreachable") return () => err.message;
    return () => L(`Can’t reach ${at}. Check the address and your network.`, `连不上服务器 ${at}，请检查地址和网络`);
  };

  const viaCli = signal(false); // email not set up yet: the code is shown by `zeno login` on the owner's machine
  const viaDemo = signal(false); // the demo server (address "demo"): any code works
  async function sendCode() {
    const e = email().trim();
    // The test account (App Review): straight into the on-device demo, whatever the server.
    if (!props.served && e.toLowerCase() === DEMO_EMAIL) return enterDemo();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return error.set(() => L("Enter a valid email address", "请填写有效的邮箱地址"));
    if (!server()) return error.set(() => L("Enter the server address", "请填写服务器地址"));
    const at = server();
    busy.set(true);
    error.set(null);
    try {
      const r = await postJson(`${server()}/api/auth/start`, { email: e });
      if (r.status === 429) throw new Said(() => String(r.data.error ?? L("Too many requests. Try again later.", "请求太频繁，请稍后再试")));
      const ip = ipBlocked(r.status, r.data);
      if (ip) throw new Said(() => L(`This device's public IP ${ip} isn't on the allow-list (HUB_ALLOW_IPS). Add it under Settings › IP allow-list on a device that can connect, then try again.`, `这台设备的出口 IP ${ip} 不在 IP 白名单里，在能连上的设备的 设置 › IP 白名单 里加进去后再试。`));
      if (r.data.error === "totp_not_setup") throw new Said(() => L("Two-step verification isn’t set up yet, so nobody can sign in. Run zeno 2fa setup on your host first.", "还没有绑定两步验证，任何人都无法登录：先在你的主机上运行 zeno 2fa setup"));
      if (r.status === 403) throw new Said(() => L("This email isn’t allowed to sign in", "这个邮箱不允许登录"));
      if (r.status === 503) throw new Said(() => L("The server can’t send email yet, so email sign-in isn’t available", "服务器还没有配置发信，暂时无法用邮箱登录"));
      if (r.status >= 400) throw new Said(() => L(`The server returned ${r.status}. This address may not be a zeno server.`, `服务器返回 ${r.status}，这个地址可能不是 zeno`));
      await Storage.setItem(KEYS.email, e);
      viaCli.set(r.data.delivery === "cli");
      viaDemo.set(r.data.delivery === "demo");
      code.set("");
      step.set("code");
      wait.set(RESEND);
      clearInterval(timer);
      timer = setInterval(() => {
        wait.update((w) => Math.max(0, w - 1));
        if (untracked(wait) === 0) clearInterval(timer);
      }, 1000);
    } catch (err) {
      error.set(explain(err, at));
    } finally {
      busy.set(false);
    }
  }

  async function verify() {
    const c = code().toUpperCase().replace(/[^A-Z0-9]/g, ""), t = totp().replace(/\D/g, "");
    if (c.length !== CODE_LEN || t.length !== 6 || busy()) return;
    const at = server();
    busy.set(true);
    error.set(null);
    try {
      const r = await postJson(`${server()}/api/auth/verify`, { email: email().trim(), code: c, totp: t });
      if (r.status === 401) throw new Said(() => typeof r.data.error === "string" ? r.data.error : L("The code is wrong or expired. Enter it again.", "验证码不对或已过期，请重新输入"));
      if (r.status === 403 && typeof r.data.error === "string") throw new Error(r.data.error);
      if (r.status === 429) throw new Said(() => String(r.data.error ?? L("Too many attempts. Try again later.", "尝试太频繁，请稍后再试")));
      if (r.status >= 400 || typeof r.data.session !== "string") throw new Said(() => L(`The server returned ${r.status}`, `服务器返回 ${r.status}`));
      await Storage.setItem(KEYS.url, server());
      await Storage.setItem(KEYS.token, r.data.session);
      props.onLogin({ url: server(), token: r.data.session });
    } catch (err) {
      totp.set(""); // a TOTP is good for 30 s: retype it; the email code stays (it survives a wrong TOTP)
      error.set(explain(err, at));
    } finally {
      busy.set(false);
    }
  }
  /** The in-app demo server: a simulated team, nothing leaves the device (src/state/demo.ts). */
  async function enterDemo() {
    await Storage.setItem(KEYS.email, DEMO_EMAIL);
    await Storage.setItem(KEYS.url, DEMO_URL);
    await Storage.setItem(KEYS.token, DEMO_TOKEN);
    props.onLogin({ url: DEMO_URL, token: DEMO_TOKEN });
  }
  /** A whole link in either field signs in at once. */
  const onPair = (v: string, set: (v: string) => void) => {
    const p = pairOf(v);
    if (!p) return set(v);
    url.set(p.url); pairCode.set(p.code);
    void pair();
  };
  async function pair() {
    const c = pairCode().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (busy()) return;
    if (!props.served && isDemo(server())) return enterDemo();
    if (!server()) return error.set(() => L("Enter the server address, or paste the whole link", "请填写服务器地址，或者直接粘贴整条链接"));
    if (c.length !== CODE_LEN) return error.set(() => L(`The pairing code has ${CODE_LEN} characters`, `配对码是 ${CODE_LEN} 位`));
    const at = server();
    busy.set(true);
    error.set(null);
    try {
      const r = await postJson(`${server()}/api/auth/pair`, { code: c });
      const ip = ipBlocked(r.status, r.data);
      if (ip) throw new Said(() => L(`This device's public IP ${ip} isn't on the allow-list.`, `这台设备的公网 IP ${ip} 不在白名单里。`));
      if (r.status === 404) throw new Said(() => L("This server is older and can’t pair yet. Update it, or sign in with email.", "这个服务器版本较旧，还不支持配对。请先更新它，或者用邮箱登录。"));
      if (r.status >= 400 || typeof r.data.session !== "string") throw new Said(() => typeof r.data.error === "string" ? r.data.error : L(`The server returned ${r.status}. This address may not be a zeno server.`, `服务器返回 ${r.status}，这个地址可能不是 zeno`));
      await Storage.setItem(KEYS.url, server());
      await Storage.setItem(KEYS.token, r.data.session);
      props.onLogin({ url: server(), token: r.data.session });
    } catch (err) {
      error.set(explain(err, at));
    } finally {
      busy.set(false);
    }
  }
  if (props.pair) void pair(); // the page was opened with the link
  const onCode = (v: string) => {
    const c = v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, CODE_LEN);
    code.set(c);
    if (c.length === CODE_LEN && totp().length === 6) verify();
  };
  const onTotp = (v: string) => {
    const t = v.replace(/\D/g, "").slice(0, 6);
    totp.set(t);
    if (t.length === 6 && code().length === CODE_LEN) verify();
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
    <LoginBar />
    <Scroll style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
      {/* as much room below as the bar takes above, so the form stays in the middle of the window */}
      <View style={{ minHeight: windowSize().height - (touch ? safeArea().top : 0) - size.bar, alignItems: "center", justifyContent: "center", paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8 + size.bar }}>
        <View style={{ width: "100%", maxWidth: 440, gap: 24 }}>
          <View style={{ alignItems: "center", gap: 12 }}>
            <Mark size={48} />
            <Text style={{ fontSize: textSize.display, fontWeight: "600", color: colors.text, letterSpacing: -0.3 }}>{L("Sign in to Zeno", "登录 Zeno")}</Text>
            <Text style={{ fontSize: textSize.body, lineHeight: 23, color: colors.muted, textAlign: "center" }}>
              {step() === "pair" ? L("On the computer that runs Zeno, run zeno pair. Open the link it gives you here, or paste it below.", "在运行 Zeno 的电脑上执行 zeno pair，在这台设备上打开它给的链接，或者粘贴到下面。") : step() === "email" ? L("Sign in with email. We’ll send you an 8-character code.", "用邮箱登录：我们会发一个 8 位验证码给你（字母和数字）。") : viaDemo() ? L(`Demo server: enter ${DEMO_CODE} and ${DEMO_TOTP}.`, `演示服务器：验证码填 ${DEMO_CODE}，两步验证码填 ${DEMO_TOTP}。`) : viaCli() ? L("Email isn’t set up yet. Run zeno login in your host’s terminal to see the code.", "还没配置发信邮箱：在你的主机终端运行 zeno login 查看验证码。") : L(`We sent a code to ${email().trim()}. Check your email.`, `验证码已发到 ${email().trim()}，请查收邮件。`)}
            </Text>
          </View>
          <View style={{ gap: 18, padding: 22, borderRadius: corner.item, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
            <If when={step() === "pair"}>
              <Field label={props.served ? L("Pairing link or code", "配对链接或配对码") : L("Pairing link, or the server address", "配对链接，或服务器地址")} value={props.served ? pairCode() : url()} onChange={(v) => { error.set(null); onPair(v, props.served ? pairCode.set : url.set); }} onSubmit={() => void pair()}
                placeholder="https://zeno.you.workers.dev/#pair=…" keyboardType="url" autoFocus testID="pair-link" />
              <If when={!props.served}>
                <Field label={L("Pairing code", "配对码")} value={pairCode()} onChange={(v) => { error.set(null); onPair(v, pairCode.set); }} onSubmit={() => void pair()} placeholder="AB12-CD34" testID="pair-code" maxLength={200} hint={L("Not needed when you pasted the link.", "粘贴了整条链接就不用填。")} />
              </If>
            </If>
            <If
              when={step() !== "email"}
              else={
                <>
                  <Field
                    label={L("Email", "邮箱")}
                    value={email()}
                    onChange={(v) => email.set(v)}
                    onSubmit={sendCode}
                    placeholder="you@example.com"
                    keyboardType="email-address"
                    autoComplete="email"
                    autoFocus
                    testID="email"
                  />
                  <If
                    when={editUrl()}
                    else={
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <Indicator status="online" />
                        <Text style={{ flex: 1, fontSize: textSize.note, color: colors.muted, numberOfLines: 1 }}>{L(`Server: ${server()}`, `服务器：${server()}`)}</Text>
                        <View role="button" accessibilityLabel={L("Change server", "更改服务器")} onPress={() => editUrl.set(true)} hoverStyle={hovered()} style={{ height: 30, justifyContent: "center", paddingHorizontal: 8, borderRadius: corner.badge }}>
                          <Text style={{ fontSize: textSize.note, fontWeight: "500", color: colors.accent }}>{L("Change", "更改")}</Text>
                        </View>
                      </View>
                    }
                  >
                    <Field label={L("Server address", "服务器地址")} value={url()} onChange={(v) => url.set(v)} onSubmit={sendCode} placeholder={L("https://zeno.<your-account>.workers.dev", "https://zeno.<你的账号>.workers.dev")} keyboardType="url" testID="url" hint={L("Your zeno address. It’s shown after install, or run zeno status --brief on the host.", "你的 zeno 地址：安装完成时显示，也可以在主机上运行 zeno status --brief 查看")} autoComplete="url" />
                  </If>
                </>
              }
            >
              <If when={step() === "code"}>
              <>
              <View style={{ gap: 6 }}>
                <FieldLabel label={L("Code", "验证码")} />
                <CodeField
                  length={CODE_LEN}
                  validationType="alphanumeric"
                  groups={2}
                  value={code()}
                  onChange={onCode}
                  autoFocus
                  accessibilityLabel={L(`Email code, ${CODE_LEN} letters and digits`, `邮箱验证码，${CODE_LEN} 位字母和数字`)}
                  testID="code"
                />
              </View>
              <View style={{ gap: 6 }}>
                <FieldLabel label={L("Authenticator code", "两步验证码（验证器 App）")} />
                <CodeField
                  length={6}
                  groups={2}
                  value={totp()}
                  onChange={onTotp}
                  accessibilityLabel={L("Authenticator code, 6 digits", "两步验证码，6 位数字")}
                  testID="totp"
                />
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View role="button" accessibilityLabel={L("Use another email", "换个邮箱")} onPress={() => { step.set("email"); error.set(null); }} hoverStyle={hovered()} style={{ height: 30, justifyContent: "center", paddingHorizontal: 8, borderRadius: corner.badge }}>
                  <Text style={{ fontSize: textSize.note, color: colors.muted }}>{L("‹ Use another email", "‹ 换个邮箱")}</Text>
                </View>
                <View style={{ flex: 1 }} />
                <View
                  role="button"
                  testID="resend"
                  accessibilityLabel={L("Resend", "重新发送")}
                  accessibilityState={{ disabled: wait() > 0 }}
                  onPress={() => wait() === 0 && !busy() && sendCode()}
                  hoverStyle={wait() ? undefined : hovered()}
                  style={{ height: 30, justifyContent: "center", paddingHorizontal: 8, borderRadius: corner.badge }}
                >
                  <Text style={{ fontSize: textSize.note, fontWeight: "500", color: wait() ? colors.faint : colors.accent, fontVariant: ["tabular-nums"] }}>
                    {wait() ? L(`Resend (${wait()}s)`, `重新发送（${wait()}s）`) : L("Resend", "重新发送")}
                  </Text>
                </View>
              </View>
              </>
              </If>
            </If>
            <If when={error()}>
              <View style={{ paddingHorizontal: 12, paddingVertical: 10, borderRadius: radius.control, backgroundColor: tints.danger }}>
                <Text testID="login-error" style={{ fontSize: textSize.note, lineHeight: 20, color: colors.danger }}>{error()?.()}</Text>
              </View>
            </If>
            <If when={step() === "pair"}><Button testID="pair" label={busy() ? L("Signing in…", "登录中…") : L("Sign in", "登录")} variant="primary" loading={busy()} grow onPress={() => void pair()} /></If>
            <If
              when={step() !== "email"}
              else={<Button testID="send-code" label={busy() ? L("Sending…", "发送中…") : L("Send code", "发送验证码")} variant="primary" loading={busy()} grow onPress={sendCode} />}
            >
              <If when={step() === "code"}><Button testID="verify" label={busy() ? L("Signing in…", "登录中…") : L("Sign in", "登录")} variant="primary" loading={busy()} disabled={code().length !== CODE_LEN || totp().length !== 6} grow onPress={verify} /></If>
            </If>
          </View>
          <If when={step() !== "code"}>
            <View role="button" testID={step() === "pair" ? "login-email" : "login-pair"} onPress={() => { error.set(null); step.set(step() === "pair" ? "email" : "pair"); }} hoverStyle={hovered()} style={{ alignSelf: "center", height: 30, justifyContent: "center", paddingHorizontal: 10, borderRadius: corner.badge }}>
              <Text style={{ fontSize: textSize.note, fontWeight: "500", color: colors.accent }}>{step() === "pair" ? L("Sign in with email instead", "改用邮箱登录") : L("Sign in with a pairing link instead", "改用配对链接登录")}</Text>
            </View>
          </If>
          <If when={!props.served && step() !== "code"}>
            <View style={{ flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 4 }}>
              <Text style={{ fontSize: textSize.note, color: colors.muted }}>{L("No Zeno server yet?", "还没有 Zeno 服务器？")}</Text>
              <View role="button" testID="try-demo" accessibilityLabel={L("Try the demo", "试用演示")} onPress={enterDemo} hoverStyle={hovered()} style={{ height: 30, justifyContent: "center", paddingHorizontal: 6, borderRadius: corner.badge }}>
                <Text style={{ fontSize: textSize.note, fontWeight: "500", color: colors.accent }}>{L("Try the demo", "试用演示")}</Text>
              </View>
            </View>
          </If>
        </View>
      </View>
    </Scroll>
    </View>
  );
}

// ---------------------------------------------------------------- app

function Connected(props: { config: Config; openRef: string | null; onExpired: () => void; onLogout: () => void; onTray: (chat: TrayChat | null) => void; onMenu: (chat: MenuChat | null) => void }) {
  const hub = createHub(props.config);
  cleanup(hub.dispose);
  // The service worker answers decisions from notifications with the session.
  hostCall("setSession", { session: props.config.token, origin: props.config.url });
  // A 401 on any call: the session is gone, back to the login.
  effect(() => {
    if (hub.conn() === "unauthorized") props.onExpired();
  });
  effect(() => connections.set(hub.links()));
  return (
    <Chat
      hub={hub}
      openRef={props.openRef}
      onConnection={props.onExpired}
      onTray={props.onTray}
      onMenu={props.onMenu}
      onDisconnect={async () => {
        const off = await hostCall<{ endpoint: string | null }>("pushDisable");
        if (off?.endpoint) await hub.api("POST", "/api/push/unsubscribe", { endpoint: off.endpoint });
        await hostCall("setSession", { session: null });
        for (const id of [...showing]) closeNotification(id);
        setBadge(0);
        await hub.logout();
        clearDocCache();
        props.onLogout();
      }}
    />
  );
}

function App() {
  if (hasWindow) {
    // macOS: the traffic lights over the column of pages, above its mark; centred on the header row
    currentWindow().set({ title: "Zeno", titleBar: { style: "hidden", height: size.bar, ...(platform.os === "macos" ? { controlsOffset: { x: 20, y: 19 } } : {}) } });
    // Windows 11: the window's background is Acrylic, what is behind the window blurred through it (Mica only tints the
    // window with the wallpaper); `nsh.json` `window.backdrop` asks for a material, which Windows needs when the window is
    // made. macOS drops it: the root's opaque fill hides it, yet the window server blurs every window behind this one
    // for it on each frame, which halves the frame rate of a scroll.
    if (windowMaterial) currentWindow().set({ backdrop: platform.os === "windows" ? "popover" : "none" });
    keepMainWindow();
  }
  Scrollbar.setTheme(scrollbarTheme);
  followLang();
  watchUpdates();
  const trayChat = signal<TrayChat | null>(null);
  setupTray(trayChat);
  const menuChat = signal<MenuChat | null>(null);
  setupAppMenu(menuChat, () => ({
    appearance: themePref(),
    setAppearance: setTheme,
    toggleAppearance: toggleTheme,
    lang: lang(),
    setLang: pickLang,
    checkForUpdates: () => void (promptForUpdate ? askForUpdate(false) : updates.check()),
    open: (url) => void openUrl(url).catch(() => {}),
  }));
  const ready = signal(false);
  const config = signal<Config | null>(null);
  const url = signal("");
  const served = signal(false);
  /** The code of the pairing link the page was opened with, on a device that is not signed in. */
  const pairWith = signal("");
  const email = signal("");
  const notice = signal<Say | null>(null);
  let openRef: string | null = null;
  // Analytics, off unless analytics.ts names an address (a constant, so the hooks' order never changes): a screen view per
  // page (login, chat, a task...), flushed in batches and when the app goes to the background.
  if (nsmetry) {
    useNsMetry(nsmetry);
    useScreenTracking(nsmetry, () => (!ready() ? null : config() ? chatScreen() : "/login"));
  }
  loadConfig().then(async (r) => {
    openRef = r.ref;
    parkedRealUrl.set((await Storage.getItem(REAL.url)) || null);
    config.set(r.config);
    url.set(r.config?.url ?? r.suggested);
    served.set(r.served);
    if (r.pair && !r.config) pairWith.set(r.pair);
    email.set(r.email);
    ready.set(true);
  });
  switchHub = (c) => {
    // Unmount the old hub first so its socket closes, then mount the new one.
    ready.set(false);
    config.set(null);
    setTimeout(() => {
      url.set(c.url);
      config.set(c);
      ready.set(true);
    }, 0);
  };
  async function forget(message: Say | null) {
    await Storage.removeItem(KEYS.token);
    // whoever signs in next on this server may be another owner
    const servers = [untracked(config)?.url, await Storage.getItem(REAL.url)].filter((at): at is string => !!at);
    await Promise.all(servers.map(forgetServer));
    await Storage.removeItem(REAL.url);
    await Storage.removeItem(REAL.token);
    await Storage.removeItem(REAL.email);
    parkedRealUrl.set(null);
    email.set((await Storage.getItem(KEYS.email)) ?? untracked(email));
    notice.set(message);
    config.set(null);
    // once more with the connection closed: it may have kept its page again in between
    await Promise.all(servers.map(forgetServer));
  }
  return (
    // Windows, signed in: the chat's own tint lies over the window's Acrylic, which an opaque fill here would hide.
    <View style={{ flex: 1, backgroundColor: platform.os === "windows" && windowMaterial && config() ? "transparent" : colors.background, paddingTop: touch && !(systemHeader && config()) ? safeArea().top : 0 }}>
      <If when={ready()}>
        <If
          when={config()}
          else={
            <Login
              url={url()}
              served={served()}
              pair={pairWith() || undefined}
              email={email()}
              notice={notice()}
              onLogin={(c) => {
                notice.set(null);
                url.set(c.url);
                config.set(c);
              }}
            />
          }
        >
          {(c) => <Connected config={c()} openRef={openRef} onExpired={() => forget(() => L("Your session expired. Please sign in again.", "登录已过期，请重新登录"))} onLogout={() => forget(null)} onTray={(chat) => trayChat.set(chat)} onMenu={(chat) => menuChat.set(chat)} />}
        </If>
      </If>
    </View>
  );
}

mount(App);

/** A section label on the task page, in the type of `PartHead`: a quiet title, an optional count or detail, and, when it
 * folds a section, a chevron that turns with it. The whole row is the hit target. */
function SectionHead(props: { label: string; detail?: string; count?: number; open?: boolean; onPress?: () => void; testID?: string }) {
  const foldable = () => props.onPress !== undefined;
  return (
    <View testID={props.testID} role={foldable() ? "button" : undefined} accessibilityState={foldable() ? { expanded: !!props.open } : undefined}
      onPress={props.onPress} hoverStyle={foldable() ? { opacity: 0.8 } : undefined}
      style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", paddingVertical: 2, cursor: foldable() ? "pointer" : undefined }}>
      <Text style={{ fontSize: textSize.note, fontWeight: "500", color: colors.muted }}>{props.label}</Text>
      <If when={props.count}><Text style={{ fontSize: textSize.note, color: colors.faint, fontVariant: ["tabular-nums"] }}>{String(props.count)}</Text></If>
      <If when={props.detail}><Text style={{ fontSize: textSize.small, color: colors.faint }}>{props.detail}</Text></If>
      <If when={foldable()}>
        <View style={{ transform: [{ rotate: props.open ? "0deg" : "-90deg" }] }}><Icon name="chevron-down" size={11} tint={colors.faint} /></View>
      </If>
    </View>
  );
}

/** A task's reports and files under a small head, hung off a thin rail on the left like a task's own outputs; a report
 * opens in the reader, a file opens itself. Three at most, the rest behind "Show all". */
/** The head's "Decisions & updates": each question the task asked, a time, and what the owner chose (or that it waits),
 *  then where the last run ended. A small mark tells answered, waiting and ignored apart by shape, not only by color. */
function TaskDecisions(props: { items: { ref: string; ts: string; question: string; answer: string | null; ignored: boolean }[]; result: { ts: string; status: string; summary: string } | null; pending: (ref: string) => boolean }) {
  const row = (mark: JSX.Element, time: string, title: string, detail: string, tint: string, testID: string) => (
    <View testID={testID} style={{ flexDirection: "row", alignItems: "flex-start", gap: 9 }}>
      <View style={{ width: 16, height: 20, alignItems: "center", justifyContent: "center" }}>{mark}</View>
      <View style={{ flexShrink: 1, minWidth: 0, flexGrow: 1, gap: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
          <Text style={{ flexShrink: 1, minWidth: 0, flexGrow: 1, fontSize: textSize.note, lineHeight: 20, color: colors.text }}>{title}</Text>
          <Text style={{ flexShrink: 0, fontSize: textSize.small, color: colors.faint, fontVariant: ["tabular-nums"] }}>{time}</Text>
        </View>
        <Text style={{ fontSize: textSize.note, lineHeight: 19, color: tint }}>{detail}</Text>
      </View>
    </View>
  );
  const ring = (c: string) => <View style={{ width: 13, height: 13, borderRadius: corner.round, borderWidth: 1.5, borderColor: c }} />;
  const check = (c: string) => <View style={{ width: 14, height: 14, borderRadius: corner.round, backgroundColor: c, alignItems: "center", justifyContent: "center" }}><Icon name="check" size={9} tint={colors.background} weight={3} /></View>;
  const failed = () => props.result && /fail|error/i.test(props.result.status);
  return (
    <View testID="task-decisions" style={{ marginTop: 18, gap: 8 }}>
      <SectionHead label={L("Decisions & updates", "决定与更新")} count={props.items.length} />
      <View style={{ gap: 10 }}>
        <Each of={props.items}>
          {(d) => d().answer === null
            ? row(ring(colors.warn), clock(d().ts), d().question, props.pending(d().ref) ? L("Needs your decision", "等你决定") : "", colors.warn, "task-decision")
            : row(d().ignored ? ring(colors.faint) : check(colors.up), clock(d().ts), d().question, d().answer ?? "", colors.muted, "task-decision")}
        </Each>
        <If when={props.result}>
          {(r) => row(failed() ? <Icon name="close" size={12} tint={colors.danger} weight={2.5} /> : check(colors.muted), clock(r().ts), L("Result", "结果"), firstLine(r().summary), failed() ? colors.danger : colors.muted, "task-result")}
        </If>
      </View>
    </View>
  );
}

function TaskOutputs(props: { hub: Hub; paths: string[] }) {
  const all = signal(false);
  const shown = () => (all() ? props.paths : props.paths.slice(0, 3));
  return (
    <View testID="task-outputs" style={{ marginTop: 18, gap: 8 }}>
      <SectionHead label={L("Outputs", "产物")} count={props.paths.length} />
      <View style={{ gap: 6, paddingLeft: 12, borderLeftWidth: 1.5, borderLeftColor: alpha(colors.text, 0.1), marginLeft: 4 }}>
        <Each of={shown()}>
          {(p) => {
            const src = mediaUrl(props.hub.cfg.url, props.hub.cfg.token, p());
            return isDoc(p()) ? <DocAttachment testID="task-output" src={src} name={attachmentName(p())} /> : <FileAttachment testID="task-output" src={src} name={attachmentName(p())} />;
          }}
        </Each>
        <If when={props.paths.length > 3 && !all()}>
          <View testID="task-outputs-more" role="button" onPress={() => all.set(true)} hoverStyle={{ opacity: 0.8 }} style={{ alignSelf: "flex-start", paddingVertical: 2, cursor: "pointer" }}>
            <Text style={{ fontSize: textSize.small, color: colors.muted }}>{L(`Show all ${props.paths.length}`, `显示全部 ${props.paths.length} 个`)}</Text>
          </View>
        </If>
      </View>
    </View>
  );
}

/** How a run is going: its steps with a bar over them where the agent made a plan, and the last thing it did. */
function RunProgress(props: { task: TaskInfo }) {
  const plan = () => props.task.activity?.plan ?? [];
  const last = () => activityLine(props.task.activity);
  const mark = (state: string) => (
    <View style={{ width: 20, height: 20, flexShrink: 0, borderRadius: corner.round, alignItems: "center", justifyContent: "center",
      ...(state === "done" ? { backgroundColor: colors.text } : state === "active" ? { borderWidth: 6, borderColor: colors.text } : { borderWidth: 1.5, borderColor: alpha(colors.text, 0.28) }) }}>
      <If when={state === "done"}><Icon name="check" size={12} weight={2.5} tint={colors.background} /></If>
    </View>
  );
  const latest = () => <If when={last()}>{(a) => <Text testID="task-activity" style={{ flexShrink: 1, minWidth: 0, fontSize: textSize.note, lineHeight: 19, color: a().quiet ? colors.text : colors.muted, fontWeight: a().quiet ? "500" : "400" }}>{a().text}</Text>}</If>;
  return (
    <If when={plan().length || last()}>
      <View testID="task-progress" style={{ gap: 14, paddingHorizontal: 20, paddingVertical: 18, borderRadius: radius.card, borderCurve: "continuous", backgroundColor: colors.surface }}>
        <If when={plan().length} else={latest()}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: 16, rowGap: 4 }}>
            <Text testID="task-step" style={{ fontSize: textSize.body, lineHeight: 21, fontWeight: "500", color: colors.text }}>{stepText(plan())}</Text>
            {latest()}
          </View>
          <StepBar plan={plan()} />
          <View testID="task-plan" style={{ gap: 12 }}>
            <Each of={plan()}>{(it) => (
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
                {mark(it().state)}
                <Text style={{ flexShrink: 1, minWidth: 0, fontSize: textSize.body, lineHeight: 20, color: it().state === "todo" ? colors.muted : colors.text, fontWeight: it().state === "active" ? "500" : "400" }}>{it().text}</Text>
              </View>
            )}</Each>
          </View>
        </If>
      </View>
    </If>
  );
}
