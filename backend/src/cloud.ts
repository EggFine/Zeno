// Cloud bridge: connects the fleet to the owner's own Cloudflare Worker (cloud/). Outbound HTTPS only.
//   primary: mirrors every feed event up, pulls the owner's messages/settings down, pushes status + settings snapshots.
//   workers: forward events/media straight to the Worker (cfg.server.url points there).
// `hub cloud deploy` deploys the Worker into the owner's Cloudflare account (wrangler login once) and records the URL.
import { $ } from "bun";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { type Jwk, newVapidKeys } from "../cloud/src/push";
import { isMediaPath } from "../cloud/src/uploads";
import { askOf } from "../cloud/src/models";
import { ipAllowed, normalizeAllowList, parseAllowList } from "../cloud/src/ipallow";
import { type Cfg, CODE, L, P, _commitPush, _pull, pull, hostName, journal, isPrimary, loadConfig, locked, HOME_DIR } from "./core";
import { updateChannel } from "./channels";
import { briefFeedback } from "./briefing";
import { type Answer, sharedOutbox, uploadMs } from "./outbox";
import { fingerprint } from "./prompt-cache";
import { clockSkewMs, writeHubToml } from "./sync";
import { build as telemetryBuild, telemetryUrl } from "./telemetry";
import { clientRelease, ensureWebClient } from "./webclient";
import { checkSlack, slackStatus } from "./slack";
import { discordStatus } from "./discord";
import { type Event, FEED_DIR, MEDIA, appendEvent, applyOp, ownerCancels, ownerSaid, placeOf, saveSettings, sayUnhandled, setMirror, settingsView, status, typedInApp, setHostAuth, updateFleet } from "./server";
import { dispatchPrAction, getPrSnapshot, hydratePrDetail, onPrsChanged, ownerEditPrTitle, ownerMergePr, ownerOverridePr, refreshPrSnapshot, shouldAutoRefreshPrs } from "./prs";

const base = (cfg: Cfg) => String(cfg.cloud?.url ?? "").replace(/\/$/, "");

async function ask(cfg: Cfg, path: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<Answer> {
  const headers = { Authorization: `Bearer ${cfg.server?.token}`, ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }) };
  const r = await fetch(base(cfg) + path, { ...init, headers, signal: AbortSignal.timeout(timeoutMs) }).catch(() => null);
  const data = r?.ok ? await r.json().catch(() => undefined) : undefined;
  return { ok: data !== undefined, status: r?.status ?? 0, data };
}
/** The Worker's answer, or null when it gave none. */
const call = async (cfg: Cfg, path: string, init: RequestInit = {}): Promise<any> => (await ask(cfg, path, init)).data ?? null;

/** One of the Worker's media files ("/media/<id>": the owner's uploaded images), as bytes. */
export async function cloudMedia(cfg: Cfg, path: string): Promise<Uint8Array | null> {
  if (!isMediaPath(path)) return null;
  const r = await fetch(base(cfg) + path, { headers: { Authorization: `Bearer ${cfg.server?.token}` }, signal: AbortSignal.timeout(60_000) }).catch(() => null);
  return r?.ok ? new Uint8Array(await r.arrayBuffer()) : null;
}

let outbox: ReturnType<typeof sharedOutbox> | undefined;
let outboxLoop: ReturnType<typeof setInterval> | undefined;
/** From here on, what this process says goes up to `url` by this computer's outbox. `stays`: it is the daemon, which sends for the others too. */
function openOutbox(cfg: Cfg, url: string, stays: boolean, stamp = (e: Event) => e) {
  const to: Cfg = { cloud: { url }, server: { token: cfg.server.token } };
  outbox?.close();
  outbox = sharedOutbox({
    // `drop` lies in the feed's folder, the one of these that an agent's sandbox may write to
    file: join(HOME_DIR, "cloud-outbox.json"), lock: join(HOME_DIR, "cloud-outbox.lock"), drop: join(FEED_DIR, "outbox"), stays,
    hub: [url, fingerprint(cfg.server.token)], host: hostName(cfg), media: MEDIA, feed: FEED_DIR,
    post: (e) => ask(to, "/api/events", { method: "POST", body: JSON.stringify(stamp(e)) }),
    upload: (file) => {
      const f = Bun.file(file), body = new FormData();
      body.append("file", f, basename(file));
      return ask(to, "/api/media", { method: "POST", body }, uploadMs(f.size));
    },
  });
  setMirror(outbox.push);
  return outbox;
}
/** A computer that is not the primary, or a command: nobody else tells the hub what it says. A message that goes up at once gets the
 *  hub's time, as this clock may be hours off. */
