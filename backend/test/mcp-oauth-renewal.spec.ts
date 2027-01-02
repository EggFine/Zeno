// Renewing the shared sign-in to a remote MCP server (backend/cloud/src/index.ts). Many services take a renewal token once only and
// end the whole sign-in when it comes a second time.
import { Database } from "bun:sqlite";
import { afterAll, expect, mock, test } from "bun:test";
import { oauthVar, type OAuthState } from "../cloud/src/mcp-oauth";
import { _resetSecretCache, sharedSecrets } from "../src/secrets";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
mock.module("cloudflare:email", () => ({ EmailMessage: class {} }));
mock.module("cloudflare:sockets", () => ({ connect: () => { throw new Error("No network in this test"); } }));
const workerModule = "../cloud/src/index";
const { Hub } = await import(workerModule);

const realFetch = globalThis.fetch;
afterAll(() => { globalThis.fetch = realFetch; });

/** What the service's token endpoint answers. */
const service = (answer: (renewalToken: string | null) => Response | Promise<Response>) => {
  let asked = 0;
  globalThis.fetch = (async (input: unknown, init?: { body?: unknown }) => {
    expect(String(input)).toBe("https://auth.example.com/token");
    asked++;
    return answer(new URLSearchParams(String(init?.body)).get("refresh_token"));
  }) as unknown as typeof fetch;
  return () => asked;
};
const refused = (error = "invalid_grant") => Response.json({ error }, { status: 400 });
/** A service that takes each renewal token once. */
function strictService() {
  let n = 1, good: string | null = "renew-1";
  const asked = service(async (token) => {
    good = token === good ? `renew-${++n}` : null;
    const r = good ? Response.json({ access_token: `access-${n}`, refresh_token: good, expires_in: 3600 }) : refused();
    await Bun.sleep(10); // the way back
    return r;
  });
  return { asked, alive: () => good !== null };
}

const tokens = (n: number, endsIn: number) => ({ access_token: `access-${n}`, refresh_token: `renew-${n}`, expires_at: Date.now() + endsIn });
const SOON = 5 * 60_000, ENDED = -1000;
async function hubWith(endsIn: number) {
  const db = new Database(":memory:");
  for (const t of ["secrets", "mcp_oauth"]) db.run(`CREATE TABLE ${t} (name TEXT PRIMARY KEY, sealed TEXT, updated TEXT)`);
  const hub = Object.assign(Object.create(Hub.prototype), {
    env: { HUB_TOKEN: "machine-key" }, machineIps: new Map(), level: () => "ok", get: () => null, set() {},
    sql: { exec: (q: string, ...a: any[]) => { const rows = db.query(q).all(...a); return { toArray: () => rows }; } },
  });
  const state: OAuthState = { meta: { authorization_endpoint: "https://auth.example.com/authorize", token_endpoint: "https://auth.example.com/token" }, client: { client_id: "c" }, resource: "https://mcp.example.com/mcp", tokens: tokens(1, endsIn) };
  await hub.mcpOAuthWrite("docs", state);
  const keys = async () => (await (await hub.handle(new Request("https://hub.test/api/secrets/values", { headers: { authorization: "Bearer machine-key" } }))).json() as any).values[oauthVar("docs")];
  const shown = async () => (await hub.mcpOAuthList())[0]?.signed_in;
  return { hub, state, keys, shown };
}

test("two machines asking for the keys at once renew the sign-in once, and both get the new token", async () => {
  const auth = strictService(), { keys, shown } = await hubWith(SOON);
  expect(await Promise.all([keys(), keys()])).toEqual(["access-2", "access-2"]);
  expect([auth.asked(), auth.alive(), await shown()]).toEqual([1, true, true]);
  expect(await keys()).toBe("access-2"); // and the next one reads it
  expect(auth.asked()).toBe(1);
});

