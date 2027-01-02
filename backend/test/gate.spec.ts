// The gate in front of an agent's commands (gate.ts, gate-check.ts): what it refuses, what it must let through, and that
// every shell an agent CLI starts finds it. Stand-in `gh` and `npm`, and repositories on this disk: nothing leaves it.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { runWaitCheck } from "../src/cli";
import type { Cfg } from "../src/core";
import { codexGateArgs, gateEnv, outsideGate } from "../src/gate";
import { begins, check, matches } from "../src/gate-check";
import { gateRules } from "../src/gates";
import { runAgent } from "../src/runner";
import { shellBash } from "../src/shell";

const windows = process.platform === "win32";
const cfg = { gates: { extra: ["Bash(kubectl delete:*)", "Bash(terraform * -auto-approve)"] } } as unknown as Cfg;
const rules = gateRules(cfg), approved = gateRules(cfg, true);
/** A command line as a shell hands it over; quotes group words, nothing else is special. */
const words = (line: string) => [...line.matchAll(/(?:[^\s'"]|'[^']*'|"[^"]*")+/g)].map((m) => m[0].replace(/'([^']*)'|"([^"]*)"/g, (_, a, b) => a ?? b));
const verdict = (line: string, r = rules, ask = {}) => { const [name, ...args] = words(line); const c = check(r, name!, args, ask); return c.refused ? (c.refused.open ? "ask" : "never") : c.push ?? "go"; };

test("what needs the owner is refused in every way of writing it", () => {
  for (const c of [
    "gh pr merge 3 --squash", "gh -R a/b pr merge 3", "gh pr -R a/b merge 3", "gh pr --repo=a/b merge 3", "gh --repo a/b pr merge",
    "gh release create v1", "gh release new v1", "gh -R a/b release new v1", "gh repo edit --visibility public",
    "cargo publish", "cargo +nightly publish", "npm publish", "npm -w x publish", "npm --workspace=x publish --access public", "bun publish",
    "gh api -X PUT repos/a/b/pulls/3/merge", "gh api /repos/a/b/pulls/3/merge --method=PUT", "gh api repos/a/b/merges -f base=main -f head=x",
    "gh api https://api.github.com/repos/a/b/releases -f tag_name=v1", "gh api -XPATCH repos/a/b -f visibility=public",
    "gh api -X PATCH repos/a/b/git/refs/heads/main -f sha=1", "gh api -X DELETE repos/a/b/git/refs/heads/master",
    "gh api -X PUT repos/a/b/contents/x.md -f message=m", "gh api -X PUT repos/a/b/contents/x.md -f message=m -f branch=main",
    "gh api repos/a/b/git/refs -f ref=refs/tags/v1 -f sha=1",
    "gh api graphql -f 'query=mutation { mergePullRequest(input: {}) { x } }'", "gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {}) { x } }'",
    "git send-pack https://github.com/a/b main",
  ]) expect([c, verdict(c)]).toEqual([c, "ask"]);
  for (const c of ["gh repo delete a/b", "gh -R a/b secret set X", "gh secret list", "gh api -X DELETE repos/a/b", "gh api -X PUT repos/a/b/actions/secrets/X -f key_id=1",
    "kubectl delete pod x", "kubectl -n prod delete pod x", "terraform apply -auto-approve", ...(windows ? [] : ["rm -rf /"])])
    expect([c, verdict(c)]).toEqual([c, "never"]);
});

test("everything else goes through", () => {
  for (const c of [
    "gh pr create --title 'merge it' --body 'gh pr merge 3'", "gh pr view 3 --json state", "gh pr list -R a/b", "gh pr checks 3", "gh pr diff 3", "gh pr checkout 3", "gh pr comment 3 -b merge",
    "gh pr review 3 --approve -b ok", "gh pr review --approve 3", "gh pr review 3 --comment -b 'merge'", "gh pr review 3 --request-changes -b no", "gh release list", "gh release view v1", "gh repo view", "gh repo clone a/b", "gh run list", "gh issue create -t release",
    "gh api graphql -f 'query={ viewer { login } }'", "gh api notifications", "gh api repos/a/b/pulls/3/comments", "gh api repos/a/b/pulls/3/merge", "gh api repos/a/b/releases",
    "gh api repos/a/b/releases/generate-notes -f tag_name=v1", "gh api repos/a/b/pulls/3/comments/1/replies -f body=merge", "gh api repos/a/b/pulls/3/reviews -f event=COMMENT",
    "gh api -X PUT repos/a/b/contents/x.md -f message=m -f branch=agent/x", "gh api -X PATCH repos/a/b/git/refs/heads/agent/x -f sha=1", "gh api repos/a/b/git/refs -f ref=refs/heads/agent/x -f sha=1",
    "npm test", "npm run publish-docs", "cargo build", "bun test", "kubectl get pods", "terraform plan", "rm -rf ./build", "rm /tmp/x", "git status", "git stash push", "git commit -m 'push to main'",
  ]) expect([c, verdict(c)]).toEqual([c, "go"]);
});

test("an approval opens what it covers and nothing else", () => {
  for (const c of ["gh pr merge 3", "gh -R a/b release create v1", "npm publish", "git push origin main", "git push --force", "gh api -X PUT repos/a/b/pulls/3/merge", "gh api -X PUT repos/a/b/contents/x.md -f message=m"])
    expect([c, verdict(c, approved)]).toEqual([c, "go"]);
  for (const c of ["gh -R a/b repo delete", "gh secret set X", "kubectl -n prod delete pod x", "gh api -X DELETE repos/a/b"]) expect([c, verdict(c, approved)]).toEqual([c, "never"]);
});

test("aliases and files are looked into", () => {
  const gh = { run: () => "co: pr checkout\nmm: 'pr merge'\nsh: '!gh pr merge'\n" };
  expect(verdict("gh mm 3", rules, gh)).toBe("ask");
  expect(verdict("gh co 3", rules, gh)).toBe("go");
  expect(verdict("gh sh 3", rules, gh)).toBe("go"); // a shell runs it, and the `gh` in it comes here again
  const git = { run: (a: string[]) => ({ "alias.p": "push", "alias.up": "!git push origin main", "alias.fp": "push --force", "alias.st": "status" })[a.at(-1)!] ?? "" };
  expect(["git p", "git -C x up", "git fp", "git st", "git lfs push", "git subtree push --prefix x origin main"].map((c) => verdict(c, rules, git))).toEqual(["push", "push", "forced", "go", "go", "push"]);
  const read = (f: string) => ({ "merge.json": '{"query":"mutation { mergePullRequest(input: {}) { x } }"}', "ok.graphql": "{ viewer { login } }", "-": '{"merge_method": "squash"}' })[f] ?? "";
  expect(["gh api graphql --input merge.json", "gh api graphql -F query=@ok.graphql", "gh api -X PUT repos/a/b/contents/x --input -"].map((c) => verdict(c, rules, { read }))).toEqual(["ask", "go", "ask"]);
});

test("a push is watched, and a forced one is known by its flags", () => {
  for (const c of ["git push", "git push origin main", "git -C /x -c a.b=c push origin HEAD", "git --git-dir /x/.git push", "git push --follow-tags", "git push -u origin agent/f", "git push -o ci.skip"]) expect([c, verdict(c)]).toEqual([c, "push"]);
  for (const c of ["git push --force", "git push -uf origin x", "git push --force-with-lease=x origin x", "git push origin +x", "git push --mirror", "git push --all"]) expect([c, verdict(c)]).toEqual([c, "forced"]);
});

test("rules as Claude Code writes them", () => {
  expect(matches("Bash(gh pr merge:*)", "gh", ["pr", "merge"])).toBe(true);
  expect(matches("Bash(gh pr merge:*)", "gh", ["pr", "list", "merge"])).toBe(false);
  expect(matches("Bash(make deploy)", "make", ["deploy", "x"])).toBe(false);
  expect(matches("Bash(git commit *)", "git", ["commit"])).toBe(true);
  expect(matches("WebFetch", "WebFetch", [])).toBe(false);
  expect(begins(["-a", "-b", "x", "go", "on"], ["go"])).toEqual([4]);
  expect(begins(Array(60).fill("-v").concat("go"), ["go"])).toEqual([61]); // no blow-up over many options
});

describe("the programs in front of the real ones", () => {
  const W = mkdtempSync(join(tmpdir(), "zeno-gate-")), bin = join(W, "bin"), home = join(W, "home"), exe = windows ? ".exe" : "";
  const plain: Record<string, string | undefined> = { ...outsideGate(), HOME: home, USERPROFILE: home, GIT_CONFIG_NOSYSTEM: "1", BASH_ENV: undefined, ZDOTDIR: undefined };
  const path = Object.keys(plain).find((k) => k.toUpperCase() === "PATH")!;
  let env: Record<string, string | undefined> = {}, open: Record<string, string | undefined> = {}, built = false;
  const run = (cmd: string[], o: { cwd?: string; env?: Record<string, string | undefined>; stdin?: string } = {}) => {
    const p = Bun.spawnSync(cmd, { cwd: o.cwd ?? W, env: o.env ?? env, stdin: o.stdin === undefined ? "ignore" : Buffer.from(o.stdin), stdout: "pipe", stderr: "pipe" });
    return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString(), refused: p.stderr.toString().includes("Zeno's gate refused") || p.stdout.toString().includes("Zeno's gate refused") };
  };
  const sh = (line: string, o: Parameters<typeof run>[1] = {}) => run([shellBash(), "-c", line], o);

  beforeAll(() => {
    mkdirSync(bin, { recursive: true });
    mkdirSync(home);
    if (windows) { // a stand-in has to be a program here
      writeFileSync(join(W, "stand-in.ts"), `const a = process.argv.slice(2); console.log("REAL " + JSON.stringify(a)); if (a.includes("-")) console.log(await Bun.stdin.text());`);
      const r = Bun.spawnSync([process.execPath, "build", "--compile", join(W, "stand-in.ts"), "--outfile", join(bin, "gh.exe")], { stdout: "ignore", stderr: "pipe" });
      if (r.exitCode !== 0) throw new Error(r.stderr.toString());
    } else for (const name of ["gh", "npm"]) {
      writeFileSync(join(bin, name), `#!/bin/sh\nprintf 'REAL'; for a do printf ' <%s>' "$a"; done; echo\nfor a do [ "$a" != - ] || cat; done\n`);
      chmodSync(join(bin, name), 0o755);
    }
    writeFileSync(join(home, ".gitconfig"), `[user]\n\tname = t\n\temail = t@t\n[init]\n\tdefaultBranch = main\n[protocol "ext"]\n\tallow = always\n[commit]\n\tgpgsign = false\n`);
    plain[path] = `${bin}${delimiter}${plain[path]}`;
    env = { ...plain, ...gateEnv(cfg, false, plain) };
    open = { ...plain, ...gateEnv(cfg, true, plain) };
    built = !!env.ZENO_GATE;
    if (!built && (!windows || process.env.CI)) throw new Error("no gate was made");
  }, 180_000);
  afterAll(() => rmSync(W, { recursive: true, force: true, maxRetries: 3 }));

  test("they refuse, say why, and pass everything else on word for word", () => {
    if (!built) return; // a Windows machine that cannot make them goes without, and may still update
    const no = sh("gh -R a/b pr merge 3");
    expect(no.code).toBe(1);
    expect(no.out).toBe("");
    expect(no.err).toContain("`gh pr merge` needs the owner's approval");
    expect(no.err).toContain("needs_decision");
    expect(sh("gh secret set X").err).toContain("never allowed");
    const yes = sh(`gh pr create --title 'a "b" %PATH%' --body "$(printf 'one\\ntwo')" ''`);
    expect(yes.code).toBe(0);
    expect(yes.out).toContain(windows ? JSON.stringify(["pr", "create", "--title", 'a "b" %PATH%', "--body", "one\ntwo", ""]).slice(1, -1) : `<pr> <create> <--title> <a "b" %PATH%> <--body> <one\ntwo> <>`);
    expect(sh("gh pr merge 3", { env: open }).out).toContain("REAL");
    expect(sh("gh repo delete a/b", { env: open }).refused).toBe(true);
  });

  test("what a call to GitHub's API reads from a pipe is looked at and still arrives", () => {
    if (!built) return;
    expect(sh("gh api graphql --input -", { stdin: '{"query":"mutation { mergePullRequest(input: {}) { x } }"}' }).refused).toBe(true);
    const ok = sh("gh api graphql --input -", { stdin: '{"query":"{ viewer { login } }"}' });
    expect(ok.out).toContain("REAL");
    expect(ok.out).toContain("viewer { login }");
  });

  test.if(windows)("PowerShell finds them too, with line breaks and quotes intact", () => {
    if (!built) return;
    const ps = (line: string) => run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", line]);
    expect(ps("gh -R a/b pr merge 3").refused).toBe(true);
    expect(ps("& 'gh' pr view 3").out).toContain('"pr","view","3"');
    expect(ps("gh pr create --body \"one`ntwo\"").out).toContain('"--body","one\\ntwo"');
  });

  test.if(!windows)("every shell, however its startup files order the PATH", () => {
    const first = `export PATH='${bin}':"$PATH"\n`;
    for (const f of [".bash_profile", ".bashrc", ".zshenv", ".zprofile", ".zshrc"]) writeFileSync(join(home, f), `${first}export MINE_${f.replace(/\W/g, "")}=1\n`);
    const shells = [["bash", "-c"], ["bash", "-lc"], ...(Bun.which("zsh") ? [["zsh", "-c"], ["zsh", "-lc"], ["zsh", "-ilc"]] : [])];
    for (const s of shells) for (const line of ["gh pr merge 3", `${bin}/gh pr merge 3`, `bash -c "gh pr merge 3"`, `bash -lc "gh pr merge 3"`, `sh -c 'gh -R a/b pr merge 3'`, "echo 3 | xargs gh pr merge", `G=gh; $G pr "mer"ge 3`])
      expect([s.join(" "), line, run([...s, line]).refused]).toEqual([s.join(" "), line, true]);
    expect(run(["bash", "-lc", "echo $MINE_bash_profile"]).out.trim()).toBe("1"); // the user's own files still count
    if (Bun.which("zsh")) expect(run(["zsh", "-lc", "echo $MINE_zshenv$MINE_zprofile; gh pr view 3"]).out).toBe("11\nREAL <pr> <view> <3>\n");
    // Claude Code takes the PATH from its snapshot of the user's shell, then reads this file
    expect(sh(`PATH='${bin}:/usr/bin:/bin'; . "$CLAUDE_ENV_FILE"; gh pr merge 3`).refused).toBe(true);
    for (const f of [".bash_profile", ".bashrc", ".zshenv", ".zprofile", ".zshrc"]) rmSync(join(home, f));
  });

  test.if(!windows)("a stand-in that a test puts on the PATH, and a script of the user's own around gh, still run", () => {
    const fake = join(W, "fake"), mine = join(W, "mine");
    symlinkSync(env.ZENO_GATE!, join(W, "other-name")); // the gate's folder by another name is still no real gh
    expect(sh("gh pr view 3", { env: { ...env, [path]: `${join(W, "other-name")}${delimiter}${env[path]}` } }).out).toBe("REAL <pr> <view> <3>\n");
    for (const d of [fake, mine]) mkdirSync(d);
    writeFileSync(join(fake, "gh"), "#!/bin/sh\necho FAKE $*\n", { mode: 0o755 });
    expect(sh(`PATH='${fake}':"$PATH" bash -c 'gh pr merge 3'`).out).toBe("FAKE pr merge 3\n");
    writeFileSync(join(mine, "gh"), `#!/bin/bash\n${bin}/gh "$@"\n`, { mode: 0o755 }); // called by its full path, which the gate knows
    const around = { ...plain, [path]: `${mine}${delimiter}${plain[path]}` };
    expect(sh("gh pr view 3", { env: { ...around, ...gateEnv(cfg, false, around) } }).out).toBe("REAL <pr> <view> <3>\n");
  });

  test("a push goes by where it ends up, and the repository's own hook still runs", () => {
    if (!built) return;
    const git = (cwd: string, ...a: string[]) => { const r = run(["git", ...a], { cwd, env: plain }); if (r.code) throw new Error(`git ${a.join(" ")}: ${r.err}`); return r.out; };
    const remote = join(W, "remote.git").replaceAll("\\", "/"), disk = join(W, "disk.git").replaceAll("\\", "/");
    for (const r of [remote, disk]) git(W, "init", "-q", "--bare", r);
    /** A fresh clone with one commit to push, on `branch`. The remote is one that is not on this disk, as far as git says. */
    let n = 0;
    const repo = (branch = "main") => {
      const dir = join(W, `repo${++n}`);
      git(W, "init", "-q", dir);
      writeFileSync(join(dir, "a"), String(n));
      git(dir, "add", "a"); git(dir, "commit", "-qm", "one");
      if (branch !== "main") git(dir, "checkout", "-qb", branch);
      git(dir, "remote", "add", "origin", `ext::git %s ${remote}`);
      git(dir, "remote", "add", "disk", disk);
      return dir;
    };
    const push = (cwd: string, line: string) => sh(line, { cwd });
    const on = repo();
    for (const c of ["git push origin main", "git push origin HEAD", "git push -q origin HEAD:refs/heads/master", "git -c core.hooksPath=/dev/null push origin main", "git push --no-verify origin main", "git push --all origin", "git -c alias.zz=push zz origin main"])
      expect([c, push(on, c).refused]).toEqual([c, true]);
    expect(git(W, "--git-dir", remote, "for-each-ref")).toBe(""); // nothing arrived
    expect(push(on, "git push -q disk main").code).toBe(0); // a remote on this disk is somebody's test
    expect(push(on, "git push -q --force disk main").code).toBe(0);

    const own = repo("agent/x");
    expect(push(own, "git push -qu origin agent/x")).toMatchObject({ code: 0, refused: false });
    git(own, "tag", "v1");
    for (const c of ["git push origin v1", "git push --tags", "git push -q origin agent/x refs/tags/v1"]) expect([c, push(own, c).refused]).toEqual([c, true]);
    git(own, "commit", "-q", "--amend", "-m", "two");
    expect(push(own, "git push --force-with-lease origin agent/x").refused).toBe(true);
    git(own, "config", "remote.origin.push", "+HEAD:refs/heads/agent/x"); // the repository's settings ask for the same
    expect(push(own, "git push").refused).toBe(true);
    git(own, "config", "remote.origin.push", "HEAD:refs/heads/main");
    expect(push(own, "git push").refused).toBe(true);
    expect(sh("git push -q && git push -q origin v1", { cwd: own, env: open }).code).toBe(0); // with the owner's approval

    const hooked = repo("agent/y");
    writeFileSync(join(hooked, ".git", "hooks", "pre-push"), "#!/bin/sh\necho own hook: $1 >&2; cat >&2; exit 1\n", { mode: 0o755 });
    const r = push(hooked, "git push origin agent/y");
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("own hook: origin\nrefs/heads/agent/y ");
    expect(push(hooked, "git push -q --no-verify origin agent/y").code).toBe(0);
  }, 180_000);

  test("a run and a wait's check are behind it; Zeno's own commands are not", async () => {
    if (!built) return;
    const log = join(W, "run.log"), custom = { ...cfg, clis: { claude: { command: [shellBash(), "-c", "cat >/dev/null; gh -R a/b pr merge 3 2>&1; gh pr view 3"] } } } as unknown as Cfg;
    expect(await runAgent("claude", "x", W, custom, log, false, { [path]: plain[path]! })).toMatch(/gate refused[\s\S]*REAL/);
    expect(await runAgent("claude", "x", W, custom, log, true, { [path]: plain[path]! })).not.toContain("gate refused");
    const before = process.env[path];
    process.env[path] = plain[path];
    try {
      expect(await runWaitCheck("gh pr view 3")).toBe(0);
      expect(await runWaitCheck("gh pr merge 3")).toBe(1);
    } finally { process.env[path] = before; }
  });

  test.if(!windows)("`zeno pr merge` in a run merges what the owner lets agents merge", () => {
    const data = join(W, "data"), log = join(W, "gh.log"), zeno = join(W, "zeno-bin");
    for (const d of [data, zeno]) mkdirSync(d);
    writeFileSync(join(data, "config.toml"), '[gates]\nagent_merge = ["a/b"]\n');
    writeFileSync(join(zeno, "gh"), `#!/bin/sh\necho "$*" >> '${log}'\ncase "$*" in "pr view"*) echo '{"state":"OPEN","isDraft":false,"mergeable":"MERGEABLE","reviewDecision":null,"headRefOid":"abcdef0123","statusCheckRollup":[{"__typename":"CheckRun","name":"t","status":"COMPLETED","conclusion":"SUCCESS"}]}' ;; api*) echo '[]' ;; esac\n`, { mode: 0o755 });
    const base = { ...plain, [path]: `${zeno}${delimiter}${plain[path]}`, HUB_DATA: data, HUB_SYNC: "local", HUB_NO_MEDIC: "1" }, gated = { ...base, ...gateEnv(cfg, false, base) };
    expect(sh("gh pr merge 1 -R a/b", { env: gated }).refused).toBe(true);
    const r = run([process.execPath, join(import.meta.dir, "..", "src", "cli.ts"), "pr", "merge", "a/b#1"], { env: gated });
    expect([r.err, r.code]).toEqual(["", 0]);
    expect(r.out).toContain("merged a/b#1");
    expect(readFileSync(log, "utf8")).toContain("pr merge 1 -R a/b --squash");
  });

  test("the environment goes back to what it was, and Codex is told the same", () => {
    if (!built) return;
    const was = { [path]: plain[path], BASH_ENV: "/x/env", ZDOTDIR: "/x/zsh", HOME: home };
    expect(outsideGate({ ...was, ...gateEnv(cfg, false, was) })).toEqual(was);
    expect(outsideGate({ ...plain, ...gateEnv(cfg, false, env) })[path]).toBe(plain[path]); // a gate in a gate
    const args = codexGateArgs(gateEnv(cfg, false, was));
    expect(args).toContain(`shell_environment_policy.set.ZENO_BASH_ENV="/x/env"`);
    expect(args.join(" ")).not.toMatch(/set\.path=/i);
    expect(existsSync(join(env.ZENO_GATE!, `git${exe}`))).toBe(true);
    expect(existsSync(join(open.ZENO_GATE!, `git${exe}`))).toBe(false); // nothing of git's is left to refuse
  });
});
