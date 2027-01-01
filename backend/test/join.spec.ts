// A second machine joins with a pairing link, so that a team without email set up can grow; email still works.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { joinViaLogin } from "../src/setup";

const seen: { path: string; body: any; auth: string | null }[] = [];
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
  const path = new URL(req.url).pathname, body = await req.json() as any, auth = req.headers.get("authorization");
  seen.push({ path, body, auth });
  if (path === "/api/auth/pair") return body.code === "AB12CD34" ? Response.json({ session: "s1" }) : Response.json({ error: "wrong" }, { status: 401 });
  if (path === "/api/auth/verify") return Response.json({ session: "s2" });
  if (path === "/api/host/join") return Response.json({ token: `machine-of-${auth}` });
  return Response.json({ ok: true });
} });
const url = `http://127.0.0.1:${server.port}`;
beforeEach(() => void (seen.length = 0));
afterAll(() => void server.stop(true));

test("a pairing link gets the machine its token, and leaves no session behind", async () => {
  expect(await joinViaLogin(url, "box", "AB12CD34", () => { throw new Error("nothing to ask"); })).toBe("machine-of-Bearer s1");
  expect(seen.map((x) => x.path)).toEqual(["/api/auth/pair", "/api/host/join", "/api/auth/logout"]);
  expect(seen[1]!.body).toEqual({ host: "box" });
});

test("asked for it, the link or its code will do", async () => {
  expect(await joinViaLogin(url, "box", undefined, () => ` ${url}/#pair=AB12-CD34 `)).toBe("machine-of-Bearer s1");
  expect(await joinViaLogin(url, "box", undefined, () => "AB12CD34")).toBe("machine-of-Bearer s1");
  expect(await joinViaLogin(url, "box", undefined, () => "ZZZZZZZZ")).toBeNull();
  expect(await joinViaLogin(url, "box", undefined, () => null)).toBeNull();
});

test("an email still takes the mailed code and the authenticator's", async () => {
  const answers = ["me@example.com", "CODE2345", "123 456"];
  expect(await joinViaLogin(url, "box", undefined, () => answers.shift()!)).toBe("machine-of-Bearer s2");
  expect(seen.slice(0, 2).map((x) => x.body)).toEqual([{ email: "me@example.com" }, { email: "me@example.com", code: "CODE2345", totp: "123456" }]);
});
