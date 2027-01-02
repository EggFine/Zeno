import { describe, expect, test } from "bun:test";
import { claudeMcpConfig, codexMcpLaunch, joinCommand, looksSecret, mcpProblem, mcpServers, parsePairs, splitCommand, usableMcp } from "../../src/state/mcp-servers";

const gh = { name: "github", type: "stdio", command: "npx", args: ["-y", "@modelcontextprotocol/server-github"], env: { GITHUB_PERSONAL_ACCESS_TOKEN: "${GITHUB_TOKEN}", LOG: "warn" } } as const;
const remote = { name: "docs", type: "http", url: "https://mcp.example.com/mcp", headers: { Authorization: "Bearer ${DOCS_TOKEN}", "X-Team": "zeno" } } as const;

describe("shared MCP servers", () => {
  test("malformed entries are left out", () => {
    expect(mcpServers([gh, { name: "bad name", type: "stdio", command: "x" }, { name: "x", type: "http", url: "ftp://a" }, null]).map((s) => s.name)).toEqual(["github"]);
  });
  test("literal secrets are refused, variable references are fine", () => {
    expect(looksSecret("${GITHUB_TOKEN}")).toBe(false);
    expect(looksSecret("Bearer ${X}")).toBe(false);
    expect(looksSecret("warn")).toBe(false);
    expect(looksSecret("ghp_abcdefghijklmnopqrstuvwxyz0123")).toBe(true);
    expect(looksSecret("Bearer abcdefghijklmnop")).toBe(true);
    expect(mcpProblem({ ...gh, env: { T: "sk-abcdefghijklmnopqrstu" } } as any)).toEqual({ code: "secret", field: "T" });
    expect(mcpProblem(gh as any, [gh as any])).toEqual({ code: "duplicate" });
    expect(mcpProblem(gh as any)).toBeNull();
  });
  test("a long path or flag is no secret, a key in one is", () => {
    const problem = (line: string) => { const [command = "", ...args] = splitCommand(line); return mcpProblem({ name: "files", type: "stdio", command, args, env: {} }); };
    for (const fine of ["npx -y @modelcontextprotocol/server-filesystem /Users/sam/Documents/Projects/site2", "node /home/sam/code/weather-mcp/build/index.js", "node packages/v2/weather-server/build/index.js",
      "node ../weather-server/packages/v2/index.js", "uv --directory=/srv/mcp/weather2/server/current run main.py", "server --allow-reading-outside-of-the-folder",
      "/Users/sam/Developer/iOS/WeatherMCPServer/build2026/node-v20.11.0-linux-x64/bin/node", "x DATA_DIR=/home/sam/Documents/Work2026/ClientFolder"]) expect([fine, problem(fine)]).toEqual([fine, null]);
    const hex = "9f8e7d6c5b4a39281706f5e4d3c2b1a0ffeeddcc", base64 = "/k9Xw/Ab3dEf7hIjKlMn0pQrStUvWxYz+12345678=";
    for (const key of [hex, base64, `k9Xw/Ab3dEf7hIjKlMn0pQrStUvWxYz+12345678=`, `--api-key=${hex}`, `--api-key=${base64}`, `/home/sam/${hex}/x`, "abcdefghijklmnopqrstuvwxyzabcdefgh",
      // given as NAME=value, in pieces between slashes, or at the end of a path: when in doubt it is a key
      `API_KEY=${hex}`, `API_KEY=${base64}`, `--env=API_KEY=${base64}`, "API_KEY=zQwErTyUiOpAsDfGhJkLzXcVbNmQwErTy", "SECRET_KEY=tRfVbGtYhNuJm/K7QWERT/bNxRtiCYPLMOKNIJBUH", "SECRET_KEY=tRfVbGtYhNuJm/KaQWERT/bNxRtiCYPLMOKNIJBUH",
      "/hooks/aaJhbGciOiJub25lIn0.aaJzdWIiOiJub2JvZHkifQ.c2lnbmF0dXJlLW9mLW5vYm9keQ", "/services/T00AAAAAA11/B00BBBBBB22/c9Yj3Mn8Ro5St6Uv2Xz7Ac4D", "API_PASSWORD=purple-monkey-window-candle-seven"])
      expect([key, problem(`node server.js ${key}`)]).toEqual([key, { code: "secret", field: "arg 2" }]);
  });
  test("a machine without a variable leaves the server out", () => {
    const list = mcpServers([gh, remote, { ...gh, name: "off", enabled: false }]);
    const r = usableMcp(list, { GITHUB_TOKEN: "t" });
    expect(r.use.map((s) => s.name)).toEqual(["github"]);
    expect(r.missing).toEqual([{ name: "docs", vars: ["DOCS_TOKEN"] }]);
  });
  test("Claude gets the references unexpanded", () => {
    const cfg = JSON.parse(claudeMcpConfig(mcpServers([gh, remote])));
    expect(cfg.mcpServers.github).toEqual({ type: "stdio", command: "npx", args: gh.args, env: gh.env });
    expect(cfg.mcpServers.docs.headers.Authorization).toBe("Bearer ${DOCS_TOKEN}");
  });
  test("Claude's private file gets the values filled in", () => {
    const cfg = JSON.parse(claudeMcpConfig(mcpServers([gh, remote]), { GITHUB_TOKEN: "t", DOCS_TOKEN: "d" }));
    expect(cfg.mcpServers.github.env.GITHUB_PERSONAL_ACCESS_TOKEN).toBe("t");
    expect(cfg.mcpServers.docs.headers.Authorization).toBe("Bearer d");
  });
  test("Codex gets -c overrides, keys only through its environment", () => {
    const { args, env } = codexMcpLaunch(mcpServers([gh, remote]), { GITHUB_TOKEN: "t", DOCS_TOKEN: "d" });
    expect(args).toEqual([
      "-c", 'mcp_servers.github={command="npx",args=["-y","@modelcontextprotocol/server-github"],env_vars=["GITHUB_PERSONAL_ACCESS_TOKEN"],env={"LOG"="warn"}}',
      "-c", 'mcp_servers.docs={url="https://mcp.example.com/mcp",bearer_token_env_var="DOCS_TOKEN",http_headers={"X-Team"="zeno"}}',
    ]);
    expect(env).toEqual({ GITHUB_PERSONAL_ACCESS_TOKEN: "t", DOCS_TOKEN: "d" });
    expect(args.join(" ")).not.toMatch(/="t"|="d"/);
    const h = codexMcpLaunch(mcpServers([{ name: "x", type: "http", url: "https://x.dev/mcp", headers: { "X-Key": "k-${K}", Authorization: "Bearer pre-${K}" } }]), { K: "s" });
    expect(h.args[1]).toContain('bearer_token_env_var="ZENO_MCP_0_X_BEARER"');
    expect(h.args[1]).toContain('env_http_headers={"X-Key"="ZENO_MCP_0_X_H0"}');
    expect(h.env).toEqual({ ZENO_MCP_0_X_BEARER: "pre-s", ZENO_MCP_0_X_H0: "k-s" });
  });
  const own = (name: string, key: string) => ({ name, type: "stdio", command: process.execPath, args: ["-e", "console.log(process.env.API_KEY, process.argv.at(-1))", "--", `${name}'s own "folder"`], env: { API_KEY: key, LOG: "warn" } });
  const work = own("work", "${WORK_KEY}"), home = own("home", "${HOME_KEY}"), keys = { WORK_KEY: "w-1", HOME_KEY: 'h 2 "x"' };
  test.skipIf(process.platform === "win32")("Codex starts two servers that name their key alike each with its own", () => {
    const { args, env } = codexMcpLaunch(mcpServers([work, home, { ...work, name: "again" }]), keys);
    expect(args.join(" ")).not.toContain("w-1");
    const servers = args.filter((a) => a !== "-c").map((a) => Object.entries<any>((Bun.TOML.parse(a) as any).mcp_servers)[0]!);
    // as Codex does it: a server gets the variables it lists from Codex's own environment, and no others
    const said = servers.map(([name, s]) => [name, Bun.spawnSync([s.command, ...s.args], { env: { PATH: process.env.PATH!, ...Object.fromEntries(s.env_vars.map((k: string) => [k, env[k]])), ...s.env } }).stdout.toString().trim()]);
    expect(said).toEqual([["work", `w-1 work's own "folder"`], ["home", `h 2 "x" home's own "folder"`], ["again", `w-1 work's own "folder"`]]);
  });
  test("where Codex cannot give a server its own key it does not start it, and says which", () => {
    const { args, env, clash } = codexMcpLaunch(mcpServers([work, home]), keys, false);
    expect([args.length, env, clash]).toEqual([2, { API_KEY: "w-1" }, ["home"]]);
  });
  test("a remote server's token is not another server's variable of that name", () => {
    const both = [{ name: "tool", type: "stdio", command: "x", env: { DOCS_TOKEN: "${OTHER}" } }, remote];
    for (const list of [both, [...both].reverse()]) {
      const { args, env } = codexMcpLaunch(mcpServers(list), { DOCS_TOKEN: "d", OTHER: "o" });
      const of = (name: string) => args.find((a) => a.startsWith(`mcp_servers.${name}=`))!;
      expect(env[of("docs").match(/bearer_token_env_var="(\w+)"/)![1]!]).toBe("d");
      expect(env[of("tool").match(/env_vars=\["(\w+)"\]/)![1]!]).toBe("o");
    }
  });
  test("editing helpers", () => {
    expect(splitCommand(`npx -y "a b" 'c'`)).toEqual(["npx", "-y", "a b", "c"]);
    const line = 'npx -y mcp-remote https://mcp.example.com --header="Authorization: Bearer ${TOKEN}" --note=\'a "b"\'';
    expect(splitCommand(line)).toEqual(["npx", "-y", "mcp-remote", "https://mcp.example.com", "--header=Authorization: Bearer ${TOKEN}", '--note=a "b"']);
    // a backslash as in a shell, where it cannot be part of a Windows path
    expect(splitCommand(String.raw`x "say \"hi\" now" /Users/sam/My\ Folder it\'s '{"a\b"}' "{\"dir\":\"/tmp\"}" "ends\\"`)).toEqual(["x", 'say "hi" now', "/Users/sam/My Folder", "it's", '{"a\\b"}', '{"dir":"/tmp"}', "ends\\"]);
    for (const [line, parts] of [[String.raw`C:\tools\mcp.exe C:\Users\sam\ "C:\Program Files\" "D:\x"`, ["C:\\tools\\mcp.exe", "C:\\Users\\sam\\", "C:\\Program Files\\", "D:\\x"]], [String.raw`\\nas\team --dir="C:\My Files\a" "my dir\" next`, ["\\\\nas\\team", "--dir=C:\\My Files\\a", "my dir\\", "next"]]] as const)
      expect(splitCommand(line)).toEqual([...parts]);
    // whatever the parts are, the editor opens them again as they were
    const some = ["a", " ", '"', "'", "\\", ":"], words = some.reduce<string[]>((all) => [...all, ...all.filter((w) => w.length === all.at(-1)!.length).flatMap((w) => some.map((c) => w + c))], [""]).filter((w) => w.length < 5);
    expect(words.length).toBe(1555);
    for (const w of words) for (const parts of [["x", w, "y"], [w, w]]) expect(splitCommand(joinCommand(parts))).toEqual(parts);
    expect(parsePairs("A=1\n\nB = x=y\nbad", "=")).toEqual({ A: "1", B: "x=y" });
    expect(parsePairs("Authorization: Bearer ${X}", ":")).toEqual({ Authorization: "Bearer ${X}" });
  });
});
