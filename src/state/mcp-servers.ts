// MCP servers the owner shares with every machine (settings `mcp_servers`, kept in the data repo's settings.json).
// Pure: the app edits them, the server validates them, the runner hands them to Claude Code and Codex.
//
// The data repo syncs through the cloud, so it never holds a secret. A value that needs one (an API key in `env`,
// an Authorization header) names an environment variable instead, `${GITHUB_TOKEN}`, and each machine fills it from
// its own environment when it starts an agent. A server whose variables a machine lacks is left out on that machine.

export type McpServer = {
  name: string;
  /** stdio: a command the machine starts; http: a remote server at `url`. */
  type: "stdio" | "http";
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  /** Off keeps the entry but no agent gets it. */
  enabled?: boolean;
};

export const MCP_NAME = /^[A-Za-z0-9][\w-]{0,39}$/;
const VAR = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
/** Tokens with a well-known shape: never stored, reference a variable instead. So are long opaque strings. */
const SECRET = /\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|sk-[A-Za-z0-9_-]{16,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|glpat-[\w-]{16,})\b|^(Bearer|Basic|token)\s+(?!\$\{)\S{12,}$/i;
const OPAQUE = /^[A-Za-z0-9+/_=.-]{32,}$/;
/** One piece of a name: short, a number, or letters as words have them, with a number after them. Not letters and digits mixed. */
const word = (p: string) => p.length < 5 || /^\d{1,8}$/.test(p) || (/^[A-Za-z]{1,24}\d{0,8}$/.test(p) && !/(?<![a-z])[a-z](?![a-z])/.test(p));
/** Long, but the path of a file or folder, by itself or as `--flag=…` or `NAME=…`, or a flag without a value; every piece of it reads as
 *  a name does. When in doubt it is a key: a path refused can go under Keys, a key let through is in the settings for good. */
const readable = (v: string) => {
  const it = v.replace(/^(?:--?[\w-]+=|[A-Za-z_]\w*=)+/, "");
  return (it.includes("/") || /^--[a-z]/.test(it)) && it.split(/[/._-]+/).every(word);
};

export const looksSecret = (value: string) => {
  const v = value.replace(VAR, "").trim() === "" ? "" : value.trim();
  return SECRET.test(v) || (OPAQUE.test(v) && !readable(v));
};

/** The settings' list, with anything malformed left out. */
export function mcpServers(list: unknown): McpServer[] {
  if (!Array.isArray(list)) return [];
  const strMap = (m: unknown) => (m && typeof m === "object" && !Array.isArray(m)
    ? Object.fromEntries(Object.entries(m).filter(([k, v]) => k && typeof v === "string")) as Record<string, string> : undefined);
  return list.flatMap((s): McpServer[] => {
    if (!s || typeof s !== "object" || typeof s.name !== "string" || !MCP_NAME.test(s.name)) return [];
    const type = s.type === "http" ? "http" : "stdio";
    const out: McpServer = { name: s.name, type, enabled: s.enabled !== false };
    if (type === "stdio") {
      if (typeof s.command !== "string" || !s.command.trim()) return [];
      out.command = s.command.trim();
      out.args = Array.isArray(s.args) ? s.args.filter((a: unknown): a is string => typeof a === "string") : [];
      out.env = strMap(s.env) ?? {};
    } else {
      if (typeof s.url !== "string" || !/^https?:\/\//.test(s.url)) return [];
      out.url = s.url.trim();
      out.headers = strMap(s.headers) ?? {};
    }
    return [out];
  });
}

/** Whether two entries are the same server, set up the same way; one may be switched off. */
export const sameMcp = (a: McpServer, b: McpServer): boolean => { const [x, y] = [a, b].map((s) => JSON.stringify(mcpServers([{ ...s, enabled: true }]))); return x === y; };

/** What is wrong with one entry, or null. Codes, so the app and the server word them each in their own way. */
export function mcpProblem(s: McpServer, others: McpServer[] = []): null | { code: "name" | "duplicate" | "command" | "url" | "secret"; field?: string } {
  if (!MCP_NAME.test(s.name)) return { code: "name" };
  if (others.some((o) => o.name === s.name)) return { code: "duplicate" };
  if (s.type === "stdio" && !s.command?.trim()) return { code: "command" };
  if (s.type === "http" && !/^https?:\/\/\S+$/.test(s.url ?? "")) return { code: "url" };
  const values: [string, string][] = [
    ...Object.entries(s.env ?? {}), ...Object.entries(s.headers ?? {}),
    ...(s.args ?? []).map((a, i): [string, string] => [`arg ${i + 1}`, a]), ["url", s.url ?? ""],
  ];
  const bad = values.find(([, v]) => looksSecret(v));
  return bad ? { code: "secret", field: bad[0] } : null;
}

/** Problems of the whole list (first one), for the server before it writes. */
export function mcpListProblem(list: McpServer[]): null | { name: string; code: string; field?: string } {
  for (let i = 0; i < list.length; i++) {
    const p = mcpProblem(list[i]!, list.slice(0, i));
    if (p) return { name: list[i]!.name, ...p };
  }
  return null;
}

// ---------------------------------------------------------------- editing as text (one "KEY=value" per line)

export const formatPairs = (m: Record<string, string> | undefined, sep = "=") => Object.entries(m ?? {}).map(([k, v]) => `${k}${sep}${v}`).join("\n");
export function parsePairs(text: string, sep: "=" | ":" = "="): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const i = line.indexOf(sep);
    if (i <= 0) continue;
    const k = line.slice(0, i).trim(), v = line.slice(i + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}
/** One word of a command line from `at` on, and where it ends. `escapes`: a backslash makes the quote, space or backslash after it an
 *  ordinary one; null when a quote then stays open. Otherwise, and in '…', a backslash is a character like any other. */
function wordAt(line: string, at: number, escapes: boolean): { word: string; end: number } | null {
  let word = "", i = at;
  while (i < line.length && !/\s/.test(line[i]!)) {
    const c = line[i]!, close = c === '"' || c === "'" ? line.indexOf(c, i + 1) : -1;
    if (escapes && c === "\\" && /^[ "'\\]$/.test(line[i + 1] ?? "")) { word += line[i + 1]; i += 2; }
    else if (escapes && c === '"' && close > 0) {
      let said = "", j = i + 1;
      while (j < line.length && line[j] !== '"') { if (line[j] === "\\" && /^["\\]$/.test(line[j + 1] ?? "")) j++; said += line[j++]; }
      if (j >= line.length) return null;
      word += said; i = j + 1;
    } else if (close > 0) { word += line.slice(i + 1, close); i = close + 1; }
    else { word += c; i++; }
  }
  return { word, end: i };
}
/** A command line split like a shell would (quotes kept together, also those inside a word), first word the command. A backslash is an
 *  escape only where the word before it does not read as a Windows path: a drive, a share, or a name after a backslash. */
export function splitCommand(line: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < line.length; ) {
    if (/\s/.test(line[i]!)) { i++; continue; }
    const plain = wordAt(line, i, false)!, raw = line.slice(i, plain.end + 1), first = raw.search(/\\[ "'\\]/);
    const windows = /\\\w/.test(raw.slice(0, first)) || /(^|["'=])([A-Za-z]:\\|\\\\\w)/.test(raw.slice(0, first + 3));
    const { word, end } = (first >= 0 && !windows && wordAt(line, i, true)) || plain;
    out.push(word);
    i = end;
  }
  return out;
}
/** The line again: `splitCommand` gives the same parts for it. */
export const joinCommand = (parts: string[]) => parts.map((p) => (!p || /[\s"']|\\(\\|$)/.test(p) ? `'${p.replace(/'/g, `'"'"'`)}'` : p)).join(" ");

// ---------------------------------------------------------------- handing them to the agent CLIs

/** The variables an entry needs from the machine. */
export function mcpVars(s: McpServer): string[] {
  const all = [...Object.values(s.env ?? {}), ...Object.values(s.headers ?? {}), ...(s.args ?? []), s.command ?? "", s.url ?? ""].join("\n");
  return [...new Set([...all.matchAll(VAR)].map((m) => m[1]!))];
}

/** The variable a machine receives a signed-in server's access token in (backend/cloud/src/mcp-oauth.ts signs in). */
export const oauthVar = (server: string) => `ZENO_OAUTH_${server.replace(/\W/g, "_").toUpperCase()}`;

/** Remote servers without their own Authorization header use the shared sign-in when there is one. */
export function withOAuth(list: McpServer[], env: Record<string, string | undefined>): McpServer[] {
  return list.map((s) => {
    if (s.type !== "http" || !env[oauthVar(s.name)] || Object.keys(s.headers ?? {}).some((k) => k.toLowerCase() === "authorization")) return s;
    return { ...s, headers: { ...s.headers, Authorization: `Bearer \${${oauthVar(s.name)}}` } };
  });
}

/** On this machine: the enabled entries whose variables are all set, and the names left out for a missing one. */
export function usableMcp(list: McpServer[], env: Record<string, string | undefined>): { use: McpServer[]; missing: { name: string; vars: string[] }[] } {
  const use: McpServer[] = [], missing: { name: string; vars: string[] }[] = [];
  for (const s of list) {
    if (s.enabled === false) continue;
    const lack = mcpVars(s).filter((v) => !env[v]);
    if (lack.length) missing.push({ name: s.name, vars: lack });
    else use.push(s);
  }
  return { use, missing };
}

const fill = (v: string, env: Record<string, string | undefined>) => v.replace(VAR, (_, k) => env[k] ?? "");

/** Claude Code's `--mcp-config` JSON. Without `env` the `${VAR}` references stay for Claude to expand; with it they are
 *  filled in, for the private file the runner hands Claude (so a key is never in the agent's environment or argv). */
export function claudeMcpConfig(list: McpServer[], env?: Record<string, string | undefined>): string {
  const f = (v: string) => (env ? fill(v, env) : v);
  const map = (m: Record<string, string> | undefined) => Object.fromEntries(Object.entries(m ?? {}).map(([k, v]) => [k, f(v)]));
  const servers = Object.fromEntries(list.map((s) => [s.name, s.type === "http"
    ? { type: "http", url: f(s.url!), ...(Object.keys(s.headers ?? {}).length ? { headers: map(s.headers) } : {}) }
    : { type: "stdio", command: f(s.command!), args: (s.args ?? []).map(f), ...(Object.keys(s.env ?? {}).length ? { env: map(s.env) } : {}) }]));
  return JSON.stringify({ mcpServers: servers });
}

/** Antigravity's `mcp_config.json`, with the variables filled in: for the private folder the runner adds to its workspace. */
export function agyMcpConfig(list: McpServer[], env: Record<string, string | undefined>): string {
  const map = (m: Record<string, string> | undefined) => Object.fromEntries(Object.entries(m ?? {}).map(([k, v]) => [k, fill(v, env)]));
  return JSON.stringify({ mcpServers: Object.fromEntries(list.map((s) => [s.name, s.type === "http"
    ? { serverUrl: fill(s.url!, env), headers: map(s.headers) }
    : { command: fill(s.command!, env), args: (s.args ?? []).map((a) => fill(a, env)), env: map(s.env) }])) });
}

const toml = (v: string) => JSON.stringify(v); // a TOML basic string has JSON's escapes
const tomlTable = (m: Record<string, string>) => `{${Object.entries(m).map(([k, v]) => `${toml(k)}=${toml(v)}`).join(",")}}`;
const hasVar = (v: string) => /\$\{[A-Za-z_]\w*\}/.test(v);

/** Codex `-c mcp_servers.<name>=…` overrides, and the environment Codex must be started with. A value that names a
 *  variable never lands in the arguments: it goes through Codex's env indirections (`env_vars`, `bearer_token_env_var`,
 *  `env_http_headers`), filled into `env`. Plain values stay inline.
 *  `env_vars` hands a variable on under its own name only. Where two servers want different values under one name, the later one
 *  starts through `sh`, which names it; without one (`sh` false: Windows) it is left out (`clash`), not given the other's key. */
export function codexMcpLaunch(list: McpServer[], env: Record<string, string | undefined>, sh = true): { args: string[]; env: Record<string, string>; clash: string[] } {
  const out: Record<string, string> = {}, clash: string[] = [];
  const via = (name: string, v: string) => { out[name] = fill(v, env); return name; };
  /** Another server has this variable already, with another value. */
  const taken = (name: string, v: string) => name in out && out[name] !== fill(v, env);
  const args = list.flatMap((s, si) => {
    const parts: string[] = [];
    const tag = `ZENO_MCP_${si}_${s.name.replace(/\W/g, "_").toUpperCase()}`;
    if (s.type === "http") {
      parts.push(`url=${toml(fill(s.url!, env))}`);
      const plain: Record<string, string> = {}, viaEnv: Record<string, string> = {};
      for (const [k, v] of Object.entries(s.headers ?? {})) {
        const bearer = k.toLowerCase() === "authorization" ? v.match(/^Bearer (.*)$/) : null;
        if (bearer && hasVar(v)) {
          const m = bearer[1]!.match(/^\$\{([A-Za-z_]\w*)\}$/);
          parts.push(`bearer_token_env_var=${toml(m && !taken(m[1]!, bearer[1]!) ? via(m[1]!, bearer[1]!) : via(`${tag}_BEARER`, bearer[1]!))}`);
        } else if (hasVar(v)) viaEnv[k] = via(`${tag}_H${Object.keys(viaEnv).length}`, v);
        else plain[k] = v;
      }
      if (Object.keys(plain).length) parts.push(`http_headers=${tomlTable(plain)}`);
      if (Object.keys(viaEnv).length) parts.push(`env_http_headers=${tomlTable(viaEnv)}`);
    } else {
      const vars = Object.entries(s.env ?? {}), renamed = vars.filter(([k, v]) => hasVar(v) && taken(k, v)).map(([k]) => k);
      if (renamed.length && (!sh || renamed.some((k) => !/^[A-Za-z_]\w*$/.test(k)))) { clash.push(s.name); return []; }
      const pass: string[] = [], set: Record<string, string> = {};
      let names = "";
      for (const [k, v] of vars) {
        if (!hasVar(v)) set[k] = v;
        else if (!renamed.includes(k)) pass.push(via(k, v));
        else { const held = via(`${tag}_E${renamed.indexOf(k)}`, v); pass.push(held); names += `export ${k}="$${held}"; `; }
      }
      const [command, ...args] = [...(names ? ["sh", "-c", `${names}exec "$0" "$@"`] : []), fill(s.command!, env), ...(s.args ?? []).map((a) => fill(a, env))];
      parts.push(`command=${toml(command!)}`, `args=[${args.map(toml).join(",")}]`);
      if (pass.length) parts.push(`env_vars=[${pass.map(toml).join(",")}]`);
      if (Object.keys(set).length) parts.push(`env=${tomlTable(set)}`);
    }
    return ["-c", `mcp_servers.${s.name}={${parts.join(",")}}`];
  });
  return { args, env: out, clash };
}
