// Discord community watch: the reply rules and the spool (unit), then end to end against a local fake Discord —
// the REST API through a stubbed fetch and the Gateway through a real local websocket that speaks the Gateway
// protocol (Hello, Identify, READY, GUILD_CREATE, MESSAGE_CREATE, heartbeats). Covers spool → standing task →
// digest → a gated reply.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { P, readDoc, writeDoc } from "../src/core";
import { BUILTIN_ROUTINES } from "../src/builtin-routines";
import {
  checkReply, classify, digest, discordRules, discordStatus, DISCORD_PERMISSIONS, flush, INTENTS, inviteUrl, readState, replyCmd,
  replyContent, signature, spool, superviseDiscord, writeState, type DiscordState,
} from "../src/discord";

const G = "100000000000000001", CH = "200000000000000001", FORUM = "200000000000000002", OTHER = "200000000000000009", BOT = "900000000000000001";
const cfg = { discord: { enabled: true, guilds: [{ id: G, name: "NSH", channels: [CH, FORUM] }], daily_limit: 2, keywords: ["@NSH", "@huacnlee"] } };
const today = "2026-12-16";
const st = (o: Partial<DiscordState> = {}): DiscordState => ({ acked: 0, digested: 0, seen: {}, sent: {}, self: BOT, ...o });
const seen = (o: Record<string, unknown> = {}) => ({ m1: { channel: CH, parent: CH, author: "u1", ...o } });
const ok = { channel: CH, message: "m1", text: "Use `Window.setTitle`, see https://nsh.dev/docs/window", evidence: "https://nsh.dev/docs/window" };

test("the bot asks for the minimum: Guilds, Guild Messages, Message Content; View, Send, History, Send in Threads", () => {
  expect(INTENTS).toBe(1 + 512 + 32768);
  expect(DISCORD_PERMISSIONS).toBe(String(1024 + 2048 + 65536 + 2 ** 38));
  expect(inviteUrl("123")).toBe(`https://discord.com/oauth2/authorize?client_id=123&scope=bot&permissions=${DISCORD_PERMISSIONS}`);
});

test("settings keep only valid rules, never a token", () => {
  expect(discordRules({ enabled: true, token: "x", guilds: [{ id: G, channels: [CH, "bad", CH] }, { id: "nope" }], daily_limit: 500 }))
    .toEqual({ enabled: true, guilds: [{ id: G, channels: [CH] }], daily_limit: 100 });
  expect(discordRules({}, true)).toEqual({ enabled: false, guilds: [], daily_limit: 20, signature: "", cli: [], keywords: ["@Zeno"] });
});

test("a reply passes only for a watched, spooled, human message, with a cited source", () => {
  expect(checkReply(ok, st({ seen: seen() }), cfg, today)).toBeNull();
  expect(checkReply(ok, st({ seen: seen() }), { discord: { ...cfg.discord, enabled: false } }, today)).toMatch(/turned off/);
  expect(checkReply(ok, st(), cfg, today)).toMatch(/did not come in/);
  expect(checkReply({ ...ok, channel: OTHER }, st({ seen: seen() }), cfg, today)).toMatch(/not 2/);
  expect(checkReply(ok, st({ seen: seen() }), { discord: { ...cfg.discord, guilds: [{ id: G, channels: [] }] } }, today)).toMatch(/no longer watched/);
  expect(checkReply(ok, st({ seen: seen({ author: BOT }) }), cfg, today)).toMatch(/own/);
  expect(checkReply(ok, st({ seen: seen({ bot: true }) }), cfg, today)).toMatch(/bot/);
  expect(checkReply(ok, st({ seen: seen({ replied: "r1" }) }), cfg, today)).toMatch(/already answered/);
  expect(checkReply({ ...ok, evidence: "I know it" }, st({ seen: seen() }), cfg, today)).toMatch(/evidence/);
  expect(checkReply({ ...ok, text: " " }, st({ seen: seen() }), cfg, today)).toMatch(/empty/);
});

test("roadmap, dates, promises and business never go out automatically", () => {
  for (const text of ["We will ship it next week", "下周发布", "The roadmap has it", "什么时候发布？下个版本", "Pricing is $5", "I'll fix it"])
    expect(checkReply({ ...ok, text }, st({ seen: seen() }), cfg, today)).toMatch(/promises|commits|roadmap/);
});