function openOwn(cfg: Cfg, stays: boolean) {
  const url = isPrimary(cfg) ? base(cfg) : String(cfg.server?.url ?? "").replace(/\/$/, "");
  return url && cfg.server?.token ? openOutbox(cfg, url, stays, (e) => {
    const at = Date.parse(e.ts);
    return Date.now() - at < 60_000 ? { ...e, ts: undefined as unknown as string } : { ...e, ts: new Date(at + clockSkewMs()).toISOString() };
  }) : undefined;
}
/** The daemon of a computer that is not the primary, and again when the hub has moved: a look at the folder every few seconds, and a request only for a message. */
export function startOutbox(cfg: Cfg) {
  if (!openOwn(cfg, true)) return;
  mkdirSync(join(FEED_DIR, "outbox"), { recursive: true }); // before an agent's sandbox is set up, which takes only folders that are there
  void outbox?.flush();
  outboxLoop ??= setInterval(() => void outbox?.flush(), 3_000);
}
/** A `zeno` command, and its end: what it said has gone up, or waits on disk for the daemon. */
export const commandOutbox = (cfg: Cfg) => void openOwn(cfg, false);
export const closeOutbox = async (): Promise<boolean> => (await outbox?.finish()) ?? true;

/** Primary: run the bridge loop. */
export function startCloudBridge(cfg: Cfg) {
  if (!base(cfg) || !cfg.server?.token) return;
  const outbox = openOutbox(cfg, base(cfg), true);

  // the inbox cursor and the ids already handled survive restarts: the Worker only drops a message once a later poll
  // acks it, so a daemon restarting mid-batch got the same owner messages again and made duplicate tasks (T-0641)
  const cursorFile = join(HOME_DIR, "cloud-inbox.json");
  const saved = (() => { try { return JSON.parse(readFileSync(cursorFile, "utf8")); } catch { return {}; } })();
  const sameHub = saved.url === base(cfg);
  const seen: string[] = Array.isArray(saved.seen) ? saved.seen : [];
  // messages that are not done with: the Worker has dropped them by then, so a restart finds them here
  const waiting: { event: Event; settled: string[]; begun?: boolean }[] = Array.isArray(saved.waiting) ? saved.waiting : [];
  const left = [...waiting];
  const saveCursor = () => { try {
    writeFileSync(`${cursorFile}.tmp`, JSON.stringify({ url: base(cfg), after, seen: seen.slice(-500), waiting }));
    renameSync(`${cursorFile}.tmp`, cursorFile); // whole, whenever the process ends
  } catch {} };
  let after = sameHub ? Number(saved.after) || 0 : 0, n = 0, busy = false, lastStatus = "", lastShape = "", lastPush = 0, lastSlack = "", lastPrs = "";
  let watchers = 1; // owner clients connected (the Worker reports it); until it says otherwise, assume someone looks
  let prsPushing = false, prsAgain = false, prsForce = false;
  const pushPrs = async (force = false) => {
    if (force) prsForce = true;
    if (prsPushing) { prsAgain = true; return; }
    prsPushing = true;
    try {
      do {
        prsAgain = false;
        const must = prsForce; prsForce = false;
        const snap = getPrSnapshot();
        const raw = JSON.stringify(snap);
        if (!must && raw === lastPrs) continue;
        const r = await call(cfg, "/api/host/prs", { method: "PUT", body: raw });
        if (r) lastPrs = raw;
      } while (prsAgain);
    } finally {
      prsPushing = false;
    }
  };
  onPrsChanged(() => { void pushPrs(); });
  // push the dashboard at once when its shape changes (an answered decision must leave "待你决定" at once); live agent
  // activity alone is pushed at most once a minute and only while an owner client is open; an unchanged dashboard
  // every ~15 min (Cloudflare free plan: backend/cloud/src/budget.ts)
  // One at a time, each with the settings as they are when it goes out: an older snapshot must not land after a newer one.
  // `inbox` is the last item already handled, so the Worker keeps the saves this snapshot does not have yet.
  let statePush: Promise<unknown> = Promise.resolve();
  const pushState = (body: { status?: unknown }): Promise<any> => {
    const r = statePush.then(() => call(cfg, "/api/host/state", { method: "PUT", body: JSON.stringify({ ...body, inbox: after, settings: settingsView() }) }));
    statePush = r.catch(() => {});
    return r;
  };
  const pushStatus = async (force = false) => {
    const s = status();
    const st = JSON.stringify(s);
    const shape = JSON.stringify({ ...s, active: s.active.map(({ activity: _, ...t }) => t) });
    const due = shape !== lastShape || (watchers > 0 && st !== lastStatus && Date.now() - lastPush > 60_000) || force;
    if (!due) return;
    const r = await pushState({ status: s });
    if (r) { lastStatus = st; lastShape = shape; lastPush = Date.now(); if (typeof r.watchers === "number") watchers = r.watchers; }
  };
  // housekeeping every few seconds: mirror events up, push the dashboard (both cost nothing when nothing changed)
  const loop = async () => {
    if (busy) return; busy = true;
    try {
      void outbox.flush(); // a large file takes minutes: the dashboard does not wait for it
      // the Slack connection's state is in the settings view: push it when it changes (connect/disconnect, a batch)
      const sk = JSON.stringify([slackStatus(), discordStatus()]);
      await pushStatus(n++ % 300 === 0 || sk !== lastSlack); // a forced re-push every ~15 min; the Worker skips unchanged writes
      lastSlack = sk;
      // Keep PR snapshot fresh only while an owner client is watching (0 requests/day when nobody is looking)
      if (watchers > 0 && shouldAutoRefreshPrs()) void refreshPrSnapshot(loadConfig()).then(() => pushPrs()).catch(() => {});
      if (!live && Date.now() - lastDrain > 60_000) void drain(); // no socket: poll the inbox once a minute
    } catch (err) { console.error(`cloud bridge: ${err}`); }
    busy = false;
  };
  // the owner→fleet inbox. A hibernating WebSocket carries a nudge per item (the Durable Object sleeps in between, and
  // pings are answered without waking it), then the items come over plain GETs, so the chat brain here gets an owner
  // message within milliseconds (the owner's model login never leaves this machine; only the message and the reply travel)
  let live = false, lastDrain = 0, draining = false, again = false;
  const done = (m: (typeof waiting)[number]) => { waiting.splice(waiting.indexOf(m), 1); saveCursor(); };
  const hear = (m: (typeof waiting)[number]) => {
    const e = m.event;
    void ownerSaid(e.text, e.ref, { paths: e.attachments, key: e.id, fetch: (p) => cloudMedia(cfg, p), sentAt: e.ts, thread: e.thread, channel: e.channel, ask: askOf(e.ask), now: e.now === true, act: e.act === true, typed: typedInApp(e),
      settled: m.settled, begins: () => { m.begun = true; saveCursor(); } }).finally(() => { if (m.begun) done(m); });
  };
  /** What the daemon before this one left. One it had begun may be half done: it is not done again, the owner decides. */
  const takeOver = (m: (typeof waiting)[number]) => {
    if (!m.begun) return hear(m);
    done(m);
    sayUnhandled("the daemon ended during its turn", placeOf(m.event.ref, { ...m.event, key: m.event.id }));
  };
  const handle = async (it: any) => {
    if (it.type === "message") {
      const e = it.event as Event;
      const fresh = claimInboxMessage(seen, e.id), m = { event: e, settled: [] }; // not fresh: redelivered (restart, Worker switch)
      if (fresh) waiting.push(m);
      after = it.seq; saveCursor(); // before handling, so a restart mid-message doesn't replay it
      if (!fresh) return;
      appendEvent(e, { mirror: false }); // keep the local record (learning reads it); the cloud already has it
      return hear(m); // the chat and a discussion think for a while: what comes behind the message does not wait for them
    } else if (it.type === "op" && it.op) {
      await applyOp(it.op);
    } else if (it.type === "cancel" && typeof it.id === "string") {
      await ownerCancels(it.id, it.done === true);
    } else if (it.type === "channel" && typeof it.slug === "string") {
      await locked(async () => { if (typeof updateChannel(it.slug, it) !== "string") await _commitPush(`channel ${it.slug}`); });
    } else if (it.type === "allow_ips" && typeof it.value === "string") {
      const error = await applyAllowIps(cfg, it.value);
      if (error) await call(cfg, "/api/host/allow-ips", { method: "POST", body: JSON.stringify({ value: it.value, error }) });
    } else if (it.type === "auth") {
      await setHostAuth(it.host, it.cli, it.mode);
    } else if (it.type === "brief" && typeof it.agent === "string") {
      await locked(async () => { briefFeedback(it.agent, it.useful === true); await _commitPush(`briefing feedback ${it.agent}`); });
    } else if (it.type === "update") {
      await updateFleet();
    } else if (it.type === "slack_check") { // Settings → Slack → Check: the result rides on the Slack status, pushed when it changes
      await checkSlack(loadConfig()).catch((e) => console.error(`slack check: ${e}`));
    } else if (it.type === "pr_refresh") {
      after = it.seq; saveCursor(); // it may wait for another read to end: what the owner says next does not
      void refreshPrSnapshot(loadConfig(), { force: it.force === true, repo: typeof it.repo === "string" ? it.repo : undefined })
        .catch((e) => console.error(`pr refresh: ${e}`))
        .finally(() => { void pushPrs(true); });
      return;
    } else if (it.type === "pr_detail") {
      after = it.seq; saveCursor();
      void hydratePrDetail(loadConfig(), String(it.repo ?? ""), Number(it.number))
        .catch((e) => console.error(`pr detail: ${e}`))
        .finally(() => { void pushPrs(true); });
      return;
    } else if (it.type === "pr_merge") {
      // Advance cursor and run concurrently so a slow chat turn or repo refresh never delays an owner's PR merge.
      after = it.seq; saveCursor();
      void ownerMergePr(loadConfig(), it)
        .catch((e) => console.error(`pr merge: ${e}`))
        .finally(async () => { await pushPrs(true); await pushStatus(true); });
      return;
    } else if (it.type === "pr_title") {
      after = it.seq; saveCursor();
      void ownerEditPrTitle(loadConfig(), it)
        .catch((e) => console.error(`pr title: ${e}`))
        .finally(async () => { await pushPrs(true); await pushStatus(true); });
      return;
    } else if (it.type === "pr_override") {
      after = it.seq; saveCursor();
      void ownerOverridePr(loadConfig(), it)
        .catch((e) => console.error(`pr override: ${e}`))
        .finally(async () => { await pushPrs(true); await pushStatus(true); });
      return;
    } else if (it.type === "pr_action") {
      await dispatchPrAction(loadConfig(), it).catch((e) => console.error(`pr action: ${e}`));
      await pushPrs(true);
      await pushStatus(true);
    } else if (it.type === "files") { // the owner edited a rule, a memory or a member
      await pull({ force: true });
      after = it.seq; saveCursor();
      await pushState({});
    } else if (it.type === "settings") {
      await saveSettings(it.patch);
      after = it.seq; saveCursor();
      await pushState({});
    }
    after = it.seq; saveCursor();
  };
  /** Fetch and handle inbox items until none are left (each call also acks what came before `after`). */
  const drain = async () => {
    if (draining) { again = true; return; }
    draining = true; lastDrain = Date.now();
    try {
      do {
        again = false;
        for (let page = 0; page < 20; page++) {
          const r = await call(cfg, `/api/host/inbox?after=${after}`);
          if (r) for (const m of left.splice(0)) takeOver(m); // these came first
          const items = r?.items ?? [];
          if (r?.items) outbox.wake(); // the Worker is there: what waits for it need not
          for (const it of items) await handle(it);
          if (!items.length) break;
          await pushStatus();
        }
      } while (again);
    } catch (err) { console.error(`cloud bridge inbox: ${err}`); }
    draining = false;
  };
  let backoff = 5_000;
  const connect = () => {
    const ws = new WebSocket(base(cfg).replace(/^http/i, "ws") + "/api/host/stream", { headers: { Authorization: `Bearer ${cfg.server?.token}` } } as any);
    let ping: ReturnType<typeof setInterval> | undefined, pong = Date.now();
    ws.onopen = () => {
      live = true; backoff = 5_000; pong = Date.now();
      // keep NAT paths open and notice a dead link; the Worker answers "ping" without waking up
      ping = setInterval(() => { if (Date.now() - pong > 150_000) ws.close(); else try { ws.send("ping"); } catch {} }, 60_000);
      outbox.wake();
      void drain(); // whatever arrived while disconnected
    };
    ws.onmessage = (m) => {
      pong = Date.now();
      let d: any; try { d = JSON.parse(String(m.data)); } catch { return; } // "pong"
      if (d?.type === "inbox") void drain();
      else if (d?.type === "watchers" && typeof d.n === "number") { const was = watchers; watchers = d.n; if (d.n > was) void pushStatus(true); }
    };
    ws.onclose = () => {
      live = false; clearInterval(ping);
      setTimeout(connect, backoff); backoff = Math.min(backoff * 2, 5 * 60_000);
    };
    ws.onerror = () => {};
  };
  void loop();
  connect();
  setInterval(loop, (cfg.cloud?.poll_seconds ?? 3) * 1000);
  console.log(`cloud bridge → ${base(cfg)}`);
}