test("a sign-in the service refuses to renew is shown as signed out, and not tried again", async () => {
  for (const error of ["invalid_grant", "invalid_client"]) {
    const asked = service(() => refused(error)), { keys, shown } = await hubWith(ENDED);
    expect(await keys()).toBeUndefined();
    expect(await shown()).toBe(false);
    await keys();
    expect(asked()).toBe(1);
  }
  // what is left of it is still used up
  service(() => refused());
  const { keys, hub } = await hubWith(SOON);
  expect(await keys()).toBe("access-1");
  expect((await hub.mcpOAuthList())[0]).toMatchObject({ signed_in: true, renewable: false });
});

test("a service that is out of reach keeps the sign-in, and the next request renews it", async () => {
  for (const down of [() => { throw new Error("no network"); }, () => new Response("busy", { status: 503 }), () => Response.json({ error: "temporarily_unavailable" }, { status: 400 })]) {
    service(down);
    const { keys, shown } = await hubWith(ENDED);
    expect(await keys()).toBeUndefined();
    expect(await shown()).toBe(true);
    strictService();
    expect(await keys()).toBe("access-2");
  }
});

test("signing in again or out while a renewal is under way wins over it", async () => {
  for (const answer of [() => refused(), () => Response.json({ access_token: "access-2", refresh_token: "renew-2", expires_in: 3600 })]) {
    const { hub, state, keys, shown } = await hubWith(SOON);
    service(async () => { await hub.mcpOAuthWrite("docs", { ...state, tokens: tokens(7, 3600_000) }); return answer(); });
    expect(await keys()).toBe("access-7");
    expect((await hub.mcpOAuthRead("docs")).tokens).toMatchObject({ refresh_token: "renew-7" });
    const other = await hubWith(SOON);
    service(() => { other.hub.sql.exec("DELETE FROM mcp_oauth"); return answer(); });
    expect(await other.keys()).toBeUndefined();
    expect(await other.shown()).toBeUndefined();
    expect(await shown()).toBe(true);
  }
});

test("starting to sign in again does not bring back a token that was renewed meanwhile", async () => {
  const { hub, state, keys } = await hubWith(SOON), auth = strictService(), renew = globalThis.fetch;
  Object.assign(hub, { mcpHttpServer: () => ({ url: "https://mcp.example.com/mcp" }) });
  hub.sql.exec("CREATE TABLE mcp_oauth_pending (state TEXT, name TEXT, verifier TEXT, created INTEGER)");
  const meta = { ...state.meta, registration_endpoint: "https://auth.example.com/register", token_endpoint: "https://auth.example.com/token2" };
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input);
    if (url.endsWith("/token")) return renew(input, init);
    if (url.endsWith("/register")) { expect(await keys()).toBe("access-2"); return Response.json({ client_id: "c2" }); }
    return url.includes("oauth-authorization-server") ? Response.json(meta) : new Response("", { status: 404 });
  }) as typeof fetch;
  expect((await hub.mcpOAuthStart("docs", "https://hub.test", async () => true)).status).toBe(200);
  expect(await hub.mcpOAuthRead("docs")).toMatchObject({ client: { client_id: "c2" }, tokens: { refresh_token: "renew-2" } });
  expect(auth.asked()).toBe(1);
});

test("a machine that starts several tasks at once asks for the keys once", async () => {
  _resetSecretCache();
  let asked = 0;
  const f = (async () => { asked++; await Bun.sleep(5); return Response.json({ values: { K: "v" } }); }) as unknown as typeof fetch;
  const cfg = { cloud: { url: "https://hub.test" }, server: { token: "machine-key" } };
  expect(await Promise.all([1, 2, 3].map(() => sharedSecrets(cfg, f)))).toEqual([{ K: "v" }, { K: "v" }, { K: "v" }]);
  expect(asked).toBe(1);
  await sharedSecrets(cfg, f, 0); // the one after them asks anew
  expect(asked).toBe(2);
  _resetSecretCache();
});