test("a reply the owner approved on a card skips the automatic limits; a judge, ignored or foreign card does not", () => {
  const s = st({ seen: seen(), task: "T-1", sent: { [today]: 2 } });
  const r = { channel: CH, message: "m1", text: "没问题，直接用 nsh add 就可以", decision: "D-1" };
  expect(checkReply(r, s, cfg, today, { answer: "A", task: "T-1", by: "owner(chat)" })).toBeNull();
  expect(checkReply(r, s, cfg, today, {})).toMatch(/no owner answer/);
  expect(checkReply(r, s, cfg, today, { answer: "A", task: "T-1", by: "judge" })).toMatch(/not the owner/);
  expect(checkReply(r, s, cfg, today, { answer: "A", task: "T-2", by: "owner(chat)" })).toMatch(/another task/);
  for (const answer of ["C", "忽略"]) expect(checkReply(r, s, cfg, today, { answer, task: "T-1", by: "owner(chat)" })).toMatch(/not to reply/);
  expect(checkReply(r, { ...s, cards: ["D-1"] }, cfg, today, { answer: "A", task: "T-1", by: "owner(chat)" })).toMatch(/one card covers one reply/);
  expect(checkReply(r, st({ task: "T-1" }), cfg, today, { answer: "A", task: "T-1", by: "owner" })).toMatch(/did not come in/); // still only watched messages
});

test("the daily limit counts automatic replies", () => {
  expect(checkReply(ok, st({ seen: seen(), sent: { [today]: 2 } }), cfg, today)).toMatch(/daily limit of 2/);
});

test("every reply is signed, as small text, within Discord's 2000 characters", () => {
  expect(signature({ owner: { language: "en" } } as any, "claude-opus-5-5")).toBe("Done by Zeno, the maintainers' AI team (Opus 5.5)");
  expect(signature({}, "claude-opus-5-5")).toBe("由维护者的 AI 团队 Zeno 完成（Opus 5.5）");
  expect(signature({ owner: { signature: "Mine" } } as any)).toBe("Mine"); // the owner's line for everywhere, until this place has its own
  expect(signature({ discord: { signature: "— NSH bot" } })).toBe("— NSH bot");
  expect(signature({ discord: { signature: "  " } }, "claude-sonnet-5-5")).toContain("Sonnet 5.5");
  expect(replyContent("hi", "sig")).toBe("hi\n-# sig");
  const long = replyContent("x".repeat(5000), "sig");
  expect(long.length).toBeLessThanOrEqual(2000);
  expect(long.endsWith("-# sig")).toBe(true);
});

test("only messages in watched channels, their threads and forum posts are kept; not the bot's own", () => {
  const s = st({ threads: { "300": FORUM } });
  const m = (o: Record<string, unknown>) => ({ id: "1", guild_id: G, channel_id: CH, type: 0, author: { id: "u1", username: "ann" }, content: "<@9> q", mentions: [{ id: "9", username: "huacnlee" }], ...o });
  expect(classify(m({}), cfg, s)).toMatchObject({ channel: CH, parent: CH, name: "ann" });
  expect(classify(m({ channel_id: "300" }), cfg, s)).toMatchObject({ channel: "300", parent: FORUM });
  expect(classify(m({ channel_id: OTHER }), cfg, s)).toBeNull();
  expect(classify(m({ guild_id: "1999999" }), cfg, s)).toBeNull();
  expect(classify(m({ author: { id: BOT } }), cfg, s)).toBeNull();
  expect(classify(m({ type: 7 }), cfg, s)).toBeNull(); // member join
});