/** Web Push VAPID keypair: generated once, kept in ~/.zeno/vapid.json (0600) so redeploys keep phones subscribed. */
async function vapidKeys(): Promise<{ publicKey: string; privateJwk: Jwk }> {
  const f = join(HOME_DIR, "vapid.json");
  if (existsSync(f)) return JSON.parse(readFileSync(f, "utf8"));
  const k = await newVapidKeys();
  mkdirSync(join(f, ".."), { recursive: true });
  writeFileSync(f, JSON.stringify(k), { mode: 0o600 });
  return k;
}

/** [cloud] allow_ips (a string or a list of IPs / CIDRs) → the HUB_ALLOW_IPS secret ("" = no IP restriction).
 *  undefined when config.toml has no allow_ips at all: a deploy then leaves the Worker's list as it is, so a machine
 *  whose config is behind (not synced yet) cannot switch the allow-list off by redeploying. */
export function allowIps(cfg: Cfg): string | undefined {
  if (!cfg.cloud || !("allow_ips" in cfg.cloud)) return undefined;
  const v = cfg.cloud?.allow_ips;
  return (Array.isArray(v) ? v.map(String) : String(v ?? "").split(/[\s,]+/)).map((x) => x.trim()).filter(Boolean).join(",");
}

/** A TOML text cut after each statement: a header, a `key = value` whose list or string may hold brackets, # and line breaks, or a line
 *  with a comment or nothing. */
function statements(toml: string): string[] {
  const out: string[] = [];
  let from = 0, depth = 0;
  for (const { 0: t, index } of toml.matchAll(/"""(?:\\[^]|[^\\])*?"""|'''[^]*?'''|"(?:\\.|[^"\\\n])*"|'[^'\n]*'|#[^\n]*|[[\]{}\n]/g)) {
    if (t === "[" || t === "{") depth++;
    else if (t === "]" || t === "}") depth--;
    else if (t === "\n" && depth <= 0) { out.push(toml.slice(from, index + 1)); from = index + 1; depth = 0; }
  }
  return from < toml.length ? [...out, toml.slice(from)] : out;
}

/** config.toml text with these keys of [cloud] set (null: taken out). What already says so, every other key, comment and table stays.
 *  Throws, with what to write instead, where the result could not be read: `cloud = { … }` and `cloud.url = …` cannot have a section too. */
export function withCloud(toml: string, values: Record<string, string | null | undefined>): string {
  const wanted = Object.entries(values).filter(([, v]) => v !== undefined);
  const says = (text: string) => { try { const c = (Bun.TOML.parse(text) as Cfg).cloud ?? {}; return wanted.every(([k, v]) => (v === null ? !(k in c) : c[k] === v)); } catch { return false; } };
  if (says(toml)) return toml;
  const eol = toml.includes("\r\n") ? "\r\n" : "\n", all = statements(toml);
  let at = all.findIndex((s) => /^\s*\[\s*(["']?)cloud\1\s*\]/.test(s));
  if (at < 0) { all.splice(0, all.length, ...(toml.trim() ? [toml.trimEnd() + eol, eol] : []), `[cloud]${eol}`); at = all.length - 1; }
  const next = all.findIndex((s, i) => i > at && /^\s*\[/.test(s)), section = all.splice(at + 1, (next < 0 ? all.length : next) - at - 1);
  for (const [key, value] of wanted) {
    const i = section.findIndex((s) => new RegExp(`^\\s*(["']?)${key}\\1\\s*=`).test(s));
    if (i >= 0 && (Bun.TOML.parse(section[i]!) as Cfg)[key] === value) continue;
    const line = value === null ? [] : [`${key} = ${JSON.stringify(value)}${eol}`];
    if (i >= 0) section.splice(i, 1, ...line);
    else section.splice(section.findLastIndex((s) => !/^\s*(#|$)/.test(s)) + 1, 0, ...line); // after the last key, before the blank line
  }
  const whole = [...all.slice(0, at + 1), ...section, ...all.slice(at + 1)];
  const result = whole.map((s, i) => (i < whole.length - 1 && !s.endsWith("\n") ? s + eol : s)).join("");
  if (says(result)) return result;
  const lines = wanted.filter(([, v]) => v !== null).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join(", ");
  throw new Error(L(`Zeno cannot change cloud in config.toml the way it is written there. Make it a section of its own, [cloud], with these lines: ${lines}`, `config.toml 里 cloud 现在的写法，Zeno 改不了。请把它改成单独一节 [cloud]，下面写这几行：${lines}`));
}

/** config.toml text with `[cloud] allow_ips` set to `value`. */
export const withAllowIps = (toml: string, value: string): string => withCloud(toml, { allow_ips: value });

/** The owner edited the allow-list in the app (the Worker already checked it): set the Worker's HUB_ALLOW_IPS secret,
 *  then record it in the shared config.toml so the next deploy keeps it. Returns "" when done, else why not. */
export async function applyAllowIps(cfg: Cfg, raw: string): Promise<string> {
  const host = hostName(cfg);
  const fail = (why: string) => { journal(host, `🛡️ IP allow-list not updated: ${why.replace(/\s+/g, " ").slice(-300)}`); return why; };
  const value = normalizeAllowList(raw);
  const { nets, bad } = parseAllowList(value);
  if (bad.length) return fail(L(`Entries that cannot be parsed: ${bad.join(" ")}`, `有无法识别的项：${bad.join(" ")}`));
  if (value) { // this machine must still reach the Worker afterwards, or nothing it does would arrive any more
    const mine = (await fetch(`${base(cfg)}/cdn-cgi/trace`, { signal: AbortSignal.timeout(15_000) }).then((r) => r.text()).catch(() => "")).match(/^ip=(.+)$/m)?.[1]?.trim();
    if (mine && !ipAllowed(mine, nets)) return fail(L(`The primary's public IP ${mine} is not in the new list: it could not reach the Worker any more.`, `主机 ${host} 的出口 IP ${mine} 不在新名单里，保存后它会连不上 Worker。`));
  }
  const toml = () => (existsSync(P("config.toml")) ? readFileSync(P("config.toml"), "utf8") : "");
  try { withAllowIps(toml(), value); } catch (e) { return fail((e as Error).message); } // else the next deploy would bring the old list back
  const dir = join(CODE, "backend", "cloud");
  const account = process.env.CLOUDFLARE_ACCOUNT_ID || cfg.cloud?.account;
  const env = { ...process.env, ...(account ? { CLOUDFLARE_ACCOUNT_ID: account } : {}) };
  const name = cfg.cloud?.name ?? "zeno";
  // `secret bulk` reads JSON from stdin, as cloudDeploy does
  const sec = Bun.spawn(["bunx", "wrangler", "secret", "bulk", "--name", name], { cwd: dir, env, stdin: new Blob([JSON.stringify({ HUB_ALLOW_IPS: value })]), stdout: "pipe", stderr: "pipe" });
  if ((await sec.exited) !== 0) {
    const err = (await new Response(sec.stderr).text()) + (await new Response(sec.stdout).text());
    return fail(L(`Setting HUB_ALLOW_IPS on ${host} failed (is wrangler logged in there?): `, `在 ${host} 上设置 HUB_ALLOW_IPS 失败（这台机器的 wrangler 登录了吗？）：`) + err.slice(-400));
  }
  await locked(async () => {
    await _pull();
    writeFileSync(P("config.toml"), withAllowIps(toml(), value));
    journal(host, `🛡️ IP allow-list set from the app: ${value ? `${value.split(",").length} entries` : "off"}`);
    await _commitPush("cloud allow_ips from the app");
  });
  return "";
}

/** Why the last cloudDeploy returned false (for the journal: a daemon's console is out of the owner's sight). */
export let lastDeployError = "";

/** This machine's last deploy that worked: the commit and the web client's release. And since then: how many failed, and when to try again. */
export type Deployed = { rev?: string; client?: string; failed?: number; next?: number };
const DEPLOYED = () => join(HOME_DIR, "worker-deployed.json");
export const lastDeploy = (): Deployed => { try { return JSON.parse(readFileSync(DEPLOYED(), "utf8")); } catch { return {}; } };
export const saveDeploy = (d: Deployed) => { try { writeFileSync(DEPLOYED(), JSON.stringify(d)); } catch (e) { console.error("worker-deployed.json", e); } };

/** Deploy the Worker into the owner's Cloudflare account; set the token secret; record the URL (zeno.toml + shared config).
 *  `hasClient`: the caller has just looked for a newer web client. */
export async function cloudDeploy(cfg: Cfg, hasClient = false): Promise<string | false> {
  const { onSteadyCode } = await import("./setup"), url = await onSteadyCode(() => deployHere(cfg, hasClient));
  if (url !== null) return url;
  console.log(lastDeployError = L("An update on this machine was interrupted before its tests were over, and it could not be taken back. Run zeno update, then again: zeno cloud deploy", "这台机器上的更新还没测完就被打断了，也没能退回去。先运行 zeno update，再运行：zeno cloud deploy"));
  return false;
}
async function deployHere(cfg: Cfg, hasClient: boolean) {
  lastDeployError = "";
  const fail = (why: string) => { lastDeployError = why; console.log(why); return false as const; };
  const dir = join(CODE, "backend", "cloud");
  const wr = ["bunx", "wrangler"];
  // a login with several accounts can't deploy non-interactively: [cloud] account (or CLOUDFLARE_ACCOUNT_ID) picks one
  const account = process.env.CLOUDFLARE_ACCOUNT_ID || cfg.cloud?.account;
  const env = { ...process.env, ...(account ? { CLOUDFLARE_ACCOUNT_ID: account } : {}) };
  const who = await $`${wr} whoami`.cwd(dir).env(env).quiet().nothrow();
  if (who.exitCode !== 0 || !/logged in/i.test(who.stdout.toString()) || /not logged in/i.test(who.stdout.toString())) {
    return fail(L("Log in to your own Cloudflare account first (the free plan is enough):\n  bunx wrangler login\nThen run again: hub cloud deploy", "先登录你自己的 Cloudflare 账号（免费版即可）：\n  bunx wrangler login\n然后重新运行：hub cloud deploy"));
  }
  if (!cfg.server?.token) return fail(L("[server] token is missing, run hub init first", "缺少 [server] token，先运行 hub init"));
  const rev = (await $`git rev-parse HEAD`.cwd(CODE).quiet().nothrow()).stdout.toString().trim();
  if (!hasClient && !(await ensureWebClient())) return fail(L("Downloading the web client failed, the Worker was not deployed. Check the network and run again: zeno cloud deploy", "客户端网页下载失败，Worker 没有部署。请检查网络后重新运行：zeno cloud deploy"));
  const client = clientRelease();
  const name = cfg.cloud?.name ?? "zeno";
  // IP allow-list: refuse a list that doesn't parse, or that would shut out the very machine deploying it
  const allow = allowIps(cfg);
  if (allow) {
    const { nets, bad } = parseAllowList(allow);
    if (bad.length) return fail(L(`[cloud] allow_ips has entries that cannot be parsed: ${bad.join(" ")}`, `[cloud] allow_ips 里有无法识别的项：${bad.join(" ")}`));
    const prev = String(cfg.cloud?.domain ? `https://${cfg.cloud.domain}` : cfg.cloud?.url ?? "").replace(/\/$/, "");
    const mine = prev ? (await fetch(`${prev}/cdn-cgi/trace`).then((r) => r.text()).catch(() => "")).match(/^ip=(.+)$/m)?.[1]?.trim() : undefined;
    if (mine && !ipAllowed(mine, nets)) return fail(L(`This machine's public IP ${mine} is not in [cloud] allow_ips: it could not reach the Worker after deploying. Add it first.`, `本机出口 IP ${mine} 不在 [cloud] allow_ips 里：部署后这台机器会连不上 Worker。先把它加进去再部署。`));
  }
  console.log(L(`Deploying to your Cloudflare account (Worker: ${name})…`, `部署到你的 Cloudflare 账号（Worker：${name}）…`));
  // [cloud] domain (e.g. zeno.example.com on a zone in the same account) attaches a Custom Domain and becomes the URL
  const domain = String(cfg.cloud?.domain ?? "").trim();
  // the build date lets the Worker's daily usage report (backend/cloud/src/telemetry.ts) say which Zeno it runs
  const buildVar = `ZENO_BUILD:${await telemetryBuild()}`;
  const deploy = () => $`${wr} deploy --name ${name} ${domain ? ["--domain", domain] : []} --var ${buildVar}`.cwd(dir).env(env).quiet().nothrow();
  let dep = await deploy();
  let out = dep.stdout.toString() + dep.stderr.toString();
  // a brand-new Cloudflare account has no workers.dev subdomain yet, and wrangler can only ask for one with a
  // terminal in front of it — we run it quietly, so on that first deploy hand the user's terminal over for that
  // one-time question, then deploy quietly again to capture the URL (a custom domain never needs workers.dev)
  if (dep.exitCode !== 0 && !domain && /register a workers\.dev subdomain/i.test(out)) {
    const link = out.match(/https:\/\/dash\.cloudflare\.com\/\S+\/workers\/onboarding/)?.[0];
    if (!process.stdin.isTTY)
      return fail(L(`This Cloudflare account has no workers.dev subdomain yet (every account registers one before its first Worker deploy).\nRegister at: ${link ?? "Cloudflare dashboard → Workers & Pages"}\nor run bunx wrangler deploy once interactively in backend/cloud/ and follow the prompts.\nThen run again: hub cloud deploy`, `这个 Cloudflare 账号还没有 workers.dev 子域名（账号第一次部署 Worker 都要先注册一个）。\n注册入口：${link ?? "Cloudflare 控制台 → Workers & Pages"}\n或在 backend/cloud/ 目录交互式运行一次 bunx wrangler deploy，按提示注册。\n然后重新运行：hub cloud deploy`));
    console.log(L("This account has no workers.dev subdomain yet: register one at wrangler's next prompt (one time; every Worker on this account uses it as its prefix)…", "账号还没有 workers.dev 子域名：按 wrangler 接下来的提示注册一个（一次性，之后这个账号的 Worker 都用它做前缀）…"));
    const ask = Bun.spawn([...wr, "deploy", "--name", name], { cwd: dir, env, stdin: "inherit", stdout: "inherit", stderr: "inherit" });
    if ((await ask.exited) !== 0) return fail(L("The workers.dev subdomain was not registered. Register it, then run again: hub cloud deploy", "workers.dev 子域名没有注册成；注册好之后重新运行：hub cloud deploy"));
    dep = await deploy();
    out = dep.stdout.toString() + dep.stderr.toString();
  }
  if (dep.exitCode !== 0) return fail(out.slice(-1500));
  const url = domain ? `https://${domain}` : out.match(/https:\/\/[\w.-]+\.workers\.dev/)?.[0];
  const secrets: Record<string, string> = { HUB_TOKEN: cfg.server.token, HUB_TELEMETRY: telemetryUrl(cfg) ?? "off", ...(allow !== undefined ? { HUB_ALLOW_IPS: allow } : {}) };
  const e = cfg.email ?? {};
  if (e.to && e.host) {
    secrets.HUB_OWNER_EMAIL = String(e.to);
    secrets.HUB_SMTP = JSON.stringify({ host: e.host, port: e.port ?? 465, secure: e.secure ?? (e.port ?? 465) === 465, user: e.user, pass: e.pass, from: e.from ?? e.user });
  } else if (e.to && e.from) { // Cloudflare Email Routing: no SMTP, `from` is an address on a domain with Email Routing on
    secrets.HUB_OWNER_EMAIL = String(e.to);
    secrets.HUB_MAIL_FROM = String(e.from).match(/<([^>]+)>/)?.[1] ?? String(e.from);
  } else console.log(L("Sign a device in with zeno pair. To sign in by email as well, fill in [email] in the shared config.toml and run zeno cloud deploy again", "用 zeno pair 登录设备。想用邮箱登录的话，再填写共享 config.toml 的 [email]，重新运行 zeno cloud deploy"));
  if (cfg.owner?.language) secrets.HUB_LANG = String(cfg.owner.language);
  // Keep the deployed pair when another host takes over; local pairs are machine-specific.
  const existing = await $`${wr} secret list --name ${name}`.cwd(dir).env(env).quiet().nothrow();
  if (existing.exitCode !== 0) return fail("Could not inspect existing Worker secrets; refusing to replace Web Push keys.");
  let names: string[];
  try { names = JSON.parse(existing.stdout.toString()).map((s: { name: string }) => s.name); }
  catch { return fail("Could not parse existing Worker secrets; refusing to replace Web Push keys."); }
  if (!(names.includes("HUB_VAPID_PUBLIC") && names.includes("HUB_VAPID_PRIVATE"))) {
    if (names.includes("HUB_VAPID_PUBLIC") || names.includes("HUB_VAPID_PRIVATE")) return fail("Worker has an incomplete Web Push key pair; repair it before deploying secrets.");
    const vapid = await vapidKeys();
    secrets.HUB_VAPID_PUBLIC = vapid.publicKey;
    secrets.HUB_VAPID_PRIVATE = JSON.stringify(vapid.privateJwk);
  }
  // `secret bulk` reads JSON from stdin — values never touch argv or the console.
  const sec = Bun.spawn([...wr, "secret", "bulk", "--name", name], { cwd: dir, env, stdin: new Blob([JSON.stringify(secrets)]), stdout: "pipe", stderr: "pipe" });
  if ((await sec.exited) !== 0) return fail(L("Setting the Worker secrets failed:\n", "设置 Worker 密钥失败：\n") + (await new Response(sec.stderr).text()).slice(-800));
  if (!url) return fail(L("Deployed, but the address was not detected: put the workers.dev address in [cloud] url in config.toml", "部署成功，但没识别到地址；请把 workers.dev 地址写进 config.toml 的 [cloud] url"));
  // ---- record the URL (machine-local zeno.toml first: the data sync itself goes through this Worker)
  writeHubToml({ cloud: { url, name, ...(account ? { account } : {}), ...(domain ? { domain } : {}) } });
  await locked(async () => {
    await _pull();
    const f = P("config.toml");
    // the account too: without it the primary's next redeploy (on every update) may land in another account
    try { writeFileSync(f, withCloud(readFileSync(f, "utf8"), { url, name, account, domain: domain || undefined })); }
    catch (e) { console.log((e as Error).message); journal(hostName(cfg), `⚠️ ${(e as Error).message}`); } // deployed all the same
    writeFileSync(P("README.md"), L(`# zeno data\n\nPrivate data (kept in your own Cloudflare Worker): tasks, decisions, memory, logs.\n\n## Client\n\nAddress: **${url}**\n\nOpen it and paste the token to connect (or log in with an email code; the machine token is in ~/.zeno/zeno.toml on the host). This address is deployed in your own Cloudflare account and does not change.\n`, `# zeno data\n\n私有数据（保存在你自己的 Cloudflare Worker 里）：任务、决策、记忆、日志。\n\n## 客户端\n\n地址：**${url}**\n\n打开后粘贴 token 连接（或用邮箱验证码登录；机器 token 在主机的 ~/.zeno/zeno.toml 里）。这个地址部署在你自己的 Cloudflare 账号里，固定不变。\n`));
    journal(hostName(cfg), `☁️ cloud hub deployed: ${url}`);
    await _commitPush(`cloud hub ${url}`);
  });
  saveDeploy({ rev, client });
  console.log(L(`✓ Deployed: ${url}`, `✓ 已部署：${url}`));
  return url;
}

/** Record an owner message id as handled; false when it was already handled (a replay after a restart or Worker switch). */
export function claimInboxMessage(seen: string[], id?: string): boolean {
  if (!id) return true;
  if (seen.includes(id)) return false;
  seen.push(id);
  return true;
}