test("only messages containing a configured keyword (default @Zeno) or pinging the bot reach the spool", () => {
  const byDefault = { discord: { ...cfg.discord, keywords: undefined } };
  const said = (content: string) => classify({ id: "1", guild_id: G, channel_id: CH, type: 0, author: { id: "u1", username: "ann" }, content } as any, byDefault, st({ self: BOT }));
  expect(said("typed @zeno by hand")).not.toBeNull();
  expect(said("typed @nsh by hand")).toBeNull();
  const s = st({ self: BOT, roles: { "77": "NSH", "78": "Mods" } });
  const m = (o: Record<string, unknown>) => ({ id: "1", guild_id: G, channel_id: CH, type: 0, author: { id: "u1", username: "ann" }, content: "q", ...o });
  expect(classify(m({}), cfg, s)).toBeNull();
  expect(classify(m({ content: "<@2> hi", mentions: [{ id: "2", username: "bob" }] }), cfg, s)).toBeNull();
  expect(classify(m({ content: "<@&78> hi" }), cfg, s)).toBeNull();
  expect(classify(m({ content: "NSH is nice" }), cfg, s)).toBeNull(); // no @
  expect(classify(m({ content: "<@9> hi", mentions: [{ id: "9", username: "HuaCnLee" }] }), cfg, s)).not.toBeNull();
  expect(classify(m({ content: "<@!9> hi", mentions: [{ id: "9", username: "x", global_name: "Jason", member: { nick: "j" } }] }), cfg, s)).toBeNull();
  expect(classify(m({ content: "<@&77> help" }), cfg, s)).not.toBeNull();
  expect(classify(m({ content: "typed @nsh by hand" }), cfg, s)).not.toBeNull();
  expect(classify(m({ content: `<@${BOT}> ?`, mentions: [{ id: BOT, username: "bot" }] }), cfg, s)).not.toBeNull();
  const custom = (keywords: string[]) => ({ ...cfg, discord: { ...cfg.discord, keywords } });
  expect(classify(m({ content: "how do I use DataTable" }), custom(["datatable"]), s)).not.toBeNull();
  expect(classify(m({ content: "<@9> hi", mentions: [{ id: "9", username: "huacnlee" }] }), custom(["datatable"]), s)).toBeNull();
  expect(classify(m({}), custom([]), s)).not.toBeNull(); // empty list keeps everything
});

test("the digest routine runs daily on the primary, only while Discord is on, and only when the spool grew", () => {
  const r = BUILTIN_ROUTINES.find((x: any) => x.name === "discord-digest") as any;
  expect(r).toMatchObject({ every: "daily 10:00", scheduler: "primary", only_if: "discord", signal: "zeno discord size" });
  expect(r.prompt).toContain("zeno discord digest --mark");
});

// ------------------------------------------------------------------ end to end against a fake Discord
let server: ReturnType<typeof Bun.serve>;
let sockets: any[] = [], identified: any[] = [], heartbeats = 0;
const posted: { channel: string; body: any }[] = [];
const realFetch = globalThis.fetch;
let stop: () => void, seq = 0, nid = 500;
const until = async (cond: () => boolean, ms = 10_000) => { for (let t = 0; t < ms; t += 20) { if (cond()) return; await Bun.sleep(20); } throw new Error("timed out"); };
const dispatch = (t: string, d: unknown) => { for (const ws of sockets) ws.send(JSON.stringify({ op: 0, t, s: ++seq, d })); };
const say = (channel: string, content: string, author = { id: "u7", username: "dev7" }) => { const id = String(++nid); dispatch("MESSAGE_CREATE", { id, channel_id: channel, guild_id: G, type: 0, author, content: `<@9> ${content}`, mentions: [{ id: "9", username: "huacnlee" }], timestamp: "2026-12-16T02:00:00Z" }); return id; };
const batchTask = () => { const id = readState().task; return id && existsSync(P("tasks", "inbox", `${id}.md`)) ? P("tasks", "inbox", `${id}.md`) : ""; };

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    fetch(req, s) { return s.upgrade(req, { data: null }) ? undefined : new Response("no", { status: 400 }); },
    websocket: {
      // The client drops a connection whose last heartbeat is unanswered at the next one, then backs off 2 s, 4 s, 8 s.
      // At 200 ms a busy host answered too late, so it never got connected (Discord itself asks for about 41 s).
      open(ws) { sockets.push(ws); ws.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 4000 } })); },
      message(ws, raw) {
        const p = JSON.parse(String(raw));
        if (p.op === 1) { heartbeats++; ws.send(JSON.stringify({ op: 11 })); }
        if (p.op === 2) {
          identified.push(p.d);
          ws.send(JSON.stringify({ op: 0, t: "READY", s: ++seq, d: { session_id: "s1", resume_gateway_url: `ws://127.0.0.1:${server.port}`, user: { id: BOT, username: "zeno-bot" }, application: { id: "app1" } } }));
          ws.send(JSON.stringify({ op: 0, t: "GUILD_CREATE", s: ++seq, d: { id: G, name: "NSH", channels: [{ id: CH, name: "help", type: 0 }, { id: FORUM, name: "questions", type: 15 }, { id: "v1", name: "voice", type: 2 }], threads: [{ id: "301", parent_id: FORUM }] } }));
        }
      },
      close(ws) { sockets = sockets.filter((x) => x !== ws); },
    },
  });
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    if (!url.startsWith("https://discord.com/api/v10")) return realFetch(input, init);
    const path = url.slice("https://discord.com/api/v10".length);
    if (init?.headers?.Authorization !== "Bot test-token") return Response.json({ message: "401: Unauthorized" }, { status: 401 });
    if (path === "/gateway/bot") return Response.json({ url: `ws://127.0.0.1:${server.port}` });
    const post = path.match(/^\/channels\/(\d+)\/messages$/);
    if (post && init?.method === "POST") { const body = JSON.parse(init.body); posted.push({ channel: post[1]!, body }); return Response.json({ id: String(++nid) }); }
    return Response.json({ message: "Unknown" }, { status: 404 });
  }) as typeof fetch;
  process.env.ZENO_DISCORD_BOT_TOKEN = "test-token";
  process.env.ZENO_MODEL = "claude-opus-5-5";
  mkdirSync(P("journal"), { recursive: true });
  writeFileSync(P("settings.json"), JSON.stringify({ discord: { enabled: true, guilds: [{ id: G, name: "NSH", channels: [CH, FORUM] }], daily_limit: 5, keywords: ["@NSH", "@huacnlee"] } }));
  stop = superviseDiscord("test-host", async (fn) => fn(), 60_000);
});

afterAll(() => {
  stop?.();
  server?.stop(true);
  globalThis.fetch = realFetch;
  delete process.env.ZENO_DISCORD_BOT_TOKEN;
  delete process.env.ZENO_MODEL;
});

test("Discord end to end: connected, watched messages → one standing task → digest → a gated, signed reply", async () => {
  await until(() => discordStatus().state === "connected" && sockets.length > 0);
  expect(identified[0]).toMatchObject({ token: "test-token", intents: INTENTS });
  const v = discordStatus();
  expect(v).toMatchObject({ state: "connected", bot: "zeno-bot", app: "app1" });
  expect(v.guilds?.[0]?.channels.map((c) => c.name)).toEqual(["help", "questions"]); // text and forum only

  const q = say(CH, "How do I set the window title in NSH?");
  say("301", "Forum post: Button press not firing on Linux"); // a thread under the watched forum
  say(OTHER, "off-topic chatter"); // not watched
  say(CH, "beep", { id: "b2", username: "otherbot", bot: true } as any); // another bot: spooled for context, never wakes
  await until(() => !!batchTask() && readState().acked === 3, 15_000);
  const body = readFileSync(batchTask(), "utf8");
  expect(body).toContain("How do I set the window title");
  expect(body).toContain("thread in " + FORUM);
  expect(body).not.toContain("off-topic");
  expect(body).not.toContain("beep");
  expect(body).toContain("zeno discord reply");
  expect(body).toContain("The owner's own rules come first"); // the defaults told agents to answer what the owner wants asked first (T-16683)
  expect(body).toContain("`grep -i discord`");

  const d = digest(true);
  expect(d).toContain("Button press not firing");
  expect(d).toContain("otherbot (bot)");
  expect(digest(false)).toContain("No new Discord messages");

  // refused: no source, and a roadmap answer; nothing posted
  await expect(replyCmd({ discord: { enabled: true, guilds: [{ id: G, channels: [CH] }] } } as any, { channel: CH, message: q, text: "Soon, next week" , evidence: "#12" }, "test-host")).rejects.toThrow(/refused/);
  expect(posted.length).toBe(0);
  const live = JSON.parse(readFileSync(P("settings.json"), "utf8"));
  const id = await replyCmd(live, { channel: CH, message: q, text: "Use `Window.setTitle(...)`: https://nsh.dev/docs/window", evidence: "https://nsh.dev/docs/window" }, "test-host");
  expect(posted).toHaveLength(1);
  expect(posted[0]!.body.content).toMatch(/-# .*AI.*Zeno/);
  expect(posted[0]!.body.message_reference.message_id).toBe(q);
  expect(posted[0]!.body.allowed_mentions.parse).toEqual([]);
  expect(posted[0]!.body.flags).toBe(4); // SUPPRESS_EMBEDS: no link previews
  expect(readState().seen[q]?.replied).toBe(id);
  // an approved card sends one reply: it is recorded, does not use the automatic quota, and cannot be used again
  const q2 = say(CH, "@NSH is there a SafeArea?"), q3 = say(CH, "@NSH when is 1.0?");
  await until(() => !!readState().seen[q2] && !!readState().seen[q3]);
  mkdirSync(P("decisions", "closed"), { recursive: true });
  writeFileSync(P("decisions", "closed", "D-7.md"), `---\nid: D-7\ntask: ${readState().task}\nanswer: A\nanswered_by: owner(chat)\n---\n`);
  const quota = readState().sent;
  await replyCmd(live, { channel: CH, message: q2, text: "没问题，用 padding", decision: "D-7" }, "test-host");
  expect(readState()).toMatchObject({ cards: ["D-7"], sent: quota });
  await expect(replyCmd(live, { channel: CH, message: q3, text: "I'll ship it next week", decision: "D-7" }, "test-host")).rejects.toThrow(/one card covers one reply/);
  digest(true);
  // once per message
  await expect(replyCmd(live, { channel: CH, message: q, text: "again https://x.y", evidence: "https://x.y" }, "test-host")).rejects.toThrow(/already answered/);
  await until(() => heartbeats > 0);
  expect(digest(false)).toContain("No new"); // the reply itself is not spooled (bot's own message)
}, 30_000);

test("a ping of a role made or renamed after Zeno connected reaches it", async () => {
  const ping = (role: string) => { const id = String(++nid); dispatch("MESSAGE_CREATE", { id, channel_id: CH, guild_id: G, type: 0, author: { id: "u7", username: "dev7" }, content: `<@&${role}> how do I build it?`, mentions: [], mention_roles: [role], timestamp: "2026-12-16T02:00:00Z" }); return id; };
  dispatch("GUILD_ROLE_CREATE", { guild_id: G, role: { id: "7701", name: "NSH Helpers" } });
  dispatch("GUILD_ROLE_CREATE", { guild_id: G, role: { id: "7702", name: "new role" } });
  dispatch("GUILD_ROLE_UPDATE", { guild_id: G, role: { id: "7702", name: "NSH" } });
  const asked = [ping("7701"), ping("7702")];
  await until(() => asked.every((id) => !!readState().seen[id]), 3000);
});

test("a reply Discord did not confirm is not posted twice, and is sent after all when it never arrived", async () => {
  const live = { discord: { ...cfg.discord, daily_limit: 50 } }, text = "Run the build script: https://nsh.dev/docs/build", evidence = "https://nsh.dev/docs/build";
  let channel: any[] = [], how: "late" | "lost" | "refused" | "ok" = "ok"; // what happens to a post
  let last = 0n;
  const later = () => String(last = last + 1n > now() ? last + 1n : now()), now = () => BigInt(Date.now() - 1420070400000) << 22n;
  const others = (n: number) => { for (let i = 0; i < n; i++) channel.push({ id: later(), author: { id: "u8" }, content: "hi" }); };
  const fake = (async (u: string, init: any) => {
    if (init.method === "GET") { // as Discord: the next ones after that id, the newest of them first
      const q = new URL(u).searchParams, after = BigInt(q.get("after")!);
      return Response.json(channel.filter((m) => BigInt(m.id) > after).slice(0, Number(q.get("limit"))).reverse());
    }
    const b = JSON.parse(init.body), m = { id: later(), author: { id: BOT }, content: b.content, message_reference: b.message_reference };
    if (how === "refused") return Response.json({ message: "You are being rate limited." }, { status: 429 });
    if (how !== "lost") channel.push(m);
    if (how !== "ok") throw new DOMException("The operation timed out.", "TimeoutError");
    return Response.json(m);
  }) as unknown as typeof fetch;
  const ask = (id: string) => { const s = readState(); s.self = BOT; spool({ guild: G, channel: CH, parent: CH, id, author: "u7", name: "dev7", bot: false, text: "@NSH how do I build?", at: "2026-12-16T02:00:00Z" }, s); writeState(s); channel = []; };
  const reply = (id: string, o: object = {}) => replyCmd(live, { channel: CH, message: id, text, evidence, ...o }, "test-host", fake);
  const wait = (id: string, minutes = 3) => { const s = readState(); s.seen[id]!.replied = s.seen[id]!.replied!.replace(/\d+/, (at) => String(Number(at) - minutes * 60_000)); writeState(s); };
  const sent = () => Object.values(readState().sent).reduce((a, b) => a + b, 0), before = sent();

  ask("8001"); how = "late"; // it is there, only the answer was slow
  await expect(reply("8001")).rejects.toThrow("timed out");
  how = "ok";
  await expect(reply("8001")).rejects.toThrow("may be on its way");
  wait("8001");
  await expect(reply("8001")).rejects.toThrow(`already answered this message (${channel[0].id})`);
  expect(channel).toHaveLength(1);

  ask("8002"); how = "lost"; // it never got there; the owner's card for it is free again too
  mkdirSync(P("decisions", "closed"), { recursive: true });
  writeFileSync(P("decisions", "closed", "D-8.md"), `---\nid: D-8\nanswer: A\nanswered_by: owner(chat)\n---\n`);
  await expect(reply("8002", { decision: "D-8" })).rejects.toThrow("timed out");
  how = "ok"; wait("8002");
  await reply("8002", { decision: "D-8" });
  expect(channel).toHaveLength(1);

  ask("8003"); how = "refused"; // turned down: at once again
  await expect(reply("8003")).rejects.toThrow("rate limited");
  how = "ok";
  await reply("8003");
  expect(channel).toHaveLength(1);
  expect(sent()).toBe(before + 2);

  ask("8004"); how = "late"; // it is there, behind more than one page of what others wrote
  others(250);
  await expect(reply("8004")).rejects.toThrow("timed out");
  others(50); how = "ok"; wait("8004");
  await expect(reply("8004")).rejects.toThrow("already answered this message");

  ask("8005"); how = "lost"; // it is not there, after all of them were read
  await expect(reply("8005")).rejects.toThrow("timed out");
  others(200); how = "ok"; wait("8005");
  await reply("8005");
  expect(channel).toHaveLength(201);

  ask("8006"); how = "lost"; // nor here, and it was noticed only after many more had been written
  writeFileSync(P("decisions", "closed", "D-8006.md"), `---\nid: D-8006\nanswer: A\nanswered_by: owner(chat)\n---\n`);
  await expect(reply("8006", { decision: "D-8006" })).rejects.toThrow("timed out");
  wait("8006", 11); others(600); how = "ok";
  await reply("8006", { decision: "D-8006" });
  expect(channel).toHaveLength(601);

  ask("8007"); how = "late"; // too many to read in the minutes it was sent: rather no reply than two
  others(600);
  await expect(reply("8007")).rejects.toThrow("timed out");
  how = "ok"; wait("8007");
  await expect(reply("8007")).rejects.toThrow("may be on its way");
  expect(channel).toHaveLength(601);
});

test("the Discord task stays with the machine that keeps its messages, also after that machine was renamed", () => {
  const more = (id: string) => { const s = readState(); spool({ guild: G, channel: CH, parent: CH, id, author: "u7", name: "dev7", bot: false, text: "@NSH hi", at: "2026-12-16T02:00:00Z" }, s); writeState(s); flush("test-host"); };
  more("9001"); // (queued, if the test above left nothing)
  mkdirSync(P("tasks", "done"), { recursive: true });
  for (const folder of ["inbox", "done"]) {
    const { meta, body } = readDoc(batchTask());
    writeDoc(batchTask(), { ...meta, host: "old-name" }, body);
    if (folder === "done") renameSync(batchTask(), P("tasks", "done", `${meta.id}.md`));
    more(`9002${folder.length}`);
    expect(readDoc(batchTask()).meta.host).toBe("test-host");
  }
  // one that only coordinates starts nothing: another machine takes it, and where somebody put it, it stays
  const settings = P("settings.json"), was = readFileSync(settings, "utf8");
  writeFileSync(settings, JSON.stringify({ ...JSON.parse(was), host: { max_parallel: 0 } }));
  try {
    more("9100"); expect(readDoc(batchTask()).meta.host).toBe("any");
    writeDoc(batchTask(), { ...readDoc(batchTask()).meta, host: "laptop" }, "");
    more("9101"); expect(readDoc(batchTask()).meta.host).toBe("laptop");
    rmSync(batchTask());
    more("9102"); expect(readDoc(batchTask()).meta.host).toBe("any");
  } finally { writeFileSync(settings, was); }
});
